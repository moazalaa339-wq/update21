'use strict';
/* فحص قبل البيلد: بيتأكد إن كل صفحة وسكربت المحرك موجودين فعلاً قبل ما electron-builder يشتغل.
   لو ناقص حاجة بيوقف البيلد ويقول اسم الملف — بدل ما يطلع Setup شغال في الشكل بس صفحاته مكسورة.
   بيتشغّل تلقائي قبل `npm run dist` (predist في package.json). */
const fs = require('fs');
const path = require('path');
const ROOT = __dirname;

/* ملفات لازم تكون موجودة عشان المحرك يشتغل كامل (شاشة اختيار الوضع، البناء، التشغيل، المتجر، VBC) */
const REQUIRED = [
  'main.js', 'hawa-server.js', 'preload.js', 'preload-exit.js', 'exit-confirm.html',
  'index.html', 'mode-select.html', 'splash.html', 'my-games.html', 'projects.html', 'store.html',
  'build.html', 'play.html', 'game.html', 'play-mode.html',
  'engine.js', 'play-runtime.js', 'style.css', 'three.min.js', 'peerjs.min.js', 'jszip.min.js',
  'hawa-dir.js', 'hawa-fx.js', 'hawa-theme.css', 'hawa-vr-bridge.js', 'hawa-vr-editor.js',
  'vr-controller.html', 'vr-shapes.js', 'hand-worker.js', 'version.js',
  'favicon.ico', 'favicon.png', 'logo.png'
];

/* موديلات تتبع الإيد: مطلوبة عشان VBC يشتغل (البيلد بيحمّلها تلقائي عبر GET_HAND_MODELS) */
const HAND_MODELS = [
  'vendor/mediapipe/hand_landmarker.task',
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm',
  'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js'
];

const problems = [];
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

for (const f of REQUIRED) if (!exists(f)) problems.push('ملف ناقص: ' + f);

for (const f of HAND_MODELS) {
  if (!exists(f) || fs.statSync(path.join(ROOT, f)).size < 1024) {
    problems.push('موديل تتبع الإيد ناقص: ' + f + '  ← شغّل GET_HAND_MODELS.bat');
  }
}

/* كل صفحة HTML في الجذر: أي src/href محلي بيشاور على ملف مش موجود = مشكلة */
const SKIP_REF = /^(https?:|\/\/|data:|blob:|mailto:|#|javascript:)/i;
for (const name of fs.readdirSync(ROOT)) {
  if (!name.endsWith('.html')) continue;
  const html = fs.readFileSync(path.join(ROOT, name), 'utf8');
  const re = /(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html))) {
    let ref = m[1].trim();
    if (!ref || SKIP_REF.test(ref)) continue;
    ref = ref.split('?')[0].split('#')[0];
    if (!ref || /[${}+]/.test(ref)) continue;          // قوالب JS داخل السكربت، مش ملفات
    if (ref.startsWith('/')) ref = ref.slice(1);
    if (!/\.(html|js|css|png|jpg|ico|json|mjs|woff2?)$/i.test(ref)) continue;
    if (!exists(ref)) problems.push(name + ' بيطلب ملف مش موجود: ' + ref);
  }
}

/* main.js بيعمل require لملفات محلية: كلها لازم تكون موجودة.
   updater اختياري (main.js بيلفّه في try/catch) — لو مش موجود بنطبع تحذير بس. */
const OPTIONAL_REQUIRE = new Set(['updater']);
const warnings = [];
for (const entry of ['main.js', 'hawa-server.js']) {
  const src = fs.readFileSync(path.join(ROOT, entry), 'utf8');
  const re = /require\(\s*['"]\.\/([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1].replace(/\.js$/, '');
    const base = name + '.js';
    if (!exists(base)) {
      if (OPTIONAL_REQUIRE.has(name)) warnings.push(entry + ' بيحاول يحمّل ' + base + ' (اختياري) — تحديث الكمبيوتر التلقائي مش متفعّل');
      else problems.push(entry + ' بيعمل require لملف مش موجود: ' + base);
    }
  }
}

if (problems.length) {
  console.error('\n[verify-build] ❌ البيلد اتوقف — فيه ملفات ناقصة:');
  for (const p of [...new Set(problems)]) console.error('   - ' + p);
  console.error('\nاصلح الملفات دي وبعدين شغّل البيلد تاني.');
  process.exit(1);
}
for (const w of warnings) console.warn('[verify-build] ⚠ ' + w);
console.log('[verify-build] ✔ كل ملفات المحرك موجودة (' + REQUIRED.length + ' ملف أساسي + موديلات الإيد)');
