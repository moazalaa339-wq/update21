@echo off
REM ============================================================
REM  Hawa Engine - Build PC installer (Windows)
REM  نفس اللي بيحصل في الريليس: ملفات تتبع الإيد + ملف التنصيب
REM  Output: release\HawaEngine Setup *.exe
REM  Non-interactive: finishes without requiring Enter
REM ============================================================
setlocal EnableExtensions
cd /d "%~dp0"
chcp 65001 >nul 2>&1
title Hawa Engine - Build PC

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install the LTS version from https://nodejs.org
  exit /b 1
)

echo [1/3] Hand-tracking models (get-hand-models.js: ينزّل الناقص بس)...
REM نفس الخطوة اللي في npm run dist: الـ Node script بيتأكد من كل الـ 6 ملفات وبينزّل الناقص
node "%~dp0get-hand-models.js"
if errorlevel 1 (
  echo [ERROR] Could not download hand-tracking models. Check internet connection.
  exit /b 1
)

echo [2/3] Installing packages...
call npm.cmd install --no-fund --no-audit
if errorlevel 1 (
  echo [ERROR] npm install failed. Check internet connection and try again.
  exit /b 1
)

echo [3/3] Building installer...
set CI=1
call npm.cmd run dist
if errorlevel 1 (
  echo.
  echo [ERROR] BUILD FAILED. Read the messages above.
  echo        - لو الرسالة فيها "ملف ناقص" اقرأ اسم الملف اللي بعده
  exit /b 1
)

echo.
echo ================================
echo   SUCCESS - installer is in release\
echo ================================
if exist release explorer release
exit /b 0
