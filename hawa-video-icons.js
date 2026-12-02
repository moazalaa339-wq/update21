/* =====================================================================
   Hawa Editor — مكتبة الأيقونات
   أيقونات خطية موحدة (SVG) بدل الإيموجي والرموز داخل قسم المحرر فقط.
   - بتشتغل تلقائياً على أي عنصر جديد بيتكتب في القسم (MutationObserver).
   - مفيش تغيير في الهيكل أو الكلاسات أو الـ ids اللي السكربت الأساسي بيعتمد عليها.
   ===================================================================== */
(function () {
  'use strict';

  /* كل أيقونة: مسارات على شبكة 24×24، خط 1.7، أطراف مدورة */
  const P = {
    film: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
    clap: '<path d="M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9Z"/><path d="m4 9 1.6-4.3 14.1 3.5L20 9M8.2 4.7 10.8 9M13.4 5.9 16 9"/>',
    gamepad: '<path d="M6 8h12a4 4 0 0 1 4 4v1.5a3.5 3.5 0 0 1-6.2 2.2L14.6 14H9.4l-1.2 1.7A3.5 3.5 0 0 1 2 13.5V12a4 4 0 0 1 4-4Z"/><path d="M7 11v3M5.5 12.5h3M16 11.6h.01M18 13.4h.01"/>',
    cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
    puzzle: '<path d="M10 4.5a2 2 0 1 1 4 0V6h3.5A1.5 1.5 0 0 1 19 7.5V11h-1.5a2 2 0 1 0 0 4H19v3.5a1.5 1.5 0 0 1-1.5 1.5H14v-1.5a2 2 0 1 0-4 0V20H6.5A1.5 1.5 0 0 1 5 18.5V15h1.5a2 2 0 1 0 0-4H5V7.5A1.5 1.5 0 0 1 6.5 6H10V4.5Z"/>',
    sparkles: '<path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.3l-1.9-5.5L4.5 11 10.1 9 12 3.5Z"/><path d="M19 3v3M17.5 4.5h3M5 17v3M3.5 18.5h3"/>',
    keyframes: '<path d="M12 3.5 20.5 12 12 20.5 3.5 12 12 3.5Z"/><path d="M12 8.5 15.5 12 12 15.5 8.5 12 12 8.5Z"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10Z"/>',
    folderOpen: '<path d="M3 17.5v-10A2.5 2.5 0 0 1 5.5 5H9l2 2.5h6.5A2.5 2.5 0 0 1 20 10v1.5"/><path d="M3.5 19.5 6 12.5h14.8a1 1 0 0 1 .95 1.3l-1.9 5a2 2 0 0 1-1.9 1.2H5.5a2 2 0 0 1-2-1.5Z"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.4"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5S9.6 5.9 12 3.5Z"/>',
    camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.2-1.7a1 1 0 0 1 .8-.4h4.4a1 1 0 0 1 .8.4L16.2 6h1.3A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z"/><circle cx="12" cy="12.5" r="3.3"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="m16 10.5 5-3v9l-5-3"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
    reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 4.5v4h4"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 0 1-13 5.1"/><path d="M4.5 12a7.5 7.5 0 0 1 13-5.1"/><path d="M18.5 3.5v4h-4M5.5 20.5v-4h4"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    checkSquare: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m8 12.2 2.8 2.8L16.2 9.5"/>',
    frustum: '<path d="M3.5 8.5 20.5 4v16L3.5 15.5v-7Z"/><path d="M3.5 8.5v7"/>',
    trash: '<path d="M4 7h16M9.5 7V4.8A1.3 1.3 0 0 1 10.8 3.5h2.4a1.3 1.3 0 0 1 1.3 1.3V7M6.5 7l.8 12a1.7 1.7 0 0 0 1.7 1.6h6a1.7 1.7 0 0 0 1.7-1.6l.8-12M10 11v6M14 11v6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    play: '<path d="M8 5.5v13a.8.8 0 0 0 1.2.7l10-6.5a.8.8 0 0 0 0-1.4l-10-6.5A.8.8 0 0 0 8 5.5Z" fill="currentColor"/>',
    pause: '<rect x="6.5" y="5" width="3.8" height="14" rx="1.2" fill="currentColor"/><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.4" fill="currentColor"/>',
    rec: '<circle cx="12" cy="12" r="6.2" fill="currentColor"/>',
    skipBack: '<path d="M6.5 5.5v13" /><path d="M19 6.2v11.6a.7.7 0 0 1-1.1.6l-8.2-5.8a.7.7 0 0 1 0-1.2l8.2-5.8a.7.7 0 0 1 1.1.6Z" fill="currentColor"/>',
    repeat: '<path d="M4 11.5V10a3 3 0 0 1 3-3h12.5M16.5 3.8 19.7 7l-3.2 3.2"/><path d="M20 12.5V14a3 3 0 0 1-3 3H4.5M7.5 20.2 4.3 17l3.2-3.2"/>',
    volume: '<path d="M4 9.5v5h3.5l4.5 3.8V5.7L7.5 9.5H4Z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
    volumeOff: '<path d="M4 9.5v5h3.5l4.5 3.8V5.7L7.5 9.5H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
    zap: '<path d="M13 3 5 13.5h6L10.5 21 19 10h-6.2L13 3Z"/>',
    arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    chevR: '<path d="m9 6 6 6-6 6"/>',
    chevL: '<path d="m15 6-6 6 6 6"/>',
    chevD: '<path d="m6 9 6 6 6-6"/>',
    move: '<path d="M12 3v18M3 12h18M8.5 6.5 12 3l3.5 3.5M8.5 17.5 12 21l3.5-3.5M6.5 8.5 3 12l3.5 3.5M17.5 8.5 21 12l-3.5 3.5"/>',
    rotate: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.5 4v4.8h-4.8"/>',
    scale: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3"/><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
    edit: '<path d="M4 20h4L19.2 8.8a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m14.5 7.5 3 3"/>',
    file: '<path d="M7 3.5h6.5L19 9v10a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 19V5A1.5 1.5 0 0 1 7.500 3.500Z"/><path d="M13.5 3.5V9H19"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
    export: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 13v4.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V13"/>',
    home: '<path d="M4 11 12 4l8 7v8a1.5 1.5 0 0 1-1.5 1.5H15v-5.5H9V20.5H5.5A1.5 1.5 0 0 1 4 19v-8Z"/>',
    layers: '<path d="m12 3.5 9 4.8-9 4.8-9-4.8 9-4.8Z"/><path d="m3 12.5 9 4.8 9-4.8M3 16.7l9 4.8 9-4.8"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.7"/><path d="m4 17 5-4.5 3.5 3L15 13.5 20 18"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    text: '<path d="M5 6.5V5h14v1.5M12 5v14M9 19h6"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    flag: '<path d="M5.5 21V4M5.5 5h11l-2 3.5 2 3.5h-11"/>',
    user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    dots: '<circle cx="5.5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor"/>',
    wand: '<path d="m5 19 9.5-9.5M14.5 9.5l2-2a1.6 1.6 0 0 1 2.3 2.3l-2 2M14.5 9.5l2.3 2.3"/><path d="M6 5v2.5M4.8 6.2h2.4M19 15v2.5M17.8 16.2h2.4"/>',
    activity: '<path d="M3 12h4l2.5-7 4 14L16 12h5"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.5 1.2 3.9 3.9 0 0 1-.5 7.8H7Z"/>',
  };

  /* رمز → اسم أيقونة */
  const MAP = {
    '🎬': 'film', '🎞': 'keyframes', '🎮': 'gamepad', '🧩': 'cube', '🧱': 'cube', '✨': 'sparkles',
    '📁': 'folder', '🗂': 'folderOpen', '📂': 'folderOpen', '📍': 'pin', '🌍': 'globe', '🌐': 'globe',
    '📷': 'camera', '📸': 'camera', '🎥': 'video', '👁': 'eye', '🎯': 'target', '↺': 'reset', '↻': 'refresh',
    '🔒': 'lock', '☑': 'checkSquare', '🔲': 'frustum', '🗑': 'trash', '➕': 'plus', '＋': 'plus', '＋ ': 'plus',
    '✖': 'x', '✕': 'x', '✗': 'x', '✔': 'check', '✓': 'check',
    '▶': 'play', '⏸': 'pause', '■': 'stop', '●': 'rec', '⏮': 'skipBack', '🔁': 'repeat',
    '🔊': 'volume', '🔇': 'volumeOff', '⚡': 'zap', '⬆': 'arrowUp', '⬇': 'arrowDown',
    '⟵': 'arrowRight', '←': 'arrowRight', '→': 'arrowLeft', '▸': 'chevR', '▾': 'chevD', '›': 'chevR', '‹': 'chevL',
    '✥': 'move', '⟳': 'rotate', '⤢': 'scale', '⧉': 'copy', '✎': 'edit', '📄': 'file', '🏠': 'home',
    '☀': 'sun', '🌤': 'sun', '☁': 'cloud', '🖼': 'image', '🎵': 'music', '🔗': 'link', '🚩': 'flag', '👤': 'user',
    '🪄': 'wand', '🤖': 'wand', '⭐': 'sparkles', '🎆': 'sparkles', '🧹': 'trash', '📋': 'copy', '💡': 'sun', '📦': 'cube', '🔤': 'text', '🔳': 'grid', '➖': 'minus', '＝': 'sliders',
  };

  /* الرموز اللي مش بنلمسها (حالات متغيرة بيتحقق منها السكربت كل فريم) */
  const SKIP_SEL = '.hv-pw-badge, .hv-time, #hvTime, #hvPwTime, input, textarea, select, option, script, style, canvas, .hv-code, [data-noicon]';
  /* نطاق عمل المكتبة: عناصر القسم فقط */
  const SCOPE_SEL = '#videoP, #hvStage, #hvTL, .hv-pw, #hvDockArrow, #hvTopBar, #hvDockGrip, :not(body)[class*="hv-"], [id^="hv"]';

  const keys = Object.keys(MAP).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const RE = new RegExp('(' + keys.join('|') + ')\\uFE0F?', 'g');

  function svg(name) {
    const body = P[name]; if (!body) return null;
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.7');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    s.innerHTML = body;
    return s;
  }
  function chip(name) {
    const sp = document.createElement('span');
    sp.className = 'hvi hvi-' + name; sp.setAttribute('data-hvi', name);
    const s = svg(name); if (s) sp.appendChild(s);
    return sp;
  }

  let busy = false;
  function enhanceText(node) {
    const txt = node.nodeValue; if (!txt) return;
    RE.lastIndex = 0; if (!RE.test(txt)) return;
    const el = node.parentElement;
    if (!el || el.closest(SKIP_SEL)) return;
    if (!el.closest(SCOPE_SEL)) return;
    RE.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    while ((m = RE.exec(txt))) {
      if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
      const nm = MAP[m[1]];
      frag.appendChild(nm && P[nm] ? chip(nm) : document.createTextNode(m[0]));
      last = m.index + m[0].length;
    }
    if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }

  /* التلميحات: أول جزء قصير بس */
  function shortTitle(el) {
    const t = el.getAttribute && el.getAttribute('title');
    if (!t || el.dataset.hvt) return;
    el.dataset.hvt = '1';
    if (t.length <= 22) return;
    let s = t.split(/\s[—·|]\s|[:：]\s|\s\(/)[0].trim();
    if (s.length > 28) s = s.slice(0, 26).trim() + '…';
    if (s) el.setAttribute('title', s);
  }

  function enhance(root) {
    if (!root || root.nodeType !== 1 && root.nodeType !== 3) return;
    if (root.nodeType === 3) { enhanceText(root); return; }
    if (root.closest && root.closest(SKIP_SEL) && root.nodeType === 1 && root !== document.body) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = []; let n;
    while ((n = w.nextNode())) list.push(n);
    list.forEach(enhanceText);
    if (root.matches && root.matches('[title]')) shortTitle(root);
    root.querySelectorAll && root.querySelectorAll('[title]').forEach(e => { if (e.closest(SCOPE_SEL)) shortTitle(e); });
  }

  const q = new Set(); let raf = 0;
  function flush() {
    raf = 0; busy = true;
    try { q.forEach(n => { if (n.isConnected) enhance(n); }); } finally { q.clear(); busy = false; }
  }
  function schedule(n) { q.add(n); if (!raf) raf = requestAnimationFrame(flush); }

  const mo = new MutationObserver(list => {
    if (busy) return;
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(n => { if (n.nodeType === 1 || n.nodeType === 3) schedule(n.nodeType === 3 ? (n.parentElement || n) : n); });
      else if (m.type === 'characterData' && m.target.parentElement) schedule(m.target.parentElement);
    }
  });

  function start() {
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    document.querySelectorAll(SCOPE_SEL).forEach(n => schedule(n));
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.HawaIcons = { svg, chip, names: Object.keys(P), enhance };
})();
