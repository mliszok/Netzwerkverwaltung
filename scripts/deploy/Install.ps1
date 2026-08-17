param([switch]$SkipAdmin, [switch]$SkipUpdater)

. (Join-Path $PSScriptRoot 'Common.ps1')

Assert-Docker
if (-not (Test-Path -LiteralPath $script:ComposeFile)) { throw "Compose-Datei fehlt: $script:ComposeFile" }

if (-not (Test-Path -LiteralPath $script:EnvFile)) {
    $template = Join-Path $script:InstallDir '.env.production.example'
    if (-not (Test-Path -LiteralPath $template)) { throw "Konfigurationsvorlage fehlt: $template" }
    Copy-Item -LiteralPath $template -Destination $script:EnvFile
    Write-Host '.env wurde aus der Vorlage erstellt.'
}

if (-not (Get-EnvValue POSTGRES_PASSWORD)) { Set-EnvValue POSTGRES_PASSWORD (New-RandomHex 32) }
if (-not (Get-EnvValue JWT_ACCESS_SECRET)) { Set-EnvValue JWT_ACCESS_SECRET (New-RandomHex 48) }
if (-not (Get-EnvValue JWT_REFRESH_SECRET)) { Set-EnvValue JWT_REFRESH_SECRET (New-RandomHex 48) }
if (-not (Get-EnvValue NV_SECRET_KEY)) { Set-EnvValue NV_SECRET_KEY (New-RandomHex 48) }

Write-Host 'Pruefe Compose-Konfiguration...'
Invoke-Compose config --quiet

Write-Host 'Lade Release-Images...'
try {
    Invoke-Compose pull
} catch {
    throw "Images konnten nicht geladen werden. Bei privaten GHCR-Paketen zuerst 'docker login ghcr.io' ausfuehren. $($_.Exception.Message)"
}

Write-Host 'Starte Netzwerkverwaltung...'
Invoke-Compose up -d --wait --wait-timeout 240
$installedVersion = Get-EnvValue APP_VERSION
Invoke-Compose exec -T api node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(v=>process.exit(v.version==='$installedVersion'?0:1)).catch(()=>process.exit(1))"
Invoke-Compose ps

if (-not $SkipAdmin) {
    & (Join-Path $PSScriptRoot 'Bootstrap-Admin.ps1')
} else {
    Write-Host 'Initialen Administrator spaeter mit .\scripts\deploy\Bootstrap-Admin.ps1 anlegen.'
}

if (-not $SkipUpdater) {
    & (Join-Path $PSScriptRoot 'Install-Updater.ps1')
} else {
    Write-Host 'Web-Updates spaeter mit .\scripts\deploy\Install-Updater.ps1 einrichten.'
}
