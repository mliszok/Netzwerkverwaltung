param([Parameter(Mandatory, Position = 0)][string]$Version)

. (Join-Path $PSScriptRoot 'Common.ps1')

Assert-Docker
Assert-Installation
$newVersion = ConvertTo-NormalizedVersion $Version
$oldVersion = Get-EnvValue APP_VERSION
if (-not $oldVersion) { throw 'APP_VERSION fehlt in .env.' }

if ($newVersion -eq $oldVersion) {
    Write-Host "Version $newVersion ist bereits konfiguriert."
    exit 0
}

Write-Host 'Sichere Datenbank vor dem Update...'
& (Join-Path $PSScriptRoot 'Backup.ps1')

$rollbackDir = $null
$bundleDir = $null
$installedList = $null

function Undo-DeployFiles {
    if (-not $installedList) { return }
    Write-Warning 'Stelle die vorherigen Deployment-Dateien wieder her.'
    Restore-DeployFiles -BackupDir (Join-Path $rollbackDir 'vorher') -InstalledList $installedList
}

# Die Deployment-Dateien vor dem Containeraustausch erneuern, damit
# `compose up` bereits die Compose-Datei der Zielversion verwendet. Ohne
# diesen Schritt entsteht ein Mischstand aus neuen Images und alten
# Installationsdateien - genau daran scheiterte 1.48 mit einer
# docker-compose.updater.yml aus 1.43.
if ($env:NV_SKIP_DEPLOY_FILES -eq '1') {
    Write-Host 'Erneuern der Deployment-Dateien ist ueber NV_SKIP_DEPLOY_FILES abgeschaltet.'
} else {
    Assert-Tar
    $rollbackDir = Join-Path (Join-Path $script:InstallDir '.update-rollback') (Get-Date -Format 'yyyyMMdd-HHmmss')
    $bundleDir = Join-Path $rollbackDir 'paket'
    $installedList = Join-Path $rollbackDir 'uebernommen.txt'
    New-Item -ItemType Directory -Force -Path $rollbackDir | Out-Null
    Write-Host "Hole Deployment-Dateien der Version $newVersion..."
    Expand-ReleaseBundle -Version $newVersion -Destination $bundleDir
    Assert-ReleaseBundle -Bundle $bundleDir
    Backup-DeployFiles -Destination (Join-Path $rollbackDir 'vorher')
    Install-DeployFiles -Source $bundleDir -InstalledList $installedList
    Write-Host "Deployment-Dateien erneuert; vorheriger Stand liegt unter $rollbackDir\vorher."
}

Set-EnvValue APP_VERSION $newVersion
try {
    Write-Host "Lade API und Web $newVersion..."
    Invoke-Compose pull api web
} catch {
    Set-EnvValue APP_VERSION $oldVersion
    Undo-DeployFiles
    throw "Download fehlgeschlagen; APP_VERSION wurde auf $oldVersion zurueckgesetzt."
}

try {
    Write-Host 'Aktualisiere Dienste...'
    Invoke-Compose up -d --wait --wait-timeout 240
    Invoke-Compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$newVersion'?0:1)).catch(()=>process.exit(1))"
    Invoke-Compose ps
    # Die Skripte in scripts/deploy erst hier austauschen. Dieses Skript laeuft
    # noch, und der Rollback-Zweig unten braucht die alten Skripte. Nach dem
    # bestandenen Healthcheck gibt es keinen Rollback mehr; Install-DeployScripts
    # ersetzt jede Datei per Umbenennen und stoert den laufenden Ablauf nicht.
    if ($bundleDir) {
        try {
            Install-DeployScripts -Source $bundleDir
            Remove-Item -LiteralPath $bundleDir -Recurse -Force -ErrorAction SilentlyContinue
            Write-Host 'Update-Skripte unter scripts\deploy erneuert.'
        } catch {
            Write-Warning "Die Update-Skripte blieben unveraendert: $($_.Exception.Message)"
        }
    }
    Write-Host "Update von $oldVersion auf $newVersion erfolgreich."
} catch {
    Write-Warning "Update fehlgeschlagen; versuche Container-Rollback auf $oldVersion."
    Set-EnvValue APP_VERSION $oldVersion
    Undo-DeployFiles
    try { Invoke-Compose pull api web } catch { Write-Warning $_.Exception.Message }
    try { Invoke-Compose up -d --wait --wait-timeout 240 } catch { Write-Warning $_.Exception.Message }
    throw 'Rollback der Container wurde versucht. Das zuvor erstellte DB-Backup fuer einen Schema-Restore aufbewahren.'
}
