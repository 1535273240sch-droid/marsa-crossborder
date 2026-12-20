@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings "scripts\check-discussions.mjs"
) else (
  node.exe --no-warnings "scripts\check-discussions.mjs"
)
set "checkResult=%ERRORLEVEL%"
pause
popd
exit /b %checkResult%
