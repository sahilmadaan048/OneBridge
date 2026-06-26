#requires -version 5
<#
.SYNOPSIS
  Streams the OneBridge bot's live activity (what it heard, the question, and its answer).
.EXAMPLE
  pwsh scripts/watch-bot.ps1
#>
param(
    [string]$BotHost = "onebridgebot8670.southeastasia.cloudapp.azure.com",
    [int]$IntervalSec = 2
)

$seen = New-Object 'System.Collections.Generic.HashSet[string]'
Write-Host "Watching https://$BotHost/activity  (Ctrl+C to stop)" -ForegroundColor Cyan
while ($true) {
    try {
        $r = Invoke-WebRequest -Uri "https://$BotHost/activity?count=100" -UseBasicParsing -TimeoutSec 15
        foreach ($raw in ($r.Content -split "`n")) {
            $line = $raw.Trim()
            if ($line -and $seen.Add($line)) {
                $color = switch -Regex ($line) {
                    '\[heard\]'    { 'Gray' }
                    '\[question\]' { 'Yellow' }
                    '\[answer\]'   { 'Green' }
                    '\[error\]'    { 'Red' }
                    '\[call\]'     { 'Cyan' }
                    default        { 'White' }
                }
                Write-Host $line -ForegroundColor $color
            }
        }
    }
    catch {
        Write-Host "(waiting for bot... $($_.Exception.Message))" -ForegroundColor DarkGray
    }
    Start-Sleep -Seconds $IntervalSec
}
