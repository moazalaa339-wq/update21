/* ==========================================================================
 * hawa-joints.js : نظام مفاصل احترافي للكائنات البرمجية والوحوش (v1.0.0)
 *
 * كل مفصل = إطار (Object3D) مربوط بأبوه، وليه:
 *   - وضع الحركة:
 *       ball   : 3 محاور (كتف/ورك/رقبة)
 *       hinge  : محور واحد (ركبة/مرفق/باب)
 *       spring : نابض متوسط الشدة
 *       rubber : مطاطي، بيترنح ويرجع بتذبذب (لسان، ذيل، تنين)
 *       free   : حر، مفيش عزم رجوع، بيتحرك بالزخم والجاذبية (شعر، قماش، ذيل مدلّي)
 *   - حدود حركة: limit لكل محور (Euler)، أو maxAngle (زاوية قصوى كمخروط)
 *   - فيزياء حقيقية: نابض + تخميد + زخم زاوي (مش lerp)، فالحركة بتتأخر وترجع بسلاسة
 *   - hang: جاذبية على المفصل (ذيل/شعر بيتدلّى لوحده)
 *   - IK: solveChain (FABRIK) لسلسلة كاملة، و aim لتوجيه مفصل واحد نحو هدف
 *   - pose() / applyPose(): الوضعية كمصفوفة أرقام صغيرة للإرسال على الأونلاين
 *
 * الاستخدام داخل كائن برمجي (sobj):
 *   const rig = Game.joints.createRig(root, { bones: [ ... ] });
 *   Game.onUpdate(dt => rig.update(dt));
 *   rig.setTarget('elbow', 1.2);                 // hinge: زاوية بالراديان
 *   rig.setTarget('neck', [0.3, 0, 0]);          // ball: Euler XYZ بالراديان
 *   rig.solveChain(['s1','s2','s3'], targetVec); // IK على سلسلة
 *
 * ملاحظات:
 *   - الزوايا بالراديان، الأطوال بوحدات المشهد، كل الإحداثيات محلية داخل rig.root.
 *   - Euler limits بتتجنب الدوران الكامل حول محور؛ قرب 90° على المحور الأوسط ممكن يحصل تقييد مبالغ فيه،
 *     لو محتاج زوايا كبيرة استخدم maxAngle بدل limit.
 * ========================================================================== */
(function (globalObj, factory) {
  var api = factory(globalObj);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else globalObj.HawaJoints = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (G) {
  'use strict';

  var VERSION = '1.0.0';
  var EPS = 1e-9;
  var MAX_SUB = 1 / 240;   // أقصى خطوة فيزياء (استقرار النابض حتى مع فريم بطيء)
  var MAX_FRAME = 0.1;     // أقصى dt لفريم واحد (يمنع الانفجار بعد تقطيع)

  // إعدادات افتراضية لكل نوع. ζ = c / (2*sqrt(k)) : ball≈0.93 (بدون تذبذب) · rubber≈0.22 (تذبذب واضح)
  var PRESETS = {
    ball:   { k: 260, c: 30 },
    hinge:  { k: 320, c: 34 },
    spring: { k: 150, c: 20 },
    rubber: { k: 55,  c: 3.2 },
    free:   { k: 0,   c: 0.9 }
  };

  function num(v, d) { var n = +v; return isFinite(n) ? n : d; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  function vecOf(T, a) {
    if (a && a.isVector3) return new T.Vector3(a.x, a.y, a.z);
    if (Array.isArray(a)) return new T.Vector3(num(a[0], 0), num(a[1], 0), num(a[2], 0));
    return new T.Vector3();
  }
  function eulerQuat(T, e, order) {
    var q = new T.Quaternion();
    q.setFromEuler(new T.Euler(num(e && e[0], 0), num(e && e[1], 0), num(e && e[2], 0), order || 'XYZ'));
    return q;
  }
  function axisOf(T, name) {
    var a = String(name || 'y').toLowerCase();
    if (a === 'x') return new T.Vector3(1, 0, 0);
    if (a === 'z') return new T.Vector3(0, 0, 1);
    return new T.Vector3(0, 1, 0);
  }
  function limitOf(bs, type) {
    var L = bs.limit;
    if (!L) return null;
    if (type === 'hinge') {
      var lo = Array.isArray(L) ? L[0] : L.min;
      var hi = Array.isArray(L) ? L[1] : L.max;
      return { lo: num(lo, -Infinity), hi: num(hi, Infinity) };
    }
    var pair = function (v) { return Array.isArray(v) ? [num(v[0], -Infinity), num(v[1], Infinity)] : [-Infinity, Infinity]; };
    return { x: pair(L.x), y: pair(L.y), z: pair(L.z) };
  }

  // ---------- أشكال مرئية تتربط بالمفصل ----------
  function buildShape(T, sh, rig) {
    var grp = new T.Group();
    var mat = (sh.mat && sh.mat.isMaterial) ? sh.mat : new T.MeshStandardMaterial({
      color: sh.color || '#7a7f86',
      roughness: num(sh.roughness, 0.6),
      metalness: num(sh.metalness, 0.15),
      emissive: sh.emissive || '#000000',
      emissiveIntensity: num(sh.emissiveIntensity, 0)
    });
    if (mat !== sh.mat) rig._mats.push(mat);
    var s = Array.isArray(sh.size) ? sh.size : [0.3, 0.3, 0.3];
    var geo = String(sh.geo || 'box');
    var add = function (g, x, y, z) {
      rig._geos.push(g);
      var m = new T.Mesh(g, mat);
      m.position.set(x, y, z);
      grp.add(m);
      return m;
    };
    if (geo === 'sphere') {
      add(new T.SphereGeometry(num(s[0], 0.3), 18, 12), 0, 0, 0);
    } else if (geo === 'cone') {
      add(new T.ConeGeometry(num(s[0], 0.2), num(s[1], 0.6), 12), 0, 0, 0);
    } else if (geo === 'cylinder') {
      var rt = num(s[0], 0.15);
      add(new T.CylinderGeometry(rt, num(s[1], rt), num(s[2], 0.6), 16), 0, 0, 0);
    } else if (geo === 'capsule') {
      var r = num(s[0], 0.15), h = num(s[1], 0.6);
      add(new T.CylinderGeometry(r, r, h, 16), 0, 0, 0);
      add(new T.SphereGeometry(r, 16, 10), 0, h / 2, 0);
      add(new T.SphereGeometry(r, 16, 10), 0, -h / 2, 0);
    } else {
      add(new T.BoxGeometry(num(s[0], 0.3), num(s[1], 0.3), num(s[2], 0.3)), 0, 0, 0);
    }
    if (Array.isArray(sh.pos)) grp.position.set(num(sh.pos[0], 0), num(sh.pos[1], 0), num(sh.pos[2], 0));
    if (Array.isArray(sh.rot)) grp.rotation.set(num(sh.rot[0], 0), num(sh.rot[1], 0), num(sh.rot[2], 0));
    if (Array.isArray(sh.scale)) grp.scale.set(num(sh.scale[0], 1), num(sh.scale[1], 1), num(sh.scale[2], 1));
    return grp;
  }

  // ---------- إضافة مفصل ----------
  function addBone(rig, bs) {
    var T = rig.THREE;
    var type = PRESETS[bs.type] ? String(bs.type) : (bs.axis ? 'hinge' : 'ball');
    var pre = PRESETS[type];
    var parentB = bs.parent ? rig.byName.get(String(bs.parent)) : null;
    var b = {
      name: String(bs.name),
      type: type,
      parent: parentB || null,
      children: [],
      order: String(bs.order || 'XYZ'),
      axis: type === 'hinge' ? axisOf(T, bs.axis) : null,
      limit: limitOf(bs, type),
      maxAngle: bs.maxAngle != null ? Math.abs(num(bs.maxAngle, Math.PI)) : null,
      k: num(bs.stiffness, pre.k),
      c: num(bs.damping, pre.c),
      hang: num(bs.hang, type === 'free' ? 0.6 : 0),
      restPos: vecOf(T, bs.pos),
      restQ: eulerQuat(T, bs.rest, bs.order),
      dq: new T.Quaternion(),
      tq: new T.Quaternion(),
      w: new T.Vector3(),
      theta: 0, tTheta: 0, thetaW: 0,
      baseE: null, baseTheta: 0,
      idle: bs.idle || null,
      lever: null,
      obj: new T.Object3D(),
      _Q: new T.Quaternion(),
      _P: new T.Vector3()
    };
    b.obj.name = 'hawaJoint:' + b.name;
    b.obj.position.copy(b.restPos);
    b.obj.quaternion.copy(b.restQ);
    (parentB ? parentB.obj : rig.root).add(b.obj);
    if (parentB) parentB.children.push(b);
    rig.bones.push(b);
    rig.byName.set(b.name, b);
    var shapes = Array.isArray(bs.shape) ? bs.shape : (bs.shape ? [bs.shape] : []);
    for (var i = 0; i < shapes.length; i++) b.obj.add(buildShape(T, shapes[i], rig));
    return b;
  }

  // ---------- إنشاء الهيكل ----------
  function createRig(parent, spec, THREE) {
    var T = THREE || (G && G.THREE);
    if (!T) throw new Error('HawaJoints: THREE مش متاحة');
    spec = spec || {};
    var rig = {
      version: VERSION,
      THREE: T,
      name: String(spec.name || 'rig'),
      root: new T.Group(),
      bones: [],
      byName: new Map(),
      gravity: vecOf(T, spec.gravity != null ? spec.gravity : [0, -1, 0]),
      time: 0,
      _geos: [],
      _mats: [],
      _disposed: false
    };
    rig.root.name = 'hawaRig:' + rig.name;
    if (parent && parent.add) parent.add(rig.root);

    // ترتيب الإضافة: الأب قبل الابن (بيحل أي ترتيب في الـ spec)
    var pending = (Array.isArray(spec.bones) ? spec.bones : []).filter(Boolean);
    while (pending.length) {
      var next = [];
      for (var i = 0; i < pending.length; i++) {
        var bs = pending[i];
        if (!bs.name) throw new Error('HawaJoints: كل مفصل لازم يكون له name');
        if (bs.parent && !rig.byName.has(String(bs.parent))) { next.push(bs); continue; }
        if (rig.byName.has(String(bs.name))) throw new Error('HawaJoints: اسم مكرر: ' + bs.name);
        addBone(rig, bs);
      }
      if (next.length === pending.length) throw new Error('HawaJoints: الأب مش موجود للمفصل ' + next[0].name);
      pending = next;
    }

    var I = new T.Quaternion();
    var ZERO = new T.Vector3();
    var tQ1 = new T.Quaternion(), tQ2 = new T.Quaternion(), tQ3 = new T.Quaternion();
    var tV1 = new T.Vector3(), tV2 = new T.Vector3(), tV3 = new T.Vector3(), tV4 = new T.Vector3();
    var tE = new T.Euler(0, 0, 0, 'XYZ');

    // حساب إطارات العالم (rig-space) لكل مفصل من أول الشجرة
    function refreshFrames() {
      var bs = rig.bones;
      for (var i = 0; i < bs.length; i++) {
        var b = bs[i];
        var pq = b.parent ? b.parent._Q : I;
        var pp = b.parent ? b.parent._P : ZERO;
        b._Q.copy(pq).multiply(b.restQ).multiply(b.dq);
        b._P.copy(b.restPos).applyQuaternion(pq).add(pp);
      }
    }

    // ذراع العزم: متوسط أماكن الأبناء داخل إطار المفصل
    function leverOf(b) {
      if (b.lever) return b.lever;
      var v = new T.Vector3();
      for (var i = 0; i < b.children.length; i++) v.add(b.children[i].restPos);
      if (b.children.length) v.divideScalar(b.children.length);
      b.lever = v;
      return v;
    }

    // عزم الجاذبية في إطار المفصل = lever × g_local
    function hangTorque(b, out) {
      if (!b.hang) return out.set(0, 0, 0);
      var lev = leverOf(b);
      if (lev.lengthSq() < EPS) return out.set(0, 0, 0);
      tQ1.copy(b._Q).conjugate();
      tV1.copy(rig.gravity).applyQuaternion(tQ1);
      out.crossVectors(lev, tV1).multiplyScalar(b.hang);
      return out;
    }

    function clampTheta(b, t) { return b.limit ? clamp(t, b.limit.lo, b.limit.hi) : t; }

    function setTargetFromQuat(b, q) {
      if (b.type === 'hinge') {
        var sg = q.w < 0 ? -1 : 1;
        var dv = (q.x * b.axis.x + q.y * b.axis.y + q.z * b.axis.z) * sg;
        b.tTheta = clampTheta(b, 2 * Math.atan2(dv, q.w * sg));
      } else {
        b.tq.copy(q);
      }
    }

    // خطوة فيزياء للمفصل الكروي
    function stepBall(b, h) {
      var tau = tV3.set(0, 0, 0);
      if (b.k > 0) {
        tQ2.copy(b.dq).conjugate().multiply(b.tq);          // dq^-1 * tq = خطأ الدوران (محلي)
        if (tQ2.w < 0) tQ2.set(-tQ2.x, -tQ2.y, -tQ2.z, -tQ2.w);
        var cw = clamp(tQ2.w, -1, 1);
        var s = Math.sqrt(Math.max(0, 1 - cw * cw));
        if (s > EPS) {
          var f = (2 * Math.acos(cw) / s) * b.k;
          tau.set(tQ2.x * f, tQ2.y * f, tQ2.z * f);
        }
      }
      hangTorque(b, tV2);
      tau.add(tV2);
      tau.addScaledVector(b.w, -b.c);                       // تخميد
      b.w.addScaledVector(tau, h);
      var sp = b.w.length();
      if (sp > EPS) {
        tV4.copy(b.w).divideScalar(sp);
        tQ3.setFromAxisAngle(tV4, sp * h);
        b.dq.multiply(tQ3).normalize();
      }
      if (b.limit) {
        tE.setFromQuaternion(b.dq, b.order);
        var L = b.limit;
        var x = clamp(tE.x, L.x[0], L.x[1]);
        var y = clamp(tE.y, L.y[0], L.y[1]);
        var z = clamp(tE.z, L.z[0], L.z[1]);
        if (x !== tE.x || y !== tE.y || z !== tE.z) {
          tE.set(x, y, z, b.order);
          b.dq.setFromEuler(tE);
          b.w.multiplyScalar(0.2);
        }
      }
      if (b.maxAngle != null) {
        var ang = 2 * Math.acos(clamp(Math.abs(b.dq.w), 0, 1));
        if (ang > b.maxAngle) {
          tQ3.set(0, 0, 0, 1).slerp(b.dq, b.maxAngle / ang);
          b.dq.copy(tQ3);
          b.w.multiplyScalar(0.2);
        }
      }
    }

    // خطوة فيزياء للمفصل المفصلي (محور واحد)
    function stepHinge(b, h) {
      var tau = b.k * (b.tTheta - b.theta) - b.c * b.thetaW;
      if (b.hang) {
        hangTorque(b, tV2);
        tau += tV2.dot(b.axis);
      }
      b.thetaW += tau * h;
      b.theta += b.thetaW * h;
      if (b.limit) {
        if (b.theta < b.limit.lo) { b.theta = b.limit.lo; b.thetaW = 0; }
        else if (b.theta > b.limit.hi) { b.theta = b.limit.hi; b.thetaW = 0; }
      }
      b.dq.setFromAxisAngle(b.axis, b.theta);
    }

    // حركة تنفّس/تموّج للمفاصل اللي ليها idle
    function applyIdle() {
      for (var i = 0; i < rig.bones.length; i++) {
        var b = rig.bones[i];
        var id = b.idle;
        if (!id) continue;
        var s = Math.sin(rig.time * num(id.speed, 1.5) + num(id.phase, 0));
        if (b.type === 'hinge') {
          b.tTheta = clampTheta(b, b.baseTheta + s * num(id.amp, num(id.x, 0)));
        } else {
          var be = b.baseE || [0, 0, 0];
          tE.set(be[0] + s * num(id.x, 0), be[1] + s * num(id.y, 0), be[2] + s * num(id.z, 0), b.order);
          b.tq.setFromEuler(tE);
        }
      }
    }

    // يدوّر المفصل b بأقل دوران بحيث اتجاه dirLocal (داخل إطاره) يبص لـ wantDir (إحداثيات الرِج)
    function alignBone(b, parentQ, dirLocal, wantDir) {
      var base = new T.Quaternion().copy(parentQ).multiply(b.restQ);
      var cur = base.clone().multiply(b.dq);
      var curDir = dirLocal.clone().applyQuaternion(cur);
      if (curDir.lengthSq() < EPS || wantDir.lengthSq() < EPS) return cur;
      curDir.normalize();
      var qmin = new T.Quaternion().setFromUnitVectors(curDir, wantDir.clone().normalize());
      var fnew = qmin.multiply(cur);
      setTargetFromQuat(b, base.clone().conjugate().multiply(fnew));
      return fnew;
    }

    function tipOf(b, opts) {
      var dir;
      if (opts.tipDir) dir = vecOf(T, opts.tipDir).normalize();
      else dir = b.children.length ? b.children[0].restPos.clone().normalize() : new T.Vector3(0, 1, 0);
      if (dir.lengthSq() < EPS) dir.set(0, 1, 0);
      var len = opts.tipLen != null ? num(opts.tipLen, 0.3) : (b.children.length ? b.children[0].restPos.length() : 0.3);
      return { dir: dir, len: Math.max(1e-4, len) };
    }

    // ===================== الواجهة العامة =====================

    rig.update = function (dt) {
      if (rig._disposed) return;
      dt = clamp(num(dt, 0), 0, MAX_FRAME);
      if (!(dt > 0)) return;
      rig.time += dt;
      applyIdle();
      var n = Math.max(1, Math.ceil(dt / MAX_SUB));
      var h = dt / n;
      for (var s = 0; s < n; s++) {
        refreshFrames();
        for (var i = 0; i < rig.bones.length; i++) {
          var b = rig.bones[i];
          if (b.type === 'hinge') stepHinge(b, h); else stepBall(b, h);
          if (!isFinite(b.dq.w) || !isFinite(b.w.x)) { b.dq.set(0, 0, 0, 1); b.w.set(0, 0, 0); b.theta = 0; b.thetaW = 0; }
        }
      }
      refreshFrames();
      for (var j = 0; j < rig.bones.length; j++) {
        var bb = rig.bones[j];
        bb.obj.quaternion.copy(bb.restQ).multiply(bb.dq);
      }
    };

    rig.setTarget = function (name, v) {
      var b = rig.byName.get(String(name));
      if (!b) return false;
      if (b.type === 'hinge') {
        b.baseTheta = clampTheta(b, num(Array.isArray(v) ? v[0] : v, 0));
        b.tTheta = b.baseTheta;
        return true;
      }
      var e = Array.isArray(v) ? v : [0, 0, 0];
      b.baseE = [num(e[0], 0), num(e[1], 0), num(e[2], 0)];
      tE.set(b.baseE[0], b.baseE[1], b.baseE[2], b.order);
      b.tq.setFromEuler(tE);
      return true;
    };

    rig.impulse = function (name, x, y, z) {
      var b = rig.byName.get(String(name));
      if (!b) return false;
      if (b.type === 'hinge') b.thetaW += num(x, 0) * b.axis.x + num(y, 0) * b.axis.y + num(z, 0) * b.axis.z;
      else b.w.add(tV1.set(num(x, 0), num(y, 0), num(z, 0)));
      return true;
    };

    rig.getRotation = function (name) {
      var b = rig.byName.get(String(name));
      if (!b) return null;
      if (b.type === 'hinge') return [r3(b.axis.x * b.theta), r3(b.axis.y * b.theta), r3(b.axis.z * b.theta)];
      tE.setFromQuaternion(b.dq, b.order);
      return [r3(tE.x), r3(tE.y), r3(tE.z)];
    };

    rig.setGravity = function (v) { rig.gravity.copy(vecOf(T, v)); };

    rig.solveChain = function (names, target, opts) {
      opts = opts || {};
      if (!Array.isArray(names) || !names.length) return null;
      var chain = [];
      for (var i = 0; i < names.length; i++) {
        var b = rig.byName.get(String(names[i]));
        if (!b || (i > 0 && b.parent !== chain[i - 1])) return null;
        chain.push(b);
      }
      var m = chain.length;
      var tgt = vecOf(T, target);
      refreshFrames();
      var tip = tipOf(chain[m - 1], opts);
      var P = [], lens = [], k;
      for (k = 0; k < m; k++) P.push(chain[k]._P.clone());
      for (k = 0; k < m - 1; k++) lens.push(chain[k + 1].restPos.length());
      lens.push(tip.len);
      P.push(chain[m - 1]._P.clone().add(tip.dir.clone().applyQuaternion(chain[m - 1]._Q).multiplyScalar(tip.len)));
      var E = m;
      var root = P[0].clone(), total = 0;
      for (k = 0; k < lens.length; k++) total += lens[k];
      var tol = Math.max(1e-6, num(opts.tolerance, 1e-3));
      if (root.distanceTo(tgt) >= total) {
        var d0 = tgt.clone().sub(root).normalize();
        for (k = 0; k < m; k++) P[k + 1] = P[k].clone().addScaledVector(d0, lens[k]);
      } else {
        var iters = clamp(Math.round(num(opts.iters, 14)), 1, 60);
        for (var it = 0; it < iters; it++) {
          P[E] = tgt.clone();
          for (k = E - 1; k >= 0; k--) {
            var dv = P[k].clone().sub(P[k + 1]).normalize();
            P[k] = P[k + 1].clone().addScaledVector(dv, lens[k]);
          }
          P[0] = root.clone();
          for (k = 0; k < E; k++) {
            var dw = P[k + 1].clone().sub(P[k]).normalize();
            P[k + 1] = P[k].clone().addScaledVector(dw, lens[k]);
          }
          if (P[E].distanceTo(tgt) < tol) break;
        }
      }
      var newQ = [];
      var pq0 = chain[0].parent ? chain[0].parent._Q : I;
      for (k = 0; k < m; k++) {
        var parentQ = k === 0 ? pq0 : newQ[k - 1];
        var dirLocal = (k < m - 1) ? chain[k + 1].restPos.clone() : tip.dir.clone();
        newQ.push(alignBone(chain[k], parentQ, dirLocal, P[k + 1].clone().sub(P[k])));
      }
      var err = P[E].distanceTo(tgt);
      return { reached: err <= Math.max(0.02, tol * 10), error: err };
    };

    rig.endOf = function (names, opts) {
      if (!Array.isArray(names) || !names.length) return null;
      var b = rig.byName.get(String(names[names.length - 1]));
      if (!b) return null;
      refreshFrames();
      var tip = tipOf(b, opts || {});
      return b._P.clone().add(tip.dir.clone().applyQuaternion(b._Q).multiplyScalar(tip.len));
    };

    rig.aim = function (name, target, opts) {
      var b = rig.byName.get(String(name));
      if (!b) return false;
      refreshFrames();
      var want = vecOf(T, target).sub(b._P);
      if (want.lengthSq() < EPS) return false;
      var tip = tipOf(b, opts || {});
      alignBone(b, b.parent ? b.parent._Q : I, tip.dir, want);
      return true;
    };

    // الوضعية كمصفوفة: 4 أرقام لكل مفصل (quaternion). بتتبعت على الأونلاين وتتطبق على رِج مطابق
    rig.poseNames = function () { return rig.bones.map(function (b) { return b.name; }); };
    rig.pose = function () {
      var out = [];
      for (var i = 0; i < rig.bones.length; i++) {
        var q = rig.bones[i].dq;
        out.push(r3(q.x), r3(q.y), r3(q.z), r3(q.w));
      }
      return out;
    };
    rig.applyPose = function (arr, snap) {
      if (!Array.isArray(arr)) return false;
      for (var i = 0; i < rig.bones.length; i++) {
        var o = i * 4;
        if (o + 3 >= arr.length) break;
        var b = rig.bones[i];
        tQ1.set(num(arr[o], 0), num(arr[o + 1], 0), num(arr[o + 2], 0), num(arr[o + 3], 1)).normalize();
        setTargetFromQuat(b, tQ1);
        if (snap) {
          if (b.type === 'hinge') { b.theta = b.tTheta; b.thetaW = 0; b.dq.setFromAxisAngle(b.axis, b.theta); }
          else { b.dq.copy(tQ1); b.w.set(0, 0, 0); }
        }
      }
      return true;
    };

    rig.get = function (name) { var b = rig.byName.get(String(name)); return b ? b.obj : null; };
    rig.has = function (name) { return rig.byName.has(String(name)); };
    rig.names = function () { return rig.bones.map(function (b) { return b.name; }); };

    rig.dispose = function () {
      if (rig._disposed) return;
      rig._disposed = true;
      try { if (rig.root.parent) rig.root.parent.remove(rig.root); } catch (_) {}
      rig._geos.forEach(function (g) { if (g && g.dispose) g.dispose(); });
      rig._mats.forEach(function (m) { if (m && m.dispose) m.dispose(); });
      rig._geos = []; rig._mats = [];
      rig.bones = []; rig.byName.clear();
    };

    return rig;
  }

  // مولّد سلسلة "لسان/ذيل/تنين": كل قطعة مفصل مطاطي وبتتعمل من شكل أسطواني متدرج
  function tentacleSpec(o) {
    o = o || {};
    var n = clamp(Math.round(num(o.segments, 8)), 2, 40);
    var L = num(o.length, 1.2), r0 = num(o.radius, 0.22), r1 = num(o.tipRadius, 0.04);
    var prefix = String(o.prefix || 'tn');
    var type = PRESETS[o.type] ? o.type : 'rubber';
    var segL = L / n, out = [];
    for (var i = 0; i < n; i++) {
      var rt = r0 + (r1 - r0) * (i / n), rb = r0 + (r1 - r0) * ((i + 1) / n);
      out.push({
        name: prefix + i,
        parent: i ? prefix + (i - 1) : (o.parent || null),
        pos: i ? [0, segL, 0] : (o.pos || [0, 0, 0]),
        type: type,
        stiffness: num(o.stiffness, PRESETS[type].k),
        damping: num(o.damping, PRESETS[type].c),
        limit: { x: [-1.2, 1.2], y: [-0.9, 0.9], z: [-1.2, 1.2] },
        hang: num(o.hang, 0),
        shape: {
          geo: 'cylinder', size: [rt, rb, segL * 1.05], pos: [0, segL / 2, 0],
          color: o.color || '#6d2fa8', roughness: 0.35, metalness: 0.05,
          emissive: o.glow || '#000000', emissiveIntensity: num(o.glowIntensity, 0)
        }
      });
    }
    return out;
  }

  return {
    version: VERSION,
    PRESETS: PRESETS,
    createRig: createRig,
    tentacleSpec: tentacleSpec
  };
});
