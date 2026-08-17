param([Parameter(Mandatory, Position = 0)][string]$Version)

. (Join-Path $PSScriptRoot 'Common.ps1')

$target = ConvertTo-NormalizedVersion $Version
Write-Warning 'Ein Container-Rollback macht Datenbankmigrationen nicht automatisch rueckgaengig.'
$answer = Read-Host "Rollback auf $target fortsetzen? [j/N]"
if ($answer -notin @('j', 'J', 'ja', 'JA')) {
    Write-Host 'Abgebrochen.'
    exit 0
}

& (Join-Path $PSScriptRoot 'Update.ps1') -Version $target
