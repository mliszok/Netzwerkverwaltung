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

Set-EnvValue APP_VERSION $newVersion
try {
    Write-Host "Lade API und Web $newVersion..."
    Invoke-Compose pull api web
} catch {
    Set-EnvValue APP_VERSION $oldVersion
    throw "Download fehlgeschlagen; APP_VERSION wurde auf $oldVersion zurueckgesetzt."
}

try {
    Write-Host 'Aktualisiere Dienste...'
    Invoke-Compose up -d --wait --wait-timeout 240
    Invoke-Compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$newVersion'?0:1)).catch(()=>process.exit(1))"
    Invoke-Compose ps
    Write-Host "Update von $oldVersion auf $newVersion erfolgreich."
} catch {
    Write-Warning "Update fehlgeschlagen; versuche Container-Rollback auf $oldVersion."
    Set-EnvValue APP_VERSION $oldVersion
    try { Invoke-Compose pull api web } catch { Write-Warning $_.Exception.Message }
    try { Invoke-Compose up -d --wait --wait-timeout 240 } catch { Write-Warning $_.Exception.Message }
    throw 'Rollback der Container wurde versucht. Das zuvor erstellte DB-Backup fuer einen Schema-Restore aufbewahren.'
}
