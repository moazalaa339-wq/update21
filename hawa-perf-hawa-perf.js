/**
 * Hawa Perf Suite — نقطة الدخول
 * يحمّل وحدات الأداء ويربطها بجسر المحرك
 */
(function (global) {
  'use strict';

  const HawaPerf = {
    version: '1.0.0',
    ready: false,
    frames: null,
    save: null,
    batch: null,
    read: null,
    play: null,

    _bindBridge(bridge) {
      this.frames = global.HawaPerfFrames;
      this.save = global.HawaPerfSave;
      this.batch = global.HawaPerfBatch;
      this.read = global.HawaPerfRead;
      this.play = global.HawaPerfPlay;
      try { if (this.save) this.save.install(bridge); } catch (e) { console.warn('[HawaPerf] save', e); }
      try {
        if (this.frames && bridge.R) {
          this.frames.detectTier();
          this.frames.applyRendererQuality(bridge.R);
          try {
            if (bridge.R.setPixelRatio && bridge.R.powerPreference !== undefined) { /* already set */ }
          } catch (_) {}
        }
      } catch (e) { console.warn('[HawaPerf] frames', e); }
      // تجميع بعد التحميل
      try {
        if (this.batch && bridge.S) {
          setTimeout(() => this.batch.schedule(bridge, 600), 700);
        }
      } catch (_) {}
      this.ready = true;
      try { console.info('[HawaPerf] v' + this.version + ' · tier=' + (this.frames && this.frames.deviceTier)); } catch (_) {}
    },

    /** يستدعيه المحرك كل فريم */
    beforeFrame(now) {
      if (!this.frames) return true;
      return this.frames.beforeFrame(now) !== false;
    },
    afterFrame() {
      if (this.frames) this.frames.afterFrame();
      try { if (global.HawaCull) global.HawaCull.tick(performance.now()); } catch (_) {}
    },

    onSceneChange(bridge) {
      // تأجيل طويل — متبنيش الدفعات مع كل مكعب
      try { if (this.batch) this.batch.schedule(bridge || global.HawaBridge, 800); } catch (_) {}
    },
    onSelChange(bridge) {
      try {
        const b = bridge || global.HawaBridge;
        if (!this.batch || !b) return;
        const S = b.S;
        if (S && S.sel != null && S.sel !== '__player__') this.batch.promote(b, S.sel);
        if (S && Array.isArray(S.selSet)) S.selSet.forEach(id => this.batch.promote(b, id));
      } catch (_) {}
    },
    report() {
      return this.frames ? this.frames.getReport() : {};
    }
  };

  global.HawaPerf = HawaPerf;

  // انتظار الجسر من المحرك
  function tryBind() {
    if (global.HawaBridge && global.HawaBridge.S) {
      HawaPerf._bindBridge(global.HawaBridge);
      return true;
    }
    return false;
  }
  if (!tryBind()) {
    let n = 0;
    const iv = setInterval(() => {
      n++;
      if (tryBind() || n > 80) clearInterval(iv);
    }, 100);
  }
})(typeof window !== 'undefined' ? window : globalThis);
