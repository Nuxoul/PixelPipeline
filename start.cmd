@echo off
chcp 65001 >nul
cd /d "%~dp0vfx"
where node >nul 2>nul || (echo 没找到 Node.js，请先安装 Node 20 以上：https://nodejs.org & pause & exit /b 1)
echo 技能特效工作台启动中，浏览器会自动打开；关掉这个窗口就停止。
echo 如果 4180 端口被占用，会换一个端口，以下面打印的地址为准。
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:4180/app/"
node vfx-studio/server.mjs
pause
