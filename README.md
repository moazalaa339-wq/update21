# Hawa Engine

محرك ألعاب مصري ثلاثي الأبعاد (Electron).

## التشغيل للتطوير
```
npm install
npm start
```

## نشر إصدار جديد
1. ارفع الكود الجديد وغيّر `version` في `package.json`.
2. اعمل tag باسم `v<الإصدار>` (مثلاً `v2.90.0`).
3. GitHub Actions بيبني نسخة التنصيب وينشرها في Releases تلقائياً.
4. البرنامج عند اللاعبين بيفحص التحديثات ويعرض إشعار التحديث.

الكنترولر `index.html` بيعمل الخطوات دي من المتصفح.

## ملاحظات
- المستودع لازم يكون عام عشان اللاعبين ينزلوا التحديثات من غير توكن.
- أي توكن (GH_TOKEN) ما يتحطش في الكود، والـ workflow بيستخدم `secrets.GITHUB_TOKEN`.

## نسخة الكمبيوتر (تنصيب Windows)
- `build.bat` (ويندوز): بيحمّل ملفات تتبع الإيد لو ناقصة، وبيبني ملف التنصيب في فولدر `release\`. نفس اللي بيحصل في الريليس.

## نسخة الموبايل (APK أندرويد)
- الكمبيوتر: `build-android.bat` (ويندوز) أو `./build-android.sh` (لينكس/ماك). الناتج: `dist-android/HawaEngine-debug.apk`.
- التفاصيل والمتطلبات في `ANDROID_README.txt`.
- الـ APK بيتبني تلقائي مع كل tag (`v…`) في GitHub Actions، وبيترفع على نفس الـ Release جنب ملف الكمبيوتر.

## تتبع الإيد (Hand Tracking)
- ملفات MediaPipe مش متضمنة في المستودع. `GET_HAND_MODELS.bat` (ويندوز) أو `GET_HAND_MODELS.sh` بينزّلها مرة واحدة في `vendor/mediapipe/`.
- الـ workflow بينزّلها تلقائي قبل بناء الكمبيوتر والموبايل، فالنسختين فيهم تتبع الإيد.

## توقيع الـ APK (عشان التحديث يتنصّب فوق القديم)
- أندرويد بيرفض تنصيب نسخة فوق نسخة متوقعة بمفتاح مختلف. عشان كده لازم نفس مفتاح الـ debug في كل ريليس:
  - خد مفتاح `~/.android/debug.keystore` من جهازك (اللي بنيت بيه قبل كده) وحوّله لـ base64 (`base64 -w0 debug.keystore` على لينكس، أو `[Convert]::ToBase64String([IO.File]::ReadAllBytes("debug.keystore"))` على ويندوز).
  - حطه في GitHub secret باسم `ANDROID_DEBUG_KEYSTORE_B64` (Settings ← Secrets and variables ← Actions).
