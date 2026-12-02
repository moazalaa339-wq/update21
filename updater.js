/* Hawa Engine — التحديث التلقائي (electron-updater + GitHub Releases)
 * الفحص بيحصل عند التشغيل وبعدين كل 30 دقيقة، والنتيجة بتتعرض جوه البرنامج
 * في شاشة اختيار الوضع عن طريق hawa-updater-banner.js (مش نافذة ويندوز).
 * بيشتغل بس في النسخة المنصّبة (app.isPackaged).
 */
const { app, ipcMain, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const CHECK_EVERY_MS = 30 * 60 * 1000;

let autoUpdater = null;
let inited = false;
let ipcReady = false;
let status = { state: 'idle', currentVersion: '', version: '', percent: 0, message: '', manual: false };

function logLine(...args) {
  try {
    const file = path.join(app.getPath('userData'), 'updater.log');
    const text = args.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
    fs.appendFileSync(file, new Date().toISOString() + ' ' + text + '\n');
  } catch (_) {}
}

function readUpdateConfig() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'update-config.json'), 'utf8'));
  } catch (_) {
    return null;
  }
}

function broadcast() {
  BrowserWindow.getAllWindows().forEach((w) => {
    try {
      if (!w.isDestroyed()) w.webContents.send('updater:status', status);
    } catch (_) {}
  });
}

function setStatus(patch) {
  status = Object.assign({}, status, patch);
  broadcast();
}

function checkNow(manual) {
  if (!autoUpdater) {
    setStatus({ state: 'dev', manual: !!manual, message: 'التحديث التلقائي بيشتغل بس في النسخة المنصّبة' });
    return;
  }
  if (status.state === 'downloading' || status.state === 'downloaded') {
    if (manual) setStatus({ manual: true });
    return;
  }
  setStatus({ state: 'checking', manual: !!manual, message: '' });
  autoUpdater.checkForUpdates().catch((e) => {
    const msg = (e && e.message) || 'خطأ غير معروف';
    logLine('[error] checkForUpdates', msg);
    setStatus({ state: 'error', message: msg });
  });
}

/* يتسجل مرة واحدة في أول التشغيل، عشان شاشة الوضع تقدر تسأل عن الحالة على طول */
function registerIpc() {
  if (ipcReady) return;
  ipcReady = true;
  ipcMain.handle('updater:getStatus', () => status);
  ipcMain.handle('updater:check', () => {
    checkNow(true);
    return status;
  });
  ipcMain.handle('updater:download', () => {
    if (!autoUpdater || status.state !== 'available') return status;
    setStatus({ state: 'downloading', percent: 0, message: '' });
    autoUpdater.downloadUpdate().catch((e) => {
      const msg = (e && e.message) || 'فشل التنزيل';
      logLine('[error] downloadUpdate', msg);
      setStatus({ state: 'error', message: msg, manual: true });
    });
    return status;
  });
  ipcMain.handle('updater:install', () => {
    if (autoUpdater && status.state === 'downloaded') autoUpdater.quitAndInstall(true, true);   // صامت: يحدّث الملفات مباشرة ويفتح البرنامج تاني من غير ما يظهر معالج التنصيب
    return true;
  });
}

function init() {
  if (inited) return;
  inited = true;
  setStatus({ currentVersion: app.getVersion() });

  if (!app.isPackaged) {
    setStatus({ state: 'dev', message: 'وضع التطوير — التحديث التلقائي مش شغال' });
    return;
  }

  try {
    autoUpdater = require('electron-updater').autoUpdater;
  } catch (e) {
    logLine('[error] electron-updater غير متاح', e && e.message);
    setStatus({ state: 'error', message: 'مكتبة التحديث مش موجودة في النسخة دي' });
    return;
  }

  const cfg = readUpdateConfig();
  if (cfg && cfg.owner && cfg.repo) {
    autoUpdater.setFeedURL({ provider: 'github', owner: cfg.owner, repo: cfg.repo });
  }

  autoUpdater.autoDownload = false;          // اللاعب هو اللي يقرر
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = {
    info: (...a) => logLine('[info]', ...a),
    warn: (...a) => logLine('[warn]', ...a),
    error: (...a) => logLine('[error]', ...a),
    debug: () => {},
  };
  logLine('--- بدء الفحص | الإصدار الحالي:', app.getVersion(), '| feed:', cfg || 'من إعدادات البناء');

  autoUpdater.on('checking-for-update', () => setStatus({ state: 'checking' }));

  autoUpdater.on('update-available', (info) => {
    logLine('update available', info && info.version);
    setStatus({ state: 'available', version: (info && info.version) || '', percent: 0, message: '' });
  });

  autoUpdater.on('update-not-available', (info) => {
    logLine('no update. latest =', info && info.version);
    setStatus({ state: 'not-available', version: (info && info.version) || '', message: '' });
  });

  autoUpdater.on('download-progress', (p) => {
    setStatus({ state: 'downloading', percent: Math.round((p && p.percent) || 0) });
  });

  autoUpdater.on('update-downloaded', (info) => {
    logLine('downloaded', info && info.version);
    setStatus({ state: 'downloaded', version: (info && info.version) || status.version, percent: 100 });
  });

  autoUpdater.on('error', (e) => {
    const msg = (e && e.message) || 'خطأ غير معروف';
    logLine('[error event]', msg);
    // لو كان بيتنزل أو المستخدم طلب الفحص بإيده، نعرض الخطأ؛ الفحص التلقائي بيسكت
    const showIt = status.manual || status.state === 'downloading';
    setStatus({ state: 'error', message: msg, manual: showIt });
  });

  checkNow(false);
  setInterval(() => checkNow(false), CHECK_EVERY_MS);
}

module.exports = { init, registerIpc };
