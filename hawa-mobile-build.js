/* Hawa Engine — شاشة البناء على الموبايل: سلوك الواجهة الجديدة
   (مكان شريط التحديد، طي شريط الأدوات، وضع التركيز، سحب اللوحات السفلية، ارتفاع الشاشة الحقيقي)
   بيشتغل بعد engine.js ومابيغيّرش أي منطق للمحرك — بس بيضيف كلاسات ومتغيرات CSS وأزرار صغيرة. */
(function () {
  'use strict';
  var body = document.body, doc = document;
  var KEY = { pos: 'hawa_mb_gzpos', rail: 'hawa_mb_rail_off', sheet: 'hawa_mb_sheet_h' };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  function $(s, r) { return (r || doc).querySelector(s); }

  /* ---------- ارتفاع الشاشة الحقيقي (شريط المتصفح / الكيبورد) ---------- */
  function syncVh() {
    var h = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    if (h > 100) body.style.setProperty('--mb-vh', Math.round(h) + 'px');
  }
  syncVh();
  window.addEventListener('resize', syncVh);
  window.addEventListener('orientationchange', function () { setTimeout(syncVh, 250); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', syncVh);

  /* ---------- مكان شريط التحديد: تحت / فوق / جنب ---------- */
  var POS = ['bottom', 'top', 'side'], POS_ICO = { bottom: '⬇', top: '⬆', side: '➡' };
  var POS_TXT = { bottom: 'الشريط تحت', top: 'الشريط فوق', side: 'الشريط على الجنب' };
  function setPos(p) {
    if (POS.indexOf(p) < 0) p = 'bottom';
    body.setAttribute('data-gzpos', p);
    lsSet(KEY.pos, p);
    var b = $('#mbGzPos');
    if (b) { b.textContent = POS_ICO[p]; b.title = POS_TXT[p] + ' — اضغط لتغيير المكان'; }
  }
  function mountGzPos() {
    var gz = $('#gz');
    if (!gz || $('#mbGzPos')) return;
    var b = doc.createElement('button');
    b.type = 'button'; b.id = 'mbGzPos'; b.className = 'mb-pos';
    b.setAttribute('aria-label', 'تغيير مكان شريط التحديد');
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var cur = body.getAttribute('data-gzpos') || 'bottom';
      setPos(POS[(POS.indexOf(cur) + 1) % POS.length]);
    });
    gz.insertBefore(b, gz.firstChild);
    setPos(body.getAttribute('data-gzpos') || lsGet(KEY.pos) || 'bottom');
  }

  /* ---------- طي شريط الأدوات ---------- */
  function setRailOff(off) {
    body.classList.toggle('mb-rail-off', !!off);
    lsSet(KEY.rail, off ? '1' : '0');
    var t = $('#mbRailToggle');
    if (t) t.setAttribute('aria-label', off ? 'إظهار الأدوات' : 'إخفاء الأدوات');
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
  }
  function mountRailToggle() {
    if ($('#mbRailToggle')) return;
    var t = doc.createElement('button');
    t.type = 'button'; t.id = 'mbRailToggle'; t.innerHTML = '<b></b>';
    t.addEventListener('click', function (e) { e.preventDefault(); setRailOff(!body.classList.contains('mb-rail-off')); });
    body.appendChild(t);
    setRailOff(lsGet(KEY.rail) === '1');
  }

  /* ---------- وضع التركيز ---------- */
  function setFocus(on) {
    body.classList.toggle('mb-focus', !!on);
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
  }
  function mountFocus() {
    var grid = $('#mMore .mm-grid');
    if (grid && !$('#mbFocusBtn')) {
      var f = doc.createElement('button');
      f.type = 'button'; f.id = 'mbFocusBtn';
      f.innerHTML = '<span>👁</span>وضع التركيز';
      f.addEventListener('click', function (e) {
        e.preventDefault();
        var ov = $('#mOverlay'); legitAt = Date.now(); if (ov) ov.click();
        setTimeout(function () { setFocus(true); }, 60);
      });
      grid.insertBefore(f, grid.firstChild);
    }
    if (!$('#mbFocusExit')) {
      var x = doc.createElement('button');
      x.type = 'button'; x.id = 'mbFocusExit'; x.setAttribute('aria-label', 'إظهار الأدوات'); x.textContent = '◧';
      x.addEventListener('click', function (e) { e.preventDefault(); setFocus(false); });
      body.appendChild(x);
    }
  }

  /* ---------- سحب اللوحات السفلية لتغيير ارتفاعها ---------- */
  function mountGrab(sheet) {
    if (!sheet || $('.mb-grab', sheet)) return;
    var g = doc.createElement('div');
    g.className = 'mb-grab'; g.setAttribute('role', 'separator'); g.setAttribute('aria-label', 'اسحب لتغيير الارتفاع');
    sheet.insertBefore(g, sheet.firstChild);
    var sy = 0, sh = 0, drag = false, moved = false;
    function maxH() { return Math.max(200, (window.visualViewport ? window.visualViewport.height : window.innerHeight) - 60); }
    g.addEventListener('pointerdown', function (e) {
      drag = true; moved = false; sy = e.clientY; sh = sheet.getBoundingClientRect().height;
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
      sheet.style.transition = 'none';
      e.preventDefault();
    });
    g.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dy = sy - e.clientY;
      if (Math.abs(dy) > 3) moved = true;
      var h = Math.min(maxH(), Math.max(120, sh + dy));
      body.style.setProperty('--mb-sheet-h', Math.round(h) + 'px');
    });
    function end(e) {
      if (!drag) return;
      drag = false; sheet.style.transition = '';
      try { g.releasePointerCapture(e.pointerId); } catch (_) {}
      var h = sheet.getBoundingClientRect().height;
      if (moved && h < 150) {                       // سحب لتحت لآخر حاجة = قفل اللوحة
        body.style.removeProperty('--mb-sheet-h');
        var ov = $('#mOverlay'); if (ov) ov.click();
        return;
      }
      if (moved) lsSet(KEY.sheet, String(Math.round(h)));
    }
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('dblclick', function () { body.style.removeProperty('--mb-sheet-h'); lsSet(KEY.sheet, ''); });
  }

  /* ---------- أي نافذة مفتوحة؟ (حوارات / محرر / ملفاتي / تخزين ...) ---------- */
  var WIN_SEL = ['#hawaDialog', '#ed', '#storageModal', '#myFilesModal', '#spawnsModal', '#testChoice', '#testProgressGate',
                 '#paramPanel', '#convOv', '#padGate', '.hawa-modal'];
  function shown(el) {
    if (!el) return false;
    if (el.id === 'hawaDialog') return el.classList.contains('on') || (!el.hidden && getComputedStyle(el).display !== 'none');
    if (el.hidden) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return el.offsetWidth > 0 || el.offsetHeight > 0 || cs.position === 'fixed';
  }
  function anyWinNow() {
    for (var i = 0; i < WIN_SEL.length; i++) {
      var list = doc.querySelectorAll(WIN_SEL[i]);
      for (var j = 0; j < list.length; j++) if (shown(list[j])) return true;
    }
    return false;
  }
  var winAt = 0, legitAt = 0, pdWin = false, rafWin = 0;
  function syncWin() {
    rafWin = 0;
    var on = anyWinNow();
    if (on) winAt = Date.now();
    body.classList.toggle('mb-win-open', on);
  }
  function schedWin() { if (!rafWin) rafWin = requestAnimationFrame(syncWin); }
  new MutationObserver(function (ml) {
    for (var i = 0; i < ml.length; i++) {
      var tg = ml[i].target;
      if (tg && tg.closest && tg.closest('#mTouch,#cv,#gz,#tip,#mPlaceConfirm,#dock,#side,#hier,#ins,#grid,#pList,#sList')) continue;
      schedWin(); return;
    }
  }).observe(body, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class', 'style'] });
  new MutationObserver(schedWin).observe(body, { childList: true });

  /* حارس «اللمسة الشبح»: لما حوار يتقفل على ضغطة، الـ click بيقع على اللي تحته (الغطاء الشفاف) فيقفل القسم.
     بنبلع أي click بدأ ضغطه جوه نافذة وخلص بعد ما النافذة اتقفلت. */
  doc.addEventListener('pointerdown', function (e) {
    pdWin = anyWinNow();
    var tg = e.target;
    if (tg && tg.closest && tg.closest('[data-m-close],#mOverlay,#mMore,.mb-grab')) legitAt = Date.now();
  }, true);
  doc.addEventListener('click', function (e) {
    if (pdWin && !anyWinNow() && !(Date.now() - legitAt < 1000)) {
      pdWin = false; e.stopPropagation(); e.preventDefault(); return;
    }
    var tg = e.target;
    if (tg && tg.id === 'mOverlay' && !(Date.now() - legitAt < 1000)) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  /* شبكة أمان: لو قسم اتقفل لوحده وقت/بعد نافذة من غير ما حد يضغط قفل → نرجّعه */
  var prevSheet = '';
  function sheetOf() { return body.classList.contains('sheet-dock') ? 'sheet-dock' : (body.classList.contains('sheet-side') ? 'sheet-side' : ''); }
  prevSheet = sheetOf();
  new MutationObserver(function () {
    var cur = sheetOf();
    if (prevSheet && !cur && Date.now() - legitAt > 1000 && (anyWinNow() || Date.now() - winAt < 900)) {
      body.classList.add(prevSheet);
      return;
    }
    prevSheet = cur;
  }).observe(body, { attributes: true, attributeFilter: ['class'] });

  /* ---------- تشغيل ---------- */
  var booted = false;
  function boot() {
    if (booted || !body.classList.contains('is-mobile')) return;
    booted = true;
    var saved = parseInt(lsGet(KEY.sheet) || '', 10);
    if (saved >= 150) body.style.setProperty('--mb-sheet-h', saved + 'px');
    mountGzPos(); mountRailToggle(); mountFocus();
    mountGrab($('#dock')); mountGrab($('#side'));
  }
  boot();
  // الكلاس is-mobile بيتحط من المحرك بعد ما الصفحة تجهز؛ نراقبه
  new MutationObserver(function () { boot(); }).observe(body, { attributes: true, attributeFilter: ['class'] });
  doc.addEventListener('DOMContentLoaded', boot);
  setTimeout(boot, 400); setTimeout(boot, 1500);
})();
