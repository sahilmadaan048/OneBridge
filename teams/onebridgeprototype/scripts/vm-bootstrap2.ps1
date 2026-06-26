param([string]$b64url)
$ErrorActionPreference = 'Stop'
$url = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64url))
$root = 'C:\OneBridge'
New-Item -ItemType Directory -Force -Path $root | Out-Null
$zip = Join-Path $root 'app.zip'
$app = Join-Path $root 'app'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath $app -Force
foreach ($p in 80,443,8445) {
    $name = "OneBridge-TCP-$p"
    if (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $p | Out-Null
    }
}
$exe = Join-Path $app 'Agent.Teams.exe'
Write-Output ("ZIP_MB=" + [math]::Round((Get-Item $zip).Length/1MB,1))
Write-Output ("APP_PRESENT=" + (Test-Path $exe))
Write-Output ("FILES=" + (Get-ChildItem $app -File | Measure-Object).Count)
