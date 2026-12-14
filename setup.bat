@echo off
rem Dopamine: install or reinstall everything it needs. Add -SQLite to skip PostgreSQL.
title Dopamine setup
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
echo.
if errorlevel 1 (echo Setup did not finish. Read the messages above.) else (echo Done. Double-click start.bat to run Dopamine.)
pause
