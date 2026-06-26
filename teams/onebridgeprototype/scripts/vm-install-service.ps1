$ErrorActionPreference = 'Stop'
$task = 'OneBridgeAgent'
$exe = 'C:\OneBridge\app\Agent.Teams.exe'
$log = 'C:\OneBridge\logs'
New-Item -ItemType Directory -Force -Path $log | Out-Null

# Stop any running instance and existing task
Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false -ErrorAction SilentlyContinue
Get-Process Agent.Teams -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

$cmd = "& '$exe' *>> '$log\app.log'"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -Command `"$cmd`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $settings | Out-Null
Start-ScheduledTask -TaskName $task
Start-Sleep -Seconds 20

$state = (Get-ScheduledTask -TaskName $task).State
$proc = (Get-Process Agent.Teams -ErrorAction SilentlyContinue | Measure-Object).Count
$l443 = (Get-NetTCPConnection -State Listen -LocalPort 443 -ErrorAction SilentlyContinue | Measure-Object).Count
$l8445 = (Get-NetTCPConnection -State Listen -LocalPort 8445 -ErrorAction SilentlyContinue | Measure-Object).Count
Write-Output "TASK_STATE=$state"
Write-Output "PROC_COUNT=$proc"
Write-Output "LISTEN_443=$l443"
Write-Output "LISTEN_8445=$l8445"
Write-Output "----- app.log (tail) -----"
if (Test-Path "$log\app.log") { Get-Content "$log\app.log" -Tail 25 }
