if (Test-Path 'C:\OneBridge\logs\app.log') { Get-Content 'C:\OneBridge\logs\app.log' -Tail 60 } else { 'NO LOG' }
