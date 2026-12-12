@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings "scripts\lifecycle.mjs"
) else (
  node.exe --no-warnings "scripts\lifecycle.mjs"
)
if errorlevel 1 pause
popd
endlocal
