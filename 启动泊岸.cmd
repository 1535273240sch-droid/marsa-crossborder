@echo off
setlocal
chcp 65001 >nul
set "NO_PROXY=127.0.0.1,localhost,::1,%NO_PROXY%"
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --use-env-proxy --no-warnings "scripts\launcher.mjs" %*
) else (
  node.exe --use-env-proxy --no-warnings "scripts\launcher.mjs" %*
)
if errorlevel 1 pause
popd
endlocal
