@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Off Deck Desktop
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Necesitas Node.js 20 o superior.
  echo  Descargalo desde https://nodejs.org/
  echo.
  pause
  exit /b 1
)
if not exist node_modules\electron\dist\electron.exe (
  echo Instalando dependencias de Off Deck Desktop. Esto solo se hace la primera vez...
  call npm install
  if errorlevel 1 (echo Error instalando dependencias.& pause & exit /b 1)
)
call npm start
if errorlevel 1 pause
