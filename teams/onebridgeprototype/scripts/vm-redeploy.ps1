# OneBridge bot redeploy — downloads the new app.zip and extracts it, PRESERVING the existing
# appsettings.json on the VM (which holds the real bot/Speech/AOAI/Translator secrets).
# Expects $b64url to be set (base64 of a SAS download URL) before this script body runs.
$ErrorActionPreference = 'Stop'
$url = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64url))
$root = 'C:\OneBridge'
$zip = Join-Path $root 'app.zip'
$app = Join-Path $root 'app'
$cfg = Join-Path $app 'appsettings.json'
$bak = Join-Path $root 'appsettings.preserve.json'
New-Item -ItemType Directory -Force -Path $root | Out-Null
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# 1. Preserve the live configuration (secrets) before wiping the app folder.
if (Test-Path $cfg) { Copy-Item $cfg $bak -Force }

# 2. Download the new package.
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

# 3. Stop the running bot so its files are unlocked.
schtasks /End /TN OneBridgeAgent 2>$null | Out-Null
for ($i = 0; $i -lt 6; $i++) {
    Get-Process Agent.Teams -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
}

# 4. Replace the app folder with the new build.
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath $app -Force

# 5. Restore the preserved configuration over the placeholder appsettings.json.
if (Test-Path $bak) { Copy-Item $bak $cfg -Force }

$exe = Join-Path $app 'Agent.Teams.exe'
Write-Output ("ZIP_MB=" + [math]::Round((Get-Item $zip).Length / 1MB, 1))
Write-Output ("APP_PRESENT=" + (Test-Path $exe))
Write-Output ("CFG_RESTORED=" + (Test-Path $cfg))
Write-Output ("FILES=" + (Get-ChildItem $app -File | Measure-Object).Count)
