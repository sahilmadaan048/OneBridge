#!/usr/bin/env pwsh
# Builds the Teams app package (onebridge.zip) from the manifest folder.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$zipPath = Join-Path $root "onebridge.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
foreach ($f in 'manifest.json', 'color.png', 'outline.png') {
  $src = Join-Path $root "manifest/$f"
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $src, $f) | Out-Null
}
$zip.Dispose()
Write-Host "Created $zipPath"
