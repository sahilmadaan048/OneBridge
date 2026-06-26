$ErrorActionPreference = 'Continue'
$app = 'C:\OneBridge\app'
$exe = Join-Path $app 'Agent.Teams.exe'
$log = 'C:\OneBridge\logs'
New-Item -ItemType Directory -Force -Path $log | Out-Null
$out = Join-Path $log 'startup.out.log'
$err = Join-Path $log 'startup.err.log'
Get-Process Agent.Teams -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$p = Start-Process -FilePath $exe -WorkingDirectory $app -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 25
$alive = -not $p.HasExited
$listen443 = (Get-NetTCPConnection -State Listen -LocalPort 443 -ErrorAction SilentlyContinue | Measure-Object).Count
$listen8445 = (Get-NetTCPConnection -State Listen -LocalPort 8445 -ErrorAction SilentlyContinue | Measure-Object).Count
Write-Output "PROCESS_ALIVE=$alive"
Write-Output "LISTEN_443=$listen443"
Write-Output "LISTEN_8445=$listen8445"
Write-Output "----- STDOUT (tail) -----"
if (Test-Path $out) { Get-Content $out -Tail 40 }
Write-Output "----- STDERR (tail) -----"
if (Test-Path $err) { Get-Content $err -Tail 40 }
Get-Process Agent.Teams -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
