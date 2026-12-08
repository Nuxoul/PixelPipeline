@echo off
chcp 65001 >nul
rem 编出 像素工作台.exe，放在工作台的文件夹里。用的是 Windows 自带的编译器，不用装东西。
setlocal
cd /d "%~dp0"
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (echo 没有找到 .NET Framework 4 的 csc.exe & exit /b 1)
"%CSC%" /nologo /target:winexe /optimize+ /codepage:65001 /utf8output /win32icon:app.ico /win32manifest:app.manifest /resource:app.ico,app.ico /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /out:"..\..\像素工作台.exe" launcher.cs
if errorlevel 1 (echo 没编成。工作台正开着的话，先在右下角图标上「退出」，再来一次。& exit /b 1)
echo 好了：像素工作台.exe
