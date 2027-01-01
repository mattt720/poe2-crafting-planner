@echo off
title Crafting planner: report
pushd "%~dp0"
if not exist "planner\node.exe" goto failed
"planner\node.exe" "planner\start.mjs" --report || goto failed
echo   It's in this folder. Look through it if you like, and send it to whoever sent you the planner.
echo.
pause
exit /b 0

:failed
echo.
echo   The report couldn't be made. Send a picture of this window to whoever sent you the planner.
echo.
pause
exit /b 1
