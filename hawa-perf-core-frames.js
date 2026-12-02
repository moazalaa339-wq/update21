/**
 * Hawa Perf — إطارات / FPS / جودة متناسبة مع الأداء وحجم المشروع (v266)
 *
 * الفكرة:
 *  0) الهدف = معدل تحديث الشاشة الحقيقي (مثلاً 144Hz)، بحد أقصى AUTO_CAP (144 افتراضي).
 *     الديسكتوب بيقرا المعدل من Electron (displayHz)، والويب بيقيسه من الفريمات الخفيفة.
 *     تقدر تغيّره بـ HawaPerfFrames.setTargetFps(n).
 *  1) تحكم تناسبي بالفريم: كل ما زمن الفريم يبعد عن الهدف، دقة الرسم بتنزل بقدر البعد
 *     (ومعاها المسافة/الإخفاء في core-cull). ونزول سريع لو الفريم بطيء جداً.
 *  2) تعافي تدريجي لما الأداء يرجع، بسرعتين: سريع لو الفرق كبير، بطيء قرب الهدف.
 *  3) الأرضية 50% من دقة الشاشة لأي جهاز (الأداء أولوية)، والجودة الفعلية = min(جودة الأداء، سقف المشروع).
 *  4) بداية حسب الجهاز: الضعيف يبدأ أقل شوية عشان ما يعيشش فترة بطء.
 */
(function (global) {
  'use strict';

  const AUTO_CAP = 144;                      // أقصى هدف تلقائي
  const REFRESH_LIST = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
  const MIN_Q = 0.5;                         // أرضية الجودة لكل الأجهزة
  const MAX_Q = 1;
  const OBJ_FREE = 300;
  const DESKTOP = (typeof location !== 'undefined') && /[?&]desktop=1/.test(location.search || '');

  function snapHz(hz) {
    let best = 60, bd = Infinity;
    for (const r of REFRESH_LIST) { const d = Math.abs(r - hz); if (d < bd) { bd = d; best = r; } }
    return best;
  }

  const PerfFrames = {
    fps: 60,
    frameMs: 1000 / 60,
    budgetMs: 14,
    dropped: 0,
    samples: [],
    maxSamples: 20,
    lastNow: 0,
    hidden: false,
    quality: 1,
    sizeCap: 1,
    _effective: 1,
    _lastQChange: 0,
    _lastApply: 0,
    _lastCapCheck: 0,
    lastCost: 0,
    deviceTier: 'high',
    _frameStart: 0,
    refreshHz: 0,              // معدل الشاشة المكتشف (0 = لسه مش معروف)
    targetFps: 60,             // الهدف الفعلي
    targetMs: 1000 / 60,
    _targetOverride: 0,        // لو المستخدم/المطور حدّد هدف
    _measure: [],
    _measuring: false,
    _measureFrames: 0,
    _costAvg: 0,               // متوسط زمن شغل الـ JS للفريم (هامش الأداء)

    detectTier() {
      try {
        const cores = navigator.hardwareConcurrency || 4;
        const mem = navigator.deviceMemory || 4;
        const mob = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
        if (mob || cores <= 4 || mem <= 4) this.deviceTier = 'low';
        else if (cores <= 8 || mem <= 8) this.deviceTier = 'mid';
        else this.deviceTier = 'high';
      } catch (_) { this.deviceTier = 'mid'; }
      // بداية حسب الجهاز: الضعيف يبدأ أقل شوية
      this.quality = this.deviceTier === 'low' ? 0.85 : 1;
      return this.deviceTier;
    },

    /** يحدد الهدف: override لو موجود، غير كده الشاشة (AUTO_CAP كحد أقصى) */
    _recomputeTarget() {
      let t = this._targetOverride || Math.min(this.refreshHz || 60, AUTO_CAP);
      if (!this.refreshHz && !this._targetOverride) t = 60;
      t = Math.max(20, Math.min(240, t));
      this.targetFps = t;
      this.targetMs = 1000 / t;
    },

    /** يقرا معدل الشاشة: ديسكتوب من Electron، ويب من قياس الفريمات الخفيفة */
    async initRefresh() {
      let hz = 0;
      try {
        if (global.hawaDesktop && global.hawaDesktop.displayHz) hz = +(await global.hawaDesktop.displayHz()) || 0;
      } catch (_) {}
      if (hz > 0) { this.refreshHz = snapHz(hz); this._recomputeTarget(); return this.refreshHz; }
      this._measuring = true;   // الويب: هنقيس من الفريمات اللي خفيفة
      this._recomputeTarget();
      return 0;
    },

    setTargetFps(n) {
      const v = +n;
      this._targetOverride = (v > 0) ? Math.max(20, Math.min(240, v)) : 0;
      this._recomputeTarget();
      return this.targetFps;
    },

    _base() {
      if (DESKTOP) return Math.min(global.devicePixelRatio || 1, 2);
      const dpr = global.devicePixelRatio || 1;
      return Math.min(dpr, this.deviceTier === 'low' ? 1.25 : 2);
    },

    /** يطبّق الجودة الفعلية على الرندرر (بمنع إعادة التخصيص المتكررة) */
    _apply(R, force) {
      if (!R || !R.setPixelRatio) return;
      const now = performance.now();
      if (!force && now - this._lastApply < 300) return;
      const eff = Math.max(MIN_Q, Math.min(MAX_Q, this.quality, this.sizeCap));
      this._effective = eff;
      const pr = Math.max(0.5, Math.min(2, this._base() * eff));
      try {
        if (R.getPixelRatio && Math.abs(R.getPixelRatio() - pr) < 0.03) return;
        R.setPixelRatio(pr);
        this._lastApply = now;
      } catch (_) {}
    },

    applyRendererQuality(R) {
      this._apply(R, true);
    },

    beforeFrame(now) {
      try {
        if (typeof document !== 'undefined' && document.hidden) {
          this.hidden = true;
          this.lastNow = now;
          return false;
        }
        this.hidden = false;
      } catch (_) {}
      if (this.lastNow) {
        const dt = now - this.lastNow;
        this.samples.push(dt);
        if (this.samples.length > this.maxSamples) this.samples.shift();
        const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
        this.frameMs = avg;
        this.fps = avg > 0 ? Math.round(1000 / avg) : 60;
        if (dt > this.budgetMs * 2) this.dropped++;
        if (this._measuring) this._measureRefresh(dt);
        if (this.samples.length >= 12) this._adapt(now);
      }
      this.lastNow = now;
      this._frameStart = performance.now();
      return true;
    },

    /** الويب: الفريمات اللي الجهاز خلّصها بسرعة بتدي معدل الشاشة الحقيقي */
    _measureRefresh(dt) {
      this._measureFrames++;
      if (this.lastCost > 0 && this.lastCost < 4 && dt > 4 && dt < 40) this._measure.push(dt);
      if (this._measure.length >= 90 || this._measureFrames > 900) {
        this._measuring = false;
        if (this._measure.length >= 30) {
          const s = this._measure.slice().sort((a, b) => a - b);
          const med = s[s.length >> 1];
          this.refreshHz = snapHz(1000 / med);
        } else {
          this.refreshHz = 60;
        }
        this._measure = [];
        this._recomputeTarget();
      }
    },

    afterFrame() {
      try {
        this.lastCost = performance.now() - (this._frameStart || 0);
        this._costAvg = this._costAvg ? (this._costAvg * 0.9 + this.lastCost * 0.1) : this.lastCost;
      } catch (_) {}
    },

    /** هل في وقت فاضي في الفريم لشغل خلفي (حفظ / تجميع)؟ */
    hasBudget(minLeftMs) {
      const used = performance.now() - (this._frameStart || performance.now());
      return used < (this.budgetMs - (minLeftMs || 2));
    },

    _objCount() {
      try {
        const B = global.HawaBridge;
        return B && B.S && B.S.objs ? B.S.objs.length : 0;
      } catch (_) { return 0; }
    },

    /** سقف حسب حجم المشروع: كل ما الكائنات تزيد، السقف ينزل بجذر النسبة */
    _updateSizeCap(now) {
      if (now - this._lastCapCheck < 1000) return;
      this._lastCapCheck = now;
      const n = this._objCount();
      this.sizeCap = n <= OBJ_FREE ? 1 : Math.max(0.6, Math.min(1, Math.sqrt(OBJ_FREE / n)));
    },

    /** تحكم تناسبي بالنسبة للهدف (ratio = زمن الفريم / زمن الهدف) */
    _adapt(now) {
      this._updateSizeCap(now);
      const ratio = this.frameMs / this.targetMs;   // >1 = أبطأ من الهدف
      const since = now - this._lastQChange;
      let q = this.quality;
      // هامش الأداء: شغل الـ JS للفريم مقارنة بالهدف (الفريم المتزامن مع الشاشة بيخبي الهامش)
      const head = this._costAvg / this.targetMs;
      if (ratio > 1.1 && since > 200) {
        const over = Math.min(ratio - 1, 2.5);
        q = q * Math.max(0.7, 1 - 0.35 * over);      // نزول أسرع كل ما الفرق أكبر
      } else if (ratio <= 1.03 && head < 0.6 && since > 800 && q < MAX_Q) {
        q = Math.min(MAX_Q, q * 1.06);               // تعافي سريع: فيه هامش واضح
      } else if (ratio <= 1.03 && since > 1500 && q < MAX_Q) {
        q = Math.min(MAX_Q, q * 1.02);               // تعافي بطيء: الهدف اتحقق بالكاد (تسامح 3% لجيتر الشاشة)
      }
      q = Math.max(MIN_Q, Math.min(MAX_Q, q));
      const changed = Math.abs(q - this.quality) >= 0.02;
      if (changed) {
        this.quality = +q.toFixed(3);
        this._lastQChange = now;
      }
      const eff = Math.max(MIN_Q, Math.min(this.quality, this.sizeCap));
      if (changed || Math.abs(eff - this._effective) >= 0.02) {
        try {
          const B = global.HawaBridge;
          if (B && B.R) this._apply(B.R, true);
        } catch (_) {}
      }
    },

    getReport() {
      return {
        fps: this.fps,
        frameMs: +this.frameMs.toFixed(2),
        targetFps: this.targetFps,
        targetMs: +this.targetMs.toFixed(2),
        refreshHz: this.refreshHz,
        quality: this.quality,
        desktop: DESKTOP,
        sizeCap: +this.sizeCap.toFixed(3),
        effective: +this._effective.toFixed(3),
        objects: this._objCount(),
        tier: this.deviceTier,
        dropped: this.dropped,
        lastCost: this.lastCost || 0,
        costAvg: +(this._costAvg || 0).toFixed(2)
      };
    }
  };

  PerfFrames.detectTier();
  PerfFrames.initRefresh();
  global.HawaPerfFrames = PerfFrames;
})(typeof window !== 'undefined' ? window : globalThis);
