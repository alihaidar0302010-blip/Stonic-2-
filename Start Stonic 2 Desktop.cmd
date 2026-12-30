@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Desktop dependencies are missing. Run npm install first.
  pause
  exit /b 1
)
start "Stonic 2" "node_modules\electron\dist\electron.exe" "."
