@echo off
cd /d "%~dp0.."
set OFFDECK_LOOP=1
:loop
node agent\server.js
if %errorlevel%==75 goto loop
