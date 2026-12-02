'use strict';
/**
 * Hawa Engine — Electron
 * نظام نوافذ متعددة بأحجام مختلفة:
 *   تحميل (صغيرة) → اختيار الوضع (متوسطة) → مشاريع/ألعاب (صغيرة-متوسطة)
 *   → البناء / التشغيل (كبيرة رسمية)
 */
const { app, BrowserWindow, shell, dialog, session, ipcMain, nativeImage, screen } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { createHawaServer } = require('./hawa-server');

const HAWA_STORE_FOLDER_ID = '1Q1hitB_CSOaY3P76kVi81_UquAbFLguP';
const HAWA_STORE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwMjoZJuP6xz-WcTq9XGU1RJFG9mMMDj5Er5AmcNfYVZQvvQPVOPe7P1C9MuvnzfX77iQ/exec';

function storeConfigPath() {
  return path.join(app.getPath('userData'), 'hawa-store-config.json');
}
function readStoreConfig() {
  let cfg = {};
  try {
    const p = storeConfigPath();
    if (fs.existsSync(p)) cfg = JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch (_) {}
  if (!cfg.scriptUrl) cfg.scriptUrl = HAWA_STORE_SCRIPT_URL;
  if (!cfg.folderId) cfg.folderId = HAWA_STORE_FOLDER_ID;
  return cfg;
}
function writeStoreConfig(cfg) {
  try {
    fs.writeFileSync(storeConfigPath(), JSON.stringify(cfg || {}, null, 2), 'utf8');
  } catch (_) {}
}

function httpGetBuffer(url, maxRedirects) {
  return new Promise((resolve, reject) => {
    const left = maxRedirects == null ? 12 : maxRedirects;
    let u;
    try { u = new URL(url); } catch (e) { reject(new Error('رابط غير صالح')); return; }
    const lib = u.protocol === 'http:' ? http : https;
    const opts = {
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + (u.search || ''),
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json,text/plain,*/*',
        'Accept-Language': 'ar,en;q=0.8'
      }
    };
    const req = lib.request(opts, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && left > 0) {
        const next = res.headers.location.startsWith('http')
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        res.resume();
        return resolve(httpGetBuffer(next, left - 1));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        // بعض ردود Google تيجي 302 جوّه HTML — نحاول نطلع redirect
        if (buf.length < 8000) {
          const s = buf.toString('utf8');
          const m = s.match(/location\.replace\(["']([^"']+)["']\)/i) ||
            s.match(/meta\s+http-equiv=["']refresh["'][^>]*url=([^"'\s>]+)/i);
          if (m && left > 0) {
            try {
              const next = m[1].startsWith('http') ? m[1] : new URL(m[1], url).href;
              return resolve(httpGetBuffer(next, left - 1));
            } catch (_) {}
          }
        }
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode));
          return;
        }
        resolve({ buf, headers: res.headers, status: res.statusCode || 200, finalUrl: url });
      });
    });
    req.on('error', reject);
    req.setTimeout(120000, () => { try { req.destroy(); } catch (_) {} reject(new Error('انتهت مهلة التحميل')); });
    req.end();
  });
}

/** تحميل متجر مع تقدّم / إيقاف / إلغاء */
const _storeDlJobs = new Map();

function httpGetBufferWithCtrl(url, opts) {
  opts = opts || {};
  const maxRedirects = opts.maxRedirects == null ? 12 : opts.maxRedirects;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const job = opts.job || null;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { reject(new Error('رابط غير صالح')); return; }
    const lib = u.protocol === 'http:' ? http : https;
    const reqOpts = {
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + (u.search || ''),
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'ar,en;q=0.8'
      }
    };
    const req = lib.request(reqOpts, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && maxRedirects > 0) {
        const next = res.headers.location.startsWith('http')
          ? res.headers.location
          : new URL(res.headers.location, url).href;
        res.resume();
        return resolve(httpGetBufferWithCtrl(next, Object.assign({}, opts, { maxRedirects: maxRedirects - 1 })));
      }
      if (job) { job.res = res; job.req = req; }
      const totalHdr = parseInt(res.headers['content-length'] || '0', 10) || 0;
      if (job) job.total = totalHdr || job.expectedTotal || 0;
      const chunks = [];
      let received = 0;
      let lastEmit = 0;
      res.on('data', (c) => {
        if (job && job.cancelled) {
          try { req.destroy(); } catch (_) {}
          try { res.destroy(); } catch (_) {}
          return;
        }
        chunks.push(c);
        received += c.length;
        if (job) job.received = received;
        const now = Date.now();
        if (onProgress && (now - lastEmit > 60 || (job && job.total && received >= job.total))) {
          lastEmit = now;
          const tot = (job && job.total) || totalHdr || (job && job.expectedTotal) || 0;
          try {
            onProgress({
              received,
              total: tot,
              pct: tot ? Math.min(99, Math.floor((received / tot) * 100)) : 0
            });
          } catch (_) {}
        }
        if (job && job.paused) {
          try { res.pause(); } catch (_) {}
        }
      });
      res.on('end', () => {
        if (job && job.cancelled) {
          const err = new Error('cancelled');
          err.cancelled = true;
          reject(err);
          return;
        }
        const buf = Buffer.concat(chunks);
        if (buf.length < 8000) {
          const s = buf.toString('utf8');
          const m = s.match(/location\.replace\(["']([^"']+)["']\)/i) ||
            s.match(/meta\s+http-equiv=["']refresh["'][^>]*url=([^"'\s>]+)/i);
          if (m && maxRedirects > 0) {
            try {
              const next = m[1].startsWith('http') ? m[1] : new URL(m[1], url).href;
              return resolve(httpGetBufferWithCtrl(next, Object.assign({}, opts, { maxRedirects: maxRedirects - 1 })));
            } catch (_) {}
          }
        }
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error('HTTP ' + res.statusCode));
          return;
        }
        if (onProgress) {
          try { onProgress({ received: buf.length, total: buf.length, pct: 100 }); } catch (_) {}
        }
        resolve({ buf, headers: res.headers, status: res.statusCode || 200, finalUrl: url });
      });
      res.on('error', (e) => {
        if (job && job.cancelled) {
          const err = new Error('cancelled');
          err.cancelled = true;
          reject(err);
        } else reject(e);
      });
    });
    if (job) job.req = req;
    req.on('error', (e) => {
      if (job && job.cancelled) {
        const err = new Error('cancelled');
        err.cancelled = true;
        reject(err);
      } else reject(e);
    });
    req.setTimeout(300000, () => {
      try { req.destroy(); } catch (_) {}
      reject(new Error('انتهت مهلة التحميل'));
    });
    req.end();
  });
}


async function driveListFolder(folderId, apiKey) {
  const q = encodeURIComponent("'" + folderId + "' in parents and trashed=false");
  const fields = encodeURIComponent('files(id,name,mimeType,modifiedTime,size),nextPageToken');
  let pageToken = '';
  const files = [];
  for (let page = 0; page < 10; page++) {
    let url = 'https://www.googleapis.com/drive/v3/files?q=' + q +
      '&fields=' + fields +
      '&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true&key=' + encodeURIComponent(apiKey);
    if (pageToken) url += '&pageToken=' + encodeURIComponent(pageToken);
    const { buf } = await httpGetBuffer(url);
    const data = JSON.parse(buf.toString('utf8'));
    if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
    (data.files || []).forEach((f) => files.push(f));
    pageToken = data.nextPageToken || '';
    if (!pageToken) break;
  }
  return files;
}

async function driveDownloadFile(fileId, apiKey) {
  // API media download
  if (apiKey) {
    try {
      const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
        '?alt=media&key=' + encodeURIComponent(apiKey);
      const r = await httpGetBuffer(url);
      if (r.buf && r.buf.length > 100) return r.buf;
    } catch (_) {}
  }
  // uc export (public files)
  let url = 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fileId) + '&confirm=t';
  let r = await httpGetBuffer(url);
  const ct = String((r.headers && (r.headers['content-type'] || r.headers['Content-Type'])) || '');
  // virus scan HTML page
  if (ct.indexOf('text/html') >= 0) {
    const html = r.buf.toString('utf8');
    const m = html.match(/confirm=([0-9A-Za-z_]+)[&"]/) || html.match(/\/uc\?export=download&amp;confirm=([0-9A-Za-z_]+)/);
    if (m) {
      url = 'https://drive.google.com/uc?export=download&confirm=' + m[1] + '&id=' + encodeURIComponent(fileId);
      r = await httpGetBuffer(url);
    }
  }
  return r.buf;
}

function guessPlayNetFromName(name) {
  const n = String(name || '').toLowerCase();
  if (/online|أونلاين|اونلاين/.test(n)) return 'online';
  if (/offline|أوفلاين|اوفلاين/.test(n)) return 'offline';
  return 'offline';
}
function displayNameFromZip(fileName) {
  return String(fileName || '')
    .replace(/\.zip$/i, '')
    .replace(/[_\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'لعبة';
}

/* أداء وفريمات أعلى */
[
  'ignore-gpu-blocklist',
  'enable-gpu-rasterization',
  'enable-zero-copy',
  'enable-native-gpu-memory-buffers',
  'force_high_performance_gpu',
  'disable-renderer-backgrounding',
  'disable-background-timer-throttling',
  'disable-backgrounding-occluded-windows',
  'disable-ipc-flooding-protection'
].forEach((s) => app.commandLine.appendSwitch(s));
app.commandLine.appendSwitch('high-dpi-support', '1');
app.commandLine.appendSwitch('use-angle', 'd3d11'); // v271: صراحة DirectX 11 على ويندوز
app.commandLine.appendSwitch('num-raster-threads', '4');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization,UseSkiaRenderer');

const ALLOWED_PERMS = new Set([
  'media', 'display-capture', 'notifications', 'fullscreen',
  'pointerLock', 'clipboard-read', 'clipboard-sanitized-write', 'keyboardLock'
]);

let hawa = null;
let port = 0;
let dataDir = '';
let quitting = false;
let intentionalClose = false;
let exitConfirmBusy = false;
let allowAppQuit = false;

let splashWindow = null;
let modeWindow = null;      // اختيار الوضع
let projectsWindow = null;  // قائمة المشاريع
let gamesWindow = null;     // قائمة الألعاب العادية
let myGamesWindow = null;   // ألعابي
let buildWindow = null;     // البناء الكبير
let playWindow = null;      // التشغيل الكبير
/** آخر نافذة عمل كبيرة (للتوافق مع كود IPC اللي بيستخدم mainWindow) */
let mainWindow = null;

function appRoot() {
  return app.getAppPath();
}
function iconPath() {
  const p = path.join(appRoot(), 'favicon.ico');
  return fs.existsSync(p) ? p : undefined;
}
function preloadPath() {
  return path.join(__dirname, 'preload.js');
}
function ownOrigin() {
  return 'http://127.0.0.1:' + port;
}

/* ---------- فهارس المشاريع ---------- */
function projectsIndexPath() {
  return path.join(app.getPath('userData'), 'hawa-projects-index.json');
}
function readJsonSafe(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}
function writeJsonSafe(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
  } catch (e) { console.warn(e); }
}
function readProjects() {
  const data = readJsonSafe(projectsIndexPath(), { projects: [] });
  return Array.isArray(data.projects) ? data.projects : [];
}
function writeProjects(list) {
  writeJsonSafe(projectsIndexPath(), { projects: list || [], updatedAt: Date.now() });
}
function safeName(name) {
  return String(name || 'project').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 60) || 'project';
}


/* ---------- مكتبة الألعاب (ألعابي) ---------- */
function libraryConfigPath() {
  return path.join(app.getPath('userData'), 'hawa-library-config.json');
}
function getLibraryRoot() {
  const cfg = readJsonSafe(libraryConfigPath(), {});
  if (cfg.root && fs.existsSync(cfg.root)) return cfg.root;
  const def = path.join(dataDir || path.join(os.homedir(), 'HawaEngineData'), 'games-library');
  try { fs.mkdirSync(def, { recursive: true }); } catch (_) {}
  return def;
}
function setLibraryRoot(root) {
  writeJsonSafe(libraryConfigPath(), { root: root, updatedAt: Date.now() });
}
function libraryIndexPath(root) {
  return path.join(root || getLibraryRoot(), 'index.json');
}
function readLibraryIndex() {
  const root = getLibraryRoot();
  try { fs.mkdirSync(root, { recursive: true }); } catch (_) {}
  const data = readJsonSafe(libraryIndexPath(root), { games: [] });
  return { root, games: Array.isArray(data.games) ? data.games : [] };
}
function writeLibraryIndex(root, games) {
  writeJsonSafe(libraryIndexPath(root), { games: games || [], updatedAt: Date.now() });
}
function newGameId() {
  return 'g_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}
function safeFolderName(name) {
  return String(name || 'game').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80) || 'game';
}
function ensureLibraryBuckets(root) {
  try {
    fs.mkdirSync(path.join(root, 'offline'), { recursive: true });
    fs.mkdirSync(path.join(root, 'online'), { recursive: true });
  } catch (_) {}
}
function resolveGameRel(root, g) {
  if (!g) return null;
  if (g.relPath) {
    const full = path.join(root, g.relPath);
    if (fs.existsSync(path.join(full, 'game.json')) || fs.existsSync(full)) return g.relPath;
  }
  if (g.id && fs.existsSync(path.join(root, g.id, 'game.json'))) return g.id;
  const net = (g.playNet === 'online') ? 'online' : 'offline';
  const folder = g.folderName || safeFolderName(g.name || g.id || 'game');
  const cand = path.join(net, folder);
  if (fs.existsSync(path.join(root, cand, 'game.json'))) return cand;
  return g.relPath || g.id || cand;
}
function gameDir(root, idOrMeta) {
  let g = null;
  if (idOrMeta && typeof idOrMeta === 'object') g = idOrMeta;
  else {
    try {
      const { games } = readLibraryIndex();
      g = games.find(x => x && x.id === idOrMeta);
    } catch (_) {}
  }
  if (g) {
    const rel = resolveGameRel(root, g);
    return path.join(root, rel);
  }
  return path.join(root, String(idOrMeta || ''));
}
function progressDir(root, idOrMeta) {
  return path.join(gameDir(root, idOrMeta), 'progress');
}
function uniqueGameFolder(root, net, baseName) {
  ensureLibraryBuckets(root);
  const bucket = net === 'online' ? 'online' : 'offline';
  let name = safeFolderName(baseName);
  let rel = path.join(bucket, name);
  let n = 2;
  while (fs.existsSync(path.join(root, rel))) {
    rel = path.join(bucket, name + '_' + n);
    n += 1;
    if (n > 200) break;
  }
  return String(rel).replace(/\\/g, '/');
}
/** ملف التقدم التلقائي الثابت — آخر جلسة لعب (يتحدّث بالكتابة فوقه) */
const AUTO_PROGRESS_FILE = '__auto__.json';
const AUTO_PROGRESS_LABEL = 'التقدم التلقائي';

/** اسم العرض: «اسم التقدم · اسم اللاعب» */
function formatProgressDisplayName(baseName, playerName, isAuto) {
  const base = String(baseName || (isAuto ? AUTO_PROGRESS_LABEL : 'تقدم')).trim() || (isAuto ? AUTO_PROGRESS_LABEL : 'تقدم');
  const pn = String(playerName || '').trim();
  if (!pn) return base;
  if (base.indexOf('·') !== -1 && base.indexOf(pn) !== -1) return base;
  if (base.endsWith(pn) || base.indexOf('· ' + pn) !== -1) return base;
  return base + ' · ' + pn;
}

function listProgressFiles(root, id) {
  const dir = progressDir(root, id);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!/\.json$/i.test(f) || f === '_index.json') continue;
    const fp = path.join(dir, f);
    try {
      const st = fs.statSync(fp);
      if (!st.isFile()) continue;
      let meta = {};
      try {
        const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
        meta.name = j.name || j.label || f.replace(/\.json$/i, '');
        meta.playerName = j.playerName || j.player || '';
        meta.exportedAt = j.exportedAt || null;
        meta.kind = j.kind || '';
        meta.isAuto = !!(j.isAuto || f === AUTO_PROGRESS_FILE);
      } catch (_) {
        meta.name = f.replace(/\.json$/i, '');
        meta.isAuto = f === AUTO_PROGRESS_FILE;
      }
      const isAuto = meta.isAuto || f === AUTO_PROGRESS_FILE;
      const display = formatProgressDisplayName(
        isAuto ? AUTO_PROGRESS_LABEL : meta.name,
        meta.playerName,
        isAuto
      );
      out.push({
        file: f,
        path: fp,
        name: display,
        playerName: meta.playerName || '',
        exportedAt: meta.exportedAt || st.mtimeMs,
        mtime: st.mtimeMs,
        size: st.size,
        isAuto: !!isAuto
      });
    } catch (_) {}
  }
  out.sort((a, b) => {
    if (a.isAuto && !b.isAuto) return -1;
    if (!a.isAuto && b.isAuto) return 1;
    return (b.mtime || 0) - (a.mtime || 0);
  });
  return out;
}
function markLatestProgress(root, id, fileName) {
  try {
    const dir = progressDir(root, id);
    fs.mkdirSync(dir, { recursive: true });
    // latest = آخر لعب فعلي (غالبًا التلقائي)
    writeJsonSafe(path.join(dir, '_index.json'), {
      latest: fileName,
      auto: AUTO_PROGRESS_FILE,
      at: Date.now()
    });
  } catch (_) {}
}
function getLatestProgressName(root, id) {
  try {
    const idx = readJsonSafe(path.join(progressDir(root, id), '_index.json'), {});
    // أولوية للتلقائي لو موجود
    const dir = progressDir(root, id);
    if (fs.existsSync(path.join(dir, AUTO_PROGRESS_FILE))) return AUTO_PROGRESS_FILE;
    return idx.latest || '';
  } catch (_) { return ''; }
}
/** تحديث التقدم التلقائي (كتابة فوق __auto__.json) = آخر مكان لعب */
function saveAutoProgressToLibrary(id, progressObj) {
  const { root, games } = readLibraryIndex();
  const g = games.find(x => x && x.id === id) || { id: id };
  const dir = progressDir(root, g);
  fs.mkdirSync(dir, { recursive: true });
  const playerName = String(
    (progressObj && (progressObj.playerName || progressObj.player)) || ''
  ).trim();
  const display = formatProgressDisplayName(AUTO_PROGRESS_LABEL, playerName, true);
  const payload = Object.assign({}, progressObj || {}, {
    kind: (progressObj && progressObj.kind) || 'hawa-progress',
    name: display,
    playerName: playerName || (progressObj && progressObj.playerName) || '',
    isAuto: true,
    savedAt: new Date().toISOString(),
    libraryGameId: id
  });
  const fp = path.join(dir, AUTO_PROGRESS_FILE);
  // اكتب فوق التلقائي دائماً — آخر لحظة لعب (مش نسخة من الملف اليدوي القديم)
  fs.writeFileSync(fp, JSON.stringify(payload, null, 2), 'utf8');
  try { const st = fs.statSync(fp); } catch (_) {}
  markLatestProgress(root, g, AUTO_PROGRESS_FILE);
  return { ok: true, file: AUTO_PROGRESS_FILE, name: display, path: fp, auto: true, playerName: playerName, savedAt: payload.savedAt };
}
function saveProgressToLibrary(id, progressObj, displayName, opts) {
  const asAuto = !!(opts && opts.auto);
  const labelIn = String(displayName || (progressObj && progressObj.name) || '').trim();
  if (asAuto || labelIn === AUTO_PROGRESS_LABEL || labelIn === '__auto__' || labelIn === 'auto' ||
      labelIn.indexOf(AUTO_PROGRESS_LABEL) === 0) {
    return saveAutoProgressToLibrary(id, progressObj);
  }
  const { root, games } = readLibraryIndex();
  const g = games.find(x => x && x.id === id) || { id: id };
  const dir = progressDir(root, g);
  fs.mkdirSync(dir, { recursive: true });
  const playerName = String(
    (progressObj && (progressObj.playerName || progressObj.player)) || ''
  ).trim();
  // شيل لاحقة اللاعب من الاسم لو المستخدم كتبها، بعدين نضيفها نظيفة
  let baseLabel = labelIn || 'progress';
  if (playerName && baseLabel.indexOf('·') !== -1) {
    baseLabel = baseLabel.split('·')[0].trim() || baseLabel;
  }
  const display = formatProgressDisplayName(baseLabel, playerName, false);
  const safe = safeFolderName(baseLabel + (playerName ? '_' + playerName : ''));
  let fileName = safe + '.json';
  if (fileName === AUTO_PROGRESS_FILE) fileName = 'progress.json';
  if (fs.existsSync(path.join(dir, fileName))) {
    let n = 2;
    while (fs.existsSync(path.join(dir, safe + '_' + n + '.json')) && n < 500) n++;
    fileName = safe + '_' + n + '.json';
  }
  const payload = Object.assign({}, progressObj || {}, {
    kind: (progressObj && progressObj.kind) || 'hawa-progress',
    name: display,
    playerName: playerName || (progressObj && progressObj.playerName) || '',
    isAuto: false,
    savedAt: new Date().toISOString(),
    libraryGameId: id
  });
  fs.writeFileSync(path.join(dir, fileName), JSON.stringify(payload, null, 2), 'utf8');
  // أي حفظ يدوي = آخر جلسة لعب → حدّث التلقائي كمان
  try { saveAutoProgressToLibrary(id, progressObj); } catch (_) {}
  markLatestProgress(root, g, AUTO_PROGRESS_FILE);
  return { ok: true, file: fileName, name: display, path: path.join(dir, fileName), playerName: playerName };
}

function ensureProjectLayout(projectDir) {
  ['data', path.join('data', 'assets'), 'scripts', 'scripted_objects'].forEach(function (rel) {
    const d = path.join(projectDir, rel);
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
}

/* ---------- تأكيد إغلاق ---------- */
async function showExitConfirm(parentWin) {
  if (exitConfirmBusy) return false;
  exitConfirmBusy = true;
  return await new Promise(function (resolve) {
    let settled = false;
    let confWin = null;
    const finish = (yes) => {
      if (settled) return;
      settled = true;
      exitConfirmBusy = false;
      try {
        if (confWin && !confWin.isDestroyed()) {
          intentionalClose = true;
          confWin.destroy();
        }
      } catch (_) {}
      confWin = null;
      // متصفرش intentionalClose لو هنقفل التطبيق فعلاً (يمنع سباق مع close guard)
      setTimeout(() => {
        if (!quitting && !allowAppQuit) intentionalClose = false;
      }, 800);
      resolve(!!yes);
    };
    try {
      confWin = new BrowserWindow({
        width: 400, height: 240, resizable: false, minimizable: false, maximizable: false,
        fullscreenable: false, center: true, modal: true,
        parent: (parentWin && !parentWin.isDestroyed()) ? parentWin : undefined,
        frame: false, transparent: true, hasShadow: true, autoHideMenuBar: true,
        backgroundColor: '#00000000', title: 'تأكيد الإغلاق', icon: iconPath(),
        webPreferences: {
          nodeIntegration: false, contextIsolation: true, sandbox: false,
          preload: path.join(__dirname, 'preload-exit.js')
        }
      });
      confWin.setMenuBarVisibility(false);
      confWin.on('closed', () => { if (!settled) finish(false); });
      const onResult = (_evt, yes) => {
        try { ipcMain.removeListener('exit-confirm-result', onResult); } catch (_) {}
        finish(!!yes);
      };
      ipcMain.once('exit-confirm-result', onResult);
      confWin.loadFile(path.join(appRoot(), 'exit-confirm.html'));
      confWin.once('ready-to-show', () => { try { confWin.show(); confWin.focus(); } catch (_) {} });
      setTimeout(() => { if (!settled) finish(false); }, 60000);
    } catch (e) {
      exitConfirmBusy = false;
      resolve(false);
    }
  });
}


function attachCloseGuard(win, opts) {
  if (!win || win._hawaCloseGuard) return;
  win._hawaCloseGuard = true;
  const isWork = !!(opts && opts.work); // بناء / لعب
  win.on('close', async (ev) => {
    if (intentionalClose || quitting || allowAppQuit) return;
    if (!isWork) {
      return;
    }
    ev.preventDefault();
    try { win.show(); win.focus(); } catch (_) {}

    // نافذة اللعب: X = رجوع لصفحة ألعابي (مش قفل المحرك كله)
    const isPlay = (win === playWindow);
    if (isPlay) {
      try {
        await win.webContents.executeJavaScript(`(function(){
          try { window.__hawaIntentionalLeave = true; } catch(e){}
          try { if (document.pointerLockElement) document.exitPointerLock(); } catch(e){}
          try { if (typeof NetMP !== 'undefined' && NetMP) { try{NetMP.announceLeave()}catch(e1){} try{NetMP.stop()}catch(e2){} } } catch(e){}
          return true;
        })()`);
      } catch (_) {}
      try {
        convertWindowToMyGames(win, '/my-games.html?desktop=1');
      } catch (_) {
        try { openMyGamesWindow('/my-games.html?desktop=1'); } catch (__) {}
      }
      return;
    }

    // البناء: تأكيد ثم قفل التطبيق
    let ok = await showExitConfirm(win);
    if (ok) {
      allowAppQuit = true;
      intentionalClose = true;
      quitting = true;
      try {
        await Promise.race([
          win.webContents.executeJavaScript(`(function(){
            try { window.__hawaIntentionalLeave = true; } catch(e){}
            try { if (typeof NetMP !== 'undefined' && NetMP) { try{NetMP.announceLeave()}catch(e1){} try{NetMP.stop()}catch(e2){} } } catch(e){}
            return true;
          })()`),
          new Promise(r => setTimeout(r, 900))
        ]);
      } catch (_) {}
      try { if (hawa) hawa.stop(); } catch (_) {}
      try {
        BrowserWindow.getAllWindows().forEach(w => {
          try {
            if (!w.isDestroyed()) {
              intentionalClose = true;
              w.destroy();
            }
          } catch (_) {}
        });
      } catch (_) {}
      setTimeout(() => { try { app.exit(0); } catch (_) {} }, 600).unref();
      try { app.quit(); } catch (_) {}
    }
  });
}

function wireExternal(win) {
  const own = () => ownOrigin();
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const u = String(url || '');
    const name = String(frameName || '');
    if (name === 'hawaPlayView' || u === '' || u === 'about:blank' || u.indexOf('about:blank') === 0) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960, height: 600, minWidth: 480, minHeight: 320,
          title: 'اختبار — Hawa Engine', autoHideMenuBar: true,
          backgroundColor: '#08060f', icon: iconPath(),
          parent: (buildWindow && !buildWindow.isDestroyed()) ? buildWindow : undefined,
          webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
        }
      };
    }
    // روابط داخلية: افتح في نفس نوع النافذة المناسبة
    if (u.startsWith(own()) || u.startsWith('http://127.0.0.1:') || u.startsWith('http://localhost:')) {
      try {
        if (/\/build\.html/i.test(u)) openBuildWindow(u);
        else if (/\/play\.html/i.test(u)) openPlayWindow(u);
        else if (/\/projects\.html/i.test(u)) openProjectsWindow(u);
        else if (/\/my-games\.html/i.test(u)) openMyGamesWindow(u);
        else if (/\/game\.html|\/games/i.test(u)) openGamesWindow(u);
        else if (/\/index\.html/i.test(u)) openModeWindow(u);
        else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(u);
        else if (win && !win.isDestroyed()) win.loadURL(u);
      } catch (_) {}
      return { action: 'deny' };
    }
    if (/^https?:/i.test(u)) {
      try { shell.openExternal(u); } catch (_) {}
    }
    return { action: 'deny' };
  });
  try {
    win.webContents.on('will-navigate', (e, url) => {
      const o = own();
      if (url.startsWith(o) || url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:')) {
        // لو الصفحة بتحاول تروح لدور مختلف → نافذة جديدة بالحجم المناسب
        try {
          if (/\/build\.html/i.test(url) && win !== buildWindow) {
            e.preventDefault(); openBuildWindow(url); return;
          }
          if (/\/play\.html/i.test(url) && win !== playWindow) {
            e.preventDefault(); openPlayWindow(url); return;
          }
          if (/\/projects\.html/i.test(url) && win !== projectsWindow) {
            e.preventDefault(); openProjectsWindow(url);
            try { if (win === modeWindow) { safeDestroy(modeWindow); modeWindow = null; } } catch (_) {}
            return;
          }
          if (/\/my-games\.html/i.test(url) && win !== myGamesWindow) {
            e.preventDefault();
            // من اللعب/الجيم: حوّل نفس النافذة لصفحة ألعابي (من غير طبقات)
            if (win === playWindow || win === gamesWindow || win === buildWindow) {
              convertWindowToMyGames(win, url.replace(/^https?:\/\/[^/]+/, '') || '/my-games.html?desktop=1');
            } else {
              openMyGamesWindow(url);
            }
            return;
          }
          if (/\/(game\.html|games)/i.test(url) && win !== gamesWindow && win !== myGamesWindow) {
            e.preventDefault(); openGamesWindow(url);
            try { if (win === modeWindow) { safeDestroy(modeWindow); modeWindow = null; } } catch (_) {}
            return;
          }
          if (/\/index\.html/i.test(url) && win !== modeWindow) {
            e.preventDefault(); openModeWindow(url); return;
          }
        } catch (_) {}
        return;
      }
      if (/^https?:/i.test(url)) {
        e.preventDefault();
        try { shell.openExternal(url); } catch (_) {}
      }
    });
  } catch (_) {}
  try {
    win.webContents.on('did-create-window', (child) => {
      try { child.setMenuBarVisibility(false); child.setAutoHideMenuBar(true); } catch (_) {}
    });
  } catch (_) {}
}

function basePrefs() {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    backgroundThrottling: false,
    spellcheck: false,
    preload: preloadPath()
  };
}

function destroyWin(refName) {
  try {
    const w = ({ splashWindow, modeWindow, projectsWindow, gamesWindow, myGamesWindow, buildWindow, playWindow })[refName];
    // evaluated below
  } catch (_) {}
}

function safeDestroy(win) {
  try {
    if (win && !win.isDestroyed()) {
      intentionalClose = true;
      win.destroy();
      setTimeout(() => { intentionalClose = false; }, 150);
    }
  } catch (_) {}
}

/** اقفل كل النوافذ ما عدا الدور المطلوب — منع التراكم */
function closeAllExcept(keep) {
  const map = {
    splash: () => splashWindow,
    mode: () => modeWindow,
    projects: () => projectsWindow,
    games: () => gamesWindow,
    mygames: () => myGamesWindow,
    build: () => buildWindow,
    play: () => playWindow
  };
  for (const [k, get] of Object.entries(map)) {
    if (k === keep) continue;
    try {
      const w = get();
      if (w && !w.isDestroyed()) {
        if (k === 'splash') { safeDestroy(w); splashWindow = null; }
        else if (k === 'mode') { safeDestroy(w); modeWindow = null; }
        else if (k === 'projects') { safeDestroy(w); projectsWindow = null; }
        else if (k === 'games') { safeDestroy(w); gamesWindow = null; }
        else if (k === 'mygames') { safeDestroy(w); myGamesWindow = null; }
        else if (k === 'build') { safeDestroy(w); buildWindow = null; }
        else if (k === 'play') { safeDestroy(w); playWindow = null; }
      }
    } catch (_) {}
  }
}


/** شارة أيقونة شريط المهام حسب وضع الصفحة (ويندوز) */
function overlayIconPath(kind) {
  try {
    return path.join(__dirname, 'overlay-' + kind + '.png');
  } catch (_) {
    return '';
  }
}
function setWindowModeOverlay(win, kind) {
  try {
    if (!win || win.isDestroyed()) return;
    // لوجو المحرك يفضل دائماً أيقونة الشريط الأساسية — الرموز الصغيرة Overlay فقط
    try {
      const logo = nativeImage.createFromPath(iconPath());
      if (logo && !logo.isEmpty()) win.setIcon(logo);
    } catch (_) {}
    if (process.platform !== 'win32') return;
    const map = {
      store: ['store', 'المتجر'],
      build: ['build', 'البناء'],
      play: ['play', 'اللعب'],
      games: ['games', 'ألعابي'],
      mygames: ['games', 'ألعابي'],
      home: ['home', 'الرئيسية'],
      mode: ['home', 'الرئيسية']
    };
    const entry = map[kind] || null;
    if (!entry) {
      try { win.setOverlayIcon(null, ''); } catch (_) {}
      return;
    }
    const p = overlayIconPath(entry[0]);
    if (!p || !fs.existsSync(p)) {
      try { win.setOverlayIcon(null, ''); } catch (_) {}
      return;
    }
    const img = nativeImage.createFromPath(p);
    if (!img || img.isEmpty()) {
      try { win.setOverlayIcon(null, ''); } catch (_) {}
      return;
    }
    win.setOverlayIcon(img, entry[1]);
  } catch (_) {}
}
function overlayKindFromUrl(url) {
  const u = String(url || '').toLowerCase();
  if (u.indexOf('store.html') >= 0) return 'store';
  if (u.indexOf('build.html') >= 0 || u.indexOf('projects.html') >= 0) return 'build';
  if (u.indexOf('play.html') >= 0 || u.indexOf('game.html') >= 0 || u.indexOf('play-mode.html') >= 0) return 'play';
  if (u.indexOf('my-games.html') >= 0) return 'games';
  if (u.indexOf('mode-select.html') >= 0 || u.indexOf('splash.html') >= 0 || u.indexOf('index.html') >= 0) return 'home';
  return '';
}
function wireOverlayForWindow(win) {
  if (!win || win.isDestroyed()) return;
  const apply = () => {
    try {
      const url = win.webContents.getURL();
      setWindowModeOverlay(win, overlayKindFromUrl(url));
    } catch (_) {}
  };
  try {
    win.webContents.on('did-finish-load', apply);
    win.webContents.on('did-navigate', apply);
    win.webContents.on('did-navigate-in-page', apply);
  } catch (_) {}
  setTimeout(apply, 300);
}

function createSizedWindow(opts) {
  const win = new BrowserWindow({
    width: opts.width,
    height: opts.height,
    minWidth: opts.minWidth || Math.min(400, opts.width),
    minHeight: opts.minHeight || Math.min(300, opts.height),
    resizable: opts.resizable !== false,
    maximizable: opts.maximizable !== false,
    minimizable: opts.minimizable !== false,
    closable: opts.closable !== false,
    frame: opts.frame !== false,
    transparent: !!opts.transparent,
    backgroundColor: opts.backgroundColor || '#0b0912',
    title: opts.title || 'Hawa Engine',
    autoHideMenuBar: true,
    show: false,
    center: true,
    icon: iconPath(),
    webPreferences: basePrefs()
  });
  win.setMenuBarVisibility(false);
  wireExternal(win);
  attachCloseGuard(win, { work: !!opts.work });
  try { wireOverlayForWindow(win); } catch (_) {}
  try { win.webContents.setFrameRate(60); } catch (_) {}
  win.once('ready-to-show', () => {
    try {
      win.show();
      win.focus();
      if (opts.maximize) try { win.maximize(); } catch (_) {}
      try {
        const url = win.webContents.getURL();
        if (url) setWindowModeOverlay(win, overlayKindFromUrl(url));
      } catch (_) {}
    } catch (_) {}
  });
  return win;
}

function loadIn(win, urlPath) {
  const url = urlPath.startsWith('http') ? urlPath : (ownOrigin() + urlPath);
  win.loadURL(url);
  try { win.show(); win.focus(); } catch (_) {}
}

/** نافذة التحميل — طولية وكاملة */
function openSplashWindow() {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.show(); splashWindow.focus();
    return splashWindow;
  }
  splashWindow = createSizedWindow({
    width: 360, height: 420, minWidth: 320, minHeight: 360,
    resizable: false, maximizable: false, minimizable: false, closable: false,
    frame: false,
    title: 'Hawa Engine — تحميل',
    backgroundColor: '#0b0912'
  });
  try { splashWindow.setMenu(null); } catch (_) {}
  try { splashWindow.setAlwaysOnTop(true, 'screen-saver'); } catch (_) {}
  try { splashWindow.center(); } catch (_) {}
  splashWindow.on('closed', () => { splashWindow = null; });
  return splashWindow;
}

/** اختيار الوضع — أكبر شوية من التحميل */
function openModeWindow(urlPath) {
  const pathUrl = urlPath || '/index.html?desktop=1&intro=1';
  if (modeWindow && !modeWindow.isDestroyed()) {
    loadIn(modeWindow, pathUrl);
    modeWindow.show(); modeWindow.focus();
    mainWindow = modeWindow;
    try { closeAllExcept('mode'); } catch (_) {}
    return modeWindow;
  }
  modeWindow = createSizedWindow({
    width: 780, height: 560, minWidth: 780, minHeight: 560,
    resizable: false,
    maximizable: false,
    minimizable: true,
    closable: true,
    frame: false,
    title: 'Hawa Engine — اختيار الوضع',
    backgroundColor: '#0b0912'
  });
  modeWindow.on('closed', () => {
    modeWindow = null;
    // لو قفل اختيار الوضع ومفيش نوافذ تانية → خروج
    setTimeout(() => {
      if (!quitting && BrowserWindow.getAllWindows().length === 0) {
        allowAppQuit = true; quitting = true;
        try { if (hawa) hawa.stop(); } catch (_) {}
        app.quit();
      }
    }, 200);
  });
  loadIn(modeWindow, pathUrl);
  mainWindow = modeWindow;
  closeAllExcept('mode');
  return modeWindow;
}

/** مشاريع — نافذة صغيرة */
function openProjectsWindow(urlPath) {
  const pathUrl = urlPath || '/projects.html?desktop=1';
  if (projectsWindow && !projectsWindow.isDestroyed()) {
    loadIn(projectsWindow, pathUrl);
    projectsWindow.show(); projectsWindow.focus();
    mainWindow = projectsWindow;
    try { closeAllExcept('projects'); } catch (_) {}
    return projectsWindow;
  }
  projectsWindow = createSizedWindow({
    width: 620, height: 520, minWidth: 520, minHeight: 420,
    title: 'Hawa Engine — المشاريع',
    backgroundColor: '#0b0912'
  });
  projectsWindow.on('closed', () => { projectsWindow = null; });
  loadIn(projectsWindow, pathUrl);
  mainWindow = projectsWindow;
  closeAllExcept('projects');
  return projectsWindow;
}

/** قائمة الألعاب العادية */
function openGamesWindow(urlPath) {
  let pathUrl = urlPath || '/games?desktop=1';
  // قائمة الألعاب العادية ملغاة — إلا جلسة ألعابي (lib=1)
  if (!/[?&]lib=1/.test(pathUrl) && !/auto=/.test(pathUrl)) {
    return openMyGamesWindow('/my-games.html?desktop=1');
  }
  // أخفِ ألعابي قبل إظهار أي نافذة تانية
  try {
    if (myGamesWindow && !myGamesWindow.isDestroyed()) {
      try { myGamesWindow.hide(); } catch (_) {}
      try { myGamesWindow.setOpacity(0); } catch (_) {}
    }
  } catch (_) {}
  if (gamesWindow && !gamesWindow.isDestroyed()) {
    loadIn(gamesWindow, pathUrl);
    gamesWindow.show(); gamesWindow.focus();
    try { gamesWindow.maximize(); } catch (_) {}
    mainWindow = gamesWindow;
    try { closeAllExcept('games'); } catch (_) {}
    return gamesWindow;
  }
  gamesWindow = createSizedWindow({
    width: 1280, height: 860, minWidth: 960, minHeight: 640,
    title: 'Hawa Engine — الألعاب',
    backgroundColor: '#0b0912',
    maximize: true
  });
  gamesWindow.on('closed', () => { gamesWindow = null; });
  loadIn(gamesWindow, pathUrl);
  mainWindow = gamesWindow;
  closeAllExcept('games');
  return gamesWindow;
}

/** ألعابي — صفحة منفصلة (index للألعاب) */
function openStoreWindow(urlPath) {
  const pathUrl = urlPath || '/store.html?desktop=1';
  const full = pathUrl.startsWith('http') ? pathUrl : (ownOrigin() + pathUrl);
  intentionalClose = true;
  for (const key of ['play', 'build', 'games']) {
    try {
      const w = ({ play: playWindow, build: buildWindow, games: gamesWindow })[key];
      if (w && !w.isDestroyed() && w !== myGamesWindow) {
        try { w.destroy(); } catch (_) {}
      }
      if (key === 'play') playWindow = null;
      if (key === 'build') buildWindow = null;
      if (key === 'games') gamesWindow = null;
    } catch (_) {}
  }
  if (myGamesWindow && !myGamesWindow.isDestroyed()) {
    try { myGamesWindow.loadURL(full); } catch (_) {}
    try { myGamesWindow.setTitle('Hawa Engine — المتجر'); } catch (_) {}
    try { setWindowModeOverlay(myGamesWindow, 'store'); } catch (_) {}
    try { myGamesWindow.show(); myGamesWindow.focus(); if (!myGamesWindow.isMaximized()) myGamesWindow.maximize(); } catch (_) {}
    mainWindow = myGamesWindow;
    setTimeout(() => { if (!quitting) intentionalClose = false; }, 400);
    return myGamesWindow;
  }
  myGamesWindow = createSizedWindow({
    width: 1280, height: 860, minWidth: 960, minHeight: 640,
    title: 'Hawa Engine — المتجر',
    backgroundColor: '#0b0912',
    maximize: true
  });
  myGamesWindow.on('closed', () => { myGamesWindow = null; });
  try { myGamesWindow.loadURL(full); } catch (_) {}
  mainWindow = myGamesWindow;
  setTimeout(() => { if (!quitting) intentionalClose = false; }, 400);
  return myGamesWindow;
}

function openMyGamesWindow(urlPath) {
  const pathUrl = urlPath || '/my-games.html?desktop=1';
  const full = pathUrl.startsWith('http') ? pathUrl : (ownOrigin() + pathUrl);

  function revive(w) {
    try {
      if (!w || w.isDestroyed()) return;
      try { w.setOpacity(1); } catch (_) {}
      try { w.setSkipTaskbar(false); } catch (_) {}
      try { w.show(); } catch (_) {}
      try { w.focus(); } catch (_) {}
      try { w.moveTop(); } catch (_) {}
      try { if (!w.isMaximized()) w.maximize(); } catch (_) {}
      try { w.setTitle('Hawa Engine — ألعابي'); } catch (_) {}
      try { setWindowModeOverlay(w, 'games'); } catch (_) {}
    } catch (_) {}
  }

  // لو الاستدعاء من نافذة اللعب/الجيم نفسها → حوّلها لصفحة ألعابي (نفس النافذة، من غير طبقات)
  // ده الحل الجذري اللي يمنع مشكلة الطبقات
  try {
    // يتظبط من IPC اللي بيمرر sender
  } catch (_) {}

  // اقفل نوافذ العمل التانية
  intentionalClose = true;
  for (const key of ['play', 'build', 'games']) {
    try {
      const w = ({ play: playWindow, build: buildWindow, games: gamesWindow })[key];
      if (w && !w.isDestroyed() && w !== myGamesWindow) {
        try { w.destroy(); } catch (_) {}
      }
      if (key === 'play') playWindow = null;
      if (key === 'build') buildWindow = null;
      if (key === 'games') gamesWindow = null;
    } catch (_) {}
  }

  if (myGamesWindow && !myGamesWindow.isDestroyed()) {
    try { myGamesWindow.loadURL(full); } catch (_) {}
    revive(myGamesWindow);
    mainWindow = myGamesWindow;
    try { closeAllExcept('mygames'); } catch (_) {}
    revive(myGamesWindow);
    setTimeout(() => { if (!quitting) intentionalClose = false; }, 400);
    return myGamesWindow;
  }

  myGamesWindow = createSizedWindow({
    width: 1280, height: 860, minWidth: 960, minHeight: 640,
    title: 'Hawa Engine — ألعابي',
    backgroundColor: '#0b0912',
    maximize: true
  });
  myGamesWindow.on('closed', () => { myGamesWindow = null; });
  try { myGamesWindow.loadURL(full); } catch (_) {}
  mainWindow = myGamesWindow;
  try { closeAllExcept('mygames'); } catch (_) {}
  revive(myGamesWindow);
  setTimeout(() => { if (!quitting) intentionalClose = false; }, 400);
  return myGamesWindow;
}

/** حوّل نافذة حالية لصفحة ألعابي (نفس الـ BrowserWindow) */
function convertWindowToMyGames(win, urlPath) {
  let pathUrl = urlPath || '/my-games.html?desktop=1';
  // كسر الكاش عشان قائمة الألعاب تتحدّث
  if (pathUrl.indexOf('t=') === -1) {
    pathUrl += (pathUrl.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now();
  }
  if (pathUrl.indexOf('desktop=') === -1) {
    pathUrl += (pathUrl.indexOf('?') >= 0 ? '&' : '?') + 'desktop=1';
  }
  const full = pathUrl.startsWith('http') ? pathUrl : (ownOrigin() + pathUrl);
  if (!win || win.isDestroyed()) return openMyGamesWindow('/my-games.html?desktop=1&t=' + Date.now());
  intentionalClose = true;
  if (win === playWindow) playWindow = null;
  if (win === gamesWindow) gamesWindow = null;
  if (win === buildWindow) buildWindow = null;
  myGamesWindow = win;
  mainWindow = win;
  try { win.setTitle('Hawa Engine — ألعابي'); } catch (_) {}
  try { win.setOpacity(1); } catch (_) {}
  try { win.show(); win.focus(); win.moveTop(); } catch (_) {}
  try { if (!win.isMaximized()) win.maximize(); } catch (_) {}
  // أوقف الشبكة قبل مغادرة صفحة اللعب عشان الخروج يبان للزملاء
  try {
    win.webContents.executeJavaScript(`(function(){
      try { window.__hawaIntentionalLeave = true; } catch(e){}
      try { if (typeof NetMP !== 'undefined' && NetMP) { try{NetMP.announceLeave()}catch(e1){} try{NetMP.stop()}catch(e2){} } } catch(e){}
      try { if (typeof VoiceChat !== 'undefined' && VoiceChat && VoiceChat.destroy) VoiceChat.destroy(); } catch(e){}
      return true;
    })()`).catch(function(){});
  } catch (_) {}
  try {
    [playWindow, buildWindow, gamesWindow].forEach(function (w) {
      if (w && !w.isDestroyed() && w !== win) {
        try { intentionalClose = true; w.destroy(); } catch (_) {}
      }
    });
    playWindow = null; buildWindow = null; gamesWindow = null;
  } catch (_) {}
  try {
    win.webContents.once('did-finish-load', () => {
      try { win.show(); win.focus(); win.moveTop(); } catch (_) {}
      // إجبار تحديث قائمة الألعاب بعد الرجوع
      try {
        win.webContents.executeJavaScript(`(function(){
          try {
            if (typeof refreshList === 'function') refreshList();
            setTimeout(function(){ try { if (typeof refreshList === 'function') refreshList(); } catch(e){} }, 400);
            setTimeout(function(){ try { if (typeof refreshList === 'function') refreshList(); } catch(e){} }, 1200);
          } catch(e){}
          return true;
        })()`).catch(function(){});
      } catch (_) {}
    });
  } catch (_) {}
  // حمّل بعد لحظة قصيرة عشان announceLeave يتبعت
  setTimeout(function () {
    try { win.loadURL(full); } catch (_) {
      try { win.loadURL(ownOrigin() + '/my-games.html?desktop=1&t=' + Date.now()); } catch (__) {}
    }
  }, 80);
  setTimeout(() => { if (!quitting) intentionalClose = false; }, 500);
  return win;
}

/** نافذة البناء الكبيرة الرسمية */
function openBuildWindow(urlPath) {
  const pathUrl = urlPath || '/build.html?desktop=1';
  if (buildWindow && !buildWindow.isDestroyed()) {
    loadIn(buildWindow, pathUrl);
    buildWindow.show(); buildWindow.focus();
    try { buildWindow.maximize(); } catch (_) {}
    mainWindow = buildWindow;
    try { closeAllExcept('build'); } catch (_) {}
    return buildWindow;
  }
  buildWindow = createSizedWindow({
    width: 1400, height: 900, minWidth: 1024, minHeight: 680,
    title: 'Hawa Engine — البناء',
    backgroundColor: '#06050a',
    maximize: true,
    work: true
  });
  buildWindow.on('closed', () => { buildWindow = null; if (mainWindow === buildWindow) mainWindow = modeWindow; });
  loadIn(buildWindow, pathUrl);
  mainWindow = buildWindow;
  closeAllExcept('build');
  return buildWindow;
}

/** نافذة التشغيل الكبيرة */
function openPlayWindow(urlPath) {
  const pathUrl = urlPath || '/play.html?desktop=1';
  // أخفِ كل الطبقات الخلفية قبل اللعب — منع وميض القوائم/البناء
  try {
    [myGamesWindow, gamesWindow, modeWindow, projectsWindow, buildWindow].forEach(function (w) {
      if (w && !w.isDestroyed()) {
        try { w.hide(); } catch (_) {}
        try { w.setOpacity(0); } catch (_) {}
      }
    });
  } catch (_) {}
  if (playWindow && !playWindow.isDestroyed()) {
    try {
      playWindow.setResizable(true);
      playWindow.setMaximizable(true);
      playWindow.setMinimumSize(1024, 680);
      if (!playWindow.isMaximized()) playWindow.maximize();
    } catch (_) {}
    loadIn(playWindow, pathUrl);
    try { playWindow.setOpacity(1); } catch (_) {}
    playWindow.show(); playWindow.focus();
    try { if (!playWindow.isMaximized()) playWindow.maximize(); } catch (_) {}
    mainWindow = playWindow;
    try { closeAllExcept('play'); } catch (_) {}
    return playWindow;
  }
  playWindow = createSizedWindow({
    width: 1400, height: 900, minWidth: 1024, minHeight: 680,
    title: 'Hawa Engine — اللعب',
    backgroundColor: '#06050a',
    maximize: true,
    work: true
  });
  playWindow.on('closed', () => { playWindow = null; });
  loadIn(playWindow, pathUrl);
  mainWindow = playWindow;
  try { setTimeout(() => { if (playWindow && !playWindow.isDestroyed() && !playWindow.isMaximized()) playWindow.maximize(); }, 50); } catch (_) {}
  closeAllExcept('play');
  return playWindow;
}

function setSplashProgress(p, msg) {
  try {
    if (!splashWindow || splashWindow.isDestroyed()) return;
    const pp = Math.max(0, Math.min(100, Number(p) || 0));
    const m = String(msg || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    splashWindow.webContents.executeJavaScript(
      "try{" +
      "window.__splashLive=true;" +
      "if(window.setSplashProgress)window.setSplashProgress(" + pp + ",'" + m + "');" +
      "var b=document.getElementById('bar');if(b)b.style.width='" + pp + "%';" +
      "var pct=document.getElementById('pct');if(pct)pct.textContent='" + Math.round(pp) + "%';" +
      "var st=document.getElementById('status');if(st&&'" + m + "')st.textContent='" + m + "';" +
      "}catch(e){}"
    ).catch(() => {});
  } catch (_) {}
}

function navigate(urlPath) {
  // توجيه ذكي حسب المسار
  if (/\/build\.html/i.test(urlPath)) return openBuildWindow(urlPath);
  if (/\/play\.html/i.test(urlPath)) return openPlayWindow(urlPath);
  if (/\/projects\.html/i.test(urlPath)) return openProjectsWindow(urlPath);
  if (/\/my-games\.html/i.test(urlPath)) return openMyGamesWindow(urlPath);
  if (/\/game\.html|\/games/i.test(urlPath)) return openGamesWindow(urlPath);
  if (/\/index\.html|\/splash/i.test(urlPath)) return openModeWindow(urlPath);
  openModeWindow(urlPath);
}

function waitLoadWin(win, ms) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { win.webContents.removeListener('did-finish-load', finish); } catch (_) {}
      resolve();
    };
    win.webContents.once('did-finish-load', finish);
    setTimeout(finish, ms || 8000);
  });
}

/* ---------- IPC ---------- */
function registerIpc() {
  // v2.89.2-close-online-progress-fix
  /* v272: الـ preload بيبعت fs:saveText لكن الـ handler كان مفقود → زر التلقائي (وأي تحميل نص) مابيشتغلش */
  ipcMain.handle('fs:saveText', async (e, args) => {
    try {
      const name = String((args && args.name) || 'hawa-file.txt').replace(/[\\/:*?"<>|]/g, '_');
      const text = String((args && args.text) || '');
      const win = BrowserWindow.fromWebContents(e.sender) || BrowserWindow.getFocusedWindow() || undefined;
      const r = await dialog.showSaveDialog(win, {
        title: 'حفظ الملف',
        defaultPath: path.join(app.getPath('downloads'), name),
        filters: [{ name: 'Text', extensions: ['txt'] }, { name: 'All', extensions: ['*'] }]
      });
      if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
      await fs.promises.writeFile(r.filePath, text, 'utf8');
      return { ok: true, path: r.filePath };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
  ipcMain.handle('app:version', () => {
    try { return app.getVersion(); } catch (_) { return '2.89.0'; }
  });
  ipcMain.handle('app:quit', () => {
    allowAppQuit = true; intentionalClose = true; quitting = true;
    try { if (hawa) hawa.stop(); } catch (_) {}
    app.quit();
  });
  ipcMain.handle('window:minimize', (e) => {
    try {
      const w = BrowserWindow.fromWebContents(e.sender);
      if (w && !w.isDestroyed()) w.minimize();
      return { ok: true };
    } catch (_) { return { ok: false }; }
  });
  ipcMain.handle('window:close', (e) => {
    try {
      const w = BrowserWindow.fromWebContents(e.sender);
      if (w && !w.isDestroyed()) w.close();
      return { ok: true };
    } catch (_) { return { ok: false }; }
  });

  ipcMain.handle('mode:openSelect', (e) => {
    try {
      const pathUrl = '/index.html?desktop=1&intro=1&t=' + Date.now();
      const full = ownOrigin() + pathUrl;
      intentionalClose = true;
      const sender = BrowserWindow.fromWebContents(e.sender);

      // مهم: متقفلش النافذة الحالية — حوّلها لصفحة اختيار الوضع (عشان المحرك متقفلش)
      if (sender && !sender.isDestroyed()) {
        try {
          if (sender === buildWindow) buildWindow = null;
          if (sender === playWindow) playWindow = null;
          if (sender === gamesWindow) gamesWindow = null;
          if (sender === myGamesWindow) myGamesWindow = null;
          if (sender === projectsWindow) projectsWindow = null;
        } catch (_) {}
        modeWindow = sender;
        mainWindow = sender;
        try { sender.setTitle('Hawa Engine — اختيار الوضع'); } catch (_) {}
        try {
          if (sender.isMaximized()) sender.unmaximize();
          sender.setResizable(false);
          sender.setMaximizable(false);
          sender.setMinimumSize(780, 560);
          sender.setSize(780, 560);
          sender.center();
        } catch (_) {}
        try { sender.setOpacity(1); sender.show(); sender.focus(); sender.moveTop(); } catch (_) {}
        try {
          sender.loadURL(full);
        } catch (_) {
          try { loadIn(sender, pathUrl); } catch (__) {}
        }
        // اقفل أي نوافذ تانية بس سيّب النافذة دي
        try {
          [playWindow, buildWindow, gamesWindow, myGamesWindow, projectsWindow, splashWindow].forEach(function (w) {
            if (w && !w.isDestroyed() && w !== sender) {
              try { intentionalClose = true; w.destroy(); } catch (_) {}
            }
          });
          playWindow = null; buildWindow = null; gamesWindow = null;
          myGamesWindow = null; projectsWindow = null; splashWindow = null;
        } catch (_) {}
        setTimeout(() => { if (!quitting) intentionalClose = false; }, 600);
        return { ok: true, same: true };
      }

      // مفيش sender: افتح نافذة اختيار الوضع عادي
      openModeWindow(pathUrl);
      setTimeout(() => { if (!quitting) intentionalClose = false; }, 600);
      return { ok: true };
    } catch (err) {
      try {
        intentionalClose = true;
        openModeWindow('/index.html?desktop=1&intro=1&t=' + Date.now());
        setTimeout(() => { if (!quitting) intentionalClose = false; }, 600);
        return { ok: true, fallback: true };
      } catch (e2) {
        return { ok: false, error: String(err && err.message || err) };
      }
    }
  });
  ipcMain.handle('mode:openMyGames', () => {
    try {
      openMyGamesWindow('/my-games.html?desktop=1');
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });
  // رجوع من اللعب → صفحة ألعابي (نفس النافذة = من غير طبقات)
  ipcMain.handle('play:returnMyGames', (e) => {
    try {
      const sender = BrowserWindow.fromWebContents(e.sender);
      if (sender && !sender.isDestroyed()) {
        convertWindowToMyGames(sender, '/my-games.html?desktop=1&t=' + Date.now());
        return { ok: true, same: true };
      }
      openMyGamesWindow('/my-games.html?desktop=1');
      return { ok: true, same: false };
    } catch (err) {
      try { openMyGamesWindow('/my-games.html?desktop=1'); return { ok: true, fallback: true }; }
      catch (e2) { return { ok: false, error: String(err && err.message || err) }; }
    }
  });
  ipcMain.handle('mode:openPlay', () => {
    openMyGamesWindow('/my-games.html?desktop=1');
    return { ok: true };
  });
  ipcMain.handle('mode:openProjects', () => {
    openProjectsWindow('/projects.html?desktop=1');
    return { ok: true };
  });
  ipcMain.handle('mode:openStore', () => {
    openStoreWindow('/store.html?desktop=1');
    return { ok: true };
  });

  ipcMain.handle('projects:list', () => {
    const list = readProjects().filter(function (p) {
      try { return p && p.path && fs.existsSync(p.path); } catch (_) { return false; }
    });
    if (list.length !== readProjects().length) writeProjects(list);
    return { projects: list };
  });

  ipcMain.handle('projects:pickDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'اختر مكان حفظ المشروع',
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('projects:create', async (_e, args) => {
    try {
      const name = safeName(args && args.name);
      const parentDir = args && args.parentDir;
      if (!parentDir) return { ok: false, error: 'اختر مكان الحفظ' };
      const folder = path.join(parentDir, name);
      if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
      ensureProjectLayout(folder);
      const list = readProjects().filter((p) => p.path !== folder);
      list.unshift({ name: name, path: folder, createdAt: Date.now(), updatedAt: Date.now() });
      writeProjects(list);
      return { ok: true, path: folder, name: name };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('projects:import', async () => {
    try {
      // 1) اختر ملف الـ ZIP المحمّل من المشروع
      const zipRes = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'حدد ملف ZIP المشروع (اللي حمّلته من المشروع)',
        properties: ['openFile'],
        filters: [
          { name: 'Project ZIP', extensions: ['zip'] },
          { name: 'All', extensions: ['*'] }
        ]
      });
      if (zipRes.canceled || !zipRes.filePaths || !zipRes.filePaths[0]) return { ok: false, error: 'cancelled' };
      const zipPath = zipRes.filePaths[0];
      // 2) اختر مكان تخزين المشروع
      const dirRes = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'أين تريد تخزين المشروع؟',
        properties: ['openDirectory', 'createDirectory']
      });
      if (dirRes.canceled || !dirRes.filePaths || !dirRes.filePaths[0]) return { ok: false, error: 'cancelled' };
      const parentDir = dirRes.filePaths[0];
      const baseName = safeName(path.basename(zipPath, path.extname(zipPath)) || 'project');
      let folder = path.join(parentDir, baseName);
      let n = 2;
      while (fs.existsSync(folder) && n < 200) {
        folder = path.join(parentDir, baseName + '_' + n);
        n++;
      }
      fs.mkdirSync(folder, { recursive: true });
      // 3) فك الضغط
      const { execFile } = require('child_process');
      const execFileP = (cmd, args) => new Promise((resolve, reject) => {
        execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
          if (err) reject(new Error(stderr || err.message || String(err)));
          else resolve(stdout);
        });
      });
      try {
        if (process.platform === 'win32') {
          // PowerShell Expand-Archive
          await execFileP('powershell.exe', [
            '-NoProfile', '-Command',
            "Expand-Archive -LiteralPath '" + zipPath.replace(/'/g, "''") + "' -DestinationPath '" + folder.replace(/'/g, "''") + "' -Force"
          ]);
        } else {
          await execFileP('unzip', ['-o', zipPath, '-d', folder]);
        }
      } catch (ex) {
        // لو فشل unzip: انسخ الـ zip جوه المجلد كمرجع
        try { fs.copyFileSync(zipPath, path.join(folder, path.basename(zipPath))); } catch (_) {}
        return { ok: false, error: 'تعذر فك الضغط: ' + (ex.message || ex) };
      }
      // لو الـ zip كان فيه مجلد جذر واحد، ارفع محتواه
      try {
        const ents = fs.readdirSync(folder).filter(x => x !== '__MACOSX');
        if (ents.length === 1) {
          const only = path.join(folder, ents[0]);
          if (fs.statSync(only).isDirectory()) {
            const inner = fs.readdirSync(only);
            for (const f of inner) {
              const src = path.join(only, f);
              const dest = path.join(folder, f);
              if (!fs.existsSync(dest)) fs.renameSync(src, dest);
            }
            try { fs.rmSync(only, { recursive: true, force: true }); } catch (_) {}
          }
        }
      } catch (_) {}
      ensureProjectLayout(folder);
      // حوّل project.json (من ZIP التحميل) → hawa-project.json عشان البناء يحمّله
      try {
        const pj = path.join(folder, 'project.json');
        const hj = path.join(folder, 'hawa-project.json');
        if (fs.existsSync(pj)) {
          const raw = fs.readFileSync(pj, 'utf8');
          let data = null;
          try { data = JSON.parse(raw); } catch (_) { data = null; }
          if (data && typeof data === 'object') {
            // اكتب النسخة الكاملة كـ hawa-project.json (المحرك يقدر يقرأ objs/scripts/media)
            fs.writeFileSync(hj, JSON.stringify(data, null, 2), 'utf8');
          } else {
            fs.copyFileSync(pj, hj);
          }
        } else if (!fs.existsSync(hj)) {
          // دور على أي json مشروع جوّه المجلد
          const walk = (dir, depth) => {
            if (depth > 3) return null;
            let ents = [];
            try { ents = fs.readdirSync(dir); } catch (_) { return null; }
            for (const n of ents) {
              if (n === 'project.json' || n === 'hawa-project.json') return path.join(dir, n);
              const full = path.join(dir, n);
              try {
                if (fs.statSync(full).isDirectory() && n !== 'media' && n !== '__MACOSX') {
                  const f = walk(full, depth + 1);
                  if (f) return f;
                }
              } catch (_) {}
            }
            return null;
          };
          const found = walk(folder, 0);
          if (found) {
            try {
              const data = JSON.parse(fs.readFileSync(found, 'utf8'));
              fs.writeFileSync(path.join(folder, 'hawa-project.json'), JSON.stringify(data, null, 2), 'utf8');
              if (path.basename(found) === 'project.json' && path.dirname(found) !== folder) {
                try { fs.copyFileSync(found, path.join(folder, 'project.json')); } catch (_) {}
              }
              // انقل media لو كانت جوّه مجلد فرعي
              const mediaSrc = path.join(path.dirname(found), 'media');
              const mediaDst = path.join(folder, 'media');
              if (fs.existsSync(mediaSrc) && !fs.existsSync(mediaDst)) {
                try { fs.renameSync(mediaSrc, mediaDst); } catch (_) {
                  try { fs.cpSync(mediaSrc, mediaDst, { recursive: true }); } catch (__) {}
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {}
      const name = path.basename(folder);
      const list = readProjects().filter((p) => p.path !== folder);
      list.unshift({ name: name, path: folder, createdAt: Date.now(), updatedAt: Date.now() });
      writeProjects(list);
      return { ok: true, path: folder, name: name };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('projects:open', async (_e, args) => {
    try {
      const projectPath = args && args.projectPath;
      if (!projectPath || !fs.existsSync(projectPath)) return { ok: false, error: 'المسار غير موجود' };
      if (hawa && typeof hawa.setProjectDir === 'function') hawa.setProjectDir(projectPath);
      const list = readProjects();
      const idx = list.findIndex((p) => p.path === projectPath);
      if (idx >= 0) {
        list[idx].updatedAt = Date.now();
        const item = list.splice(idx, 1)[0];
        list.unshift(item);
        writeProjects(list);
      }
      // تأكد من وجود hawa-project.json
      try {
        const hj = path.join(projectPath, 'hawa-project.json');
        const pj = path.join(projectPath, 'project.json');
        if (!fs.existsSync(hj) && fs.existsSync(pj)) {
          fs.copyFileSync(pj, hj);
        }
      } catch (_) {}
      const bw = openBuildWindow('/build.html?desktop=1&project=1&t=' + Date.now());
      // بعد التحميل: اقرأ المشروع من السيرفر وطبّقه في المحرك
      try {
        if (bw && !bw.isDestroyed()) {
          bw.webContents.once('did-finish-load', () => {
            setTimeout(() => {
              try {
                bw.webContents.executeJavaScript(`(async function(){
                  try {
                    async function readJson(p) {
                      var r = await fetch('/api/fs/read?path=' + encodeURIComponent(p), { cache: 'no-store' });
                      if (!r.ok) return null;
                      var t = await r.text();
                      try { return JSON.parse(t); } catch(e) { return null; }
                    }
                    var data = await readJson('hawa-project.json');
                    if (!data) data = await readJson('project.json');
                    if (!data) return false;
                    // مشاريع هوا فيديو من مجلداتها (hawa video projects)
                    try {
                      if (window.HawaVideoStore && typeof StoreFS !== 'undefined') {
                        var vpList = await HawaVideoStore.read(StoreFS.handle || makeServerDir('', 'project'));
                        if (vpList && vpList.length) data.videoProjects = vpList;
                      }
                    } catch (eV) {}
                    // لو الميديا lean بدون data — حمّل من مجلد media
                    try {
                      if (data.media && typeof data.media === 'object') {
                        for (var id of Object.keys(data.media)) {
                          var m = data.media[id];
                          if (!m) continue;
                          if (m.data && String(m.data).indexOf('data:') === 0) continue;
                          var rel = m.file || ('media/' + id + '_' + (m.name || id));
                          try {
                            var rr = await fetch('/api/fs/read?path=' + encodeURIComponent(rel), { cache: 'no-store' });
                            if (rr.ok) {
                              var blob = await rr.blob();
                              var buf = await blob.arrayBuffer();
                              var bytes = new Uint8Array(buf);
                              var bin = '';
                              var chunk = 0x8000;
                              for (var i = 0; i < bytes.length; i += chunk) {
                                bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunk, bytes.length)));
                              }
                              var mime = m.mime || blob.type || 'application/octet-stream';
                              m.data = 'data:' + mime + ';base64,' + btoa(bin);
                              m.mime = mime;
                            }
                          } catch (e1) {}
                        }
                      }
                    } catch (e2) {}
                    if (typeof loadData === 'function') {
                      loadData(data, false);
                      try { if (typeof chg === 'function') chg(); } catch(e){}
                      try { if (typeof tip === 'function') tip('✔ تم تحميل المشروع'); } catch(e){}
                      return true;
                    }
                    return false;
                  } catch (err) {
                    console.error('load project', err);
                    return false;
                  }
                })()`).catch(function(){});
              } catch (_) {}
            }, 800);
          });
        }
      } catch (_) {}
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('projects:delete', async (_e, args) => {
    try {
      const projectPath = args && args.projectPath;
      const deleteDisk = !!(args && args.deleteDisk);
      writeProjects(readProjects().filter((p) => p.path !== projectPath));
      if (deleteDisk && projectPath && fs.existsSync(projectPath)) {
        try { fs.rmSync(projectPath, { recursive: true, force: true }); } catch (_) {}
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('projects:openFolder', async (_e, args) => {
    try {
      const projectPath = args && args.projectPath;
      if (!projectPath || !fs.existsSync(projectPath)) return { ok: false, error: 'المسار غير موجود' };
      await shell.openPath(projectPath);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  /* ---- مكتبة الألعاب ---- */
  
  ipcMain.handle('library:openStorage', async () => {
    try {
      const root = getLibraryRoot();
      ensureLibraryBuckets(root);
      const err = await shell.openPath(root);
      if (err) return { ok: false, error: err };
      return { ok: true, path: root };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:listProgressByGameName', (_e, args) => {
    try {
      const name = String((args && args.name) || '').trim();
      const playNet = (args && args.playNet) || 'online';
      if (!name) return { ok: true, progresses: [], matched: false };
      const { root, games } = readLibraryIndex();
      const g = games.find(x => x && x.playNet === playNet && String(x.name || '').trim() === name)
        || games.find(x => x && String(x.name || '').trim() === name);
      if (!g) return { ok: true, progresses: [], matched: false, library: false };
      const latest = getLatestProgressName(root, g);
      const progresses = listProgressFiles(root, g).map(pr => Object.assign({}, pr, { isLatest: pr.file === latest }));
      return { ok: true, progresses, matched: true, library: true, id: g.id, name: g.name };
    } catch (e) {
      return { ok: false, error: String(e.message || e), progresses: [] };
    }
  });

  ipcMain.handle('library:getRoot', () => {
    return { path: getLibraryRoot() };
  });
  ipcMain.handle('library:pickRoot', async () => {
    try {
      const res = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'اختر مجلد تخزين الألعاب والتقدم',
        properties: ['openDirectory', 'createDirectory']
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, error: 'cancelled' };
      const root = res.filePaths[0];
      fs.mkdirSync(root, { recursive: true });
      const oldRoot = getLibraryRoot();
      setLibraryRoot(root);
      if (oldRoot !== root && fs.existsSync(libraryIndexPath(oldRoot))) {
        try {
          const old = readJsonSafe(libraryIndexPath(oldRoot), { games: [] });
          const cur = readJsonSafe(libraryIndexPath(root), { games: [] });
          const map = new Map();
          (cur.games || []).forEach(g => map.set(g.id, g));
          (old.games || []).forEach(g => { if (!map.has(g.id)) map.set(g.id, g); });
          writeLibraryIndex(root, Array.from(map.values()));
        } catch (_) {}
      }
      return { ok: true, path: root };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:list', () => {
    try {
      const root = getLibraryRoot();
      ensureLibraryBuckets(root);
      const { games: indexed } = readLibraryIndex();
      const byId = new Map();
      for (const g of (indexed || [])) {
        if (g && g.id) byId.set(g.id, Object.assign({}, g));
      }
      const seenRel = new Set();
      const pushAlive = (meta) => {
        if (!meta || !meta.id) return;
        byId.set(meta.id, meta);
      };
      // مسح online + offline من القرص
      for (const net of ['offline', 'online']) {
        const bucket = path.join(root, net);
        let dirs = [];
        try { dirs = fs.readdirSync(bucket); } catch (_) { dirs = []; }
        for (const name of dirs) {
          try {
            const gdir = path.join(bucket, name);
            const gj = path.join(gdir, 'game.json');
            if (!fs.existsSync(gj)) continue;
            const relPath = (net + '/' + name).replace(/\\/g, '/');
            seenRel.add(relPath.toLowerCase());
            let meta = null;
            for (const g of byId.values()) {
              const rel = String(g.relPath || '').replace(/\\/g, '/');
              if (rel.toLowerCase() === relPath.toLowerCase()) { meta = g; break; }
              if (g.folderName === name && String(g.playNet || '') === net) { meta = g; break; }
            }
            let display = name;
            let progressEnabled = false;
            let description = '';
            let thumbnail = '';
            let storeFileId = '';
            try {
              const gd = JSON.parse(fs.readFileSync(gj, 'utf8'));
              display = gd.name || name;
              progressEnabled = (typeof gd.progressEnabled === 'boolean' ? gd.progressEnabled : !!(gd.progressScripts && gd.progressScripts.length));
              description = (gd.description != null ? String(gd.description) : '') || '';
              thumbnail = (typeof gd.thumbnail === 'string' && gd.thumbnail.indexOf('data:image') === 0) ? gd.thumbnail : '';
              if (gd.storeFileId) storeFileId = String(gd.storeFileId);
            } catch (_) {}
            try {
              const mj = path.join(gdir, 'meta.json');
              if (fs.existsSync(mj)) {
                const m = JSON.parse(fs.readFileSync(mj, 'utf8'));
                if (m && m.storeFileId) storeFileId = String(m.storeFileId);
                if (m && m.id && !meta) {
                  for (const g of byId.values()) {
                    if (g.id === m.id) { meta = g; break; }
                  }
                }
              }
            } catch (_) {}
            if (!meta) {
              meta = {
                id: newGameId(),
                name: display,
                playNet: net,
                fileName: 'game.json',
                progressEnabled,
                folderName: name,
                relPath,
                description,
                thumbnail,
                storeFileId,
                createdAt: Date.now(),
                updatedAt: Date.now()
              };
            } else {
              meta.playNet = net;
              meta.folderName = name;
              meta.relPath = relPath;
              meta.name = display || meta.name;
              meta.progressEnabled = !!progressEnabled;
              meta.description = description || meta.description || '';
              meta.thumbnail = thumbnail || meta.thumbnail || '';
              if (storeFileId) meta.storeFileId = storeFileId;
              try { delete meta.gallery; } catch (_) {}
              meta.updatedAt = Date.now();
            }
            pushAlive(meta);
          } catch (_) {}
        }
      }
      // تراث: مجلدات بالـ id تحت الجذر
      try {
        const skip = new Set(['online', 'offline', 'index.json']);
        let rootDirs = [];
        try { rootDirs = fs.readdirSync(root); } catch (_) { rootDirs = []; }
        for (const name of rootDirs) {
          if (skip.has(name)) continue;
          try {
            const gdir = path.join(root, name);
            if (!fs.existsSync(path.join(gdir, 'game.json'))) continue;
            const relPath = name;
            if (seenRel.has(relPath.toLowerCase())) continue;
            let meta = byId.get(name) || null;
            if (!meta) {
              for (const g of byId.values()) {
                if (String(g.relPath || '').replace(/\\/g, '/') === relPath) { meta = g; break; }
              }
            }
            let display = name, progressEnabled = false, playNet = 'offline';
            let description = '', thumbnail = '';
            try {
              const gd = JSON.parse(fs.readFileSync(path.join(gdir, 'game.json'), 'utf8'));
              display = gd.name || name;
              progressEnabled = (typeof gd.progressEnabled === 'boolean' ? gd.progressEnabled : !!(gd.progressScripts && gd.progressScripts.length));
              description = (gd.description != null ? String(gd.description) : '') || '';
              thumbnail = (typeof gd.thumbnail === 'string' && gd.thumbnail.indexOf('data:image') === 0) ? gd.thumbnail : '';
            } catch (_) {}
            try {
              const mj = path.join(gdir, 'meta.json');
              if (fs.existsSync(mj)) {
                const m = JSON.parse(fs.readFileSync(mj, 'utf8'));
                if (m.playNet === 'online') playNet = 'online';
                if (m.id && !meta) meta = byId.get(m.id) || meta;
              }
            } catch (_) {}
            if (!meta) {
              meta = {
                id: name.indexOf('g_') === 0 ? name : newGameId(),
                name: display,
                playNet,
                fileName: 'game.json',
                progressEnabled,
                folderName: name,
                relPath,
                description,
                thumbnail,
                createdAt: Date.now(),
                updatedAt: Date.now()
              };
            } else {
              meta.relPath = meta.relPath || relPath;
              meta.folderName = meta.folderName || name;
              meta.playNet = meta.playNet || playNet;
              meta.name = display || meta.name;
              meta.progressEnabled = !!progressEnabled;
              meta.description = description || meta.description || '';
              meta.thumbnail = thumbnail || meta.thumbnail || '';
              try { delete meta.gallery; } catch (_) {}
            }
            seenRel.add(relPath.toLowerCase());
            pushAlive(meta);
          } catch (_) {}
        }
      } catch (_) {}

      // ابنِ القائمة النهائية: كل الألعاب اللي لسه game.json موجود + اللي في الفهرس لو الملف موجود
      const alive = [];
      const used = new Set();
      for (const g of byId.values()) {
        try {
          if (!g || !g.id || used.has(g.id)) continue;
          let gdir = null;
          try { gdir = gameDir(root, g); } catch (_) {}
          if (!gdir || !fs.existsSync(path.join(gdir, 'game.json'))) {
            // جرّب online/offline بالاسم
            let found = false;
            for (const net of ['online', 'offline']) {
              const cand = path.join(root, net, g.folderName || safeFolderName(g.name || ''));
              if (fs.existsSync(path.join(cand, 'game.json'))) {
                g.playNet = net;
                g.relPath = (net + '/' + path.basename(cand)).replace(/\\/g, '/');
                gdir = cand;
                found = true;
                break;
              }
            }
            if (!found) continue; // الملف اتمسح فعلاً
          }
          used.add(g.id);
          // ثبّت playNet من المسار
          try {
            const rel = String(g.relPath || '').replace(/\\/g, '/');
            if (rel.startsWith('online/') || rel.indexOf('/online/') >= 0) g.playNet = 'online';
            else if (rel.startsWith('offline/') || rel.indexOf('/offline/') >= 0) g.playNet = 'offline';
            else if (!g.playNet) g.playNet = 'offline';
          } catch (_) { if (!g.playNet) g.playNet = 'offline'; }
          let progs = [];
          let latest = null;
          try {
            progs = listProgressFiles(root, g);
            latest = getLatestProgressName(root, g);
          } catch (_) {}
          g.progressCount = progs.length;
          g.latestProgress = latest;
          g.progresses = (progs || []).map(x => ({
            file: x.file, name: x.name, playerName: x.playerName || '',
            exportedAt: x.exportedAt, mtime: x.mtime,
            isLatest: x.file === latest, isAuto: !!x.isAuto
          }));
          alive.push(g);
        } catch (_) {}
      }

      // لا تمسح الفهرس لو المسح رجّع فاضي والفهرس كان فيه ألعاب
      if (alive.length > 0) {
        try {
          const slim = alive.map(g => ({
            id: g.id, name: g.name, playNet: g.playNet || 'offline',
            fileName: g.fileName || 'game.json', progressEnabled: !!g.progressEnabled,
            folderName: g.folderName, relPath: g.relPath,
            createdAt: g.createdAt, updatedAt: g.updatedAt || Date.now()
          }));
          writeLibraryIndex(root, slim);
        } catch (_) {}
      } else if ((indexed || []).length > 0) {
        // أرجع الفهرس القديم بدل ما نمسحه
        try {
          return {
            games: (indexed || []).map(g => Object.assign({}, g, {
              progresses: g.progresses || [], progressCount: g.progressCount || 0
            })),
            root,
            count: (indexed || []).length,
            onlineCount: (indexed || []).filter(g => g.playNet === 'online').length,
            offlineCount: (indexed || []).filter(g => g.playNet !== 'online').length,
            fallbackIndex: true
          };
        } catch (_) {}
      }

      return {
        games: alive,
        root,
        count: alive.length,
        onlineCount: alive.filter(g => g.playNet === 'online').length,
        offlineCount: alive.filter(g => g.playNet !== 'online').length
      };
    } catch (e) {
      try {
        const { root, games } = readLibraryIndex();
        return {
          games: games || [],
          root,
          count: (games || []).length,
          onlineCount: (games || []).filter(g => g && g.playNet === 'online').length,
          offlineCount: (games || []).filter(g => g && g.playNet !== 'online').length,
          error: String(e.message || e),
          fallbackIndex: true
        };
      } catch (e2) {
        return { games: [], root: '', count: 0, error: String(e.message || e) };
      }
    }
  });

  ipcMain.handle('library:import', async (_e, payload) => {
    try {
      const root = getLibraryRoot();
      fs.mkdirSync(root, { recursive: true });
      ensureLibraryBuckets(root);
      const id = newGameId();
      const data = payload && payload.gameJson;
      if (!data) return { ok: false, error: 'لا توجد بيانات لعبة' };
      const playNet = (payload && payload.playNet) || 'offline';
      const displayName = (payload && payload.name) || data.name || 'لعبة';
      const relPath = uniqueGameFolder(root, playNet, displayName);
      const dir = path.join(root, relPath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify(data), 'utf8');
      const progressOn = (typeof data.progressEnabled === 'boolean' ? data.progressEnabled : !!(data.progressScripts && data.progressScripts.length));
      const folderName = path.basename(relPath);
      let description = (data.description != null ? String(data.description) : '') || '';
      let thumbnail = (typeof data.thumbnail === 'string' && data.thumbnail.indexOf('data:image') === 0) ? data.thumbnail : '';
      const meta = {
        id,
        name: displayName,
        playNet,
        fileName: (payload && payload.fileName) || '',
        progressEnabled: progressOn,
        folderName,
        relPath: relPath.replace(/\\/g, '/'),
        description,
        thumbnail,
        storeFileId: (payload && payload.storeFileId) || data.storeFileId || '',
        authorName: (data.authorName && String(data.authorName).trim()) || '',
        authorAvatar: '',
        authorSource: 'local',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      try { fs.mkdirSync(path.join(dir, 'progress'), { recursive: true }); } catch (_) {}
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
      const { games } = readLibraryIndex();
      games.unshift(meta);
      writeLibraryIndex(root, games);
      return { ok: true, id, meta };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:getAbout', async (_e, args) => {
    try {
      const id = args && args.id;
      if (!id) return { ok: false, error: 'id ناقص' };
      const { root, games } = readLibraryIndex();
      let g = (games || []).find(x => x && x.id === id);
      let dir = g ? gameDir(root, g) : null;
      if (!dir || !fs.existsSync(path.join(dir, 'game.json'))) {
        for (const net of ['offline', 'online']) {
          const bucket = path.join(root, net);
          let dirs = [];
          try { dirs = fs.readdirSync(bucket); } catch (_) { dirs = []; }
          for (const name of dirs) {
            const gdir = path.join(bucket, name);
            const mj = path.join(gdir, 'meta.json');
            try {
              if (fs.existsSync(mj)) {
                const m = JSON.parse(fs.readFileSync(mj, 'utf8'));
                if (m && m.id === id) { dir = gdir; g = m; break; }
              }
            } catch (_) {}
          }
          if (dir && fs.existsSync(path.join(dir, 'game.json'))) break;
        }
      }
      if (!dir || !fs.existsSync(path.join(dir, 'game.json'))) {
        return { ok: false, error: 'اللعبة غير موجودة' };
      }
      const gd = JSON.parse(fs.readFileSync(path.join(dir, 'game.json'), 'utf8'));
      const description = (gd.description != null ? String(gd.description) : '') || '';
      const thumbnail = (typeof gd.thumbnail === 'string' && gd.thumbnail.indexOf('data:image') === 0) ? gd.thumbnail : '';
      const gallery = Array.isArray(gd.gallery)
        ? gd.gallery.filter(function (x) { return typeof x === 'string' && x.indexOf('data:image') === 0; }).slice(0, 15)
        : [];
      return {
        ok: true,
        name: gd.name || (g && g.name) || '',
        description,
        thumbnail,
        gallery,
        authorName: (gd.authorName && String(gd.authorName).trim()) || (g && g.authorName) || '',
        authorAvatar: (typeof gd.authorAvatar === 'string' && gd.authorAvatar.indexOf('data:image') === 0) ? gd.authorAvatar : ((g && g.authorAvatar) || '')
      };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:setApiKey', async (_e, args) => {
    try {
      const key = String((args && args.key) || '').trim();
      const cfg = readStoreConfig();
      if (key) cfg.apiKey = key;
      cfg.folderId = HAWA_STORE_FOLDER_ID;
      writeStoreConfig(cfg);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:setScriptUrl', async (_e, args) => {
    try {
      let url = String((args && args.url) || '').trim();
      if (!url) return { ok: false, error: 'الرابط فاضي' };
      url = url.split('#')[0];
      if (!/^https:\/\//i.test(url)) return { ok: false, error: 'رابط غير صالح' };
      const cfg = readStoreConfig();
      cfg.scriptUrl = url;
      cfg.folderId = HAWA_STORE_FOLDER_ID;
      writeStoreConfig(cfg);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:getScriptUrl', async () => {
    try {
      const cfg = readStoreConfig();
      const scriptUrl = (cfg.scriptUrl || HAWA_STORE_SCRIPT_URL || '').trim();
      return { ok: true, url: scriptUrl || '' };
    } catch (e) {
      return { ok: false, url: '', error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:list', async () => {
    try {
      const cfg = readStoreConfig();
      const scriptUrl = (cfg.scriptUrl || HAWA_STORE_SCRIPT_URL || '').trim();
      if (!scriptUrl) return { ok: false, needScriptUrl: true };

      const sep = scriptUrl.indexOf('?') >= 0 ? '&' : '?';
      const url = scriptUrl + sep + 'action=list&t=' + Date.now();
      const { buf } = await httpGetBuffer(url);
      let data;
      const raw = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
      try {
        data = JSON.parse(raw);
      } catch (_) {
        const head = raw.slice(0, 180).replace(/\s+/g, ' ');
        if (/<!DOCTYPE|<html|accounts\.google|Sign in|Authorization/i.test(raw)) {
          return {
            ok: false,
            error: 'جوجل رجّع صفحة دخول/HTML مش JSON. افتح رابط الـ /exec في المتصفح مرة واضغط Allow، وفي Deploy خليه: Execute as Me + Who has access: Anyone'
          };
        }
        return {
          ok: false,
          error: 'رد السكربت مش JSON. استخدم رابط ينتهي بـ /exec (مش /dev). بداية الرد: ' + head
        };
      }
      if (!data || data.ok === false) {
        return { ok: false, error: (data && data.error) || 'فشل قراءة المتجر' };
      }
      let items = Array.isArray(data.items) ? data.items : [];
      // خفّف الحمولة قبل إرسالها للواجهة (تفادي تعليق المحرك)
      items = items.map(function (it) {
        if (!it || typeof it !== 'object') return it;
        const o = Object.assign({}, it);
        if (Array.isArray(o.gallery) && o.gallery.length) o.gallery = [];
        if (typeof o.thumbnail === 'string' && o.thumbnail.length > 200000) o.thumbnail = '';
        if (typeof o.authorAvatar === 'string' && o.authorAvatar.length > 950000) o.authorAvatar = '';
        if (typeof o.description === 'string' && o.description.length > 800) {
          o.description = o.description.slice(0, 800);
        }
        return o;
      });
      return { ok: true, items, folderId: data.folderId || HAWA_STORE_FOLDER_ID, count: items.length };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:download', async (_e, args) => {
    const fileId = args && args.fileId;
    if (!fileId) return { ok: false, error: 'fileId ناقص' };
    const expectedTotal = Math.max(0, parseInt(args && args.expectedSize, 10) || 0);
    const sender = _e.sender;
    const jobId = 'dl-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    const job = {
      id: jobId,
      fileId: String(fileId),
      cancelled: false,
      paused: false,
      received: 0,
      total: expectedTotal,
      expectedTotal,
      req: null,
      res: null
    };
    _storeDlJobs.set(jobId, job);
    if (sender && !sender.isDestroyed()) {
      try { sender._hawaStoreJobId = jobId; } catch (_) {}
    }

    const emit = (payload) => {
      try {
        if (sender && !sender.isDestroyed()) {
          sender.send('store:download-progress', Object.assign({ jobId }, payload));
        }
      } catch (_) {}
    };

    const onProgress = (p) => {
      emit({
        phase: 'download',
        received: p.received || 0,
        total: p.total || job.total || expectedTotal || 0,
        pct: p.pct || 0
      });
    };

    try {
      const cfg = readStoreConfig();
      const scriptUrl = (cfg.scriptUrl || HAWA_STORE_SCRIPT_URL || '').trim();
      const apiKey = (cfg.apiKey || '').trim();
      let buf = null;
      let lastErr = '';

      async function tryUrl(url) {
        const r = await httpGetBufferWithCtrl(url, { job, onProgress });
        return r && r.buf;
      }

      if (scriptUrl) {
        try {
          emit({ phase: 'download', received: 0, total: expectedTotal, pct: 0 });
          const sep = scriptUrl.indexOf('?') >= 0 ? '&' : '?';
          const url = scriptUrl + sep + 'action=download&id=' + encodeURIComponent(fileId) + '&t=' + Date.now();
          buf = await tryUrl(url);
          if (job.cancelled) {
            const err = new Error('cancelled');
            err.cancelled = true;
            throw err;
          }
          if (buf && buf.length >= 50 && buf[0] === 0x50 && buf[1] === 0x4b) {
            /* ok */
          } else if (buf && buf[0] === 0x7b) {
            try {
              const j = JSON.parse(buf.toString('utf8'));
              if (j && j.error) lastErr = String(j.error);
            } catch (_) { lastErr = 'رد السكربت مش ZIP'; }
            buf = null;
          } else {
            lastErr = 'السكربت رجّع ملف غير صالح';
            buf = null;
          }
        } catch (e) {
          if (e && e.cancelled) throw e;
          lastErr = String(e.message || e);
          buf = null;
        }
      }

      if (!buf && !job.cancelled && apiKey) {
        try {
          const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) +
            '?alt=media&key=' + encodeURIComponent(apiKey);
          buf = await tryUrl(url);
          if (!(buf && buf.length >= 50 && buf[0] === 0x50 && buf[1] === 0x4b)) {
            lastErr = 'تحميل Drive API فشل';
            buf = null;
          }
        } catch (e) {
          if (e && e.cancelled) throw e;
          lastErr = String(e.message || e);
          buf = null;
        }
      }

      if (!buf && !job.cancelled) {
        try {
          let url = 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(fileId) + '&confirm=t';
          buf = await tryUrl(url);
          if (buf && buf.length < 8000) {
            const html = buf.toString('utf8');
            if (/text\/html|<html/i.test(html)) {
              const m = html.match(/confirm=([0-9A-Za-z_]+)[&"]/) || html.match(/\/uc\?export=download&amp;confirm=([0-9A-Za-z_]+)/);
              if (m) {
                url = 'https://drive.google.com/uc?export=download&confirm=' + m[1] + '&id=' + encodeURIComponent(fileId);
                buf = await tryUrl(url);
              }
            }
          }
          if (!(buf && buf.length >= 50 && buf[0] === 0x50 && buf[1] === 0x4b)) {
            lastErr = lastErr || 'تحميل Drive المباشر فشل';
            buf = null;
          }
        } catch (e) {
          if (e && e.cancelled) throw e;
          lastErr = lastErr || String(e.message || e);
          buf = null;
        }
      }

      if (job.cancelled) {
        return { ok: false, cancelled: true, error: 'تم إلغاء التحميل' };
      }

      if (!buf || buf.length < 50) {
        if (!scriptUrl && !apiKey) {
          return { ok: false, needScriptUrl: true, error: 'لم يُضبط رابط السكربت' };
        }
        return { ok: false, error: lastErr || 'الملف فاضي أو غير متاح' };
      }
      if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
        return { ok: false, error: 'الملف مش ZIP صالح' };
      }

      emit({ phase: 'download', received: buf.length, total: buf.length, pct: 100 });
      const safeId = String(fileId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'game';
      const tmp = path.join(app.getPath('temp'), 'hawa-store-' + safeId + '-' + Date.now() + '.zip');
      fs.writeFileSync(tmp, buf);
      emit({ phase: 'done_download', received: buf.length, total: buf.length, pct: 100 });
      return { ok: true, tempPath: tmp, size: buf.length, jobId };
    } catch (e) {
      if (e && e.cancelled) return { ok: false, cancelled: true, error: 'تم إلغاء التحميل' };
      return { ok: false, error: String(e.message || e) };
    } finally {
      _storeDlJobs.delete(jobId);
    }
  });

  ipcMain.handle('store:downloadPause', async (_e) => {
    try {
      const jobId = _e.sender && _e.sender._hawaStoreJobId;
      const job = jobId ? _storeDlJobs.get(jobId) : null;
      if (!job) return { ok: false, error: 'لا يوجد تحميل' };
      job.paused = true;
      if (job.res) { try { job.res.pause(); } catch (_) {} }
      return { ok: true, paused: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:downloadResume', async (_e) => {
    try {
      const jobId = _e.sender && _e.sender._hawaStoreJobId;
      const job = jobId ? _storeDlJobs.get(jobId) : null;
      if (!job) return { ok: false, error: 'لا يوجد تحميل' };
      job.paused = false;
      if (job.res) { try { job.res.resume(); } catch (_) {} }
      return { ok: true, paused: false };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:downloadCancel', async (_e) => {
    try {
      const jobId = _e.sender && _e.sender._hawaStoreJobId;
      const job = jobId ? _storeDlJobs.get(jobId) : null;
      if (!job) return { ok: true, cancelled: true };
      job.cancelled = true;
      job.paused = false;
      try { if (job.req) job.req.destroy(); } catch (_) {}
      try { if (job.res) job.res.destroy(); } catch (_) {}
      return { ok: true, cancelled: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('store:readTemp', async (_e, args) => {
    try {
      const p = args && args.tempPath;
      if (!p || !fs.existsSync(p)) return { ok: false, error: 'ملف مؤقت غير موجود' };
      const buf = fs.readFileSync(p);
      try { fs.unlinkSync(p); } catch (_) {}
      return { ok: true, base64: buf.toString('base64'), size: buf.length };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  /** تحميل من المتجر + فك + إضافة للمكتبة داخل العملية الرئيسية (أكثر ثباتاً) */
  ipcMain.handle('store:importDownloaded', async (_e, args) => {
    const zipPath = args && args.tempPath;
    const storeFileId = (args && args.storeFileId) || '';
    const fileName = (args && args.fileName) || '';
    const fallbackName = (args && args.name) || 'لعبة';
    if (!zipPath || !fs.existsSync(zipPath)) return { ok: false, error: 'ملف مؤقت غير موجود' };
    const tmpDir = path.join(app.getPath('temp'), 'hawa-store-imp-' + Date.now());
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      const { execFile } = require('child_process');
      const execFileP = (cmd, a) => new Promise((resolve, reject) => {
        execFile(cmd, a, { windowsHide: true }, (err, stdout, stderr) => {
          if (err) reject(new Error(stderr || err.message || String(err)));
          else resolve(stdout);
        });
      });
      try {
        if (process.platform === 'win32') {
          await execFileP('powershell.exe', [
            '-NoProfile', '-Command',
            "Expand-Archive -LiteralPath '" + String(zipPath).replace(/'/g, "''") + "' -DestinationPath '" + String(tmpDir).replace(/'/g, "''") + "' -Force"
          ]);
        } else {
          await execFileP('unzip', ['-o', zipPath, '-d', tmpDir]);
        }
      } catch (ex) {
        return { ok: false, error: 'تعذر فك الضغط: ' + (ex.message || ex) };
      }

      function findGameJson(dir, depth) {
        if (depth > 4) return null;
        let ents = [];
        try { ents = fs.readdirSync(dir); } catch (_) { return null; }
        for (const name of ents) {
          if (name === '__MACOSX') continue;
          const full = path.join(dir, name);
          let st;
          try { st = fs.statSync(full); } catch (_) { continue; }
          if (st.isFile() && name === 'game.json') return full;
        }
        for (const name of ents) {
          if (name === '__MACOSX') continue;
          const full = path.join(dir, name);
          let st;
          try { st = fs.statSync(full); } catch (_) { continue; }
          if (st.isDirectory()) {
            const found = findGameJson(full, depth + 1);
            if (found) return found;
          }
        }
        return null;
      }

      const gjPath = findGameJson(tmpDir, 0);
      if (!gjPath) return { ok: false, error: 'مفيش game.json داخل الحزمة' };
      let data;
      try {
        data = JSON.parse(fs.readFileSync(gjPath, 'utf8'));
      } catch (e) {
        return { ok: false, error: 'game.json تالف: ' + (e.message || e) };
      }

      const root = getLibraryRoot();
      fs.mkdirSync(root, { recursive: true });
      ensureLibraryBuckets(root);
      const id = newGameId();
      let playNet = data.playNet === 'online' ? 'online' : 'offline';
      if (data.meta && data.meta.playNet === 'online') playNet = 'online';
      const displayName = data.name || fallbackName || 'لعبة';
      const relPath = uniqueGameFolder(root, playNet, displayName);
      const dir = path.join(root, relPath);
      fs.mkdirSync(dir, { recursive: true });
      data.storeFileId = storeFileId || data.storeFileId || '';
      fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify(data), 'utf8');
      const progressOn = (typeof data.progressEnabled === 'boolean' ? data.progressEnabled : !!(data.progressScripts && data.progressScripts.length));
      const folderName = path.basename(relPath);
      let description = (data.description != null ? String(data.description) : '') || '';
      let thumbnail = (typeof data.thumbnail === 'string' && data.thumbnail.indexOf('data:image') === 0) ? data.thumbnail : '';
      // من المتجر: اسم الصانع = اسم مجلد الدرايف (مش الاسم داخل ZIP)
      const storeAuthor = (args && args.authorName) ? String(args.authorName).trim() : '';
      const storeAvatar = (args && typeof args.authorAvatar === 'string' && args.authorAvatar.indexOf('data:image') === 0)
        ? args.authorAvatar : '';
      const authorNameFinal = storeAuthor;
      const authorAvatarFinal = storeAvatar;
      if (storeAuthor) {
        try {
          data.authorName = storeAuthor;
          if (storeAvatar) data.authorAvatar = storeAvatar;
          else { try { delete data.authorAvatar; } catch (_) {} }
          fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify(data), 'utf8');
        } catch (_) {}
      }
      const meta = {
        id,
        name: displayName,
        playNet,
        fileName: fileName || (displayName + '.zip'),
        progressEnabled: progressOn,
        folderName,
        relPath: relPath.replace(/\\/g, '/'),
        description,
        thumbnail,
        storeFileId: storeFileId || '',
        authorName: authorNameFinal,
        authorAvatar: authorAvatarFinal,
        authorSource: storeAuthor ? 'store' : 'local',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      try { fs.mkdirSync(path.join(dir, 'progress'), { recursive: true }); } catch (_) {}
      fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
      const { games } = readLibraryIndex();
      games.unshift(meta);
      writeLibraryIndex(root, games);
      return {
        ok: true,
        id,
        meta,
        name: displayName,
        playNet,
        description,
        thumbnail,
        gallery: Array.isArray(data.gallery) ? data.gallery.filter(function (x) {
          return typeof x === 'string' && x.indexOf('data:image') === 0;
        }).slice(0, 15) : []
      };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    } finally {
      try { if (zipPath && fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch (_) {}
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  ipcMain.handle('library:delete', async (_e, args) => {
    try {
      const id = args && args.id;
      const { root, games } = readLibraryIndex();
      const g = games.find(x => x && x.id === id);
      writeLibraryIndex(root, games.filter(x => x.id !== id));
      const dir = g ? gameDir(root, g) : path.join(root, id);
      if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:move', async (_e, args) => {
    try {
      const id = args && args.id;
      const res = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'انقل اللعبة إلى مجلد',
        properties: ['openDirectory', 'createDirectory']
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, error: 'cancelled' };
      const destRoot = res.filePaths[0];
      const { root, games } = readLibraryIndex();
      const g = games.find(x => x.id === id);
      if (!g) return { ok: false, error: 'اللعبة غير موجودة' };
      const src = path.join(root, id);
      const dest = path.join(destRoot, id);
      fs.mkdirSync(destRoot, { recursive: true });
      if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(src, dest, { recursive: true });
      fs.rmSync(src, { recursive: true, force: true });
      if (path.resolve(destRoot) === path.resolve(root)) {
        g.updatedAt = Date.now();
        writeLibraryIndex(root, games);
      } else {
        writeLibraryIndex(root, games.filter(x => x.id !== id));
        setLibraryRoot(destRoot);
        const idx = readLibraryIndex();
        const list = idx.games.filter(x => x.id !== id);
        g.updatedAt = Date.now();
        list.unshift(g);
        writeLibraryIndex(destRoot, list);
      }
      return { ok: true, path: dest };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:moveAll', async () => {
    try {
      const res = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'انقل كل المكتبة إلى مجلد جديد',
        properties: ['openDirectory', 'createDirectory']
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, error: 'cancelled' };
      const destRoot = res.filePaths[0];
      const { root, games } = readLibraryIndex();
      if (path.resolve(destRoot) === path.resolve(root)) return { ok: true, path: root };
      fs.mkdirSync(destRoot, { recursive: true });
      for (const g of games) {
        const src = path.join(root, g.id);
        const dest = path.join(destRoot, g.id);
        if (!fs.existsSync(src)) continue;
        if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
        fs.cpSync(src, dest, { recursive: true });
      }
      writeLibraryIndex(destRoot, games);
      setLibraryRoot(destRoot);
      return { ok: true, path: destRoot };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  // v266: معدل تحديث الشاشة الحقيقي (Hz) — المحرك بيستهدفه بدل 60 ثابت
  ipcMain.handle('sys:displayHz', () => {
    try { return Number(screen.getPrimaryDisplay().displayFrequency) || 0; } catch (_) { return 0; }
  });
  ipcMain.handle('library:pending', () => {
    try {
      const tmpDir = path.join(app.getPath('userData'), 'hawa-lib-tmp');
      const gameFile = path.join(tmpDir, 'pending-game.json');
      const metaFile = path.join(tmpDir, 'pending-meta.json');
      const progFile = path.join(tmpDir, 'pending-progress.json');
      if (!fs.existsSync(gameFile)) return { ok: false };
      const raw = fs.readFileSync(gameFile, 'utf8');
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch (_) {}
      let progress = null;
      try {
        if (fs.existsSync(progFile)) progress = JSON.parse(fs.readFileSync(progFile, 'utf8'));
      } catch (_) {}
      return {
        ok: true,
        gameJson: JSON.parse(raw),
        mode: meta.mode || 'offline',
        id: meta.id || '',
        progress: progress,
        progressFile: meta.progressFile || ''
      };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:clearPending', () => {
    try {
      const tmpDir = path.join(app.getPath('userData'), 'hawa-lib-tmp');
      for (const f of ['pending-game.json', 'pending-meta.json', 'pending-progress.json']) {
        const fp = path.join(tmpDir, f);
        if (fs.existsSync(fp)) fs.rmSync(fp, { force: true });
      }
      return { ok: true };
    } catch (e) { return { ok: false }; }
  });
  ipcMain.handle('library:listProgress', (_e, args) => {
    try {
      const id = args && args.id;
      const { root } = readLibraryIndex();
      const progs = listProgressFiles(root, id);
      const latest = getLatestProgressName(root, id);
      return {
        ok: true,
        progresses: progs.map(x => ({
          file: x.file, name: x.name, playerName: x.playerName || '',
          exportedAt: x.exportedAt, mtime: x.mtime,
          isLatest: x.file === latest, isAuto: !!x.isAuto
        })),
        latest
      };
    } catch (e) {
      return { ok: false, error: String(e.message || e), progresses: [] };
    }
  });
  ipcMain.handle('library:saveProgress', async (_e, args) => {
    try {
      let id = args && args.id;
      const name = (args && args.name) || 'تقدم';
      const data = args && args.data;
      const auto = !!(args && args.auto);
      if (!data) return { ok: false, error: 'بيانات ناقصة' };
      // لو مفيش id — حاول بالاسم من البيانات
      if (!id) {
        try {
          const gname = (data && data.projectId) || (args && args.gameName) || '';
          const { root, games } = readLibraryIndex();
          const hit = (games || []).find(x => x && (x.id === gname || x.name === gname));
          if (hit) id = hit.id;
        } catch (_) {}
      }
      if (!id) return { ok: false, error: 'لا يوجد معرف لعبة' };
      return saveProgressToLibrary(id, data, name, { auto: auto });
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:importProgressFile', async (_e, args) => {
    try {
      const id = args && args.id;
      if (!id) return { ok: false, error: 'لا يوجد معرف لعبة' };
      const res = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'رفع ملف تقدم يدوياً',
        properties: ['openFile'],
        filters: [
          { name: 'Progress', extensions: ['json'] },
          { name: 'All', extensions: ['*'] }
        ]
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, error: 'cancelled' };
      const raw = fs.readFileSync(res.filePaths[0], 'utf8');
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return { ok: false, error: 'ملف غير صالح' };
      const disp = (args && args.name) || data.name || path.basename(res.filePaths[0], path.extname(res.filePaths[0]));
      return saveProgressToLibrary(id, data, disp);
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:readProgress', (_e, args) => {
    try {
      const id = args && args.id;
      const file = args && args.file;
      const { root } = readLibraryIndex();
      const fp = path.join(progressDir(root, id), file);
      if (!fs.existsSync(fp)) return { ok: false, error: 'الملف غير موجود' };
      const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
      return { ok: true, data };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('library:play', async (_e, args) => {
    try {
      const id = args && args.id;
      const mode = (args && args.mode) === 'online' ? 'online' : 'offline';
      const progressFile = (args && args.progressFile) || '';
      const { root, games } = readLibraryIndex();
      const gmeta = games.find(x => x && x.id === id);
      const file = path.join(gameDir(root, gmeta || id), 'game.json');
      if (!fs.existsSync(file)) return { ok: false, error: 'ملف اللعبة غير موجود' };
      const raw = fs.readFileSync(file, 'utf8');
      let gameData = null;
      try { gameData = JSON.parse(raw); } catch (e) {
        return { ok: false, error: 'ملف اللعبة تالف' };
      }
      let progressData = null;
      if (progressFile) {
        const pf = path.join(progressDir(root, gmeta || id), progressFile);
        if (fs.existsSync(pf)) {
          try {
            progressData = JSON.parse(fs.readFileSync(pf, 'utf8'));
            // وحّد الشكل: لو الملف ملف hawa-progress كامل سيّبه؛ الاستيراد بيفكّ progress داخلياً
          } catch (_) {}
        } else if (progressFile === AUTO_PROGRESS_FILE || progressFile === '__auto__.json') {
          // مفيش تلقائي لسه — بداية صفر (مش خطأ)
          progressData = null;
        }
      }
      // حضّر بيانات اللعب مباشرة → نافذة اللعب (من غير مرور على game.html اللي كان بيسبب وميض البناء)
      const playTmp = path.join(app.getPath('userData'), 'hawa-play-tmp');
      fs.mkdirSync(playTmp, { recursive: true });
      fs.writeFileSync(path.join(playTmp, 'game.json'), JSON.stringify(gameData), 'utf8');
      const meta = {
        mode: mode === 'online' ? 'online' : 'offline',
        id: id || '',
        at: Date.now(),
        progressFile: progressFile || '',
        hasProgress: !!progressData,
        fresh: !progressFile,
        lib: true,
        playerName: (progressData && progressData.playerName) || 'لاعب'
      };
      fs.writeFileSync(path.join(playTmp, 'meta.json'), JSON.stringify(meta), 'utf8');
      fs.writeFileSync(path.join(playTmp, 'flags.json'), JSON.stringify({
        lib: true,
        libId: id || '',
        clearProgress: !progressData,
        at: Date.now()
      }, null, 2), 'utf8');
      if (progressData) {
        fs.writeFileSync(path.join(playTmp, 'progress.json'), JSON.stringify(progressData), 'utf8');
      } else {
        const pp = path.join(playTmp, 'progress.json');
        if (fs.existsSync(pp)) fs.rmSync(pp, { force: true });
      }
      // نسخة احتياطية للوبي لو احتاج
      try {
        const libTmp = path.join(app.getPath('userData'), 'hawa-lib-tmp');
        fs.mkdirSync(libTmp, { recursive: true });
        fs.writeFileSync(path.join(libTmp, 'pending-game.json'), raw, 'utf8');
        fs.writeFileSync(path.join(libTmp, 'pending-meta.json'), JSON.stringify(meta), 'utf8');
        // v265: التقدم المعلّق لازم يكون لنفس اللعب دايماً — لو مفيش تقدم للعب ده امسح أي ملف قديم
        const ppAll = path.join(libTmp, 'pending-progress.json');
        if (progressData) fs.writeFileSync(ppAll, JSON.stringify(progressData), 'utf8');
        else if (fs.existsSync(ppAll)) fs.rmSync(ppAll, { force: true });
      } catch (_) {}
      try {
        if (myGamesWindow && !myGamesWindow.isDestroyed()) {
          try { myGamesWindow.hide(); } catch (_) {}
          try { myGamesWindow.setOpacity(0); } catch (_) {}
        }
      } catch (_) {}
      // أونلاين: لازم يعدّي على لوبي الرومات (إنشاء/انضمام) مش يدخل اللعب على طول
      if (mode === 'online') {
        try {
          const libTmp = path.join(app.getPath('userData'), 'hawa-lib-tmp');
          fs.mkdirSync(libTmp, { recursive: true });
          const pp2 = path.join(libTmp, 'pending-progress.json');
          // v258: متلمسش التقدم المختار — مرّره للوبي/اللعب الأونلاين
          if (progressData) {
            fs.writeFileSync(pp2, JSON.stringify(progressData), 'utf8');
          } else if (fs.existsSync(pp2)) {
            fs.rmSync(pp2, { force: true });
          }
        } catch (_) {}
        openPlayWindow('/game.html?desktop=1&lib=1&auto=online&gid=' + encodeURIComponent(id || '') + '&t=' + Date.now());
        return { ok: true };
      }
      // نافذة لعب واحدة كبيرة + تحميل مستمر
      openPlayWindow('/play.html?desktop=1&lib=1&t=' + Date.now());
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  
  // تسليم بيانات اللعب بين النوافذ (sessionStorage مش مشترك)
  ipcMain.handle('play:prepare', async (_e, payload) => {
    try {
      const tmp = path.join(app.getPath('userData'), 'hawa-play-tmp');
      fs.mkdirSync(tmp, { recursive: true });
      const game = payload && payload.game;
      const meta = payload && payload.meta;
      if (game) fs.writeFileSync(path.join(tmp, 'game.json'), JSON.stringify(game), 'utf8');
      if (meta) fs.writeFileSync(path.join(tmp, 'meta.json'), JSON.stringify(meta), 'utf8');
      // flags مكتبة
      const flags = {
        lib: !!(payload && payload.lib),
        libId: (payload && payload.libId) || '',
        progress: (payload && payload.progress) || null,
        at: Date.now()
      };
      fs.writeFileSync(path.join(tmp, 'flags.json'), JSON.stringify(flags), 'utf8');
      if (payload && payload.progress) {
        fs.writeFileSync(path.join(tmp, 'progress.json'), JSON.stringify(payload.progress), 'utf8');
      } else {
        const pp = path.join(tmp, 'progress.json');
        if (fs.existsSync(pp)) fs.rmSync(pp, { force: true });
      }
      // علامة بداية من الصفر
      fs.writeFileSync(path.join(tmp, 'flags.json'), JSON.stringify(Object.assign({}, flags, {
        clearProgress: !(payload && payload.progress)
      }), null, 2), 'utf8');
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('play:pending', () => {
    try {
      const tmp = path.join(app.getPath('userData'), 'hawa-play-tmp');
      const gf = path.join(tmp, 'game.json');
      if (!fs.existsSync(gf)) return { ok: false };
      const game = JSON.parse(fs.readFileSync(gf, 'utf8'));
      let meta = null, flags = {}, progress = null;
      try { meta = JSON.parse(fs.readFileSync(path.join(tmp, 'meta.json'), 'utf8')); } catch (_) {}
      try { flags = JSON.parse(fs.readFileSync(path.join(tmp, 'flags.json'), 'utf8')); } catch (_) {}
      try {
        const pf = path.join(tmp, 'progress.json');
        if (fs.existsSync(pf)) progress = JSON.parse(fs.readFileSync(pf, 'utf8'));
      } catch (_) {}
      return { ok: true, game, meta, flags, progress };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  ipcMain.handle('play:open', async (_e, urlPath) => {
    openPlayWindow(urlPath || '/play.html?desktop=1');
    return { ok: true };
  });

ipcMain.handle('games:list', () => ({ games: [] }));
  ipcMain.handle('games:import', async () => ({ ok: false, error: 'cancelled' }));
  ipcMain.handle('games:open', async () => {
    navigate('/games?desktop=1');
    return { ok: true };
  });
  ipcMain.handle('games:delete', async () => ({ ok: true }));
  ipcMain.handle('games:reveal', async () => ({ ok: true }));
  ipcMain.handle('games:quickPlay', async () => {
    navigate('/play.html?desktop=1');
    return { ok: true };
  });
}

global.registerIpc = registerIpc;


/* ---------- تشغيل ---------- */
/* v271: تشخيص كرت الشاشة — بيكتب في الـ console (وفي ملف لو اتطلب) إيه الكرت اللي شغّال */
function logGpuDiagnostics() {
  try {
    const feat = app.getGPUFeatureStatus ? app.getGPUFeatureStatus() : {};
    console.log('[HawaGPU] features:', JSON.stringify(feat));
    app.getGPUInfo('basic').then((info) => {
      const devs = (info && info.gpuDevice) || [];
      console.log('[HawaGPU] devices:', JSON.stringify(devs));
      const active = devs.find((d) => d.active) || devs[0];
      console.log('[HawaGPU] active device:', active ? (active.deviceString || active.vendorString || JSON.stringify(active)) : 'unknown');
    }).catch((e) => console.warn('[HawaGPU] getGPUInfo failed', e));
  } catch (e) { console.warn('[HawaGPU] diagnostics failed', e); }
}
app.on('gpu-info-update', () => { try { logGpuDiagnostics(); } catch (_) {} });

/* v273: أي تحميل من المتصفح (رابط/blob/data) لازم يتحفظ فعلاً في Electron — من غير كده بيتلغي بصمت */
function installDownloadHandler() {
  try {
    session.defaultSession.on('will-download', (event, item) => {
      try {
        const dir = app.getPath('downloads');
        let name = String(item.getFilename() || 'download');
        name = name.replace(/[\\/:*?"<>|]/g, '_');
        let target = path.join(dir, name);
        let i = 1;
        while (fs.existsSync(target)) {
          const ext = path.extname(name), base = path.basename(name, ext);
          target = path.join(dir, base + ' (' + (i++) + ')' + ext);
        }
        item.setSavePath(target);
        item.once('done', (_e, state) => {
          console.log('[HawaDownload]', state, target);
        });
      } catch (err) { console.warn('[HawaDownload] failed', err); }
    });
  } catch (err) { console.warn('[HawaDownload] install failed', err); }
}

app.whenReady().then(() => { logGpuDiagnostics(); installDownloadHandler(); try { require('./updater').registerIpc(); } catch (e) { console.warn('[updater] ipc', e); } return start(); })
  .then(() => {
    // التحديث التلقائي: بعد ما البرنامج يفتح بـ5 ثواني (وفقط في النسخة المنصبة)
    setTimeout(() => { try { require('./updater').init(); } catch (e) { console.warn('[updater]', e); } }, 5000);
  })
  .catch((err) => {
  dialog.showErrorBox('Hawa Engine', String((err && err.stack) || err));
  app.exit(1);
});

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function start() {
  // preload لكل الإطارات (بما فيها iframe اللعب الأونلاين) عشان hawaDesktop يشتغل
  try {
    session.defaultSession.setPreloads([preloadPath()]);
  } catch (_) {}
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMS.has(permission));

  if (typeof registerIpc !== 'function') {
    dialog.showErrorBox('Hawa Engine', 'ملف main.js ناقص (registerIpc).');
    app.exit(1);
    return;
  }
  (global.registerIpc || registerIpc)();

  const root = appRoot();
  dataDir = process.env.HAWA_DATA || path.join(os.homedir(), 'HawaEngineData');
  hawa = createHawaServer({ root, dataDir });
  port = await hawa.start(8765);

  // 1) نافذة تحميل صغيرة
  openSplashWindow();
  loadIn(splashWindow, '/splash.html?desktop=1&t=' + Date.now());
  await waitLoadWin(splashWindow, 8000);
  try { splashWindow.show(); splashWindow.focus(); splashWindow.moveTop(); } catch (_) {}
  await sleep(100);

  for (const step of [
    [10, 'جاري تحميل نواة المحرك…'],
    [22, 'تحميل محرك الرسم ثلاثي الأبعاد…'],
    [36, 'تشغيل سيرفر المحرك المحلي…'],
    [50, 'السيرفر جاهز على المنفذ ' + port],
    [64, 'تحميل واجهة البناء والتشغيل…'],
    [78, 'تجهيز وضع الأونلاين والأوفلاين…'],
    [90, 'تجهيز شاشة اختيار الوضع…'],
    [100, 'اكتمل التحميل — جاهز']
  ]) {
    setSplashProgress(step[0], step[1]);
    await sleep(320);
  }
  await sleep(280);

  // 2) نافذة اختيار الوضع (أكبر شوية) — اقفل التحميل
  openModeWindow('/index.html?desktop=1&intro=1&t=' + Date.now());
  await waitLoadWin(modeWindow, 10000);
  try { safeDestroy(splashWindow); splashWindow = null; } catch (_) {}
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    try { if (hawa) hawa.stop(); } catch (_) {}
    if (!quitting) {
      allowAppQuit = true;
      app.quit();
    }
  }
});

app.on('before-quit', () => {
  if (quitting) return;
  quitting = true;
  allowAppQuit = true;
  intentionalClose = true;
  try { if (hawa) hawa.stop(); } catch (_) {}
  setTimeout(() => app.exit(0), 2000).unref();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    if (port) openModeWindow('/index.html?desktop=1&intro=1');
  }
});
