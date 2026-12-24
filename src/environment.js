import * as THREE from 'three';
import { pip, mergeSafe, mulberry32 } from './utils.js';
export { makeWorldHeightFn, buildOuterWorldTerrain, buildContextSkyline } from './surroundings.js';

// Real campus perimeter fence using 3 lean InstancedMeshes (base wall, pillar+cap, iron fence panel)
export function buildPerimeterFence(M, boundary, surfH, waterOuterOnly, nearRoad) {
  const group = new THREE.Group();
  group.name = '校园围墙与铁艺栅栏';

  const baseMats = [];
  const pillarMats = [];
  const ironMats = [];

  const inWater = (x, z) => waterOuterOnly.some(w => pip(x, z, w.outer));
  const skipSpot = (x, z) => {
    if (Math.hypot(x - 263, z - 840) < 42) return true;
    if (Math.hypot(x + 635, z - 27) < 30) return true;
    if (inWater(x, z) || nearRoad(x, z, 7.5)) return true;
    return false;
  };

  const dummy = new THREE.Object3D();
  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i];
    const b = boundary[(i + 1) % boundary.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 4) continue;
    const dx = (b[0] - a[0]) / segLen;
    const dz = (b[1] - a[1]) / segLen;
    const yaw = Math.atan2(dx, dz);
    const bays = Math.max(1, Math.round(segLen / 6.2));
    const bayLen = segLen / bays;

    for (let k = 0; k < bays; k++) {
      const s0 = k * bayLen;
      const sm = s0 + bayLen * 0.5;
      const mx = a[0] + dx * sm;
      const mz = a[1] + dz * sm;
      if (skipSpot(mx, mz)) continue;

      const x0 = a[0] + dx * s0;
      const z0 = a[1] + dz * s0;
      const y0 = surfH(x0, z0);
      const ym = surfH(mx, mz);

      dummy.position.set(mx, ym, mz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, bayLen);
      dummy.updateMatrix();
      baseMats.push(...dummy.matrix.elements);
      ironMats.push(...dummy.matrix.elements);

      dummy.position.set(x0, y0, z0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pillarMats.push(...dummy.matrix.elements);
    }
  }

  const baseGeo = new THREE.BoxGeometry(0.36, 1.05, 1.0);
  baseGeo.translate(0, 0.35, 0);
  const pillarGeo = mergeSafe([
    new THREE.BoxGeometry(0.58, 2.35, 0.58).translate(0, 1.05, 0),
    new THREE.BoxGeometry(0.74, 0.14, 0.74).translate(0, 2.28, 0),
  ]);
  const panelParts = [
    new THREE.BoxGeometry(0.06, 0.06, 1.0).translate(0, 0.98, 0),
    new THREE.BoxGeometry(0.06, 0.06, 1.0).translate(0, 2.02, 0),
  ];
  for (let i = 1; i <= 5; i++) {
    panelParts.push(new THREE.BoxGeometry(0.025, 1.12, 0.012).translate(0, 1.5, -0.5 + i / 6));
  }
  const panelGeo = mergeSafe(panelParts);
  const ironMat = new THREE.MeshStandardMaterial({ color: '#2b3036', roughness: 0.48, metalness: 0.68 });

  if (baseMats.length) {
    const im = new THREE.InstancedMesh(baseGeo, M.stoneGrey, baseMats.length / 16);
    im.instanceMatrix.array.set(baseMats);
    im.receiveShadow = true;
    im.castShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  if (pillarMats.length) {
    const im = new THREE.InstancedMesh(pillarGeo, M.stoneLight, pillarMats.length / 16);
    im.instanceMatrix.array.set(pillarMats);
    im.receiveShadow = true;
    im.castShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  if (ironMats.length) {
    const im = new THREE.InstancedMesh(panelGeo, ironMat, ironMats.length / 16);
    im.instanceMatrix.array.set(ironMats);
    im.computeBoundingSphere();
    group.add(im);
  }
  return group;
}

// Soft procedural high-altitude cloud dome
export function createCloudDome() {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const rnd = mulberry32(4242);

  // Concentrate soft layered cirrus & cumulus puffs in upper sky band (y: 6%..44% of equirectangular texture)
  for (let i = 0; i < 68; i++) {
    const cx = rnd() * W;
    const cy = H * (0.09 + rnd() * 0.34);
    const rx = 38 + rnd() * 96;
    const ry = 10 + rnd() * 24;
    const puffs = 4 + Math.floor(rnd() * 5);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (rnd() - 0.5) * rx * 1.1;
      const py = cy + (rnd() - 0.5) * ry * 0.85;
      const pr = 14 + rnd() * 34;
      const alpha = 0.08 + rnd() * 0.14;
      for (const ox of [-W, 0, W]) {
        const g = ctx.createRadialGradient(px + ox, py, pr * 0.1, px + ox, py, pr);
        g.addColorStop(0, `rgba(255,255,255,${alpha})`);
        g.addColorStop(0.55, `rgba(248,250,255,${alpha * 0.55})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(px + ox, py, pr * 1.65, pr * 0.65, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(13200, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color('#ffffff'),
    transparent: true,
    opacity: 0.72,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -90;
  mesh.frustumCulled = false;

  return {
    mesh,
    updateLighting(mode) {
      if (mode === 'day') {
        mat.color.set('#ffffff');
        mat.opacity = 0.74;
      } else if (mode === 'dusk') {
        mat.color.set('#ffbe92');
        mat.opacity = 0.66;
      } else {
        mat.color.set('#1f3354');
        mat.opacity = 0.24;
      }
    },
    update(dt) {
      mesh.rotation.y += dt * 0.0022;
    },
  };
}
