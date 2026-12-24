import * as THREE from 'three';
import { APRON_RISE, BIKE_RACKS, QUAY, PARK_X, PARK_Z, atSquare, grade } from './librarySite.js';
import { mergeSafe, pip, mulberry32 } from './utils.js';

import { addParkedVehicles, createParking } from './parkedVehicles.js';

function createBannerTexture(bgHex, accentHex, lines) {
  const W = 128;
  const H = 320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, W - 14, H - 14);
  ctx.fillStyle = '#f4e6be';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px "KaiTi", "STKaiti", "SimSun", serif';
  const chars = [...lines];
  const step = (H - 56) / chars.length;
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, W / 2, 28 + step * (idx + 0.5));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildCampusProps(M, data, boundary, surfH, nearRoad) {
  const group = new THREE.Group();
  group.name = '校园街景配景';
  const rnd = mulberry32(20260520);

  const inBuilding = (x, z) => data.buildings.some(b => pip(x, z, b.outer));
  const inWater = (x, z) => data.waters.some(w => pip(x, z, w.outer));
  const inPitch = (x, z) => data.pitches.some(p => pip(x, z, p.outer));

  const dummy = new THREE.Object3D();

  // ---------------- 1. Parked campus cars ----------------
  const parking = createParking((x, z) => !pip(x, z, boundary) || inBuilding(x, z) || inWater(x, z) || inPitch(x, z));
  const vehicleRandom = mulberry32(20261224);
  const { cars: carList, bikes: bikeList, addCar, addBike } = parking;
  const roadTop = (x, z) => surfH(x, z) + 0.34;
  const apronGround = (x, z) => surfH(x, z) + (nearRoad(x, z, -0.045) ? 0.34 : 0);
  const duxia = data.landmarks.duxia;
  const duxiaApron = Math.max(surfH(duxia.cx, duxia.cz + 45), surfH(duxia.cx, duxia.cz - 30)) + .15 + APRON_RISE;
  const duxiaTop = () => duxiaApron;

  // One row along the north bank. Keep the centre aisle and both
  // approaches to the stone bridges clear (lib_2.jpeg).
  const bank = grade(QUAY, surfH);
  for (const x of PARK_X) {
    const [wx, wz] = atSquare(QUAY, x, PARK_Z);
    addCar(wx, wz, QUAY.yaw + Math.PI, () => bank);
  }

  // Fang Zhaozhou Gym NE apron parking row (matching fang_3.jpg)
  {
    const stBaseX = -132;
    const stBaseZ = 486;
    for (let i = 0; i < 8; i++) {
      if (rnd() < 0.22) continue;
      addCar(stBaseX + i * 3.1, stBaseZ + i * 1.55, -Math.atan2(1.55, 3.1), apronGround);
    }
    for (let i = 0; i < 7; i++) {
      if (rnd() < 0.28) continue;
      addCar(-108 + i * 3.2, 546 - i * 1.5, Math.atan2(1.5, 3.2), apronGround);
    }
  }

  // Jingwen 520 Plaza west & east outer edge parking (keeps center plaza open & clean like jing_2.jpg!)
  {
    const info = data.landmarks.jingwen;
    const c = Math.cos(info.rotY);
    const s = Math.sin(info.rotY);
    const toW = (lx, lz) => [info.cx + lx * c + lz * s, info.cz - lx * s + lz * c];
    const plazaY = surfH(info.cx, info.cz + 30) + 0.60;
    const plazaTop = () => plazaY;
    for (let lx = -58; lx <= -38; lx += 4.6) {
      const [wx, wz] = toW(lx, 53.5);
      addCar(wx, wz, info.rotY, lx >= -54.95 ? plazaTop : apronGround);
    }
    for (let lx = 52; lx <= 66; lx += 4.5) {
      const [wx, wz] = toW(lx, 52.5);
      addCar(wx, wz, info.rotY, plazaTop);
    }
  }

  // Roadside parallel parking along internal teaching & dorm roads
  for (const r of data.roads) {
    if (!['residential', 'service'].includes(r.type) || r.width < 6.0) continue;
    const pts = r.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const segL = Math.hypot(bx - ax, bz - az);
      if (segL < 18) continue;
      const dx = (bx - ax) / segL;
      const dz = (bz - az) / segL;
      const nx = -dz;
      const nz = dx;
      const yaw = Math.atan2(dx, dz);
      const side = rnd() > 0.5 ? 1 : -1;
      for (let d = 8; d < segL - 8; d += 18 + rnd() * 26) {
        if (carList.length >= 165) break;
        if (rnd() < 0.42) continue;
        const px = ax + dx * d + nx * side * (r.width / 2 - 1.25);
        const pz = az + dz * d + nz * side * (r.width / 2 - 1.25);
        if (!pip(px, pz, boundary) || (px > 140 && px < 220 && pz > 470 && pz < 560)) continue;
        addCar(px, pz, yaw, roadTop, Math.hypot(px + 235.8, pz - 626.7) < 45);
      }
    }
    if (carList.length >= 165) break;
  }

  // ---------------- 2. Bicycles ----------------
  const bikeGround = (x, z) => surfH(x, z) + (nearRoad(x, z, 1.55) ? 0.48 : 0);

  // Signature rows seated cleanly on the paved bike aprons flanking Duxia Library steps
  {
    const info = duxia;
    const c = Math.cos(info.rotY);
    const s = Math.sin(info.rotY);
    const toW = (lx, lz) => [info.cx + lx * c + lz * s, info.cz - lx * s + lz * c];
    for (const [startX, endX, mid] of BIKE_RACKS) {
      const zRows = [mid - 2.66, mid, mid + 2.66];
      for (const lz of zRows) {
        for (let lx = startX; lx <= endX; lx += 1.1) {
          if (rnd() < 0.16) continue;
          const [wx, wz] = toW(lx, lz);
          addBike(wx, wz, info.rotY + (rnd() - 0.5) * 0.14, duxiaTop);
        }
      }
    }
  }

  // Bike rows in front of dorms & teaching entrances
  for (const b of data.buildings) {
    if (bikeList.length >= 360) break;
    if (b.category !== 'dorm' && b.category !== 'teaching') continue;
    if (rnd() > 0.42) continue;
    const ring = b.outer;
    if (ring.length < 3) continue;
    let bestE = null;
    let bestL = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const p2 = ring[(i + 1) % ring.length];
      const L = Math.hypot(p2[0] - a[0], p2[1] - a[1]);
      if (L > bestL) { bestL = L; bestE = [a, p2]; }
    }
    if (!bestE || bestL < 22) continue;
    const [a, p2] = bestE;
    const dx = (p2[0] - a[0]) / bestL;
    const dz = (p2[1] - a[1]) / bestL;
    const mx = (a[0] + p2[0]) / 2;
    const mz = (a[1] + p2[1]) / 2;
    let nx = -dz;
    let nz = dx;
    if (pip(mx + nx * 2.5, mz + nz * 2.5, ring)) { nx = -nx; nz = -nz; }
    const startOff = bestL * 0.22;
    const yaw = Math.atan2(nx, nz);
    for (let u = startOff; u < startOff + 10; u += 1.05) {
      if (bikeList.length >= 360) break;
      const bx = a[0] + dx * u + nx * 4.2;
      const bz = a[1] + dz * u + nz * 4.2;
      if (nearRoad(bx, bz, 0.8)) continue;
      addBike(bx, bz, yaw + (rnd() - 0.5) * 0.2, bikeGround, false);
    }
  }

  addParkedVehicles(group, parking, vehicleRandom);

  // ---------------- 3. Granite bollard spheres (石球隔离墩) ----------------
  const bollardCoords = [];
  // South edge of Jingwen 520 Plaza (matching jing_2.jpg!)
  {
    const info = data.landmarks.jingwen;
    const c = Math.cos(info.rotY);
    const s = Math.sin(info.rotY);
    const toW = (lx, lz) => [info.cx + lx * c + lz * s, info.cz - lx * s + lz * c];
    for (let lx = -52; lx <= 66; lx += 3.2) {
      const [wx, wz] = toW(lx, 58.2);
      bollardCoords.push([wx, surfH(wx, wz) + 0.42, wz]);
    }
  }
  // North edge of Eryuan Square aligned with corrected steles (rotY = +0.155, clear of Jinda & Zhongda Rds!)
  {
    const c = Math.cos(0.155);
    const s = Math.sin(0.155);
    const toW = (lx, lz) => [188.2 + lx * c + lz * s, 520.8 - lx * s + lz * c];
    for (let lx = -16.5; lx <= 16.5; lx += 3.3) {
      if (Math.abs(lx) < 4.5) continue;
      const [wx, wz] = toW(lx, -5.0);
      bollardCoords.push([wx, surfH(wx, wz) + 0.34, wz]);
    }
  }
  if (bollardCoords.length) {
    const sphGeo = new THREE.SphereGeometry(0.32, 14, 10);
    sphGeo.translate(0, 0.34, 0);
    const baseCyl = new THREE.CylinderGeometry(0.24, 0.28, 0.14, 12);
    baseCyl.translate(0, 0.07, 0);
    const bGeo = mergeSafe([baseCyl, sphGeo]);
    const bMat = new THREE.MeshStandardMaterial({ color: '#d4d0c7', roughness: 0.72, metalness: 0.05 });
    const bIM = new THREE.InstancedMesh(bGeo, bMat, bollardCoords.length);
    bIM.castShadow = true;
    bIM.receiveShadow = true;
    bollardCoords.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bIM.setMatrixAt(i, dummy.matrix);
    });
    group.add(bIM);
  }

  // ---------------- 4. Campus wood-and-stone benches ----------------
  const benchList = [];
  // Around Lizhao Lake west/south shoreline
  const lake = data.waters.find(w => w.name === '藜照湖');
  if (lake) {
    for (let i = 0; i < lake.outer.length; i += 2) {
      const [x, z] = lake.outer[i];
      const cx = 274;
      const cz = 398;
      const dx = x - cx;
      const dz = z - cz;
      const len = Math.hypot(dx, dz) || 1;
      const bx = x + (dx / len) * 3.8;
      const bz = z + (dz / len) * 3.8;
      if (!inWater(bx, bz) && !inBuilding(bx, bz) && !nearRoad(bx, bz, 1.5)) {
        benchList.push({ x: bx, y: surfH(bx, bz), z: bz, yaw: Math.atan2(-dx, -dz) });
      }
    }
  }
  // Along Xiangxuehai pavilion clearing (-444, -74)
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 3) {
    const bx = -444 + Math.cos(a) * 12;
    const bz = -74 + Math.sin(a) * 12;
    benchList.push({ x: bx, y: surfH(bx, bz), z: bz, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) });
  }
  if (benchList.length) {
    const seat = new THREE.BoxGeometry(1.9, 0.1, 0.56);
    seat.translate(0, 0.45, 0);
    const back = new THREE.BoxGeometry(1.9, 0.42, 0.08);
    back.rotateX(-0.18);
    back.translate(0, 0.72, -0.24);
    const legL = new THREE.BoxGeometry(0.14, 0.44, 0.52);
    legL.translate(-0.78, 0.22, 0);
    const legR = new THREE.BoxGeometry(0.14, 0.44, 0.52);
    legR.translate(0.78, 0.22, 0);
    const benchWoodGeo = mergeSafe([seat, back]);
    const benchStoneGeo = mergeSafe([legL, legR]);
    const wIM = new THREE.InstancedMesh(benchWoodGeo, M.darkWood, benchList.length);
    const sIM = new THREE.InstancedMesh(benchStoneGeo, M.stoneGrey, benchList.length);
    wIM.castShadow = true;
    sIM.castShadow = true;
    benchList.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      wIM.setMatrixAt(i, dummy.matrix);
      sIM.setMatrixAt(i, dummy.matrix);
    });
    group.add(wIM, sIM);
  }

  // ---------------- 5. Ceremonial Axis NJU Banners (flanking Eryuan Square runner cleanly, rotY=+0.155) ----------------
  const bannerPoles = [];
  const cc = Math.cos(0.155);
  const ss = Math.sin(0.155);
  const toW = (lx, lz) => [192.6 + lx * cc + lz * ss, 551.8 - lx * ss + lz * cc];
  for (const lz of [-20, -2, 16]) {
    for (const side of [-1, 1]) {
      const [wx, wz] = toW(side * 11.2, lz);
      bannerPoles.push({ x: wx, y: surfH(wx, wz) + 0.38, z: wz, yaw: 0.155 });
    }
  }
  if (bannerPoles.length) {
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.08, 6.2, 8);
    poleGeo.translate(0, 3.1, 0);
    const armGeo = new THREE.BoxGeometry(1.75, 0.05, 0.05);
    armGeo.translate(0, 5.8, 0);
    const armBot = new THREE.BoxGeometry(1.75, 0.05, 0.05);
    armBot.translate(0, 3.6, 0);
    const pGeo = mergeSafe([poleGeo, armGeo, armBot]);
    const pIM = new THREE.InstancedMesh(pGeo, M.silverFin, bannerPoles.length);
    pIM.castShadow = true;

    const texPurple = createBannerTexture('#6a1b5c', '#d8b662', '诚朴雄伟');
    const texRed = createBannerTexture('#9e1e22', '#e8c96e', '励学敦行');
    const matPurple = new THREE.MeshStandardMaterial({ map: texPurple, roughness: 0.78, side: THREE.DoubleSide });
    const matRed = new THREE.MeshStandardMaterial({ map: texRed, roughness: 0.78, side: THREE.DoubleSide });
    const flagGeo = new THREE.PlaneGeometry(0.68, 2.08);

    bannerPoles.forEach((bp, i) => {
      dummy.position.set(bp.x, bp.y, bp.z);
      dummy.rotation.set(0, bp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pIM.setMatrixAt(i, dummy.matrix);

      for (const side of [-1, 1]) {
        const fm = new THREE.Mesh(flagGeo, (i + (side > 0 ? 1 : 0)) % 2 === 0 ? matPurple : matRed);
        const dx = side * 0.48 * cc;
        const dz = -side * 0.48 * ss;
        fm.position.set(bp.x + dx, bp.y + 4.7, bp.z + dz);
        fm.rotation.y = bp.yaw;
        fm.castShadow = true;
        group.add(fm);
      }
    });
    group.add(pIM);
  }

  return group;
}
