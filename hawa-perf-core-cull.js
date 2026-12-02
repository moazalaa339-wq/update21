/**
 * Hawa Perf — إخفاء الكائنات البعيدة تلقائيًا (Distance Culling)
 *
 * - شغّال تلقائيًا بدون أي إعداد: الكائنات البعيدة عن الكاميرا ما بتترسمش، وبتظهر لما تقرّب.
 * - المسافة ذكية: بتقل مع زيادة عدد الكائنات وبتتكيّف مع الـ FPS (تنزل لو بطيء وترجع لو سريع).
 * - بيستخدم layers مش visible → مفيش تعارض مع إخفاء/إظهار المحرك أو السكربتات، ولا بيأثر على
 *   الفيزياء/التصادم/المنطق (الرسم فقط).
 * - كائنات كبيرة (أرضيات/جدران طويلة) بتتحسب بنصف قطرها فما بتختفيش وهي لسه قدامك.
 * - لا يُخفى أبدًا: الأضواء، الكائنات البرمجية، نقاط البداية، المحدد حاليًا، أو أي كائن عليه noCull.
 * - التحكم من الكود: HawaCull.* أو من اللعبة عبر Game.setCulling / Game.setDrawDistance.
 */
(function (global) {
  'use strict';

  const HIDE_MASK = 1 << 20;     // قناة ما فيش كاميرا بتشوفها
  const SHOW_MASK = 1;           // القناة الافتراضية
  const NEVER = { light: 1, sobj: 1, respawn: 1, online_spawn: 1 };

  const HawaCull = {
    enabled: true,               // تشغيل/إيقاف عام (التلقائي: شغّال)
    userDist: null,              // لو اتحددت = مسافة ثابتة بالمتر (تلغي التلقائي)
    freeCount: 150,              // تحت العدد ده من الكائنات مفيش داعي للإخفاء
    baseBuild: 700,              // المسافة الأساسية في البناء
    basePlay: 450,               // المسافة الأساسية في اللعب
    minDist: 80,                 // أقل مسافة تلقائية
    hysteresis: 0.9,             // يظهر تاني عند 90% من مسافة الإخفاء (يمنع الوميض)
    fpsAdapt: true,              // تكيّف مع الأداء
    _mul: 1,                     // معامل التكيّف مع FPS
    _dist: Infinity,             // المسافة الفعلية الحالية
    _cursor: 0,
    _lastCalc: 0,
    _lastPos: null,
    _culledCount: 0,
    _bound: false,

    /* ====== واجهة التحكم ====== */
    enable(v) { this.enabled = v !== false; if (!this.enabled) this.restoreAll(); return this.enabled; },
    setDistance(d) {
      d = +d;
      this.userDist = (isFinite(d) && d > 0) ? Math.max(10, d) : null;   // null/0 = رجوع للتلقائي
      this._lastCalc = 0; this._forceFull = true;
      return this.userDist;
    },
    auto() { this.userDist = null; this.enabled = true; this._lastCalc = 0; this._forceFull = true; },
    /** استثناء كائن (id أو اسم) من الإخفاء: HawaCull.setObjectCull(id,false) = يفضل ظاهر دايمًا */
    setObjectCull(ref, on) {
      const B = global.HawaBridge; if (!B || !B.S) return false;
      const o = (B.S.objs || []).find(x => x.id === ref || x.name === ref || String(x.id) === String(ref));
      if (!o) return false;
      o.noCull = (on === false) ? true : undefined;
      if (o.noCull) this._restoreMesh(B.MESH && B.MESH.get(o.id));
      return true;
    },
    status() {
      return { enabled: this.enabled, auto: this.userDist == null, distance: this._dist, culled: this._culledCount, multiplier: +this._mul.toFixed(2) };
    },

    /* ====== داخلي ====== */
    _restoreMesh(m) {
      if (m && m.userData && m.userData.__culled) { m.layers.mask = SHOW_MASK; m.userData.__culled = 0; }
    },
    restoreAll() {
      const B = global.HawaBridge; if (!B) return;
      try { if (B.MESH) for (const m of B.MESH.values()) this._restoreMesh(m); } catch (_) {}
      try {
        const PB = global.HawaPerfBatch;
        if (PB) for (const im of PB.meshes) { im.layers.mask = SHOW_MASK; im.userData.__culled = 0; }
      } catch (_) {}
      this._culledCount = 0;
      if (B.S) B.S.dirty = 1;
    },

    _calcDist(B, now) {
      const S = B.S, n = (S.objs || []).length;
      if (this.userDist != null) { this._dist = this.userDist; return; }
      if (n <= this.freeCount) { this._dist = Infinity; return; }
      const play = S.mode === 'play' && !S.playEdit;
      const base = play ? this.basePlay : this.baseBuild;
      let d = base * Math.sqrt(this.freeCount / n) * 1.0;
      if (this.fpsAdapt) {
        // v266: التكيّف نسبة للهدف (مش 60 ثابت) — 144Hz يبقى هدفه 144
        const F = global.HawaPerfFrames, fps = F ? F.fps : 60, T = (F && F.targetFps) ? F.targetFps : 60;
        if (fps < T * 0.8) this._mul = Math.max(0.35, this._mul * 0.9);
        else if (fps > T * 0.95) this._mul = Math.min(1.5, this._mul * 1.03);
      }
      this._dist = Math.max(this.minDist, d * this._mul);
    },

    /** يُستدعى كل فريم (من HawaPerf.afterFrame) — شغل خفيف موزّع على فريمات */
    tick(now) {
      const B = global.HawaBridge;
      if (!B || !B.S || !B.cam || !B.MESH) return;
      const S = B.S;

      if (!this.enabled) { if (this._culledCount) this.restoreAll(); return; }
      if (now - this._lastCalc > 500) { this._lastCalc = now; this._calcDist(B, now); }
      const D = this._dist;
      if (!isFinite(D)) { if (this._culledCount) this.restoreAll(); return; }

      const objs = S.objs || [], n = objs.length;
      const cp = B.cam.position;
      const cams = [cp];
      try { if (S.playEdit && B.playCam) cams.push(B.playCam.position); } catch (_) {}

      // لو الكاميرا اتنقلت بعيد (تيليبورت/ريسبون) نعمل مرور كامل فورًا
      let full = !!this._forceFull;
      if (this._lastPos) {
        const dx = cp.x - this._lastPos.x, dy = cp.y - this._lastPos.y, dz = cp.z - this._lastPos.z;
        if (dx * dx + dy * dy + dz * dz > (D * 0.25) * (D * 0.25)) full = true;
      } else full = true;
      if (full) { this._lastPos = { x: cp.x, y: cp.y, z: cp.z }; this._forceFull = false; }

      const slice = full ? n : Math.max(500, Math.ceil(n / 6));
      const hideD = D, showD = D * this.hysteresis;
      const sel = S.sel, selSet = S.selSet;
      const MESH = B.MESH;
      const PB = global.HawaPerfBatch;
      const batched = PB && PB.map;
      let culled = this._culledCount;

      let i = this._cursor;
      for (let k = 0; k < slice; k++) {
        if (i >= n) i = 0;
        const o = objs[i++];
        if (!o) continue;
        const m = MESH.get(o.id);
        if (!m || !m.isMesh) continue;                       // المجموعات (ضوء/برمجي) ما بنلمسهاش
        if (batched && batched.has(o.id)) continue;           // المجمّع بيتخفّى على مستوى القطعة تحت
        const keep = NEVER[o.type] || o.noCull || (o.p && o.p.noCull) ||
                     (sel != null && sel === o.id) || (selSet && selSet.length && selSet.indexOf(o.id) >= 0);
        if (keep) { this._restoreMesh(m); continue; }

        const g = m.geometry;
        if (g && !g.boundingSphere) { try { g.computeBoundingSphere(); } catch (_) {} }
        const sc = m.scale;
        const r = ((g && g.boundingSphere) ? g.boundingSphere.radius : 0.9) * Math.max(sc.x, sc.y, sc.z);
        let dmin = Infinity;
        for (let c = 0; c < cams.length; c++) {
          const q = cams[c], dx = m.position.x - q.x, dy = m.position.y - q.y, dz = m.position.z - q.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
          if (d < dmin) dmin = d;
        }
        const isCulled = !!m.userData.__culled;
        if (!isCulled && dmin > hideD) { m.layers.mask = HIDE_MASK; m.userData.__culled = 1; culled++; }
        else if (isCulled && dmin < showD) { m.layers.mask = SHOW_MASK; m.userData.__culled = 0; culled--; }
      }
      this._cursor = i;

      // القطع المجمّعة (InstancedMesh): قطعة كاملة تتخفّى/تظهر مرة واحدة
      if (PB && PB.meshes) {
        for (const im of PB.meshes) {
          const c = im.userData.__cc, r = im.userData.__cr;
          if (!c) continue;
          let dmin = Infinity;
          for (let k = 0; k < cams.length; k++) {
            const d = cams[k].distanceTo(c) - r;
            if (d < dmin) dmin = d;
          }
          const was = !!im.userData.__culled;
          if (!was && dmin > hideD) { im.layers.mask = HIDE_MASK; im.userData.__culled = 1; }
          else if (was && dmin < showD) { im.layers.mask = SHOW_MASK; im.userData.__culled = 0; }
        }
      }
      this._culledCount = Math.max(0, culled);
      // ما نعملش dirty هنا؛ الكاميرا بتتحرك أصلًا = بيترسم
    }
  };

  global.HawaCull = HawaCull;
})(typeof window !== 'undefined' ? window : globalThis);
