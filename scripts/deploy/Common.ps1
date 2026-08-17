$ErrorActionPreference = 'Stop'

$script:InstallDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$script:ComposeFile = if ($env:NV_COMPOSE_FILE) { $env:NV_COMPOSE_FILE } else { Join-Path $script:InstallDir 'docker-compose.prod.yml' }
$script:EnvFile = if ($env:NV_ENV_FILE) { $env:NV_ENV_FILE } else { Join-Path $script:InstallDir '.env' }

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
        throw 'Version muss SemVer entsprechen, z.B. 1.42.0.'
    }
    return $normalized
}
