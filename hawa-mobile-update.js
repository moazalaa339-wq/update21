/* Hawa Engine — تنبيه التحديث على الموبايل (أندرويد).
 * بيسأل GitHub عن آخر Release. لو رقمه أعلى من النسخة المثبتة وفيه ملف APK،
 * بيعرض شريط فيه زر تحميل. بيشتغل بس جوه تطبيق Capacitor (الموبايل)، ومش على الكمبيوتر.
 * الإعدادات (owner/repo) بتيجي من update-config.json اللي بيتكتب وقت البناء.
 */
(function () {
  'use strict';
  var isNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  if (!isNative || window.hawaDesktop) return;

  var CHECK_EVERY_MS = 30 * 60 * 1000;
  var dismissedVersion = '';
  var box = null;

  function parseVer(v) {
    var m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''));
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function isNewer(a, b) {
    for (var i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
    return false;
  }

  function ensureBox() {
    if (box) return box;
    var st = document.createElement('style');
    st.textContent = '#hawaMobUpd{position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:2147483000;' +
      'background:#14101a;border:1px solid rgba(255,190,61,.6);border-radius:14px;padding:12px;color:#f4efe4;' +
      'font:14px/1.6 Cairo,Tahoma,Arial,sans-serif;box-shadow:0 10px 28px rgba(0,0,0,.6)}' +
      '#hawaMobUpd .hmu-btns{display:flex;gap:8px;margin-top:8px}' +
      '#hawaMobUpd a,#hawaMobUpd button{font:inherit;font-weight:700;border-radius:9px;border:0;padding:8px 14px;text-decoration:none;text-align:center}' +
      '#hawaMobUpd a{background:#ffbe3d;color:#1c1005;flex:1}' +
      '#hawaMobUpd button{background:transparent;color:#f4efe4;border:1px solid rgba(255,214,150,.3)}';
    document.head.appendChild(st);
    box = document.createElement('div');
    box.id = 'hawaMobUpd';
    box.style.display = 'none';
    document.body.appendChild(box);
    return box;
  }

  function show(version, url) {
    if (dismissedVersion === version) return;
    var b = ensureBox();
    b.innerHTML = '';
    var msg = document.createElement('div');
    msg.textContent = 'فيه تحديث جديد للتطبيق v' + version + '. تحب تنزله دلوقتي؟';
    var row = document.createElement('div');
    row.className = 'hmu-btns';
    var a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'تحميل التحديث';
    var later = document.createElement('button');
    later.type = 'button';
    later.textContent = 'لاحقاً';
    later.onclick = function () { dismissedVersion = version; b.style.display = 'none'; };
    row.appendChild(a);
    row.appendChild(later);
    b.appendChild(msg);
    b.appendChild(row);
    b.style.display = 'block';
  }

  function check() {
    fetch('update-config.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg || !cfg.owner || !cfg.repo) return null;
        return fetch('https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo + '/releases/latest',
          { headers: { Accept: 'application/vnd.github+json' } })
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      })
      .then(function (rel) {
        if (!rel || !rel.tag_name) return;
        var cur = parseVer(window.HAWA_VERSION);
        var lat = parseVer(rel.tag_name);
        if (!cur || !lat || !isNewer(lat, cur)) return;
        var apk = (rel.assets || []).filter(function (x) { return /\.apk$/i.test(x.name); })[0];
        if (!apk) return;           // الـ APK لسه بيترفع — نستنى للفحص الجاي
        show(rel.tag_name.replace(/^v/i, ''), apk.browser_download_url);
      })
      .catch(function () { /* الفحص بيسكت لو مفيش نت */ });
  }

  setTimeout(check, 4000);
  setInterval(check, CHECK_EVERY_MS);
})();
