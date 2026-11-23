@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PORT=8123"
set "URL=http://127.0.0.1:%PORT%/"

where node >nul 2>nul
if errorlevel 1 goto no_node

rem 服务已在运行时直接打开浏览器
call :probe
if not errorlevel 1 goto open

rem 以最小化窗口启动静态服务器，关闭该窗口即停止服务
start "知识库本地服务" /min node "%~dp0serve.mjs" %PORT%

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
echo [警告] 未检测到 Node.js，改为直接打开 index.html。
echo         部分交互功能可能需要本地服务器，建议先安装 Node.js。
start "" "%~dp0index.html"
timeout /t 3 >nul
exit /b 1

:failed
echo [错误] 本地服务器启动失败（端口 %PORT% 可能被占用）。
echo         可手动运行：node serve.mjs %PORT%
pause
exit /b 1
