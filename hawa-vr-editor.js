/* =====================================================================
   Hawa VBC — واجهة البناء (قسم Hawa VBC + محرر الشاشة + إعدادات)
   - تفعيل القسم من ترس الإعدادات، والكلمة متصل/غير متصل جنب الأيقونة
   - زر الدراع وقسم التقدم اتنقلوا من الشريط لجوه ترس الإعدادات
   - "عرض وتعديل": شاشة موبايل عمودية، سحب/تحجيم/حذف، حفظ في المشروع
   - API للسكربتات: window.HawaVRAPI  (Game.vr)
   ===================================================================== */
(function () {
  'use strict';
  if (window.HawaVR) return;

  // كل حالة المحرك داخل closure، فالوحدة بتوصلها عن طريق window.HawaEngine
  function ENG() { return window.HawaEngine || null; }
  function getS() { var e = ENG(); return e ? e.S : null; }
  function engChg() { try { var e = ENG(); if (e && e.chg) e.chg(); } catch (_) {} }
  function engTip(t) { try { var e = ENG(); if (e && e.tip) e.tip(t); } catch (_) {} }
  // الموبايل ما يفعّلش VBC بنفسه: التفعيل والجلسة بيبدأوا من الكمبيوتر بس
  function phoneUi() { return !!(document.body && document.body.classList.contains('is-mobile')); }

  var PHONE_RATIO = 9 / 19.5;           // عرض/طول الموبايل العمودي
  var RAIL_IDS = ['bPadRail', 'bProgressRail'];

  /* ---------- تصميم الزر (لون / نص / صورة / شفافية) ---------- */
  var SWATCHES = ['#f472b6', '#22d3ee', '#a3e635', '#facc15', '#fb923c', '#ef4444', '#a78bfa', '#ffffff'];
  var IMG_MAX_CHARS = 60000;   // حد صورة الزر (بعد التصغير) عشان الشاشة والمزامنة يفضلوا خفاف
  function cleanColor(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : ''; }
  function cleanImage(v) {
    v = String(v || '');
    return (/^data:image\/(png|jpeg|webp);base64,/.test(v) && v.length <= IMG_MAX_CHARS) ? v : '';
  }
  function cleanOpacity(v) {
    var n = Number(v);
    if (!isFinite(n)) return 1;
    return Math.max(0.1, Math.min(1, n));
  }

  /* ---------- الحالة في المشروع ---------- */
  function sanitizeItems(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.slice(0, 256).forEach(function (it) {
      if (!it || it.id == null) return;
      out.push({
        points: shp() ? shp().cleanPoints(it.points) : '',
        temp: !!it.temp,
        bind: String(it.bind || '').slice(0, 300),
        id: String(it.id).slice(0, 40),
        kind: it.kind === 'obj' ? 'obj' : 'btn',
        type: ['joystick', 'slider'].indexOf(it.type) >= 0 ? it.type : 'button',
        dir: it.dir === 'v' ? 'v' : 'h',
        refId: it.refId != null ? it.refId : null,
        label: String(it.label || '').slice(0, 40),
        shape: shp() ? shp().cleanShape(it.shape) : (it.shape === 'circle' ? 'circle' : 'rect'),
        bg: cleanColor(it.bg), fg: cleanColor(it.fg), image: cleanImage(it.image), opacity: cleanOpacity(it.opacity),
        x: clamp(Number(it.x), 0, 100, 50),
        y: clamp(Number(it.y), 0, 100, 50),
        w: clamp(Number(it.w), 2, 100, 16),
        h: clamp(Number(it.h), 2, 100, 8)
      });
    });
    return out;
  }
  function shp() { return window.HawaVRShapes || null; }
  var GM_OPTS = ['pitch', '-pitch', 'roll', '-roll', 'yaw', '-yaw', 'none'];
  var GM_NAMES = { pitch: 'ميل لقدام/لورا', roll: 'ميل يمين/شمال', yaw: 'لف يمين/شمال' };
  var visShown = {};  // الأزرار المؤقتة اللي اتطلب ظهورها من الكود
  var propsMap = {};  // تغييرات الخصائص من الكود وقت التشغيل: Game.vr.set(id, {...})
  var BIND_KEYS = { label: 'label', image: 'image', color: 'bg', bg: 'bg', textColor: 'fg', fg: 'fg', x: 'x', y: 'y', w: 'w', h: 'h' };
  var imgCache = {};

  /* bind=label:title,image:icon,color:tint → أي خاصية من بارامتر في ملف الزر */
  function parseBind(s) {
    var out = {};
    String(s || '').split(',').forEach(function (pair) {
      var kv = pair.split(':');
      if (kv.length !== 2) return;
      var k = kv[0].trim();
      if (BIND_KEYS[k]) out[BIND_KEYS[k]] = kv[1].trim();
    });
    return out;
  }
  /* صورة كبيرة بتتصغر لـ 256 بكسل قبل الإرسال للموبايل (وبتتخزن في الكاش) */
  function imgShrink(src) {
    if (src.indexOf('data:image/') !== 0) return '';
    if (src.length < 150000) return src;
    if (imgCache[src] !== undefined) return imgCache[src];
    imgCache[src] = '';
    var im = new Image();
    im.onload = function () {
      var s = Math.min(1, 256 / Math.max(im.width, im.height));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * s));
      c.height = Math.max(1, Math.round(im.height * s));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      imgCache[src] = c.toDataURL('image/png');
      pushLayout();
    };
    im.onerror = function () { imgCache[src] = ''; };
    im.src = src;
    return '';
  }
  /* القيم الحالية للزر من بارامترات ملفه */
  function resolveBind(it) {
    var out = {};
    if (!it.bind) return out;
    var f = ensureVrFiles().filter(function (x) { return x && x.id === it.refId; })[0];
    var p = (f && f.p) || {};
    var map = parseBind(it.bind);
    Object.keys(map).forEach(function (k) {
      var v = p[map[k]];
      if (v === undefined || v === null || v === '') return;
      if (k === 'image') { var im = imgShrink(String(v)); if (im) out.image = im; return; }
      if (k === 'x' || k === 'y' || k === 'w' || k === 'h') { var n = Number(v); if (isFinite(n)) out[k] = n; return; }
      out[k] = String(v);
    });
    return out;
  }
  var SHAPE_NAMES = { rect: 'مستطيل', round: 'مستطيل مدوّر', pill: 'كبسولة', circle: 'دائري', triangle: 'مثلث', diamond: 'معيّن', hexagon: 'سداسي', octagon: 'ثماني', star: 'نجمة', heart: 'قلب' };
  var SHAPE_OPTS = Object.keys(SHAPE_NAMES).map(function (k) { return '<option value="' + k + '">' + SHAPE_NAMES[k] + '</option>'; }).join('');
  function clamp(v, a, b, dflt) {
    if (!isFinite(v)) return dflt;
    return Math.max(a, Math.min(b, v));
  }
  function vr() {
    var st = getS();
    if (!st) return { enabled: false, items: [] };
    if (!st.vr || typeof st.vr !== 'object') st.vr = { enabled: false, items: [] };
    st.vr.items = sanitizeItems(st.vr.items);
    st.vr.enabled = !!st.vr.enabled;
    var sd = (st.vr.settings && typeof st.vr.settings === 'object') ? st.vr.settings : {};
    st.vr.settings = {
      sens: clamp(Number(sd.sens), 0.2, 2, 1),
      deadzone: clamp(Number(sd.deadzone), 0, 0.3, 0.08),
      smoothing: clamp(Number(sd.smoothing), 0, 0.9, 0.35),
      haptics: sd.haptics !== false,
      keepAwake: sd.keepAwake !== false,
      gyroForce: !!sd.gyroForce,
      gmPitch: GM_OPTS.indexOf(sd.gmPitch) >= 0 ? sd.gmPitch : 'pitch',
      gmRoll: GM_OPTS.indexOf(sd.gmRoll) >= 0 ? sd.gmRoll : 'roll',
      gmYaw: GM_OPTS.indexOf(sd.gmYaw) >= 0 ? sd.gmYaw : 'yaw',
      screenOrient: sd.screenOrient === 'landscape' ? 'landscape' : 'portrait',
      gyroFrame: sd.gyroFrame === 'landscape' ? 'landscape' : 'portrait'
    };
    return st.vr;
  }
  function newId() {
    return 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function projName() {
    var st = getS();
    var n = (st && st._projName) || '';
    if (!n || n === 'autosave' || n === 'hist') n = 'مشروع Hawa';
    try {
      var eng = ENG();
      if (eng && eng.inGame && eng.inGame()) {
        return (st.playNet === 'online' ? 'لعبة أونلاين' : 'لعبة أوفلاين') + ' · ' + n;
      }
      var onBuild = /build\.html$/i.test(location.pathname) || location.pathname.slice(-1) === '/';
      if (onBuild && st && st.mode === 'play') return 'وضع اختبار · ' + n;
      return n;
    } catch (_) { return n; }
  }
  function isOn() {
    var st = window.HawaVRBridge ? HawaVRBridge.state() : null;
    return !!(st && st.running && st.phone);
  }
  var pushT = null;
  function schedPush() { clearTimeout(pushT); pushT = setTimeout(pushLayout, 180); }
  function chgSafe() { engChg(); schedPush(); }

  /* ---------- الجلسة (الكمبيوتر ↔ الموبايل) ---------- */
  function toPhone(it) {
    var base = { id: it.id, label: it.label, x: it.x, y: it.y, w: it.w, h: it.h, shape: it.shape, points: it.points || '', temp: !!it.temp,
                 type: it.type || 'button', dir: it.dir || 'h',
                 bg: it.bg || '', fg: it.fg || '', image: it.image || '', opacity: cleanOpacity(it.opacity) };
    // اختيار المستخدم من المحرر بيكسب على الـ bind (الـ bind بيشتغل كقيمة افتراضية بس)
    var bound = resolveBind(it);
    if (it.bg) delete bound.bg;
    if (it.fg) delete bound.fg;
    if (it.image) delete bound.image;
    return Object.assign(base, bound);
  }
  function openFileParams(f) {
    var e = ENG();
    if (e && e.openParams) e.openParams(f); else engTip('⚠ البارامترات مش جاهزة — حدّث الصفحة');
  }
  function needsGyro() {
    if (vr().settings.gyroForce) return true;
    return ensureVrFiles().some(function (f) {
      return f && f.enabled !== false && /(\bvr|HawaVRAPI)\s*\.\s*(euler|quat)\s*\(|\bgyro/i.test(String(f.code || ''));
    });
  }
  /* تتبع اليد بالكاميرا: لو فيه سكربت بيستخدم Game.vr.hand/hands، الموبايل بيفتح الكاميرا بدل الجيروسكوب */
  function needsHand() {
    return ensureVrFiles().some(function (f) {
      return f && f.enabled !== false && /(\bvr|HawaVRAPI)\s*\.\s*(hands?|handRay|handOptions|handsTracked)\s*\(/.test(String(f.code || ''));
    });
  }
  function pushLayout() {
    if (!window.HawaVRBridge) return;
    var v = vr();
    var hand = needsHand();
    // في وضع الهاند الجيروسكوب بيتقفل (الكاميرا بديله)، إلا لو المستخدم طلب الإجبار صراحة
    var gyro = needsGyro() && (!hand || !!vr().settings.gyroForce);
    HawaVRBridge.setLayout(v.items.map(toPhone), { gyro: gyro, hand: hand, settings: v.settings });
    syncVis();
  }
  function syncVis() {
    if (!window.HawaVRBridge) return;
    HawaVRBridge.setVisible(Object.keys(visShown).filter(function (k) { return visShown[k]; }));
  }
  function startSession() {
    if (!window.HawaVRBridge || phoneUi()) return;
    HawaVRBridge.start({ projectName: projName() }).then(function () {
      try { syncEnabledButtons(true); } catch (_) { pushLayout(); }
    }).catch(function () {});
  }
  function stopSession() {
    if (window.HawaVRBridge) HawaVRBridge.stop();
  }

  /* ---------- ضغطات الأزرار للسكربتات ---------- */
  var prevDown = {};
  var pressQ = {};
  var _wasPhone = false;
  function onBridgeChange(ev) {
    var st = ev && ev.detail ? ev.detail : (window.HawaVRBridge ? HawaVRBridge.state() : null);
    if (st && st.buttons) {
      Object.keys(st.buttons).forEach(function (k) {
        var now = !!st.buttons[k];
        if (now && !prevDown[k]) pressQ[k] = (pressQ[k] || 0) + 1;
        prevDown[k] = now;
      });
    }
    // أول ما الموبايل يتصل: زامن الأزرار تلقائي من غير ما المستخدم يدوس تفعيل تاني
    var phoneNow = !!(st && st.running && st.phone);
    // مهم: نقفل الحارس قبل المزامنة، لأن المزامنة بتبعت حدث تغيير تاني يرجع هنا (كان بيعمل حلقة لا نهائية)
    var justConnected = phoneNow && !_wasPhone;
    _wasPhone = phoneNow;
    if (justConnected) {
      try { syncEnabledButtons(true); } catch (_) {}
    }
    paintStatus();
    if (isEditorOpen()) paintEditorStatus();
  }

  // حارس: لو القسم مفعّل والجلسة وقفت (تحميل مشروع/تغيير صفحة/سيرفر اتقفل) بنفتحها تاني تلقائي
  setInterval(function () {
    if (!window.HawaVRBridge) return;
    if (vr().enabled && !HawaVRBridge.state().running) startSession();
    if (vr().enabled && !addrLoaded) loadAddress();
    // اسم الجلسة بيتغير حسب الوضع (اختبار / أوفلاين / أونلاين)
    var lbl = projName();
    if (lbl !== lastLabel) { lastLabel = lbl; if (HawaVRBridge.state().running) HawaVRBridge.setName(lbl); }
    // تحذير بس عند دخول اللعبة (مش إجباري)
    var st0 = getS();
    var eng0 = ENG();
    var inPlay = !!(eng0 && eng0.inGame && eng0.inGame());
    if (inPlay && !lastInPlay && (vr().enabled || (st0 && st0.padGame))) {
      engTip('خد بالك: تحكم controller أو Hawa VBC مفعّل — الاتصال مش إجباري، وحالته في الأيقونة');
    }
    if (inPlay && !lastInPlay && vr().enabled && !HawaVRBridge.state().running) startSession();
    lastInPlay = inPlay;
    // بارامترات الملفات اتغيرت من نافذة ⚙ → نبعت التحديث للموبايل
    var sig = vr().items.map(function (i) { return i.id + JSON.stringify(resolveBind(i)); }).join('|');
    if (sig !== lastBindSig) { lastBindSig = sig; if (HawaVRBridge.state().running) pushLayout(); }
  }, 2500);
  var lastBindSig = '', lastLabel = '', lastInPlay = false;
  setInterval(function () {
    var e = ENG();
    if (!e || !e.inGame || !e.netSend || !e.netOn) return;
    if (!e.inGame() || !e.netOn() || !vr().enabled) return;
    var who = e.netSlot ? e.netSlot() : { slot: 0, name: '' };
    e.netSend({ t: 'vbc', slot: who.slot, name: who.name, on: isOn() });
  }, 1500);

  /* ---------- الكلمة متصل / غير متصل ---------- */
  function paintStatus() {
    var on = isOn(), enabled = vr().enabled;
    var word = on ? 'متصل' : 'غير متصل';
    document.querySelectorAll('.vr-st').forEach(function (n) { n.textContent = word; });
    document.querySelectorAll('.vr-tab').forEach(function (n) { n.classList.toggle('on-live', on); });
    var dock = document.getElementById('vrStatusBig');
    if (dock) { dock.textContent = on ? 'متصل بالموبايل' : 'غير متصل'; dock.classList.toggle('on', on); }
    // على الموبايل قسم VBC مايظهرش في البناء حتى لو المشروع فيه VBC مفعّل من الكمبيوتر
    var showVr = enabled && !phoneUi();
    var tab = document.getElementById('secVr');
    if (tab) tab.hidden = !showVr;
    var mtab = document.querySelector('[data-m-vr]');
    if (mtab) mtab.hidden = !showVr;
    var sw = document.getElementById('bsVrRow');
    if (sw) {
      sw.classList.toggle('on', enabled);
      sw.setAttribute('aria-checked', enabled ? 'true' : 'false');
    }
    var ar = document.getElementById('bsVrAddr');
    if (ar) ar.hidden = !enabled;
    var stl = document.getElementById('bsVrState');
    if (stl) {
      var sb = window.HawaVRBridge ? HawaVRBridge.state() : null;
      var txt, col;
      if (!enabled) { txt = 'القسم مطفي'; col = '#8a8498'; }
      else if (!sb || !sb.running) { txt = 'الجلسة مش شغالة — بتتفتح تلقائي'; col = '#fca5a5'; }
      else if (sb.phone) { txt = '● الموبايل متصل بالمشروع (' + sb.code + ')'; col = '#9ff5e7'; }
      else { txt = '● الجلسة جاهزة (' + sb.code + ') — افتح الموبايل واختار المشروع'; col = '#e8c46a'; }
      stl.textContent = txt; stl.style.color = col;
    }
    try { paintGyroNote(); } catch (_) {}
    if (enabled && !addrLoaded) loadAddress();
  }

  /* ---------- إعدادات VBC (تتبعت للموبايل) ---------- */
  function bindSettingsUi() {
    var map = [
      ['vbcSens', 'sens', 'num'], ['vbcDead', 'deadzone', 'num'], ['vbcSmooth', 'smoothing', 'num'],
      ['vbcHap', 'haptics', 'bool'], ['vbcWake', 'keepAwake', 'bool'], ['vbcGF', 'gyroForce', 'bool'],
      ['vbcGmPitch', 'gmPitch', 'sel'], ['vbcGmRoll', 'gmRoll', 'sel'], ['vbcGmYaw', 'gmYaw', 'sel'],
      ['vbcScreen', 'screenOrient', 'sel'], ['vbcFrame', 'gyroFrame', 'sel']
    ];
    function fill() {
      var sd = vr().settings;
      map.forEach(function (m) {
        var n = document.getElementById(m[0]);
        if (!n) return;
        if (m[2] === 'bool') n.checked = !!sd[m[1]]; else n.value = sd[m[1]];
      });
    }
    map.forEach(function (m) {
      var n = document.getElementById(m[0]);
      if (!n) return;
      n.addEventListener(m[2] === 'bool' || m[2] === 'sel' ? 'change' : 'input', function () {
        var v = vr();
        v.settings[m[1]] = m[2] === 'bool' ? !!n.checked : m[2] === 'sel' ? n.value : Number(n.value);
        chgSafe();
        pushLayout();
        paintGyroNote();
      });
    });
    fill();
  }

  function gmOpts() {
    return GM_OPTS.map(function (k) {
      var base = k.replace('-', '');
      var label = k === 'none' ? 'بدون' : (k.charAt(0) === '-' ? 'عكس ' : '') + (GM_NAMES[base] || base);
      return '<option value="' + k + '">' + label + '</option>';
    }).join('');
  }

  function paintGyroNote() {
    var n = document.getElementById('vbcGyroNote');
    if (!n) return;
    var g = needsGyro();
    n.textContent = g ? 'الجيروسكوب: شغّال' : 'أزرار فقط (بدون جيروسكوب)';
    n.style.color = g ? '#9ff5e7' : '#8a8498';
  }

  function setEnabled(on) {
    var v = vr();
    if (on && phoneUi()) { engTip('تفعيل VBC بيتم من الكمبيوتر'); return; }
    v.enabled = !!on;
    if (v.enabled) {
      startSession();
      try { syncEnabledButtons(true); } catch (_) {}
    } else stopSession();
    paintStatus();
    chgSafe();
  }

  /* ---------- CSS ---------- */
  var CSS = [
    '.vr-tab{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}',
    '.vr-tab .vr-dot{width:8px;height:8px;border-radius:50%;background:#ef4444;box-shadow:0 0 6px rgba(239,68,68,.7)}',
    '.vr-tab.on-live .vr-dot{background:#2de2c4;box-shadow:0 0 8px rgba(45,226,196,.9)}',
    '.vr-st{font:800 11px/1 Cairo,Tahoma,sans-serif;padding:3px 7px;border-radius:999px;border:1px solid rgba(239,68,68,.45);color:#fca5a5;margin-inline-start:2px}',
    '.vr-tab.on-live .vr-st{border-color:rgba(45,226,196,.55);color:#9ff5e7}',
    '#vrP .vr-big{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;border:1px solid rgba(239,68,68,.4);background:rgba(239,68,68,.07);font-weight:800;margin-bottom:10px}',
    '#vrP .vr-big.on{border-color:rgba(45,226,196,.55);background:rgba(45,226,196,.09);color:#9ff5e7}',
    '#vrP .vr-row{display:flex;gap:8px;margin-bottom:10px}',
    '#vrP .vr-row button{flex:1}',
    '#vrP .vr-file{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid rgba(255,214,150,.14);border-radius:10px;margin-bottom:6px}',
    '#vrP .vr-file .nm{font-weight:700;font-size:13px;overflow:hidden;white-space:nowrap;text-overflow:clip;min-width:0}',
    '.vr-sw{width:38px;height:22px;border-radius:999px;background:#2a2433;position:relative;flex:0 0 38px;border:1px solid rgba(255,214,150,.2)}',
    '.vr-sw i{position:absolute;top:2px;right:2px;width:16px;height:16px;border-radius:50%;background:#a199ae;transition:.2s}',
    '.vr-sw.on{background:rgba(45,226,196,.25);border-color:rgba(45,226,196,.55)}',
    '.vr-sw.on i{right:auto;left:2px;background:#2de2c4}',
    '.bs-ext{margin:8px 0 12px;padding:10px;border:1px dashed rgba(255,214,150,.2);border-radius:12px}',
    '.bs-ext-hd{font-size:12px;font-weight:800;color:#a199ae;margin-bottom:8px}',
    '.bs-ext .pad-rail-btn,.bs-ext .progress-rail-btn{position:relative!important;display:flex!important;align-items:center;gap:8px;width:100%;margin:0 0 6px!important;justify-content:flex-start!important}',
    '#bsRailHolder{display:none!important}',
    /* محرر الشاشة */
    '#vrEdOv{position:fixed;inset:0;z-index:99990;background:rgba(3,2,8,.72);display:flex;align-items:center;justify-content:center;padding:14px}',
    '#vrEdOv[hidden]{display:none!important}',
    '#vrEd{width:min(960px,96vw);max-height:94vh;display:flex;flex-direction:column;background:#0e0c14;border:1px solid rgba(255,214,150,.2);border-radius:16px 4px 16px 4px;box-shadow:0 30px 80px rgba(0,0,0,.7);color:#f4efe4;font:13px/1.5 Cairo,Tahoma,sans-serif;overflow:hidden}',
    '#vrEd .vre-hd{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(255,214,150,.12)}',
    '#vrEd .vre-hd b{font-size:15px}',
    '#vrEd .vre-hd .vre-st{margin-inline-start:auto}',
    '#vrEd .vre-body{display:grid;grid-template-columns:230px 1fr 230px;gap:12px;padding:12px;min-height:0;flex:1}',
    '#vrEd .vre-col{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:6px}',
    '#vrEd h4{font-size:12px;color:#a199ae;margin:6px 0 2px}',
    '#vrEd button{font:inherit;color:inherit;border:1px solid rgba(255,214,150,.2);background:rgba(255,255,255,.04);border-radius:9px;padding:7px 9px;cursor:pointer;text-align:start}',
    '#vrEd button:hover{border-color:rgba(244,114,182,.6)}',
    '#vrEd button.pri,#vrEd #vreSave{background:linear-gradient(135deg,#f472b6,#db2777)!important;color:#1d0712!important;border:0!important;font-weight:900;text-align:center;opacity:1!important}',
    '#vrEd .vre-stage{display:flex;align-items:center;justify-content:center;min-height:0;background:#06050a;border-radius:12px;padding:8px}',
    '#vrEd .vre-screen{--ph:min(74vh,700px);height:var(--ph);aspect-ratio:9/19.5;position:relative;border-radius:26px;border:8px solid #1b1726;overflow:hidden;background:radial-gradient(120% 60% at 50% 0%,rgba(244,114,182,.12),transparent 60%),#07060c;touch-action:none;user-select:none}',
    '#vrEd .vre-grid{position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,214,150,.04) 0 1px,transparent 1px 10%),repeating-linear-gradient(90deg,rgba(255,214,150,.04) 0 1px,transparent 1px 10%)}',
    '#vrEd .vre-item{position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;font-weight:900;font-size:13px;color:#1d0712;background:linear-gradient(145deg,#ffe4f1,#f472b6);border-radius:12px;box-shadow:0 6px 14px -6px rgba(0,0,0,.7);cursor:move;touch-action:none;min-width:24px;min-height:24px;overflow:hidden;white-space:nowrap}',
    '#vrEd .vre-item.obj{background:linear-gradient(145deg,#e9f9ff,#22d3ee);color:#042029}',
    '#vrEd .vre-item.circle{border-radius:50%}',
    '#vrEd .vre-item.joy{background:radial-gradient(circle,rgba(255,228,241,.18),rgba(255,228,241,.06));border:2px solid rgba(255,228,241,.45);box-sizing:border-box;color:transparent}',
    '#vrEd .vre-knob{position:absolute;left:50%;top:50%;width:38%;height:38%;border-radius:50%;transform:translate(-50%,-50%);background:linear-gradient(145deg,#ffe4f1,#f472b6);box-shadow:0 4px 10px -4px rgba(0,0,0,.7);pointer-events:none}',
    '#vrEd .vre-item.sld{background:rgba(255,228,241,.12);border:2px solid rgba(255,228,241,.4);box-sizing:border-box;border-radius:14px;color:transparent}',
    '#vrEd .vre-fill{position:absolute;left:0;bottom:0;width:100%;height:50%;background:linear-gradient(0deg,#f472b6,#ffe4f1);opacity:.85;pointer-events:none}',
    '#vrEd .vre-fill.h{top:0;left:0;bottom:0;width:50%;height:100%}',
    '#vrEd .vre-cap{position:absolute;transform:translate(-50%,-100%);font:700 10px/1.2 Cairo,system-ui,sans-serif;color:#f4efe4;background:rgba(15,23,42,.75);padding:1px 6px;border-radius:6px;white-space:nowrap;pointer-events:none}',
    '#vrEd .vre-tmp{position:absolute;transform:translateX(-50%);font:700 10px/1.2 Cairo,system-ui,sans-serif;color:#fbbf24;background:rgba(15,23,42,.75);padding:1px 6px;border-radius:6px;white-space:nowrap;pointer-events:none}',
    '#vrEd .vre-item.poly.sel{outline:none;filter:drop-shadow(0 0 3px #2de2c4) drop-shadow(0 0 1px #2de2c4)}',
    '#vrEd .vre-item.sel{outline:2px solid #2de2c4;outline-offset:2px}',
    '#vrEd .vre-rz{position:absolute;right:-2px;bottom:-2px;width:16px;height:16px;background:#2de2c4;border-radius:4px;cursor:nwse-resize;border:0;padding:0}',
    '#vrEd .vre-row{display:flex;gap:6px;align-items:center;margin-top:3px}',
    '#vrEd .vre-row input[type=color]{width:46px;height:34px;padding:2px;flex:0 0 auto;cursor:pointer}',
    '#vrEd .vre-row button{padding:6px 8px;font-size:12px;white-space:nowrap}',
    '#vrEd .vre-sw{display:grid;grid-template-columns:repeat(8,1fr);gap:5px;margin-top:6px}',
    '#vrEd .vre-swb{width:100%;aspect-ratio:1;min-width:0;padding:0;border-radius:7px;border:1px solid rgba(255,255,255,.25)}',
    '#vrEd .vre-ins input[type=file]{padding:4px;font-size:11px}',
    '#vrEd #vreStyle{margin-top:10px;border-top:1px solid rgba(255,214,150,.12);padding-top:4px}',
    '#vrEd #vreStyle[hidden]{display:none}',
    '#vrEd #vreApplyAll{margin-top:10px;width:100%;font-size:12px}',
    '#vrEd .vre-ins label{display:block;font-size:12px;color:#a199ae;margin-top:8px}',
    '#vrEd .vre-ins input,#vrEd .vre-ins select{width:100%;margin-top:3px;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,214,150,.2);background:rgba(0,0,0,.35);color:#f4efe4;font:inherit}',
    '#vrEd .vre-ft{display:flex;gap:8px;padding:10px 14px;border-top:1px solid rgba(255,214,150,.12)}',
    '#vrEd .vre-ft .sp{flex:1}',
    '#vrEd .vre-hint{color:#a199ae;font-size:12px;align-self:center}',
    '#vrEd .vre-pl{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid rgba(255,214,150,.14);border-radius:9px}',
    '#vrEd .vre-pl .nm{font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:clip;min-width:0}',
    '#vrEd .vre-empty{color:#a199ae;font-size:12px}',
    '@media (max-width:820px){#vrEd .vre-body{grid-template-columns:1fr}#vrEd .vre-screen{--ph:min(60vh,600px)}}'
  ].join('\n');

  function injectCss() {
    if (document.getElementById('vrModCss')) return;
    var st = document.createElement('style');
    st.id = 'vrModCss';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- DOM: التبويب في الشريط + الموبايل ---------- */
  function buildTabs() {
    var secs = document.getElementById('secs');
    if (secs && !document.getElementById('secVr')) {
      var b = document.createElement('button');
      b.type = 'button';
      b.id = 'secVr';
      b.setAttribute('data-sec', 'vr');
      b.className = 'vr-tab';
      b.hidden = true;
      b.innerHTML = 'Hawa VBC';
      var before = document.getElementById('secProgress');
      if (before && before.parentNode === secs) secs.insertBefore(b, before);
      else secs.appendChild(b);
    }
    var msecs = document.getElementById('mSecs');
    if (msecs && !msecs.querySelector('[data-m-vr]')) {
      var mb = document.createElement('button');
      mb.type = 'button';
      mb.setAttribute('data-sec', 'vr');
      mb.setAttribute('data-m-vr', '');
      mb.className = 'vr-tab';
      mb.hidden = true;
      mb.innerHTML = 'Hawa VBC';
      msecs.appendChild(mb);
    }
  }

  function buildDock() {
    if (document.getElementById('vrP')) return;
    var anchor = document.getElementById('progressP') || document.getElementById('sobjP');
    if (!anchor) return;
    var p = document.createElement('div');
    p.id = 'vrP';
    p.hidden = true;
    p.innerHTML =
      '<div class="sub"><span>Hawa VBC controller</span><span id="vrCount" class="mut"></span></div>' +
      '<div class="vr-big" id="vrStatusBig">غير متصل</div>' +
      '<div class="vr-row"><button type="button" id="vrOpenEd" class="pri">◉ عرض وتعديل</button></div>' +
      '<div class="vr-row"><button type="button" id="vrDisable">إيقاف القسم</button><button type="button" id="vrAuto">⬇ تلقائي (ملف القسم كامل)</button></div>' +
      '<div class="sub"><span>إعدادات الموبايل VBC</span><span class="mut" id="vbcGyroNote">—</span></div>' +
      '<details id="vbcSet" class="vbc-set"><summary>⚙ الحساسية والنعومة والاهتزاز</summary>' +
        '<label>الحساسية <input type="range" id="vbcSens" min="0.2" max="2" step="0.05"></label>' +
        '<label>منطقة الميّت للجويستيك <input type="range" id="vbcDead" min="0" max="0.3" step="0.01"></label>' +
        '<label>نعومة الجيروسكوب <input type="range" id="vbcSmooth" min="0" max="0.9" step="0.05"></label>' +
        '<label><input type="checkbox" id="vbcHap"> اهتزاز خفيف عند الضغط</label>' +
        '<label><input type="checkbox" id="vbcWake"> منع إطفاء شاشة الموبايل</label>' +
        '<label><input type="checkbox" id="vbcGF"> تفعيل الجيروسكوب حتى لو الكود مش بيستخدمه</label>' +
        '<div class="vbc-axes">' +
          '<label>اتجاه شاشة الموبايل <select id="vbcScreen"><option value="portrait">عمودي</option><option value="landscape">أفقي</option></select></label>' +
          '<label>مرجع الجيروسكوب <select id="vbcFrame"><option value="portrait">مع الموبايل عمودي</option><option value="landscape">مع الموبايل أفقي</option></select></label>' +
          '<label>المحور الأول (pitch) ← <select id="vbcGmPitch">' + gmOpts() + '</select></label>' +
          '<label>المحور الثاني (roll) ← <select id="vbcGmRoll">' + gmOpts() + '</select></label>' +
          '<label>المحور الثالث (yaw) ← <select id="vbcGmYaw">' + gmOpts() + '</select></label>' +
          '<div class="vbc-tip">ده بيغيّر اتجاه القيم اللي بتوصل لـ Game.vr.euler(). اختار مثلاً «-roll» لو اليمين بيطلع شمال. Game.vr.quat() بيفضل خام.</div>' +
        '</div>' +
        '<div class="vbc-tip">' +
          '• الجيروسكوب بيشتغل بس لو فيه ملف VR بيستخدم Game.vr.euler() أو quat() — غير كده الموبايل أزرار وجويستيك بس.<br>' +
          '• ابدأ بـ«معايرة» وانت واقف بوضع الموبايل الطبيعي قدامك.<br>' +
          '• الحركة الهادية أدق من السريعة. لو الحركة متقطعة زوّد النعومة، ولو بطيئة زوّد الحساسية.<br>' +
          '• لو الاتجاه معكوس استخدم invPitch / invRoll / invYaw في الكود.<br>' +
          '• شغّل منع إطفاء الشاشة عشان الاتصال ما يقطعش.' +
        '</div>' +
      '</details>' +
      '<div class="sub"><span>ملفات Hawa VBC</span><span class="mut">تفعيل / تشغيل</span></div>' +
      '<div id="vrScripts"></div>';
    anchor.parentNode.insertBefore(p, anchor.nextSibling);
    document.getElementById('vrOpenEd').addEventListener('click', openEditor);
    document.getElementById('vrAuto').addEventListener('click', function () {
      var e = ENG();
      if (e && e.autoRun) e.autoRun('vr');
      else engTip('⚠ التلقائي مش جاهز — حدّث الصفحة');
    });
    bindSettingsUi();
    document.getElementById('vrDisable').addEventListener('click', function () { setEnabled(false); });
    renderScripts();
  }

  /* ---------- ملفات Hawa VBC: مجلدات + ملفات زي باقي الأقسام ---------- */
  var VR_CODE_RE = /(^|\n)\s*\/\/\s*@vr\b/;
  var VR_TEMPLATE = '// @vr button id=btn1 shape=circle label=زر\n' +
    'Game.defineParams([]);\n' +
    'Game.onUpdate(function (dt) {\n' +
    '  if (Game.vr && Game.vr.justPressed && Game.vr.justPressed("btn1")) {\n' +
    '    // اكتب الكود هنا\n' +
    '  }\n' +
    '});\n';
  var LIST_CSS = '.vr-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}' +
    '.vr-bar .nm{flex:1;font-size:12px;color:#d9d2e6}' +
    '.vr-ask{display:flex;gap:6px;margin:6px 0}' +
    '.vr-ask input{flex:1;min-width:0;background:#15131e;color:#f4efe4;border:1px solid #3a3450;border-radius:8px;padding:6px 8px;font-size:12px}' +
    '.vr-mini{background:#221e30;color:#f4efe4;border:1px solid #3a3450;border-radius:7px;padding:3px 7px;font-size:11px;cursor:pointer;white-space:nowrap}' +
    '.vr-mini.pri{background:#6a4cc4;border-color:#6a4cc4}' +
    '.vr-mini.dng{color:#ff8a8a}' +
    '.vr-file .acts{display:flex;gap:4px;align-items:center}' +
    '.vr-folder .nm{cursor:pointer;color:#ffd98a}' +
    '#vrCodeOv{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}' +
    '#vrCodeOv[hidden]{display:none}' +
    '#vrCodeOv .vrc-box{width:min(680px,100%);max-height:90vh;background:#15131e;border:1px solid #3a3450;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '#vrCodeOv .vrc-h{font-size:13px;color:#d9d2e6}' +
    '#vrCodeOv textarea{flex:1;min-height:320px;background:#0b0a12;color:#f4efe4;border:1px solid #3a3450;border-radius:8px;padding:8px;font:12px/1.5 Consolas,monospace;direction:ltr;text-align:left}' +
    '#vrCodeOv .vrc-row{display:flex;gap:8px;justify-content:flex-end}' +
    '#vrCodeOv .vrc-row button{padding:6px 14px;border-radius:8px;border:1px solid #3a3450;background:#221e30;color:#f4efe4;cursor:pointer}' +
    '#vrCodeOv .vrc-row button.pri{background:#6a4cc4;border-color:#6a4cc4}';

  function injectListCss() {
    if (document.getElementById('vrListCss')) return;
    var s = document.createElement('style');
    s.id = 'vrListCss';
    s.textContent = LIST_CSS;
    document.head.appendChild(s);
  }

  // يضمن إن الحالة موجودة في المشروع، وينقل ملفات @vr من قسم البرمجة لو كانت هناك (ترحيل مرة واحدة)
  function ensureVrFiles() {
    var st = getS();
    if (!st) return [];
    if (!Array.isArray(st.vrFiles)) st.vrFiles = [];
    if (!st.vrFolders || typeof st.vrFolders !== 'object') st.vrFolders = {};
    if (st.vrCwd === undefined) st.vrCwd = null;
    if (Array.isArray(st.scripts)) {
      for (var i = st.scripts.length - 1; i >= 0; i--) {
        var sc = st.scripts[i];
        if (sc && VR_CODE_RE.test(String(sc.code || ''))) {
          st.scripts.splice(i, 1);
          sc.folder = null;
          st.vrFiles.push(sc);
        }
      }
    }
    return st.vrFiles;
  }

  // كل تصريحات الإدخال في الملف: زر / جويستيك / سلايدر
  function vrFileButtons(f) {
    return parseDecls(f && f.code);
  }

  function vrBtn(label, fn, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'vr-mini' + (cls ? ' ' + cls : '');
    b.textContent = label;
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
    return b;
  }

  function vrGoto(fid) {
    var st = getS();
    st.vrCwd = fid || null;
    renderScripts();
    chgSafe();
  }

  // إدخال اسم (مجلد أو ملف) داخل القسم نفسه بدل prompt()
  function vrAskName(placeholder, cb) {
    var box = document.getElementById('vrScripts');
    if (!box) return;
    var row = document.createElement('div');
    row.className = 'vr-ask';
    var inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = placeholder;
    inp.maxLength = 40;
    var go = function () { var v = inp.value.trim(); if (v) cb(v); };
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    row.appendChild(inp);
    row.appendChild(vrBtn('حفظ', go, 'pri'));
    row.appendChild(vrBtn('إلغاء', function () { row.remove(); }));
    box.insertBefore(row, box.firstChild);
    inp.focus();
  }

  // v262: مجلدات متداخلة + حذف «المجلد فقط» بينقل المحتوى للمجلد اللي فيه المجلد ده (زي باقي الأقسام)
  function vrSubtreeFolderIds(fid) {
    var F = getS().vrFolders;
    var out = [fid];
    for (var i = 0; i < out.length; i++) {
      Object.keys(F).forEach(function (k) {
        if (F[k] && F[k].parent === out[i] && out.indexOf(k) === -1) out.push(k);
      });
    }
    return out;
  }

  function vrNameTaken(parent, name, exceptId) {
    var F = getS().vrFolders, n = String(name).trim().toLowerCase();
    return Object.keys(F).some(function (k) {
      return k !== exceptId && F[k] && (F[k].parent || null) === (parent || null)
        && String(F[k].name).trim().toLowerCase() === n;
    });
  }

  function vrAddFolder(name) {
    var st = getS();
    var parent = st.vrCwd || null;
    if (vrNameTaken(parent, name)) { engTip('⚠ فيه مجلد بنفس الاسم هنا'); return; }
    var fid = 'vf' + newId();
    st.vrFolders[fid] = { id: fid, name: String(name).slice(0, 40), parent: parent };
    renderScripts();
    chgSafe();
  }

  async function vrDeleteFolder(fid) {
    var st = getS();
    var f = st.vrFolders[fid];
    if (!f) return;
    var up = f.parent || null;
    var sub = vrSubtreeFolderIds(fid);
    var files = ensureVrFiles();
    var hasInside = sub.length > 1 || files.some(function (x) { return sub.indexOf(x.folder || null) !== -1; });
    var choice = 'all';
    var ui = (typeof HawaUI !== 'undefined') ? HawaUI : null;
    if (hasInside && ui) {
      choice = await ui.choose(
        'تريد حذف المجلد «' + f.name + '» بالذي موجود بداخله، أم المجلد فقط؟\nلو المجلد فقط، الملفات والمجلدات اللي جواه هتتنقل للمجلد اللي فيه المجلد ده (أو للجذر لو هو في الجذر).',
        [
          { value: 'all', label: 'حذف المجلد وكل ما بداخله', cls: 'hd-danger' },
          { value: 'keep', label: 'حذف المجلد فقط', cls: 'hd-ok' },
          { value: 'cancel', label: 'إلغاء', cls: 'hd-cancel' }
        ]
      );
    } else if (ui) {
      if (!(await ui.confirm('هل أنت متأكد من حذف المجلد «' + f.name + '»؟'))) return;
    }
    if (!choice || choice === 'cancel') return;
    if (choice === 'all') {
      st.vrFiles = files.filter(function (x) { return sub.indexOf(x.folder || null) === -1; });
      sub.forEach(function (id) { delete st.vrFolders[id]; });
    } else {
      Object.keys(st.vrFolders).forEach(function (k) {
        if (st.vrFolders[k].parent === fid) st.vrFolders[k].parent = up;
      });
      files.forEach(function (x) { if ((x.folder || null) === fid) x.folder = up; });
      delete st.vrFolders[fid];
    }
    if (st.vrCwd && !st.vrFolders[st.vrCwd]) st.vrCwd = up;
    renderScripts();
    chgSafe();
    engTip(choice === 'all' ? '✔ اتحذف المجلد وكل محتواه' : '✔ اتحذف المجلد والباقي اتنقل للمجلد اللي فوقه');
  }

  function vrNewFile(name) {
    var st = getS();
    var list = ensureVrFiles();
    var n = st.sid || 1;
    st.sid = n + 1;
    var f = { id: n, name: name || ('vr_' + (list.length + 1) + '.js'), code: VR_TEMPLATE, enabled: true, p: {}, folder: st.vrCwd || null };
    list.push(f);
    renderScripts();
    chgSafe();
    openCodeModal(f);
  }

  function vrRemoveFile(f) {
    var st = getS();
    st.vrFiles = ensureVrFiles().filter(function (x) { return x !== f; });
    renderScripts();
    chgSafe();
  }

  // يضيف أزرار ملف واحد على شاشة الموبايل (من غير ما يلمس enabled)
  function vrAddButtonsFromFile(f, silent) {
    var decls = vrFileButtons(f);
    if (!decls.length) {
      if (!silent) engTip('الملف ده مفيهوش تصريح زر (// @vr button ...)');
      return 0;
    }
    var v = vr();
    var added = 0;
    decls.forEach(function (d) {
      if (v.items.some(function (i) { return i.id === d.id; })) return;
      if (v.items.length >= 256) return;
      var k = v.items.length;
      var size = d.type === 'joystick' ? { w: 30, h: 30 * PHONE_RATIO }
        : d.type === 'slider' ? (d.dir === 'v' ? { w: 12, h: 40 } : { w: 44, h: 8 })
        : { w: d.shape === 'circle' ? 14 : 16, h: d.shape === 'circle' ? clamp(14 * PHONE_RATIO, 2, 100, 7) : 8 };
      v.items.push({
        id: d.id, kind: 'btn', type: d.type || 'button', dir: d.dir || 'h',
        refId: f.id, label: d.label, shape: d.shape, points: d.points || '', temp: !!d.temp, bind: d.bind || '',
        x: 50, y: clamp(18 + k * 11, 5, 90, 50),
        w: size.w, h: size.h
      });
      added++;
    });
    return added;
  }

  // مزامنة تلقائية: كل الملفات المفعّلة أزرارها على الشاشة + push للموبايل
  function syncEnabledButtons(silent) {
    var total = 0;
    ensureVrFiles().forEach(function (f) {
      if (f && f.enabled !== false) total += vrAddButtonsFromFile(f, true);
    });
    pushLayout();
    if (!silent && total) engTip('✔ اتزامنت ' + total + ' زر تلقائي على الموبايل');
    return total;
  }

  // زر "تفعيل": يضيف أزرار الملف على شاشة الموبايل ويشغّل الملف
  function vrActivate(f) {
    var added = vrAddButtonsFromFile(f, false);
    f.enabled = true;
    pushLayout();
    renderScripts();
    chgSafe();
    engTip(added ? ('✔ اتفعّل ' + added + ' زر على شاشة الموبايل') : 'الزر موجود على الشاشة بالفعل');
  }

  var vrCodeOv = null;
  function openCodeModal(f) {
    if (!vrCodeOv) {
      vrCodeOv = document.createElement('div');
      vrCodeOv.id = 'vrCodeOv';
      vrCodeOv.hidden = true;
      vrCodeOv.innerHTML = '<div class="vrc-box"><div class="vrc-h" id="vrcName"></div>' +
        '<textarea id="vrcTxt" spellcheck="false"></textarea>' +
        '<div class="vrc-row"><button type="button" class="pri" id="vrcSave">حفظ</button>' +
        '<button type="button" id="vrcCancel">إلغاء</button></div></div>';
      document.body.appendChild(vrCodeOv);
      vrCodeOv.addEventListener('click', function (e) { if (e.target === vrCodeOv) closeCodeModal(); });
      document.getElementById('vrcCancel').addEventListener('click', closeCodeModal);
      document.getElementById('vrcSave').addEventListener('click', function () {
        var target = vrCodeOv._file;
        if (target) target.code = document.getElementById('vrcTxt').value;
        closeCodeModal();
        renderScripts();
        chgSafe();
        pushLayout();
      });
    }
    vrCodeOv._file = f;
    document.getElementById('vrcName').textContent = 'تعديل: ' + (f.name || ('ملف ' + f.id));
    document.getElementById('vrcTxt').value = String(f.code || '');
    vrCodeOv.hidden = false;
  }
  function closeCodeModal() {
    if (vrCodeOv) { vrCodeOv.hidden = true; vrCodeOv._file = null; }
  }

  /* حذف متعدد / تحديث من مكان تاني: نعيد رسم القايمة */
  document.addEventListener('hawa:files-changed', function () { try { renderScripts(); } catch (_) {} });
  function renderScripts() {
    var box = document.getElementById('vrScripts');
    var st = getS();
    if (!box || !st) return;
    injectListCss();
    var files = ensureVrFiles();
    var folders = st.vrFolders;
    var cwd = (st.vrCwd && folders[st.vrCwd]) ? st.vrCwd : null;
    st.vrCwd = cwd;
    box.innerHTML = '';

    var bar = document.createElement('div');
    bar.className = 'vr-bar';
    var where = document.createElement('span');
    where.className = 'nm';
    where.textContent = cwd ? ('📁 ' + folders[cwd].name) : '📁 الجذر';
    bar.appendChild(where);
    if (cwd) bar.appendChild(vrBtn('⬅ رجوع', function () { vrGoto(folders[cwd].parent || null); }));
    bar.appendChild(vrBtn('＋ مجلد', function () { vrAskName('اسم المجلد', vrAddFolder); }));
    bar.appendChild(vrBtn('＋ ملف', function () { vrNewFile(); }, 'pri'));
    box.appendChild(bar);

    var any = false;
    Object.keys(folders).forEach(function (fid) {
      var f = folders[fid];
      if ((f.parent || null) !== cwd) return;
      any = true;
      var row = document.createElement('div');
      row.className = 'vr-file vr-folder';
      var nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = '📁 ' + f.name;
      nm.addEventListener('click', function () { vrGoto(fid); });
      var acts = document.createElement('div');
      acts.className = 'acts';
      acts.appendChild(vrBtn('🗑', function () { vrDeleteFolder(fid); }, 'dng'));
      row.appendChild(nm);
      row.appendChild(acts);
      box.appendChild(row);
    });

    files.forEach(function (f) {
      if ((f.folder || null) !== cwd) return;
      any = true;
      var row = document.createElement('div');
      row.className = 'vr-file';
      row.setAttribute('data-vr-id', String(f.id));
      var nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = f.name || ('ملف ' + f.id);
      var acts = document.createElement('div');
      acts.className = 'acts';
      acts.appendChild(vrBtn('⚙', function () { openFileParams(f); }));
      if (vrFileButtons(f).length) acts.appendChild(vrBtn('تفعيل', function () { vrActivate(f); }, 'pri'));
      acts.appendChild(vrBtn('✎', function () { openCodeModal(f); }));
      acts.appendChild(vrBtn('🗑', function () { vrRemoveFile(f); }, 'dng'));
      var sw = document.createElement('div');
      sw.className = 'vr-sw' + (f.enabled ? ' on' : '');
      sw.setAttribute('role', 'switch');
      sw.innerHTML = '<i></i>';
      sw.addEventListener('click', function () {
        f.enabled = !f.enabled;
        if (f.enabled) {
          vrAddButtonsFromFile(f, true);
          pushLayout();
        }
        renderScripts();
        chgSafe();
      });
      acts.appendChild(sw);
      row.appendChild(nm);
      row.appendChild(acts);
      box.appendChild(row);
    });

    if (!any) {
      var e = document.createElement('div');
      e.className = 'vr-empty';
      e.style.cssText = 'color:#a199ae;font-size:12px';
      e.textContent = 'ما فيش ملفات Hawa VBC هنا — اضغط ＋ ملف، أو ارفع ملف فيه // @vr';
      box.appendChild(e);
    }
  }

  /* ---------- إعدادات البناء: تفعيل القسم + نقل الدراع والتقدم ---------- */
  var holder = null;
  function ensureHolder() {
    if (holder) return holder;
    holder = document.createElement('div');
    holder.id = 'bsRailHolder';
    document.body.appendChild(holder);
    return holder;
  }
  function moveRailsToHolder() {
    var h = ensureHolder();
    RAIL_IDS.forEach(function (id) {
      var n = document.getElementById(id);
      if (n && n.parentNode !== h) h.appendChild(n);
    });
  }
  function decorateSettings() {
    var ov = document.getElementById('buildSetOv');
    if (!ov) return;
    var panel = ov.querySelector('#buildSetPanel');
    if (!panel) return;
    var actions = panel.querySelector('.bs-actions');

    var ext = panel.querySelector('#bsExt');
    if (!ext) {
      ext = document.createElement('div');
      ext.id = 'bsExt';
      ext.className = 'bs-ext';
      ext.innerHTML = '<div class="bs-ext-hd">أدوات الشريط</div>';
      if (actions) panel.insertBefore(ext, actions); else panel.appendChild(ext);
    }
    RAIL_IDS.forEach(function (id) {
      var n = document.getElementById(id);
      if (n && n.parentNode !== ext) ext.appendChild(n);
    });

    // على الموبايل: مفيش صف تفعيل VBC ولا عنوان الكمبيوتر في الترس
    if (phoneUi()) { paintStatus(); return; }

    if (!panel.querySelector('#bsVrRow')) {
      var row = document.createElement('div');
      row.className = 'bs-toggle';
      row.id = 'bsVrRow';
      row.setAttribute('role', 'switch');
      row.setAttribute('title', 'Hawa VBC controller');
      row.innerHTML =
        '<div><div style="font-size:13px;font-weight:700">تفعيل قسم Hawa VBC controller</div>' +
        '<div style="font-size:11px;color:#8a8498;margin-top:2px">يضيف قسم Hawa VBC في شريط البناء</div></div>' +
        '<div class="bs-sw"><i></i></div>';
      row.addEventListener('click', function () { setEnabled(!vr().enabled); });
      var sens = panel.querySelector('#bsNoPen');
      if (sens && sens.parentNode) sens.parentNode.insertBefore(row, sens.nextSibling);
      else if (actions) panel.insertBefore(row, actions);
    }
    if (!panel.querySelector('#bsVrAddr')) {
      var ar = document.createElement('div');
      ar.className = 'bs-toggle';
      ar.id = 'bsVrAddr';
      ar.style.cssText = 'display:flex;flex-direction:column;align-items:stretch;gap:8px;cursor:default;margin-top:8px';
      ar.innerHTML =
        '<div style="font-size:12px;color:#8a8498">عنوان الكمبيوتر — اكتبه في تطبيق الموبايل</div>' +
        '<div id="bsVrAddrVal" dir="ltr" style="font:800 18px/1.3 monospace;color:#9ff5e7;word-break:break-all">' + (addrText || 'جاري التحميل…') + '</div>' +
        '<div id="bsVrState" style="font-size:12px;color:#8a8498">—</div>' +
        '<button type="button" id="bsVrCopy" class="btn ghost" style="width:100%;padding:8px 10px">نسخ العنوان</button>';
      var vrRow = panel.querySelector('#bsVrRow');
      if (vrRow && vrRow.parentNode) vrRow.parentNode.insertBefore(ar, vrRow.nextSibling);
      else if (actions) panel.insertBefore(ar, actions);
      ar.querySelector('#bsVrCopy').addEventListener('click', function () {
        var t = (document.getElementById('bsVrAddrVal') || {}).textContent || '';
        if (!/\d+\.\d+\.\d+\.\d+:\d+/.test(t)) return;
        var done = function () { tipSafe('✔ تم نسخ العنوان'); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, done);
        else { var i = document.createElement('input'); i.value = t; document.body.appendChild(i); i.select(); try { document.execCommand('copy'); } catch (_) {} i.remove(); done(); }
      });
    }
    loadAddress();
    paintStatus();
  }

  /* ---------- عنوان الكمبيوتر (IP:PORT) اللي بيتكتب في الموبايل ---------- */
  var addrLoaded = false, addrLoading = false, addrText = '';
  function loadAddress() {
    if (addrLoaded) return;
    if (addrLoading) return;
    if (!/^https?:$/.test(location.protocol)) { setAddrText('افتح البرنامج من السيرفر (START_SERVER) عشان يظهر العنوان'); return; }
    addrLoading = true;
    fetch('/api/lan/info', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        addrLoading = false;
        var ips = (j && j.ips) || [];
        var port = (j && j.port) || location.port;
        if (!ips.length || !port) { setAddrText('مفيش عنوان شبكة — اتأكد إنك على واي فاي'); return; }
        addrLoaded = true;
        setAddrText(ips[0] + ':' + port);
      })
      .catch(function () { addrLoading = false; setAddrText('تعذر قراءة العنوان — جرّب تاني'); });
  }
  function setAddrText(t) {
    addrText = t;
    var n = document.getElementById('bsVrAddrVal');
    if (n) n.textContent = t;
  }

  /* ---------- شاشة التعديل ---------- */
  var ed = { draft: [], sel: null, open: false, drag: null };

  function isEditorOpen() { return ed.open; }

  function buildEditor() {
    if (document.getElementById('vrEdOv')) return;
    var ov = document.createElement('div');
    ov.id = 'vrEdOv';
    ov.hidden = true;
    ov.innerHTML =
      '<div id="vrEd" role="dialog" aria-label="عرض وتعديل Hawa VBC">' +
        '<div class="vre-hd"><b>Hawa VBC · عرض وتعديل</b>' +
          '<button type="button" id="vreX" title="إغلاق بدون حفظ">✕</button></div>' +
        '<div class="vre-body">' +
          '<div class="vre-col" id="vrePal">' +
            '<h4>أزرار جديدة</h4>' +
            '<button type="button" data-add="circle">＋ زر دائري</button>' +
            '<button type="button" data-add="rect">＋ زر مستطيل</button>' +
            '<h4>كائنات برمجية (تتحط على الشاشة)</h4>' +
            '<div id="vreObjs"></div>' +
          '</div>' +
          '<div class="vre-stage"><div class="vre-screen" id="vreScreen"><div class="vre-grid"></div></div></div>' +
          '<div class="vre-col vre-ins" id="vreIns">' +
            '<h4>الخصائص</h4>' +
            '<div id="vreNone" class="vre-empty">اختار زر من الشاشة عشان تعدّل خصائصه</div>' +
            '<div id="vreForm" hidden>' +
              '<label>النص<input id="vreLbl" maxlength="12"></label>' +
              '<label>الشكل<select id="vreShape">' + SHAPE_OPTS + '</select></label>' +
              '<label>المركز X %<input id="vreX_" type="number" min="0" max="100" step="0.5"></label>' +
              '<label>المركز Y %<input id="vreY_" type="number" min="0" max="100" step="0.5"></label>' +
              '<label>العرض %<input id="vreW" type="number" min="2" max="100" step="0.5"></label>' +
              '<label>الطول %<input id="vreH" type="number" min="2" max="100" step="0.5"></label>' +
              '<div id="vreStyle">' +
                '<h4>تصميم الزر</h4>' +
                '<label>لون الخلفية<div class="vre-row"><input id="vreBg" type="color" value="#f472b6"><button type="button" id="vreBgR">افتراضي</button></div></label>' +
                '<div class="vre-sw" id="vreSw"></div>' +
                '<label>لون النص<div class="vre-row"><input id="vreFg" type="color" value="#1d0712"><button type="button" id="vreFgR">افتراضي</button></div></label>' +
                '<label>الشفافية %<input id="vreOp" type="range" min="10" max="100" step="5"></label>' +
                '<label>صورة الزر<input id="vreImg" type="file" accept="image/*"></label>' +
                '<div class="vre-row"><button type="button" id="vreImgR">حذف الصورة</button></div>' +
                '<button type="button" id="vreApplyAll">طبّق نفس التصميم على كل الأزرار</button>' +
              '</div>' +
              '<div style="margin-top:12px"><button type="button" id="vreDel">🗑 حذف الزر</button></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="vre-ft">' +
          '<span class="vre-hint">اسحب الزر للتحريك، والمربع الأخضر للتحجيم، Delete للحذف</span>' +
          '<span class="sp"></span>' +
          '<button type="button" id="vreCancel">إلغاء</button>' +
          '<button type="button" id="vreSave" class="pri">حفظ</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    var scr = ov.querySelector('#vreScreen');
    ov.querySelector('#vreX').addEventListener('click', closeEditor);
    ov.querySelector('#vreCancel').addEventListener('click', closeEditor);
    ov.querySelector('#vreSave').addEventListener('click', saveEditor);
    ov.addEventListener('click', function (e) { if (e.target === ov) closeEditor(); });
    ov.querySelectorAll('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () { addBtn(b.getAttribute('data-add')); });
    });
    scr.addEventListener('pointerdown', function (e) { if (e.target === scr || e.target.classList.contains('vre-grid')) select(null); });

    ov.querySelector('#vreLbl').addEventListener('input', function (e) { upd('label', e.target.value); });
    ov.querySelector('#vreShape').addEventListener('change', function (e) { upd('shape', e.target.value); });
    ov.querySelector('#vreX_').addEventListener('input', function (e) { upd('x', +e.target.value); });
    ov.querySelector('#vreY_').addEventListener('input', function (e) { upd('y', +e.target.value); });
    ov.querySelector('#vreW').addEventListener('input', function (e) { upd('w', +e.target.value); });
    ov.querySelector('#vreH').addEventListener('input', function (e) { upd('h', +e.target.value); });
    ov.querySelector('#vreDel').addEventListener('click', function () { removeSel(); });
    bindStyleControls(ov);

    document.addEventListener('keydown', function (e) {
      if (!ed.open) return;
      if (e.key === 'Escape') { closeEditor(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && ed.sel && !/INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) {
        e.preventDefault(); removeSel();
      }
    });
    window.addEventListener('resize', function () { if (ed.open) layoutScreen(); });
  }

  function layoutScreen() {
    var scr = document.getElementById('vreScreen');
    if (!scr) return;
    var h = Math.min(window.innerHeight * 0.74, 700);
    scr.style.setProperty('--ph', Math.max(360, h) + 'px');
  }

  function newItem(kind, shape, extra) {
    var it = { id: newId(), kind: kind, refId: null, label: 'A', shape: shape, x: 50, y: 50, w: 16, h: 8 };
    if (shape === 'circle') { it.w = 14; it.h = clamp(14 * PHONE_RATIO * 1.0, 2, 100, 7); }
    if (extra) Object.keys(extra).forEach(function (k) { it[k] = extra[k]; });
    return it;
  }

  function addBtn(shape) {
    var n = ed.draft.filter(function (i) { return i.kind === 'btn'; }).length + 1;
    var it = newItem('btn', shape, { label: String.fromCharCode(64 + ((n - 1) % 26) + 1) });
    it.x = 50; it.y = 50;
    ed.draft.push(it);
    select(it.id);
    renderItems();
  }

  function addObj(sd) {
    var it = newItem('obj', 'rect', { label: String(sd.name || ('كائن ' + sd.id)).slice(0, 12), refId: sd.id, w: 20, h: 8 });
    ed.draft.push(it);
    select(it.id);
    renderItems();
  }

  /* قراءة تصريحات الشكل من كود الملف: // @vr button id=lamp shape=circle label=تنوير/إطفاء
     (الـ label لازم يكون آخر حاجة في السطر) */
  function parseDecls(code) {
    var out = [];
    if (!code || typeof code !== 'string') return out;
    var re = /^[ \t]*\/\/[ \t]*@vr[ \t]+(\S+)[ \t]+(.+)$/gm;
    var m;
    while ((m = re.exec(code)) && out.length < 128) {
      var rest = m[2];
      var id = (/(?:^|\s)id=(\S+)/.exec(rest) || [])[1];
      if (!id) continue;
      var shape = (/(?:^|\s)shape=(\S+)/.exec(rest) || [])[1];
      var pts = (/(?:^|\s)points=(\S+)/.exec(rest) || [])[1];
      var dir = (/(?:^|\s)dir=(\S+)/.exec(rest) || [])[1];
      var temp = /(?:^|\s)temp=(1|true|yes)(?=\s|$)/i.test(rest);
      var label = (/(?:^|\s)label=(.+)$/.exec(rest) || [])[1];
      var kind = String(m[1]).toLowerCase();
      if (['button', 'joystick', 'slider'].indexOf(kind) < 0) kind = 'button';
      out.push({
        type: kind,
        id: String(id).slice(0, 40),
        shape: shp() ? shp().cleanShape(shape) : (shape === 'circle' ? 'circle' : 'rect'),
        points: shp() ? shp().cleanPoints(pts) : '',
        temp: temp,
        bind: (/(?:^|\s)bind=(\S+)/.exec(rest) || [])[1] || '',
        dir: dir === 'v' ? 'v' : 'h',
        label: String(label || id).trim().slice(0, 40)
      });
    }
    return out;
  }

  function palRow(name, onAdd, hint) {
    var row = document.createElement('div');
    row.className = 'vre-pl';
    var nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = name;
    var add = document.createElement('button');
    add.type = 'button';
    add.textContent = '＋';
    add.title = hint || 'إضافة للشاشة';
    if (onAdd) add.addEventListener('click', onAdd);
    else { add.disabled = true; }
    row.appendChild(nm);
    row.appendChild(add);
    return row;
  }

  function paintPalette() {
    var box = document.getElementById('vreObjs');
    if (!box) return;
    box.innerHTML = '';
    // شاشة العرض في Hawa VBC: ملفات VR فقط (أزرار من // @vr) — مش البرمجة ولا الكائنات البرمجية
    var scripts = ensureVrFiles();
    var decls = [];
    scripts.forEach(function (sc) {
      parseDecls(sc && sc.code).forEach(function (d) { decls.push({ d: d, sc: sc }); });
    });
    if (!decls.length) {
      box.innerHTML = '<div class="vre-empty">ما فيش أزرار VR — ضيف ملف فيه // @vr button أو اضغط تفعيل على الملف</div>';
      return;
    }
    decls.forEach(function (x) {
      var tname = x.d.type === 'joystick' ? 'جويستيك' : x.d.type === 'slider' ? 'سلايدر' : 'زر';
      box.appendChild(palRow(
        tname + ' · ' + x.d.label + ' · ' + (x.sc.name || ('ملف ' + x.sc.id)),
        function () { addDecl(x.d, x.sc); },
        'إضافة للشاشة'
      ));
    });
  }

  /* زر من ملف برمجة: نفس الـ id اللي في الكود عشان Game.vr.isDown(id) يشتغل */
  function addDecl(d, sc) {
    var same = find(d.id);
    if (same) { select(same.id); engTip('الزر ده موجود على الشاشة'); return; }
    var it = newItem('btn', d.shape, { id: d.id, label: d.label, points: d.points || '', temp: !!d.temp, bind: d.bind || '', refId: (sc && sc.id != null) ? sc.id : null,
      type: d.type || 'button', dir: d.dir || 'h' });
    if (d.type === 'joystick') { it.w = 30; it.h = 30 * PHONE_RATIO; }
    if (d.type === 'slider') { if (d.dir === 'v') { it.w = 12; it.h = 40; } else { it.w = 44; it.h = 8; } }
    ed.draft.push(it);
    select(it.id);
    renderItems();
  }

  // المسودة (اللي الشاشة بتعرضها) بتتنسخ للمحفوظ وتتبعت للموبايل فوراً (مع تأخير بسيط عشان السحب ما يبعتش كل فريم)
  var liveT = null;
  function liveSync() {
    clearTimeout(liveT);
    liveT = setTimeout(function () {
      try {
        var v = vr();
        var next = sanitizeItems(ed.draft.map(function (it) { return JSON.parse(JSON.stringify(it)); }));
        if (JSON.stringify(next) === JSON.stringify(v.items)) return;
        v.items = next;
        chgSafe();
        pushLayout();
      } catch (_) {}
    }, 150);
  }
  function renderItems() {
    liveSync();
    var scr = document.getElementById('vreScreen');
    if (!scr) return;
    Array.prototype.slice.call(scr.querySelectorAll('.vre-item, .vre-tmp, .vre-cap')).forEach(function (n) { n.remove(); });
    ed.draft.forEach(function (it) {
      var n = document.createElement('div');
      var isJoy = it.type === 'joystick', isSld = it.type === 'slider';
      var clip = (isJoy || isSld) ? '' : (shp() ? shp().clipPath(it.shape, it.points) : '');
      n.className = 'vre-item ' + (it.kind === 'obj' ? 'obj' : 'btn') + (isJoy ? ' joy circle' : isSld ? ' sld' : (it.shape === 'circle' ? ' circle' : '')) + (clip ? ' poly' : '') + (ed.sel === it.id ? ' sel' : '');
      n.dataset.id = it.id;
      if (isJoy) n.innerHTML = '<div class="vre-knob"></div>';
      else if (isSld) n.innerHTML = '<div class="vre-fill' + (it.dir === 'v' ? '' : ' h') + '"></div>';
      else paintStyle(n, it);
      place(n, it);
      if (it.temp) {
        var tg = document.createElement('div');
        tg.className = 'vre-tmp';
        tg.textContent = 'مؤقت الظهور';
        tg.style.left = it.x + '%';
        tg.style.top = (it.y + it.h / 2 + 1.5) + '%';
        scr.appendChild(tg);
      }
      if (isJoy || isSld) {
        var cap = document.createElement('div');
        cap.className = 'vre-cap';
        cap.textContent = it.label || '';
        cap.style.left = it.x + '%';
        cap.style.top = (it.y - it.h / 2 - 0.8) + '%';
        scr.appendChild(cap);
      }
      if (clip) { n.style.clipPath = clip; n.style.borderRadius = '0'; }
      else if (shp() && shp().radius(it.shape)) n.style.borderRadius = shp().radius(it.shape);
      var rz = document.createElement('button');
      rz.type = 'button';
      rz.className = 'vre-rz';
      rz.title = 'تحجيم';
      n.appendChild(rz);
      bindItem(n, rz, it.id);
      scr.appendChild(n);
    });
    updateInspector();
  }

  function place(n, it) {
    n.style.left = it.x + '%';
    n.style.top = it.y + '%';
    n.style.width = it.w + '%';
    n.style.height = it.h + '%';
  }

  function find(id) {
    for (var i = 0; i < ed.draft.length; i++) if (ed.draft[i].id === id) return ed.draft[i];
    return null;
  }

  function select(id) {
    ed.sel = id;
    document.querySelectorAll('#vreScreen .vre-item').forEach(function (n) {
      n.classList.toggle('sel', n.dataset.id === id);
    });
    updateInspector();
  }

  /* يرسم تصميم الزر على شاشة البناء بنفس طريقة الموبايل (الصورة فوق والنص تحت) */
  function paintStyle(n, it) {
    if (it.bg) n.style.background = it.bg;
    if (it.fg) n.style.color = it.fg;
    if (it.opacity != null && it.opacity < 1) n.style.opacity = String(it.opacity);
    if (it.image) {
      var im = document.createElement('img');
      im.src = it.image; im.alt = ''; im.draggable = false;
      im.style.cssText = 'max-width:86%;max-height:' + (it.label ? '68%' : '86%') + ';object-fit:contain;pointer-events:none;display:block';
      n.appendChild(im);
    }
    if (it.label) {
      var t = document.createElement('span');
      t.style.cssText = 'pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92%';
      t.textContent = it.label;
      n.appendChild(t);
    }
    if (it.image && it.label) {
      n.style.display = 'flex'; n.style.flexDirection = 'column'; n.style.alignItems = 'center'; n.style.justifyContent = 'center'; n.style.gap = '3px';
    }
  }

  /* صورة الزر: تتصغر لـ 128 (وبعدها 96 و64) لحد ما تدخل في الحد، عشان الشاشة والمزامنة يفضلوا خفاف */
  function readButtonImage(file, cb) {
    if (!file || !/^image\//.test(file.type)) { engTip('ارفع صورة (PNG أو JPG أو WebP)'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var sizes = [128, 96, 64], url = '';
        for (var i = 0; i < sizes.length && !url; i++) {
          var s = Math.min(1, sizes[i] / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          var cand = c.toDataURL('image/png');
          if (cand.length > IMG_MAX_CHARS) cand = c.toDataURL('image/jpeg', 0.85);
          if (cand.length <= IMG_MAX_CHARS) url = cand;
        }
        if (!url) { engTip('الصورة كبيرة أوي — جرّب صورة أبسط'); return; }
        cb(url);
      };
      img.onerror = function () { engTip('الصورة دي مش مقروءة'); };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  function bindStyleControls(ov) {
    var sw = ov.querySelector('#vreSw');
    SWATCHES.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'vre-swb'; b.title = c;
      b.style.background = c;
      b.addEventListener('click', function () { upd('bg', c); });
      sw.appendChild(b);
    });
    ov.querySelector('#vreBg').addEventListener('input', function (e) { upd('bg', e.target.value); });
    ov.querySelector('#vreBgR').addEventListener('click', function () { upd('bg', ''); });
    ov.querySelector('#vreFg').addEventListener('input', function (e) { upd('fg', e.target.value); });
    ov.querySelector('#vreFgR').addEventListener('click', function () { upd('fg', ''); });
    ov.querySelector('#vreOp').addEventListener('input', function (e) { upd('op', (+e.target.value) / 100); });
    ov.querySelector('#vreImg').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) readButtonImage(f, function (url) { upd('image', url); });
    });
    ov.querySelector('#vreImgR').addEventListener('click', function () { upd('image', ''); });
    ov.querySelector('#vreApplyAll').addEventListener('click', applyStyleToAll);
  }

  /* يطبّق نفس التصميم (لون/نص/صورة/شفافية/شكل) على كل الأزرار العادية — من غير النص والمكان */
  function applyStyleToAll() {
    var src = ed.sel ? find(ed.sel) : null;
    if (!src) { engTip('اختار زر الأول عشان تنسخ تصميمه'); return; }
    var n = 0;
    ed.draft.forEach(function (it) {
      if (it.kind !== 'btn' || it.type === 'joystick' || it.type === 'slider' || it === src) return;
      it.bg = src.bg || ''; it.fg = src.fg || ''; it.image = src.image || ''; it.opacity = cleanOpacity(src.opacity);
      it.shape = src.shape; it.points = src.points || '';
      n++;
    });
    renderItems();
    engTip('اتطبّق التصميم على ' + n + ' زر');
  }

  function updateInspector() {
    var it = ed.sel ? find(ed.sel) : null;
    var none = document.getElementById('vreNone');
    var form = document.getElementById('vreForm');
    if (!form || !none) return;
    none.hidden = !!it;
    form.hidden = !it;
    if (!it) return;
    document.getElementById('vreLbl').value = it.label;
    document.getElementById('vreShape').value = it.shape;
    document.getElementById('vreX_').value = round(it.x);
    document.getElementById('vreY_').value = round(it.y);
    document.getElementById('vreW').value = round(it.w);
    document.getElementById('vreH').value = round(it.h);
    var isCtl = (it.type === 'joystick' || it.type === 'slider');
    document.getElementById('vreShape').disabled = isCtl;
    document.getElementById('vreH').disabled = (it.type === 'joystick');
    var stl = document.getElementById('vreStyle');
    if (stl) stl.hidden = isCtl;
    document.getElementById('vreBg').value = it.bg || '#f472b6';
    document.getElementById('vreFg').value = it.fg || '#1d0712';
    document.getElementById('vreOp').value = Math.round(cleanOpacity(it.opacity) * 100);
  }

  function round(v) { return Math.round(v * 10) / 10; }

  function upd(key, val) {
    var it = ed.sel ? find(ed.sel) : null;
    if (!it) return;
    if (key === 'label') it.label = String(val || '').slice(0, 40);
    else if (key === 'shape') { it.shape = shp() ? shp().cleanShape(val) : (val === 'circle' ? 'circle' : 'rect'); it.points = ''; }
    else if (key === 'x' || key === 'y') it[key] = clamp(val, 0, 100, it[key]);
    else if (key === 'w' || key === 'h') it[key] = clamp(val, 2, 100, it[key]);
    else if (key === 'bg' || key === 'fg') it[key] = cleanColor(val);
    else if (key === 'op') it.opacity = cleanOpacity(val);
    else if (key === 'image') it.image = cleanImage(val);
    if (it.type === 'joystick') it.h = it.w * PHONE_RATIO;
    renderItems();
  }

  function removeSel() {
    if (!ed.sel) return;
    ed.draft = ed.draft.filter(function (i) { return i.id !== ed.sel; });
    ed.sel = null;
    renderItems();
  }

  function bindItem(n, rz, id) {
    n.addEventListener('pointerdown', function (e) {
      if (e.target === rz) return;
      e.preventDefault();
      select(id);
      var it = find(id), scr = document.getElementById('vreScreen').getBoundingClientRect();
      ed.drag = { mode: 'move', id: id, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, W: scr.width, H: scr.height };
      try { n.setPointerCapture(e.pointerId); } catch (_) {}
    });
    n.addEventListener('pointermove', function (e) {
      if (!ed.drag || ed.drag.mode !== 'move' || ed.drag.id !== id) return;
      var it = find(id), d = ed.drag;
      it.x = clamp(d.ox + (e.clientX - d.sx) / d.W * 100, 0, 100, it.x);
      it.y = clamp(d.oy + (e.clientY - d.sy) / d.H * 100, 0, 100, it.y);
      place(n, it);
      updateInspector();
    });
    n.addEventListener('pointerup', endDrag);
    n.addEventListener('pointercancel', endDrag);
    rz.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation();
      select(id);
      var it = find(id), scr = document.getElementById('vreScreen').getBoundingClientRect();
      ed.drag = { mode: 'size', id: id, sx: e.clientX, sy: e.clientY, ow: it.w, oh: it.h, W: scr.width, H: scr.height };
      try { rz.setPointerCapture(e.pointerId); } catch (_) {}
    });
    rz.addEventListener('pointermove', function (e) {
      if (!ed.drag || ed.drag.mode !== 'size' || ed.drag.id !== id) return;
      var it = find(id), d = ed.drag;
      it.w = clamp(d.ow + (e.clientX - d.sx) / d.W * 100, 2, 100, it.w);
      it.h = clamp(d.oh + (e.clientY - d.sy) / d.H * 100, 2, 100, it.h);
      if (it.type === 'joystick') it.h = it.w * PHONE_RATIO;
      place(n, it);
      updateInspector();
    });
    rz.addEventListener('pointerup', endDrag);
    rz.addEventListener('pointercancel', endDrag);
  }

  function endDrag() { ed.drag = null; liveSync(); }

  function openEditor() {
    buildEditor();
    if (!window.HawaVR) return;
    var v = vr();
    if (!v.enabled) { setEnabled(true); }
    ed.draft = JSON.parse(JSON.stringify(v.items));
    ed.sel = null;
    ed.open = true;
    layoutScreen();
    paintPalette();
    renderItems();
    paintEditorStatus();
    document.getElementById('vrEdOv').hidden = false;
  }

  function closeEditor() {
    ed.open = false;
    ed.drag = null;
    var ov = document.getElementById('vrEdOv');
    if (ov) ov.hidden = true;
  }

  function saveEditor() {
    var v = vr();
    v.items = sanitizeItems(ed.draft.map(function (it) { return JSON.parse(JSON.stringify(it)); }));
    chgSafe();
    pushLayout();
    closeEditor();
    tipSafe('✔ تم حفظ شاشة Hawa VBC');
    renderCount();
  }

  function paintEditorStatus() {
    var st = document.querySelector('#vrEd .vre-st');
    if (st) {
      var on = isOn();
      st.textContent = on ? 'متصل' : 'غير متصل';
      st.style.color = on ? '#9ff5e7' : '#fca5a5';
    }
  }

  function renderCount() {
    var c = document.getElementById('vrCount');
    if (c) c.textContent = vr().items.length + ' عنصر';
  }

  function tipSafe(t) { engTip(t); }

  /* ---------- ربط أحداث الواجهة الأصلية (من غير تعديل كود المحرك) ---------- */
  var lastSec = null;
  function syncDock() {
    var st = getS();
    if (!st) return;
    var p = document.getElementById('vrP');
    var open = st.section === 'vr' && !document.body.classList.contains('hide-dock');
    if (p) p.hidden = !open;
    if (st.section === 'vr' && lastSec !== 'vr') {
      var t = document.getElementById('dockTitle');
      if (t) t.textContent = 'Hawa VBC';
      renderScripts();
      renderCount();
    }
    lastSec = st.section;
  }
  function bindEngineHooks() {
    ['secs', 'mSecs'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n) n.addEventListener('click', function () { setTimeout(syncDock, 0); }, true);
    });
    var bs = document.getElementById('bBuildSettings');
    if (bs) bs.addEventListener('click', function () { setTimeout(decorateSettings, 0); }, true);
    setInterval(syncDock, 250);
  }

  /* ---------- حفظ/تحميل المشروع ---------- */
  function sanitizeFull(d) {
    return {
      enabled: !!(d && d.enabled),
      items: sanitizeItems(d && d.items),
      settings: (d && d.settings && typeof d.settings === 'object') ? JSON.parse(JSON.stringify(d.settings)) : {}
    };
  }

  window.HawaVR = {
    snapshot: function () {
      var v = vr();
      return { enabled: !!v.enabled, items: JSON.parse(JSON.stringify(v.items)), settings: JSON.parse(JSON.stringify(v.settings)) };
    },
    load: function (d) {
      var st = getS();
      if (!st) return;
      st.vr = sanitizeFull(d);
      var nowEnabled = st.vr.enabled;
      if (window.HawaVRBridge && HawaVRBridge.state().running) stopSession();
      if (nowEnabled) startSession();
      paintStatus();
      renderCount();
    },
    setEnabled: setEnabled,
    open: openEditor,
    close: closeEditor
  };

  /* ---------- تتبع اليد: من نقاط الكاميرا لمكان في المشهد قدام عين اللاعب ----------
     v42 (تزامن أقوى):
     - كل عينة من الموبايل ليها وقت التقاطها عند الموبايل، والكمبيوتر بيحوّل توقيتها لساعته
       (تقدير ثابت من أقل تأخير في الشبكة) — فالمسافات الزمنية بين الفريمات بتفضل زي ما اتصورت بالظبط،
       ومش بتتأثر بتذبذب الشبكة.
     - بنعرض الإيد بتأخير متكيّف: أقل حاجة (delay، افتراضي 0.05 ث) + ضعف التذبذب الحالي للشبكة (بحد أقصى 0.2 ث).
       لو الشبكة نضيفة التأخير بيبقى صغير، ولو فيه قفزات بيزيد عشان الحركة متقطعش.
       وبنعمل interpolation بين عينتين بيحاوطوا وقت العرض.
     - المسافة لعمق الإيد بتتحسب بنسبة الكادر الحقيقية (عرض/ارتفاع) وبمتوسط 3 عظام، فالعمق بيبقى أهدى.
     - نقاط MediaPipe (21): 0 الرسغ، 1-4 الإبهام، 5-8 السبابة، 9-12 الوسطى، 13-16 البنصر، 17-20 الخنصر. */
  var HAND_OPTS = { mirror: true, swap: false, dist: 0.9, palmRef: 0.22, scale: 1, offX: 0, offY: -0.5, offZ: 0, delay: 0.05 };
  var HAND_BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
  var HAND_TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
  var HAND_STALE_S = 0.25;         // لو مفيش عينة جديدة لمدة كده الإيد تختفي
  var HAND_BUF_MAX = 120;          // أقصى عدد عينات محفوظة لكل إيد
  var HAND_BUF_KEEP_S = 1.5;       // مش هنحتفظ بأكتر من كده من الزمن
  var HAND_MAX_DELAY = 0.2;        // أقصى تأخير للعرض (ث) مهما كانت الشبكة سيئة
  var HAND_SPREAD_DECAY = 0.993;   // ذروة التذبذب بتقل ببطء (نص عمرها حوالي 2.3 ث)
  var clk = { off: null, last: -1e9, gen: -1, spread: 0 };   // تحويل توقيت الموبايل لتوقيت الكمبيوتر + ذروة التذبذب
  var hbuf = { R: [], L: [] };     // {t, arr, ar, P|null} مرتبة بوقت الالتقاط (على ساعة الكمبيوتر)
  var hLast = { R: -1e9, L: -1e9 };  // وقت وصول آخر عينة لكل إيد (لمعرفة لو الموبايل سكت)

  function clampN(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function handDelay() { return clampN(HAND_OPTS.delay + clk.spread, HAND_OPTS.delay, HAND_MAX_DELAY); }
  function nowS() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; }

  function handRaw() {
    if (!isOn() || !window.HawaVRBridge) return [];
    var st = HawaVRBridge.state();
    return st && st.hands ? st.hands : [];
  }

  // تحويل 21 نقطة من الصورة لإحداثيات الكاميرا (ar = نسبة كادر الموبايل عرض/ارتفاع)
  function localFromPoints(P, cam, ar) {
    var cfg = HAND_OPTS;
    var A = ar || 4 / 3;
    function lx(i) { return P[i * 3]; }
    function ly(i) { return P[i * 3 + 1]; }
    function lz(i) { return P[i * 3 + 2]; }
    // حجم الكف بوحدات الارتفاع (بنضرب في الـ aspect عشان الـ x مش متشوّه) — متوسط 3 عظام بيتقلل التشويش
    function bone(i) { return Math.hypot((lx(i) - lx(0)) * A, ly(i) - ly(0)); }
    var palmImg = ((bone(5) + bone(9) + bone(17)) / 3) || 0.0001;
    var D = clampN(cfg.dist * cfg.palmRef / palmImg, 0.15, 3);
    var fov = (cam.fov || 60) * Math.PI / 180;
    var halfH = D * Math.tan(fov / 2) * cfg.scale;
    var halfW = halfH * (cam.aspect || 16 / 9);
    var out = [];
    for (var i = 0; i < 21; i++) {
      var x = cfg.mirror ? 1 - lx(i) : lx(i);
      var sx = (x - 0.5) * 2, sy = -(ly(i) - 0.5) * 2;
      var dz = lz(i) - lz(0);            // سالب = أقرب للكاميرا
      out.push({
        x: sx * halfW + cfg.offX,
        y: sy * halfH + cfg.offY,
        z: -D - dz * D + cfg.offZ
      });
    }
    return out;
  }

  function lerpLocal(a, b, k) {
    return a.map(function (p, i) {
      var q = b[i];
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k };
    });
  }

  function pushHandSample(side, rec) {
    var b = hbuf[side];
    // الشبكة ممكن تقلب الترتيب (عينة أقدم توصل بعد أحدث): بندخلها في مكانها عشان البحث يفضل صح
    var i = b.length;
    while (i > 0 && b[i - 1].t > rec.t) i--;
    b.splice(i, 0, rec);
    if (rec.arr > hLast[side === 'L' ? 'L' : 'R']) hLast[side === 'L' ? 'L' : 'R'] = rec.arr;
    var cutoff = b[b.length - 1].t - HAND_BUF_KEEP_S;
    while (b.length > 2 && b[0].t < cutoff) b.shift();
    if (b.length > HAND_BUF_MAX) b.splice(0, b.length - HAND_BUF_MAX);
  }

  // سحب العينات الجديدة من الجسر وتحويل توقيتها لتوقيت الكمبيوتر
  function ingestHands() {
    var B = window.HawaVRBridge;
    if (!B || !B.takeHandSamples) return;
    var list = B.takeHandSamples();
    for (var n = 0; n < list.length; n++) {
      var s = list[n];
      var tp = (s.t != null) ? s.t : s.arr;       // وقت الموبايل (أو وقت الوصول لو الموبايل قديم)
      // جلسة جديدة أو الموبايل عاد بتوقيت أقدم: نعيد المعايرة من الأول
      // (الترتيب المقلوب من الشبكة مش سبب للرجوع — بس لو توقيت الموبايل رجع ثانية كاملة يبقى الموبايل اتعاد تشغيله)
      if (s.gen !== clk.gen || clk.off === null || tp < clk.last - 1.0) {
        clk.gen = s.gen; clk.off = null; clk.spread = 0;
        hbuf.R = []; hbuf.L = []; hLast.R = -1e9; hLast.L = -1e9;
      }
      var d = s.arr - tp;                           // تأخير الشبكة + فرق الساعة
      if (clk.off === null || d < clk.off) clk.off = d;   // أقل تأخير = أدق تقدير للفرق الحقيقي
      else clk.off += (d - clk.off) * 0.002;              // تعديل بطيء لو الساعات بتبعد
      // التذبذب = التأخير فوق الأقل. بناخد الذروة مع تناقص بطيء عشان نعرف نعرض بتأخير يكفي
      var dev = Math.max(0, d - clk.off);
      clk.spread = Math.max(dev, clk.spread * HAND_SPREAD_DECAY);
      clk.last = Math.max(clk.last, tp);
      var tPC = tp + clk.off;

      var R = null, L = null;
      (s.hands || []).forEach(function (h) {
        var side = (h.s === 'L') ? 'L' : 'R';
        if (HAND_OPTS.swap) side = side === 'L' ? 'R' : 'L';
        var rec = { t: tPC, arr: s.arr, ar: s.ar || 4 / 3, P: h.p };
        if (side === 'R') R = rec; else L = rec;
      });
      pushHandSample('R', R || { t: tPC, arr: s.arr, ar: s.ar || 4 / 3, P: null });
      pushHandSample('L', L || { t: tPC, arr: s.arr, ar: s.ar || 4 / 3, P: null });
    }
  }

  // الإيد اللي تتعرض دلوقتي: interpolation بين العينتين اللي بيحاوطوا وقت العرض (الآن − التأخير)
  function sampleHand(side, cam) {
    var b = hbuf[side];
    if (!b.length) return null;
    var nowPC = nowS();
    var newest = b[b.length - 1];
    if (!newest.P || nowPC - hLast[side] > HAND_STALE_S) return null;   // اختفت أو الموبايل سكت

    var rT = nowPC - handDelay();
    var a = null, nx = null;
    for (var i = b.length - 1; i >= 0; i--) {
      if (b[i].t <= rT) { a = b[i]; nx = b[i + 1] || null; break; }
    }
    if (!a) { a = b[0]; nx = b[1] || null; }      // وقت العرض أقدم من أقدم عينة: نعرض أقدمها
    // مفيش عينة أحدث (الشبكة اتأخرت): بنكمّل الحركة بسرعة آخر عينتين لمدة قصيرة جداً (100ms كحد أقصى)
    // بدل ما الإيد تتجمد ثم تقفز لما العينة الجاية توصل
    var extrapFrom = null;
    if (!nx) {
      var ia = b.indexOf(a);
      extrapFrom = ia > 0 ? b[ia - 1] : null;
      nx = a;
    }

    var local;
    if (!a.P && !nx.P) return null;
    if (!a.P || !nx.P) {
      var only = a.P ? a : nx;
      local = localFromPoints(only.P, cam, only.ar);
    } else if (nx === a) {
      local = localFromPoints(a.P, cam, a.ar);
      if (extrapFrom && extrapFrom.P && a.t - extrapFrom.t > 1e-6) {
        var span2 = a.t - extrapFrom.t;
        var ahead = clampN(rT - a.t, 0, 0.1);
        // الامتداد: a + (a - prev) * (ahead / span)
        var kx = -ahead / span2;
        local = lerpLocal(local, localFromPoints(extrapFrom.P, cam, extrapFrom.ar), kx);
      }
    } else {
      var span = nx.t - a.t;
      var k = span > 1e-6 ? clampN((rT - a.t) / span, 0, 1) : 1;
      local = lerpLocal(localFromPoints(a.P, cam, a.ar), localFromPoints(nx.P, cam, nx.ar), k);
    }
    return { side: side, local: local };
  }

  function makeHand(side, local, cam) {
    var TH = window.THREE;
    cam.updateMatrixWorld(true);
    var joints = local.map(function (p) { return cam.localToWorld(new TH.Vector3(p.x, p.y, p.z)); });
    var palm = joints[0].distanceTo(joints[9]) || 0.0001;
    var pinchR = joints[HAND_TIP.thumb].distanceTo(joints[HAND_TIP.index]) / palm;
    var pinch = clampN((0.6 - pinchR) / 0.35, 0, 1);
    var tipsR = 0;
    [HAND_TIP.index, 12, 16, 20].forEach(function (i) { tipsR += joints[i].distanceTo(joints[0]) / palm; });
    tipsR /= 4;
    var eye = cam.getWorldPosition(new TH.Vector3());
    return {
      side: side,
      joints: joints,
      joint: function (i) { return joints[i].clone(); },
      tip: function (name) { var i = HAND_TIP[name]; return i == null ? null : joints[i].clone(); },
      wrist: function () { return joints[0].clone(); },
      pinch: pinch,
      pinching: pinch > 0.6,
      fist: tipsR < 1.6,
      ray: function () {
        var dir = joints[HAND_TIP.index].clone().sub(eye).normalize();
        return { origin: eye.clone(), dir: dir };
      },
      bones: HAND_BONES
    };
  }

  // الكاش: السكربت بينادي hand() أكتر من مرة في الفريم، فنحسب مرة كل ~4ms بس
  var handCache = { t: -1, cam: null, out: [] };
  function handsFor(cam) {
    if (!cam) cam = window.HAWA_CAMERA || null;
    if (!cam || !window.THREE || !isOn()) return [];
    var t = nowS();
    if (handCache.cam === cam && t - handCache.t < 0.004) return handCache.out;
    ingestHands();
    var out = [];
    ['R', 'L'].forEach(function (side) {
      var r = sampleHand(side, cam);
      if (r) out.push(makeHand(side, r.local, cam));
    });
    handCache = { t: t, cam: cam, out: out };
    return out;
  }

  /* ---------- API للسكربتات: Game.vr ---------- */
  window.HawaVRAPI = {
    enabled: function () { return !!vr().enabled; },
    connected: function () { return isOn(); },
    // quat نسبي بعد المعايرة + تصحيح أساس المحرك (portrait) من جهة الموبايل
    quat: function () {
      if (!isOn()) return null;
      var q = HawaVRBridge.state().quat;
      return q ? q.slice() : null;
    },
    // زوايا موحّدة للمحرك: pitch (فوق/تحت)، roll (يمين/شمال)، yaw (لف)
    // pitch > 0 = الموبايل مرفوع لفوق بعد التصحيح
    euler: function () {
      var q = this.quat();
      if (!q) return null;
      var w = q[0], x = q[1], y = q[2], z = q[3];
      var ax = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
      var ay = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))));
      var az = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
      var raw = { pitch: ax, roll: ay, yaw: az };
      var sd = vr().settings;
      function pick(name) {
        if (!name || name === 'none') return 0;
        var neg = name.charAt(0) === '-';
        return (neg ? -1 : 1) * raw[neg ? name.slice(1) : name];
      }
      return { pitch: pick(sd.gmPitch), roll: pick(sd.gmRoll), yaw: pick(sd.gmYaw) };
    },
    // ---- تتبع اليد بالكاميرا ----
    // handsTracked(): true لو فيه إيد شغالة دلوقتي
    handsTracked: function () { return handRaw().length > 0; },
    // hands(cam): كل الإيدين الظاهرين، كل إيد فيها joints / tip() / pinch / fist / ray()
    hands: function (cam) { return handsFor(cam); },
    // hand('R' | 'L', cam): إيد معينة أو null لو مش ظاهرة
    hand: function (side, cam) {
      var want = String(side || 'R').toUpperCase().charAt(0);
      var list = handsFor(cam);
      for (var i = 0; i < list.length; i++) if (list[i].side === want) return list[i];
      return null;
    },
    // handRay(side, cam): شعاع من العين على السبابة — بيرجع null لو الإيد مش ظاهرة
    handRay: function (side, cam) {
      var h = window.HawaVRAPI.hand(side, cam);
      return h ? h.ray() : null;
    },
    // handOptions({mirror, swap, dist, scale, offX, offY, offZ}): ضبط مكان الإيد قدام العين
    //   mirror: قلب الصورة (الكاميرا الأمامية = true). swap: لو اليمين طلع شمال.
    //   dist: عمق الإيد قدام العين (م). offY: نزّل (سالب) أو طلّع (موجب) الإيد بالمتر. offX: يمين/شمال بالمتر
    handOptions: function (o) {
      if (o && typeof o === 'object') {
        Object.keys(o).forEach(function (k) { if (k in HAND_OPTS) HAND_OPTS[k] = o[k]; });
      }
      return Object.assign({}, HAND_OPTS);
    },
    isDown: function (id) {
      if (!isOn()) return false;
      return !!HawaVRBridge.state().buttons[String(id)];
    },
    justPressed: function (id) {
      var k = String(id);
      if (!pressQ[k]) return false;
      pressQ[k]--;
      return true;
    },
    // جويستيك: {x,y} من -1 لـ 1 (y موجب = فوق)، صفر لو مش متصل أو مش مضغوط
    vibrate: function (p) {
      if (window.HawaVRBridge) HawaVRBridge.vibrate(p);
    },
    show: function (id) { visShown[String(id)] = true; syncVis(); },
    // تغيير خصائص زر وقت التشغيل: Game.vr.set('id', {label, image, bg, fg, x, y, w, h})
    set: function (id, props) {
      var k = String(id);
      propsMap[k] = Object.assign(propsMap[k] || {}, props || {});
      if (window.HawaVRBridge) HawaVRBridge.setProps(propsMap);
    },
    unset: function (id) {
      delete propsMap[String(id)];
      if (window.HawaVRBridge) HawaVRBridge.setProps(propsMap);
    },
    hide: function (id) { delete visShown[String(id)]; syncVis(); },
    axis: function (id) {
      if (!isOn()) return { x: 0, y: 0 };
      var a = HawaVRBridge.state().axes[String(id)];
      return a ? { x: a.x, y: a.y } : { x: 0, y: 0 };
    },
    // سلايدر: رقم من 0 لـ 1
    value: function (id) {
      if (!isOn()) return 0;
      var v = HawaVRBridge.state().values[String(id)];
      return v == null ? 0 : v;
    },
    // هوية الكونترولر: الاسم والوضع والاتصال
    identity: function () { return { name: projName(), on: isOn(), enabled: !!vr().enabled }; },
    // لاعبين أونلاين عندهم VBC (آخر 5 ثواني): [{slot, name, on}]
    remote: function () {
      var m = window.HawaVbcRemote || {}, now = Date.now();
      return Object.keys(m).map(function (k) { return { slot: +k, name: m[k].name, on: !!m[k].on, fresh: now - m[k].t < 5000 }; })
        .filter(function (x) { return x.fresh; });
    },
    items: function () { return vr().items.map(function (i) { return i.id; }); },
    inputs: function () { return vr().items.map(function (i) { return { id: i.id, type: i.type || 'button' }; }); }
  };

  /* ---------- التشغيل ---------- */
  function init() {
    if (!getS()) return;
    injectCss();
    vr();
    buildTabs();
    buildDock();
    moveRailsToHolder();
    bindEngineHooks();
    paintStatus();
    renderCount();
    window.addEventListener('hawa-vr-change', onBridgeChange);
    if (vr().enabled) startSession();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
