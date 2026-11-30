[CmdletBinding()]
param([switch]$SkipStartup)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot 'deploy/.env'
if (-not (Test-Path -LiteralPath $envFile)) {
    $example = Get-Content -LiteralPath (Join-Path $projectRoot 'deploy/.env.example')
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $contents = foreach ($line in $example) {
            if ($line -match '^([A-Z_]+)=$') {
                $key = $Matches[1]
                $bytes = New-Object byte[] 32
                $rng.GetBytes($bytes)
                $hex = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
                "$key=$hex"
            } else {
                $line
            }
        }
        [IO.File]::WriteAllLines($envFile, $contents, [Text.UTF8Encoding]::new($false))
    } finally {
        $rng.Dispose()
    }
    Write-Host 'Created deploy/.env with random local database passwords.'
}

if ($SkipStartup) {
    return
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker with Compose v2 is required to start the local database.'
}
$composeArguments = @('compose', '--env-file', $envFile, '-f', (Join-Path $projectRoot 'deploy/compose.database.yml'))
function Invoke-DatabaseCompose {
    & docker @composeArguments @args
    if ($LASTEXITCODE) {
        throw "Database command failed with exit code $LASTEXITCODE."
    }
}

Invoke-DatabaseCompose up -d --wait mysql
foreach ($service in @('user', 'question', 'judge')) {
    Invoke-DatabaseCompose run --rm "migrate-$service"
    Invoke-DatabaseCompose run --rm "migrate-$service" '-connectRetries=10' '-cleanDisabled=true' validate
}
Invoke-DatabaseCompose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -u root < /opt/oj/runtime-grants.sql'
