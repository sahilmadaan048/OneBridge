param([string]$url)
$ErrorActionPreference = 'Stop'
$root = 'C:\OneBridge'
New-Item -ItemType Directory -Force -Path $root | Out-Null
$zip = Join-Path $root 'app.zip'
$app = Join-Path $root 'app'

# Download deployment package
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath $app -Force

# Open Windows Firewall for signaling (443), media (8445), ACME http-01 (80)
foreach ($p in 80,443,8445) {
    $name = "OneBridge-TCP-$p"
    if (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)) {
        New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Protocol TCP -LocalPort $p | Out-Null
    }
}

$exe = Join-Path $app 'Agent.Teams.exe'
Write-Output ("APP_PRESENT=" + (Test-Path $exe))
Write-Output ("FILES=" + (Get-ChildItem $app -File | Measure-Object).Count)
