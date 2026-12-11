# Скачивает Rhubarb Lip Sync (MIT) в tools/bin/rhubarb — только внутрь gleof-studio, систему не трогает.
# Удаление: Remove-Item -Recurse tools\bin\rhubarb
# -Dest: другая папка (короткий путь или другой диск), тогда задайте GLEOF_RHUBARB=<путь к rhubarb.exe>
param([string]$Version = "1.14.0", [string]$Dest = "")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dest = if ($Dest) { $Dest } else { Join-Path $root "tools\bin\rhubarb" }
$url = "https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v$Version/Rhubarb-Lip-Sync-$Version-Windows.zip"
$zip = Join-Path $env:TEMP "rhubarb-$Version.zip"
Write-Host "Скачиваю $url"
Invoke-WebRequest -Uri $url -OutFile $zip
New-Item -ItemType Directory -Force $dest | Out-Null
Expand-Archive -Path $zip -DestinationPath $dest -Force
Remove-Item $zip
$exe = Get-ChildItem $dest -Recurse -Filter rhubarb.exe | Select-Object -First 1
& $exe.FullName --version
Write-Host "Готово: $($exe.FullName). gleof audio найдёт его сам."
