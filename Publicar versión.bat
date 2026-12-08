@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Publicar version de Off Deck
where node >nul 2>nul
if errorlevel 1 (echo Necesitas Node.js 20 o superior: https://nodejs.org/& pause & exit /b 1)
echo Instalando dependencias...
call npm install
if errorlevel 1 (pause & exit /b 1)
echo Creando el instalador...
call npm run dist
if errorlevel 1 (pause & exit /b 1)
call npm run release
pause
