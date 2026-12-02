/* =====================================================================
   Hawa VBC Bridge (جانب الكمبيوتر) — LAN فقط عبر HTTP، من غير PeerJS
   - يفتح جلسة على السيرفر المحلي باسم المشروع (تظهر في قائمة الموبايل)
   - يعمل poll سريع ويستقبل: اتجاه الموبايل النسبي [w,x,y,z]، وضغطات الأزرار
   - يبعت تخطيط الأزرار (layout) للموبايل
   - يرسل حدث window باسم 'hawa-vr-change' عند أي تغيير

   الاستخدام:
     HawaVRBridge.start({ projectName: 'اسم المشروع' })
     HawaVRBridge.setLayout([{ id:'a', label:'A', x:80, y:70, w:64, h:64, shape:'circle' }])
     HawaVRBridge.state()   // { running, code, phone, quat, buttons }
     HawaVRBridge.stop()
   ===================================================================== */
(function () {
  'use strict';

  var POLL_MS = 16;          // معدل قراءة الكمبيوتر للاتجاه (أسرع = أستجابة مباشرة)
  var PHONE_TTL_MS = 4000;   // كان 1.5ث — أي تأخير شبكة كان بيفصل الموبايل بالغلط
  var ERR_RETRY_MS = 400;

  var st = {
    running: false,
    code: null,
    since: 0,               // آخر seq لضغطات اتقرت
    qSeq: 0,
    phone: false,
    phoneAt: 0,
    quat: null,
    hands: [],              // آخر نقاط اليد (للتوافق): [{s:'R'|'L', p:[63 رقم]}]
    handSeq: 0,
    hSince: 0,              // آخر عينة يد اتقرت من السيرفر
    hQ: [],                 // عينات يد مستنية تتاخد من السكربت: {t, arr, gen, hands}
    hGen: 0,                // رقم الجلسة (بيتغير مع كل start) عشان توقيت الموبايل يتعاد حسابه
    buttons: {},            // id -> down
    axes: {},               // id -> {x,y} لجويستيك
    values: {},             // id -> 0..1 لسلايدر
    lastCode: null,         // نفس الكود بعد أي انقطاع عشان الموبايل يرجع لنفس الجلسة تلقائي
    layout: [],
    layoutDirty: false,
    extra: {},              // { gyro: bool, settings: {...} } تتبعت للموبايل مع التخطيط
    visIds: [], lastVis: null, props: {},
    lastVib: null, lastVibAt: 0,
    name: '',
    pollTimer: null,
    inFlight: false,
    wanted: false,          // الصفحة عايزة الجلسة تكون شغالة (start اتنادت ولسه ما اتقفلتش)
    starting: false,
    watchdog: null
  };

  // watchdog: لو الجلسة مش شغالة وإحنا عايزينها (السيرفر اتأخر، أو الـ 404 رجع فشل)، نعيد المحاولة كل ثانية
  var WATCH_MS = 1000;
  function ensureWatchdog() {
    if (st.watchdog) return;
    st.watchdog = setInterval(function () {
      if (st.wanted && !st.running && !st.starting) {
        startNow().catch(function () {});
      }
    }, WATCH_MS);
  }

  function emit() {
    try {
      window.dispatchEvent(new CustomEvent('hawa-vr-change', { detail: state() }));
    } catch (_) {}
  }

  function state() {
    return {
      running: st.running,
      code: st.code,
      phone: st.phone,
      quat: st.quat ? st.quat.slice() : null,
      hands: st.hands.map(function (h) { return { s: h.s, p: h.p.slice() }; }),
      handSeq: st.handSeq,
      buttons: Object.assign({}, st.buttons),
      axes: Object.assign({}, st.axes),
      values: Object.assign({}, st.values)
    };
  }

  function nowS() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; }

  var API_TIMEOUT_MS = 1500;  // أي طلب أطول من كده بيتقطع (بدل ما الـ poll يفضل معلّق)

  function api(path, body, method) {
    var opts = { method: method || 'POST', headers: {}, cache: 'no-store' };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = null;
    if (ctl) {
      opts.signal = ctl.signal;
      timer = setTimeout(function () { try { ctl.abort(); } catch (_) {} }, API_TIMEOUT_MS);
    }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (j) {
        if (timer) clearTimeout(timer);
        if (!r.ok || !j || j.ok === false) {
          var e = new Error((j && j.error) || ('HTTP ' + r.status));
          e.status = r.status;
          throw e;
        }
        return j;
      });
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function applyPoll(j) {
    var changed = false;
    if (typeof j.phone === 'boolean' && j.phone !== st.phone) { st.phone = j.phone; changed = true; }
    if (j.phone) st.phoneAt = Date.now();
    if (j.qSeq !== st.qSeq) {
      st.qSeq = j.qSeq;
      st.quat = j.q || null;
      changed = true;
    }
    if (j.handSeq !== undefined && j.handSeq !== st.handSeq) {
      st.handSeq = j.handSeq;
      st.hands = Array.isArray(j.hands) ? j.hands : [];
      changed = true;
    }
    // عينات اليد: كل عينة بتتخزن مرة واحدة بالترتيب (مش آخر واحدة بس) — عشان مايضيعش فريم في الطريق
    if (typeof j.hseq === 'number' && j.hseq < st.hSince) st.hSince = 0;   // السيرفر بدأ العد من جديد
    if (Array.isArray(j.hs) && j.hs.length) {
      var arr = nowS();
      j.hs.forEach(function (h) {
        if (!h || typeof h.seq !== 'number' || h.seq <= st.hSince) return;
        st.hSince = h.seq;
        st.hQ.push({ t: typeof h.t === 'number' ? h.t : null, arr: arr, gen: st.hGen,
                     ar: typeof h.ar === 'number' ? h.ar : null,
                     hands: Array.isArray(h.hands) ? h.hands : [] });
      });
      if (st.hQ.length > 240) st.hQ.splice(0, st.hQ.length - 240);
      changed = true;
    }
    if (Array.isArray(j.btns) && j.btns.length) {
      j.btns.forEach(function (ev) {
        var k = String(ev.id);
        st.buttons[k] = !!ev.down;
        if (ev.axis) st.axes[k] = { x: +ev.axis[0] || 0, y: +ev.axis[1] || 0 };
        if (ev.value != null) st.values[k] = +ev.value || 0;
        if (ev.seq > st.since) st.since = ev.seq;
      });
      changed = true;
    }
    return changed;
  }

  function pushLayout() {
    if (!st.code) return;
    st.layoutDirty = false;
    var ex = st.extra || {};
    api('/api/vr/layout', { code: st.code, name: st.name, items: st.layout, gyro: !!ex.gyro, hand: !!ex.hand, settings: ex.settings || {} }).catch(function () {
      st.layoutDirty = true;
    });
  }

  function loop() {
    if (!st.running) return;
    if (st.inFlight) { st.pollTimer = setTimeout(loop, POLL_MS); return; }
    st.inFlight = true;
    api('/api/vr/host?code=' + encodeURIComponent(st.code) + '&since=' + st.since + '&hSince=' + st.hSince, null, 'GET')
      .then(function (j) {
        st.inFlight = false;
        if (applyPoll(j)) emit();
        if (st.layoutDirty) pushLayout();
        // الموبايل اتقطع من غير ما يبعت bye
        if (st.phone && Date.now() - st.phoneAt > PHONE_TTL_MS) {
          st.phone = false; st.quat = null; st.hands = []; st.buttons = {}; st.axes = {}; st.values = {};
          emit();
        }
        st.pollTimer = setTimeout(loop, POLL_MS);
      })
      .catch(function (e) {
        st.inFlight = false;
        if (e && e.status === 404) { // الجلسة اتقفلت على السيرفر — نعيد فتحها بنفس الكود
          st.running = false; st.phone = false; st.quat = null; st.hands = []; st.buttons = {};
          st.axes = {}; st.values = {};
          emit();
          // الـ watchdog هيعيد فتح الجلسة بنفس الكود (st.lastCode) خلال ثانية
          st.pollTimer = setTimeout(loop, WATCH_MS);
          return;
        }
        st.pollTimer = setTimeout(loop, ERR_RETRY_MS);
      });
  }

  /**
   * start({projectName})
   * يرجع Promise بكود الجلسة. الاسم ده بيظهر للموبايل في القائمة.
   */
  function start(opts) {
    opts = opts || {};
    if (opts.projectName) st.name = String(opts.projectName).slice(0, 40) || st.name;
    st.wanted = true;
    ensureWatchdog();
    return startNow();
  }

  function startNow() {
    if (st.running) return Promise.resolve(st.code);
    if (st.starting) return Promise.resolve(st.code);
    st.starting = true;
    var name = String(st.name || 'مشروع Hawa').slice(0, 40);
    st.name = name;
    return api('/api/vr/create', { name: name, code: st.lastCode || '' }).then(function (j) {
      st.starting = false;
      st.code = String(j.code).toUpperCase();
      st.lastCode = st.code;
      st.running = true;
      st.since = 0; st.qSeq = 0; st.phone = false; st.quat = null; st.hands = []; st.buttons = {};
      st.hSince = 0; st.hQ = []; st.hGen++;
      st.layoutDirty = true;
      st.lastVis = null;
      emit();
      pushLayout();
      setVisible(st.visIds);
      if (Object.keys(st.props).length) setProps(st.props);
      loop();
      return st.code;
    }, function (err) {
      st.starting = false;
      throw err;
    });
  }

  /** setLayout(items): الأزرار اللي هتظهر على الموبايل (x,y بالنسبة المئوية) */
  /* اهتزاز من الكود: pattern رقم أو قائمة بالمللي ثانية. مكرر خلال 150ms بيتجاهل */
  function vibrate(pattern) {
    if (!st.code) return;
    var p = Array.isArray(pattern) ? pattern : [pattern];
    var key = JSON.stringify(p), now = Date.now();
    if (key === st.lastVib && now - st.lastVibAt < 150) return;
    st.lastVib = key; st.lastVibAt = now;
    api('/api/vr/vibrate', { code: st.code, pattern: p }).catch(function () {});
  }
  /* تغيير اسم الجلسة اللي بيظهر على الموبايل (وضع اختبار / لعبة أوفلاين / أونلاين) */
  function setName(name) {
    st.name = String(name || '').slice(0, 40);
    if (st.running) pushLayout();
  }
  /* خصائص الأزرار اللي اتغيرت من الكود وقت التشغيل: map {id: {label,image,bg,fg,x,y,w,h}} */
  function setProps(map) {
    st.props = map && typeof map === 'object' ? map : {};
    if (!st.code) return;
    api('/api/vr/props', { code: st.code, props: st.props }).catch(function () {});
  }
  /* الأزرار المؤقتة الظاهرة: مصفوفة ids */
  function setVisible(ids) {
    st.visIds = Array.isArray(ids) ? ids.slice(0, 64) : [];
    if (!st.code) return;
    var key = JSON.stringify(st.visIds);
    if (key === st.lastVis) return;
    st.lastVis = key;
    api('/api/vr/vis', { code: st.code, ids: st.visIds }).catch(function () { st.lastVis = null; });
  }

  function setLayout(items, extra) {
    st.layout = Array.isArray(items) ? items.slice(0, 256) : [];
    st.extra = extra || st.extra || {};
    st.layoutDirty = true;
    if (st.running) pushLayout();
    emit();
  }

  function stop() {
    st.wanted = false;
    if (st.pollTimer) clearTimeout(st.pollTimer);
    st.pollTimer = null;
    var code = st.code;
    st.running = false; st.code = null; st.lastCode = null; st.phone = false; st.quat = null; st.hands = []; st.buttons = {}; st.axes = {}; st.values = {};
    st.hQ = []; st.hSince = 0;
    emit();
    if (code) api('/api/vr/close', { code: code }).catch(function () {});
  }

  // لو الصفحة اتقفلت نقفل الجلسة
  window.addEventListener('pagehide', function () {
    if (st.running && st.code && navigator.sendBeacon) {
      try {
        navigator.sendBeacon('/api/vr/close',
          new Blob([JSON.stringify({ code: st.code })], { type: 'application/json' }));
      } catch (_) {}
    }
  });

  /* takeHandSamples(): العينات الجديدة من الموبايل من آخر مرة اتسحبت — كل عينة {t, arr, gen, hands}
     t = وقت الفريم عند الموبايل، arr = وقت وصولها للكمبيوتر (نفس ساعة performance.now بالثواني) */
  function takeHandSamples() {
    var q = st.hQ;
    st.hQ = [];
    return q;
  }

  window.HawaVRBridge = {
    start: start,
    takeHandSamples: takeHandSamples,
    stop: stop,
    setLayout: setLayout,
    vibrate: vibrate,
    setVisible: setVisible,
    setProps: setProps,
    setName: setName,
    state: state
  };
})();
