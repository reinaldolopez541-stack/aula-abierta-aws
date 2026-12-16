$ErrorActionPreference = 'Stop'
$emulatorDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$userEmulatorDir = Join-Path $env:USERPROFILE '.aws\emulator'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'No encuentro Docker. Instala y abre Docker Desktop, y vuelve a ejecutar este archivo.'
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop no está iniciado. Ábrelo y vuelve a ejecutar este archivo.'
}

New-Item -ItemType Directory -Force -Path $userEmulatorDir | Out-Null
docker build -t aws-emulator-local $emulatorDir
if ($LASTEXITCODE -ne 0) { throw 'Falló la construcción de la imagen del emulador.' }

Write-Host 'AWS Emulator iniciará en https://127.0.0.1:9297. Para detenerlo, presiona Ctrl+C.'
docker run --rm --memory=2g --memory-swap=2g `
    -p '127.0.0.1:9297:9297' `
    -v "${userEmulatorDir}:/home/emulator/.aws/emulator" `
    aws-emulator-local -p 9297 --telemetry off
