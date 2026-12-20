@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo   Flow Watex - LAN Server
echo ============================================
echo.
echo Available LAN IPv4 addresses on this machine:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
    for /f "tokens=* delims= " %%b in ("%%a") do echo   http://%%b:5084
)
echo.
echo Local access: http://localhost:5084
echo Press Ctrl+C to stop the server.
echo ============================================
echo.

if exist "%~dp0Flow.Api.exe" (
    "%~dp0Flow.Api.exe" --urls http://0.0.0.0:5084
) else if exist "%~dp0lan-release\Flow.Api.exe" (
    "%~dp0lan-release\Flow.Api.exe" --urls http://0.0.0.0:5084
) else (
    echo ERROR: Flow.Api.exe not found. Run publish-lan.ps1 first.
    pause
    exit /b 1
)
