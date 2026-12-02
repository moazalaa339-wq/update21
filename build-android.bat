@echo off
REM ============================================================
REM  Hawa Engine - Build Android APK (المحرك الكامل) via Capacitor
REM  Output: dist-android\HawaEngine-debug.apk
REM ============================================================
setlocal EnableExtensions
cd /d "%~dp0"
chcp 65001 >nul 2>&1
title Hawa Engine - Build Android APK

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)

echo [1/2] Installing packages...
call npm.cmd install --no-fund --no-audit
if errorlevel 1 (
  echo [ERROR] npm install failed. Check internet connection.
  pause
  exit /b 1
)

echo [2/2] Building APK (first run downloads Gradle, takes several minutes)...
call node android-build\android-build.js %*
if errorlevel 1 (
  echo.
  echo [ERROR] ANDROID BUILD FAILED. Read the messages above.
  pause
  exit /b 1
)
if exist dist-android explorer dist-android
pause
exit /b 0
