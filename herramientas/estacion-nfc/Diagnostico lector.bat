@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnostico.ps1"
echo Ya puedes cerrar esta ventana.
timeout /t 5 >nul
