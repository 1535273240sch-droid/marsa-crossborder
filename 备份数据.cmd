@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings "scripts\backup.mjs"
) else (
  node.exe --no-warnings "scripts\backup.mjs"
)
pause
popd
endlocal
