param([Parameter(Mandatory = $true)][string]$ApiUrl)
$ErrorActionPreference = 'Stop'
$uri = "$($ApiUrl.TrimEnd('/'))/workshops"
$result = Invoke-RestMethod -Method Get -Uri $uri -TimeoutSec 20
if ($null -eq $result.items) { throw 'La API respondió, pero falta la propiedad items.' }
Write-Host "Smoke test correcto: GET $uri devolvió $($result.items.Count) taller(es)."
