@echo off
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
title Estacion NFC - Grupo Firme
cd /d "%~dp0"
python estacion_nfc.py
pause
