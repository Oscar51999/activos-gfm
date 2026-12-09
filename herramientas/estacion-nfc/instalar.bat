@echo off
chcp 65001 >nul
echo Instalando lo que necesita la Estacion NFC...
where python >nul 2>nul || (
  echo No tienes Python. Se instalara ahora.
  winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
  echo.
  echo Cierra esta ventana y vuelve a abrir instalar.bat
  pause
  exit /b
)
python -m pip install --upgrade pip
python -m pip install pyscard pynput pyperclip
echo.
echo Listo. Ahora abre "iniciar.bat".
pause
