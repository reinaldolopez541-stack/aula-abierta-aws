param(
  [Parameter(Mandatory = $true)][ValidateSet('dev','prod')][string]$Stage,
  [string]$Region = 'us-east-1',
  [string]$Profile = ''
)
$ErrorActionPreference = 'Stop'
$stack = "workshops-$Stage"
$profileArgs = @()
if ($Profile) { $profileArgs = @('--profile', $Profile) }
$stackJson = & aws cloudformation describe-stacks --stack-name $stack --region $Region @profileArgs --output json
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron leer los outputs del stack. Comprueba el nombre, la región y el perfil AWS.' }
$outputs = ($stackJson | ConvertFrom-Json).Stacks[0].Outputs
function Get-Output([string]$Key) {
  $entry = $outputs | Where-Object OutputKey -eq $Key | Select-Object -First 1
  if (-not $entry) { throw "Falta el output $Key en el stack $stack." }
  return $entry.OutputValue
}
$config = @"
window.APP_CONFIG = {
  apiUrl: '$(Get-Output 'FrontendUrl')/api',
  region: '$(Get-Output 'UserPoolRegion')',
  userPoolId: '$(Get-Output 'UserPoolId')',
  clientId: '$(Get-Output 'UserPoolClientId')'
};
"@
$configPath = Join-Path $PSScriptRoot 'frontend/config.js'
Set-Content -LiteralPath $configPath -Value $config -Encoding utf8
& aws s3 sync (Join-Path $PSScriptRoot 'frontend') "s3://$(Get-Output 'FrontendBucket')" --delete --region $Region @profileArgs
if ($LASTEXITCODE -ne 0) { throw 'Falló la sincronización de los archivos estáticos.' }
$distributionId = Get-Output 'FrontendDistributionId'
& aws cloudfront create-invalidation --distribution-id $distributionId --paths '/*' @profileArgs
if ($LASTEXITCODE -ne 0) { throw 'No se pudo invalidar la caché de CloudFront.' }
Write-Host "Frontend desplegado: $(Get-Output 'FrontendUrl')"
