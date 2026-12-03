/* ===================================================================
   Hawa Video — محرر المشاهد والكات سين (Hawa Video) — v184
   - مشاريع: إنشاء / انضمام. كل مشروع = نسخة معزولة من عالم البناء الحالي
     (أي تعديل جوه الكات سين ما بيأثرش على مشروع البناء)
   - أقسام: كائنات برمجية · كائنات جاهزة · إضافة الكائنات والمؤثرات · الحركات · ملفاتي · الإحداثيات
   - ملفاتي: مكتبة مشتركة لصور/صوت/فيديو داخل المشروع، مربوطة بباراميترز الحركات (نوع file)
   - الريكورد: الوقت واقف. أي تغيير بيتسجل نقطة حمرا (تيليبورت). زرار ➕ key frame أو K بيحط كي تدريجي (مونتاج)
   - كل كائن طبقات: الحركة الأساسية + زمن خاص بيه + ملفات الحركات.
     زر 🌐 عام / 🔒 خاص: الخاص بيتحرك بزمنه هو بس.
   - الحركات: ملفات JSON (مجلدات + ملفات + تلقائي) بتتسحب على صف الكائن في التايم لاين
   - الحفظ: كل مشروع فيديو في مجلده جوه مجلد مشروع البناء: hawa video projects/<اسم المشروع>/ (hawa-video-store.js)
   - المسح من Hawa Video بيشيل الكائن من المشروع بس، وبيتسجّل إنه اتمسح عشان ما يرجعش مع تحديث البناء
   - v166–v168: بارامترات · كاميرا حرة · blur/film/grade
   - v169: مكونات أب/أبناء (local space) · قائمة مشهد + undo · تفعيل من sobj · تلقائي
   - v170: إصلاح تحديد المكونات + سحب PIP + ظهور الأقسام
   - v171: تحديد مكونات + PIP + P.pos
   - v172: P.t() · سحب كاميرا · بارامترات
   - v173: HUD تلقائي · من ملفاتي · سحب كاميرا
   - v174: HUD على عدسة الكاميرا فقط · رفع+كود
   - v175: إصلاح سحب مستطيل الكاميرا (إحداثيات/طبقات) بالكامل
   يعتمد على جسر المحرك window.HawaVideoBridge
   =================================================================== */
(function () {
  'use strict';
  if (window.HawaVideo) return;
  const HV = (window.HawaVideo = {});
  const VB = window.HawaVideoBridge;

  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const MIN_LEN = 10;
  const PLAYER_FILE = 'official_character-hawa_player_original_sobj.js';
  // مؤثرات بصرية تتعمل من العدم جوه Hawa Video (مش بتروح لمشروع البناء)
  const FX = {
    glow:   { n: 'توهج (كرة نابضة)', i: '✨', c: '#fde68a' },
    light:  { n: 'ضوء ملوّن', i: '💡', c: '#fbbf24' },
    sparks: { n: 'شرارات', i: '🎆', c: '#fb7185' },
    ring:   { n: 'موجة حلقية', i: '⭕', c: '#67e8f9' }
  };
  const FX_SHAPES = ['glow', 'light', 'sparks', 'ring'];
  // الأشكال الأساسية اللي تقدر تتركّب منها أي كائن (P.spawn وأجزاء ملف المؤثر)
  const GEO_NAMES = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'ring', 'plane', 'tetra', 'octa', 'icosa'];
  // مرادفات شائعة من الـ AI / المستخدم → الشكل الرسمي
  const FX_SHAPE_ALIAS = {
    spark: 'sparks', sparks: 'sparks', شرارات: 'sparks',
    glow: 'glow', توهج: 'glow', pulse: 'glow', وميض: 'glow', shimmer: 'glow',
    light: 'light', ضوء: 'light', lamp: 'light',
    ring: 'ring', موجة: 'ring', wave: 'ring', ripple: 'ring'
  };
  function normalizeFxShape(s) {
    const k = String(s || '').trim().toLowerCase();
    if (FX_SHAPES.indexOf(k) >= 0) return k;
    if (FX_SHAPE_ALIAS[k]) return FX_SHAPE_ALIAS[k];
    // لو فيه كلمة معروفة جوه النص
    for (const a of Object.keys(FX_SHAPE_ALIAS)) if (k.indexOf(a) >= 0) return FX_SHAPE_ALIAS[a];
    return null;
  }
  // ملف المؤثر (JSON) اللي المستخدم أو الذكاء الاصطناعي بيكتبه: بيتحط على المشهد زي أي كائن
  function fxFileOf(k) {
    k = String(k || '');
    if (k.indexOf('file:') !== 0 || !cur || !Array.isArray(cur.fxFiles)) return null;
    const id = k.slice(5);
    return cur.fxFiles.find(f => f.id === id) || null;
  }
  // ملف الحركة (كيفريمات أو برمجة) مش ملف مؤثر — لو اتحط هنا بيظهر ككرة توهج بالغلط
  function fxIsMovement(j) {
    if (!j || typeof j !== 'object' || j.type === 'code') return false;
    return Array.isArray(j.keys) || (j.duration != null && j.parts == null && j.shape == null);
  }
  // حركة برمجية داخل المؤثر: بتتنفذ لما المؤثر يتحط على المشهد (زي الكود في الطبقات)
  function fxIsCodeMove(j) {
    return !!j && typeof j === 'object' && j.type === 'code' && typeof j.code === 'string' && j.code.trim().length > 0;
  }
  // معلومات الحركة البرمجية لمؤثر (نفس تحليل ملفات الحركات)
  function fxMoveInfo(k) {
    const f = fxFileOf(k); if (!f) return null;
    const info = animInfo(f);
    return info && info.isCode ? info : null;
  }
  // ملف المؤثر ممكن يحمل "parts": قايمة أجزاء بأي شكل أساسي، والكائن بيتركّب منها (بدل الشكل الواحد)
  const FX_MAX_PARTS = 60;
  function numOr(v, d) { return (v !== null && v !== '' && v !== undefined && isFinite(+v)) ? +v : d; }
  function partVec(a, d, lim) {
    if (typeof a === 'number') return [clamp(a, -lim, lim), clamp(a, -lim, lim), clamp(a, -lim, lim)];
    if (!Array.isArray(a)) return d.slice();
    return [0, 1, 2].map(i => clamp(numOr(a[i], d[i]), -lim, lim));
  }
  function fxPartsOf(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(p => p && typeof p === 'object').slice(0, FX_MAX_PARTS).map(p => {
      const g = String(p.geo || p.shape || 'box').trim().toLowerCase();
      const hex = /^#[0-9a-fA-F]{6}$/.test(String(p.color || '')) ? String(p.color) : '#fde68a';
      const scl = typeof p.scl === 'number' ? [p.scl, p.scl, p.scl] : (Array.isArray(p.scl) ? p.scl : [1, 1, 1]);
      return {
        geo: GEO_NAMES.indexOf(g) >= 0 ? g : 'box',             // أي اسم مش معروف = مكعب
        pos: partVec(p.pos, [0, 0, 0], 50),
        rot: partVec(p.rot, [0, 0, 0], 3600),                    // درجات
        scl: [0, 1, 2].map(i => clamp(numOr(scl[i], 1), .01, 20)),
        color: hex,
        opacity: clamp(numOr(p.opacity, 1), 0, 1),
        spin: Array.isArray(p.spin) ? partVec(p.spin, [0, 0, 0], 2000) : null,   // درجة/ثانية
        pulse: clamp(numOr(p.pulse, 0), 0, 1)
      };
    });
  }
  // يقرا ملف المؤثر ويرجّع مواصفاته، أو null لو الـ JSON غلط
  function fxParse(f) {
    let j; try { j = JSON.parse(f.text); } catch (_) { return null; }
    if (!j || typeof j !== 'object') return null;
    // أي شكل حر: مرادف معروف أو الاسم زي ما هو (buildFx بيتعامل مع المجهول)
    const shape = normalizeFxShape(j.shape) || String(j.shape || 'glow').trim().toLowerCase() || 'glow';
    const color = /^#[0-9a-fA-F]{6}$/.test(String(j.color || '')) ? String(j.color) : (FX[shape] ? FX[shape].c : '#fde68a');
    return { shape: shape, color: color, size: clamp(+j.size || 1, .2, 8), speed: clamp(+j.speed || 1, .05, 10), parts: fxPartsOf(j.parts), move: fxIsCodeMove(j), valid: true };
  }
  // مواصفات أي مؤثر (جاهز أو ملف)
  function fxSpecOf(k) {
    const f = fxFileOf(k);
    if (f) return fxParse(f);
    return FX[k] ? { shape: String(k), color: FX[k].c, size: 1, speed: 1, valid: true } : null;
  }
  function fxName(k) { const f = fxFileOf(k); if (f) return f.name; return FX[k] ? FX[k].n : 'مؤثر'; }

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f2 = v => (Math.round((+v || 0) * 100) / 100).toFixed(2);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => Math.random().toString(36).slice(2, 8);
  const r3 = a => [+(+a[0]).toFixed(3), +(+a[1]).toFixed(3), +(+a[2]).toFixed(3)];
  const snapTo = (v, s) => Math.round(v / s) * s;
  function labelW() { return (st && st.labelW) || 230; }

  /* ---------- الحالة ---------- */
  let projects = [];   // كل مشاريع الفيديو
  let cur = null;      // المشروع المفتوح
  let stage = null;    // المسرح ثلاثي الأبعاد
  let PLAYER_DEF = null; // تعريف اللاعب الرسمي (بيتحمّل مرة واحدة)
  const PRE = new Map(); // وضع الكائن قبل بداية التعديل (عشان أول كي فريم يثبت الوضع الأصلي)
  const ANIM_C = new Map(); // كاش تحليل ملفات الحركة
  const st = {
    pane: 'sobj', paneQ: '', tool: 'select', gmode: 'move', armed: null, ghostKey: '', ghostSnap: true,
    sel: [], selKey: null, selComp: null, view: 'all', viewCam: false,
    t: 0, playing: false, recording: false, recStart: 0, loop: false,
    drag: null, animDrag: null, animJust: false, animEdit: null, animFolderSel: '', fxEdit: null,
    orb: { tx: 0, ty: 1, tz: 0, yaw: 0.8, pitch: 0.5, dist: 22 }, copyFmt: 'text', playRate: 1, moveSpeed: 1,
    grpEdit: null, grpFocus: false, scnDragEnd: 0, scnMenu: null
  };
  let pwOn = false, pwState = null, _paneRaf = 0, _pw = null;

  /* ---------- مكونات الكائن (أب / أبناء — local space) ---------- */
  function compsOf(o) { return (o && Array.isArray(o.comps)) ? o.comps : []; }
  function compById(o, cid) { return compsOf(o).find(c => c.id === cid) || null; }
  function newComp(name, extra) {
    return Object.assign({
      id: 'c' + uid(), name: String(name || 'مكون'), shape: 'box', color: '#94a3b8',
      pos: [0, 0.5, 0], rot: [0, 0, 0], scl: [0.4, 0.4, 0.4],
      track: [], layers: [], tl: null, act: 0, mode: 'global', lt: 0, open: false, armed: true
    }, extra || {});
  }
  function ensureComps(o) {
    if (!o) return [];
    if (!Array.isArray(o.comps)) o.comps = [];
    if (!Array.isArray(o.compUndo)) o.compUndo = [];
    return o.comps;
  }
  function TRC(c) { return c.act && c.tl && c.tl[c.act - 1] ? c.tl[c.act - 1].track : (c.track || []); }
  function baseCompVals(c) { return { pos: (c.pos || [0, 0, 0]).slice(), rot: (c.rot || [0, 0, 0]).slice(), scl: (c.scl || [1, 1, 1]).slice() }; }
  function sampleCompAt(c, t) {
    const tr = TRC(c);
    if (tr && tr.length) {
      const s = sampleTrack(tr, t, 'XYZ', false, null);
      if (s) return s;
    }
    return baseCompVals(c);
  }
  function normCompShape(s) {
    s = String(s || 'box').toLowerCase().trim();
    const map = {
      box: 'box', cube: 'box', مكعب: 'box',
      sphere: 'sphere', ball: 'sphere', كرة: 'sphere',
      cylinder: 'cylinder', tube: 'cylinder', أسطوانة: 'cylinder', اسطوانة: 'cylinder',
      cone: 'cone', مخروط: 'cone',
      torus: 'torus', ring: 'torus', حلقة: 'torus',
      plane: 'plane', panel: 'plane', لوحة: 'plane',
      capsule: 'capsule', كبسولة: 'capsule'
    };
    return map[s] || 'box';
  }
  function buildCompMesh(c) {
    const col = /^#[0-9a-fA-F]{6}$/.test(String(c.color || '')) ? c.color : '#94a3b8';
    const sh = normCompShape(c.shape);
    let geo;
    if (sh === 'sphere') geo = new THREE.SphereGeometry(.5, 18, 14);
    else if (sh === 'cylinder') geo = new THREE.CylinderGeometry(.35, .35, 1, 16);
    else if (sh === 'cone') geo = new THREE.ConeGeometry(.4, 1, 16);
    else if (sh === 'torus') geo = new THREE.TorusGeometry(.4, .14, 10, 20);
    else if (sh === 'plane') geo = new THREE.PlaneGeometry(1, 1);
    else if (sh === 'capsule' && typeof THREE.CapsuleGeometry === 'function') geo = new THREE.CapsuleGeometry(.3, .7, 6, 12);
    else if (sh === 'capsule') geo = new THREE.CylinderGeometry(.3, .3, 1, 12);
    else geo = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: col, roughness: .65,
      side: sh === 'plane' ? THREE.DoubleSide : THREE.FrontSide
    }));
    m.name = c.name || c.id;
    m.userData.compId = c.id;
    return m;
  }
  function syncCompMeshes(g, o) {
    if (!g || !o) return;
    let root = g.userData.compRoot;
    if (!root) {
      root = new THREE.Group();
      root.name = '__comps';
      root.userData.isCompRoot = true;
      g.add(root);
      g.userData.compRoot = root;
    }
    const want = new Set(compsOf(o).map(c => c.id));
    for (let i = root.children.length - 1; i >= 0; i--) {
      const ch = root.children[i];
      if (ch.userData && ch.userData.compId && !want.has(ch.userData.compId)) root.remove(ch);
    }
    const map = g.userData.compMap || (g.userData.compMap = new Map());
    map.clear();
    for (const c of compsOf(o)) {
      if (c.kind === 'node') continue;
      let ch = root.children.find(x => x.userData && x.userData.compId === c.id);
      const wantShape = normCompShape(c.shape);
      const wantCol = /^#[0-9a-fA-F]{6}$/.test(String(c.color || '')) ? c.color : '#94a3b8';
      // لو الشكل أو اللون اتغيّر: ابنِ الـ mesh من جديد (عشان متفضلش مكعبات قديمة)
      if (ch && (ch.userData._shape !== wantShape || ch.userData._color !== wantCol)) {
        root.remove(ch);
        ch = null;
      }
      if (!ch) {
        ch = new THREE.Group();
        ch.userData.compId = c.id;
        ch.userData.oid = o.id;
        ch.userData._shape = wantShape;
        ch.userData._color = wantCol;
        ch.add(buildCompMesh(c));
        // مساعد pick شفاف أكبر شوية عشان الكليك على الجناح يمسك حتى لو الـ mesh رفيع
        const helper = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 1.15, 1.15),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, depthWrite: false })
        );
        helper.userData.__compPick = true;
        helper.userData.compId = c.id;
        helper.userData.oid = o.id;
        ch.add(helper);
        root.add(ch);
      }
      ch.userData.oid = o.id;
      ch.userData.compId = c.id;
      ch.traverse(n => {
        n.userData.oid = o.id;
        n.userData.compId = c.id;
        if (n.isMesh) n.raycast = THREE.Mesh.prototype.raycast;
      });
      map.set(c.id, ch);
    }
    // عطّل raycast على الـ mesh الأصلي + أي proxy عام لما فيه مكونات
    const hasComps = compsOf(o).length > 0;
    g.traverse(n => {
      if (!n.isMesh) return;
      if (n.userData && n.userData.compId) return;
      if (n.userData && n.userData.__compPick) return;
      if (hasComps) {
        n.userData._hadRaycast = true;
        n.raycast = emptyRaycast;
      } else if (n.userData && n.userData._hadRaycast) {
        n.raycast = THREE.Mesh.prototype.raycast;
        delete n.userData._hadRaycast;
      }
    });
  }
  function emptyRaycast() {}
  function applyCompXf(g, o, t) {
    if (!g || !o) return;
    syncCompMeshes(g, o);
    const map = g.userData.compMap;
    if (!map) return;
    // أثناء سحب المكون: استخدم القيم الحية (pos/rot/scl) مش العينة من التراك
    const draggingComp = st.drag && (st.drag.type === 'xf' || st.drag.type === 'gz') && st.selComp && st.selComp.oid === o.id;
    for (const c of compsOf(o)) {
      const ch = map.get(c.id);
      if (!ch) continue;
      let tt = t;
      if (c.mode === 'private') tt = c.lt || 0;
      else tt = timeOf(o);
      let vv;
      if (draggingComp && st.selComp.cid === c.id) {
        vv = { pos: (c.pos || [0, 0, 0]).slice(), rot: (c.rot || [0, 0, 0]).slice(), scl: (c.scl || [1, 1, 1]).slice() };
      } else {
        vv = sampleCompAt(c, tt);
      }
      ch.position.set(vv.pos[0], vv.pos[1], vv.pos[2]);
      ch.rotation.set(vv.rot[0] * D2R, vv.rot[1] * D2R, vv.rot[2] * D2R);
      ch.scale.set(vv.scl[0], vv.scl[1], vv.scl[2]);
    }
  }
  function pushCompUndo(o, c) {
    ensureComps(o);
    o.compUndo.push(JSON.parse(JSON.stringify(c)));
    if (o.compUndo.length > 30) o.compUndo.shift();
  }
  function undoComp(o) {
    if (!o || !o.compUndo || !o.compUndo.length) return false;
    const c = o.compUndo.pop();
    ensureComps(o).push(c);
    return true;
  }
  function deleteComp(o, cid) {
    const c = compById(o, cid);
    if (!c) return false;
    pushCompUndo(o, c);
    o.comps = compsOf(o).filter(x => x.id !== cid);
    if (st.selComp && st.selComp.oid === o.id && st.selComp.cid === cid) st.selComp = null;
    return true;
  }
  function parseComponentsPayload(textOrObj) {
    let parsed = textOrObj;
    if (typeof textOrObj === 'string') {
      const text = String(textOrObj || '').trim();
      if (!text) return null;
      try { parsed = JSON.parse(text); } catch (_) {
        const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (m) try { parsed = JSON.parse(m[0]); } catch (__) { return null; }
        else return null;
      }
    }
    if (!parsed || typeof parsed !== 'object') return null;
    if (Array.isArray(parsed) && parsed.length && (parsed[0].name || parsed[0].label || parsed[0].shape || parsed[0].pos)) {
      return [{ type: 'components', comps: parsed }];
    }
    if (Array.isArray(parsed)) return parsed;
    if (parsed.comps || parsed.components || parsed.type === 'components' || parsed.type === 'comps') return [parsed];
    if (parsed.data && (parsed.data.comps || parsed.data.components)) return [parsed.data];
    return [parsed];
  }
  function addCompFromRaw(o, raw) {
    if (!raw || !o) return false;
    const scl = Array.isArray(raw.scl) ? raw.scl.map(Number)
      : (Array.isArray(raw.scale) ? raw.scale.map(Number)
        : (raw.size != null ? [+raw.size, +raw.size, +raw.size] : [0.4, 0.4, 0.4]));
    const c = newComp(raw.name || raw.label || 'مكون', {
      shape: normCompShape(raw.shape || raw.type || 'box'),
      color: /^#[0-9a-fA-F]{6}$/.test(String(raw.color || '')) ? String(raw.color) : '#94a3b8',
      pos: Array.isArray(raw.pos) ? raw.pos.map(Number) : (Array.isArray(raw.position) ? raw.position.map(Number) : [0, 0.5, 0]),
      rot: Array.isArray(raw.rot) ? raw.rot.map(Number) : (Array.isArray(raw.rotation) ? raw.rotation.map(Number) : [0, 0, 0]),
      scl: scl
    });
    if (raw.id) c.id = String(raw.id);
    ensureComps(o).push(c);
    return true;
  }
  // تفعيل الكائن البرمجي = أجزاؤه الحقيقية نفسها (نفس الشكل). الملف بيغيّر pos/rot/scl بالاسم بس، ومبيضيفش أشكال بدل الأجزاء.
  function ensureRealParts(o) {
    if (!o || o.kind !== 'sobj') return false;
    if (!compsOf(o).some(c => c.kind === 'node')) o.comps = nodeCompsFrom(o);
    return compsOf(o).some(c => c.kind === 'node');
  }
  function applyRealXf(o, raw) {
    if (!raw || typeof raw !== 'object') return false;
    const nm = String(raw.name || raw.label || raw.part || '').trim();
    if (!nm) return false;
    const c = compsOf(o).find(x => x.kind === 'node' && (x.name === nm || x.nodeName === nm));
    if (!c) return false;
    if (Array.isArray(raw.pos)) c.pos = raw.pos.map(Number);
    if (Array.isArray(raw.rot)) c.rot = raw.rot.map(Number);
    if (Array.isArray(raw.scl)) c.scl = raw.scl.map(Number);
    return true;
  }
  function applyComponentsFile(parsed, targetO, opts) {
    const list = parseComponentsPayload(parsed);
    if (!list || !list.length) return 0;
    const replace = !opts || opts.replace !== false; // افتراضي: استبدال المكونات القديمة مش تكديس مكعبات
    let done = 0;
    const touched = new Set();
    for (const it of list) {
      if (!it || typeof it !== 'object') continue;
      if ((it.name || it.label || it.shape) && !it.comps && !it.components && it.type !== 'components' && it.type !== 'comps') {
        if (targetO && targetO.kind === 'sobj') { if (ensureRealParts(targetO) && applyRealXf(targetO, it)) { done++; targetO.compOpen = true; } continue; }
        if (targetO && targetO.kind !== 'camera') {
          if (replace && !touched.has(targetO.id)) { targetO.comps = []; touched.add(targetO.id); }
          if (addCompFromRaw(targetO, it)) { done++; targetO.compOpen = true; }
        }
        continue;
      }
      if (it.type && it.type !== 'components' && it.type !== 'comps' && !it.comps && !it.components) continue;
      let o = targetO;
      if (!o && cur) {
        const name = it.target || it.targetId || it.name;
        o = cur.objs.find(x => (it.targetId && x.id === it.targetId) || (name && (x.name === name || x.label === name)));
      }
      if (!o || o.kind === 'camera') continue;
      const comps = Array.isArray(it.comps) ? it.comps : (Array.isArray(it.components) ? it.components : []);
      if (o.kind === 'sobj') {
        if (ensureRealParts(o)) { for (const raw of comps) if (applyRealXf(o, raw)) done++; o.compOpen = true; }
        continue;
      }
      if (replace && !touched.has(o.id)) { o.comps = []; touched.add(o.id); }
      ensureComps(o);
      for (const raw of comps) if (addCompFromRaw(o, raw)) done++;
      o.compOpen = true;
    }
    return done;
  }
  function activateCompsForSdef(sid, payload) {
    const d = sdefById(sid);
    const list = parseComponentsPayload(payload);
    if (!list) return { n: 0, msg: 'الكود مش JSON صالح' };
    if (d) {
      try {
        // نسخة عميقة عشان التفعيل التاني يلاقي نفس الكود
        d._hawaComps = JSON.parse(JSON.stringify(list));
        if (typeof HawaEngineBridge !== 'undefined' && HawaEngineBridge.markSdefDirty) {
          try { HawaEngineBridge.markSdefDirty(sid); } catch (_) {}
        }
      } catch (_) { d._hawaComps = list; }
    }
    let n = 0;
    if (cur && d && !cur.objs.some(o => o.kind === 'sobj' && String(o.key) === String(sid))) {
      // تلقائي: الكائن مش في المشهد → بينزل نسخة منه بأجزائه الحقيقية عند الكاميرا
      try { addObject('sobj', sid, [st.orb.tx || 0, 0, st.orb.tz || 0]); } catch (_) {}
    }
    if (cur) {
      for (const o of cur.objs) {
        if (o.kind === 'sobj' && String(o.key) === String(sid)) n += applyComponentsFile(list, o);
      }
    }
    if (!n && cur) n = applyComponentsFile(list, null);
    return { n: n, def: d, msg: n ? ('✔ اتفعّل ' + n + ' مكون') : (d ? '✔ اتحفظت على التعريف — حط الكائن في المشهد عشان تظهر' : '⚠ مفيش هدف') };
  }
  function closeCompActivateWin() {
    const w = $('#hvCompAct');
    if (w) { w.hidden = true; w.innerHTML = ''; }
    st.compActSid = null;
  }
  function openCompActivateWin(sid) {
    const d = sdefById(sid);
    if (!d) { tip('الكائن البرمجي مش موجود'); return; }
    st.compActSid = String(sid);
    let w = $('#hvCompAct');
    if (!w) {
      w = document.createElement('div');
      w.id = 'hvCompAct';
      w.className = 'hv-compact';
      document.body.appendChild(w);
    }
    let sample = '{\n  "type": "components",\n  "target": "' + (d.name || '') + '",\n  "comps": [\n    { "name": "جسم", "shape": "cylinder", "pos": [0, 0.9, 0], "scl": [0.55, 1.1, 0.4], "color": "#94a3b8" },\n    { "name": "رأس", "shape": "sphere", "pos": [0, 1.7, 0], "scl": [0.32, 0.32, 0.32], "color": "#fbbf24" },\n    { "name": "ذراع", "shape": "cylinder", "pos": [0.5, 1.05, 0], "rot": [0, 0, 20], "scl": [0.14, 0.5, 0.14], "color": "#cbd5e1" }\n  ]\n}';
    // لو فيه مكونات محفوظة على التعريف — اعرضها عشان التفعيل التاني يحافظ على نفس الكود
    if (d._hawaComps && d._hawaComps.length) {
      try {
        const payload = d._hawaComps.length === 1 && d._hawaComps[0].type === 'components'
          ? d._hawaComps[0]
          : { type: 'components', target: d.name || '', comps: (d._hawaComps[0] && d._hawaComps[0].comps) ? d._hawaComps[0].comps : d._hawaComps };
        // لو الشكل مصفوفة مكونات خام
        if (Array.isArray(d._hawaComps) && d._hawaComps[0] && d._hawaComps[0].shape) {
          sample = JSON.stringify({ type: 'components', target: d.name || '', comps: d._hawaComps }, null, 2);
        } else {
          sample = JSON.stringify(payload, null, 2);
        }
      } catch (_) {}
    }
    w.hidden = false;
    w.innerHTML = '<div class="hv-compact-card">'
      + '<div class="hv-compact-head"><b>⬆ تفعيل مكونات: ' + esc(d.name) + '</b>'
      + '<button type="button" class="hv-btn" data-a="compActClose">✕</button></div>'

      + '<textarea class="hv-input hv-compact-ta" id="hvCompActTa" rows="12" placeholder="الصق أو اكتب JSON هنا...">' + esc(sample) + '</textarea>'
      + '<div class="hv-compact-actions">'
      + '<label class="hv-btn hv-upl">📂 رفع ملف<input type="file" hidden accept=".json,.txt,.js,.hawa,.comp,application/json,text/plain" id="hvCompActFile"></label>'
      + '<button type="button" class="hv-btn" data-a="compActTpl">🤖 قالب AI</button>'
      + '<button type="button" class="hv-btn" data-a="compActClear">مسح</button>'
      + '<button type="button" class="hv-btn pri" data-a="compActApply">✔ تفعيل</button>'
      + '</div></div>';
    const file = w.querySelector('#hvCompActFile');
    if (file) {
      file.onchange = () => {
        const f = file.files && file.files[0];
        file.value = '';
        if (!f) return;
        const fr = new FileReader();
        fr.onload = () => {
          const ta = $('#hvCompActTa');
          if (ta) ta.value = String(fr.result || '');
          tip('✔ اتحمل الملف — راجع واضغط تفعيل');
        };
        fr.readAsText(f);
      };
    }
    if (!w._boundAct) {
      w._boundAct = 1;
      w.addEventListener('click', e => {
        const t = e.target.closest('[data-a]');
        if (!t) return;
        const a = t.dataset.a;
        if (a === 'compActClose') { closeCompActivateWin(); return; }
        if (a === 'compActClear') { const ta = $('#hvCompActTa'); if (ta) ta.value = ''; return; }
        if (a === 'compActTpl') {
          const sid = st.compActSid; const d = sdefById(sid);
          if (!d) return;
          downloadText([
            'هذا ملف توجيهات لتفعيل مكونات كائن برمجي في Hawa Video.',
            'المطلوب: رجّع JSON فقط (بدون كلام حواليه):',
            '{ "type":"components", "target":"' + d.name + '", "comps":[',
            '  { "name":"جسم", "shape":"cylinder", "pos":[0,0.9,0], "scl":[0.6,1.2,0.4], "color":"#94a3b8" },',
            '  { "name":"رأس", "shape":"sphere", "pos":[0,1.7,0], "scl":[0.35,0.35,0.35], "color":"#fbbf24" }',
            ']}',
            '',
            'قواعد صارمة:',
            '- shape المسموح: box | sphere | cylinder | cone | torus | plane | capsule (ممنوع تعتمد على box لكل حاجة).',
            '- فكّك شكل الكائن من الكود تحت لأجزاء منطقية (جسم/رأس/ذراع/رجل/شاشة...) بأحجام ونِسَب واقعية.',
            '- pos/rot/scl محلية نسبةً لأصل الكائن (مش عالم). rot بالدرجات.',
            '- لو في شاشة/تلفزيون/لوحة: shape:"plane" مع حجم مناسب.',
            '- ممنوع ترجع حركة أو P.spawn أو HUD — المكونات فقط.',
            '- رجّع JSON واحد type:components يغطي الشكل كامل (مش مكعب واحد).',
            '',
            '=== تعريف الكائن ===', d.name,
            '```js', d.code || '', '```'
          ].join('\n'), 'hawa-comps-' + (d.name || d.id).replace(/[^\w\u0600-\u06FF-]+/g, '_') + '.txt');
          tip('⬇ قالب AI جاهز');
          return;
        }
        if (a === 'compActApply') {
          const sid = st.compActSid; const ta = $('#hvCompActTa');
          if (!sid || !ta) return;
          const r = activateCompsForSdef(sid, ta.value);
          tip(r.msg);
          if (r.n || (r.def && parseComponentsPayload(ta.value))) {
            touch(); evalObjects(); renderTL(); renderScenes(); renderPane();
            if (r.n) closeCompActivateWin();
          }
        }
      });
    }
  }

  function fmtT(t) {
    t = Math.max(0, +t || 0);
    const m = Math.floor(t / 60), s = t - m * 60;
    return String(m).padStart(2, '0') + ':' + s.toFixed(2).padStart(5, '0');
  }
  function tip(msg) { try { HawaEngineBridge.tip(msg); } catch (_) {} }
  function hint(msg) { const h = $('#hvHint'); if (h) h.textContent = msg || ''; }
  // التغيير في Hawa Video بيتحفظ بس (videoChg). ما بينادیش chg() بتاعة البناء عشان ما يلمسش البناء
  function touch() {
    clearTimeout(touch._t);
    touch._t = setTimeout(() => { try { HawaEngineBridge.videoChg(); } catch (_) {} }, 250);
    try { vhSchedule(); } catch (_) {}
  }
  /* ---------- v255: تراجع / تقديم خطوة-بخطوة (حتى أثناء الريكورد) ----------
     v247 كان: لقطة كاملة بعد كل تعديل.
     v248: جلسة الريكورد = خطوة واحدة (كانت بتمسح كل النقط الحمرا بتراجع واحد).
     v255: لقطات أثناء الريكورد بـ debounce — التراجع يرجع آخر تعديل/نقطة مش كل التسجيل.
     الأصل v247: تراجع / تقديم في Hawa Video ----------
     لقطة كاملة من المشروع المفتوح (من غير ui = الوقت/الكاميرا) بعد كل تعديل، ومقارنتها بالنص الكامل،
     ورسالة بتوصف العملية: تحريك / لف / تكبير / كي فريم / بارامتر ملف / إضافة / حذف ... */
  const VH = { undo: [], redo: [], last: null, timer: 0, busy: false, max: 60, ready: false };
  function vhSnap() {
    if (!cur) return null;
    const ui = cur.ui; cur.ui = undefined;
    let s = null;
    try {
      s = JSON.stringify(cur, function (k, v) {
        if (k === 'ui' || k === 'dirty' || (k && String(k).charAt(0) === '_')) return undefined;
        return v;
      });
    } catch (_) {}
    cur.ui = ui;
    return s;
  }
  function vhObjCount(snap) {
    try { return ((JSON.parse(snap) || {}).objs || []).length; } catch (_) { return 0; }
  }
  /* بعد فتح المشروع: ثبّت نقطة البداية بعد الاستقرار — وممنوع تراجع يمسح المشروع */
  function vhReset() {
    clearTimeout(VH.timer);
    VH.undo = []; VH.redo = []; VH.last = null; VH.ready = false; VH.busy = false;
    if (cur) {
      VH.timer = setTimeout(function () {
        VH.ready = true;
        VH.last = vhSnap();
        vhUi();
      }, 700);
    }
    vhUi();
  }
  function vhSchedule() {
    // v255: أثناء الريكورد كمان بنسجّل لقطات — عشان التراجع يرجع خطوة مش كل النقط الحمرا
    if (VH.busy || !cur || !VH.ready) return;
    clearTimeout(VH.timer);
    // سحب مستمر أثناء التسجيل = خطوة واحدة؛ كل توقف = خطوة منفصلة
    const delay = (st && st.recording) ? 420 : 280;
    VH.timer = setTimeout(vhCommit, delay);
  }
  function vhKeys(a, b) {
    const out = [], ks = new Set(Object.keys(a || {}).concat(Object.keys(b || {})));
    for (const k of ks) if (JSON.stringify((a || {})[k]) !== JSON.stringify((b || {})[k])) out.push(k);
    return out;
  }
  function vhName(o) { return (o && (o.name || o.label)) || 'كائن'; }
  function vhNames(list) { return list.length === 1 ? vhName(list[0]) : list.length + ' كائنات'; }
  function vhDescribe(sa, sb) {
    const A = JSON.parse(sa), B = JSON.parse(sb);
    const ma = new Map((A.objs || []).map(o => [o.id, o])), mb = new Map((B.objs || []).map(o => [o.id, o]));
    const added = [...mb.values()].filter(o => !ma.has(o.id)), removed = [...ma.values()].filter(o => !mb.has(o.id));
    if (added.length) return { kind: 'add', what: vhNames(added) };
    if (removed.length) return { kind: 'del', what: vhNames(removed) };
    const changed = [];
    for (const [id, o] of mb) { const p = ma.get(id); if (p && JSON.stringify(p) !== JSON.stringify(o)) changed.push({ o, p, keys: vhKeys(p, o) }); }
    if (changed.length) {
      const keys = new Set(); changed.forEach(c => c.keys.forEach(k => { if (k !== 'dirty' && k !== 'edited' && k !== 'basePose') keys.add(k); }));
      const only = l => keys.size > 0 && [...keys].every(k => l.indexOf(k) >= 0);
      let kind = 'edit', detail = '';
      if (only(['pos'])) kind = 'move';
      else if (only(['rot'])) kind = 'rotate';
      else if (only(['scl'])) kind = 'scale';
      else if (only(['pos', 'rot', 'scl'])) kind = 'transform';
      else if (keys.has('track')) kind = 'keys';
      else if (only(['name'])) kind = 'rename';
      else if (only(['p']) || keys.has('p')) { kind = 'param'; const ks = vhKeys(changed[0].p.p, changed[0].o.p); detail = ks.slice(0, 3).join('، '); }
      return { kind, what: vhNames(changed.map(c => c.o)), detail };
    }
    // ملفات (sdefs محلية) وبارامتراتها
    const fa = A.sdefs || [], fb = B.sdefs || [];
    const fn = x => 'ملف ' + ((x && x.name) || 'برمجة');
    const nf = fb.find(x => !fa.some(y => y.id === x.id)); if (nf) return { kind: 'add', what: fn(nf) };
    const df = fa.find(x => !fb.some(y => y.id === x.id)); if (df) return { kind: 'del', what: fn(df) };
    for (const x of fb) {
      const y = fa.find(z => z.id === x.id);
      if (!y || JSON.stringify(y) === JSON.stringify(x)) continue;
      const ks = vhKeys(y, x);
      if (ks.length && ks.every(k => k === 'p')) return { kind: 'param', what: fn(x), detail: vhKeys(y.p, x.p).slice(0, 3).join('، ') };
      if (ks.includes('code')) return { kind: 'code', what: fn(x) };
      return { kind: 'edit', what: fn(x) };
    }
    if (A.len !== B.len) return { kind: 'edit', what: 'مدة المشهد' };
    const top = vhKeys(A, B).filter(k => k !== 'ui');
    const names = { anims: 'الحركات', hud: 'الواجهة (HUD)', world: 'العالم', groups: 'المجموعات', places: 'الأماكن', mediaFiles: 'الملفات', fxFiles: 'المؤثرات', order: 'ترتيب الكائنات', name: 'اسم المشروع' };
    return { kind: 'edit', what: (top[0] && names[top[0]]) || 'المشروع' };
  }
  function vhMsg(i, dir) {
    const w = '«' + i.what + '»', d = i.detail ? ' (' + i.detail + ')' : '', u = dir === 'undo';
    switch (i.kind) {
      case 'add': return u ? '↩ تم حذف ' + w + ' (تراجع عن الإضافة)' : '↪ تمت إعادة إضافة ' + w;
      case 'del': return u ? '↩ تم استرجاع ' + w : '↪ تمت إعادة حذف ' + w;
      case 'move': return u ? '↩ تم إرجاع ' + w + ' لمكانه السابق' : '↪ تمت إعادة تحريك ' + w;
      case 'rotate': return u ? '↩ تم إرجاع دوران ' + w : '↪ تمت إعادة تدوير ' + w;
      case 'scale': return u ? '↩ تم إرجاع حجم ' + w : '↪ تمت إعادة تغيير حجم ' + w;
      case 'transform': return u ? '↩ تم إرجاع مكان/دوران/حجم ' + w : '↪ تمت إعادة تعديل مكان/دوران/حجم ' + w;
      case 'keys': return u ? '↩ تم التراجع عن تعديل حركة/كي فريم ' + w : '↪ تمت إعادة تعديل حركة/كي فريم ' + w;
      case 'param': return u ? '↩ تم التراجع عن تعديل بارامتر ' + w + d : '↪ تمت إعادة تعديل بارامتر ' + w + d;
      case 'code': return u ? '↩ تم التراجع عن تعديل كود ' + w : '↪ تمت إعادة تعديل كود ' + w;
      case 'rename': return u ? '↩ تم التراجع عن تغيير اسم ' + w : '↪ تمت إعادة تغيير اسم ' + w;
      default: return u ? '↩ تم التراجع عن تعديل ' + w : '↪ تمت إعادة تعديل ' + w;
    }
  }
  function vhCommit() {
    VH.timer = 0;
    if (VH.busy || !cur || !VH.ready) return;
    const s = vhSnap(); if (!s) return;
    if (VH.last == null) { VH.last = s; vhUi(); return; }
    if (VH.last === s) return;
    // حماية: متسجلش قفزة بتمسح كل الكائنات كأنها تعديل عادي
    try {
      const n0 = vhObjCount(VH.last), n1 = vhObjCount(s);
      if (n0 >= 2 && n1 === 0) { console.warn('vhCommit blocked empty project snap'); return; }
    } catch (_) {}
    let info; try { info = vhDescribe(VH.last, s); } catch (_) { info = { kind: 'edit', what: 'المشروع' }; }
    VH.undo.push({ info: info, st: VH.last });
    if (VH.undo.length > VH.max) VH.undo.shift();
    VH.redo = [];
    VH.last = s;
    vhUi();
  }
  function vhApply(snap, info, dir) {
    if (!cur || !snap) return;
    // حماية احترافية: متطبقش لقطة فاضية وتمسح المشهد
    try {
      const nSnap = vhObjCount(snap);
      const nCur = (cur.objs || []).length;
      if (nSnap === 0 && nCur >= 2 && !(info && info.kind === 'del')) {
        tip('⚠ تم منع تراجع كان هيمسح المشهد كله');
        return;
      }
    } catch (_) {}
    VH.busy = true; clearTimeout(VH.timer);
    try {
      const p = JSON.parse(snap);
      if (!p || typeof p !== 'object' || !Array.isArray(p.objs)) {
        tip('⚠ لقطة تراجع غير صالحة');
        return;
      }
      const ui = cur.ui;
      // استبدال آمن للحقول الأساسية بدل مسح كل المفاتيح
      const keepUi = ui || {};
      cur.objs = p.objs || [];
      cur.anims = Array.isArray(p.anims) ? p.anims : (cur.anims || []);
      cur.fxFiles = Array.isArray(p.fxFiles) ? p.fxFiles : (cur.fxFiles || []);
      cur.mediaFiles = Array.isArray(p.mediaFiles) ? p.mediaFiles : (cur.mediaFiles || []);
      cur.hud = Array.isArray(p.hud) ? p.hud : (cur.hud || []);
      cur.places = Array.isArray(p.places) ? p.places : (cur.places || []);
      cur.groups = Array.isArray(p.groups) ? p.groups : (cur.groups || []);
      cur.order = Array.isArray(p.order) ? p.order : (cur.order || []);
      cur.world = (p.world && typeof p.world === 'object') ? p.world : (cur.world || { atmos: null });
      cur.len = p.len != null ? p.len : cur.len;
      cur.zoom = p.zoom != null ? p.zoom : cur.zoom;
      cur.name = p.name != null ? p.name : cur.name;
      cur.animFolders = Array.isArray(p.animFolders) ? p.animFolders : (cur.animFolders || ['عام']);
      cur.delSrc = Array.isArray(p.delSrc) ? p.delSrc : (cur.delSrc || []);
      cur.pick = Array.isArray(p.pick) ? p.pick : (cur.pick || []);
      cur.nid = p.nid != null ? p.nid : cur.nid;
      cur.hueN = p.hueN != null ? p.hueN : cur.hueN;
      cur.ui = keepUi;
      const ids = new Set((cur.objs || []).map(o => o.id));
      st.sel = (st.sel || []).filter(id => ids.has(id));
      if (st.selKey && st.selKey.oid && !ids.has(st.selKey.oid)) st.selKey = null;
      st.selComp = null;
      clearStageGroups();
      syncGroups();
      applyWorld();
      setT(clamp(st.t, 0, cur.len));
      renderDock(); renderTL(); renderPane(); syncXfPanel();
      try { HawaEngineBridge.videoChg(); } catch (_) {}
      VH.last = vhSnap();
    } catch (e) { console.warn('hv hist apply', e); tip('⚠ فشل تطبيق التراجع'); }
    finally { VH.busy = false; }
    tip(vhMsg(info, dir));
    vhUi();
  }
  function vhFlushPending() {
    if (VH.timer) { clearTimeout(VH.timer); VH.timer = 0; vhCommit(); }
  }
  function vhUndo() {
    if (!cur || !VH.ready) return;
    vhFlushPending();
    const it = VH.undo.pop();
    if (!it) { tip('لا يوجد شيء للتراجع'); return; }
    const curSnap = VH.last || vhSnap();
    VH.redo.push({ info: it.info, st: curSnap });
    vhApply(it.st, it.info, 'undo');
  }
  function vhRedo() {
    if (!cur || !VH.ready) return;
    vhFlushPending();
    const it = VH.redo.pop();
    if (!it) { tip('لا يوجد شيء للتقديم'); return; }
    const curSnap = VH.last || vhSnap();
    VH.undo.push({ info: it.info, st: curSnap });
    vhApply(it.st, it.info, 'redo');
  }
  function vhUi() {
    const u = VH.undo[VH.undo.length - 1], r = VH.redo[VH.redo.length - 1];
    const bu = $('#hvUndo'), br = $('#hvRedo');
    if (bu) { bu.disabled = !u; bu.title = u ? 'تراجع (Ctrl+Z) — ' + vhMsg(u.info, 'undo').replace(/^[↩↪]\s*/, '') : 'تراجع (Ctrl+Z) — لا يوجد شيء'; }
    if (br) { br.disabled = !r; br.title = r ? 'تقديم (Ctrl+Y) — ' + vhMsg(r.info, 'redo').replace(/^[↩↪]\s*/, '') : 'تقديم (Ctrl+Y) — لا يوجد شيء'; }
  }

  let _tlRaf = 0;
  function scheduleTL() {
    if (_tlRaf) return;
    _tlRaf = requestAnimationFrame(() => { _tlRaf = 0; renderTL(); });
  }

  /* ---------- مشاريع ---------- */
  function mkProject(name) {
    // sdefs: كائنات برمجية خاصة بمشروع Hawa Video فقط — مش بتتأثر ولا بتأثر على عالم البناء
    let localSdefs = [];
    try {
      const src = (VB && VB.sdefs) ? (VB.sdefs() || []) : [];
      localSdefs = src.map(d => {
        const c = JSON.parse(JSON.stringify(d));
        c.id = 'vs' + uid();
        c._fromBuild = d.id; // مرجع اختياري للعرض
        return c;
      });
    } catch (_) { localSdefs = []; }
    return {
      id: 'v' + uid(), name: name, len: MIN_LEN, nid: 1, zoom: 80, created: Date.now(), scenario: '',
      animFolders: ['عام'], anims: [], fxFiles: [], mediaFiles: [], delSrc: [], world: { atmos: null }, places: [], hud: [], groups: [], pick: [], order: [], hueN: 0, ui: {},
      sdefs: localSdefs,
      objs: [{ id: 'cam', kind: 'camera', label: 'الكاميرا', name: '📷 الكاميرا', key: '', pos: [0, 2.5, 9], rot: [-12, 0, 0], scl: [1, 1, 1], track: [], armed: true, mode: 'global', lt: 0, open: false, layers: [], src: null, edited: false, color: null }]
    };
  }
  function oById(id) { return cur ? (cur.objs.find(o => o.id === id) || null) : null; }
  /* ---------- ألوان الصفوف: كل كائن له درجة لون ثابتة (hue) محفوظة في المشروع ---------- */
  function hueOf(o) {
    if (!o) return 200;
    if (o.kind === 'camera') return 28;
    if (typeof o.hue === 'number' && isFinite(o.hue)) return ((o.hue % 360) + 360) % 360;
    let h = 0; for (const ch of String(o.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return h % 360;
  }
  // زاوية الذهب: كل كائن جديد بياخد لون بعيد عن اللي قبله، ومحفوظ في المشروع
  function assignHue(p, o) {
    if (o.kind === 'camera') return;
    if (typeof o.hue === 'number' && isFinite(o.hue)) return;
    const n = +p.hueN || 0;
    o.hue = Math.round((n * 137.508 + 200) % 360);
    p.hueN = n + 1;
  }
  /* ---------- مجموعات المشهد (أب / ابن) — نفس فكرة مجموعات البناء ----------
     المجموعة: { id, name, parent (مجموعة أب أو null), open }
     الكائن: o.grp = id المجموعة (أو null = في الجذر). الكاميرا دايماً في الجذر.
     أي مرجع مكسور أو دورة بيتصلّح عند التحميل (ensureGroups) */
  function grpById(id) { return (cur && Array.isArray(cur.groups)) ? (cur.groups.find(g => g.id === id) || null) : null; }
  function gParentOf(g) { return (g && g.parent != null && g.parent !== g.id && grpById(g.parent)) ? g.parent : null; }
  function oGrpOf(o) { return (o && o.kind !== 'camera' && o.grp != null && grpById(o.grp)) ? o.grp : null; }
  // هل حط المجموعة gid جوه parentId هيعمل دورة؟ (parentId نفسه جوه gid أو ابن ليه)
  function grpWouldCycle(gid, parentId) {
    let c = parentId, n = 0;
    while (c != null && n++ < 500) { if (c === gid) return true; const g = grpById(c); c = g ? gParentOf(g) : null; }
    return false;
  }
  // كل الكائنات اللي جوه المجموعة (بما فيها اللي جوه مجموعات ابن). الكاميرا مش بتدخل
  function grpMembers(gid) {
    const ids = new Set([gid]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const g of cur.groups) if (!ids.has(g.id) && gParentOf(g) != null && ids.has(gParentOf(g))) { ids.add(g.id); grew = true; }
    }
    return cur.objs.filter(o => oGrpOf(o) != null && ids.has(oGrpOf(o)));
  }
  // سلسلة المجموعات من المجموعة دي لفوق (عشان نفتحها كلها)
  function grpChain(gid) {
    const out = []; let c = gid, n = 0;
    while (c != null && n++ < 500) { const g = grpById(c); if (!g) break; out.push(g); c = gParentOf(g); }
    return out;
  }
  // تنظيف المجموعات بعد التحميل: مفيش مراجع مكسورة ولا دورات، والكاميرا في الجذر
  function ensureGroups(p) {
    if (!Array.isArray(p.groups)) p.groups = [];
    const seen = new Set();
    p.groups = p.groups.filter(g => g && g.id != null && !seen.has(String(g.id)) && seen.add(String(g.id))).map(g => ({
      id: String(g.id), name: String(g.name || 'مجموعة').slice(0, 40),
      parent: g.parent == null ? null : String(g.parent), open: g.open !== false
    }));
    const has = id => p.groups.some(x => x.id === id);
    for (const g of p.groups) if (g.parent === g.id || !has(g.parent)) g.parent = null;
    for (const g of p.groups) {
      let c = g.parent, n = 0, bad = false;
      while (c != null && n++ < 500) {
        if (c === g.id) { bad = true; break; }
        const x = p.groups.find(y => y.id === c); c = x ? x.parent : null;
      }
      if (bad) g.parent = null;
    }
    for (const o of p.objs) o.grp = (o.kind !== 'camera' && o.grp != null && has(String(o.grp))) ? String(o.grp) : null;
    for (const o of p.objs) assignHue(p, o);
    if (!p.ui || typeof p.ui !== 'object') p.ui = {};
    p.pick = (Array.isArray(p.pick) ? p.pick : []).map(String).filter(id => p.objs.some(o => String(o.id) === id));
    tpSanitize(p);
    syncObjsOrder(p);
  }
  function newGid() { let id; do { id = 'G' + uid(); } while (grpById(id)); return id; }
  function nextGrpName() {
    const used = new Set((cur.groups || []).map(g => g.name));
    let n = (cur.groups || []).length + 1;
    while (used.has('مجموعة ' + n)) n++;
    return 'مجموعة ' + n;
  }
  // تأكيد الحذف: بيستخدم نافذة التأكيد بتاعة المحرك عن طريق الجسر (uiConfirm مش متاحة هنا)
  function askConfirm(msg) {
    try { const b = window.HawaEngineBridge; if (b && typeof b.confirm === 'function') return Promise.resolve(b.confirm(msg)); } catch (_) {}
    return Promise.resolve(false);
  }
  function selObjs() { return st.sel.map(oById).filter(Boolean); }
  function sdefById(id) {
    // أولاً من مشروع Hawa Video المعزول — مش من عالم البناء
    // ندور بالـ id الحالي، أو بـ _fromBuild (نسخة المشروع من تعريف البناء الأصلي)
    const sid = String(id);
    if (cur && Array.isArray(cur.sdefs)) {
      let hit = cur.sdefs.find(d => String(d.id) === sid);
      if (hit) return hit;
      hit = cur.sdefs.find(d => d._fromBuild != null && String(d._fromBuild) === sid);
      if (hit) return hit;
    }
    // احتياطي: تعريف البناء الأصلي (للتصدير والعرض لو النسخة المحلية ضاعت)
    try {
      if (VB && typeof VB.sdefs === 'function') {
        const list = VB.sdefs() || [];
        const hit = list.find(d => String(d.id) === sid);
        if (hit) return hit;
      }
    } catch (_) {}
    return null;
  }
  function sobjList() {
    if (cur && Array.isArray(cur.sdefs)) return cur.sdefs;
    return [];
  }
  function ensureProjectSdefs() {
    if (!cur) return;
    if (!Array.isArray(cur.sdefs)) cur.sdefs = [];
  }
  function findAnim(fid) { return cur ? (cur.anims.find(a => a.id === fid) || null) : null; }
  function readyName(k) { return k === 'player' ? 'اللاعب' : (FX[k] || fxFileOf(k) ? fxName(k) : VB.itemMeta(k).n); }
  function readyIcon(k) { return k === 'player' ? '🧑' : VB.itemMeta(k).i; }
  function poseOf(o) { return { pos: o.pos.slice(), rot: o.rot.slice(), scl: o.scl.slice() }; }
  function baseVals(o) { return { pos: o.pos, rot: o.rot, scl: o.scl }; }
  function rememberPose(o) { PRE.set(o, poseOf(o)); }
  // الزمن اللي بيتحسب بيه الكائن: العام = زمن المشهد، الخاص = زمنه هو
  function timeOf(o) {
    if (!cur) return st.t;
    return o.mode === 'private' ? clamp(o.lt || 0, 0, cur.len) : st.t;
  }

  /* ---------- مزامنة مع عالم البناء (نسخة معزولة) ---------- */
  function mapBuild(b) {
    if (b.type === 'sobj') return { kind: 'sobj', key: String(b.def) };
    return { kind: 'ready', key: String(b.type || 'cube') };
  }
  // لقطة الشكل من البناء — عشان هوا فيديو تفضل مستقلة: كل كائن بيحتفظ بشكله حتى لو اتمسح من البناء
  //  - كتالوج جاهز / باكدج / الشخصية الرسمية: اسم ثابت (الكتالوج عندنا)
  //  - كائن برمجي: نسخة كاملة من تعريفه (الكود)
  //  - موديل محوّل: نسخة من الهندسة نفسها
  function visOf(b, m, project) {
    if (m.kind === 'sobj') {
      // دور في sdefs المشروع أولاً (بالـ _fromBuild)، وبعدين في تعريف البناء الأصلي
      let d = null;
      const sid = String(b.def || '');
      const list = (project && Array.isArray(project.sdefs)) ? project.sdefs : ((cur && Array.isArray(cur.sdefs)) ? cur.sdefs : []);
      d = list.find(x => String(x.id) === sid) || list.find(x => x._fromBuild != null && String(x._fromBuild) === sid);
      if (!d && VB && typeof VB.sdefs === 'function') {
        try { d = (VB.sdefs() || []).find(x => String(x.id) === sid); } catch (_) {}
      }
      if (!d) d = sdefById(b.def);
      return d ? { kind: 'sobj', def: JSON.parse(JSON.stringify(d)) } : null;
    }
    const k = String(m.key);
    if ((VB.DEF && VB.DEF[k]) || k.indexOf('pf:') === 0 || k === 'player') return { kind: 'ready', key: k };
    const geo = captureGeo(VB.liveMesh ? VB.liveMesh(b.id) : null);
    return geo ? { kind: 'geo', geo: geo } : { kind: 'ready', key: k };
  }
  function syncBase(p) {
    if (!VB.snapshot) return;
    const snap = VB.snapshot() || [];
    const bySrc = new Map();
    for (const o of p.objs) if (o.src) bySrc.set(o.src, o);
    const hid = new Set((p.delSrc || []).map(String));
    for (const b of snap) {
      if (hid.has(String(b.id))) continue; // اتمسح من Hawa Video → ما يرجعش تاني
      const m = mapBuild(b);
      const vis = visOf(b, m, p);
      const o = bySrc.get(b.id);
      if (!o) {
        p.objs.push({
          id: 'o' + (p.nid++), kind: m.kind, key: m.key, label: b.name, name: b.name,
          pos: b.pos.slice(), rot: b.rot.slice(), scl: b.scl.slice(), track: [], armed: true,
          mode: 'global', lt: 0, open: false, layers: [], src: b.id, edited: false, color: b.color || null, vis: vis
        });
      } else {
        // الاسم دايماً بيتحدّث من البناء (حتى لو الكائن اتعدّل)
        o.name = b.name;
        if (vis) o.vis = vis;   // الشكل بيتحدّث وقت ما يتفتح المشروع، ولو اتمسح من البناء بيفضل المحفوظ
        if (!o.edited && !o.track.length) {
          // ما اتعدّلش جوه الكات سين → بياخد أحدث وضع من البناء
          Object.assign(o, { kind: m.kind, key: m.key, pos: b.pos.slice(), rot: b.rot.slice(), scl: b.scl.slice(), color: b.color || null });
        }
      }
    }
    // الكائنات اللي اتمسحت من البناء بتفضل في المحرر (هي وشكلها محفوظين عنده).
    // بس اللي اتمسح من المحرر نفسه ما بيرجعش (delSrc)
    p.objs = p.objs.filter(o => !(o.src && hid.has(String(o.src))));
    // جو العالم = جو البناء وقت آخر لقطة (مفيش شمس ولا وقت من اليوم)
    if (VB.atmos) { if (!p.world || typeof p.world !== 'object') p.world = {}; p.world.atmos = VB.atmos(); }
  }
  // هندسة الموديل المحوّل (كل ميش بمكانه بالنسبة للجذر) — بتتحفظ في المشروع كنسخة
  function captureGeo(live) {
    if (!live || typeof THREE === 'undefined') return null;
    try { live.updateMatrixWorld(true); } catch (_) {}
    const inv = new THREE.Matrix4().copy(live.matrixWorld).invert();
    const out = []; let verts = 0;
    live.traverse(n => {
      if (!n.isMesh || !n.geometry) return;
      // تجاهل البروكسي الشفاف ومحاور المحرر والأشياء المخفية صراحة
      if (n.userData && (n.userData.__proxy || n.userData.__placeholder || n.userData.gm || n.userData.hit)) return;
      if (n.visible === false) return;
      // ماتريال شفاف بالكامل = بروكسي اختيار غالبًا
      try {
        const mat = n.material;
        if (mat && !Array.isArray(mat) && mat.opacity === 0 && mat.transparent) return;
      } catch (_) {}
      const pos = n.geometry.attributes && n.geometry.attributes.position; if (!pos || !pos.count) return;
      verts += pos.count;
      if (verts > 400000) return; // حماية من انفجار الذاكرة أثناء المسح
      const rel = new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld);
      const nrm = n.geometry.attributes.normal;
      let col = '#9ca3af';
      try {
        if (n.material && !Array.isArray(n.material) && n.material.color) col = '#' + n.material.color.getHexString();
        else if (Array.isArray(n.material) && n.material[0] && n.material[0].color) col = '#' + n.material[0].color.getHexString();
      } catch (_) {}
      out.push({
        p: Array.from(pos.array).map(v => +(+v).toFixed(4)),
        n: nrm ? Array.from(nrm.array).map(v => +(+v).toFixed(3)) : null,
        i: n.geometry.index ? Array.from(n.geometry.index.array) : null,
        c: col,
        m: Array.from(rel.elements).map(v => +(+v).toFixed(5))
      });
    });
    if (!out.length) return null;
    // نماذج كبيرة مسموحة — التصدير هيحطها في ملف منفصل لو كبرت
    return out;
  }
  function addGeo(g, geo) {
    if (!geo || !geo.length || typeof THREE === 'undefined') return false;
    for (const it of geo) {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(it.p, 3));
      if (it.n) bg.setAttribute('normal', new THREE.Float32BufferAttribute(it.n, 3)); else bg.computeVertexNormals();
      if (it.i) bg.setIndex(it.i);
      const m = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: it.c, roughness: .7 }));
      m.matrix.fromArray(it.m); m.matrix.decompose(m.position, m.quaternion, m.scale);
      g.add(m);
    }
    return true;
  }

  /* ---------- معاينة الكائنات ---------- */
  function safeSobj(def) {
    try { return VB.buildSobjGhost(def); } catch (e) { console.warn('hawa-video sobj', e); return null; }
  }
  // ينسخ الشكل المرئي من كائن جاهز (من غير المكعب الاحتياطي اللي بيتخفي) داخل المجموعة
  function addShapeFrom(g, src, unit) {
    if (!src) return false;
    if (src.isMesh) {
      // الموقع والدوران والمقياس بيتحدّدوا من الكائن نفسه (g)، فالنسخة بتتصفّر عشان ما تتضاعفش
      if (src.visible !== false) {
        const c = src.clone(true);
        c.position.set(0, 0, 0); c.rotation.set(0, 0, 0);
        const u = unit || [1, 1, 1];
        c.scale.set(u[0], u[1], u[2]);
        // الكائن الأصلي matrixAutoUpdate = false، فلازم نحدّث الـ matrix بعد التصفير وإلا يفضل الموقع القديم
        c.matrixAutoUpdate = true; c.updateMatrix();
        g.add(c);
      }
      return true;
    }
    let n = 0;
    for (const c of src.children) {
      if (c.visible === false || (c.userData && c.userData.__placeholder)) continue;
      g.add(c.clone(true)); n++;
    }
    return n > 0;
  }
  // كائن مركّب من أجزاء (ملف المؤثر فيه parts): كل جزء مستقل بموضعه ودورانه وحجمه ولونه
  function buildPartsFx(sp, body, g, S) {
    const items = sp.parts.map(p => {
      const m = new THREE.Mesh(geoFor(p.geo), new THREE.MeshBasicMaterial({
        color: new THREE.Color(p.color), transparent: p.opacity < 1, opacity: p.opacity, depthWrite: p.opacity >= 1
      }));
      m.position.set(p.pos[0], p.pos[1], p.pos[2]);
      m.scale.set(p.scl[0], p.scl[1], p.scl[2]);
      m.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R);
      body.add(m);
      return { m: m, p: p };
    });
    g.userData.fxTick = t => {
      for (const it of items) {
        const p = it.p, m = it.m;
        if (p.spin) m.rotation.set((p.rot[0] + p.spin[0] * t * S) * D2R, (p.rot[1] + p.spin[1] * t * S) * D2R, (p.rot[2] + p.spin[2] * t * S) * D2R);
        if (p.pulse) { const k = 1 + p.pulse * Math.sin(t * 3 * S); m.scale.set(p.scl[0] * k, p.scl[1] * k, p.scl[2] * k); }
      }
    };
  }
  // المؤثر بيتحسب من زمن الكائن نفسه (فيه سكراب وتشغيل وتسجيل زي أي حاجة)
  function buildFx(o) {
    const sp = fxSpecOf(o.key) || { shape: 'glow', color: '#fde68a', size: 1, speed: 1 };
    const k = sp.shape, S = sp.speed;             // S = السرعة من ملف المؤثر (1 للجاهز)
    const col = new THREE.Color(sp.color);
    if (o.color) col.set(o.color);
    const g = new THREE.Group();
    const body = new THREE.Group(); body.scale.setScalar(sp.size); g.add(body);
    if (sp.move) { g.userData.fxMove = true; return g; }   // الحركة نفسها بتتنفذ من runCodeLayers
    if (sp.parts && sp.parts.length) { buildPartsFx(sp, body, g, S); return g; }   // الحجم هنا عشان applyXf يفضل يتحكم في scale الكائن
    const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    if (k === 'light') {
      const L = new THREE.PointLight(col, 2, 10, 1.5); L.position.y = 1.2; body.add(L);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(.12, 12, 8), new THREE.MeshBasicMaterial({ color: col }));
      bulb.position.y = 1.2; body.add(bulb);
      g.userData.fxTick = t => { L.intensity = 1.6 + .6 * Math.sin(t * 3 * S); };
    } else if (k === 'sparks') {
      const N = 60, arr = new Float32Array(N * 3);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: col, size: .12, transparent: true, opacity: .95, depthWrite: false }));
      body.add(pts);
      g.userData.fxTick = t => {
        for (let i = 0; i < N; i++) {
          const ph = (t * .8 * S + i / N) % 1;             // كل شرارة طورها بيتكرر
          const a = rnd(i) * Math.PI * 2, sp2 = .6 + rnd(i + 99) * 1.2;
          arr[i * 3] = Math.cos(a) * sp2 * ph;
          arr[i * 3 + 1] = 1 + 2.2 * ph - 4.5 * ph * ph;
          arr[i * 3 + 2] = Math.sin(a) * sp2 * ph;
        }
        geo.attributes.position.needsUpdate = true;
      };
    } else if (k === 'ring') {
      const m = new THREE.Mesh(new THREE.RingGeometry(.85, 1, 48),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = .05; body.add(m);
      g.userData.fxTick = t => { const ph = (t * .5 * S) % 1; m.scale.setScalar(.4 + ph * 3.2); m.material.opacity = 1 - ph; };
    } else if (k === 'box' || k === 'cube') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .8 }));
      m.position.y = .5; body.add(m);
      g.userData.fxTick = t => { m.rotation.y = t * 1.5 * S; m.rotation.x = t * .7 * S; };
    } else if (k === 'sphere' || k === 'ball') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(.5, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .85 }));
      m.position.y = .5; body.add(m);
      g.userData.fxTick = t => { m.scale.setScalar(1 + .2 * Math.sin(t * 3 * S)); };
    } else if (k === 'cone') {
      const m = new THREE.Mesh(new THREE.ConeGeometry(.5, 1.2, 16), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .85 }));
      m.position.y = .6; body.add(m);
      g.userData.fxTick = t => { m.rotation.y = t * 2 * S; };
    } else if (k === 'torus' || k === 'donut') {
      const m = new THREE.Mesh(new THREE.TorusGeometry(.5, .18, 12, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .9 }));
      m.position.y = .5; body.add(m);
      g.userData.fxTick = t => { m.rotation.x = t * S; m.rotation.y = t * 1.3 * S; };
    } else {
      // أي شكل حر من الـ AI: كرة متوهجة + جسيمات خفيفة (شكل إبداعي عام)
      const m = new THREE.Mesh(new THREE.SphereGeometry(.45, 20, 14),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .8, depthWrite: false }));
      m.position.y = .55; body.add(m);
      const N = 24, arr = new Float32Array(N * 3);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: col, size: .1, transparent: true, opacity: .85, depthWrite: false }));
      body.add(pts);
      g.userData.fxTick = t => {
        m.scale.setScalar(1 + .2 * Math.sin(t * 3.5 * S));
        m.material.opacity = .55 + .35 * Math.sin(t * 3.5 * S);
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2 + t * S, r = .7 + .25 * Math.sin(t * 2 * S + i);
          arr[i * 3] = Math.cos(a) * r; arr[i * 3 + 1] = .5 + .3 * Math.sin(t * 4 * S + i); arr[i * 3 + 2] = Math.sin(a) * r;
        }
        geo.attributes.position.needsUpdate = true;
      };
    }
    return g;
  }
  function buildPreview(o) {
    if (o.kind === 'fx') return buildFx(o);
    const g = new THREE.Group();
    // كائن جاي من البناء: بنعرض نفس الشكل اللي في البناء بالظبط (موديلات محوّلة، كائنات برمجية، أي نوع)
    const dUnit = (o.kind === 'ready' && VB.DEF && VB.DEF[String(o.key)]) ? VB.DEF[String(o.key)].s : null;
    // الشكل المحفوظ جوه المشروع الأول (مستقل عن البناء)، وبعدين الحي من البناء لو مفيش نسخة
    if (o.vis && o.vis.kind === 'sobj' && o.vis.def) { const root = safeSobj(o.vis.def); if (root) { g.add(root.clone(true)); return g; } }
    if (o.vis && o.vis.kind === 'geo' && addGeo(g, o.vis.geo)) return g;
    if (o.src && VB.liveMesh && addShapeFrom(g, VB.liveMesh(o.src), dUnit)) return g;
    if (o.kind === 'ready') {
      const k = String(o.key);
      if (k === 'player') {
        // اللاعب في Hawa Video = الشخصية الأصلية بتاعة المحرك (نفس الملف الرسمي)، مفيش مانيكان بديل
        const real = PLAYER_DEF ? safeSobj(PLAYER_DEF) : null;
        addShapeFrom(g, real); // لو لسه بيتحمّل: بيتعمل بعد التحميل تلقائي (syncGroups)
      } else if (k.indexOf('pf:') === 0) {
        const pf = VB.PREFABS[k.slice(3)];
        if (pf) {
          for (const p of pf.parts) {
            const gt = p.t === 'light' ? 'sphere' : p.t;
            const m = new THREE.Mesh(VB.G[gt] || VB.G.cube, VB.mat(p.c, p.t));
            m.scale.set(p.s[0], p.s[1], p.s[2]);
            m.position.set(p.o[0], p.o[1], p.o[2]);
            if (p.r) m.rotation.set(p.r[0] * D2R, p.r[1] * D2R, p.r[2] * D2R);
            g.add(m);
          }
        }
      } else {
        const d = VB.DEF[k];
        if (d) {
          const m = new THREE.Mesh(VB.G[d.g] || VB.G.cube, VB.mat(o.color || d.c, k));
          m.scale.set(d.s[0], d.s[1], d.s[2]);
          // متمركز على الموقع زي البناء (مش بيترفع نص ارتفاعه)
          g.add(m);
        }
      }
    } else if (o.kind === 'sobj') {
      const def = (o.vis && o.vis.def) || sdefById(o.key);
      const root = def ? safeSobj(def) : null;
      if (root) g.add(root.clone(true));
    }
    if (!g.children.length && !compsOf(o).length) {
      console.warn('hawa-video: معاينة فاضية للكائن', o.kind, o.key);
      const m = new THREE.Mesh(VB.G.cube, new THREE.MeshStandardMaterial({ color: '#64748b', roughness: .8 }));
      m.position.y = .5; g.add(m);
    }
    return g;
  }
  function buildCamGizmo() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(.7, .45, .55), new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: .6 }));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(.2, .26, .35, 20), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: .3 }));
    lens.rotation.x = Math.PI / 2; lens.position.z = -.45;
    const dirGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -.6), new THREE.Vector3(0, 0, -4)]);
    const dir = new THREE.Line(dirGeo, new THREE.LineBasicMaterial({ color: 0x2de2c4 }));
    dir.layers.set(1);
    g.add(body, lens, dir);
    return g;
  }
  function makeGhost(kind, key) {
    const g = buildPreview({ kind, key });
    if (g.userData.fxMove) {
      const mk = new THREE.Mesh(new THREE.SphereGeometry(.18, 12, 8), new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: .6 }));
      mk.position.y = .2; g.add(mk);
    }
    g.traverse(n => n.layers.set(1));   // شبح المكان للمحرر بس
    g.traverse(n => {
      if (n.isMesh) {
        n.material = n.material.clone();
        n.material.transparent = true; n.material.opacity = .45; n.material.depthWrite = false;
      }
    });
    return g;
  }
  // كل ميش ياخد نسخة من الماتريال عشان الإضاءة (الـ glow) ما تلوّنش كائنات تانية
  function prepMaterials(g) {
    g.traverse(n => {
      if (!n.isMesh || !n.material || Array.isArray(n.material)) return;
      n.material = n.material.clone();
      n.userData.__glowBase = n.material.emissive ? { c: n.material.emissive.clone(), i: n.material.emissiveIntensity || 0 } : null;
    });
  }
  function setGlow(g, list) {
    list = list || [];
    const key = list.map(x => x.part + ':' + x.glow.toFixed(2) + ':' + (x.color || '')).join('|');
    if (g.userData.glowKey === key) return;
    g.userData.glowKey = key;
    const nodes = g.userData.nodes || [];
    const want = new Map(); // ميش → أعلى توهج عليه
    for (const x of list) {
      const root = nodeOf(nodes, x.part);
      if (!root) continue;
      root.traverse(m => {
        if (!m.isMesh) return;
        const w = want.get(m);
        if (!w || x.glow > w.glow) want.set(m, { glow: x.glow, color: x.color });
      });
    }
    g.traverse(n => {
      if (!n.isMesh || !n.material || Array.isArray(n.material) || !n.material.emissive) return;
      const base = n.userData.__glowBase;
      const w = want.get(n);
      if (w && w.glow > 0.001) { n.material.emissive.set(w.color || '#fff3b0'); n.material.emissiveIntensity = w.glow * 1.6; }
      else if (base) { n.material.emissive.copy(base.c); n.material.emissiveIntensity = base.i; }
    });
  }

  /* ---------- الجيزمو: مقابض نقل / تدوير / حجم على الكائن المحدد ---------- */
  const AXC = ['#ef4444', '#22c55e', '#3b82f6'];
  function axV(i) { return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)][i]; }
  function gzMat(c) { const m = new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: .95 }); m.userData.base = c; return m; }
  function gzHit() { const m = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0 }); m.userData.hit = true; return m; }
  function buildGizmo() {
    const root = new THREE.Group();
    const arrowRot = [[0, 0, -Math.PI / 2], [0, 0, 0], [Math.PI / 2, 0, 0]];
    const ringRot = [[0, Math.PI / 2, 0], [Math.PI / 2, 0, 0], [0, 0, 0]];
    const parts = [];
    for (let i = 0; i < 3; i++) {
      const col = AXC[i];
      const mk = gm => { const gp = new THREE.Group(); gp.userData = { gm: gm, axis: i }; gp.rotation.set(arrowRot[i][0], arrowRot[i][1], arrowRot[i][2]); return gp; };
      const mv = mk('move'), sc = mk('scale');
      const sh1 = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 1.2, 10), gzMat(col)); sh1.position.y = .6;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(.13, .32, 14), gzMat(col)); tip.position.y = 1.36;
      const hit1 = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 1.5, 6), gzHit()); hit1.position.y = .75;
      mv.add(sh1, tip, hit1);
      const sh2 = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 1.2, 10), gzMat(col)); sh2.position.y = .6;
      const box = new THREE.Mesh(new THREE.BoxGeometry(.2, .2, .2), gzMat(col)); box.position.y = 1.36;
      const hit2 = new THREE.Mesh(new THREE.CylinderGeometry(.16, .16, 1.5, 6), gzHit()); hit2.position.y = .75;
      sc.add(sh2, box, hit2);
      const rg = mk('rotate'); rg.rotation.set(0, 0, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.95, .045, 8, 56), gzMat(col));
      ring.rotation.set(ringRot[i][0], ringRot[i][1], ringRot[i][2]);
      const hitR = new THREE.Mesh(new THREE.TorusGeometry(.95, .16, 6, 40), gzHit());
      hitR.rotation.set(ringRot[i][0], ringRot[i][1], ringRot[i][2]);
      rg.add(ring, hitR);
      root.add(mv, sc, rg);
      parts.push(mv, sc, rg);
    }
    /* v230: الحجم الكلي: مربع أبيض في النص — اسحبه لبرا = تكبير كله، لجوه = تصغير كله */
    {
      const ug = new THREE.Group(); ug.userData = { gm: 'uniform', axis: 0 };
      const ub = new THREE.Mesh(new THREE.BoxGeometry(.3, .3, .3), gzMat('#f5f5f5'));
      const hitU = new THREE.Mesh(new THREE.BoxGeometry(.45, .45, .45), gzHit());
      ug.add(ub, hitU); root.add(ug); parts.push(ug);
    }
    root.userData.parts = parts;
    root.traverse(n => n.layers.set(1));   // المحاور للمحرر بس — الكاميرا ما تشوفهاش
    return root;
  }
  /* شكل الكاميرا: الزوايا اللي بتشوفها الكاميرا بشبكة (للمحرر بس، الكاميرا نفسها ما تشوفهاش) */
  function buildFrustum() {
    const fov = 55 * Math.PI / 180, asp = 16 / 9, D = 7;
    const hh = Math.tan(fov / 2) * D, hw = hh * asp;
    const P = [];
    const seg = (a, b) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2]); };
    const far = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [x, y, -D]);
    for (const q of far) seg([0, 0, 0], q);
    for (let i = 0; i < 4; i++) seg(far[i], far[(i + 1) % 4]);
    for (const f of [1, .5]) {
      const w = hw * f, h = hh * f, z = -D * f;
      for (let i = 1; i < 6; i++) { const x = -w + 2 * w * i / 6; seg([x, -h, z], [x, h, z]); }
      for (let j = 1; j < 4; j++) { const y = -h + 2 * h * j / 4; seg([-w, y, z], [w, y, z]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    const m = new THREE.LineBasicMaterial({ color: 0x2de2c4, transparent: true, opacity: .6, depthTest: false });
    const ls = new THREE.LineSegments(g, m);
    ls.frustumCulled = false; ls.renderOrder = 5; ls.visible = false;
    ls.layers.set(1);
    return ls;
  }
  /* تدوير بالحلقة: زاوية المؤشر على مستوى الحلقة (تقاطع الشعاع مع المستوى)، فالتدوير بيتبع الماوس من أي زاوية نظر */
  function ringBasis(n) {
    const nn = n.clone().normalize();
    const ref = Math.abs(nn.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const u = ref.cross(nn).normalize();
    const v = nn.clone().cross(u);
    return { n: nn, u: u, v: v };
  }
  function ringAngle(e, c, B) {
    stage.ray.setFromCamera(toNdc(e), stage.ecam);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(B.n, c);
    const p = new THREE.Vector3();
    if (!stage.ray.ray.intersectPlane(pl, p)) return null;
    p.sub(c);
    return Math.atan2(p.dot(B.v), p.dot(B.u));
  }
  // مجموع الزاوية من أول الدراج (بالدرجات). كل حركة بتضيف الفرق الصغير بس، فمفيش قفزات
  function ringDeg(d, e) {
    const th = ringAngle(e, d.c, d.B);
    if (th !== null) {
      if (d.thPrev == null) d.thPrev = th;
      let dth = th - d.thPrev;
      while (dth > Math.PI) dth -= 2 * Math.PI;
      while (dth < -Math.PI) dth += 2 * Math.PI;
      d.thPrev = th;
      d.acc = (d.acc || 0) + dth;
    }
    return (d.acc || 0) * 180 / Math.PI;
  }
  /* v232: مربع الحجم الكلي بيظهر ويتمسك مع أداة الحجم */
  function gmOk(g) { return g === st.gmode || (st.gmode === 'scale' && g === 'uniform'); }
  function gzPartOf(gz) {
    if (!gz || !stage || !stage.gizmo) return null;
    return stage.gizmo.userData.parts.find(p => p.userData.gm === gz.gm && p.userData.axis === gz.axis) || null;
  }
  // تلوين المحور: hover = أفتح ومكبّر شوية، active (وهو بيتسحب) = أصفر
  function gzPaint(p, mode) {
    if (!p) return;
    p.traverse(n => {
      if (!n.isMesh || !n.material || n.material.userData.hit) return;
      const base = n.material.userData.base;
      if (mode === 'active') n.material.color.set('#fde047');
      else if (mode === 'hover') n.material.color.set(base).lerp(new THREE.Color(0xffffff), .5);
      else n.material.color.set(base);
    });
    p.scale.setScalar(mode ? 1.12 : 1);
  }
  function gzHoverUpdate(e) {
    if (!stage || !cur || st.drag || st.tool !== 'select' || st.armed) return;
    const gz = pickGizmo(e);
    const part = gz ? gzPartOf(gz) : null;
    if (part !== stage.gzHover) { gzPaint(stage.gzHover, ''); stage.gzHover = part; gzPaint(part, 'hover'); }
    const cv = $('#hvCv');
    if (cv) cv.style.cursor = gz ? (gz.gm === 'rotate' ? 'grab' : 'pointer') : '';
  }
  function updateGizmo() {
    const s = stage; if (!s || !s.gizmo) return;
    const g = s.gizmo;
    const o = selObjs()[0];
    const gr = o ? s.groups.get(o.id) : null;
    if (!gr || st.viewCam || st.armed) { g.visible = false; return; }
    g.visible = true;
    g.position.set(gr.position.x, gr.position.y + .02, gr.position.z);
    if (st.selComp && st.selComp.oid === o.id && gr.userData.compMap) {
      const ch = gr.userData.compMap.get(st.selComp.cid);
      if (ch) { gr.updateMatrixWorld(true); ch.getWorldPosition(g.position); }
    }
    g.scale.setScalar(Math.max(.3, s.ecam.position.distanceTo(g.position) * .085));
    for (const p of g.userData.parts) p.visible = p.userData.gm === st.gmode || (st.gmode === 'scale' && p.userData.gm === 'uniform');
    g.updateMatrixWorld(true);
  }
  function pickGizmo(e) {
    const s = stage;
    if (!s || !s.gizmo || !s.gizmo.visible) return null;
    s.ray.setFromCamera(toNdc(e), s.ecam);
    const hits = s.ray.intersectObjects(s.gizmo.userData.parts, true);
    for (const h of hits) {
      let n = h.object;
      while (n && (n.userData.gm === undefined)) n = n.parent;
      if (n && gmOk(n.userData.gm)) return n.userData;
    }
    return null;
  }

  /* ---------- المسرح ---------- */
  function initStage() {
    if (stage) return stage;
    const cv = $('#hvCv'), pipCv = $('#hvPip');
    if (!cv || !pipCv || typeof THREE === 'undefined') return null;
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const pipR = new THREE.WebGLRenderer({ canvas: pipCv, antialias: true });
    pipR.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d1626');
    // الإضاءة من العالم نفسه (السماء والأرض والضباب بتتغيّر مع الوقت من اليوم) — مفيش شمس منفصلة
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.15); scene.add(hemi);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: '#56694f', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; scene.add(ground);
    const grid = new THREE.GridHelper(200, 200, 0x3b4b63, 0x2a3850); grid.position.y = .01; grid.layers.set(1); scene.add(grid);
    const frust = buildFrustum(); scene.add(frust);
    const world = new THREE.Group(); scene.add(world);
    const ecam = new THREE.PerspectiveCamera(50, 1, .05, 800);
    ecam.layers.enable(1);   // المحرر بيشوف المحاور والشبكة، الكاميرا (layer 0) ما تشوفهمش
    const pipCam = new THREE.PerspectiveCamera(55, 16 / 9, .05, 800);
    const ray = new THREE.Raycaster();
    ray.layers.enable(1);   // عشان نمسك المحاور
    const gizmo = buildGizmo(); gizmo.visible = false; scene.add(gizmo);
    stage = {
      renderer, pipR, scene, world, ground, grid, ecam, pipCam, ray, gizmo, hemi, frust,
      groups: new Map(), boxes: new Map(), ghost: null, active: false, last: performance.now()
    };
    bindStage(cv);
    resizeStage();
    return stage;
  }
  function resizeStage() {
    if (!stage) return;
    const v = $('#hvStage .hv-view');
    if (!v) return;
    const w = Math.max(10, v.clientWidth), h = Math.max(10, v.clientHeight);
    stage.renderer.setSize(w, h, false);
    stage.ecam.aspect = w / h; stage.ecam.updateProjectionMatrix();
    stage.pipR.setSize(300, 169, false);
    if (v.clientWidth < 20 || v.clientHeight < 20) setTimeout(resizeStage, 150);
  }

  /* ---------- مجموعات الكائنات داخل المسرح ---------- */
  function sigOf(o) {
    if (o.kind === 'camera') return 'cam';
    if (o.kind === 'fx') { const f = fxFileOf(o.key); return 'fx:' + o.key + ':' + (o.color || '') + ':' + (f ? f.text : ''); }
    if (o.kind === 'sobj') { const d = (o.vis && o.vis.def) || sdefById(o.key); return 's:' + o.key + ':' + ((d && d.code) ? d.code.length : 0) + (compsOf(o).length ? ':k' : ''); }
    if (o.key === 'player') return 'ready:player:' + (PLAYER_DEF ? 1 : 0);
    return 'ready:' + o.key + ':' + (o.color || '');
  }
  // لو الكائن ما اتبناش له شكل مرئي (زي نسخة لاعب لسه بيتحمّل، أو جاهز ما لقاش شكله)، بنحط بوكس شفاف
  // عشان الكائن يفضل بيتمسك بالماوس ويتسحب (وإلا النسخة بتبقى مش قابلة للتحديد)
  function addPickProxy(g) {
    let has = false;
    g.traverse(n => { if (n.isMesh && n.visible !== false && !n.userData.__proxy) has = true; });
    if (has) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1.8, 1),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    m.position.y = .9; m.userData.__proxy = true;
    g.add(m);
  }
  function ensureGroup(o) {
    if (!stage) return null;
    const sig = sigOf(o);
    let g = stage.groups.get(o.id);
    if (g && g.userData.sig === sig) return g;
    if (g) stage.world.remove(g);
    g = o.kind === 'camera' ? buildCamGizmo() : buildPreview(o);
    if (o.kind !== 'camera') addPickProxy(g);
    prepMaterials(g);
    captureNodes(g);
    g.userData.oid = o.id; g.userData.sig = sig; g.userData.glowKey = '';
    g.traverse(n => { n.userData.oid = o.id; });
    stage.groups.set(o.id, g);
    stage.world.add(g);
    return g;
  }
  function syncGroups() {
    if (!stage || !cur) return;
    const ids = new Set(cur.objs.map(o => o.id));
    for (const [id, g] of stage.groups) {
      if (!ids.has(id)) { stage.world.remove(g); stage.groups.delete(id); }
    }
    for (const o of cur.objs) ensureGroup(o);
  }
  /* ---------- ربط الكائن بالكاميرا (زي HUD) ---------- */
  // أساس الكاميرا: العين، والاتجاه قدام، واليمين، وفوق
  function camBasis() {
    const E = camEye(), T = [st.orb.tx, st.orb.ty, st.orb.tz];
    let F = [T[0] - E[0], T[1] - E[1], T[2] - E[2]];
    const fl = Math.hypot(F[0], F[1], F[2]) || 1; F = F.map(v => v / fl);
    let R = [-F[2], 0, F[0]];                  // F × (0,1,0)
    const rl = Math.hypot(R[0], R[1], R[2]) || 1; R = R.map(v => v / rl);
    const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
    return { E: E, F: F, R: R, U: U };
  }
  function toggleAttach(o) {
    if (o.attach) { o.attach = false; }
    else {
      const b = camBasis();
      const d = [o.pos[0] - b.E[0], o.pos[1] - b.E[1], o.pos[2] - b.E[2]];
      const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      o.attachOff = [dot(d, b.R), dot(d, b.U), dot(d, b.F)];
      o.attach = true;
    }
    touch(); renderTL(); evalObjects();
    hint(o.attach ? '📷 ' + o.name + ' مربوط بالكاميرا' : '📷 ' + o.name + ' اتفك من الكاميرا');
  }
  function applyAttach(g, o) {
    const b = camBasis(), off = o.attachOff || [0, 0, 6];
    g.position.set(
      b.E[0] + b.R[0] * off[0] + b.U[0] * off[1] + b.F[0] * off[2],
      b.E[1] + b.R[1] * off[0] + b.U[1] * off[1] + b.F[1] * off[2],
      b.E[2] + b.R[2] * off[0] + b.U[2] * off[1] + b.F[2] * off[2]
    );
  }
  function applyXf(g, o, a) {
    const dp = a ? a.dp : [0, 0, 0], dr = a ? a.dr : [0, 0, 0];
    g.position.set(o.pos[0] + dp[0], o.pos[1] + dp[1], o.pos[2] + dp[2]);
    g.rotation.set((o.rot[0] + dr[0]) * D2R, (o.rot[1] + dr[1]) * D2R, (o.rot[2] + dr[2]) * D2R, o.kind === 'camera' ? 'YXZ' : 'XYZ');
    const ds = (a && a.ds) || [0, 0, 0];
    if (o.kind !== 'camera') g.scale.set(o.scl[0] + ds[0], o.scl[1] + ds[1], o.scl[2] + ds[2]);
  }

  /* ---------- الأب المؤقت ----------
     الأب بياخد فترة (psegs بـ temp:true) فيها أبناء kids:[{oid, lid, off:{p,q,s}}].
     الابن بياخد طبقة تلقائية (tpid = id الفترة). جوه الفترة: عالم الابن = عالم الأب × الإزاحة المحفوظة × حركة الابن الخاصة. */
  function tpActive(sg, t) { return t >= sg.start - 1e-6 && t < sg.start + sg.dur - 1e-6; }
  function tpLocksNow() {
    const m = new Map();
    if (!cur) return m;
    for (const p of cur.objs) {
      for (const sg of p.psegs || []) {
        if (!sg.temp || !Array.isArray(sg.kids) || !tpActive(sg, timeOf(p))) continue;
        for (const k of sg.kids) if (!m.has(k.oid)) m.set(k.oid, { pid: p.id, off: k.off });
      }
    }
    return m;
  }
  function applyTempLocks() {
    if (!cur || !stage || !THREE) return;
    const locks = tpLocksNow();
    const byId = new Map(cur.objs.map(o => [o.id, o]));
    const done = new Set();
    // سيّب القفل فقط للكائن اللي بيتسحب دلوقتي (عشان يسجّل حركة نسبية).
    // ممنوع نسيّب قفل كل المسلّحين وقت الريكورد — وإلا الأبناء المؤقتة ما تتبعش الأب وهو بيتحرك.
    const skipLock = (oid) => {
      const o = byId.get(oid);
      if (!o) return true;
      if (st.drag && (st.drag.type === 'xf' || st.drag.type === 'gz') && st.drag.start) {
        if (st.drag.start.some(s => s.o === o || (s.o && s.o.id === oid))) return true;
      }
      return false;
    };
    const solve = (oid, depth) => {
      if (done.has(oid) || depth > 60) return;
      done.add(oid);
      const o = byId.get(oid); const g = stage.groups.get(oid);
      if (!o || !g) return;
      const a = o.layers && o.layers.length ? animAt(o, timeOf(o)) : null;
      const lk = locks.get(oid);
      const pg = lk ? stage.groups.get(lk.pid) : null;
      if (lk && pg && lk.pid !== oid && !skipLock(oid)) {
        solve(lk.pid, depth + 1);
        const dp = a ? a.dp : [0, 0, 0], dr = a ? a.dr : [0, 0, 0];
        const A = new THREE.Matrix4().compose(
          new THREE.Vector3(dp[0], dp[1], dp[2]),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(dr[0] * D2R, dr[1] * D2R, dr[2] * D2R, 'XYZ')),
          new THREE.Vector3(1, 1, 1));
        const Off = new THREE.Matrix4().fromArray(lk.off.m);
        pg.updateMatrixWorld(true);
        const M = new THREE.Matrix4().multiplyMatrices(pg.matrixWorld, Off).multiply(A);
        // المصفوفة كاملة (مش position/rotation/scale) عشان الشير لما الأب يبقى مايل ومكبّر بشكل مش متساوي
        g.matrixAutoUpdate = false; g.matrix.copy(M); g.matrixWorldNeedsUpdate = true;
        g.userData.tpLocked = true; g.userData.xk = null;
      } else if (lk && skipLock(oid)) {
        // سيّب القفل مؤقتاً عشان السحب/الريكورد — رجّع matrixAutoUpdate
        if (g.userData.tpLocked) {
          g.userData.tpLocked = false; g.userData.xk = null;
          g.matrixAutoUpdate = true;
        }
      } else if (g.userData.tpLocked) {
        g.userData.tpLocked = false; g.userData.xk = null;
        g.matrixAutoUpdate = true;
        applyXf(g, o, a);
      }
    };
    for (const o of cur.objs) solve(o.id, 0);
  }
  // بعد تحريك ابن مربوط بأب مؤقت: حدّث الإزاحة المحفوظة عشان الوضع الجديد يتثبت
  function tpRefreshOffset(oid) {
    if (!cur || !stage || !THREE) return;
    const k = oById(oid); if (!k) return;
    const kg = stage.groups.get(oid); if (!kg) return;
    for (const p of cur.objs) {
      for (const sg of p.psegs || []) {
        if (sg.temp !== true || !Array.isArray(sg.kids)) continue;
        const kid = sg.kids.find(x => x.oid === oid);
        if (!kid) continue;
        const pg = stage.groups.get(p.id); if (!pg) continue;
        pg.updateMatrixWorld(true);
        kg.updateMatrixWorld(true);
        const Off = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(pg.matrixWorld).invert(), kg.matrixWorld);
        kid.off = { m: Off.toArray() };
      }
    }
  }
  function tpBoundAny(oid) {
    for (const p of cur.objs) for (const sg of p.psegs || []) if (sg.temp && (sg.kids || []).some(k => k.oid === oid)) return sg;
    return null;
  }
  function tpIsAncestor(anc, oid, depth) {
    depth = depth || 0;
    if (depth > 60) return false;
    for (const p of cur.objs) for (const sg of p.psegs || []) {
      if (sg.temp && (sg.kids || []).some(k => k.oid === oid)) {
        if (p.id === anc || tpIsAncestor(anc, p.id, depth + 1)) return true;
      }
    }
    return false;
  }
  // آخر وقت فيه كيي أو نقطة حمرا أو حركة للكائن (-1 لو مفيش)
  // نتجاهل مسارات الطبقات المؤقتة (tpid) لأنها تُنشأ/تُحذف تلقائياً مع الأب المؤقت ولا تُعتبر حجز دائم
  // أي نقطة حمرا (man) أو كي فريم (auto) على المسار الأساسي أو الطبقات العادية بتتحسب كحجز
  function tpLastOf(k) {
    let last = -1;
    const scan = tr => (tr || []).forEach(q => { const t = +q.t; if (isFinite(t) && t > last) last = t; });
    scan(k.track);
    (k.tl || []).forEach(l => { if (!l.tpid) scan(l.track); });
    (k.layers || []).forEach(L => {
      try {
        const end = (+L.start || 0) + layerSpan(L, animInfo(findAnim(L.fid)));
        if (end > last) last = end;
      } catch (_) {}
    });
    // كمان أي فترة بارامترية غير مؤقتة بتتحسب
    (k.psegs || []).forEach(sg => {
      if (sg.temp) return;
      const end = (+sg.start || 0) + (+sg.dur || 0);
      if (end > last) last = end;
    });
    return last;
  }
  // أقصى وقت محجوز لأي ابن في الفترة (للتحقق أثناء السحب/التمديد)
  function tpKidsLast(sg) {
    let maxL = -1;
    for (const kid of (sg.kids || [])) {
      const ko = oById(kid.oid);
      if (ko) { const L = tpLastOf(ko); if (L > maxL) maxL = L; }
    }
    return maxL;
  }
  // سبب منع الربط ('' = مسموح)
  function tpReason(p, sg, k) {
    if (!k) return 'الكائن مش موجود';
    // الكاميرا مسموحة كابن مؤقت (مثل أي كائن آخر)
    if (k.id === p.id) return 'ما تقدرش تربط الأب بنفسه';
    if ((sg.kids || []).some(x => x.oid === k.id)) return '';
    if (tpIsAncestor(k.id, p.id)) return 'دي أب لـ ' + p.name + ' أصلاً';
    if (tpBoundAny(k.id)) return 'مربوط بأب مؤقت تاني';
    // المنطقة المحظورة: من الصفر لحد آخر كيي أو نقطة حمرا أو حركة دائمة عند الكائن. الفترة لازم تبدأ بعدها
    const last = tpLastOf(k);
    if (sg.start < last - 1e-6) {
      const need = +(last - sg.start).toFixed(3);
      return 'الكائن مشغول لحد ' + f2(last) + ' ث — حرّك الفترة لليمين بمقدار ' + f2(need) + ' ث';
    }
    return '';
  }
  function dropLaneSilently(o, idx) {
    o.tl.splice(idx, 1);
    if ((o.act || 0) === idx + 1) o.act = 0; else if ((o.act || 0) > idx + 1) o.act = o.act - 1;
    (o.layers || []).forEach(L => { const ti = L.tl || 0; if (ti === idx + 1) L.tl = 0; else if (ti > idx + 1) L.tl = ti - 1; });
    if (!o.tl.length) delete o.tl;
  }
  function tpBind(p, sg, k) {
    const why = tpReason(p, sg, k);
    if (why) { tip('ما تنفعش: ' + why); return false; }
    evalObjects();
    const pg = stage.groups.get(p.id), kg = stage.groups.get(k.id);
    if (!pg || !kg) return false;
    pg.updateMatrixWorld(true);
    const Cb = new THREE.Matrix4().compose(
      new THREE.Vector3().fromArray(k.pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(k.rot[0] * D2R, k.rot[1] * D2R, k.rot[2] * D2R, 'XYZ')),
      new THREE.Vector3().fromArray(k.scl));
    const Off = new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().copy(pg.matrixWorld).invert(), Cb);
    // طبقة ابن مؤقت + نقط حمرا وكيّات تلقائية على مدى فترة الأب
    const t0 = +(+sg.start || 0).toFixed(3);
    const dur = Math.max(0.05, +sg.dur || 1);
    const t1 = +(t0 + dur).toFixed(3);
    const tMid = +(t0 + dur * 0.5).toFixed(3);
    // الطبقة الإضافية قيمها نسبية فوق الأساسي — نبدأ بصفر (الإزاحة محفوظة في off)
    const z3 = () => [0, 0, 0];
    const s1 = () => [1, 1, 1];
    // نقطة حمرا (man/hold) في البداية والنهاية + كي فريم (auto/lin) في النص عشان الحركة تتعدّل بسهولة
    const track = [
      { t: t0, e: 'hold', m: 'man', pos: z3(), rot: z3(), scl: s1() },
      { t: tMid, e: 'lin', m: 'auto', pos: z3(), rot: z3(), scl: s1() },
      { t: t1, e: 'hold', m: 'man', pos: z3(), rot: z3(), scl: s1() }
    ];
    // انسخ أي كيز/نقط من المسار الأساسي للابن جوه نافذة الفترة (كنقطة بداية للتعديل)
    try {
      const src = Array.isArray(k.track) ? k.track : [];
      for (const q of src) {
        const t = +q.t;
        if (!isFinite(t) || t < t0 - 1e-4 || t > t1 + 1e-4) continue;
        // تجاهل التكرار القريب من البذور
        if (track.some(x => Math.abs(x.t - t) < 0.02)) continue;
        track.push({
          t: +t.toFixed(3),
          e: q.e || 'lin',
          m: (q.m === 'man' || q.e === 'hold') ? 'man' : 'auto',
          pos: Array.isArray(q.pos) ? q.pos.slice() : z3(),
          rot: Array.isArray(q.rot) ? q.rot.slice() : z3(),
          scl: Array.isArray(q.scl) ? q.scl.slice() : s1()
        });
      }
      track.sort((a, b) => a.t - b.t);
    } catch (_) {}
    const lane = { id: 'T' + uid(), name: 'ابن مؤقت ← ' + p.name, track: track, tpid: sg.id };
    k.tl = k.tl || []; k.tl.push(lane);
    // فعّل طبقة الابن المؤقت عشان التسجيل والتعديل يروحوا عليها
    k.act = k.tl.length;
    k.open = true;
    sg.kids = sg.kids || [];
    sg.kids.push({ oid: k.id, lid: lane.id, off: { m: Off.toArray() } });
    try { renderTL(); } catch (_) {}
    tip('🔗 «' + (k.name || k.id) + '» ابن مؤقت — طبقة تلقائية بنقط حمرا وكيّات على الفترة');
    return true;
  }
  function tpUnbind(p, sg, oid) {
    sg.kids = (sg.kids || []).filter(x => x.oid !== oid);
    const k = oById(oid);
    if (k && k.tl) { const idx = k.tl.findIndex(l => l.tpid === sg.id); if (idx >= 0) dropLaneSilently(k, idx); }
  }
  // مسح الفترة: الكيز والنقط والانميشن اللي جوه الفترة في الأبناء + طبقتهم
  function tpDeleteContent(sg) {
    const a = sg.start - 1e-6, b = sg.start + sg.dur - 1e-6;
    const strip = tr => { if (!Array.isArray(tr)) return; for (let i = tr.length - 1; i >= 0; i--) { const t = +tr[i].t; if (isFinite(t) && t >= a && t <= b) tr.splice(i, 1); } };
    for (const k of sg.kids || []) {
      const ko = oById(k.oid); if (!ko) continue;
      strip(ko.track); (ko.tl || []).forEach(l => strip(l.track));
      ko.layers = (ko.layers || []).filter(L => { const s0 = +L.start || 0; return !(s0 >= a && s0 <= b); });
      const idx = (ko.tl || []).findIndex(l => l.tpid === sg.id);
      if (idx >= 0) dropLaneSilently(ko, idx);
    }
  }
  // لما الفترة تتحرك: الكيز والانميشن اللي جواها بيتحركوا معاها
  function tpShiftContent(sg, delta, oldStart) {
    if (!delta) return;
    const a = oldStart - 1e-6, b = oldStart + sg.dur - 1e-6;
    const sh = tr => { if (Array.isArray(tr)) tr.forEach(q => { const t = +q.t; if (isFinite(t) && t >= a && t <= b) q.t = +(t + delta).toFixed(3); }); };
    for (const k of sg.kids || []) {
      const ko = oById(k.oid); if (!ko) continue;
      sh(ko.track); (ko.tl || []).forEach(l => sh(l.track));
      (ko.layers || []).forEach(L => { const s0 = +L.start || 0; if (s0 >= a && s0 <= b) L.start = +Math.max(0, s0 + delta).toFixed(3); });
    }
  }
  // تنظيف بعد التحميل: أبناء مش موجودين، وطبقات أب مؤقت اتشالت
  // وأي فترة temp مش === true بالظبط (من وضع لعب / اختبار / تحميل قديم) تترجع فترة عادية
  function tpSanitize(p) {
    const objIds = new Set(p.objs.map(o => String(o.id)));
    const live = new Set();
    for (const o of p.objs) {
      for (const sg of o.psegs || []) {
        if (sg.temp !== true) {
          if (sg.temp) { delete sg.temp; delete sg.kids; }
          continue;
        }
        live.add(String(sg.id));
        sg.kids = (sg.kids || []).filter(k => objIds.has(String(k.oid)));
      }
    }
    for (const o of p.objs) {
      if (!Array.isArray(o.tl)) continue;
      for (let i = o.tl.length - 1; i >= 0; i--) if (o.tl[i].tpid && !live.has(String(o.tl[i].tpid))) dropLaneSilently(o, i);
    }
  }
  /* قائمة الكليك اليمين على التايم لاين */
  function closeLaneMenu() { const m = document.getElementById('hvLaneMenu'); if (m) m.remove(); document.removeEventListener('pointerdown', laneMenuOutside, true); }
  function laneMenuOutside(ev) { const m = document.getElementById('hvLaneMenu'); if (m && !m.contains(ev.target)) closeLaneMenu(); }
  function showLaneMenu(x, y, items) {
    closeLaneMenu();
    const m = document.createElement('div');
    m.id = 'hvLaneMenu'; m.className = 'hv-lane-menu';
    m.style.left = x + 'px'; m.style.top = y + 'px';
    m.innerHTML = items.map((it, i) => `<button type="button" data-lmi="${i}">${it.label}</button>`).join('');
    m.addEventListener('click', ev => {
      const b = ev.target.closest('[data-lmi]'); if (!b) return;
      const it = items[+b.dataset.lmi]; closeLaneMenu(); it.run();
    });
    document.body.appendChild(m);
    setTimeout(() => document.addEventListener('pointerdown', laneMenuOutside, true), 0);
  }
  /* نافذة اختيار الأبناء */
  var _tpw = null, _tpIds = null;
  function tpFind() {
    if (!_tpIds || !cur) return null;
    const p = oById(_tpIds.oid);
    const sg = p && (p.psegs || []).find(x => x.id === _tpIds.sid);
    return (p && sg && sg.temp === true) ? { p, sg } : null;
  }
  function closeTPPicker() { if (_tpw) _tpw.hidden = true; _tpIds = null; }
  function openTPPicker(p, sg) {
    // حماية: ما نفتحش نافذة الأبناء إلا لفترة أب مؤقت صريحة
    if (!p || !sg || sg.temp !== true) {
      tip('الفترة دي مش أب مؤقت');
      return;
    }
    if (!_tpw) {
      _tpw = document.createElement('div');
      _tpw.id = 'hvTPW'; _tpw.className = 'hv-pw-win'; _tpw.hidden = true;
      document.body.appendChild(_tpw);
      bindWinDrag(_tpw);
      _tpw.addEventListener('click', ev => {
        if (ev.target.closest('[data-tpclose]')) { closeTPPicker(); return; }
        if (ev.target.closest('[data-tpdel]')) {
          const f = tpFind(); if (!f) return;
          Promise.resolve(askConfirm('امسح الأب المؤقت ده؟ الكيز والنقط والانميشن اللي جوه الفترة للأبناء هيتمسحوا معاه')).then(ok => {
            if (!ok) return;
            tpDeleteContent(f.sg);
            f.p.psegs = (f.p.psegs || []).filter(x => x.id !== f.sg.id);
            closeTPPicker(); touch(); evalObjects(); renderTL(); renderPane(true);
            tip('🗑 اتمسح الأب المؤقت');
          });
        }
      });
      _tpw.addEventListener('change', ev => {
        const cb = ev.target.closest('[data-tpk]'); if (!cb) return;
        const f = tpFind(); if (!f) return;
        if (cb.checked) { if (!tpBind(f.p, f.sg, oById(cb.dataset.tpk))) cb.checked = false; }
        else tpUnbind(f.p, f.sg, cb.dataset.tpk);
        touch(); evalObjects(); renderTL(); renderPane(true); renderTPPicker(true);
      });
      _tpw.addEventListener('input', ev => {
        if (ev.target.matches('[data-tpq]')) { st.tpQ = ev.target.value; renderTPPicker(true); }
      });
    }
    _tpIds = { oid: p.id, sid: sg.id };
    _tpw.hidden = false;
    // فوق كل حاجة — مش تحت طبقة الاختبار أو الدوك
    _tpw.style.zIndex = '100000';
    _tpw.style.position = 'fixed';
    // قرّب النافذة من زر الترس لو موجود، وإلا في أعلى الوسط
    try {
      const gear = document.querySelector('[data-psgear="' + sg.id + '"]');
      if (gear) {
        const r = gear.getBoundingClientRect();
        const ww = Math.min(340, window.innerWidth - 16);
        let left = Math.max(8, Math.min(window.innerWidth - ww - 8, r.left + r.width / 2 - ww / 2));
        let top = Math.max(8, Math.min(window.innerHeight - 120, r.bottom + 8));
        // لو تحت الشاشة، افتح فوق الزر
        if (top + 280 > window.innerHeight) top = Math.max(8, r.top - 288);
        _tpw.style.left = left + 'px';
        _tpw.style.top = top + 'px';
        _tpw.style.right = 'auto';
        _tpw.style.bottom = 'auto';
        _tpw.style.transform = 'none';
      } else {
        _tpw.style.left = '50%';
        _tpw.style.top = '72px';
        _tpw.style.transform = 'translateX(-50%)';
        _tpw.style.right = 'auto';
        _tpw.style.bottom = 'auto';
      }
    } catch (_) {
      _tpw.style.left = '50%';
      _tpw.style.top = '72px';
      _tpw.style.transform = 'translateX(-50%)';
    }
    // ارفعها فوق أي عنصر تاني في الـ DOM
    try { document.body.appendChild(_tpw); } catch (_) {}
    renderTPPicker();
  }
  function renderTPPicker(keepFocus) {
    if (!_tpw) return;
    const f = tpFind();
    if (!f) { closeTPPicker(); return; }
    const p = f.p, sg = f.sg;
    const q = String(st.tpQ || '').trim().toLowerCase();
    const grpOf = o => { const gi = oGrpOf(o); const g = gi != null ? grpById(gi) : null; return g ? g.name : ''; };
    const bound = new Set((sg.kids || []).map(k => k.oid));
    let list = '';
    for (const o of cur.objs) {
      if (o.id === p.id) continue; // الكاميرا مسموحة كابن
      if (q && !((o.name || '').toLowerCase().includes(q) || grpOf(o).toLowerCase().includes(q))) continue;
      const isOn = bound.has(o.id);
      const why = isOn ? '' : tpReason(p, sg, o);
      list += `<label class="hv-tp-row${why ? ' dis' : ''}" title="${esc(why)}">`
        + `<input type="checkbox" data-tpk="${esc(o.id)}"${isOn ? ' checked' : ''}${why ? ' disabled' : ''}>`
        + `<span>${objIcon(o)} ${esc(o.name)}</span>`
        + (grpOf(o) ? `<small>📁 ${esc(grpOf(o))}</small>` : '')
        + (why ? `<em>${esc(why)}</em>` : '') + `</label>`;
    }
    const head = `<div class="hv-pw-head"><span class="hv-pw-ico">🔗</span><div class="hv-pw-ttl"><b>${esc(p.name)} · أب مؤقت</b><small>اسحب من هنا لتحريك النافذة</small></div><button type="button" class="hv-pw-x" data-tpclose title="إغلاق">✕</button></div>`;
    const sum = `<div class="hv-tp-sum">${(sg.kids || []).length} ابن · من ${f2(sg.start)} إلى ${f2(sg.start + sg.dur)} ث</div>`;
    const search = `<input class="hv-input hv-tp-q" data-tpq placeholder="🔍 ابحث عن كائن أو مجموعة" value="${esc(st.tpQ || '')}">`;
    const foot = `<div class="hv-tp-foot"><button type="button" class="hv-btn danger" data-tpdel>🗑 حذف الأب المؤقت</button></div>`;
    _tpw.innerHTML = head + sum + search + `<div class="hv-tp-list">${list || '<div class="hv-empty-rows">مفيش كائنات بالاسم ده</div>'}</div>` + foot;
    if (keepFocus) { const inp = _tpw.querySelector('[data-tpq]'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
  }
  /* بحث قائمة المشهد: بيفتح المجموعات اللي فيها النتيجة ويرجّعها لوضعها لما البحث يتمسح */
  var _scnF = null;
  function scnFilterCompute(q) {
    q = String(q || '').trim().toLowerCase();
    if (!q || !cur) return null;
    const hit = new Set(), open = new Set();
    const openChain = gid => { let c = gid, n = 0; while (c != null && n++ < 500) { open.add(c); const g = grpById(c); c = g ? gParentOf(g) : null; } };
    for (const o of cur.objs) if (o.kind !== 'camera' && String(o.name || '').toLowerCase().includes(q)) { hit.add(o.id); const gi = oGrpOf(o); if (gi != null) openChain(gi); }
    for (const g of cur.groups) if (String(g.name || '').toLowerCase().includes(q)) { hit.add(g.id); const pp = gParentOf(g); if (pp != null) openChain(pp); }
    let first = null;
    for (const id of ordList()) if (hit.has(id)) { first = id; break; }
    return { hit, open, first };
  }

  /* ---------- أجزاء الكائن البرمجي الحقيقية كمكونات (v188) ----------
     المكون من نوع node: بيشاور على جزء حقيقي من الكائن (نفس الـ mesh اللي الكود بيبنيه)،
     والقيم (pos/rot/scl) إزاحة فوق الجزء ده، وبيتحسب بعد كود الحركة في كل فريم بدون تراكم. */
  function nodeCompsFrom(o) {
    const g = stage && stage.groups.get(o.id);
    if (!g) return [];
    const nodes = g.userData.nodes || [];
    const out = [];
    nodes.forEach((n, i) => {
      if (!n.isMesh || n.userData.compId || n.userData.__proxy || n.userData.__compPick) return;
      if (n.parent && n.parent.userData && n.parent.userData.isCompRoot) return;
      const nm = String(n.name || '').trim() || ('جزء ' + (out.length + 1));
      out.push(newComp(nm, { kind: 'node', shape: 'node', ref: i, nodeName: String(n.name || ''), pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] }));
    });
    return out;
  }
  function nodeForComp(nodes, c) {
    const n = nodes[c.ref];
    if (n && (!c.nodeName || n.name === c.nodeName)) return n;
    return c.nodeName ? (nodes.find(x => x.name === c.nodeName) || null) : null;
  }
  function applyNodeComps(g, o) {
    const nodes = g.userData.nodes || [];
    const t = timeOf(o);
    const acc = new Map();
    for (const c of compsOf(o)) {
      if (c.kind !== 'node') continue;
      const n = nodeForComp(nodes, c); if (!n) continue;
      const v = sampleCompAt(c, t);
      let a = acc.get(n); if (!a) { a = { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] }; acc.set(n, a); }
      for (let i = 0; i < 3; i++) { a.p[i] += v.pos[i]; a.r[i] += v.rot[i]; a.s[i] *= v.scl[i]; }
    }
    // شيل إزاحة الفريم اللي فات قبل ما تتطبق الجديدة (عشان ما تتراكمش)
    for (const n of nodes) {
      const prev = n.userData.__ap;
      if (!prev) continue;
      n.position.x -= prev.p[0]; n.position.y -= prev.p[1]; n.position.z -= prev.p[2];
      n.rotation.x -= prev.r[0] * D2R; n.rotation.y -= prev.r[1] * D2R; n.rotation.z -= prev.r[2] * D2R;
      n.scale.x /= (prev.s[0] || 1); n.scale.y /= (prev.s[1] || 1); n.scale.z /= (prev.s[2] || 1);
      n.userData.__ap = null;
    }
    for (const [n, a] of acc) {
      n.position.x += a.p[0]; n.position.y += a.p[1]; n.position.z += a.p[2];
      n.rotation.x += a.r[0] * D2R; n.rotation.y += a.r[1] * D2R; n.rotation.z += a.r[2] * D2R;
      n.scale.x *= a.s[0]; n.scale.y *= a.s[1]; n.scale.z *= a.s[2];
      n.userData.__ap = a;
    }
  }
  // تفعيل ⬆: بيربط أجزاء الكائن الحقيقية (بدون مكعبات بدل منها)، وبيكون تلقائي في أي كائن جديد من النوع ده
  function activateRealParts(sid) {
    const d = sdefById(sid);
    if (!d) { tip('الكائن البرمجي مش موجود'); return; }
    d._hawaRealParts = true;
    let n = 0;
    if (cur) for (const o of cur.objs) {
      if (o.kind !== 'sobj' || String(o.key) !== String(sid)) continue;
      ensureGroup(o);
      o.comps = compsOf(o).filter(c => c.kind !== 'node').concat(nodeCompsFrom(o));
      o.compOpen = true;
      n++;
    }
    touch(); evalObjects(); renderTL(); renderPane(true);
    tip(n ? ('✔ اتفعّلت أجزاء الكائن الحقيقية في ' + n + ' كائن') : '✔ هتتفعّل تلقائي أول ما تحط الكائن في المشهد');
  }

  /* ---------- الكي فريم ---------- */
  function keyVals(k) { return { pos: k.pos.slice(), rot: k.rot.slice(), scl: k.scl.slice() }; }
  const _Q = {};
  // التشغيل: بين أول كي وآخر كي (K)، أي نقطة حمرا (تغيير) في النص بتتجاهل، والحركة بتتدرّج من كي لكي.
  // النقط الحمرا برّه الكيين (قبل أول كي أو بعد آخر كي) بتفضل تيليبورت.
  function playTrack(tr) {
    let first = -1, last = -1;
    for (let i = 0; i < tr.length; i++) if (keyMode(tr[i]) !== 'man') { if (first < 0) first = i; last = i; }
    if (first < 0 || first === last) return tr;
    return tr.filter((k, i) => i <= first || i >= last || keyMode(k) !== 'man');
  }
  function sampleTrack(tr, t, order, lockAll, tpFrom) {
    tr = playTrack(tr);
    if (!tr.length) return null;
    if (t <= tr[0].t) return keyVals(tr[0]);
    const last = tr[tr.length - 1];
    if (t >= last.t) return keyVals(last);
    let i = 0;
    while (i < tr.length - 2 && tr[i + 1].t <= t) i++;
    const a = tr[i], b = tr[i + 1];
    if (a.e === 'hold' || lockAll || (tpFrom != null && a.t >= tpFrom - 1e-6)) return keyVals(a);
    let u = (t - a.t) / Math.max(1e-6, b.t - a.t);
    if (a.e === 'ease') u = u * u * (3 - 2 * u);
    const lerp3 = (p, q) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
    if (!_Q.a) { _Q.a = new THREE.Quaternion(); _Q.b = new THREE.Quaternion(); _Q.e = new THREE.Euler(); _Q.ea = new THREE.Euler(); _Q.eb = new THREE.Euler(); }
    const qa = _Q.a.setFromEuler(_Q.ea.set(a.rot[0] * D2R, a.rot[1] * D2R, a.rot[2] * D2R, order));
    const qb = _Q.b.setFromEuler(_Q.eb.set(b.rot[0] * D2R, b.rot[1] * D2R, b.rot[2] * D2R, order));
    qa.slerp(qb, u);
    const e = _Q.e.setFromQuaternion(qa, order);
    return { pos: lerp3(a.pos, b.pos), rot: [e.x * R2D, e.y * R2D, e.z * R2D], scl: lerp3(a.scl, b.scl) };
  }
  // يكتب قيمة في مفتاح عند وقت معيّن (لو فيه مفتاح قريب يتحدّث بدل ما يتكرر)
  /* ---------- الطبقات الزمنية + الكيز ----------
     الطبقة النشطة: 0 = الأساسية (o.track)، و n = o.tl[n-1] (طبقة إضافية بتتجمع فوق الأساسية).
     كل تعديل وكل كي بيتكتب في الطبقة النشطة بس. ---------- */
  function TR(o) { return o.act && o.tl && o.tl[o.act - 1] ? o.tl[o.act - 1].track : o.track; }
  function sortTrack(o) { TR(o).sort((a, b) => a.t - b.t); }
  // مجموع الطبقات الإضافية عند زمن معيّن (بيستثني طبقة اتحددت بالـ index)
  function extrasAt(o, t, skipIdx) {
    const r = { pos: [0, 0, 0], rot: [0, 0, 0] };
    (o.tl || []).forEach((ch, j) => {
      if (j === skipIdx || !ch.track.length) return;
      const s = sampleTrack(ch.track, t, o.kind === 'camera' ? 'YXZ' : 'XYZ', false, null);
      if (!s) return;
      for (let i = 0; i < 3; i++) { r.pos[i] += s.pos[i]; r.rot[i] += s.rot[i]; }
    });
    return r;
  }
  // الوضع الأساسي عند زمن معيّن: من كيز الأساسية، أو الوضع الثابت لو مفيش كيز
  function baseValsAt(o, t) {
    if (o.track.length) return sampleTrack(o.track, t, o.kind === 'camera' ? 'YXZ' : 'XYZ', false, null) || baseVals(o);
    return o.basePose || { pos: o.pos.slice(), rot: o.rot.slice(), scl: o.scl.slice() };
  }
  // القيمة اللي هتتكتب في الكي = الوضع المعروض ناقص الأساسي وباقي الطبقات
  function keyValFor(o, t) {
    if (!o.act) {
      const ex = extrasAt(o, t, -1);
      return { pos: o.pos.map((v, i) => v - ex.pos[i]), rot: o.rot.map((v, i) => v - ex.rot[i]), scl: o.scl.slice() };
    }
    const ex = extrasAt(o, t, o.act - 1);
    const B = baseValsAt(o, t);
    return { pos: o.pos.map((v, i) => v - B.pos[i] - ex.pos[i]), rot: o.rot.map((v, i) => v - B.rot[i] - ex.rot[i]), scl: o.scl.slice() };
  }
  function startValFor(o) {
    return o.act ? { pos: [0, 0, 0], rot: [0, 0, 0], scl: [1, 1, 1] } : (PRE.get(o) || baseVals(o));
  }
  // كل كي بيفتكر الحالة اللي اتعمل بيها: 'auto' = الكي فريم كان مفعّل (أخضر)، 'man' = ملغي (أحمر)
  function keyMode(k) { return k.m || (k.e === 'hold' ? 'man' : 'auto'); }
  // مسافة "نفس اللحظة" (ميلي ثانية تقريباً)
  const SAME = .0001;
  function putKey(o, t, v, merge, m) {
    t = Math.max(0, t);
    const data = { pos: v.pos.slice(), rot: v.rot.slice(), scl: v.scl.slice() };
    const tr = TR(o);
    // أقرب كي في نطاق الدمج بيتحدّث (مش أول واحد صدفة)
    let hit = null, best = Infinity;
    for (const k of tr) { const d = Math.abs(k.t - t); if (d <= (merge || .02) && d < best) { best = d; hit = k; } }
    if (t + 2 > cur.len) cur.len = Math.ceil(t + 2);
    if (hit) { Object.assign(hit, data); if (m === 'auto') hit.m = 'auto'; return hit; }
    const k = Object.assign({ t: t, e: 'lin', m: m || 'auto' }, data);
    tr.push(k); sortTrack(o);
    return k;
  }
  // ➕ key frame (K): كي تدرّجي عند الوقت ده. الحركة من الكي اللي قبله لحد هنا بتبقى تدرّج
  function writeKeyAt(o, t, merge, m) {
    if (st.drag && st.drag.type === 'key') return null;
    t = Math.max(0, t);
    const mode = m || 'auto';
    if (!TR(o).length && t > SAME) putKey(o, 0, startValFor(o), .001, 'man');
    if (mode === 'auto') {
      // نقطة التجميد اللي اتسجلت قبل الكي على طول بتتشال، عشان الكي يبقى هو الهدف للتدرّج
      const tr = TR(o);
      for (let i = tr.length - 1; i >= 0; i--) {
        const k = tr[i];
        if (keyMode(k) === 'man' && k.e === 'hold' && k.t < t - SAME && k.t >= t - .01) tr.splice(i, 1);
      }
    }
    let pk = null;
    for (const k of TR(o)) if (k.t < t - SAME && (!pk || k.t > pk.t)) pk = k;
    if (pk && pk.e === 'hold') pk.e = 'lin';
    // نفس اللحظة بالظبط بس: أي كي قريب في المستقبل (حتى بفرق صغير) كان بيخلي الكائن يرجع للوضع القديم
    const key = putKey(o, t, keyValFor(o, t), SAME, mode);
    if (key.e === 'hold') key.e = 'lin';
  }
  // تغيير (نقطة حمرا): الكائن بيظهر في الوضع الجديد فوراً عند الوقت ده، والماضي بيفضل زي ما هو.
  // بنحفظ الوضع اللي قبل التغيير لحظة قبله (عشان الكائن يفضل ثابت لحد الوقت ده) وبعدين نسجل الوضع الجديد عند الوقت نفسه.
  // هدف التعديل الحالي: المكون المحدد أو الكائن نفسه
  function xformTarget(o) {
    if (st.selComp && st.selComp.oid === o.id) {
      const c = compById(o, st.selComp.cid);
      if (c) return c;
    }
    return o;
  }
  function isCompTarget(x) { return !!(x && x.id && String(x.id).charAt(0) === 'c' && x.shape != null); }
  function writeTeleport(o, t) {
    // ممنوع أثناء سحب كي فريم على التايم لاين (عشان ما يتحوّلش لنقطة حمرا)
    if (st.drag && st.drag.type === 'key') return;
    t = Math.max(0, t);
    const x = xformTarget(o);
    if (isCompTarget(x)) {
      // كي على المكون (محلي)
      const tr = TRC(x);
      if (!tr.length) {
        const k0 = { t: 0, e: 'hold', m: 'man', pos: (x.pos || [0, 0, 0]).slice(), rot: (x.rot || [0, 0, 0]).slice(), scl: (x.scl || [1, 1, 1]).slice() };
        tr.push(k0);
      }
      let hit = null, best = Infinity;
      for (const k of tr) { const d = Math.abs(k.t - t); if (d <= SAME && d < best) { best = d; hit = k; } }
      const data = { pos: x.pos.slice(), rot: x.rot.slice(), scl: x.scl.slice() };
      if (hit) Object.assign(hit, data, { m: 'man', e: 'hold' });
      else { tr.push(Object.assign({ t: t, e: 'hold', m: 'man' }, data)); tr.sort((a, b) => a.t - b.t); }
      if (t + 2 > cur.len) cur.len = Math.ceil(t + 2);
      return;
    }
    if (!TR(o).length) putKey(o, 0, startValFor(o), .001, 'man');
    const tr = TR(o);
    const order = o.kind === 'camera' ? 'YXZ' : 'XYZ';
    const here = tr.find(k => Math.abs(k.t - t) <= SAME);
    if (!here && t > .002) {
      const was = sampleTrack(tr, t, order, false, null);
      if (was) { const f = putKey(o, t - .001, was, SAME, 'man'); f.e = 'hold'; }
    }
    const k = putKey(o, t, keyValFor(o, t), SAME, 'man');
    if (keyMode(k) === 'man') k.e = 'hold';
  }
  // برّه الريكورد: مفيش نقط حمرا ولا كيز بيتحطوا. بس لو عند الوقت ده كي/نقطة موجودة بنعدّل قيمتها، غير كده الكائن بيرجع لمكانه من الحركة
  let _warnAt = 0;
  // هل الكائن محكوم بحركة عند الوقت ده؟ = جوه مدى الكيز، أو طبقة حركة (أنيميشن) شغالة.
  // برّه المدى = التعديل مسموح. جوه المدى برّه الريكورد = مقفول إلا على كي/نقطة حمرا موجودة.
  // آخر لحظة الحركة بتأثر فيها: آخر كي في الملف، أو المدة كاملة لو الحركة برمجة (كود مستمر بلا كيّات)
  function animSpanEnd(info) {
    if (!info) return 0;
    if (info.isCode) return info.dur;
    let e = 0;
    for (const k of info.keys || []) if (isFinite(+k.t) && +k.t > e) e = +k.t;
    return e;
  }
  function animActiveAt(o, t) {
    for (const L of o.layers || []) {
      const info = animInfo(findAnim(L.fid));
      if (!info) continue;
      const lt = layerLt(L, info, t);
      if (lt === null) continue;
      // بعد آخر كي الطبقة بتبطل القفل: الكائن يتحرك عادي برّه الريكورد حتى لو مدة الملف أطول
      if (L.loop || lt <= animSpanEnd(info) + 1e-4) return true;
    }
    return false;
  }
  function movesAt(o, t) {
    if (animActiveAt(o, t)) return true;
    // كل المسارات (أساسي + طبقات) — القفل بين أول وآخر نقطة فقط
    const tracks = [o.track].concat((o.tl || []).map(l => l.track || []));
    let first = Infinity, last = -Infinity, any = false;
    for (const tr of tracks) {
      if (!Array.isArray(tr)) continue;
      for (const k of tr) {
        if (!k || !isFinite(+k.t)) continue;
        any = true;
        first = Math.min(first, +k.t);
        last = Math.max(last, +k.t);
      }
    }
    if (!any) return false;
    // قبل أول نقطة أو بعد آخر نقطة = حر برّه الريكورد
    if (t < first - 1e-4 || t > last + 1e-4) return false;
    return true;
  }
  function markEdit(o) {
    // أثناء سحب كي على التايم لاين: ممنوع نكتب نقطة حمرا أو نعدّل قيم — السحب بس بيغيّر الوقت
    if (st.drag && st.drag.type === 'key') return;
    o.edited = true;
    const t = timeOf(o);
    const x = xformTarget(o);
    // الريكورد مفتوح: أي تحريك بيتسجل نقطة حمرا / يعدّل الكي (على المكون لو محدد)
    if (st.recording && o.armed && cur) { writeTeleport(o, t); touch(); scheduleTL(); return; }
    if (isCompTarget(x)) {
      // حدّث الأساس دايماً (pos/rot/scl على المكون) عشان التحريك/التدوير يفضل بعد ما تسيّب الماوس
      // ولو واقفين على كي قريب: عدّل الكي كمان
      if (!Array.isArray(x.pos)) x.pos = [0, 0, 0];
      if (!Array.isArray(x.rot)) x.rot = [0, 0, 0];
      if (!Array.isArray(x.scl)) x.scl = [1, 1, 1];
      // القيم اتعدّلت بالفعل أثناء السحب على x.pos/rot/scl — نثبتها
      const tr = TRC(x);
      let near = null, best = Infinity;
      for (const k of tr) { const d = Math.abs(k.t - t); if (d <= RED_AREA && d < best) { best = d; near = k; } }
      if (near) {
        near.pos = x.pos.slice(); near.rot = x.rot.slice(); near.scl = x.scl.slice();
        scheduleTL();
      }
      touch();
      return;
    }
    const tr = TR(o);
    if (tr.length || (o.layers && o.layers.length)) {
      // لو واقف على كي/نقطة حمرا (حتى برّه الريكورد): نعدّل قيمتها
      let near = null, best = Infinity;
      for (const k of tr) { const d = Math.abs(k.t - t); if (d <= RED_AREA && d < best) { best = d; near = k; } }
      if (near) {
        near.pos = o.pos.slice(); near.rot = o.rot.slice(); near.scl = o.scl.slice();
        o.dirty = false;
        touch(); scheduleTL();
        return;
      }
      // لو محدد كي من التايم لاين وبرّه الريكورد: نعدّل الكي المحدد
      if (st.selKey && st.selKey.oid === o.id && st.selKey.k) {
        const k = st.selKey.k;
        k.pos = o.pos.slice(); k.rot = o.rot.slice(); k.scl = o.scl.slice();
        o.dirty = false;
        touch(); scheduleTL();
        return;
      }
      // الحركة شغالة عند الوقت ده = بنمنع. بعد آخر كي/أنيميشن = مسموح
      if (movesAt(o, t)) {
        const now = Date.now();
        if (now - _warnAt > 1500) {
          _warnAt = now;
          tip('⛔ الكائن ده عليه حركة عند الوقت ده — شغّل الريكورد ● وعدّل، أو اضغط على نقطة حمرا/كي فريم عشان تعدّلها');
        }
        return;
      }
    }
    // برّه نطاق الكيز/الأنيميشن: التحريك حر — احفظ الوضع كـ basePose عشان applyPose ما يرجّعش
    o.basePose = { pos: o.pos.slice(), rot: o.rot.slice(), scl: (o.scl || [1, 1, 1]).slice() };
    touch();
  }
  /* ---------- 🎬 تصدير المشهد (فيديو) ----------
     بيسجّل من كاميرا المشهد (زي «ما تراه الكاميرا») من 0 لحد آخر المشهد، بالوقت الحقيقي، 1280×720 و30 فريم */
  let exportJob = null, lastExportTicks = -1;
  function updateExportBtn(p) {
    const b = $('#hvExport'); if (!b) return;
    if (exportJob) b.textContent = '⏹ وقف · ' + Math.round((p || 0) * 100) + '%';
    else b.textContent = '🎬 تصدير فيديو';
  }
  function exportVideo() {
    if (!cur || !stage || typeof THREE === 'undefined') { tip('افتح مشروع الأول'); return; }
    if (exportJob) { exportJob.stop(); return; }
    if (typeof MediaRecorder === 'undefined' || !stage.pipCam) { tip('المتصفح ده مش بيدعم تسجيل الفيديو'); return; }
    const W = 1280, H = 720, FPS = 30;
    const len = Math.max(.5, +cur.len || 1);
    // رسم WebGL ثم طبقة 2D عشان فلتر الـ blur/فيلم يدخل في التصدير
    const glCv = document.createElement('canvas'); glCv.width = W; glCv.height = H;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx2 = cv.getContext('2d');
    const R = new THREE.WebGLRenderer({ canvas: glCv, antialias: true });
    R.setPixelRatio(1); R.setSize(W, H, false);
    const cam = stage.pipCam, cg = stage.groups.get('cam');
    const asp = cam.aspect, cgWas = cg ? cg.visible : true;
    cam.aspect = W / H; cam.updateProjectionMatrix();
    if (cg) cg.visible = false;   // جسم الكاميرا نفسه مش بيبان في الفيديو
    const prevT = st.t;
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m)) || '';
    // captureStream(FPS) أكثر ثباتاً في Electron/Chrome؛ لو requestFrame موجود نستخدم 0 + request يدوي
    let stream, track, useRequestFrame = false;
    try {
      stream = cv.captureStream(0);
      track = stream.getVideoTracks()[0];
      useRequestFrame = !!(track && typeof track.requestFrame === 'function');
      if (!useRequestFrame) {
        stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        stream = cv.captureStream(FPS);
        track = stream.getVideoTracks()[0];
      }
    } catch (eCap) {
      stream = cv.captureStream(FPS);
      track = stream.getVideoTracks()[0];
      useRequestFrame = false;
    }
    const recOpts = mime ? { mimeType: mime, videoBitsPerSecond: 8000000 } : { videoBitsPerSecond: 8000000 };
    let rec;
    try { rec = new MediaRecorder(stream, recOpts); } catch (_) { rec = new MediaRecorder(stream); }
    const chunks = [];
    rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    let timer = 0, t0 = 0, closed = false, ticksRun = 0;
    const pushFrame = () => {
      if (useRequestFrame && track && typeof track.requestFrame === 'function') {
        try { track.requestFrame(); } catch (_) {}
      }
    };
    const paintExportFrame = () => {
      if (cg) { cam.position.copy(cg.position); cam.quaternion.copy(cg.quaternion); }
      const camObj = oById('cam');
      const fov = (camObj && camObj.fov != null) ? +camObj.fov : 55;
      const near = (camObj && camObj.near != null) ? +camObj.near : .05;
      const far = (camObj && camObj.far != null) ? +camObj.far : 800;
      if (isFinite(fov) && Math.abs(cam.fov - fov) > .01) { cam.fov = fov; cam.updateProjectionMatrix(); }
      if (isFinite(near) && isFinite(far)) { cam.near = Math.max(.001, near); cam.far = Math.max(cam.near + 1, far); cam.updateProjectionMatrix(); }
      R.render(stage.scene, cam);
      ctx2.save();
      ctx2.filter = camFxCss(camFxOf());
      ctx2.clearRect(0, 0, W, H);
      ctx2.drawImage(glCv, 0, 0, W, H);
      ctx2.restore();
      // vignette على التصدير
      const fx = camFxOf();
      const vig = fx.vignette || (fx.film ? .35 : 0);
      if (vig > .01) {
        const g = ctx2.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .25, W / 2, H / 2, Math.max(W, H) * .7);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,' + (0.35 + vig * 0.5).toFixed(2) + ')');
        ctx2.fillStyle = g;
        ctx2.fillRect(0, 0, W, H);
      }
    };
    const close = () => {
      if (closed) return; closed = true;
      clearInterval(timer);
      lastExportTicks = ticksRun;
      cam.aspect = asp; cam.updateProjectionMatrix();
      if (cg) cg.visible = cgWas;
      try { R.dispose(); } catch (_) {}
      try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
      exportJob = null;
      try { setT(prevT); evalObjects(); } catch (_) {}
    };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime || 'video/webm' });
      const safeName = String((cur && cur.name) || 'hawa-video').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'hawa-video';
      const name = safeName + '.webm';
      close(); updateExportBtn();
      if (!blob.size || chunks.length === 0) {
        tip('⚠ التصدير فشل — الفيديو فاضي. جرّب تاني أو غيّر المتصفح');
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      tip('🎬 اتصدّر الفيديو: ' + name + ' (' + Math.round(blob.size / 1024) + ' ك.ب · ' + (+len.toFixed(1)) + ' ث)');
    };
    let finishing = false;
    exportJob = { stop: () => { try { if (!finishing) { finishing = true; try { rec.requestData(); } catch (_) {} try { rec.stop(); } catch (_) {} } } catch (_) {} } };
    const finishExport = () => {
      if (finishing) return;
      finishing = true;
      clearInterval(timer);
      try {
        setT(len); evalObjects();
        paintExportFrame();
        pushFrame();
      } catch (_) {}
      try { rec.requestData(); } catch (_) {}
      // مهلة قبل stop عشان آخر إطار يدخل والمدة تتسجل
      setTimeout(function () {
        try { rec.stop(); } catch (_) {}
      }, 400);
    };
    const tick = () => {
      if (finishing || closed) return;
      if (!t0) t0 = performance.now();
      const t = Math.min(len, (performance.now() - t0) / 1000);
      ticksRun++;
      setT(t); evalObjects();
      paintExportFrame();
      pushFrame();
      updateExportBtn(t / len);
      if (t >= len - 1e-4) finishExport();
    };
    // ارسم إطارين أوليين قبل بدء التسجيل عشان ما يطلعش فاضي
    try { setT(0); evalObjects(); paintExportFrame(); pushFrame(); } catch (_) {}
    try { paintExportFrame(); pushFrame(); } catch (_) {}
    // timeslice منتظم عشان chunks تتكتب طول التسجيل
    try { rec.start(100); } catch (e1) {
      try { rec.start(); } catch (e2) { tip('⚠ فشل بدء التسجيل: ' + (e2 && e2.message || e2)); close(); updateExportBtn(); return; }
    }
    // انتظر لحظة قصيرة بعد start ثم ابدأ التكت
    setTimeout(function () {
      if (closed || finishing) return;
      timer = setInterval(tick, 1000 / FPS);
      tick();
    }, 80);
    updateExportBtn(0);
    hint('🎬 بيتصدّر الفيديو (' + len.toFixed(1) + ' ث) — هيخلص لوحده عند النهاية · اضغط الزرار تاني عشان توقفه');
  }
  // الكي مايتعرّفش غير على نقطة حمرا (أو جوه مساحتها). الكي بيتحط جوه قلب النقطة الحمرا
  const RED_AREA = .05;
  function redNear(o, t) {
    let best = null;
    for (const k of TR(o)) {
      if (keyMode(k) !== 'man') continue;
      const d = Math.abs(k.t - t);
      if (d <= RED_AREA && (!best || d < Math.abs(best.t - t))) best = k;
    }
    return best;
  }
  // كي على وقت محدد (من غير مسح النقطة الحمرا اللي قبله)
  function putKeyAt(o, t) {
    const key = putKey(o, t, keyValFor(o, t), SAME, 'auto');
    if (key.e === 'hold') key.e = 'lin';
    return key;
  }
  function keyNow(objs) {
    vhSchedule(); // v248: الكي فريم بيدخل تاريخ التراجع/التقديم
    if (!objs.length) { tip('اختار كائن الأول'); return; }
    if (objs.some(o => !redNear(o, timeOf(o)))) {
      tip('⛔ الكي مش هيتعرّف غير على نقطة حمرا — غيّر الوضع عند الوقت ده الأول عشان تتحط النقطة الحمرا، وبعدين اضغط الكي عليها');
      return;
    }
    let at = 0;
    for (const o of objs) {
      const red = redNear(o, timeOf(o));
      const kt = red.t + .001;   // الكي جوه قلب النقطة الحمرا (فرق بسيط عشان الاتنين يفضلوا منفصلين)
      putKeyAt(o, kt);
      o.dirty = false; o.edited = true;
      at = kt;
    }
    touch(); renderTL(); renderPane();
    hint('◆ الكي اتحط جوه قلب النقطة الحمرا عند ' + f2(at) + ' ث');
  }
  function addTimeLayer(o) {
    if (!o.tl) o.tl = [];
    if (!o.track.length && !o.basePose) o.basePose = { pos: o.pos.slice(), rot: o.rot.slice(), scl: o.scl.slice() };
    o.tl.push({ id: 'T' + uid(), name: 'طبقة ' + (o.tl.length + 1), track: [] });
    o.act = o.tl.length; o.open = true;
    touch(); renderTL(); renderPane(true);
    hint('➕ طبقة زمنية جديدة لـ ' + o.name + ' — الكيز اللي تعمله دلوقتي بيتسجل فيها');
  }
  function removeTimeLayer(o, idxOpt) {
    // idxOpt: رقم الطبقة (0-based في o.tl). لو مش موجود نستخدم الطبقة النشطة. الأساسية (act=0) ما تتمسحش أبداً
    const idx = (typeof idxOpt === 'number' && idxOpt >= 0) ? idxOpt : ((o.act || 0) - 1);
    if (idx < 0 || !o.tl || !o.tl[idx]) { tip('الطبقة الأساسية ما تتمسحش'); return; }
    if (o.tl[idx].tpid) { tip('الطبقة دي مربوطة بأب مؤقت — فك الربط من ⚙ بتاع الأب'); return; }
    const name = o.tl[idx].name || ('طبقة ' + (idx + 1));
    Promise.resolve(askConfirm('امسح الطبقة «' + name + '» بكل كيزها؟')).then(ok => {
      if (!ok) return;
      o.tl.splice(idx, 1);
      // لو كانت النشطة أو بعدها: نرجّع للأساسية أو نعدّل الرقم
      if ((o.act || 0) === idx + 1) o.act = 0;
      else if ((o.act || 0) > idx + 1) o.act = (o.act || 0) - 1;
      // الحركات اللي كانت على الطبقة دي بترجع للأساسية، والحركات اللي بعدها بتنزل رقم
      (o.layers || []).forEach(L => { const ti = L.tl || 0; if (ti === idx + 1) L.tl = 0; else if (ti > idx + 1) L.tl = ti - 1; });
      if (!o.tl.length) delete o.tl;
      evalObjects(); touch(); renderTL(); renderPane(true);
      hint('🗑 اتمسحت الطبقة «' + name + '»');
    });
  }
  // ---------- الوضع (pose) لكل كائن عند زمن معيّن ----------
  function trackLastT(tr) {
    let last = -1;
    if (!tr || !tr.length) return last;
    for (const k of tr) if (isFinite(+k.t) && +k.t > last) last = +k.t;
    return last;
  }
  function applyPose(o, t) {
    // أثناء السحب: ما نرجّعش الوضع من الكيز عشان الكاميرا/الكائن ما تقفزش
    if (st.drag && (st.drag.type === 'xf' || st.drag.type === 'gz') && st.drag.start) {
      if (st.drag.start.some(s => s.o === o || (s.o && s.o.id === o.id))) return;
    }
    const order = o.kind === 'camera' ? 'YXZ' : 'XYZ';
    const hasTL = !!(o.tl && o.tl.length);
    const lastTrack = trackLastT(o.track);
    // بعد آخر كي في المسار الأساسي: الكائن حر — ما نرجّعش الوضع من الكيز
    // (جوه 0..آخر كي القفل من movesAt / markEdit، وبعدها التحريك الحر يفضل)
    const pastTrack = lastTrack >= 0 && t > lastTrack + 1e-4;
    if (o.track.length && !pastTrack) {
      const v = sampleTrack(o.track, t, order, !!o.lockK, null);
      if (v) { o.pos = v.pos; o.rot = v.rot; if (o.kind !== 'camera') o.scl = v.scl; }
    } else if (pastTrack) {
      // بعد آخر نقطة/كي: ثبّت على وضع آخر نقطة (مش basePose القديم اللي بيرجع الكائن لمكان قديم)
      const v = sampleTrack(o.track, lastTrack, order, !!o.lockK, null);
      if (v) {
        o.pos = v.pos; o.rot = v.rot; if (o.kind !== 'camera') o.scl = v.scl;
        // حدّث basePose ليطابق الآخر عشان أي تحريك حر بعد كده يبدأ من هنا
        o.basePose = { pos: o.pos.slice(), rot: o.rot.slice(), scl: (o.scl || [1, 1, 1]).slice() };
      } else if (o.basePose) {
        o.pos = o.basePose.pos.slice();
        o.rot = o.basePose.rot.slice();
        o.scl = o.basePose.scl.slice();
      }
    } else if (hasTL) {
      if (!o.basePose) o.basePose = { pos: o.pos.slice(), rot: o.rot.slice(), scl: o.scl.slice() };
      o.pos = o.basePose.pos.slice(); o.rot = o.basePose.rot.slice(); o.scl = o.basePose.scl.slice();
    }
    if (hasTL) {
      const ex = extrasAt(o, t, -1);
      o.pos = o.pos.map((v, i) => v + ex.pos[i]);
      o.rot = o.rot.map((v, i) => v + ex.rot[i]);
    }
  }

  /* ---------- ملفات الحركة (JSON) ---------- */
  // الشكل: { name, duration, step?, color?, keys:[{t, glow?, dpos?:[x,y,z], drot?:[x,y,z]}] }
  // يحوّل فورمات الـ AI الشائع (tracks/property/time/value) لشكل Hawa (keys بـ dpos/drot/dscl)
  function normalizeAnimJson(raw) {
    let j = raw;
    if (typeof j === 'string') { try { j = JSON.parse(j); } catch (_) { return null; } }
    if (!j) return null;
    // مصفوفة من الحركات → ناخد الأولى (أو ندمج)
    if (Array.isArray(j)) {
      if (!j.length) return null;
      // لو عناصرها فيها tracks نحول كل واحدة
      if (j[0] && j[0].tracks) {
        const all = [];
        for (const item of j) {
          const n = normalizeAnimJson(item);
          if (n) all.push(n);
        }
        return all.length === 1 ? all[0] : (all.length ? { _multi: all } : null);
      }
      // مصفوفة keys مباشرة
      if (j[0] && (j[0].t != null || j[0].time != null)) {
        j = { name: 'حركة', keys: j };
      } else return null;
    }
    if (j.type === 'code' && typeof j.code === 'string') return j;
    // فورمات tracks: [{ property, keys:[{time,value,ease}] }]
    if (Array.isArray(j.tracks)) {
      const byT = new Map();
      let maxT = 0;
      const easeMap = e => {
        const s = String(e || '').toLowerCase();
        if (s.indexOf('hold') >= 0) return 'hold';
        if (s.indexOf('ease') >= 0) return 'ease';
        return 'lin';
      };
      for (const tr of j.tracks) {
        const prop = String(tr.property || tr.prop || '').toLowerCase();
        const chan = prop.indexOf('pos') >= 0 ? 'dpos' : (prop.indexOf('rot') >= 0 ? 'drot' : (prop.indexOf('scl') >= 0 || prop.indexOf('scale') >= 0 ? 'dscl' : null));
        if (!chan || !Array.isArray(tr.keys)) continue;
        for (const k of tr.keys) {
          const t = +(k.time != null ? k.time : k.t);
          if (!isFinite(t)) continue;
          maxT = Math.max(maxT, t);
          let row = byT.get(t);
          if (!row) { row = { t: t, e: easeMap(k.ease) }; byT.set(t, row); }
          const val = Array.isArray(k.value) ? k.value.map(Number) : [0, 0, 0];
          row[chan] = [val[0] || 0, val[1] || 0, val[2] || 0];
          if (k.ease) row.e = easeMap(k.ease);
        }
      }
      const keys = Array.from(byT.values()).sort((a, b) => a.t - b.t);
      // القيم المطلقة → نسبية من أول كي (dpos/drot/dscl)
      if (keys.length) {
        const p0 = keys[0].dpos ? keys[0].dpos.slice() : [0, 0, 0];
        const r0 = keys[0].drot ? keys[0].drot.slice() : [0, 0, 0];
        const s0 = keys[0].dscl ? keys[0].dscl.slice() : [1, 1, 1];
        for (const k of keys) {
          if (k.dpos) k.dpos = [k.dpos[0] - p0[0], k.dpos[1] - p0[1], k.dpos[2] - p0[2]];
          if (k.drot) k.drot = [k.drot[0] - r0[0], k.drot[1] - r0[1], k.drot[2] - r0[2]];
          if (k.dscl) k.dscl = [k.dscl[0] / (s0[0] || 1), k.dscl[1] / (s0[1] || 1), k.dscl[2] / (s0[2] || 1)];
        }
      }
      return {
        name: String(j.name || 'حركة'),
        duration: Math.max(.1, +j.duration || maxT || 2),
        keys: keys,
        step: !!j.step,
        color: typeof j.color === 'string' ? j.color : null,
        params: j.params
      };
    }
    // فورمات Hawa العادي — وحد time→t لو موجود
    if (Array.isArray(j.keys)) {
      j.keys = j.keys.map(k => {
        if (!k) return k;
        const t = k.t != null ? +k.t : (k.time != null ? +k.time : NaN);
        const out = Object.assign({}, k, { t: t });
        if (k.value && !k.dpos && !k.drot) {
          // value وحيد من غير property = نعتبره dpos
          if (Array.isArray(k.value)) out.dpos = k.value.map(Number);
        }
        return out;
      }).filter(k => k && isFinite(+k.t));
    }
    return j;
  }
  function animInfo(f) {
    if (!f) return null;
    const c = ANIM_C.get(f.id);
    if (c && c.text === f.text) return c.v;
    let v = null;
    try {
      let j = JSON.parse(f.text);
      j = normalizeAnimJson(j) || j;
      if (j && j._multi) j = j._multi[0]; // أول حركة لو مصفوفة
      if (j && j.type === 'code' && typeof j.code === 'string' && j.code.trim()) {
        v = { name: String(j.name || f.name || 'حركة برمجية'), dur: Math.max(.1, +j.duration || 2), keys: [], step: false, color: null, isCode: true, code: j.code, params: parseParams(j.params) };
        ANIM_C.set(f.id, { text: f.text, v: v });
        return v;
      }
      const keys = (Array.isArray(j && j.keys) ? j.keys : [])
        .filter(k => k && isFinite(+k.t))
        .map(k => Object.assign({}, k, { t: +k.t }))
        .sort((a, b) => a.t - b.t);
      if (keys.length) {
        v = {
          name: String((j && j.name) || f.name || 'حركة'),
          dur: Math.max(.1, +(j && j.duration) || 0, keys[keys.length - 1].t),
          keys: keys, step: !!(j && j.step), color: (j && typeof j.color === 'string') ? j.color : null, params: parseParams(j && j.params)
        };
      }
    } catch (_) { v = null; }
    ANIM_C.set(f.id, { text: f.text, v: v });
    return v;
  }
  function parseParams(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(p => p && p.key).map(p => ({
      key: String(p.key), label: String(p.label || p.key),
      type: ['number', 'color', 'choice', 'text', 'bool', 'file'].indexOf(p.type) >= 0 ? p.type : 'number',
      def: p.default, min: p.min, max: p.max, options: Array.isArray(p.options) ? p.options.map(String) : [],
      kind: ['image', 'audio', 'video', 'any'].indexOf(p.kind) >= 0 ? p.kind : 'any'
    }));
  }
  function paramValues(info, L) {
    const vals = {};
    for (const p of (info && info.params) || []) vals[p.key] = p.def;
    Object.assign(vals, (L && L.params) || {});
    return vals;
  }
  function chanVal(v, ch) {
    if (ch === 'glow') return +v || 0;
    return [0, 1, 2].map(i => +((v && v[i]) || 0));
  }
  // نفس قواعد تشغيل الكيز (playTrack / sampleTrack): النقط الحمرا جوه نطاق الكي فريم بتتجاهل،
  // وبرّه النطاق بتفضل زي ما هي. الكي اللي e بتاعه 'hold' بيفضل على قيمته لحد الكي اللي بعده
  function sampleChan(keys, ch, lt, step) {
    let ks = keys.filter(k => k[ch] !== undefined && k[ch] !== null);
    if (!ks.length) return null;
    let first = -1, last = -1;
    ks.forEach((k, i) => { if (k.m !== 'man') { if (first < 0) first = i; last = i; } });
    if (first >= 0 && first !== last) ks = ks.filter((k, i) => i <= first || i >= last || k.m !== 'man');
    if (lt <= ks[0].t) return chanVal(ks[0][ch], ch);
    const L = ks[ks.length - 1];
    if (lt >= L.t) return chanVal(L[ch], ch);
    let i = 0;
    while (i < ks.length - 2 && ks[i + 1].t <= lt) i++;
    const a = ks[i], b = ks[i + 1];
    if (step || a.e === 'hold') return chanVal(a[ch], ch);
    let u = (lt - a.t) / Math.max(1e-6, b.t - a.t);
    if (a.e === 'ease') u = u * u * (3 - 2 * u);
    const va = chanVal(a[ch], ch), vb = chanVal(b[ch], ch);
    if (ch === 'glow') return va + (vb - va) * u;
    return [0, 1, 2].map(i => va[i] + (vb[i] - va[i]) * u);
  }
  // مدة الشريط على التايم لاين: لو المستخدم مدّ أو قصّر → L.dur، غير كده مدة الملف
  function layerSpan(L, info) {
    const base = info && info.dur > 0 ? info.dur : 1;
    if (L.dur != null && isFinite(+L.dur) && +L.dur > 0) return Math.max(.05, +L.dur);
    if (L.loop) return Math.max(base, Math.max(0, (cur ? cur.len : base) - (L.start || 0)));
    return base;
  }
  // زمن الحركة جوه الشريط: null = برّه الشريط.
  // لو الشريط أطول من مدة الملف → يخلّص الملف ويعيد من الأول (تكرار ضمني)
  // لو مقصّر → يشتغل لأول span ث بس من الملف
  function layerLt(L, info, t) {
    const start = L.start || 0;
    const lt = t - start;
    if (lt < -1e-6) return null;
    const span = layerSpan(L, info);
    if (lt >= span - 1e-6) return null;
    const fileDur = info && info.dur > 0 ? info.dur : span;
    if ((L.loop || span > fileDur + 1e-4) && fileDur > 0) return lt % fileDur;
    return lt;
  }
  // مجموع تأثير طبقات الحركات على الكائن عند زمن معيّن (بدون ما يتسجل في الداتا)
  function animAt(o, t) {
    const dp = [0, 0, 0], dr = [0, 0, 0];
    const gl = [];
    const ds = [0, 0, 0];
    let any = false;
    for (const L of o.layers || []) {
      const info = animInfo(findAnim(L.fid));
      if (!info) continue;
      const lt = layerLt(L, info, t);
      if (lt === null) continue;
      any = true;
      const p = sampleChan(info.keys, 'dpos', lt, info.step);
      if (p) for (let i = 0; i < 3; i++) dp[i] += p[i];
      const r = sampleChan(info.keys, 'drot', lt, info.step);
      if (r) for (let i = 0; i < 3; i++) dr[i] += r[i];
      const sc = sampleChan(info.keys, 'dscl', lt, info.step);
      if (sc) for (let i = 0; i < 3; i++) ds[i] += sc[i];
      // التوهج بيتطبق على الجزء اللي المستخدم اختاره للحركة دي بس (مش الجسم كله)
      const gv = sampleChan(info.keys, 'glow', lt, info.step);
      if (gv !== null && gv > 0 && L.part != null) gl.push({ part: L.part, glow: clamp(gv, 0, 1), color: info.color });
    }
    return any ? { dp: dp, dr: dr, ds: ds, gl: gl } : null;
  }
  function evalObjects() {
    if (!cur || !stage) return;
    clearHudLive();   // كل فريم: أوامر الـ HUD من كود الحركات بتتكتب من جديد
    for (const o of cur.objs) {
      const t = timeOf(o);
      applyPose(o, t);
      const g = ensureGroup(o);
      if (!g) continue;
      if (g.userData.fxTick) { try { g.userData.fxTick(t); } catch (_) {} }
      const a = o.layers && o.layers.length ? animAt(o, t) : null;
      const hasCode = (o.layers || []).some(L => { const info = animInfo(findAnim(L.fid)); return info && info.isCode; });
      const xk = o.pos.join() + '|' + o.rot.join() + '|' + o.scl.join() + '|' + (a ? a.dp.join() + a.dr.join() + (a.ds || []).join() : '') + (hasCode ? '|c' + f2(t) : '');
      if (g.userData.xk !== xk) { g.userData.xk = xk; applyXf(g, o, a); }
      if (o.attach && o.kind !== 'camera') applyAttach(g, o);
      setGlow(g, a ? a.gl : null);
      // أثناء سحب الكائن: ما نطبّقش كود الحركة عشان السحب يبقى حر
      const dragging = st.drag && (st.drag.type === 'xf' || st.drag.type === 'gz') && st.drag.start && st.drag.start.some(s => s.o === o || (s.o && s.o.id === o.id));
      if (!dragging) runCodeLayers(o, g, t);
      if (o.kind === 'sobj') applyNodeComps(g, o);
      // مكونات الأبناء: إزاحة محلية نسبة للأب (بتحرك معاه وبتنيمّت لوحدها)
      if (o.kind !== 'camera' && compsOf(o).length) applyCompXf(g, o, t);
      // بارامترات الشكل (لون/شفافية) من التعريف + فترات البارامتر
      if (o.kind === 'sobj' || o.kind === 'fx' || o.kind === 'ready') {
        try {
          const pr = objectParamsAt(o, t);
          applyVisualParams(g, pr);
          // مقياس من بارامتر size فوق مقياس الكائن (مطلق، مش تراكمي كل فريم)
          if (pr && (pr.size != null || pr.scale != null)) {
            const k = clamp(+(pr.size != null ? pr.size : pr.scale) || 1, 0.05, 20);
            const sx = (o.scl && o.scl[0] != null) ? +o.scl[0] : 1;
            const sy = (o.scl && o.scl[1] != null) ? +o.scl[1] : 1;
            const sz = (o.scl && o.scl[2] != null) ? +o.scl[2] : 1;
            g.scale.set(sx * k, sy * k, sz * k);
          }
        } catch (_) {}
      }
    }
    applyTempLocks();
  }

  /* ---------- الوقت والريكورد ---------- */
  function setT(t) {
    if (!cur) return;
    const nt = clamp(t, 0, cur.len);
    if (Math.abs(nt - st.t) > 1e-4) {
      // الوقت اتغيّر: أي تعديل ما اتثبتش بكي فريم بيرجع (زي Unity)
      const lost = cur.objs.filter(o => o.dirty).length;
      for (const o of cur.objs) o.dirty = false;
      if (lost && !st.recording) tip('⚠ تعديل مش متثبت اتشال — اضغط 🔑 قبل ما تغيّر الوقت');
    }
    st.t = nt;
    if (stage) evalObjects();
    updateHead();
    renderPane(true);
  }
  // العمود الخاص بالكائن: بيغيّر زمنه هو لو خاص، أو زمن المشهد لو عام
  function scrubOwn(o, t) {
    if (!cur) return;
    if (o.mode === 'private') {
      const nt = clamp(t, 0, cur.len);
      if (Math.abs(nt - (o.lt || 0)) > 1e-4) { o.lt = nt; o.dirty = false; }
      evalObjects();
      updateHead();
    } else setT(t);
  }
  function startRec() {
    if (!cur) return;
    stopAll();
    try { vhFlushPending(); } catch (_) {} // v255: ثبّت نقطة قبل بداية الريكورد
    st.recording = true; st.recStart = st.t; st.lastRec = null;
    for (const o of cur.objs) {
      o.dirty = false;
      // افتح صفوف الطبقات عشان تشيك بوكس التسجيل يبان جنب كل طبقة
      if (o.armed || (st.sel && st.sel.indexOf(o.id) >= 0) || (o.tl && o.tl.length)) o.open = true;
    }
    hint('⏺ ريكورد شغال — اختار الطبقة بالتشيك بوكس ⏺ جنب كل طبقة · الوقت واقف · نقطة حمرا / كي فريم');
    syncRecUi(); renderTL();
  }
  function stopAll() {
    st.playing = false; st.recording = false;
    syncRecUi();
  }
  /* ---------- 🎞 تحويل التسجيل لحركة ----------
     النقط الحمرا والكيز اللي اتسجلت في النافذة دي بتتحوّل لحركة (ملف حركة) على الشريط، والنقط بتفضل ظاهرة فيها وتتعدّل.
     الكائن بيفضل ثابت على وضع البداية، والحركة بتضيف الفرق. الكيز اللي بعد التسجيل بيتعدّل عشان المكان يفضل زي ما هو. */
  function recWindow() {
    if (!cur) return null;
    const t0 = st.recStart || 0;
    let t1 = -1;
    for (const o of cur.objs) for (const k of o.track) if (k.t >= t0 - SAME && k.t > t1) t1 = k.t;
    return t1 > t0 + SAME ? { t0: t0, t1: t1 } : null;
  }
  function bakeRec() {
    if (!cur || !st.lastRec) { tip('مفيش تسجيل جديد نحوّله'); return; }
    const t0 = st.lastRec.t0, t1 = st.lastRec.t1;
    const sub = (a, b) => [0, 1, 2].map(i => +((a[i] || 0) - (b[i] || 0)));
    const r3 = a => a.map(v => +v.toFixed(4));
    let made = 0;
    for (const o of cur.objs.slice()) {
      if (o.act) continue;
      const tr = o.track;
      const win = tr.filter(k => k.t >= t0 - SAME && k.t <= t1 + SAME).sort((a, b) => a.t - b.t);
      if (!win.length) continue;
      const P0 = sampleTrack(tr, t0, o.kind === 'camera' ? 'YXZ' : 'XYZ', !!o.lockK, null);
      if (!P0) continue;
      const dk = win.map(k => {
        const v = keyVals(k);
        return { t: k.t - t0, e: k.e || 'lin', dpos: sub(v.pos, P0.pos), drot: sub(v.rot, P0.rot), dscl: sub(v.scl, P0.scl), m: keyMode(k) };
      });
      if (dk[0].t > SAME) dk.unshift({ t: 0, e: 'lin', dpos: [0, 0, 0], drot: [0, 0, 0], dscl: [0, 0, 0], m: 'man' });   // نفس قاعدة الكيز: البداية مش كي فريم
      const last = dk[dk.length - 1];
      const rest = tr.filter(k => win.indexOf(k) < 0).map(k => {
        if (k.t > t1 + SAME) {
          const v = keyVals(k);
          return Object.assign({}, k, { pos: sub(v.pos, last.dpos), rot: sub(v.rot, last.drot), scl: sub(v.scl, last.dscl) });
        }
        return k;
      });
      rest.push({ t: t0, e: 'lin', m: 'man', pos: P0.pos.slice(), rot: P0.rot.slice(), scl: P0.scl.slice() });
      o.track = rest; sortTrack(o);
      const name = 'تسجيل ' + o.name;
      const text = JSON.stringify({
        name: name, duration: +last.t.toFixed(3),
        keys: dk.map(k => ({ t: +k.t.toFixed(3), e: k.e || 'lin', dpos: r3(k.dpos), drot: r3(k.drot), dscl: r3(k.dscl), m: k.m }))
      }, null, 2);
      const a = createAnim(name, text, cur.animFolders[0]);
      addAnimLayer(o, a.id, t0, 0);
      made++;
    }
    st.lastRec = null;
    touch(); renderTL(); syncRecUi();
    hint(made ? '🎞 اتحوّل التسجيل لـ ' + made + ' حركة — النقط ظاهرة على الشريط وتقدر تعدّلها' : 'مفيش نقط في التسجيل نحوّلها');
  }

  /* ---------- 📦 تصدير أنيميشن الكائن (ملف كائن برمجي + ملف أنيميشن) ----------
     الشروط: وضع «🔒 خاص» (جنب خاص محدد) + كائن محدد.
     يتعرّف على: طبقات الأنيميشن (layers) + تسجيل المسارات (track/tl) + حركات على ابن مؤقت. */
  function collectExportSources(o) {
    const out = [];
    // 1) طبقات الأنيميشن المربوطة بالكائن
    for (const L of (o.layers || [])) {
      const an = findAnim(L.fid);
      let info = an ? animInfo(an) : null;
      // لو الملف مش في الكاش/اتفسخ: جرّب parse خام
      if (!info && an && an.text) {
        try {
          let j = JSON.parse(an.text);
          j = normalizeAnimJson(j) || j;
          if (j && j._multi) j = j._multi[0];
          if (j && j.type === 'code' && j.code) info = { name: an.name || 'code', dur: +j.duration || 2, isCode: true, code: j.code, keys: [] };
          else if (j && Array.isArray(j.keys) && j.keys.length) info = { name: an.name || j.name || 'حركة', dur: +j.duration || (+j.keys[j.keys.length - 1].t || 1), keys: j.keys, isCode: false };
        } catch (_) {}
      }
      out.push({
        kind: 'layer',
        id: L.id,
        L: L,
        an: an,
        info: info,
        start: +L.start || 0,
        name: (an && an.name) || (info && info.name) || ('حركة ' + L.id),
        onTempLane: !!(L.tl > 0 && o.tl && o.tl[L.tl - 1] && o.tl[L.tl - 1].tpid)
      });
    }
    // 2) مسارات التسجيل (الأساسية + tl) لو فيها نقط
    const pushTrack = (track, label, layIdx) => {
      if (!Array.isArray(track) || track.length < 1) return;
      const keys = track.filter(k => k && isFinite(+k.t)).slice().sort((a, b) => a.t - b.t);
      if (!keys.length) return;
      const t0 = +keys[0].t || 0;
      const t1 = +keys[keys.length - 1].t || t0;
      out.push({
        kind: 'track',
        id: 'tr_' + layIdx + '_' + (label || ''),
        track: keys,
        start: t0,
        name: label || ('تسجيل · طبقة ' + layIdx),
        info: { name: label, dur: Math.max(0.05, t1 - t0), keys: keys, isCode: false },
        onTempLane: !!(layIdx > 0 && o.tl && o.tl[layIdx - 1] && o.tl[layIdx - 1].tpid)
      });
    };
    pushTrack(o.track, 'تسجيل · الأساسية', 0);
    (o.tl || []).forEach((lane, j) => {
      pushTrack(lane.track, 'تسجيل · ' + (lane.name || ('طبقة ' + (j + 1))), j + 1);
    });
    return out;
  }

  function materializeTrackAsLayer(o, src) {
    // حوّل مسار تسجيل لطبقة أنيميشن حقيقية عشان باقي مسار التصدير
    const keys = (src.track || []).slice().sort((a, b) => a.t - b.t);
    if (!keys.length) return null;
    const t0 = +keys[0].t || 0;
    const t1 = +keys[keys.length - 1].t || t0;
    const p0 = (keys[0].pos || [0, 0, 0]).slice();
    const r0 = (keys[0].rot || [0, 0, 0]).slice();
    const s0 = (keys[0].scl || [1, 1, 1]).slice();
    const body = {
      name: src.name || 'تسجيل',
      duration: Math.max(0.05, +(t1 - t0).toFixed(3)),
      keys: keys.map(k => {
        const pos = Array.isArray(k.pos) ? k.pos : p0;
        const rot = Array.isArray(k.rot) ? k.rot : r0;
        const scl = Array.isArray(k.scl) ? k.scl : s0;
        return {
          t: +((+k.t || 0) - t0).toFixed(3),
          e: k.e || 'lin',
          m: k.m || (k.e === 'hold' ? 'man' : 'auto'),
          dpos: [pos[0] - p0[0], pos[1] - p0[1], pos[2] - p0[2]],
          drot: [rot[0] - r0[0], rot[1] - r0[1], rot[2] - r0[2]],
          dscl: [scl[0] - s0[0], scl[1] - s0[1], scl[2] - s0[2]]
        };
      })
    };
    const an = createAnim(body.name, JSON.stringify(body, null, 2), (cur.animFolders && cur.animFolders[0]) || 'عام');
    const lay = o.act || 0;
    addAnimLayer(o, an.id, t0, lay);
    const L = (o.layers || [])[(o.layers || []).length - 1];
    return L || null;
  }

  function exportObjectAnim() {
    if (!cur) { tip('⚠ مفيش مشروع فيديو'); return; }
    // وضع «🔒 خاص» جنب خاص محدد — لو مش عليه نحوّله تلقائي ونكمّل
    if (st.view !== 'one') {
      st.view = 'one';
      try { renderTL(); } catch (_) {}
      tip('🔒 اتحوّل تلقائي لوضع «خاص» عشان التصدير');
    }
    let oid = null;
    if (Array.isArray(st.sel) && st.sel.length) oid = st.sel[st.sel.length - 1];
    else if (st.sel && st.sel.id) oid = st.sel.id;
    let o = oid ? oById(oid) : null;
    if (!o && st.armed) o = oById(st.armed);
    // لو صف واحد ظاهر في وضع الخاص: خده
    if (!o) {
      const vis = (cur.objs || []).filter(rowVisible);
      if (vis.length === 1) o = vis[0];
    }
    if (!o) { tip('⚠ حدّد كائن من قائمة المشهد أو المسرح'); return; }

    let sources = collectExportSources(o);
    // لو مفيش layers بس فيه track → حوّل لمادة layers
    const hasLayer = sources.some(s => s.kind === 'layer');
    const trackOnly = sources.filter(s => s.kind === 'track');
    if (!hasLayer && trackOnly.length) {
      for (const src of trackOnly) {
        try { materializeTrackAsLayer(o, src); } catch (e) { console.warn(e); }
      }
      sources = collectExportSources(o);
    }

    // طبقات الأنيميشن فقط للـ picker (بعد التحويل)
    let layers = sources.filter(s => s.kind === 'layer').map(s => s.L).filter(Boolean);
    // لو الطبقة موجودة لكن findAnim فشل — لسه نعرضها
    if (!layers.length) {
      // fallback: أي layer خام
      layers = (o.layers || []).slice();
    }
    if (!layers.length) {
      const nTr = (o.track || []).length;
      const nTl = (o.tl || []).reduce((a, l) => a + ((l.track || []).length), 0);
      const nAn = (cur.anims || []).length;
      tip('⚠ «' + (o.name || o.id) + '» مفيش حركة قابلة للتصدير (layers=' + ((o.layers || []).length) + ' · track=' + nTr + ' · tlKeys=' + nTl + ' · ملفات=' + nAn + ')');
      return;
    }
    // متعملش فلتر tpid يمنع التصدير — بس نحذّر
    openExportAnimPicker(o, layers);
  }

  function openExportAnimPicker(o, layers) {
    let ov = document.getElementById('hvExpAnimOv');
    if (ov) ov.remove();
    ov = document.createElement('div');
    ov.id = 'hvExpAnimOv';
    ov.className = 'hv-modal-ov';
    ov.style.cssText = 'position:fixed;inset:0;z-index:12000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
    const rows = layers.map((L, i) => {
      const an = findAnim(L.fid);
      const info = animInfo(an);
      const nm = (an && an.name) || (info && info.name) || ('حركة ' + (i + 1));
      const st0 = (+L.start || 0).toFixed(2);
      const dur = info ? (+info.dur || 0).toFixed(2) : '?';
      const disabled = L.tpid ? ' disabled' : '';
      return '<label style="display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,.08);cursor:pointer">'
        + '<input type="checkbox" class="hv-exp-lay" data-lid="' + L.id + '" checked' + disabled + '>'
        + '<span style="flex:1">' + esc(nm) + '</span>'
        + '<span class="hv-muted" style="font-size:12px">عند ' + st0 + ' ث · مدة ' + dur + ' ث</span>'
        + '</label>';
    }).join('');
    const isCam = o.kind === 'camera';
    ov.innerHTML = '<div style="background:#1a2233;color:#e8eef8;border-radius:12px;max-width:440px;width:100%;box-shadow:0 12px 40px rgba(0,0,0,.45);overflow:hidden">'
      + '<div style="padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.1);font-weight:600">📦 تصدير أنيميشن · ' + esc(o.name || o.id) + '</div>'
      + '<div style="padding:12px 16px;max-height:280px;overflow:auto">'
      + '<p style="margin:0 0 10px;font-size:13px;opacity:.85">اختار الطبقة أو أكتر — هيتعملوا أنيميشن واحد بنفس الزمن. أو اختار الكل.</p>'
      + (isCam ? '<p style="margin:0 0 10px;font-size:12px;color:#fbbf24">⚠ حركة كاميرا: هتُعتبر كاميرا اللاعب عند الرفع في البناء.</p>' : '')
      + '<div style="margin-bottom:8px"><button type="button" class="hv-btn" id="hvExpAll">☑ الكل</button> <button type="button" class="hv-btn" id="hvExpNone">☐ لا شيء</button></div>'
      + rows
      + '</div>'
      + '<div style="padding:12px 16px;border-top:1px solid rgba(255,255,255,.1);display:flex;gap:8px;justify-content:flex-end">'
      + '<button type="button" class="hv-btn" id="hvExpCancel">إلغاء</button>'
      + '<button type="button" class="hv-btn on" id="hvExpGo">📦 تصدير الكائن والأنيميشن</button>'
      + '</div></div>';
    document.body.appendChild(ov);
    const close = () => { try { ov.remove(); } catch (_) {} };
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    ov.querySelector('#hvExpCancel').onclick = close;
    ov.querySelector('#hvExpAll').onclick = () => ov.querySelectorAll('.hv-exp-lay:not(:disabled)').forEach(c => { c.checked = true; });
    ov.querySelector('#hvExpNone').onclick = () => ov.querySelectorAll('.hv-exp-lay').forEach(c => { c.checked = false; });
    ov.querySelector('#hvExpGo').onclick = async () => {
      const ids = Array.from(ov.querySelectorAll('.hv-exp-lay:checked')).map(c => c.getAttribute('data-lid'));
      if (!ids.length) { tip('⚠ اختار طبقة واحدة على الأقل'); return; }
      const chosen = layers.filter(L => ids.indexOf(L.id) >= 0);
      close();
      try { await doExportObjectAnimZip(o, chosen); } catch (e) { console.warn(e); tip('⚠ فشل التصدير: ' + (e && e.message || e)); }
    };
  }

  async function doExportObjectAnimZip(o, layers) {
    // بناء حركة موحّدة: كل الطبقات بنفس الزمن (نسبية من أول start)
    const starts = layers.map(L => +L.start || 0);
    const t0 = Math.min.apply(null, starts);
    const pieces = [];
    let maxEnd = 0;
    for (const L of layers) {
      let an = findAnim(L.fid);
      // لو الـ fid ضاع: دور بالاسم التقريبي في cur.anims
      if (!an && cur && Array.isArray(cur.anims) && cur.anims.length === 1) an = cur.anims[0];
      let info = an ? animInfo(an) : null;
      if (!info && an && an.text) {
        try {
          let j = JSON.parse(an.text);
          j = normalizeAnimJson(j) || j;
          if (j && j._multi) j = j._multi[0];
          if (j && j.type === 'code' && j.code) info = { name: an.name, dur: +j.duration || 2, isCode: true, code: j.code, keys: [] };
          else if (j && Array.isArray(j.keys)) info = { name: an.name || j.name, dur: +j.duration || 1, keys: j.keys.filter(k => k && isFinite(+k.t)), isCode: false };
        } catch (_) {}
      }
      // لسه مفيش info: صدّر placeholder من start فقط عشان الملف ما يضيعش
      if (!info) {
        info = { name: (an && an.name) || ('layer-' + L.id), dur: 1, keys: [{ t: 0 }, { t: 1 }], isCode: false };
      }
      const localStart = (+L.start || 0) - t0;
      const dur = Math.max(0.05, +info.dur || 0);
      maxEnd = Math.max(maxEnd, localStart + dur);
      let raw = null;
      if (an && an.text) { try { raw = JSON.parse(an.text); } catch (_) {} }
      raw = normalizeAnimJson(raw) || raw || {};
      if (raw && raw._multi) raw = raw._multi[0];
      const keysSrc = (info.keys && info.keys.length) ? info.keys : ((raw && raw.keys) || []);
      pieces.push({
        name: (an && an.name) || info.name || 'حركة',
        offset: +localStart.toFixed(4),
        duration: dur,
        isCode: !!info.isCode,
        code: info.code || (raw && raw.code) || null,
        keys: (keysSrc || []).map(k => Object.assign({}, k, { t: +((+k.t || 0) + localStart).toFixed(4) })),
        params: info.params || undefined,
        color: info.color || null,
        step: !!info.step,
        layerId: L.id,
        fid: L.fid,
        rawText: an ? an.text : null
      });
    }
    if (!pieces.length) { tip('⚠ مفيش بيانات حركة صالحة — تأكد إن ملفات الحركة موجودة في المشروع'); return; }

    // دمج keys على محور زمن واحد (أو مصفوفة _multi لو أكتر من مصدر)
    let animPayload;
    if (pieces.length === 1 && !pieces[0].isCode) {
      const p = pieces[0];
      animPayload = {
        name: (o.name || 'كائن') + ' · ' + p.name,
        duration: +maxEnd.toFixed(3),
        color: p.color || '#a5f3fc',
        step: p.step,
        keys: p.keys,
        params: p.params,
        meta: {
          source: 'hawa-video-export',
          objectId: o.id,
          objectName: o.name,
          objectKind: o.kind,
          isCamera: o.kind === 'camera',
          asPlayerCamera: o.kind === 'camera',
          privateMode: true,
          exportedAt: new Date().toISOString()
        }
      };
    } else if (pieces.every(p => p.isCode)) {
      // حركات برمجية: نصدّر كـ multi code أو أول واحدة
      animPayload = {
        name: (o.name || 'كائن') + ' · حركة برمجية',
        duration: +maxEnd.toFixed(3),
        type: 'code',
        code: pieces.map(p => p.code).filter(Boolean).join('\n\n// --- layer ---\n\n'),
        meta: {
          source: 'hawa-video-export',
          objectId: o.id,
          objectName: o.name,
          objectKind: o.kind,
          isCamera: o.kind === 'camera',
          asPlayerCamera: o.kind === 'camera',
          layers: pieces.map(p => ({ name: p.name, offset: p.offset, duration: p.duration })),
          exportedAt: new Date().toISOString()
        }
      };
    } else {
      const allKeys = [];
      for (const p of pieces) {
        if (p.isCode) continue;
        for (const k of p.keys || []) allKeys.push(Object.assign({}, k));
      }
      allKeys.sort((a, b) => (+a.t || 0) - (+b.t || 0));
      // لو مفيش keys لكن فيه rawText لقطعة واحدة: صدّر الـ JSON الخام
      if (!allKeys.length && pieces.length === 1 && pieces[0].rawText) {
        try {
          animPayload = JSON.parse(pieces[0].rawText);
          if (animPayload && typeof animPayload === 'object') {
            animPayload.meta = Object.assign({}, animPayload.meta || {}, {
              source: 'hawa-video-export-raw',
              objectId: o.id, objectName: o.name, objectKind: o.kind,
              isCamera: o.kind === 'camera', asPlayerCamera: o.kind === 'camera',
              exportedAt: new Date().toISOString()
            });
          }
        } catch (_) { animPayload = null; }
      }
      if (!animPayload) {
        animPayload = {
          name: (o.name || 'كائن') + ' · أنيميشن مدمج',
          duration: +maxEnd.toFixed(3),
          color: '#a5f3fc',
          keys: allKeys,
          _sources: pieces.map(p => ({
            name: p.name, offset: p.offset, duration: p.duration,
            isCode: p.isCode, code: p.code || undefined, keys: p.isCode ? undefined : p.keys,
            raw: p.rawText || undefined
          })),
          meta: {
            source: 'hawa-video-export',
            hawaParamAnim: 1,
            kind: 'anim',
            mediaKind: 'anim',
            fileType: 'hawa-anim',
            objectId: o.id,
            objectName: o.name,
            objectKind: o.kind,
            isCamera: o.kind === 'camera',
            asPlayerCamera: o.kind === 'camera',
            privateMode: true,
            exportedAt: new Date().toISOString()
          }
        };
      }
    }

    // ملف الكائن البرمجي (دائمًا .sobj.js — حتى لو المصدر مش كائن برمجي نصنع نسخة)
    function buildSobjCodeFromObject(obj) {
      const nm = String(obj.name || obj.id || 'object');
      // 1) كائن برمجي: صدّر الكود الأصلي بالكامل (شكل + منطق)
      if (obj.kind === 'sobj') {
        let def = (obj.vis && obj.vis.def) || sdefById(obj.key);
        if ((!def || !def.code) && cur && Array.isArray(cur.sdefs)) {
          const sid = String(obj.key || '');
          def = cur.sdefs.find(d => String(d.id) === sid)
            || cur.sdefs.find(d => d._fromBuild != null && String(d._fromBuild) === sid)
            || cur.sdefs.find(d => String(d.name || '') === String(obj.name || ''));
        }
        if ((!def || !def.code) && VB && typeof VB.sdefs === 'function') {
          try {
            const list = VB.sdefs() || [];
            const sid = String(obj.key || '');
            def = list.find(d => String(d.id) === sid) || list.find(d => String(d.name || '') === String(obj.name || ''));
          } catch (_) {}
        }
        if (def && def.code && String(def.code).trim()) return String(def.code);
      }
      if (obj.vis && obj.vis.kind === 'sobj' && obj.vis.def && obj.vis.def.code && String(obj.vis.def.code).trim()) {
        return String(obj.vis.def.code);
      }
      if ((obj.key === 'player' || obj.kind === 'player') && PLAYER_DEF && PLAYER_DEF.code) {
        return String(PLAYER_DEF.code);
      }

      // 2) مؤثر بصري من ملف: لو فيه أجزاء/شكل محفوظ صدّره ككود يبني نفس الشكل
      const kind = obj.kind || 'ready';
      const key = String(obj.key || '');
      const isCam = kind === 'camera';
      const isFx = kind === 'fx';
      const color = (obj.color && String(obj.color)) || '#7dd3fc';

      let fxSpec = null;
      if (isFx) {
        try {
          const f = fxFileOf(key);
          if (f && f.text) {
            let j = null;
            try { j = JSON.parse(f.text); } catch (_) {}
            if (j && typeof j === 'object') {
              if (Array.isArray(j.parts) && j.parts.length) fxSpec = { parts: j.parts, color: j.color || color };
              else if (j.shape || j.geo) fxSpec = { shape: j.shape || j.geo, color: j.color || color, size: j.size || j.s };
            }
          }
        } catch (_) {}
        // مؤثرات مدمجة (glow/light/sparks/ring)
        if (!fxSpec && FX && FX[key]) fxSpec = { shape: key, color: (FX[key].c || color) };
      }

      // 3) التقاط الهندسة الحقيقية من المسرح / المعاينة / عالم البناء
      try { if (typeof ensureGroup === 'function') ensureGroup(obj); } catch (_) {}

      let geoData = null;
      const tryCap = (src) => {
        if (!src || geoData) return;
        try {
          // أخفِ البروكسي مؤقتاً عشان captureGeo ما يتجاهلش كل حاجة بالغلط
          const hidden = [];
          try {
            src.traverse(n => {
              if (n && n.userData && (n.userData.__proxy || n.userData.__placeholder)) {
                hidden.push([n, n.visible]);
                n.visible = false;
              }
            });
          } catch (_) {}
          const g = captureGeo(src);
          for (const [n, v] of hidden) { try { n.visible = v; } catch (_) {} }
          if (g && g.length) geoData = g;
        } catch (e) { console.warn('captureGeo', e); }
      };
      try {
        if (obj.vis && obj.vis.kind === 'geo' && Array.isArray(obj.vis.geo) && obj.vis.geo.length) geoData = obj.vis.geo;
      } catch (_) {}
      try {
        const g = (stage && stage.groups) ? stage.groups.get(obj.id) : null;
        tryCap(g);
      } catch (_) {}
      try {
        if (!geoData && obj.src && VB && VB.liveMesh) tryCap(VB.liveMesh(obj.src));
      } catch (_) {}
      // ابنِ معاينة طازجة والتقط منها (أهم مسار للكائنات الجاهزة والمؤثرات)
      try {
        if (!geoData && typeof buildPreview === 'function') {
          const prev = buildPreview(obj);
          if (prev) {
            try { if (typeof THREE !== 'undefined') prev.updateMatrixWorld(true); } catch (_) {}
            tryCap(prev);
          }
        }
      } catch (_) {}
      // لو لسه مفيش: أعد بناء المجموعة من الصفر بالـ sig المكسور
      try {
        if (!geoData && stage && typeof ensureGroup === 'function') {
          const old = stage.groups.get(obj.id);
          if (old) { try { stage.world.remove(old); } catch (_) {} stage.groups.delete(obj.id); }
          const g2 = ensureGroup(obj);
          tryCap(g2);
        }
      } catch (_) {}

      // احفظ الهندسة على الكائن عشان التصدير الجاي يبقى فوري
      if (geoData && geoData.length) {
        try { obj.vis = { kind: 'geo', geo: geoData }; } catch (_) {}
      }

      let readyShape = null;
      let prefabParts = null;
      if (!geoData && (kind === 'ready' || kind === 'fx') && key && VB) {
        try {
          if (key.indexOf('pf:') === 0 && VB.PREFABS) {
            const pf = VB.PREFABS[key.slice(3)];
            if (pf && Array.isArray(pf.parts) && pf.parts.length) prefabParts = pf.parts;
          } else if (VB.DEF && VB.DEF[key]) {
            const d = VB.DEF[key];
            readyShape = { g: d.g || 'box', s: (d.s && d.s.slice) ? d.s.slice() : [1, 1, 1], c: (obj.color || d.c || color) };
          }
        } catch (_) {}
      }
      // أجزاء من ملف مؤثر
      if (!geoData && !prefabParts && fxSpec && Array.isArray(fxSpec.parts) && fxSpec.parts.length) {
        prefabParts = fxSpec.parts.map(p => ({
          t: p.t || p.shape || p.g || 'box',
          s: p.s || p.scale || [1, 1, 1],
          o: p.o || p.pos || p.offset || [0, 0, 0],
          r: p.r || p.rot || null,
          c: p.c || p.color || color
        }));
      }
      if (!geoData && !readyShape && !prefabParts && fxSpec && fxSpec.shape) {
        readyShape = { g: String(fxSpec.shape), s: [1, 1, 1], c: fxSpec.color || color };
      }

      const L = [];
      L.push('// Hawa Video export — كائن برمجي متوافق مع المحرك');
      L.push('// name: ' + nm.replace(/\\/g, '\\\\').replace(/\n/g, ' '));
      L.push('// sourceKind: ' + kind + (key ? (' key=' + key) : ''));
      if (geoData) L.push('// shape: captured geometry meshes=' + geoData.length);
      else if (prefabParts) L.push('// shape: prefab parts=' + prefabParts.length);
      else if (readyShape) L.push('// shape: catalog ' + readyShape.g);
      else L.push('// shape: fallback box (no geometry found)');
      L.push('Game.defineParams([');
      L.push("  { key: 'color', label: 'اللون', type: 'color', value: " + JSON.stringify(color) + " },");
      L.push("  { key: 'size', label: 'الحجم', type: 'number', value: 1, min: 0.05, max: 20, step: 0.05 },");
      L.push("  { key: 'solid', label: 'تصادم صلب', type: 'boolean', value: true },");
      // animFile اتشال من التصدير — الربط بيتم من خلال البرمجة/الـ AI
      L.push(']);');
      L.push('(function (Game, root) {');
      L.push('  var THREE = Game.THREE || (typeof window !== "undefined" ? window.THREE : null);');
      L.push('  if (!THREE || !root) return;');
      L.push('  var P = Game.params || {};');
      L.push('  var col = P.color || ' + JSON.stringify(color) + ';');
      L.push('  var sz = Math.max(0.05, +P.size || 1);');
      L.push('  var solid = P.solid !== false;');
      L.push('  while (root.children && root.children.length) root.remove(root.children[0]);');
      L.push('  var group = new THREE.Group();');
      L.push('  group.name = ' + JSON.stringify(nm) + ';');

      if (isCam) {
        L.push('  var body = new THREE.Mesh(new THREE.BoxGeometry(0.55 * sz, 0.35 * sz, 0.4 * sz), new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.55 }));');
        L.push('  body.position.y = 0.2 * sz; body.userData.noCollide = !solid;');
        L.push('  var lens = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * sz, 0.16 * sz, 0.28 * sz, 16), new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.35 }));');
        L.push('  lens.rotation.x = Math.PI / 2; lens.position.set(0, 0.2 * sz, -0.35 * sz); lens.userData.noCollide = true;');
        L.push('  group.add(body, lens); group.userData.hawaRole = "playerCamera"; root.userData.body = body;');
      } else if (geoData && geoData.length) {
        L.push('  var geos = ' + JSON.stringify(geoData) + ';');
        L.push('  var firstBody = null;');
        L.push('  for (var gi = 0; gi < geos.length; gi++) {');
        L.push('    var it = geos[gi]; if (!it || !it.p) continue;');
        L.push('    var bg = new THREE.BufferGeometry();');
        L.push('    bg.setAttribute("position", new THREE.Float32BufferAttribute(it.p, 3));');
        L.push('    if (it.n) bg.setAttribute("normal", new THREE.Float32BufferAttribute(it.n, 3)); else bg.computeVertexNormals();');
        L.push('    if (it.i) bg.setIndex(it.i);');
        L.push('    var m = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: it.c || col, roughness: 0.65, metalness: 0.05 }));');
        L.push('    if (it.m && it.m.length === 16) { m.matrix.fromArray(it.m); m.matrix.decompose(m.position, m.quaternion, m.scale); m.matrixAutoUpdate = true; }');
        L.push('    m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = !solid;');
        L.push('    group.add(m); if (!firstBody) firstBody = m;');
        L.push('  }');
        L.push('  if (sz !== 1) group.scale.multiplyScalar(sz);');
        L.push('  root.userData.body = firstBody || group;');
        if (key) L.push('  group.userData.sourceKey = ' + JSON.stringify(key) + ';');
      } else if (prefabParts && prefabParts.length) {
        L.push('  var parts = ' + JSON.stringify(prefabParts) + ';');
        L.push('  function geoOf(t) {');
        L.push('    t = String(t || "box").toLowerCase();');
        L.push('    if (t === "sphere" || t === "ball") return new THREE.SphereGeometry(0.5, 20, 14);');
        L.push('    if (t === "cylinder") return new THREE.CylinderGeometry(0.5, 0.5, 1, 20);');
        L.push('    if (t === "cone") return new THREE.ConeGeometry(0.5, 1, 20);');
        L.push('    if (t === "torus") return new THREE.TorusGeometry(0.4, 0.15, 10, 20);');
        L.push('    if (t === "plane") return new THREE.PlaneGeometry(1, 1);');
        L.push('    if (t === "ring") return new THREE.TorusGeometry(0.45, 0.08, 8, 24);');
        L.push('    return new THREE.BoxGeometry(1, 1, 1);');
        L.push('  }');
        L.push('  var firstBody = null;');
        L.push('  for (var pi = 0; pi < parts.length; pi++) {');
        L.push('    var p = parts[pi] || {};');
        L.push('    var gt = p.t === "light" ? "sphere" : (p.t || "box");');
        L.push('    var m = new THREE.Mesh(geoOf(gt), new THREE.MeshStandardMaterial({ color: p.c || col, roughness: 0.6 }));');
        L.push('    if (p.s) m.scale.set((p.s[0] || 1) * sz, (p.s[1] || 1) * sz, (p.s[2] || 1) * sz); else m.scale.set(sz, sz, sz);');
        L.push('    if (p.o) m.position.set(p.o[0] || 0, p.o[1] || 0, p.o[2] || 0);');
        L.push('    if (p.r) m.rotation.set((p.r[0] || 0) * Math.PI / 180, (p.r[1] || 0) * Math.PI / 180, (p.r[2] || 0) * Math.PI / 180);');
        L.push('    m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = !solid;');
        L.push('    group.add(m); if (!firstBody) firstBody = m;');
        L.push('  }');
        L.push('  root.userData.body = firstBody || group;');
        if (key) L.push('  group.userData.sourceKey = ' + JSON.stringify(key) + ';');
      } else if (readyShape) {
        L.push('  var shape = ' + JSON.stringify(String(readyShape.g || 'box')) + ';');
        L.push('  var sc = ' + JSON.stringify(readyShape.s || [1, 1, 1]) + ';');
        L.push('  var baseCol = ' + JSON.stringify(String(readyShape.c || color)) + ';');
        L.push('  var geo;');
        L.push('  if (shape === "sphere" || shape === "glow" || shape === "ball") geo = new THREE.SphereGeometry(0.5, 24, 16);');
        L.push('  else if (shape === "cylinder") geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);');
        L.push('  else if (shape === "cone") geo = new THREE.ConeGeometry(0.5, 1, 24);');
        L.push('  else if (shape === "torus" || shape === "ring") geo = new THREE.TorusGeometry(0.4, 0.15, 12, 24);');
        L.push('  else if (shape === "plane") geo = new THREE.PlaneGeometry(1, 1);');
        L.push('  else if (shape === "sparks") geo = new THREE.SphereGeometry(0.2, 8, 6);');
        L.push('  else if (shape === "light") geo = new THREE.SphereGeometry(0.25, 12, 8);');
        L.push('  else geo = new THREE.BoxGeometry(1, 1, 1);');
        L.push('  var matOpts = { color: col || baseCol, roughness: 0.55, metalness: 0.05 };');
        L.push('  if (shape === "glow" || shape === "light" || shape === "sparks") { matOpts.emissive = col || baseCol; matOpts.emissiveIntensity = 0.45; matOpts.transparent = true; matOpts.opacity = 0.92; }');
        L.push('  var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(matOpts));');
        L.push('  m.scale.set((sc[0] || 1) * sz, (sc[1] || 1) * sz, (sc[2] || 1) * sz);');
        L.push('  if (shape === "glow" || shape === "light" || shape === "sparks") m.position.y = 0.35 * sz;');
        L.push('  m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = !solid;');
        L.push('  group.add(m); root.userData.body = m;');
        if (key) L.push('  group.userData.sourceKey = ' + JSON.stringify(key) + ';');
      } else {
        // آخر محاولة: لو فيه معاينة مرئية بس capture فشل، نحط ملاحظة واضحة
        L.push('  // fallback box — لم يُعثر على هندسة للكائن المصدر');
        L.push('  var m = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.05 }));');
        L.push('  m.position.y = sz * 0.5; m.castShadow = true; m.receiveShadow = true; m.userData.noCollide = !solid;');
        L.push('  group.add(m); root.userData.body = m;');
        if (key) L.push('  group.userData.sourceKey = ' + JSON.stringify(key) + ';');
      }
      L.push('  root.add(group);');
      L.push('  if (typeof Game.registerInteractAction === "function") {');
      L.push('    Game.registerInteractAction({');
      L.push('      id: "touch_" + (root.uuid || "obj"),');
      L.push('      label: "لمس " + ' + JSON.stringify(nm) + ',');
      L.push('      radius: Math.max(1.2, sz * 2),');
      L.push('      onInteract: function () { try { if (Game.subtitle) Game.subtitle("لمست: " + ' + JSON.stringify(nm) + '); } catch (e) {} }');
      L.push('    });');
      L.push('  }');
      L.push('})(Game, root);');
      L.push('Game.onUpdate(function (dt) {');
      L.push('  var P = Game.params || {};');
      L.push('});');
      return L.join('\n');
    }

    let objFileName = 'object.sobj.js';
    let objContent = '';
    try {
      objContent = buildSobjCodeFromObject(o);
    } catch (e) {
      console.warn('buildSobjCodeFromObject', e);
      objContent = 'Game.defineParams([]);\nGame.onUpdate(function(){});\n';
    }
    try {
      const safeNm = String(o.name || o.id || 'object').replace(/[^\w\u0600-\u06FF\-]+/g, '_').slice(0, 40) || 'object';
      objFileName = safeNm + '.sobj.js';
    } catch (_) { objFileName = 'object.sobj.js'; }

    const objMeta = {
      kind: o.kind,
      key: o.key,
      name: o.name,
      id: o.id,
      isCamera: o.kind === 'camera',
      asPlayerCamera: o.kind === 'camera',
      generatedSobj: o.kind !== 'sobj',
      pos: o.pos, rot: o.rot, scl: o.scl
    };

    const readme = [
      'Hawa Video — تصدير أنيميشن',
      '========================',
      'الكائن: ' + (o.name || o.id),
      'النوع الأصلي: ' + (o.kind || '') + (o.kind === 'camera' ? ' (كاميرا لاعب)' : ''),
      'ملف الكائن البرمجي: ' + objFileName + (o.kind !== 'sobj' ? ' (مولَّد تلقائي)' : ' (الأصلي)'),
      'الطبقات: ' + layers.length,
      'المدة: ' + (+maxEnd.toFixed(3)) + ' ث',
      '',
      'المحتويات:',
      '  - animation.json     : ملف الحركة',
      '  - ' + objFileName + ' : كائن برمجي جاهز للرفع في البناء',
      '  - object_meta.json  : بيانات المصدر',
      '',
      'ارفع الـ .sobj.js في قسم الكائنات البرمجية، و animation.json كبارامتر أنيميشن.',
      'لو حركة كاميرا: اربطها بكاميرا اللاعب أو اجعلها أساسية.',
      ''
    ].join('\n');

    // ملفين منفصلين (مش ZIP): ملف الكائن البرمجي + ملف الأنيميشن (الأنيميشن بيتحمّل في الخطوة اللي بعدها)
    const safe = String(o.name || o.id || 'anim').replace(/[^\w\u0600-\u06FF\-]+/g, '_').slice(0, 40);
    // v2.89.8: كل الملفات بتتجمع في ZIP واحد (الكائن + الحركة + بيانات + README)
    const zipParts = [[objFileName, objContent]];

    // ملف أنيميشن JSON منفصل لبارامتر الأنيميشن / ملفاتي (متوافق بالاسم والمحتوى)
    try {
      if (animPayload && typeof animPayload === 'object') {
        const animFile = Object.assign({
          hawaParamAnim: 1,
          hawaAnim: true,
          kind: 'anim',
          mediaKind: 'anim',
          fileType: 'hawa-anim',
          source: 'hawa-video',
          version: 256,
          exportedAt: new Date().toISOString()
        }, animPayload);
        if (!animFile.meta || typeof animFile.meta !== 'object') animFile.meta = {};
        animFile.meta.hawaParamAnim = 1;
        animFile.meta.kind = 'anim';
        animFile.meta.fileType = 'hawa-anim';
        const animText = JSON.stringify(animFile, null, 2);
        const animName = 'hawa-anim-' + safe + '.hawa-anim.json';
        zipParts.push([animName, animText]);
        try {
          const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(animText);
          const entry = addMediaFile(animName, 'application/json', dataUrl);
          if (entry) { entry.kind = 'anim'; entry.mediaKind = 'anim'; }
        } catch (_) {}
      }
    } catch (ae) { console.warn('anim json export', ae); }

    // v2.89.8: ZIP واحد. لو JSZip مش متاح، بنرجع للتحميل المنفصل
    try {
      zipParts.push(['object_meta.json', JSON.stringify(objMeta, null, 2)]);
      const animEntry = zipParts.find((p) => /\.hawa-anim\.json$/i.test(p[0]));
      zipParts.push(['README.txt', readme.replace(/^  - animation\.json.*$/m, '  - ' + (animEntry ? animEntry[0] : '(مفيش حركة)') + ' : ملف الحركة')]);
      const zipName = 'hawa-anim-' + safe + '.zip';
      if (typeof JSZip === 'undefined') {
        zipParts.forEach((p) => downloadText(p[1], p[0], { silent: true }));
      } else {
        const zip = new JSZip();
        zipParts.forEach((p) => zip.file(p[0], p[1]));
        zip.generateAsync({ type: 'blob' }).then((blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = zipName;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          tip('🎞 اتصدّر ZIP: ' + zipName + ' (' + zipParts.length + ' ملفات)');
        }).catch((err) => { console.warn('zip export', err); tip('⚠ فشل تصدير الـ ZIP'); });
      }
    } catch (ze) { console.warn('zip export', ze); }
    let shapeNote = '';
    try {
      if (/captured geometry/i.test(objContent)) shapeNote = ' · شكل: هندسة ملتقطة';
      else if (/shape: prefab/i.test(objContent)) shapeNote = ' · شكل: prefab';
      else if (/shape: catalog/i.test(objContent)) shapeNote = ' · شكل: كتالوج';
      else if (/fallback box/i.test(objContent)) shapeNote = ' · ⚠ شكل: مكعب (مفيش هندسة)';
      else if (o.kind === 'sobj') shapeNote = ' · شكل: كود برمجي أصلي';
    } catch (_) {}
    tip('✔ الكائن والحركة في ZIP واحد · ' + objFileName + ' · ' + layers.length + ' طبقة · ' + (+maxEnd.toFixed(2)) + ' ث' + shapeNote);
  }

  // نقط الحركة على الشريط: الحمرا = تسجيل، الماسة = كي فريم. الـ index هنا هو ترتيب النقطة في ملف الحركة نفسه
  function animRawKeys(f) {
    try { const j = JSON.parse(f.text); return Array.isArray(j.keys) ? j.keys : []; } catch (_) { return []; }
  }
  function akeysHtml(L, f, id, z) {
    if (!f) return '';
    return animRawKeys(f).map((k, i) => (k && isFinite(+k.t))
      ? `<i class="hv-akey${keyMode(k) === 'man' ? '' : ' kf'}" data-akey="${i}" data-layer="${esc(L.id)}" data-oid="${id}" style="left:${(+k.t) * z}px" title="${keyMode(k) === 'man' ? 'نقطة حمرا (تغيير / تيليبورت)' : 'كي فريم'} · ${f2(+k.t)} ث — اسحبها عشان تغيّر وقتها · كليك يمين للحذف"></i>`
      : '').join('');
  }
  function setAnimKeyT(f, idx, t) {
    const j = JSON.parse(f.text);
    if (!Array.isArray(j.keys) || !j.keys[idx]) return false;
    j.keys[idx].t = +t.toFixed(3);
    const last = Math.max.apply(null, j.keys.map(k => +k.t || 0).concat([0]));
    j.duration = Math.max(+j.duration || 0, last);
    f.text = JSON.stringify(j, null, 2);
    return true;
  }
  function bindAnimKeys() {
    const rows = $('#hvRows');
    if (!rows || rows._akb) return;
    rows._akb = 1;
    const ownerOf = dot => {
      const o = oById(dot.dataset.oid);
      const L = o && (o.layers || []).find(x => x.id === dot.dataset.layer);
      const f = L && findAnim(L.fid);
      return { o: o, L: L, f: f };
    };
    // capture: عشان الماوس ما يعملش تحديد الصف/مسح الوقت وإحنا بنسحب نقطة
    rows.addEventListener('pointerdown', e => {
      const dot = e.target.closest && e.target.closest('.hv-akey');
      if (!dot || !cur || e.button !== 0) return;
      const own = ownerOf(dot);
      if (!own.f) return;
      e.stopPropagation(); e.preventDefault();
      const idx = +dot.dataset.akey, z = cur.zoom;
      const rt = dot.closest('.hv-rt'); if (!rt) return;
      const rr = rt.getBoundingClientRect();
      const x0 = e.clientX; let moved = false;
      const mv = ev => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        moved = true;
        const t = clamp(snapTo((ev.clientX - rr.left) / z - (own.L.start || 0), .05), 0, 600);
        dot.style.left = (t * z) + 'px';
        setAnimKeyT(own.f, idx, t);
        evalObjects();
      };
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        if (moved) { touch(); renderTL(); hint('🎞 اتغيّر وقت النقطة'); return; }
        const k = animRawKeys(own.f)[idx];
        select([own.o.id], { reveal: false });
        if (k) setT(clamp((own.L.start || 0) + (+k.t || 0), 0, cur.len));
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    }, true);
    rows.addEventListener('contextmenu', e => {
      const dot = e.target.closest && e.target.closest('.hv-akey');
      if (!dot || !cur) return;
      e.preventDefault(); e.stopPropagation();
      const own = ownerOf(dot);
      if (!own.f) return;
      const j = JSON.parse(own.f.text);
      const keys = Array.isArray(j.keys) ? j.keys : [];
      if (keys.length <= 1) { tip('لازم تفضل نقطة واحدة على الأقل في الحركة'); return; }
      keys.splice(+dot.dataset.akey, 1);
      j.keys = keys;
      own.f.text = JSON.stringify(j, null, 2);
      touch(); evalObjects(); renderTL();
      hint('🗑 اتحذفت نقطة من الحركة');
    }, true);
  }
  function finishRec() {
    const wasRec = st.recording;
    // v255: اقفل أي لقطة معلّقة فوراً — كل توقف أثناء الريكورد كان خطوة، ودي آخر خطوة
    try { vhFlushPending(); } catch (_) {}
    stopAll();
    try { vhFlushPending(); } catch (_) {}
    if (wasRec) {
      // بعد الريكورد: basePose = آخر نقطة حمرا/كي عشان الكائن ما يرجعش لمكان قديم
      try {
        for (const o of cur.objs) {
          const tracks = [o.track].concat((o.tl || []).map(l => l.track || []));
          let best = null, bestT = -Infinity;
          for (const tr of tracks) {
            if (!Array.isArray(tr)) continue;
            for (const k of tr) {
              if (!k || !isFinite(+k.t) || !Array.isArray(k.pos)) continue;
              if (+k.t >= bestT) { bestT = +k.t; best = k; }
            }
          }
          if (best) {
            o.basePose = {
              pos: best.pos.slice(),
              rot: (best.rot || [0, 0, 0]).slice(),
              scl: (best.scl || [1, 1, 1]).slice()
            };
          }
        }
      } catch (_) {}
      st.lastRec = recWindow();
      syncRecUi();
      setT(st.recStart);
      hint(st.lastRec ? '✔ اتنهى الريكورد — ▶ للمراجعة' : '✔ اتنهى الريكورد — ▶ للمراجعة');
    }
    touch(); renderTL();
  }
  function togglePlay() {
    if (!cur) return;
    if (st.recording) finishRec();   // ▶ وإنت بتسجل = بيقفل الريكورد (وبيفضل فيه نافذة حوّل لحركة) وبعدين يشغّل
    if (st.playing) { stopAll(); return; }
    if (st.t >= cur.len) st.t = 0;
    for (const o of cur.objs) o.dirty = false;
    st.playing = true; syncRecUi();
  }
  function syncRecUi() {
    // const bk = $('#hvBake'); if (bk) bk.disabled = !st.lastRec; // زر حول لحركة اتشال
    const rec = $('#hvRec'), play = $('#hvPlay');
    if (rec) {
      // زر الريكورد: ● وهو واقف، ويتحول لـ ■ وهو شغال لحد ما تضغطه تاني يقفله
      rec.classList.toggle('live', st.recording);
      { const g = st.recording ? '■' : '●'; if (rec.dataset.g !== g) { rec.dataset.g = g; rec.textContent = g; } }
      rec.title = st.recording ? 'إيقاف الريكورد (اضغط عشان تقفله)' : 'ريكورد — الوقت واقف، كل تغيير نقطة حمرا (R)';
    }
    if (play) { const g = st.playing && !st.recording ? '⏸' : '▶'; if (play.dataset.g !== g) { play.dataset.g = g; play.textContent = g; } }
  }

  /* ---------- الاختيار ---------- */
  /* ---------- الاختيار ----------
     opt.reveal = false: التحديد جاي من قائمة المشهد نفسها (ما نعملش سكرول) */
  function select(ids, opt) {
    st.sel = ids.slice();
    st.selKey = null; st.selLayer = null;
    st.selComp = null;
    renderPane(); renderTL(); syncLockUi();
    syncXfPanel();
    // إبراز فوري في قائمة المشهد
    try { renderScenes(); } catch (_) {}
    requestAnimationFrame(scrollToSelRow);
    if (!opt || opt.reveal !== false) revealScn(st.sel[0]);
  }
  function syncXfPanel() {
    const pan = document.getElementById('hvXfPanel');
    if (!pan) return;
    const selIds = st.sel || [];
    const hasSel = selIds.length > 0;
    const camOnly = hasSel && selIds.every(id => id === 'cam');
    const hasObj = hasSel && selIds.some(id => id !== 'cam');
    const placing = !!st.armed;
    // تظهر عند: وضع كائن · تحديد أي كائن · تحديد الكاميرا
    const show = placing || hasSel;
    pan.hidden = !show;
    if (show) pan.classList.add('hv-xf-show');
    else pan.classList.remove('hv-xf-show');
    // أثناء الوضع فقط: إظهار إلغاء التحديد
    // كاميرا: نقل + دوران + إلغاء (بدون حجم/نسخ)
    // كائن عادي: كل الأدوات
    const btnMove = pan.querySelector('[data-gm="move"]');
    const btnRot = pan.querySelector('[data-gm="rotate"]');
    const btnScl = pan.querySelector('[data-gm="scale"]');
    const btnDup = pan.querySelector('#hvDupObj');
    const btnDes = pan.querySelector('#hvDeselect');
    const title = pan.querySelector('.hv-xf-title');
    if (placing && !hasSel) {
      if (title) title.textContent = 'وضع كائن';
      if (btnMove) btnMove.hidden = true;
      if (btnRot) btnRot.hidden = true;
      if (btnScl) btnScl.hidden = true;
      if (btnDup) btnDup.hidden = true;
      if (btnDes) { btnDes.hidden = false; btnDes.querySelector('span:last-child') && (btnDes.querySelectorAll('span')[1].textContent = 'إلغاء الوضع'); }
    } else if (camOnly) {
      if (title) title.textContent = 'أدوات الكاميرا';
      if (btnMove) btnMove.hidden = false;
      if (btnRot) btnRot.hidden = false;
      if (btnScl) btnScl.hidden = true;
      if (btnDup) btnDup.hidden = true;
      if (btnDes) { btnDes.hidden = false; const sp = btnDes.querySelectorAll('span'); if (sp[1]) sp[1].textContent = 'إلغاء'; }
    } else {
      if (title) title.textContent = 'أدوات الكائن';
      if (btnMove) btnMove.hidden = false;
      if (btnRot) btnRot.hidden = false;
      if (btnScl) btnScl.hidden = false;
      if (btnDup) btnDup.hidden = false;
      if (btnDes) { btnDes.hidden = false; const sp = btnDes.querySelectorAll('span'); if (sp[1]) sp[1].textContent = 'إلغاء'; }
    }
  }
  // الشريط الزمني بيعمل سكرول تلقائي لصف الكائن المحدد (والطبقات بتاعته تحته)
  function scrollToSelRow() {
    const id = st.sel[0]; if (!id || !cur) return;
    const sc = $('#hvScroll'); if (!sc) return;
    const row = $$('#hvRows .hv-row').find(r => r.dataset.oid === id && !r.classList.contains('sub'));
    if (!row) return;
    const delta = row.getBoundingClientRect().top - sc.getBoundingClientRect().top - 6;
    sc.scrollTop = Math.max(0, sc.scrollTop + delta);
  }
  function syncLockUi() {
    const b = document.getElementById('hvLockK'); if (!b) return;
    const o = selObjs()[0];
    b.classList.toggle('on', !!(o && o.lockK));
    b.textContent = o && o.lockK ? '🔒 الكيز مقفول' : '🔓 قفل الكيز';
  }

  /* ---------- تحديد بالماوس على المسرح ---------- */
  function toNdc(e) {
    const r = $('#hvCv').getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  // أقرب ضربة: { oid, cid }
  // أولوية صارمة: أي ضربة عليها compId (أقرب واحدة) قبل أي mesh أصلي أو proxy
  function pickHit(e) {
    stage.ray.setFromCamera(toNdc(e), stage.ecam);
    const hits = stage.ray.intersectObjects(stage.world.children, true);
    const list = [];
    for (const h of hits) {
      let n = h.object;
      while (n && n.userData.oid === undefined) n = n.parent;
      if (!n) continue;
      const cid = h.object.userData.compId || n.userData.compId || null;
      list.push({
        oid: n.userData.oid,
        cid: cid,
        proxy: !!(h.object.userData.__proxy),
        dist: h.distance
      });
    }
    if (!list.length) return null;
    // أقرب ضربة فيها compId
    let bestC = null;
    for (const x of list) {
      if (x.cid && !x.proxy) {
        if (!bestC || x.dist < bestC.dist) bestC = x;
      }
    }
    if (bestC) return bestC;
    let f = list[0];
    if (f.proxy) {
      const alt = list.find(x => x.oid === f.oid && !x.proxy);
      if (alt) f = alt;
    }
    return f;
  }
  function pickAt(e) { const h = pickHit(e); return h ? h.oid : null; }
  function groundAtY(e, y) {
    stage.ray.setFromCamera(toNdc(e), stage.ecam);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const p = new THREE.Vector3();
    return stage.ray.ray.intersectPlane(plane, p) ? { x: p.x, z: p.z } : null;
  }
  /** نقطة الوضع مع مراعاة عدم الاختراق: أعلى سطح تحت المؤشر (كائنات المشهد) أو الأرض */
  function placePointAt(e) {
    if (!stage) return null;
    stage.ray.setFromCamera(toNdc(e), stage.ecam);
    // أرض عند y=0
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const p = new THREE.Vector3();
    if (!stage.ray.ray.intersectPlane(plane, p)) return null;
    let y = 0;
    if (st.ghostSnap) {
      // اجمع meshes الكائنات (بدون الجوست والجيزمو والأرض)
      const targets = [];
      for (const [oid, g] of stage.groups) {
        if (oid === 'cam') continue;
        g.traverse(n => {
          if (n.isMesh && n.visible !== false && !n.userData.__proxy && !n.userData.__compPick) targets.push(n);
        });
      }
      if (targets.length) {
        const hits = stage.ray.intersectObjects(targets, true);
        for (const h of hits) {
          if (h.point && h.point.y > y) y = h.point.y;
        }
      }
    }
    return { x: p.x, y: y, z: p.z };
  }
  function bindStage(cv) {
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onHover);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('pointerleave', () => { if (stage && stage.ghost) stage.ghost.visible = false; });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  function onWheel(e) {
    if (!cur || st.viewCam) return;
    e.preventDefault();
    st.orb.dist = clamp(st.orb.dist * (e.deltaY > 0 ? 1.12 : 0.89), 2, 260);
  }
  function onHover(e) {
    gzHoverUpdate(e);
    if (!stage || !cur || !st.armed) { if (stage && stage.ghost) stage.ghost.visible = false; return; }
    const p = placePointAt(e) || groundAtY(e, 0);
    if (!p || !stage.ghost) return;
    stage.ghost.visible = true;
    const gy = (p.y != null ? p.y : 0);
    stage.ghost.position.set(snapTo(p.x, .5), gy, snapTo(p.z, .5));
  }
  function onDown(e) {
    if (!cur || !stage) return;
    const cv = $('#hvCv');
    if (e.button === 1 || e.button === 2) {
      // سحب الكاميرا بالماوس بيوقف الطيران والمنظور فوراً
      st.flight = null; if (st.fly) setFly(false);
      st.drag = { type: 'orb', mode: e.button === 2 ? 'rot' : 'pan', x: e.clientX, y: e.clientY, o: Object.assign({}, st.orb) };
      capturePtr(cv, e); return;
    }
    if (e.button !== 0) return;
    // منظور الشخصية: الضغط بالزر الشمال ما بيحددش حاجة. من غير قفل الماوس، السحب بيلف النظر
    if (st.fly) {
      if (document.pointerLockElement !== cv) { st.drag = { type: 'flylook', x: e.clientX, y: e.clientY, yaw: st.flyYaw, pitch: st.flyPitch }; capturePtr(cv, e); }
      return;
    }
    if (st.armed) {
      const p = placePointAt(e) || groundAtY(e, 0);
      if (p) {
        const py = (p.y != null ? p.y : 0);
        const o = addObject(st.armed.kind, st.armed.key, [snapTo(p.x, .5), py, snapTo(p.z, .5)]);
        if (o) { select([o.id]); touch(); syncRecUi(); }
        if (!e.shiftKey) disarm(); else hint('➕ اضغط تاني لتحط نسخة (Esc للخروج)');
      }
      return;
    }
    if (st.tool === 'select') {
      const gz = pickGizmo(e);
      const objs = selObjs();
      if (gz && objs.length) {
        for (const o of objs) rememberPose(o);
        const gpos = stage.gizmo.position.clone();
        const r = cv.getBoundingClientRect();
        const toS = v => { const p = v.clone().project(stage.ecam); return { x: (p.x + 1) / 2 * r.width, y: (1 - p.y) / 2 * r.height }; };
        const a0 = toS(gpos), a1 = toS(gpos.clone().add(axV(gz.axis)));
        const vx = a1.x - a0.x, vy = a1.y - a0.y, L = Math.hypot(vx, vy) || 1;
        // مهم: لو محدد جزء (مكون) نحرّك الجزء مش الأب — غير كده المكعبات/الأجزاء ما تتحركش
        st.drag = {
          type: 'gz', gm: gz.gm, axis: gz.axis, sx: e.clientX, sy: e.clientY, moved: false,
          dir: { x: vx / L, y: vy / L }, pxPerUnit: L,
          start: objs.map(o => {
            const x = xformTarget(o);
            return { o: o, x: x, pos: (x.pos || [0, 0, 0]).slice(), rot: (x.rot || [0, 0, 0]).slice(), scl: (x.scl || [1, 1, 1]).slice() };
          })
        };
        if (gz.gm === 'uniform') { st.drag.c0 = toS(gpos); st.drag.d0 = Math.max(6, Math.hypot(e.clientX - st.drag.c0.x, e.clientY - st.drag.c0.y)); }
        if (gz.gm === 'rotate') { st.drag.B = ringBasis(axV(gz.axis)); st.drag.c = gpos.clone(); st.drag.thPrev = ringAngle(e, st.drag.c, st.drag.B); st.drag.acc = 0; }
        // قفل الجيزمو برّه الريكورد لو عليه حركة
        if (!st.recording) {
          const oo = oById(hit && hit.oid);
          if (oo && movesAt(oo, timeOf(oo))) {
            tip('⛔ الكائن عليه حركة — شغّل الريكورد ● للتعديل');
            stage.gzActive = null; gzPaint(null);
            return;
          }
        }
        stage.gzActive = gzPartOf(gz); gzPaint(stage.gzActive, 'active');
        capturePtr(cv, e);
        dragLockStart(e, cv);
        return;
      }
    }
    const hit = pickHit(e);
    const oid = hit ? hit.oid : null;
    if (st.tool === 'place') return;
    if (st.tool === 'delete') {
      if (oid && oid !== 'cam') deleteObjs([oid]); else if (oid === 'cam') tip('الكاميرا ما تتمسحش');
      return;
    }
    if (st.tool === 'boxsel' || st.tool === 'boxdel' || !oid) {
      st.drag = { type: 'marq', x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, mode: st.tool === 'boxdel' ? 'del' : 'sel', shift: e.shiftKey, moved: false };
      capturePtr(cv, e); return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const set = st.sel.slice();
      const i = set.indexOf(oid);
      if (i >= 0) set.splice(i, 1); else set.push(oid);
      select(set);
    } else if (!st.sel.includes(oid)) select([oid]);
    // تحديد الجزء: كليك على جزء (جناح مثلاً) بيحدده هو لوحده فيتحرك ويتدوّر لوحده. Alt+كليك = الكائن كله. Shift/Ctrl = تحديد متعدد (بدون تغيير الجزء)
    if (hit && oid !== 'cam' && !(e.shiftKey || e.ctrlKey || e.metaKey)) {
      const oo = oById(oid);
      const wantC = (!e.altKey && hit.cid && oo && compById(oo, hit.cid)) ? hit.cid : null;
      const curC = (st.selComp && st.selComp.oid === oid) ? st.selComp.cid : null;
      if (wantC !== curC) {
        st.selComp = wantC ? { oid: oid, cid: wantC } : null;
        renderTL(); renderScenes(); renderPane(true);
        if (wantC) tip('🧩 اتحدد الجزء: ' + (compById(oo, wantC).name || '') + ' — Alt+كليك لتحديد الكائن كله');
      }
    }
    const objs = selObjs();
    if (!objs.length) return;
    // برّه الريكورد: لو الكائن عليه حركة (كي/نقطة/أنيميشن) عند الوقت الحالي → ممنوع تحريكه
    if (!st.recording) {
      const locked = objs.filter(o => movesAt(o, timeOf(o)));
      if (locked.length) {
        const now = Date.now();
        if (now - _warnAt > 1200) {
          _warnAt = now;
          tip('⛔ «' + (locked[0].name || locked[0].id) + '» عليه حركة عند الوقت ده — شغّل الريكورد ● عشان تعدّل، أو اقف على نقطة حمرا/كي');
        }
        return;
      }
    }
    for (const o of objs) rememberPose(o);
    const p0 = groundAtY(e, objs[0].pos[1]);
    st.drag = {
      type: 'xf', sx: e.clientX, sy: e.clientY, moved: false, gm: st.gmode,
      hit0: p0, y0: objs[0].pos[1],
      start: objs.map(o => {
        const x = xformTarget(o);
        return { o: o, x: x, pos: x.pos.slice(), rot: x.rot.slice(), scl: (x.scl || [1, 1, 1]).slice() };
      })
    };
    if (st.gmode === 'rotate') {   // تدوير الجسم نفسه: حول محوره الرأسي عند مركزه
      const g0 = stage.groups.get(objs[0].id);
      if (g0) { st.drag.B = ringBasis(new THREE.Vector3(0, 1, 0)); st.drag.c = g0.position.clone(); st.drag.thPrev = ringAngle(e, st.drag.c, st.drag.B); st.drag.acc = 0; }
    }
    capturePtr(cv, e);
    dragLockStart(e, cv);
  }
  /* v247: سحب بلا حدود في Hawa Video — المؤشر بيتقفل وقت سحب الجيزمو/الكائن ونكمّل من movementX/Y */
  function dragLockStart(e, el) {
    const d = st.drag;
    if (!d || (e.pointerType && e.pointerType !== 'mouse')) return;
    d.vx = e.clientX; d.vy = e.clientY;
    if (document.pointerLockElement || !el || !el.requestPointerLock) return;
    try {
      d.lockReq = true; st.dragLockOnly = true;
      const p = el.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => { d.lockReq = false; st.dragLockOnly = false; });
    } catch (_) { d.lockReq = false; st.dragLockOnly = false; }
  }
  function dragProxy(e, d) {
    if (d.vx == null) return e;
    if (document.pointerLockElement) { d.vx += e.movementX || 0; d.vy += e.movementY || 0; }
    else { d.vx = e.clientX; d.vy = e.clientY; }
    return { clientX: d.vx, clientY: d.vy, pointerId: e.pointerId, pointerType: e.pointerType, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey,
             altKey: e.altKey, metaKey: e.metaKey, buttons: e.buttons, button: e.button, movementX: e.movementX, movementY: e.movementY, preventDefault() {} };
  }
  document.addEventListener('pointerlockchange', () => {
    if (st.dragLockOnly && document.pointerLockElement && !st.drag && !st.fly) { st.dragLockOnly = false; try { document.exitPointerLock(); } catch (_) {} }
    if (!document.pointerLockElement) st.dragLockOnly = false;
  });
  function onMove(e) {
    const d = st.drag;
    if (!d || !stage || !cur) return;
    if (d.type === 'gz' || d.type === 'xf') e = dragProxy(e, d);
    if (d.type === 'flylook') {
      st.flyYaw = d.yaw - (e.clientX - d.x) * .005;
      st.flyPitch = clamp(d.pitch - (e.clientY - d.y) * .005, -1.45, 1.45);
      return;
    }
    if (d.type === 'orb') {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.mode === 'rot') { st.orb.yaw = d.o.yaw - dx * .006; st.orb.pitch = clamp(d.o.pitch + dy * .006, -1.4, 1.4); }
      else {
        const k = st.orb.dist * .0016;
        const right = new THREE.Vector3(Math.cos(d.o.yaw), 0, -Math.sin(d.o.yaw));
        st.orb.tx = d.o.tx - right.x * dx * k; st.orb.tz = d.o.tz - right.z * dx * k;
        st.orb.ty = d.o.ty + dy * k;
      }
      return;
    }
    if (d.type === 'marq') {
      d.x1 = e.clientX; d.y1 = e.clientY;
      if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) > 4) d.moved = true;
      drawMarq(d); return;
    }
    if (d.type === 'gz') {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      if (d.gm === 'rotate' && d.B) {
        const deg = ringDeg(d, e);
        for (const s of d.start) {
          const x = s.x || s.o;
          x.rot[d.axis] = e.shiftKey ? Math.round((s.rot[d.axis] + deg) / 15) * 15 : s.rot[d.axis] + deg;
        }
        for (const s of d.start) markEdit(s.o);
        evalObjects(); schedulePane();
        return;
      }
      const along = dx * d.dir.x + dy * d.dir.y; // بالبكسل على اتجاه المحور على الشاشة
      const ax = d.axis;
      for (const s of d.start) {
        const o = s.o;
        const x = s.x || o;
        if (d.gm === 'move') {
          x.pos[ax] = Math.max(ax === 1 && !isCompTarget(x) ? 0 : -1e4, s.pos[ax] + along / d.pxPerUnit);
        } else if (d.gm === 'rotate') {
          const deg = along * .6;
          x.rot[ax] = e.shiftKey ? Math.round((s.rot[ax] + deg) / 15) * 15 : s.rot[ax] + deg;
        } else if (d.gm === 'uniform' && o.kind !== 'camera') {
          const k = clamp(Math.hypot(e.clientX - d.c0.x, e.clientY - d.c0.y) / (d.d0 || 6), .05, 20);
          x.scl = s.scl.map(v => v * k);
        } else if (d.gm === 'scale' && o.kind !== 'camera') {
          const k = clamp(1 + along * .006, .1, 20);
          if (!x.scl) x.scl = [1, 1, 1];
          if (e.shiftKey) x.scl = s.scl.map(v => v * k);
          else x.scl[ax] = s.scl[ax] * k;
        }
      }
      for (const s of d.start) markEdit(s.o);
      evalObjects();
      schedulePane();
      return;
    }
    if (d.type === 'xf') {
      const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      if (d.gm === 'move') {
        // الكاميرا: سحب نسبي لمستوى الشاشة (مش إسقاط على الأرض — كان بيخليها تقفز يمين بعيد)
        const anyCam = d.start.some(s => s.o && s.o.kind === 'camera');
        if (anyCam || e.altKey) {
          // سحب ناعم نسبي لزاوية النظر الحالية (من غير قفز)
          const k = 0.008 * Math.max(2, st.orb.dist * 0.2);
          const yaw = st.orb.yaw;
          const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
          const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
          const up = new THREE.Vector3(0, 1, 0);
          for (const s of d.start) {
            const x = s.x || s.o;
            // يمين/شمال بالـ X الماوس، فوق/تحت بالـ Y، ومع Shift: أمام/خلف
            if (e.shiftKey) {
              x.pos[0] = s.pos[0] + fwd.x * (-dy) * k * 1.2;
              x.pos[1] = s.pos[1];
              x.pos[2] = s.pos[2] + fwd.z * (-dy) * k * 1.2;
            } else {
              x.pos[0] = s.pos[0] + right.x * dx * k;
              x.pos[1] = s.pos[1] - dy * k;
              x.pos[2] = s.pos[2] + right.z * dx * k;
            }
          }
        } else if (e.shiftKey) {
          const up = -dy * .02 * Math.max(1, st.orb.dist * .25);
          for (const s of d.start) {
            const x = s.x || s.o;
            x.pos[1] = Math.max(isCompTarget(x) ? -1e4 : 0, s.pos[1] + up);
          }
        } else if (d.hit0) {
          const h = groundAtY(e, d.y0);
          if (h) {
            const ddx = h.x - d.hit0.x, ddz = h.z - d.hit0.z;
            for (const s of d.start) {
              const x = s.x || s.o;
              x.pos[0] = s.pos[0] + ddx; x.pos[2] = s.pos[2] + ddz;
            }
          }
        }
      } else if (d.gm === 'rotate') {
        const deg = d.B ? ringDeg(d, e) : dx * .6;
        for (const s of d.start) {
          const x = s.x || s.o;
          x.rot[1] = e.shiftKey ? Math.round((s.rot[1] + deg) / 15) * 15 : s.rot[1] + deg;
        }
      } else if (d.gm === 'scale') {
        const k = clamp(1 + (-dy) * .006, .1, 20);
        for (const s of d.start) if (s.o.kind !== 'camera') {
          const x = s.x || s.o;
          x.scl = s.scl.map(v => v * k);
        }
      }
      for (const s of d.start) markEdit(s.o);
      evalObjects();
      schedulePane();
    }
  }
  function onUp(e) {
    const d = st.drag;
    if (!d || (d.type !== 'marq' && d.type !== 'xf' && d.type !== 'orb' && d.type !== 'gz')) return;
    st.drag = null;
    if (d.lockReq) { st.dragLockOnly = false; try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {} }
    if (d.type === 'gz' && stage) { gzPaint(stage.gzActive, ''); stage.gzActive = null; }
    if (d.type === 'marq') {
      drawMarq(null);
      if (!d.moved) { if (!d.shift) select([]); return; }
      const r = $('#hvCv').getBoundingClientRect();
      const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
      const inside = [];
      for (const o of cur.objs) {
        const v = new THREE.Vector3(o.pos[0], o.pos[1] + .5, o.pos[2]).project(stage.ecam);
        const cx = r.left + (v.x + 1) / 2 * r.width, cy = r.top + (1 - v.y) / 2 * r.height;
        if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) inside.push(o.id);
      }
      if (d.mode === 'del') deleteObjs(inside.filter(id => id !== 'cam'));
      else select(d.shift ? Array.from(new Set(st.sel.concat(inside))) : inside);
      return;
    }
    if ((d.type === 'xf' || d.type === 'gz') && d.moved) {
      // لو الابن مربوط بأب مؤقت: حدّث الإزاحة بعد السحب (مهم وقت الريكورد والتعديل)
      if (d.start) {
        for (const s of d.start) {
          const oid = s.o && s.o.id;
          if (oid) try { tpRefreshOffset(oid); } catch (_) {}
        }
      }
      touch(); renderPane();
    }
  }
  function schedulePane() {
    if (_paneRaf) return;
    _paneRaf = requestAnimationFrame(() => { _paneRaf = 0; renderPane(true); });
  }
  function drawMarq(d) {
    const el = $('#hvMarq'), host = $('#hvCv');
    if (!el || !host) return;
    if (!d) { el.hidden = true; return; }
    const hr = host.getBoundingClientRect();
    const x0 = Math.min(d.x0, d.x1) - hr.left, y0 = Math.min(d.y0, d.y1) - hr.top;
    el.hidden = false;
    el.className = 'hv-marq' + (d.mode === 'del' ? ' del' : '');
    el.style.left = x0 + 'px'; el.style.top = y0 + 'px';
    el.style.width = Math.abs(d.x1 - d.x0) + 'px'; el.style.height = Math.abs(d.y1 - d.y0) + 'px';
  }

  /* ---------- إضافة وحذف ---------- */
  function addObject(kind, key, pos) {
    if (!cur) return null;
    let label;
    if (kind === 'ready') label = readyName(key);
    else if (kind === 'fx') label = fxName(key);
    else { const d = sdefById(key); label = d ? d.name : 'كائن برمجي'; }
    const o = {
      id: 'o' + (cur.nid++), kind: kind, key: String(key), label: label, name: label + ' ' + (cur.nid - 1),
      pos: [pos[0], pos[1], pos[2]], rot: [0, 0, 0], scl: [1, 1, 1], track: [], armed: true,
      mode: 'global', lt: 0, open: false, layers: [], src: null, edited: true, color: null,
      comps: [], compUndo: [], compOpen: false
    };
    assignHue(cur, o);
    cur.objs.push(o);
    ensureGroup(o);
    // الكائن البرمجي بينزل بأجزائه الحقيقية (نفس الشكل)، والتعريف المحفوظ بيحرّك الأجزاء بالاسم بس
    if (kind === 'sobj') {
      const dr = sdefById(key);
      if (dr && (dr._hawaRealParts || dr._hawaComps)) {
        ensureRealParts(o); o.compOpen = true;
        if (dr._hawaComps) { try { applyComponentsFile(dr._hawaComps, o); } catch (_) {} }
      }
    }
    applyXf(stage.groups.get(o.id), o, null);
    if (compsOf(o).length) applyCompXf(stage.groups.get(o.id), o, 0);
    hint('✔ اتحط: ' + o.name + (compsOf(o).length ? (' · ' + compsOf(o).length + ' مكون') : '') + ' — Esc للخروج من الوضع');
    renderTL(); renderPane();
    return o;
  }
  function deleteObjs(ids) {
    if (!cur || !ids.length) return;
    for (const id of ids) {
      const g = stage && stage.groups.get(id);
      if (g) { stage.world.remove(g); stage.groups.delete(id); }
      const b = stage && stage.boxes.get(id);
      if (b) { stage.scene.remove(b); stage.boxes.delete(id); }
      const dead = cur.objs.find(o => o.id === id);
      if (dead && dead.src) {
        if (!Array.isArray(cur.delSrc)) cur.delSrc = [];
        if (cur.delSrc.indexOf(String(dead.src)) < 0) cur.delSrc.push(String(dead.src));
      }
      cur.objs = cur.objs.filter(o => o.id !== id);
      cur.pick = (cur.pick || []).filter(x => x !== id);
    }
    st.sel = st.sel.filter(id => ids.indexOf(id) < 0);
    st.selKey = null;
    touch(); renderTL(); renderPane();
  }
  /* ---------- نسخ الكائن (زر ⧉ نسخ جنب التدوير) ----------
     بينسخ الكائن المحدد (أو كذا كائن) نسخة كاملة: الشكل والحركات والكي فريمات والمقاسات.
     النسخة كائن مستقل في المشروع: src = null عشان مزامنة البناء ما تلمسهاش، وما بتتمسحش مع الأصل.
     المكان بيتزحزح شوية عشان ما تتراكبش على الأصل. الكاميرا ما بتتنسخش. */
  function duplicateSelected() {
    if (!cur) return;
    const srcs = selObjs().filter(o => o.kind !== 'camera');
    if (!srcs.length) { tip('اختار كائن الأول عشان تنسخه'); return; }
    const newIds = [], names = [];
    for (const o of srcs) {
      // نسخ عميق كامل (بما فيها label والكلام/النصوص والباراميترز والملفات المضمنة)
      const c = JSON.parse(JSON.stringify(o));
      const base = String(o.name || o.label || 'كائن').replace(/ \(نسخة \d+\)$/, '');
      c.id = 'o' + (cur.nid++);
      c.name = base + ' (نسخة ' + (cur.nid - 1) + ')';
      if (c.label) c.label = String(c.label);   // الكلام/التسمية بتتسحب مع النسخة
      c.src = null;
      c.edited = true;
      // ملفات الحركات: كل نسخة بتاخد نسخ مستقلة من ملفات حركاتها (تعديل حركة النسخة ما يأثرش على الأصل)
      const fmap = new Map();
      c.layers = (c.layers || []).map(L => {
        if (!fmap.has(L.fid)) {
          const f = findAnim(L.fid);
          if (f) {
            const nf = Object.assign({}, f, { id: 'a' + uid() });
            // نص الحركة والباراميترز (بما فيها أي كلام أو ملفات) بتتسخ مستقل
            if (f.text) nf.text = f.text;
            cur.anims.push(nf);
            fmap.set(L.fid, nf.id);
          }
          else fmap.set(L.fid, L.fid);
        }
        const nL = Object.assign({}, L, { id: 'L' + uid(), fid: fmap.get(L.fid) });
        // باراميترز الطبقة (صوت/صورة/نص) بتتسخ مستقل
        if (L.params) nL.params = JSON.parse(JSON.stringify(L.params));
        return nL;
      });
      c.psegs = (c.psegs || []).filter(sg => !sg.temp).map(sg => Object.assign({}, sg, { id: 'p' + uid(), params: JSON.parse(JSON.stringify(sg.params || {})) }));
      (c.tl || []).forEach(lane => { delete lane.tpid; });
      // الكيز والنقط الحمرا بتحفظ مواقع مطلقة، فلازم الإزاحة تتطبق عليها كمان، وإلا النسخة بتقع فوق الأصل
      const DX = [1.5, 0, 1.5];
      const shiftTrack = arr => (arr || []).forEach(k => { if (Array.isArray(k.pos)) k.pos = [k.pos[0] + DX[0], k.pos[1] + DX[1], k.pos[2] + DX[2]]; });
      shiftTrack(c.track);
      (c.tl || []).forEach(lane => shiftTrack(lane.track));
      // الطبقات بتظهر بس لما الكائن يبقى مفتوح، فلو فيه حركات بنفتح النسخة عشان تبان على طول
      c.open = c.layers.length > 0 || !!o.open;
      c.pos = [o.pos[0] + 1.5, o.pos[1], o.pos[2] + 1.5];
      delete c.hue;                 // لون جديد للنسخة عشان تتميز في قائمة المشهد
      assignHue(cur, c);
      cur.objs.push(c);
      const g = ensureGroup(c);
      if (g) applyXf(g, c, null);
      newIds.push(c.id); names.push(c.name);
    }
    select(newIds);                 // النسخ الجديدة بتتحدد على طول
    touch(); renderTL(); renderPane();
    hint('⧉ اتنسخ: ' + names.join('، '));
  }
  function deleteSelectedKey() {
    const sk = st.selKey;
    if (!sk) return false;
    const o = oById(sk.oid);
    if (!o) return false;
    const tr = TR(o);
    // البحث بالمرجع أولاً، ولو اتكسر (بعد إعادة رسم) ندور بالوقت
    let i = tr.indexOf(sk.k);
    if (i < 0 && sk.k && isFinite(+sk.k.t)) {
      i = tr.findIndex(k => Math.abs(k.t - sk.k.t) < 1e-4 && keyMode(k) === keyMode(sk.k));
    }
    if (i < 0) { st.selKey = null; return false; }
    const removed = tr[i];
    tr.splice(i, 1);
    // النقطة الحمرا لما تتمسح، الكي اللي عليها بيتمسح معاها
    if (keyMode(removed) === 'man') {
      for (let j = tr.length - 1; j >= 0; j--) {
        if (keyMode(tr[j]) !== 'man' && Math.abs(tr[j].t - removed.t) <= .03) tr.splice(j, 1);
      }
    }
    st.selKey = null;
    st.selLayer = null;
    touch(); renderTL(); renderPane();
    hint('🗑 اتمسح الكي فريم');
    return true;
  }
  function disarm() {
    st.armed = null;
    if (st.tool === 'place') st.tool = 'select';
    setToolUi(st.tool);
    if (stage) {
      if (stage.ghost) { stage.scene.remove(stage.ghost); stage.ghost = null; }
      const sc = $('#hvStage'); if (sc) sc.classList.remove('hv-armed');
    }
    st.ghostKey = '';
    hint('');
    renderPane();
    syncXfPanel();
  }
  function armItem(kind, key) {
    if (!stage) initStage();
    if (!stage) return;
    st.armed = { kind: kind, key: String(key) };
    st.tool = 'place';
    const k = kind + ':' + key;
    if (!(stage.ghost && st.ghostKey === k)) {
      if (stage.ghost) stage.scene.remove(stage.ghost);
      stage.ghost = makeGhost(kind, key); stage.ghost.visible = false; stage.scene.add(stage.ghost);
      st.ghostKey = k;
    }
    const nm = kind === 'ready' ? readyName(key) : kind === 'fx' ? fxName(key) : ((sdefById(key) || {}).name || 'كائن برمجي');
    hint('📍 اضغط على الأرض لوضع: ' + nm + ' (Esc للإلغاء)');
    $('#hvStage').classList.add('hv-armed');
    setToolUi('place');
    renderPane();
    syncXfPanel();
  }

  /* ---------- الكاميرا والمنظور ---------- */
  function updateEditorCam() {
    const s = stage, o = st.orb;
    if (st.viewCam) {
      const cg = s.groups.get('cam');
      if (cg) { s.ecam.position.copy(cg.position); s.ecam.quaternion.copy(cg.quaternion); }
      return;
    }
    const cp = Math.cos(o.pitch);
    s.ecam.position.set(o.tx + o.dist * cp * Math.sin(o.yaw), o.ty + o.dist * Math.sin(o.pitch), o.tz + o.dist * cp * Math.cos(o.yaw));
    s.ecam.lookAt(o.tx, o.ty, o.tz);
  }
  function syncBoxes() {
    const want = new Set(st.sel);
    for (const [id, b] of stage.boxes) {
      if (!want.has(id) || !stage.groups.has(id)) { stage.scene.remove(b); stage.boxes.delete(id); }
    }
    for (const id of want) {
      const g = stage.groups.get(id);
      if (!g) continue;
      let b = stage.boxes.get(id);
      if (!b) {
        b = new THREE.BoxHelper(g, id === 'cam' ? 0xfb923c : 0x2de2c4);
        b.layers.set(1); stage.scene.add(b); stage.boxes.set(id, b);
      }
      b.update();
    }
  }

  /* ---------- حركات البرمجة: الكود بيتحكم في أجزاء الكائن بالاسم أو #رقم ---------- */
  const CODE_C = new Map();
  const WARNED = new Set();
  function warnCode(name, msg) {
    const k = name + '|' + msg;
    if (WARNED.has(k)) return;
    WARNED.add(k); tip('⚠ ' + name + ': ' + msg);
  }
  function compileCode(text) {
    let r = CODE_C.get(text);
    if (r) return r;
    r = { fn: null, err: null };
    try { r.fn = new Function('t', 'P', 'THREE', 'Math', text); } catch (e) { r.err = e; }
    CODE_C.set(text, r);
    return r;
  }
  function captureNodes(g) {
    const nodes = [];
    g.traverse(n => {
      if (n === g) return;
      n.userData.__rest = { p: n.position.toArray(), r: [n.rotation.x, n.rotation.y, n.rotation.z], s: n.scale.toArray(), v: n.visible };
      nodes.push(n);
    });
    g.userData.nodes = nodes;
  }
  function restoreNodes(nodes) {
    for (const n of nodes) {
      const r = n.userData.__rest; if (!r) continue;
      n.userData.__ap = null;
      n.position.fromArray(r.p); n.rotation.set(r.r[0], r.r[1], r.r[2]); n.scale.fromArray(r.s); n.visible = r.v;
    }
  }
  function nodeOf(nodes, key) {
    if (key == null) return null;
    if (typeof key === 'number') return nodes[key] || null;
    const s = String(key).trim();
    if (s[0] === '#') return nodes[+s.slice(1)] || null;
    return nodes.find(n => n.name === s) || nodes.find(n => n.name && n.name.indexOf(s) >= 0) || null;
  }
  // P: الواجهة اللي الكود بيشوفها. كل الأوامر بتتحسب من الوضع الأصلي كل فريم
  // obj = الكائن الحالي (عشان API الكاميرا الحر — مش مجبور بدوال ثابتة)
  function makeP(nodes, acc, g, fx, obj) {
    const slot = n => { let a = acc.get(n); if (!a) { a = { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], v: null }; acc.set(n, a); } return a; };
    const ctx = { used: 0, lt: 0, st: 0 };
    const isCam = !!(obj && obj.kind === 'camera');
    const P = {
      // زمن الحركة المحلي (من أول الحركة) + زمن المشهد
      t: () => ctx.lt,
      time: () => ctx.st,
      sceneT: () => ctx.st,
      node: key => nodeOf(nodes, key),
      list: nodes.map((n, i) => ({ id: '#' + i, name: n.name || '' })),
      rot: (key, ax, deg) => { const n = nodeOf(nodes, key); const i = { x: 0, y: 1, z: 2 }[ax]; if (!n || i === undefined) return; slot(n).r[i] += (+deg || 0) * D2R; },
      mov: (key, dx, dy, dz) => { const n = nodeOf(nodes, key); if (!n) return; const a = slot(n); a.p[0] += +dx || 0; a.p[1] += +dy || 0; a.p[2] += +dz || 0; },
      scale: (key, x, y, z) => { const n = nodeOf(nodes, key); if (!n) return; const a = slot(n); a.s = [+x || 1, (y == null ? +x : +y) || 1, (z == null ? +x : +z) || 1]; },
      show: (key, on) => { const n = nodeOf(nodes, key); if (!n) return; slot(n).v = !!on; },
      glow: (key, color, intensity) => { const n = nodeOf(nodes, key); if (!n) return; fx.glow.set(n, { c: color || '#fff3b0', i: intensity == null ? 1 : +intensity }); },
      color: (key, hex) => { const n = nodeOf(nodes, key); if (!n || !hex) return; fx.color.set(n, hex); },
      // spawn('box'|'sphere'|'cylinder'|'cone'|'torus'|'ring'|'plane'|'tetra'|'octa'|'icosa', {color, size, pos, parent, glow}) — بيتولّد كل فريم، وبيتشال لو الكود ما طلبوش
      spawn: (kind, opts) => spawnObj(g, ctx, kind, opts || {}, nodes),
      light: opts => spawnObj(g, ctx, 'light', opts || {}, nodes),
      // تحكم حر في الـ HUD من أي ثانية: نص/رموز/إيموجي، صورة، فيديو، موضع، حجم
      // P.hud("اسم", { show, text, media, mode:"image"|"video"|"text", x,y,w,h, color })
      // يشتغل من أي كائن ومن الكاميرا — الصورة/الفيديو بتظهر فوق المشهد (ومعاينة الكاميرا)
      hud: (key, opts) => {
        if (key == null) return;
        const o = opts && typeof opts === 'object' ? opts : {};
        const k = String(key);
        const prev = hudLive.get(k) || {};
        const next = Object.assign({}, prev);
        if (o.show !== undefined) next.show = !!o.show;
        if (o.text !== undefined) next.text = String(o.text);
        if (o.mode !== undefined) next.mode = String(o.mode);
        if (o.color !== undefined) next.color = String(o.color);
        if (o.x != null) next.x = +o.x;
        if (o.y != null) next.y = +o.y;
        if (o.w != null) next.w = +o.w;
        if (o.h != null) next.h = +o.h;
        if (o.media !== undefined || o.mid !== undefined) {
          let mid = o.media != null ? o.media : o.mid;
          if (mid && typeof mid === 'object') {
            if (mid.data) { next.data = mid.data; next.mime = mid.mime || ''; next.mid = mid.mediaId || mid.id || null; }
            else mid = mid.mediaId || mid.id || mid.name || null;
          }
          if (typeof mid === 'string' || typeof mid === 'number') {
            const m = mediaOf(mid);
            next.mid = m ? m.id : String(mid);
            if (m && m.data) { next.data = m.data; next.mime = m.mime; }
            if (!next.mode && m) next.mode = (m.mime || '').indexOf('video/') === 0 ? 'video' : 'image';
          }
        }
        if (o.data !== undefined) next.data = o.data;
        if (o.mime !== undefined) next.mime = o.mime;
        // ephemeral فقط — مربوط بالأنيميشن/الكود، مش عنصر دائم في المشروع
        next._ephemeral = true;
        hudLive.set(k, next);
        const h = hudFind(k);
        if (h) hudLive.set(h.id, next);
      },
      hudShow: (key) => { P.hud(key, { show: true }); },
      hudHide: (key) => { P.hud(key, { show: false }); },
      hudText: (key, text) => { P.hud(key, { show: true, text: text, mode: 'text' }); },
      hudImage: (key, mediaName) => { P.hud(key, { show: true, media: mediaName, mode: 'image' }); },
      hudVideo: (key, mediaName) => { P.hud(key, { show: true, media: mediaName, mode: 'video' }); },
      // اختصار: عرض صورة/فيديو فوق عدسة الكاميرا (نفس HUD، اسم افتراضي cam_overlay)
      overlay: (mediaName, opts) => {
        const o = opts && typeof opts === 'object' ? Object.assign({}, opts) : {};
        if (mediaName != null && o.media === undefined) o.media = mediaName;
        if (!o.mode) {
          const m = mediaOf(o.media);
          o.mode = m && (m.mime || '').indexOf('video/') === 0 ? 'video' : 'image';
        }
        if (o.show === undefined) o.show = true;
        if (o.x == null) o.x = 0; if (o.y == null) o.y = 0;
        if (o.w == null) o.w = 100; if (o.h == null) o.h = 100;
        P.hud(o.name || 'cam_overlay', o);
      },
      // صورة/فيديو على الكائن نفسه في العالم 3D (مش HUD واجهة)
      // P.panel(media|{data}, { pos:[x,y,z], rot:[], size:[w,h], billboard:true })
      panel: (media, opts) => {
        if (!g || typeof THREE === 'undefined') return;
        const o = opts && typeof opts === 'object' ? opts : {};
        let data = null, mime = '';
        if (media && typeof media === 'object' && media.data) { data = media.data; mime = media.mime || ''; }
        else {
          const m = mediaOf(media);
          if (m) { data = m.data; mime = m.mime || ''; }
        }
        if (!data) return;
        const key = 'panel_' + String((media && media.name) || media || 'm').slice(0, 24);
        if (!g.userData._panels) g.userData._panels = {};
        let mesh = g.userData._panels[key];
        const w = (o.size && o.size[0]) || o.w || 1.6, h = (o.size && o.size[1]) || o.h || 0.9;
        if (!mesh) {
          const geo = new THREE.PlaneGeometry(1, 1);
          let mat;
          if ((mime || '').indexOf('video/') === 0) {
            const vid = document.createElement('video');
            vid.src = data; vid.crossOrigin = 'anonymous'; vid.loop = true; vid.muted = true; vid.playsInline = true;
            vid.play().catch(() => {});
            const tex = new THREE.VideoTexture(vid);
            tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
            mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true });
            mesh = new THREE.Mesh(geo, mat);
            mesh.userData._vid = vid;
          } else {
            const img = new Image();
            const tex = new THREE.Texture();
            img.onload = () => { tex.image = img; tex.needsUpdate = true; };
            img.src = data;
            mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, transparent: true });
            mesh = new THREE.Mesh(geo, mat);
          }
          mesh.name = key;
          g.add(mesh);
          g.userData._panels[key] = mesh;
        }
        const pos = o.pos || [0, 1.2, 0];
        mesh.position.set(+pos[0] || 0, +pos[1] || 0, +pos[2] || 0);
        const rot = o.rot || [0, 0, 0];
        mesh.rotation.set((+rot[0] || 0) * D2R, (+rot[1] || 0) * D2R, (+rot[2] || 0) * D2R);
        mesh.scale.set(w, h, 1);
        mesh.visible = o.show !== false;
        if (o.billboard && stage && stage.ecam) {
          mesh.lookAt(stage.ecam.position);
        }
        // فيديو: تشغيل مع التشغيل فقط
        if (mesh.userData._vid) {
          // مزامنة ثواني الفيديو مع زمن المشهد عند السكرول/التشغيل
          try { syncVidToTimeline(mesh.userData._vid, 0); } catch (_) {}
          if (st.playing && mesh.visible) mesh.userData._vid.play().catch(() => {});
          else try { mesh.userData._vid.pause(); } catch (_) {}
        }
      },
      // إزاحة جذر الكائن أثناء الأنيميشن (فوق الكيز والنقط الحمرا — المستخدم يعدّل النقط عادي)
      // P.set(x,y,z) = إزاحة نسبية من وضع الكيز الحالي (مش إحداثيات عالم مطلقة!)
      // P.pos(x,y,z) = موضع عالم مطلق (للكاميرا خصوصاً) — بيحسب الإزاحة من وضع الكيز تلقائي
      set: (x, y, z) => {
        if (!g) return;
        g.userData.codeOff = g.userData.codeOff || { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
        g.userData.codeOff.p = [+x || 0, +y || 0, +z || 0];
      },
      pos: (x, y, z) => {
        if (!g || !obj) return;
        // موضع مطلق في العالم → نحوله لإزاحة عن وضع الكيز الحالي
        const bx = (obj.pos && obj.pos[0]) || 0, by = (obj.pos && obj.pos[1]) || 0, bz = (obj.pos && obj.pos[2]) || 0;
        g.userData.codeOff = g.userData.codeOff || { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
        g.userData.codeOff.p = [(+x || 0) - bx, (+y || 0) - by, (+z || 0) - bz];
      },
      setRot: (rx, ry, rz) => {
        if (!g) return;
        g.userData.codeOff = g.userData.codeOff || { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
        g.userData.codeOff.r = [(+rx || 0) * D2R, (+ry || 0) * D2R, (+rz || 0) * D2R];
      },
      root: (dx, dy, dz) => {
        if (!g) return;
        const off = g.userData.codeOff || (g.userData.codeOff = { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] });
        off.p[0] += +dx || 0; off.p[1] += +dy || 0; off.p[2] += +dz || 0;
      },
      rootPos: (dx, dy, dz) => P.root(dx, dy, dz),
      rootRot: (ax, deg) => {
        if (!g) return;
        const i = { x: 0, y: 1, z: 2 }[ax]; if (i === undefined) return;
        const off = g.userData.codeOff || (g.userData.codeOff = { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] });
        off.r[i] += (+deg || 0) * D2R;
      },
      rootScale: (x, y, z) => {
        if (!g) return;
        const off = g.userData.codeOff || (g.userData.codeOff = { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] });
        off.s = [+x || 1, (y == null ? +x : +y) || 1, (z == null ? +x : +z) || 1];
      },
      // ——— API الكاميرا الحر (يشتغل لما الحركة على الكاميرا) ———
      // عدسة متغيرة: زاوية الرؤية بالدرجات (افتراضي 55)
      fov: (deg) => {
        if (!isCam || !obj) return;
        const v = +deg;
        if (!isFinite(v) || v < 5 || v > 170) return;
        obj.fov = v;
        if (g) g.userData.camFov = v;
      },
      // قرب/بعد القص (near / far)
      near: (n) => { if (!isCam || !obj) return; const v = +n; if (isFinite(v) && v > 0) { obj.near = v; if (g) g.userData.camNear = v; } },
      far: (n) => { if (!isCam || !obj) return; const v = +n; if (isFinite(v) && v > 0) { obj.far = v; if (g) g.userData.camFar = v; } },
      // وجّه الكاميرا لنقطة في العالم (يحسب الدوران من الموضع الحالي)
      lookAt: (x, y, z) => {
        if (!isCam || !g) return;
        const tx = +x || 0, ty = +y || 0, tz = +z || 0;
        const dx = tx - g.position.x, dy = ty - g.position.y, dz = tz - g.position.z;
        const yaw = Math.atan2(dx, dz) * R2D;
        const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * R2D;
        g.userData.codeOff = g.userData.codeOff || { p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
        // lookAt يستبدل دوران الكود لهذه الفريم (فوق الكيز)
        const baseRx = (obj.rot[0] || 0) * D2R, baseRy = (obj.rot[1] || 0) * D2R, baseRz = (obj.rot[2] || 0) * D2R;
        g.userData.codeOff.r = [pitch * D2R - baseRx, yaw * D2R - baseRy, 0 - baseRz];
      },
      // قراءة حالة الكاميرا (مفيد في الكود)
      camPos: () => g ? [g.position.x, g.position.y, g.position.z] : [0, 0, 0],
      camRot: () => obj ? obj.rot.slice() : [0, 0, 0],
      camFov: () => (obj && obj.fov != null) ? +obj.fov : 55,
      // ——— مؤثرات التصوير (blur / فيلم / vignette / grade) ———
      // تشتغل على معاينة الكاميرا والتصدير. القيم بتتساب على الكاميرا لحد ما تتغيّر.
      blur: (px) => { if (!isCam || !obj) return; ensureCamFx(obj).blur = clamp(+px || 0, 0, 24); },
      film: (on) => { if (!isCam || !obj) return; ensureCamFx(obj).film = !!on; },
      vignette: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).vignette = clamp(+n || 0, 0, 1); },
      grain: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).grain = clamp(+n || 0, 0, 1); },
      saturate: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).saturate = clamp(+n || 1, 0, 3); },
      contrast: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).contrast = clamp(+n || 1, 0, 3); },
      brightness: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).brightness = clamp(+n || 1, 0, 3); },
      sepia: (n) => { if (!isCam || !obj) return; ensureCamFx(obj).sepia = clamp(+n || 0, 0, 1); },
      // دفعة واحدة: P.grade({ blur, film, vignette, grain, saturate, contrast, brightness, sepia })
      grade: (opts) => {
        if (!isCam || !obj || !opts || typeof opts !== 'object') return;
        const fx = ensureCamFx(obj);
        if (opts.blur != null) fx.blur = clamp(+opts.blur || 0, 0, 24);
        // film: true/false أو رقم >0 = شغال
        if (opts.film != null) fx.film = (typeof opts.film === 'number') ? (+opts.film > 0) : !!opts.film;
        if (opts.vignette != null) fx.vignette = clamp(+opts.vignette || 0, 0, 1);
        if (opts.grain != null) fx.grain = clamp(+opts.grain || 0, 0, 1);
        if (opts.saturate != null) fx.saturate = clamp(+opts.saturate || 1, 0, 3);
        if (opts.contrast != null) fx.contrast = clamp(+opts.contrast || 1, 0, 3);
        if (opts.brightness != null) fx.brightness = clamp(+opts.brightness || 1, 0, 3);
        if (opts.sepia != null) fx.sepia = clamp(+opts.sepia || 0, 0, 1);
      },
      // رجّع مؤثرات التصوير للافتراضي
      clearGrade: () => { if (!isCam || !obj) return; obj.camFx = defaultCamFx(); }
    };
    P.__ctx = ctx;
    return P;
  }
  function defaultCamFx() {
    return { blur: 0, film: false, vignette: 0, grain: 0, saturate: 1, contrast: 1, brightness: 1, sepia: 0 };
  }
  function ensureCamFx(o) {
    if (!o.camFx || typeof o.camFx !== 'object') o.camFx = defaultCamFx();
    return o.camFx;
  }
  function camFxOf() {
    const o = oById('cam');
    return o ? ensureCamFx(o) : defaultCamFx();
  }
  // سلسلة CSS filter لمعاينة الكاميرا / نافذة التشغيل
  function camFxCss(fx) {
    fx = fx || defaultCamFx();
    const parts = [];
    if (fx.blur > .05) parts.push('blur(' + (+fx.blur).toFixed(2) + 'px)');
    let sat = fx.saturate, con = fx.contrast, bri = fx.brightness, sep = fx.sepia;
    if (fx.film) {
      sat = Math.min(sat, .75); con = Math.max(con, 1.15); bri = Math.min(bri, .95); sep = Math.max(sep, .18);
    }
    if (Math.abs(sat - 1) > .01) parts.push('saturate(' + sat.toFixed(3) + ')');
    if (Math.abs(con - 1) > .01) parts.push('contrast(' + con.toFixed(3) + ')');
    if (Math.abs(bri - 1) > .01) parts.push('brightness(' + bri.toFixed(3) + ')');
    if (sep > .01) parts.push('sepia(' + sep.toFixed(3) + ')');
    return parts.length ? parts.join(' ') : 'none';
  }
  function applyCamFxUi() {
    const css = camFxCss(camFxOf());
    const pip = $('#hvPip');
    if (pip && pip.style.filter !== css) pip.style.filter = css;
    // vignette / grain كطبقة فوق الـ pip
    let ov = $('#hvPipFx');
    const box = $('#hvPipBox');
    if (box) {
      const fx = camFxOf();
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'hvPipFx';
        ov.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:2';
        box.style.position = box.style.position || 'relative';
        box.appendChild(ov);
      }
      const vig = fx.vignette || (fx.film ? .35 : 0);
      const grain = fx.grain || (fx.film ? .12 : 0);
      ov.style.boxShadow = vig > .01 ? ('inset 0 0 ' + Math.round(40 + vig * 80) + 'px rgba(0,0,0,' + (0.25 + vig * 0.55).toFixed(2) + ')') : 'none';
      ov.style.opacity = '1';
      ov.style.background = grain > .01
        ? ('url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'3\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\' opacity=\'' + (0.15 + grain * 0.5).toFixed(2) + '\'/%3E%3C/svg%3E")')
        : 'none';
      ov.style.mixBlendMode = grain > .01 ? 'overlay' : 'normal';
    }
    // نافذة التشغيل لو مفتوحة
    const pwCv = document.querySelector('#hvPlayWin canvas, .hv-pw-stage canvas');
    if (pwCv && pwCv.style.filter !== css) pwCv.style.filter = css;
  }
  const GEO_C = {};
  function geoFor(kind) {
    if (!GEO_C[kind]) {
      GEO_C[kind] = kind === 'sphere' ? new THREE.SphereGeometry(.5, 16, 12)
        : kind === 'cylinder' ? new THREE.CylinderGeometry(.5, .5, 1, 16)
        : kind === 'cone' ? new THREE.ConeGeometry(.5, 1, 16)
        : kind === 'torus' ? new THREE.TorusGeometry(.5, .15, 10, 24)
        : kind === 'ring' ? new THREE.RingGeometry(.35, .5, 32)
        : kind === 'plane' ? new THREE.PlaneGeometry(1, 1)
        : kind === 'tetra' ? new THREE.TetrahedronGeometry(.5)
        : kind === 'octa' ? new THREE.OctahedronGeometry(.5)
        : kind === 'icosa' ? new THREE.IcosahedronGeometry(.5)
        : new THREE.BoxGeometry(1, 1, 1);
    }
    return GEO_C[kind];
  }
  function spawnObj(g, ctx, kind, o, nodes) {
    const i = ctx.used++;
    const pool = g.userData.pool || (g.userData.pool = []);
    const isLight = kind === 'light';
    const k = isLight ? 'light' : (GEO_NAMES.indexOf(kind) >= 0 ? kind : 'box');
    let obj = pool[i];
    if (!obj || obj.__kind !== k) {
      if (obj && obj.parent) obj.parent.remove(obj);
      obj = isLight ? new THREE.PointLight(0xffffff, 1, 8) : new THREE.Mesh(geoFor(k), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .6 }));
      obj.__kind = k; obj.userData.__spawn = true;
      pool[i] = obj;
    }
    const target = o.parent != null ? (nodeOf(nodes, o.parent) || g) : g;
    if (obj.parent !== target) { if (obj.parent) obj.parent.remove(obj); target.add(obj); }
    obj.visible = true;
    const p = o.pos || [0, 0, 0];
    obj.position.set(+p[0] || 0, +p[1] || 0, +p[2] || 0);
    if (isLight) {
      obj.color.set(o.color || '#ffffff');
      obj.intensity = o.intensity == null ? 1 : +o.intensity;
      obj.distance = o.distance == null ? 8 : +o.distance;
    } else {
      const s = o.size == null ? [1, 1, 1] : (Array.isArray(o.size) ? o.size : [o.size, o.size, o.size]);
      obj.scale.set(+s[0] || 1, +s[1] || 1, +s[2] || 1);
      // الاتجاه: aim = اتجاه المحور الطويل (Y) للجسم، أو rot = دوران بالدرجات. من غير الاتنين الدوران بيرجع صفر
      if (Array.isArray(o.aim) && o.aim.length >= 3) {
        const av = new THREE.Vector3(+o.aim[0] || 0, +o.aim[1] || 0, +o.aim[2] || 0);
        if (av.lengthSq() > 1e-10) obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), av.normalize());
        else obj.quaternion.identity();
      } else if (Array.isArray(o.rot) && o.rot.length >= 3) {
        obj.rotation.set((+o.rot[0] || 0) * D2R, (+o.rot[1] || 0) * D2R, (+o.rot[2] || 0) * D2R);
      } else {
        obj.rotation.set(0, 0, 0);
      }
      obj.material.color.set(o.color || '#ffffff');
      if (o.glow != null) { obj.material.emissive.set(o.glowColor || o.color || '#ffffff'); obj.material.emissiveIntensity = +o.glow; }
      else { obj.material.emissive.set(0x000000); obj.material.emissiveIntensity = 0; }
    }
    return obj;
  }
  // توهج/ألوان على الأجزاء الموجودة: بتتطبق كل فريم، وبترجع للأصل لما الكود يسيبها
  function touchMat(m) {
    if (m.__base) return;
    m.__base = { c: m.material.color ? m.material.color.clone() : null, e: m.material.emissive ? m.material.emissive.clone() : null, ei: m.material.emissiveIntensity || 0 };
  }
  function restoreMat(m) {
    const b = m.__base; if (!b || !m.material) return;
    if (b.c && m.material.color) m.material.color.copy(b.c);
    if (b.e && m.material.emissive) { m.material.emissive.copy(b.e); m.material.emissiveIntensity = b.ei; }
  }
  function applyMats(g, glowMap, colorMap) {
    const prev = g.userData.touched || new Set();
    const want = new Map();
    const want1 = m => {
      if (!m.isMesh || !m.material || Array.isArray(m.material) || m.userData.__spawn) return null;
      let w = want.get(m); if (!w) { w = {}; want.set(m, w); } return w;
    };
    if (glowMap) glowMap.forEach((v, n) => n.traverse(m => { const w = want1(m); if (w && m.material.emissive) { w.e = v.c; w.ei = v.i; } }));
    if (colorMap) colorMap.forEach((hex, n) => n.traverse(m => { const w = want1(m); if (w && m.material.color) w.c = hex; }));
    for (const m of prev) if (!want.has(m)) restoreMat(m);
    for (const [m, w] of want) {
      touchMat(m); restoreMat(m);
      if (w.c) m.material.color.set(w.c);
      if (w.e) { m.material.emissive.set(w.e); m.material.emissiveIntensity = w.ei; }
    }
    g.userData.touched = new Set(want.keys());
  }
  function resetCode(g, nodes) {
    restoreNodes(nodes);
    applyMats(g, null, null);
    if (g.userData.pool) for (const m of g.userData.pool) if (m) m.visible = false;
    g.userData.codeOn = false;
  }
  function runCodeLayers(o, g, t) {
    const nodes = g.userData.nodes || [];
    const codes = [];
    if (o.kind === 'fx' && t >= 0) { const mi = fxMoveInfo(o.key); if (mi) codes.push({ info: mi, lt: Math.min(t, mi.dur), L: null }); }
    for (const L of o.layers || []) {
      const info = animInfo(findAnim(L.fid));
      if (!info || !info.isCode) continue;
      const lt = layerLt(L, info, t);
      if (lt === null) continue;
      codes.push({ info: info, lt: L.loop ? lt : Math.min(lt, info.dur), L: L });
    }
    // صفّر إزاحة الجذر كل فريم — الكود يكتبها من جديد لو حابب
    const prevOff = g.userData.codeOff;
    g.userData.codeOff = null;
    if (!codes.length) {
      if (g.userData.codeOn) resetCode(g, nodes);
      // لو كان في إزاحة جذر من فريم سابق، نرجع applyXf
      if (prevOff) {
        const a = o.layers && o.layers.length ? animAt(o, t) : null;
        applyXf(g, o, a);
        g.userData.xk = null;
      }
      return;
    }
    restoreNodes(nodes);
    g.userData.codeOn = true;
    const acc = new Map();
    const fx = { glow: new Map(), color: new Map() };
    const P = makeP(nodes, acc, g, fx, o);
    for (const c of codes) {
      const cc = compileCode(c.info.code);
      if (cc.err) { warnCode(c.info.name, 'خطأ في الكود: ' + cc.err.message); continue; }
      // حدّث زمن الحركة/المشهد قبل تشغيل الكود (P.t / P.sceneT)
      if (P.__ctx) { P.__ctx.lt = c.lt; P.__ctx.st = t; }
      // بارامترات: افتراضي تعريف الكائن البرمجي/المؤثر + بارامترات الحركة + فترات المشهد
      const baseDef = (o.kind === 'sobj' || o.kind === 'fx') ? objectParamsAt(o, t) : {};
      P.params = Object.assign({}, baseDef, paramValues(c.info, c.L), segParamsAt(o, t));
      // لو الحركة على الكاميرا وفي params بأسماء المؤثرات — نطبّقها قبل/مع الكود
      if (o.kind === 'camera' && P.params) {
        const pr = P.params;
        if (pr.fov != null) P.fov(pr.fov);
        if (pr.blur != null) P.blur(pr.blur);
        if (pr.film != null) P.film(pr.film === true || pr.film === 'true' || pr.film === 1 || +pr.film > 0 || pr.film === 'فيلم');
        if (pr.vignette != null) P.vignette(pr.vignette);
        if (pr.grain != null) P.grain(pr.grain);
        if (pr.saturate != null) P.saturate(pr.saturate);
        if (pr.contrast != null) P.contrast(pr.contrast);
        if (pr.brightness != null) P.brightness(pr.brightness);
        if (pr.sepia != null) P.sepia(pr.sepia);
        if (pr.near != null) P.near(pr.near);
        if (pr.far != null) P.far(pr.far);
      }
      try { cc.fn(c.lt, P, THREE, Math); } catch (e) { warnCode(c.info.name, 'الكود وقع: ' + e.message); }
    }
    for (const [n, a] of acc) {
      const r = n.userData.__rest; if (!r) continue;
      n.position.set(r.p[0] + a.p[0], r.p[1] + a.p[1], r.p[2] + a.p[2]);
      n.rotation.set(r.r[0] + a.r[0], r.r[1] + a.r[1], r.r[2] + a.r[2]);
      n.scale.set(r.s[0] * a.s[0], r.s[1] * a.s[1], r.s[2] * a.s[2]);
      n.visible = a.v == null ? r.v : a.v;
    }
    applyMats(g, fx.glow, fx.color);
    const pool = g.userData.pool;
    if (pool) for (let i = P.__ctx.used; i < pool.length; i++) if (pool[i]) pool[i].visible = false;
    // إزاحة الجذر فوق وضع الكيز/النقط الحمرا (من غير ما تمس الداتا — التعديل اليدوي على النقط يفضل شغال)
    const off = g.userData.codeOff;
    if (off) {
      g.position.x += off.p[0]; g.position.y += off.p[1]; g.position.z += off.p[2];
      g.rotation.x += off.r[0]; g.rotation.y += off.r[1]; g.rotation.z += off.r[2];
      g.scale.x *= off.s[0]; g.scale.y *= off.s[1]; g.scale.z *= off.s[2];
      g.userData.xk = null; // أجبر applyXf يعيد الحساب لو الكيز اتغيرت
    }
  }
  // قايمة أجزاء الكائن (للتلقائي): المعرّف + الاسم + المحور (pivot) + الحجم
  function partsOf(o) {
    if (!stage) return null;
    const g = stage.groups.get(o.id) || ensureGroup(o);
    if (!g || !g.userData.nodes) return null;
    g.updateMatrixWorld(true);
    return g.userData.nodes.map((n, i) => {
      const b = new THREE.Box3().setFromObject(n);
      const sz = b.isEmpty() ? [0, 0, 0] : [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map(v => +v.toFixed(2));
      return { id: '#' + i, name: n.name || '', type: n.isMesh ? 'mesh' : 'group', pos: n.position.toArray().map(v => +v.toFixed(2)), size: sz };
    });
  }

  /* ---------- نافذة التشغيل: معاينة من عين الكاميرا + تحكم ---------- */
  function pwOpen(open) {
    pwOn = !!open;
    const w = $('#hvPw'); if (w) { w.hidden = !pwOn; w.classList.toggle('hv-pw-full', pwOn); }
    const b = $('#hvPwOpen'); if (b) b.classList.toggle('on', pwOn);
    if (pwOn) { initPlayWin(); pwResize(); }
  }
  function initPlayWin() {
    if (pwState || typeof THREE === 'undefined') return;
    const cv = $('#hvPwCv'); if (!cv) return;
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    pwState = { renderer: renderer, cam: new THREE.PerspectiveCamera(55, 16 / 9, .05, 800) };
  }
  function pwResize() {
    if (!pwState) return;
    const scr = $('#hvPw .hv-pw-screen'); if (!scr) return;
    const full = !!($('#hvPw') && $('#hvPw').classList.contains('hv-pw-full'));
    const w = Math.max(200, scr.clientWidth);
    const h = full ? Math.max(120, scr.clientHeight) : Math.round(w * 9 / 16);
    pwState.renderer.setSize(w, h, false);
    pwState.cam.aspect = w / h; pwState.cam.updateProjectionMatrix();
  }
  function renderPlayWin() {
    const s = stage, p = pwState;
    if (!p || !s) return;
    const hidden = [];
    const hide = o => { if (o && o.visible) { hidden.push(o); o.visible = false; } };
    hide(s.gizmo); hide(s.ghost); s.boxes.forEach(b => hide(b));
    const cg = s.groups.get('cam');
    if (cg) { hide(cg); p.cam.position.copy(cg.position); p.cam.quaternion.copy(cg.quaternion); }
    else { p.cam.position.copy(s.ecam.position); p.cam.quaternion.copy(s.ecam.quaternion); }
    p.renderer.render(s.scene, p.cam);
    for (const o of hidden) o.visible = true;
  }
  function pwSync() {
    if (!cur) return;
    const seek = $('#hvPwSeek'), tm = $('#hvPwTime'), pl = $('#hvPwPlay'), bd = $('#hvPwBadge'), lp = $('#hvPwLoop');
    if (seek) { seek.max = cur.len; if (document.activeElement !== seek) seek.value = st.t; }
    if (tm) { const v = fmtT(st.t) + ' / ' + fmtT(cur.len); if (tm.textContent !== v) tm.textContent = v; }
    if (pl) { const v = st.playing && !st.recording ? '⏸' : '▶'; if (pl.dataset.g !== v) { pl.dataset.g = v; pl.textContent = v; } }
    if (bd) {
      const v = st.recording ? '● REC' : (st.playing ? '▶ PLAY' : '■ STOP');
      if (bd.textContent !== v) bd.textContent = v;
      bd.classList.toggle('rec', st.recording); bd.classList.toggle('play', st.playing && !st.recording);
    }
    if (lp) lp.classList.toggle('on', st.loop);
  }
  let sndVol = 1, sndMuted = false;   // مستوى الصوت وكتمه (الشاشة الكاملة + الـ HUD)
  function bindPlayWin() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('hvFly', () => setFly(!st.fly));
    on('hvPwOpen', () => pwOpen(!pwOn));
    on('hvPwClose', () => pwOpen(false));
    on('hvPwBack', () => pwOpen(false));
    // الشاشة الكاملة بتتحط على الـ body عشان ما تتقصش من أي حاوية (overflow / transform)
    const pwEl = document.getElementById('hvPw');
    if (pwEl && pwEl.parentNode !== document.body) document.body.appendChild(pwEl);
    window.addEventListener('keydown', e => {
      if (pwOn && e.key === 'Escape') { e.stopImmediatePropagation(); pwOpen(false); }
    }, true);
    window.addEventListener('resize', () => { if (pwOn) pwResize(); });
    on('hvPwPlay', () => togglePlay());
    on('hvPwStop', () => { stopAll(); setT(0); renderTL(); });
    on('hvPwMute', () => { sndMuted = !sndMuted; applySound(); });
    on('hvMuteMain', () => { sndMuted = !sndMuted; applySound(); });
    const vm = document.getElementById('hvVolMain');
    if (vm) vm.addEventListener('input', () => { sndVol = clamp(+vm.value, 0, 1); if (sndVol > 0) sndMuted = false; applySound(); });
    on('hvPwCancel', () => { stopAll(); pauseHud(); pwOpen(false); });
    const vr = document.getElementById('hvPwVol');
    if (vr) vr.addEventListener('input', () => { sndVol = clamp(+vr.value, 0, 1); if (sndVol > 0) sndMuted = false; applySound(); });
    on('hvPwRew', () => { stopAll(); setT(0); renderTL(); });
    on('hvPwLoop', () => { st.loop = !st.loop; syncRecUi(); });
    const seek = document.getElementById('hvPwSeek');
    if (seek) seek.addEventListener('input', () => { if (!cur) return; if (st.playing) stopAll(); setT(+seek.value); });
    const w = document.getElementById('hvPw'), head = document.getElementById('hvPwHead');
    if (w && head) {
      let drag = null;
      head.addEventListener('pointerdown', e => {
        if (e.target.closest('button') || w.classList.contains('hv-pw-full')) return;
        const r = w.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        try { head.setPointerCapture(e.pointerId); } catch (_) {}
      });
      head.addEventListener('pointermove', e => {
        if (!drag) return;
        const hr = $('#hvStage .hv-view').getBoundingClientRect();
        w.style.left = clamp(e.clientX - drag.dx - hr.left, 0, hr.width - 120) + 'px';
        w.style.top = clamp(e.clientY - drag.dy - hr.top, 0, hr.height - 40) + 'px';
      });
      const end = () => { drag = null; };
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
    }
  }

  /* ---------- التحكم بالكيبورد والماوس: WASD للتحرك · Ctrl لمنظور الشخصية ---------- */
  const MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, KeyQ: 1, KeyE: 1, Space: 1, ShiftLeft: 1, ShiftRight: 1 };
  st.keys = {};
  function typing(e) {
    const tg = e.target;
    return !!(tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable));
  }
  function camEye() {
    const cp = Math.cos(st.orb.pitch);
    return [st.orb.tx + st.orb.dist * cp * Math.sin(st.orb.yaw), st.orb.ty + st.orb.dist * Math.sin(st.orb.pitch), st.orb.tz + st.orb.dist * cp * Math.cos(st.orb.yaw)];
  }
  // قفل الماوس: لو المتصفح رفض (مش user gesture) بنكمّل بالسحب، والخطأ ما يطلعش كـ رسالة
  // التقاط المؤشر بيترمى أحياناً (مثلاً وهو مقفول)، والخطأ ده ما يطلعش للمستخدم
  function capturePtr(el, e) {
    try { if (el && el.setPointerCapture) el.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function lockPointer() {
    const cv = $('#hvCv');
    if (!cv || !cv.requestPointerLock) return;
    try {
      const p = cv.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }
  function setFly(on) {
    if (!cur) { tip('افتح مشروع الأول'); return; }
    st.fly = !!on;
    if (st.fly) {
      // نبدأ من مكان الكاميرا الحالي وبنفس اتجاهها
      const e = camEye(), cp = Math.cos(st.orb.pitch);
      const F = [-cp * Math.sin(st.orb.yaw), -Math.sin(st.orb.pitch), -cp * Math.cos(st.orb.yaw)];
      st.flyEye = e;
      st.flyYaw = Math.atan2(F[0], F[2]);
      st.flyPitch = Math.asin(clamp(F[1], -1, 1));
      lockPointer();
    } else {
      st.drag = st.drag && st.drag.type === 'flylook' ? null : st.drag;
      if (document.pointerLockElement && document.exitPointerLock) { try { document.exitPointerLock(); } catch (_) {} }
    }
    syncFlyUi();
    hint(st.fly ? '🎥 منظور الشخصية: WASD للمشي · الماوس للنظر · Space فوق · Shift تحت · Ctrl أو Esc للخروج' : '🎥 خرجت من منظور الشخصية');
  }
  function syncFlyUi() { const b = $('#hvFly'); if (b) b.classList.toggle('on', !!st.fly); }
  // كل فريم: لو منظور الشخصية → الكاميرا بتتحرك كشخص. لو لأ → WASD بيحرّك نقطة النظر
  function moveTick(dt) {
    const k = st.keys || {};
    if (!Object.keys(k).some(x => MOVE_KEYS[x] && k[x])) {
      if (st.fly) flyCamSet();
      return;
    }
    const run = 1;
    if (st.fly) {
      const fh = [Math.sin(st.flyYaw), 0, Math.cos(st.flyYaw)];
      const rt = [-Math.cos(st.flyYaw), 0, Math.sin(st.flyYaw)];
      let mx = 0, my = 0, mz = 0;
      if (k.KeyW) { mx += fh[0]; mz += fh[2]; }
      if (k.KeyS) { mx -= fh[0]; mz -= fh[2]; }
      if (k.KeyD) { mx += rt[0]; mz += rt[2]; }
      if (k.KeyA) { mx -= rt[0]; mz -= rt[2]; }
      if (k.Space || k.KeyE) my += 1;    // Space = فوق
      if (k.ShiftLeft || k.ShiftRight || k.KeyQ) my -= 1; // Shift = تحت
      const len = Math.hypot(mx, my, mz) || 1, sp = 7 * (st.moveSpeed || 1) * run * dt;
      st.flyEye[0] += mx / len * sp; st.flyEye[1] += my / len * sp; st.flyEye[2] += mz / len * sp;
      flyCamSet();
      return;
    }
    // WASD بدون منظور الشخصية: بيحرّك نقطة النظر على الأرض
    const sp = st.orb.dist * .5 * (st.moveSpeed || 1) * run * dt;
    const yaw = st.orb.yaw;
    const fwd = [-Math.sin(yaw), -Math.cos(yaw)], rt = [Math.cos(yaw), -Math.sin(yaw)];
    let dx = 0, dz = 0;
    if (k.KeyW) { dx += fwd[0]; dz += fwd[1]; }
    if (k.KeyS) { dx -= fwd[0]; dz -= fwd[1]; }
    if (k.KeyD) { dx += rt[0]; dz += rt[1]; }
    if (k.KeyA) { dx -= rt[0]; dz -= rt[1]; }
    st.orb.tx += dx * sp; st.orb.tz += dz * sp;
    if (k.Space || k.KeyE) st.orb.ty += sp; // Space = فوق
    if (k.ShiftLeft || k.ShiftRight || k.KeyQ) st.orb.ty = Math.max(0, st.orb.ty - sp); // Shift = تحت
  }
  // يحط نقطة النظر قدام عين الشخصية بنفس الاتجاه
  function flyCamSet() {
    const e = st.flyEye, cp = Math.cos(st.flyPitch), D = 6;
    const F = [cp * Math.sin(st.flyYaw), Math.sin(st.flyPitch), cp * Math.cos(st.flyYaw)];
    st.orb.tx = e[0] + D * F[0]; st.orb.ty = e[1] + D * F[1]; st.orb.tz = e[2] + D * F[2];
    st.orb.yaw = st.flyYaw + Math.PI; st.orb.pitch = -st.flyPitch; st.orb.dist = D;
  }
  window.addEventListener('keydown', e => {
    if (!isActive() || typing(e)) return;
    // Ctrl مش بيفعّل منظور الشخصية — محفوظ للتحديد المتعدد والزوم في شريط الزمن
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      // فوق شريط الزمن: ما نعملش حاجة (الزوم بالعجلة شغال)
      const overTl = e.target && e.target.closest && e.target.closest('#hvTL, #hvScroll, #hvRows, #hvRuler');
      if (overTl) { e.stopPropagation(); return; }
      return;
    }
    if (e.key === 'Escape' && st.fly) { e.stopImmediatePropagation(); setFly(false); return; }
    if (MOVE_KEYS[e.code]) {
      st.keys[e.code] = true; if (!e.ctrlKey && !e.metaKey) e.preventDefault();
      if (e.code === 'Space') { const ae = document.activeElement; if (ae && ae.tagName === 'BUTTON') ae.blur(); }
    }
  }, true);
  window.addEventListener('keyup', e => {
    if (e.code) delete st.keys[e.code];
    if (isActive() && e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('blur', () => { st.keys = {}; });
  window.addEventListener('mousemove', e => {
    if (!st.fly || !isActive() || document.pointerLockElement !== $('#hvCv')) return;
    st.flyYaw -= e.movementX * .0025;
    st.flyPitch = clamp(st.flyPitch - e.movementY * .0025, -1.45, 1.45);
  });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && st.fly) setFly(false); });

  /* ---------- الحلقة الأساسية ---------- */
  // أي خطأ في خطوة من الفريم ما يوقفش الحلقة كلها، ويتسجل مرة واحدة بس في الكونسول (من غير رسائل على الشاشة)
  const RUN_WARN = new Set();
  function safeRun(name, fn) {
    try { fn(); } catch (e) { if (!RUN_WARN.has(name)) { RUN_WARN.add(name); console.warn('[hawa-video] ' + name, e); } }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (!stage || !stage.active) return;
    if (exportJob) return;   // أثناء التصدير: الفيوير بيقف عشان الفيديو يتسجل بسلاسة (المشهد بيتحسب في التصدير نفسه)
    // من غير مشروع (قائمة المشاريع): لوبي — شخصية المحرك تتنفس والكاميرا بتلف حولها
    if (!cur) {
      if (stage.groups && stage.groups.size) clearStageGroups();
      if (stage.gizmo) stage.gizmo.visible = false;
      if (stage.frust) stage.frust.visible = false;
      if (stage.ghost) stage.ghost.visible = false;
      const xf = document.getElementById('hvXfPanel'); if (xf) xf.hidden = true;
      if (!_lobby) startLobby();
      tickLobby(now);
      stage.renderer.render(stage.scene, stage.ecam);
      return;
    }
    const dt = clamp((now - stage.last) / 1000, 0, .1);
    stage.last = now;
    // الريكورد: الوقت واقف، بس التشغيل العادي بيتقدم
    if (st.playing && !st.recording) {
      st.t += dt * (st.playRate > 0 ? st.playRate : 1);
      if (st.t >= cur.len) {
        if (st.loop) st.t = 0;
        else { stopAll(); st.t = cur.len; }
      }
    }
    safeRun('fly', () => { stepFly(now); moveTick(dt); });
    safeRun('objects', evalObjects);
    safeRun('hud', () => { renderHud(); updateHud(); });
    syncBoxes();
    updateEditorCam();
    updateGizmo();
    const camG = stage.groups.get('cam');
    const camWasV = camG ? camG.visible : false;
    if (st.viewCam && camG) camG.visible = false;
    if (stage.frust && camG) { stage.frust.position.copy(camG.position); stage.frust.quaternion.copy(camG.quaternion); stage.frust.visible = !st.viewCam && LAYOUT.frust; }
    stage.ecam.layers.set(0); if (!st.viewCam) stage.ecam.layers.enable(1);   // من جوه الكاميرا: المحرر ما يبانش
    stage.renderer.render(stage.scene, stage.ecam);
    if (camG) camG.visible = camWasV;
    const cg = stage.groups.get('cam');
    stage.fn = (stage.fn || 0) + 1;
    if (cg && stage.fn % 2 === 0) {
      const hidden = [];
      const hide = o => { if (o) { hidden.push([o, o.visible]); o.visible = false; } };
      hide(cg); stage.boxes.forEach(b => hide(b)); hide(stage.ghost);
      stage.pipCam.position.copy(cg.position); stage.pipCam.quaternion.copy(cg.quaternion);
      // عدسة متغيرة من كود الكاميرا أو من بيانات الكائن
      const camObj = oById('cam');
      const fov = (camObj && camObj.fov != null) ? +camObj.fov : (cg.userData.camFov != null ? +cg.userData.camFov : 55);
      const near = (camObj && camObj.near != null) ? +camObj.near : (cg.userData.camNear != null ? +cg.userData.camNear : .05);
      const far = (camObj && camObj.far != null) ? +camObj.far : (cg.userData.camFar != null ? +cg.userData.camFar : 800);
      if (isFinite(fov) && Math.abs(stage.pipCam.fov - fov) > .01) { stage.pipCam.fov = fov; stage.pipCam.updateProjectionMatrix(); }
      if (isFinite(near) && isFinite(far) && (Math.abs(stage.pipCam.near - near) > 1e-6 || Math.abs(stage.pipCam.far - far) > 1e-3)) {
        stage.pipCam.near = Math.max(.001, near); stage.pipCam.far = Math.max(stage.pipCam.near + 1, far);
        stage.pipCam.updateProjectionMatrix();
      }
      stage.pipR.render(stage.scene, stage.pipCam);
      for (const [o, v] of hidden) o.visible = v;
    }
    try { applyCamFxUi(); } catch (_) {}
    if (pwOn) { renderPlayWin(); pwSync(); }
    updateHead();
  }
  function updateHead() {
    if (!cur) return;
    const h = $('#hvHead');
    if (h) h.style.left = (labelW() + st.t * cur.zoom) + 'px';
    const tt = $('#hvTime');
    if (tt) tt.textContent = f2(st.t) + ' / ' + f2(cur.len) + ' ث';
    updateOwnLines();
    if (st.playing) {
      const sc = $('#hvScroll');
      if (sc) {
        const x = labelW() + st.t * cur.zoom;
        if (x > sc.scrollLeft + sc.clientWidth - 30 || x < sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 120);
      }
    }
  }
  function updateOwnLines() {
    if (!cur) return;
    for (const el of $$('#hvRows .hv-own[data-own-of]')) {
      const o = oById(el.dataset.ownOf);
      if (o) el.style.left = (timeOf(o) * cur.zoom) + 'px';
    }
  }

  /* ---------- الشريط الجانبي (الأدوات) ---------- */
  function setToolUi(tool) {
    $$('#tools [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
  }
  function setTool(tool) {
    st.tool = tool;
    setToolUi(tool);
    if (tool !== 'place' && st.armed) disarm();
    if (tool !== 'place') hint(tool === 'delete' ? '🗑 اضغط الكائن اللي عايز تمسحه' : tool === 'boxsel' ? '▭ اسحب مستطيل لتحديد كائنات' : tool === 'boxdel' ? '▭ اسحب مستطيل لمسح كائنات' : '');
  }

  /* ---------- فترات بارامترية (لأي كائن عنده بارامترات) ---------- */
  // استخراج Game.defineParams([...]) من كود الكائن البرمجي
  function schemaOf(code) {
    if (!code || typeof code !== 'string') return [];
    try {
      // أنماط شائعة: Game.defineParams( [...] ) أو defineParams( [...] ) أو P.defineParams
      // أو params: [ ... ] داخل كائن التصدير
      let m = code.match(/(?:Game\s*\.\s*|P\s*\.\s*)?defineParams\s*\(/i)
        || code.match(/(?:^|[,\s{])params\s*:\s*\[/m)
        || code.match(/\/\/\s*@params\s*\[/);
      if (!m) {
        // جرب استخراج من تعليق أو من return { params: [...] }
        const rm = code.match(/return\s*\{[\s\S]*?params\s*:\s*(\[[\s\S]*?\])/);
        if (rm) {
          try {
            const arr = (new Function('return (' + rm[1] + ')'))();
            if (Array.isArray(arr)) return arr.filter(p => p && (p.key || p.name)).map(normParam);
          } catch (_) {}
        }
        return [];
      }
      const start = m.index + m[0].length - (m[0].endsWith('[') ? 1 : 0);
      let i = start, depth = 0, inStr = null, esc = false, began = false;
      for (; i < code.length; i++) {
        const ch = code[i];
        if (inStr) {
          if (esc) { esc = false; continue; }
          if (ch === '\\') { esc = true; continue; }
          if (ch === inStr) inStr = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
        if (ch === '[') { depth++; began = true; continue; }
        if (ch === ']') { depth--; if (began && depth === 0) { i++; break; } continue; }
        if (ch === ')' && depth === 0 && began) break;
      }
      const arrSrc = code.slice(start, i).trim();
      if (!arrSrc.startsWith('[')) return [];
      let arr;
      try {
        arr = (new Function('return (' + arrSrc + ')'))();
      } catch (_) {
        try {
          const cleaned = arrSrc.replace(/(\w+)\s*:/g, '"$1":').replace(/'/g, '"').replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
          arr = JSON.parse(cleaned);
        } catch (__) { return []; }
      }
      if (!Array.isArray(arr)) return [];
      return arr.filter(p => p && (p.key || p.name)).map(normParam);
    } catch (_) { return []; }
  }
  function normParam(p) {
    return {
      key: String(p.key || p.name),
      label: String(p.label || p.key || p.name || ''),
      type: p.type,
      def: p.def !== undefined ? p.def : (p.value !== undefined ? p.value : p.default),
      min: p.min, max: p.max, step: p.step, kind: p.kind,
      options: p.options
    };
  }
  // مصدر البارامترات: حركة برمجية داخل المؤثر، أو كائن برمجي (من Game.defineParams)

  /** بارامترات افتراضية محفوظة على التعريف (sobj/fx/anim) */
  function defParamDefaults(kind, id) {
    try {
      if (kind === 'sobj') { const d = sdefById(id); return (d && d.paramDefaults && typeof d.paramDefaults === 'object') ? d.paramDefaults : {}; }
      if (kind === 'fx') { const f = ((cur && cur.fxFiles) || []).find(x => x.id === id); return (f && f.paramDefaults) || {}; }
      if (kind === 'anim') { const a = findAnim(id); return (a && a.paramDefaults) || {}; }
    } catch (_) {}
    return {};
  }
  function setDefParamDefaults(kind, id, vals) {
    if (kind === 'sobj') {
      const d = sdefById(id); if (!d) return false;
      d.paramDefaults = Object.assign({}, vals);
      return true;
    }
    if (kind === 'fx') {
      const f = ((cur && cur.fxFiles) || []).find(x => x.id === id); if (!f) return false;
      f.paramDefaults = Object.assign({}, vals);
      return true;
    }
    if (kind === 'anim') {
      const a = findAnim(id); if (!a) return false;
      a.paramDefaults = Object.assign({}, vals);
      return true;
    }
    return false;
  }
  /** قيم بارامترات الكائن عند زمن t: افتراضي التعريف + فترات psegs */
  function objectParamsAt(o, t) {
    const out = {};
    try {
      const schema = paramSchemaOf(o);
      for (const p of schema) {
        if (p.def !== undefined) out[p.key] = p.def;
      }
      if (o.kind === 'sobj') Object.assign(out, defParamDefaults('sobj', o.key));
      if (o.kind === 'fx') Object.assign(out, defParamDefaults('fx', o.key));
      Object.assign(out, segParamsAt(o, t) || {});
    } catch (_) {}
    return out;
  }
  /** تطبيق بارامترات شكلية على مجموعة 3D (لون / شفافية / مقياس) */
  function applyVisualParams(g, params) {
    if (!g || !params) return;
    const col = params.color || params.col || params.tint || params.colour;
    const op = params.opacity != null ? +params.opacity : (params.alpha != null ? +params.alpha : null);
    const sz = params.size != null ? +params.size : (params.scale != null ? +params.scale : null);
    let colorStr = null;
    if (typeof col === 'string') {
      const s = col.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(s)) colorStr = s;
      else if (/^[0-9a-fA-F]{6}$/.test(s)) colorStr = '#' + s;
    }
    g.traverse(n => {
      if (!n.isMesh || !n.material) return;
      if (n.userData && (n.userData.__proxy || n.userData.__compPick)) return;
      const mats = Array.isArray(n.material) ? n.material : [n.material];
      for (const m of mats) {
        if (!m) continue;
        if (colorStr && m.color && m.color.set) {
          try { m.color.set(colorStr); m.needsUpdate = true; } catch (_) {}
        }
        if (op != null && isFinite(op)) {
          m.transparent = op < 0.999;
          m.opacity = clamp(op, 0, 1);
          m.needsUpdate = true;
        }
      }
    });
    if (sz != null && isFinite(sz) && sz > 0) {
      // مقياس إضافي فوق مقياس الكائن — يتخزن على userData
      const k = clamp(sz, 0.05, 20);
      if (g.userData._paramScale !== k) {
        g.userData._paramScale = k;
        // لا نغيّر scale مباشرة هنا لأن applyXf بيكّتبها — نضرب في applyXf
      }
    }
  }

  function paramSchemaOf(o) {
    if (!o) return [];
    let raw = [];
    try {
      if (o.kind === 'fx') { const mi = fxMoveInfo(o.key); raw = mi ? (mi.params || []) : []; }
      else if (o.kind === 'sobj') { const d = sdefById(o.key); raw = d ? schemaOf(d.code || '') : []; }
      // أي كائن (بما فيها الكاميرا) لو عليه طبقات حركة برمجية فيها params
      if (!raw.length && o.layers) {
        for (const L of o.layers) {
          const info = animInfo(findAnim(L.fid));
          if (info && info.isCode && info.params && info.params.length) { raw = info.params; break; }
        }
      }
    } catch (_) { raw = []; }
    return schemaFromRaw(raw);
  }
  function schemaFromRaw(raw) {
    const TYPES = ['number', 'color', 'text', 'bool', 'choice', 'file'];
    return (raw || []).filter(p => p && p.key).map(p => ({
      key: p.key, label: p.label || p.key,
      type: p.type === 'boolean' ? 'bool' : (p.type === 'select' ? 'choice' : (TYPES.indexOf(p.type) >= 0 ? p.type : 'text')),
      def: p.def !== undefined ? p.def : (p.value !== undefined ? p.value : (p.default !== undefined ? p.default : null)),
      min: p.min, max: p.max, step: p.step, kind: p.kind,
      options: Array.isArray(p.options) ? p.options.map(x => (x && typeof x === 'object') ? String(x.value != null ? x.value : (x.label || '')) : String(x)) : []
    }));
  }
  // الفترة الأسبق/الأحدث: القيم بتتطبق بالترتيب، والفترة اللي بعدها بتغطي اللي قبلها
  function segParamsAt(o, t) {
    const out = {};
    for (const sg of o.psegs || []) {
      if (t >= sg.start - 1e-6 && t < sg.start + sg.dur - 1e-6) Object.assign(out, sg.params || {});
    }
    return out;
  }
  // الحامل اللي فيه القيم: طبقة حركة (ليها fid) أو فترة بارامترية
  function holderOf(o, lid) {
    return (o.layers || []).find(x => x.id === lid) || (o.psegs || []).find(x => x.id === lid) || null;
  }
  function holderInfo(o, H) {
    return H && H.fid !== undefined ? animInfo(findAnim(H.fid)) : { params: paramSchemaOf(o) };
  }
  // بارامترات ملف (حركة / مؤثر / كائن برمجي) للمشاهدة بس — التعديل بيتم من شريط المشهد
  function fileParamSchema(kind, id) {
    try {
      if (kind === 'sobj') { const d = sdefById(id); return d ? schemaFromRaw(schemaOf(d.code || '')) : []; }
      if (kind === 'anim') { const a = findAnim(id); return a ? schemaFromRaw((animInfo(a) || {}).params || []) : []; }
      if (kind === 'fx') { const f = ((cur && cur.fxFiles) || []).find(x => x.id === id); return f ? schemaFromRaw((animInfo(f) || {}).params || []) : []; }
    } catch (_) {}
    return [];
  }
  function fileParamName(kind, id) {
    if (kind === 'sobj') return (sdefById(id) || {}).name || 'كائن برمجي';
    if (kind === 'anim') return (findAnim(id) || {}).name || 'حركة';
    return (((cur && cur.fxFiles) || []).find(x => x.id === id) || {}).name || 'مؤثر';
  }
  function paramViewBodyHtml(schema) {
    if (!schema.length) return '<div class="hv-pw-empty">الملف ده مفيهوش بارامترات</div>';
    return schema.map(p => {
      let v;
      if (p.type === 'color') v = '<i class="hv-pv-sw" style="background:' + esc(p.def) + '"></i> ' + esc(p.def);
      else if (p.type === 'bool') v = (p.def === true || p.def === 'true') ? '✅ تفعيل' : '⛔ تعطيل';
      else if (p.type === 'choice') v = p.options.map(o => '<span class="hv-pv-opt' + (String(p.def) === o ? ' on' : '') + '">' + esc(o) + '</span>').join('');
      else v = (p.def === null || p.def === undefined) ? '—' : esc(String(p.def));
      const range = (p.min != null || p.max != null) ? ' <small>(' + (p.min != null ? 'min ' + esc(p.min) : '') + (p.min != null && p.max != null ? ' · ' : '') + (p.max != null ? 'max ' + esc(p.max) : '') + ')</small>' : '';
      return '<div class="hv-pf hv-pv-row"><span>' + esc(p.label) + ' <small class="hv-pv-key">' + esc(p.key) + '</small></span><b>' + v + range + '</b></div>';
    }).join('');
  }
  let _pv = null;
  function ensureViewWin() {
    if (_pv) return _pv;
    _pv = document.createElement('div');
    _pv.id = 'hvPV'; _pv.className = 'hv-pw-win'; _pv.hidden = true;
    document.body.appendChild(_pv);
    bindWinDrag(_pv);
    _pv.addEventListener('click', e => { if (e.target.closest('[data-pvclose]')) _pv.hidden = true; });
    return _pv;
  }
  function openParamView(kind, id, anchor) {
    const schema = fileParamSchema(kind, id);
    const saved = defParamDefaults(kind, id);
    const w = ensureViewWin();
    function fieldHtml(p) {
      const curV = saved[p.key] !== undefined ? saved[p.key] : p.def;
      const key = esc(p.key);
      const lab = esc(p.label || p.key);
      if (p.type === 'color' || p.kind === 'color') {
        const v = (typeof curV === 'string' && curV[0] === '#') ? curV : (p.def || '#ffffff');
        return '<label class="hv-pv-row"><span>' + lab + '</span><input type="color" data-pk="' + key + '" value="' + esc(v) + '"></label>';
      }
      if (p.type === 'bool' || p.kind === 'bool') {
        const on = curV === true || curV === 'true' || curV === 1 || curV === '1';
        return '<label class="hv-pv-row"><span>' + lab + '</span><input type="checkbox" data-pk="' + key + '"' + (on ? ' checked' : '') + '></label>';
      }
      if (p.type === 'choice' && Array.isArray(p.options)) {
        return '<label class="hv-pv-row"><span>' + lab + '</span><select data-pk="' + key + '">'
          + p.options.map(o => '<option value="' + esc(String(o)) + '"' + (String(curV) === String(o) ? ' selected' : '') + '>' + esc(String(o)) + '</option>').join('')
          + '</select></label>';
      }
      const typ = (p.type === 'number' || typeof p.def === 'number') ? 'number' : 'text';
      const extra = (p.min != null ? ' min="' + p.min + '"' : '') + (p.max != null ? ' max="' + p.max + '"' : '') + (p.step != null ? ' step="' + p.step + '"' : '');
      return '<label class="hv-pv-row"><span>' + lab + '</span><input type="' + typ + '" data-pk="' + key + '" value="' + esc(curV != null ? curV : '') + '"' + extra + '></label>';
    }
    const body = schema.length
      ? schema.map(fieldHtml).join('')
      : '<div class="hv-pw-empty">مفيش بارامترات معرّفة في الكود. استخدم Game.defineParams([{key,type,def,...}]) في أول الكود.</div>';
    w.innerHTML = '<div class="hv-pw-head"><span class="hv-pw-ico">⚙</span>'
      + '<div class="hv-pw-ttl"><b>' + esc(fileParamName(kind, id)) + '</b><small>بارامترات قابلة للتعديل · بتتحفظ على التعريف</small></div>'
      + '<button type="button" class="hv-pw-x" data-pvclose title="إغلاق">✕</button></div>'
      + '<div class="hv-pw-body hv-pw-edit">' + body + '</div>'
      + '<div class="hv-pw-foot"><small class="hv-pv-note">💾 الحفظ يطبّق على التعريف وكل النسخ في المشهد (لون/شكل/قيم الكود)</small>'
      + '<button type="button" class="hv-btn pri" data-pvsave data-vk="' + esc(kind) + '" data-vid="' + esc(id) + '">💾 حفظ وتطبيق</button>'
      + '<button type="button" class="hv-btn" data-pvclose>إغلاق</button></div>';
    w.hidden = false;
    if (!w._pvBound) {
      w._pvBound = 1;
      w.addEventListener('click', e => {
        const b = e.target.closest('[data-pvsave]');
        if (!b) return;
        const k = b.dataset.vk, id2 = b.dataset.vid;
        const vals = {};
        w.querySelectorAll('[data-pk]').forEach(inp => {
          const pk = inp.getAttribute('data-pk');
          if (!pk) return;
          if (inp.type === 'checkbox') vals[pk] = !!inp.checked;
          else if (inp.type === 'number') vals[pk] = inp.value === '' ? undefined : +inp.value;
          else vals[pk] = inp.value;
        });
        // شيل الفاضي
        Object.keys(vals).forEach(k3 => { if (vals[k3] === undefined) delete vals[k3]; });
        if (setDefParamDefaults(k, id2, vals)) {
          // طبّق على كل كائنات المشهد من نفس التعريف: فترة بارامترية من 0 لمدة المشروع
          if (cur) {
            for (const o of cur.objs) {
              if ((k === 'sobj' && o.kind === 'sobj' && String(o.key) === String(id2))
               || (k === 'fx' && o.kind === 'fx' && String(o.key) === String(id2))) {
                if (!Array.isArray(o.psegs)) o.psegs = [];
                // حدّث أو أنشئ فترة تغطي كل المدة
                let sg = o.psegs.find(s => s._fromDefDefaults);
                if (!sg) {
                  sg = { id: 'p' + uid(), start: 0, dur: Math.max(cur.len || 10, 10), params: {}, _fromDefDefaults: true };
                  o.psegs.push(sg);
                }
                sg.dur = Math.max(cur.len || 10, sg.dur || 10);
                sg.params = Object.assign({}, vals);
                // كمان على مستوى الكائن للتوافق
                o.paramVals = Object.assign({}, vals);
              }
            }
            // إجبار إعادة بناء الشكل لو اللون/الحجم اتغيّر
            for (const o of cur.objs) {
              if ((k === 'sobj' && o.kind === 'sobj' && String(o.key) === String(id2))
               || (k === 'fx' && o.kind === 'fx' && String(o.key) === String(id2))) {
                const g = stage && stage.groups.get(o.id);
                if (g) g.userData.sig = ''; // force rebuild next ensureGroup
              }
            }
          }
          touch();
          try { evalObjects(); } catch (_) {}
          tip('✔ اتحفظت البارامترات واتطبقت على المشهد');
        } else tip('⚠ مش قادر أحفظ على التعريف');
      });
    }
    const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const vw = window.innerWidth, vh = window.innerHeight, ww = w.offsetWidth || 340, wh = w.offsetHeight || 260;
    let x = r ? r.left : vw - ww - 16, y = r ? r.bottom + 6 : 80;
    if (r && y + wh > vh - 8) y = Math.max(8, r.top - wh - 6);
    w.style.left = Math.max(8, Math.min(x, vw - ww - 8)) + 'px';
    w.style.top = Math.max(8, Math.min(y, vh - wh - 8)) + 'px';
  }
  // قسم البارامترات في ملف التلقائي: كل كائن عنده بارامترات، وأسماؤها وأنواعها وحدودها، والفترات الموجودة
  function buildParamsAutoLines() {
    const R = [];
    const withSchema = (cur.objs || []).filter(o => paramSchemaOf(o).length);
    R.push('=== بارامترات الكائنات والفترات البارامترية ===');
    if (!withSchema.length) {
      R.push('(مفيش كائن عنده بارامترات دلوقتي — المؤثر بحركة برمجية أو الكائن البرمجي فيه Game.defineParams)');
      return R;
    }
    R.push('الكائنات دي عندها بارامترات. تقدر تغيّر قيمها على فترة زمنية معيّنة، والقيم الافتراضية بتفضل خارج الفترة:');
    for (const o of withSchema) {
      R.push('- [' + o.id + '] ' + o.name + ' — البارامترات:');
      for (const p of paramSchemaOf(o)) {
        let line = '    · ' + p.key + ' (' + p.label + ') · نوع: ' + p.type + ' · افتراضي: ' + JSON.stringify(p.def);
        if (p.min != null) line += ' · min ' + p.min;
        if (p.max != null) line += ' · max ' + p.max;
        if (p.type === 'choice' && p.options.length) line += ' · الاختيارات: ' + p.options.join(' | ');
        R.push(line);
      }
      const ps = o.psegs || [];
      if (ps.length) {
        R.push('    فترات موجودة حالياً:');
        for (const sg of ps) R.push('      · من ' + f2(sg.start) + ' ث لمدة ' + f2(sg.dur) + ' ث · ' + JSON.stringify(sg.params || {}));
      }
    }
    R.push('');
    R.push('شكل ملف الفترة البارامترية (object واحد، أو مصفوفة فيها أكتر من فترة):');
    R.push('{ "type": "params", "target": "اسم الكائن بالظبط", "start": 2, "dur": 3, "params": { "count": 3, "color": "#ff6600" } }');
    R.push('- target: اسم الكائن بالظبط أو معرّفه (targetId: "o12"). start و dur بالثواني من بداية المشهد.');
    R.push('- params: المفاتيح بالظبط من القايمة فوق. المفتاح اللي مش موجود بيتشال. الأرقام بين min و max، والألوان #RRGGBB، والاختيارات من القايمة بالظبط.');
    R.push('- الفترات المتداخلة: الأحدث بيغطي اللي قبله. كل فترة ملف لوحدها أو عنصر في المصفوفة.');
    return R;
  }
  // ملف فترة بارامترية (type:"params") بيتطبّق على الكائن المستهدف بدل ما يتحفظ كحركة. بيرجّع عدد الملفات اللي اتعالجت
  function applyParamPeriodFile(parsed) {
    if (!cur || !parsed) return 0;
    const list = (Array.isArray(parsed) ? parsed : [parsed]).filter(x => x && typeof x === 'object' && x.type === 'params');
    if (!list.length) return 0;
    let done = 0; const bad = [];
    for (const it of list) {
      const name = it.target || it.targetId || '?';
      const o = cur.objs.find(x => (it.targetId && x.id === it.targetId) || (it.target && x.name === it.target));
      if (!o) { bad.push(name + ': الكائن مش موجود'); continue; }
      const schema = paramSchemaOf(o);
      if (!schema.length) { bad.push(o.name + ': مفيهوش بارامترات'); continue; }
      const src = it.params && typeof it.params === 'object' ? it.params : {};
      const params = {};
      for (const p of schema) {
        if (!(p.key in src)) continue;
        let v = src[p.key];
        if (p.type === 'number') {
          v = +v; if (!isFinite(v)) continue;
          if (p.min != null && isFinite(+p.min)) v = Math.max(+p.min, v);
          if (p.max != null && isFinite(+p.max)) v = Math.min(+p.max, v);
        } else if (p.type === 'bool') v = (v === true || v === 'true' || v === 1);
        else if (p.type === 'choice') { if (p.options.indexOf(String(v)) < 0) continue; v = String(v); }
        else if (p.type === 'color') { if (!/^#[0-9a-fA-F]{6}$/.test(String(v))) continue; }
        else if (p.type === 'text') v = String(v);
        else continue;                       // ملفات/أنواع تانية مش بتتكتب من الـ AI
        params[p.key] = v;
      }
      const start = Math.max(0, +it.start || 0), dur = Math.max(.1, +it.dur || 2);
      const lane = (+it.lay > 0 && +it.lay <= (o.tl || []).length) ? +it.lay : 0;
      o.psegs = o.psegs || [];
      o.psegs.push({ id: 'p' + uid(), lay: lane, start: +start.toFixed(3), dur: +dur.toFixed(3), params: params });
      if (start + dur + 2 > cur.len) cur.len = Math.ceil(start + dur + 2);
      done++;
    }
    if (done) { touch(); evalObjects(); renderTL(); }
    const msg = (done ? '🎛 اتضافت ' + done + ' فترة بارامترية' : '') + (bad.length ? (done ? ' · ' : '⚠ ') + bad.join(' · ') : '');
    if (msg) tip(msg);
    return list.length;
  }
  function psegsHtml(o, lay, id, z) {
    return (o.psegs || []).filter(sg => (sg.lay || 0) === lay).map(sg => {
      // أب مؤقت فقط لو temp === true بالظبط — أي قيمة تانية (من تحميل قديم أو وضع لعب) تتعتبر فترة عادية
      const isTemp = sg.temp === true;
      if (sg.temp && !isTemp) { delete sg.temp; delete sg.kids; }
      const on = st.gearOpen === sg.id ? ' on' : '';
      return `<div class="hv-pseg${isTemp ? ' hv-tpseg' : ''}" data-pseg="${esc(sg.id)}" data-oid="${id}" style="left:${sg.start * z}px;width:${Math.max(14, sg.dur * z)}px">`
        + `<i class="hv-pseg-h l" data-psh="l" data-oid="${id}" title="سحب بداية الفترة"></i>`
        + `<i class="hv-pseg-h r" data-psh="r" data-oid="${id}" title="سحب نهاية الفترة"></i>`
        + `<i class="hv-pseg-mv" data-psh="m" data-oid="${id}" title="اسحب الفترة كلها"></i>`
        + `<button type="button" class="hv-pseg-gear${on}" data-psgear="${esc(sg.id)}" data-oid="${id}" title="${isTemp ? 'أبناء الأب المؤقت 🔗' : 'بارامترات الفترة'}">⚙</button>`
        + `<span class="hv-pseg-lbl">${isTemp ? '🔗 ' + ((sg.kids || []).length) + ' ابن · ' : ''}${f2(sg.dur)} ث</span></div>`;
    }).join('');
  }

  /* ---------- التايم لاين ---------- */
  function tFromX(clientX) {
    const sc = $('#hvScroll'); if (!sc || !cur) return 0;
    const r = sc.getBoundingClientRect();
    return (clientX - r.left - labelW() + sc.scrollLeft) / cur.zoom;
  }
  function objIcon(o) { return o.kind === 'camera' ? '📷' : (o.kind === 'sobj' ? '🎮' : (o.kind === 'fx' ? '✨' : (o.key === 'player' ? '🧑' : '🧩'))); }
  // شرايط الحركات اللي على الطبقة دي (بتتسحب وتتعدّل جوه صف الطبقة نفسها)
  function laneBars(o, lay, id, z, P) {
    const hue = hueOf(o);
    return (o.layers || []).filter(L => (L.tl || 0) === lay).map(L => {
      const f = findAnim(L.fid), info = animInfo(f), fileDur = info ? info.dur : 1;
      const span = layerSpan(L, info);
      const nm = f ? f.name : 'ملف محذوف';
      const stretched = span > fileDur + .05;
      const loops = !!(L.loop || stretched);
      const w = Math.max(10, span * z);
      const on = st.selLayer && st.selLayer.lid === L.id ? ' sel' : '';
      const tip = esc(nm) + ' · من ' + f2(L.start) + ' لمدة ' + f2(span) + ' ث'
        + (info ? ' (الملف ' + f2(fileDur) + ' ث)' : '')
        + (loops ? ' · 🔁 يتكرر داخل الشريط' : '')
        + ' · اسحب الحواف للتمديد/التقصير';
      return `<div class="hv-layer${info ? '' : ' bad'}${on}${stretched ? ' hv-layer-stretch' : ''}" data-layer="${esc(L.id)}" data-oid="${id}" style="left:${(L.start || 0) * z}px;width:${w}px${info ? `;background:hsl(${hue} 60% 62% / .48);border-color:hsl(${hue} 80% 74%)` : ''}" title="${tip}">`
        + `<i class="hv-layer-h l" data-lsh="l" data-oid="${id}" title="سحب بداية الشريط (تقصير/تمديد من الشمال)"></i>`
        + `<i class="hv-layer-h r" data-lsh="r" data-oid="${id}" title="سحب نهاية الشريط (تقصير/تمديد من اليمين)"></i>`
        + `<button type="button" class="hv-x hv-gear${st.gearOpen === L.id ? ' on' : ''}" data-gear="${esc(L.id)}" data-oid="${id}" title="الإعدادات (البارامترات)">⚙</button>`
        + `<span class="hv-lname">${info ? '' : '⚠ '}${esc(nm)}${loops ? ' 🔁' : ''}${stretched ? ' · ' + f2(span) + 'ث' : ''}</span>`
        + `<span class="hv-lbtns"><button type="button" class="hv-x hv-loopl${L.loop ? ' on' : ''}" data-loopl="${esc(L.id)}" data-oid="${id}" title="تكرار لنهاية المشهد">🔁</button>`
        + `<button type="button" class="hv-x" data-rmlayer="${esc(L.id)}" data-oid="${id}" title="احذف الحركة من الكائن">🗑</button></span>${akeysHtml(L, f, id, z)}</div>`;
    }).join('');
  }
  // ---------- الكيز في التايم لاين ----------
  // K (➕ key frame) = pill مكتوب عليه key، ولو فيه تغيير متسجل عند نفس الوقت بيتعرض نقطة حمرا جواه.
  // التغيير العادي (من غير K) = نقطة حمرا صغيرة (تيليبورت).
  function keysHtml(o, tr, lay, id, z) {
    const cam = o.kind === 'camera' ? ' cam' : '';
    const autos = tr.filter(k => keyMode(k) !== 'man');
    return tr.map(k => {
      const on = st.selKey && st.selKey.k === k ? ' sel' : '';
      const at = 'data-oid="' + id + '" data-lay="' + lay + '" data-kt="' + k.t + '" style="left:' + (k.t * z) + 'px"';
      if (keyMode(k) === 'man') {
        if (autos.some(a => Math.abs(a.t - k.t) <= .03)) return '';   // جوه الـ key: بيتعرض جواه
        return '<i class="hv-key man' + cam + on + '" ' + at + ' title="تغيير (تيليبورت) عند ' + f2(k.t) + ' ث"></i>';
      }
      const inside = tr.some(b => keyMode(b) === 'man' && Math.abs(b.t - k.t) <= .03);
      return '<i class="hv-key kf' + cam + on + '" ' + at + ' title="كي فريم عند ' + f2(k.t) + ' ث: الحركة اللي قبله بتتدرّج لحدها">'
        + (inside ? '<b class="hv-kdot"></b>' : '') + '</i>';
    }).join('');
  }

  // ---------- نافذة البارامترات (⚙) ----------
  // نافذة صغيرة فوق التايم لاين، بتقفل بـ ✕ أو تم أو Esc. القيم بتتحفظ في الحركة نفسها (L.params) وده بيتحفظ مع المشروع.

  /** سحب أي نافذة بارامترات بالماوس من الهيدر */
  function bindWinDrag(win) {
    if (!win || win._dragBound) return;
    win._dragBound = 1;
    let drag = null;
    win.addEventListener('pointerdown', e => {
      const head = e.target.closest('.hv-pw-head, .hv-pw-h');
      if (!head || !win.contains(head)) return;
      if (e.target.closest('button, input, select, textarea, a, label')) return;
      const r = win.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      win.style.position = 'fixed';
      win.style.right = 'auto';
      win.style.bottom = 'auto';
      win.style.margin = '0';
      win.style.transform = 'none';
      win.style.left = r.left + 'px';
      win.style.top = r.top + 'px';
      win.classList.add('hv-pw-dragging');
      try { head.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    });
    win.addEventListener('pointermove', e => {
      if (!drag) return;
      const ww = win.offsetWidth || 340;
      const wh = win.offsetHeight || 200;
      const nx = Math.max(4, Math.min(window.innerWidth - 40, e.clientX - drag.dx));
      const ny = Math.max(4, Math.min(window.innerHeight - 40, e.clientY - drag.dy));
      win.style.left = nx + 'px';
      win.style.top = ny + 'px';
    });
    const end = e => {
      if (!drag) return;
      drag = null;
      win.classList.remove('hv-pw-dragging');
      try { if (e && e.pointerId != null) e.target.releasePointerCapture && e.target.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    win.addEventListener('pointerup', end);
    win.addEventListener('pointercancel', end);
  }

  function ensureParamWin() {
    if (_pw) return _pw;
    if (!document.body) return null;
    _pw = document.createElement('div');
    _pw.id = 'hvPW'; _pw.className = 'hv-pw-win'; _pw.hidden = true;
    document.body.appendChild(_pw);
    bindWinDrag(_pw);
    _pw.addEventListener('click', e => {
      if (e.target.closest('[data-pwclose]')) { closeParamWin(); return; }
      const delBtn = e.target.closest('[data-psegdel]');
      if (delBtn) {
        const o = oById(delBtn.dataset.oid);
        const sid = delBtn.dataset.psegdel;
        if (!o || !sid) return;
        Promise.resolve(askConfirm('حذف الفترة البارامترية دي نهائياً؟')).then(ok => {
          if (!ok) return;
          const dsg = (o.psegs || []).find(sg => sg.id === sid);
          if (dsg && dsg.temp) tpDeleteContent(dsg);
          o.psegs = (o.psegs || []).filter(sg => sg.id !== sid);
          if (st.gearOpen === sid) closeParamWin();
          touch(); evalObjects(); renderTL();
          tip('🗑 اتمسحت الفترة');
        });
        return;
      }
      const c = e.target.closest('[data-lchoice],[data-lbool],[data-lclear]');
      if (c) {
        const o = oById(c.dataset.oid); const L = o && holderOf(o, c.dataset.lid);
        if (!L) return;
        L.params = L.params || {};
        if (c.dataset.lchoice !== undefined) L.params[c.dataset.lpar] = c.dataset.lchoice;
        else if (c.dataset.lbool !== undefined) L.params[c.dataset.lpar] = c.dataset.lbool === '1';
        else L.params[c.dataset.lpar] = null;
        touch(); evalObjects(); renderTL(); renderParamWin(true);
        return;
      }
      const r = e.target.closest('[data-prst]');
      if (!r) return;
      const o = oById(r.dataset.oid); const L = o && holderOf(o, r.dataset.prst);
      if (L) { delete L.params; touch(); evalObjects(); renderTL(); renderParamWin(true); tip('↺ رجعت للافتراضي'); }
    });
    return _pw;
  }
  function renderParamWin(force) {
    const w = ensureParamWin();
    if (!w) return;
    let L = null, o = null;
    if (cur && st.gearOpen) {
      for (const x of cur.objs) { const f = holderOf(x, st.gearOpen); if (f) { L = f; o = x; break; } }
    }
    if (!L) { st.gearOpen = null; w.hidden = true; w.innerHTML = ''; return; }
    const isSeg = L.fid === undefined;
    const anim = isSeg ? null : findAnim(L.fid);
    const info = holderInfo(o, L);
    const id = esc(o.id);
    // نفس النافذة مفتوحة؟ بس نحدّث المكان: ما نعيدش بناء النافذة عشان الحقول ما تفقدش الفوكس وأنت بتكتب
    const key = st.gearOpen + '|' + (anim ? anim.id : '') + '|' + o.id + '|' + (isSeg ? f2(L.start) + '-' + f2(L.dur) : '');
    if (!force && !w.hidden && w._key === key) { placeParamWin(w, L); return; }
    w._key = key;
    const title = isSeg ? 'فترة بارامترية' : (anim ? anim.name : 'حركة');
    const sub = isSeg ? (o.name + ' · من ' + f2(L.start) + ' إلى ' + f2(L.start + L.dur) + ' ث · القيم دي للفترة دي بس')
      : (o.name + ' · إعدادات الحركة');
    w.innerHTML = '<div class="hv-pw-head"><span class="hv-pw-ico">' + (isSeg ? '◉' : '⚙') + '</span>'
      + '<div class="hv-pw-ttl"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></div>'
      + '<button type="button" class="hv-pw-x" data-pwclose title="إغلاق">✕</button></div>'
      + '<div class="hv-pw-body">' + (info ? paramsFieldsHtml(o, L, info, id) : '<div class="hv-pw-empty">ملف الحركة ده مش متاح دلوقتي</div>') + '</div>'
      + '<div class="hv-pw-foot">'
      + (isSeg ? '<button type="button" class="hv-btn danger" data-psegdel="' + esc(L.id) + '" data-oid="' + id + '" title="حذف الفترة البارامترية">🗑 حذف الفترة</button>' : '')
      + (info ? '<button type="button" class="hv-btn" data-prst="' + esc(L.id) + '" data-oid="' + id + '">↺ الافتراضي</button>' : '')
      + '<button type="button" class="hv-btn pri" data-pwclose>تم</button></div>';
    w.hidden = false;
    placeParamWin(w, L);
  }
  function placeParamWin(w, L) {
    const g = document.querySelector('[data-gear="' + L.id + '"],[data-psgear="' + L.id + '"]');
    const vw = window.innerWidth, vh = window.innerHeight;
    const ww = w.offsetWidth || 340, wh = w.offsetHeight || 300;
    let x = vw - ww - 16, y = 80;
    if (g) { const r = g.getBoundingClientRect(); x = r.left; y = r.bottom + 6; if (y + wh > vh - 8) y = Math.max(8, r.top - wh - 6); }
    w.style.left = Math.max(8, Math.min(x, vw - ww - 8)) + 'px';
    w.style.top = Math.max(8, Math.min(y, vh - wh - 8)) + 'px';
  }
  function closeParamWin() {
    st.gearOpen = null;
    if (_pw) { _pw.hidden = true; _pw.innerHTML = ''; _pw._key = null; }
    if (cur) renderTL();
  }
  function renderTL() {
    if (!cur) return;
    const tlEl = $('#hvTL'); if (tlEl) tlEl.style.setProperty('--hv-lw', labelW() + 'px');
    scheduleFit();
    const sc = $('#hvScroll'), inner = $('#hvInner'), rowsEl = $('#hvRows'), ruler = $('#hvRuler');
    if (!sc || !inner || !rowsEl) return;
    const z = cur.zoom, P = Math.ceil(cur.len * z) + 260;
    inner.style.width = (labelW() + P) + 'px';
    syncObjsOrder(cur);
    const rowsObjs = cur.objs.filter(rowVisible);
    const steps = [.01, .02, .05, .1, .2, .25, .5, 1, 2, 5, 10, 20, 30, 60, 120];
    const step = steps.find(s => s * z >= 40) || 120;
    let rh = '';
    for (let t = 0; t <= cur.len + .001; t += step) {
      const x = t * z;
      rh += `<i style="left:${x}px"></i><em style="left:${x}px">${f2(t)}</em>`;
    }
    const recSpan = st.recording ? `<div class="hv-rec-span" style="left:${st.recStart * z}px;width:${Math.max(0, (st.t - st.recStart) * z)}px"></div>` : '';
    ruler.style.width = P + 'px';
    ruler.innerHTML = rh + recSpan;
    let html = '';
    for (const o of rowsObjs) {
      const id = esc(o.id);
      const isSel = st.sel.includes(o.id);
      const hue = hueOf(o);
      // الصف الرئيسي للكائن = كيز الطبقة الأساسية بس. كل طبقة زمنية ليها صف تحته
      const keys = keysHtml(o, o.track, 0, id, z);
      const recBase = st.recording ? ('<label class="hv-rec-lay-lab" title="التسجيل على الطبقة الأساسية"><input type="checkbox" class="hv-rec-lay" data-oid="' + id + '" data-lact="0"' + (!(o.act) ? ' checked' : '') + '>⏺</label>') : '';
      html += `<div class="hv-row${isSel ? ' sel' : ''}${st.recording && !(o.act) ? ' hv-rec-target' : ''}" data-hue="1" style="--h:${hue}" data-oid="${id}">`
        + `<div class="hv-rl" data-lab="${id}">`
        + `<button type="button" class="hv-open${o.open ? ' on' : ''}" data-open="${id}" title="فتح طبقات الكائن">${o.open ? '▾' : '▸'}</button>`
        + `<button type="button" class="hv-arm${o.armed ? ' on' : ''}" data-arm="${id}" title="تسجيل هذا الصف في الريكورد"></button>`
        + recBase
        + `<span>${objIcon(o)}</span><b data-fit>${esc(o.name)}</b>`
        + `<button type="button" class="hv-mode${o.mode === 'private' ? ' priv' : ''}" data-mode="${id}" title="${o.mode === 'private' ? 'خاص: الكائن بيتحرك بزمنه هو بس' : 'عام: الكائن مع زمن المشهد'}">${o.mode === 'private' ? '🔒' : '🌐'}</button>`
        + `<button type="button" class="hv-mode hv-att${o.attach ? ' on' : ''}" data-attach="${id}" title="${o.attach ? 'مربوط بالكاميرا: بيفضل قدام عين الكاميرا — اضغط عشان يتفك' : 'اربط الكائن بالكاميرا: بيفضل ثابت قدام عين الكاميرا (زي HUD)'}">📷</button>`
        + `<small>${o.track.length}</small></div>`
        + `<div class="hv-rt" data-track="${id}" data-lay="0" style="width:${P}px">${keys}${laneBars(o, 0, id, z, P)}${psegsHtml(o, 0, id, z)}</div></div>`;
      if (o.open || st.layDragOpen) {
        // فوق خالص: زر + طبقة فقط (من غير صفوف «زمن الكائن» و«الطبقات الزمنية»)
        html += '<div class="hv-row sub hv-ladd-row" data-hue="1" style="--h:' + hue + '" data-oid="' + id + '">'
          + '<div class="hv-rl"><button type="button" class="hv-btn hv-ladd-btn" data-oid="' + id + '" data-ladd="1" title="طبقة زمنية جديدة">＋ طبقة</button></div>'
          + '<div class="hv-rt" style="width:' + P + 'px"></div></div>';
        // كل طبقة إضافية: زر حذف على الشمال خالص + تأكيد، والطبقة الأساسية هي صف الكائن نفسه وما تتلمسش
        (o.tl || []).forEach((c, j) => {
          const on = o.act === j + 1;
          const lk = keysHtml(o, c.track || [], j + 1, id, z);
          const recLay = st.recording
            ? ('<label class="hv-rec-lay-lab" title="سجّل على الطبقة دي"><input type="checkbox" class="hv-rec-lay" data-oid="' + id + '" data-lact="' + (j + 1) + '"' + (on ? ' checked' : '') + '>⏺</label>')
            : '';
          html += '<div class="hv-row sub' + (on ? ' sel' : '') + (st.recording && on ? ' hv-rec-target' : '') + '" data-hue="1" style="--h:' + hue + '" data-oid="' + id + '">'
            + '<div class="hv-rl">'
            + '<button type="button" class="hv-btn danger hv-ldel-left" data-oid="' + id + '" data-ldel="' + j + '" title="حذف الطبقة «' + esc(c.name) + '» (مع تأكيد)">🗑</button>'
            + recLay
            + '<button type="button" class="hv-lchip' + (on ? ' on' : '') + (c.tpid ? ' hv-tpid-chip' : '') + '" data-oid="' + id + '" data-lact="' + (j + 1) + '" title="' + (c.tpid ? 'طبقة ربط أب مؤقت (تلقائية) — فك الربط من ⚙ الأب' : 'اضغط عشان تكون الطبقة دي النشطة') + '">' + (c.tpid ? '🔗 ' : '') + esc(c.name) + ' · ' + (c.track || []).length + '</button></div>'
            // على طبقات tpid: مفيش فترات أب مؤقت تترسم هنا (عشان الترس ما يظهرش في طبقة الاختبار/الربط)
            + '<div class="hv-rt" data-track="' + id + '" data-lay="' + (j + 1) + '" style="width:' + P + 'px">' + lk + laneBars(o, j + 1, id, z, P) + (c.tpid ? '' : psegsHtml(o, j + 1, id, z)) + '</div></div>';
        });
      }
      // صفوف المكونات (الأبناء) — طبقة لكل مكون + إمكانية إضافة طبقة له
      if (compsOf(o).length && (o.open || o.compOpen || (st.selComp && st.selComp.oid === o.id))) {
        for (const c of compsOf(o)) {
          const cOn = st.selComp && st.selComp.oid === o.id && st.selComp.cid === c.id;
          const ctr = TRC(c);
          const ck = keysHtml({ track: ctr, kind: 'comp' }, ctr, 0, id, z).replace(/data-oid="/g, 'data-oid="' + id + '" data-cid="' + esc(c.id) + '" data-oid="');
          // مفاتيح بسيطة للمكون
          let cKeys = '';
          for (const k of (ctr || [])) {
            cKeys += '<i class="hv-key" data-oid="' + id + '" data-cid="' + esc(c.id) + '" data-kt="' + k.t + '" style="left:' + (k.t * z) + 'px" title="' + f2(k.t) + ' ث · ' + esc(c.name) + '"></i>';
          }
          html += '<div class="hv-row sub hv-comp-row' + (cOn ? ' sel' : '') + '" data-hue="1" style="--h:' + hue + '" data-oid="' + id + '" data-cid="' + esc(c.id) + '">'
            + '<div class="hv-rl"><span>🧩</span><b title="حركة محلية نسبة للأب">' + esc(c.name) + '</b>'
            + '<button type="button" class="hv-btn" data-oid="' + id + '" data-cid="' + esc(c.id) + '" data-cladd="1" title="طبقة للمكون">＋</button>'
            + '<small>' + (ctr || []).length + '</small></div>'
            + '<div class="hv-rt" data-track="' + id + '" data-cid="' + esc(c.id) + '" data-lay="0" style="width:' + P + 'px">' + cKeys + '</div></div>';
          (c.tl || []).forEach((lane, j) => {
            let lk = '';
            for (const k of (lane.track || [])) {
              lk += '<i class="hv-key" data-oid="' + id + '" data-cid="' + esc(c.id) + '" data-kt="' + k.t + '" data-lay="' + (j + 1) + '" style="left:' + (k.t * z) + 'px"></i>';
            }
            html += '<div class="hv-row sub hv-comp-row" data-hue="1" style="--h:' + hue + '" data-oid="' + id + '" data-cid="' + esc(c.id) + '">'
              + '<div class="hv-rl"><button type="button" class="hv-lchip" data-oid="' + id + '" data-cid="' + esc(c.id) + '" data-clact="' + (j + 1) + '">' + esc(lane.name || ('طبقة ' + (j + 1))) + '</button></div>'
              + '<div class="hv-rt" data-track="' + id + '" data-cid="' + esc(c.id) + '" data-lay="' + (j + 1) + '" style="width:' + P + 'px">' + lk + '</div></div>';
          });
        }
      }
    }
    if (!rowsObjs.length) html = '<div class="hv-empty-rows">' + (st.view === 'pick' ? 'مفيش كائنات متعلّم عليها — علّم من قائمة المشهد (☑)' : (st.view === 'one' ? 'اختار كائن من القائمة عشان تشوف صفوفه' : 'مفيش صفوف — حط كائن من الأقسام الجانبية')) + '</div>';
    rowsEl.innerHTML = html;
    renderParamWin();
    const head = $('#hvHead');
    if (head) head.style.height = '100%';
    updateHead();
    renderScenes();
    const zl = $('#hvZoomV'); if (zl) zl.value = z;
    const ln = $('#hvLen'); if (ln && document.activeElement !== ln) ln.value = cur.len;
    const modeBtn = $('#hvMode');
    if (modeBtn) { modeBtn.textContent = st.view === 'all' ? '🎞 كل الصفوف' : '▬ خط واحد'; modeBtn.classList.toggle('on', st.view === 'all'); }
    const vA = $('#hvViewAll'), vP = $('#hvViewPriv'), vK = $('#hvViewPick');
    if (vA) vA.classList.toggle('on', st.view === 'all');
    if (vP) vP.classList.toggle('on', st.view === 'one');
    if (vK) vK.classList.toggle('on', st.view === 'pick');
    const vb = $('#hvViewCam'); if (vb) vb.classList.toggle('on', st.viewCam);
  }
  /* ---------- قائمة المشهد (فوق يمين): مجموعات + كائنات منفردة ---------- */
  /* ---------- ترتيب الصفوف ----------
     cur.order = ترتيب كل (كائن + مجموعة) في القائمة. الشريط الزمني بياخد ترتيب الكائنات من نفس الترتيب.
     الكاميرا دايماً أول حاجة. أي عنصر جديد بيتضاف في الآخر تلقائي */
  function ordFor(p) {
    if (!Array.isArray(p.order)) p.order = [];
    const groups = p.groups || [];
    const valid = new Set([...p.objs.map(o => String(o.id)), ...groups.map(g => String(g.id))]);
    const seen = new Set(), out = [];
    for (const id of p.order) { const k = String(id); if (valid.has(k) && !seen.has(k)) { seen.add(k); out.push(k); } }
    const add = id => { if (!seen.has(id)) { seen.add(id); out.push(id); } };
    for (const g of groups) add(String(g.id));
    for (const o of p.objs) add(String(o.id));
    const ci = out.indexOf('cam');
    if (ci > 0) { out.splice(ci, 1); out.unshift('cam'); }
    p.order = out;
    return out;
  }
  // الكائنات في cur.objs بتترتّب بنفس ترتيب القائمة (عشان الشريط الزمني يطابقها)
  function syncObjsOrder(p) {
    const pos = new Map(ordFor(p).map((id, i) => [id, i]));
    p.objs.sort((a, b) => (pos.get(String(a.id)) || 0) - (pos.get(String(b.id)) || 0));
  }
  function ordList() { return ordFor(cur); }
  // الصف يظهر في الشريط الزمني؟  عام = الكل · خاص = المحدد بس · خاص محدد = العلامات (ثابتة، مش بتتغير بالتحديد)
  function rowVisible(o) {
    if (st.view === 'all') return true;
    if (st.view === 'pick') return (cur.pick || []).indexOf(o.id) >= 0;
    return st.sel.includes(o.id);
  }
  function pickToggle(id) {
    cur.pick = cur.pick || [];
    const i = cur.pick.indexOf(id);
    if (i >= 0) cur.pick.splice(i, 1); else cur.pick.push(id);
  }
  // علامة المجموعة: لو كلها متعلمة بتتشال، لو لأ بتتعلّم كلها
  function pickGroupToggle(gid) {
    const mem = grpMembers(gid).map(o => o.id);
    cur.pick = cur.pick || [];
    const all = mem.length > 0 && mem.every(id => cur.pick.indexOf(id) >= 0);
    cur.pick = cur.pick.filter(id => mem.indexOf(id) < 0);
    if (!all) cur.pick.push(...mem);
  }
  function pickState(ids) {
    const n = ids.filter(id => (cur.pick || []).indexOf(id) >= 0).length;
    return (ids.length && n === ids.length) ? ' on' : (n ? ' part' : '');
  }

  /* ---------- قائمة المشهد (فوق يمين): مجموعات + كائنات منفردة + ترتيب + خاص محدد ---------- */
  function scnObjHtml(o) {
    const id = esc(o.id);
    const isCam = o.kind === 'camera';
    const isSel = st.sel.includes(o.id) && !st.selComp;
    const comps = compsOf(o);
    const hasComps = comps.length > 0;
    const chk = st.view === 'pick' ? `<span class="hv-chk${(cur.pick || []).indexOf(o.id) >= 0 ? ' on' : ''}" data-pick="${id}" title="يظهر في الشريط الزمني"></span>` : '';
    const arrow = hasComps
      ? `<span class="hv-scn-arrow" data-compopen="${id}" title="مكونات الكائن">${o.compOpen ? '▾' : '▸'}</span>`
      : '';
    const undoBtn = (!isCam && o.compUndo && o.compUndo.length)
      ? `<button type="button" class="hv-btn hv-comp-undo" data-scnact="compundo" data-id="${id}" title="استرجاع آخر مكون اتمسح (${o.compUndo.length})">↩</button>`
      : '';
    let h = `<button type="button" class="hv-scn${isSel ? ' on' : ''}${isCam ? ' cam' : ''}${hasComps ? ' has-comps' : ''}" data-scn="${id}" title="${isCam ? 'الكاميرا' : 'اضغط للتحديد · Ctrl/Shift لتحديد متعدد · كليك يمين للقائمة'}">${chk}${arrow}<span>${objIcon(o)}</span><b data-fit>${esc(o.name)}</b><em>${o.mode === 'private' ? '🔒' : '🌐'}${hasComps ? ' · ' + comps.length : ''}</em>${undoBtn}</button>`;
    // تحديد متعدد: زر حذف واحد بس
    if (String(st.scnMenu).indexOf('multi:') === 0 && isSel && st.sel.filter(x => x !== 'cam')[0] === o.id) {
      h += `<div class="hv-scn-menu"><button type="button" class="hv-btn danger" data-scnact="delmulti">🗑 حذف المحدد (${st.sel.filter(x => x !== 'cam').length})</button></div>`;
    } else if (st.scnMenu === o.id) {
      // الكاميرا: انتقال زي أي كائن (من غير حذف/إعادة تسمية)
      h += `<div class="hv-scn-menu">`
        + `<button type="button" class="hv-btn pri" data-scnact="go" data-id="${id}">🎯 انتقال</button>`
        + (isCam ? '' : (oGrpOf(o) != null ? `<button type="button" class="hv-btn" data-scnact="up" data-id="${id}" title="طلوع من المجموعة لأب بتاعها">⤴ طلوع</button>` : ''))
        + (isCam ? '' : `<button type="button" class="hv-btn" data-scnact="rename" data-id="${id}">✎ تغيير الاسم</button>`)
        + (isCam ? '' : `<button type="button" class="hv-btn" data-scnact="addcomp" data-id="${id}" title="إضافة مكون ابن">＋ مكون</button>`)
        + (isCam ? '' : `<button type="button" class="hv-btn danger" data-scnact="del" data-id="${id}">🗑 حذف</button>`)
        + `</div>`;
    } else if (st.scnMenu === 'rename:' + o.id) {
      h += `<div class="hv-scn-menu"><input class="hv-input" data-renamein="${id}" value="${esc(o.name)}" maxlength="40" style="min-width:120px"><button type="button" class="hv-btn pri" data-scnact="renamedo" data-id="${id}">✔</button></div>`;
    }
    // قائمة المكونات (أبناء) — مش مجموعة، جزء من نفس الكائن
    if (hasComps && o.compOpen) {
      h += '<div class="hv-scn-comps">';
      for (const c of comps) {
        const cid = esc(c.id);
        const cOn = st.selComp && st.selComp.oid === o.id && st.selComp.cid === c.id;
        h += `<button type="button" class="hv-scn hv-scn-comp${cOn ? ' on' : ''}" data-scncomp="${id}" data-cid="${cid}" title="مكون · الحركة محلية نسبة للأب">`
          + `<span class="hv-scn-comp-indent">└</span><span>🧩</span><b data-fit>${esc(c.name)}</b></button>`;
        if (st.scnMenu === 'comp:' + o.id + ':' + c.id) {
          h += `<div class="hv-scn-menu">`
            + `<button type="button" class="hv-btn" data-scnact="comprename" data-id="${id}" data-cid="${cid}">✎ تغيير الاسم</button>`
            + `<button type="button" class="hv-btn danger" data-scnact="compdel" data-id="${id}" data-cid="${cid}">🗑 حذف المكون</button>`
            + `</div>`;
        } else if (st.scnMenu === 'comprename:' + o.id + ':' + c.id) {
          h += `<div class="hv-scn-menu"><input class="hv-input" data-comprenamein="${id}" data-cid="${cid}" value="${esc(c.name)}" maxlength="40" style="min-width:100px"><button type="button" class="hv-btn pri" data-scnact="comprenamedo" data-id="${id}" data-cid="${cid}">✔</button></div>`;
        }
      }
      h += '</div>';
    }
    return h;
  }
  function scnGrpHtml(g) {
    const gid = esc(g.id);
    const mem = grpMembers(g.id);
    const nSel = mem.filter(o => st.sel.includes(o.id)).length;
    const cls = (mem.length && nSel === mem.length) ? ' on' : (nSel ? ' part' : '');
    const chk = st.view === 'pick' ? `<span class="hv-chk${pickState(mem.map(o => o.id))}" data-pickgrp="${gid}" title="علّم كل اللي جوه المجموعة"></span>` : '';
    let h = '';
    if (st.grpEdit === g.id) {
      h += `<div class="hv-scn-grp edit" data-grp="${gid}">${chk}<span class="hv-scn-arrow">${(g.open || (_scnF && _scnF.open.has(g.id))) ? '▾' : '▸'}</span><span class="hv-scn-gico">📁</span>`
        + `<input class="hv-input hv-scn-gin" data-grpin="${gid}" value="${esc(g.name)}" maxlength="40" aria-label="اسم المجموعة"></div>`;
    } else {
      h += `<div class="hv-scn-grp${cls}" data-grp="${gid}" title="اضغط: تحديد كل اللي جواها · دبل كليك: تغيير الاسم · كليك يمين: قائمة · اسحبها لفوق أو تحت عشان ترتّبها">`
        + `${chk}<span class="hv-scn-arrow" data-grpopen="${gid}" title="فتح / قفل">${(g.open || (_scnF && _scnF.open.has(g.id))) ? '▾' : '▸'}</span>`
        + `<span class="hv-scn-gico">📁</span><b data-fit data-grpname="${gid}">${esc(g.name)}</b><em class="hv-scn-cnt">${mem.length}</em></div>`;
    }
    if (st.scnMenu === g.id) {
      h += `<div class="hv-scn-menu hv-scn-gmenu">`
        + `<button type="button" class="hv-btn" data-scnact="grprename" data-id="${gid}">✎ تغيير الاسم</button>`
        + `<button type="button" class="hv-btn" data-scnact="grpung" data-id="${gid}" title="فك المجموعة — الكائنات بتفضل">📂 فك</button>`
        + `<button type="button" class="hv-btn danger" data-scnact="grpdel" data-id="${gid}" title="حذف المجموعة وكل اللي جواها">🗑 حذف</button></div>`;
    }
    if (g.open || (_scnF && _scnF.open.has(g.id))) {
      const inner = scnLevel(g.id);
      h += `<div class="hv-scn-kids">${inner || '<div class="hv-scn-empty">فاضية — اسحب كائن عليها</div>'}</div>`;
    }
    return h;
  }
  // مستوى واحد بالترتيب الحقيقي (المجموعات والكائنات مختلطين زي ما اترتبوا)
  function scnLevel(parentId) {
    let h = '';
    const F = _scnF;
    for (const id of ordList()) {
      const g = grpById(id);
      if (g) { if (gParentOf(g) === parentId && (!F || F.hit.has(g.id) || F.open.has(g.id))) h += scnGrpHtml(g); continue; }
      const o = oById(id);
      if (o && oGrpOf(o) === parentId && (!F || F.hit.has(o.id))) h += scnObjHtml(o);
    }
    return h;
  }
  function renderScenes() {
    const box = $('#hvScenes');
    if (!box) return;
    if (!cur) { box.innerHTML = ''; return; }
    syncObjsOrder(cur);
    const hasGroups = (cur.groups || []).length > 0;
    let h = `<div class="hv-scn-h"><span>قائمة المشهد <small>${cur.objs.length}</small></span>`
      + `<span class="hv-scn-acts"><button type="button" data-scnact="grp" title="لو فيه كائنات محددة: بتتجمع في مجموعة جديدة · لو مفيش تحديد: مجموعة فاضية تسحب عليها">مجموعة +</button></span></div>`;
    h += `<input class="hv-input hv-scn-q" id="hvScnQ" placeholder="🔍 ابحث في المشهد" value="${esc(st.scnQ || '')}">`;
    _scnF = scnFilterCompute(st.scnQ);
    h += scnLevel(null);
    if (_scnF && !_scnF.hit.size) h += `<div class="hv-empty-rows">ما فيش نتيجة للبحث ده</div>`;
    h += `<div class="hv-scn-rootdrop" data-scnroot="1">${hasGroups ? '⤴ اسحب على هنا عشان الكائن يطلع من المجموعة' : 'اسحب كائن على مجموعة عشان تتجمع'}</div>`;
    box.innerHTML = h;
    const qi = box.querySelector('#hvScnQ');
    if (qi) qi.oninput = () => { st.scnQ = qi.value; renderScenes(); const again = $('#hvScnQ'); if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); } };
    if (_scnF && _scnF.first) { const fe = box.querySelector('[data-id="' + _scnF.first + '"],[data-grp="' + _scnF.first + '"]'); if (fe) fe.scrollIntoView({ block: 'nearest' }); }
    // نضبط أحجام الأسماء فوراً (بدل ما تستنى الفريم الجاي): عشان الصفوف ما تتحركش تحت إيد الكليك
    for (const el of box.querySelectorAll('[data-fit]')) {
      let fs = 12.5, guard = 0;
      el.style.fontSize = fs + 'px';
      while (fs > 8.5 && guard++ < 20 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) { fs -= 0.5; el.style.fontSize = fs + 'px'; }
    }
    if (st.grpFocus && st.grpEdit) {
      st.grpFocus = false;
      const inp = box.querySelector('[data-grpin]');
      if (inp) { inp.focus(); inp.select(); }
    }
  }
  // تحديد كل الكائنات اللي جوه المجموعة (أو إضافتها لو Shift)
  function selGroupMembers(gid, add) {
    const ids = grpMembers(gid).map(o => o.id);
    if (add) {
      const s = st.sel.slice();
      for (const id of ids) if (s.indexOf(id) < 0) s.push(id);
      select(s, { reveal: false });
      return;
    }
    if (!ids.length) hint('المجموعة فاضية — اسحب كائن عليها');
    select(ids, { reveal: false });
  }
  // يفتح كل المجموعات اللي فوق الكائن، ويعمل سكرول لحد ما يبان في القائمة
  function revealScn(id) {
    const o = id ? oById(id) : null;
    if (!o) return;
    let opened = false;
    for (const g of grpChain(oGrpOf(o))) if (!g.open) { g.open = true; opened = true; }
    if (opened) { touch(); renderScenes(); }
    requestAnimationFrame(() => scrollScnTo(id));
  }
  function scrollScnTo(id) {
    const box = $('#hvScenes');
    if (!box || box.hidden) return;
    const el = Array.from(box.querySelectorAll('[data-scn]')).find(n => n.dataset.scn === id);
    if (!el) return;
    const br = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top >= br.top + 30 && r.bottom <= br.bottom - 30) return;   // ظاهر أصلاً
    const delta = (r.top - br.top) - (box.clientHeight - r.height) / 2;
    box.scrollBy({ top: delta, behavior: 'smooth' });
  }
  function grpCommit(gid, val) {
    if (st.grpEdit !== gid) return;
    st.grpEdit = null;
    const g = grpById(gid);
    if (g && val != null) { const v = String(val).trim(); if (v && v !== g.name) { g.name = v.slice(0, 40); touch(); } }
    renderScenes();
  }
  /* ---------- نقل / ترتيب ----------
     t = { parent: المجموعة الأب الجديدة (أو null), anchor: العنصر اللي جنبه, pos: before | after | end } */
  function scnPlace(src, t) {
    let item = null;
    if (src.type === 'obj') { item = oById(src.id); if (!item || item.kind === 'camera') return false; }
    else { item = grpById(src.id); if (!item) return false; }
    if (t.parent != null && !grpById(t.parent)) return false;
    if (src.type === 'grp') {
      if (t.parent === src.id || t.anchor === src.id) return false;
      if (t.parent != null && grpWouldCycle(src.id, t.parent)) { tip('ما ينفعش تحط المجموعة جوه نفسها'); return false; }
    } else if (t.anchor === src.id) return false;
    const ord = ordList().filter(id => id !== src.id);
    let idx;
    if (t.pos === 'end') idx = ord.length;
    else {
      const a = ord.indexOf(t.anchor);
      if (a < 0) return false;
      idx = t.pos === 'before' ? a : a + 1;
    }
    if (ord[0] === 'cam' && idx < 1) idx = 1;   // الكاميرا دايماً أول
    ord.splice(idx, 0, src.id);
    if (src.type === 'obj') item.grp = t.parent; else item.parent = t.parent;
    cur.order = ord;
    syncObjsOrder(cur);
    touch(); renderTL();
    hint(t.parent == null ? 'اتنقل للجذر' : 'اتنقل جوه: ' + grpById(t.parent).name);
    return true;
  }
  // الهدف اللي تحت المؤشر وقت السحب:
  //  - صف مجموعة: أعلى ربع = قبلها · أسفل ربع = بعدها · الوسط = جوّاها (أول حاجة فيها)
  //  - صف كائن: نص فوق = قبله · نص تحت = بعده (في نفس مجموعته)
  //  - المكان الفاضي تحت = آخر القائمة في الجذر
  function scnTargetAt(x, y, src) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const g = el.closest('[data-grp]');
    if (g) {
      const gid = g.dataset.grp;
      if (src.type === 'grp' && gid === src.id) return null;
      const grp = grpById(gid); if (!grp) return null;
      const r = g.getBoundingClientRect(), f = (y - r.top) / Math.max(1, r.height);
      if (f < .25) return { el: g, cls: 'hv-drop-before', parent: gParentOf(grp), anchor: gid, pos: 'before' };
      if (f > .75) return { el: g, cls: 'hv-drop-after', parent: gParentOf(grp), anchor: gid, pos: 'after' };
      return { el: g, cls: 'hv-drop-in', parent: gid, anchor: gid, pos: 'after' };
    }
    const r = el.closest('[data-scn]');
    if (r) {
      const id = r.dataset.scn;
      if (src.type === 'obj' && id === src.id) return null;
      const o2 = oById(id); if (!o2) return null;
      const rc = r.getBoundingClientRect(), before = (y - rc.top) < rc.height / 2;
      return { el: r, cls: before ? 'hv-drop-before' : 'hv-drop-after', parent: oGrpOf(o2), anchor: id, pos: before ? 'before' : 'after' };
    }
    const z = el.closest('[data-scnroot]');
    if (z) return { el: z, cls: 'hv-drop-in', parent: null, anchor: null, pos: 'end' };
    return null;
  }
  function groupSel() {
    const objs = selObjs().filter(o => o.kind !== 'camera');
    if (!objs.length) { tip('اختار كائنات الأول (من القائمة أو من المسرح)'); return; }
    const parents = new Set(objs.map(o => oGrpOf(o)));
    // لو كلهم في نفس المجموعة، الجديدة بتتحط جواها (أب / ابن)
    const parent = parents.size === 1 ? [...parents][0] : null;
    const g = { id: newGid(), name: nextGrpName(), parent: parent, open: true };
    cur.groups.push(g);
    for (const o of objs) o.grp = g.id;
    touch(); renderTL();
    hint('📦 اتجمّعوا ' + objs.length + ' كائن في ' + g.name);
  }
  function grpUngroup(gid) {
    const g = grpById(gid); if (!g) return;
    const up = gParentOf(g);
    for (const o of cur.objs) if (oGrpOf(o) === gid) o.grp = up;
    for (const x of cur.groups) if (x.parent === gid) x.parent = up;
    cur.groups = cur.groups.filter(x => x.id !== gid);
    touch(); renderTL();
    hint('اتفكّت المجموعة: ' + g.name);
  }
  async function grpDeleteAll(gid) {
    const g = grpById(gid); if (!g) return;
    const mem = grpMembers(gid).map(o => o.id);
    const ok = await askConfirm('حذف المجموعة «' + g.name + '» وكل الكائنات اللي جواها (' + mem.length + ')؟');
    if (!ok) return;
    const dead = new Set([gid]);
    let grew = true;
    while (grew) { grew = false; for (const x of cur.groups) if (!dead.has(x.id) && x.parent != null && dead.has(x.parent)) { dead.add(x.id); grew = true; } }
    if (mem.length) deleteObjs(mem);
    cur.groups = cur.groups.filter(x => !dead.has(x.id));
    st.scnMenu = null;
    touch(); renderTL();
  }
  function flyToSet(objs) {
    if (!objs.length) return;
    let x = 0, y = 0, z = 0;
    for (const o of objs) { x += o.pos[0]; y += o.pos[1]; z += o.pos[2]; }
    const n = objs.length;
    flyTo(Object.assign({}, st.orb, { tx: x / n, ty: y / n + .5, tz: z / n }));
  }
  function scnAct(act, id) {
    // زر «مجموعة +» الواحد: فيه كائنات متحددة → تجميع، مفيش → مجموعة فاضية
    if (act === 'grp') act = selObjs().some(o => o.kind !== 'camera') ? 'grpsel' : 'grpnew';
    if (act === 'grpsel') { st.scnMenu = null; groupSel(); return; }
    if (act === 'grpnew') {
      st.scnMenu = null;
      const g = { id: newGid(), name: nextGrpName(), parent: null, open: true };
      cur.groups.push(g);
      st.grpEdit = g.id; st.grpFocus = true;
      touch(); renderTL();
      hint('اكتب اسم المجموعة وبعدين Enter');
      return;
    }
    if (act === 'delmulti') {
      st.scnMenu = null;
      const ids = st.sel.filter(x => x !== 'cam');
      if (ids.length) deleteObjs(ids);
      return;
    }
    if (act === 'rename') {
      st.scnMenu = 'rename:' + id;
      renderScenes();
      setTimeout(() => { const inp = document.querySelector('[data-renamein="' + id + '"]'); if (inp) { inp.focus(); inp.select(); } }, 30);
      return;
    }
    if (act === 'renamedo') {
      const o = oById(id);
      const inp = document.querySelector('[data-renamein="' + id + '"]');
      const nm = (inp && inp.value.trim().slice(0, 40)) || (o && o.name);
      if (o && nm) { o.name = nm; o.label = nm; touch(); tip('✎ الاسم: ' + nm); }
      st.scnMenu = null;
      renderScenes(); renderTL(); renderPane();
      return;
    }
    if (act === 'grprename') {
      st.scnMenu = null;
      st.grpEdit = id; st.grpFocus = true;
      renderScenes();
      return;
    }
    st.scnMenu = null;
    if (act === 'grpgo') {
      const mem = grpMembers(id);
      if (!mem.length) tip('المجموعة فاضية'); else flyToSet(mem);
      renderScenes(); return;
    }
    if (act === 'grpung') { grpUngroup(id); return; }
    if (act === 'grpdel') { grpDeleteAll(id); return; }
    const o = oById(id);
    if (!o) { renderScenes(); return; }
    if (act === 'del') { deleteObjs([o.id]); return; }
    if (act === 'go') { flyToSet([o]); renderScenes(); return; }
    if (act === 'up') {
      const p = oGrpOf(o);
      if (p == null) return;
      scnPlace({ type: 'obj', id: o.id }, { parent: gParentOf(grpById(p)), anchor: p, pos: 'after' });
      return;
    }
    // ——— مكونات (أبناء) ———
    if (act === 'addcomp') {
      ensureComps(o);
      const c = newComp('مكون ' + (o.comps.length + 1));
      o.comps.push(c);
      o.compOpen = true;
      st.selComp = { oid: o.id, cid: c.id };
      st.sel = [o.id];
      st.scnMenu = null;
      touch(); evalObjects(); renderTL(); renderScenes();
      tip('＋ اتعمل مكون «' + c.name + '» — الحركة بتاعته محلية نسبة للأب');
      return;
    }
    if (act === 'compundo') {
      if (undoComp(o)) {
        o.compOpen = true;
        touch(); evalObjects(); renderTL(); renderScenes();
        tip('↩ اترجع المكون');
      } else tip('مفيش حاجة تترجع');
      return;
    }
    renderScenes();
  }
  function scnCompAct(act, oid, cid) {
    const o = oById(oid);
    if (!o) return;
    if (act === 'compdel') {
      if (deleteComp(o, cid)) {
        touch(); evalObjects(); renderTL(); renderScenes();
        tip('🗑 اتمسح المكون — ↩ للاسترجاع');
      }
      return;
    }
    if (act === 'comprename') {
      st.scnMenu = 'comprename:' + oid + ':' + cid;
      renderScenes();
      return;
    }
    if (act === 'comprenamedo') {
      const inp = document.querySelector('[data-comprenamein="' + oid + '"][data-cid="' + cid + '"]');
      const c = compById(o, cid);
      if (c && inp) { c.name = String(inp.value || c.name).trim() || c.name; touch(); }
      st.scnMenu = null;
      renderScenes();
      return;
    }
  }
  function bindScenes() {
    const box = $('#hvScenes');
    if (!box || box._bound) return;
    box._bound = 1;
    box.addEventListener('click', e => {
      if (!cur) return;
      if (performance.now() - (st.scnDragEnd || 0) < 350) return;   // ده كان سحب، مش كليك
      const pk = e.target.closest('[data-pick],[data-pickgrp]');
      if (pk) { if (pk.hasAttribute('data-pickgrp')) pickGroupToggle(pk.dataset.pickgrp); else pickToggle(pk.dataset.pick); touch(); renderTL(); return; }
      if (e.target.closest('input')) return;
      const op = e.target.closest('[data-grpopen]');
      if (op) { const g = grpById(op.dataset.grpopen); if (g) { g.open = !g.open; touch(); renderScenes(); } return; }
      const cop = e.target.closest('[data-compopen]');
      if (cop) {
        const oo = oById(cop.dataset.compopen);
        if (oo) { oo.compOpen = !oo.compOpen; touch(); renderScenes(); }
        return;
      }
      const act = e.target.closest('[data-scnact]');
      if (act) {
        const a = act.dataset.scnact;
        if (a === 'compdel' || a === 'comprename' || a === 'comprenamedo') {
          scnCompAct(a, act.dataset.id, act.dataset.cid);
          return;
        }
        scnAct(a, act.dataset.id);
        return;
      }
      const cb = e.target.closest('[data-scncomp]');
      if (cb) {
        const oid = cb.dataset.scncomp, cid = cb.dataset.cid;
        st.sel = [oid];
        st.selComp = { oid: oid, cid: cid };
        st.scnMenu = null;
        renderTL(); renderScenes(); renderPane(true);
        tip('🧩 تم تحديد المكون — حركته محلية نسبة للأب');
        return;
      }
      // دبل كليك على اسم المجموعة = تغيير الاسم (بنعتمد على عدد الكليكات، لأن الصف بيتعاد رسمه بعد أول كليك)
      const nm = e.target.closest('[data-grpname]');
      if (nm && e.detail === 2 && cur) { st.grpEdit = nm.dataset.grpname; st.grpFocus = true; renderScenes(); return; }
      const gr = e.target.closest('[data-grp]');
      if (gr) {
        st.scnMenu = null;
        const gid = gr.dataset.grp;
        if (st.view === 'pick') {   // في خاص محدد: اختيار المجموعة بيعلّم كل اللي جواها (وتقدر تشيل منهم براحتك)
          cur.pick = cur.pick || [];
          for (const o of grpMembers(gid)) if (cur.pick.indexOf(o.id) < 0) cur.pick.push(o.id);
          touch();
        }
        selGroupMembers(gid, e.shiftKey || e.ctrlKey || e.metaKey);
        return;
      }
      const b = e.target.closest('[data-scn]');
      if (!b) return;
      st.scnMenu = null;
      const id = b.dataset.scn;
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        const s = st.sel.slice(); const i = s.indexOf(id);
        if (i >= 0) s.splice(i, 1); else s.push(id);
        select(s, { reveal: false });
      } else select([id], { reveal: false });
    });
    box.addEventListener('contextmenu', e => {
      const rc = e.target.closest('[data-scncomp]');
      if (rc && cur) {
        e.preventDefault();
        const key = 'comp:' + rc.dataset.scncomp + ':' + rc.dataset.cid;
        st.scnMenu = st.scnMenu === key ? null : key;
        st.sel = [rc.dataset.scncomp];
        st.selComp = { oid: rc.dataset.scncomp, cid: rc.dataset.cid };
        renderScenes();
        return;
      }
      const r = e.target.closest('[data-scn],[data-grp]');
      if (!r || !cur) return;
      e.preventDefault();
      const id = r.dataset.scn || r.dataset.grp;
      st.selComp = null;
      // لو متعدد التحديد وكليك يمين على واحد منهم: قائمة الحذف الجماعي
      if (r.dataset.scn && st.sel.length > 1 && st.sel.includes(id)) {
        st.scnMenu = 'multi:' + id;
      } else {
        st.scnMenu = st.scnMenu === id ? null : id;
      }
      renderScenes();
    });
    box.addEventListener('keydown', e => {
      const rin = e.target.closest && e.target.closest('[data-renamein]');
      if (rin) {
        if (e.key === 'Enter') { e.preventDefault(); scnAct('renamedo', rin.dataset.renamein); }
        else if (e.key === 'Escape') { e.preventDefault(); st.scnMenu = null; renderScenes(); }
        return;
      }
      const inp = e.target.closest && e.target.closest('[data-grpin]');
      if (!inp) return;
      if (e.key === 'Enter') { e.preventDefault(); grpCommit(inp.dataset.grpin, inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); grpCommit(inp.dataset.grpin, null); }
    });
    box.addEventListener('focusout', e => {
      const inp = e.target.closest && e.target.closest('[data-grpin]');
      if (inp) grpCommit(inp.dataset.grpin, inp.value);
    });
    // السحب بالماوس: كائن أو مجموعة → على مجموعة / كائن (يدخل مجموعته) / المكان الفاضي (يطلع للجذر)
    box.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !cur) return;
      if (e.target.closest('input,[data-grpopen],[data-scnact],[data-pick],[data-pickgrp],.hv-scn-menu')) return;
      const row = e.target.closest('[data-scn],[data-grp]');
      if (!row) return;
      const isGrp = row.hasAttribute('data-grp');
      const src = isGrp ? { type: 'grp', id: row.dataset.grp } : { type: 'obj', id: row.dataset.scn };
      if (src.type === 'obj') { const o = oById(src.id); if (!o || o.kind === 'camera') return; }
      if (src.type === 'grp' && !grpById(src.id)) return;
      const x0 = e.clientX, y0 = e.clientY;
      let ghost = null, moved = false;
      const onMove = ev => {
        if (!moved) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
          moved = true;
          document.body.classList.add('hv-scn-dragging');
          ghost = document.createElement('div');
          ghost.className = 'hv-drag-ghost';
          const nm = src.type === 'grp' ? grpById(src.id).name : oById(src.id).name;
          ghost.textContent = (src.type === 'grp' ? '📁 ' : '🧩 ') + nm;
          document.body.appendChild(ghost);
        }
        ghost.style.left = (ev.clientX + 14) + 'px';
        ghost.style.top = (ev.clientY + 14) + 'px';
        box.querySelectorAll('.hv-drop-in,.hv-drop-before,.hv-drop-after').forEach(n => n.classList.remove('hv-drop-in', 'hv-drop-before', 'hv-drop-after'));
        const t = scnTargetAt(ev.clientX, ev.clientY, src);
        if (t) t.el.classList.add(t.cls);
      };
      const finish = (ev, commit) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        box.querySelectorAll('.hv-drop-in,.hv-drop-before,.hv-drop-after').forEach(n => n.classList.remove('hv-drop-in', 'hv-drop-before', 'hv-drop-after'));
        if (ghost) ghost.remove();
        document.body.classList.remove('hv-scn-dragging');
        if (!moved) return;
        st.scnDragEnd = performance.now();
        if (commit) { const t = scnTargetAt(ev.clientX, ev.clientY, src); if (t) scnPlace(src, t); }
        renderScenes();
      };
      const onUp = ev => finish(ev, true);
      const onCancel = ev => finish(ev, false);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
  }
  function deletePsegItem(o, sg) {
    if (!o || !sg) return;
    Promise.resolve(askConfirm('حذف الفترة دي نهائياً؟')).then(ok => {
      if (!ok) return;
      if (sg.temp) tpDeleteContent(sg);
      o.psegs = (o.psegs || []).filter(x => x.id !== sg.id);
      if (st.gearOpen === sg.id) closeParamWin();
      touch(); evalObjects(); renderTL();
      tip('🗑 اتمسحت الفترة');
    });
  }
  function copyPsegItem(o, sg) {
    if (!o || !sg) return;
    const cp = Object.assign({}, sg, {
      id: 'p' + uid(),
      start: +((sg.start || 0) + (sg.dur || 2) + 0.05).toFixed(3),
      params: JSON.parse(JSON.stringify(sg.params || {}))
    });
    delete cp.temp; delete cp.kids;
    o.psegs = o.psegs || []; o.psegs.push(cp);
    touch(); evalObjects(); renderTL();
    tip('📋 اتنسخت الفترة بعد الأصلية');
  }
  function bindTL() {
    const hv = $('#hvTL');
    if (!hv) return;
    hv.addEventListener('contextmenu', e => {
      // كليك يمين على فترة بارامترية: حذف + نسخ + فترة جديدة بعدها. الفترة الأب (temp) = حذف بس
      const pe = e.target.closest('[data-pseg]');
      if (pe && cur) {
        e.preventDefault(); e.stopPropagation();
        const po = oById(pe.dataset.oid);
        const psg = po && (po.psegs || []).find(x => x.id === pe.dataset.pseg);
        if (!psg) return;
        if (psg.temp) {
          showLaneMenu(e.clientX, e.clientY, [{ label: '🗑 حذف الفترة الأب', run: () => deletePsegItem(po, psg) }]);
          return;
        }
        showLaneMenu(e.clientX, e.clientY, [
          { label: '🗑 حذف', run: () => deletePsegItem(po, psg) },
          { label: '📋 نسخ', run: () => copyPsegItem(po, psg) },
          { label: '➕ فترة جديدة', run: () => {
            const start = +((psg.start || 0) + (psg.dur || 2) + 0.05).toFixed(3);
            const sg = { id: 'p' + uid(), lay: psg.lay || 0, start, dur: 2, params: {} };
            po.psegs = po.psegs || []; po.psegs.push(sg); st.gearOpen = sg.id;
            touch(); evalObjects(); renderTL();
            tip('➕ فترة بارامترية جديدة بعد الحالية');
          } }
        ]);
        return;
      }
      const lane = e.target.closest('#hvRows .hv-rt[data-lay]');
      if (!lane || !cur) return;
      if (e.target.closest('.hv-layer,.hv-akey,[data-pseg]')) return;
      e.preventDefault();
      const o = oById(lane.dataset.track); if (!o) return;
      const start = Math.max(0, snapTo(tFromX(e.clientX), .05));
      const lay = +lane.dataset.lay;
      // طبقات الربط التلقائي (tpid) بتاعة الأب المؤقت: مش بنسمح نعمل عليها أب مؤقت تاني ولا فترة بارامترية
      const laneObj = (lay > 0 && o.tl && o.tl[lay - 1]) ? o.tl[lay - 1] : null;
      if (laneObj && laneObj.tpid) {
        showLaneMenu(e.clientX, e.clientY, [
          { label: '🔗 طبقة أب مؤقت (تلقائية)', run: () => { tip('الطبقة دي مربوطة بأب مؤقت — فك الربط من ⚙ بتاع الأب على الفترة البرتقالية'); } }
        ]);
        return;
      }
      showLaneMenu(e.clientX, e.clientY, [
        { label: '🎛 فترة بارامترية', run: () => {
          if (!paramSchemaOf(o).length) { tip('الكائن ده مفيهوش بارامترات — الفترة البارامترية للمؤثرات والكائنات البرمجية'); return; }
          const sg = { id: 'p' + uid(), lay, start: +start.toFixed(3), dur: 2, params: {} };
          o.psegs = o.psegs || []; o.psegs.push(sg); st.gearOpen = sg.id;
          touch(); evalObjects(); renderTL();
          tip('➕ فترة بارامترية — اسحب الحواف أو الدائرة، و⚙ للبارامترات');
        } },
        { label: '🔗 الأب المؤقت', run: () => {
          const sg = { id: 'p' + uid(), lay, start: +start.toFixed(3), dur: 2, params: {}, temp: true, kids: [] };
          o.psegs = o.psegs || []; o.psegs.push(sg);
          touch(); evalObjects(); renderTL();
          openTPPicker(o, sg);
        } }
      ]);
    });
    hv.addEventListener('pointerdown', e => {
      if (!cur) return;
      // الأزرار بتتعالج في click — لو ترس أب مؤقت (temp === true فقط) نفتحه فوراً ونمنع السحب
      const btn = e.target.closest('button');
      if (btn) {
        if (btn.dataset.psgear !== undefined) {
          const go = oById(btn.dataset.oid), gs = go && (go.psegs || []).find(x => x.id === btn.dataset.psgear);
          // شرط صارم: لازم تكون فترة أب مؤقت صريحة (temp === true) مش أي طبقة عادية
          if (gs && gs.temp === true) {
            e.preventDefault(); e.stopPropagation();
            openTPPicker(go, gs);
            return;
          }
        }
        return;
      }
      const key = e.target.closest('.hv-key');
      const layer = e.target.closest('[data-layer]');
      const own = e.target.closest('[data-own-row]');
      const trk = e.target.closest('[data-track]');
      const ruler = e.target.closest('.hv-ruler-row .hv-ruler');
      const head = e.target.closest('#hvHead');
      const lab = e.target.closest('[data-lab]');
      const psh = e.target.closest('[data-psh]');
      if (psh) {
        const pe = psh.closest('[data-pseg]');
        const o = oById(psh.dataset.oid); const sg = o && pe && (o.psegs || []).find(x => x.id === pe.dataset.pseg);
        if (!sg) return;
        st.drag = { type: 'pseg', oid: o.id, sid: sg.id, mode: psh.dataset.psh, sx: e.clientX, s0: sg.start, d0: sg.dur, moved: false, el: pe };
        e.preventDefault(); return;
      }
      if (key) {
        const o = oById(key.dataset.oid); if (!o) return;
        const kt = +key.dataset.kt;
        // الكي بيتبع الطبقة اللي هو فيها: بنفعّلها الأول عشان أي تعديل بعد كدة يتسجل فيها
        const lay = +(key.dataset.lay || 0);
        if ((o.act || 0) !== lay) o.act = lay;
        const k = TR(o).find(x => Math.abs(x.t - kt) < 1e-6);
        if (!k) return;
        st.selKey = { oid: o.id, k: k }; st.selLayer = null;
        if (!st.sel.includes(o.id)) st.sel = [o.id];
        // نروح لوقت الكي عشان التعديل يطبّق على النقطة دي (حتى برّه الريكورد)
        if (o.mode === 'private') { o.lt = k.t; evalObjects(); }
        else setT(k.t);
        // لو الكي فريم وفيه نقطة حمرا جواه (نفس الوقت تقريباً) نخزنها عشان تتحرك معاه وما تسيبش نقطة حمرا في المكان القديم
        const companions = [];
        if (keyMode(k) !== 'man') {
          for (const x of TR(o)) {
            if (x !== k && keyMode(x) === 'man' && Math.abs(x.t - k.t) <= .03) companions.push(x);
          }
        }
        // احفظ وضع الكي الأصلي — ممنوع يتحول لـ man أثناء السحب
        const mode0 = keyMode(k);
        st.drag = { type: 'key', oid: o.id, k: k, sx: e.clientX, t0: k.t, moved: false, el: key, companions: companions, mode0: mode0 };
        renderTL(); renderPane();
        tip((mode0 === 'man' ? 'نقطة حمرا' : 'كي فريم') + ' عند ' + f2(k.t) + ' ث — اسحب على التايم لاين لنقله' + (st.recording ? '' : ''));
        e.preventDefault(); return;
      }
      if (layer && !e.target.closest('button')) {
        const o = oById(layer.dataset.oid); if (!o) return;
        const L = o.layers.find(x => x.id === layer.dataset.layer); if (!L) return;
        if (!st.sel.includes(o.id)) st.sel = [o.id];
        st.selLayer = { oid: o.id, lid: L.id }; st.selKey = null;
        document.querySelectorAll('#hvRows .hv-layer.sel').forEach(x => x.classList.remove('sel'));
        layer.classList.add('sel');
        const edge = e.target.closest('[data-lsh]');
        const info = animInfo(findAnim(L.fid));
        const span0 = layerSpan(L, info);
        if (edge) {
          st.drag = {
            type: 'layer', oid: o.id, lid: L.id, mode: edge.dataset.lsh,
            sx: e.clientX, sy: e.clientY, s0: L.start || 0, d0: span0, moved: false, el: layer
          };
        } else {
          st.drag = { type: 'layer', oid: o.id, lid: L.id, mode: 'm', sx: e.clientX, sy: e.clientY, s0: L.start || 0, d0: span0, moved: false, el: layer };
        }
        e.preventDefault(); return;
      }
      if (own) {
        const o = oById(own.dataset.ownRow); if (!o) return;
        if (!st.sel.includes(o.id)) st.sel = [o.id];
        st.drag = { type: 'ownscrub', oid: o.id };
        scrubOwn(o, tFromX(e.clientX));
        e.preventDefault(); return;
      }
      if (ruler || head) {
        st.drag = { type: 'scrub' };
        setT(tFromX(e.clientX));
        e.preventDefault(); return;
      }
      if (lab) {
        const id = lab.dataset.lab;
        if (e.shiftKey || e.ctrlKey || e.metaKey) { const s = st.sel.slice(); const i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else s.push(id); select(s); }
        else select([id]);
        return;
      }
      if (trk) {
        const o = oById(trk.dataset.track);
        st.selKey = null;
        if (o && !st.sel.includes(o.id)) st.sel = [o.id];
        if (o && o.mode === 'private') { st.drag = { type: 'ownscrub', oid: o.id }; scrubOwn(o, tFromX(e.clientX)); }
        else { st.drag = { type: 'scrub' }; setT(tFromX(e.clientX)); }
        renderTL(); renderPane();
      }
    });
    hv.addEventListener('click', e => {
      // تشيك بوكس طبقة التسجيل (مش زرار)
      const recInp = e.target.closest && e.target.closest('input.hv-rec-lay');
      if (recInp) {
        const o = oById(recInp.dataset.oid); if (!o) return;
        o.act = +recInp.dataset.lact || 0;
        o.armed = true;
        o.open = true;
        renderTL(); renderPane(true);
        hint('⏺ التسجيل على: ' + (o.act ? ((o.tl[o.act - 1] && o.tl[o.act - 1].name) || ('طبقة ' + o.act)) : 'الأساسية'));
        e.stopPropagation();
        return;
      }
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.arm) {
        const o = oById(t.dataset.arm); if (!o) return;
        o.armed = !o.armed; renderTL(); touch();
        return;
      }
      if (t.dataset.open) {
        const o = oById(t.dataset.open); if (!o) return;
        o.open = !o.open; renderTL(); touch();
        return;
      }
      if (t.dataset.mode) {
        const o = oById(t.dataset.mode); if (!o) return;
        o.mode = o.mode === 'private' ? 'global' : 'private';
        if (o.mode === 'private') o.lt = st.t;   // الخاص بيبدأ من الزمن اللي هو واقف عنده
        o.dirty = false;
        evalObjects(); renderTL(); renderPane(true); touch();
        hint(o.mode === 'private' ? '🔒 ' + o.name + ': بيتحرك بزمنه هو بس' : '🌐 ' + o.name + ': مع زمن المشهد');
        return;
      }
      if (t.dataset.lact !== undefined) {
        const o = oById(t.dataset.oid); if (!o) return;
        o.act = +t.dataset.lact; renderTL(); renderPane(true);
        hint((st.recording ? '⏺ التسجيل على: ' : 'الطبقة النشطة: ') + (o.act ? ((o.tl[o.act - 1] && o.tl[o.act - 1].name) || ('طبقة ' + o.act)) : 'الأساسية'));
        return;
      }
      if (t.dataset.attach !== undefined) { const o = oById(t.dataset.attach); if (o) toggleAttach(o); return; }
      if (t.dataset.ladd !== undefined) { const o = oById(t.dataset.oid); if (o) addTimeLayer(o); return; }
      if (t.dataset.ldel !== undefined) {
        const o = oById(t.dataset.oid);
        if (o) {
          const raw = t.dataset.ldel;
          const idx = (raw !== '' && isFinite(+raw)) ? +raw : undefined;
          removeTimeLayer(o, idx);
        }
        return;
      }
      if (t.dataset.cladd !== undefined) {
        const o = oById(t.dataset.oid); const c = o && compById(o, t.dataset.cid);
        if (c) {
          if (!c.tl) c.tl = [];
          c.tl.push({ id: 'T' + uid(), name: 'طبقة ' + (c.tl.length + 1), track: [] });
          c.act = c.tl.length;
          touch(); renderTL();
          tip('＋ طبقة على المكون «' + c.name + '»');
        }
        return;
      }
      if (t.dataset.clact !== undefined) {
        const o = oById(t.dataset.oid); const c = o && compById(o, t.dataset.cid);
        if (c) { c.act = +t.dataset.clact; st.selComp = { oid: o.id, cid: c.id }; renderTL(); }
        return;
      }
      if (t.dataset.prst !== undefined) {
        const o = oById(t.dataset.oid); const L = o && holderOf(o, t.dataset.prst);
        if (L) { delete L.params; touch(); evalObjects(); renderTL(); tip('↺ رجعت للافتراضي'); }
        return;
      }
      if (t.dataset.gear !== undefined) { st.gearOpen = st.gearOpen === t.dataset.gear ? null : t.dataset.gear; renderTL(); return; }
      if (t.dataset.psgear !== undefined) {
        e.stopPropagation();
        const go = oById(t.dataset.oid), gs = go && (go.psegs || []).find(x => x.id === t.dataset.psgear);
        // شرط صارم: نافذة اختيار الأبناء فقط لما تكون الفترة أب مؤقت فعلي (temp === true)
        if (gs && gs.temp === true) { openTPPicker(go, gs); return; }
        st.gearOpen = st.gearOpen === t.dataset.psgear ? null : t.dataset.psgear; renderTL(); return;
      }
      if (t.dataset.loopl !== undefined) {
        const o = oById(t.dataset.oid); const L = o && (o.layers || []).find(x => x.id === t.dataset.loopl);
        if (!L) return;
        L.loop = !L.loop; touch(); evalObjects(); renderTL(); renderPane(true);
        hint(L.loop ? '🔁 الحركة بقت بتتكرر طول ما هي شغالة' : '⏹ التكرار اتلغى — الحركة بتقف عند آخرها');
        return;
      }
      if (t.dataset.rmlayer) {
        const o = oById(t.dataset.oid); if (!o) return;
        removeLayerById(o, t.dataset.rmlayer);
        return;
      }
    });
    /* ---------- تطبيق السحب على الزمن (بيتنادى من الحركة وكمان من السكرول التلقائي) ---------- */
    function applyDrag(d, clientX) {
      if (!d || !cur) return;
      if (d.type === 'scrub') { setT(tFromX(clientX)); return; }
      if (d.type === 'ownscrub') { const o = oById(d.oid); if (o) scrubOwn(o, tFromX(clientX)); return; }
      // الكيز والحركات: المسافة = حركة الماوس + السكرول اللي حصل أثناء السحب (عشان الإزاحة تبقى صح)
      const sc = $('#hvScroll');
      const dx = clientX - d.sx + ((sc ? sc.scrollLeft : 0) - (d.sl0 || 0));
      if (d.type === 'key') {
        const nt = clamp(snapTo(d.t0 + dx / cur.zoom, .05), 0, 600);
        if (Math.abs(nt - d.t0) > .001) d.moved = true;
        d.k.t = nt;
        // حافظ على نوع الكي (كي فريم / نقطة حمرا) — ممنوع يتحول أثناء السحب
        if (d.mode0 === 'auto') { d.k.m = 'auto'; if (d.k.e === 'hold') d.k.e = 'lin'; }
        else if (d.mode0 === 'man') { d.k.m = 'man'; d.k.e = 'hold'; }
        // حرّك أي نقطة حمرا كانت جوه الكي فريم معاه عشان ما تسيبش نقطة حمرا في المكان القديم
        if (d.companions && d.companions.length) {
          for (const c of d.companions) c.t = nt;
        }
        if (d.el) d.el.style.left = (nt * cur.zoom) + 'px';
        if (nt + 2 > cur.len) cur.len = Math.ceil(nt + 2);
      } else if (d.type === 'pseg') {
        const o = oById(d.oid); const sg = o && (o.psegs || []).find(x => x.id === d.sid);
        if (!sg) return;
        if (Math.abs(dx) > 2) d.moved = true;
        const dt = dx / cur.zoom;
        // للأب المؤقت: امنع التمديد/التحريك شمال لو هيتعدى آخر نشاط دائم لأي ابن
        let minStart = 0;
        if (sg.temp && (sg.kids || []).length) {
          const kidsLast = tpKidsLast(sg);
          if (kidsLast > -1e-6) minStart = kidsLast;
        }
        if (d.mode === 'm') {
          let ns = +Math.max(0, snapTo(d.s0 + dt, .05)).toFixed(3);
          if (ns < minStart - 1e-6) {
            ns = +minStart.toFixed(3);
            if (!d._tpBlocked) { d._tpBlocked = true; tip('ممنوع التمديد/التحريك شمال — فيه ابن محجوز لحد ' + f2(minStart) + ' ث'); }
          } else d._tpBlocked = false;
          sg.start = ns;
        } else if (d.mode === 'l') {
          const end = d.s0 + d.d0;
          let ns = +clamp(snapTo(d.s0 + dt, .05), 0, end - .1).toFixed(3);
          if (ns < minStart - 1e-6) {
            ns = +Math.min(minStart, end - .1).toFixed(3);
            if (!d._tpBlocked) { d._tpBlocked = true; tip('ممنوع التمديد شمال — فيه ابن محجوز لحد ' + f2(minStart) + ' ث'); }
          } else d._tpBlocked = false;
          sg.start = ns;
          sg.dur = +(end - ns).toFixed(3);
        } else {
          sg.dur = +Math.max(.1, snapTo(d.d0 + dt, .05)).toFixed(3);
        }
        if (d.el) { d.el.style.left = (sg.start * cur.zoom) + 'px'; d.el.style.width = Math.max(14, sg.dur * cur.zoom) + 'px'; }
        if (sg.start + sg.dur + 2 > cur.len) cur.len = Math.ceil(sg.start + sg.dur + 2);
      } else if (d.type === 'layer') {
        const o = oById(d.oid); const L = o && o.layers.find(x => x.id === d.lid);
        if (!L) return;
        if (Math.abs(dx) > 2) d.moved = true;
        const dt = dx / cur.zoom;
        const info = animInfo(findAnim(L.fid));
        const fileDur = info && info.dur > 0 ? info.dur : 1;
        if (d.mode === 'l') {
          // حافة شمال: تحرّك البداية وتقصر/تمدّ المدة
          const end = d.s0 + d.d0;
          const ns = +clamp(snapTo(d.s0 + dt, .05), 0, end - .05).toFixed(3);
          L.start = ns;
          L.dur = +(end - ns).toFixed(3);
        } else if (d.mode === 'r') {
          // حافة يمين: تمديد/تقصير المدة من النهاية
          L.dur = +Math.max(.05, snapTo(d.d0 + dt, .05)).toFixed(3);
        } else {
          // سحب الشريط كله
          L.start = Math.max(0, snapTo(d.s0 + dt, .05));
        }
        const span = layerSpan(L, info);
        if (d.el) {
          d.el.style.left = ((L.start || 0) * cur.zoom) + 'px';
          d.el.style.width = Math.max(10, span * cur.zoom) + 'px';
        }
        if ((L.start || 0) + span + 2 > cur.len) cur.len = Math.ceil((L.start || 0) + span + 2);
      }
    }
    /* ---------- سكرول تلقائي للتايم لاين وأنت بتسحب قريب من حافته ----------
       قريب من اليمين = بيتحرك لليمين، قريب من البداية (بعد عمود الأسماء) = لليمين/الشمال حسب الحافة.
       السرعة بتزيد كل ما تقرب أكتر من الحافة، والسحب بيفضل شغال والماوس واقف. */
    const EDGE_ZONE = 56;
    let _edgeX = null, _edgeSpd = 0, _edgeRaf = 0;
    function edgeScrollStep() {
      _edgeRaf = 0;
      const d = st.drag, sc = $('#hvScroll');
      if (!d || !cur || !sc || !_edgeSpd || _edgeX == null) return;
      const before = sc.scrollLeft;
      sc.scrollLeft = Math.max(0, Math.min(sc.scrollWidth - sc.clientWidth, before + _edgeSpd));
      if (sc.scrollLeft === before) return;          // وصلنا لآخر/أول التايم لاين
      applyDrag(d, _edgeX);
      _edgeRaf = requestAnimationFrame(edgeScrollStep);
    }
    function edgeScrollFor(clientX) {
      const sc = $('#hvScroll'); if (!sc) return;
      const r = sc.getBoundingClientRect(), start = r.left + labelW();
      _edgeX = clientX;
      let spd = 0;
      if (clientX > r.right - EDGE_ZONE) spd = Math.ceil((clientX - (r.right - EDGE_ZONE)) / EDGE_ZONE * 22);
      else if (clientX < start + EDGE_ZONE && clientX >= start - 40) spd = -Math.ceil((start + EDGE_ZONE - clientX) / EDGE_ZONE * 22);
      _edgeSpd = spd;
      if (spd && !_edgeRaf) _edgeRaf = requestAnimationFrame(edgeScrollStep);
    }
    /* سحب طبقة موجودة: شبح يتبعك، كل الصفوف تتفتح عشان الطبقات تبان، وإطار على الطبقة/الصف اللي تحت الماوس */
    function layerDragMove(d, e) {
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.sx, e.clientY - (d.sy || 0)) < 5) return;
        d.moved = true;
        st.layDragOpen = true;
        renderTL();
        const fresh = document.querySelector('#hvRows .hv-layer[data-layer="' + d.lid + '"]');
        if (fresh) { d.el = fresh; fresh.classList.add('hv-layer-dragging'); }
        const o = oById(d.oid), L = o && o.layers.find(x => x.id === d.lid);
        const gh = document.createElement('div');
        gh.id = 'hvDragGhost'; gh.className = 'hv-drag-ghost';
        gh.textContent = '🎞 ' + ((L && (findAnim(L.fid) || {}).name) || 'حركة');
        document.body.appendChild(gh);
      }
      const gh = document.getElementById('hvDragGhost');
      if (gh) { gh.style.left = (e.clientX + 12) + 'px'; gh.style.top = (e.clientY + 12) + 'px'; }
      document.querySelectorAll('#hvRows .hv-drop-target').forEach(n => n.classList.remove('hv-drop-target'));
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (!under) return;
      const lane = under.closest('#hvRows .hv-rt[data-lay]');
      const row = under.closest('#hvRows [data-oid]');
      if (lane) lane.classList.add('hv-drop-target');
      else if (row) (row.querySelector('.hv-rt') || row).classList.add('hv-drop-target');
    }
    window.addEventListener('pointermove', e => {
      const d = st.drag;
      if (!d || !cur) return;
      if (d.type === 'layer') layerDragMove(d, e);
      const sc = $('#hvScroll');
      if (d.sl0 == null && sc) d.sl0 = sc.scrollLeft;
      applyDrag(d, e.clientX);
      if (d.type === 'scrub' || d.type === 'ownscrub' || d.type === 'key' || d.type === 'layer') edgeScrollFor(e.clientX);
    });
    window.addEventListener('pointerup', e => {
      _edgeSpd = 0; _edgeX = null;
      const d = st.drag;
      if (!d) return;
      if (d.type === 'key') {
        const o = oById(d.oid);
        if (o) {
          // رجّع نوع الكي الأصلي لو اتلخبط
          if (d.k && d.mode0 === 'auto') { d.k.m = 'auto'; if (d.k.e === 'hold') d.k.e = 'lin'; }
          if (d.k && d.mode0 === 'man') { d.k.m = 'man'; d.k.e = 'hold'; }
          // امسح أي نقطة حمرا اتخلقت بالغلط عند المكان القديم (نفس اللحظة تقريباً) لو الكي فريم اتحرك
          if (d.moved && d.mode0 === 'auto' && d.t0 != null) {
            const tr = TR(o);
            for (let i = tr.length - 1; i >= 0; i--) {
              const q = tr[i];
              if (q === d.k) continue;
              if (keyMode(q) === 'man' && Math.abs(q.t - d.t0) <= 0.04) {
                // لو مش من الـ companions اللي اتحركوا معانا امسحها (بقايا غلط)
                const isComp = d.companions && d.companions.indexOf(q) >= 0;
                if (!isComp) tr.splice(i, 1);
              }
            }
          }
          sortTrack(o);
        }
        touch(); renderTL(); renderPane();
      }
      else if (d.type === 'pseg') {
        const po = oById(d.oid); const psg = po && (po.psegs || []).find(x => x.id === d.sid);
        if (psg && psg.temp && d.mode === 'm') tpShiftContent(psg, +(psg.start - d.s0).toFixed(3), d.s0);
        touch(); evalObjects(); renderTL();
      }
      else if (d.type === 'layer') {
        const gh = document.getElementById('hvDragGhost'); if (gh) gh.remove();
        document.querySelectorAll('#hvRows .hv-drop-target').forEach(n => n.classList.remove('hv-drop-target'));
        if (d.moved) moveLayerToRow(d, e);
        st.layDragOpen = false;
        touch(); renderTL();
      }
      if (d.type === 'key' || d.type === 'scrub' || d.type === 'ownscrub' || d.type === 'layer' || d.type === 'pseg') st.drag = null;
    });
  }

  /* ---------- أدوات الوقت ---------- */
  // حذف الحركة (ملف الحركة على الطبقة) من الكائن، بس — الكائن ما بيتمسحش
  function removeLayerById(o, lid) {
    o.layers = (o.layers || []).filter(L => L.id !== lid);
    // ما نلغيش تحديد الكائن — بس نشيل تحديد الطبقة
    st.selLayer = null;
    evalObjects(); touch(); renderTL(); renderPane(true);
  }
  // Delete / زرار حذف: الأولوية للحركة المحددة، بعدين الكي، والكائن بس لو اتحدد صراحةً
  // allowObjects = false: من الكيبورد — بيمسح الحركة أو الكي بس، ومش بيمسح كائن أبداً (ضغطة غلط ما تمسحش الكائن)
  function deleteSelected(allowObjects) {
    const sl = st.selLayer;
    if (sl) {
      const o = oById(sl.oid);
      st.selLayer = null;
      if (o && (o.layers || []).some(L => L.id === sl.lid)) { removeLayerById(o, sl.lid); hint('🗑 اتمسحت الحركة من الكائن'); return; }
    }
    if (deleteSelectedKey()) return;
    if (allowObjects === false) { tip('الكيبورد بيمسح الكي أو الحركة بس — لمسح الكائن استخدم زرار 🗑 حذف'); return; }
    const ids = st.sel.filter(id => id !== 'cam');
    if (ids.length) { deleteObjs(ids); return; }
    tip('اختار كي فريم أو حركة أو كائن الأول');
  }
  function zoomBy(f) {
    if (!cur) return;
    cur.zoom = clamp(cur.zoom * f, ZMIN, ZMAX);
    renderTL(); touch();
  }
  const ZMIN = 4, ZMAX = 600;
  // زوم بالعجلة: فوق = تكبير (ثواني أقل وأجزاء من الثانية)، تحت = تصغير (ثواني أكتر)، والزمن اللي تحت المؤشر بيفضل مكانه
  let _zwDelta = 0, _zwRaf = 0, _zwX = 0;
  function zoomWheel(dy, clientX) {
    _zwDelta += dy; _zwX = clientX;
    if (_zwRaf) return;
    _zwRaf = requestAnimationFrame(() => {
      _zwRaf = 0;
      const f = clamp(Math.pow(1.0018, -_zwDelta), .6, 1.6);
      _zwDelta = 0;
      zoomAt(f, _zwX);
    });
  }
  function zoomAt(f, clientX) {
    const sc = $('#hvScroll'); if (!cur || !sc) return;
    const r = sc.getBoundingClientRect(), lw = labelW();
    const px = clamp(clientX - r.left, lw, r.width);
    const tAt = (sc.scrollLeft + px - lw) / cur.zoom;
    const nz = Math.round(clamp(cur.zoom * f, ZMIN, ZMAX) * 100) / 100;
    if (nz === cur.zoom) return;
    cur.zoom = nz;
    renderTL(); touch();
    sc.scrollLeft = Math.max(0, tAt * nz + lw - px);
  }

  /* ---------- نقل حركة من كائن لكائن تاني (بسحبها على صف الكائن) ---------- */
  function moveLayerToRow(d, e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const row = el && el.closest && el.closest('#hvRows [data-oid]');
    if (!row) return;
    const from = oById(d.oid), to = oById(row.dataset.oid);
    if (!from || !to) return;
    const L = (from.layers || []).find(x => x.id === d.lid);
    if (!L) return;
    const lane = el.closest('#hvRows .hv-rt[data-lay]');
    const laneOk = !!lane && lane.dataset.track === to.id;
    if (from === to) {
      if (!laneOk) return;
      const lay = +lane.dataset.lay;
      if (lay === (L.tl || 0)) return;
      L.tl = lay; evalObjects(); renderPane();
      hint('🎞 الحركة اتنقلت للطبقة دي');
      return;
    }
    from.layers = from.layers.filter(x => x !== L);
    to.layers = to.layers || [];
    L.tl = laneOk ? +lane.dataset.lay : (to.act || 0);
    to.layers.push(L);
    to.open = true;
    st.sel = [to.id];
    evalObjects(); renderPane();
    hint('🎞 نقلت الحركة لـ ' + to.name);
  }

  /* ---------- ملفات الحركة: إضافة على الكائن ---------- */
  function addAnimLayer(o, fid, start, lay) {
    const f = findAnim(fid);
    const info = animInfo(f);
    if (!info) { tip('⚠ ملف الحركة ده مش JSON صالح'); return false; }
    const s = clamp(start || 0, 0, 600);
    o.layers.push({ id: 'L' + uid(), fid: fid, start: s, tl: lay || 0 });
    o.open = true;
    if (s + info.dur + 2 > cur.len) cur.len = Math.ceil(s + info.dur + 2);
    st.sel = [o.id];
    evalObjects(); touch(); renderTL(); renderPane();
    hint('🎞 اتضافت «' + (f ? f.name : '') + '» على ' + o.name + ' عند ' + f2(s) + ' ث');
    return true;
  }
  function createAnim(name, text, folder) {
    const a = { id: 'a' + uid(), name: (name || 'حركة').slice(0, 40), folder: folder || cur.animFolders[0], text: text };
    cur.anims.push(a);
    touch(); renderPane();
    return a;
  }
  const ANIM_TEMPLATE = '{\n  "name": "حركة جديدة",\n  "duration": 2,\n  "color": "#fff3b0",\n  "keys": [\n    { "t": 0, "glow": 0 },\n    { "t": 1, "glow": 1 },\n    { "t": 2, "glow": 0 }\n  ]\n}';

  // ملف التوجيهات لHawa Video: بيتحمّل ويتبعت للذكاء الاصطناعي، وبيحتوي على مشروع الكات سين ده بس
  function buildAutoText() {
    const L = [];
    const defsUsed = new Map();
    L.push('هذا ملف توجيهات لـ Hawa Video. المطلوب منك: اكتب حركات / مؤثرات / مكونات بصيغة JSON صحيحة فقط.');
    L.push('');
    L.push('⚠ تحذير مهم جداً — شكل الرد (اقرأ بعناية):');
    L.push('1) كل ملف تردّه = كائن JSON واحد فقط. ممنوع مصفوفة [ {...}, {...} ].');
    L.push('2) ممنوع تخلط كاميرا + شخصية + مؤثر في نفس الملف. ملف واحد = هدف واحد.');
    L.push('3) لو عايز أكتر من ملف: اطبع كل JSON في بلوك منفصل (سطر فاضي بينهم)، مش جوه مصفوفة.');
    L.push('4) صيغ الملفات المدعومة:');
    L.push('   • حركة كيفريمات: { "name":"...", "duration":2, "keys":[ {"t":0,"pos":[x,y,z],"rot":[rx,ry,rz],"scl":[1,1,1],"e":"lin"} ] }');
    L.push('   • حركة برمجية: { "type":"code", "name":"...", "duration":3, "code":"/* JS يستخدم P.* */", "params":[ {"key":"speed","type":"number","def":1,"min":0,"max":5} ] }');
    L.push('   • مؤثر بصري: { "name":"...", "shape":"glow|box|sphere|...", "color":"#fde68a", "size":1, "speed":1, "parts":[] }');
    L.push('   • مكونات أب/أبناء: { "type":"components", "target":"اسم الكائن بالظبط", "comps":[ {"name":"ذراع","shape":"cylinder","pos":[0.5,1,0],"rot":[0,0,0],"scl":[0.2,0.6,0.2],"color":"#fbbf24"} ] }');
    L.push('   • فترة بارامترية: { "type":"params", "target":"اسم الكائن", "start":0, "dur":2, "params":{ "count":3 } }');
    L.push('5) الأسماء والـ target لازم تطابق أسماء الكائنات في المشهد بالظبط (شوف قسم الكائنات تحت).');
    L.push('6) الرد يكون JSON صالح فقط — بدون markdown وبدون شرح خارج البلوكات.');
    L.push('');
    L.push('=== تسميات الملفات (hawa animion / hawa scene) ===');
    L.push('- «hawa animion» (أو hawa animation) = ملف حركة خاص بكائن واحد. لازم يكون فيه target = اسم الكائن بالظبط، ومفاتيح keys.');
    L.push('- «hawa scene» = مشهد كامل (كائنات + حركة + وسائط) مش حركة لكائن واحد.');
    L.push('- لو المستخدم قال «hawa scene» ابعت مشهد كامل، ولو قال «hawa animion» ابعت حركة لكائن واحد بس.');
    L.push('- في بارامتر الحركة: type:"anim" لرفع ملف الحركة، و type:"object" لاختيار الكائن المربوط بيه.');
    L.push('');
    L.push('=== المشروع ===');
    L.push('الاسم: ' + cur.name);
    L.push('مدة المشهد الحالية: ' + f2(cur.len) + ' ث');
    L.push('');
    L.push('=== سيناريو المشهد ===');
    L.push(cur.scenario && cur.scenario.trim() ? cur.scenario.trim() : '(لم يُكتب سيناريو بعد)');
    L.push('');
    L.push('=== توجيه إبداعي (عايز نتيجة قوية، مش حركات عادية) ===');
    L.push('- اتخيّل المشهد كفيلم قصير: لقطة افتتاحية، ثم تصاعد، ثم ذروة، ثم نهاية. اربط كل حركة بمعنى في السيناريو، ومش مجرد حركة لطيفة.');
    L.push('- الكاميرا شخصية في الفيلم: اختار زاويتها وحركتها عشان تبرز الحدث الأهم، ومتخلّيهاش تقطع اللحظة المهمة. كيفريمات الكاميرا موجودة في الجدول الزمني.');
    L.push('- الكاميرا حرّة برمجياً: تقدر تحط عليها حركة type:"code" وتعدّل أي حاجة من الكود (مش مجبور بدوال جاهزة فقط):');
    L.push('    ⚠ P.set(x,y,z) = إزاحة نسبية من وضع الكيز الحالي (مش إحداثيات عالم!). لو عايز موضع مطلق استخدم P.pos(x,y,z).');
    L.push('    P.pos(x,y,z) — موضع عالم مطلق (مناسب للكاميرا السينمائية)');
    L.push('    P.set(dx,dy,dz) / P.setRot(rx,ry,rz) / P.root(...) — إزاحة ودوران نسبي فوق الكيز');
    L.push('    P.fov(deg) — عدسة متغيرة (مثلاً 30 ضيق، 90 واسع)');
    L.push('    P.lookAt(x,y,z) — وجّه الكاميرا لنقطة في العالم');
    L.push('    P.near(n) / P.far(f) — قرب وبعيد القص');
    L.push('    P.blur(px) — ضبابية على الصورة (0–24)');
    L.push('    P.film(true) — مظهر فيلم (تباين + sepia خفيف + vignette)');
    L.push('    P.vignette(0..1) / P.grain(0..1) / P.saturate / P.contrast / P.brightness / P.sepia');
    L.push('    P.grade({ blur, film, vignette, grain, saturate, contrast, brightness, sepia }) — دفعة واحدة');
    L.push('    P.clearGrade() — رجّع مؤثرات التصوير للافتراضي');
    L.push('    P.overlay("اسم_ملف_من_ملفاتي") أو P.hudImage / P.hudVideo — صورة أو فيديو فوق عدسة الكاميرا');
    L.push('    P.params.img / P.params.sound — بارامترات file (صورة/صوت/فيديو) زي أي حركة');
    L.push('- الثواني دقيقة: كل حركة تبدأ عند ثانية محددة من المشهد الكلي (زي ما في الجدول الزمني). المفاتيح الموجودة هي نقط ثابتة، واللي بينك وبينها تكمّله.');
    L.push('- النقطة الحمرا = مكان ثابت عند وقت معيّن (تيليبورت / تغيير مكان فجأة). الكيف فريم = انتقال ناعم بين نقطتين. استخدم كل واحدة في مكانها.');
    L.push('- الحركة الجديدة تكمّل الموجود، ومتكررش حركة موجودة بنفس الشكل. لو كائن عليه حركة بالفعل، خلّي الحركة الجديدة تتكامل معاها بدل ما تلغيها.');
    L.push('- الإزاحات بتتجمع فوق الوضع الأساسي للكائن (مش بتغيّره)، فاحسب مكانه النهائي في كل لحظة بدقة.');
L.push('- الكائنات والأجزاء الموجودة استخدم أسماءها والـ IDs بالظبط. أما الكائنات الجديدة فمسموح تخترعها بأي شكل وأي اسم (شوف قسم «إنشاء أي كائن» تحت).');
    L.push('');
    L.push('=== الكائنات في المشهد (استخدم الاسم بالظبط كما هو) ===');
    for (const o of cur.objs) {
      if (o.kind === 'camera') { L.push('- [' + o.id + '] الكاميرا — الموقع (' + r3(o.pos).join(', ') + ')'); continue; }
      let what = o.kind === 'sobj' ? 'كائن برمجي' : o.kind === 'fx' ? 'مؤثر بصري: ' + fxName(o.key) : (o.key === 'player' ? 'الشخصية الأساسية (الرسمية)' : 'كائن جاهز: ' + readyName(o.key));
      if (o.kind === 'sobj') { const d = sdefById(o.key); if (d) { defsUsed.set(String(d.id), d); what += ' · تعريف: ' + d.name; } }
      let extra = '';
      if (o.key === 'player') extra = ' — الشخصية الرسمية الأصلية بتاعة المحرك';
      L.push('- [' + o.id + '] ' + o.name + ' — ' + what + ' — الموقع (' + r3(o.pos).join(', ') + ')' + extra);
      const parts = partsOf(o);
      if (parts && parts.length) {
        L.push('    الأجزاء (المعرّف · الاسم · النوع · المحور pivot · الحجم):');
        for (const p of parts.slice(0, 80)) L.push('    ' + p.id + ' · ' + (p.name || '(بدون اسم)') + ' · ' + p.type + ' · pivot(' + p.pos.join(', ') + ') · حجم(' + p.size.join(' × ') + ')');
        if (parts.length > 80) L.push('    ... ' + (parts.length - 80) + ' جزء زيادة');
      }
    }
    L.push('');
    L.push('=== الجدول الزمني التفصيلي (كل كائن · كل ثانية · كل نقطة · كل كي) ===');
    L.push('مدة المشهد الكلية: ' + f2(cur.len) + ' ث (من 0 إلى ' + f2(cur.len) + ').');
    L.push('المعاني:');
    L.push('  • نقطة حمرا (man/hold) = تيليبورت فوري: الكائن يظهر في الوضع ده عند الثانية دي فجأة، والماضي ثابت.');
    L.push('  • كي فريم (auto) = انتقال ناعم من الوضع السابق للوضع ده عبر الزمن اللي بينهم.');
    L.push('  • طبقة حركة 🎞 = ملف JSON (برمجة أو كيفريمات) متطبّق على أي كائن في المشهد (جاهز / برمجي / مؤثر بصري / كاميرا).');
    L.push('  • مدة الشريط قابلة للتمديد والتقصير من اليمين أو الشمال: لو اتمدّت أطول من مدة الملف، الحركة بتخلّص وتعيد من الأول جوه الشريط.');
    L.push('  • الإزاحات في ملفات الحركة (dpos/drot/dscl) بتتراكم فوق الوضع الأساسي / الكيز.');
    L.push('  • الفراغات بين النقط = فرصة ليك تكمل بحركة جديدة من غير ما تلغي الموجود.');
    L.push('  • أي كائن اتحط من قسم المؤثرات أو الكائنات يُعامل ككائن عادي: تقدر تضيف عليه حركات من تبويب الحركات أو من التلقائي.');
    const v3 = a => (a && a.length ? a : [0, 0, 0]).map(x => f2(+x || 0)).join(', ');
    const delta3 = (a, b) => {
      a = a || [0, 0, 0]; b = b || [0, 0, 0];
      return [0, 1, 2].map(i => f2((+b[i] || 0) - (+a[i] || 0))).join(', ');
    };
    // خريطة ثواني: أي أحداث على مستوى المشهد
    const sceneEvents = [];
    for (const o of cur.objs) {
      for (const k of (TR(o) || [])) {
        sceneEvents.push({ t: +k.t, oid: o.id, name: o.name, kind: keyMode(k) === 'man' ? 'red' : 'kf', k: k });
      }
      for (const Ly of (o.layers || [])) {
        const f = findAnim(Ly.fid), info = animInfo(f);
        const s = +(Ly.start || 0), d = info ? info.dur : 0;
        sceneEvents.push({ t: s, oid: o.id, name: o.name, kind: 'layerStart', label: f ? f.name : '?', end: s + d, code: !!(info && info.isCode) });
        if (d > 0) sceneEvents.push({ t: s + d, oid: o.id, name: o.name, kind: 'layerEnd', label: f ? f.name : '?' });
      }
    }
    sceneEvents.sort((a, b) => a.t - b.t || String(a.oid).localeCompare(String(b.oid)));
    L.push('');
    L.push('--- خط زمني موحّد للمشهد (كل الأحداث مرتبة بالثانية) ---');
    if (!sceneEvents.length) L.push('(لا يوجد أي كي أو طبقة حركة بعد — المشهد فاضي زمنياً، ابدأ من الصفر)');
    else {
      let lastT = -1;
      for (const ev of sceneEvents) {
        const tMark = f2(ev.t);
        if (Math.abs(ev.t - lastT) > 1e-4) {
          L.push('');
          L.push('▶ عند الثانية ' + tMark + ' ث:');
          lastT = ev.t;
        }
        if (ev.kind === 'red') {
          L.push('   🔴 [' + ev.oid + '] ' + ev.name + ' — نقطة حمرا (تيليبورت) → موقع(' + v3(ev.k.pos) + ') دوران(' + v3(ev.k.rot) + ') حجم(' + v3(ev.k.scl) + ')');
        } else if (ev.kind === 'kf') {
          L.push('   🔷 [' + ev.oid + '] ' + ev.name + ' — كي فريم' + (ev.k.e === 'ease' ? ' ناعم' : (ev.k.e === 'hold' ? ' hold' : '')) + ' → موقع(' + v3(ev.k.pos) + ') دوران(' + v3(ev.k.rot) + ') حجم(' + v3(ev.k.scl) + ')');
        } else if (ev.kind === 'layerStart') {
          L.push('   🎞 [' + ev.oid + '] ' + ev.name + ' — بداية «' + ev.label + '»' + (ev.code ? ' [برمجة]' : ' [كيفريمات]') + ' · تنتهي عند ' + f2(ev.end) + ' ث');
        } else if (ev.kind === 'layerEnd') {
          L.push('   ⏹ [' + ev.oid + '] ' + ev.name + ' — نهاية «' + ev.label + '»');
        }
      }
    }
    L.push('');
    L.push('--- تفصيل كل كائن على حدة ---');
    for (const o of cur.objs) {
      const allTracks = [];
      // المسار الأساسي
      allTracks.push({ label: 'المسار الأساسي', track: (o.track || []).slice().sort((a, b) => a.t - b.t) });
      // طبقات tl إضافية
      if (o.tl && o.tl.length) {
        o.tl.forEach((layer, idx) => {
          allTracks.push({ label: 'طبقة مفاتيح ' + (layer.name || (idx + 1)), track: (layer.track || []).slice().sort((a, b) => a.t - b.t) });
        });
      }
      const lays = o.layers || [];
      L.push('');
      L.push('━━━━━━━━ [' + o.id + '] ' + o.name + (o.kind === 'camera' ? ' — الكاميرا' : '') + ' ━━━━━━━━');
      L.push('   الوضع الأساسي الحالي: موقع(' + v3(o.pos) + ') دوران(' + v3(o.rot) + ') حجم(' + v3(o.scl) + ')');
      if (o.basePose) L.push('   basePose محفوظ: موقع(' + v3(o.basePose.pos) + ') دوران(' + v3(o.basePose.rot) + ') حجم(' + v3(o.basePose.scl) + ')');
      L.push('   النمط: ' + (o.mode === 'private' ? 'خاص (زمن مستقل)' : 'عام (مع زمن المشهد)') + (o.armed === false ? ' · غير مسلّح للريكورد' : ''));

      let hasAny = false;
      for (const Ly of lays) {
        hasAny = true;
        const f = findAnim(Ly.fid), info = animInfo(f);
        const s = +(Ly.start || 0);
        const d = info ? info.dur : 0;
        const end = s + d;
        L.push('   🎞 طبقة حركة: «' + (f ? f.name : 'ملف محذوف') + '»');
        L.push('      من ' + f2(s) + ' ث → إلى ' + f2(end) + ' ث · المدة ' + f2(d) + ' ث'
          + (info ? (info.isCode ? ' · نوع: برمجة code' : ' · نوع: كيفريمات · ' + (info.keys ? info.keys.length : 0) + ' مفتاح') : ' · ⚠ غير صالح')
          + (Ly.loop ? ' · 🔁 تكرار' : '')
          + (Ly.part != null ? ' · جزء مستهدف: ' + Ly.part : ' · على الجسم كله'));
        if (info && !info.isCode && info.keys && info.keys.length) {
          L.push('      مفاتيح الملف الداخلية (نسبية من بداية الطبقة):');
          for (const ik of info.keys.slice(0, 40)) {
            const bits = ['t=' + f2(ik.t)];
            if (ik.dpos) bits.push('dpos[' + v3(ik.dpos) + ']');
            if (ik.drot) bits.push('drot[' + v3(ik.drot) + ']');
            if (ik.dscl) bits.push('dscl[' + v3(ik.dscl) + ']');
            if (ik.glow != null) bits.push('glow=' + f2(ik.glow));
            L.push('         · ' + bits.join(' · '));
          }
          if (info.keys.length > 40) L.push('         ... +' + (info.keys.length - 40) + ' مفتاح');
        }
      }

      for (const tr of allTracks) {
        if (!tr.track.length) continue;
        hasAny = true;
        const first = tr.track[0], last = tr.track[tr.track.length - 1];
        const nRed = tr.track.filter(k => keyMode(k) === 'man').length;
        const nKf = tr.track.length - nRed;
        L.push('   📌 ' + tr.label + ': ' + tr.track.length + ' نقطة (' + nRed + ' حمرا · ' + nKf + ' كي فريم) · المدى [' + f2(first.t) + ' → ' + f2(last.t) + '] ث');
        let prev = null;
        for (let i = 0; i < tr.track.length; i++) {
          const k = tr.track[i];
          const red = keyMode(k) === 'man';
          const ease = k.e === 'ease' ? 'ease' : (k.e === 'hold' ? 'hold' : (k.e || 'lin'));
          L.push('      ' + (red ? '🔴' : '🔷') + ' #' + (i + 1) + ' عند ' + f2(k.t) + ' ث — ' + (red ? 'نقطة حمرا (تيليبورت/تثبيت)' : 'كي فريم (انتقال ناعم)') + ' · easing=' + ease);
          L.push('         موقع (' + v3(k.pos) + ') · دوران (° ' + v3(k.rot) + ') · حجم (' + v3(k.scl) + ')');
          if (prev) {
            const dt = (+k.t) - (+prev.t);
            L.push('         Δ من السابق (Δt=' + f2(dt) + ' ث): موقع[' + delta3(prev.pos, k.pos) + '] دوران[' + delta3(prev.rot, k.rot) + '] حجم[' + delta3(prev.scl, k.scl) + ']');
            // وصف سريع للاتجاه
            const dx = (+k.pos[0] || 0) - (+prev.pos[0] || 0);
            const dy = (+k.pos[1] || 0) - (+prev.pos[1] || 0);
            const dz = (+k.pos[2] || 0) - (+prev.pos[2] || 0);
            const hints = [];
            if (Math.abs(dx) > 0.05) hints.push(dx > 0 ? 'يمين' : 'شمال');
            if (Math.abs(dy) > 0.05) hints.push(dy > 0 ? 'فوق' : 'تحت');
            if (Math.abs(dz) > 0.05) hints.push(dz > 0 ? 'للخلف(+Z)' : 'للأمام(-Z)');
            if (hints.length) L.push('         اتجاه تقريبي: ' + hints.join(' · '));
          }
          prev = k;
        }
        // فجوات داخل المدى
        for (let i = 0; i < tr.track.length - 1; i++) {
          const gap = tr.track[i + 1].t - tr.track[i].t;
          if (gap >= 3) L.push('      ⚠ فجوة ' + f2(gap) + ' ث بين ' + f2(tr.track[i].t) + ' و ' + f2(tr.track[i + 1].t) + ' — مساحة لإضافة تفاصيل');
        }
        if (first.t > 0.5) L.push('      ⚠ من 0 إلى ' + f2(first.t) + ' ث مفيش مفاتيح — بداية ممكن تتحرّك');
        if (last.t < cur.len - 0.5) L.push('      ⚠ من ' + f2(last.t) + ' إلى ' + f2(cur.len) + ' ث مفيش مفاتيح — نهاية مفتوحة');
      }

      if (!hasAny) L.push('   (بدون كيز ولا طبقات حركة — فاضي تماماً، تقدر تبني عليه من الصفر)');
    }
    L.push('');
    L.push('--- ملخص الانشغال بالثواني (أي كائن عليه حدث) ---');
    {
      const step = cur.len > 60 ? 2 : 1;
      for (let t = 0; t <= cur.len + 0.001; t += step) {
        const active = [];
        for (const o of cur.objs) {
          const bits = [];
          for (const k of TR(o) || []) {
            if (Math.abs(k.t - t) < step / 2 + 1e-6) bits.push(keyMode(k) === 'man' ? '🔴' : '🔷');
          }
          for (const Ly of o.layers || []) {
            const f = findAnim(Ly.fid), info = animInfo(f);
            const s = +(Ly.start || 0), d = info ? info.dur : 0;
            if (t >= s - 1e-6 && t <= s + d + 1e-6) bits.push('🎞' + (f ? f.name.slice(0, 12) : '?'));
          }
          if (bits.length) active.push(o.name + '(' + o.id + '):' + bits.join(''));
        }
        if (active.length) L.push('   t≈' + f2(t) + ' ث → ' + active.join(' · '));
      }
    }
    L.push('');
    L.push('=== تعليمات للتأليف فوق الموجود ===');
    L.push('- اقرأ الجدول فوق بالكامل قبل ما تكتب أي JSON.');
    L.push('- لو في نقطة حمرا عند ثانية معيّنة: متغيّرش قيمتها إلا لو السيناريو يطلب كده صراحة.');
    L.push('- لو في كي فريم: الحركة الجديدة تكمّل أو تتوازى (طبقة حركة منفصلة)، ومتمسكش نفس اللحظة بنفس القيم.');
    L.push('- الفجوات المكتوبة ⚠ هي أفضل أماكن لإضافة تصاعد أو تفاصيل.');
    L.push('- اذكر في اسم الملف الزمن المستهدف لو مرتبط بلحظة (مثال: «ذروة 12ث»).');
    if (defsUsed.size) {
      L.push('');
      L.push('=== أكواد الكائنات البرمجية (اقرأها قبل ما تكتب أي حركة) ===');
      for (const d of defsUsed.values()) {
        L.push('--- تعريف [' + d.id + '] ' + d.name + ' ---');
        L.push('```js');
        L.push(d.code || '');
        L.push('```');
      }
    }
    L.push('');
    L.push('=== ملفات الحركات الموجودة (لا تكررها) ===');
    if (!cur.anims.length) L.push('(لا يوجد)');
    for (const a of cur.anims) {
      const i = animInfo(a);
      L.push('- ' + a.name + ' — ' + (i ? (i.isCode ? 'برمجة' : f2(i.dur) + ' ث') : 'غير صالح') + ' — المجلد: ' + a.folder);
    }
    L.push('');
    L.push('=== المؤثرات البصرية (ملفات مؤثر JSON) ===');
L.push('المؤثر بيتحط على المشهد زي أي كائن (من قسم المؤثرات → وضع). الرد يكون JSON واحد:');
L.push('{');
L.push('  "name": "اسم المؤثر",');
L.push('  "shape": "glow",');
L.push('  "color": "#fde68a",');
L.push('  "size": 1,');
L.push('  "speed": 1,');
L.push('  "parts": []');
L.push('}');
L.push('قواعد صارمة:');
L.push('- JSON صحيح فقط (ممنوع // تعليقات جوه الملف).');
L.push('- shape: glow | box | sphere | cylinder | cone أو أي اسم. لو parts موجودة، بيتركّب من الأجزاء.');
L.push('- size من 0.2 لـ 8 · speed من 0.05 لـ 10.');
L.push('- لو عايز مؤثر برمجي (كود يتنفّذ عند الوضع): استخدم type:"code" + code + params اختيارية.');
L.push('- حركات الكيفريمات (keys / duration) مكانها تبويب الحركات، مش هنا.');
L.push('- لو هتحط مؤثر جاهز من القائمة استخدم اسمه الموجود، ومتكررش ملف جديد إلا لو محتاج شكل جديد.');
L.push('');
L.push('=== مكونات الكائن (أب + أبناء — local space) ===');
L.push('أي كائن أو مؤثر في المشهد يقدر يبقى أب وعليه مكونات أبناء:');
L.push('{ "type": "components", "target": "اسم الكائن بالظبط", "comps": [');
L.push('  { "name": "<اسم جزء حقيقي بالظبط>", "pos": [0, 0, 0], "rot": [0, 0, 0], "scl": [1, 1, 1] }');
L.push(']}');
L.push('- الكائن البرمجي: أجزاؤه الحقيقية موجودة أصلاً بنفس شكلها. الملف بيحرّك ويدوّر ويحجّم الجزء بالاسم بس، وممنوع تضيف أشكال أو مكعبات.');
L.push('- pos = إزاحة بالمتر · rot = دوران بالدرجات · scl = مضاعف الحجم (1 = نفس الحجم).');
L.push('- لو الكائن مش موجود في المشهد، بينزل تلقائي بأجزائه ومعاه التحريك.');
L.push('');
L.push('=== إنشاء أي كائن (مركّب من أجزاء) ===');
L.push('- ضيف "parts" (لحد 60 جزء) وكل جزء بيتركّب على الكائن، فتقدر تعمل أي كائن: ماكينة، شخصية، سفينة، زهرة، أو أي فكرة.');
L.push('- أشكال الأجزاء: box, sphere, cylinder, cone, torus, ring, plane, tetra, octa, icosa. أي اسم تاني = مكعب.');
L.push('- خصائص الجزء: geo (الشكل) · pos [x,y,z] (الموضع) · rot [x,y,z] (الدوران بالدرجات) · scl [x,y,z] أو رقم (الحجم) · color (#RRGGBB) · opacity (من 0 لـ 1) · spin [x,y,z] (دوران مستمر بالدرجة/ثانية) · pulse (من 0 لـ 1: نبض في الحجم).');
L.push('- مثال شعلة (JSON صالح):');
L.push('{ "name": "شعلة", "parts": [ { "geo": "cone", "pos": [0, 0.5, 0], "scl": [0.4, 1, 0.4], "color": "#ff7a18", "opacity": 0.9, "pulse": 0.15 }, { "geo": "sphere", "pos": [0, 0.2, 0], "scl": 0.35, "color": "#ffd166", "spin": [0, 120, 0] } ] }');
L.push('- مفيش قيود على التصميم أو الفكرة أو الاسم. القيود الوحيدة: شكل JSON الصحيح، وحد الـ 60 جزء.');
    if (!(cur.fxFiles || []).length) L.push('ملفات المؤثرات الموجودة: (لا يوجد)');
    else {
      L.push('ملفات المؤثرات الموجودة (لا تكررها):');
      for (const f of cur.fxFiles) {
        const sp = fxParse(f);
        L.push('- ' + f.name + ' — ' + (sp ? (sp.shape + ' · ' + sp.color + ' · حجم ' + f2(sp.size) + ' · سرعة ' + f2(sp.speed) + (sp.parts && sp.parts.length ? ' · ' + sp.parts.length + ' جزء' : '')) : 'JSON غير صالح'));
      }
    }
    L.push('');
    for (const x of buildParamsAutoLines()) L.push(x);
    L.push('');
    L.push('=== النوع 1: حركة بالكيفريمات (JSON) ===');
    L.push('{');
    L.push('  "name": "اسم الحركة",');
    L.push('  "duration": 2,              // المدة بالثواني');
    L.push('  "color": "#fff3b0",         // اختياري: لون التوهج — بيتطبق على الجزء اللي المستخدم يختاره من ⚙ (مش الجسم كله)');
    L.push('  "step": false,              // اختياري: true = الحركة تقفز بين المفاتيح بدل ما تنعم');
    L.push('  "keys": [');
    L.push('    { "t": 0, "glow": 0 },');
    L.push('    { "t": 1, "dpos": [0, 0.5, 0] },           // dpos: إزاحة الموقع عن الوضع الأساسي');
    L.push('    { "t": 2, "drot": [0, 90, 0] }              // drot: إزاحة الدوران بالدرجات');
    L.push('  ]');
    L.push('}');
    L.push('');
    L.push('=== النوع 2: حركة بالبرمجة (لأجزاء الكائن: مراوح، أرجل، أجنحة...) ===');
    L.push('{');
    L.push('  "type": "code",');
    L.push('  "name": "دوران المراوح",');
    L.push('  "duration": 4,');
    L.push(`  "code": "P.rot('#3', 'y', t * 720); P.rot('#4', 'y', t * 720); P.mov('#5', 0, Math.sin(t * 6) * 0.05, 0);"`);
    L.push('}');
    L.push('');
    L.push('=== البارامترات (⚙ إعدادات الحركة): تقدر تضيفها لأي نوع ملف ===');
    L.push('"params": [');
    L.push('  { "key": "speed", "label": "السرعة", "type": "number", "default": 90, "min": 0, "max": 720 },');
    L.push('  { "key": "color", "label": "اللون", "type": "color", "default": "#ffaa00" },');
    L.push('  { "key": "mode", "label": "النمط", "type": "choice", "options": ["هادي", "سريع"], "default": "هادي" },');
    L.push('  { "key": "title", "label": "النص", "type": "text", "default": "" },');
    L.push('  { "key": "on", "label": "تفعيل", "type": "bool", "default": true },');
    L.push('  { "key": "sound", "label": "صوت", "type": "file", "kind": "audio" },');
    L.push('  { "key": "img", "label": "صورة", "type": "file", "kind": "image" }');
    L.push(']');
    L.push('- النوع bool = زرارين تفعيل/تعطيل (true/false). النوع file = رفع صورة/صوت/فيديو (kind: image أو audio أو video أو any)، والقيمة في الكود بتبقى {name, mime, data} (data = data URL).');
    L.push('- الملفات بتتضاف تلقائياً لقسم «ملفاتي» في المشروع، وتقدر تختار منها بدل ما ترفع كل مرة.');
    L.push('- في الكود اقرأ القيم بـ P.params.speed (والمستخدم بيغيّرها من ⚙ من غير ما تعدّل الكود).');
    L.push('- البارامتر الافتراضي لازم يكون موجود (default) عشان الحركة تشتغل من أول مرة.');
    L.push('');
    L.push('=== ملفاتي (نفس مكتبة مشروع البناء — صور/صوت/فيديو) ===');
    if (!listMedia().length) L.push('ملفاتي الحالية: (لا يوجد — المستخدم يقدر يرفع من تبويب 📁 ملفاتي أو من البناء)');
    else {
      L.push('ملفاتي الحالية (استخدم الأسماء دي في السيناريو أو الباراميترز):');
      for (const m of listMedia()) {
        const kind = m.kind || mediaKindFrom(m.mime, m.name);
        const k = kind === 'image' ? 'صورة' : (kind === 'audio' ? 'صوت' : (kind === 'video' ? 'فيديو' : 'ملف'));
        L.push('- ' + m.name + ' (' + k + ')');
      }
    }
    L.push('');
    L.push('=== صورة/فيديو على الكائن نفسه في العالم 3D (مهم جداً) ===');
    L.push('لو المستخدم طلب فيديو أو صورة على كائن (تلفزيون في الظهر، شاشة، لوحة، جدار...): استخدم P.panel وليس HUD.');
    L.push('  P.panel("اسم_ملف_من_ملفاتي", { pos:[x,y,z], rot:[rx,ry,rz], size:[عرض,ارتفاع], billboard:false })');
    L.push('  أو P.panel(P.params.img, { pos:[0, 1.4, -0.35], size:[0.9, 0.55] }) لو البارامتر ملف.');
    L.push('- P.panel يحط مستوى (plane) عليه الفيديو/الصورة كجزء من الكائن في المشهد 3D.');
    L.push('- ممنوع تستخدم P.hud أو P.overlay أو P.hudVideo لعرض فيديو على جسم شخصية أو كائن — ده للواجهة فقط.');
    L.push('- مثال: شخصية وراها تلفزيون فيه فيديو:');
    L.push('    P.panel("فيديو_التلفزيون.mp4", { pos:[0, 1.35, -0.4], rot:[0, 180, 0], size:[0.8, 0.5] });');
    L.push('');
    L.push('=== HUD حر (واجهة فوق عدسة الكاميرا فقط — مش على الكائنات) ===');
    L.push('استخدم HUD فقط لو المستخدم طلب صراحة «على الشاشة» أو «فوق الكاميرا» أو «HUD» أو «واجهة».');
    L.push('  P.hud("اسم", { show, text, media, mode:"text"|"image"|"video", x, y, w, h, color })');
    L.push('  P.hudShow("اسم") / P.hudHide("اسم")');
    L.push('  P.hudText("اسم", "أي نص أو رموز أو 🔥 إيموجي")');
    L.push('  P.hudImage("اسم", "ملف من ملفاتي")');
    L.push('  P.hudVideo("اسم", "ملف من ملفاتي")');
    L.push('  P.overlay("ملف_من_ملفاتي") — اختصار: صورة/فيديو مليان عدسة الكاميرا');
    L.push('- مثال HUD (فقط عند الطلب على الكاميرا/الواجهة):');
    L.push('    if (t < 5) P.hudText("بانر", "🚗 العربية بتتحرك...");');
    L.push('    if (t >= 5 && t < 8) P.hudImage("بانر", "صورة_الانتصار.png");');
    L.push('    if (t >= 8) P.hudVideo("بانر", "فيديو_النهاية.mp4");');
    L.push('    // من حركة على الكاميرا:');
    L.push('    if (t < 3) P.overlay("مقدمة.mp4");');
    L.push('    if (t >= 3) P.hudHide("cam_overlay");');
    if ((cur.hud || []).length) {
      L.push('عناصر الـ HUD الموجودة (استخدم الأسماء بالظبط):');
      for (const h of cur.hud) {
        L.push('- [' + h.id + '] ' + h.name + ' — نوع: ' + h.type
          + (h.t0 != null || h.t1 != null ? ' · نافذة زمنية ' + (h.t0 != null ? h.t0 : '0') + '→' + (h.t1 != null ? h.t1 : '∞') : ''));
      }
    } else L.push('عناصر الـ HUD الحالية: (لا يوجد — المستخدم يضيف من قسم HUD أو من الطلب)');
    L.push('');
    L.push('=== مثال سيناريو معقد (حركة + صورة/فيديو على الكائن) ===');
    L.push('لو المستخدم قال: «خلي العربية تمشي لمدة 5 ثواني للأمام، وفي الثانية 6 تظهر صورة ورا العربية»:');
    L.push('ملف حركة برمجة على العربية duration 10:');
    L.push('   // تحريك قدام أول 5 ثواني');
    L.push('   if (t < 5) P.mov(null, 0, 0, -t * 2);');
    L.push('   // من الثانية 6: صورة على ظهر العربية (مش HUD)');
    L.push('   if (t >= 6) P.panel("صورة_الانتصار.png", { pos:[0, 1.2, -1.5], rot:[0,180,0], size:[1.2, 0.8] });');
    L.push('لو طلب «على الشاشة» أو «فوق الكاميرا» فقط استخدم HUD.');
    L.push('');
    L.push('=== قواعد ===');
    L.push('- t بالثواني، يبدأ من 0، ومرتب تصاعدياً في النوع 1.');
    L.push('- الحركة بتتطبق على الكائن اللي هيتسحب عليه الملف في التايم لاين، فما تحددش ID للكائن.');
    L.push('- النوع 2: الكود جسم دالة بيتنفذ كل فريم. t = ثواني من بداية الحركة. الدوال المتاحة:');
    L.push('  P.rot(key, "x"|"y"|"z", درجات) — يدوّر الجزء من وضعه الأصلي.');
    L.push('  P.mov(key, dx, dy, dz) — يحرك الجزء من وضعه الأصلي.');
    L.push('  P.node(key) — يرجّع الجزء نفسه لو محتاج تتحكم فيه مباشرة.');
    L.push('  P.scale(key, x, y?, z?) — يغيّر الحجم (1 = الحجم الأصلي).');
    L.push('  P.show(key, true|false) — يخفي أو يظهر الجزء.');
    L.push('  P.glow(key, "#hex", شدة) — توهج على الجزء (شدة 0 لـ 2).');
    L.push('  P.color(key, "#hex") — يغيّر لون الجزء.');
L.push('  P.spawn(النوع, {color, size, pos:[x,y,z], rot:[x,y,z], aim:[x,y,z], parent: key, glow}) — يولّد جسم جديد كل فريم، وبيرجعلك الكائن عشان تتحكم فيه.');
L.push('     النوع: box | sphere | cylinder | cone | torus | ring | plane | tetra | octa | icosa');
L.push('     size: رقم (حجم منتظم) أو مصفوفة [عرض, طول, سمك] — للأشياء الطويلة زي الشفرة والعمود والذراع لازم المصفوفة، الرقم بيطلّع مكعب.');
L.push('     aim: اتجاه المحور الطويل (الطول) للجسم. مثال: aim:[0,0,1] يخليه يبص لقدام. rot: دوران بالدرجات [x,y,z] (لو مفيش aim).');
L.push('     الموضع والدوران والحجم بتتحسب كل فريم من الزمن t، فتقدر تعمل حركة أي شكل (مثلاً شفرة مماسة لدايرة بتلف).');
L.push('     الأشكال المركّبة (سيف = شفرة + حاجز + مقبض): ابعت أكتر من P.spawn، كل واحد بموضعه واتجاهه.');
L.push('     مثال شفرة: P.spawn("box", {color:"#bae6fd", size:[0.05, 1.2, 0.02], pos:[x,y,z], aim:[dx,dy,dz], glow:0.6})');
    L.push('  P.light({color, intensity, distance, pos:[x,y,z], parent: key}) — يولّد نور.');
    L.push('  P.hud / P.hudShow / P.hudHide / P.hudText — تحكم في HUD في أي ثانية (شوف القسم فوق).');
    L.push('  P.set(dx,dy,dz) — إزاحة نسبية عن وضع الكيز (مش عالم مطلق!). مثال: P.set(Math.sin(t)*2, 0.5, 0);');
    L.push('  P.pos(x,y,z) — موضع عالم مطلق (للكاميرا): P.pos(2.6, 2.5, 53 + Math.sin(t));');
    L.push('  P.setRot(rx,ry,rz) — دوران الجذر بالدرجات عن وضع الكيز.');
    L.push('  P.root(dx,dy,dz) / P.rootRot(ax,deg) / P.rootScale(x,y,z) — تراكم إضافي على الجذر داخل نفس الفريم.');
    L.push('  key = المعرّف #رقم (من القايمة فوق) أو الاسم.');
L.push('- للأجزاء الموجودة استخدم أسماءها بالظبط في P.rot / P.mov / P.glow... ومسموح تضيف أجسام جديدة بـ P.spawn أو بملف مؤثر فيه parts.');
    L.push('- للتوهج والنور والأجسام الجديدة والـ HUD اكتب الكود اللي يعملها مباشرة، مش محتاج تطلب أي حاجة من المستخدم.');
    L.push('- الكائن اللي مالوش أجزاء في القايمة: استخدم النوع 1.');
    L.push('- الإزاحات بتتجمع فوق الوضع الأساسي، ومش بتغيّر الوضع الأساسي.');
    L.push('- مهم: كود P.set / P.root فوق الكيز والنقط الحمرا — المستخدم يقدر يعدّل النقط الحمرا والكي فريم يدوي بعد كده عادي.');
    L.push('');
    L.push('=== لو طلب المستخدم نطاق زمني (مثال: من الثانية 16 إلى 50) ===');
    L.push('- duration ≈ طول النطاق (هنا 34 ث) أو قسّم لمراحل قصيرة مترابطة.');
    L.push('- اقرأ الجدول الزمني فوق للنطاق ده بالتفصيل: مين فاضي، مين عليه كي، فين الفجوات ⚠.');
    L.push('- تخيّل كامل: كاميرا، شخصية، مؤثرات، HUD، إضاءة، مكعبات/spawn — كل حاجة تناسب اللحظة.');
    L.push('- ابدأ الحركة عند start في التايم لاين = أول ثانية النطاق (16)، مش من صفر المشهد إلا لو طلب.');
    L.push('- لو النطاق طويل: افتتاح → تصاعد → ذروة → تهدئة جوه نفس النطاق.');
    L.push('- اربط الأسماء بالزمن: «ذروة 30ث» / «تهدئة 45–50».');
    L.push('');
    L.push('=== قواعد صارمة لشكل الرد (لو خالفتها الملف يتلف) ===');
    L.push('1) كل حركة = ملف JSON واحد مستقل. ممنوع ترجع مصفوفة [ {...}, {...} ] فيها أكتر من حركة.');
    L.push('2) ممنوع تجمع كاميرا + شخصية + توهج في رد واحد. كل كائن أو كل مرحلة = JSON منفصل لوحده.');
    L.push('3) الشكل الصحيح: كائن واحد فقط { "name": "...", "duration": ..., "keys": [...] } أو { "type":"code", "name":"...", "code":"..." }.');
    L.push('4) الشكل الممنوع (بيبوّظ الاستيراد):');
    L.push('   [ { "name":"حركة1", ... }, { "name":"حركة2", ... } ]');
    L.push('5) لو محتاج 5 حركات: اكتب 5 كتل JSON منفصلة، كل واحدة في بلوك كود لوحده، مش مصفوفة واحدة.');
    L.push('6) متخلطش keys و code في نفس الملف إلا لو type:"code" والكود بس (من غير keys).');
    L.push('7) الاسم يكون واضح ومربوط بكائن واحد (مثال: «كاميرا — افتتاح» مش «كاميرا وشخصية وتوهج»).');
    L.push('- اكتب ملف واحد لكل حركة، وخلي الاسم واضح.');
    return L.join('\n');
  }
  function downloadText(text, fname, opt) {
    try {
      opt = opt || {};
      const isJson = /\.json$/i.test(String(fname || ''));
      // v2.89.8: في إلكترون نفتح نافذة الحفظ (مش تحميل تلقائي لـ Downloads)
      const desk = window.hawaDesktop || (window.parent && window.parent !== window && window.parent.hawaDesktop) || null;
      if (desk && typeof desk.saveTextFile === 'function') {
        Promise.resolve(desk.saveTextFile(String(fname || 'hawa-file.txt'), String(text == null ? '' : text))).then(r => {
          if (r && r.ok && !opt.silent) tip('⬇ اتحفظ: ' + String(r.path || fname).split(/[\\/]/).pop());
        }).catch(() => {});
        return;
      }
      const blob = new Blob([text], { type: (isJson ? 'application/json' : 'text/plain') + ';charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      if (!opt.silent) tip(isJson ? ('⬇ اتحمّل ' + fname) : '⬇ اتحمّل الملف التلقائي');
    } catch (_) { tip('⚠ التحميل مش متاح'); }
  }

  /* ---------- القوائم (الدوك) ---------- */
  function projCard(p) {
    const objs = p.objs.length - 1;
    return `<div class="hv-proj"><div style="flex:1;min-width:0"><b>🎬 ${esc(p.name)}</b><br><small>${objs} كائن · ${p.len} ث</small></div>`
      + `<button type="button" class="hv-btn pri" data-a="open" data-id="${esc(p.id)}">فتح</button>`
      + `<button type="button" class="hv-btn danger" data-a="delProj" data-id="${esc(p.id)}" title="حذف المشروع">🗑</button></div>`;
  }
  // اسم ملف التلقائي: اسم المشروع + الرقم (بدون الحروف الممنوعة في أسماء الملفات)
  function autoFileName(name, n) {
    return String(name || 'مشروع').replace(/[\\/:*?"<>|]+/g, '_').trim() + ' ' + n;
  }
  function nextName() {
    let n = projects.length + 1;
    const used = new Set(projects.map(p => p.name));
    while (used.has('كات سيم ' + n)) n++;
    return 'كات سيم ' + n;
  }
  function renderDock() {
    const box = $('#videoP');
    if (!box) return;
    if (!cur) {
      box.innerHTML = `<div class="hv-head"><span class="hv-title">🎬 Hawa Video</span></div>`
        + `<div class="hv-card-list">`
        + `<button type="button" class="hv-btn big pri" data-a="showNew">＋ إنشاء مشروع</button>`
        + `<div id="hvNewBox" hidden class="hv-bar" style="margin-top:6px;gap:6px;display:flex;flex-wrap:wrap;align-items:center">`
        + `<input id="hvNewName" class="hv-input" value="${esc(nextName())}" maxlength="40" style="flex:1;min-width:120px" placeholder="اسم المشروع">`
        + `<button type="button" class="hv-btn pri" data-a="createOk">إنشاء</button></div>`
        + `<div class="hv-muted" style="margin-top:6px;font-size:12px">عند الإنشاء: نسخة معزولة من عالم البناء الحالي. أي تغيير بعد كده في البناء مش هيأثر على المشروع.</div>`
        + `<div class="hv-cat" style="margin-top:10px">مشاريعك (${projects.length})</div>`
        + `<div class="hv-card-list">`
        + (projects.length ? projects.map(projCard).join('') : '<div class="hv-muted">لا توجد مشاريع — اضغط إنشاء مشروع</div>')
        + `</div></div>`;
      return;
    }
    const tabs = [['sobj', '🎮 كائنات برمجية'], ['ready', '🧩 كائنات جاهزة'], ['fx', '✨ إضافة الكائنات والمؤثرات'], ['anim', '🎞 الحركات'], ['media', '📁 ملفاتي'], ['coords', '📍 الإحداثيات'], ['world', '🌍 الجو والأماكن']];
    box.innerHTML = `<div class="hv-head"><button type="button" class="hv-btn ghost" data-a="back">⟵ المشاريع</button>`
      + `<span class="hv-title" title="${esc(cur.name)}" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(cur.name)}</span></div>`
      + `<div class="hv-subtabs">${tabs.map(([k, l]) => `<button type="button" class="hv-btn${st.pane === k ? ' on' : ''}" data-a="pane" data-p="${k}">${l}</button>`).join('')}</div>`
      + `<div id="hvPane"></div>`;
    renderPane();
  }

  /* ---------- نافذة تحرير كود عامة (إضافة / تعديل ملف) ---------- */
  function openCodeModal(opts) {
    // opts: { title, value, mode: 'anim'|'fx'|'raw', fid?, onSave(text), acceptUpload? }
    let w = $('#hvCodeModal');
    if (!w) {
      w = document.createElement('div');
      w.id = 'hvCodeModal';
      w.className = 'hv-code-modal';
      w.hidden = true;
      document.body.appendChild(w);
      w.addEventListener('click', e => {
        if (e.target === w) { w.hidden = true; }
        const t = e.target.closest('[data-cm]');
        if (!t) return;
        const a = t.dataset.cm;
        if (a === 'close') { w.hidden = true; return; }
        if (a === 'save') {
          const ta = $('#hvCodeModalTa');
          const fn = w._onSave;
          if (fn) {
            const ok = fn(ta ? ta.value : '');
            if (ok !== false) w.hidden = true;
          }
          return;
        }
        if (a === 'upload') {
          const inp = $('#hvCodeModalFile');
          if (inp) inp.click();
          return;
        }
      });
      w.addEventListener('change', e => {
        if (e.target && e.target.id === 'hvCodeModalFile') {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          const rd = new FileReader();
          rd.onload = () => {
            const ta = $('#hvCodeModalTa');
            if (ta) ta.value = String(rd.result || '');
            tip('📂 اتحمّل الملف في المحرر — اضغط حفظ للتأكيد');
          };
          rd.readAsText(f);
        }
      });
    }
    w._onSave = opts.onSave || null;
    w.hidden = false;
    w.innerHTML = '<div class="hv-code-card">'
      + '<div class="hv-code-head"><span>' + esc(opts.title || 'تحرير') + '</span>'
      + '<button type="button" class="hv-btn" data-cm="close">✕</button></div>'
      + '<textarea id="hvCodeModalTa" spellcheck="false" placeholder="اكتب أو الصق الكود هنا...">' + esc(opts.value || '') + '</textarea>'
      + '<div class="hv-code-actions">'
      + '<button type="button" class="pri" data-cm="save">💾 حفظ</button>'
      + '<button type="button" class="hv-btn" data-cm="upload">📂 رفع ملف</button>'
      + '<input type="file" id="hvCodeModalFile" accept=".json,.txt,.js,text/*" hidden>'
      + '<button type="button" class="hv-btn" data-cm="close">إلغاء</button>'
      + '</div></div>';
    const ta = $('#hvCodeModalTa');
    if (ta) { try { ta.focus(); ta.setSelectionRange(0, 0); } catch (_) {} }
    const card = w.querySelector('.hv-code-card');
    if (card) {
      card.classList.add('hv-pw-win');
      // استخدم نفس سحب الهيدر
      if (!card._dragBound) {
        card._dragBound = 1;
        let drag = null;
        card.addEventListener('pointerdown', e => {
          const head = e.target.closest('.hv-code-head');
          if (!head) return;
          if (e.target.closest('button, input, select, textarea')) return;
          const r = card.getBoundingClientRect();
          drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
          card.style.position = 'fixed';
          card.style.left = r.left + 'px';
          card.style.top = r.top + 'px';
          card.style.margin = '0';
          try { head.setPointerCapture(e.pointerId); } catch (_) {}
        });
        card.addEventListener('pointermove', e => {
          if (!drag) return;
          const nx = Math.max(4, Math.min(window.innerWidth - 40, e.clientX - drag.dx));
          const ny = Math.max(4, Math.min(window.innerHeight - 40, e.clientY - drag.dy));
          card.style.left = nx + 'px';
          card.style.top = ny + 'px';
        });
        card.addEventListener('pointerup', () => { drag = null; });
        card.addEventListener('pointercancel', () => { drag = null; });
      }
    }
  }

  function renderPane(light) {
    if (!cur) return;
    const pane = $('#hvPane');
    if (!pane) return;
    if (light && st.pane !== 'coords') return;
    if (light && pane.contains(document.activeElement)) return;   // ما نقطعش الكتابة في خانة
    const q = st.paneQ;
    if (st.pane === 'sobj') {
      const list = sobjList().filter(d => !q || String(d.name || '').indexOf(q) >= 0);
      pane.innerHTML = `<div class="sub"><span>كائنات برمجية</span><span class="mut">${list.length} كائن</span></div>`
        + `<div class="row hv-pbar"><button type="button" class="pri" data-a="newSobj">＋ كائن برمجي جديد</button><button type="button" data-a="refreshSobj" title="تحديث القائمة">↻ تحديث</button></div>`
        + `<div class="hv-search"><input class="hv-input" data-q placeholder="ابحث في الكائنات البرمجية" value="${esc(q)}"></div>`

        + (list.length
          ? `<div class="hv-pgrid">${list.map(d => {
              const on = st.armed && st.armed.kind === 'sobj' && st.armed.key === String(d.id);
              return `<div class="pcard hv-pcard sobj-card${on ? ' hv-picked' : ''}" data-a="arm" data-kind="sobj" data-key="${esc(d.id)}" title="${esc(d.name)}">`
                + `<span class="hv-pico">🎮</span><div class="pc-name" data-fit>${esc(d.name)}</div>`
                + `<div class="pc-btns hv-pbtns" data-stop="1">`
                + `<button type="button" class="hv-pgear" data-a="pView" data-vk="sobj" data-vid="${esc(d.id)}" title="بارامترات الكائن البرمجي (للعرض فقط)">⚙</button>`
                + `<button type="button" data-a="editSobj" data-sid="${esc(d.id)}" title="تعديل كود الكائن البرمجي">✎</button>`
                + `<button type="button" class="hv-btn pri" data-a="compAct" data-sid="${esc(d.id)}" title="تفعيل المكونات: لصق / كتابة / رفع ملف">⬆ تفعيل</button>`
                + `<button type="button" class="red" data-a="delSobj" data-sid="${esc(d.id)}" title="حذف من مشروع Hawa Video فقط">🗑</button>`
                + `</div>`
                + `<div class="pc-meta"><em>${on ? '✓ جاهز — اضغط على الأرض' : 'اضغط للتحديد · ✎ للكود · تفعيل للمكونات'}</em></div></div>`;
            }).join('')}</div>`
          : '<div class="hv-empty-note">لا يوجد</div>');
    } else if (st.pane === 'ready') {
      let h = `<div class="hv-bar" style="margin-bottom:6px"><input class="hv-input" data-q placeholder="ابحث في الكائنات الجاهزة" value="${esc(q)}"></div>`;
      if (!q || 'اللاعب'.indexOf(q) >= 0) {
        const on = st.armed && st.armed.kind === 'ready' && st.armed.key === 'player';
        h += `<div class="hv-cat">⭐ الشخصية الأساسية</div><div class="hv-grid"><button type="button" class="hv-card${on ? ' on' : ''}" data-a="arm" data-kind="ready" data-key="player"><span>🧑</span><b>اللاعب (الشخصية الحقيقية)</b></button></div>`;
      }
      const cats = (typeof VB.CATS !== 'undefined') ? VB.CATS : [];
      for (const [title, keys] of cats) {
        const items = keys.filter(k => !q || String(VB.itemMeta(k).n).indexOf(q) >= 0);
        if (!items.length) continue;
        h += `<div class="hv-cat">${esc(title)}</div><div class="hv-grid">`;
        h += items.map(k => {
          const on = st.armed && st.armed.kind === 'ready' && st.armed.key === String(k);
          return `<button type="button" class="hv-card${on ? ' on' : ''}" data-a="arm" data-kind="ready" data-key="${esc(k)}"><span>${esc(VB.itemMeta(k).i)}</span><b>${esc(VB.itemMeta(k).n)}</b></button>`;
        }).join('');
        h += '</div>';
      }
      pane.innerHTML = h;
    } else if (st.pane === 'fx') {
      pane.innerHTML = fxPaneHtml();
    } else if (st.pane === 'media') {
      pane.innerHTML = mediaPaneHtml();
    } else if (st.pane === 'hud') {
      pane.innerHTML = hudPaneHtml();
    } else if (st.pane === 'world') {
      renderWorldPane(pane);
    } else if (st.pane === 'anim') {
      pane.innerHTML = animPaneHtml();
    } else if (st.pane === 'coords') {
      const sel = selObjs();
      const one = sel.length ? sel[0] : null;
      let fields = '';
      if (one) {
        const row = (lbl, arr, f) => `<div class="hv-field"><span>${lbl}</span>`
          + [0, 1, 2].map(i => `<input class="hv-input num" type="number" step=".1" data-f="${f}" data-i="${i}" value="${f2(arr[i])}">`).join('') + '</div>';
        fields = `<div class="hv-sel-note">${esc(one.name)}</div>`
          + row('الموقع', one.pos, 'pos') + row('الدوران', one.rot, 'rot') + (one.kind === 'camera' ? '' : row('الحجم', one.scl, 'scl'));
      } else fields = '<div class="hv-muted">لا يوجد تحديد</div>';
      const list = cur.objs.map(o => `<div class="hv-row-item${st.sel.includes(o.id) ? ' on' : ''}" data-a="selCoord" data-id="${esc(o.id)}"><b>${esc(o.name)}</b><small>${r3(o.pos).join(' ')}</small></div>`).join('');
      pane.innerHTML = `<div class="hv-bar" style="margin-bottom:8px">`
        + `<select class="hv-input" data-fmt style="flex:0 0 110px;min-width:0"><option value="text"${st.copyFmt === 'text' ? ' selected' : ''}>نص منظم</option><option value="json"${st.copyFmt === 'json' ? ' selected' : ''}>JSON</option><option value="js"${st.copyFmt === 'js' ? ' selected' : ''}>كود JS</option></select>`
        + `<button type="button" class="hv-btn pri" data-a="copyAll">📋 نسخ محسن (الكل)</button>`
        + `<button type="button" class="hv-btn" data-a="copySel">📋 المحدد</button></div>`
        + fields
        + `<div class="hv-cat" style="margin-top:10px">كل الكائنات</div><div class="hv-card-list">${list}</div>`;
    }
    $$('#videoP .hv-subtabs [data-a="pane"]').forEach(b => b.classList.toggle('on', b.dataset.p === st.pane));
  }

  /* ---------- قسم الحركات ---------- */
  function animCardHtml(a) {
    const info = animInfo(a);
    const editing = st.animEdit === a.id;
    const used = cur.objs.filter(o => o.layers && o.layers.some(L => L.fid === a.id)).length;
    const meta = info ? f2(info.dur) + ' ث · ' + (info.isCode ? 'برمجة' : info.keys.length + ' كي') : '⚠ JSON غير صالح';
    return `<div class="pcard hv-pcard hv-acard${editing ? ' hv-edit' : ''}" data-fid="${esc(a.id)}">`
      + `<span class="hv-pico">🎞</span>`
      + `<div class="pc-name" data-a="animEdit" data-fid="${esc(a.id)}" title="اضغط عشان تعدل — اسحبه على صف طبقة زمنية عشان تتضاف فيها" data-fit>${esc(a.name)}</div>`
      + `<div class="pc-meta"><em>${meta}${used ? ' · في ' + used + ' كائن' : ''}</em></div>`
      + `<div class="pc-btns hv-pbtns">`
      + `<button type="button" class="hv-pgear" data-a="pView" data-vk="anim" data-vid="${esc(a.id)}" title="بارامترات الحركة (للعرض فقط)">⚙</button>`
      + `<button type="button" data-a="animEdit" data-fid="${esc(a.id)}" title="تعديل الملف">✎</button>`
      + `<button type="button" class="red" data-a="animDel" data-fid="${esc(a.id)}" title="حذف">🗑</button></div>`
      + (editing ? `<div class="hv-anim-edit"><textarea class="hv-input hv-code" data-animtext rows="9" spellcheck="false">${esc(a.text)}</textarea>`
        + `<div class="row"><button type="button" class="pri" data-a="animSave" data-fid="${esc(a.id)}">💾 حفظ</button><button type="button" data-a="animCancel">إلغاء</button></div></div>` : '')
      + `</div>`;
  }
  // قسم المؤثرات البصرية: جاهزة + ملفات مؤثرات (JSON) بتتحط زي الكائنات (وضع)
  function fxCardBtn(k, icon, name, on) {
    return `<button type="button" class="hv-card${on ? ' on' : ''}" data-a="arm" data-kind="fx" data-key="${esc(k)}"><span>${icon}</span><b>${esc(name)}</b></button>`;
  }
  function fxFileCardHtml(f) {
    const sp = fxParse(f);
    const editing = st.fxEdit === f.id;
    const key = 'file:' + f.id;
    const on = st.armed && st.armed.kind === 'fx' && st.armed.key === key;
    const used = cur.objs.filter(o => o.key === key).length;
    // الشكل ممكن يكون حر من الـ AI (مش موجود في FX) — لازم نحميه عشان البطاقة ماتقعش
    const shapeName = sp ? (FX[sp.shape] ? FX[sp.shape].n : sp.shape) : '';
    let jj = null; try { jj = JSON.parse(f.text); } catch (_) {}
    const isMove = fxIsMovement(jj), codeMv = fxIsCodeMove(jj);
    const head = sp && sp.parts.length ? sp.parts.length + ' جزء' : shapeName;
    const meta = isMove ? '⚠ حركات الكيفريمات مكانها تبويب 🎞 الحركات'
      : codeMv ? '🎞 حركة برمجية · بتشتغل لما توضع'
      : (sp ? (head + ' · حجم ' + f2(sp.size) + ' · سرعة ' + f2(sp.speed)) : '⚠ JSON غير صالح');
    return `<div class="pcard hv-pcard hv-fxcard${on ? ' hv-picked' : ''}">`
      + `<span class="hv-pico">✨</span>`
      + `<div class="pc-name" data-a="arm" data-kind="fx" data-key="${esc(key)}" title="اضغط عليه ثم على الأرض" data-fit>${esc(f.name)}</div>`
      + `<div class="pc-meta"><em>${esc(meta)}${used ? ' · في ' + used + ' مكان' : ''}</em></div>`
      + `<div class="pc-btns hv-pbtns">`
      + `<button type="button" class="pri" data-a="arm" data-kind="fx" data-key="${esc(key)}" title="${on ? 'جاهز — اضغط على الأرض' : 'وضع في المشهد'}">${on ? '✓ جاهز' : '＋ وضع'}</button>`
      + `<button type="button" class="hv-pgear" data-a="pView" data-vk="fx" data-vid="${esc(f.id)}" title="بارامترات المؤثر (للعرض فقط)">⚙</button>`
      + `<button type="button" data-a="fxEdit" data-fid="${esc(f.id)}" title="تعديل الملف">✎</button><button type="button" class="red" data-a="fxDel" data-fid="${esc(f.id)}" title="حذف الملف">🗑</button></div>`
      + (editing ? `<div class="hv-anim-edit"><textarea class="hv-input hv-code" data-fxtext rows="9" spellcheck="false">${esc(f.text)}</textarea>`
        + `<div class="row"><button type="button" class="pri" data-a="fxSave" data-fid="${esc(f.id)}">💾 حفظ</button><button type="button" data-a="fxCancel">إلغاء</button></div></div>` : '')
      + `</div>`;
  }
  function fxPaneHtml() {
    const files = cur.fxFiles || [];
    let h = `<div class="sub"><span>إضافة الكائنات والمؤثرات</span><span class="mut">${Object.keys(FX).length} جاهز · ${files.length} ملف</span></div>`
      + `<div class="row hv-pbar"><button type="button" class="pri" data-a="autoDl" title="حمّل ملف التوجيهات لHawa Video وابعته للذكاء الاصطناعي">🤖 تلقائي</button></div>`
      + `<div class="row hv-pbar"><input class="hv-input" data-newfx placeholder="اسم المؤثر الجديد" maxlength="40"><button type="button" class="pri" data-a="addFx">＋ مؤثر جديد</button></div>`;
    h += `<div class="hv-cat">✨ جاهزة</div><div class="hv-grid">`
      + Object.keys(FX).map(k => fxCardBtn(k, FX[k].i, FX[k].n, st.armed && st.armed.kind === 'fx' && st.armed.key === k)).join('') + '</div>';
    h += `<div class="hv-cat">📄 ملفات مؤثرات</div>`;
    h += files.length ? `<div class="hv-pgrid">${files.map(fxFileCardHtml).join('')}</div>`
      : '<div class="hv-empty-note">لا يوجد</div>';

    return h;
  }
  /* ---------- ملفاتي: نفس مكتبة مشروع البناء (S.media) — شيء واحد ---------- */
  function buildState() {
    try {
      if (window.HawaEngineBridge && window.HawaEngineBridge.S) return window.HawaEngineBridge.S;
    } catch (_) {}
    return null;
  }
    function peekMediaText(data, maxLen) {
    maxLen = maxLen || 12000;
    if (data == null) return '';
    let s = String(data);
    if (s.indexOf('data:') === 0) {
      const comma = s.indexOf(',');
      if (comma < 0) return '';
      const meta = s.slice(0, comma);
      let body = s.slice(comma + 1);
      try {
        if (/;base64/i.test(meta)) {
          body = (typeof atob === 'function') ? atob(body) : body;
          try { body = decodeURIComponent(escape(body)); } catch (_) {}
        } else {
          try { body = decodeURIComponent(body); } catch (_) {}
        }
      } catch (_) { return ''; }
      s = body;
    }
    return s.slice(0, maxLen);
  }
  function looksLikeHawaScene(data, name) {
    const n = String(name || '').toLowerCase();
    if (/\.hawa-scene(\.json)?$/i.test(n) || /\.hvscene(\.json)?$/i.test(n)) return true;
    if (/scene/i.test(n) && /\.json$/i.test(n)) return true;
    const t = peekMediaText(data, 16000);
    if (!t) return false;
    if (/["']hawaParamScene["']\s*:/.test(t) || /\bhawaParamScene\b\s*:/.test(t)) return true;
    if (/["']hawaScene["']\s*:\s*true/.test(t)) return true;
    if (/["']fileType["']\s*:\s*["']hawa-scene["']/.test(t)) return true;
    if (/["']mediaKind["']\s*:\s*["']scene["']/.test(t) || /["']kind["']\s*:\s*["']scene["']/.test(t)) return true;
    if (/["']source["']\s*:\s*["']hawa-video["']/.test(t)) return true;
    if (/["']worldInject["']\s*:/.test(t) && /["']playerCamera["']\s*:/.test(t)) return true;
    if (/["']injectWorld["']\s*:\s*true/.test(t) && /["']objs["']\s*:/.test(t)) return true;
    return false;
  }
  function mediaKindFrom(mime, name, data) {
    const m = String(mime || '').toLowerCase();
    const n = String(name || '').toLowerCase();
    if (m.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(n)) return 'image';
    if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(n)) return 'audio';
    if (m.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/i.test(n)) return 'video';
    if (m === 'application/pdf' || m.includes('pdf') || /\.pdf$/i.test(n)) return 'pdf';
    if (looksLikeHawaScene(data, name)) return 'scene';
    if (/\.hawa-scene(\.json)?$/i.test(n) || /\.hvscene(\.json)?$/i.test(n)) return 'scene';
    if (/\.hawa-anim(\.json)?$/i.test(n) || (/\.json$/i.test(n) && /(^|[_\-\s.])anim(ation)?([_\-\s.]|$)/i.test(n))) return 'anim';
    if (/\.json$/i.test(n) || m === 'application/json' || m.includes('json')) return 'json';
    if (/\.(txt|js|hawa|comp)$/i.test(n) || m.startsWith('text/')) return 'file';
    return 'file';
  }
  // قائمة موحدة من مشروع البناء (+ أي بقايا قديمة في مشروع الفيديو)
  function listMedia() {
    const out = [], seen = new Set();
    const S = buildState();
    if (S && S.media) {
      const order = Array.isArray(S.mediaOrder) && S.mediaOrder.length ? S.mediaOrder : Object.keys(S.media);
      for (const id of order) {
        const m = S.media[id];
        if (!m) continue;
        seen.add(String(id));
        out.push({
          id: String(id), name: m.name || id, mime: m.mime || '',
          kind: m.kind || mediaKindFrom(m.mime, m.name), data: m.data || '', folder: m.folder || null
        });
      }
    }
    // توافق خلفي: ملفات اتحفظت جوه مشروع الفيديو فقط
    if (cur && Array.isArray(cur.mediaFiles)) {
      for (const m of cur.mediaFiles) {
        if (!m || seen.has(String(m.id))) continue;
        out.push(m);
      }
    }
    return out;
  }
  // فتح نافذة ملفاتي بتاعة البناء نفسها (MyFilesUI) — بدون واجهة بديلة
  function openBuildMyFiles() {
    try {
      if (typeof window.openMyFilesManager === 'function') {
        window.openMyFilesManager();
        return true;
      }
    } catch (_) {}
    try {
      if (window.MyFilesUI && typeof window.MyFilesUI.open === 'function') {
        window.MyFilesUI.open({ mode: 'manage' });
        return true;
      }
    } catch (_) {}
    // محاولة أخيرة: زر البناء الأصلي
    try {
      const btn = document.querySelector('[data-proxy="bMyFiles"],#bMyFiles,[data-a="myFiles"],button[title*="ملفاتي"]');
      if (btn) { btn.click(); return true; }
    } catch (_) {}
    tip('⚠ نافذة ملفاتي غير متاحة حالياً');
    return false;
  }
  function mediaPaneHtml() {
    // التبويب نفسه بيفتح نافذة البناء؛ الصفحة دي احتياطي فقط لو اتفتحت
    openBuildMyFiles();
    return `<div class="sub"><span>ملفاتي</span><span class="mut">مشروع البناء</span></div>`
      + `<div class="hv-empty-note" style="padding:16px">`
      + `<button type="button" class="hv-btn pri" data-a="openBuildMedia">🗂 فتح ملفاتي</button>`
      + `</div>`;
  }
  function addMediaFile(name, mime, data) {
    const S = buildState();
    const entry = {
      name: String(name || 'ملف'),
      mime: String(mime || 'application/octet-stream'),
      kind: mediaKindFrom(mime, name, data),
      data: data,
      folder: null
    };
    if (S) {
      if (!S.media) S.media = {};
      if (!Array.isArray(S.mediaOrder)) S.mediaOrder = [];
      if (S.mid == null) S.mid = 1;
      const id = 'm' + (S.mid++);
      S.media[id] = entry;
      if (S.mediaOrder.indexOf(id) < 0) S.mediaOrder.push(id);
      try { S.dirty = 1; S.needSave = 1; } catch (_) {}
      try { if (typeof window.HawaEngineBridge !== 'undefined' && window.HawaEngineBridge.chg) window.HawaEngineBridge.chg(); } catch (_) {}
      if (cur) touch();
      return Object.assign({ id: id }, entry);
    }
    // fallback لو مفيش جسر بناء
    if (!cur) return null;
    cur.mediaFiles = cur.mediaFiles || [];
    const f = Object.assign({ id: 'm' + uid() }, entry);
    cur.mediaFiles.push(f);
    touch();
    return f;
  }
  function removeMediaFile(id) {
    id = String(id || '');
    let done = false;
    const S = buildState();
    if (S && S.media && S.media[id]) {
      delete S.media[id];
      if (Array.isArray(S.mediaOrder)) S.mediaOrder = S.mediaOrder.filter(x => x !== id);
      try { S.dirty = 1; S.needSave = 1; } catch (_) {}
      try { if (window.HawaEngineBridge && window.HawaEngineBridge.chg) window.HawaEngineBridge.chg(); } catch (_) {}
      done = true;
    }
    if (cur && Array.isArray(cur.mediaFiles)) {
      const n = cur.mediaFiles.length;
      cur.mediaFiles = cur.mediaFiles.filter(m => m.id !== id);
      if (cur.mediaFiles.length !== n) done = true;
    }
    if (done && cur) touch();
    return done;
  }
  function findMedia(id) {
    return mediaOf(id);
  }

  function animPaneHtml() {
    const folders = cur.animFolders;
    const sel = folders.indexOf(st.animFolderSel) >= 0 ? st.animFolderSel : folders[0];
    let h = `<div class="sub"><span>الحركات</span><span class="mut">${cur.anims.length} ملف</span></div>`
      + `<div class="row hv-pbar"><button type="button" class="pri" data-a="autoDl" title="حمّل ملف التوجيهات لHawa Video وابعته للذكاء الاصطناعي">🤖 تلقائي</button>`
      + `<button type="button" data-a="uploadAnim" title="ارفع ملف حركة JSON من جهازك">📂 رفع ملف</button>`
      + `<button type="button" class="danger" data-a="clearSel" title="امسح كل الكي فريمات للكائن المحدد">🧹 امسح حركة المحدد</button></div>`;
    h += `<div class="sub"><span>سيناريو المشهد</span><span class="mut">بيدخل في التلقائي</span></div>`
      + `<textarea class="hv-input hv-scn-txt" data-scn-txt rows="3" placeholder="اكتب المشهد: مين بيعمل إيه، فين، وإمتى">${esc(cur.scenario || '')}</textarea>`;
    h += `<div class="sub" style="margin-top:12px"><span>المجلدات والملفات</span></div>`
      + `<div class="row hv-pbar"><select class="hv-input" data-fparent title="المجلد اللي هيتعمل جواه (الجذر = في الأول)" style="flex:0 0 110px;min-width:0"><option value="">الجذر</option>${folders.map(f => `<option value="${esc(f)}">${esc(f.split('/').join(' / '))}</option>`).join('')}</select><input class="hv-input" data-newfolder placeholder="اسم مجلد جديد" maxlength="30"><button type="button" data-a="addFolder">＋ مجلد</button></div>`
      + `<div class="row hv-pbar"><select class="hv-input" data-animfolder style="flex:0 0 110px;min-width:0">${folders.map(f => `<option value="${esc(f)}"${f === sel ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select>`
      + `<input class="hv-input" data-newanim placeholder="اسم ملف الحركة" maxlength="40"><button type="button" class="pri" data-a="addAnim">＋ ملف</button></div>`;
    /* v267: المجلد المتداخل بيتخزن باسم مسار «أب/ابن» (نفس شكل المصفوفة القديمة → مشاريع قديمة بتفضل شغالة) */
    for (const f of folders) {
      const files = cur.anims.filter(a => a.folder === f);
      const depth = f.split('/').length - 1;
      h += `<div class="sub hv-fold" style="margin-inline-start:${depth * 14}px"><span>📁 ${esc(f.split('/').pop())}${depth ? ` <span class="mut">(${esc(f.split('/').slice(0, -1).join(' / '))})</span>` : ''}</span><span class="mut">${files.length}</span></div>`;
      h += files.length ? `<div class="hv-pgrid">${files.map(animCardHtml).join('')}</div>` : '<div class="hv-empty-note">لا يوجد</div>';
    }

    return h;
  }
  function removeAnimFromObjs(fid) {
    for (const o of cur.objs) o.layers = (o.layers || []).filter(L => L.fid !== fid);
  }

  /* ---------- نسخ الإحداثيات ---------- */
  function exportCoords(objs, fmt) {
    if (fmt === 'json') {
      return JSON.stringify({
        project: cur.name, time: +f2(st.t), length: cur.len,
        objects: objs.map(o => ({
          name: o.name, kind: o.kind, pos: r3(o.pos), rot: r3(o.rot), scl: r3(o.scl),
          mode: o.mode || 'global',
          keys: TR(o).map(k => ({ t: +f2(k.t), pos: r3(k.pos), rot: r3(k.rot), scl: r3(k.scl), ease: k.e })),
          layers: (o.layers || []).map(L => { const f = findAnim(L.fid); return { anim: f ? f.name : '', start: +f2(L.start) }; })
        }))
      }, null, 2);
    }
    if (fmt === 'js') {
      const lines = ['// ' + cur.name + ' — إحداثيات الكائنات'];
      for (const o of objs) {
        const id = 'HAWA_' + String(o.name).replace(/[^A-Za-z0-9]+/g, '_').toUpperCase();
        lines.push(`const ${id} = { pos: [${r3(o.pos).join(', ')}], rot: [${r3(o.rot).join(', ')}]` + (o.kind === 'camera' ? '' : `, scl: [${r3(o.scl).join(', ')}]`) + ' };');
        if (TR(o).length) lines.push(`const ${id}_KEYS = [` + TR(o).map(k => `{ t: ${f2(k.t)}, pos: [${r3(k.pos).join(', ')}], rot: [${r3(k.rot).join(', ')}] }`).join(', ') + '];');
      }
      return lines.join('\n');
    }
    const out = ['═══ ' + cur.name + ' · الزمن ' + f2(st.t) + 'ث · المدة ' + f2(cur.len) + 'ث ═══'];
    for (const o of objs) {
      out.push(`${o.name}`);
      out.push(`   الموقع  X ${f2(o.pos[0])}  Y ${f2(o.pos[1])}  Z ${f2(o.pos[2])}`);
      out.push(`   الدوران X ${f2(o.rot[0])}  Y ${f2(o.rot[1])}  Z ${f2(o.rot[2])}`);
      if (o.kind !== 'camera') out.push(`   الحجم   X ${f2(o.scl[0])}  Y ${f2(o.scl[1])}  Z ${f2(o.scl[2])}`);
      for (const k of TR(o)) out.push(`   ⏱ ${f2(k.t)}ث → (${f2(k.pos[0])}, ${f2(k.pos[1])}, ${f2(k.pos[2])})  دوران (${f2(k.rot[0])}, ${f2(k.rot[1])}, ${f2(k.rot[2])})${k.e === 'ease' ? '  ناعم' : ''}`);
      for (const L of o.layers || []) { const f = findAnim(L.fid); out.push(`   🎞 ${f ? f.name : '—'} عند ${f2(L.start)}ث`); }
    }
    return out.join('\n');
  }
  function copyText(text, okMsg) {
    const done = () => tip(okMsg || '✔ اتنسخ');
    try {
      if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done)); return; }
    } catch (_) {}
    fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (_) { tip('⚠ ما عرفتش أنسخ'); }
    ta.remove();
  }

  /* ---------- المشاريع: فتح وإغلاق ---------- */
  function clearStageGroups() {
    if (!stage) return;
    for (const g of stage.groups.values()) stage.world.remove(g);
    stage.groups.clear();
    for (const b of stage.boxes.values()) stage.scene.remove(b);
    stage.boxes.clear();
    if (stage.ghost) { stage.scene.remove(stage.ghost); stage.ghost = null; }
  }
  function openProject(id) {
    const p = projects.find(x => x.id === id);
    if (!p) return;
    if (!Array.isArray(p.sdefs)) p.sdefs = [];
    // مهم: مفيش syncBase هنا. النسخة من عالم البناء بتتاخد مرة واحدة وقت الإنشاء فقط.
    // فتح مشروع قديم بعد مسح/تغيير البناء كان بيضيف كائنات العالم الجديد جوّه المشروع = مصيبة.
    stopLobby();
    cur = p;
    try { vhReset(); } catch (_) {}
    st.sel = []; st.selKey = null; st.armed = null; st.t = 0; st.playing = false; st.recording = false;
    uiApply(p);
    clearStageGroups();
    touch();
    syncGroups();
    applyWorld();
    setT(clamp(+(p.ui && p.ui.t) || 0, 0, p.len));
    renderDock(); renderTL();
    autoLast = fingerprint(p);
    $('#hvStage').classList.remove('hv-armed');
    hint('🎬 ' + p.name + ' — نسخة معزولة (اتنسخت وقت الإنشاء). اختار كائن وابدأ');
    refreshStageEmpty();
    setTool('select');
  }
  function closeProject() {
    stopAll();
    if (cur) { cur.ui = uiSnap(); try { HawaEngineBridge.videoChg(); } catch (_) {} }
    clearStageGroups();
    applyBlankWorld();
    cur = null; try { vhReset(); } catch (_) {} clearHud(); st.sel = []; st.armed = null; st.selKey = null;
    renderDock(); refreshStageEmpty(); hint('');
    startLobby();
  }
  function refreshStageEmpty() {
    const e = $('#hvEmpty');
    if (e) e.hidden = !!cur;
    const tl = $('#hvTL');
    if (tl) tl.hidden = !cur;
    const tb = $('#hvStageTools');
    if (tb) tb.hidden = !cur;
    if (cur) syncXfPanel();
    else { const xf = $('#hvXfPanel'); if (xf) xf.hidden = true; }
    const stack = $('#hvArrowStack');
    if (stack) stack.style.display = cur ? '' : 'none';
    const pip = $('#hvPipBox');
    if (pip) {
      pip.hidden = !cur;
      if (cur) {
        try { bindPip(); applyPipHidden(); } catch (_) {}
      }
    }
    const sc = $('#hvScenes');
    if (sc) sc.hidden = !cur;
  }

  /* ---------- أحداث الدوك ---------- */
  function bindDock() {
    const box = $('#videoP');
    if (!box) return;
    box.addEventListener('input', hudInput);
    box.addEventListener('change', hudInput);
    box.addEventListener('click', hudClick);
    box.addEventListener('input', e => {
      const k = e.target && e.target.dataset ? e.target.dataset.world : null;
      if (!k || !cur) return;
      if (!cur.world) cur.world = { t: 0.5, fog: 0 };
      cur.world[k] = +e.target.value;
      touch(); applyWorld();
      const L = $('#hvWorldLbl'); if (L) L.textContent = worldName(cur.world.t) + ' · ' + hhmm(cur.world.t);
    });
    box.addEventListener('click', e => {
      if (st.animJust) return;
      const t = e.target.closest('[data-a]');
      if (!t) return;
      const a = t.dataset.a;
      if (a === 'showNew') {
        const b = $('#hvNewBox');
        if (b) {
          const open = b.hidden;
          b.hidden = !open;
          if (open) { b.style.display = 'flex'; } else { b.style.display = 'none'; }
        }
        const j = $('#hvJoinBox'); if (j) j.hidden = true;
        const n = $('#hvNewName'); if (n) { n.value = nextName(); try { n.focus(); n.select(); } catch (_) {} }
        return;
      }
      if (a === 'showJoin') { const j = $('#hvJoinBox'); if (j) j.hidden = !j.hidden; const b = $('#hvNewBox'); if (b) b.hidden = true; return; }
      if (a === 'createOk') {
        try {
          const n = ($('#hvNewName') ? $('#hvNewName').value : '').trim() || nextName();
          let uname = n.slice(0, 40), k = 2;
          while (projects.some(x => x.name === uname)) uname = n.slice(0, 36) + ' ' + (k++);
          const p = mkProject(uname);
          // نسخة معزولة من عالم البناء الحالي — مرة واحدة فقط عند الإنشاء، وبعدين الربط ينقطع
          try { syncBase(p); } catch (e) { console.warn('syncBase on create', e); }
          p.worldCopiedAt = Date.now();
          p.worldLocked = true;
          projects.push(p);
          try { touch(); } catch (e) { console.warn('touch on create', e); }
          openProject(p.id);
          tip('✔ اتنشأ المشروع ونُسخت منه عالم البناء (معزول)');
        } catch (e) {
          console.warn('createOk', e);
          tip('⚠ فشل إنشاء المشروع: ' + (e && e.message || e));
        }
        return;
      }
      if (a === 'open') { openProject(t.dataset.id); return; }
      if (a === 'delProj') {
        const p = projects.find(x => x.id === t.dataset.id); if (!p) return;
        Promise.resolve(askConfirm('حذف المشروع «' + p.name + '» نهائياً؟')).then(ok => {
          if (!ok) return;
          if (cur && cur.id === p.id) closeProject();
          projects = projects.filter(x => x.id !== p.id);
          touch(); renderDock(); tip('🗑 اتمسح المشروع');
        });
        return;
      }
      if (a === 'worldPreset') { cur.world.t = +t.dataset.t; touch(); applyWorld(); renderPane(); return; }
      if (a === 'placeSave') {
        const inp = box.querySelector('[data-placename]');
        const nm = (inp && inp.value.trim().slice(0, 40)) || ('مكان ' + ((cur.places || []).length + 1));
        if (!Array.isArray(cur.places)) cur.places = [];
        cur.places.push({ id: 'pl' + uid(), name: nm, orb: Object.assign({}, st.orb) });
        touch(); renderPane(); tip('📍 اتحفظ المكان: ' + nm); return;
      }
      if (a === 'placeGo') {
        const pl = (cur.places || []).find(x => x.id === t.dataset.id);
        if (pl) flyTo(pl.orb);
        return;
      }
      if (a === 'placeDel') {
        cur.places = (cur.places || []).filter(x => x.id !== t.dataset.id);
        touch(); renderPane(); return;
      }
      if (a === 'back') { closeProject(); return; }
      if (a === 'pane') {
        // ملفاتي = نفس نافذة البناء بالظبط (مش تبويب منفصل)
        if (t.dataset.p === 'media') {
          openBuildMyFiles();
          return;
        }
        st.pane = t.dataset.p; renderDock(); return;
      }
      if (a === 'pView') { openParamView(t.dataset.vk, t.dataset.vid, t); return; }
      if (a === 'compAct') {
        activateRealParts(t.dataset.sid);
        return;
      }
      if (a === 'compActClose') { closeCompActivateWin(); return; }
      if (a === 'compActClear') {
        const ta = $('#hvCompActTa'); if (ta) ta.value = '';
        return;
      }
      if (a === 'compActTpl') {
        const sid = st.compActSid;
        const d = sdefById(sid);
        if (!d) { tip('الكائن مش موجود'); return; }
        const lines = [
          'هذا ملف توجيهات لتفعيل كائن برمجي في Hawa Video.',
          'الكائن ده أجزاؤه الحقيقية نفسها بنفس شكلها. المطلوب: تحريك/تدوير/تحجيم كل جزء بالاسم بس. ممنوع تضيف أشكال أو مكعبات جديدة.',
          'رجّع JSON فقط بالشكل ده:',
          '{ "type": "components", "target": "' + d.name + '", "comps": [ { "name": "<اسم الجزء بالظبط>", "pos": [0, 0, 0], "rot": [0, 0, 0], "scl": [1, 1, 1] } ] }',
          'pos = إزاحة بالمتر · rot = دوران بالدرجات · scl = مضاعف الحجم (1 = نفس الحجم)',
          'أسماء أجزاء الكائن: ' + ((function () { const o0 = cur && cur.objs.find(o => o.kind === 'sobj' && String(o.key) === String(sid)); return o0 ? compsOf(o0).filter(c => c.kind === 'node').map(c => c.name).join(' · ') : ''; })() || '(حط الكائن في المشهد الأول عشان تظهر أسماء أجزائه)'),
          '=== تعريف ===',
          d.name + ' · ' + d.id,
          '```js',
          d.code || '',
          '```'
        ];
        downloadText(lines.join('\n'), 'hawa-comps-' + (d.name || d.id).replace(/[^\w\u0600-\u06FF-]+/g, '_') + '.txt');
        tip('⬇ قالب AI — ابعتُه للذكاء و الصق النتيجة هنا ثم تفعيل');
        return;
      }
      if (a === 'compActApply') {
        const sid = st.compActSid;
        const ta = $('#hvCompActTa');
        if (!sid || !ta) return;
        const r = activateCompsForSdef(sid, ta.value);
        tip(r.msg);
        if (r.n) {
          touch(); evalObjects(); renderTL(); renderScenes(); renderPane();
          closeCompActivateWin();
        }
        return;
      }
      if (a === 'arm') { armItem(t.dataset.kind, t.dataset.key); return; }
      if (a === 'addFx') {
        const inp = box.querySelector('[data-newfx]');
        const name = (inp ? inp.value : '').trim().slice(0, 40);
        if (!name) { tip('اكتب اسم المؤثر الجديد'); return; }
        const f = { id: 'f' + uid(), name: name, text: JSON.stringify({ name: name, shape: 'glow', color: '#fde68a', size: 1, speed: 1 }, null, 2) };
        cur.fxFiles = cur.fxFiles || [];
        cur.fxFiles.push(f);
        touch(); renderPane();
        openCodeModal({
          title: '＋ مؤثر جديد: ' + name,
          value: f.text,
          onSave: (txt) => {
            let j = null; try { j = JSON.parse(txt); } catch (_) {}
            if (!j || typeof j !== 'object') { tip('⚠ JSON غلط'); return false; }
            if (fxIsMovement(j)) { tip('⚠ حركات الكيفريمات مكانها تبويب الحركات'); return false; }
            j.shape = normalizeFxShape(j.shape) || String(j.shape || 'glow').trim().toLowerCase() || 'glow';
            f.text = JSON.stringify(j, null, 2);
            if (j.name) f.name = String(j.name).slice(0, 40);
            touch(); renderPane(); evalObjects();
            tip('✔ اتحفظ المؤثر');
            return true;
          }
        });
        return;
      }
      if (a === 'fxEdit') {
        const f = (cur.fxFiles || []).find(x => x.id === t.dataset.fid); if (!f) return;
        openCodeModal({
          title: '✎ تعديل مؤثر: ' + (f.name || ''),
          value: f.text || '',
          onSave: (txt) => {
            let j = null; try { j = JSON.parse(txt); } catch (_) {}
            if (!j || typeof j !== 'object') { tip('⚠ الـ JSON فيه غلطة — صلّحه وحاول تاني'); return false; }
            if (fxIsMovement(j)) { tip('⚠ حركات الكيفريمات مكانها تبويب 🎞 الحركات'); return false; }
            const sh = normalizeFxShape(j.shape) || String(j.shape || 'glow').trim().toLowerCase() || 'glow';
            j.shape = sh;
            f.text = JSON.stringify(j, null, 2);
            if (j.name) f.name = String(j.name).slice(0, 40);
            touch(); renderPane(); evalObjects(); renderTL();
            tip('💾 اتحفظ المؤثر (' + sh + ')');
            return true;
          }
        });
        return;
      }
      if (a === 'fxCancel') { st.fxEdit = null; renderPane(); return; }
      if (a === 'fxSave') {
        const f = (cur.fxFiles || []).find(x => x.id === t.dataset.fid); if (!f) return;
        const ta = box.querySelector('[data-fxtext]');
        const txt = ta ? ta.value : f.text;
        let j = null; try { j = JSON.parse(txt); } catch (_) {}
        if (!j || typeof j !== 'object') { tip('⚠ الـ JSON فيه غلطة — صلّحه وحاول تاني'); return; }
        if (fxIsMovement(j)) { tip('⚠ حركات الكيفريمات مكانها تبويب 🎞 الحركات'); return; }
        const sh = normalizeFxShape(j.shape) || String(j.shape || 'glow').trim().toLowerCase() || 'glow';
        j.shape = sh;
        f.text = JSON.stringify(j, null, 2);
        if (j.name) f.name = String(j.name).slice(0, 40);
        st.fxEdit = null; touch(); renderPane(); evalObjects(); renderTL();
        tip('💾 اتحفظ المؤثر (' + sh + ')');
        return;
      }
      if (a === 'fxDel') {
        const f = (cur.fxFiles || []).find(x => x.id === t.dataset.fid); if (!f) return;
        const key = 'file:' + f.id;
        Promise.resolve(askConfirm('حذف المؤثر «' + f.name + '»؟ هيتشال من كل الأماكن اللي عليها.')).then(ok => {
          if (!ok) return;
          const ids = cur.objs.filter(o => o.key === key).map(o => o.id);
          if (ids.length) deleteObjs(ids);
          cur.fxFiles = cur.fxFiles.filter(x => x.id !== f.id);
          if (st.fxEdit === f.id) st.fxEdit = null;
          touch(); renderPane();
        });
        return;
      }
      if (a === 'newSobj') {
        if (!cur) { tip('افتح مشروع الأول'); return; }
        ensureProjectSdefs();
        const name = 'كائن ' + (cur.sdefs.length + 1);
        const def = {
          id: 'vs' + uid(),
          name: name,
          code: '// كائن برمجي خاص بمشروع Hawa Video\n// مش بيأثر على عالم البناء\nfunction update(P, t) {\n  // P.root / P.spawn ...\n}\n'
        };
        cur.sdefs.push(def);
        touch();
        renderPane();
        openCodeModal({
          title: '＋ كائن برمجي جديد (خاص بالمشروع)',
          value: def.code,
          onSave: (txt) => {
            def.code = txt;
            // حاول تقرأ الاسم من أول تعليق أو Game.name
            const m = txt.match(/name\s*[:=]\s*["\']([^"\']+)/);
            if (m) def.name = m[1].slice(0, 40);
            touch(); renderPane();
            tip('✔ اتحفظ الكائن البرمجي داخل مشروع Hawa Video فقط');
            return true;
          }
        });
        return;
      }
      if (a === 'editSobj') {
        if (!cur) return;
        ensureProjectSdefs();
        const d = sdefById(t.dataset.sid);
        if (!d) { tip('الكائن مش موجود في المشروع'); return; }
        openCodeModal({
          title: '✎ تعديل كائن برمجي: ' + (d.name || ''),
          value: d.code || '',
          onSave: (txt) => {
            d.code = txt;
            const m = String(txt).match(/\/\/\s*name\s*[:=]\s*([^\n]+)/i);
            touch(); renderPane(); evalObjects();
            tip('✔ اتحفظ التعديل (معزول عن عالم البناء)');
            return true;
          }
        });
        return;
      }
      if (a === 'delSobj') {
        if (!cur) return;
        ensureProjectSdefs();
        const sid = String(t.dataset.sid || '');
        const d = sdefById(sid);
        if (!d) return;
        Promise.resolve(typeof askConfirm === 'function' ? askConfirm('حذف «' + d.name + '» من مشروع Hawa Video؟\n(عالم البناء لن يتأثر)') : Promise.resolve(confirm('حذف ' + d.name + '؟'))).then(ok => {
          if (!ok) return;
          cur.sdefs = cur.sdefs.filter(x => String(x.id) !== sid);
          // شيل من المشهد أي كائنات مستخدمة للتعريف ده
          if (cur.objs) {
            const dead = cur.objs.filter(o => o.kind === 'sobj' && String(o.key) === sid).map(o => o.id);
            if (dead.length) deleteObjs(dead);
          }
          touch(); renderPane(); renderTL();
          tip('🗑 اتمسح من مشروع Hawa Video فقط');
        });
        return;
      }
      if (a === 'refreshSobj') { renderPane(); return; }
      if (a === 'delMedia') {
        const mid = t.dataset.mid;
        const m = findMedia(mid);
        if (!m) return;
        Promise.resolve(askConfirm('حذف الملف «' + m.name + '» من ملفاتي؟\n(هيتمسح من البناء ومن المحرر مع بعض)')).then(ok => {
          if (!ok) return;
          removeMediaFile(mid);
          renderPane(); tip('🗑 اتمسح من ملفاتي (البناء + المحرر)');
        });
        return;
      }
      if (a === 'refreshMedia') { renderPane(); return; }
      if (a === 'openBuildMedia') { openBuildMyFiles(); return; }
      if (a === 'selCoord') { select([t.dataset.id]); return; }
      if (a === 'copyAll') { copyText(exportCoords(cur.objs, st.copyFmt), '✔ اتنسخ كل الإحداثيات'); return; }
      if (a === 'copySel') { const s = selObjs(); if (!s.length) { tip('اختار كائن الأول'); return; } copyText(exportCoords(s, st.copyFmt), '✔ اتنسخ إحداثيات المحدد'); return; }
      // ----- الحركات -----
      if (a === 'autoDl') {
        // كل ضغطة: اسم المشروع + رقم بيزيد (كات سيم 1 ← 1، بعدين 2، 3 ...). العدّاد محفوظ جوه المشروع
        cur.autoN = (+cur.autoN || 0) + 1;
        downloadText(buildAutoText(), autoFileName(cur.name, cur.autoN) + '.txt');
        touch();
        return;
      }
      if (a === 'uploadAnim') { const inp = $('#hvAnimUp'); if (inp) inp.click(); return; }
      if (a === 'addFolder') {
        const inp = box.querySelector('[data-newfolder]');
        const par = box.querySelector('[data-fparent]');
        const name = inp ? inp.value.trim().replace(/\//g, '-').slice(0, 30) : '';
        if (!name) { tip('اكتب اسم المجلد'); return; }
        // v267: مجلد جوه مجلد → المسار «أب/اسم»، والأب لازم يكون موجود في القائمة
        const parent = par && par.value ? par.value : '';
        const path = parent ? parent + '/' + name : name;
        if (cur.animFolders.indexOf(path) >= 0) { tip('المجلد ده موجود'); return; }
        cur.animFolders.push(path); st.animFolderSel = path; touch(); renderPane();
        return;
      }
      if (a === 'addAnim') {
        const inp = box.querySelector('[data-newanim]');
        const fsel = box.querySelector('[data-animfolder]');
        const name = inp ? inp.value.trim() : '';
        if (!name) { tip('اكتب اسم ملف الحركة'); return; }
        const f = fsel ? fsel.value : cur.animFolders[0];
        const an = createAnim(name, ANIM_TEMPLATE, f);
        renderPane();
        openCodeModal({
          title: '＋ حركة جديدة: ' + name,
          value: an.text || ANIM_TEMPLATE || '',
          onSave: (txt) => {
            ANIM_C.delete(an.id);
            try { if (applyParamPeriodFile(JSON.parse(txt))) { renderPane(); return true; } } catch (_) {}
            an.text = txt;
            try {
              const parsed = JSON.parse(txt);
              const norm = normalizeAnimJson(parsed);
              if (norm && !norm._multi && norm.name) an.name = String(norm.name).slice(0, 40);
            } catch (_) {}
            touch(); renderPane(); renderTL();
            tip('✔ اتحفظت الحركة');
            return true;
          }
        });
        return;
      }
      if (a === 'animEdit') {
        const an = findAnim(t.dataset.fid); if (!an) return;
        openCodeModal({
          title: '✎ تعديل حركة: ' + (an.name || ''),
          value: an.text || '',
          onSave: (txt) => {
            ANIM_C.delete(an.id);
            try { if (applyParamPeriodFile(JSON.parse(txt))) { renderPane(); return true; } } catch (_) {}
            try {
              const parsed = JSON.parse(txt);
              const norm = normalizeAnimJson(parsed);
              if (norm && norm._multi && norm._multi.length) {
                an.text = JSON.stringify({
                  name: norm._multi[0].name || an.name,
                  duration: norm._multi[0].duration || 2,
                  color: norm._multi[0].color || null,
                  step: !!norm._multi[0].step,
                  keys: norm._multi[0].keys || [],
                  params: norm._multi[0].params,
                  type: norm._multi[0].type,
                  code: norm._multi[0].code
                }, null, 2);
                if (norm._multi[0].name) an.name = String(norm._multi[0].name).slice(0, 40);
              } else {
                an.text = txt;
              }
            } catch (_) { an.text = txt; }
            touch(); renderPane(); renderTL();
            tip('💾 اتحفظت الحركة');
            return true;
          }
        });
        return;
      }
      if (a === 'animCancel') { st.animEdit = null; renderPane(); return; }
      if (a === 'animSave') {
        const an = findAnim(t.dataset.fid); if (!an) return;
        const ta = box.querySelector('[data-animtext]');
        let txt = ta ? ta.value : an.text;
        ANIM_C.delete(an.id);
        try { if (applyParamPeriodFile(JSON.parse(txt))) { st.animEdit = null; renderPane(); return; } } catch (_) {}
        // لو فورمات AI (tracks أو مصفوفة) نحوّله لشكل Hawa الرسمي
        let splitMulti = false;
        try {
          const parsed = JSON.parse(txt);
          const norm = normalizeAnimJson(parsed);
          if (norm && norm._multi && norm._multi.length > 1) {
            const folder = an.folder || (cur.animFolders && cur.animFolders[0]) || 'عام';
            for (let i = 0; i < norm._multi.length; i++) {
              const item = norm._multi[i];
              const text = JSON.stringify({
                name: item.name || (an.name + ' ' + (i + 1)),
                duration: item.duration || 2,
                color: item.color || null,
                step: !!item.step,
                keys: item.keys || [],
                params: item.params || undefined,
                type: item.type,
                code: item.code
              }, null, 2);
              if (i === 0) {
                txt = text;
                if (ta) ta.value = txt;
                if (item.name) an.name = String(item.name).slice(0, 40);
              } else {
                createAnim(item.name || (an.name + ' ' + (i + 1)), text, folder);
              }
            }
            splitMulti = true;
            tip('💾 اتحفظ ' + norm._multi.length + ' حركة (المصفوفة اتقسمت لملفات منفصلة)');
          } else {
            const one = norm && norm._multi ? norm._multi[0] : norm;
            if (one && (Array.isArray(one.keys) && one.keys.length || one.type === 'code' || one.code)) {
              txt = JSON.stringify({
                name: one.name || an.name,
                duration: one.duration || 2,
                color: one.color || null,
                step: !!one.step,
                keys: one.keys || [],
                params: one.params || undefined,
                type: one.type,
                code: one.code
              }, null, 2);
              if (ta) ta.value = txt;
              if (one.name) an.name = String(one.name).slice(0, 40);
            }
          }
        } catch (_) {}
        an.text = txt;
        if (!animInfo(an)) tip('⚠ الـ JSON فيه غلطة أو مفيش keys — صلّحه وحاول تاني');
        else if (!splitMulti) tip('💾 اتحفظ الملف');
        st.animEdit = null; touch(); renderPane(); evalObjects(); renderTL();
        return;
      }
      if (a === 'animAddSel') {
        const s = selObjs();
        if (!s.length) { tip('اختار كائن من التايم لاين الأول'); return; }
        for (const o of s) addAnimLayer(o, t.dataset.fid, timeOf(o));
        return;
      }
      if (a === 'animDel') {
        const an = findAnim(t.dataset.fid); if (!an) return;
        Promise.resolve(askConfirm('حذف ملف الحركة «' + an.name + '»؟ هيتشال من كل الكائنات اللي عليها.')).then(ok => {
          if (!ok) return;
          removeAnimFromObjs(an.id);
          cur.anims = cur.anims.filter(x => x.id !== an.id);
          ANIM_C.delete(an.id);
          if (st.animEdit === an.id) st.animEdit = null;
          evalObjects(); touch(); renderTL(); renderPane();
        });
        return;
      }
      if (a === 'clearSel') {
        const s = selObjs();
        if (!s.length) { tip('اختار كائن الأول'); return; }
        Promise.resolve(askConfirm('امسح كل الكي فريمات لـ ' + s.map(o => o.name).join('، ') + '؟')).then(ok => {
          if (!ok) return;
          for (const o of s) { o.track = []; (o.tl || []).forEach(c => { c.track = []; }); o.dirty = false; }
          touch(); renderTL(); renderPane();
        });
        return;
      }
    });
    box.addEventListener('input', e => {
      if (e.target.matches('[data-q]')) { st.paneQ = e.target.value.trim(); renderPane(); }
    });
    box.addEventListener('change', e => {
      if (e.target.matches('[data-fmt]')) { st.copyFmt = e.target.value; return; }
      if (e.target.matches('[data-scn-txt]')) { cur.scenario = e.target.value; touch(); return; }
      if (e.target.matches('[data-animfolder]')) { st.animFolderSel = e.target.value; return; }
      if (e.target.matches('[data-a="uploadMedia"]') || (e.target.type === 'file' && e.target.dataset.a === 'uploadMedia')) {
        const inp = e.target;
        const files = inp.files ? Array.from(inp.files) : [];
        inp.value = '';
        if (!files.length) return;
        let n = 0, skip = 0;
        const next = (i) => {
          if (i >= files.length) {
            renderPane();
            tip(n ? ('✔ اترفعت ' + n + ' ملف لملفاتي (مشروع البناء)' + (skip ? ' · تخطّينا ' + skip : '')) : '⚠ مفيش ملفات اترفعت');
            return;
          }
          const f = files[i];
          if (f.size > FILE_MAX) { skip++; next(i + 1); return; }
          const fr = new FileReader();
          fr.onload = () => {
            addMediaFile(f.name, f.type || 'application/octet-stream', fr.result);
            n++;
            next(i + 1);
          };
          fr.onerror = () => { skip++; next(i + 1); };
          fr.readAsDataURL(f);
        };
        next(0);
        return;
      }
      if (e.target.matches('[data-a="compUpload"]') || (e.target.type === 'file' && e.target.dataset.a === 'compUpload')) {
        const inp = e.target;
        const f = inp.files && inp.files[0];
        const sid = inp.dataset.sid;
        inp.value = '';
        if (!f || !cur) return;
        const fr = new FileReader();
        fr.onload = () => {
          let text = String(fr.result || '');
          // استخراج JSON من رد AI حتى لو فيه كلام حواليه
          let parsed = null;
          try { parsed = JSON.parse(text); } catch (_) {
            const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
            if (m) try { parsed = JSON.parse(m[0]); } catch (__) {}
          }
          if (!parsed) { tip('⚠ الملف مش JSON صالح'); return; }
          // طبّق على كل كائنات المشهد من نفس التعريف + احفظ على التعريف
          const d = sdefById(sid);
          let n = 0;
          if (d && !cur.objs.some(o => o.kind === 'sobj' && String(o.key) === String(sid))) {
            try { addObject('sobj', sid, [st.orb.tx || 0, 0, st.orb.tz || 0]); } catch (_) {}
          }
          for (const o of cur.objs) {
            if (o.kind === 'sobj' && String(o.key) === String(sid)) {
              n += applyComponentsFile(parsed, o);
            }
          }
          // لو مفيش في المشهد: خزّن على التعريف عشان لما يتحط ياخد المكونات
          if (d) {
            try {
              d._hawaComps = Array.isArray(parsed) ? parsed : [parsed];
            } catch (_) {}
          }
          // لو مفيش كائن في المشهد من النوع ده، نطبّق على المسلح أو نعمل واحد
          if (!n && st.armed && st.armed.kind === 'sobj' && String(st.armed.key) === String(sid)) {
            tip('✔ المكونات جاهزة — حط الكائن في المشهد عشان تظهر');
          } else if (!n) {
            // طبّق كتعريف عام بالاسم
            n = applyComponentsFile(Object.assign({}, Array.isArray(parsed) ? parsed[0] : parsed, { targetId: null, target: d ? d.name : null }), null);
          }
          touch(); evalObjects(); renderTL(); renderPane(); renderScenes();
          tip(n ? ('✔ اتفعّلت ' + n + ' مكون على الكائن/المشهد') : '✔ اتحفظت المكونات — حط الكائن في العالم عشان تظهر');
        };
        fr.readAsText(f);
        return;
      }
      if (e.target.matches('[data-f]')) {
        const o = selObjs()[0]; if (!o) return;
        const f = e.target.dataset.f, i = +e.target.dataset.i, v = +e.target.value;
        if (!isFinite(v)) return;
        rememberPose(o);
        if (f === 'pos') o.pos[i] = v; else if (f === 'rot') o.rot[i] = v; else if (f === 'scl' && o.kind !== 'camera') o.scl[i] = v;
        markEdit(o); evalObjects(); touch(); renderPane(); renderTL();
      }
    });
    box.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      if (e.target.id === 'hvNewName') { e.preventDefault(); const ok = box.querySelector('[data-a="createOk"]'); if (ok) ok.click(); return; }
      if (e.target.matches('[data-newfolder]')) { e.preventDefault(); const b = box.querySelector('[data-a="addFolder"]'); if (b) b.click(); return; }
      if (e.target.matches('[data-newanim]')) { e.preventDefault(); const b = box.querySelector('[data-a="addAnim"]'); if (b) b.click(); return; }
    });
    // سحب ملف الحركة من الدوك لصف الكائن في التايم لاين
    box.addEventListener('pointerdown', e => {
      const card = e.target.closest('.hv-acard');
      if (!card || e.target.closest('button') || e.target.closest('textarea')) return;
      st.animDrag = { fid: card.dataset.fid, name: (findAnim(card.dataset.fid) || {}).name || 'حركة', sx: e.clientX, sy: e.clientY, moved: false };
    });
    const clearAnimDropHL = () => {
      document.querySelectorAll('#hvRows .hv-drop-target, #hvRows .hv-layer.hv-drop-target').forEach(n => n.classList.remove('hv-drop-target'));
    };
    window.addEventListener('pointermove', e => {
      const d = st.animDrag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
        d.moved = true;
        const gh = document.createElement('div');
        gh.id = 'hvDragGhost'; gh.className = 'hv-drag-ghost';
        gh.textContent = '🎞 ' + d.name;
        document.body.appendChild(gh);
      }
      if (d.moved) {
        const gh = document.getElementById('hvDragGhost');
        if (gh) { gh.style.left = (e.clientX + 12) + 'px'; gh.style.top = (e.clientY + 12) + 'px'; }
        // إطار حول الطبقة / الصف اللي الماوس فوقه
        clearAnimDropHL();
        const el = document.elementFromPoint(e.clientX, e.clientY);
        if (!el) return;
        const layer = el.closest('#hvRows .hv-layer');
        const lane = el.closest('#hvRows .hv-rt[data-lay]');
        const row = el.closest('#hvRows [data-oid]');
        if (layer) layer.classList.add('hv-drop-target');
        else if (lane) lane.classList.add('hv-drop-target');
        else if (row) {
          const rt = row.querySelector('.hv-rt') || row;
          rt.classList.add('hv-drop-target');
        }
      }
    });
    window.addEventListener('pointerup', e => {
      const d = st.animDrag;
      if (!d) return;
      st.animDrag = null;
      const gh = document.getElementById('hvDragGhost'); if (gh) gh.remove();
      clearAnimDropHL();
      if (!d.moved) return;
      st.animJust = true; setTimeout(() => { st.animJust = false; }, 0);
      if (!cur) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const row = el && el.closest('#hvRows [data-oid]');
      if (!row) { tip('اسحب الحركة على صف طبقة زمنية في التايم لاين'); return; }
      const o = oById(row.dataset.oid); if (!o) return;
      const lane = el.closest('#hvRows .hv-rt[data-lay]');
      const lay = lane && lane.dataset.track === o.id ? +lane.dataset.lay : (o.act || 0);
      addAnimLayer(o, d.fid, tFromX(e.clientX), lay);
    });
  }

  // اختيار الجزء اللي يتوهّج بالحركة دي (من أجزاء الكائن نفسه)
  function partFieldHtml(o, L, id) {
    const parts = partsOf(o) || [];
    const opts = parts.map((p, i) => '<option value="' + i + '"' + (String(L.part) === String(i) ? ' selected' : '') + '>'
      + esc((p.name || (p.type === 'mesh' ? 'قطعة' : 'مجموعة')) + ' #' + i) + '</option>').join('');
    return '<label class="hv-pf"><span>الجزء اللي يتوهّج</span><select class="hv-input" data-lpart="1" data-lid="' + esc(L.id) + '" data-oid="' + id + '">'
      + '<option value="">بدون توهج</option>' + opts + '</select></label>';
  }
  const FILE_MAX = 60 * 1024 * 1024;   // نفس حد ملفاتي في البناء (~60 ميجا)
  const FILE_ACCEPT = {
    image: 'image/*',
    audio: 'audio/*',
    video: 'video/*',
    scene: '.json,.hawa-scene.json,application/json,text/plain',
    anim: '.json,.hawa-anim.json,application/json,text/plain',
    json: '.json,application/json,text/plain',
    file: '*/*,.json,.txt,.js,application/json,text/plain',
    any: 'image/*,audio/*,video/*,.json,.hawa-scene.json,.hawa-anim.json,.pdf,application/json,text/plain,*/*'
  };
  const FILE_LABEL = { image: 'صورة', audio: 'صوت', video: 'فيديو', any: 'ملف' };
  function paramsFieldsHtml(o, L, info, id) {
    const vals = paramValues(info, L);
    const attrs = p => ' data-lpar="' + esc(p.key) + '" data-lid="' + esc(L.id) + '" data-oid="' + id + '"';
    const fields = (L.fid !== undefined ? partFieldHtml(o, L, id) : '') + info.params.map(p => {
      const v = vals[p.key];
      const lab = '<span>' + esc(p.label) + '</span>';
      if (p.type === 'color') return '<label class="hv-pf">' + lab + '<input type="color"' + attrs(p) + ' value="' + (/^#[0-9a-fA-F]{6}$/.test(String(v)) ? v : '#ffffff') + '"></label>';
      if (p.type === 'choice') return '<div class="hv-pf wide">' + lab + '<div class="hv-seg">'
        + p.options.map(x => '<button type="button" class="hv-segb' + (String(v) === x ? ' on' : '') + '" data-lchoice="' + esc(x) + '"' + attrs(p) + '>' + esc(x) + '</button>').join('')
        + '</div></div>';
      if (p.type === 'bool') {
        const on = v === true || v === 'true' || v === 1;
        return '<div class="hv-pf">' + lab + '<div class="hv-seg">'
          + '<button type="button" class="hv-segb' + (on ? ' on' : '') + '" data-lbool="1"' + attrs(p) + '>✅ تفعيل</button>'
          + '<button type="button" class="hv-segb' + (!on ? ' on' : '') + '" data-lbool="0"' + attrs(p) + '>⛔ تعطيل</button></div></div>';
      }
      if (p.type === 'file') {
        const f = v && typeof v === 'object' && (v.data || v.mediaId || v.name) ? v : null;
        const kind = p.kind || 'any';
        let prev = '<span class="hv-fempty">من ملفاتي أو ارفع</span>';
        if (f && f.data) {
          const mime = f.mime || '';
          prev = mime.indexOf('image/') === 0 ? '<img class="hv-fprev" src="' + f.data + '" alt="">'
            : mime.indexOf('audio/') === 0 ? '<audio class="hv-fprev" controls src="' + f.data + '"></audio>'
            : mime.indexOf('video/') === 0 ? '<video class="hv-fprev" controls muted playsinline src="' + f.data + '"></video>'
            : '<span class="hv-fempty">' + esc(f.name || 'ملف') + '</span>';
        } else if (f && f.name) {
          prev = '<span class="hv-fempty">' + esc(f.name) + '</span>';
        }
        // طريقتين: من ملفاتي (نافذة بالامتداد) أو رفع ملف جديد
        return '<div class="hv-pf wide">' + lab + '<div class="hv-file">' + prev
          + '<div class="hv-frow">'
          + '<button type="button" class="hv-btn pri" data-lfrommedia="1" data-lkind="' + esc(kind) + '"' + attrs(p) + '>📁 من ملفاتي</button>'
          + '<label class="hv-btn hv-upl">📂 رفع<input type="file" hidden accept="' + (FILE_ACCEPT[kind] || FILE_ACCEPT.any) + '"' + attrs(p) + '></label>'
          + (f ? '<small title="' + esc(f.name || '') + '">' + esc((f.name || '').slice(0, 22)) + '</small><button type="button" class="hv-btn danger" data-lclear="1"' + attrs(p) + '>✕</button>' : '')
          + '</div></div></div>';
      }
      if (p.type === 'text') return '<label class="hv-pf">' + lab + '<input class="hv-input" type="text"' + attrs(p) + ' value="' + esc(v == null ? '' : v) + '"></label>';
      return '<label class="hv-pf">' + lab + '<input class="hv-input num" type="number" step="any"' + (p.min != null ? ' min="' + p.min + '"' : '') + (p.max != null ? ' max="' + p.max + '"' : '') + attrs(p) + ' value="' + (v == null ? '' : v) + '"></label>';
    }).join('');
    return fields || '<div class="hv-pw-empty">' + (L.fid === undefined ? 'الكائن ده مفيهوش بارامترات' : 'الحركة دي مفيهاش إعدادات') + '</div>';
  }
  // نافذة اختيار من ملفاتي (فلتر حسب الامتداد/النوع)
  function openMediaPicker(kind, onPick) {
    let w = document.getElementById('hvMediaPick');
    if (!w) {
      w = document.createElement('div');
      w.id = 'hvMediaPick';
      w.className = 'hv-compact';
      document.body.appendChild(w);
    }
    const all = listMedia();
    const media = all.filter(m => {
      if (!kind || kind === 'any' || kind === 'file') return true;
      const k = m.kind || mediaKindFrom(m.mime, m.name);
      const nm = String(m.name || '');
      if (kind === 'image') return k === 'image' || (m.mime || '').indexOf('image/') === 0;
      if (kind === 'audio') return k === 'audio' || (m.mime || '').indexOf('audio/') === 0;
      if (kind === 'video') return k === 'video' || (m.mime || '').indexOf('video/') === 0;
      if (kind === 'scene') return k === 'scene' || /\.hawa-scene/i.test(nm) || (k === 'json' && /scene/i.test(nm));
      if (kind === 'anim' || kind === 'animation') return k === 'anim' || k === 'json' || /\.json$/i.test(nm);
      if (kind === 'json') return k === 'json' || k === 'scene' || k === 'anim' || /\.json$/i.test(nm);
      return true;
    });
    const title = kind === 'image' ? 'صورة من ملفاتي'
      : kind === 'video' ? 'فيديو من ملفاتي'
      : kind === 'audio' ? 'صوت من ملفاتي'
      : kind === 'scene' ? 'مشهد من ملفاتي'
      : (kind === 'anim' || kind === 'animation') ? 'أنيميشن من ملفاتي'
      : kind === 'json' ? 'JSON من ملفاتي'
      : 'ملف من ملفاتي';
    w.hidden = false;
    w.innerHTML = '<div class="hv-compact-head"><b>📁 ' + title + '</b>'
      + '<button type="button" class="hv-btn" data-mp="close">إغلاق</button></div>'
      + '<div class="hv-muted" style="padding:6px 10px">لا يوجد</div>'
      + (media.length
        ? '<div class="hv-card-list" style="max-height:50vh;overflow:auto;padding:8px">'
          + media.map(m => {
              const k = m.kind || mediaKindFrom(m.mime, m.name);
              const ico = k === 'image' ? '🖼' : k === 'video' ? '🎬' : k === 'audio' ? '🎵' : '📄';
              return '<button type="button" class="hv-btn" data-mp="pick" data-mid="' + esc(m.id) + '" style="width:100%;justify-content:flex-start;margin:3px 0">'
                + ico + ' ' + esc(m.name) + '</button>';
            }).join('')
          + '</div>'
        : '<div class="hv-pw-empty">مفيش ملفات من النوع ده في ملفاتي — ارفع من تبويب 📁 ملفاتي أولاً</div>')
      + '<div class="row" style="padding:8px"><button type="button" class="hv-btn" data-mp="openlib">🗂 فتح ملفاتي</button></div>';
    w.onclick = (e) => {
      const t = e.target.closest('[data-mp]'); if (!t) return;
      const a = t.dataset.mp;
      if (a === 'close') { w.hidden = true; return; }
      if (a === 'openlib') { openBuildMyFiles(); return; }
      if (a === 'pick') {
        const m = findMedia(t.dataset.mid);
        w.hidden = true;
        if (m && typeof onPick === 'function') onPick(m);
      }
    };
  }
  // تغييرات الإعدادات: الحقول العادية (change) + اختيار من ملفاتي
  function bindParamInputs() {
    const tl = ensureParamWin(); if (!tl) return;
    if (tl._boundParams) return;
    tl._boundParams = 1;
    const target = (el) => { const o = oById(el.dataset.oid); const L = o && holderOf(o, el.dataset.lid); return { o: o, L: L }; };
    tl.addEventListener('click', e => {
      const btn = e.target.closest('[data-lfrommedia]');
      if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      const { o, L } = target(btn); if (!L) return;
      const kind = btn.dataset.lkind || 'any';
      const key = btn.dataset.lpar;
      openMediaPicker(kind, (m) => {
        L.params = L.params || {};
        L.params[key] = { name: m.name, mime: m.mime, data: m.data, mediaId: m.id };
        touch(); evalObjects(); renderTL(); renderParamWin(true);
        tip('✔ من ملفاتي: ' + m.name);
      });
    });
    tl.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset && el.dataset.lpart !== undefined) {
        const { o, L } = target(el); if (!L) return;
        L.part = el.value === '' ? null : +el.value;
        touch(); evalObjects(); renderTL(); return;
      }
      if (!el.dataset || el.dataset.lpar === undefined) return;
      const { o, L } = target(el); if (!L) return;
      if (el.type === 'file') {
        const f = el.files && el.files[0]; if (!f) return;
        if (f.size > FILE_MAX) { tip('الملف كبير جداً'); el.value = ''; return; }
        const fr = new FileReader();
        fr.onload = () => {
          const media = addMediaFile(f.name, f.type || 'application/octet-stream', fr.result);
          L.params = L.params || {};
          L.params[el.dataset.lpar] = { name: f.name, mime: f.type || 'application/octet-stream', data: fr.result, mediaId: media ? media.id : null };
          touch(); evalObjects(); renderTL(); renderParamWin(true);
          tip('✔ اترفعت واتضافت لملفاتي');
        };
        fr.readAsDataURL(f);
        return;
      }
      if (el.dataset.lpick !== undefined) {
        const mid = el.value;
        if (!mid) return;
        const m = findMedia(mid);
        if (!m) return;
        L.params = L.params || {};
        L.params[el.dataset.lpar] = { name: m.name, mime: m.mime, data: m.data, mediaId: m.id };
        touch(); evalObjects(); renderTL(); renderParamWin(true);
        tip('✔ اختيرت من ملفاتي: ' + m.name);
        return;
      }
      const info = holderInfo(o, L);
      const p = info && info.params.find(x => x.key === el.dataset.lpar);
      let v = el.value;
      if (p && p.type === 'number') { v = +v; if (!isFinite(v)) return; }
      L.params = L.params || {};
      L.params[el.dataset.lpar] = v;
      touch(); evalObjects(); renderTL();
    });
  }

  /* ---------- أزرار المسرح والتايم لاين ---------- */
  function bindControls() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('hvRew', () => { stopAll(); setT(0); renderTL(); });
    on('hvPlay', () => togglePlay());
    on('hvRec', () => { if (!cur) return; if (!st.recording) startRec(); else finishRec(); });
    // hvBake removed — زر «حول لحركة» اتشال حسب الطلب
    on('hvExportAnim', () => exportObjectAnim());
    on('hvKey', () => keyNow(selObjs()));
    on('hvDelKey', () => deleteSelected());
    on('hvLoop', () => { st.loop = !st.loop; const b = document.getElementById('hvLoop'); if (b) b.classList.toggle('on', st.loop); });
    on('hvZm', () => zoomBy(1 / 1.25));
    on('hvZp', () => zoomBy(1.25));
    on('hvMode', () => { st.view = st.view === 'all' ? 'one' : 'all'; renderTL(); });
    on('hvViewAll', () => { st.view = 'all'; renderTL(); });
    on('hvViewPriv', () => { st.view = 'one'; renderTL(); if (!st.sel.length) tip('اختار كائن من القائمة عشان تشوف صفوفه'); });
    on('hvDeselect', () => { if (!cur) return; select([]); disarm(); });
    on('hvDupObj', () => duplicateSelected());
    on('hvExport', () => { if (exportJob) { exportJob.stop(); return; } exportVideo(); });
    // تصدير الملف البارمتري اتشال حسب الطلب
    on('hvViewPick', () => { if (!cur) return; st.view = 'pick'; renderTL(); if (!(cur.pick || []).length) tip('علّم الكائنات اللي عايزها من قائمة المشهد (☑)'); });
    const zs = document.getElementById('hvZoomV');
    if (zs) zs.addEventListener('input', () => { if (!cur) return; cur.zoom = clamp(+zs.value, ZMIN, ZMAX); renderTL(); });
    const scW = document.getElementById('hvScroll');
    if (scW) scW.addEventListener('wheel', e => {
      if (!cur) return;
      // العجلة العادية = سكرول لفوق/تحت (المتصفح نفسه). Ctrl + العجلة = تكبير/تصغير الزمن
      if (!(e.ctrlKey || e.metaKey)) return;
      // عمود الأسماء (يمين الشاشة) بيفضل بيتحرك لفوق/تحت عادي
      if (e.target.closest && e.target.closest('.hv-rl, .hv-x, .hv-lbtns, .hv-mode, .hv-open, .hv-arm, .hv-att')) return;
      e.preventDefault();
      zoomWheel(e.deltaY, e.clientX);
    }, { passive: false });
    const ln = document.getElementById('hvLen');
    if (ln) {
      const applyLen = () => {
        if (!cur) return;
        cur.len = clamp(Math.round(+ln.value) || MIN_LEN, MIN_LEN, 600);
        if (st.t > cur.len) setT(cur.len);
        touch(); renderTL(); updateHead();
        tip('⏱ مدة المشهد: ' + cur.len + ' ث (اتحفظت)');
      };
      ln.addEventListener('change', applyLen);
      ln.addEventListener('blur', applyLen);
    }
    const rate = document.getElementById('hvRate');
    if (rate) {
      rate.value = String(st.playRate || 1);
      rate.addEventListener('change', () => {
        st.playRate = Math.max(0.1, +rate.value || 1);
        tip('⚡ سرعة التشغيل: ' + st.playRate + '×');
      });
    }
    on('hvViewCam', () => { st.viewCam = !st.viewCam; renderTL(); });
    on('hvUndo', () => vhUndo());
    on('hvRedo', () => vhRedo());
    on('hvFocus', () => { const s = selObjs()[0]; if (!s) { tip('اختار كائن'); return; } st.orb.tx = s.pos[0]; st.orb.ty = s.pos[1] + .5; st.orb.tz = s.pos[2]; });
    on('hvResetView', () => { st.viewCam = false; st.orb = { tx: 0, ty: 1, tz: 0, yaw: .8, pitch: .5, dist: 22 }; renderTL(); });

    on('hvMoveSpd', () => {
      const steps = [0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
      let cur = +st.moveSpeed || 1;
      let i = steps.findIndex(s => Math.abs(s - cur) < 0.01);
      if (i < 0) i = 3;
      i = (i + 1) % steps.length;
      st.moveSpeed = steps[i];
      const b = $('#hvMoveSpd');
      if (b) b.textContent = (st.moveSpeed < 1 ? '🐢' : (st.moveSpeed >= 3 ? '🚀' : '🐇')) + ' سرعة ' + st.moveSpeed + '×';
      tip('⚡ سرعة التحرك/الطيران: ' + st.moveSpeed + '×');
    });    $$('#hvGm [data-gm]').forEach(b => b.addEventListener('click', () => {
      st.gmode = b.dataset.gm;
      $$('#hvGm [data-gm]').forEach(x => x.classList.toggle('on', x === b));
      hint('وضع: ' + ({ move: 'نقل (Shift = طلوع/نزول)', rotate: 'تدوير', scale: 'حجم' })[st.gmode]);
    }));
    syncXfPanel();
    const snapOn = $('#hvGhostSnapOn'), snapOff = $('#hvGhostSnapOff');
    function syncGhostSnapUi() {
      if (snapOn) snapOn.classList.toggle('on', !!st.ghostSnap);
      if (snapOff) snapOff.classList.toggle('on', !st.ghostSnap);
    }
    if (snapOn) snapOn.addEventListener('click', () => { st.ghostSnap = true; syncGhostSnapUi(); tip('⬆ عدم الاختراق: الجوست يقف فوق الكائنات'); });
    if (snapOff) snapOff.addEventListener('click', () => { st.ghostSnap = false; syncGhostSnapUi(); tip('⬇ تفعيل اختراق: الجوست على مستوى الأرض'); });
    syncGhostSnapUi();
    bindScenes();
    window.addEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (!isActive()) return;
    if (st.gearOpen && e.key === 'Escape') { e.stopImmediatePropagation(); closeParamWin(); return; }
    const tg = e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); deleteSelected(false); return; }
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (plain && (e.code === 'KeyK' || e.key === 'k' || e.key === 'K')) { e.stopImmediatePropagation(); keyNow(selObjs()); return; }
    if (e.key === 'Escape') { e.stopImmediatePropagation(); if (st.armed) disarm(); else select([]); return; }
    if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R') {
      if (!e.ctrlKey && !e.metaKey) { e.stopImmediatePropagation(); if (!st.recording) startRec(); else finishRec(); }
    }
  }
  // isActive = مشروع مفتوح + مسرح شغال (للكيبورد والريكورد والأدوات)
  // inVideoUI = داخل قسم Hawa Video حتى لو لسه في لوبي المشاريع (من غير مشروع مفتوح)
  function isActive() { return !!(cur && stage && stage.active); }
  function inVideoUI() { return !!(document.body.classList.contains('hv-on') || (stage && stage.active)); }

  /* ---------- أدوات الشريط الجانبي داخل Hawa Video ---------- */
  function bindRail() {
    document.addEventListener('click', e => {
      if (!isActive()) return;
      const tb = e.target.closest('#tools [data-tool]');
      if (tb) { e.stopImmediatePropagation(); e.preventDefault(); setTool(tb.dataset.tool); return; }
    }, true);
  }

  /* ---------- الدخول والخروج من القسم ---------- */
  // leave() لما نخرج من قسم الفيديو — حتى لو كنا في لوبي المشاريع بدون مشروع مفتوح
  HV.onSec = function (s) {
    if (s === 'video') enter();
    else if (inVideoUI()) leave();
  };
  HV.isActive = function () { return isActive(); };
  HV.undo = function () { vhUndo(); };
  HV.redo = function () { vhRedo(); };
  // مكان الباني (كاميرا البناء) وقت ما دخلت المحرر — بيتحفظ جوه المشروع، ولما ترجع للبناء بترجع للمكان ده
  function rememberBuildView() {
    try { if (cur && HawaEngineBridge.builderCam) cur.bview = HawaEngineBridge.builderCam(); } catch (_) {}
  }
  function restoreBuildView() {
    try { if (cur && cur.bview && HawaEngineBridge.setBuilderCam) HawaEngineBridge.setBuilderCam(cur.bview); } catch (_) {}
  }
  function enter() {
    // منع تكرار الدخول: لو المسرح شغال والقسم مفعّل خلاص
    if (stage && stage.active && document.body.classList.contains('hv-on')) return;
    document.body.classList.add('hv-on');
    try { if (typeof disposeSceneOverlays === 'function') disposeSceneOverlays(); } catch (_) {}
    try { var _sb = document.getElementById('sceneLayerBar'); if (_sb) _sb.remove(); } catch (_) {}
    rememberBuildView();
    const root = $('#hvStage'); if (root) root.hidden = false;
    const dock = $('#videoP'); if (dock) dock.hidden = false;
    initStage();
    if (stage) {
      stage.active = true; stage.last = performance.now(); resizeStage();
      // مهم: مفيش syncBase هنا — النسخة من البناء مرة واحدة وقت الإنشاء فقط (زي openProject)
      if (cur) { try { applyWorld(); } catch (_) {} }
      try { syncGroups(); } catch (_) {}
    }
    renderDock(); refreshStageEmpty(); renderTL(); setTool(st.tool || 'select');
    syncRecUi();
    if (!cur) startLobby();
  }
  function leave() {
    if (!inVideoUI()) return;
    pauseHud(); pwOpen(false); closeParamWin(); closeTPPicker();
    stopLobby();
    document.body.classList.remove('hv-on');
    document.body.classList.remove('v248-hv-on');
    restoreBuildView();
    const root = $('#hvStage'); if (root) root.hidden = true;
    if (stage) stage.active = false;
    stopAll();
    st.playing = false; st.recording = false;
    disarm();
    try { if (typeof disposeSceneOverlays === 'function') disposeSceneOverlays(); } catch (_) {}
    try { var _sb = document.getElementById('sceneLayerBar'); if (_sb) _sb.remove(); } catch (_) {}
  }

  /* ---------- الحفظ مع مشروع البناء ---------- */
  /* ---------- الحفظ: كل مشروع بيتحفظ كامل (نسخة عميقة من كل بياناته) ----------
     أي حقل بيتسمى dirty أو بيبدأ بـ _ ده حالة مؤقتة وما بيتحفظش */
  function uiSnap() {
    return { t: +st.t || 0, loop: !!st.loop, view: st.view || 'all', viewCam: !!st.viewCam, labelW: st.labelW || null, orb: Object.assign({}, st.orb) };
  }
  function uiApply(p) {
    const u = (p && p.ui) || {};
    st.loop = !!u.loop;
    st.view = ['all', 'one', 'pick'].indexOf(u.view) >= 0 ? u.view : 'all';
    st.viewCam = !!u.viewCam;
    if (+u.labelW) st.labelW = clamp(+u.labelW, 140, 460);
    if (u.orb && typeof u.orb === 'object') st.orb = Object.assign({ tx: 0, ty: 1, tz: 0, yaw: .8, pitch: .5, dist: 22 }, u.orb);
  }
  function serializeProject(p) {
    if (p === cur) p.ui = uiSnap();
    for (const o of p.objs) assignHue(p, o);   // أي كائن ما اتلونش (اتضاف من اللقطة) يتلون قبل الحفظ
    // قيم افتراضية ثابتة (نفس اللي الاستيراد بيحطها) عشان الملف المحفوظ يبقى كامل من أول مرة
    for (const o of p.objs) {
      if (o.act === undefined) o.act = 0;
      o.lockK = !!o.lockK;
      if (o.armed === undefined) o.armed = true;
      if (!o.mode) o.mode = 'global';
      if (o.lt == null) o.lt = 0;
      if (o.open === undefined) o.open = false;
      if (o.edited === undefined) o.edited = true;
      if (o.src === undefined) o.src = null;
      if (o.color === undefined) o.color = null;
      if (o.basePose === undefined) o.basePose = null;
      if (o.tpFrom === undefined) o.tpFrom = null;
      if (o.grp === undefined || o.grp === '') o.grp = null;
      if (o.grp != null) o.grp = String(o.grp);
    }
    ordFor(p);
    return JSON.parse(JSON.stringify(p, (k, v) => ((k === 'dirty' || (k && k.charAt(0) === '_')) ? undefined : v)));
  }

  /* v253: تصدير ملف بارمتري — يحقن عالم Hawa Video كامل جوه الملف
     - objs + anims(نص كامل) + mediaFiles(data) + world + hud + places + groups
     - شخصية اللعب = شخصية اللاعب الحالية في المحرك (مش شكل ثابت)، إلا لو المستخدم عدّل الشخصية في المشهد
     - كاميرا المشهد تتربط ككاميرا لاعب عند التشغيل لو موجودة */
  function exportParamScene() {
    if (!cur) { tip('⚠ مفيش مشروع فيديو مفتوح'); return; }
    try {
      const proj = serializeProject(cur);
      if (!proj || typeof proj !== 'object') {
        tip('⚠ فشل قراءة مشروع الفيديو — افتح المشهد وحاول تاني');
        return;
      }

      // —— حقن العالم كامل ——
      // 1) تأكيد الحقول الأساسية موجودة ومتنسختش فاضية
      proj.objs = Array.isArray(proj.objs) ? proj.objs : [];
      proj.anims = Array.isArray(proj.anims) ? proj.anims.map(function (a) {
        return {
          id: a.id,
          name: a.name || a.id,
          folder: a.folder || 'عام',
          text: (a.text != null ? String(a.text) : ''),
          color: a.color || null
        };
      }) : [];
      proj.fxFiles = Array.isArray(proj.fxFiles) ? proj.fxFiles.map(function (f) {
        return { id: f.id, name: f.name || f.id, text: f.text != null ? String(f.text) : '', folder: f.folder || null };
      }) : [];
      // v2.89.11: منع تضمين صور/فيديو/صوت في الملف البارمتري — الهيكل فقط
      const isBlockedMedia = function (m) {
        if (!m) return true;
        const mime = String(m.mime || '').toLowerCase();
        const kind = String(m.kind || m.mediaKind || '').toLowerCase();
        const name = String(m.name || '').toLowerCase();
        if (/^image\//.test(mime) || kind === 'image' || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) return true;
        if (/^video\//.test(mime) || kind === 'video' || /\.(mp4|webm|mov|mkv|avi)$/i.test(name)) return true;
        if (/^audio\//.test(mime) || kind === 'audio' || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(name)) return true;
        return false;
      };
      proj.mediaFiles = (Array.isArray(proj.mediaFiles) ? proj.mediaFiles : []).filter(function (m) { return !isBlockedMedia(m); });
      proj.hud = Array.isArray(proj.hud) ? proj.hud : [];
      proj.places = Array.isArray(proj.places) ? proj.places : [];
      proj.groups = Array.isArray(proj.groups) ? proj.groups : [];
      proj.order = Array.isArray(proj.order) ? proj.order : [];
      proj.world = (proj.world && typeof proj.world === 'object') ? proj.world : { atmos: null };
      if (proj.len == null) proj.len = (cur && cur.len) || 10;
      if (proj.zoom == null) proj.zoom = (cur && cur.zoom) || 80;
      if (!Array.isArray(proj.animFolders) || !proj.animFolders.length) proj.animFolders = ['عام'];

      // 2) لا نحقن وسائط البناء (صور/فيديو/صوت) في الملف البارمتري

      // 3) تعليم كائنات اللاعب: في التشغيل تظهر بشخصية اللاعب الحالية (إلا لو اتعدّلت في المشهد)
      const playerObjs = [];
      for (let i = 0; i < proj.objs.length; i++) {
        const o = proj.objs[i];
        if (!o) continue;
        const isPlayer = (o.key === 'player') || (String(o.kind) === 'ready' && String(o.key) === 'player')
          || /player|لاعب/i.test(String(o.name || '')) && (o.kind === 'ready' || o.kind === 'sobj');
        if (isPlayer) {
          // لو المستخدم عدّل الشكل في المشهد (edited + مش مجرد افتراضي) نحتفظ بالتعديل
          const userEdited = !!(o.edited && o.vis && o.vis.kind);
          o.useCurrentPlayer = !userEdited;
          o.playerRole = 'player';
          playerObjs.push({ id: o.id, name: o.name, useCurrentPlayer: o.useCurrentPlayer });
        }
      }

      // 4) كاميرات المشهد
      const cams = (proj.objs || []).filter(function (o) {
        if (!o) return false;
        const n = String(o.name || o.id || '').toLowerCase();
        const t = String(o.type || o.kind || '').toLowerCase();
        return t === 'camera' || t.indexOf('cam') >= 0 || n.indexOf('كاميرا') >= 0 || n.indexOf('camera') >= 0 || n.indexOf('cam') >= 0;
      });

      // 5) ملخص العالم المحقون (عشان أي محمّل يلاقي العالم فوق حتى لو ما قرأش project)
      const worldInject = {
        len: proj.len,
        zoom: proj.zoom,
        world: proj.world,
        objCount: proj.objs.length,
        animCount: proj.anims.length,
        mediaCount: proj.mediaFiles.length,
        hudCount: proj.hud.length,
        placesCount: proj.places.length,
        groupsCount: (proj.groups && proj.groups.length) || 0,
        hasCamera: cams.length > 0,
        playerObjects: playerObjs
      };

      const payload = {
        hawaParamScene: 1,
        hawaScene: true,
        kind: 'scene',
        mediaKind: 'scene',
        fileType: 'hawa-scene',
        version: 256,
        name: String(proj.name || 'مشهد Hawa'),
        exportedAt: new Date().toISOString(),
        source: 'hawa-video',
        // حقن العالم: الملف نفسه = عالم Hawa Video كامل
        injectWorld: true,
        worldInject: worldInject,
        // شخصية اللعب عند التشغيل = شخصية اللاعب الحالية في المحرك
        // (مش شكل ثابت من ملف). التعديل فقط لو المستخدم طلب/عدّل الشخصية في المشهد.
        playerCharacter: {
          mode: 'currentPlayer',
          note: 'تظهر بشخصية اللاعب الحالية في اللعب. لو اتعملت تعديلات على الشخصية في مشهد الفيديو تُحترم.',
          objects: playerObjs
        },
        playerCamera: cams.length
          ? { mode: 'link', objectId: cams[0].id, objectName: cams[0].name || cams[0].id, asPlayerCamera: true }
          : { mode: 'auto', asPlayerCamera: true },
        linkMode: 'flexible',
        // المشروع كامل محقون
        project: proj,
        // نسخة مسطّحة للعالم لتسهيل التحميل
        world: proj.world,
        objs: proj.objs,
        anims: proj.anims,
        mediaFiles: proj.mediaFiles,
        hud: proj.hud,
        places: proj.places,
        groups: proj.groups,
        len: proj.len,
        paramHints: {
          sceneFile: 'هذا الملف = عالم Hawa Video كامل محقون. ارفعه في بارامتر رفع المشهد.',
          animation: 'الأنيميشنات مضمّنة بنصها الكامل داخل anims[].text',
          player: 'شخصية اللعب = شخصية اللاعب الحالية، إلا لو عدّلت الشخصية في مشهد الفيديو.',
          camera: 'كاميرا المشهد تُربط ككاميرا لاعب عند التشغيل عند التوفر.'
        }
      };

      // كل الملفات والوسائط تتصدر كاملة (بدون اختصار)
      const text = JSON.stringify(payload);

      const safeName = String(proj.name || 'hawa-scene').replace(/[^\w\u0600-\u06FF\-]+/g, '_').slice(0, 48) || 'hawa-scene';
      // اسم ثابت الامتداد عشان بارامتر المشهد وملفاتي يتعرفوا بالاسم + المحتوى
      const fname = safeName + '.hawa-scene.json';
      downloadText(text, fname, { silent: true });

      // سجّل في ملفاتي مباشرة (kind=scene) عشان بارامتر رفع المشهد يلاقيه من غير إعادة رفع
      try {
        const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(text);
        const entry = addMediaFile(fname, 'application/json', dataUrl);
        if (entry) {
          entry.kind = 'scene';
          entry.mediaKind = 'scene';
          if (entry.id) tip('📁 اتضاف لملفاتي كمشهد · media:' + entry.id);
        }
      } catch (me) { console.warn('register scene media', me); }

      const kb = Math.round((text.length * 2) / 1024);
      tip('📄 اتحمّل «' + fname + '» · عالم محقون: ' + worldInject.objCount + ' كائن · ' + worldInject.animCount + ' أنيميشن · ' + worldInject.mediaCount + ' ملف' + (kb > 0 ? ' · ~' + kb + 'KB' : '') + ' · متوافق مع بارامتر رفع المشهد');
    } catch (e) {
      console.warn(e);
      tip('⚠ فشل تصدير الملف البارمتري: ' + (e && e.message || e));
    }
  }

  // بصمة المشروع للمقارنة: من غير وقت التشغيل (عشان التشغيل ما يعملش حفظ كل ثانية)
  function fingerprint(p) {
    const x = serializeProject(p);
    if (x.ui) x.ui.t = 0;
    return JSON.stringify(x);
  }
  let autoLast = null;
  // كل ثانية: لو المشروع اتغيّر بأي طريقة (حتى لو نسينا نعمل touch) بيتحفظ
  function autoSaveTick() {
    if (!cur || !isActive() || st.playing || st.recording) return;
    const fp = fingerprint(cur);
    if (autoLast !== null && fp !== autoLast) touch();
    autoLast = fp;
  }
  HV.exportAll = function () { return projects.map(serializeProject); };
  HV.importAll = function (list) {
    projects = Array.isArray(list) ? JSON.parse(JSON.stringify(list)) : [];
    for (const p of projects) {
      if (!p.objs || !p.objs.length) p.objs = mkProject(p.name).objs;
      if (!p.zoom) p.zoom = 80;
      if (!p.len) p.len = MIN_LEN;
      if (!Array.isArray(p.delSrc)) p.delSrc = [];
      if (!p.world || typeof p.world !== 'object') p.world = { atmos: null };
      if (!Array.isArray(p.hud)) p.hud = [];
      if (!Array.isArray(p.places)) p.places = [];
      if (!p.nid) p.nid = p.objs.length;
      if (!Array.isArray(p.anims)) p.anims = [];
      if (!Array.isArray(p.fxFiles)) p.fxFiles = [];
      if (!Array.isArray(p.mediaFiles)) p.mediaFiles = [];
      if (!Array.isArray(p.animFolders) || !p.animFolders.length) p.animFolders = ['عام'];
      for (const a of p.anims) if (p.animFolders.indexOf(a.folder) < 0) p.animFolders.push(a.folder);
      for (const o of p.objs) {
        if (!o.track) o.track = [];
        if (!o.layers) o.layers = [];
        o.layers.forEach(L => { L.tl = +L.tl || 0; });
        if (Array.isArray(o.tl) && o.tl.length) o.tl = o.tl.map(c => ({ id: String(c.id || ('T' + uid())), name: String(c.name || 'طبقة'), track: Array.isArray(c.track) ? c.track : [] }));
        else delete o.tl;
        o.act = (o.act && o.tl && o.act <= o.tl.length) ? o.act : 0;
        o.lockK = !!o.lockK;
        o.tpFrom = o.tpFrom == null ? null : +o.tpFrom;
        if (!o.basePose) o.basePose = null;
        if (o.armed === undefined) o.armed = true;
        if (!o.mode) o.mode = 'global';
        if (o.lt == null) o.lt = 0;
        if (o.edited === undefined) o.edited = true;
        if (o.src === undefined) o.src = null;
        if (o.color === undefined) o.color = null;
      }
      ensureGroups(p);
    }
    // المشروع المفتوح لازم يتربط بالنسخة الجديدة من القائمة، وإلا التعديلات بتروح لنسخة مفصولة وما بتتحفظش
    if (cur) {
      const found = projects.find(p => p.id === cur.id);
      if (!found) closeProject(); else cur = found;
    }
    if (cur && stage) { applyWorld(); syncGroups(); }
    renderDock(); if (isActive()) { renderTL(); }
  };
  HV.version = 2;
  // مدخل تشخيص للاختبار فقط (قراءة)
  HV.debug = {
    get cur() { return cur; }, st: st, get stage() { return stage; },
    setT: function (t) { setT(t); }, renderPaneNow: function () { renderPane(); }, autoFileName: function (n, k) { return autoFileName(n, k); }, markEdit: function (o) { markEdit(o); }, togglePlay: function () { togglePlay(); }, isRec: function () { return !!st.recording; }, isPlaying: function () { return !!st.playing; }, selKeyAt: function (oid, t) { const o = oById(oid); const k = o && TR(o).find(x => Math.abs(x.t - t) < .0005); st.selKey = k ? { oid: oid, k: k } : null; return !!k; }, delSelKey: function () { return deleteSelectedKey(); }, setDockW: function (w) { setDockW(w, true); }, layoutPrefs: function () { return LAYOUT; }, redNear: function (o, t) { return redNear(o, t); }, bakeRec: function () { bakeRec(); }, recWindow: function () { return recWindow(); },
    gzPartOf: function (gz) { return gzPartOf(gz); }, ringAngle: function (e, c, B) { return ringAngle(e, c, B); }, ringBasis: function (n) { return ringBasis(n); },
    gzHoverUpdate: function (e) { gzHoverUpdate(e); }, evalObjects: function () { evalObjects(); },
    exportVideo: function () { exportVideo(); }, geoOf: function (id) { return captureGeo(VB.liveMesh(id)); }, syncGroups: function () { syncGroups(); }, syncBase: function (p) { syncBase(p); }, keyNow: function (o) { keyNow(o); }, isExporting: function () { return !!exportJob; }, playerLoaded: function () { return !!PLAYER_DEF; }, lastExportTicks: function () { return lastExportTicks; }, playerCode: function () { return PLAYER_DEF ? PLAYER_DEF.code.length : 0; }, rememberBuildView: function () { rememberBuildView(); }, restoreBuildView: function () { restoreBuildView(); }, startRec: function () { startRec(); }, finishRec: function () { finishRec(); },
    pick: function (x, y) { if (!stage) return null; return pickAt({ clientX: x, clientY: y }); },
    vh: { get h() { return VH; }, describe: vhDescribe, keys: vhKeys },
    count: function () { return projects.length; },
    timeOf: timeOf, animInfo: animInfo, animAt: animAt, putKey: putKey, syncBase: syncBase,
    delObjs: function (ids) { deleteObjs(ids); }, worldAt: worldAt, worldName: worldName, lerpOrb: lerpOrb, easeInOut: easeInOut, flyTo: flyTo, stepFly: stepFly, getOrb: function () { return st.orb; }, getFly: function () { return st.flight; }, setOrb: function (o) { st.orb = Object.assign({}, o); }, mkProject: mkProject, setProjects: function (l) { projects = l; }, setCur: function (p) { cur = p; }
  };

  /* ---------- بناء الواجهة ---------- */
  function buildDom() {
    const host = $('#hvStage');
    if (!host || host.dataset.built) return;
    host.dataset.built = '1';
    host.innerHTML = `
      <div class="hv-view">
        <canvas id="hvCv"></canvas>
        <div class="hv-toolbar" id="hvStageTools">
          <div class="hv-seg hv-seg-util">
            <button type="button" class="hv-btn" id="hvUndo" title="تراجع (Ctrl+Z)" disabled>↶ تراجع</button>
            <button type="button" class="hv-btn" id="hvRedo" title="تقديم (Ctrl+Y)" disabled>↷ تقديم</button>
            <button type="button" class="hv-btn" id="hvExport" title="تصدير المشهد كفيديو">🎬 تصدير فيديو</button>
            <button type="button" class="hv-btn" id="hvFocus" title="تركيز على المحدد">🎯</button>
            <button type="button" class="hv-btn" id="hvViewCam" title="اعرض المشهد من عين الكاميرا">👁</button>
            <button type="button" class="hv-btn" id="hvResetView" title="رجوع للمنظور الأساسي">↺</button>
            <button type="button" class="hv-btn" id="hvMoveSpd" title="سرعة تحرك الباني / الطيران (WASD و Space)">🐇 سرعة 1×</button>
            
            <button type="button" class="hv-btn" id="hvMuteMain" title="كتم / تشغيل الصوت">🔊</button>
            <input type="range" id="hvVolMain" min="0" max="1" step="0.05" value="1" title="مستوى الصوت" style="width:64px;accent-color:#2de2c4">
            <button type="button" class="hv-btn on" id="hvGhostSnapOn" title="عدم الاختراق: الجوست يقف فوق الكائنات">⬆ عدم اختراق</button>
            <button type="button" class="hv-btn" id="hvGhostSnapOff" title="تفعيل الاختراق: الجوست على مستوى الأرض">⬇ تفعيل اختراق</button>
          </div>
        </div>
        <!-- أدوات التحويل: تظهر فقط عند تحديد كائن · يمين وسط المسرح -->
        <div class="hv-xf-panel" id="hvXfPanel" hidden>
          <div class="hv-xf-title">أدوات الكائن</div>
          <div class="hv-xf-grid" id="hvGm">
            <button type="button" class="hv-xf-btn on" data-gm="move" title="نقل (Shift = طلوع/نزول)"><span class="hv-xf-ico">✥</span><span>نقل</span></button>
            <button type="button" class="hv-xf-btn" data-gm="rotate" title="تدوير"><span class="hv-xf-ico">⟳</span><span>دوران</span></button>
            <button type="button" class="hv-xf-btn" data-gm="scale" title="حجم"><span class="hv-xf-ico">⤢</span><span>حجم</span></button>
            <button type="button" class="hv-xf-btn hv-xf-dup" id="hvDupObj" title="نسخ الكائن المحدد"><span class="hv-xf-ico">⧉</span><span>نسخ</span></button>
            <button type="button" class="hv-xf-btn hv-xf-desel" id="hvDeselect" title="إلغاء التحديد (Esc)"><span class="hv-xf-ico">✕</span><span>إلغاء</span></button>
          </div>
        </div>
        <div class="hv-arrow-stack" id="hvArrowStack">
          <button type="button" class="hv-pane-arrow" id="hvScnArrow" title="اخفاء / اظهار قائمة المشهد">›</button>
          <button type="button" class="hv-cam-arrow" id="hvCamArrow" title="إظهار / إخفاء ما تراه الكاميرا">📷</button>
        </div>
        <div class="hv-scenes" id="hvScenes"></div>
        <div class="hv-pip" id="hvPipBox" title="اسحبها لأي مكان في المسرح · دبل كليك للرجوع للمكان الأصلي">
          <button type="button" class="hv-pip-hide" id="hvPipHide" title="إخفاء / إظهار ما تراه الكاميرا">‹</button>
          <canvas id="hvPip"></canvas><span>ما تراه الكاميرا</span>
        </div>
        <button type="button" class="hv-pip-tab" id="hvPipTab" hidden title="إظهار ما تراه الكاميرا">📷 ›</button>
        <div class="hv-marq" id="hvMarq" hidden></div>
        <div class="hv-hint" id="hvHint"></div>
        <div class="hv-pw" id="hvPw" hidden>
          <div class="hv-pw-head" id="hvPwHead">
            <button type="button" class="hv-btn hv-pw-back" id="hvPwBack" title="رجوع للمحرر (Esc)">⟵ رجوع</button><span class="hv-pw-ttl">تشغيل المشهد</span>
            <span class="hv-pw-cam">📷 عين الكاميرا</span>
            <button type="button" class="hv-pw-x" id="hvPwClose" title="إغلاق">✕</button>
          </div>
          <div class="hv-pw-screen">
            <canvas id="hvPwCv"></canvas>
            <div class="hv-pw-badge" id="hvPwBadge">■ STOP</div>
          </div>
          <div class="hv-pw-bar">
            <button type="button" class="hv-btn" id="hvPwRew" title="رجوع للبداية">⏮</button>
            <button type="button" class="hv-btn pri" id="hvPwPlay" title="تشغيل / إيقاف">▶</button>
            <button type="button" class="hv-btn" id="hvPwStop" title="إيقاف ورجوع للبداية">■</button>
            <button type="button" class="hv-btn" id="hvPwLoop" title="تكرار">🔁</button>
            <button type="button" class="hv-btn" id="hvPwMute" title="كتم / تشغيل الصوت">🔊</button>
            <input type="range" id="hvPwVol" class="hv-pw-vol" min="0" max="1" step="0.05" value="1" title="مستوى الصوت">
            <button type="button" class="hv-btn danger" id="hvPwCancel" title="إلغاء: وقف التشغيل والصوت وارجع للمحرر">✖ إلغاء</button>
            <span class="hv-pw-time" id="hvPwTime">00:00.00 / 00:10.00</span>
          </div>
          <div class="hv-pw-track"><input type="range" id="hvPwSeek" min="0" max="10" step="0.01" value="0" title="الشريط الزمني"></div>
        </div>
        <div class="hv-empty" id="hvEmpty"><b>Hawa Video</b></div>
      </div>
      <div id="hvTL">
        <div class="hv-tl-grip" id="hvTlGrip" title="اسحب لأعلى / لأسفل: تكبير أو تصغير نافذة الزمن والطبقات (دبل كليك للرجوع)"><i></i></div>
        <div class="hv-tl-bar">
          <div class="hv-tl-views">
            <button type="button" class="hv-btn" id="hvViewAll" title="عرض كل الصفوف (عام)">🌐 عام</button>
            <button type="button" class="hv-btn" id="hvViewPriv" title="عرض صفوف الكائن المحدد بس (خاص)">🔒 خاص</button>
            <button type="button" class="hv-btn" id="hvViewPick" title="خاص محدد: علّم الكائنات اللي تظهر في الشريط">☑ خاص محدد</button>
            <button type="button" class="hv-btn" id="hvPwOpen" title="تشغيل المشهد بشاشة كاملة من عين الكاميرا">🎬 تشغيل المشهد</button>
          </div>
          <span class="hv-sep" style="width:6px"></span>
          <button type="button" class="hv-btn" id="hvRew" title="رجوع للبداية">⏮</button>
          <button type="button" class="hv-btn" id="hvPlay" title="تشغيل / إيقاف">▶</button>
          <button type="button" class="hv-btn hv-rec" id="hvRec" title="ريكورد — الوقت واقف، كل تغيير نقطة حمرا (R)">●</button>
          <button type="button" class="hv-btn" id="hvExportAnim" title="تصدير أنيميشن: لازم وضع «🔒 خاص» (جنب خاص محدد) + كائن محدد · يصدر ملف كائن برمجي + ملف أنيميشن">📦 تصدير أنيميشن</button>
          <span class="hv-sep" style="width:8px"></span>
          <button type="button" class="hv-btn hv-keyadd" id="hvKey" title="إضافة key frame للمحدد (K): الحركة اللي بعده بتبقى تدريجي">➕ key frame</button>
          <button type="button" class="hv-btn danger" id="hvDelKey" title="حذف: الكي أو الحركة المحددة، ولو مفيش الكائن المحدد">🗑 حذف</button>
          <button type="button" class="hv-btn on" id="hvFrustTog" title="اظهار / اخفاء زوايا رؤية الكاميرا (الشبكة)">🔲 زوايا الكاميرا</button>
          <span class="hv-time" id="hvTime">0.00 / 10.00 ث</span>
          <button type="button" class="hv-btn" id="hvLoop" title="تكرار التشغيل">🔁</button>
          <label class="hv-muted" style="display:inline-flex;align-items:center;gap:4px" title="سرعة التشغيل">⚡
            <select class="hv-input" id="hvRate" style="width:64px;min-width:0;padding:2px 4px">
              <option value="0.25">0.25×</option>
              <option value="0.5">0.5×</option>
              <option value="1" selected>1×</option>
              <option value="1.5">1.5×</option>
              <option value="2">2×</option>
              <option value="3">3×</option>
              <option value="4">4×</option>
            </select>
          </label>
          <label class="hv-muted" style="display:inline-flex;align-items:center;gap:4px">المدة <input class="hv-input num" id="hvLen" type="number" min="10" max="600" value="10"> ث</label>
          <span class="hv-zoom">
            <button type="button" class="hv-btn" id="hvZm" title="تضييق الزمن">−</button>
            <input type="range" id="hvZoomV" min="4" max="600" step="0.5" value="80" title="زوم الزمن (أو عجلة الماوس فوق الطبقات)">
            <button type="button" class="hv-btn" id="hvZp" title="توسيع الزمن">＋</button>
          </span>
          <button type="button" class="hv-btn" id="hvMode" title="عرض كل الصفوف مع بعض أو خط واحد">🎞 كل الصفوف</button>
        </div>
        <div class="hv-tl-scroll" id="hvScroll">
          <div class="hv-tl-inner" id="hvInner">
            <div class="hv-ruler-row"><div class="hv-rl">الزمن (ث)<i class="hv-lw-grip" id="hvLwGrip" title="اسحب لتوسيع عمود الأسماء (دبل كليك للرجوع)"></i></div><div class="hv-ruler" id="hvRuler"></div></div>
            <div id="hvRows"></div>
            <div class="hv-head-line" id="hvHead"></div>
          </div>
        </div>
      </div>
      <input type="file" id="hvAnimUp" accept=".json,.txt,application/json,text/plain" hidden>`;
    const gm = $('#hvGm'); if (gm) gm.querySelectorAll('[data-gm]').forEach(b => b.classList.toggle('on', b.dataset.gm === st.gmode));
    const dock = $('#videoP');
    if (dock) dock.innerHTML = '';
    // مقبض عرض القائمة اليسار: عمود مستقل في شبكة الصفحة (بيظهر بس وقت Hawa Video)
    const app = document.getElementById('app');
    if (app && !document.getElementById('hvDockGrip')) {
      const sp = document.createElement('div');
      sp.id = 'hvDockGrip'; sp.className = 'hv-split-v';
      sp.title = 'اسحب يمين / شمال لتكبير أو تصغير القائمة (دبل كليك للرجوع)';
      sp.innerHTML = '<i></i>';
      app.appendChild(sp);
    }
    if (!document.getElementById('hvDockArrow')) {
      const da = document.createElement('button');
      da.type = 'button'; da.id = 'hvDockArrow'; da.className = 'hv-dock-arrow';
      da.title = 'اخفاء / اظهار قائمة الأقسام (بترجع بنفس العرض)'; da.textContent = '‹';
      document.body.appendChild(da);
    }
    const up = $('#hvAnimUp');
    if (up) up.addEventListener('change', () => {
      const f = up.files && up.files[0];
      up.value = '';
      if (!f || !cur) return;
      const rd = new FileReader();
      rd.onload = () => {
        const base = String(f.name || 'حركة').replace(/\.(json|txt)$/i, '');
        const folder = st.animFolderSel && cur.animFolders.indexOf(st.animFolderSel) >= 0 ? st.animFolderSel : cur.animFolders[0];
        let raw = String(rd.result || '');
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (_) {}
        if (applyParamPeriodFile(parsed)) { renderPane(); return; }
        const norm = normalizeAnimJson(parsed);
        const list = (norm && norm._multi) ? norm._multi : (norm ? [norm] : null);
        if (list && list.length) {
          let n = 0;
          for (let i = 0; i < list.length; i++) {
            const item = list[i];
            // احفظ بالشكل الرسمي عشان ما يتكسرش بعدين
            const text = JSON.stringify({
              name: item.name || (base + (list.length > 1 ? ' ' + (i + 1) : '')),
              duration: item.duration || 2,
              color: item.color || null,
              step: !!item.step,
              keys: item.keys || [],
              params: item.params || undefined,
              type: item.type,
              code: item.code
            }, null, 2);
            const an = createAnim(item.name || (base + (list.length > 1 ? ' ' + (i + 1) : '')), text, folder);
            if (animInfo(an)) n++;
          }
          tip(n ? '📂 اتحمّل ' + n + ' حركة (اتحوّل لفورمات Hawa)' : '⚠ الملف اتحمّل بس مفيش keys صالحة');
          renderPane();
          return;
        }
        const an = createAnim(base, raw, folder);
        if (!animInfo(an)) tip('⚠ الملف اتحمّل بس الـ JSON فيه غلطة أو مش مدعوم — افتحه وصلّحه');
        else tip('📂 اتحمّل: ' + an.name);
        renderPane();
      };
      rd.readAsText(f);
    });
    bindTL(); bindControls(); bindDock(); bindRail(); bindPip(); bindLayoutGrips(); bindAnimKeys(); bindPanelArrows();
  }

  function startLoop() {
    requestAnimationFrame(frame);
    setInterval(() => {
      if (!isActive()) return;
      const sig = sobjList().map(d => d.id + ':' + d.name).join('|');
      if (sig !== startLoop._sig) { startLoop._sig = sig; if (st.pane === 'sobj' || st.pane === 'coords') renderPane(); }
      if (st.pane === 'coords' && st.playing) renderPane(true);
    }, 200);
  }
  // تعريف اللاعب الرسمي: بيتحمّل مرة واحدة، ولو اتأخر الشكل بيتحدّث تلقائي
  function loadPlayer() {
    if (typeof fetch !== 'function') return;
    fetch(PLAYER_FILE, { cache: 'no-store' })
      .then(r => (r.ok ? r.text() : ''))
      .catch(() => '')
      .then(code => code || (typeof window.OFFICIAL_PLAYER_CODE === 'string' ? window.OFFICIAL_PLAYER_CODE : ''))
      .then(code => {
        if (!code) return;
        PLAYER_DEF = { id: 'hawa_video_player', name: 'اللاعب', code: code };
        if (cur && stage) syncGroups();
        // لو اللوبي شغال بدون الشخصية الرسمية، أعد بناءه بالشكل الحقيقي
        if (!cur && stage && stage.active) { try { stopLobby(); startLobby(); } catch (_) {} }
      })
      .catch(() => {});
  }

  /* ---------- ظبط الدنيا: الجو والوقت من اليوم ----------
     t = 0..1 (0 ليل، .25 شروق، .5 ظهر، .75 غروب) */
  const SKY = [
    // t,    سماء,      إضاءة سماء, إضاءة أرض, لون الأرض
    [0.00, '#070b18', '#1d2a4a', '#0a0d16', '#1c2a22'],
    [0.22, '#2b2f55', '#6d70a6', '#2a2330', '#3b4a36'],
    [0.50, '#7fb8e8', '#dbeafe', '#334155', '#56694f'],
    [0.78, '#5a3b5e', '#e8a27a', '#3a2a2e', '#4a4a3a'],
    [1.00, '#070b18', '#1d2a4a', '#0a0d16', '#1c2a22']
  ];
  function hexRgb(h) { const n = parseInt(String(h).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mixHex(a, b, k) {
    const A = hexRgb(a), B = hexRgb(b);
    return '#' + [0, 1, 2].map(i => Math.round(A[i] + (B[i] - A[i]) * k).toString(16).padStart(2, '0')).join('');
  }
  function worldAt(t) {
    t = clamp(+t || 0, 0, 1);
    let i = 0;
    while (i < SKY.length - 2 && t > SKY[i + 1][0]) i++;
    const a = SKY[i], b = SKY[i + 1];
    const k = clamp((t - a[0]) / Math.max(1e-6, b[0] - a[0]), 0, 1);
    return {
      sky: mixHex(a[1], b[1], k), hemiSky: mixHex(a[2], b[2], k), hemiGround: mixHex(a[3], b[3], k),
      ground: mixHex(a[4], b[4], k)
    };
  }
  function worldName(t) { return t < 0.12 || t > 0.9 ? 'ليل' : t < 0.36 ? 'فجر' : t < 0.64 ? 'ظهر' : 'غروب'; }
  function hhmm(t) {
    const h = Math.floor(clamp(+t || 0, 0, 1) * 24), m = Math.floor((clamp(+t || 0, 0, 1) * 24 - h) * 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }
  /* ---------- جو العالم: من لقطة البناء (السماء + الضباب + الإضاءة) ---------- */
  const DEFAULT_ATMOS = { bg: '#0e1726', fog: null, hemiSky: '#cfe3ff', hemiGround: '#3a3f4a', hemiIntensity: 0.9 };
  function atmosOf() { return (cur && cur.world && cur.world.atmos) || DEFAULT_ATMOS; }
  function applyWorld() {
    if (!stage || !cur || !stage.scene || typeof THREE === 'undefined') return;
    const A = atmosOf();
    stage.scene.background = new THREE.Color(A.bg);
    stage.scene.fog = A.fog ? new THREE.Fog(A.fog.color, A.fog.near, A.fog.far) : null;
    if (stage.hemi) { stage.hemi.color.set(A.hemiSky); stage.hemi.groundColor.set(A.hemiGround); stage.hemi.intensity = +A.hemiIntensity || 1; }
    if (stage.ground && stage.ground.material) stage.ground.material.color.set(A.hemiGround);
    if (stage.grid) stage.grid.visible = true;
  }
  /* ---------- لوبي قائمة المشاريع: شخصية المحرك في النص تتنفس + كاميرا بتلف حولها ---------- */
  let _lobby = null; // { root, yaw, t0 }
  function stopLobby() {
    if (!_lobby) return;
    try {
      if (stage && stage.scene && _lobby.root) stage.scene.remove(_lobby.root);
    } catch (_) {}
    _lobby = null;
  }
  function startLobby() {
    if (!stage || !stage.scene || typeof THREE === 'undefined') return;
    if (cur) return;
    stopLobby();
    const root = new THREE.Group();
    root.name = 'hvLobby';
    // شخصية المحرك الرسمية
    let body = null;
    try {
      if (PLAYER_DEF) body = safeSobj(PLAYER_DEF);
    } catch (_) { body = null; }
    if (body) {
      root.add(body);
    } else {
      // بديل بسيط لحد ما الشخصية تتحمّل
      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.35, 0.9, 6, 12),
        new THREE.MeshStandardMaterial({ color: '#5b8def', roughness: 0.55, metalness: 0.1 })
      );
      torso.position.y = 1.1;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 12),
        new THREE.MeshStandardMaterial({ color: '#e8c4a8', roughness: 0.7 })
      );
      head.position.y = 1.95;
      root.add(torso, head);
    }
    root.position.set(0, 0, 0);
    stage.scene.add(root);
    _lobby = { root: root, yaw: 0.35, t0: performance.now(), baseY: 0 };
    // كاميرا تبدأ من زاوية لطيفة
    if (stage.ecam) {
      const dist = 5.2, pitch = 0.22;
      stage.ecam.position.set(Math.sin(_lobby.yaw) * dist, 1.55 + Math.sin(pitch) * 2.2, Math.cos(_lobby.yaw) * dist);
      stage.ecam.lookAt(0, 1.2, 0);
    }
    // لو الشخصية لسه بتتحمّل، نحاول تاني بعد شوية
    if (!PLAYER_DEF) {
      setTimeout(() => { if (!cur && !_lobby) startLobby(); else if (!cur && _lobby && !PLAYER_DEF) { /* wait */ } else if (!cur && _lobby && PLAYER_DEF) { stopLobby(); startLobby(); } }, 800);
    }
  }
  function tickLobby(now) {
    if (!_lobby || !stage || cur) return;
    const t = ((now || performance.now()) - _lobby.t0) / 1000;
    // تنفس خفيف: ارتفاع بسيط + توسّع صدر
    const breath = Math.sin(t * 1.55) * 0.035;
    if (_lobby.root) {
      _lobby.root.position.y = breath;
      _lobby.root.scale.set(1, 1 + breath * 0.35, 1);
    }
    // الكاميرا تلف حول الشخصية فقط
    _lobby.yaw += 0.28 * (1 / 60); // ~ ثابت تقريباً مع 60fps؛ نعدّل بالوقت
    // استخدم زمن مطلق لدوران سلس
    const yaw = 0.22 * t;
    const dist = 5.2;
    const height = 1.55 + Math.sin(t * 0.35) * 0.12;
    if (stage.ecam) {
      stage.ecam.position.set(Math.sin(yaw) * dist, height, Math.cos(yaw) * dist);
      stage.ecam.lookAt(0, 1.15 + breath, 0);
    }
  }

  // لما ترجع لقائمة المشاريع: مفيش عالم من المشروع — أرض خضرا بس
  function applyBlankWorld() {
    if (!stage || !stage.scene || typeof THREE === 'undefined') return;
    stage.scene.background = new THREE.Color('#0d1626');
    stage.scene.fog = null;
    if (stage.ground && stage.ground.material) stage.ground.material.color.set('#3f8f3a');
    if (stage.grid) stage.grid.visible = false;
    if (stage.gizmo) stage.gizmo.visible = false;
    if (stage.hemi) { stage.hemi.color.set('#ffffff'); stage.hemi.groundColor.set('#334155'); stage.hemi.intensity = 1.15; }
  }
  function atmosPaneHtml() {
    const A = atmosOf();
    const sw = c => `<i style="display:inline-block;width:16px;height:16px;border-radius:4px;background:${c};vertical-align:middle;border:1px solid rgba(255,255,255,.2)"></i>`;
    return `<div class="hv-cat">🌍 جو العالم = جو البناء (آخر لقطة)</div>`

      + `<div class="hv-row-item"><span>🌤</span><b>السماء ${sw(A.bg)}</b></div>`
      + `<div class="hv-row-item"><span>🌫</span><b>الضباب ${A.fog ? sw(A.fog.color) + ' من ' + A.fog.near + ' لـ ' + A.fog.far : 'مفيش'}</b></div>`
      + `<div class="hv-row-item"><span>💡</span><b>الإضاءة ${sw(A.hemiSky)} ${sw(A.hemiGround)} شدة ${(+A.hemiIntensity || 0).toFixed(2)}</b></div>`
      + `<div class="hv-bar" style="margin-top:6px"><button type="button" class="hv-btn pri" data-a="atmosSync">🔄 خد لقطة جديدة من البناء</button></div>`;
  }

  /* ---------- HUD: عناصر فوق المشهد بتتغيّر تلقائي من أي كائن أو الكاميرا ---------- */
  // free = حر جدًا: نص/رموز/إيموجي + صورة أو فيديو في نفس العنصر (تتبدل من الكود أو من الإعدادات)
  const HUD_TYPES = { free: '✨ حر (نص/صورة/فيديو)', text: '🔤 نص', bar: '📊 شريط', image: '🖼 صورة', video: '🎬 فيديو', audio: '🔊 صوت' };
  const HUD_PROPS_OBJ = [['x', 'الموضع X'], ['y', 'الارتفاع Y'], ['z', 'الموضع Z'], ['rotY', 'الدوران حول Y'], ['scale', 'متوسط الحجم'], ['dist', 'المسافة من الكاميرا'], ['glow', 'التوهج (من الحركات)']];
  const HUD_PROPS_CAM = [['x', 'الكاميرا X'], ['y', 'الكاميرا Y'], ['z', 'الكاميرا Z'], ['yaw', 'اتجاه الكاميرا'], ['pitch', 'ميل الكاميرا']];
  function hudProps(src) { return src === 'cam' ? HUD_PROPS_CAM : HUD_PROPS_OBJ; }
  function hudValue(src, prop) {
    if (src === 'cam') {
      const e = camEye();
      if (prop === 'x') return e[0];
      if (prop === 'y') return e[1];
      if (prop === 'z') return e[2];
      if (prop === 'yaw') return st.orb.yaw * R2D;
      if (prop === 'pitch') return st.orb.pitch * R2D;
      return 0;
    }
    const o = oById(src); if (!o) return 0;
    switch (prop) {
      case 'x': return o.pos[0];
      case 'y': return o.pos[1];
      case 'z': return o.pos[2];
      case 'rotY': return o.rot[1];
      case 'scale': return (o.scl[0] + o.scl[1] + o.scl[2]) / 3;
      case 'dist': { const e = camEye(); return Math.hypot(o.pos[0] - e[0], o.pos[1] - e[1], o.pos[2] - e[2]); }
      case 'glow': { const a = o.layers && o.layers.length ? animAt(o, timeOf(o)) : null; return a && a.gl.length ? Math.max.apply(null, a.gl.map(x => x.glow)) : 0; }
    }
    return 0;
  }
  // HUD الوسائط (فيديو/صورة من الأنيميشن) على عدسة الكاميرا فقط — مش فوق قائمة المشهد/المحرر
  // main = مصدر الصوت (واحد بس عشان ما يهنجش)
  const HUD_HOSTS = [
    { sel: '#hvPipBox', main: true, cls: 'mini' },
    { sel: '#hvPw .hv-pw-screen', main: false, cls: 'mid' }
  ];
  // طبقة إضافية اختيارية على المسرح للنص فقط (من غير فيديو ثقيل) — تتعاد في renderHudLive
  HUD_HOSTS.forEach(H => { H.layer = null; H.els = new Map(); });
  // ملف وسائط: مشروع البناء أولاً (نفس ملفاتي)، وبعدين بقايا مشروع الفيديو
  function mediaOf(id) {
    if (id == null || id === '') return null;
    const key = String(id);
    const pure = key.indexOf('media:') === 0 ? key.slice(6) : key;
    const S = buildState();
    if (S && S.media) {
      if (S.media[pure]) {
        const m = S.media[pure];
        return { id: pure, name: m.name || pure, mime: m.mime || '', kind: m.kind || mediaKindFrom(m.mime, m.name), data: m.data || '' };
      }
      for (const mid of Object.keys(S.media)) {
        const m = S.media[mid];
        if (m && (m.name === pure || m.name === key)) {
          return { id: mid, name: m.name || mid, mime: m.mime || '', kind: m.kind || mediaKindFrom(m.mime, m.name), data: m.data || '' };
        }
      }
    }
    if (cur && Array.isArray(cur.mediaFiles)) {
      const m = cur.mediaFiles.find(x => x.id === pure || x.id === key || x.name === pure || x.name === key);
      if (m) return m;
    }
    try {
      if (VB.media) {
        const hit = VB.media().find(m => m.id === pure || m.id === key || m.name === pure);
        if (hit) return hit;
      }
    } catch (_) {}
    return null;
  }
  // تحكم الـ HUD من كود الحركات: كل فريم الكود بيكتب أوامره هنا، والتحديث بيطبقها
  let hudLive = new Map(); // id أو name → { show?, text?, mid?, data? }
  function hudFind(key) {
    if (!cur || !Array.isArray(cur.hud)) return null;
    const s = String(key == null ? '' : key).trim();
    return cur.hud.find(h => h.id === s || h.name === s) || null;
  }
  function clearHudLive() { hudLive = new Map(); }
  function ensureHudLayer(H) {
    const host = $(H.sel); if (!host) return null;
    if (!H.layer || H.layer.parentNode !== host) {
      if (H.layer) H.layer.remove();
      H.layer = document.createElement('div');
      H.layer.className = 'hv-hud' + (H.cls ? ' ' + H.cls : '');
      host.appendChild(H.layer);
      H.els = new Map(); // الطبقة اتعملت من جديد، فالعناصر لازم تتبني تاني
    }
    return H.layer;
  }
  function buildHudEl(h, main) {
    const rec = { sig: '', root: document.createElement('div'), el: null, txt: null, img: null, vid: null };
    rec.root.className = 'hv-hud-el' + (h.type === 'free' ? ' hv-hud-free' : '');
    rec.root.style.cssText = 'left:' + (h.x != null ? h.x : 4) + '%;top:' + (h.y != null ? h.y : 4) + '%;width:' + (h.w != null ? h.w : 20) + '%;height:' + (h.h != null ? h.h : 12) + '%';
    const m = mediaOf(h.mid);
    if (h.type === 'text' || h.type === 'free') {
      // نص حر: أي حروف، رموز، إيموجي، أسطر متعددة
      rec.txt = document.createElement('div');
      rec.txt.className = 'hv-hud-text';
      rec.txt.style.color = h.color || '#ffffff';
      if (h.fs) rec.txt.style.fontSize = h.fs + 'px';
      if (h.align) rec.txt.style.textAlign = h.align;
      rec.txt.style.whiteSpace = 'pre-wrap';
      rec.txt.style.wordBreak = 'break-word';
      rec.root.appendChild(rec.txt);
      rec.el = rec.txt;
      if (h.type === 'free') {
        // صورة + فيديو جاهزين جوه نفس العنصر الحر؛ التبديل من الكود أو من mid
        rec.img = document.createElement('img');
        rec.img.className = 'hv-hud-img';
        rec.img.alt = '';
        rec.img.style.display = 'none';
        rec.root.appendChild(rec.img);
        rec.vid = document.createElement('video');
        rec.vid.className = 'hv-hud-img';
        rec.vid.playsInline = true;
        rec.vid.loop = h.loop !== false;
        rec.vid.muted = !main;
        rec.vid.style.display = 'none';
        rec.root.appendChild(rec.vid);
        if (m) {
          if ((m.mime || '').indexOf('video/') === 0) { rec.vid.src = m.data; }
          else { rec.img.src = m.data; }
        }
        applySoundEl(rec.vid, main);
      }
    } else if (h.type === 'bar') {
      rec.el = document.createElement('div'); rec.el.className = 'hv-hud-bar';
      rec.el.style.borderColor = h.color || '#2de2c4';
      const fill = document.createElement('i'); fill.style.background = h.color || '#2de2c4'; rec.el.appendChild(fill);
      rec.root.appendChild(rec.el);
    } else if (h.type === 'image') {
      rec.el = document.createElement('img'); rec.el.className = 'hv-hud-img'; rec.el.alt = ''; if (m) rec.el.src = m.data;
      rec.img = rec.el; rec.root.appendChild(rec.el);
    } else if (h.type === 'video') {
      rec.el = document.createElement('video'); rec.el.className = 'hv-hud-img'; rec.el.playsInline = true;
      rec.el.loop = h.loop !== false; rec.el.muted = !main; if (m) rec.el.src = m.data;
      rec.vid = rec.el; rec.root.appendChild(rec.el);
      applySoundEl(rec.el, main);
    } else {
      rec.el = document.createElement('audio'); rec.el.loop = h.loop !== false; if (m) rec.el.src = m.data;
      rec.root.style.display = 'none';
      rec.root.appendChild(rec.el);
      applySoundEl(rec.el, main);
    }
    return rec;
  }
  /* ---------- الصوت: كتم + مستوى للفيديو والصوت اللي على الشاشة (المحرر ومشغل الشاشة الكاملة) ---------- */
  function applySoundEl(el, main) {
    if (!el || !(el.tagName === 'AUDIO' || el.tagName === 'VIDEO')) return;
    try { el.volume = sndVol; el.muted = sndMuted || (el.tagName === 'VIDEO' && !main); } catch (_) {}
  }
  function applySound() {
    for (const H of HUD_HOSTS) for (const rec of H.els.values()) applySoundEl(rec.el, H.main);
    const icon = sndMuted || sndVol === 0 ? '🔇' : '🔊';
    const b = $('#hvPwMute');
    if (b) { if (b.dataset.g !== icon) { b.dataset.g = icon; b.textContent = icon; } b.classList.toggle('on', sndMuted); }
    const bm = $('#hvMuteMain');
    if (bm) { if (bm.dataset.g !== icon) { bm.dataset.g = icon; bm.textContent = icon; } bm.classList.toggle('on', sndMuted); }
    const r = $('#hvPwVol'); if (r && document.activeElement !== r) r.value = sndVol;
    const rm = $('#hvVolMain'); if (rm && document.activeElement !== rm) rm.value = sndVol;
  }
  function clearHud() {
    for (const H of HUD_HOSTS) {
      for (const rec of H.els.values()) { try { if (rec.el && rec.el.pause) rec.el.pause(); } catch (_) {} }
      if (H.layer) H.layer.remove();
      H.layer = null; H.els = new Map();
    }
  }
  function pauseHud() {
    for (const H of HUD_HOSTS) for (const rec of H.els.values()) { try { if (rec.el && rec.el.pause) rec.el.pause(); } catch (_) {} }
  }
  function renderHud() {
    if (!cur) { clearHud(); return; }
    const list = cur.hud || [];
    // عناصر مؤقتة من كود الأنيميشن (hudLive) — بتظهر على عدسة الكاميرا بس
    const liveList = [];
    for (const [k, live] of hudLive) {
      if (!live || !live._ephemeral) continue;
      if (live.show === false) continue;
      liveList.push({
        id: 'live:' + k, name: k, type: 'free',
        x: live.x != null ? live.x : 4, y: live.y != null ? live.y : 4,
        w: live.w != null ? live.w : 28, h: live.h != null ? live.h : 22,
        text: live.text || '', mid: live.mid || null, _live: true
      });
    }
    const all = list.concat(liveList);
    for (const H of HUD_HOSTS) {
      const layer = ensureHudLayer(H); if (!layer) continue;
      const keep = new Set(all.map(x => x.id));
      for (const [id, rec] of H.els) {
        if (!keep.has(id)) {
          try { if (rec.vid && !rec.vid.paused) rec.vid.pause(); } catch (_) {}
          try { if (rec.el && rec.el.pause) rec.el.pause(); } catch (_) {}
          rec.root.remove(); H.els.delete(id);
        }
      }
      for (const h of all) {
        if (!H.main && h.type === 'audio') continue;
        // فيديو ثقيل: يتبني على الـ host الرئيسي بس (عدسة الكاميرا) عشان ما يهنجش
        const sig = JSON.stringify(h);
        let rec = H.els.get(h.id);
        if (rec && rec.sig === sig) continue;
        if (rec) {
          try { if (rec.vid && !rec.vid.paused) rec.vid.pause(); } catch (_) {}
          rec.root.remove();
        }
        rec = buildHudEl(h, H.main); rec.sig = sig;
        layer.appendChild(rec.root);
        H.els.set(h.id, rec);
      }
    }
  }

  /** مزامنة فيديو HUD/عدسة/كائنات مع زمن المشهد (عند السكرول أو التشغيل) — بدون قطع */
  function syncVidToTimeline(vid, t0) {
    if (!vid) return;
    try {
      const dur = vid.duration;
      if (!isFinite(dur) || dur <= 0) return;
      const localT = Math.max(0, (+st.t || 0) - (+t0 || 0));
      const want = localT % dur;
      if (!isFinite(want)) return;
      // عتبة أضيق أثناء التشغيل عشان ما يقطعش، وأوسع عند السكرول اليدوي
      const thr = st.playing ? 0.28 : 0.08;
      if (Math.abs((vid.currentTime || 0) - want) > thr) {
        vid.currentTime = want;
      }
      // تأكد إنه شغال أثناء التشغيل ومش واقف
      if (st.playing && vid.paused && !vid.ended) {
        vid.play().catch(() => {});
      } else if (!st.playing && !vid.paused) {
        try { vid.pause(); } catch (_) {}
      }
    } catch (_) {}
  }
  function updateHud() {
    if (!cur) return;
    const T = +st.t || 0;
    // اجمع الدائم + المؤقت من الكود
    const hudItems = (cur.hud || []).slice();
    for (const [k, live] of hudLive) {
      if (!live || !live._ephemeral) continue;
      if (hudItems.some(h => h.name === k || h.id === k)) continue;
      hudItems.push({
        id: 'live:' + k, name: k, type: 'free',
        x: live.x, y: live.y, w: live.w, h: live.h,
        text: live.text || '', mid: live.mid || null, _live: true
      });
    }
    for (const H of HUD_HOSTS) {
      for (const h of hudItems) {
        const rec = H.els.get(h.id); if (!rec) continue;
        const live = hudLive.get(h.id) || hudLive.get(h.name) || (h.name ? hudLive.get(h.name) : null);
        // نافذة زمنية اختيارية على العنصر نفسه (t0 / t1 بالثواني من زمن المشهد)
        let inTime = true;
        if (h.t0 != null && isFinite(+h.t0) && T < +h.t0) inTime = false;
        if (h.t1 != null && isFinite(+h.t1) && T > +h.t1) inTime = false;
        const b = h.bind || { src: 'cam', prop: 'x', min: 0, max: 10 };
        const v = hudValue(b.src, b.prop);
        const span = (+b.max - +b.min) || 1;
        const n = clamp((v - (+b.min)) / span, 0, 1);
        let on = h.show == null || v >= +h.show;
        if (!inTime) on = false;
        if (live && live.show !== undefined) on = !!live.show && inTime;
        // موضع/حجم حر من الكود كمان
        if (live) {
          if (live.x != null) rec.root.style.left = (+live.x) + '%';
          if (live.y != null) rec.root.style.top = (+live.y) + '%';
          if (live.w != null) rec.root.style.width = (+live.w) + '%';
          if (live.h != null) rec.root.style.height = (+live.h) + '%';
        }
        if (h.type === 'text' || h.type === 'free') {
          let txt = String((live && live.text != null) ? live.text : (h.text || ''));
          txt = txt.replace(/\{v\}/g, v.toFixed(h.dec == null ? 1 : +h.dec));
          if (rec.txt) {
            rec.txt.textContent = txt;
            if (live && live.color) rec.txt.style.color = live.color;
          }
          // العنصر الحر: يقدر يعرض نص أو صورة أو فيديو في نفس الوقت أو بالتبديل
          const wantMedia = live && (live.data || live.mid || live.mode === 'image' || live.mode === 'video');
          const mSrc = live && (live.data || (live.mid ? (mediaOf(live.mid) || {}).data : null));
          const mime = live && live.mid ? ((mediaOf(live.mid) || {}).mime || '') : (live && live.mime) || '';
          const isVid = (live && live.mode === 'video') || mime.indexOf('video/') === 0;
          if (h.type === 'free') {
            if (rec.img) rec.img.style.display = 'none';
            if (rec.vid) { try { if (!rec.vid.paused) rec.vid.pause(); } catch (_) {} rec.vid.style.display = 'none'; }
            if (rec.txt) rec.txt.style.display = '';
            if (wantMedia && mSrc) {
              if (isVid && rec.vid) {
                // فيديو: host الرئيسي فقط + أثناء التشغيل فقط (عشان ما يهنجش ولا يفتح لوحده)
                if (!H.main) {
                  rec.vid.style.display = 'none';
                  try { if (!rec.vid.paused) rec.vid.pause(); } catch (_) {}
                } else {
                  if (rec.vid.src !== mSrc) { try { rec.vid.pause(); } catch (_) {} rec.vid.src = mSrc; }
                  rec.vid.style.display = on ? '' : 'none';
                  if (rec.txt && (live.mode === 'video' || !txt)) rec.txt.style.display = 'none';
                  // مزامنة ثواني الفيديو مع الشريط (حتى أثناء السكرول بدون تشغيل)
                  const t0v = (h.t0 != null && isFinite(+h.t0)) ? +h.t0 : 0;
                  syncVidToTimeline(rec.vid, t0v);
                  if (on && st.playing) {
                    if (rec.vid.paused) rec.vid.play().catch(() => {});
                  } else {
                    try { if (!rec.vid.paused) rec.vid.pause(); } catch (_) {}
                  }
                }
              } else if (rec.img) {
                if (rec.img.src !== mSrc) rec.img.src = mSrc;
                rec.img.style.display = on ? '' : 'none';
                if (rec.txt && (live.mode === 'image' || !txt)) rec.txt.style.display = 'none';
              }
            } else if (h.mid && !live) {
              const mm = mediaOf(h.mid);
              if (mm && mm.data) {
                if ((mm.mime || '').indexOf('video/') === 0 && rec.vid) {
                  if (!H.main) {
                    rec.vid.style.display = 'none';
                    try { if (!rec.vid.paused) rec.vid.pause(); } catch (_) {}
                  } else {
                    if (rec.vid.src !== mm.data) { try { rec.vid.pause(); } catch (_) {} rec.vid.src = mm.data; }
                    rec.vid.style.display = on ? '' : 'none';
                    if (rec.txt && !(h.text || '').trim()) rec.txt.style.display = 'none';
                    const t0p = (h.t0 != null && isFinite(+h.t0)) ? +h.t0 : 0;
                    syncVidToTimeline(rec.vid, t0p);
                    if (on && st.playing) {
                      if (rec.vid.paused) rec.vid.play().catch(() => {});
                    } else {
                      try { if (!rec.vid.paused) rec.vid.pause(); } catch (_) {}
                    }
                  }
                } else if (rec.img) {
                  if (rec.img.src !== mm.data) rec.img.src = mm.data;
                  rec.img.style.display = on ? '' : 'none';
                  if (rec.txt && !(h.text || '').trim()) rec.txt.style.display = 'none';
                }
              }
            }
          }
          rec.root.style.display = on ? '' : 'none';
          if (!on && rec.vid && !rec.vid.paused) try { rec.vid.pause(); } catch (_) {}
        } else if (h.type === 'bar') {
          if (rec.el && rec.el.firstChild) rec.el.firstChild.style.width = (n * 100).toFixed(1) + '%';
          rec.root.style.display = on ? '' : 'none';
        } else if (h.type === 'image') {
          const src = (live && (live.data || (live.mid && (mediaOf(live.mid) || {}).data))) || null;
          if (src && rec.el && rec.el.src !== src) rec.el.src = src;
          rec.root.style.display = on ? '' : 'none';
        } else { // فيديو / صوت
          const src = (live && (live.data || (live.mid && (mediaOf(live.mid) || {}).data))) || null;
          if (src && rec.el && rec.el.src !== src) rec.el.src = src;
          if (on && rec.el && rec.el.paused && rec.el.src) rec.el.play().catch(() => {});
          if (!on && rec.el && !rec.el.paused) try { rec.el.pause(); } catch (_) {}
          if (h.type === 'video') rec.root.style.display = on ? '' : 'none';
        }
      }
    }
  }
  function hudPaneHtml() {
    const list = cur.hud || [];
    const sel = list.find(h => h.id === st.hudSel) || null;
    const objs = (cur.objs || []).filter(o => o.kind !== 'camera');
    let h = `<div class="hv-cat">🖥 HUD — بيتحدّث تلقائي من الكائنات والكاميرا</div>`;
    h += `<div class="hv-subtabs">${Object.keys(HUD_TYPES).map(t => `<button type="button" class="hv-btn" data-a="hudAdd" data-type="${t}">＋ ${HUD_TYPES[t]}</button>`).join('')}</div>`;
    h += list.length
      ? `<div class="hv-card-list">${list.map(x => `<div class="hv-row-item${sel && sel.id === x.id ? ' on' : ''}" data-a="hudSel" data-id="${esc(x.id)}"><span>${HUD_TYPES[x.type].split(' ')[0]}</span><b data-fit>${esc(x.name)}</b><button type="button" class="hv-btn danger" data-a="hudDel" data-id="${esc(x.id)}">🗑</button></div>`).join('')}</div>`
      : `<div class="hv-muted">لا توجد عناصر</div>`;
    if (sel) {
      const B = sel.bind || { src: 'cam', prop: 'x', min: 0, max: 10 };
      const F = (label, inner) => `<label class="hv-pf"><span>${label}</span>${inner}</label>`;
      const IN = (k, v, t) => `<input class="hv-input" type="${t || 'text'}" data-hf="${k}" value="${esc(v == null ? '' : v)}">`;
      const srcOpts = [['cam', '📷 الكاميرا']].concat(objs.map(o => [o.id, o.name]));
      const srcSel = `<select class="hv-input" data-hf="src">${srcOpts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(B.src) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const propSel = `<select class="hv-input" data-hf="prop">${hudProps(B.src).map(([v, l]) => `<option value="${v}"${v === B.prop ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const kind = sel.type === 'image' || sel.type === 'video' || sel.type === 'audio' ? sel.type : (sel.type === 'free' ? 'any' : null);
      let f = F('الاسم', IN('name', sel.name));
      f += F('يبان من X %', IN('x', sel.x, 'number')) + F('من Y %', IN('y', sel.y, 'number'));
      f += F('العرض %', IN('w', sel.w, 'number')) + F('الارتفاع %', IN('h', sel.h, 'number'));
      if (sel.type === 'text' || sel.type === 'free') {
        f += F('النص / الرموز / الإيموجي (حر تمامًا)', `<textarea class="hv-input" data-hf="text" rows="3" style="width:100%;min-height:56px">${esc(sel.text || '')}</textarea>`);
        f += F('اللون', `<input type="color" data-hf="color" value="${sel.color || '#ffffff'}">`);
        if (sel.type === 'text') f += F('عدد الأرقام العشرية لـ {v}', IN('dec', sel.dec == null ? 1 : sel.dec, 'number'));
      }
      if (sel.type === 'bar') f += F('لون الشريط', `<input type="color" data-hf="color" value="${sel.color || '#2de2c4'}">`);
      if (kind) {
        const fromMine = listMedia().filter(m => {
          const k = m.kind || mediaKindFrom(m.mime, m.name);
          if (kind === 'image') return k === 'image' || (m.mime || '').indexOf('image/') === 0;
          if (kind === 'audio') return k === 'audio' || (m.mime || '').indexOf('audio/') === 0;
          if (kind === 'video') return k === 'video' || (m.mime || '').indexOf('video/') === 0;
          return true; // free = any
        });
        const mOpts = fromMine.map(m => ({ id: m.id, name: '📁 ' + m.name }));
        f += F(sel.type === 'free' ? 'صورة أو فيديو من ملفاتي (اختياري)' : 'الملف (ملفاتي أو المحرك)',
          `<select class="hv-input" data-hf="mid"><option value="">— اختار —</option>${mOpts.map(m => `<option value="${esc(m.id)}"${m.id === sel.mid ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`);
        if (kind !== 'image') f += F('يلف تاني (loop)', `<input type="checkbox" data-hf="loop"${sel.loop ? ' checked' : ''}>`);
      }
      if (sel.type === 'free') {

      }
      f += F('يظهر من ثانية (t0)', IN('t0', sel.t0 == null ? '' : sel.t0, 'number')) + F('لحد ثانية (t1)', IN('t1', sel.t1 == null ? '' : sel.t1, 'number'));
      f += F('المصدر', srcSel) + F('الخاصية', propSel);
      f += F('أقل قيمة', IN('min', B.min, 'number')) + F('أعلى قيمة', IN('max', B.max, 'number'));
      f += F('يبان لما القيمة ≥ (فاضي = دايماً)', IN('show', sel.show == null ? '' : sel.show, 'number'));
      h += `<div class="hv-cat">إعدادات: ${esc(sel.name)}</div><div class="hv-pfs">${f}</div>`;

    }
    return h;
  }
  function hudAdd(type) {
    if (!cur) return;
    if (!Array.isArray(cur.hud)) cur.hud = [];
    const id = 'h' + uid(), k = cur.hud.length;
    const isFree = type === 'free';
    const item = {
      id: id, type: type,
      name: (HUD_TYPES[type] ? HUD_TYPES[type].replace(/^\\S+\\s*/, '') : type) + ' ' + (k + 1),
      x: 4 + (k * 7) % 60, y: 4 + (k * 9) % 60,
      w: type === 'bar' ? 30 : (type === 'text' || isFree ? 30 : 22),
      h: type === 'bar' ? 4 : (type === 'text' ? 10 : (isFree ? 18 : 22)),
      color: '#ffffff', mid: null,
      text: isFree ? '✨ أي نص أو رموز أو إيموجي هنا' : (type === 'text' ? 'القيمة: {v}' : ''),
      dec: 1, bind: { src: 'cam', prop: 'x', min: 0, max: 10 },
      show: null, loop: true, t0: null, t1: null
    };
    cur.hud.push(item); st.hudSel = id;
    touch(); renderHud(); renderPane();
  }
  function hudInput(e) {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.hf === undefined || !cur) return;
    const sel = (cur.hud || []).find(x => x.id === st.hudSel); if (!sel) return;
    const k = el.dataset.hf, raw = el.type === 'checkbox' ? el.checked : el.value;
    if (k === 'name' || k === 'text' || k === 'color') sel[k] = String(raw);
    else if (k === 'mid') sel.mid = raw || null;
    else if (k === 'loop') sel.loop = !!raw;
    else if (k === 'show') sel.show = (raw === '' || raw == null) ? null : (+raw || 0);
    else if (k === 't0' || k === 't1') sel[k] = (raw === '' || raw == null) ? null : (+raw);
    else if (k === 'x' || k === 'y' || k === 'w' || k === 'h' || k === 'dec') sel[k] = +raw || 0;
    else {
      sel.bind = sel.bind || { src: 'cam', prop: 'x', min: 0, max: 10 };
      if (k === 'min' || k === 'max') sel.bind[k] = +raw || 0;
      else if (k === 'src') { sel.bind.src = raw; sel.bind.prop = hudProps(raw)[0][0]; }
      else if (k === 'prop') sel.bind.prop = raw;
    }
    touch(); renderHud();
    if (e.type === 'change') renderPane();
  }
  function hudClick(e) {
    const t = e.target.closest('[data-a]'); if (!t || !cur) return;
    const a = t.dataset.a;
    if (a === 'hudAdd') { hudAdd(t.dataset.type); return; }
    if (a === 'hudSel') { st.hudSel = t.dataset.id; renderPane(); return; }
    if (a === 'hudDel') {
      cur.hud = (cur.hud || []).filter(x => x.id !== t.dataset.id);
      if (st.hudSel === t.dataset.id) st.hudSel = null;
      touch(); renderHud(); renderPane(); return;
    }
    if (a === 'atmosSync') { syncBase(cur); applyWorld(); renderPane(); tip('🔄 اتحدّث الجو من البناء'); return; }
  }

  function renderWorldPane(pane) {
    if (!cur) return;
    if (!cur.world) cur.world = { t: 0.5, fog: 0 };
    if (!Array.isArray(cur.places)) cur.places = [];
    const W = cur.world;
    const presets = [[0, 'ليل'], [0.22, 'فجر'], [0.5, 'ظهر'], [0.78, 'غروب']];
    pane.innerHTML = atmosPaneHtml()
      + `<div class="hv-cat">الأماكن المحفوظة</div>`
      + `<div class="hv-bar"><input class="hv-input" data-placename placeholder="اسم المكان (اختياري)"><button type="button" class="hv-btn pri" data-a="placeSave">📍 احفظ الزاوية الحالية</button></div>`
      + (cur.places.length
        ? `<div class="hv-card-list" style="margin-top:8px">${cur.places.map(p => `<div class="hv-row-item" data-a="placeGo" data-id="${esc(p.id)}" title="اضغط عشان الكاميرا تروح هناك"><span>📍</span><b data-fit>${esc(p.name)}</b><button type="button" class="hv-x" data-a="placeDel" data-id="${esc(p.id)}" title="امسح المكان">🗑</button></div>`).join('')}</div>`
        : `<div class="hv-muted" style="margin-top:8px">لا توجد أماكن</div>`);
    scheduleFit();
  }

  /* ---------- الطيران بين الأماكن (انسيابي) ---------- */
  function lerpOrb(a, b, e) {
    const L = (x, y) => x + (y - x) * e;
    const d = ((b.yaw - a.yaw) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI; // أقصر لف
    return { tx: L(a.tx, b.tx), ty: L(a.ty, b.ty), tz: L(a.tz, b.tz), yaw: a.yaw + d * e, pitch: L(a.pitch, b.pitch), dist: L(a.dist, b.dist) };
  }
  function easeInOut(k) { return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; }
  // الطيران لمكان محفوظ: حالة منفصلة (st.flight) عن منظور الشخصية (st.fly) عشان ما يتخلطوش
  function flyTo(target) {
    if (st.fly) setFly(false);
    st.flight = { from: Object.assign({}, st.orb), to: Object.assign({}, target), t0: performance.now(), dur: 700 };
  }
  function stepFly() {
    if (!st.flight) return;
    const f = st.flight;
    const k = clamp((performance.now() - f.t0) / f.dur, 0, 1);
    st.orb = lerpOrb(f.from, f.to, easeInOut(k));
    if (k >= 1) st.flight = null;
  }

  /* ---------- ملاءمة الأسماء: الاسم يتصغّر لحد ما يتسع، من غير "…" ---------- */
  let _fitRaf = 0;
  function scheduleFit() {
    if (_fitRaf) return;
    _fitRaf = requestAnimationFrame(() => { _fitRaf = 0; fitNames(); });
  }
  function fitNames() {
    for (const el of $$('[data-fit]')) {
      let fs = 12.5, guard = 0;
      el.style.fontSize = fs + 'px';
      while (fs > 8.5 && guard++ < 20 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
        fs -= 0.5; el.style.fontSize = fs + 'px';
      }
    }
  }
  function bindLabelGrip() {
    const g = $('#hvLwGrip');
    if (!g || g._bound) return;
    g._bound = 1;
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX, w0 = labelW();
      if (g.setPointerCapture) { try { g.setPointerCapture(e.pointerId); } catch (_) {} }
      const mv = ev => { st.labelW = clamp(w0 + (ev.clientX - x0), 140, 460); renderTL(); updateHead(); };
      const up = () => {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
      };
      g.addEventListener('pointermove', mv);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
    g.addEventListener('dblclick', () => { st.labelW = 230; renderTL(); updateHead(); });
  }

  /* ---------- أحجام قابلة للسحب: عرض القائمة اليسار · ارتفاع نافذة الزمن · مكان «ما تراه الكاميرا» ----------
     كل ده بيتحفظ في localStorage للمحرر بس (مفتاح خاص)، ومش بيلمس البناء */
  const LAYOUT_KEY = 'hawa_video_layout_v1';
  // على الموبايل قائمة المشهد تبدأ مطوية عشان ما تغطيش المسرح (بتتفتح بالسهم)
  const IS_PHONE_UI = /Android|iPhone|iPad|iPod|Mobile/i.test((navigator && navigator.userAgent) || '');
  const LAYOUT = { dockW: 330, tlH: 268, pip: null, frust: true, dockHidden: false, scnHidden: IS_PHONE_UI, pipHidden: false };
  const DOCK_MIN = 220, TL_MIN = 56, TL_DEF = 268, DOCK_DEF = 330;
  function loadLayout() {
    try {
      const j = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null');
      if (j && typeof j === 'object') {
        if (+j.dockW) LAYOUT.dockW = +j.dockW;
        if (+j.tlH) LAYOUT.tlH = +j.tlH;
        if (j.pip && isFinite(j.pip.x) && isFinite(j.pip.y)) {
          // ارفض إحداثيات برّه المعقول (من باجات قديمة كانت بترمي المستطيل يمين الشاشة)
          const px = +j.pip.x, py = +j.pip.y;
          if (px >= -20 && px < 4000 && py >= -20 && py < 3000) LAYOUT.pip = { x: px, y: py };
          else LAYOUT.pip = null;
        }
        if (typeof j.frust === 'boolean') LAYOUT.frust = j.frust;
        if (typeof j.dockHidden === 'boolean') LAYOUT.dockHidden = j.dockHidden;
        if (typeof j.scnHidden === 'boolean') LAYOUT.scnHidden = j.scnHidden;
        if (typeof j.pipHidden === 'boolean') LAYOUT.pipHidden = j.pipHidden;
      }
    } catch (_) {}
  }
  function saveLayout() { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(LAYOUT)); } catch (_) {} }
  function setDockW(w, persist) {
    const max = Math.max(DOCK_MIN, Math.min(760, Math.round(window.innerWidth * 0.55)));
    LAYOUT.dockW = clamp(Math.round(w), DOCK_MIN, max);
    const app = document.getElementById('app');
    if (app) app.style.setProperty('--hv-dock-w', LAYOUT.dockW + 'px');
    if (persist) saveLayout();
    placeDockArrow();
    placeArrowStack();
    // استقرار المسرح أثناء السحب: تحديث فوري بدون فراغات سوداء
    if (isActive() && stage) {
      try { resizeStage(); } catch (_) {}
      pipClamp();
    }
  }
  function setTlH(h, persist) {
    const max = Math.max(TL_MIN + 120, Math.round(window.innerHeight * 0.85));
    LAYOUT.tlH = clamp(Math.round(h), TL_MIN, max);
    const tl = $('#hvTL'); if (tl) tl.style.height = LAYOUT.tlH + 'px';
    if (persist) saveLayout();
    if (isActive() && stage) {
      try { resizeStage(); } catch (_) {}
      pipClamp();
    }
  }
  // ===== مستطيل «ما تراه الكاميرا» — إحداثيات ثابتة بالنسبة لـ .hv-view فقط =====
  function pipView() { return $('#hvStage .hv-view'); }
  function pipBox() { return $('#hvPipBox'); }
  function pipDefaultPos() {
    // أسفل شمال المسرح (بعيد عن الأدوات فوق وقائمة المشهد على اليمين)
    return { x: 52, y: 58 };
  }
  function pipApplyPos(box, x, y) {
    if (!box) return;
    box.style.position = 'absolute';
    box.style.left = Math.round(x) + 'px';
    box.style.top = Math.round(y) + 'px';
    box.style.right = 'auto';
    box.style.bottom = 'auto';
    box.style.transform = 'none';
    box.style.margin = '0';
  }
  function pipClamp() {
    const box = pipBox(), v = pipView();
    if (!box || !v) return;
    const bw = Math.max(40, box.offsetWidth || 300);
    const bh = Math.max(30, box.offsetHeight || 169);
    const maxX = Math.max(4, v.clientWidth - bw - 4);
    const maxY = Math.max(4, v.clientHeight - bh - 4);
    if (!LAYOUT.pip || !isFinite(LAYOUT.pip.x) || !isFinite(LAYOUT.pip.y)) {
      LAYOUT.pip = pipDefaultPos();
    }
    LAYOUT.pip = {
      x: clamp(LAYOUT.pip.x, 4, maxX),
      y: clamp(LAYOUT.pip.y, 4, maxY)
    };
    pipApplyPos(box, LAYOUT.pip.x, LAYOUT.pip.y);
  }
  function resetPip() {
    LAYOUT.pip = pipDefaultPos();
    const box = pipBox();
    if (box) {
      box.classList.remove('hv-pip-collapsed');
      LAYOUT.pipHidden = false;
      pipApplyPos(box, LAYOUT.pip.x, LAYOUT.pip.y);
      box.style.zIndex = '35';
    }
    applyPipHidden();
    saveLayout();
  }
  function applyPipHidden() {
    const box = pipBox();
    const btn = $('#hvPipHide');
    const tab = $('#hvPipTab');
    const camArrow = $('#hvCamArrow');
    if (box) {
      if (LAYOUT.pipHidden) {
        // إخفاء كامل للمستطيل — السهم على اليمين فقط
        box.hidden = true;
        box.style.display = 'none';
        box.style.visibility = 'hidden';
        box.style.pointerEvents = 'none';
        box.classList.remove('hv-pip-collapsed');
      } else {
        box.hidden = false;
        box.style.display = 'block';
        box.style.visibility = 'visible';
        box.style.opacity = '1';
        box.style.pointerEvents = 'auto';
        box.classList.remove('hv-pip-collapsed');
        box.style.zIndex = '35';
        pipClamp();
      }
    }
    if (btn) { btn.textContent = '‹'; btn.title = 'إخفاء ما تراه الكاميرا'; }
    // التاب/السهم على اليمين خالص يظهر فقط لما المستطيل مخفي
    if (tab) {
      tab.hidden = !LAYOUT.pipHidden;
      tab.style.right = '10px';
      tab.style.left = 'auto';
      tab.textContent = '📷 ›';
      tab.title = 'إظهار ما تراه الكاميرا';
    }
    if (camArrow) {
      // السهم في العمود يبقى للتحكم، ويظهر دائماً على اليمين عند الإخفاء
      camArrow.title = LAYOUT.pipHidden ? 'إظهار ما تراه الكاميرا' : 'إخفاء ما تراه الكاميرا';
      camArrow.textContent = LAYOUT.pipHidden ? '📷' : '📷';
    }
    placeArrowStack();
  }
  function bindPip() {
    const box = pipBox();
    if (!box) return;
    if (box._bound) { applyPipHidden(); return; }
    box._bound = 1;
    applyPipHidden();
    const togglePip = () => {
      LAYOUT.pipHidden = !LAYOUT.pipHidden;
      saveLayout(); applyPipHidden();
      hint(LAYOUT.pipHidden ? 'ما تراه الكاميرا مخفي — اضغط 📷 كاميرا أو السهم لإظهاره' : 'ما تراه الكاميرا ظاهر');
    };
    const hideBtn = $('#hvPipHide');
    if (hideBtn) {
      hideBtn.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); });
      hideBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); togglePip(); });
    }
    const camArrow = $('#hvCamArrow');
    if (camArrow) {
      camArrow.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); togglePip(); });
    }
    const tab = $('#hvPipTab');
    if (tab) tab.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); togglePip(); });
    // لا زر كاميرا في الوسط — فقط السهم على اليمين + زر الإخفاء على المستطيل

    box.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (e.target && (e.target.id === 'hvPipHide' || (e.target.closest && e.target.closest('#hvPipHide')))) return;
      if (LAYOUT.pipHidden) { togglePip(); return; }
      const v = pipView(); if (!v) return;
      e.preventDefault();
      e.stopPropagation();

      // ثبّت الـ containing block
      box.style.position = 'absolute';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      box.style.transform = 'none';
      box.style.pointerEvents = 'auto';

      const vr = v.getBoundingClientRect();
      const br = box.getBoundingClientRect();
      // مهم: اقرأ المكان الحالي من الشاشة كل ضغطة (مش من LAYOUT القديم لو بايظ)
      const startX = br.left - vr.left;
      const startY = br.top - vr.top;
      LAYOUT.pip = { x: startX, y: startY };
      pipApplyPos(box, startX, startY);

      const grabX = e.clientX - br.left;
      const grabY = e.clientY - br.top;
      const pid = e.pointerId;
      try { box.setPointerCapture(pid); } catch (_) {}
      box.classList.add('dragging');
      box.style.zIndex = '80';

      const onMove = (ev) => {
        const r = v.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const bw = Math.max(40, box.offsetWidth || 300);
        const bh = Math.max(30, box.offsetHeight || 169);
        let nx = ev.clientX - r.left - grabX;
        let ny = ev.clientY - r.top - grabY;
        nx = Math.max(4, Math.min(r.width - bw - 4, nx));
        ny = Math.max(4, Math.min(r.height - bh - 4, ny));
        LAYOUT.pip = { x: nx, y: ny };
        pipApplyPos(box, nx, ny);
      };
      const onUp = () => {
        try { box.releasePointerCapture(pid); } catch (_) {}
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        box.classList.remove('dragging');
        box.style.zIndex = '35';
        pipClamp();
        saveLayout();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    box.addEventListener('dblclick', e => {
      if (e.target && e.target.id === 'hvPipHide') return;
      e.preventDefault(); e.stopPropagation();
      resetPip();
      hint('↺ رجع مكان «ما تراه الكاميرا»');
    });
  }
  // سحب بمقبض على محور واحد: base() بتاخد القيمة قبل السحب، onMove(فرق المؤشر) بتطبّق
  function dragHandle(el, axis, base, onMove) {
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const start = axis === 'x' ? e.clientX : e.clientY;
      const b0 = base();
      const cls = axis === 'x' ? 'hv-resizing-x' : 'hv-resizing-y';
      document.body.classList.add(cls);
      const mv = ev => onMove(b0, (axis === 'x' ? ev.clientX : ev.clientY) - start);
      const up = () => {
        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
        document.body.classList.remove(cls);
        saveLayout();
      };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
  }
  function bindLayoutGrips() {
    const dg = $('#hvDockGrip');
    if (dg && !dg._bound) {
      dg._bound = 1;
      dragHandle(dg, 'x', () => LAYOUT.dockW, (b, d) => setDockW(b + d, false));
      dg.addEventListener('dblclick', () => setDockW(DOCK_DEF, true));
    }
    const tg = $('#hvTlGrip');
    if (tg && !tg._bound) {
      tg._bound = 1;
      dragHandle(tg, 'y', () => LAYOUT.tlH, (b, d) => setTlH(b - d, false));
      tg.addEventListener('dblclick', () => setTlH(TL_DEF, true));
    }
  }

  /* ---------- إخفاء / إظهار القوائم بسهم + زوايا الكاميرا ----------
     القائمة اليسار: بتتخفي بالسهم وعرضها (LAYOUT.dockW) مايتغيّرش، فبترجع بنفس العرض بالظبط */
  let dockOffT = 0;
  function placeArrowStack() {
    const stack = document.getElementById('hvArrowStack');
    if (!stack) return;
    // قائمة ظاهرة → جنب القائمة؛ مخفية → يمين خالص على شاشة العالم
    if (LAYOUT.scnHidden) {
      stack.style.right = '8px';
      stack.classList.add('far-right');
    } else {
      stack.style.right = '278px';
      stack.classList.remove('far-right');
    }
  }
  function applyPanels(animate) {
    const B = document.body;
    clearTimeout(dockOffT);
    if (animate) { B.classList.add('hv-anim'); setTimeout(() => B.classList.remove('hv-anim'), 330); }
    if (LAYOUT.dockHidden) {
      B.classList.add('hv-dock-collapsed');
      if (animate) dockOffT = setTimeout(() => B.classList.add('hv-dock-off'), 280);
      else B.classList.add('hv-dock-off');
    } else {
      B.classList.remove('hv-dock-off');
      requestAnimationFrame(() => B.classList.remove('hv-dock-collapsed'));
    }
    const sc = $('#hvScenes'); if (sc) sc.classList.toggle('hv-scn-collapsed', !!LAYOUT.scnHidden);
    const sa = $('#hvScnArrow');
    if (sa) { sa.classList.toggle('collapsed', !!LAYOUT.scnHidden); sa.textContent = LAYOUT.scnHidden ? '‹' : '›'; }
    const fb = $('#hvFrustTog'); if (fb) fb.classList.toggle('on', !!LAYOUT.frust);
    placeDockArrow();
    placeArrowStack();
    if (animate) {
      for (let i = 0; i < 20; i++) {
        setTimeout(() => { placeDockArrow(); placeArrowStack(); }, i * 16);
      }
    }
  }
  // سهم القائمة اليسار: فوق يمين القائمة (أو عند الحافة لو مخفية)
  function placeDockArrow() {
    const a = document.getElementById('hvDockArrow'); if (!a) return;
    const d = document.getElementById('dock');
    if (LAYOUT.dockHidden) { a.style.left = '6px'; a.textContent = '›'; }
    else {
      const dr = d ? d.getBoundingClientRect() : null;
      a.style.left = (dr ? Math.max(6, dr.right - 30) : 300) + 'px';
      a.textContent = '‹';
    }
    a.style.top = '70px';
  }
  function bindPanelArrows() {
    const sa = $('#hvScnArrow');
    if (sa && !sa._b) {
      sa._b = 1;
      sa.addEventListener('click', () => { LAYOUT.scnHidden = !LAYOUT.scnHidden; saveLayout(); applyPanels(true); });
    }
    const da = document.getElementById('hvDockArrow');
    if (da && !da._b) {
      da._b = 1;
      da.addEventListener('click', () => { LAYOUT.dockHidden = !LAYOUT.dockHidden; saveLayout(); applyPanels(true); });
    }
    const fb = $('#hvFrustTog');
    if (fb && !fb._b) {
      fb._b = 1;
      fb.addEventListener('click', () => {
        LAYOUT.frust = !LAYOUT.frust; saveLayout();
        if (stage && stage.frust) stage.frust.visible = !st.viewCam && LAYOUT.frust;
        applyPanels(false);
        hint(LAYOUT.frust ? '🔲 زوايا الكاميرا ظاهرة' : '🔲 زوايا الكاميرا مخفية');
      });
    }
  }
  function boot() {
    buildDom();
    bindPlayWin();
    bindParamInputs();
    // الزرار اللي اتضغط بالماوس ما ياخدش Space (عشان Space = طيران فوق، مش تشغيل)
    document.addEventListener('mouseup', e => {
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (b && b.closest('#hvStage,#videoP,#hvTL,#hvPw')) setTimeout(() => b.blur(), 0);
    });
    const topB = document.getElementById('hvTopBuild');
    if (topB) topB.addEventListener('click', () => {
      const b = document.querySelector('#secs [data-sec="objects"]');
      if (b) b.click();
    });
    bindLabelGrip();
    loadLayout(); setDockW(LAYOUT.dockW, false); setTlH(LAYOUT.tlH, false); pipClamp();
    applyPanels(false);
    loadPlayer();   // الشخصية الرسمية (ملف official_character) — كانت متعرّفة ومش بتتنادى من غير ما نعرف
    if (window.__hawaVideoPending) { const pend = window.__hawaVideoPending; window.__hawaVideoPending = null; HV.importAll(pend); }
    startLoop();
    setInterval(autoSaveTick, 1000);
    renderDock();
    const hostReady = !!document.getElementById('hvStage');
    if (!hostReady) console.warn('hawa-video: #hvStage مش موجود في الصفحة');
    window.addEventListener('resize', () => { if (isActive()) { resizeStage(); setDockW(LAYOUT.dockW, false); setTlH(LAYOUT.tlH, false); pipClamp(); placeDockArrow(); } if (pwOn) pwResize(); });
    try {
      const ro = new ResizeObserver(() => { if (isActive()) { resizeStage(); pipClamp(); } });
      const v = $('#hvStage .hv-view'); if (v) ro.observe(v);
    } catch (_) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
