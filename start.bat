@echo off
rem Dopamine: double-click to run. The first time, it installs everything it needs, then starts.
rem Leave this window open while you use Dopamine. Press Ctrl+C here to stop it.
title Dopamine
cd /d "%~dp0"

if not exist "backend\.venv\Scripts\python.exe" goto install
if not exist "frontend\dist\index.html" goto install
goto run

:install
echo First run: installing everything Dopamine needs. This takes a few minutes.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
if errorlevel 1 (
  echo.
  echo Setup did not finish. Read the messages above, fix the problem, and run this file again.
  pause
  exit /b 1
)

:run
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
echo.
echo Dopamine has stopped.
pause
