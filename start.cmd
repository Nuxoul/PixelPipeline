@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "runtime\node.exe" set "NODE=%~dp0runtime\node.exe"
if "%NODE%"=="node" where node >nul 2>nul || (echo 没找到 Node.js，请先安装 Node 20 以上：https://nodejs.org & pause & exit /b 1)
"%NODE%" start.mjs
pause
