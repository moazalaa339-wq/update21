'use strict';
/* Hawa Engine -> APK (Capacitor). بيشتغل على ويندوز/لينكس/ماك. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const release = process.argv.includes('--release');

function run(cmd, args, cwd, env) {
  console.log('\n> ' + cmd + ' ' + args.join(' '));
  const r = spawnSync(cmd, args, { cwd: cwd || ROOT, stdio: 'inherit', shell: isWin, env: Object.assign({}, process.env, { CI: '1' }, env || {}) });
  if (r.status !== 0) { console.error('\n[ERROR] فشل: ' + cmd + ' ' + args.join(' ')); process.exit(r.status || 1); }
}
function out(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: isWin });
  return (r.stdout || '') + (r.stderr || '');
}
function fail(msg) { console.error('\n[ERROR] ' + msg); process.exit(1); }

/* gradle-wrapper.jar: لو ناقص أو بايظ (مثلاً الأنتي فايروس مسحه) ننزّله */
function download(url, dest, hops) {
  return new Promise((resolve, reject) => {
    if ((hops || 0) > 5) return reject(new Error('too many redirects'));
    require('https').get(url, { headers: { 'User-Agent': 'hawa-build' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return download(new URL(res.headers.location, url).toString(), dest, (hops || 0) + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const f = fs.createWriteStream(dest);
      res.pipe(f);
      f.on('finish', () => f.close(resolve));
      f.on('error', reject);
    }).on('error', reject);
  });
}
async function ensureWrapperJar(androidDir) {
  const wdir = path.join(androidDir, 'gradle', 'wrapper');
  const jar = path.join(wdir, 'gradle-wrapper.jar');
  if (fs.existsSync(jar) && fs.statSync(jar).size > 30000 && fs.readFileSync(jar).includes('org/gradle/wrapper/GradleWrapperMain')) return;
  console.log('\n[fix] gradle-wrapper.jar ناقص — بنزّله...');
  let ver = '8.2.1';
  try { const m = /gradle-(\d+\.\d+(?:\.\d+)?)-/.exec(fs.readFileSync(path.join(wdir, 'gradle-wrapper.properties'), 'utf8')); if (m) ver = m[1]; } catch (_) {}
  if (ver.split('.').length === 2) ver += '.0';
  fs.mkdirSync(wdir, { recursive: true });
  const urls = [
    'https://raw.githubusercontent.com/gradle/gradle/v' + ver + '/gradle/wrapper/gradle-wrapper.jar',
    'https://cdn.jsdelivr.net/gh/gradle/gradle@v' + ver + '/gradle/wrapper/gradle-wrapper.jar'
  ];
  for (const u of urls) {
    try { await download(u, jar); if (fs.statSync(jar).size > 30000 && fs.readFileSync(jar).includes('org/gradle/wrapper/GradleWrapperMain')) { console.log('[fix] تم: ' + u); return; } } catch (e) { console.log('   فشل ' + u + ' : ' + e.message); }
  }
  fail('مقدرتش أنزّل gradle-wrapper.jar. نزّله يدويًا من\n' + urls[0] + '\nوحطه في: ' + jar + '\n(أو أضف مصدر الأنتي فايروس للاستثناءات وامسح مجلد android وشغّل تاني)');
}

/* ===== اختيار JDK مناسب لـ Gradle =====
   Capacitor 6 بيستخدم Gradle 8.2.1 و Android Gradle Plugin 8.2.1 — الاتنين بيشتغلوا على JDK 17 لحد 20.
   JDK 21+ بيعمل فشل في Gradle قبل ما البناء يبدأ. فبندور على JDK مناسب في JAVA_HOME و Android Studio و Adoptium و PATH. */
const GRADLE_JDK_MIN = 17, GRADLE_JDK_MAX = 20;
function javaMajor(bin) {
  const r = spawnSync(bin, ['-version'], { encoding: 'utf8', shell: false });
  const txt = (r.stdout || '') + (r.stderr || '');
  const mm = /version "(\d+)(?:\.(\d+))?/.exec(txt);
  if (!mm) return null;
  return mm[1] === '1' ? +mm[2] : +mm[1];
}
function jdkCandidates() {
  const exe = isWin ? 'java.exe' : 'java';
  const homes = [];
  if (process.env.JAVA_HOME) homes.push(process.env.JAVA_HOME);
  const roots = isWin
    ? ['C:\\Program Files\\Android\\Android Studio\\jbr', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java', 'C:\\Program Files\\Microsoft']
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', path.join(os.homedir(), '.sdkman', 'candidates', 'java')];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    if (/jbr$/.test(root)) { homes.push(root); continue; }
    for (const name of fs.readdirSync(root)) {
      homes.push(path.join(root, name));
      homes.push(path.join(root, name, 'Contents', 'Home'));
    }
  }
  const list = [];
  for (const h of homes) {
    const bin = path.join(h, 'bin', exe);
    if (fs.existsSync(bin)) list.push({ home: h, bin: bin });
  }
  list.push({ home: null, bin: exe });   // java اللي في PATH في الآخر
  return list;
}
function findGradleJdk() {
  const seen = new Set();
  for (const c of jdkCandidates()) {
    if (seen.has(c.bin)) continue;
    seen.add(c.bin);
    const major = javaMajor(c.bin);
    if (major && major >= GRADLE_JDK_MIN && major <= GRADLE_JDK_MAX) return { home: c.home, bin: c.bin, major: major };
  }
  return null;
}

(async () => {
/* 1) Java */
const JDK = findGradleJdk();
if (!JDK) {
  const pathMajor = javaMajor('java');
  fail('Gradle محتاج JDK 17 لحد 20. اللي لاقيه: ' + (pathMajor ? ('JDK ' + pathMajor + ' في PATH') : 'مفيش Java في PATH') +
    '.\nثبّت JDK 17 من https://adoptium.net (أو ثبّت Android Studio واستخدم الـ JBR بتاعه)، وبعدين شغّل تاني.\nلو متثبت في مكان تاني اضبط JAVA_HOME عليه.');
}
console.log('Java ' + JDK.major + ' OK' + (JDK.home ? ' — ' + JDK.home : ' (من PATH)'));

/* 2) Android SDK */
const cands = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
  isWin ? path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk') : null,
  path.join(os.homedir(), 'Android', 'Sdk'), path.join(os.homedir(), 'Library', 'Android', 'sdk')].filter(Boolean);
const sdk = cands.find(p => fs.existsSync(path.join(p, 'platforms')) || fs.existsSync(path.join(p, 'platform-tools')));
if (!sdk) fail('Android SDK مش لاقيه. ثبّت Android Studio (هو بينزّل الـ SDK) أو اضبط ANDROID_HOME.');
console.log('Android SDK: ' + sdk);

/* 2b) ملفات تتبع الإيد (MediaPipe): لازم تتضمّن في الـ APK عشان VBC يشتغل على الموبايل من غير الكمبيوتر.
   لو ناقصة بننزّلها هنا (نفس مصادر GET_HAND_MODELS) — بدونها الـ APK بيطلع ~5MB وVBC مش شغال. */
const HAND_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HAND_FILES = [
  [HAND_CDN + '/vision_bundle.mjs', 'vendor/mediapipe/vision_bundle.mjs'],
  [HAND_CDN + '/wasm/vision_wasm_internal.js', 'vendor/mediapipe/wasm/vision_wasm_internal.js'],
  [HAND_CDN + '/wasm/vision_wasm_internal.wasm', 'vendor/mediapipe/wasm/vision_wasm_internal.wasm'],
  [HAND_CDN + '/wasm/vision_wasm_nosimd_internal.js', 'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js'],
  [HAND_CDN + '/wasm/vision_wasm_nosimd_internal.wasm', 'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm'],
  ['https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', 'vendor/mediapipe/hand_landmarker.task']
];
async function ensureHandModels() {
  const missing = HAND_FILES.filter(([, rel]) => {
    const f = path.join(ROOT, rel);
    return !fs.existsSync(f) || fs.statSync(f).size < 1024;
  });
  if (!missing.length) { console.log('[hand] ملفات تتبع الإيد موجودة — هتتضمّن في الـ APK'); return; }
  console.log('[hand] بننزّل ملفات تتبع الإيد (' + missing.length + ' ملف، مرة واحدة)...');
  for (const [url, rel] of missing) {
    const dest = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    console.log('   -> ' + rel);
    try { await download(url, dest); }
    catch (e) { fail('فشل تحميل ' + rel + ' (' + (e && e.message) + ').\nتأكد من الإنترنت وشغّل تاني، أو شغّل GET_HAND_MODELS.bat.'); }
    if (fs.statSync(dest).size < 1024) fail('الملف ' + rel + ' اتحمّل ناقص. شغّل البناء تاني.');
  }
  console.log('[hand] تم');
}
await ensureHandModels();

/* 3) ملفات الويب */
run('node', [path.join('android-build', 'android-prepare.js')]);

/* 4) مشروع أندرويد */
const androidDir = path.join(ROOT, 'android');
spawnSync('npx', ['cap', 'telemetry', 'off'], { cwd: ROOT, stdio: 'ignore', shell: isWin });
if (!fs.existsSync(androidDir)) run('npx', ['cap', 'add', 'android']);

fs.writeFileSync(path.join(androidDir, 'local.properties'), 'sdk.dir=' + sdk.replace(/\\/g, '\\\\') + '\n');

/* صلاحيات الميكروفون والصوت */
const manifest = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
let mx = fs.readFileSync(manifest, 'utf8');
for (const perm of ['android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.ACCESS_WIFI_STATE', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.CHANGE_WIFI_MULTICAST_STATE', 'android.permission.CHANGE_NETWORK_STATE', 'android.permission.CAMERA']) {
  if (!mx.includes(perm)) mx = mx.replace('</manifest>', '    <uses-permission android:name="' + perm + '" />\n</manifest>');
}
if (!mx.includes('android.hardware.camera')) mx = mx.replace('</manifest>', '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>');
if (!mx.includes('screenOrientation')) mx = mx.replace('<activity', '<activity\n            android:screenOrientation="fullSensor"');
fs.writeFileSync(manifest, mx);

run('npx', ['cap', 'sync', 'android']);

/* أيقونة التطبيق من شعار هوا */
(function installAppIcons() {
  const resRoot = path.join(androidDir, 'app', 'src', 'main', 'res');
  const iconSrc = path.join(ROOT, 'android-icons');
  if (!fs.existsSync(iconSrc)) {
    console.log('[icons] مجلد android-icons غير موجود — هتفضل أيقونة Capacitor الافتراضية');
    return;
  }
  const dens = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  let n = 0;
  for (const d of dens) {
    const from = path.join(iconSrc, d);
    const to = path.join(resRoot, 'mipmap-' + d);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(to, { recursive: true });
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const s = path.join(from, name);
      if (!fs.existsSync(s)) continue;
      fs.copyFileSync(s, path.join(to, name));
      n++;
    }
  }
  // خلفية adaptive بسيطة
  const values = path.join(resRoot, 'values');
  fs.mkdirSync(values, { recursive: true });
  const icXml = path.join(values, 'ic_launcher_background.xml');
  if (!fs.existsSync(icXml)) {
    fs.writeFileSync(icXml, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B0A12</color>\n</resources>\n');
  }
  // أيقونة متجر / إشعار
  const play = path.join(iconSrc, 'icon-512.png');
  if (fs.existsSync(play)) {
    const playDest = path.join(ROOT, 'dist-android');
    fs.mkdirSync(playDest, { recursive: true });
    fs.copyFileSync(play, path.join(playDest, 'play-icon-512.png'));
  }
  console.log('[icons] تم تثبيت أيقونة Hawa على ' + n + ' ملف mipmap');
  // Adaptive icon XML (Android 8+) — خلفية غامقة بدون أبيض
  try {
    const anydpi = path.join(resRoot, 'mipmap-anydpi-v26');
    fs.mkdirSync(anydpi, { recursive: true });
    const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
    fs.writeFileSync(path.join(anydpi, 'ic_launcher.xml'), adaptive);
    fs.writeFileSync(path.join(anydpi, 'ic_launcher_round.xml'), adaptive);
    const values = path.join(resRoot, 'values');
    fs.mkdirSync(values, { recursive: true });
    fs.writeFileSync(path.join(values, 'ic_launcher_background.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B0A12</color>\n</resources>\n');
    console.log('[icons] adaptive icon XML + خلفية #0B0A12');
  } catch (e) { console.warn('[icons] adaptive xml', e && e.message); }
})();

/* إضافة إضافة اختيار مجلد حقيقي (SAF) */
(function installDirPlugin() {
  try {
    const appId = 'com.hawa.engine';
    const javaDir = path.join(androidDir, 'app', 'src', 'main', 'java', ...appId.split('.'));
    fs.mkdirSync(javaDir, { recursive: true });
    const srcPlugin = path.join(ROOT, 'native-android', 'DirectoryPickerPlugin.java');
    const dstPlugin = path.join(javaDir, 'DirectoryPickerPlugin.java');
    if (fs.existsSync(srcPlugin)) {
      let java = fs.readFileSync(srcPlugin, 'utf8');
      java = java.replace('package com.hawa.engine;', 'package ' + appId + ';');
      fs.writeFileSync(dstPlugin, java);
      console.log('[native] DirectoryPickerPlugin.java');
    }
    // سجّل الـ plugin في MainActivity
    const mainCandidates = [
      path.join(javaDir, 'MainActivity.java'),
      path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'hawa', 'engine', 'MainActivity.java'),
      path.join(androidDir, 'app', 'src', 'main', 'java', 'com', 'hawa', 'engine', 'player', 'MainActivity.java')
    ];
    // ابحث عن MainActivity
    function findMain(dir, depth) {
      if (depth > 6 || !fs.existsSync(dir)) return null;
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        if (st.isDirectory()) {
          const f = findMain(full, depth + 1);
          if (f) return f;
        } else if (name === 'MainActivity.java') return full;
      }
      return null;
    }
    const mainPath = findMain(path.join(androidDir, 'app', 'src', 'main', 'java'), 0);
    if (mainPath) {
      let main = fs.readFileSync(mainPath, 'utf8');
      const pkgMatch = /package\s+([\w.]+);/.exec(main);
      const pkg = pkgMatch ? pkgMatch[1] : appId;
      // حدّث package في الـ plugin
      if (fs.existsSync(dstPlugin)) {
        let java = fs.readFileSync(dstPlugin, 'utf8');
        java = java.replace(/^package\s+[\w.]+;/m, 'package ' + pkg + ';');
        // انقل الملف لمجلد الـ package الصحيح
        const correctDir = path.join(androidDir, 'app', 'src', 'main', 'java', ...pkg.split('.'));
        fs.mkdirSync(correctDir, { recursive: true });
        const correctDst = path.join(correctDir, 'DirectoryPickerPlugin.java');
        fs.writeFileSync(correctDst, java);
        if (correctDst !== dstPlugin && fs.existsSync(dstPlugin)) try { fs.unlinkSync(dstPlugin); } catch (_) {}
      }
      if (!main.includes('DirectoryPickerPlugin')) {
        if (main.includes('onCreate')) {
          main = main.replace(/(\s*)super\.onCreate\(/, '$1registerPlugin(DirectoryPickerPlugin.class);\n$1super.onCreate(');
        } else {
          main = main.replace(
            /public class MainActivity[^\{]*\{/,
            (m) => m + '\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(DirectoryPickerPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n'
          );
        }
        if (!main.includes('DirectoryPickerPlugin')) {
          // last resort: inject at start of class body
          main = main.replace(
            /public class MainActivity[^\{]*\{/,
            (m) => m + '\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(DirectoryPickerPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n'
          );
        }
        fs.writeFileSync(mainPath, main);
        console.log('[native] MainActivity registered DirectoryPickerPlugin');
      } else {
        console.log('[native] MainActivity already has DirectoryPickerPlugin');
      }
    } else {
      console.log('[native] MainActivity غير موجود بعد — هيتسجل في البناء الجاي');
    }
    // انسخ جسر JS للويب
    const jsSrc = path.join(ROOT, 'native-android', 'hawa-dir.js');
    const jsDst = path.join(ROOT, 'www', 'hawa-dir.js');
    const jsDst2 = path.join(ROOT, 'hawa-dir.js');
    if (fs.existsSync(jsSrc)) {
      fs.copyFileSync(jsSrc, jsDst2);
      try { fs.mkdirSync(path.dirname(jsDst), { recursive: true }); fs.copyFileSync(jsSrc, jsDst); } catch (_) {}
    }
  } catch (e) {
    console.warn('[native] plugin install warn', e && e.message || e);
  }
})();

/* سيرفر LAN داخل التطبيق (HawaLan): استضافة/اكتشاف رومات اللان من الموبايل + معرفة الـ IP */
(function installLanPlugin() {
  try {
    function findMain(dir, depth) {
      if (depth > 6 || !fs.existsSync(dir)) return null;
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        if (st.isDirectory()) { const f = findMain(full, depth + 1); if (f) return f; }
        else if (name === 'MainActivity.java') return full;
      }
      return null;
    }
    const javaRoot = path.join(androidDir, 'app', 'src', 'main', 'java');
    const mainPath = findMain(javaRoot, 0);
    const src = path.join(ROOT, 'native-android', 'HawaLanPlugin.java');
    if (!mainPath || !fs.existsSync(src)) { console.log('[native] HawaLan: تخطي (MainActivity/المصدر غير موجود)'); return; }
    let main = fs.readFileSync(mainPath, 'utf8');
    const pkg = ((/package\s+([\w.]+);/.exec(main)) || [0, 'com.hawa.engine'])[1];
    let java = fs.readFileSync(src, 'utf8').replace(/^package\s+[\w.]+;/m, 'package ' + pkg + ';');
    const dst = path.join(javaRoot, ...pkg.split('.'), 'HawaLanPlugin.java');
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, java);
    if (!main.includes('HawaLanPlugin')) {
      if (/registerPlugin\(DirectoryPickerPlugin\.class\);/.test(main)) main = main.replace(/registerPlugin\(DirectoryPickerPlugin\.class\);/, 'registerPlugin(DirectoryPickerPlugin.class);\n        registerPlugin(HawaLanPlugin.class);');
      else main = main.replace(/(\s*)super\.onCreate\(/, '$1registerPlugin(HawaLanPlugin.class);\n$1super.onCreate(');
      fs.writeFileSync(mainPath, main);
    }
    console.log('[native] HawaLanPlugin.java + مسجّل في MainActivity');
  } catch (e) { console.warn('[native] HawaLan warn', e && e.message || e); }
})();




/* رقم الإصدار للموبايل: versionName = package.json، versionCode = رقم متزايد عشان الأندرويد يعرف إن فيه تحديث */
try {
  const gAppV = path.join(androidDir, 'app', 'build.gradle');
  const pkgVer = String(require(path.join(ROOT, 'package.json')).version || '1.0.0');
  const [vA, vB, vC] = pkgVer.split('.').map((n) => parseInt(n, 10) || 0);
  const vCode = vA * 10000 + vB * 100 + vC;
  if (fs.existsSync(gAppV)) {
    let g = fs.readFileSync(gAppV, 'utf8');
    g = g.replace(/versionCode\s+\d+/, 'versionCode ' + vCode)
         .replace(/versionName\s+"[^"]*"/, 'versionName "' + pkgVer + '"');
    fs.writeFileSync(gAppV, g);
    console.log('[mobile] versionName=' + pkgVer + ' versionCode=' + vCode);
  }
} catch (e) { console.warn('[mobile] version warn', e && e.message || e); }

/* اعتماد DocumentFile لاختيار المجلد */
try {
  const gApp = path.join(androidDir, 'app', 'build.gradle');
  if (fs.existsSync(gApp)) {
    let g = fs.readFileSync(gApp, 'utf8');
    if (!g.includes('documentfile')) {
      g = g.replace(/dependencies\s*\{/, 'dependencies {\n    implementation "androidx.documentfile:documentfile:1.0.1"');
      fs.writeFileSync(gApp, g);
      console.log('[native] documentfile dependency');
    }
  }
} catch (e) { console.warn(e); }


/* ===== غلاف الموبايل: ثيم غامق + شاشة بداية + MainActivity (edge-to-edge) =====
   بيحل: الأبيض في الإطار/الستاتس بار/النوتش + ومضة بيضا عند الفتح + هوامش الأمان */
(function installMobileShell() {
  try {
    const resRoot = path.join(androidDir, 'app', 'src', 'main', 'res');
    const valuesDir = path.join(resRoot, 'values');
    fs.mkdirSync(valuesDir, { recursive: true });

    /* 1) ألوان */
    fs.writeFileSync(path.join(valuesDir, 'hawa_colors.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="hawa_bg">#0B0A12</color>\n</resources>\n');

    /* 2) ثيم التطبيق: خلفية غامقة + أشرطة نظام شفافة */
    const stylesPath = path.join(valuesDir, 'styles.xml');
    if (fs.existsSync(stylesPath)) {
      let st = fs.readFileSync(stylesPath, 'utf8');
      const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const setItem = (xml, styleName, item, value) => {
        const re = new RegExp('(<style\\s+name="' + esc(styleName) + '"[^>]*>)([\\s\\S]*?)(</style>)');
        return xml.replace(re, (all, open, body, close) => {
          body = body.replace(new RegExp('\\s*<item\\s+name="' + esc(item) + '"[^>]*>[\\s\\S]*?</item>', 'g'), '');
          return open + body + '\n        <item name="' + item + '">' + value + '</item>\n    ' + close;
        });
      };
      for (const name of ['AppTheme', 'AppTheme.NoActionBar']) {
        st = setItem(st, name, 'android:windowBackground', '@color/hawa_bg');
        st = setItem(st, name, 'android:statusBarColor', '@android:color/transparent');
        st = setItem(st, name, 'android:navigationBarColor', '@android:color/transparent');
        st = setItem(st, name, 'android:windowDrawsSystemBarBackgrounds', 'true');
      }
      st = setItem(st, 'AppTheme.NoActionBar', 'android:background', '@color/hawa_bg');
      fs.writeFileSync(stylesPath, st);
      console.log('[mobile] styles.xml: خلفية غامقة + أشرطة شفافة');
    }

    /* 3) شاشة البداية: غامقة + اللوجو (بدل صورة Capacitor الافتراضية على أبيض) */
    let removed = 0;
    for (const d of fs.readdirSync(resRoot)) {
      if (!/^drawable/.test(d)) continue;
      const f = path.join(resRoot, d, 'splash.png');
      if (fs.existsSync(f)) { fs.unlinkSync(f); removed++; }
    }
    const dr = path.join(resRoot, 'drawable');
    fs.mkdirSync(dr, { recursive: true });
    const hasLogo = fs.existsSync(path.join(resRoot, 'mipmap-xxxhdpi', 'ic_launcher_foreground.png'));
    fs.writeFileSync(path.join(dr, 'splash.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n' +
      '<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n' +
      '    <item><shape android:shape="rectangle"><solid android:color="#0B0A12"/></shape></item>\n' +
      (hasLogo ? '    <item android:gravity="center" android:width="180dp" android:height="180dp">\n' +
      '        <bitmap android:src="@mipmap/ic_launcher_foreground" android:gravity="fill"/>\n    </item>\n' : '') +
      '</layer-list>\n');
    console.log('[mobile] splash غامق (حُذفت ' + removed + ' صورة افتراضية)');

    /* 4) MainActivity كاملة (edge-to-edge + جسر الهوامش + ملء الشاشة) */
    const tpl = path.join(ROOT, 'native-android', 'MainActivity.java.tpl');
    function findMain2(dir, depth) {
      if (depth > 8 || !fs.existsSync(dir)) return null;
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        if (fs.statSync(full).isDirectory()) { const f = findMain2(full, depth + 1); if (f) return f; }
        else if (name === 'MainActivity.java') return full;
      }
      return null;
    }
    const mainPath2 = findMain2(path.join(androidDir, 'app', 'src', 'main', 'java'), 0);
    if (mainPath2 && fs.existsSync(tpl)) {
      const cur = fs.readFileSync(mainPath2, 'utf8');
      const pkg = (/package\s+([\w.]+);/.exec(cur) || [null, 'com.hawa.engine'])[1];
      fs.writeFileSync(mainPath2, fs.readFileSync(tpl, 'utf8').replace(/__PKG__/g, pkg));
      console.log('[mobile] MainActivity.java (edge-to-edge + HawaNative)');
    } else {
      console.warn('[mobile] MainActivity أو القالب غير موجود — تخطّيت');
    }
  } catch (e) { console.warn('[mobile] shell warn', e && e.message || e); }
})();

await ensureWrapperJar(androidDir);

/* 5) بناء الـ APK */
/* بنشغّل Gradle wrapper بـ java مباشرة (من غير gradlew.bat) عشان نتفادى مشاكل المسارات/الترميز في ويندوز */
const jar = path.join(androidDir, 'gradle', 'wrapper', 'gradle-wrapper.jar');
const task = release ? 'assembleRelease' : 'assembleDebug';
console.log('\n> java -classpath gradle-wrapper.jar org.gradle.wrapper.GradleWrapperMain ' + task);
const gEnv = Object.assign({}, process.env, JDK.home ? { JAVA_HOME: JDK.home, PATH: path.join(JDK.home, 'bin') + path.delimiter + (process.env.PATH || '') } : {});
const gr = spawnSync(JDK.bin, ['-Dorg.gradle.appname=gradlew', '-classpath', jar, 'org.gradle.wrapper.GradleWrapperMain', task], { cwd: androidDir, stdio: 'inherit', env: gEnv });
if (gr.status !== 0) {
  if (/[^\x00-\x7F]/.test(ROOT)) console.error('\n[تنبيه] مسار المشروع فيه حروف غير إنجليزية: ' + ROOT + '\nانقل المحرك لمسار إنجليزي بسيط مثل C:\\HawaEngine وشغّل تاني.');
  fail('فشل Gradle (الكود ' + gr.status + '). اقرأ الرسائل اللي فوق.');
}

const apkDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', release ? 'release' : 'debug');
const apk = fs.existsSync(apkDir) ? fs.readdirSync(apkDir).find(f => f.endsWith('.apk')) : null;
if (!apk) fail('البناء خلص بس مش لاقي ملف APK في ' + apkDir);
const dest = path.join(ROOT, 'dist-android');
fs.mkdirSync(dest, { recursive: true });
const final = path.join(dest, 'HawaEngine-' + (release ? 'release-unsigned' : 'debug') + '.apk');
fs.copyFileSync(path.join(apkDir, apk), final);
console.log('\n================================\n  SUCCESS — Hawa Engine (كامل)\n================================\nAPK: ' + final);
})().catch(e => fail(String(e && e.stack || e)));
