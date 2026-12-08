@echo off
title Off Deck
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   No encuentro Node.js. Instalalo desde https://nodejs.org ^(version LTS^) y vuelve a abrir este archivo.
  echo.
  pause
  exit /b
)
set OFFDECK_LOOP=1
:loop
node agent\server.js
if %errorlevel%==75 goto loop
pause
