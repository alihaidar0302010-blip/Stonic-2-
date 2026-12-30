@echo off
cd /d "%~dp0"
start "Stonic 2 local server" /min "extensions\node.exe" "preview.cjs" 9132
start "" "http://127.0.0.1:9132/"
