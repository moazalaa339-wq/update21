'use strict';
/**
 * Hawa Engine — سيرفر Node مدمج (بديل http_server.py)
 * بيخدم الملفات الثابتة + /api/fs/* (تخزين المشروع) + /api/lan/* (غرف الأونلاين/الإشارات)
 * مش محتاج بايثون. بيتشغّل من داخل تطبيق Electron تلقائيًا.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const dgram = require('dgram');
const crypto = require('crypto');
const { spawn } = require('child_process');

const MAX_WRITE = 512 * 1024 * 1024;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream'
};

function randCode(n) {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < (n || 6); i++) s += a[crypto.randomInt(a.length)];
  return s;
}

function localIps() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const info of ifs[name] || []) {
      if ((info.family === 'IPv4' || info.family === 4) && !info.internal && !out.includes(info.address)) out.push(info.address);
    }
  }
  return out.length ? out : ['127.0.0.1'];
}

function openFolder(target) {
  let cmd;
  if (process.platform === 'win32') cmd = 'explorer.exe';
  else if (process.platform === 'darwin') cmd = 'open';
  else cmd = 'xdg-open';
  try {
    const c = spawn(cmd, [target], { detached: true, stdio: 'ignore' });
    c.on('error', () => {});
    c.unref();
  } catch (_) {}
}

function createHawaServer(opts) {
  const ROOT = path.resolve(opts.root);
  const DATA_DIR = path.resolve(opts.dataDir);
  let PROJECT_DIR = path.join(DATA_DIR, 'project');
  const LEGACY_PROJECT_DIR = path.join(ROOT, 'hawa_data', 'project');
  const rooms = new Map(); // code -> { name, host, players, signals, created(sec), started }
  let server = null;

  function setProjectDir(dir) {
    if (!dir) return false;
    try {
      const abs = path.resolve(String(dir));
      fs.mkdirSync(abs, { recursive: true });
      PROJECT_DIR = abs;
      return true;
    } catch (_) { return false; }
  }
  function getProjectDir() { return PROJECT_DIR; }


  /* ---------- اكتشاف أجهزة Hawa على الشبكة (UDP broadcast) ---------- */
  const BEACON_PORT = 41234;
  const SELF_ID = crypto.randomBytes(5).toString('hex');
  const peers = new Map(); // ip -> { port, seen(ms) }
  let udp = null, beaconTimer = null;

  function broadcastTargets() {
    const out = new Set(['255.255.255.255']);
    const ifs = os.networkInterfaces();
    for (const n of Object.keys(ifs)) {
      for (const i of ifs[n] || []) {
        if (!(i.family === 'IPv4' || i.family === 4) || i.internal || !i.netmask) continue;
        const a = i.address.split('.').map(Number), m = i.netmask.split('.').map(Number);
        out.add(a.map((x, k) => (x & m[k]) | (~m[k] & 255)).join('.'));
      }
    }
    return Array.from(out);
  }
  function startBeacon(httpPort) {
    stopBeacon();
    try {
      udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      udp.on('error', () => {});
      udp.on('message', (msg, rinfo) => {
        try {
          const j = JSON.parse(msg.toString());
          if (!j || j.hawa !== 1 || !j.port || j.id === SELF_ID) return;
          peers.set(rinfo.address, { port: j.port, seen: Date.now() });
        } catch (_) {}
      });
      udp.bind(BEACON_PORT, () => { try { udp.setBroadcast(true); } catch (_) {} });
      const send = () => {
        if (!udp) return;
        const buf = Buffer.from(JSON.stringify({ hawa: 1, id: SELF_ID, port: httpPort }));
        for (const t of broadcastTargets()) { try { udp.send(buf, BEACON_PORT, t, () => {}); } catch (_) {} }
      };
      beaconTimer = setInterval(send, 2000);
      send();
    } catch (_) {}
  }
  function stopBeacon() {
    if (beaconTimer) { clearInterval(beaconTimer); beaconTimer = null; }
    if (udp) { try { udp.close(); } catch (_) {} udp = null; }
    peers.clear();
  }

  /* ---------- helpers ---------- */
  function sendJson(res, obj, status) {
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(status || 200, Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store'
    }, CORS));
    res.end(body);
  }

  function notFound(res) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Not found');
  }

  function readBody(req, limit) {
    return new Promise((resolve) => {
      const chunks = [];
      let total = 0;
      let tooBig = false;
      req.on('data', (c) => {
        total += c.length;
        if (total > limit) tooBig = true;
        else chunks.push(c);
      });
      req.on('end', () => resolve(tooBig ? null : Buffer.concat(chunks)));
      req.on('error', () => resolve(null));
    });
  }

  async function readJson(req) {
    const buf = await readBody(req, 64 * 1024 * 1024);
    if (!buf || !buf.length) return {};
    try { return JSON.parse(buf.toString('utf8')) || {}; } catch (_) { return {}; }
  }

  function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } }
  function isFile(p) { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }

  function ensureProject() {
    try { fs.mkdirSync(PROJECT_DIR, { recursive: true }); return true; } catch (_) { return false; }
  }

  function safeProjectPath(rel) {
    const r = String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const parts = r.split('/').filter((p) => p !== '' && p !== '.');
    if (parts.some((p) => p === '..' || p.includes(':'))) return null;
    const full = path.resolve(PROJECT_DIR, ...parts);
    const rootAbs = path.resolve(PROJECT_DIR);
    if (full !== rootAbs && !full.startsWith(rootAbs + path.sep)) return null;
    return full;
  }

  function migrateLegacy() {
    try {
      const oldF = path.join(LEGACY_PROJECT_DIR, 'hawa-project.json');
      const newF = path.join(PROJECT_DIR, 'hawa-project.json');
      if (isFile(oldF) && !isFile(newF)) {
        fs.cpSync(LEGACY_PROJECT_DIR, PROJECT_DIR, { recursive: true });
      }
    } catch (_) {}
  }

  // v220: الرووم بتتمسح بعد ساعة من آخر نشاط (مش من وقت إنشائها) — الجيم الطويلة ماتتقفلش وهي شغالة
  function cleanupRooms() {
    const now = Date.now() / 1000;
    for (const [code, r] of rooms) {
      if (now - (r.lastSeen || r.created) > 3600) rooms.delete(code);
    }
  }

  // v220: الهوست خرج أثناء الجيم → أقل سلوت باقي بيبقى هوست والرووم تفضل للباقيين
  function promoteHost(room) {
    if (!room.players || !room.players.length) return null;
    const nxt = room.players.reduce((a, b) => ((+a.slot || 99) <= (+b.slot || 99) ? a : b));
    for (const p of room.players) p.host = false;
    nxt.host = true;
    room.host = nxt.id;
    room.hostSeq = (room.hostSeq || 0) + 1;
    room.lastSeen = Date.now() / 1000;
    return nxt;
  }

  /* ---------- /api/fs/* ---------- */
  async function apiFs(req, res, u, method, p) {
    const rel = u.searchParams.get('path') || '';
    if (method === 'GET' && p === '/api/fs/ping') {
      const ok = ensureProject();
      return sendJson(res, { ok, dir: PROJECT_DIR, exists: isFile(path.join(PROJECT_DIR, 'hawa-project.json')) });
    }
    const full = safeProjectPath(rel);
    if (full === null) return sendJson(res, { ok: false, error: 'bad path' }, 400);
    if (!ensureProject()) return sendJson(res, { ok: false, error: 'cannot create data dir' }, 500);

    try {
      if (method === 'GET' && p === '/api/fs/list') {
        if (!isDir(full)) return sendJson(res, { ok: false, error: 'not found' }, 404);
        const items = fs.readdirSync(full).sort().map((name) => {
          const st = fs.statSync(path.join(full, name));
          return { name, kind: st.isDirectory() ? 'directory' : 'file', size: st.isDirectory() ? 0 : st.size };
        });
        return sendJson(res, { ok: true, items });
      }

      if (method === 'GET' && p === '/api/fs/read') {
        if (!isFile(full)) return sendJson(res, { ok: false, error: 'not found' }, 404);
        const data = fs.readFileSync(full);
        res.writeHead(200, Object.assign({
          'Content-Type': 'application/octet-stream',
          'Content-Length': data.length,
          'Cache-Control': 'no-store'
        }, CORS));
        return res.end(data);
      }

      if (method === 'POST' && p === '/api/fs/mkdir') {
        if (!isDir(full)) fs.mkdirSync(full, { recursive: true });
        return sendJson(res, { ok: true });
      }

      if (method === 'POST' && p === '/api/fs/write') {
        const data = await readBody(req, MAX_WRITE);
        if (data === null) return sendJson(res, { ok: false, error: 'too large' }, 413);
        if (full === path.resolve(PROJECT_DIR)) return sendJson(res, { ok: false, error: 'bad path' }, 400);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        const tmp = full + '.tmp';
        fs.writeFileSync(tmp, data);
        if (fs.existsSync(full)) fs.rmSync(full, { force: true });
        fs.renameSync(tmp, full);
        return sendJson(res, { ok: true, size: data.length });
      }

      if (method === 'POST' && p === '/api/fs/wipe') {
        fs.rmSync(PROJECT_DIR, { recursive: true, force: true });
        ensureProject();
        return sendJson(res, { ok: true });
      }

      if (method === 'POST' && p === '/api/fs/rmdir') {
        if (full === path.resolve(PROJECT_DIR)) return sendJson(res, { ok: false, error: 'bad path' }, 400);
        if (isDir(full)) fs.rmSync(full, { recursive: true, force: true });
        return sendJson(res, { ok: true });
      }

      if (method === 'POST' && p === '/api/fs/delete') {
        if (isFile(full)) fs.rmSync(full, { force: true });
        return sendJson(res, { ok: true });
      }

      if (method === 'POST' && p === '/api/fs/open') {
        let target = isDir(full) ? full : path.dirname(full);
        if (!isDir(target)) target = PROJECT_DIR;
        ensureProject();
        openFolder(target);
        return sendJson(res, { ok: true, dir: target });
      }
    } catch (e) {
      return sendJson(res, { ok: false, error: String(e && e.message || e) }, 500);
    }
    return sendJson(res, { ok: false, error: 'not found' }, 404);
  }

  /* ---------- /api/lan/* ---------- */
  async function apiLan(req, res, u, method, p) {
    if (method === 'POST' && p === '/api/lan/create') {
      const d = await readJson(req);
      const name = (String(d.name || 'غرفة').trim().slice(0, 40)) || 'غرفة';
      const hostName = (String(d.hostName || 'مضيف').trim().slice(0, 20)) || 'مضيف';
      const hostId = d.peerId || ('h-' + randCode(8));
      let code = randCode(6);
      while (rooms.has(code)) code = randCode(6);
      const max = Math.min(16, Math.max(2, parseInt(d.max, 10) || 4));
      const min = Math.min(max, Math.max(2, parseInt(d.min, 10) || max));
      const gameName = String(d.gameName || '').trim().slice(0, 60);
      rooms.set(code, {
        name, host: hostId, max, min, gameName,
        players: [{ id: hostId, name: hostName, slot: 1, host: true }],
        signals: [], created: Date.now() / 1000, lastSeen: Date.now() / 1000, started: false
      });
      return sendJson(res, { ok: true, code, peerId: hostId, roomName: name, max, min });
    }

    if (method === 'POST' && p === '/api/lan/rehost') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const hostName = (String(d.hostName || 'مضيف').trim().slice(0, 20)) || 'مضيف';
      const peerId = d.peerId || ('h-' + randCode(8));
      let room = rooms.get(code);
      if (!room) {
        room = {
          name: d.name || 'play', host: peerId,
          players: [{ id: peerId, name: hostName, slot: 1, host: true }],
          signals: [], created: Date.now() / 1000, started: true
        };
        rooms.set(code, room);
      } else {
        room.host = peerId;
        room.lastSeen = Date.now() / 1000;
        room.started = true;
        let pl = room.players.find((x) => x.host || x.slot === 1);
        if (pl) { pl.id = peerId; pl.name = hostName; pl.host = true; }
        else room.players.unshift({ id: peerId, name: hostName, slot: 1, host: true });
        room.signals = [];
      }
      return sendJson(res, { ok: true, code, peerId, players: room.players.slice() });
    }

    if (method === 'POST' && p === '/api/lan/join') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const playerName = (String(d.name || 'لاعب').trim().slice(0, 20)) || 'لاعب';
      const peerId = d.peerId || ('g-' + randCode(8));
      const room = rooms.get(code);
      if (!room) return sendJson(res, { ok: false, error: 'الكود غلط أو الرووم اتقفلت' }, 404);
      const existing = room.players.find((pl) => pl.id === peerId || (!pl.host && pl.name === playerName));
      let slot;
      if (existing) {
        existing.id = peerId;
        existing.name = playerName;
        slot = existing.slot;
      } else {
        const used = new Set(room.players.map((x) => x.slot));
        slot = null;
        const cap = room.max || 4;
        for (let i = 1; i <= cap; i++) { if (!used.has(i)) { slot = i; break; } }
        if (!slot) return sendJson(res, { ok: false, error: 'الرووم ممتلئة (' + cap + ' لاعبين)' }, 400);
        room.players.push({ id: peerId, name: playerName, slot, host: false });
      }
      return sendJson(res, {
        ok: true, code, peerId, slot, players: room.players.slice(),
        roomName: room.name, hostId: room.host
      });
    }

    /* قائمة الرومات المتاحة على هذا الـ IP (بدون أي كود يظهر للمستخدم) */
    if (method === 'GET' && p === '/api/lan/rooms') {
      const now = Date.now() / 1000;
      const list = [];
      for (const [code, r] of rooms) {
        if (r.started) continue;
        if (now - (r.lastSeen || r.created) > 20) continue; // المضيف اختفى
        list.push({
          code, name: r.name, gameName: r.gameName || '',
          current: r.players.length, max: r.max || 4, min: r.min || r.max || 4,
          full: r.players.length >= (r.max || 4), created: r.created
        });
      }
      list.sort((a, b) => b.created - a.created);
      return sendJson(res, { ok: true, rooms: list, serverTime: now });
    }

    if (method === 'GET' && p.startsWith('/api/lan/room/')) {
      const code = p.slice('/api/lan/room/'.length).trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return sendJson(res, { ok: false, error: 'مش موجود' }, 404);
      return sendJson(res, {
        ok: true, code, name: room.name, host: room.host,
        players: room.players.slice(), started: !!room.started
      });
    }

    if (method === 'POST' && p === '/api/lan/leave') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const peerId = d.peerId || '';
      const room = rooms.get(code);
      if (room) {
        const wasHost = !!peerId && peerId === room.host;
        room.players = room.players.filter((x) => x.id !== peerId);
        room.lastSeen = Date.now() / 1000;
        if (!room.players.length || (wasHost && !room.started)) rooms.delete(code);
        else if (wasHost) promoteHost(room);   // v220: الهوست خرج أثناء الجيم → الرووم تفضل
      }
      return sendJson(res, { ok: true });
    }

    if (method === 'POST' && p === '/api/lan/kick') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const peerId = d.peerId || '';
      const slot = d.slot;
      const room = rooms.get(code);
      if (room) {
        if (!room.kicked) room.kicked = {};
        if (peerId) room.kicked[peerId] = { ts: Date.now() / 1000, slot, reason: 'تم طردك من الرووم' };
        room.players = room.players.filter((x) => x.id !== peerId);
        room.lastSeen = Date.now() / 1000;
      }
      return sendJson(res, { ok: true });
    }

    if (method === 'POST' && p === '/api/lan/lock') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (room) {
        room.locked = true;
        room.lockReason = 'تم إلغاء الرووم';
        room.lockedAt = Date.now() / 1000;
        room.lastSeen = Date.now() / 1000;
      }
      return sendJson(res, { ok: true });
    }

    if (method === 'POST' && p === '/api/lan/start') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return sendJson(res, { ok: false }, 404);
      room.started = true;
      return sendJson(res, { ok: true, players: room.players.slice() });
    }

    if (method === 'POST' && p === '/api/lan/signal') {
      const d = await readJson(req);
      const code = String(d.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return sendJson(res, { ok: false, error: 'رووم مش موجودة' }, 404);
      room.signals.push({
        to: d.to ?? null, from: d.from ?? null, type: d.type ?? null,
        sdp: d.sdp ?? null, candidate: d.candidate ?? null, ts: Date.now() / 1000
      });
      if (room.signals.length > 80) room.signals = room.signals.slice(-80);
      return sendJson(res, { ok: true });
    }

    if (method === 'GET' && p.startsWith('/api/lan/signal/')) {
      const code = p.slice('/api/lan/signal/'.length).trim().toUpperCase();
      const peer = u.searchParams.get('peer') || '';
      const after = parseFloat(u.searchParams.get('after') || '0') || 0;
      const room = rooms.get(code);
      if (!room) return sendJson(res, { ok: false, signals: [], players: [], gone: true, locked: true, reason: 'تم إلغاء الرووم' }, 200);
      room.lastSeen = Date.now() / 1000;   // v220: أي لاعب بيسأل = الرووم نشطة
      const out = room.signals.filter((s) =>
        s.ts > after && (s.to == null || s.to === '*' || s.to === peer));
      let kicked = false, reason = '';
      if (peer && room.kicked && room.kicked[peer]) {
        kicked = true;
        reason = (room.kicked[peer].reason) || 'تم طردك من الرووم';
      }
      const hostSlot = (room.players.find((x) => x.id === room.host) || {}).slot;
      return sendJson(res, {
        ok: true, signals: out, players: room.players.slice(),
        started: !!room.started,
        locked: !!room.locked,
        gone: false,
        kicked,
        reason: reason || room.lockReason || '',
        hostId: room.host,            // v220: الهوست الحالي (بيتغير لو الهوست خرج أثناء الجيم)
        hostSlot: hostSlot == null ? null : hostSlot,
        hostSeq: room.hostSeq || 0,
        serverTime: Date.now() / 1000
      });
    }

    /* الأجهزة اللي اتكتشفت على الشبكة (شغّالة Hawa) */
    if (method === 'GET' && p === '/api/lan/peers') {
      const now = Date.now();
      const list = [];
      for (const [ip, v] of peers) {
        if (now - v.seen > 8000) { peers.delete(ip); continue; }
        list.push({ ip, port: v.port, base: 'http://' + ip + ':' + v.port });
      }
      return sendJson(res, { ok: true, peers: list });
    }

    if (method === 'GET' && p === '/api/lan/info') {
      const port = server ? server.address().port : 0;
      const ips = localIps();
      return sendJson(res, { ok: true, port, ips, urls: ips.map((ip) => 'http://' + ip + ':' + port) });
    }

    return sendJson(res, { ok: false, error: 'not found' }, 404);
  }

  /* ---------- static ---------- */
  function isBlocked(full) {
    let real;
    try { real = fs.realpathSync(full); } catch (_) { return true; }
    const rootReal = fs.realpathSync(ROOT);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep)) return true;
    let dataReal = null;
    try { dataReal = fs.realpathSync(DATA_DIR); } catch (_) {}
    if (dataReal && (real === dataReal || real.startsWith(dataReal + path.sep))) return true;
    const first = path.relative(rootReal, real).split(path.sep)[0] || '';
    if (first.startsWith('.') || first === 'hawa_data') return true;
    if (/\.pyc?$/i.test(real)) return true;
    return false;
  }

  function serveFile(req, res, rel, noindex) {
    const full = path.join(ROOT, rel);
    if (!isFile(full) || isBlocked(full)) return notFound(res);
    const st = fs.statSync(full);
    const headers = Object.assign({
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store'
    }, CORS);
    if (noindex) headers['X-Robots-Tag'] = 'noindex, nofollow';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(full).pipe(res);
  }

  function serveStatic(req, res, u) {
    let p;
    try { p = decodeURIComponent(u.pathname); } catch (_) { return notFound(res); }
    if (p.length > 1 && p.endsWith('/')) p = p.replace(/\/+$/, '') || '/';
    const qs = u.search || '';
    const low = p.trim().toLowerCase();

    if (['/hawa engine', '/hawa-engine', '/hawa_engine'].includes(low)) return serveFile(req, res, 'index.html', false);
    if (p === '/' || p === '') return serveFile(req, res, 'index.html', false);
    if (p === '/games' || p.startsWith('/games/')) return serveFile(req, res, 'game.html', false);
    if (p === '/playing') return serveFile(req, res, 'play.html', true);
    if (p === '/test' || p === '/testmode') return serveFile(req, res, 'build.html', true);
    if (p === '/build') return serveFile(req, res, 'build.html', false);

    const name = p.replace(/^\/+/, '');
    if (name && !path.extname(name)) {
      if (isFile(path.join(ROOT, name + '.html'))) return serveFile(req, res, name + '.html', false);
      if (!fs.existsSync(path.join(ROOT, name))) {
        res.writeHead(302, { Location: '/' + qs, 'Content-Length': 0 });
        return res.end();
      }
    }
    return serveFile(req, res, name, false);
  }


  /* ---------- Hawa VR (LAN فقط عبر HTTP) ----------
     نسخة مطابقة لـ _handle_vr_api في http_server.py. أي تعديل في الـ API لازم يتعمل في الاتنين.
     (النسخة القديمة كانت بتشيل type/points/ألوان/صور/temp وبتحوّل كل الأشكال لمستطيل أو دائري،
      وكانت مش بتدعم gyro/settings/vibrate/props/vis — ده كان سبب الجويستيك والأشكال والجيروسكوب) */
  const vrSessions = new Map(); // code -> session
  const vrLayoutMem = new Map(); // اسم المشروع -> آخر تخطيط + إعدادات (بيرجع تلقائي لما الجلسة تتعاد)
  const VR_HOST_TTL = 90000, VR_PHONE_TTL = 8000, VR_BTN_CAP = 300; // كان 3ث — ضيق وقت التتبع/الشبكة
  function vrCleanup(now) {
    for (const [c, s] of vrSessions) if (now - s.hostSeen > VR_HOST_TTL) vrSessions.delete(c);
  }
  const VR_HAND_BUF_CAP = 64;      // عينات اليد اللي بنحتفظ بيها للكمبيوتر
  const VR_HAND_BATCH_MAX = 16;    // أقصى عدد عينات في طلب واحد من الموبايل
  function vrPhoneAlive(s, now) { return !!s.phoneId && (now - s.phoneSeen) < VR_PHONE_TTL; }
  function vrGet(code) { return vrSessions.get(String(code || '').trim().toUpperCase()); }
  function vrClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function vrCleanSettings(d) {
    d = (d && typeof d === 'object') ? d : {};
    const num = (k, lo, hi, dflt) => {
      const v = Number(d[k] == null ? dflt : d[k]);
      return vrClamp(Number.isFinite(v) ? v : dflt, lo, hi);
    };
    return {
      sens: num('sens', 0.2, 2.0, 1.0),
      deadzone: num('deadzone', 0.0, 0.3, 0.08),
      smoothing: num('smoothing', 0.0, 0.9, 0.35),
      haptics: d.haptics !== false,
      keepAwake: d.keepAwake !== false,
      gyroForce: !!d.gyroForce,
      screenOrient: d.screenOrient === 'landscape' ? 'landscape' : 'portrait',
      gyroFrame: d.gyroFrame === 'landscape' ? 'landscape' : 'portrait'
    };
  }

  function vrCleanProps(d) {
    const out = {};
    if (!d || typeof d !== 'object' || Array.isArray(d)) return out;
    for (const k of Object.keys(d).slice(0, 256)) {
      const v = d[k];
      if (!v || typeof v !== 'object') continue;
      const p = {};
      if ('label' in v) p.label = String(v.label || '').slice(0, 40);
      if ('image' in v) {
        const img = String(v.image || '');
        if (img.startsWith('data:image/') || img === '') p.image = img.slice(0, 400000);
      }
      for (const ck of ['bg', 'fg']) {
        if (ck in v) p[ck] = String(v[ck] || '').replace(/[^#a-zA-Z0-9(),.%\s-]/g, '').slice(0, 40);
      }
      for (const nk of ['x', 'y', 'w', 'h']) {
        if (nk in v) { const n = Number(v[nk]); if (Number.isFinite(n)) p[nk] = vrClamp(n, 0, 100); }
      }
      out[String(k).slice(0, 40)] = p;
    }
    return out;
  }

  function vrCleanItems(items) {
    const out = [];
    if (!Array.isArray(items)) return out;
    for (const it of items.slice(0, 256)) {
      if (!it || typeof it !== 'object' || it.id == null) continue;
      let kind = String(it.type || 'button').toLowerCase();
      if (!['button', 'joystick', 'slider'].includes(kind)) kind = 'button';
      const img = String(it.image || '');
      out.push({
        id: String(it.id).slice(0, 40),
        label: String(it.label || '').slice(0, 40),
        x: Number(it.x) || 50,
        y: Number(it.y) || 50,
        w: Number(it.w) || 64,
        h: Number(it.h) || 64,
        temp: !!it.temp,
        image: img.startsWith('data:image/') ? img.slice(0, 400000) : '',
        bg: String(it.bg || '').replace(/[^#a-zA-Z0-9(),.%\s-]/g, '').slice(0, 40),
        fg: String(it.fg || '').replace(/[^#a-zA-Z0-9(),.%\s-]/g, '').slice(0, 40),
        shape: String(it.shape || 'rect').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'rect',
        points: String(it.points || '').replace(/[^0-9.,;\-]/g, '').slice(0, 400),
        type: kind,
        dir: it.dir === 'v' ? 'v' : 'h'
      });
    }
    return out;
  }

  function vrPhoneView(s) {
    return {
      layout: s.layout, layoutSeq: s.layoutSeq,
      gyro: !!s.gyro, settings: s.settings || vrCleanSettings({}),
      vib: s.vib || { seq: 0, pattern: [] }, vis: s.vis || [], props: s.props || {},
      hand: !!s.hand
    };
  }

  // نقاط اليد من الكاميرا: [{s:'R'|'L', p:[63 رقم]}] — إيدين بالكتير
  function vrCleanHands(raw) {
    const out = [];
    if (!Array.isArray(raw)) return out;
    for (const h of raw.slice(0, 2)) {
      if (!h || typeof h !== 'object' || !Array.isArray(h.p) || h.p.length !== 63) continue;
      const vals = h.p.map((v) => Math.round(Number(v) * 10000) / 10000);
      if (!vals.every((v) => Number.isFinite(v))) continue;
      out.push({ s: String(h.s || 'R').toUpperCase().startsWith('L') ? 'L' : 'R', p: vals });
    }
    return out;
  }

  async function apiVr(req, res, u, method, p) {
    const now = Date.now();
    const d = method === 'POST' ? await readJson(req) : {};
    const qv = (k) => u.searchParams.get(k) || '';
    vrCleanup(now);

    if (method === 'POST' && p === '/api/vr/create') {
      const name = String(d.name || 'مشروع').trim().slice(0, 40) || 'مشروع';
      const want = String(d.code || '').trim().toUpperCase();
      if (want && vrSessions.has(want)) {
        const s0 = vrSessions.get(want);
        s0.hostSeen = now;
        return sendJson(res, { ok: true, code: want, name: s0.name, reused: true });
      }
      let code = (want.length === 6 && /^[A-Z0-9]{6}$/.test(want)) ? want : randCode(6);
      while (vrSessions.has(code)) code = randCode(6);
      const s = {
        name, hostSeen: now, phoneId: null, phoneSeen: 0,
        q: null, qSeq: 0, btns: [], btnSeq: 0,
        layout: [], layoutSeq: 1, gyro: false, settings: vrCleanSettings({}),
        vib: { seq: 0, pattern: [] }, vis: [], props: {},
        hand: false, hands: [], handSeq: 0, hbuf: [], hseq: 0
      };
      const mem = vrLayoutMem.get(name);
      if (mem && typeof mem === 'object' && !Array.isArray(mem)) {
        s.layout = (mem.items || []).slice();
        s.gyro = !!mem.gyro;
        s.hand = !!mem.hand;
        s.settings = mem.settings || vrCleanSettings({});
      }
      vrSessions.set(code, s);
      return sendJson(res, { ok: true, code, name });
    }
    if (method === 'GET' && p === '/api/vr/list') {
      const sessions = [];
      for (const [c, s] of vrSessions) sessions.push({ code: c, name: s.name, phone: vrPhoneAlive(s, now) });
      sessions.sort((a, b) => a.name.localeCompare(b.name));
      return sendJson(res, { ok: true, sessions });
    }
    if (method === 'POST' && p === '/api/vr/join') {
      const s = vrGet(d.code);
      if (!s) return sendJson(res, { ok: false, error: 'المشروع مش مفتوح دلوقتي' }, 404);
      const pid = String(d.phoneId || '').slice(0, 40);
      if (!pid) return sendJson(res, { ok: false, error: 'phoneId مطلوب' }, 400);
      if (vrPhoneAlive(s, now) && s.phoneId !== pid) return sendJson(res, { ok: false, error: 'فيه موبايل متصل بالفعل' }, 409);
      s.phoneId = pid; s.phoneSeen = now;
      return sendJson(res, Object.assign({ ok: true, name: s.name }, vrPhoneView(s)));
    }
    if (method === 'POST' && p === '/api/vr/orient') {
      const s = vrGet(d.code);
      if (!s || s.phoneId !== String(d.phoneId || '')) return sendJson(res, { ok: false, error: 'مش متصل' }, 404);
      if (Array.isArray(d.q) && d.q.length === 4) {
        const q = d.q.map(Number);
        if (q.every((v) => Number.isFinite(v))) { s.q = q; s.qSeq++; }
      }
      s.phoneSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/hand') {
      const s = vrGet(d.code);
      if (!s || s.phoneId !== String(d.phoneId || '')) return sendJson(res, { ok: false, error: 'مش متصل' }, 404);
      // الموبايل بيبعت دفعة عينات مرتبة بوقتها (samples)، ولو موبايل قديم: عينة واحدة من غير وقت
      let samples = Array.isArray(d.samples) ? d.samples : [{ t: null, hands: d.hands }];
      for (const smp of samples.slice(-VR_HAND_BATCH_MAX)) {
        if (!smp || typeof smp !== 'object') continue;
        const hands = vrCleanHands(smp.hands);
        const t = Number(smp.t);
        s.hseq = (s.hseq || 0) + 1;
        const ar = Number(smp.ar);
        s.hbuf.push({ seq: s.hseq, t: Number.isFinite(t) && Math.abs(t) < 1e9 ? t : null,
                      ar: Number.isFinite(ar) && ar > 0.1 && ar < 10 ? ar : null, hands });
        s.hands = hands;
        s.handSeq++;
      }
      if (s.hbuf.length > VR_HAND_BUF_CAP) s.hbuf.splice(0, s.hbuf.length - VR_HAND_BUF_CAP);
      s.phoneSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/btn') {
      const s = vrGet(d.code);
      if (!s || s.phoneId !== String(d.phoneId || '')) return sendJson(res, { ok: false, error: 'مش متصل' }, 404);
      s.btnSeq++;
      const ev = { seq: s.btnSeq, id: String(d.id == null ? '' : d.id).slice(0, 40), down: !!d.down };
      if (Array.isArray(d.axis) && d.axis.length === 2) {
        const ax = [Number(d.axis[0]), Number(d.axis[1])];
        if (ax.every((v) => Number.isFinite(v))) {
          ev.axis = [vrClamp(ax[0], -1, 1), vrClamp(ax[1], -1, 1)];
          ev.down = Math.abs(ev.axis[0]) > 0.01 || Math.abs(ev.axis[1]) > 0.01;
        }
      }
      if (d.value != null && Number.isFinite(Number(d.value))) {
        ev.value = vrClamp(Number(d.value), 0, 1);
        ev.down = ev.value > 0.01;
      }
      s.btns.push(ev);
      if (s.btns.length > VR_BTN_CAP) s.btns.splice(0, s.btns.length - VR_BTN_CAP);
      s.phoneSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/leave') {
      const s = vrGet(d.code);
      if (s && s.phoneId === String(d.phoneId || '')) { s.phoneId = null; s.phoneSeen = 0; }
      return sendJson(res, { ok: true });
    }
    if (method === 'GET' && p === '/api/vr/phone') {
      const s = vrGet(qv('code'));
      if (!s) return sendJson(res, { ok: false, hostAlive: false, error: 'مش موجود' }, 404);
      if (s.phoneId === qv('phoneId')) s.phoneSeen = now;
      return sendJson(res, Object.assign({ ok: true, hostAlive: true }, vrPhoneView(s)));
    }
    if (method === 'GET' && p === '/api/vr/host') {
      const s = vrGet(qv('code'));
      if (!s) return sendJson(res, { ok: false, error: 'الجلسة مقفولة' }, 404);
      s.hostSeen = now;
      const since = parseInt(qv('since'), 10) || 0;
      const alive = vrPhoneAlive(s, now);
      const hSince = parseInt(qv('hSince'), 10) || 0;
      const hs = alive ? (s.hbuf || []).filter((h) => h.seq > hSince) : [];
      return sendJson(res, {
        ok: true, phone: alive, q: s.q, qSeq: s.qSeq,
        btns: s.btns.filter((e) => e.seq > since), btnSeq: s.btnSeq,
        hands: alive ? (s.hands || []) : [], handSeq: s.handSeq || 0,
        hs, hseq: s.hseq || 0
      });
    }
    if (method === 'POST' && p === '/api/vr/layout') {
      const s = vrGet(d.code);
      if (!s) return sendJson(res, { ok: false, error: 'الجلسة مقفولة' }, 404);
      const newName = String(d.name || '').trim().slice(0, 40);
      if (newName) s.name = newName;
      s.layout = vrCleanItems(d.items);
      s.gyro = !!d.gyro;
      s.hand = !!d.hand;
      s.settings = vrCleanSettings(d.settings);
      s.layoutSeq++;
      s.hostSeen = now;
      vrLayoutMem.set(s.name, { items: s.layout.slice(), gyro: s.gyro, hand: s.hand, settings: s.settings });
      return sendJson(res, { ok: true, layoutSeq: s.layoutSeq });
    }
    if (method === 'POST' && p === '/api/vr/vibrate') {
      const s = vrGet(d.code);
      if (!s) return sendJson(res, { ok: false, error: 'الجلسة مقفولة' }, 404);
      let pat = Array.isArray(d.pattern) ? d.pattern : [d.pattern];
      const clean = [];
      for (const v of pat.slice(0, 20)) {
        const n = Math.trunc(Number(v));
        if (Number.isFinite(n)) clean.push(vrClamp(n, 0, 3000));
      }
      s.vib = { seq: (s.vib ? s.vib.seq : 0) + 1, pattern: clean };
      s.hostSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/props') {
      const s = vrGet(d.code);
      if (!s) return sendJson(res, { ok: false, error: 'الجلسة مقفولة' }, 404);
      s.props = vrCleanProps(d.props);
      s.hostSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/vis') {
      const s = vrGet(d.code);
      if (!s) return sendJson(res, { ok: false, error: 'الجلسة مقفولة' }, 404);
      const ids = Array.isArray(d.ids) ? d.ids : [];
      s.vis = ids.slice(0, 64).map((x) => String(x).slice(0, 40));
      s.hostSeen = now;
      return sendJson(res, { ok: true });
    }
    if (method === 'POST' && p === '/api/vr/close') {
      vrSessions.delete(String(d.code || '').trim().toUpperCase());
      return sendJson(res, { ok: true });
    }
    return sendJson(res, { ok: false, error: 'not found' }, 404);
  }

  /* ---------- dispatch ---------- */
  async function handleApi(req, res, u, method, p) {
    cleanupRooms();
    if (p.startsWith('/api/fs/')) return apiFs(req, res, u, method, p);
    if (p.startsWith('/api/vr/')) return apiVr(req, res, u, method, p);
    return apiLan(req, res, u, method, p);
  }

  function onRequest(req, res) {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS);
        return res.end();
      }
      if (u.pathname.startsWith('/api/')) {
        return handleApi(req, res, u, req.method, u.pathname).catch((e) => {
          try { sendJson(res, { ok: false, error: String(e) }, 500); } catch (_) {}
        });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        return res.end();
      }
      return serveStatic(req, res, u);
    } catch (e) {
      try { res.writeHead(500); res.end(); } catch (_) {}
    }
  }

  function listen(port) {
    return new Promise((resolve, reject) => {
      const s = http.createServer(onRequest);
      s.once('error', reject);
      // 0.0.0.0 عشان الموبايلات على نفس الواي فاي تقدر تتصل (أونلاين LAN)
      s.listen(port, '0.0.0.0', () => {
        s.removeAllListeners('error');
        s.on('error', () => {});
        resolve(s);
      });
    });
  }

  function tryOpenFirewall(port) {
    // محاولة صامتة — لو مفيش صلاحيات الأدمن هتفشل من غير ما توقف السيرفر
    try {
      const { execFile } = require('child_process');
      const netsh = process.env.SystemRoot
        ? require('path').join(process.env.SystemRoot, 'System32', 'netsh.exe')
        : 'netsh';
      const rules = [
        ['advfirewall', 'firewall', 'add', 'rule', 'name=Hawa Engine TCP', 'dir=in', 'action=allow', 'protocol=TCP', 'localport=' + String(port), 'profile=any'],
        ['advfirewall', 'firewall', 'add', 'rule', 'name=Hawa Engine UDP Beacon', 'dir=in', 'action=allow', 'protocol=UDP', 'localport=41234', 'profile=any'],
        ['advfirewall', 'firewall', 'add', 'rule', 'name=Hawa Engine TCP Range', 'dir=in', 'action=allow', 'protocol=TCP', 'localport=8765-8844', 'profile=any']
      ];
      for (const args of rules) {
        try {
          execFile(netsh, args, { windowsHide: true, timeout: 4000 }, () => {});
        } catch (_) {}
      }
    } catch (_) {}
  }

  async function start(startPort, tries) {
    migrateLegacy();
    ensureProject();
    const base = startPort || 8765;
    for (let i = 0; i < (tries || 80); i++) {
      try {
        server = await listen(base + i);
        const port = server.address().port;
        startBeacon(port);
        tryOpenFirewall(port);
        return port;
      } catch (e) {
        if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
      }
    }
    throw new Error('لا يوجد منفذ حر من ' + base);
  }

  function stop() {
    stopBeacon();
    if (server) {
      try { server.close(); } catch (_) {}
      try { server.closeAllConnections(); } catch (_) {}
      server = null;
    }
  }

  return { start, stop, get PROJECT_DIR() { return PROJECT_DIR; }, DATA_DIR, setProjectDir, getProjectDir };
}

module.exports = { createHawaServer };
