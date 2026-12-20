@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
if exist "runtime\node.exe" (
  "runtime\node.exe" --no-warnings "scripts\check-noon-setup.mjs"
) else (
  node.exe --no-warnings "scripts\check-noon-setup.mjs"
)
set "checkResult=%ERRORLEVEL%"
pause
popd
exit /b %checkResult%
