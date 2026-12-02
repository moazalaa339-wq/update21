package com.hawa.engine;

import android.content.Context;
import android.net.wifi.WifiManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * سيرفر LAN داخل التطبيق (نفس واجهة http_server.py: /api/lan/*)
 * بيخلّي الموبايل يعمل رووم LAN ويكتشف الرومات ويعرف الـ IP بتاعه — من غير كمبيوتر.
 */
@CapacitorPlugin(name = "HawaLan")
public class HawaLanPlugin extends Plugin {

    private static final int BEACON_PORT = 41234;
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private static final Object LOCK = new Object();
    private static final Map<String, JSONObject> ROOMS = new HashMap<>();
    private static final Map<String, Object[]> PEERS = new HashMap<>(); // ip -> {port, seen}
    private static final String SELF_ID = randCode(10).toLowerCase();

    private static volatile ServerSocket server;
    private static volatile boolean running = false;
    private static volatile int port = 0;
    private static ExecutorService pool;
    private static WifiManager.MulticastLock mcLock;
    private static DatagramSocket beaconRx;

    /* ===== واجهة JS ===== */
    @PluginMethod
    public void start(PluginCall call) {
        try {
            int want = call.getInt("port", 8765);
            startServer(want);
            try {
                WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null && (mcLock == null || !mcLock.isHeld())) {
                    mcLock = wm.createMulticastLock("hawa-lan");
                    mcLock.setReferenceCounted(false);
                    mcLock.acquire();
                }
            } catch (Throwable ignored) {}
            startBeacons();
            call.resolve(info());
        } catch (Throwable e) {
            call.reject("تعذر تشغيل سيرفر اللان: " + e.getMessage());
        }
    }

    @PluginMethod
    public void info(PluginCall call) { call.resolve(info()); }

    @PluginMethod
    public void stop(PluginCall call) {
        running = false;
        try { if (server != null) server.close(); } catch (Throwable ignored) {}
        try { if (beaconRx != null) beaconRx.close(); } catch (Throwable ignored) {}
        try { if (mcLock != null && mcLock.isHeld()) mcLock.release(); } catch (Throwable ignored) {}
        server = null;
        JSObject o = new JSObject(); o.put("ok", true);
        call.resolve(o);
    }

    private JSObject info() {
        JSObject o = new JSObject();
        o.put("ok", running);
        o.put("port", port);
        JSArray arr = new JSArray();
        for (String ip : localIps()) arr.put(ip);
        o.put("ips", arr);
        return o;
    }

    /* ===== IPs ===== */
    static List<String> localIps() {
        List<String> wifi = new ArrayList<>();
        List<String> other = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> en = NetworkInterface.getNetworkInterfaces();
            while (en != null && en.hasMoreElements()) {
                NetworkInterface ni = en.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String nm = ni.getName() == null ? "" : ni.getName().toLowerCase();
                if (nm.startsWith("rmnet") || nm.startsWith("ccmni") || nm.startsWith("tun") || nm.startsWith("dummy")) continue;
                Enumeration<InetAddress> ad = ni.getInetAddresses();
                while (ad.hasMoreElements()) {
                    InetAddress a = ad.nextElement();
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    String ip = a.getHostAddress();
                    if (ip == null || ip.startsWith("169.254.")) continue;
                    if (nm.startsWith("wlan") || nm.startsWith("ap") || nm.startsWith("swlan") || nm.startsWith("eth")) wifi.add(ip);
                    else other.add(ip);
                }
            }
        } catch (Throwable ignored) {}
        wifi.addAll(other);
        return wifi;
    }

    /* ===== السيرفر ===== */
    private static synchronized void startServer(int want) throws Exception {
        if (running && server != null && !server.isClosed()) return;
        ServerSocket ss = null;
        Exception last = null;
        for (int p = want; p < want + 12; p++) {
            try {
                ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress(p), 64);
                port = p;
                break;
            } catch (Exception e) { last = e; ss = null; }
        }
        if (ss == null) throw last != null ? last : new Exception("no port");
        server = ss;
        running = true;
        if (pool == null || pool.isShutdown()) pool = Executors.newCachedThreadPool();
        final ServerSocket fs = ss;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                while (running && !fs.isClosed()) {
                    try {
                        final Socket s = fs.accept();
                        pool.execute(new Runnable() { @Override public void run() { handle(s); } });
                    } catch (Throwable e) { if (fs.isClosed()) break; }
                }
            }
        }, "hawa-lan-accept");
        t.setDaemon(true);
        t.start();
    }

    private static void handle(Socket s) {
        try {
            s.setTcpNoDelay(true);
            s.setSoTimeout(8000);
            InputStream in = s.getInputStream();
            ByteArrayOutputStream head = new ByteArrayOutputStream();
            int state = 0, b;
            while (head.size() < 65536 && (b = in.read()) != -1) {
                head.write(b);
                if ((state == 0 || state == 2) && b == '\r') state++;
                else if ((state == 1 || state == 3) && b == '\n') state++;
                else state = 0;
                if (state == 4) break;
            }
            String h = head.toString("UTF-8");
            if (h.isEmpty()) { s.close(); return; }
            String[] lines = h.split("\r\n");
            String[] rl = lines[0].split(" ");
            String method = rl.length > 0 ? rl[0] : "GET";
            String target = rl.length > 1 ? rl[1] : "/";
            int len = 0;
            for (int i = 1; i < lines.length; i++) {
                int c = lines[i].indexOf(':');
                if (c > 0 && lines[i].substring(0, c).trim().equalsIgnoreCase("content-length")) {
                    try { len = Integer.parseInt(lines[i].substring(c + 1).trim()); } catch (Exception ignored) {}
                }
            }
            byte[] body = new byte[0];
            if (len > 0 && len < 2 * 1024 * 1024) {
                body = new byte[len];
                int off = 0;
                while (off < len) { int n = in.read(body, off, len - off); if (n < 0) break; off += n; }
            }
            String path = target, query = "";
            int q = target.indexOf('?');
            if (q >= 0) { path = target.substring(0, q); query = target.substring(q + 1); }
            int status = 200;
            String out;
            if (method.equals("OPTIONS")) {
                out = "{}";
            } else {
                JSONObject data = new JSONObject();
                if (body.length > 0) { try { data = new JSONObject(new String(body, StandardCharsets.UTF_8)); } catch (Exception ignored) {} }
                Object[] r = route(method, path, query, data);
                status = (Integer) r[0];
                out = r[1].toString();
            }
            byte[] ob = out.getBytes(StandardCharsets.UTF_8);
            String resp = "HTTP/1.1 " + status + (status == 200 ? " OK" : " ERR") + "\r\n"
                    + "Content-Type: application/json; charset=utf-8\r\n"
                    + "Content-Length: " + ob.length + "\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Access-Control-Allow-Origin: *\r\n"
                    + "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
                    + "Access-Control-Allow-Headers: Content-Type\r\n"
                    + "Access-Control-Allow-Private-Network: true\r\n"
                    + "Connection: close\r\n\r\n";
            OutputStream os = s.getOutputStream();
            os.write(resp.getBytes(StandardCharsets.UTF_8));
            os.write(ob);
            os.flush();
        } catch (Throwable ignored) {
        } finally {
            try { s.close(); } catch (Throwable ignored) {}
        }
    }

    /* ===== أدوات ===== */
    private static String randCode(int n) {
        Random r = new Random();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n; i++) sb.append(ALPHABET.charAt(r.nextInt(ALPHABET.length())));
        return sb.toString();
    }
    private static double now() { return System.currentTimeMillis() / 1000.0; }
    private static void put(JSONObject o, String k, Object v) { try { o.put(k, v); } catch (Exception ignored) {} }
    private static String str(JSONObject d, String k, String def, int max) {
        String v = d.optString(k, "").trim();
        if (v.isEmpty() || v.equals("null")) v = def;
        return v.length() > max ? v.substring(0, max) : v;
    }
    private static JSONObject player(String id, String name, int slot, boolean host) {
        JSONObject p = new JSONObject();
        put(p, "id", id); put(p, "name", name); put(p, "slot", slot); put(p, "host", host);
        return p;
    }
    private static JSONArray copy(JSONArray a) {
        JSONArray o = new JSONArray();
        for (int i = 0; i < a.length(); i++) o.put(a.opt(i));
        return o;
    }
    private static JSONArray removePlayer(JSONArray a, String id) {
        JSONArray o = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            JSONObject p = a.optJSONObject(i);
            if (p != null && !id.equals(p.optString("id"))) o.put(p);
        }
        return o;
    }
    private static JSONObject ok() { JSONObject o = new JSONObject(); put(o, "ok", true); return o; }
    private static Object[] res(int st, JSONObject o) { return new Object[]{st, o}; }
    private static Object[] err(int st, String m) { JSONObject o = new JSONObject(); put(o, "ok", false); put(o, "error", m); return res(st, o); }

    /** v220: الرووم بتتمسح بعد ساعة من آخر نشاط (مش من وقت إنشائها) */
    private static void cleanup() {
        double t = now();
        Iterator<Map.Entry<String, JSONObject>> it = ROOMS.entrySet().iterator();
        while (it.hasNext()) {
            JSONObject r = it.next().getValue();
            if (t - r.optDouble("lastSeen", r.optDouble("created", t)) > 3600) it.remove();
        }
    }

    /** v220: الهوست خرج أثناء الجيم → أقل سلوت باقي بيبقى هوست والرووم تفضل للباقيين */
    private static void promoteHost(JSONObject r) {
        try {
            JSONArray pl = r.getJSONArray("players");
            JSONObject best = null; int bestSlot = Integer.MAX_VALUE;
            for (int i = 0; i < pl.length(); i++) {
                JSONObject p = pl.getJSONObject(i);
                int s = p.optInt("slot", 99);
                if (best == null || s < bestSlot) { best = p; bestSlot = s; }
            }
            if (best == null) return;
            for (int i = 0; i < pl.length(); i++) put(pl.getJSONObject(i), "host", false);
            put(best, "host", true);
            put(r, "host", best.optString("id"));
            put(r, "hostSeq", r.optInt("hostSeq", 0) + 1);
            put(r, "lastSeen", now());
        } catch (Exception ignored) {}
    }

    /* ===== المسارات (مطابقة لـ http_server.py) ===== */
    private static Object[] route(String method, String path, String query, JSONObject d) {
        synchronized (LOCK) {
            cleanup();
            try {
                if (method.equals("POST") && path.equals("/api/lan/create")) {
                    String name = str(d, "name", "غرفة", 40), hostName = str(d, "hostName", "مضيف", 20);
                    String hostId = str(d, "peerId", "h-" + randCode(8), 80);
                    String code = randCode(6);
                    while (ROOMS.containsKey(code)) code = randCode(6);
                    int max = Math.max(2, Math.min(16, d.optInt("max", 4)));
                    int min = Math.max(2, Math.min(max, d.optInt("min", max)));
                    JSONObject r = new JSONObject();
                    put(r, "name", name); put(r, "host", hostId);
                    JSONArray pl = new JSONArray(); pl.put(player(hostId, hostName, 1, true));
                    put(r, "players", pl); put(r, "signals", new JSONArray());
                    put(r, "created", now()); put(r, "lastSeen", now()); put(r, "started", false);
                    put(r, "max", max); put(r, "min", min); put(r, "gameName", str(d, "gameName", "", 60));
                    ROOMS.put(code, r);
                    JSONObject o = ok(); put(o, "code", code); put(o, "peerId", hostId); put(o, "roomName", name); put(o, "max", max); put(o, "min", min);
                    return res(200, o);
                }
                if (method.equals("POST") && path.equals("/api/lan/rehost")) {
                    String code = d.optString("code", "").trim().toUpperCase();
                    String hostName = str(d, "hostName", "مضيف", 20);
                    String peerId = str(d, "peerId", "h-" + randCode(8), 80);
                    JSONObject r = ROOMS.get(code);
                    if (r == null) {
                        r = new JSONObject();
                        put(r, "name", str(d, "name", "play", 40)); put(r, "host", peerId);
                        JSONArray pl = new JSONArray(); pl.put(player(peerId, hostName, 1, true));
                        put(r, "players", pl); put(r, "signals", new JSONArray());
                        put(r, "created", now()); put(r, "lastSeen", now()); put(r, "started", true);
                        put(r, "max", 4); put(r, "min", 2);
                        ROOMS.put(code, r);
                    } else {
                        put(r, "host", peerId); put(r, "started", true);
                        JSONArray pl = r.getJSONArray("players");
                        boolean found = false;
                        for (int i = 0; i < pl.length(); i++) {
                            JSONObject p = pl.getJSONObject(i);
                            if (p.optBoolean("host") || p.optInt("slot") == 1) {
                                put(p, "id", peerId); put(p, "name", hostName); put(p, "host", true); found = true; break;
                            }
                        }
                        if (!found) { JSONArray n = new JSONArray(); n.put(player(peerId, hostName, 1, true)); for (int i = 0; i < pl.length(); i++) n.put(pl.get(i)); put(r, "players", n); }
                        put(r, "signals", new JSONArray());
                    }
                    JSONObject o = ok(); put(o, "code", code); put(o, "peerId", peerId); put(o, "players", copy(r.getJSONArray("players")));
                    return res(200, o);
                }
                if (method.equals("POST") && path.equals("/api/lan/join")) {
                    String code = d.optString("code", "").trim().toUpperCase();
                    String pname = str(d, "name", "لاعب", 20);
                    String peerId = str(d, "peerId", "g-" + randCode(8), 80);
                    JSONObject r = ROOMS.get(code);
                    if (r == null) return err(404, "الكود غلط أو الرووم اتقفلت");
                    JSONArray pl = r.getJSONArray("players");
                    JSONObject existing = null;
                    for (int i = 0; i < pl.length(); i++) {
                        JSONObject p = pl.getJSONObject(i);
                        if (peerId.equals(p.optString("id")) || (!p.optBoolean("host") && pname.equals(p.optString("name")))) { existing = p; break; }
                    }
                    int slot = 0;
                    if (existing != null) { put(existing, "id", peerId); put(existing, "name", pname); slot = existing.optInt("slot"); }
                    else {
                        int cap = Math.max(2, Math.min(16, r.optInt("max", 4)));
                        boolean[] used = new boolean[40];
                        for (int i = 0; i < pl.length(); i++) { int sl = pl.getJSONObject(i).optInt("slot"); if (sl >= 0 && sl < 40) used[sl] = true; }
                        for (int i = 1; i <= cap; i++) if (!used[i]) { slot = i; break; }
                        if (slot == 0) return err(400, "الرووم ممتلئة (" + cap + " لاعبين)");
                        pl.put(player(peerId, pname, slot, false));
                    }
                    JSONObject o = ok(); put(o, "code", code); put(o, "peerId", peerId); put(o, "slot", slot);
                    put(o, "players", copy(pl)); put(o, "roomName", r.optString("name")); put(o, "hostId", r.optString("host"));
                    return res(200, o);
                }
                if (method.equals("GET") && path.equals("/api/lan/rooms")) {
                    double t = now();
                    List<JSONObject> list = new ArrayList<>();
                    for (Map.Entry<String, JSONObject> e : ROOMS.entrySet()) {
                        JSONObject r = e.getValue();
                        if (r.optBoolean("started")) continue;
                        double last = r.optDouble("lastSeen", r.optDouble("created", t));
                        if (t - last > 90) continue;
                        int cur = r.getJSONArray("players").length(), max = r.optInt("max", 4);
                        JSONObject o = new JSONObject();
                        put(o, "code", e.getKey()); put(o, "name", r.optString("name", "رووم")); put(o, "gameName", r.optString("gameName", ""));
                        put(o, "current", cur); put(o, "max", max); put(o, "min", r.optInt("min", max)); put(o, "full", cur >= max); put(o, "created", r.optDouble("created", t));
                        list.add(o);
                    }
                    Collections.sort(list, new java.util.Comparator<JSONObject>() {
                        @Override public int compare(JSONObject a, JSONObject b) { return Double.compare(b.optDouble("created"), a.optDouble("created")); }
                    });
                    JSONArray arr = new JSONArray(); for (JSONObject o : list) arr.put(o);
                    JSONObject o = ok(); put(o, "rooms", arr); put(o, "serverTime", t);
                    return res(200, o);
                }
                if (method.equals("GET") && path.startsWith("/api/lan/room/")) {
                    String code = path.substring("/api/lan/room/".length()).trim().toUpperCase();
                    JSONObject r = ROOMS.get(code);
                    if (r == null) return err(404, "مش موجود");
                    JSONObject o = ok(); put(o, "code", code); put(o, "name", r.optString("name")); put(o, "host", r.optString("host"));
                    put(o, "players", copy(r.getJSONArray("players"))); put(o, "started", r.optBoolean("started"));
                    return res(200, o);
                }
                if (method.equals("POST") && path.equals("/api/lan/leave")) {
                    String code = d.optString("code", "").trim().toUpperCase(), pid = d.optString("peerId", "");
                    JSONObject r = ROOMS.get(code);
                    if (r != null) {
                        boolean wasHost = !pid.isEmpty() && pid.equals(r.optString("host"));
                        JSONArray pl = removePlayer(r.getJSONArray("players"), pid);
                        put(r, "players", pl);
                        put(r, "lastSeen", now());
                        // v220: الهوست خرج قبل البداية → الرووم تتقفل. أثناء الجيم → الرووم تفضل وأقل سلوت يبقى هوست
                        if (pl.length() == 0 || (wasHost && !r.optBoolean("started"))) ROOMS.remove(code);
                        else if (wasHost) promoteHost(r);
                    }
                    return res(200, ok());
                }
                if (method.equals("POST") && path.equals("/api/lan/kick")) {
                    String code = d.optString("code", "").trim().toUpperCase(), pid = d.optString("peerId", "");
                    JSONObject r = ROOMS.get(code);
                    if (r != null) {
                        JSONObject k = r.optJSONObject("kicked"); if (k == null) { k = new JSONObject(); put(r, "kicked", k); }
                        if (!pid.isEmpty()) { JSONObject kk = new JSONObject(); put(kk, "ts", now()); put(kk, "reason", "تم طردك من الرووم"); put(k, pid, kk); }
                        put(r, "players", removePlayer(r.getJSONArray("players"), pid));
                    }
                    return res(200, ok());
                }
                if (method.equals("POST") && path.equals("/api/lan/lock")) {
                    JSONObject r = ROOMS.get(d.optString("code", "").trim().toUpperCase());
                    if (r != null) { put(r, "locked", true); put(r, "lockReason", "تم إلغاء الرووم"); put(r, "lockedAt", now()); }
                    return res(200, ok());
                }
                if (method.equals("POST") && path.equals("/api/lan/start")) {
                    JSONObject r = ROOMS.get(d.optString("code", "").trim().toUpperCase());
                    if (r == null) { JSONObject o = new JSONObject(); put(o, "ok", false); return res(404, o); }
                    put(r, "started", true);
                    JSONObject o = ok(); put(o, "players", copy(r.getJSONArray("players")));
                    return res(200, o);
                }
                if (method.equals("POST") && path.equals("/api/lan/signal")) {
                    JSONObject r = ROOMS.get(d.optString("code", "").trim().toUpperCase());
                    if (r == null) return err(404, "رووم مش موجودة");
                    JSONObject m = new JSONObject();
                    put(m, "to", d.opt("to")); put(m, "from", d.opt("from")); put(m, "type", d.opt("type"));
                    put(m, "sdp", d.opt("sdp")); put(m, "candidate", d.opt("candidate")); put(m, "ts", now());
                    JSONArray sg = r.getJSONArray("signals"); sg.put(m);
                    if (sg.length() > 120) { JSONArray n = new JSONArray(); for (int i = sg.length() - 120; i < sg.length(); i++) n.put(sg.get(i)); put(r, "signals", n); }
                    put(r, "lastSeen", now());
                    return res(200, ok());
                }
                if (method.equals("GET") && path.startsWith("/api/lan/signal/")) {
                    String code = path.substring("/api/lan/signal/".length()).trim().toUpperCase();
                    String peer = ""; double after = 0;
                    for (String kv : query.split("&")) {
                        int e = kv.indexOf('=');
                        if (e < 0) continue;
                        String k = kv.substring(0, e), v = URLDecoder.decode(kv.substring(e + 1), "UTF-8");
                        if (k.equals("peer")) peer = v;
                        else if (k.equals("after")) { try { after = Double.parseDouble(v); } catch (Exception ignored) {} }
                    }
                    JSONObject r = ROOMS.get(code);
                    JSONObject o = new JSONObject();
                    if (r == null) {
                        put(o, "ok", false); put(o, "signals", new JSONArray()); put(o, "players", new JSONArray());
                        put(o, "gone", true); put(o, "locked", true); put(o, "reason", "تم إلغاء الرووم");
                        return res(200, o);
                    }
                    JSONArray out = new JSONArray();
                    JSONArray sg = r.getJSONArray("signals");
                    for (int i = 0; i < sg.length(); i++) {
                        JSONObject s = sg.getJSONObject(i);
                        if (s.optDouble("ts", 0) <= after) continue;
                        Object to = s.opt("to");
                        String tos = (to == null || to == JSONObject.NULL) ? null : String.valueOf(to);
                        if (tos == null || tos.equals("*") || tos.equals(peer)) out.put(s);
                    }
                    boolean kicked = false; String kreason = "";
                    JSONObject kk = r.optJSONObject("kicked");
                    if (!peer.isEmpty() && kk != null && kk.has(peer)) { kicked = true; kreason = kk.optJSONObject(peer).optString("reason", "تم طردك من الرووم"); }
                    put(o, "ok", true); put(o, "signals", out); put(o, "players", copy(r.getJSONArray("players")));
                    put(o, "started", r.optBoolean("started")); put(o, "locked", r.optBoolean("locked")); put(o, "gone", false);
                    put(o, "kicked", kicked); put(o, "reason", !kreason.isEmpty() ? kreason : r.optString("lockReason", ""));
                    // v220: الهوست الحالي (بيتغير لو الهوست خرج أثناء الجيم) + نشاط الرووم
                    put(r, "lastSeen", now());
                    String hostId = r.optString("host", "");
                    int hostSlot = -1;
                    JSONArray hostPlayers = r.getJSONArray("players");
                    for (int i = 0; i < hostPlayers.length(); i++) {
                        JSONObject p = hostPlayers.getJSONObject(i);
                        if (hostId.equals(p.optString("id"))) { hostSlot = p.optInt("slot", -1); break; }
                    }
                    put(o, "hostId", hostId); put(o, "hostSlot", hostSlot); put(o, "hostSeq", r.optInt("hostSeq", 0));
                    put(o, "serverTime", now());
                    return res(200, o);
                }
                if (method.equals("GET") && path.equals("/api/lan/peers")) {
                    double t = now() * 1000;
                    JSONArray arr = new JSONArray();
                    synchronized (PEERS) {
                        Iterator<Map.Entry<String, Object[]>> it = PEERS.entrySet().iterator();
                        while (it.hasNext()) {
                            Map.Entry<String, Object[]> e = it.next();
                            if (t - (Long) e.getValue()[1] > 8000) { it.remove(); continue; }
                            JSONObject p = new JSONObject();
                            put(p, "ip", e.getKey()); put(p, "port", e.getValue()[0]); put(p, "base", "http://" + e.getKey() + ":" + e.getValue()[0]);
                            arr.put(p);
                        }
                    }
                    JSONObject o = ok(); put(o, "peers", arr);
                    return res(200, o);
                }
                if (method.equals("GET") && path.equals("/api/lan/info")) {
                    JSONObject o = ok(); put(o, "port", port);
                    JSONArray ips = new JSONArray(); JSONArray urls = new JSONArray();
                    for (String ip : localIps()) { ips.put(ip); urls.put("http://" + ip + ":" + port); }
                    put(o, "ips", ips); put(o, "urls", urls); put(o, "native", true);
                    return res(200, o);
                }
            } catch (Throwable e) {
                return err(500, String.valueOf(e.getMessage()));
            }
            return err(404, "not found");
        }
    }

    /* ===== اكتشاف الأجهزة (UDP) — نفس بروتوكول http_server.py ===== */
    private static volatile boolean beaconsOn = false;
    private static synchronized void startBeacons() {
        if (beaconsOn) return;
        beaconsOn = true;
        Thread rx = new Thread(new Runnable() {
            @Override public void run() {
                DatagramSocket s = null;
                try {
                    s = new DatagramSocket(null);
                    s.setReuseAddress(true);
                    s.bind(new InetSocketAddress(BEACON_PORT));
                    s.setSoTimeout(1000);
                    beaconRx = s;
                    byte[] buf = new byte[2048];
                    while (running) {
                        try {
                            DatagramPacket p = new DatagramPacket(buf, buf.length);
                            s.receive(p);
                            JSONObject j = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                            if (j.optInt("hawa") == 1 && j.optInt("port") > 0 && !SELF_ID.equals(j.optString("id"))) {
                                synchronized (PEERS) { PEERS.put(p.getAddress().getHostAddress(), new Object[]{j.optInt("port"), System.currentTimeMillis()}); }
                            }
                        } catch (java.net.SocketTimeoutException ignored) {
                        } catch (Throwable ignored) { if (s.isClosed()) break; }
                    }
                } catch (Throwable ignored) {
                } finally { beaconsOn = false; try { if (s != null) s.close(); } catch (Throwable ignored) {} }
            }
        }, "hawa-lan-beacon-rx");
        rx.setDaemon(true);
        rx.start();
        Thread tx = new Thread(new Runnable() {
            @Override public void run() {
                DatagramSocket s = null;
                try {
                    s = new DatagramSocket();
                    s.setBroadcast(true);
                    while (running) {
                        try {
                            byte[] msg = ("{\"hawa\":1,\"id\":\"" + SELF_ID + "\",\"port\":" + port + "}").getBytes(StandardCharsets.UTF_8);
                            List<String> targets = new ArrayList<>();
                            targets.add("255.255.255.255");
                            for (String ip : localIps()) {
                                String[] pr = ip.split("\\.");
                                if (pr.length == 4) { String t = pr[0] + "." + pr[1] + "." + pr[2] + ".255"; if (!targets.contains(t)) targets.add(t); }
                            }
                            for (String t : targets) {
                                try { s.send(new DatagramPacket(msg, msg.length, InetAddress.getByName(t), BEACON_PORT)); } catch (Throwable ignored) {}
                            }
                        } catch (Throwable ignored) {}
                        try { Thread.sleep(2000); } catch (InterruptedException e) { break; }
                    }
                } catch (Throwable ignored) {
                } finally { try { if (s != null) s.close(); } catch (Throwable ignored) {} }
            }
        }, "hawa-lan-beacon-tx");
        tx.setDaemon(true);
        tx.start();
    }
}
