@echo off
REM ============================================================
REM  Hawa Engine - Build PC installer (Windows)
REM  نفس اللي بيحصل في الريليس: ملفات تتبع الإيد + ملف التنصيب
REM  Output: release\HawaEngine Setup *.exe
REM ============================================================
setlocal EnableExtensions
cd /d "%~dp0"
chcp 65001 >nul 2>&1
title Hawa Engine - Build PC

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Hand-tracking models...
if not exist "vendor\mediapipe\hand_landmarker.task" (
  call "%~dp0GET_HAND_MODELS.bat"
  if errorlevel 1 (
    echo [ERROR] Could not download hand-tracking models. Check internet connection.
    pause
    exit /b 1
  )
) else (
  echo        already present, skipping
)

echo [2/3] Installing packages...
call npm.cmd install --no-fund --no-audit
if errorlevel 1 (
  echo [ERROR] npm install failed. Check internet connection and try again.
  pause
  exit /b 1
)

echo [3/3] Building installer...
call npm.cmd run dist
if errorlevel 1 (
  echo.
  echo [ERROR] BUILD FAILED. Read the messages above.
  pause
  exit /b 1
)

echo.
echo ================================
echo   SUCCESS — installer is in release\
echo ================================
if exist release explorer release
pause
exit /b 0
