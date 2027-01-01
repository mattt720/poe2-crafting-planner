@echo off
title Crafting planner
pushd "%~dp0"
if not exist "planner\node.exe" goto packed
"planner\node.exe" --version >nul 2>&1 || goto blocked
echo.
echo   Opening the planner. That can take half a minute the first time, or when it gets a newer version.
"planner\node.exe" "planner\start.mjs" || goto failed
exit /b 0

:packed
echo.
echo   The planner isn't here. Unpack the whole zip first: right-click it and pick "Extract All...".
echo   Then open "Start planner" in the folder that makes.
echo   If you did that, something took a file away, most likely a virus scanner.
echo   Send a picture of this window to whoever sent you the planner.
echo.
pause
exit /b 1

:blocked
echo.
echo   Windows won't run planner\node.exe. This is what it says:
echo.
"planner\node.exe" --version
ver
echo   This PC: %PROCESSOR_ARCHITECTURE%
echo.
echo   Send a picture of this window to whoever sent you the planner.
echo.
pause
exit /b 1

:failed
echo.
echo   The planner didn't start. Send a picture of this window to whoever sent you the planner,
echo   with the report if it says there is one.
echo.
pause
exit /b 1
