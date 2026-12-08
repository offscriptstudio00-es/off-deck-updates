@echo off
chcp 65001 >nul
title Off Deck
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   No encuentro Node.js. Instalalo desde https://nodejs.org y vuelve a probar.
  echo.
  pause
  exit /b
)
set "VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Off Deck.vbs"
> "%VBS%" echo Set sh = CreateObject("WScript.Shell")
>> "%VBS%" echo sh.CurrentDirectory = "%~dp0"
>> "%VBS%" echo sh.Run "cmd /c agent\run-hidden.bat", 0, False
echo.
echo   Listo: Off Deck se abrira solo (sin ventana) cada vez que enciendas el PC.
echo   Lo arranco ahora tambien en segundo plano...
start "" wscript.exe "%VBS%"
timeout /t 3 >nul
start "" http://localhost:7420/pc.html
echo.
echo   Para el PIN y las direcciones: http://localhost:7420/pc.html
echo.
pause
