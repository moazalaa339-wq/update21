'use strict';
/* Hawa VBC — تحميل ملفات تتبع الإيد (MediaPipe) داخل البيلد نفسه.
   بيتشغّل تلقائي قبل verify-build في predist/prerelease (و build.bat بيستدعيه).
   - بيحمّل بس الملفات الناقصة (أو اللي حجمها صغير/تالف)
   - بيستخدم Node نفسه فمابيحتاجش curl ولا بات ويندوز
   - بيتبع التحويلات (redirect) وبيدعم HTTPS_PROXY (CONNECT tunnel)
   - لو فشل بيطبع السبب ويوقف البيلد برسالة واضحة */
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const tls = require('tls');
const ROOT = __dirname;

const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const FILES = [
  { url: CDN + '/vision_bundle.mjs', to: 'vendor/mediapipe/vision_bundle.mjs' },
  { url: CDN + '/wasm/vision_wasm_internal.js', to: 'vendor/mediapipe/wasm/vision_wasm_internal.js' },
  { url: CDN + '/wasm/vision_wasm_internal.wasm', to: 'vendor/mediapipe/wasm/vision_wasm_internal.wasm' },
  { url: CDN + '/wasm/vision_wasm_nosimd_internal.js', to: 'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js' },
  { url: CDN + '/wasm/vision_wasm_nosimd_internal.wasm', to: 'vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm' },
  { url: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', to: 'vendor/mediapipe/hand_landmarker.task' }
];
const MIN_SIZE = 1024;

function isOk(rel) {
  try { return fs.statSync(path.join(ROOT, rel)).size >= MIN_SIZE; } catch (_) { return false; }
}

/* يرجّع response من https، ولو فيه بروكسي بيعمل CONNECT الأول */
function request(url, cb, onErr) {
  const target = new URL(url);
  const headers = { 'User-Agent': 'hawa-build' };
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxy) return https.get(url, { headers }, cb).on('error', onErr);
  const p = new URL(proxy);
  const port = target.port || 443;
  const req = http.request({
    host: p.hostname, port: p.port || 80, method: 'CONNECT',
    path: target.hostname + ':' + port, headers: { Host: target.hostname + ':' + port }
  });
  req.on('connect', (res, socket) => {
    if (res.statusCode !== 200) { socket.destroy(); return onErr(new Error('البروكسي رفض الاتصال (' + res.statusCode + ')')); }
    const r = https.request({
      host: target.hostname, path: target.pathname + target.search, method: 'GET', headers,
      createConnection: () => tls.connect({ host: target.hostname, servername: target.hostname, socket })
    }, cb);
    r.on('error', onErr);
    r.end();
  });
  req.on('error', onErr);
  req.end();
}

function download(url, dest, redirects) {
  redirects = redirects || 0;
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('redirect loop'));
    request(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        return resolve(download(next, dest, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(tmp, dest); resolve(); }));
      out.on('error', reject);
    }, reject);
  });
}

(async function main() {
  const missing = FILES.filter((f) => !isOk(f.to));
  if (!missing.length) { console.log('[hand-models] كل ملفات تتبع الإيد موجودة — مش محتاج تحميل.'); return; }
  console.log('[hand-models] ناقص ' + missing.length + ' ملف — بنحمّلهم دلوقتي...');
  for (const f of missing) {
    process.stdout.write('  -> ' + f.to + ' ... ');
    try {
      await download(f.url, path.join(ROOT, f.to));
      if (!isOk(f.to)) throw new Error('الحجم صغير جداً');
      console.log('تمام');
    } catch (e) {
      console.log('فشل');
      console.error('[hand-models] تعذر تحميل ' + f.url + ' — ' + e.message);
      console.error('[hand-models] اتأكد من الإنترنت (ولو فيه بروكسي اضبط HTTPS_PROXY) وشغّل البيلد تاني.');
      process.exit(1);
    }
  }
  console.log('[hand-models] تم.');
})();
