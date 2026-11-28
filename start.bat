@echo off
setlocal
cd /d "%~dp0"

set "PORT=8123"
set "URL=http://127.0.0.1:%PORT%/"

where node >nul 2>nul
if errorlevel 1 goto no_node

rem If the server is already running, just open the browser.
call :probe
if not errorlevel 1 goto open

rem Start the static server in a minimized window; close that window to stop it.
start "KB Local Server" /min node "%~dp0serve.mjs" %PORT%

set /a tries=0
:wait
call :probe
if not errorlevel 1 goto open
set /a tries+=1
if %tries% GEQ 15 goto failed
ping -n 2 127.0.0.1 >nul
goto wait

:probe
powershell -NoProfile -Command "try { if ((Invoke-WebRequest -Uri '%URL%' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { exit 0 } } catch {}; exit 1"
exit /b %errorlevel%

:open
start "" "%URL%"
exit /b 0

:no_node
echo [ERROR] Node.js not found.
echo         runtime.html and 3d/ need a local static server, so file:// cannot open them.
echo         Install Node.js from https://nodejs.org/ and run this script again.
pause
exit /b 1

:failed
echo [ERROR] Local server failed to start (port %PORT% may be in use).
echo         You can run manually: node serve.mjs %PORT%
pause
exit /b 1
