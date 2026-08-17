param(
    [string]$Email,
    [string]$Name = 'Administrator',
    [string]$TenantName = 'Standard-Mandant'
)

. (Join-Path $PSScriptRoot 'Common.ps1')

Assert-Docker
Assert-Installation

if (-not $Email) { $Email = Read-Host 'Admin-E-Mail' }
$enteredName = Read-Host "Anzeigename [$Name]"
if ($enteredName) { $Name = $enteredName }
$enteredTenant = Read-Host "Name des ersten Mandanten [$TenantName]"
if ($enteredTenant) { $TenantName = $enteredTenant }

$securePassword = Read-Host 'Admin-Passwort (mindestens 12 Zeichen)' -AsSecureString
$secureRepeat = Read-Host 'Passwort wiederholen' -AsSecureString

function Convert-SecureStringToPlain([Security.SecureString]$Value) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$plainPassword = Convert-SecureStringToPlain $securePassword
$plainRepeat = Convert-SecureStringToPlain $secureRepeat
if ($plainPassword -cne $plainRepeat) { throw 'Passwoerter stimmen nicht ueberein.' }

$previous = @{
    INITIAL_ADMIN_EMAIL = $env:INITIAL_ADMIN_EMAIL
    INITIAL_ADMIN_NAME = $env:INITIAL_ADMIN_NAME
    INITIAL_ADMIN_PASSWORD = $env:INITIAL_ADMIN_PASSWORD
    INITIAL_TENANT_NAME = $env:INITIAL_TENANT_NAME
}
try {
    $env:INITIAL_ADMIN_EMAIL = $Email
    $env:INITIAL_ADMIN_NAME = $Name
    $env:INITIAL_ADMIN_PASSWORD = $plainPassword
    $env:INITIAL_TENANT_NAME = $TenantName
    Invoke-Compose run --rm -T -e INITIAL_ADMIN_EMAIL -e INITIAL_ADMIN_NAME -e INITIAL_ADMIN_PASSWORD -e INITIAL_TENANT_NAME api bootstrap-admin
    Write-Host 'Administrator wurde angelegt.'
} finally {
    foreach ($key in $previous.Keys) {
        if ($null -eq $previous[$key]) {
            Remove-Item -Path "Env:$key" -ErrorAction SilentlyContinue
        } else {
            Set-Item -Path "Env:$key" -Value $previous[$key]
        }
    }
    $plainPassword = $null
    $plainRepeat = $null
}
