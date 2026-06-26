#requires -version 5
<#
.SYNOPSIS
  Tells the OneBridge meeting bot to join a Teams meeting.
.EXAMPLE
  pwsh scripts/join-meeting.ps1 "https://teams.microsoft.com/meet/26475162888382?p=UvdVtVKF2HF9HGg1eW"
#>
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$JoinUrl,

    [string]$BotHost = "onebridgebot8670.southeastasia.cloudapp.azure.com"
)

$body = @{ joinUrl = $JoinUrl } | ConvertTo-Json -Compress
try {
    $r = Invoke-WebRequest -Uri "https://$BotHost/joinCall" -Method Post -ContentType "application/json" -Body $body -UseBasicParsing -TimeoutSec 60
    Write-Host "Joined. $($r.Content)" -ForegroundColor Green
}
catch {
    $resp = $_.Exception.Response
    if ($resp) {
        $sr = New-Object IO.StreamReader($resp.GetResponseStream())
        Write-Host "Failed (HTTP $([int]$resp.StatusCode)): $($sr.ReadToEnd())" -ForegroundColor Red
    }
    else {
        Write-Host "Failed: $($_.Exception.Message)" -ForegroundColor Red
    }
}
