/**
 * Hawa Perf — حفظ ذكي
 * يمنع عاصفة الحفظ من الكاميرا/dirty وكتابة الميديا المكررة
 */
(function (global) {
  'use strict';
  const PerfSave = {
    mediaFp: new Map(),
    lastSaveAt: 0,
    minIntervalMs: 450,
    _origSave: null,
    _origSchedule: null,

    install(bridge) {
      if (!bridge) return;
      const self = this;
      if (typeof bridge.save === 'function' && !bridge.save.__hawaPerf) {
        this._origSave = bridge.save;
        const wrapped = function () {
          const now = Date.now();
          if (now - self.lastSaveAt < 80) return; // حماية من التكرار المتلاصق
          self.lastSaveAt = now;
          // ميديا: علّم البصمات قبل الحفظ الأصلي
          try { self.markMedia(bridge); } catch (_) {}
          return self._origSave.apply(this, arguments);
        };
        wrapped.__hawaPerf = true;
        bridge.save = wrapped;
        try { global.save = wrapped; } catch (_) {}
      }
      if (typeof bridge.scheduleSave === 'function' && !bridge.scheduleSave.__hawaPerf) {
        this._origSchedule = bridge.scheduleSave;
        const wrappedS = function (ms) {
          const wait = Math.max(ms == null ? 500 : +ms || 0, 350);
          return self._origSchedule.call(this, wait);
        };
        wrappedS.__hawaPerf = true;
        bridge.scheduleSave = wrappedS;
        try { global.scheduleSave = wrappedS; } catch (_) {}
      }
    },

    markMedia(bridge) {
      const S = bridge.S || global.S;
      if (!S || !S.media) return;
      for (const id of Object.keys(S.media)) {
        const m = S.media[id];
        if (!m || !m.data) continue;
        const fp = String(m.size || 0) + ':' + String(m.data.length) + ':' + (m.name || '');
        m._perfFp = fp;
      }
    },

    /** يُستدعى من StoreFS.writeFolder عبر جسر إن وُجد */
    shouldWriteMedia(id, m, fname) {
      if (!m || !m.data) return false;
      const fp = String(m.size || 0) + ':' + String(String(m.data).length) + ':' + fname;
      if (this.mediaFp.get(id) === fp) return false;
      this.mediaFp.set(id, fp);
      return true;
    }
  };
  global.HawaPerfSave = PerfSave;
})(typeof window !== 'undefined' ? window : globalThis);
