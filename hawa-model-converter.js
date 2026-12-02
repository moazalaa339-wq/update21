/* Hawa Engine — قسم التحويل 3D
 * يحوّل GLB / GLTF / FBX (binary) إلى تعريف كائن برمجي (sobj) ينضاف لـ S.sdefs
 * بدون أي مكتبة خارجية.
 */
(function (global) {
  'use strict';

  const MAX_BYTES = Infinity; // مفيش حد لحجم الملف الأصلي
  const CT = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2],
               5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  /* ---------- مصفوفات 4x4 (column-major) ---------- */
  function mul(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function fromTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
    const [x, y, z, w] = q;
    return [
      (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
      2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
      2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }
  function fromEulerDeg(deg, order) { // order: 'XYZ' افتراضي في FBX
    const [rx, ry, rz] = deg.map(d => d * Math.PI / 180);
    const mx = [1,0,0,0, 0,Math.cos(rx),Math.sin(rx),0, 0,-Math.sin(rx),Math.cos(rx),0, 0,0,0,1];
    const my = [Math.cos(ry),0,-Math.sin(ry),0, 0,1,0,0, Math.sin(ry),0,Math.cos(ry),0, 0,0,0,1];
    const mz = [Math.cos(rz),Math.sin(rz),0,0, -Math.sin(rz),Math.cos(rz),0,0, 0,0,1,0, 0,0,0,1];
    const mats = { X: mx, Y: my, Z: mz };
    const o = order || 'XYZ';
    // XYZ intrinsic => Rz * Ry * Rx
    return mul(mul(mats[o[2]], mats[o[1]]), mats[o[0]]);
  }
  function applyM(m, v) {
    return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
            m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
            m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];
  }
  function applyDir(m, v) { // اتجاه (نورمال): من غير الإزاحة + تطبيع
    const x = m[0]*v[0] + m[4]*v[1] + m[8]*v[2];
    const y = m[1]*v[0] + m[5]*v[1] + m[9]*v[2];
    const z = m[2]*v[0] + m[6]*v[1] + m[10]*v[2];
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  }
  const IDENT = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];

  /* ---------- GLB / GLTF ---------- */
  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('ملف GLB غير صالح');
    let off = 12, json = null, bin = null;
    while (off + 8 <= buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      const data = new Uint8Array(buf, off + 8, len);
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(data));
      else if (type === 0x004E4942) bin = data;
      off += 8 + len;
    }
    if (!json) throw new Error('GLB بدون JSON');
    const buffers = (json.buffers || []).map((b, i) => (i === 0 && bin) ? bin : null);
    return { json, buffers };
  }

  function b64ToBytes(s) {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  // files: Map(name → ArrayBuffer) للـ .bin الخارجية
  function parseGLTF(text, extFiles) {
    const json = JSON.parse(text);
    const buffers = (json.buffers || []).map(b => {
      if (!b.uri) return null;
      if (b.uri.startsWith('data:')) return b64ToBytes(b.uri.split(',')[1]);
      const key = decodeURIComponent(b.uri).split('/').pop().toLowerCase();
      const f = extFiles && extFiles.get(key);
      return f ? new Uint8Array(f) : null;
    });
    const missing = (json.buffers || []).find((b, i) => buffers[i] === null);
    if (missing) throw new Error('ملف الـ bin الخارجي (' + (missing.uri || '') + ') مش مرفوع — ارفعه مع الـ gltf');
    return { json, buffers };
  }

  function readAccessor(doc, idx) {
    const acc = doc.json.accessors[idx];
    const bv = doc.json.bufferViews[acc.bufferView];
    const [, size] = CT[acc.componentType];
    const n = NC[acc.type], stride = bv.byteStride || size * n;
    const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const bytes = doc.buffers[bv.buffer];
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float32Array(acc.count * n);
    const norm = acc.normalized && acc.componentType !== 5126;
    const maxV = acc.componentType === 5121 ? 255 : acc.componentType === 5123 ? 65535 : acc.componentType === 5120 ? 127 : acc.componentType === 5122 ? 32767 : 4294967295;
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < n; k++) {
      const p = base + i * stride + k * size;
      let v;
      switch (acc.componentType) {
        case 5126: v = dv.getFloat32(p, true); break;
        case 5125: v = dv.getUint32(p, true); break;
        case 5123: v = dv.getUint16(p, true); break;
        case 5122: v = dv.getInt16(p, true); break;
        case 5121: v = dv.getUint8(p); break;
        case 5120: v = dv.getInt8(p); break;
      }
      if (norm) v = Math.max(v / maxV, -1);
      out[i * n + k] = v;
    }
    return out;
  }

  /* ---------- الصور (التكستشر) ---------- */
  function bytesToB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function imageDataURL(doc, imgIdx, extFiles) {
    const img = doc.json.images && doc.json.images[imgIdx];
    if (!img) return null;
    if (img.bufferView !== undefined) {
      const bv = doc.json.bufferViews[img.bufferView];
      const bytes = doc.buffers[bv.buffer];
      if (!bytes) return null;
      const u8 = bytes.subarray((bv.byteOffset || 0), (bv.byteOffset || 0) + bv.byteLength);
      return 'data:' + (img.mimeType || 'image/png') + ';base64,' + bytesToB64(u8);
    }
    if (img.uri) {
      if (img.uri.startsWith('data:')) return img.uri;
      const name = decodeURIComponent(img.uri).split('/').pop().toLowerCase();
      const f = extFiles && extFiles.get(name);
      if (!f) return null;
      const ext = name.split('.').pop();
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      return 'data:' + mime + ';base64,' + bytesToB64(new Uint8Array(f));
    }
    return null;
  }
  /* يرجّع مادة الـ primitive: لون + خامة + لمعان + صورة اللون (data URL) */
  function materialOf(doc, matIdx, extFiles, cache) {
    const def = { color: [0.8, 0.8, 0.8], metal: 0, rough: 0.7, tex: null };
    if (matIdx === undefined || !doc.json.materials) return def;
    if (cache.has(matIdx)) return cache.get(matIdx);
    const mat = doc.json.materials[matIdx] || {};
    const pbr = mat.pbrMetallicRoughness || {};
    const out = {
      color: (pbr.baseColorFactor || [1, 1, 1, 1]).slice(0, 3),
      metal: pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0,
      rough: pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.7,
      tex: null
    };
    const bct = pbr.baseColorTexture;
    if (bct && doc.json.textures && doc.json.textures[bct.index]) {
      const src = doc.json.textures[bct.index].source;
      if (src !== undefined) out.tex = imageDataURL(doc, src, extFiles);
    }
    cache.set(matIdx, out);
    return out;
  }

  function extractGLTFMeshes(doc, extFiles) {
    const j = doc.json, meshes = [], matCache = new Map();
    const walk = (ni, parent) => {
      const node = j.nodes[ni];
      const local = node.matrix ? node.matrix : fromTRS(node.translation, node.rotation, node.scale);
      const world = parent ? mul(parent, local) : local;
      if (node.mesh !== undefined) {
        for (const prim of j.meshes[node.mesh].primitives) {
          if (prim.mode !== undefined && prim.mode !== 4) continue;
          const a = prim.attributes;
          if (a.POSITION === undefined) continue;
          const pos = readAccessor(doc, a.POSITION);
          const nor = a.NORMAL !== undefined ? readAccessor(doc, a.NORMAL) : null;
          const uv = a.TEXCOORD_0 !== undefined ? readAccessor(doc, a.TEXCOORD_0) : null;
          const cnt = pos.length / 3;
          const P = new Float32Array(cnt * 3), N = nor ? new Float32Array(cnt * 3) : null;
          for (let i = 0; i < cnt; i++) {
            P.set(applyM(world, [pos[i*3], pos[i*3+1], pos[i*3+2]]), i * 3);
            if (N) N.set(applyDir(world, [nor[i*3], nor[i*3+1], nor[i*3+2]]), i * 3);
          }
          const I = prim.indices !== undefined
            ? Uint32Array.from(readAccessor(doc, prim.indices))
            : Uint32Array.from({ length: cnt }, (_, i) => i);
          const mi = materialOf(doc, prim.material, extFiles, matCache);
          meshes.push({ P, N, U: uv, I, color: mi.color, metal: mi.metal, rough: mi.rough, tex: mi.tex });
        }
      }
      for (const c of node.children || []) walk(c, world);
    };
    const scene = j.scenes ? j.scenes[j.scene || 0] : null;
    const roots = scene ? scene.nodes : j.nodes.map((_, i) => i);
    for (const r of roots || []) walk(r, null);
    return meshes;
  }

  /* ---------- أجزاء بأسمائها (للكائن البرمجي المحوّل) ----------
     بيرجع قايمة أجزاء (مش مدمجة): كل جزء باسمه الأصلي + عيلته + هندسته بالإحداثيات العالمية.
     اسم الجزء = أقرب أب باسم "نظيف" (زي amgprojone_door_R_25)، والعيلة = الاسم من غير أرقام التكرار. */
  function extractGLTFParts(doc) {
    const j = doc.json, out = [], matCache = new Map(), parentOf = new Map();
    (j.nodes || []).forEach((n, i) => (n.children || []).forEach(c => parentOf.set(c, i)));
    const isPartName = (nm) => {
      if (!nm || !/_\d+$/.test(nm)) return false;
      if (/^Object_\d+$/i.test(nm)) return false;            // Object_N wrappers مش أجزاء
      const tok = nm.split('_')[0];
      return nm.split(tok).length === 2;                     // اسم واحد (مش متكرر زي sub-mesh)
    };
    const partOf = (ni) => {
      let c = ni;
      while (c !== undefined) {
        const nm = (j.nodes[c] && j.nodes[c].name) || '';
        if (isPartName(nm)) return nm;
        c = parentOf.get(c);
      }
      return '(unnamed)';
    };
    const walk = (ni, parent) => {
      const node = j.nodes[ni];
      const local = node.matrix ? node.matrix : fromTRS(node.translation, node.rotation, node.scale);
      const world = parent ? mul(parent, local) : local;
      if (node.mesh !== undefined) {
        const part = partOf(ni);
        for (const prim of j.meshes[node.mesh].primitives) {
          if (prim.mode !== undefined && prim.mode !== 4) continue;
          const a = prim.attributes;
          if (a.POSITION === undefined) continue;
          const pos = readAccessor(doc, a.POSITION);
          const nor = a.NORMAL !== undefined ? readAccessor(doc, a.NORMAL) : null;
          const cnt = pos.length / 3;
          const P = new Float32Array(cnt * 3), N = nor ? new Float32Array(cnt * 3) : null;
          for (let i = 0; i < cnt; i++) {
            P.set(applyM(world, [pos[i*3], pos[i*3+1], pos[i*3+2]]), i * 3);
            if (N) N.set(applyDir(world, [nor[i*3], nor[i*3+1], nor[i*3+2]]), i * 3);
          }
          const I = prim.indices !== undefined
            ? Uint32Array.from(readAccessor(doc, prim.indices))
            : Uint32Array.from({ length: cnt }, (_, i) => i);
          const mi = materialOf(doc, prim.material, new Map(), matCache);
          out.push({
            part, family: part.replace(/(_\d+){1,2}$/, ''),
            P, N, I, color: mi.color, metal: mi.metal, rough: mi.rough,
            tris: (I.length / 3) | 0
          });
        }
      }
      for (const c of node.children || []) walk(c, world);
    };
    const scene = j.scenes ? j.scenes[j.scene || 0] : null;
    const roots = scene ? scene.nodes : j.nodes.map((_, i) => i);
    for (const r of roots || []) walk(r, null);
    return out;
  }
  /* GLB → قايمة أجزاء بأسمائها. بيشتغل مع ArrayBuffer */
  function loadNamedParts(buf) {
    return extractGLTFParts(parseGLB(buf));
  }
  /* FBX (binary) → نفس شكل الأجزاء بالظبط (async لأن فك الضغط async) */
  async function loadNamedPartsFBX(buf) {
    const tree = await parseFBX(buf);
    return extractFBXMeshes(tree).map(m => {
      const part = m.part || '(unnamed)';
      return { part, family: part.replace(/(_\d+){1,2}$/, ''), P: m.P, N: m.N, I: m.I,
               color: m.color, metal: 0, rough: 0.7, tris: (m.I.length / 3) | 0 };
    });
  }

  /* ---------- FBX (binary) ---------- */
  const FBX_MAGIC = 'Kaydara FBX Binary  ';
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح ما بيدعمش فك الضغط');
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function parseFBX(buf) {
    const u8 = new Uint8Array(buf);
    const magic = new TextDecoder().decode(u8.subarray(0, 20));
    if (magic !== FBX_MAGIC) throw new Error('FBX من النوع ASCII — حوّله لـ Binary من برنامجك (Blender: Binary) أو صدّره كـ GLB');
    const dv = new DataView(buf);
    const version = dv.getUint32(23, true);
    const wide = version >= 7500;
    const hdr = wide ? 25 : 13;
    const rd = wide ? (o => Number(dv.getBigUint64(o, true))) : (o => dv.getUint32(o, true));
    const dec = new TextDecoder();

    async function readProp(p) {
      const t = String.fromCharCode(u8[p]); p++;
      const scalar = { Y: [2, 'i16'], C: [1, 'u8'], I: [4, 'i32'], F: [4, 'f32'], D: [8, 'f64'], L: [8, 'i64'] };
      if (scalar[t]) {
        const [sz, k] = scalar[t];
        let v;
        if (k === 'i16') v = dv.getInt16(p, true);
        else if (k === 'u8') v = u8[p];
        else if (k === 'i32') v = dv.getInt32(p, true);
        else if (k === 'f32') v = dv.getFloat32(p, true);
        else if (k === 'f64') v = dv.getFloat64(p, true);
        else v = Number(dv.getBigInt64(p, true));
        return { v, next: p + sz };
      }
      if (t === 'S' || t === 'R') {
        const len = dv.getUint32(p, true); p += 4;
        const s = t === 'S' ? dec.decode(u8.subarray(p, p + len)) : u8.slice(p, p + len);
        return { v: s, next: p + len };
      }
      const lt = t.toLowerCase();
      if ('fdli'.includes(lt) || t === 'b') {
        const count = dv.getUint32(p, true), enc = dv.getUint32(p + 4, true), clen = dv.getUint32(p + 8, true);
        p += 12;
        const esz = { f: 4, d: 8, l: 8, i: 4, b: 1 }[lt];
        const raw = enc === 1 ? await inflate(u8.subarray(p, p + clen)) : u8.subarray(p, p + count * esz);
        const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
        let arr;
        if (lt === 'f') arr = new Float32Array(ab);
        else if (lt === 'd') arr = new Float64Array(ab);
        else if (lt === 'i') arr = new Int32Array(ab);
        else if (lt === 'l') arr = Float64Array.from(new BigInt64Array(ab), x => Number(x));
        else arr = new Uint8Array(ab);
        return { v: arr, next: p + clen };
      }
      throw new Error('نوع property غير معروف: ' + t);
    }

    return await fbxTree(u8, dv, wide, hdr, rd, readProp);
  }

  // نسخة مختصرة وصحيحة لقراءة شجرة FBX
  async function fbxTree(u8, dv, wide, hdr, rd, readProp) {
    const dec = new TextDecoder();
    async function level(p, end) {
      const out = [];
      while (p < end) {
        const endOff = rd(p);
        if (endOff === 0) { p += hdr; break; }
        const numProps = rd(p + (wide ? 8 : 4));
        const propLen = rd(p + (wide ? 16 : 8));
        const nameLen = u8[p + (wide ? 24 : 12)];
        const name = dec.decode(u8.subarray(p + (wide ? 25 : 13), p + (wide ? 25 : 13) + nameLen));
        let q = p + (wide ? 25 : 13) + nameLen;
        const props = [];
        for (let i = 0; i < numProps; i++) { const r = await readProp(q); props.push(r.v); q = r.next; }
        const children = endOff > q ? await level(q, endOff) : [];
        out.push({ name, props, children });
        p = endOff;
      }
      return out;
    }
    return await level(27, u8.length);
  }

  const child = (n, name) => (n.children || []).find(c => c.name === name);
  const kids = (n, name) => (n.children || []).filter(c => c.name === name);
  function prop70(node, key) {
    const p70 = child(node, 'Properties70'); if (!p70) return null;
    const p = p70.children.find(c => c.props[0] === key); return p ? p : null;
  }
  function vec(node, key, def) {
    const p = prop70(node, key);
    return p ? [p.props[4], p.props[5], p.props[6]].map(Number) : def;
  }

  function extractFBXMeshes(tree) {
    const objRoot = tree.find(n => n.name === 'Objects');
    const conns = tree.find(n => n.name === 'Connections');
    if (!objRoot) throw new Error('FBX بدون Objects');
    const byId = new Map(), parents = new Map(), children = new Map();
    for (const o of objRoot.children) if (o.props.length) byId.set(o.props[0], o);
    if (conns) for (const c of conns.children) {
      if (c.name !== 'C' || c.props[0] !== 'OO') continue;
      const [, childId, parentId] = c.props;
      if (!parents.has(childId)) parents.set(childId, []);
      parents.get(childId).push(parentId);
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId).push(childId);
    }
    // مصفوفة العالم للموديل
    const worldCache = new Map();
    function localOf(m) {
      const t = vec(m, 'Lcl Translation', [0, 0, 0]);
      const r = vec(m, 'Lcl Rotation', [0, 0, 0]);
      const s = vec(m, 'Lcl Scaling', [1, 1, 1]);
      const ro = prop70(m, 'RotationOrder');
      const order = ['XYZ','XZY','YZX','YXZ','ZXY','ZYX'][ro ? ro.props[4] : 0] || 'XYZ';
      const R = fromEulerDeg(r, order);
      const T = [1,0,0,0, 0,1,0,0, 0,0,1,0, t[0], t[1], t[2], 1];
      const S = [s[0],0,0,0, 0,s[1],0,0, 0,0,s[2],0, 0,0,0,1];
      return mul(T, mul(R, S));
    }
    function worldOf(id, depth = 0) {
      if (worldCache.has(id)) return worldCache.get(id);
      const m = byId.get(id);
      const local = m && m.name === 'Model' ? localOf(m) : IDENT;
      const pid = (parents.get(id) || []).find(pp => byId.has(pp) && byId.get(pp).name === 'Model');
      const w = (pid !== undefined && depth < 64) ? mul(worldOf(pid, depth + 1), local) : local;
      worldCache.set(id, w);
      return w;
    }
    const meshes = [];
    for (const g of objRoot.children) {
      if (g.name !== 'Geometry' || g.props[2] !== 'Mesh') continue;
      const verts = child(g, 'Vertices')?.props[0];
      const pvi = child(g, 'PolygonVertexIndex')?.props[0];
      if (!verts || !pvi) continue;
      // الموديل الأب
      const modelId = (parents.get(g.props[0]) || []).find(id => byId.has(id) && byId.get(id).name === 'Model');
      const W = modelId !== undefined ? worldOf(modelId) : IDENT;
      // تفكيك polygons إلى triangles (fan) مع مراعاة النهاية السالبة
      const cornerIdx = [];
      let poly = [];
      for (let k = 0; k < pvi.length; k++) {
        let v = pvi[k];
        const last = v < 0;
        if (last) v = ~v;
        poly.push({ v, k });
        if (last) {
          for (let t = 1; t < poly.length - 1; t++) cornerIdx.push(poly[0], poly[t], poly[t + 1]);
          poly = [];
        }
      }
      // طبقات normal و UV
      const ln = child(g, 'LayerElementNormal');
      const lu = child(g, 'LayerElementUV');
      const getLayer = (layer, valueName, indexName) => {
        if (!layer) return null;
        const vals = child(layer, valueName)?.props[0] || null;
        const idxArr = child(layer, indexName)?.props[0] || null;
        const map = child(layer, 'MappingInformationType')?.props[0];
        const ref = child(layer, 'ReferenceInformationType')?.props[0];
        return { vals, idxArr, map, ref };
      };
      const NL = getLayer(ln, 'Normals', 'NormalsIndex');
      const UL = getLayer(lu, 'UV', 'UVIndex');
      const pick = (L, corner, vIdx) => {
        if (!L || !L.vals) return null;
        let i = L.map === 'ByPolygonVertex' ? corner.k : vIdx;
        if (L.ref !== 'Direct' && L.idxArr) i = L.idxArr[i];
        return i;
      };
      const n = cornerIdx.length;
      const P = new Float32Array(n * 3), N = NL && NL.vals ? new Float32Array(n * 3) : null;
      const U = UL && UL.vals ? new Float32Array(n * 2) : null;
      const I = new Uint32Array(n);
      for (let c = 0; c < n; c++) {
        const corner = cornerIdx[c];
        const v = corner.v;
        const q = applyM(W, [verts[v*3], verts[v*3+1], verts[v*3+2]]);
        P.set(q, c * 3);
        if (N) {
          const ni = pick(NL, corner, v);
          const nv = applyDir(W, [NL.vals[ni*3], NL.vals[ni*3+1], NL.vals[ni*3+2]]);
          N.set(nv, c * 3);
        }
        if (U) {
          const ui = pick(UL, corner, v);
          U[c*2] = UL.vals[ui*2]; U[c*2+1] = UL.vals[ui*2+1];
        }
        I[c] = c;
      }
      // اسم الجزء = اسم الـ Model الأب (زي ما هو في الملف)
      const mdlObj = modelId !== undefined ? byId.get(modelId) : null;
      const partName = mdlObj ? String(mdlObj.props[1] || '').split('\u0000')[0] : '(unnamed)';
      // لون من أول Material مربوط بالموديل
      let color = [0.8, 0.8, 0.8];
      const matId = (children.get(modelId) || []).find(id => byId.has(id) && byId.get(id).name === 'Material');
      if (matId !== undefined) {
        const mo = byId.get(matId);
        const dc = mo && (prop70(mo, 'DiffuseColor') || prop70(mo, 'Diffuse'));
        if (dc) color = [dc.props[4], dc.props[5], dc.props[6]].map(Number);
      }
      if (n) meshes.push({ P, N, U, I, color, part: partName });
    }
    return meshes;
  }

  /* ---------- ميزانية المحرك ----------
   مفيش حد لحجم الملف الأصلي اللي بترفعه. بس الكائن البرمجي لازم يفضل خفيف عشان المحرك يستوعبه،
   فالمحوّل بيبسّط الموديل تلقائياً لحد الميزانية دي (بتقلل المثلثات وتصغّر النقط والتكستشر). */
  const TARGET_TRIS = Infinity; // مفيش تبسيط: عدد المثلثات بيفضل زي الأصل بالظبط
  const TEX_MAX = 4096;         // الصورة لو أبعادها ≤ 4096 بتتنقل زي ما هي (من غير إعادة ترميز)
  const TEX_SIDE = TEX_MAX;

  /* ---------- تجميع الأجزاء بنفس الخامة (عدد أجزاء أقل = كود أخف) ---------- */
  function mergeByMaterial(meshes) {
    const texIds = new Map();
    const groups = new Map();
    for (const m of meshes) {
      let tid = -1;
      if (m.tex) { if (!texIds.has(m.tex)) texIds.set(m.tex, texIds.size); tid = texIds.get(m.tex); }
      const key = m.color.map(v => (+v).toFixed(3)).join(',') + '|' + tid + '|' +
                  (+(m.metal || 0)).toFixed(3) + '|' + (+(m.rough ?? 0.7)).toFixed(3);
      let g = groups.get(key);
      if (!g) {
        g = { color: m.color.slice(), tex: m.tex || null, metal: m.metal || 0, rough: m.rough ?? 0.7, parts: [] };
        groups.set(key, g);
      }
      g.parts.push(m);
    }
    const out = [];
    for (const g of groups.values()) {
      const nv = g.parts.reduce((s, m) => s + m.P.length / 3, 0);
      const ni = g.parts.reduce((s, m) => s + m.I.length, 0);
      const P = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni);
      const hasN = g.parts.every(m => m.N && m.N.length);
      const N = hasN ? new Float32Array(nv * 3) : null;
      let vo = 0, io = 0;
      for (const m of g.parts) {
        const cnt = m.P.length / 3;
        P.set(m.P, vo * 3);
        if (m.U && m.U.length >= cnt * 2) U.set(m.U.subarray(0, cnt * 2), vo * 2);
        if (N) N.set(m.N.subarray(0, cnt * 3), vo * 3);
        for (let j = 0; j < m.I.length; j++) I[io + j] = m.I[j] + vo;
        vo += cnt; io += m.I.length;
      }
      out.push({ P, N, U, I, color: g.color, tex: g.tex, metal: g.metal, rough: g.rough });
    }
    return out;
  }

  /* ---------- تبسيط بتجميع النقط (Vertex clustering) ----------
   كل النقط اللي جوه خلية حجمها cell بتتدمج في نقطة واحدة (متوسطها).
   بنلاقي حجم الخلية اللي بيدّي عدد المثلثات قريب من الميزانية. */
  function triCountOf(meshes) { return meshes.reduce((s, m) => s + m.I.length / 3, 0); }

  function clusterMesh(m, cell, bmin) {
    const P = m.P, n = P.length / 3;
    const keyOf = new Map();
    const remap = new Int32Array(n);
    const sx = [], sy = [], sz = [], su = [], sv = [], sn = [], cnt = [];
    const hasN = !!m.N, hasU = !!(m.U && m.U.length >= n * 2);
    for (let v = 0; v < n; v++) {
      const ix = Math.floor((P[v * 3] - bmin[0]) / cell);
      const iy = Math.floor((P[v * 3 + 1] - bmin[1]) / cell);
      const iz = Math.floor((P[v * 3 + 2] - bmin[2]) / cell);
      const key = ix + ',' + iy + ',' + iz;
      let id = keyOf.get(key);
      if (id === undefined) {
        id = cnt.length; keyOf.set(key, id);
        sx.push(0); sy.push(0); sz.push(0); su.push(0); sv.push(0); sn.push([0, 0, 0]); cnt.push(0);
      }
      remap[v] = id;
      sx[id] += P[v * 3]; sy[id] += P[v * 3 + 1]; sz[id] += P[v * 3 + 2];
      if (hasU) { su[id] += m.U[v * 2]; sv[id] += m.U[v * 2 + 1]; }
      if (hasN) { sn[id][0] += m.N[v * 3]; sn[id][1] += m.N[v * 3 + 1]; sn[id][2] += m.N[v * 3 + 2]; }
      cnt[id]++;
    }
    const nc = cnt.length;
    const outP = new Float32Array(nc * 3), outU = hasU ? new Float32Array(nc * 2) : null;
    const outN = hasN ? new Float32Array(nc * 3) : null;
    for (let id = 0; id < nc; id++) {
      const c = cnt[id];
      outP[id * 3] = sx[id] / c; outP[id * 3 + 1] = sy[id] / c; outP[id * 3 + 2] = sz[id] / c;
      if (outU) { outU[id * 2] = su[id] / c; outU[id * 2 + 1] = sv[id] / c; }
      if (outN) {
        const a = sn[id], l = Math.hypot(a[0], a[1], a[2]) || 1;
        outN[id * 3] = a[0] / l; outN[id * 3 + 1] = a[1] / l; outN[id * 3 + 2] = a[2] / l;
      }
    }
    const tris = [];
    const I = m.I;
    for (let t = 0; t < I.length; t += 3) {
      const a = remap[I[t]], b = remap[I[t + 1]], c = remap[I[t + 2]];
      if (a !== b && b !== c && a !== c) tris.push(a, b, c);
    }
    return { P: outP, N: outN, U: outU, I: Uint32Array.from(tris), color: m.color, tex: m.tex, metal: m.metal, rough: m.rough };
  }

  function simplifyToBudget(meshes, target) {
    if (triCountOf(meshes) <= target) return meshes;
    const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
    for (const m of meshes) for (let i = 0; i < m.P.length; i += 3)
      for (let k = 0; k < 3; k++) { const v = m.P[i + k]; if (v < bmin[k]) bmin[k] = v; if (v > bmax[k]) bmax[k] = v; }
    const diag = Math.hypot(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]) || 1;
    let lo = diag / 20000, hi = diag * 2, best = null;
    // بحث ثنائي (هندسي) عن أصغر تبسيط ما يتعداش الميزانية
    for (let it = 0; it < 20; it++) {
      const mid = Math.sqrt(lo * hi);
      const res = meshes.map(m => clusterMesh(m, mid, bmin)).filter(m => m.I.length >= 3);
      const t = triCountOf(res);
      if (t > target) lo = mid; else { hi = mid; best = res; }
    }
    return best || meshes.map(m => clusterMesh(m, hi, bmin)).filter(m => m.I.length >= 3);
  }

  /* ---------- تصغير التكستشر (بيقلل حجم الكود جداً) ---------- */
  function shrinkTexture(src) {
    return new Promise(resolve => {
      try {
        if (typeof Image === 'undefined' || typeof document === 'undefined') return resolve(null);
        const img = new Image();
        img.onload = () => {
          if ((img.width || 0) <= TEX_MAX && (img.height || 0) <= TEX_MAX) return resolve(src);
          try {
            const s = Math.min(1, TEX_SIDE / Math.max(img.width || 1, img.height || 1));
            const w = Math.max(1, Math.round((img.width || 1) * s)), h = Math.max(1, Math.round((img.height || 1) * s));
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            c.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL('image/webp', 0.92));
          } catch (e) { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = src;
      } catch (e) { resolve(null); }
    });
  }

  /* ---------- توسيط الموديل ----------
   X و Z حوالين نقطة الكائن، و Y أسفل الموديل عند 0 (يقف على الأرض). */
  function centerMeshes(meshes) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const m of meshes) for (let i = 0; i < m.P.length; i += 3)
      for (let k = 0; k < 3; k++) { const v = m.P[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
    if (!isFinite(mn[0])) return [1, 1, 1];
    const c = [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2];
    for (const m of meshes) for (let i = 0; i < m.P.length; i += 3)
      for (let k = 0; k < 3; k++) m.P[i + k] -= c[k];
    return [0, 1, 2].map(k => +(mx[k] - mn[k]).toFixed(4));
  }

  /* ---------- ترميز ثنائي مضغوط ----------
   النقط: Uint16 داخل صندوق الموديل · الـ UV: Uint16 داخل صندوقه · النورمال: Int8 · الفهارس: Uint16/Uint32 */
  function b64Of(typed) {
    const u = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // سلسلة JS مقسّمة على سطور (كل سطر ≤ 8000 حرف) عشان المحرر يفضل مقروء
  function jsStr(s) {
    if (!s) return '""';
    const out = [];
    for (let i = 0; i < s.length; i += 8000) out.push(JSON.stringify(s.slice(i, i + 8000)));
    return out.join(' +\n      ');
  }
  /* ترميز النورمال: octahedral — كل نورمال بـ 2 × Int16 (4 بايت) بدقة أعلى بكتير من Int8 اللي كان بـ 3 بايت */
  const OCT_S = 32767;
  function octSgn(v) { return v >= 0 ? 1 : -1; }
  function octEncode(x, y, z) {
    const L = (Math.abs(x) + Math.abs(y) + Math.abs(z)) || 1;
    let ox = x / L, oy = y / L;
    if (z / L < 0) {
      const fx = (1 - Math.abs(oy)) * octSgn(ox);
      const fy = (1 - Math.abs(ox)) * octSgn(oy);
      ox = fx; oy = fy;
    }
    return [ox, oy];
  }
  function octDecode(ox, oy) {
    let x = ox, y = oy, z = 1 - Math.abs(x) - Math.abs(y), s = 1;
    if (z < 0) {
      const tx = (1 - Math.abs(y)) * octSgn(x);
      const ty = (1 - Math.abs(x)) * octSgn(y);
      x = tx; y = ty; s = -1;
    }
    z = s * (1 - Math.abs(x) - Math.abs(y));
    const len = Math.hypot(x, y, z) || 1;
    return [x / len, y / len, z / len];
  }

  /* دمج النقط المكررة بالظبط (نفس الموقع المتكمّم + نفس النورمال + نفس الـ UV).
     ده ضغط من غير أي فقد في الشكل: المثلثات زي ما هي، بس النقط المكررة بتتشال.
     (الـ FBX غالباً بيكرر النقط لكل مثلث، فالفايدة هنا بتبقى كبيرة). */
  function weldVerts(pq, uq, nq, I) {
    const n = pq.length / 3, map = new Map(), remap = new Int32Array(n);
    const P = [], U = uq ? [] : null, N = nq ? [] : null;
    let nv = 0;
    for (let v = 0; v < n; v++) {
      let key = pq[v * 3] + ',' + pq[v * 3 + 1] + ',' + pq[v * 3 + 2];
      if (uq) key += '|' + uq[v * 2] + ',' + uq[v * 2 + 1];
      if (nq) key += '|' + nq[v * 2] + ',' + nq[v * 2 + 1];
      let id = map.get(key);
      if (id === undefined) {
        id = nv++; map.set(key, id);
        P.push(pq[v * 3], pq[v * 3 + 1], pq[v * 3 + 2]);
        if (uq) U.push(uq[v * 2], uq[v * 2 + 1]);
        if (nq) N.push(nq[v * 2], nq[v * 2 + 1]);
      }
      remap[v] = id;
    }
    const outI = new Uint32Array(I.length);
    for (let i = 0; i < I.length; i++) outI[i] = remap[I[i]];
    return {
      pq: Uint16Array.from(P), uq: uq ? Uint16Array.from(U) : null,
      nq: nq ? Int16Array.from(N) : null, I: outI, nv
    };
  }

  function quantize(meshes) {
    const B = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const m of meshes) for (let i = 0; i < m.P.length; i += 3)
      for (let k = 0; k < 3; k++) { const v = m.P[i + k]; if (v < B[k]) B[k] = v; if (v > B[k + 3]) B[k + 3] = v; }
    if (!isFinite(B[0])) { B[0] = B[1] = B[2] = 0; B[3] = B[4] = B[5] = 0; }
    const parts = meshes.map(m => {
      const n = m.P.length / 3;
      // النقط: Uint16 داخل صندوق الموديل
      const pq0 = new Uint16Array(n * 3);
      for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) {
        const span = (B[k + 3] - B[k]) || 1;
        pq0[v * 3 + k] = Math.round(Math.min(1, Math.max(0, (m.P[v * 3 + k] - B[k]) / span)) * 65535);
      }
      // الـ UV: Uint16 داخل صندوقه
      let uq0 = null, ub = [0, 0, 0, 0];
      if (m.U && m.U.length >= n * 2) {
        let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
        for (let v = 0; v < n; v++) {
          const a = m.U[v * 2], b = m.U[v * 2 + 1];
          if (a < u0) u0 = a; if (a > u1) u1 = a; if (b < v0) v0 = b; if (b > v1) v1 = b;
        }
        ub = [u0, v0, u1, v1];
        uq0 = new Uint16Array(n * 2);
        for (let v = 0; v < n; v++) {
          uq0[v * 2] = Math.round(((m.U[v * 2] - u0) / ((u1 - u0) || 1)) * 65535);
          uq0[v * 2 + 1] = Math.round(((m.U[v * 2 + 1] - v0) / ((v1 - v0) || 1)) * 65535);
        }
      }
      // النورمال: octahedral على Int16
      let nq0 = null;
      if (m.N) {
        nq0 = new Int16Array(n * 2);
        for (let v = 0; v < n; v++) {
          const o = octEncode(m.N[v * 3], m.N[v * 3 + 1], m.N[v * 3 + 2]);
          nq0[v * 2] = Math.round(Math.max(-1, Math.min(1, o[0])) * OCT_S);
          nq0[v * 2 + 1] = Math.round(Math.max(-1, Math.min(1, o[1])) * OCT_S);
        }
      }
      // دمج النقط المكررة بالظبط
      const W = weldVerts(pq0, uq0, nq0, m.I);
      const wide = W.nv > 65535;
      const iq = wide ? new Uint32Array(W.I) : Uint16Array.from(W.I);
      return {
        p: b64Of(W.pq), u: W.uq ? b64Of(W.uq) : '', n: W.nq ? b64Of(W.nq) : '', i: b64Of(iq),
        w: wide ? 4 : 2, ub,
        c: m.color.map(v => +(+v).toFixed(3)),
        r: +(+(m.rough ?? 0.7)).toFixed(3), m: +(+(m.metal ?? 0)).toFixed(3), t: -1, nv: W.nv
      };
    });
    return { B: B.map(v => +(+v).toFixed(4)), parts };
  }

  /* ---------- كود الكائن البرمجي (مستقل بالكامل) ---------- */
  function buildSobjCode(name, meshes, texList) {
    const q = quantize(meshes);
    meshes.forEach((m, i) => { q.parts[i].t = m.texIndex ?? -1; });
    const safeName = String(name).replace(/[\r\n*\/\\]/g, ' ');
    const texLines = texList.length ? texList.map(jsStr).join(',\n    ') : '';
    const partLines = q.parts.map(p =>
      '    { p: ' + jsStr(p.p) + ',\n' +
      '      u: ' + jsStr(p.u) + ', n: ' + jsStr(p.n) + ', i: ' + jsStr(p.i) + ', w: ' + p.w + ',\n' +
      '      ub: ' + JSON.stringify(p.ub) + ', c: ' + JSON.stringify(p.c) +
      ', r: ' + p.r + ', m: ' + p.m + ', t: ' + p.t + ' }').join(',\n');
    return [
      '// موديل محوّل من: ' + safeName,
      '// Hawa Engine — كائن برمجي مستقل (كل الداتا جوه الملف، مش مرتبط بأي ملف خارجي)',
      '(function (Game, root) {',
      '  "use strict";',
      '  if (!root) return;',
      '  var THREE = (typeof window !== "undefined" && window.THREE) || (Game && (Game.THREE || Game.T)) || null;',
      '  if (!THREE) return;',
      '',
      '  var BOX = ' + JSON.stringify(q.B) + ';',
      '  var TEXTURES = [' + (texLines ? '\n    ' + texLines + '\n  ' : '') + '];',
      '  var PARTS = [',
      partLines,
      '  ];',
      '',
      '  function bytesOf(s) {',
      '    if (!s) return null;',
      '    var bin = atob(s), u = new Uint8Array(bin.length);',
      '    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);',
      '    return u.buffer;',
      '  }',
      '  function loadTexture(src) {',
      '    try {',
      '      var t = new THREE.TextureLoader().load(src);',
      '      t.flipY = false;',
      '      if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;',
      '      return t;',
      '    } catch (e) { return null; }',
      '  }',
      '  function octDec(a, b) {',
      '    var x = a, y = b, z = 1 - Math.abs(x) - Math.abs(y), s = 1;',
      '    if (z < 0) {',
      '      var tx = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);',
      '      y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = tx; s = -1;',
      '    }',
      '    z = s * (1 - Math.abs(x) - Math.abs(y));',
      '    var len = Math.sqrt(x * x + y * y + z * z) || 1;',
      '    return [x / len, y / len, z / len];',
      '  }',
      '  var textures = TEXTURES.map(loadTexture);',
      '  var col = new THREE.Color();',
      '',
      '  for (var k = 0; k < PARTS.length; k++) {',
      '    var q = PARTS[k];',
      '    var pq = new Uint16Array(bytesOf(q.p));',
      '    var n = pq.length / 3, pos = new Float32Array(n * 3);',
      '    for (var v = 0; v < n; v++) for (var a = 0; a < 3; a++)',
      '      pos[v * 3 + a] = BOX[a] + pq[v * 3 + a] / 65535 * (BOX[a + 3] - BOX[a]);',
      '    var g = new THREE.BufferGeometry();',
      '    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));',
      '    if (q.n) {',
      '      var nq = new Int16Array(bytesOf(q.n)), nr = new Float32Array(n * 3);',
      '      for (var j = 0; j < n; j++) {',
      '        var d = octDec(nq[j * 2] / 32767, nq[j * 2 + 1] / 32767);',
      '        nr[j * 3] = d[0]; nr[j * 3 + 1] = d[1]; nr[j * 3 + 2] = d[2];',
      '      }',
      '      g.setAttribute("normal", new THREE.BufferAttribute(nr, 3));',
      '    }',
      '    if (q.u) {',
      '      var uq = new Uint16Array(bytesOf(q.u)), uv = new Float32Array(n * 2);',
      '      for (var w = 0; w < n; w++) {',
      '        uv[w * 2] = q.ub[0] + uq[w * 2] / 65535 * (q.ub[2] - q.ub[0]);',
      '        uv[w * 2 + 1] = q.ub[1] + uq[w * 2 + 1] / 65535 * (q.ub[3] - q.ub[1]);',
      '      }',
      '      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));',
      '    }',
      '    g.setIndex(new THREE.BufferAttribute(q.w === 4 ? new Uint32Array(bytesOf(q.i)) : new Uint16Array(bytesOf(q.i)), 1));',
      '    if (!q.n) g.computeVertexNormals();',
      '    col.setRGB(q.c[0], q.c[1], q.c[2], THREE.SRGBColorSpace || undefined);',
      '    var mp = { color: col.clone(), roughness: q.r, metalness: q.m };',
      '    if (q.t >= 0 && textures[q.t]) mp.map = textures[q.t];',
      '    var mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial(mp));',
      '    mesh.castShadow = true;',
      '    mesh.receiveShadow = true;',
      '    mesh.name = "part_" + k;',
      '    root.add(mesh);',
      '  }',
      '})(typeof Game !== "undefined" ? Game : null, typeof root !== "undefined" ? root : null);',
    ].join('\n');
  }

  /* ---------- الواجهة ----------
   مفيش حد أقصى لحجم الملف. الملف الخام بيتقري في الذاكرة بس ومش بيتحفظ في أي مكان. */
  async function convertFiles(files) {
    const list = Array.from(files || []);
    if (!list.length) throw new Error('مفيش ملف');
    const main = list.find(f => /\.(glb|gltf|fbx)$/i.test(f.name));
    if (!main) throw new Error('لازم ملف fbx أو glb أو gltf');
    const ext = main.name.split('.').pop().toLowerCase();
    let meshes;
    if (ext === 'glb') {
      const extFiles = new Map();
      for (const f of list) if (f !== main) extFiles.set(f.name.toLowerCase(), await f.arrayBuffer());
      meshes = extractGLTFMeshes(parseGLB(await main.arrayBuffer()), extFiles);
    } else if (ext === 'gltf') {
      const extFiles = new Map();
      for (const f of list) if (f !== main) extFiles.set(f.name.toLowerCase(), await f.arrayBuffer());
      meshes = extractGLTFMeshes(parseGLTF(await main.text(), extFiles), extFiles);
    } else {
      meshes = extractFBXMeshes(await parseFBX(await main.arrayBuffer()));
    }
    if (!meshes.length) throw new Error('مفيش ميش قابل للتحويل في الملف');
    const name = main.name.replace(/\.(glb|gltf|fbx)$/i, '');
    const sourceTris = Math.round(triCountOf(meshes));
    let parts = mergeByMaterial(meshes);
    // التبسيط اتشال من المسار: المثلثات بتفضل كلها
    // التكستشر: نفس الصورة مرة واحدة، مصغّرة
    const texMap = new Map(), texList = [];
    for (const m of parts) {
      if (!m.tex) continue;
      if (!texMap.has(m.tex)) {
        const small = await shrinkTexture(m.tex);
        texMap.set(m.tex, small ? texList.length : -1);
        if (small) texList.push(small);
      }
      m.texIndex = texMap.get(m.tex);
      if (m.texIndex < 0) m.texIndex = -1;
    }
    const size = centerMeshes(parts);
    const tris = Math.round(triCountOf(parts));
    const code = buildSobjCode(name, parts, texList);
    return { name, code, size, meshCount: parts.length, triangles: tris, sourceTriangles: sourceTris,
             simplified: tris < sourceTris, codeKB: +(code.length / 1024).toFixed(1) };
  }

  global.HawaModelConverter = { convertFiles, parseGLB, parseGLTF, parseFBX, buildSobjCode, octEncode, octDecode, weldVerts, loadNamedParts, loadNamedPartsFBX };
})(typeof window !== 'undefined' ? window : globalThis);
