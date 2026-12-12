@echo off
cd /d "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings scripts\sandbox.mjs
) else (
  node --no-warnings scripts\sandbox.mjs
)
if errorlevel 1 pause
