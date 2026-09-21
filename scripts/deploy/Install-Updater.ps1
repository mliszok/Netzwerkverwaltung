. (Join-Path $PSScriptRoot 'Common.ps1')

Assert-Docker
Assert-Installation

$updaterCompose = if ($env:NV_UPDATER_COMPOSE_FILE) { $env:NV_UPDATER_COMPOSE_FILE } else { Join-Path $script:InstallDir 'docker-compose.updater.yml' }
if (-not (Test-Path -LiteralPath $updaterCompose)) { throw "Updater-Compose-Datei fehlt: $updaterCompose" }

$installPath = [IO.Path]::GetFullPath($script:InstallDir)
$dockerConfigPath = if ($env:DOCKER_CONFIG) {
    if ([IO.Path]::IsPathRooted($env:DOCKER_CONFIG)) { [IO.Path]::GetFullPath($env:DOCKER_CONFIG) }
    else { [IO.Path]::GetFullPath((Join-Path $installPath $env:DOCKER_CONFIG)) }
} else { Join-Path $installPath '.docker-auth' }
New-Item -ItemType Directory -Path $dockerConfigPath -Force | Out-Null
$dockerConfigFile = Join-Path $dockerConfigPath 'config.json'
if (-not (Test-Path -LiteralPath $dockerConfigFile)) {
    [IO.File]::WriteAllText($dockerConfigFile, '{}', [Text.UTF8Encoding]::new($false))
    Write-Host "Hinweis: Keine Docker-Anmeldung in $dockerConfigFile gefunden."
}

$updaterSecret = Get-EnvValue UPDATER_SHARED_SECRET
if (-not $updaterSecret -or $updaterSecret.Length -lt 32) { Set-EnvValue UPDATER_SHARED_SECRET (New-RandomHex 48) }
Set-EnvValue UPDATER_ENABLED 'true'
Set-EnvValue UPDATER_URL 'http://nv-updater:8080'
Set-EnvValue INSTALLATION_PATH $installPath
Set-EnvValue UPDATER_DOCKER_CONFIG_PATH $dockerConfigPath
if (-not (Get-EnvValue DOCKER_SOCKET_PATH)) { Set-EnvValue DOCKER_SOCKET_PATH '/var/run/docker.sock' }
if (-not (Get-EnvValue UPDATER_HOST_UID)) { Set-EnvValue UPDATER_HOST_UID '0' }
if (-not (Get-EnvValue UPDATER_HOST_GID)) { Set-EnvValue UPDATER_HOST_GID '0' }
if (-not (Get-EnvValue UPDATER_DOCKER_SOCKET_GID)) { Set-EnvValue UPDATER_DOCKER_SOCKET_GID '0' }
if (-not (Get-EnvValue VERIFY_ATTESTATIONS)) { Set-EnvValue VERIFY_ATTESTATIONS 'false' }
if (-not (Get-EnvValue UPDATE_CHECK_INTERVAL_SECONDS)) { Set-EnvValue UPDATE_CHECK_INTERVAL_SECONDS '21600' }

if (-not (Get-EnvValue GITHUB_RELEASE_TOKEN)) {
    Write-Host "Fuer private GitHub-Releases wird ein Fine-grained Token mit 'Contents: Read' benoetigt."
    $secure = Read-Host 'GitHub-Release-Token (leer = spaeter konfigurieren)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $releaseToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    if ($releaseToken) { Set-EnvValue GITHUB_RELEASE_TOKEN $releaseToken }
}

$projectName = Get-EnvValue COMPOSE_PROJECT_NAME
if (-not $projectName) { $projectName = 'netzwerkverwaltung' }
$appNetworkName = Get-EnvValue UPDATER_APP_NETWORK_NAME
if (-not $appNetworkName) { $appNetworkName = "${projectName}_default" }
Set-EnvValue UPDATER_APP_NETWORK_NAME $appNetworkName

Write-Host 'Pruefe Updater-Konfiguration...'
& docker --config $dockerConfigPath compose --env-file $script:EnvFile -p "$projectName-updater" -f $updaterCompose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Updater-Konfiguration ist ungueltig.' }

$registry = Get-EnvValue IMAGE_REGISTRY
if (-not $registry) { $registry = 'ghcr.io' }
$namespace = Get-EnvValue IMAGE_NAMESPACE
if (-not $namespace) { $namespace = 'mliszok' }
$updaterImage = "$registry/$namespace/netzwerkverwaltung-updater:$(Get-EnvValue APP_VERSION)"
& docker --config $dockerConfigPath pull $updaterImage
if ($LASTEXITCODE -ne 0) {
    throw "Updater-Image ist mit der gemounteten Docker-Anmeldung nicht lesbar. Ausfuehren: docker --config `"$dockerConfigPath`" login $registry"
}

Write-Host 'Starte separaten nv-updater...'
& docker --config $dockerConfigPath compose --env-file $script:EnvFile -p "$projectName-updater" -f $updaterCompose up -d --pull always --wait --wait-timeout 120
if ($LASTEXITCODE -ne 0) { throw 'nv-updater konnte nicht gestartet werden.' }

# Gegenprobe IM Container (siehe install-updater.sh): Der Host-Login oben beweist nur,
# dass die Datei auf dem Host taugt. Stimmen Einbindung und DOCKER_CONFIG in der
# Compose-Datei nicht ueberein, findet der Dienst spaeter keine Zugangsdaten und jedes
# Update scheitert mit einem irrefuehrenden "unauthorized".
$updaterContainer = (& docker --config $dockerConfigPath compose --env-file $script:EnvFile -p "$projectName-updater" -f $updaterCompose ps -q updater | Select-Object -First 1)
if ($updaterContainer) {
    & docker exec $updaterContainer sh -c 'grep -q "$1" "${DOCKER_CONFIG:-/root/.docker}/config.json"' sh $registry 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Der Updater findet in seinem Container keine Anmeldung fuer $registry, obwohl sie auf dem Host unter $dockerConfigPath vorhanden ist. Meist passen in docker-compose.updater.yml die Einbindung (target:) und die Variable DOCKER_CONFIG nicht zusammen - beide muessen auf denselben Pfad zeigen. Aktuelle Datei aus dem Installationspaket der laufenden Version uebernehmen und dieses Skript erneut starten."
    }
}

Write-Host 'Aktiviere die Verbindung in der API...'
Invoke-Compose up -d --no-deps --force-recreate api
Invoke-Compose up -d --wait --wait-timeout 240

if (Get-EnvValue GITHUB_RELEASE_TOKEN) {
    Write-Host 'nv-updater ist eingerichtet. Updates koennen unter Einstellungen > Updates verwaltet werden.'
} else {
    Write-Host 'nv-updater laeuft. Vor der Update-Pruefung GITHUB_RELEASE_TOKEN in .env setzen und dieses Skript erneut starten.'
}
