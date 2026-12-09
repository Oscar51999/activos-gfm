# Instalador de la Estación NFC · Grupo Firme (Departamento de TICS) · Oscar Cota Latorre
$ErrorActionPreference = 'Stop'
$origen = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest   = Join-Path $env:LOCALAPPDATA 'GrupoFirme\EstacionNFC'
$nombre = 'Estación NFC'

function Titulo($t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }

function Buscar-Python {
  $c = @()
  try { $p = (& py -3 -c "import sys;print(sys.executable)" 2>$null); if ($p) { $c += $p.Trim() } } catch {}
  try { $p = (& python -c "import sys;print(sys.executable)" 2>$null); if ($p -and $p -notmatch 'WindowsApps') { $c += $p.Trim() } } catch {}
  $c += Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe", "$env:ProgramFiles\Python3*\python.exe" -EA SilentlyContinue |
        Sort-Object FullName -Descending | ForEach-Object FullName
  $c | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}

Write-Host '==============================================================' -ForegroundColor DarkCyan
Write-Host "  Instalando $nombre · Sistema de activos Grupo Firme"
Write-Host '==============================================================' -ForegroundColor DarkCyan

Titulo 'Python'
$py = Buscar-Python
if (-not $py) {
  Write-Host 'No hay Python; instalándolo (puede tardar unos minutos)...'
  winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
  $py = Buscar-Python
}
if (-not $py) { throw 'No se pudo instalar Python. Instálalo desde python.org y vuelve a ejecutar este instalador.' }
Write-Host "OK: $py"
$pyw = Join-Path (Split-Path $py) 'pythonw.exe'
if (-not (Test-Path $pyw)) { $pyw = $py }

Titulo 'Componentes del lector'
& $py -m pip install --disable-pip-version-check -q --upgrade pyscard pynput pyperclip
if ($LASTEXITCODE -ne 0) { & $py -m pip install --disable-pip-version-check -q --user --upgrade pyscard pynput pyperclip }
& $py -c "import smartcard, pynput, pyperclip, tkinter; print('OK: componentes listos')"
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar los componentes (pyscard, pynput, pyperclip).' }

Titulo 'Copiando el programa'
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' or Name='python.exe'" -EA SilentlyContinue |
  Where-Object { $_.CommandLine -match 'estacion_nfc' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }
New-Item -ItemType Directory -Force -Path $dest | Out-Null
foreach ($f in 'estacion_nfc.pyw', 'estacion_nfc.ico', 'desinstalar.ps1') { Copy-Item (Join-Path $origen $f) $dest -Force }
Write-Host "OK: $dest"

Titulo 'Accesos directos'
$ws = New-Object -ComObject WScript.Shell
function Acceso($ruta) {
  $s = $ws.CreateShortcut($ruta)
  $s.TargetPath = $pyw
  $s.Arguments = '"' + (Join-Path $dest 'estacion_nfc.pyw') + '"'
  $s.WorkingDirectory = $dest
  $s.IconLocation = (Join-Path $dest 'estacion_nfc.ico') + ',0'
  $s.Description = 'Lector y grabador de stickers NFC para el sistema de activos de Grupo Firme'
  $s.Save()
}
$escritorio = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Grupo Firme'
New-Item -ItemType Directory -Force -Path $menu | Out-Null
Acceso (Join-Path $escritorio "$nombre.lnk")
Acceso (Join-Path $menu "$nombre.lnk")
Write-Host 'OK: en el Escritorio y en el menú Inicio (Grupo Firme)'

$inicio = Join-Path ([Environment]::GetFolderPath('Startup')) "$nombre.lnk"
$r = Read-Host '¿Abrirlo automáticamente al prender la PC? (S/N)'
if ($r -match '^[sS]') { Acceso $inicio; Write-Host 'OK: se abrirá al iniciar Windows' }
elseif (Test-Path $inicio) { Remove-Item $inicio -Force }

# Aparece en Configuración > Aplicaciones para poder desinstalarlo
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\EstacionNFC-GrupoFirme'
New-Item -Path $reg -Force | Out-Null
Set-ItemProperty $reg DisplayName 'Estación NFC · Grupo Firme'
Set-ItemProperty $reg DisplayVersion '1.0'
Set-ItemProperty $reg Publisher 'Grupo Firme · Departamento de TICS'
Set-ItemProperty $reg DisplayIcon (Join-Path $dest 'estacion_nfc.ico')
Set-ItemProperty $reg InstallLocation $dest
Set-ItemProperty $reg UninstallString ('powershell -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dest 'desinstalar.ps1') + '"')
Set-ItemProperty $reg NoModify 1 -Type DWord
Set-ItemProperty $reg NoRepair 1 -Type DWord

Titulo 'Listo'
Write-Host "$nombre quedó instalada. Se abrirá ahora; después búscala en el Escritorio." -ForegroundColor Green
Start-Process $pyw -ArgumentList ('"' + (Join-Path $dest 'estacion_nfc.pyw') + '"') -WorkingDirectory $dest
