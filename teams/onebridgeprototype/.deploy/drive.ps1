$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot\..
$acct = 'onebridge340529'; $rg = 'OneBridgeBot'; $vm = 'onebridge-vm'

Write-Host '== getting storage key =='
$key = az storage account keys list -n $acct -g $rg --query "[0].value" -o tsv

Write-Host '== ensuring container + uploading app.zip =='
az storage container create --account-name $acct --account-key $key -n deploy -o none
az storage blob upload --account-name $acct --account-key $key -c deploy -n app.zip -f .deploy\app.zip --overwrite -o none

Write-Host '== generating SAS =='
$exp = (Get-Date).ToUniversalTime().AddHours(2).ToString('yyyy-MM-ddTHH:mmZ')
$sas = az storage blob generate-sas --account-name $acct --account-key $key -c deploy -n app.zip --permissions r --expiry $exp --https-only --full-uri -o tsv
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($sas))

Write-Host '== assembling VM script =='
$redeploy = Get-Content .\scripts\vm-redeploy.ps1 -Raw
$merge = Get-Content .\.deploy\vm-merge.ps1 -Raw
$full = "`$b64url = '$b64'`r`n" + $redeploy + "`r`n" + $merge
Set-Content -Path .\.deploy\vmdeploy.ps1 -Value $full -Encoding UTF8

Write-Host '== invoking Run Command on the VM (this can take 1-2 min) =='
$out = az vm run-command invoke -g $rg -n $vm --command-id RunPowerShellScript --scripts "@.deploy/vmdeploy.ps1" -o json | ConvertFrom-Json
$msg = $out.value[0].message
Set-Content -Path .\.deploy\result.txt -Value $msg -Encoding UTF8
Write-Host '== RUN COMMAND OUTPUT =='
Write-Output $msg
