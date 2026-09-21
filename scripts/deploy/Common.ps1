$ErrorActionPreference = 'Stop'

$script:InstallDir = if ($env:NV_INSTALL_DIR) { [IO.Path]::GetFullPath($env:NV_INSTALL_DIR) } else { [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..')) }
$script:ComposeFile = if ($env:NV_COMPOSE_FILE) { $env:NV_COMPOSE_FILE } else { Join-Path $script:InstallDir 'docker-compose.prod.yml' }
$script:EnvFile = if ($env:NV_ENV_FILE) { $env:NV_ENV_FILE } else { Join-Path $script:InstallDir '.env' }

# Dateien, die zur Installation und nicht zur Anwendung gehoeren. Die Liste
# muss mit DEPLOY_FILES in apps/updater/server.py uebereinstimmen, sonst
# stellen Weboberflaechen- und Kommandozeilen-Update unterschiedliche Staende
# her. scripts/deploy wird gesondert behandelt, weil sich die laufenden
# Skripte darin selbst ersetzen.
$script:DeployFiles = @(
    'docker-compose.prod.yml',
    'docker-compose.cs.yml',
    'docker-compose.updater.yml',
    '.env.production.example',
    'INSTALLATION.md',
    'release-notes.json'
)
$script:ReleaseDirInImage = '/opt/netzwerkverwaltung/release'

function Assert-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'Docker wurde nicht gefunden.'
    }
    & docker compose version *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose v2 wurde nicht gefunden.' }
}

function Assert-Installation {
    if (-not (Test-Path -LiteralPath $script:ComposeFile)) { throw "Compose-Datei fehlt: $script:ComposeFile" }
    if (-not (Test-Path -LiteralPath $script:EnvFile)) { throw ".env fehlt: $script:EnvFile" }
}

function Invoke-Compose {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$ComposeArgs)
    & docker compose --env-file $script:EnvFile -f $script:ComposeFile @ComposeArgs
    if ($LASTEXITCODE -ne 0) { throw "docker compose ist mit Exitcode $LASTEXITCODE fehlgeschlagen." }
}

function Get-EnvValue {
    param([Parameter(Mandatory)][string]$Key)
    if (-not (Test-Path -LiteralPath $script:EnvFile)) { return $null }
    $prefix = "$Key="
    $line = Get-Content -LiteralPath $script:EnvFile | Where-Object { $_.StartsWith($prefix) } | Select-Object -Last 1
    if ($null -eq $line) { return $null }
    return $line.Substring($prefix.Length)
}

function Set-EnvValue {
    param(
        [Parameter(Mandatory)][string]$Key,
        [Parameter(Mandatory)][AllowEmptyString()][string]$Value
    )
    $lines = [Collections.Generic.List[string]]::new()
    $found = $false
    foreach ($line in [IO.File]::ReadAllLines($script:EnvFile)) {
        if ($line.StartsWith("$Key=")) {
            $lines.Add("$Key=$Value")
            $found = $true
        } else {
            $lines.Add($line)
        }
    }
    if (-not $found) { $lines.Add("$Key=$Value") }
    [IO.File]::WriteAllLines($script:EnvFile, $lines, [Text.UTF8Encoding]::new($false))
}

function New-RandomHex {
    param([int]$Bytes = 32)
    $buffer = New-Object byte[] $Bytes
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
    return ([BitConverter]::ToString($buffer)).Replace('-', '').ToLowerInvariant()
}

function ConvertTo-NormalizedVersion {
    param([Parameter(Mandatory)][string]$Version)
    $normalized = $Version.TrimStart('v')
    if ($normalized -notmatch '^\d+\.\d+\.\d+$') {
        throw 'Version muss SemVer entsprechen, z.B. 1.43.0.'
    }
    return $normalized
}

function Assert-Tar {
    if (-not (Get-Command tar -ErrorAction SilentlyContinue)) {
        throw 'tar wurde nicht gefunden; es wird zum Entpacken der Deployment-Dateien benoetigt.'
    }
}

function Get-UpdaterImageRef {
    param([Parameter(Mandatory)][string]$Version)
    $registry = Get-EnvValue IMAGE_REGISTRY
    if (-not $registry) { $registry = 'ghcr.io' }
    $namespace = Get-EnvValue IMAGE_NAMESPACE
    if (-not $namespace) { $namespace = 'mliszok' }
    return "$registry/$namespace/netzwerkverwaltung-updater:$Version"
}

function Expand-ReleaseBundle {
    <#
        Holt die Deployment-Dateien der Zielversion aus dem Updater-Image;
        genau diese Quelle nutzt auch der Dienst nv-updater.
    #>
    param(
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$Destination
    )
    $imageRef = Get-UpdaterImageRef $Version
    & docker pull $imageRef *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "Updater-Image $imageRef konnte nicht geladen werden. Mit NV_SKIP_DEPLOY_FILES=1 laesst sich das Erneuern der Deployment-Dateien ueberspringen."
    }
    $containerId = (& docker create $imageRef | Select-Object -Last 1)
    if ($LASTEXITCODE -ne 0 -or $containerId -notmatch '^[a-f0-9]{12,64}$') {
        throw "Temporaerer Container fuer $imageRef konnte nicht erstellt werden."
    }

    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    $archive = "$Destination.tar"
    $errorLog = "$Destination.err"
    try {
        # Bewusst der Strom-Weg statt `docker cp <ctr>:<pfad> <ziel>`: die
        # Docker-CLI setzt beim Schreiben Dateirechte ueber fchmodat2 und
        # scheitert auf NAS-Kernen vor Linux 6.6 mit "bad address". Start-Process
        # leitet den tar-Strom unveraendert in eine Datei; die PowerShell-
        # Pipeline wuerde die Binaerdaten in Text umwandeln.
        $copy = Start-Process -FilePath 'docker' -NoNewWindow -Wait -PassThru `
            -ArgumentList @('cp', ($containerId + ':' + $script:ReleaseDirInImage + '/.'), '-') `
            -RedirectStandardOutput $archive -RedirectStandardError $errorLog
        if ($copy.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $archive) -or (Get-Item -LiteralPath $archive).Length -eq 0) {
            $detail = ''
            if (Test-Path -LiteralPath $errorLog) { $detail = (Get-Content -LiteralPath $errorLog -Raw) }
            throw "Deployment-Dateien konnten nicht gelesen werden: $detail"
        }
        & tar -x -f $archive -C $Destination
        if ($LASTEXITCODE -ne 0) { throw 'Deployment-Paket konnte nicht entpackt werden.' }
    } finally {
        & docker rm -f $containerId *> $null
        Remove-Item -LiteralPath $archive, $errorLog -Force -ErrorAction SilentlyContinue
    }
}

function Assert-ReleaseBundle {
    <#
        Prueft das entpackte Paket vollstaendig, bevor irgendetwas kopiert
        wird. Der Abgleich der Dateianzahl stellt sicher, dass keine
        ungelistete und damit ungepruefte Datei mitkommt.
    #>
    param([Parameter(Mandatory)][string]$Bundle)
    $checksumFile = Join-Path $Bundle 'SHA256SUMS'
    if (-not (Test-Path -LiteralPath $checksumFile)) {
        throw 'Deployment-Paket enthaelt keine SHA256SUMS-Datei.'
    }
    $checked = 0
    foreach ($line in [IO.File]::ReadAllLines($checksumFile)) {
        if (-not $line.Trim()) { continue }
        $separator = $line.IndexOf('  ')
        if ($separator -lt 1) { throw "Ungueltige Zeile in SHA256SUMS: $line" }
        $expected = $line.Substring(0, $separator)
        # sha256sum listet die Pfade so, wie `find .` sie liefert, also mit
        # fuehrendem "./".
        $relative = $line.Substring($separator + 2) -replace '^\./', ''
        if ($relative -match '\.\.' -or [IO.Path]::IsPathRooted($relative)) {
            throw "Ungueltiger Pfad im Deployment-Paket: $relative"
        }
        $candidate = Join-Path $Bundle $relative
        if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) {
            throw "Datei fehlt im Deployment-Paket: $relative"
        }
        $actual = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actual -ne $expected.ToLowerInvariant()) {
            throw "Pruefsumme stimmt nicht: $relative"
        }
        $checked++
    }
    if ($checked -eq 0) { throw 'SHA256SUMS im Deployment-Paket ist leer.' }
    $present = @(Get-ChildItem -LiteralPath $Bundle -Recurse -File | Where-Object { $_.Name -ne 'SHA256SUMS' }).Count
    if ($present -ne $checked) {
        throw "Deployment-Paket enthaelt $present Dateien, SHA256SUMS listet $checked."
    }
    Write-Host "Deployment-Paket geprueft: $checked Dateien."
}

function Backup-DeployFiles {
    param([Parameter(Mandatory)][string]$Destination)
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    foreach ($relative in $script:DeployFiles) {
        $source = Join-Path $script:InstallDir $relative
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            Copy-Item -LiteralPath $source -Destination (Join-Path $Destination $relative) -Force
        }
    }
    $scripts = Join-Path $script:InstallDir 'scripts\deploy'
    if (Test-Path -LiteralPath $scripts -PathType Container) {
        $targetScripts = Join-Path $Destination 'scripts'
        New-Item -ItemType Directory -Force -Path $targetScripts | Out-Null
        Copy-Item -LiteralPath $scripts -Destination $targetScripts -Recurse -Force
    }
}

function Install-DeployFiles {
    <#
        Uebernimmt alles ausser scripts/deploy. Jede Datei wird ueber eine
        temporaere Datei umbenannt, damit ein Abbruch keine halb geschriebene
        Compose-Datei hinterlaesst. Die uebernommenen Pfade werden
        protokolliert, weil ein Rollback sonst nicht entscheiden kann, ob eine
        Datei vorher fehlte.
    #>
    param(
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$InstalledList
    )
    $installed = [Collections.Generic.List[string]]::new()
    foreach ($relative in $script:DeployFiles) {
        $candidate = Join-Path $Source $relative
        if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        $target = Join-Path $script:InstallDir $relative
        $staged = "$target.nv-neu"
        Copy-Item -LiteralPath $candidate -Destination $staged -Force
        Move-Item -LiteralPath $staged -Destination $target -Force
        $installed.Add($relative)
    }
    [IO.File]::WriteAllLines($InstalledList, $installed, [Text.UTF8Encoding]::new($false))
}

function Restore-DeployFiles {
    param(
        [Parameter(Mandatory)][string]$BackupDir,
        [Parameter(Mandatory)][string]$InstalledList
    )
    if (-not (Test-Path -LiteralPath $InstalledList -PathType Leaf)) { return }
    foreach ($relative in [IO.File]::ReadAllLines($InstalledList)) {
        if (-not $relative.Trim()) { continue }
        $backup = Join-Path $BackupDir $relative
        $target = Join-Path $script:InstallDir $relative
        if (Test-Path -LiteralPath $backup -PathType Leaf) {
            Copy-Item -LiteralPath $backup -Destination $target -Force
        } else {
            Remove-Item -LiteralPath $target -Force -ErrorAction SilentlyContinue
        }
    }
}

function Install-DeployScripts {
    <#
        Ersetzt die Skripte einzeln per Move-Item. Ein bereits laufendes Skript
        haelt seine Datei offen; das Umbenennen loest nur den
        Verzeichniseintrag ab und stoert den laufenden Ablauf nicht.
    #>
    param([Parameter(Mandatory)][string]$Source)
    $sourceScripts = Join-Path (Join-Path $Source 'scripts') 'deploy'
    if (-not (Test-Path -LiteralPath $sourceScripts -PathType Container)) {
        throw 'Deployment-Paket enthaelt keine Update-Skripte.'
    }
    $targetScripts = Join-Path $script:InstallDir 'scripts\deploy'
    New-Item -ItemType Directory -Force -Path $targetScripts | Out-Null
    foreach ($candidate in Get-ChildItem -LiteralPath $sourceScripts -File) {
        $target = Join-Path $targetScripts $candidate.Name
        $staged = "$target.nv-neu"
        Copy-Item -LiteralPath $candidate.FullName -Destination $staged -Force
        Move-Item -LiteralPath $staged -Destination $target -Force
    }
}
