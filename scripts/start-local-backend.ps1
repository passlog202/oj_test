[CmdletBinding()]
param([switch]$TrustedFixtures)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$jar = Join-Path $projectRoot 'oj-backend/target/oj-backend-1.9.0.jar'
if (-not (Test-Path -LiteralPath $jar -PathType Leaf)) {
    throw 'Build the backend jar first.'
}
if ($TrustedFixtures) {
    $env:OJ_SANDBOX_FIXTURES = 'true'
}
Push-Location -LiteralPath $projectRoot
$runtimeDirectory = Join-Path ([IO.Path]::GetTempPath()) ('oj-backend-' + [Guid]::NewGuid())
try {
    New-Item -ItemType Directory -Path $runtimeDirectory | Out-Null
    $runtimeJar = Join-Path $runtimeDirectory 'oj-backend.jar'
    Copy-Item -LiteralPath $jar -Destination $runtimeJar
    & java -jar $runtimeJar
    if ($LASTEXITCODE) {
        throw "Backend stopped with exit code $LASTEXITCODE."
    }
} finally {
    Pop-Location
    if (Test-Path -LiteralPath $runtimeDirectory -PathType Container) {
        Remove-Item -LiteralPath $runtimeDirectory -Recurse -Force
    }
}
