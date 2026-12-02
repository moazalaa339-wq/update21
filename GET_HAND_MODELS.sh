#!/usr/bin/env bash
# Hawa VBC · تحميل ملفات تتبع الإيد (MediaPipe) مرة واحدة على الكمبيوتر
# بعد التحميل ده الموبايل بيحمّلهم من الكمبيوتر على الشبكة المحلية، من غير إنترنت.
set -e
cd "$(dirname "$0")"
V="vendor/mediapipe"
CDN="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14"
MODEL="https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
mkdir -p "$V/wasm"
get() { echo "-> $2"; curl -fL --retry 3 -o "$2" "$1"; }
get "$CDN/vision_bundle.mjs" "$V/vision_bundle.mjs"
get "$CDN/wasm/vision_wasm_internal.js" "$V/wasm/vision_wasm_internal.js"
get "$CDN/wasm/vision_wasm_internal.wasm" "$V/wasm/vision_wasm_internal.wasm"
get "$CDN/wasm/vision_wasm_nosimd_internal.js" "$V/wasm/vision_wasm_nosimd_internal.js"
get "$CDN/wasm/vision_wasm_nosimd_internal.wasm" "$V/wasm/vision_wasm_nosimd_internal.wasm"
get "$MODEL" "$V/hand_landmarker.task"
echo "تم. ملفات الإيد اتحفظت في $V"
