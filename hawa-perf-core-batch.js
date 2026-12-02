/**
 * Hawa Perf — تجميع البناء (InstancedMesh)
 * يخفف رسم آلاف المكعبات/الجدران في وضع البناء
 */
(function (global) {
  'use strict';
  const CELL = 40; // حجم خلية التجميع بالمتر
  let _Z = null;
  function ZERO() { if (!_Z) { _Z = new (global.THREE || global.T || (global.HawaBridge && global.HawaBridge.T)).Matrix4().makeScale(0, 0, 0); } return _Z; }
  const PerfBatch = {
    meshes: [],
    map: new Map(),
    _t: 0,
    _last: 0,
    MIN: 36,
    TYPES: { cube: 1, wall: 1, floor: 1, sphere: 1, cyl: 1, cone: 1, ring: 1 },

    canBatch(o, S) {
      if (!o || !this.TYPES[o.type]) return false;
      if (o.hidden) return false;
      if (o.scripts && o.scripts.length) return false;
      if (S && S.sel != null && +S.sel === +o.id) return false;
      if (S && Array.isArray(S.selSet) && S.selSet.some(x => +x === +o.id)) return false;
      return true;
    },

    clear(bridge) {
      const scene = bridge && bridge.scene;
      const MESH = bridge && bridge.MESH;
      const S = bridge && bridge.S;
      for (const im of this.meshes) {
        try { if (scene) scene.remove(im); } catch (_) {}
        try { im.dispose(); } catch (_) {}
      }
      this.meshes = [];
      this.map.clear();
      if (MESH && S && S.objs) {
        for (const o of S.objs) {
          const m = MESH.get(o.id);
          if (!m) continue;
          try { if (!m.parent && scene) scene.add(m); } catch (_) {}
          m.visible = true;
        }
      }
    },

    schedule(bridge, ms) {
      clearTimeout(this._t);
      this._t = setTimeout(() => { try { this.rebuild(bridge); } catch (e) { console.warn('[PerfBatch]', e); } }, ms != null ? ms : 400);
    },

    promote(bridge, id) {
      const MESH = bridge.MESH;
      const m = MESH && MESH.get(+id);
      if (!m) return;
      try { if (!m.parent && bridge.scene) bridge.scene.add(m); } catch (_) {}
      m.visible = true;
      const ref = this.map.get(+id);
      if (ref && ref.im) {
        // اخفي النسخة المجمّعة فورًا عشان ما يظهرش الكائن مرتين لحد إعادة التجميع
        try { ref.im.setMatrixAt(ref.i, ZERO()); ref.im.instanceMatrix.needsUpdate = true; } catch (_) {}
        this.map.delete(+id);
        if (bridge.S) bridge.S.dirty = 1;
        this.schedule(bridge, 400);
      }
    },

    rebuild(bridge) {
      if (!bridge || !bridge.T || !bridge.scene || !bridge.MESH || !bridge.S) return;
      const S = bridge.S;
      if (S.mode === 'play' && !S.playEdit) { this.clear(bridge); return; }
      const now = performance.now();
      if (now - this._last < 300) { this.schedule(bridge, 320); return; }
      this._last = now;

      const T = bridge.T, scene = bridge.scene, MESH = bridge.MESH;
      // خامة مضاءة مطابقة تمامًا لخامة الكائن العادي (كانت MeshBasic مسطّحة فتبان الكائنات المجمّعة مختلفة/مشوّهة)
      const G = bridge.G, DEF = bridge.DEF, INST = bridge.INST || bridge.BATCH_MAT;
      const n = (S.objs || []).length;

      for (const im of this.meshes) {
        try { scene.remove(im); } catch (_) {}
        try { im.dispose(); } catch (_) {}
      }
      this.meshes = [];
      this.map.clear();

      if (n < this.MIN || !G || !DEF || !INST) {
        for (const o of S.objs || []) {
          const m = MESH.get(o.id);
          if (!m) continue;
          try { if (!m.parent) scene.add(m); } catch (_) {}
          m.visible = true;
        }
        S.dirty = 1;
        return;
      }

      const buckets = new Map();
      for (const o of S.objs) {
        const m = MESH.get(o.id);
        if (!m) continue;
        if (!this.canBatch(o, S)) {
          try { if (!m.parent) scene.add(m); } catch (_) {}
          m.visible = true;
          continue;
        }
        try { m.updateMatrix(); } catch (_) {}
        const cx = Math.floor(m.position.x / CELL), cz = Math.floor(m.position.z / CELL);
        const key = o.type + '|' + (o.color || '#888') + '|' + cx + ',' + cz;
        let L = buckets.get(key);
        if (!L) buckets.set(key, L = []);
        L.push({ o, m });
      }

      const col = new T.Color();
      for (const [, L] of buckets) {
        if (L.length < 3) {
          for (const { m } of L) {
            try { if (!m.parent) scene.add(m); } catch (_) {}
            m.visible = true;
          }
          continue;
        }
        const type = L[0].o.type;
        const def = DEF[type];
        const geo = (def && def.g && G[def.g]) ? G[def.g] : G.cube;
        try {
          const im = new T.InstancedMesh(geo, INST, L.length);
          im.frustumCulled = true;
          im.matrixAutoUpdate = false;
          im.userData.__batchIds = new Array(L.length);
          for (let i = 0; i < L.length; i++) {
            const { o, m } = L[i];
            im.setMatrixAt(i, m.matrix);
            try { im.setColorAt(i, col.set(o.color || '#888')); } catch (_) {}
            im.userData.__batchIds[i] = o.id;
            this.map.set(o.id, { im, i });
            try { if (m.parent) m.parent.remove(m); } catch (_) {}
            m.visible = false;
          }
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          // كرة إحاطة دقيقة للقطعة كلها: الرؤية/الإخفاء بالمسافة بتتم على القطعة (مش على أول مكعب بس)
          try {
            if (!geo.boundingSphere) geo.computeBoundingSphere();
            const gr = geo.boundingSphere ? geo.boundingSphere.radius : 0.9;
            const c = new T.Vector3();
            for (const { m } of L) c.add(m.position);
            c.multiplyScalar(1 / L.length);
            let r = 0;
            for (const { m } of L) {
              const sc = Math.max(m.scale.x, m.scale.y, m.scale.z);
              r = Math.max(r, c.distanceTo(m.position) + gr * sc);
            }
            im.boundingSphere = new T.Sphere(c, r);
            im.userData.__cc = c; im.userData.__cr = r;
          } catch (_) {}
          scene.add(im);
          this.meshes.push(im);
        } catch (e) {
          for (const { m } of L) {
            try { if (!m.parent) scene.add(m); } catch (_) {}
            m.visible = true;
          }
        }
      }
      S.dirty = 1;
    },

    patchPick(bridge) {
      // pickObj يحتاج رؤية InstancedMesh — يُعالَج من الجسر في المحرك
    }
  };
  global.HawaPerfBatch = PerfBatch;
})(typeof window !== 'undefined' ? window : globalThis);
