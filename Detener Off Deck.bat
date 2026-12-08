@echo off
chcp 65001 >nul
title Off Deck
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe' or Name='cmd.exe'\" | Where-Object { $_.CommandLine -like '*agent\server.js*' -or $_.CommandLine -like '*run-hidden.bat*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host '  Off Deck detenido.' }"
echo.
pause
