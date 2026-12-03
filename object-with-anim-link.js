// Hawa Engine — كائن مربوط بأنيميشن عبر البارامترات
// 1) ارفع ككائن برمجي
// 2) في بارامتر «ملف أنيميشن» ارفع ملف .hawa-anim.json
// 3) شغّل المعاينة أو اللعب

Game.defineParams([
  { type: 'section', label: 'الشكل' },
  { key: 'color', label: 'اللون', type: 'color', value: '#38bdf8' },
  { key: 'size', label: 'الحجم', type: 'number', value: 1, min: 0.1, max: 10, step: 0.05 },
  { key: 'solid', label: 'تصادم صلب', type: 'boolean', value: true },
  { type: 'section', label: 'الأنيميشن' },
  { key: 'animFile', label: 'ملف أنيميشن', type: 'file', value: null },
  { key: 'animSeconds', label: 'مدة الأنيميشن (0 = كامل الملف)', type: 'number', value: 0, min: 0, max: 600, step: 0.1 },
  { key: 'animLoop', label: 'تكرار الأنيميشن', type: 'boolean', value: true }
]);

Game.onUpdate(function (dt) {
  const P = Game.params;
  if (!this._mesh) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: P.color || '#38bdf8', roughness: 0.45, metalness: 0.08 });
    this._mesh = new THREE.Mesh(geo, mat);
    this.add(this._mesh);
  }
  try { if (this._mesh.material && this._mesh.material.color) this._mesh.material.color.set(P.color || '#38bdf8'); } catch (_) {}
  const s = Math.max(0.05, +P.size || 1);
  this._mesh.scale.set(s, s, s);
  // المحرك يطبّق animFile تلقائياً
});
