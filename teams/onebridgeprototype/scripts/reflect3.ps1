$base = "$env:USERPROFILE\.nuget\packages"
$index = @{}
Get-ChildItem $base -Recurse -Filter *.dll -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.FullName -match '\\lib\\(net6|net7|net8|netstandard2\.0)') {
        $n = $_.BaseName
        if (-not $index.ContainsKey($n)) { $index[$n] = $_.FullName }
    }
}
[System.AppDomain]::CurrentDomain.add_AssemblyResolve({
    param($s, $e)
    $name = ($e.Name -split ',')[0]
    if ($index.ContainsKey($name)) { return [System.Reflection.Assembly]::LoadFrom($index[$name]) }
    return $null
})
$names = @('Microsoft.Graph.Communications.Calls','Microsoft.Graph.Communications.Calls.Media','Microsoft.Graph.Communications.Client','Microsoft.Graph.Communications.Common','Microsoft.Graph.Communications.Core','Microsoft.Graph')
$asms = @()
foreach ($t in $names) { if ($index.ContainsKey($t)) { $asms += [System.Reflection.Assembly]::LoadFrom($index[$t]) } }
function DumpType($full) {
    foreach ($a in $asms) {
        $t = $a.GetType($full)
        if ($t) {
            Write-Host "==== $full (base $($t.BaseType.Name)) ===="
            $t.GetProperties() | ForEach-Object { Write-Host "  $($_.PropertyType.Name) $($_.Name)" }
            return
        }
    }
    Write-Host "$full : NOT FOUND"
}
DumpType 'Microsoft.Graph.Models.JoinMeetingIdMeetingInfo'
