/* Hawa Engine — إعادة ربط ملفات assets/ من ZIP اللعبة (للألعاب القديمة اللي اتحولت قبل v275)
 * الألعاب الجديدة الميديا جواها أصلاً في game.json، فالدالة بتسيبها زي ما هي.
 */
(function (global) {
  'use strict';
  var MIME = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', gltf: 'model/gltf+json',
    json: 'application/json', txt: 'text/plain'
  };
  function mimeOf(p, fallback) {
    var m = /\.([a-z0-9]+)$/i.exec(p || '');
    return (m && MIME[m[1].toLowerCase()]) || fallback || 'application/octet-stream';
  }
  function findEntry(z, ref) {
    if (z.file(ref)) return z.file(ref);
    var hit = Object.keys(z.files).filter(function (n) {
      return !z.files[n].dir && (n === ref || n.slice(-ref.length - 1) === '/' + ref);
    })[0];
    return hit ? z.file(hit) : null;
  }
  async function urlOf(z, ref, mime) {
    var f = findEntry(z, ref);
    if (!f) return null;
    var b64 = await f.async('base64');
    return 'data:' + (mime && mime !== 'application/octet-stream' ? mime : mimeOf(ref)) + ';base64,' + b64;
  }
  function isAssetRef(v) { return typeof v === 'string' && /^assets\//.test(v); }

  // يعدّل data في مكانه ويرجّع إحصائيات
  async function inlineZipAssets(data, z) {
    var stats = { media: 0, params: 0, missing: 0 };
    if (!data || !z) return stats;
    if (data.media && typeof data.media === 'object') {
      for (var id of Object.keys(data.media)) {
        var m = data.media[id];
        if (!m || (m.data && String(m.data).indexOf('data:') === 0)) continue;
        if (!m.file) continue;
        var u = await urlOf(z, m.file, m.mime);
        if (u) { m.data = u; stats.media++; } else stats.missing++;
      }
    }
    if (Array.isArray(data.objs)) {
      for (var o of data.objs) {
        if (!o || !o.p) continue;
        for (var k of Object.keys(o.p)) {
          var v = o.p[k];
          if (!isAssetRef(v)) continue;
          var u2 = await urlOf(z, v, null);
          if (u2) { o.p[k] = u2; stats.params++; } else stats.missing++;
        }
      }
    }
    return stats;
  }
  global.HawaGameZip = { inlineZipAssets: inlineZipAssets };
})(window);
