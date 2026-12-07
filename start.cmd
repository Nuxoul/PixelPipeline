@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 没找到 Node.js，请先安装 Node 20 以上：https://nodejs.org & pause & exit /b 1)
node start.mjs
pause
