# Diagnóstico del lector NFC · escribe diagnostico.txt junto a este archivo
$sal = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) 'diagnostico.txt'
& {
  '=== Fecha'; Get-Date
  '=== Windows'; (Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, OSArchitecture | Format-List | Out-String)
  '=== Servicios'; Get-Service SCardSvr, ScDeviceEnum, CertPropSvc -EA SilentlyContinue | Select-Object Name, Status, StartType | Format-Table -AutoSize | Out-String -Width 300
  '=== Dispositivos USB/HID conectados'
  Get-PnpDevice -PresentOnly -EA SilentlyContinue | Where-Object { $_.InstanceId -match '^(USB|HID|SWD\\SCDEVICEENUM)' } |
    Sort-Object Class | Select-Object Status, Class, FriendlyName, InstanceId | Format-Table -AutoSize | Out-String -Width 400
  '=== Dispositivos con problema'
  Get-PnpDevice -PresentOnly -EA SilentlyContinue | Where-Object { $_.Status -ne 'OK' } | ForEach-Object {
    $pc = (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName DEVPKEY_Device_ProblemCode -EA SilentlyContinue).Data
    $hw = ((Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName DEVPKEY_Device_HardwareIds -EA SilentlyContinue).Data) -join ' ; '
    "$($_.Status) | $($_.Class) | $($_.FriendlyName) | problema=$pc | $($_.InstanceId) | $hw"
  }
  '=== Lectores de tarjeta (Windows)'
  Get-PnpDevice -Class SmartCardReader -EA SilentlyContinue | Select-Object Status, FriendlyName, InstanceId | Format-Table -AutoSize | Out-String -Width 400
  '=== Drivers de lector instalados'
  Get-CimInstance Win32_PnPSignedDriver -EA SilentlyContinue | Where-Object { $_.DeviceClass -match 'SMARTCARD' -or $_.HardWareID -match 'VID_072F' } |
    Select-Object DeviceName, DriverVersion, DriverProviderName, InfName, HardWareID | Format-List | Out-String -Width 400
  '=== USB conectados alguna vez (no presentes ahora)'
  Get-PnpDevice -EA SilentlyContinue | Where-Object { -not $_.Present -and $_.InstanceId -match '^USB\\VID' } |
    Select-Object Status, Class, FriendlyName, InstanceId | Format-Table -AutoSize | Out-String -Width 400
  '=== Python ve lectores'
  try { & py -3 -c "from smartcard.System import readers; print(readers())" 2>&1 } catch { "py: $_" }
} *>&1 | Out-File -Encoding utf8 -Width 400 $sal
Write-Host "Listo: $sal"
