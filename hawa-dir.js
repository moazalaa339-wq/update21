/* HawaDir — تخزين حقيقي على أندرويد (SAF): مجلد = مصدر الحقيقة */
(function (global) {
  function isAndroidApp() {
    try {
      if (global.Capacitor && typeof global.Capacitor.getPlatform === 'function') {
        return global.Capacitor.getPlatform() === 'android';
      }
      if (global.Capacitor && global.Capacitor.isNativePlatform && global.Capacitor.isNativePlatform()) {
        var p = (global.Capacitor.getPlatform && global.Capacitor.getPlatform()) || '';
        return p === 'android' || /android/i.test(navigator.userAgent || '');
      }
    } catch (_) {}
    return /android/i.test(navigator.userAgent || '') && !!(global.Capacitor || global.webkit);
  }

  function getHawaDir() {
    try {
      if (global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.HawaDir) {
        return global.Capacitor.Plugins.HawaDir;
      }
    } catch (_) {}
    try {
      if (global.Capacitor && typeof global.Capacitor.registerPlugin === 'function') {
        return global.Capacitor.registerPlugin('HawaDir');
      }
    } catch (_) {}
    try {
      if (global.cap && global.cap.plugins && global.cap.plugins.HawaDir) return global.cap.plugins.HawaDir;
    } catch (_) {}
    return null;
  }

  function hasNative() { return !!getHawaDir(); }

  function safeName(name) {
    return String(name || 'item')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'item';
  }

  async function pickDirectory() {
    var plugin = getHawaDir();
    if (plugin && typeof plugin.pickDirectory === 'function') {
      try {
        var r = await plugin.pickDirectory();
        if (!r) return null;
        if (r.cancelled || r.ok === false) return null;
        return {
          ok: true,
          name: r.name || r.path || 'مجلد',
          path: r.path || r.name || 'مجلد',
          uri: r.uri || null,
          kind: 'saf'
        };
      } catch (e) {
        var msg = String((e && (e.message || e.errorMessage)) || e || '');
        if (/cancel/i.test(msg)) return null;
        throw new Error(msg || 'فشل اختيار المجلد');
      }
    }
    throw new Error(isAndroidApp()
      ? 'اختيار المجلد غير مفعّل. امسح التطبيق وابنِ APK جديد (build-android.bat).'
      : 'اختيار مجلد الجهاز متاح داخل تطبيق أندرويد فقط.');
  }

  async function ensureDirs(uri, dirs) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.ensureDirs !== 'function') throw new Error('ensureDirs غير متاح — أعد بناء الـ APK');
    return await plugin.ensureDirs({ uri: uri, dirs: dirs || [] });
  }

  async function writeText(uri, path, content) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.writeText !== 'function') throw new Error('writeText غير متاح — أعد بناء الـ APK');
    return await plugin.writeText({ uri: uri, path: path, content: content == null ? '' : String(content) });
  }

  async function writeBase64(uri, path, data) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.writeBase64 !== 'function') throw new Error('writeBase64 غير متاح — أعد بناء الـ APK');
    return await plugin.writeBase64({ uri: uri, path: path, data: data });
  }

  async function readText(uri, path) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.readText !== 'function') throw new Error('readText غير متاح — أعد بناء الـ APK');
    return await plugin.readText({ uri: uri, path: path });
  }

  async function readBase64(uri, path) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.readBase64 !== 'function') throw new Error('readBase64 غير متاح — أعد بناء الـ APK');
    return await plugin.readBase64({ uri: uri, path: path });
  }

  async function listDir(uri, path) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.listDir !== 'function') throw new Error('listDir غير متاح — أعد بناء الـ APK');
    return await plugin.listDir({ uri: uri, path: path || '' });
  }

  async function exists(uri, path) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.exists !== 'function') return { ok: true, exists: false };
    return await plugin.exists({ uri: uri, path: path });
  }

  async function deletePath(uri, path) {
    var plugin = getHawaDir();
    if (!plugin || typeof plugin.deletePath !== 'function') return { ok: false };
    return await plugin.deletePath({ uri: uri, path: path });
  }

  function dataUrlToBase64(dataUrl) {
    var s = String(dataUrl || '');
    var i = s.indexOf(',');
    return i >= 0 ? s.slice(i + 1) : s;
  }

  function mimeFromDataUrl(dataUrl) {
    var m = /^data:([^;,]+)/.exec(String(dataUrl || ''));
    return (m && m[1]) || 'application/octet-stream';
  }

  function extFromMime(mime, name) {
    var n = String(name || '');
    var e = n.match(/\.([a-z0-9]{1,5})$/i);
    if (e) return e[0];
    mime = String(mime || '');
    if (/png/i.test(mime)) return '.png';
    if (/jpe?g/i.test(mime)) return '.jpg';
    if (/gif/i.test(mime)) return '.gif';
    if (/webp/i.test(mime)) return '.webp';
    if (/mp3|mpeg/i.test(mime)) return '.mp3';
    if (/wav/i.test(mime)) return '.wav';
    if (/ogg/i.test(mime)) return '.ogg';
    if (/mp4/i.test(mime)) return '.mp4';
    if (/webm/i.test(mime)) return '.webm';
    if (/json/i.test(mime)) return '.json';
    return '.bin';
  }

  /* ========== قائمة الألعاب ========== */
  async function ensureGamesLibraryStructure(uri) {
    if (!uri) throw new Error('uri مطلوب');
    await ensureDirs(uri, ['offline', 'online']);
    return { ok: true };
  }

  async function saveGameToLibrary(uri, gameMeta, gameData) {
    if (!uri) throw new Error('uri مطلوب');
    var net = (gameMeta && String(gameMeta.playNet || '').toLowerCase() === 'online') ? 'online' : 'offline';
    var gname = safeName((gameMeta && gameMeta.name) || (gameData && gameData.name) || 'game');
    var base = net + '/' + gname;
    await ensureDirs(uri, [net, base, base + '/progress']);
    var json = typeof gameData === 'string' ? gameData : JSON.stringify(gameData, null, 2);
    await writeText(uri, base + '/game.json', json);
    await writeText(uri, base + '/meta.json', JSON.stringify({
      id: gameMeta && gameMeta.id,
      name: gname,
      playNet: net,
      description: (gameMeta && gameMeta.description) || (gameData && gameData.description) || '',
      thumbnail: (gameMeta && gameMeta.thumbnail) || (gameData && typeof gameData.thumbnail === 'string' && gameData.thumbnail.indexOf('data:image') === 0 ? gameData.thumbnail : '') || '',
      authorName: (gameMeta && gameMeta.authorName) || (gameData && gameData.authorName) || '',
      progressEnabled: !!((gameMeta && gameMeta.progressEnabled) || (gameData && (gameData.progressEnabled || (gameData.progressScripts && gameData.progressScripts.length)))),
      updatedAt: Date.now()
    }, null, 2));
    return { ok: true, path: base, net: net, name: gname };
  }

  async function listGamesFromLibrary(uri) {
    if (!uri) return [];
    /* سريع: listDir للأوفلاين+أونلاين مع بعض، والميتا بالتوازي — المجلدات تظهر فورًا */
    var nets = ['offline', 'online'];
    var listings = await Promise.all(nets.map(function (net) {
      return listDir(uri, net).then(function (listing) {
        return { net: net, items: (listing && listing.items) || [] };
      }).catch(function () {
        return { net: net, items: [] };
      });
    }));
    var jobs = [];
    listings.forEach(function (L) {
      (L.items || []).forEach(function (it) {
        if (!it || it.kind !== 'directory') return;
        var gname = it.name;
        var net = L.net;
        jobs.push(
          readText(uri, net + '/' + gname + '/meta.json').then(function (mr) {
            var meta = {};
            try { meta = JSON.parse(mr.content || '{}') || {}; } catch (_) { meta = {}; }
            return {
              id: (meta && meta.id) || (net + '_' + gname),
              name: (meta && meta.name) || gname,
              playNet: net,
              description: (meta && meta.description) || '',
              thumbnail: (meta && typeof meta.thumbnail === 'string' && meta.thumbnail.indexOf('data:image') === 0) ? meta.thumbnail : '',
              authorName: (meta && meta.authorName) || '',
              progressEnabled: !!(meta && meta.progressEnabled),
              relPath: net + '/' + gname,
              updatedAt: (meta && meta.updatedAt) || 0,
              folderName: gname,
              fromSaf: true
            };
          }).catch(function () {
            return {
              id: net + '_' + gname,
              name: gname,
              playNet: net,
              description: '',
              thumbnail: '',
              authorName: '',
              progressEnabled: false,
              relPath: net + '/' + gname,
              updatedAt: 0,
              folderName: gname,
              fromSaf: true
            };
          })
        );
      });
    });
    if (!jobs.length) return [];
    return await Promise.all(jobs);
  }

  async function loadGameFromLibrary(uri, net, gameName) {
    var n = (String(net || '').toLowerCase() === 'online') ? 'online' : 'offline';
    var g = safeName(gameName);
    var r = await readText(uri, n + '/' + g + '/game.json');
    return JSON.parse(r.content || '{}');
  }

  async function saveProgressToGame(uri, net, gameName, progressObj, fileName) {
    if (!uri) throw new Error('uri مطلوب');
    var n = (String(net || '').toLowerCase() === 'online') ? 'online' : 'offline';
    var g = safeName(gameName);
    var base = n + '/' + g + '/progress';
    await ensureDirs(uri, [n, n + '/' + g, base]);
    var fn = safeName(fileName || 'progress');
    if (!/\.json$/i.test(fn)) fn += '.json';
    await writeText(uri, base + '/' + fn, JSON.stringify(progressObj || {}, null, 2));
    return { ok: true, path: base + '/' + fn };
  }

  async function listProgressForGame(uri, net, gameName) {
    var n = (String(net || '').toLowerCase() === 'online') ? 'online' : 'offline';
    var g = safeName(gameName);
    try {
      var listing = await listDir(uri, n + '/' + g + '/progress');
      return ((listing && listing.items) || []).filter(function (x) { return x.kind === 'file'; });
    } catch (_) { return []; }
  }

  /* ========== المشاريع + وضع البناء ========== */
  /**
   * هيكل المشروع على الجهاز:
   *   ProjectName/
   *     project.json     (اللقطة كاملة بدون data:URL الثقيلة إن أمكن)
   *     media/
   *       {id}{ext}      (بايتات الميديا)
   *       _index.json    (خريطة id → ملف/mime/name)
   *     scripts/
   *       {name}.js
   *     sdefs/
   *       {name}.json
   *     README.txt
   */
  var _mediaFp = {};
  /* v71: امسح من المجلد أي ملف مش موجود في قائمة المشروع (تزامن الحذف) */
  async function _pruneDir(uri, dirPath, keepNames) {
    try {
      var r = await listDir(uri, dirPath);
      var items = (r && r.items) || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || it.kind !== 'file') continue;
        if (it.name === '_index.json' || keepNames.has(it.name)) continue;
        try { await deletePath(uri, dirPath + '/' + it.name); } catch (_) {}
      }
    } catch (e) { console.warn('prune ' + dirPath, e); }
  }
  async function saveFullProject(uri, projectName, projectData) {
    if (!uri) throw new Error('uri مطلوب');
    var data = typeof projectData === 'string' ? JSON.parse(projectData) : (projectData || {});
    var pname = safeName(projectName || data.name || 'project');
    var root = pname;

    await ensureDirs(uri, [root, root + '/media', root + '/scripts', root + '/sdefs']);

    // ميديا: اكتب كل ملف له data
    var media = data.media || {};
    var mediaIndex = {};
    var mediaIds = Object.keys(media);
    for (var i = 0; i < mediaIds.length; i++) {
      var id = mediaIds[i];
      var m = media[id];
      if (!m) continue;
      var fname = safeName(id) + extFromMime(m.mime, m.name);
      mediaIndex[id] = {
        name: m.name || id,
        mime: m.mime || 'application/octet-stream',
        kind: m.kind || '',
        size: m.size || 0,
        file: 'media/' + fname,
        folder: m.folder || null
      };
      if (m.data && typeof m.data === 'string' && m.data.indexOf('data:') === 0) {
        // v52.14: ما نكتبش الملف تاني لو ماتغيرش (بصمة: الحجم + الاسم + الطول) — ده اللي كان بيهنّج الموبايل مع الفيديوهات الكبيرة
        var fpKey = uri + '|' + root + '|' + id;
        var fp = String(m.size || 0) + ':' + String(m.data.length) + ':' + String(fname);
        if (!_mediaFp[fpKey] || _mediaFp[fpKey] !== fp) {
          try {
            await writeBase64(uri, root + '/media/' + fname, dataUrlToBase64(m.data));
            _mediaFp[fpKey] = fp;
          } catch (e) {
            console.warn('media write fail', id, e);
          }
        }
      }
    }
    await writeText(uri, root + '/media/_index.json', JSON.stringify(mediaIndex, null, 2));
    /* v71: الميديا اللي اتمسحت من المشروع تتمسح من المجلد كمان */
    if (data.media && typeof data.media === 'object') {
      var _mKeep = new Set();
      Object.keys(mediaIndex).forEach(function (mid) {
        _mKeep.add(String(mediaIndex[mid].file || '').split('/').pop());
      });
      await _pruneDir(uri, root + '/media', _mKeep);
    }

    // سكربتات
    var scripts = data.scripts || [];
    var _sKeep = new Set();
    for (var si = 0; si < scripts.length; si++) {
      var s = scripts[si];
      if (!s) continue;
      var sname = safeName(s.name || ('script_' + s.id));
      if (!/\.js$/i.test(sname)) sname += '.js';
      _sKeep.add(sname);
      await writeText(uri, root + '/scripts/' + sname, s.code || '');
    }
    /* v71: ملفات البرمجة المحذوفة تتشال من المجلد */
    if (Array.isArray(data.scripts)) await _pruneDir(uri, root + '/scripts', _sKeep);

    // تعريفات كائنات برمجية
    var sdefs = data.sdefs || [];
    var _dKeep = new Set();
    for (var di = 0; di < sdefs.length; di++) {
      var d = sdefs[di];
      if (!d) continue;
      var dname = safeName(d.name || ('sdef_' + d.id)) + '.json';
      _dKeep.add(dname);
      await writeText(uri, root + '/sdefs/' + dname, JSON.stringify(d, null, 2));
    }
    /* v71: الكائنات البرمجية المحذوفة تتشال من المجلد */
    if (Array.isArray(data.sdefs)) await _pruneDir(uri, root + '/sdefs', _dKeep);

    // لقطة المشروع: نستبدل data:URL بمرجع ملف عشان الحجم
    var lean = JSON.parse(JSON.stringify(data));
    lean.name = projectName || lean.name || pname;
    lean.savedAt = Date.now();
    lean._hawaFolder = root;
    if (lean.media) {
      Object.keys(lean.media).forEach(function (mid) {
        if (lean.media[mid] && lean.media[mid].data) {
          lean.media[mid] = Object.assign({}, lean.media[mid], {
            data: null,
            file: (mediaIndex[mid] && mediaIndex[mid].file) || null,
            _inFolder: true
          });
        }
      });
    }
    await writeText(uri, root + '/project.json', JSON.stringify(lean, null, 2));
    await writeText(uri, root + '/README.txt',
      'Hawa Engine Project\n' + lean.name + '\nSaved: ' + new Date().toISOString() + '\n');

    return { ok: true, path: root, name: pname, mediaCount: mediaIds.length };
  }

  async function loadFullProject(uri, projectName) {
    if (!uri) throw new Error('uri مطلوب');
    var pname = safeName(projectName);
    var r = await readText(uri, pname + '/project.json');
    var data = JSON.parse(r.content || '{}');

    // حمّل الميديا من الملفات
    var index = {};
    try {
      var ir = await readText(uri, pname + '/media/_index.json');
      index = JSON.parse(ir.content || '{}');
    } catch (_) {}

    data.media = data.media || {};
    var ids = Object.keys(index);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var info = index[id];
      if (!info || !info.file) continue;
      try {
        var br = await readBase64(uri, pname + '/' + info.file);
        var mime = info.mime || 'application/octet-stream';
        var dataUrl = 'data:' + mime + ';base64,' + (br.data || '');
        data.media[id] = Object.assign({}, data.media[id] || {}, {
          id: id,
          name: info.name || id,
          mime: mime,
          kind: info.kind,
          size: info.size || 0,
          folder: info.folder || null,
          data: dataUrl
        });
      } catch (e) {
        console.warn('load media fail', id, e);
      }
    }
    return data;
  }

  async function listProjectsFromFolder(uri) {
    if (!uri) return [];
    var listing;
    try { listing = await listDir(uri, ''); } catch (_) { return []; }
    var items = (listing && listing.items) || [];
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.kind !== 'directory') continue;
      try {
        var pr = await readText(uri, it.name + '/project.json');
        var data = JSON.parse(pr.content || '{}');
        out.push({
          id: 'saf_' + it.name,
          name: data.name || it.name,
          folderName: it.name,
          updatedAt: data.savedAt || 0,
          createdAt: data.savedAt || 0,
          fromSaf: true
        });
      } catch (_) {
        // مش مشروع
      }
    }
    return out;
  }

  // توافق قديم
  async function saveProjectToFolder(uri, projectName, projectData) {
    return await saveFullProject(uri, projectName, projectData);
  }


  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var s = String(reader.result || '');
        var i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : s);
      };
      reader.onerror = function () { reject(reader.error || new Error('FileReader')); };
      reader.readAsDataURL(blob);
    });
  }

  /**
   * حفظ ملف على الجهاز بشكل يشتغل على أندرويد:
   * 1) نافذة النظام ACTION_CREATE_DOCUMENT (يختار المستخدم Downloads أو أي مجلد)
   * 2) Web Share
   * 3) كتابة في مجلد التخزين المختار /Exports
   * 4) رابط تنزيل أخير
   */
  async function exportBlob(blob, fileName, mime) {
    fileName = fileName || 'hawa-export.bin';
    mime = mime || blob.type || 'application/octet-stream';
    var plugin = getHawaDir();

    // 1) أندرويد أصلي: نافذة حفظ الملف
    if (plugin && typeof plugin.createDocument === 'function') {
      try {
        var b64 = await blobToBase64(blob);
        var r = await plugin.createDocument({ fileName: fileName, mime: mime, data: b64 });
        if (r && r.ok) {
          return { ok: true, method: 'createDocument', uri: r.uri || null, fileName: fileName };
        }
      } catch (e) {
        var msg = String((e && (e.message || e.errorMessage)) || e || '');
        if (!/cancel/i.test(msg)) console.warn('createDocument', e);
        else return { ok: false, cancelled: true };
      }
    }

    // 2) Web Share API (بعض متصفحات أندرويد)
    if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
      try {
        var file = new File([blob], fileName, { type: mime });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: fileName });
          return { ok: true, method: 'share', fileName: fileName };
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return { ok: false, cancelled: true };
        console.warn('share', e);
      }
    }

    // 3) مجلد التخزين الحالي / Exports
    try {
      var uri = null;
      try {
        var stores = JSON.parse(localStorage.getItem('hawa_lib_stores') || '[]') || [];
        var active = localStorage.getItem('hawa_lib_store_active') || 'default';
        var st = stores.find(function (s) { return s.id === active; });
        if (st && st.uri) uri = st.uri;
      } catch (_) {}
      if (!uri) {
        try {
          var pstores = JSON.parse(localStorage.getItem('hawa_mproj_stores') || '[]') || [];
          var pid = localStorage.getItem('hawa_mproj_store') || localStorage.getItem('hawa_mproj_store_active');
          var pst = pstores.find(function (s) { return s.id === pid; });
          if (pst && pst.uri) uri = pst.uri;
        } catch (_) {}
      }
      if (uri && typeof writeBase64 === 'function') {
        await ensureDirs(uri, ['Exports']);
        var b64b = await blobToBase64(blob);
        await writeBase64(uri, 'Exports/' + fileName, b64b);
        return { ok: true, method: 'exportsFolder', path: 'Exports/' + fileName, fileName: fileName };
      }
    } catch (e) {
      console.warn('exports folder', e);
    }

    // 4) fallback: رابط تنزيل
    try {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { a.remove(); URL.revokeObjectURL(url); } catch (_) {}
      }, 4000);
      return { ok: true, method: 'anchor', fileName: fileName, warn: 'قد لا يظهر الملف في مدير الملفات على بعض أجهزة أندرويد' };
    } catch (e) {
      throw e;
    }
  }

  global.HawaDeviceFS = {
    pickDirectory: pickDirectory,
    isAndroidApp: isAndroidApp,
    hasNative: hasNative,
    ensureDirs: ensureDirs,
    writeText: writeText,
    writeBase64: writeBase64,
    readText: readText,
    readBase64: readBase64,
    listDir: listDir,
    exists: exists,
    deletePath: deletePath,
    ensureGamesLibraryStructure: ensureGamesLibraryStructure,
    saveGameToLibrary: saveGameToLibrary,
    listGamesFromLibrary: listGamesFromLibrary,
    loadGameFromLibrary: loadGameFromLibrary,
    saveProgressToGame: saveProgressToGame,
    listProgressForGame: listProgressForGame,
    saveFullProject: saveFullProject,
    loadFullProject: loadFullProject,
    listProjectsFromFolder: listProjectsFromFolder,
    saveProjectToFolder: saveProjectToFolder,
    exportBlob: exportBlob,
    blobToBase64: blobToBase64,
    safeName: safeName
  };
})(window);
