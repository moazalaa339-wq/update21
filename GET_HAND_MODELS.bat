@echo off
REM Hawa VBC - تحميل ملفات تتبع الإيد (MediaPipe) مرة واحدة على الكمبيوتر
REM بعد التحميل ده الموبايل بيحمّلهم من الكمبيوتر على الشبكة المحلية، من غير إنترنت.
chcp 65001 >nul
cd /d "%~dp0"
set "V=vendor\mediapipe"
set "CDN=https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14"
set "MODEL=https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
if not exist "%V%\wasm" mkdir "%V%\wasm"
call :get "%CDN%/vision_bundle.mjs" "%V%\vision_bundle.mjs" || goto fail
call :get "%CDN%/wasm/vision_wasm_internal.js" "%V%\wasm\vision_wasm_internal.js" || goto fail
call :get "%CDN%/wasm/vision_wasm_internal.wasm" "%V%\wasm\vision_wasm_internal.wasm" || goto fail
call :get "%CDN%/wasm/vision_wasm_nosimd_internal.js" "%V%\wasm\vision_wasm_nosimd_internal.js" || goto fail
call :get "%CDN%/wasm/vision_wasm_nosimd_internal.wasm" "%V%\wasm\vision_wasm_nosimd_internal.wasm" || goto fail
call :get "%MODEL%" "%V%\hand_landmarker.task" || goto fail
echo.
echo تم. ملفات الإيد اتحفظت في %V%
if /I "%~1"=="/pause" pause
exit /b 0
:get
echo -> %~2
curl.exe -fL --retry 3 -o "%~2" "%~1"
exit /b %ERRORLEVEL%
:fail
echo.
echo فشل التحميل. تأكد من الإنترنت مرة واحدة وشغّل الملف تاني.
if /I "%~1"=="/pause" pause
exit /b 1
