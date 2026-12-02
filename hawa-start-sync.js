/* ==========================================================================
 * hawa-start-sync.js : نقطة اتفاق بدء اللعب الجماعي (أونلاين)
 *
 * المشكلة: القائد بيبدأ، والضيوف بيستلموا الإشارة ويحمّلوا اللعبة في أوقات مختلفة،
 * فكل واحد بيبدأ لوحده.
 *
 * الحل:
 *  1) المضيف بيبعت start بـsid فريد (مرتين عشان ماتضيعش).
 *  2) كل جهاز لما لعبته تحمّل بتبعت play_ready للمضيف.
 *  3) المضيف لما يكتمل الكل (أو بعد مهلة) بيبعت go، والكل يبدأ في نفس اللحظة تقريباً.
 *
 * الاستخدام:
 *   const sync = HawaStartSync.create({ isHost, getNet, getSlot, getSlots, onGo, timeoutMs });
 *   host:  sync.begin(sid)        · guest: sync.adoptSid(sid)
 *   لما اللعبة تجهز: sync.localReady()
 *   لكل رسالة شبكة: sync.onNet(msg)
 * ========================================================================== */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.HawaStartSync = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function create(opts) {
    var o = opts || {};
    var setT = o.setTimeout || setTimeout;
    var clrT = o.clearTimeout || clearTimeout;
    // حالة الجهاز: go = القرار وصل، localReady = اللعبة (iframe) جاهزة وواقفة تستنى، fired = اتنفّذ البدء مرة واحدة
    var st = { sid: null, ready: new Set(), go: false, localReady: false, fired: false, reason: null, timer: null };

    function net() { try { return o.getNet ? o.getNet() : null; } catch (_) { return null; } }
    function send(msg) { var n = net(); try { if (n && n.broadcast) n.broadcast(msg); } catch (_) {} }
    function slots() {
      var list = [];
      try { list = (o.getSlots ? o.getSlots() : []) || []; } catch (_) {}
      return list.map(Number).filter(function (s) { return s > 0; });
    }
    function allReady() {
      var ex = slots();
      if (!ex.length) return st.ready.size > 0;
      return ex.every(function (s) { return st.ready.has(s); });
    }
    function reset(sid) {
      st.sid = String(sid); st.ready = new Set();
      st.go = false; st.localReady = false; st.fired = false; st.reason = null;
      if (st.timer != null) { clrT(st.timer); st.timer = null; }
    }
    // البدء الفعلي: مرة واحدة، بس لما القرار وصل والـiframe جاهزة
    function tryFire() {
      if (st.fired || !st.go || !st.localReady) return;
      st.fired = true;
      if (typeof o.onGo === 'function') { try { o.onGo(st.reason || 'all'); } catch (_) {} }
    }
    function decide(reason) {
      if (st.go) return;
      st.go = true; st.reason = reason || 'all';
      if (st.timer != null) { clrT(st.timer); st.timer = null; }
      if (o.isHost) send({ t: 'go', sid: st.sid, reason: st.reason });
      tryFire();
    }

    return {
      isHost: !!o.isHost,
      begin: function (sid) {
        if (!o.isHost) return false;
        reset(sid);
        st.timer = setT(function () { decide('timeout'); }, o.timeoutMs || 20000);
        return true;
      },
      adoptSid: function (sid) {
        if (o.isHost) return false;
        if (st.sid === String(sid)) return false;      // نفس الإشارة مكررة: تجاهل
        reset(sid);
        return true;
      },
      localReady: function () {
        st.localReady = true;
        if (o.isHost) { this.markReady(o.getSlot ? o.getSlot() : 1); }
        else if (st.sid && !st.go) send({ t: 'play_ready', sid: st.sid, slot: o.getSlot ? o.getSlot() : null });
        tryFire();
      },
      markReady: function (slot) {
        if (!o.isHost || st.go || st.sid == null) return;
        st.ready.add(Number(slot));
        if (allReady()) decide('all');
      },
      onNet: function (msg) {
        if (!msg || !msg.t) return false;
        if (msg.sid != null && st.sid != null && String(msg.sid) !== st.sid) return false;   // جلسة قديمة
        if (msg.t === 'play_ready' && o.isHost) { this.markReady(msg.slot); return true; }
        if (msg.t === 'go' && !o.isHost) {
          if (st.go) return true;
          st.go = true; st.reason = msg.reason || 'host';
          if (st.timer != null) { clrT(st.timer); st.timer = null; }
          tryFire();
          return true;
        }
        return false;
      },
      state: function () { return { sid: st.sid, go: st.go, localReady: st.localReady, fired: st.fired, ready: Array.from(st.ready) }; }
    };
  }

  return { create: create };
});
