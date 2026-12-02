/**
 * Hawa Perf — قراءة وتحميل ذكي
 * تحميل تدريجي للمعاينات والميديا بدون تجميد الواجهة
 */
(function (global) {
  'use strict';
  const PerfRead = {
    async hydrateMediaIdle(S, MediaBlobDB, maxMs) {
      if (!S || !S.media || !MediaBlobDB) return 0;
      const start = performance.now();
      let n = 0;
      const ids = Object.keys(S.media);
      for (const id of ids) {
        if (performance.now() - start > (maxMs || 8)) break;
        const m = S.media[id];
        if (m && m.data && String(m.data).startsWith('data:')) continue;
        try {
          await MediaBlobDB.hydrateId(id);
          n++;
        } catch (_) {}
      }
      return n;
    },

    /** تجزئة عمل ثقيل على عدة فريمات */
    pump(tasks, perFrame) {
      let i = 0;
      const n = perFrame || 8;
      const step = () => {
        const end = Math.min(i + n, tasks.length);
        for (; i < end; i++) {
          try { tasks[i](); } catch (_) {}
        }
        if (i < tasks.length) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },

    measureLoad(fn, label) {
      const t0 = performance.now();
      const r = fn();
      const ms = performance.now() - t0;
      try { console.info('[HawaPerf:read]', label || 'load', ms.toFixed(1) + 'ms'); } catch (_) {}
      return r;
    }
  };
  global.HawaPerfRead = PerfRead;
})(typeof window !== 'undefined' ? window : globalThis);
