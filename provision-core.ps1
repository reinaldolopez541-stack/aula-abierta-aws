$ErrorActionPreference = 'Stop'
if ($env:AWS_EMULATOR_ENDPOINT -ne 'https://127.0.0.1:9297') {
    throw 'Primero ejecuta .\emulator\use-emulator.ps1 en esta misma ventana de PowerShell.'
}

$projectDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $projectDir 'backend\node_modules\@aws-sdk\client-dynamodb'))) {
    throw 'Faltan dependencias. Ejecuta: Push-Location .\backend; npm install; Pop-Location'
}

$previousNodePath = $env:NODE_PATH
$env:NODE_PATH = Join-Path $projectDir 'backend\node_modules'
try {
    node (Join-Path $PSScriptRoot 'provision-core.js')
    if ($LASTEXITCODE -ne 0) { throw 'Falló la creación de los recursos locales.' }
}
finally {
    if ($null -eq $previousNodePath) {
        Remove-Item Env:NODE_PATH -ErrorAction SilentlyContinue
    }
    else {
        $env:NODE_PATH = $previousNodePath
    }
}
