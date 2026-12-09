# Desinstala la Estación NFC · Grupo Firme
$dest = Join-Path $env:LOCALAPPDATA 'GrupoFirme\EstacionNFC'
$nombre = 'Estación NFC'
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' or Name='python.exe'" -EA SilentlyContinue |
  Where-Object { $_.CommandLine -match 'estacion_nfc' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }
$lnk = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) "$nombre.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "Grupo Firme\$nombre.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Startup')) "$nombre.lnk")
)
$lnk | Where-Object { Test-Path $_ } | Remove-Item -Force
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EstacionNFC-GrupoFirme' -Recurse -Force -EA SilentlyContinue
Remove-Item $dest -Recurse -Force -EA SilentlyContinue
Write-Host 'Estación NFC desinstalada.'
Start-Sleep 2
