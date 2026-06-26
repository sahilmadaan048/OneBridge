$ErrorActionPreference = 'Stop'
$rg = 'OneBridgeBot'; $vm = 'onebridge-vm'
$script = "if (Test-Path 'C:\OneBridge\logs\app.log') { Get-Content 'C:\OneBridge\logs\app.log' -Tail 60 } else { 'NO LOG' }"
Set-Content -Path "$PSScriptRoot\tail.ps1" -Value $script -Encoding UTF8
$out = az vm run-command invoke -g $rg -n $vm --command-id RunPowerShellScript --scripts "@$PSScriptRoot/tail.ps1" -o json | ConvertFrom-Json
Write-Output $out.value[0].message
