@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Crear instalador Off Deck
where node >nul 2>nul
if errorlevel 1 (echo Necesitas Node.js 20 o superior: https://nodejs.org/& pause & exit /b 1)
if not exist node_modules\electron-builder\bin\electron-builder.js call npm install
if errorlevel 1 (pause & exit /b 1)
call npm run dist
if errorlevel 1 (pause & exit /b 1)
echo.
echo Instalador generado en la carpeta release.
pause
