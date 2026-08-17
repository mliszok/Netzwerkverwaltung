param([string]$Destination)

. (Join-Path $PSScriptRoot 'Common.ps1')

Assert-Docker
Assert-Installation

if (-not $Destination) { $Destination = Join-Path $script:InstallDir 'backups' }
[IO.Directory]::CreateDirectory($Destination) | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$target = Join-Path $Destination "netzwerkverwaltung-$timestamp.dump"
$containerFile = '/tmp/netzwerkverwaltung-backup.dump'

Write-Host 'Erstelle PostgreSQL-Backup...'
Invoke-Compose exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" -f /tmp/netzwerkverwaltung-backup.dump'
Invoke-Compose cp "db:$containerFile" $target
Invoke-Compose exec -T db rm -f $containerFile

Write-Output $target
