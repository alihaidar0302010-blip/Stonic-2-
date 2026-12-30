@echo off
if not exist "%~dp0..\runtime\desktop\Stonic AI.exe" (
  echo Original desktop runtime is missing.
  pause
  exit /b 1
)
start "" /D "%~dp0..\runtime\desktop" "%~dp0..\runtime\desktop\Stonic AI.exe"
