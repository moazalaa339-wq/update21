// ============================================================
// Hawa Engine — ربط كائن مختار بملف أنيميشن
// ============================================================
// الاستخدام:
//  1) ارفع الملف كـ «كائن برمجي» في البناء
//  2) في البارامترات:
//     - اكتب اسم الكائن المستهدف (زي ما هو ظاهر في المشهد)
//     - ارفع ملف الأنيميشن في «ملف أنيميشن»
//  3) شغّل المعاينة أو اللعب — الحركة تطبّق على الكائن المختار
// ============================================================

Game.defineParams([
  { type: 'section', label: 'الربط' },
  {
    key: 'targetName',
    label: 'اسم الكائن المستهدف',
    type: 'text',
    value: '',
    placeholder: 'اكتب اسم الكائن بالظبط'
  },
  {
    key: 'animFile',
    label: 'ملف أنيميشن',
    type: 'file',
    value: null
  },
  {
    key: 'animSeconds',
    label: 'مدة الأنيميشن (0 = كامل الملف)',
    type: 'number',
    value: 0,
    min: 0,
    max: 600,
    step: 0.1
  },
  {
    key: 'animLoop',
    label: 'تكرار الأنيميشن',
    type: 'boolean',
    value: true
  },
  {
    key: 'animSpeed',
    label: 'سرعة الأنيميشن',
    type: 'number',
    value: 1,
    min: 0.1,
    max: 5,
    step: 0.1
  },

  { type: 'section', label: 'هذا الكائن (المتحكّم)' },
  {
    key: 'showMarker',
    label: 'إظهار علامة المتحكّم',
    type: 'boolean',
    value: true
  },
  {
    key: 'markerColor',
    label: 'لون العلامة',
    type: 'color',
    value: '#f59e0b'
  }
]);

// ——— أدوات قراءة ملف الأنيميشن ———
function dataUrlToText(d) {
  try {
    const s = String(d || '');
    const i = s.indexOf(',');
    if (i < 0) return s.trim().startsWith('{') ? s : null;
    const head = s.slice(0, i);
    const body = s.slice(i + 1);
    if (/;base64/i.test(head)) {
      const bin = atob(body);
      try { return decodeURIComponent(escape(bin)); } catch (_) { return bin; }
    }
    return decodeURIComponent(body);
  } catch (_) { return null; }
}

function loadAnimJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  let text = null;
  const s = String(raw);
  if (s.startsWith('media:') && typeof Game.getMedia === 'function') {
    try {
      const id = s.slice(6).split(/[\s"'`]/)[0];
      const ent = Game.getMedia(id);
      if (ent && ent.data) text = dataUrlToText(ent.data);
    } catch (_) {}
  } else if (s.startsWith('data:')) {
    text = dataUrlToText(s);
  } else if (s.trim().startsWith('{')) {
    text = s;
  }
  if (!text) return null;
  try {
    let j = JSON.parse(text);
    if (j && Array.isArray(j._multi) && j._multi.length) j = j._multi[0];
    if (j && j.project && typeof j.project === 'object') j = j.project;
    return j;
  } catch (_) { return null; }
}

function sampleKeys(keys, ch, lt) {
  const ks = (keys || []).filter(k => k && (k[ch] != null || k.pos || k.rot || k.scl) && isFinite(+k.t))
    .sort((a, b) => a.t - b.t);
  if (!ks.length) return null;
  const val = (k) => {
    const v = k[ch];
    if (Array.isArray(v)) return v.map(n => +n || 0);
    // fallback: pos/rot/scl مطلقة
    const abs = ch === 'dpos' ? k.pos : ch === 'drot' ? k.rot : k.scl;
    if (Array.isArray(abs)) return abs.map(n => +n || 0);
    return [0, 0, 0];
  };
  if (lt <= ks[0].t) return val(ks[0]);
  const last = ks[ks.length - 1];
  if (lt >= last.t) return val(last);
  let i = 0;
  while (i < ks.length - 2 && ks[i + 1].t <= lt) i++;
  const a = ks[i], b = ks[i + 1];
  if (a.e === 'hold' || a.m === 'man') return val(a);
  let u = (lt - a.t) / Math.max(1e-6, b.t - a.t);
  if (a.e === 'ease') u = u * u * (3 - 2 * u);
  const va = val(a), vb = val(b);
  return [0, 1, 2].map(j => va[j] + (vb[j] - va[j]) * u);
}

function normalizeKeys(anim) {
  if (!anim || !Array.isArray(anim.keys)) return [];
  const keys = anim.keys.map(k => Object.assign({}, k));
  const first = keys[0] || {};
  const hasAbs = keys.some(k => (k.pos && !k.dpos) || (k.rot && !k.drot) || (k.scl && !k.dscl));
  if (hasAbs) {
    const p0 = Array.isArray(first.pos) ? first.pos : [0, 0, 0];
    const r0 = Array.isArray(first.rot) ? first.rot : [0, 0, 0];
    const s0 = Array.isArray(first.scl) ? first.scl : [1, 1, 1];
    for (const k of keys) {
      if (k.pos && !k.dpos) k.dpos = [0, 1, 2].map(i => (+k.pos[i] || 0) - (+p0[i] || 0));
      if (k.rot && !k.drot) k.drot = [0, 1, 2].map(i => (+k.rot[i] || 0) - (+r0[i] || 0));
      if (k.scl && !k.dscl) k.dscl = [0, 1, 2].map(i => (+k.scl[i] || 0) - (+s0[i] || 0));
    }
  }
  return keys;
}

// بحث عن كائن بالاسم في المشهد
function findTargetByName(name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  if (!n) return null;

  // 1) Game API إن وُجد
  try {
    if (typeof Game.findObject === 'function') {
      const o = Game.findObject(name) || Game.findObject(n);
      if (o) return o;
    }
  } catch (_) {}
  try {
    if (typeof Game.getObjectByName === 'function') {
      const o = Game.getObjectByName(name);
      if (o) return o;
    }
  } catch (_) {}

  // 2) البحث في scene / world
  const roots = [];
  try { if (typeof scene !== 'undefined' && scene) roots.push(scene); } catch (_) {}
  try { if (typeof Game !== 'undefined' && Game.scene) roots.push(Game.scene); } catch (_) {}
  try { if (typeof world !== 'undefined' && world) roots.push(world); } catch (_) {}

  for (const root of roots) {
    if (!root || !root.traverse) continue;
    let found = null;
    root.traverse(function (obj) {
      if (found) return;
      const on = String(obj.name || '').toLowerCase();
      const ud = obj.userData || {};
      const un = String(ud.name || ud.label || '').toLowerCase();
      if (on === n || un === n || on.indexOf(n) >= 0 || un.indexOf(n) >= 0) {
        found = obj;
      }
    });
    if (found) return found;
  }
  return null;
}

Game.onUpdate(function (dt) {
  const P = Game.params;

  // علامة هذا الكائن (المتحكّم)
  if (P.showMarker) {
    if (!this._marker) {
      const geo = new THREE.SphereGeometry(0.25, 16, 12);
      const mat = new THREE.MeshStandardMaterial({
        color: P.markerColor || '#f59e0b',
        emissive: P.markerColor || '#f59e0b',
        emissiveIntensity: 0.35,
        roughness: 0.4
      });
      this._marker = new THREE.Mesh(geo, mat);
      this.add(this._marker);
    }
    try {
      if (this._marker.material) {
        this._marker.material.color.set(P.markerColor || '#f59e0b');
        this._marker.material.emissive.set(P.markerColor || '#f59e0b');
      }
    } catch (_) {}
    this._marker.visible = true;
  } else if (this._marker) {
    this._marker.visible = false;
  }

  // تحميل الأنيميشن عند تغيّر الملف
  const rawAnim = P.animFile;
  if (rawAnim !== this._animRaw) {
    this._animRaw = rawAnim;
    this._anim = loadAnimJson(rawAnim);
    this._keys = normalizeKeys(this._anim);
    this._t = 0;
    this._base = null;
    this._targetRef = null;
  }

  const targetName = String(P.targetName || '').trim();
  if (!targetName || !this._keys || !this._keys.length) return;

  // إيجاد الكائن المستهدف (مرة أو عند تغيّر الاسم)
  if (!this._targetRef || this._targetName !== targetName) {
    this._targetName = targetName;
    this._targetRef = findTargetByName(targetName);
    this._base = null;
    this._t = 0;
  }
  const target = this._targetRef;
  if (!target || !target.position) return;

  // حفظ الوضع الأساسي للكائن أول مرة
  if (!this._base) {
    this._base = {
      pos: target.position.clone(),
      rot: target.rotation.clone(),
      scl: target.scale.clone()
    };
  }

  // تشغيل الأنيميشن
  const lastT = Math.max.apply(null, this._keys.map(k => +k.t || 0).concat([0]));
  const dur = Math.max(0.05, +(this._anim && this._anim.duration) || lastT || 1);
  const secs = +P.animSeconds > 0 ? +P.animSeconds : dur;
  const speed = Math.max(0.05, +P.animSpeed || 1);
  const loop = P.animLoop !== false;

  this._t = (this._t || 0) + Math.max(0, +dt || 0) * speed;
  let lt = this._t;
  if (lt > secs) lt = loop ? (lt % secs) : secs;

  const dp = sampleKeys(this._keys, 'dpos', lt) || [0, 0, 0];
  const dr = sampleKeys(this._keys, 'drot', lt) || [0, 0, 0];
  const ds = sampleKeys(this._keys, 'dscl', lt) || [0, 0, 0];
  const D = Math.PI / 180;
  const b = this._base;

  target.position.set(b.pos.x + dp[0], b.pos.y + dp[1], b.pos.z + dp[2]);
  target.rotation.set(b.rot.x + dr[0] * D, b.rot.y + dr[1] * D, b.rot.z + dr[2] * D);
  target.scale.set(
    Math.max(0.001, b.scl.x + ds[0]),
    Math.max(0.001, b.scl.y + ds[1]),
    Math.max(0.001, b.scl.z + ds[2])
  );
  try {
    target.updateMatrix();
    target.updateMatrixWorld(true);
  } catch (_) {}
});
