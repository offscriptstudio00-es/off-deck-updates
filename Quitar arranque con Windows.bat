@echo off
chcp 65001 >nul
title Off Deck
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Off Deck.vbs" 2>nul
echo.
echo   Off Deck ya no se abrira al encender el PC.
echo   (Si esta funcionando ahora, usa "Detener Off Deck.bat".)
echo.
pause
