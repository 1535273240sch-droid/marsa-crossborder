@echo off
setlocal
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings scripts\ai-install.mjs
) else (
  node --no-warnings scripts\ai-install.mjs
)
if errorlevel 1 echo Installation failed. Check your network and see the AI guide.
pause
