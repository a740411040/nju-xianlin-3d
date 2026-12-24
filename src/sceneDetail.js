import * as THREE from 'three';

// Keep the original matrices on the authoring layer. Exporters see the complete
// model while the camera draws at most two compact batches for each asset.
export function createDetailManager(scene, root, renderer, camera, sun) {
  const live = new THREE.Group();
  live.name = '分区细节';
  scene.add(live);
  const batches = [];
  const params = {
    low:    { pixels: 1, shadow: 1024, factor: 0.57 },
    medium: { pixels: 1.35, shadow: 2048, factor: 0.83 },
    high:   { pixels: 2, shadow: 4096, factor: 1.15 },
  };
  const tile = 55;
  const farBark = new THREE.CylinderGeometry(0.15, 0.31, 5.1, 5, 1, true).translate(0, 2.5, 0);
  function register(source, distance, farGeometry) {
    if (!source?.isInstancedMesh || !source.count) return;
    const cells = new Map();
    const matrix = source.instanceMatrix.array;
    const rgb = source.instanceColor?.array;
    const makeBatch = (geo, near) => {
      const im = new THREE.InstancedMesh(geo, source.material, source.count);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (rgb) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(rgb.length), 3).setUsage(THREE.DynamicDrawUsage);
      im.castShadow = near && source.castShadow;
      im.receiveShadow = near && source.receiveShadow;
      im.frustumCulled = false;
      im.name = (source.name || source.parent.name) + (near ? ' · 近景' : ' · 远景');
      im.matrixAutoUpdate = false;
      im.matrix.copy(source.matrixWorld);
      live.add(im);
      return im;
    };
    const near = makeBatch(source.geometry, true);
    const far = farGeometry ? makeBatch(farGeometry, false) : null;
    for (let i = 0; i < source.count; i++) {
      const x = Math.floor(matrix[16*i+12] / tile);
      const z = Math.floor(matrix[16*i+14] / tile);
      const key = x * 4096 + z;
      if (!cells.has(key)) cells.set(key, { x: (x+0.5)*tile, z: (z+0.5)*tile, ids: [], near: false });
      cells.get(key).ids.push(i);
    }
    const ordered = new Float32Array(matrix.length);
    const colors = rgb && new Float32Array(rgb.length);
    let idx = 0;
    for (const c of cells.values()) {
      const start = idx;
      for (const i of c.ids) {
        for (let k=0; k<16; k++) ordered[idx*16+k] = matrix[i*16+k];
        if (rgb) for (let k=0; k<3; k++) colors[idx*3+k] = rgb[i*3+k];
        idx++;
      }
      c.m = ordered.subarray(start*16, idx*16);
      c.rgb = colors?.subarray(start*3, idx*3);
      c.count = idx-start;
      delete c.ids;
    }
    source.layers.set(30);
    batches.push({ near, far, distance, cells: [...cells.values()] });
  }
  root.updateMatrixWorld(true);
  register(root.getObjectByName('石材窗台板'), 316);
  register(root.getObjectByName('宿舍阳台栏杆'), 360);
  register(root.getObjectByName('校园植被')?.children[0], 245, farBark);
  register(root.getObjectByName('黄杨灌木丛'), 470);
  root.traverse(o => {
    if (o.userData.detailRange) register(o, o.userData.detailRange);
  });

  const prev = new THREE.Vector3(Infinity,0,0);
  let selected = 'auto', tier, frames = 0, elapsed = 0, cooldown = 0;
  let nearCount = 0;
  const compact = () => window.innerWidth < 840 || matchMedia('(pointer: coarse)').matches;
  function setTier(value) {
    if (tier === value) return;
    tier = value;
    const preset = params[tier];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixels));
    if (sun.shadow.mapSize.x !== preset.shadow) {
      sun.shadow.mapSize.setScalar(preset.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.needsUpdate = true;
    }
    prev.x = Infinity;
    frames = elapsed = 0;
    cooldown = 5;
  }
  function setQuality(value) {
    if (!(value in params) && value !== 'auto') return;
    selected = value;
    setTier(value === 'auto' ? (compact() ? 'medium' : 'high') : value);
  }
  function update(dt) {
    if (selected === 'auto' && !document.hidden && dt < 0.12 && dt > 0) {
      if (cooldown > 0) cooldown -= dt;
      else {
        elapsed += dt;
        frames++;
        if (elapsed >= 3.2) {
          const fps = frames / elapsed;
          if (fps < 28 && tier !== 'low') setTier(tier === 'high' ? 'medium' : 'low');
          else if (fps > 55 && tier === 'low') setTier('medium');
          else if (fps > 57 && tier === 'medium' && !compact()) setTier('high');
          frames = elapsed = 0;
        }
      }
    }
    const p = camera.position;
    if (p.distanceToSquared(prev) < 100) return;
    const reset = !Number.isFinite(prev.x);
    prev.copy(p);
    nearCount = 0;
    for (const { near, far, distance, cells } of batches) {
      let changed = reset;
      const r = distance * params[tier].factor;
      for (const c of cells) {
        const cutoff = r + (c.near ? 27 : 0);
        const close = (c.x-p.x)**2 + (c.z-p.z)**2 + Math.max(0,p.y-15)**2 < cutoff*cutoff;
        if (close !== c.near) changed = true;
        c.near = close;
      }
      if (changed) {
        near.count = 0;
        if (far) far.count = 0;
        for (const c of cells) {
          const out = c.near ? near : far;
          if (!out) continue;
          out.instanceMatrix.array.set(c.m, out.count*16);
          if (c.rgb) out.instanceColor.array.set(c.rgb, out.count*3);
          out.count += c.count;
        }
        for (const out of [near, far]) {
          if (!out) continue;
          out.visible = !!out.count;
          if (!out.visible) continue;
          out.instanceMatrix.clearUpdateRanges();
          out.instanceMatrix.addUpdateRange(0, out.count*16);
          out.instanceMatrix.needsUpdate = true;
          if (out.instanceColor) out.instanceColor.needsUpdate = true;
        }
      }
      nearCount += near.count;
    }
  }
  setQuality('auto');
  return { update, setQuality, get tier(){ return tier; }, getStats: () => ({ selected, tier, nearCount, batches: batches.length }) };
}

// Freeze canonical materials before weather, time of day and animation touch them.
// Cloning the node tree only on export avoids retaining a second copy of every matrix.
export function createStaticSnapshot(root) {
  const original = new Map();
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (original.has(m)) continue;
      const clone = m.clone();
      if (m.normalMap && o.name === '水系') clone.normalMap = m.normalMap.clone();
      original.set(m, clone);
    }
  });
  return () => {
    const snapshot = root.clone(true);
    snapshot.traverse(o => {
      if (!o.isMesh) return;
      o.layers.set(0);
      const get = m => original.get(m) ?? m;
      o.material = Array.isArray(o.material) ? o.material.map(get) : get(o.material);
    });
    return snapshot;
  };
}
