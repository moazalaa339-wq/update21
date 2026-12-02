/* Hawa VBC — تتبع الإيد في Web Worker (عشان الخيط الرئيسي يفضل حر للشبكة والأزرار) */
let det = null;
self.onmessage = async (ev) => {
  const m = ev.data || {};
  if (m.type === 'init') {
    try {
      const mod = await import(m.base + 'vision_bundle.mjs');
      const fs = await mod.FilesetResolver.forVisionTasks(m.base + 'wasm');
      const opts = {
        baseOptions: { modelAssetPath: m.base + 'hand_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.4
      };
      try { det = await mod.HandLandmarker.createFromOptions(fs, opts); }
      catch (_) { opts.baseOptions.delegate = 'CPU'; det = await mod.HandLandmarker.createFromOptions(fs, opts); }
      self.postMessage({ type: 'ready' });
    } catch (e) {
      self.postMessage({ type: 'error', msg: String((e && e.message) || e) });
    }
    return;
  }
  if (m.type === 'frame') {
    let hands = [];
    try {
      if (det) {
        const res = det.detectForVideo(m.bitmap, m.ts);
        hands = (res.landmarks || []).map((lm, i) => {
          const h = res.handedness && res.handedness[i] && res.handedness[i][0];
          return { cat: h ? h.categoryName : 'Right', lm: lm.map(q => [q.x, q.y, q.z || 0]) };
        });
      }
    } catch (_) { hands = []; }
    if (m.bitmap && m.bitmap.close) m.bitmap.close();
    self.postMessage({ type: 'res', id: m.id, hands: hands });
  }
};
