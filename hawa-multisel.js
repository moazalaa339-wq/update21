/* Hawa — تحديد متعدد للملفات بـ Ctrl + كليك شمال (V236)
   الأقسام: البرمجة · الكائن البرمجي · حفظ التقدم · VBC
   كل Ctrl+كليك بيضيف أو يشيل ملف من التحديد (إطار ذهبي).
   شريط ثابت تحت فيه: إلغاء (يفضّي التحديد) · حذف (يحذف الكل بتأكيد واحد). */
(function () {
  'use strict';

  var KINDS = [
    { kind: 'script',   list: '#pList',     card: '.prog-card[data-s]',   attr: 'data-s' },
    { kind: 'sobj',     list: '#sList',     card: '.sobj-card[data-d]',   attr: 'data-d' },
    { kind: 'progress', list: '#prList',    card: '.pr-card[data-pr-id]', attr: 'data-pr-id' },
    { kind: 'vr',       list: '#vrScripts', card: '.vr-file[data-vr-id]', attr: 'data-vr-id' }
  ];
  var sel = { script: new Set(), sobj: new Set(), progress: new Set(), vr: new Set() };
  var pending = false;

  function total() {
    var n = 0;
    KINDS.forEach(function (K) { n += sel[K.kind].size; });
    return n;
  }

  // رسالة قصيرة عبر الجسر (window.tip عنصر DOM مش دالة)
  function say(t) {
    var B = window.HawaEngineBridge;
    try { if (B && typeof B.tip === 'function') B.tip(t); } catch (_) {}
  }

  // البطاقة اللي اتضغطت لو داخل قسم من الأربعة
  function hitOf(target) {
    if (!target || !target.closest) return null;
    for (var i = 0; i < KINDS.length; i++) {
      var K = KINDS[i];
      var card = target.closest(K.card);
      if (!card) continue;
      var list = document.querySelector(K.list);
      if (!list || !list.contains(card)) continue;
      var id = +card.getAttribute(K.attr);
      if (!isFinite(id)) continue;
      return { K: K, card: card, id: id };
    }
    return null;
  }

  // شيل من التحديد أي ملف مش ظاهر في القايمة دلوقتي (اتحذف / اتنقل لمجلد تاني)
  function prune() {
    KINDS.forEach(function (K) {
      var list = document.querySelector(K.list);
      if (!list) return;
      var present = new Set();
      list.querySelectorAll(K.card).forEach(function (c) { present.add(+c.getAttribute(K.attr)); });
      sel[K.kind].forEach(function (id) { if (!present.has(id)) sel[K.kind].delete(id); });
    });
  }

  // الإطار الذهبي على البطاقات المحددة
  function decorate() {
    KINDS.forEach(function (K) {
      var list = document.querySelector(K.list);
      if (!list) return;
      list.querySelectorAll(K.card).forEach(function (c) {
        c.classList.toggle('ms-sel', sel[K.kind].has(+c.getAttribute(K.attr)));
      });
    });
  }

  // الشريط الثابت
  function bar() {
    var b = document.getElementById('msBar');
    if (b) return b;
    b = document.createElement('div');
    b.id = 'msBar';
    b.setAttribute('dir', 'rtl');
    b.hidden = true;
    b.innerHTML = '<span class="ms-cnt"></span>'
      + '<button type="button" class="ms-cancel" title="يفضّي التحديد">إلغاء</button>'
      + '<button type="button" class="ms-del" title="حذف كل الملفات المحددة">حذف</button>';
    document.body.appendChild(b);
    b.querySelector('.ms-cancel').addEventListener('click', clearAll);
    b.querySelector('.ms-del').addEventListener('click', deleteSelected);
    return b;
  }
  function updateBar() {
    var n = total(), b = bar();
    b.hidden = n === 0;
    var c = b.querySelector('.ms-cnt');
    var txt = n ? ('المحدد: ' + n + ' ملف') : '';
    if (c.textContent !== txt) c.textContent = txt;
  }

  function refresh() { prune(); decorate(); updateBar(); }

  // بنجمّع التحديثات في فريم واحد (الإعادة الرسم بتيجي كذا مرة في اللحظة)
  function schedule() {
    if (pending) return;
    pending = true;
    var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    raf(function () { pending = false; refresh(); });
  }

  function clearAll() {
    KINDS.forEach(function (K) { sel[K.kind].clear(); });
    refresh();
  }

  async function deleteSelected() {
    var n = total();
    if (!n) return;
    // V243: التأكيد لازم ييجي من HawaUI (الجسر). window.confirm الأصلي متعطّل في المحرك
    // ويرجّع false دايماً، فكان الحذف المتعدد بيتلغي بصمت.
    var B = window.HawaEngineBridge;
    if (!B || typeof B.confirm !== 'function') { say('⚠ الحذف المتعدد مش متاح'); return; }
    var ok = false;
    try { ok = await B.confirm('حذف ' + n + ' ملف نهائياً؟'); } catch (_) { ok = false; }
    if (!ok) return;
    var ops = window.HawaFileOps;
    if (!ops) { say('⚠ الحذف المتعدد مش متاح'); return; }
    KINDS.forEach(function (K) {
      var ids = Array.from(sel[K.kind]);
      if (ids.length) ops.removeMany(K.kind, ids);
    });
    clearAll();
    say('🗑 اتحذف ' + n + ' ملف');
  }

  // Ctrl/Cmd + كليك = تحديد. كليك عادي = يفضّي التحديد ويكمّل فعله العادي
  document.addEventListener('click', function (e) {
    var hit = hitOf(e.target);
    if (!hit) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      var set = sel[hit.K.kind];
      if (set.has(hit.id)) set.delete(hit.id); else set.add(hit.id);
      refresh();
      return;
    }
    if (total()) clearAll();
  }, true);

  // Esc يفضّي التحديد (من غير ما يقطع باقي اختصارات المحرر)
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !total()) return;
    var t = e.target;
    if (t && t.matches && t.matches('input,textarea,select,[contenteditable="true"]')) return;
    clearAll();
  }, false);

  // أي إعادة رسم للقوايم بتتابع: الإطار يفضل على البطاقات المحددة
  var mo = new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) {
      var t = muts[i].target;
      if (t && t.nodeType === 1 && t.closest && t.closest('#msBar')) continue;
      return schedule();
    }
  });
  mo.observe(document.body, { childList: true, subtree: true });

  function init() { bar(); refresh(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.HawaMultiSel = {
    count: total,
    clear: clearAll,
    selected: function (kind) { return Array.from(sel[kind] || []); }
  };
})();
