@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
title Estacion NFC (solo leer) - Grupo Firme
cd /d "%~dp0"
python estacion_nfc.py --leer
pause
