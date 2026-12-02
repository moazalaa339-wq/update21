/* Hawa Engine — طبقة الموبايل (أندرويد)
   بتتحقن أول <head> في كل صفحة أثناء البناء. بتعمل:
   1) تضبط هوامش الأمان (النوتش/الستاتس بار/الأزرار) من النظام الأصلي
   2) تحدد نوع الصفحة (قائمة / شريط+محتوى / ملء الشاشة) قبل أول رسم
   3) تتحكم في وضع ملء الشاشة (إخفاء أشرطة النظام) في اللعب
   4) انتقال خروج بسيط لو الـ WebView قديم ومفيهوش View Transitions */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('hawa-app');

  /* ---------- مشهد الانتقال لازم يشتغل ---------- */
  try {
    var _mm = window.matchMedia && window.matchMedia.bind(window);
    if (_mm) window.matchMedia = function (q) {
      var r = _mm(q);
      if (typeof q === 'string' && /prefers-reduced-motion/i.test(q)) {
        return { matches: false, media: q, onchange: null,
          addListener: function () {}, removeListener: function () {},
          addEventListener: function () {}, removeEventListener: function () {}, dispatchEvent: function () { return false; } };
      }
      return r;
    };
  } catch (_) {}
  /* لو الصفحة دي وصول من HawaFX: نلغي انتقال الـ WebView عشان ما يحصلش وميض فوق المشهد */
  try {
    if (sessionStorage.getItem('hawa_fx_arrive')) root.classList.add('hawa-fx-arrive');
  } catch (_) {}

  /* ---------- نوع الصفحة ---------- */
  var file = (location.pathname.split('/').pop() || 'index.html').toLowerCase().replace(/\.html?$/, '');
  var SPLIT = { 'my-games': 1, 'store': 1, 'play-mode': 1, 'projects': 1 };
  var FULL = { 'game': 1, 'play': 1 };
  var MENU = { 'mode-select': 1 };
  if (SPLIT[file]) root.classList.add('hawa-split');
  if (FULL[file]) root.classList.add('hawa-fullscreen');
  if (MENU[file]) root.classList.add('hawa-menu');
  root.setAttribute('data-hawa-page', file);

  /* ---------- هوامش الأمان من النظام ---------- */
  var N = window.HawaNative;
  function applyInsets() {
    if (!N || typeof N.getInsets !== 'function') return;
    try {
      var i = JSON.parse(N.getInsets());
      var s = root.style;
      s.setProperty('--hawa-sat', (+i.top || 0) + 'px');
      s.setProperty('--hawa-sab', (+i.bottom || 0) + 'px');
      s.setProperty('--hawa-sal', (+i.left || 0) + 'px');
      s.setProperty('--hawa-sar', (+i.right || 0) + 'px');
    } catch (_) {}
  }
  window.__hawaInsets = applyInsets;   /* MainActivity بينده عليها لما الهوامش تتغير (دوران/كيبورد) */
  applyInsets();

  /* ---------- ملء الشاشة في اللعب فقط ---------- */
  function setImmersive(on) {
    try { if (N && typeof N.setImmersive === 'function') N.setImmersive(!!on); } catch (_) {}
  }
  function wantImmersive() {
    if (FULL[file]) return true;
    if (file === 'build') return window.innerWidth > window.innerHeight;   /* البناء أفقي = ملء الشاشة */
    return false;
  }
  function syncImmersive() { setImmersive(wantImmersive()); applyInsets(); }
  syncImmersive();
  window.addEventListener('resize', function () { setTimeout(syncImmersive, 60); });
  window.addEventListener('orientationchange', function () { setTimeout(syncImmersive, 200); });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) syncImmersive();
  });
  window.hawaSetImmersive = setImmersive;   /* تقدر تناديها من أي سكريبت (مثلاً أثناء تشغيل لعبة جوه build.html) */

  /* ---------- انتقال خروج للـ WebView القديم ---------- */
  var hasVT = false;
  try { hasVT = !!(window.CSS && CSS.supports && CSS.supports('view-transition-name', 'none')); } catch (_) {}
  if (!hasVT) {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || e.defaultPrevented || a.target === '_blank' || a.hasAttribute('download')) return;
      var h = a.getAttribute('href') || '';
      if (!h || h.charAt(0) === '#' || /^(javascript|mailto|tel|blob|data):/i.test(h)) return;
      e.preventDefault();
      root.classList.add('hawa-leaving');
      setTimeout(function () { location.href = a.href; }, 150);
    }, true);
    window.addEventListener('pageshow', function () { root.classList.remove('hawa-leaving'); });
  }

  /* ---------- منع الزوم والقوائم المزعجة على اللمس ---------- */
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', function (e) {
    var t = e.target;
    if (t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) return;
    e.preventDefault();
  });
})();
