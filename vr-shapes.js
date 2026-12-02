/* =====================================================================
   Hawa VBC — أشكال الأزرار (مشترك بين شاشة البناء والموبايل)
   - presets: circle, rect, round, pill, triangle, diamond, hexagon,
     octagon, star, heart
   - أي شكل تاني: points=x,y;x,y;... (نسب مئوية 0..100 من الحجم)
   ===================================================================== */
(function () {
  'use strict';
  if (window.HawaVRShapes) return;

  function ring(n, r0, r1, rot) {
    var out = [];
    var k = r1 == null ? 1 : 2;
    for (var i = 0; i < n * k; i++) {
      var a = -Math.PI / 2 + rot + (Math.PI * 2 * i) / (n * k);
      var r = (k === 2 && i % 2 === 1) ? r1 : r0;
      out.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
    }
    return out;
  }
  function heart() {
    var out = [];
    for (var i = 0; i < 40; i++) {
      var t = (Math.PI * 2 * i) / 40;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      out.push([50 + x * 2.6, 50 - y * 2.6]);
    }
    return out;
  }
  var POLY = {
    triangle: [[50, 0], [100, 100], [0, 100]],
    diamond: [[50, 0], [100, 50], [50, 100], [0, 50]],
    hexagon: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
    octagon: [[29, 0], [71, 0], [100, 29], [100, 71], [71, 100], [29, 100], [0, 71], [0, 29]]
  };

  // يرجع نقاط مئوية للشكل، أو null لو الشكل دائري/مستطيل بيتعامل بـ border-radius
  function points(shape, custom) {
    if (custom) {
      var pts = parsePoints(custom);
      if (pts.length >= 3) return pts;
    }
    if (POLY[shape]) return POLY[shape];
    if (shape === 'star') return ring(5, 50, 22, 0);
    if (shape === 'heart') return heart();
    return null;
  }

  function parsePoints(s) {
    var out = [];
    String(s || '').split(';').forEach(function (pair) {
      var xy = pair.split(',');
      if (xy.length !== 2) return;
      var x = parseFloat(xy[0]), y = parseFloat(xy[1]);
      if (isFinite(x) && isFinite(y)) out.push([Math.max(0, Math.min(100, x)), Math.max(0, Math.min(100, y))]);
    });
    return out.slice(0, 64);
  }

  // clip-path جاهز للتطبيق على العنصر (أو '' لو مش محتاج)
  function clipPath(shape, custom) {
    var pts = points(shape, custom);
    if (!pts) return '';
    return 'polygon(' + pts.map(function (p) { return p[0].toFixed(2) + '% ' + p[1].toFixed(2) + '%'; }).join(',') + ')';
  }

  // border-radius للأشكال اللي شكلها بيتعمل بالحواف
  function radius(shape) {
    if (shape === 'circle') return '50%';
    if (shape === 'round') return '22%';
    if (shape === 'pill') return '999px';
    return '';
  }

  // تنظيف اسم الشكل (أحرف إنجليزية/أرقام، لحد 24)
  function cleanShape(s) {
    s = String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
    return s || 'rect';
  }
  function cleanPoints(s) {
    s = String(s || '').replace(/[^0-9.,;\-]/g, '').slice(0, 400);
    return s;
  }

  window.HawaVRShapes = {
    PRESETS: ['rect', 'round', 'pill', 'circle', 'triangle', 'diamond', 'hexagon', 'octagon', 'star', 'heart'],
    points: points,
    clipPath: clipPath,
    radius: radius,
    cleanShape: cleanShape,
    cleanPoints: cleanPoints,
    parsePoints: parsePoints
  };
})();
