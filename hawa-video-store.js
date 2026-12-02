/* ===================================================================
   هوا فيديو — تخزين مشاريع الفيديو جوه مجلد مشروع البناء
   شكل المجلد:
     <مجلد المشروع>/
       hawa video projects/
         <اسم المشروع>/
           video-project.json   ← كل بيانات المشروع (الكائنات، التايم لاين، الحركات، الكيز)
   - كل مشروع فيديو ليه مجلد باسمه، وكل حاجة بتتحفظ جواه.
   - المجلد ده هو المصدر الأساسي لمشاريع الفيديو.
   - لو القراءة من المجلد فشلت أو فاضي، hawa-project.json بيفضل فيه القائمة القديمة (احتياطي / ترحيل).
   - المشروع المتمسح بيتشال مجلده، ولو الإزالة ما نفعتش بيتعلّم جوه الملف إنه محذوف عشان ما يرجعش.
   =================================================================== */
(function (global) {
  'use strict';
  if (global.HawaVideoStore) return;

  const DIR_NAME = 'hawa video projects';
  const FILE_NAME = 'video-project.json';
  const FORMAT = 'hawa-video-project-v1';
  const MAX_NAME = 80;
  const DELETED_MARK = '#deleted';
  // آخر نص اتكتب لكل مجلد مشروع — عشان ما نكتبش نفس الملف مرتين
  const lastText = new WeakMap();
  // المجلدات اللي الجلسة دي قرأتها أو كتبتها بس — ما نمسحش غيرها (أمان: ما نمسحش حاجة ما اتحمّلتش)
  const knownNames = new WeakMap();
  function known(root) {
    let s = knownNames.get(root);
    if (!s) { s = new Set(); knownNames.set(root, s); }
    return s;
  }

  // اسم المجلد = اسم المشروع، بعد شيل الحروف اللي ممنوعة في أسماء الملفات بس
  function folderBase(name) {
    let s = String(name == null ? '' : name)
      .replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '')
      .trim();
    s = Array.from(s).slice(0, MAX_NAME).join('').trim();
    if (!s) s = 'مشروع';
    if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(s)) s += '_';
    return s;
  }

  // أسماء المجلدات لكل المشاريع، ولو في اسمين متشابهين بنضيف رقم عشان ما يتداخلوش
  function folderNames(list) {
    const used = new Set();
    return list.map(function (p) {
      const base = folderBase(p && p.name);
      let n = base, i = 2;
      while (used.has(n.toLowerCase())) n = base + ' (' + (i++) + ')';
      used.add(n.toLowerCase());
      return n;
    });
  }

  async function writeText(dir, name, text) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
  }

  async function readText(dir, name) {
    const fh = await dir.getFileHandle(name);
    const file = await fh.getFile();
    return file.text();
  }

  // المجلد ده مشروع فيديو فعلاً؟ (ملف المشروع موجود وسليم ومكتوب بالشكل بتاعنا)
  async function isOurs(dir) {
    try {
      const j = JSON.parse(await readText(dir, FILE_NAME));
      return !!(j && j.format === FORMAT);
    } catch (_) { return false; }
  }

  /* يكتب مشاريع الفيديو في المجلد:
     - كل مشروع في مجلده، والملف بيتكتب بس لو اتغيّر
     - المشاريع اللي اتمسحت من التطبيق بتتشال مجلداتها */
  async function write(root, list) {
    if (!root) return false;
    const top = await root.getDirectoryHandle(DIR_NAME, { create: true });
    const arr = (Array.isArray(list) ? list : []).filter(function (p) { return p && p.id != null; });
    const names = folderNames(arr);
    let cache = lastText.get(root);
    if (!cache) { cache = new Map(); lastText.set(root, cache); }

    const present = new Map();
    for await (const entry of top.entries()) {
      const name = entry[0], ent = entry[1];
      if (ent && ent.kind === 'directory') present.set(name, ent);
    }

    const keep = new Set();
    const kn = known(root);
    for (let i = 0; i < arr.length; i++) {
      const name = names[i];
      keep.add(name);
      kn.add(name);
      const text = JSON.stringify({ format: FORMAT, project: arr[i] }, null, 2);
      if (present.has(name) && cache.get(name) === text) continue;
      const dir = present.get(name) || await top.getDirectoryHandle(name, { create: true });
      await writeText(dir, FILE_NAME, text);
      cache.set(name, text);
    }

    for (const entry of present) {
      const name = entry[0], ent = entry[1];
      if (keep.has(name)) continue;
      if (!kn.has(name)) continue; // مجلد الجلسة ما قرأتهوش ولا كتبته → ما نمسحوش
      if (cache.get(name) === DELETED_MARK) continue;
      if (!(await isOurs(ent))) continue; // ملف تالف أو مجلد مش بتاعنا → ما نلمسوش
      try { await top.removeEntry(name, { recursive: true }); } catch (_) {}
      // لو المجلد لسه موجود (الجهاز ما بيمسحش مجلدات) نعلّم الملف إنه محذوف عشان ما يرجعش
      if (await isOurs(ent)) {
        try { await writeText(ent, FILE_NAME, JSON.stringify({ format: FORMAT, deleted: true }, null, 2)); } catch (_) {}
      }
      kn.delete(name);
      cache.set(name, DELETED_MARK);
    }
    return true;
  }

  /* يقرأ مشاريع الفيديو من المجلد.
     يرجّع null لو المجلد مش موجود أصلاً، وغير كده قايمة (ممكن تكون فاضية) */
  async function read(root) {
    if (!root) return null;
    let top;
    try { top = await root.getDirectoryHandle(DIR_NAME); } catch (_) { return null; }
    const out = [];
    const seen = new Set();
    const kn = known(root);
    try {
      for await (const entry of top.entries()) {
        const ent = entry[1];
        if (!ent || ent.kind !== 'directory') continue;
        kn.add(entry[0]);
        try {
          const j = JSON.parse(await readText(ent, FILE_NAME));
          if (!j || j.deleted || !j.project || j.project.id == null) continue;
          const key = String(j.project.id);
          if (seen.has(key)) continue; // نسخة مكررة من نفس المشروع (لو اتنسخ مجلد بإيدك)
          seen.add(key);
          out.push(j.project);
        } catch (_) {}
      }
    } catch (_) { return null; }
    out.sort(function (a, b) { return (+a.created || 0) - (+b.created || 0); });
    return out;
  }

  global.HawaVideoStore = {
    DIR_NAME: DIR_NAME,
    FILE_NAME: FILE_NAME,
    folderNames: folderNames,
    write: write,
    read: read
  };
})(typeof window !== 'undefined' ? window : globalThis);
