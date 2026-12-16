$ErrorActionPreference = 'Stop'
$emulatorFiles = Join-Path $env:USERPROFILE '.aws\emulator\9297'
$certificate = Join-Path $emulatorFiles 'ca.pem'

if (-not (Test-Path $certificate)) {
    throw 'No encuentro el certificado. Primero ejecuta emulator\start.ps1 y espera el mensaje de inicio.'
}

# Variables limitadas a esta ventana de PowerShell. No modifica tus perfiles AWS.
$env:AWS_ENDPOINT_URL = 'https://127.0.0.1:9297'
$env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $emulatorFiles 'emulator_credentials'
$env:AWS_CONFIG_FILE = Join-Path $emulatorFiles 'config'
$env:AWS_CA_BUNDLE = $certificate
$env:NODE_EXTRA_CA_CERTS = $certificate
$env:AWS_EC2_METADATA_DISABLED = 'true'
$env:AWS_DISABLE_HOST_PREFIX_INJECTION = 'true'
$env:AWS_REGION = 'us-east-1'
$env:AWS_DEFAULT_REGION = 'us-east-1'
$env:AWS_EMULATOR_ENDPOINT = 'https://127.0.0.1:9297'
$env:TABLE_NAME = 'workshops-dev'
$env:EVENT_BUS_NAME = 'workshops-dev'
$env:STAGE = 'dev'
$env:ALLOWED_ORIGIN = '*'

# Evita que credenciales reales prevalezcan sobre las credenciales temporales del emulador.
Remove-Item Env:AWS_ACCESS_KEY_ID, Env:AWS_SECRET_ACCESS_KEY, Env:AWS_SESSION_TOKEN, Env:AWS_PROFILE -ErrorAction SilentlyContinue

Write-Host 'Esta ventana apunta a AWS Emulator local (cuenta simulada 000000000000).'
Write-Host 'Verifica el destino con: aws sts get-caller-identity'
