/**
 * Hawa Perf — تشغيل خفيف
 * منصات بعيدة / onTouch متباعد / dyn قريب من اللاعب
 */
(function (global) {
  'use strict';
  const PerfPlay = {
    PLAT_R2: 64 * 64,
    DYN_R2: 48 * 48,
    touchGate: 0,

    shouldUpdatePlat(px, pz, op) {
      if (!op) return true;
      const dx = op[0] - px, dz = op[2] - pz;
      return (dx * dx + dz * dz) <= this.PLAT_R2;
    },

    shouldUpdateDyn(px, pz, b, always) {
      if (always) return true;
      if (!b || b.cx == null) return true;
      const dx = b.cx - px, dz = b.cz - pz;
      return (dx * dx + dz * dz) <= this.DYN_R2;
    },

    shouldTouch() {
      this.touchGate++;
      return (this.touchGate & 1) === 1;
    }
  };
  global.HawaPerfPlay = PerfPlay;
})(typeof window !== 'undefined' ? window : globalThis);
