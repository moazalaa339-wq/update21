/* ==========================================================================
 * hawa_player_original_sobj.js
 * الشخصية الأصلية للاعب في محرك حوا — ككائن برمجي (Scripted Object)
 *
 * المصدر: engine.js في hawa-engine-full-fixed-v95.zip
 *   - PLAYER_DEF        : الإعدادات الافتراضية للشخصية (الألوان والنسب)
 *   - makeManRig()      : بناء الهيكل كامل بكل المفاصل والأجزاء (النمط الافتراضي suit + proportions man)
 *   - animRig()         : الأنيميشن الأصلي (مشي، جري، قفز، تنفس، رمش، حركة العين والرأس)
 *   - rigNeutral()      : الوضعية المحايدة (تستخدمها الأنيميشن عند قفل الحركة)
 *   - setLids / blinkAmt / startBlink / setSec : الرمش والعيون والقطعة الثانوية
 * الدوال المساعدة (clamp, _lerp, D2R, E) منقولة كما هي من المحرك.
 *
 * المفاصل المتاحة في rig (للإكسسوارات والتحكم):
 *   root, pelvis, waist, chest, neck, head, eyes[], lids, brows, lipU, lipD,
 *   cape[0] (نقطة تعليق الكيب في الظهر), L / R (الرجلين: hip, knee/shin, toe),
 *   AL / AR (الدراعين: sh, el, wr, fingers[], thumb[]), sec  (blob = null: دايرة الظل اتشالت)
 *
 * ملاحظة: الملف ده نسخة مطابقة لكود المحرك للشخصية الافتراضية. أي تعديل
 * (لبس، ألوان، إكسسوارات) يتعمل فوق المفاصل دي من غير ما يتغير الهيكل الأصلي.
 * ========================================================================== */
(function (Game, root) {
  const THREE = (typeof Game !== 'undefined' && Game.THREE) || window.THREE;
  const T = THREE;

// ---- from engine.js lines 79-79 : D2R
const D2R = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), E = .02;

// ---- from engine.js lines 16494-16501 : PLAYER_DEF
const PLAYER_DEF = {
  style: 'suit',                  
  skin: '#f5c08f', skinD: '#e0a070', hair: '#3a2616', iris: '#2a3f5a',
  shirt: '#f1f1ee', pants: '#34415e', jacket: '#34415e', tie: '#c0392b', shoes: '#1d1b1b', belt: '#1d1b1b',
  vest: '#4f5f2e', helmet: '#6a8040', glove: '#33353a', scarf: '#e0483c', pack: '#9c8553',
  hairStyle: 'short', beard: false, glasses: false, headScale: 1.0, proportions: 'man', rounded: false, noseSize: 1.7, belly: .6,
  abaya: '#1f2329', trim: '#c9a96e', hood: false
};

// ---- from engine.js lines 16575-16575 : PSC
const PSC = 1.2; let RIDE_SC = .9;   

// ---- from engine.js lines 16502-16502 : PCFG
const PCFG = JSON.parse(JSON.stringify(PLAYER_DEF));

// ---- from engine.js lines 17870-17870 : BLINK_DUR
const BLINK_DUR = .26;

// ---- from engine.js lines 18212-18394 : makeManRig
function makeManRig() {
  const P = PCFG, root = new T.Group();
  const dk = (hex, f) => new T.Color(hex).multiplyScalar(f);
  const RND = P.rounded === true;   
  const flat = (c, r = .8, m = 0) => new T.MeshStandardMaterial({color: c, roughness: r, metalness: m, flatShading: !RND});
  const jacketC = P.jacket || '#27324a', tieC = P.tie || '#c0392b';
  const C = {
    skin: flat(P.skin, .62), skinD: flat(P.skinD, .68), hair: flat(P.hair, .7),
    shirt: flat(P.shirt, .85), shirtD: flat(dk(P.shirt, .86), .88),
    jacket: flat(jacketC, .82), jacketD: flat(dk(jacketC, .72), .85),
    pants: flat(P.pants, .88), pantsD: flat(dk(P.pants, .8), .9),
    tie: flat(tieC, .7), tieD: flat(dk(tieC, .75), .75),
    boot: flat(P.shoes, .45, .1), sole: flat(0x15130f, .9), belt: flat(P.belt, .6), buckle: flat(0xd9b44a, .35, .65),
    dark: flat(0x22252b, .5, .3), glass: new T.MeshStandardMaterial({color: 0xbfe6ff, roughness: .1, metalness: .2, transparent: true, opacity: .28, flatShading: true}),
    eyeW: flat(0xfbfaf6, .25), iris: flat(P.iris, .3), pupil: flat(0x08080c, .25),
    lip: flat(0xb5645a, .6), mouthIn: flat(0x3a0f10, .8), cheek: flat(0xff8fa3, .9)
  };
  const jt = (par, x, y, z) => { const g = new T.Group(); g.position.set(x, y, z); par.add(g); return g; };
  const place = (m, par, x, y, z, rot) => { m.position.set(x, y, z); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); par.add(m); return m; };
  const bx = (par, w, h, d, mt, x, y, z, rot) => place(new T.Mesh(new T.BoxGeometry(w, h, d), mt), par, x, y, z, rot);
  const fru = (par, aTop, aBot, h, dz, mt, x, y, z, rot) => {
    const g = new T.CylinderGeometry(aTop * 1.4142, aBot * 1.4142, h, 4); g.rotateY(Math.PI / 4);
    const m = new T.Mesh(g, mt); m.scale.z = dz; return place(m, par, x, y, z, rot);
  };
  const rGeo = (w, h, d, r, tp) => {
    r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
    const g = new T.BoxGeometry(w, h, d, 8, 8, 8), ps = g.attributes.position, nr = g.attributes.normal;
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, v = new T.Vector3(), q = new T.Vector3();
    for (let i = 0; i < ps.count; i++) {
      v.fromBufferAttribute(ps, i);
      q.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
      v.sub(q); const l = v.length();
      if (l > 1e-6) { v.multiplyScalar(1 / l); nr.setXYZ(i, v.x, v.y, v.z); ps.setXYZ(i, q.x + v.x * r, q.y + v.y * r, q.z + v.z * r); }
      if (tp) { const k = tp(ps.getY(i)); ps.setX(i, ps.getX(i) * k); ps.setZ(i, ps.getZ(i) * k); }
    }
    return g;
  };
  const rbx = (par, w, h, d, mt, x, y, z, rot, r) => !RND ? bx(par, w, h, d, mt, x, y, z, rot) : place(new T.Mesh(rGeo(w, h, d, r != null ? r : Math.min(w, h, d) * .32), mt), par, x, y, z, rot);
  const rfru = (par, aTop, aBot, h, dz, mt, x, y, z, rot, r) => {
    if (!RND) return fru(par, aTop, aBot, h, dz, mt, x, y, z, rot);
    const m = new T.Mesh(rGeo(2 * aTop, h, 2 * aTop, r != null ? r : .05, yy => (aBot + (aTop - aBot) * (yy + h / 2) / h) / aTop), mt);
    m.scale.z = dz; return place(m, par, x, y, z, rot);
  };
  const disc = (par, rx, ry, dp, mt, x, y, z) => {   
    if (!RND) return bx(par, rx * 2, ry * 2, dp, mt, x, y, z);
    const g = new T.CylinderGeometry(1, 1, dp, 24); g.rotateX(Math.PI / 2);
    const m = new T.Mesh(g, mt); m.scale.set(rx, ry, 1); return place(m, par, x, y, z);
  };
  const cy = (par, rt, rb, h, mt, x, y, z, seg, rot) => place(new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 8), mt), par, x, y, z, rot);
  const HIP = .80, sec = [];   
  const spring = (o, o2) => { sec.push(Object.assign({o, m: 1, sg: 1, k: 90, d: 8, rx: o.rotation.x, rz: o.rotation.z, py: o.position.y, ly: 0}, o2 || {})); };

  const pelvis = jt(root, 0, HIP, 0);
  rbx(pelvis, .29, .14, .19, C.pants, 0, -.01, 0, null, .05);
  rbx(pelvis, .315, .12, .205, C.jacket, 0, .06, 0, null, .05);                                    
  bx(pelvis, .315, .02, .21, C.jacketD, 0, .005, 0);
  bx(pelvis, .012, .1, .212, C.jacketD, 0, .06, 0);                                    

  const waist = jt(pelvis, 0, .08, 0);
  rbx(waist, .29, .16, .195, C.jacket, 0, .08, 0, null, .06);
  const chest = jt(waist, 0, .16, 0);
  rfru(chest, .2, .175, .28, .825, C.jacket, 0, .14, 0, null, .07);                                
  bx(chest, .1, .24, .02, C.shirt, 0, .16, .142);                                      
  for (const sd of [-1, 1]) {
    bx(chest, .1, .26, .03, C.jacketD, sd * .1, .14, .145, [0, 0, sd * -.2]);          
    bx(chest, .03, .03, .015, C.dark, sd * .02, .0, .168);                             
  }
  bx(chest, .05, .03, .012, C.shirt, .12, .15, .145);                                  
  bx(chest, .07, .014, .02, C.jacketD, .12, .125, .15);
  const tie = jt(chest, 0, .25, .15);                                                  
  bx(tie, .045, .04, .035, C.tieD, 0, 0, 0);
  bx(tie, .05, .17, .018, C.tie, 0, -.12, .004);
  bx(tie, .05, .04, .018, C.tieD, 0, -.215, .004, [0, 0, Math.PI / 4]);
  spring(tie, {m: .7, sg: 1, k: 120, d: 7, lo: -.9, hi: .04});

  const neck = jt(chest, 0, .28, 0);
  
  cy(neck, .07, .08, .11, C.skin, 0, .04, 0, 10);
  cy(neck, .072, .082, .04, C.skinD, 0, .01, 0, 10);
  
  cy(neck, .095, .105, .028, C.shirt, 0, -.02, 0, 10);
  for (const sd of [-1, 1]) bx(neck, .04, .035, .018, C.shirtD, sd * .04, -.025, .1, [.15, sd * .3, sd * .15]);

  const head = jt(neck, 0, .05, 0);
  const aTop = .184, aBot = .148, hy0 = -.02, hy1 = .30;
  const zAt = y => aBot + (aTop - aBot) * (y - hy0) / (hy1 - hy0);
  rfru(head, aTop, aBot, hy1 - hy0, .96, C.skin, 0, (hy0 + hy1) / 2, 0, null, .07);
  const fz = y => zAt(y) * .96;                                                        
  for (const sd of [-1, 1]) {
    rbx(head, .03, .075, .055, C.skinD, sd * (aTop + .002), .1, -.005, null, .013);                 
    
  }
  rbx(head, .04, .045, .035, C.skinD, 0, .09, fz(.09) + .012, null, .014);                          
  const brows = [];
  for (const sd of [-1, 1]) brows.push(rbx(head, .065, .016, .022, C.hair, sd * .07, .165, fz(.165) + .004, [0, 0, sd * -.14], .007));
  const lipU = rbx(head, .07, .012, .02, C.lip, 0, .052, fz(.05) + .005, null, .0058);
  const lipD = rbx(head, .055, .012, .02, C.lip, 0, .04, fz(.04) + .004, null, .0058);
  bx(head, .05, .03, .012, C.mouthIn, 0, .046, fz(.046) - .004);
  const eyes = [], lids = [];
  for (const sd of [-1, 1]) {
    const ez = fz(.12), eg = jt(head, sd * .075, .12, ez);
    disc(eg, .044, .038, .022, C.eyeW, 0, 0, .002);
    disc(eg, .027, .031, .022, C.iris, 0, 0, .01);
    disc(eg, .015, .019, .022, C.pupil, 0, 0, .016);
    disc(eg, .0065, .0065, .022, C.eyeW, .011, .013, .022);
    eyes.push(eg);
    lids.push(disc(head, .05, .045, .014, C.skin, sd * .075, .12, ez + .036));
  }
  for (const l of lids) { l.userData.sy0 = l.scale.y; l.scale.y = .0001; l.visible = false; }
  const _hairFrom = head.children.length;
  const hs = P.hairStyle || 'short';
  rbx(head, .4, .085, .385, C.hair, 0, .305, -.004, null, .04);                                    
  rbx(head, .4, .2, .08, C.hair, 0, .2, -.165, null, .035);                                         
  for (const sd of [-1, 1]) rbx(head, .04, .14, .3, C.hair, sd * .183, .225, -.02, null, .018);     
  rbx(head, .26, .05, .06, C.hair, -.04, .275, .165, [0, 0, .07], .022);                      
  rbx(head, .12, .05, .05, C.hair, .13, .285, .155, [0, 0, -.25], .02);
  if (hs === 'long') { rbx(head, .4, .34, .08, C.hair, 0, .02, -.18, null, .035); for (const sd of [-1, 1]) rbx(head, .05, .26, .1, C.hair, sd * .185, .08, -.05, null, .022); }
  if (hs === 'bun') { place(new T.Mesh(new T.IcosahedronGeometry(.085, RND ? 2 : 0), C.hair), head, 0, .37, -.08); }
  head.children.slice(_hairFrom).forEach(m => { m.userData.hawaPart = 'hair'; });
  const _beardFrom = head.children.length;
  if (P.beard) { bx(head, .15, .06, .05, C.hair, 0, .005, fz(.01)); bx(head, .11, .02, .03, C.hair, 0, .066, fz(.066) + .012); }
  head.children.slice(_beardFrom).forEach(m => { m.userData.hawaPart = 'beard'; });
  if (P.glasses) {                                                                     
    const gz = fz(.12) + .03;
    for (const sd of [-1, 1]) {
      const cx = sd * .075;
      bx(head, .105, .012, .014, C.dark, cx, .162, gz); bx(head, .105, .012, .014, C.dark, cx, .082, gz);
      bx(head, .012, .08, .014, C.dark, cx - .0465, .122, gz); bx(head, .012, .08, .014, C.dark, cx + .0465, .122, gz);
      bx(head, .09, .068, .008, C.glass, cx, .122, gz);
      bx(head, .012, .012, .2, C.dark, sd * .1, .13, gz - .1);                          
    }
    bx(head, .03, .012, .014, C.dark, 0, .135, gz);
  }
  head.scale.setScalar((+P.headScale > 0 ? +P.headScale : 1.0) * .88);   

  const cape = [jt(chest, 0, .3, -.13)];

  const legs = {}, arms = {};
  for (const sd of [-1, 1]) {
    const nm = sd < 0 ? 'L' : 'R', hip = jt(pelvis, sd * .1, -.02, 0);
    rbx(hip, .155, .37, .17, C.pants, 0, -.175, 0, null, .06);
    bx(hip, .012, .33, .172, C.pantsD, 0, -.185, 0);                                     
    const knee = jt(hip, 0, -.37, 0);
    rfru(knee, .07, .06, .34, 1.05, C.pants, 0, -.17, 0, null, .04);
    const ank = jt(knee, 0, -.35, 0);
    rbx(ank, .16, .08, .175, C.pants, 0, .045, 0, null, .03);                                      
    rbx(ank, .15, .06, .17, C.boot, 0, -.005, .035, null, .028);
    bx(ank, .14, .04, .07, C.sole, 0, -.04, -.075);                                    
    bx(ank, .155, .025, .29, C.sole, 0, -.0475, .045);                                 
    const toe = jt(ank, 0, -.02, .13);
    rbx(toe, .15, .06, .1, C.boot, 0, .005, .045, null, .028);
    bx(toe, .155, .025, .1, C.sole, 0, -.0275, .05);
    legs[nm] = {hip, knee, ankle: ank, toe};
  }

  for (const sd of [-1, 1]) {
    const nm = sd < 0 ? 'L' : 'R', sh = jt(chest, sd * .225, .205, 0);
    rbx(sh, .13, .065, .13, C.jacket, sd * .012, .04, 0, [0, 0, sd * -.14], .03);            
    rbx(sh, .115, .32, .12, C.jacket, 0, -.145, 0, null, .05);
    const el = jt(sh, 0, -.27, 0);
    rbx(el, .1, .055, .1, C.jacket, 0, .0, 0, null, .025);
    rfru(el, .055, .048, .28, 1, C.jacket, 0, -.12, 0, null, .035);
    bx(el, .097, .03, .097, C.shirt, 0, -.255, 0);
    bx(el, .1, .012, .1, C.jacketD, 0, -.242, 0);
    const wr = jt(el, 0, -.26, 0);
    rbx(wr, .088, .085, .055, C.skin, 0, -.045, 0, null, .02);
    const fingers = [];
    for (let f = 0; f < 4; f++) {
      const L = .042 * (f === 1 ? 1.1 : f === 3 ? .85 : 1);
      const f1 = jt(wr, -.03 + f * .02, -.095, 0); bx(f1, .02, L, .032, C.skin, 0, -L / 2, 0);
      const f2 = jt(f1, 0, -L, 0); bx(f2, .019, L * .8, .03, C.skin, 0, -L * .4, 0);
      const f3 = jt(f2, 0, -L * .8, 0);
      fingers.push([f1, f2, f3]);
    }
    const t1 = jt(wr, -sd * .054, -.05, .015); t1.rotation.set(-.6, 0, -sd * .5);
    bx(t1, .025, .045, .028, C.skin, 0, -.022, 0);
    const t2 = jt(t1, 0, -.045, 0); bx(t2, .022, .035, .026, C.skin, 0, -.017, 0);
    arms[nm] = {sh, el, wr, fingers, thumb: [t1, t2]};
  }


  root.scale.setScalar(PSC);
  const st = {t: Math.random() * 10, blink: 2.5, blinkT: 0, land: 0, wasAir: false, pvy: 0, cw: cape.map(() => ({a: .1, v: 0, z: 0, zv: 0})), neutral: false, hip: 0, eyeTx: 0, eyeTy: 0, eyeNext: 1 + Math.random() * 2};
  return {root, pelvis, waist, chest, neck, head, eyes, lids, brows, lipU, lipD, fs: null, cape, L: legs.L, R: legs.R, AL: arms.L, AR: arms.R, st, hipY: HIP, sec, blob: null};
}

// ---- from engine.js lines 19124-19132 : rigNeutral
function rigNeutral(rig) {
  const st = rig.st; if (st.neutral) return; st.neutral = true;
  rig.pelvis.position.y = rig.hipY || .9; rig.pelvis.rotation.set(0, 0, 0);
  if (rig.sec) for (const e of rig.sec) { e.o.rotation.x = e.rx; e.o.rotation.z = e.rz; e.o.position.y = e.py; if (e.s) e.s.a = e.s.v = e.s.z = e.s.zv = 0; } rig.chest.rotation.set(0, 0, 0); rig.chest.scale.set(1, 1, 1);
  rig.neck.rotation.set(0, 0, 0);
  for (const sd of [rig.L, rig.R]) sd.toe.rotation.set(0, 0, 0);
  for (const a of [rig.AL, rig.AR]) { a.wr.rotation.set(0, 0, 0); for (const f of a.fingers) { f[0].rotation.x = .25; f[1].rotation.x = .35; f[2].rotation.x = .3; } }
  setLids(rig, 0);
}

// ---- from engine.js lines 19133-19313 : animRig
function animRig(rig, dt, s, locks) {
  const st = rig.st; st.neutral = false; st.t += dt;
  const k = Math.min(1, dt * 16), kS = Math.min(1, dt * 9), kF = Math.min(1, dt * 24), t = st.t;
  const run = s.run, air = s.air;
  const stride = s.moving ? (run ? 1 : .45 + .5 * s.sf) : 0;
  const ph = s.ph, sL = Math.sin(ph), sR = -sL, cL = Math.cos(ph), cR = -cL;
  if (st.wasAir && !air) st.land = Math.min(1, Math.max(st.land, (-st.pvy - 4) / 20));
  st.wasAir = air; st.pvy = s.vy; st.land = Math.max(0, st.land - dt * 3.4);
  const land = clamp(st.land * 1.4, 0, 1);
  const lock = key => locks && locks.has(key);
  const set = (key, o, x, y, z, kk) => { if (key && lock(key)) return; o.rotation.x = _lerp(o.rotation.x, x, kk || k); o.rotation.y = _lerp(o.rotation.y, y, kk || k); o.rotation.z = _lerp(o.rotation.z, z, kk || k); };
  const fall = air ? clamp(-s.vy / 14, -1, 1) : 0;        
  const legPose = (c, sn) => {
    if (air) {
      const up = 1 - Math.max(0, fall);
      return c === 0 ? {hip: -.55 * up - .15, knee: .95 * up + .25, ank: .3, toe: .4} : {hip: .22 - .1 * fall, knee: .45 + .2 * up, ank: .1, toe: .25};
    }
    const amp = run ? 1.0 : .52 + .12 * s.sf, sw = Math.max(0, Math.cos(c === 0 ? ph : ph + Math.PI));
    const hip = -amp * sn * stride + .02;
    const knee = stride * ((run ? .22 : .12) + (run ? 1.15 : .6) * Math.pow(sw, 1.2)) + land * .9;
    const back = Math.max(0, -sn);
    return {hip: hip - land * .5, knee, ank: -(hip + knee) * .72 + back * stride * .25, toe: (stride ? -back * .55 * stride + sw * .25 * stride : 0)};
  };
  const lp = legPose(0, sL), rp = legPose(1, sR);
  set('lLeg', rig.L.hip, lp.hip, 0, .02, k); set('lShin', rig.L.knee, lp.knee, 0, 0, k); set('lFoot', rig.L.ankle, lp.ank, 0, 0, k);
  set('rLeg', rig.R.hip, rp.hip, 0, -.02, k); set('rShin', rig.R.knee, rp.knee, 0, 0, k); set('rFoot', rig.R.ankle, rp.ank, 0, 0, k);
  rig.L.toe.rotation.x = _lerp(rig.L.toe.rotation.x, lp.toe, k); rig.R.toe.rotation.x = _lerp(rig.R.toe.rotation.x, rp.toe, k);
  const lean = air ? .1 + .12 * Math.max(0, -fall) : (s.moving ? (run ? .2 : .06 + .05 * s.sf) * stride + clamp(-s.az * .006, -.06, .1) : 0) + land * .15;
  const turnRoll = clamp(-s.turn * .028 * Math.min(1, s.hv / 5), -.16, .16);
  const bob = air ? 0 : .036 * stride * (Math.cos(2 * ph) - 1) - land * .17 + Math.sin(t * 1.6) * .002;
  const sway = air ? 0 : .045 * stride * Math.sin(ph);
  const idle = s.moving ? 0 : 1, wsh = Math.sin(t * .45) * .022 * idle, br = Math.sin(t * 1.7);
  /* لف الرأس مع الكاميرا: نابض مستمر من غير قفزة عند ±180°.
     العين تسبق، الرأس يلحق (مع تجاوز بسيط)، والرقبة والصدر يشاركوا.
     لما الكاميرا تعدي ورا الشخصية الرأس بيرجع للأمام بنعومة بدل ما يقلب للناحية التانية. */
  const LOOK_MAX = 1.4;
  const ca = Math.atan2(Math.sin(s.camRel || 0), Math.cos(s.camRel || 0)), caA = Math.abs(ca);
  const sat = LOOK_MAX * Math.tanh(caA / LOOK_MAX * 1.2);
  const fadeB = 1 - (() => { const u = clamp((caA - 2.25) / (3.0 - 2.25), 0, 1); return u * u * (3 - 2 * u); })();
  const wantHy = Math.sign(ca) * sat * fadeB * (s.moving ? .55 : 1);
  if (st.hy == null) { st.hy = wantHy; st.hv = 0; }
  const sdt = Math.min(dt, .033);
  if (!lock('head')) {
    st.hv += ((wantHy - st.hy) * 62 - st.hv * 9.5) * sdt;
    st.hy += st.hv * sdt;
    st.hy = clamp(st.hy, -LOOK_MAX * 1.08, LOOK_MAX * 1.08);
  }
  const tgt = st.hy * .55;                    // حصة الرأس
  const tgtNeck = st.hy * .3;                 // حصة الرقبة
  const tgtChest = st.hy * .15;               // حصة الصدر
  if (Math.abs(st.hv) > 3.2 && !(st.blinkT > 0) && st.blink > .4) startBlink(st);   // رمشة مع اللفة السريعة
  rig.pelvis.position.y = _lerp(rig.pelvis.position.y, (rig.hipY || .9) + bob, kF);
  rig.pelvis.rotation.y = _lerp(rig.pelvis.rotation.y, air ? 0 : .2 * stride * sL, k);
  rig.pelvis.rotation.z = _lerp(rig.pelvis.rotation.z, sway + wsh + turnRoll * .5, k);
  rig.pelvis.rotation.x = _lerp(rig.pelvis.rotation.x, lean * .25 + land * .12, k);
  set('spine', rig.waist, lean * .45 + br * .006, air ? 0 : -.14 * stride * sL, -sway * .6 - wsh * .8 + turnRoll * .4, k);
  rig.chest.rotation.x = _lerp(rig.chest.rotation.x, lean * .45 - .02 * br * idle, k);
  rig.chest.rotation.y = _lerp(rig.chest.rotation.y, (air ? 0 : -.2 * stride * sL) + tgtChest, k);
  rig.chest.rotation.z = _lerp(rig.chest.rotation.z, -sway * .5 + turnRoll * .3, k);
  rig.chest.scale.y = 1 + .014 * br; rig.chest.scale.z = 1 + .02 * br;
  const hp = -lean * .85 + clamp((s.camPitch - .35) * .5, -.4, .4) + land * .1;
  set('head', rig.head, hp, tgt, -turnRoll * .5, kS);
  if (s.local) {
    VoiceChat.tick(); try { VoiceChat.tickSpatial(); } catch(_){}
    const sh = VoiceChat.headShakeAmount();
    // إيماءة كلام واضحة: رأس لأعلى/أسفل + اهتزاز خفيف جانبي مع الصوت
    const baseHx = hp, baseHy = tgt, baseHz = -turnRoll * .5;
    const baseNx = -lean * .15, baseNy = tgtNeck;
    if (!rig._voiceNod) rig._voiceNod = { x: 0, z: 0 };
    const nodAmt = (+VOICE_CFG.nodAmount || 0.38);
    const nodSpd = (+VOICE_CFG.nodSpeed || 7.2);
    if (sh > 0.0008) {
      const tt = performance.now() * 0.001;
      const intensity = Math.min(1.35, sh * 10);
      // موجة أقوى لأعلى/أسفل أثناء الكلام
      const nod = Math.sin(tt * nodSpd) * 0.7 + Math.sin(tt * nodSpd * 1.85 + 0.35) * 0.35
                + Math.sin(tt * nodSpd * 0.55 + 1.1) * 0.18;
      const targetNod = nod * nodAmt * intensity;
      // اهتزاز جانبي خفيف يتناسب مع مستوى الصوت
      const side = Math.sin(tt * nodSpd * 2.4 + 0.6) * 0.22 + Math.sin(tt * nodSpd * 4.1) * 0.1;
      const targetSide = side * nodAmt * 0.55 * intensity;
      rig._voiceNod.x = _lerp(rig._voiceNod.x, targetNod, Math.min(1, dt * 14));
      rig._voiceNod.z = _lerp(rig._voiceNod.z, targetSide, Math.min(1, dt * 14));
    } else {
      rig._voiceNod.x = _lerp(rig._voiceNod.x, 0, Math.min(1, dt * 9));
      rig._voiceNod.z = _lerp(rig._voiceNod.z, 0, Math.min(1, dt * 9));
      if (Math.abs(rig._voiceNod.x) < 0.001) rig._voiceNod.x = 0;
      if (Math.abs(rig._voiceNod.z) < 0.001) rig._voiceNod.z = 0;
    }
    rig.head.rotation.x = baseHx + rig._voiceNod.x;
    rig.head.rotation.y = baseHy;
    rig.head.rotation.z = baseHz + (rig._voiceNod.z || 0);
    if (rig.neck) {
      rig.neck.rotation.x = baseNx + rig._voiceNod.x * 0.42;
      rig.neck.rotation.y = baseNy;
      rig.neck.rotation.z = (rig._voiceNod.z || 0) * 0.45;
    }
  }
  if (!s.local) {
    rig.neck.rotation.x = _lerp(rig.neck.rotation.x, -lean * .15, k);
    rig.neck.rotation.y = _lerp(rig.neck.rotation.y, tgtNeck, kS);
  }
  // للوكل: الرقبة اتظبطت مع إيماءة الصوت فوق
  if (s.local) {
    st.eyeNext = (st.eyeNext != null ? st.eyeNext : 1) - dt;
    if (st.eyeNext <= 0) {
      const idle = !s.moving && Math.abs(s.camRel || 0) < 0.08;
      if (idle && Math.random() < 0.72) {
        st.eyeTx = (Math.random() - 0.5) * 0.38;
        st.eyeTy = (Math.random() - 0.5) * 0.2;
        st.eyeNext = 0.55 + Math.random() * 2.2;
      } else {
        st.eyeTx = 0; st.eyeTy = 0;
        st.eyeNext = 1.2 + Math.random() * 2.8;
      }
    }
  }
  const eyeFade = 1 - (() => { const u = clamp((caA - 2.9) / .24, 0, 1); return u; })();
  const erBase = clamp((Math.sign(ca) * sat - st.hy) * eyeFade * 1.1, -.5, .5);
  const er = erBase + (st.eyeTx || 0);
  const ex = -hp * .4 + (st.eyeTy || 0);
  const kEye = Math.min(1, dt * 22);
  for (const e of rig.eyes) { e.rotation.y = _lerp(e.rotation.y, er, kEye); e.rotation.x = _lerp(e.rotation.x, ex, kEye); }
  st.blink -= dt;
  if (st.blink <= 0) {
    startBlink(st);
    st.blink = (Math.random() < 0.2 ? 0.45 : (2.0 + Math.random() * 3.2));
  }
  st.blinkT = Math.max(0, st.blinkT - dt);
  setLids(rig, blinkAmt(st));
  if (s.local) applyFace(rig, localFace(rig), dt);
  const aA = run ? 1.0 : .6 * (.5 + .5 * s.sf);
  const arm = (a, sn, sd, kyL, kyF) => {
    let x, z, el, yw = 0;
    if (air) { x = -.5 - .6 * Math.max(0, -fall) - .25 * Math.max(0, fall); z = sd * (.55 + .5 * Math.max(0, fall)); el = -.45; }
    else if (s.moving) { x = aA * sn * stride; z = sd * (.07 + .05 * stride); el = -(run ? 1.05 : .5) * stride - .1 - .35 * Math.max(0, -sn) * stride * (run ? 1 : .4); yw = -sd * .06 * stride; }
    else { x = .04 + Math.sin(t * 1.7 + (sd > 0 ? 0 : .6)) * .012; z = sd * (.09 + .01 * br); el = -.16 + wsh; }
    set(kyL, a.sh, x - land * .35, yw, z, k); set(kyF, a.el, el - land * .4, 0, 0, k);
    const curl = air ? .7 : s.moving ? (run ? .95 : .55) : .3 + .04 * br;
    a.wr.rotation.x = _lerp(a.wr.rotation.x, s.moving ? -.12 : -.05, k);
    for (let f = 0; f < 4; f++) { const c = curl * (1 + (f - 1.5) * .06), F = a.fingers[f]; F[0].rotation.x = _lerp(F[0].rotation.x, c * .7, kF); F[1].rotation.x = _lerp(F[1].rotation.x, c * 1.0, kF); F[2].rotation.x = _lerp(F[2].rotation.x, c * .75, kF); }
    a.thumb[0].rotation.x = _lerp(a.thumb[0].rotation.x, -.6 + curl * .25, kF); a.thumb[1].rotation.x = _lerp(a.thumb[1].rotation.x, curl * .5, kF);
  };
  arm(rig.AL, sL, -1, 'lArm', 'lForearm'); arm(rig.AR, sR, 1, 'rArm', 'rForearm');
  const nC = Math.max(1, rig.cape.length);
  const base = clamp(s.fz * .055 + Math.max(0, -s.vy) * .028 + (s.moving ? .12 : .025) + Math.min(1, s.hv / 8) * .14, -.25, 1.45);
  const side = clamp(-s.fx * .05 - s.turn * .08, -.75, .75);
  const wind = Math.sin(t * 2.1) * .012 + Math.sin(t * 5.3) * .006;
  for (let i = 0; i < nC; i++) {
    const c = st.cw[i] || (st.cw[i] = {a: .08, v: 0, z: 0, zv: 0});
    const lag = .35 + .09 * i;                 
    const fl = (Math.sin(t * 6.5 + i * 1.15) * .04 + Math.sin(t * 1.7 + i * .7) * .015) * Math.min(1.2, s.hv / 5 + .3);
    const tx = base * lag + fl + wind * (1 + i * .08);
    const tz = side * (.4 + .12 * i) + Math.sin(t * 3.2 + i) * .008;
    const stiff = 95 - i * 4;                   
    const damp = Math.exp(-(7.5 + i * .35) * dt);
    c.v += (tx - c.a) * stiff * dt; c.v *= damp; c.a += c.v * dt;
    c.zv += (tz - c.z) * stiff * dt; c.zv *= damp; c.z += c.zv * dt;
    const ax = clamp(c.a, -.55, 1.55) * (i === 0 ? 1 : .85);
    const az = clamp(c.z, -.8, .8) * (i === 0 ? .55 : .92);
    rig.cape[i].rotation.x = ax;
    rig.cape[i].rotation.z = az;
    rig.cape[i].rotation.y = Math.sin(t * 1.4 + i * .9) * .015 * Math.min(1, s.hv / 7);
  }
  if (rig.sec) {
    const dts = Math.min(dt, .05);
    for (const e of rig.sec) {
      const S2 = e.s || (e.s = {a: 0, v: 0, z: 0, zv: 0}), m = e.m;
      const tx = (s.fz * .045 + (s.moving ? .06 + Math.min(1, s.hv / 8) * .14 : 0) + (air ? -clamp(s.vy / 18, -1, 1) * .5 : 0)) * m * e.sg;
      const tz = clamp(-s.fx * .04 - s.turn * .05, -.7, .7) * m;
      const dmp = Math.exp(-e.d * dts);
      S2.v += (tx - S2.a) * e.k * dts; S2.v *= dmp; S2.a += S2.v * dts;
      S2.zv += (tz - S2.z) * e.k * dts; S2.zv *= dmp; S2.z += S2.zv * dts;
      const step = (!air && s.moving) ? Math.sin(2 * ph) * .03 * stride * m * e.sg : 0;   
      e.o.rotation.x = e.rx + clamp(S2.a, e.lo != null ? e.lo : -1.1, e.hi != null ? e.hi : 1.1) + step;
      e.o.rotation.z = e.rz + clamp(S2.z, -.8, .8);
      if (e.ly) e.o.position.y = e.py - land * e.ly;
    }
  }
}

// ---- from engine.js lines 17878-17894 : setLids
function setLids(rig, bl) {
  if (!rig || !rig.lids) return;
  const c = Math.max(0, Math.min(1, bl || 0));
  for (const l of rig.lids) {
    let d = l.userData.lid;
    if (!d) {
      const g = l.geometry; if (g && !g.boundingBox) g.computeBoundingBox();
      const h = g && g.boundingBox ? (g.boundingBox.max.y - g.boundingBox.min.y) : .08;
      const sy0 = l.userData.sy0 != null ? l.userData.sy0 : 1;
      d = l.userData.lid = {y: l.position.y, H: h * sy0, sy0};
    }
    const sc = Math.max(.0001, c * 1.04);
    l.scale.y = d.sy0 * sc;
    l.position.y = d.y + d.H * .5 * (1 - sc) + d.H * .06 * c;
    l.visible = c > .02;
  }
}

// ---- from engine.js lines 17871-17877 : blinkAmt
function blinkAmt(st) {
  if (!st || !(st.blinkT > 0)) return 0;
  const p = 1 - st.blinkT / (st.blinkD || BLINK_DUR);
  if (p < .3) { const u = p / .3; return 1 - (1 - u) * (1 - u); }
  if (p < .44) return 1;
  const u = (p - .44) / .56; return 1 - u * u * (3 - 2 * u);
}

// ---- from engine.js lines 17895-17898 : startBlink
function startBlink(st, force) {
  if (!st || (st.blinkT > 0 && !force)) return;
  st.blinkD = BLINK_DUR + Math.random() * .05; st.blinkT = st.blinkD;
}

// ---- from engine.js lines 4700-4740 : setSec
function setSec(s, force) {
  const B = document.body;
  const dockOpen = !B.classList.contains('hide-dock') && S._secPanelOpen !== false;
  // نفس القسم واللوحة ظاهرة → إخفاء اللوحة شمال + شيل تحديد الزر
  if (!force && S.section === s && dockOpen) {
    B.classList.add('hide-dock');
    S._secPanelOpen = false;
    try {
      $$('#secs [data-sec],#mSecs [data-sec]').forEach(b => b.classList.remove('on'));
      document.querySelectorAll('#mBarSecs [data-m-sec]').forEach(b => b.classList.remove('on'));
    } catch (_) {}
    try {
      const bd = document.getElementById('tglDock');
      if (bd) { bd.classList.add('off'); }
    } catch (_) {}
    try { setTimeout(resize, 40); } catch (_) {}
    return;
  }
  // فتح / تبديل قسم
  B.classList.remove('hide-dock');
  S._secPanelOpen = true;
  S.section = s;
  $('#catP').hidden = s !== 'objects';
  $('#progP').hidden = s !== 'prog';
  $('#sobjP').hidden = s !== 'sobj';
  try { const cp = document.getElementById('convP'); if (cp) cp.hidden = s !== 'conv'; if (s === 'conv' && window.HawaConvRender) window.HawaConvRender(); } catch (_) {}
  try { const pp = $('#progressP'); if (pp) pp.hidden = s !== 'progress'; } catch (_) {}
  $$('#secs [data-sec],#mSecs [data-sec]').forEach(b => b.classList.toggle('on', b.dataset.sec === s));
  try {
    document.querySelectorAll('#mBarSecs [data-m-sec]').forEach(b => {
      b.classList.toggle('on', b.getAttribute('data-m-sec') === s);
    });
  } catch (_) {}
  try {
    const bd = document.getElementById('tglDock');
    if (bd) bd.classList.remove('off');
  } catch (_) {}
  $('#dockTitle').textContent = {objects: 'الكائنات', prog: 'قسم البرمجة', sobj: 'كائنات برمجية', conv: 'تحويل 3D', progress: 'حفظ التقدم'}[s] || s;
  if (s === 'progress') { try { prList(); } catch (_) {} }
  try { setTimeout(resize, 40); } catch (_) {}
}

// ---- from engine.js lines 19123-19123 : _lerp
const _lerp = (a, b, k) => a + (b - a) * k;

  // ---------- تركيب الشخصية على الكائن
  const rig = makeManRig();
  root.add(rig.root);

  // ---------- أنيميشن أصلي: الحركة بتتحسب من سرعة الكائن نفسه
  let prev = null, hv = 0, airY = 0, ph = 0;
  Game.onUpdate(function (dt) {
    dt = Math.min(dt || 0.016, 0.05);
    const p = root.position;
    if (prev) {
      const dx = p.x - prev.x, dz = p.z - prev.z;
      const sp = Math.hypot(dx, dz) / Math.max(dt, 1e-4);
      hv += (sp - hv) * Math.min(1, dt * 8);
    }
    prev = { x: p.x, y: p.y, z: p.z };
    ph += dt * (2.2 + hv * 0.35);
    const moving = hv > 0.3;
    airY = p.y;
    animRig(rig, dt, {
      moving: moving, run: hv > 4, air: false, ph: ph, sf: Math.min(1, hv / 5.5), hv: hv,
      vy: 0, turn: 0, az: 0, fz: 0, fx: 0, camRel: 0, camPitch: 0
    }, new Set());
  });

  root.userData.__bqCleanup = function () {
    try { root.remove(rig.root); } catch (e) {}
  };
})(Game, root);

