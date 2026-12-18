# Start the workforce when you log in.  Undo with:  .\autostart.ps1 -Off
param([switch]$Off)
$link = Join-Path ([Environment]::GetFolderPath("Startup")) "workforce.lnk"
if ($Off) { if (Test-Path $link) { Remove-Item -LiteralPath $link }; Write-Host "Auto-start off"; return }
$python = (Get-Command python -ErrorAction Stop).Source
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = $python
$s.Arguments = "-m workforce.cli serve"
$s.WorkingDirectory = $PSScriptRoot
$s.WindowStyle = 7   # minimised
$s.Save()
Write-Host "Will start at next login. Start now with: python -m workforce.cli serve"
