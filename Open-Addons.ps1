param([Parameter(Mandatory=$true)][string]$RustyFiles)
$ErrorActionPreference='Stop'
$zip=Get-Item -LiteralPath (Join-Path $PSScriptRoot 'rustyicons-0.5.0-x64.zip')
$exe=Get-Item -LiteralPath $RustyFiles
if ((Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash -ne (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256.txt') -Raw).Trim()){throw 'Package checksum mismatch'}
$entry=@{
 id='rustyicons'
 name='Rusty Icons'
 version='0.5.0'
 license='MIT'
 by='community'
 author='Rusty Icons'
 source=''
 experimental=$true
 uninstall='--uninstall'
 summary='Browse icon packs and customize Explorer icons.'
 files=@{x64=@{url=$zip.FullName;sha256=(Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash;size=$zip.Length}}
}
$manifest=Join-Path $PSScriptRoot 'local-addons.json'
[IO.File]::WriteAllText($manifest,(@{addons=@($entry)}|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
$old=$env:RUSTYFILES_ADDONS_MANIFEST
try{
 $env:RUSTYFILES_ADDONS_MANIFEST=$manifest
 Start-Process -FilePath $exe.FullName -ArgumentList '--settings=addons'
}finally{$env:RUSTYFILES_ADDONS_MANIFEST=$old}
