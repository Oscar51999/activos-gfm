@echo off
chcp 65001 >nul
title Instalar Estacion NFC - Grupo Firme
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
echo.
pause
