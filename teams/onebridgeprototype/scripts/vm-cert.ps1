param([string]$fqdn, [string]$email, [string]$b64asset)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = 'C:\OneBridge\wacs'
New-Item -ItemType Directory -Force -Path $root | Out-Null
$zip = 'C:\OneBridge\wacs.zip'
$asset = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64asset))
Invoke-WebRequest -Uri $asset -OutFile $zip -UseBasicParsing
Expand-Archive -Path $zip -DestinationPath $root -Force
$wacs = Get-ChildItem $root -Recurse -Filter 'wacs.exe' | Select-Object -First 1 -ExpandProperty FullName

& $wacs --target manual --host $fqdn --validation selfhosting --store certificatestore --certificatestore My --accepttos --emailaddress $email --notaskscheduler 2>&1 | Out-String | Write-Output

$cert = Get-ChildItem Cert:\LocalMachine\My | Where-Object { $_.Subject -like "*$fqdn*" } | Sort-Object NotAfter -Descending | Select-Object -First 1
if ($cert) {
    Write-Output ("THUMBPRINT=" + $cert.Thumbprint)
    Write-Output ("NOTAFTER=" + $cert.NotAfter.ToString('o'))
} else {
    Write-Output "THUMBPRINT=NONE"
}
