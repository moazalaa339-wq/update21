'use strict';
/* ينسخ ملفات المحرك الكامل إلى www/ عشان Capacitor يغلّفها في APK
   — نسخة الموبايل = المحرك كامل (بناء + تشغيل + متجر + مشاريعي)
   — واجهة محسّنة للمس والموبايل */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');

const SKIP_DIRS = new Set(['تحميل متطلبات الكامله', '__pycache__', 'electron', 'dist', 'dist-android', 'release', 'node_modules', 'android', 'android-build', 'native-android', 'android-icons', 'www', 'hawa_data', 'scripts', 'samples', '.git', '.github']);
const SKIP_EXT = new Set(['.bat', '.sh', '.py', '.txt', '.gs', '.md']);
const SKIP_FILES = new Set(['package.json', 'package-lock.json', 'capacitor.config.json', 'main.js', 'preload-exit.js', 'run-dev.bat']);

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(name) && (src === ROOT || name === '__pycache__')) continue;
      copyDir(s, path.join(dst, name));
    } else {
      if (src === ROOT && (SKIP_FILES.has(name) || SKIP_EXT.has(path.extname(name).toLowerCase()))) continue;
      if (src !== ROOT && SKIP_EXT.has(path.extname(name).toLowerCase()) && name !== 'README.md') continue;
      fs.copyFileSync(s, path.join(dst, name));
    }
  }
}

fs.rmSync(WWW, { recursive: true, force: true });
copyDir(ROOT, WWW);

/* الواجهة الرئيسية على الموبايل = شاشة اختيار الوضع (mode-select.html) بـ 4 كروت: لعب / بناء / متجر / VBC.
   (كانت بتتكتب بنسخة index.html الخاصة بالكمبيوتر وفيها 3 كروت بس — VBC ماكانش ظاهر.)
   بنشيل ?desktop=1 من الروابط ونحوّل projects.html لـ projects-mobile.html عشان البناء على الموبايل. */
const mobileHome = fs.readFileSync(path.join(ROOT, 'mode-select.html'), 'utf8')
  .replace(/href="projects\.html"/g, 'href="projects-mobile.html"')
  .replace(/href="([^"?]+)\?desktop=1"/g, 'href="$1"');
fs.writeFileSync(path.join(WWW, 'index.html'), mobileHome);
fs.writeFileSync(path.join(WWW, 'mode-select.html'), mobileHome);
fs.writeFileSync(path.join(WWW, 'version.js'), 'window.HAWA_VERSION = ' + JSON.stringify(require(path.join(ROOT, 'package.json')).version) + ';\n');

/* تتبع الإيد: لازم ملفات MediaPipe تكون جوه الـ APK عشان VBC يشتغل من غير الكمبيوتر.
   build-android.js بيحمّلها قبل النسخ، وهنا بس تأكيد. */
const HAND_REQUIRED = ['vendor/mediapipe/hand_landmarker.task', 'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm', 'vendor/mediapipe/wasm/vision_wasm_internal.js'];
const handMissing = HAND_REQUIRED.filter((f) => !fs.existsSync(path.join(ROOT, f)));
if (handMissing.length) {
  console.error('[android-prepare] ⚠ ملفات تتبع الإيد ناقصة من الـ APK: ' + handMissing.join(', '));
  console.error('[android-prepare]   شغّل GET_HAND_MODELS.bat (أو build-android.js اللي بيحمّلها تلقائي).');
  process.exitCode = 1;
}

/* ===== طبقة الموبايل: تتحقن في كل صفحات www (ما بتلمسش نسخة الديسكتوب) ===== */
(function patchWebForMobile() {
  const VIEWPORT = '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">';
  const INJECT_CSS = '<meta name="color-scheme" content="dark"><link rel="stylesheet" href="hawa-mobile.css">';
  const INJECT_JS = '<script src="hawa-mobile.js"></script><script src="hawa-mobile-update.js"></script>';
  const SA = { top: 'sat', bottom: 'sab', left: 'sal', right: 'sar' };
  const envRe = /env\(\s*safe-area-inset-(top|bottom|left|right)\s*(?:,[^)]*)?\)/g;
  let pages = 0, vp = 0, envFix = 0, fonts = 0;
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const f = path.join(dir, name);
      const st = fs.statSync(f);
      if (st.isDirectory()) { if (name !== 'node_modules') walk(f); continue; }
      const ext = path.extname(name).toLowerCase();
      if (name === 'hawa-mobile.css' || name === 'hawa-mobile.js') continue;
      if (ext !== '.html' && ext !== '.css') continue;
      let t = fs.readFileSync(f, 'utf8'), o = t;
      /* هوامش الأمان: من متغيرات النظام (MainActivity) مع fallback لـ env() */
      t = t.replace(envRe, (m, side) => { envFix++; return 'var(--hawa-' + SA[side] + ', env(safe-area-inset-' + side + ', 0px))'; });
      if (ext === '.html') {
        /* خطوط جوجل بتعطّل أول رسم لما مفيش نت (شاشة بيضاء) — الخط الاحتياطي Tahoma/Noto موجود */
        const t0 = t;
        t = t.replace(/@import\s+url\(['"]?https?:\/\/fonts\.googleapis\.com[^)]*\)\s*;?/gi, '')
             .replace(/<link[^>]+fonts\.(googleapis|gstatic)\.com[^>]*>/gi, '');
        if (t !== t0) fonts++;
        /* viewport موحّد (كان ناقص في my-games/store/play-mode/projects → كانت بتتعرض كصفحة ديسكتوب مصغّرة) */
        if (/<meta[^>]+name=["']viewport["'][^>]*>/i.test(t)) t = t.replace(/<meta[^>]+name=["']viewport["'][^>]*>/i, VIEWPORT);
        else t = t.replace(/<head[^>]*>/i, (m) => m + VIEWPORT);
        vp++;
        if (!t.includes('hawa-mobile.js')) {
          t = t.replace(/<head[^>]*>/i, (m) => m + INJECT_JS);
          if (/<\/head>/i.test(t)) t = t.replace(/<\/head>/i, INJECT_CSS + '</head>');
          else t = t.replace(/<head[^>]*>/i, (m) => m + INJECT_CSS);
        }
        pages++;
      }
      if (t !== o) fs.writeFileSync(f, t);
    }
  })(WWW);
  console.log('[android-prepare] طبقة الموبايل: ' + pages + ' صفحة، viewport=' + vp + '، env()→var()=' + envFix + '، خطوط خارجية أُزيلت من ' + fonts + ' صفحة');
})();

/* تأكيد وجود manifest وملفات ضرورية */
// تأكد من جسر اختيار المجلد
try {
  const dirJs = path.join(ROOT, 'hawa-dir.js');
  const dirJs2 = path.join(ROOT, 'native-android', 'hawa-dir.js');
  const src = fs.existsSync(dirJs) ? dirJs : dirJs2;
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(WWW, 'hawa-dir.js'));
} catch (_) {}
console.log('[android-prepare] www/ جاهز للمحرك الكامل (' + fs.readdirSync(WWW).length + ' عنصر)');
