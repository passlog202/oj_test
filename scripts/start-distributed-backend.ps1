[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$deploy = Join-Path $root 'deploy'
$jar = Join-Path $root 'oj-backend/target/oj-backend-1.9.0.jar'
$required = @($jar, (Join-Path $deploy '.backend.env'),
    (Join-Path $deploy 'jwt-private.pem'), (Join-Path $deploy 'jwt-public.pem'))
foreach ($path in $required) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required file missing: $path"
    }
}
& (Join-Path $PSScriptRoot 'init-local-database.ps1')
$argsForCompose = @('compose', '--env-file', (Join-Path $deploy '.env'),
    '--env-file', (Join-Path $deploy '.backend.env'), '-f', (Join-Path $deploy 'compose.database.yml'),
    '-f', (Join-Path $deploy 'compose.backend.yml'))
& docker @argsForCompose up -d --build --wait user question judge gateway
if ($LASTEXITCODE -ne 0) {
    throw "Backend deployment failed with code $LASTEXITCODE."
}
