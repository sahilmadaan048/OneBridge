# Appended to vm-redeploy.ps1 on the VM: merge the new feature flags + speech tuning into the
# preserved live appsettings.json, then restart the bot and report status.
$cfgPath = 'C:\OneBridge\app\appsettings.json'
try {
  $j = Get-Content $cfgPath -Raw | ConvertFrom-Json
  $j | Add-Member -NotePropertyName Features -NotePropertyValue ([pscustomobject]@{ StreamingTranslation = $true; BotNeuralAudio = $true; LiveTranscriptToAgents = $true; HubAuth = $false }) -Force
  $j | Add-Member -NotePropertyName Hub -NotePropertyValue ([pscustomobject]@{ TokenSigningKey = ''; RequireAuth = $false }) -Force
  if ($j.Speech) {
    $j.Speech | Add-Member -NotePropertyName TranslationMode -NotePropertyValue 'recognizer' -Force
    $j.Speech | Add-Member -NotePropertyName SpeakDelivery -NotePropertyValue 'both' -Force
    $j.Speech | Add-Member -NotePropertyName SilenceTimeoutMs -NotePropertyValue 600 -Force
  }
  ($j | ConvertTo-Json -Depth 12) | Set-Content $cfgPath -Encoding UTF8
  Write-Output 'CONFIG_MERGED=True'
}
catch { Write-Output ('CONFIG_MERGE_ERR=' + $_.Exception.Message) }

# Restart the bot (the task is already registered; redeploy stopped it).
Start-ScheduledTask -TaskName OneBridgeAgent
Start-Sleep -Seconds 25
Write-Output ('PROC=' + ((Get-Process Agent.Teams -ErrorAction SilentlyContinue | Measure-Object).Count))
Write-Output ('LISTEN_443=' + ((Get-NetTCPConnection -State Listen -LocalPort 443 -ErrorAction SilentlyContinue | Measure-Object).Count))
Write-Output ('LISTEN_8445=' + ((Get-NetTCPConnection -State Listen -LocalPort 8445 -ErrorAction SilentlyContinue | Measure-Object).Count))
if (Test-Path 'C:\OneBridge\logs\app.log') { Write-Output '----- app.log tail -----'; Get-Content 'C:\OneBridge\logs\app.log' -Tail 20 }
