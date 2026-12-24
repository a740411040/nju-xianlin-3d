import * as THREE from 'three';
import { APRON, APRON_RISE, TERRACE, STAIR } from './librarySite.js';
import { buildUniversityDing } from './bronzeDing.js';
import { buildChuang } from './chuang.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeSafe, extrudeLocalXZ, applyMeterUVs, mulberry32 } from './utils.js';

function meshOf(geo, mat, cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function gBox(w, h, d, x, yBase, z, rotY = 0, floorH = 0, tileW = 28.8) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  if (floorH > 0) applyMeterUVs(g, floorH, tileW);
  if (rotY) g.rotateY(rotY);
  g.translate(x, yBase, z);
  return g;
}

export function buildStairsGeo(width, totalRun, totalRise, steps, px, yBase, pz, yaw = 0) {
  const geos = [];
  const run = totalRun / steps;
  const rise = totalRise / steps;
  for (let i = 0; i < steps; i++) {
    const depth = totalRun - i * run;
    const h = (i + 1) * rise;
    const zc = -i * run - depth / 2;
    geos.push(gBox(width, h, depth, 0, yBase, zc));
  }
  const merged = mergeSafe(geos);
  applyMeterUVs(merged, 4, 5, 5);
  if (yaw) merged.rotateY(yaw);
  merged.translate(px, 0, pz);
  return merged;
}

function bezier2(p0, p1, p2, t) {
  const u = 1 - t;
  const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
  const z = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
  const dx = 2 * u * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
  const dz = 2 * u * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
  const l = Math.hypot(dx, dz) || 1;
  return { x, z, tx: dx / l, tz: dz / l };
}

function pushQuadOriented(pos, q0, q1, q2, q3, ref) {
  const ux = q1[0] - q0[0];
  const uy = q1[1] - q0[1];
  const uz = q1[2] - q0[2];
  const vx = q2[0] - q0[0];
  const vy = q2[1] - q0[1];
  const vz = q2[2] - q0[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const dot = nx * ref[0] + ny * ref[1] + nz * ref[2];
  if (dot >= 0) pos.push(...q0, ...q1, ...q2, ...q0, ...q2, ...q3);
  else pos.push(...q0, ...q2, ...q1, ...q0, ...q3, ...q2);
}

function ribbonSegment(p0, p1, yB0, yB1, yT0, yT1, thickness, normal) {
  const nx = normal[0] * thickness;
  const nz = normal[1] * thickness;
  const a0 = [p0[0], yB0, p0[1]];
  const a1 = [p1[0], yB1, p1[1]];
  const b0 = [p0[0], yT0, p0[1]];
  const b1 = [p1[0], yT1, p1[1]];
  const c0 = [p0[0] - nx, yB0, p0[1] - nz];
  const c1 = [p1[0] - nx, yB1, p1[1] - nz];
  const d0 = [p0[0] - nx, yT0, p0[1] - nz];
  const d1 = [p1[0] - nx, yT1, p1[1] - nz];
  const tx = p1[0] - p0[0];
  const tz = p1[1] - p0[1];
  const tl = Math.hypot(tx, tz) || 1;

  const pos = [];
  pushQuadOriented(pos, a0, a1, b1, b0, [normal[0], 0, normal[1]]);
  pushQuadOriented(pos, c0, c1, d1, d0, [-normal[0], 0, -normal[1]]);
  pushQuadOriented(pos, b0, b1, d1, d0, [0, 1, 0]);
  pushQuadOriented(pos, c0, c1, a1, a0, [0, -1, 0]);
  pushQuadOriented(pos, c0, a0, b0, d0, [-tx / tl, 0, -tz / tl]);
  pushQuadOriented(pos, c1, a1, b1, d1, [tx / tl, 0, tz / tl]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  applyMeterUVs(g, 4.8, 6.4);
  return g;
}

function barGeoBetween(ax, ay, az, bx, by, bz, radius) {
  const va = new THREE.Vector3(ax, ay, az);
  const vb = new THREE.Vector3(bx, by, bz);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(radius, radius, len, 8);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  const mid = va.add(vb).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function signPlane(mat, w, h) {
  const g = new THREE.PlaneGeometry(w, h);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

// ---------------- 1. Duxia Library (lib_1.jpeg, lib_2.jpeg) ----------------
export function buildDuxia(M, data, groundSampler) {
  const info = data.landmarks.duxia;
  const group = new THREE.Group();
  group.name = '杜厦图书馆';
  const y0 = Math.max(groundSampler.height(info.cx, info.cz + 45), groundSampler.height(info.cx, info.cz - 30)) + 0.15;
  group.position.set(info.cx, y0, info.cz);
  group.rotation.y = info.rotY;

  const terraceH = STAIR.rise;
  const terracePoly = TERRACE;
  const terraceGeo = extrudeLocalXZ(terracePoly, [], -1.2, terraceH + 1.2);
  applyMeterUVs(terraceGeo, 4.8, 4.8);
  group.add(meshOf(terraceGeo, M.stoneGrey, true, true));

  const terraceTop = extrudeLocalXZ(terracePoly, [], terraceH, 0.08);
  applyMeterUVs(terraceTop, 4, 8);
  group.add(meshOf(terraceTop, M.paving, false, true));

  // === WEST WING: REAL 3D dry-hung granite facade + staggered narrow red-mullion windows! (lib_1.jpeg) ===
  const westW = 31;
  const westD = 94;
  const westH = 22.6;
  const westX = -54.5;
  const westZ = 1.0;
  const westCore = gBox(westW - 0.8, westH, westD - 0.8, westX, terraceH, westZ);
  applyMeterUVs(westCore, 4.8, 4.8);
  group.add(meshOf(westCore, M.stoneDark, true, true)); // dark shadow interior core

  const stoneLightGeos = [];
  const stoneGreyGeos = [];
  const winGlassGeos = [];
  const redFrameGeos = [];
  const floors = 5;
  const floorH = westH / floors;
  const rnd = mulberry32(1902);

  // Horizontal reveal band stone spandrels between each floor
  for (let f = 0; f < floors; f++) {
    const yf = terraceH + f * floorH;
    // South front (+Z) stone face with staggered narrow windows
    const zFront = westZ + westD / 2;
    const xStart = westX - westW / 2;
    const slots = 12;
    const slotW = westW / slots;
    // Staggered binary rhythm matching lib_1.jpeg (vertical slim red-framed slots)
    const openMask = [
      [0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1],
      [0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0],
      [1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0],
      [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0],
      [0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1],
    ][f];
    for (let s = 0; s < slots; s++) {
      const sx = xStart + (s + 0.5) * slotW;
      if (openMask[s]) {
        // Window opening: recessed blue-grey glass + crisp red vertical side frame
        winGlassGeos.push(gBox(slotW - 0.12, floorH - 0.9, 0.18, sx, yf + 0.45, zFront - 0.35));
        redFrameGeos.push(gBox(0.14, floorH - 0.85, 0.24, sx - slotW / 2 + 0.12, yf + 0.42, zFront - 0.24));
        redFrameGeos.push(gBox(0.14, floorH - 0.85, 0.24, sx + slotW / 2 - 0.12, yf + 0.42, zFront - 0.24));
        // top & bottom sill stones
        stoneGreyGeos.push(gBox(slotW + 0.04, 0.45, 0.65, sx, yf, zFront - 0.12));
        stoneGreyGeos.push(gBox(slotW + 0.04, 0.45, 0.65, sx, yf + floorH - 0.45, zFront - 0.12));
      } else {
        const target = ((f + s) % 3 === 0) ? stoneGreyGeos : stoneLightGeos;
        target.push(gBox(slotW + 0.02, floorH - 0.1, 0.62, sx, yf + 0.05, zFront - 0.10));
      }
    }

    // West side (-X) facade with crisp staggered narrow windows
    const xWest = westX - westW / 2;
    const zStart = westZ - westD / 2;
    const wSlots = 28;
    const wSlotW = westD / wSlots;
    for (let s = 0; s < wSlots; s++) {
      const sz = zStart + (s + 0.5) * wSlotW;
      const isWin = ((s + f * 3) % 4 === 1) || (rnd() < 0.18);
      if (isWin) {
        winGlassGeos.push(gBox(0.18, floorH - 0.9, wSlotW - 0.14, xWest + 0.35, yf + 0.45, sz));
        redFrameGeos.push(gBox(0.24, floorH - 0.85, 0.14, xWest + 0.24, yf + 0.42, sz - wSlotW / 2 + 0.12));
        stoneGreyGeos.push(gBox(0.65, 0.45, wSlotW + 0.04, xWest + 0.12, yf, sz));
        stoneGreyGeos.push(gBox(0.65, 0.45, wSlotW + 0.04, xWest + 0.12, yf + floorH - 0.45, sz));
      } else {
        const target = ((f * 2 + s) % 3 === 0) ? stoneGreyGeos : stoneLightGeos;
        target.push(gBox(0.62, floorH - 0.1, wSlotW + 0.02, xWest + 0.10, yf + 0.05, sz));
      }
    }

    // North rear facade stone cladding
    stoneLightGeos.push(gBox(westW, floorH - 0.12, 0.6, westX, yf + 0.06, westZ - westD / 2 + 0.1));
    // Inner courtyard east side stone cladding
    stoneGreyGeos.push(gBox(0.6, floorH - 0.12, westD, westX + westW / 2 - 0.1, yf + 0.06, westZ));
  }
  const sLM = mergeSafe(stoneLightGeos); applyMeterUVs(sLM, 4.8, 4.8);
  const sGM = mergeSafe(stoneGreyGeos); applyMeterUVs(sGM, 4.8, 4.8);
  group.add(meshOf(sLM, M.stoneLight, true, true));
  group.add(meshOf(sGM, M.stoneGrey, true, true));
  group.add(meshOf(mergeSafe(winGlassGeos), M.glassBlue, true, true));
  group.add(meshOf(mergeSafe(redFrameGeos), M.redFascia, false, false));

  // West wing roof coping & standing seam roof deck + HVAC equipment (lib_2.jpeg)
  group.add(meshOf(gBox(westW + 0.8, 0.85, westD + 0.8, westX, terraceH + westH, westZ), M.stoneLight));
  group.add(meshOf(gBox(westW - 1.2, 0.25, westD - 1.2, westX, terraceH + westH + 0.72, westZ), M.standingSeam));

  // Rear north-west wing (forms book / courtyard U)
  group.add(meshOf(gBox(58, 21.5, 18, -22, terraceH, -43, 0, 4.8, 4.8), M.stoneGrey));
  group.add(meshOf(gBox(58.8, 0.8, 18.8, -22, terraceH + 21.5, -43), M.stoneLight));

  // === EAST CURVED ARC WING (real 3D silver louvers + visible floor slab bands behind glass) ===
  const P0 = [16.5, 26.0];
  const C = [45.0, 51.5];
  const P2 = [67.0, 42.5];
  const N = 64;
  const frontPts = [];
  for (let i = 0; i <= N; i++) {
    const b = bezier2(P0, C, P2, i / N);
    frontPts.push([b.x, b.z]);
  }
  const bodyPoly = [...frontPts, [64.5, -54.5], [21.0, -54.5], [15.0, -36.0]];
  const eastH = 22.2;
  const eastBodyGeo = extrudeLocalXZ(bodyPoly, [], terraceH, eastH);
  applyMeterUVs(eastBodyGeo, 4.8, 4.8);
  group.add(meshOf(eastBodyGeo, [M.roof, M.stoneGrey], true, true));

  // East lakeside wall pilasters & staggered narrow slit windows (fixes blank wall in 11_lake_day.png!)
  {
    const ex0 = 64.5;
    const ez0 = -54.5;
    const ex1 = 67.0;
    const ez1 = 42.5;
    const dx = ex1 - ex0;
    const dz = ez1 - ez0;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const nx = dz / len;
    const nz = -dx / len;
    const eStone = [];
    const eGlass = [];
    for (let s = 2; s < len - 2; s += 5.2) {
      const t = s / len;
      const px = ex0 + dx * t;
      const pz = ez0 + dz * t;
      const pil = new THREE.BoxGeometry(0.65, eastH, 0.9);
      pil.rotateY(yaw);
      pil.translate(px + nx * 0.25, terraceH + eastH * 0.5, pz + nz * 0.25);
      eStone.push(pil);
      for (let f = 0; f < 5; f++) {
        if ((Math.floor(s) + f * 3) % 2 === 0) continue;
        const win = new THREE.BoxGeometry(0.18, 2.8, 1.35);
        win.rotateY(yaw);
        win.translate(px + dx * (2.6 / len) + nx * 0.14, terraceH + f * 4.3 + 2.3, pz + dz * (2.6 / len) + nz * 0.14);
        eGlass.push(win);
      }
    }
    const eStoneM = mergeSafe(eStone); applyMeterUVs(eStoneM, 4.8, 4.8);
    group.add(meshOf(eStoneM, M.stoneLight, true, true));
    group.add(meshOf(mergeSafe(eGlass), M.glassBlue, false, true));
  }

  // Curved glass band right behind louvers
  const glassGeo = curvedSurfaceGeo(P0, C, P2, terraceH, eastH - 0.5, 0.85, 64);
  group.add(meshOf(glassGeo, M.glassBlue, true, true));

  // 140 crisp 3D silver vertical louver fins
  const finGeos = [];
  const numFins = 140;
  for (let i = 0; i <= numFins; i++) {
    const b = bezier2(P0, C, P2, i / numFins);
    let nx = b.tz;
    let nz = -b.tx;
    if (nz < 0) { nx = -nx; nz = -nz; }
    const fx = b.x + nx * 1.55;
    const fz = b.z + nz * 1.55;
    const fin = new THREE.BoxGeometry(0.12, eastH - 0.3, 1.05);
    fin.rotateY(Math.atan2(nx, nz));
    fin.translate(fx, terraceH + (eastH - 0.3) / 2, fz);
    finGeos.push(fin);
  }
  group.add(meshOf(mergeSafe(finGeos), M.silverFin, true, false));

  // Curved coping parapet along arc
  const copingPts = [];
  for (let i = 0; i <= N; i++) {
    const b = bezier2(P0, C, P2, i / N);
    let nx = b.tz;
    let nz = -b.tx;
    if (nz < 0) { nx = -nx; nz = -nz; }
    copingPts.push({ p: [b.x + nx * 1.65, b.z + nz * 1.65], n: [nx, nz] });
  }
  const copGeos = [];
  for (let i = 0; i < N; i++) {
    const a = copingPts[i];
    const b = copingPts[i + 1];
    copGeos.push(ribbonSegment(a.p, b.p, terraceH + eastH - 0.65, terraceH + eastH - 0.65, terraceH + eastH + 0.35, terraceH + eastH + 0.35, 1.6, a.n));
  }
  group.add(meshOf(mergeSafe(copGeos), M.silverFin, true, false));

  // Rooftop mechanical units & skylights (lib_2.jpeg shows dense clean rooftop equipment!)
  const roofEquipGeos = [];
  for (let k = 0; k < 5; k++) {
    roofEquipGeos.push(gBox(3.4, 1.6, 5.2, westX - 6 + (k % 2) * 11, terraceH + westH + 0.9, -28 + Math.floor(k / 2) * 20));
  }
  for (let k = 0; k < 8; k++) {
    roofEquipGeos.push(gBox(4.0, 1.5, 2.8, 34 + (k % 2) * 13, terraceH + eastH + 0.1, -38 + Math.floor(k / 2) * 18));
  }
  group.add(meshOf(mergeSafe(roofEquipGeos), M.roofEquip, true, true));

  // Linear glazed skylights on both roofs
  const skyGeos = [];
  skyGeos.push(gBox(6.0, 0.9, 26, westX, terraceH + westH + 0.9, -8));
  skyGeos.push(gBox(8.5, 0.9, 32, 41, terraceH + eastH + 0.1, -6));
  group.add(meshOf(mergeSafe(skyGeos), M.glassClear, false, true));

  // Silver name sign on east arc
  const bs = bezier2(P0, C, P2, 0.72);
  let snx = bs.tz;
  let snz = -bs.tx;
  if (snz < 0) { snx = -snx; snz = -snz; }
  const duxiaSign = signPlane(M.signMats.duxia, 13.5, 2.5);
  duxiaSign.position.set(bs.x + snx * 2.38, terraceH + eastH - 3.4, bs.z + snz * 2.38);
  duxiaSign.rotation.y = Math.atan2(snx, snz);
  group.add(duxiaSign);

  // === WEST FLARING LOUVER CURTAIN WALL WITH CLEAN TOP COPING BEAM (no jagged teeth!) ===
  group.add(buildFlaringLouverWall(M, terraceH, 22.6));

  // === CENTRAL RECESSED GLASS ENTRANCE HALL with visible atrium slabs & warm lobby glow ===
  const hallW = 30;
  const hallD = 20;
  const hallH = 14.8;
  const hallX = -1;
  const hallZ = 16.5;
  // Interior recessed back wall & warm ceiling + visible floor slabs
  group.add(meshOf(gBox(hallW - 3.2, hallH - 1.5, 1.0, hallX, terraceH, hallZ - 5.5), M.stoneLight));
  for (let f = 1; f < 3; f++) {
    group.add(meshOf(gBox(hallW - 3.0, 0.48, hallD - 2.5, hallX, terraceH + f * 4.8, hallZ - 1.0), M.whiteFrame));
  }
  const atriumGlass = M.glassClear.clone();
  atriumGlass.color.set('#204a51');
  atriumGlass.opacity = .72;
  atriumGlass.depthWrite = false;
  atriumGlass.roughness = .155;
  const hallGlass = meshOf(gBox(hallW - 2.4, hallH - 1.2, hallD, hallX, terraceH, hallZ), atriumGlass, false, true);
  hallGlass.name = '杜厦入口 · 通高玻璃幕墙';
  group.add(hallGlass);
  const interior = [], lights = [];
  for (let floor = 0; floor < 3; floor++) {
    const yy = terraceH + floor * 4.5;
    for (let x = -13; x <= 11; x += 4) {
      interior.push(gBox(.34, 4.7, .34, x, yy, 23));
      lights.push(gBox(2.7, .092, .23, x, yy + 4.25, 22.3));
    }
    interior.push(gBox(27.1, .18, 16, -1, yy + 4.35, 17.1));
  }
  group.add(meshOf(mergeSafe(interior), M.concreteFair, false, true));
  const lobbyLight = new THREE.MeshStandardMaterial({ color: '#f5edd6', emissive: '#ffce82', emissiveIntensity: .4 });
  M.nightMaterials.push({mat: lobbyLight, day:.4, dusk:1.4, night:2.45});
  group.add(meshOf(mergeSafe(lights), lobbyLight, false, false));
  // Crisp white stone portal frame
  group.add(meshOf(gBox(1.5, hallH, hallD + 0.8, hallX - hallW / 2 + 0.75, terraceH, hallZ), M.whiteFrame));
  group.add(meshOf(gBox(1.5, hallH, hallD + 0.8, hallX + hallW / 2 - 0.75, terraceH, hallZ), M.whiteFrame));
  group.add(meshOf(gBox(hallW + 0.4, 1.35, hallD + 1.4, hallX, terraceH + hallH - 1.35, hallZ), M.whiteFrame));
  group.add(meshOf(gBox(14.3, 0.36, 3.28, hallX, terraceH + 4.1, hallZ + hallD / 2 + 1.24), M.whiteFrame));

  // Grand staircase with stainless steel handrails
  const {width,start,run,count,rails} = STAIR;
  group.add(meshOf(buildStairsGeo(width, run, terraceH, count, STAIR.x, 0, start), M.stepStone, true, true));
  group.add(meshOf(gBox(1.2, terraceH + 0.5, 20, hallX - 15.6, 0, 40), M.stoneLight));
  group.add(meshOf(gBox(1.2, terraceH + 0.5, 20, hallX + 32.0, 0, 40), M.stoneLight));
  const stairRails = [];
  for (const rx of rails) {
    const step = run / count, rise = terraceH / count;
    const at = i => [rx, (i + 1) * rise + .92, start - (i + .5) * step];
    stairRails.push(barGeoBetween(...at(0), ...at(count - 1), .047));
    for (let i = 0; i < count; i += 2) {
      const [x, y, z] = at(i);
      stairRails.push(barGeoBetween(x, y - .94, z, x, y, z, .032));
    }
    const [x, y, z] = at(count - 1);
    stairRails.push(barGeoBetween(x, y - .94, z, x, y, z, .032));
  }
  group.add(meshOf(mergeSafe(stairRails), M.silverFin));
  // The central strip is kept open as in lib_2.jpeg. Temporary event
  // installations on the stairs are not part of the permanent facade.
  const mullions = [];
  for (let i = -6; i <= 6; i++) {
    const x = hallX + i * 2.16;
    const base = Math.abs(x - hallX) < 6.7 ? 3.66 : 0;
    mullions.push(gBox(.085, 13.5 - base, .14, x, terraceH + base, 26.54));
  }
  for (const y of [3.66, 7.07, 10.23]) {
    mullions.push(gBox(27.3, .104, .14, hallX, terraceH + y, 26.54));
  }
  group.add(meshOf(mergeSafe(mullions), M.silverFin));

  // Rear glass skybridge
  group.add(meshOf(gBox(32, 6.5, 7.5, -3, terraceH + 12, -20, 0, 3.25, 12), M.glassBlue));
  group.add(meshOf(gBox(33, 0.7, 8.2, -3, terraceH + 18.5, -20), M.whiteFrame));

  // A continuous forecourt across the stairs and cycle stands, as in lib_2.jpeg.
  const apron = extrudeLocalXZ(APRON, [], APRON_RISE - .58, .58);
  applyMeterUVs(apron, 4.8, 4.8, 4.8);
  group.add(meshOf(apron, M.stepStone, false, true));

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(0, 30, 5));
  const camPos = group.localToWorld(new THREE.Vector3(0, 14, 178));
  const target = group.localToWorld(new THREE.Vector3(4, 13, 24));

  return {
    group,
    meta: {
      id: 'duxia',
      name: '杜厦图书馆',
      tag: '核心地标 · 南大标志',
      desc: '总建筑面积约 5.1 万平方米，共 5 层。造型如一本缓缓打开的厚书，俯视三个体块围合内院；西翼灰石错落红框窄窗、东翼弧形银白百叶，外直内曲，南临水系与大台阶。',
      anchor,
      camPos,
      target,
      labelOffsetY: 6,
      group,
    },
  };
}

function curvedSurfaceGeo(P0, C, P2, yBase, H, outwardOffset, segs = 48) {
  const pos = [];
  const uv = [];
  for (let i = 0; i < segs; i++) {
    const b0 = bezier2(P0, C, P2, i / segs);
    const b1 = bezier2(P0, C, P2, (i + 1) / segs);
    let n0x = b0.tz;
    let n0z = -b0.tx;
    if (n0z < 0) { n0x = -n0x; n0z = -n0z; }
    let n1x = b1.tz;
    let n1z = -b1.tx;
    if (n1z < 0) { n1x = -n1x; n1z = -n1z; }
    const x0 = b0.x + n0x * outwardOffset;
    const z0 = b0.z + n0z * outwardOffset;
    const x1 = b1.x + n1x * outwardOffset;
    const z1 = b1.z + n1z * outwardOffset;
    const y0 = yBase;
    const y1 = yBase + H;
    pos.push(x0, y0, z0, x1, y0, z1, x1, y1, z1);
    pos.push(x0, y0, z0, x1, y1, z1, x0, y1, z0);
    const u0 = (i / segs) * 3.2;
    const u1 = ((i + 1) / segs) * 3.2;
    uv.push(u0, 0, u1, 0, u1, H / 4.4, u0, 0, u1, H / 4.4, u0, H / 4.4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function buildFlaringLouverWall(M, yBase, H) {
  const g = new THREE.Group();
  const nu = 28;
  const nv = 10;
  const pos = [];
  const uv = [];
  const pointAt = (u, v) => {
    const x = -39.0 + u * 23.0;
    const bow = -4.0 * Math.sin(Math.PI * u);
    const zBot = 32.5 + bow * 0.6;
    const zTop = 45.5 + bow;
    const z = zBot + (zTop - zBot) * v;
    const y = yBase + H * v;
    return [x, y, z];
  };
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const u0 = i / nu;
      const u1 = (i + 1) / nu;
      const v0 = j / nv;
      const v1 = (j + 1) / nv;
      const a = pointAt(u0, v0);
      const b = pointAt(u1, v0);
      const c = pointAt(u1, v1);
      const d = pointAt(u0, v1);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      uv.push(u0 * 6, v0 * 5, u1 * 6, v0 * 5, u1 * 6, v1 * 5, u0 * 6, v0 * 5, u1 * 6, v1 * 5, u0 * 6, v1 * 5);
    }
  }
  const glassGeo = new THREE.BufferGeometry();
  glassGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  glassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  glassGeo.computeVertexNormals();
  const ng = glassGeo.getAttribute('normal');
  let nzSum = 0;
  for (let i = 0; i < ng.count; i++) nzSum += ng.getZ(i);
  if (nzSum < 0) {
    const p = glassGeo.getAttribute('position');
    for (let i = 0; i < p.count; i += 3) {
      const x1 = p.getX(i + 1);
      const y1 = p.getY(i + 1);
      const z1 = p.getZ(i + 1);
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, x1, y1, z1);
    }
    glassGeo.computeVertexNormals();
  }
  g.add(meshOf(glassGeo, M.glassBlue, true, true));

  const finGeos = [];
  const nf = 46;
  for (let i = 0; i <= nf; i++) {
    const u = i / nf;
    const b = pointAt(u, 0);
    const t = pointAt(u, 1);
    const dx = t[0] - b[0];
    const dy = t[1] - b[1];
    const dz = t[2] - b[2];
    const len = Math.hypot(dx, dy, dz);
    const fin = new THREE.BoxGeometry(0.14, len, 0.9);
    const pitch = Math.atan2(dz, dy);
    const yaw = Math.atan2(dx, Math.hypot(dy, dz));
    const m = new THREE.Matrix4().makeRotationY(-yaw).multiply(new THREE.Matrix4().makeRotationX(pitch));
    fin.applyMatrix4(m);
    fin.translate((b[0] + t[0]) / 2 + 0.25, (b[1] + t[1]) / 2, (b[2] + t[2]) / 2 + 0.42);
    finGeos.push(fin);
  }
  g.add(meshOf(mergeSafe(finGeos), M.silverFin, true, false));

  // Crisp silver-white TOP COPING BEAM & side end trim sealing the leaning louvers completely!
  const copGeos = [];
  for (let i = 0; i < nu; i++) {
    const t0 = pointAt(i / nu, 1);
    const t1 = pointAt((i + 1) / nu, 1);
    copGeos.push(ribbonSegment([t0[0], t0[2] + 1.15], [t1[0], t1[2] + 1.15], t0[1] - 0.35, t1[1] - 0.35, t0[1] + 0.72, t1[1] + 0.72, 1.6, [0, 1]));
  }
  // Left & right slanted edge seal beams
  for (const edgeU of [0, 1]) {
    const eb = pointAt(edgeU, 0);
    const et = pointAt(edgeU, 1);
    copGeos.push(barGeoBetween(eb[0] + 0.25, eb[1], eb[2] + 0.45, et[0] + 0.25, et[1], et[2] + 0.45, 0.45));
  }
  g.add(meshOf(mergeSafe(copGeos), M.silverFin, true, true));

  return g;
}

// ---------------- 2. Jingwen Student Activity Center (jing_1.jpg, jing_2.jpg) ----------------
export function buildJingwen(M, data, groundSampler) {
  const info = data.landmarks.jingwen;
  const group = new THREE.Group();
  group.name = '敬文学生活动中心';
  const y0 = groundSampler.height(info.cx, info.cz + 30) + 0.2;
  group.position.set(info.cx, y0, info.cz);
  group.rotation.y = info.rotY;

  // 520 Plaza terrace (warm stone pavers)
  const plazaGeo = gBox(128, 1.6, 44, 8, -1.2, 38, 0);
  applyMeterUVs(plazaGeo, 4, 8);
  group.add(meshOf(plazaGeo, M.pavingWarm, false, true));

  // === WEST FOLDED-ROOF THEATER PAVILION ===
  const westX = -45;
  const westZ = -3;
  const pavW = 44;
  const pavD = 42;
  const eaveH = 10.5;
  const pavWall = gBox(pavW - 2, eaveH, pavD - 2, westX, 0.4, westZ, 0, 4.8, 4.8);
  group.add(meshOf(pavWall, M.stoneGrey));
  // Lower glass cafe colonnade
  group.add(meshOf(gBox(pavW - 4, 4.8, 0.85, westX, 0.4, westZ + pavD / 2 - 0.6, 0, 4.8, 10), M.glassTeal, true, true));
  const pavFinGeos = [];
  for (let x = westX - pavW / 2 + 2; x <= westX + pavW / 2 - 2; x += 1.2) {
    pavFinGeos.push(gBox(0.12, eaveH - 1.2, 0.45, x, 5.0, westZ + pavD / 2 - 0.6));
  }
  group.add(meshOf(mergeSafe(pavFinGeos), M.silverFin, false, false));

  // Origami folded hip roof
  const roofPts = [
    new THREE.Vector3(westX - pavW / 2 - 1.3, eaveH + 0.4, westZ - pavD / 2 - 1.3),
    new THREE.Vector3(westX + pavW / 2 + 1.3, eaveH + 0.4, westZ - pavD / 2 - 1.3),
    new THREE.Vector3(westX + pavW / 2 + 1.3, eaveH + 0.4, westZ + pavD / 2 + 1.3),
    new THREE.Vector3(westX - pavW / 2 - 1.3, eaveH + 0.4, westZ + pavD / 2 + 1.3),
    new THREE.Vector3(westX - pavW * 0.16, eaveH + 12.2, westZ - pavD * 0.14),
    new THREE.Vector3(westX + pavW * 0.24, eaveH + 8.6, westZ + pavD * 0.12),
  ];
  const foldedRoofGeo = new ConvexGeometry(roofPts);
  applyMeterUVs(foldedRoofGeo, 3.5, 6.0);
  group.add(meshOf(foldedRoofGeo, M.standingSeamGrey, true, true));

  // Rounded circular glass lobby drum
  const drum = meshOf(new THREE.CylinderGeometry(5.5, 5.5, 6.8, 28), M.glassTeal);
  drum.position.set(westX - pavW / 2 + 7, 3.8, westZ + pavD / 2 + 1.2);
  group.add(drum);
  const drumCap = meshOf(new THREE.CylinderGeometry(6.0, 6.0, 0.55, 28), M.titaniumZinc);
  drumCap.position.set(westX - pavW / 2 + 7, 7.45, westZ + pavD / 2 + 1.2);
  group.add(drumCap);

  // === CENTRAL 10-STORY TEAL GLASS TOWER with refined pilotis ===
  const twX = -7;
  const twZ = 17;
  const twW = 29;
  const twD = 26;
  const twH = 44;
  // Recessed ground lobby behind pilotis colonnade (matching jing_2.jpg!)
  group.add(meshOf(gBox(twW - 4.2, 6.2, twD - 4.2, twX, 0.4, twZ, 0, 6.2, 16), M.glassTeal, true, true));
  const colGeos = [];
  for (let x = twX - twW / 2 + 2.4; x <= twX + twW / 2 - 2.0; x += 4.8) {
    colGeos.push(gBox(0.75, 6.4, 0.75, x, 0.4, twZ + twD / 2 - 0.5));
    colGeos.push(gBox(0.75, 6.4, 0.75, x, 0.4, twZ - twD / 2 + 0.5));
  }
  group.add(meshOf(mergeSafe(colGeos), M.whiteFrame));

  const towerGeo = gBox(twW, twH - 6.0, twD, twX, 6.4, twZ, 0, 3.8, 18.0);
  group.add(meshOf(towerGeo, M.glassTeal, true, true));
  // Rooftop mechanical penthouse & slim lightning rods
  group.add(meshOf(gBox(twW * 0.52, 2.8, twD * 0.44, twX - 2.5, twH + 0.4, twZ - 2.5), M.titaniumZinc));
  group.add(meshOf(gBox(0.14, 4.5, 0.14, twX + 7, twH + 0.4, twZ + 5), M.silverFin, false, false));

  // === SIGNATURE CONTINUOUS DIAGONAL FOLDED TITANIUM-ZINC RIBBON (matches jing_1.jpg & jing_2.jpg!) ===
  // NO giant sawtooth spikes! Smooth diagonal slope wrapping continuously around all 4 corners
  // with subtle 0.55m stair-step architectural pleats on the upper edge.
  const x0 = twX - twW / 2 - 1.35;
  const x1 = twX + twW / 2 + 1.35;
  const z0 = twZ - twD / 2 - 1.35;
  const z1 = twZ + twD / 2 + 1.35;
  // Ordered so corners match continuously:
  // side 0 (North z0): [x0,z0] -> [x1,z0], out = (0,-1)
  // side 1 (East x1):  [x1,z0] -> [x1,z1], out = (1,0)
  // side 2 (South z1): [x1,z1] -> [x0,z1], out = (0,1)
  // side 3 (West x0):  [x0,z1] -> [x0,z0], out = (-1,0)
  const ribbonSides = [
    { a: [x0, z0], b: [x1, z0], n: [0, -1], hB: [25.5, 13.5], hT: [34.5, 22.5], steps: 24, pleat: 0.25 },
    { a: [x1, z0], b: [x1, z1], n: [1, 0],  hB: [13.5, 16.5], hT: [22.5, 25.5], steps: 22, pleat: 0.30 },
    { a: [x1, z1], b: [x0, z1], n: [0, 1],  hB: [16.5, 29.5], hT: [25.5, 38.8], steps: 28, pleat: 0.32 },
    { a: [x0, z1], b: [x0, z0], n: [-1, 0], hB: [29.5, 25.5], hT: [38.8, 34.5], steps: 20, pleat: 0.25 },
  ];
  const bandGeos = [];
  for (const s of ribbonSides) {
    for (let i = 0; i < s.steps; i++) {
      const t0 = i / s.steps;
      const t1 = (i + 1) / s.steps;
      const p0 = [s.a[0] + (s.b[0] - s.a[0]) * t0, s.a[1] + (s.b[1] - s.a[1]) * t0];
      const p1 = [s.a[0] + (s.b[0] - s.a[0]) * t1, s.a[1] + (s.b[1] - s.a[1]) * t1];
      const yb0 = s.hB[0] + (s.hB[1] - s.hB[0]) * t0;
      const yb1 = s.hB[0] + (s.hB[1] - s.hB[0]) * t1;
      // Gentle subtle architectural stair notch on top edge (NOT giant spikes!)
      const pl0 = s.pleat * Math.sin(t0 * Math.PI * 10);
      const pl1 = s.pleat * Math.sin(t1 * Math.PI * 10);
      const yt0 = s.hT[0] + (s.hT[1] - s.hT[0]) * t0 + pl0;
      const yt1 = s.hT[0] + (s.hT[1] - s.hT[0]) * t1 + pl1;
      bandGeos.push(ribbonSegment(p0, p1, yb0, yb1, yt0, yt1, 1.9, s.n));
    }
  }
  group.add(meshOf(mergeSafe(bandGeos), M.titaniumZinc, true, true));

  // === EAST WEDGE FLYTOWER HALL (clean stone wall + smooth diagonal base ramp, NO blocky stairs!) ===
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(0, 0);
  wedgeShape.lineTo(47, 0);
  wedgeShape.lineTo(47, 33.5);
  wedgeShape.lineTo(0, 12.2);
  wedgeShape.closePath();
  const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, { depth: 37, bevelEnabled: false });
  wedgeGeo.translate(14, 0.4, -18.5 + 4);
  applyMeterUVs(wedgeGeo, 4.8, 4.8);
  group.add(meshOf(wedgeGeo, [M.stoneGrey, M.standingSeamGrey], true, true));

  // Sloped glass-block curtain strip along +Z south wall (gradually rises east)
  const gzSide = 4 + 18.5 + 0.14;
  const gbPos = [
    14.5, 1.2, gzSide, 60.5, 1.2, gzSide, 60.5, 17.8, gzSide,
    14.5, 1.2, gzSide, 60.5, 17.8, gzSide, 14.5, 6.2, gzSide,
  ];
  const gbGeo = new THREE.BufferGeometry();
  gbGeo.setAttribute('position', new THREE.Float32BufferAttribute(gbPos, 3));
  gbGeo.computeVertexNormals();
  applyMeterUVs(gbGeo, 3.6, 12);
  group.add(meshOf(gbGeo, M.glassBlock, false, true));

  // Vertical dark bronze/graphite calligraphy near tall eastern edge (jing_2.jpg!)
  const jwSign = signPlane(M.signMats.jingwen, 2.3, 12.8);
  jwSign.position.set(53.2, 23.2, gzSide + 0.12);
  group.add(jwSign);

  // Full-height teal glass curtain gable on +X SE prow end
  const endX = 14 + 47 + 0.14;
  const gShape = new THREE.Shape();
  gShape.moveTo(-18.5, 0.8);
  gShape.lineTo(-18.5, 32.5);
  gShape.lineTo(18.5, 13.0);
  gShape.lineTo(18.5, 0.8);
  gShape.closePath();
  const gGeo = new THREE.ShapeGeometry(gShape);
  gGeo.rotateY(Math.PI / 2);
  applyMeterUVs(gGeo, 4.2, 14);
  gGeo.translate(endX, 0.4, 4);
  group.add(meshOf(gGeo, M.glassTeal, false, true));

  // Crisp overhanging pale-grey roof prow slab
  const roofSlab = new THREE.BoxGeometry(52.8, 0.8, 39.8);
  roofSlab.rotateZ(Math.atan2(34.0 - 12.2, 48.0));
  roofSlab.translate(13 + 47 / 2 + 1.2, (12.2 + 34.0) / 2 + 0.6, 4);
  applyMeterUVs(roofSlab, 4.8, 4.8);
  group.add(meshOf(roofSlab, M.stoneLight, true, true));

  // Clean smooth diagonal granite slope retaining wall replacing jagged Minecraft stairs (jing_2.jpg!)
  const slopeWall = ribbonSegment([13.2, 26.2], [61.0, 26.2], 0.4, 0.4, 10.6, 1.6, 2.2, [0, 1]);
  group.add(meshOf(slopeWall, M.stoneGrey, true, true));
  // Subtle handrail coping on top of diagonal ramp
  const slopeCoping = ribbonSegment([13.0, 26.4], [61.2, 26.4], 10.6, 1.6, 11.2, 2.2, 2.5, [0, 1]);
  group.add(meshOf(slopeCoping, M.stoneLight, true, true));

  // Wide low ceremonial steps edging 520 Plaza south side (NO duplicate hand-built bridges — OSM handles bridges!)
  group.add(meshOf(buildStairsGeo(96, 8, 1.8, 8, 12, -1.4, 65.5, 0), M.stepStone, false, true));

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(-2, twH + 5, 8));
  const camPos = group.localToWorld(new THREE.Vector3(78, 18, 92));
  const target = group.localToWorld(new THREE.Vector3(10, 16, 8));

  return {
    group,
    meta: {
      id: 'jingwen',
      name: '敬文学生活动中心',
      tag: '核心地标 · 大活',
      desc: '由哈佛大学建筑系主任普雷斯顿·科恩（Preston Scott Cohen）参与设计，主楼高 10 层。流畅斜向钛锌金属飘带缠绕玻璃塔楼，与东侧楔形剧场、西侧折纸屋面构成极具张力的现代群像。',
      anchor,
      camPos,
      target,
      labelOffsetY: 6,
      group,
    },
  };
}

// ---------------- 3. Fang Zhaozhou Gym ("Fire Cube", exact 4 OSM footprints + fang_3.jpg) ----------------
export function buildFangGym(M, data, groundSampler) {
  const group = new THREE.Group();
  group.name = '方肇周体育馆';
  const y0 = groundSampler.height(-202, 558) + 0.1;
  group.position.set(0, y0, 0);

  const polys = data.landmarks.fang.polys;
  const polyMain = polys['99814425'];   // SW main red-louver square hall
  const polyAnnex = polys['187971157']; // NE/N lower fair-faced concrete wing
  const polyPodium = polys['187971155']; // SE/E dark charcoal granite podium terrace
  const polyLobby = polys['448965349']; // East corner glass box lobby pavilion

  // Grounding stone plinth under main hall & concrete annex
  for (const p of [polyMain, polyAnnex]) {
    const baseG = extrudeLocalXZ(p, [], -1.5, p === polyMain ? 1.94 : 3.30);
    applyMeterUVs(baseG, 4.8, 4.8);
    group.add(meshOf(baseG, M.graniteDark, true, true));
  }

  // SE/East dark charcoal granite podium (exact way 187971155)
  const podGeo = extrudeLocalXZ(polyPodium, [], -1.5, 7.5);
  applyMeterUVs(podGeo, 4.8, 4.8);
  group.add(meshOf(podGeo, M.graniteDark, true, true));
  const capGeo = extrudeLocalXZ(polyPodium, [], 6.0, 0.28);
  applyMeterUVs(capGeo, 4, 8);
  group.add(meshOf(capGeo, M.stepStone, false, true));

  // Grand exterior staircase descending NNE from podium edge [-156.4,538.2] -> [-145.3,544.4] (fang_3.jpg!)
  // Edge vector: (+11.1, +6.2), length 12.7m, outward normal NNE: (+0.488, -0.873)
  const stTopCx = -150.85;
  const stTopCz = 541.3;
  const stOutX = 0.488;
  const stOutZ = -0.873;
  const stRun = 9.2;
  const stBaseX = stTopCx + stOutX * stRun;
  const stBaseZ = stTopCz + stOutZ * stRun;
  // buildStairsGeo builds steps rising toward -Z local -> align local -Z with (-stOutX, -stOutZ) (climbing into podium)
  const stYaw = Math.atan2(stOutX, stOutZ);
  group.add(meshOf(buildStairsGeo(12.2, stRun, 6.28, 22, stBaseX, 0, stBaseZ, stYaw), M.stepStone, true, true));
  // Sloped dark granite cheek walls flanking the staircase cleanly into the podium
  {
    const cwShape = new THREE.Shape();
    cwShape.moveTo(0, 0);
    cwShape.lineTo(stRun + 0.4, 0);
    cwShape.lineTo(stRun + 0.4, 6.55);
    cwShape.lineTo(0, 0.9);
    cwShape.closePath();
    const cwGeo = new THREE.ExtrudeGeometry(cwShape, { depth: 0.55, bevelEnabled: false });
    cwGeo.rotateY(Math.PI / 2); // shape +X -> local -Z
    cwGeo.rotateY(stYaw);
    for (const off of [-6.35, 5.8]) {
      const cMesh = meshOf(cwGeo.clone(), M.graniteDark, true, true);
      cMesh.position.set(stBaseX + (-stOutZ) * off, -0.1, stBaseZ + stOutX * off);
      group.add(cMesh);
    }
    cwGeo.dispose();
  }

  // Stair handrails + glass balustrades around exposed eastern/SE podium rim
  const railGeos = [];
  const glassRailGeos = [];
  const perpX = -stOutZ;
  const perpZ = stOutX;
  for (const off of [-5.8, -2.0, 2.0, 5.8]) {
    const ax = stBaseX + perpX * off;
    const az = stBaseZ + perpZ * off;
    const bx = stTopCx + perpX * off;
    const bz = stTopCz + perpZ * off;
    railGeos.push(barGeoBetween(ax, 1.0, az, bx, 6.28 + 1.0, bz, 0.055));
    for (let s = 0; s <= 5; s++) {
      const t = s / 5;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const stepY = Math.ceil(t * 22) * (6.28 / 22);
      railGeos.push(barGeoBetween(px, Math.max(0.1, stepY), pz, px, 1.0 + t * 6.28, pz, 0.036));
    }
  }
  const lobbyCx = -142.3;
  const lobbyCz = 553.3;
  for (let i = 0; i < polyPodium.length; i++) {
    const a = polyPodium[i];
    const b = polyPodium[(i + 1) % polyPodium.length];
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[1] + b[1]) * 0.5;
    // Skip edges buried against main hall or concrete annex
    if (mx < -163.0 && mz < 584.0) continue;
    if (Math.hypot(mx - lobbyCx, mz - lobbyCz) < 10.5) continue;
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 1.5) continue;
    const n = Math.max(1, Math.ceil(segLen / 3.4));
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const x0 = a[0] + (b[0] - a[0]) * t0;
      const z0 = a[1] + (b[1] - a[1]) * t0;
      const x1 = a[0] + (b[0] - a[0]) * t1;
      const z1 = a[1] + (b[1] - a[1]) * t1;
      if (Math.hypot((x0 + x1) * 0.5 - stTopCx, (z0 + z1) * 0.5 - stTopCz) < 6.8) continue;
      railGeos.push(barGeoBetween(x0, 6.28 + 1.08, z0, x1, 6.28 + 1.08, z1, 0.048));
      railGeos.push(barGeoBetween(x0, 6.28, z0, x0, 6.28 + 1.08, z0, 0.036));
      const panLen = Math.hypot(x1 - x0, z1 - z0);
      const pg = new THREE.BoxGeometry(0.05, 0.92, Math.max(0.2, panLen - 0.08));
      pg.rotateY(Math.atan2(x1 - x0, z1 - z0));
      pg.translate((x0 + x1) * 0.5, 6.28 + 0.56, (z0 + z1) * 0.5);
      glassRailGeos.push(pg);
    }
  }
  // Subtle dark-slate side doorway accents facing Weihua Stadium plaza
  for (const [dx, dz, yaw] of [[-144.2, 570.8, 1.0647], [-152.8, 586.0, 1.0647]]) {
    group.add(meshOf(gBox(4.8, 3.6, 0.4, dx, 0.0, dz, yaw), M.stoneDark, false, true));
  }
  group.add(meshOf(mergeSafe(railGeos), M.silverFin, false, false));
  group.add(meshOf(mergeSafe(glassRailGeos), M.glassClear, false, false));

  // === MAIN RED-LOUVER HALL (SINGLE square hall on exact way 99814425) ===
  const mainCx = -210.2;
  const mainCz = 564.9;
  const mainYaw = 0.5934;
  const mainBaseY = .44;
  const mainH = 26.8 - mainBaseY;
  const mainBody = extrudeLocalXZ(polyMain, [], mainBaseY, mainH);
  applyMeterUVs(mainBody, mainH, 23.4);
  group.add(meshOf(mainBody, M.redLouver, true, true));

  // The hall deviates from a rectangle. Follow each surveyed edge with
  // full-height blades and horizontal ties instead of laying two unrelated
  // stripe patterns over each other. A single instanced mesh holds the fins.
  const levels = [7.05,13.46,20.12];
  const blades = [], ties = [];
  const mainD = 65.4;
  const pose = new THREE.Object3D();
  for (let i = 0; i < polyMain.length; i++) {
    const [ax,az] = polyMain[i], [bx,bz] = polyMain[(i+1)%polyMain.length];
    const length = Math.hypot(bx-ax,bz-az);
    const dx = (bx-ax)/length, dz = (bz-az)/length;
    const nx = -dz, nz = dx, yaw = Math.atan2(nx,nz);
    const count = Math.max(1,Math.round(length/.52));
    // The adjoining concrete hall buries the lower part of the north face.
    const sill = i === 9 || i === 10 ? 16.39 : i >= 4 && i <= 7 ? 6.38 : mainBaseY+.08;
    const height = mainBaseY + mainH - sill;
    for (let j=0; j<count; j++) {
      const s = (j+.5)*length/count;
      pose.position.set(ax+dx*s+nx*.22, sill+height*.5, az+dz*s+nz*.22);
      pose.rotation.y=yaw;
      pose.scale.set(.118,height,.405);
      pose.updateMatrix();
      blades.push(pose.matrix.clone());
    }
    for (const y of [sill,...levels]) {
      if(y<sill)continue;
      ties.push(gBox(length+.03,.068,.47,(ax+bx)*.5+nx*.237,y,(az+bz)*.5+nz*.237,yaw));
    }
    if (i===6) {
      const sign = signPlane(M.signMats.fang, 11.4, 1.95);
      sign.position.set((ax+bx)*.5+nx*.52,mainBaseY+mainH-2.38,(az+bz)*.5+nz*.52);
      sign.rotation.y=yaw;
      group.add(sign);
    }
  }
  const louvers=new THREE.InstancedMesh(new THREE.BoxGeometry(),M.redFin,blades.length);
  blades.forEach((matrix,i)=>louvers.setMatrixAt(i,matrix));
  louvers.name='火立方 · 朱红竖向铝格栅';
  louvers.castShadow=louvers.receiveShadow=true;
  group.add(louvers,meshOf(mergeSafe(ties),M.redFascia,true,true));

  const eaves = polyMain.map(([x,z])=>[mainCx+(x-mainCx)*1.018,mainCz+(z-mainCz)*1.018]);
  const roofSlab = extrudeLocalXZ(eaves, [], mainBaseY+mainH+.47, .18);
  group.add(meshOf(roofSlab, M.canopyWhite, true, true));
  const fascia = extrudeLocalXZ(eaves, [], mainBaseY+mainH, .47);
  group.add(meshOf(fascia,M.redFascia,true,true));
  const roofSeam = gBox(.95,.26,mainD,0,0,0);
  roofSeam.rotateY(mainYaw);
  roofSeam.translate(mainCx,mainBaseY+mainH+.64,mainCz);
  group.add(meshOf(roofSeam,M.greyMetalPanel,false,true));

  // === FAIR-FACED CONCRETE NORTHERN ANNEX (exact way 187971157 — NO fake 2nd red cube!) ===
  const annexBaseY = 1.8;
  const annexH = 14.0;
  const annexGeo = extrudeLocalXZ(polyAnnex, [], annexBaseY, annexH);
  applyMeterUVs(annexGeo, 8.0, 8.0);
  group.add(meshOf(annexGeo, M.concreteFair, true, true));
  const annexRoof = extrudeLocalXZ(polyAnnex, [], annexBaseY + annexH, 0.55);
  applyMeterUVs(annexRoof, 16.0, 16.0);
  group.add(meshOf(annexRoof, M.concretePlain, true, true));

  // Horizontal blue-grey clerestory ribbon windows along exposed N/NW/NE outer faces of 187971157
  const ribbonGeos = [];
  for (const [ax, az, bx, bz] of [
    [-247.1, 511.3, -181.0, 483.0],
    [-181.0, 483.0, -167.3, 512.8],
    [-167.3, 512.8, -156.4, 538.2],
    [-234.4, 541.3, -247.1, 511.3],
  ]) {
    const segL = Math.hypot(bx - ax, bz - az);
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const nx = (bz - az) / segL;
    const nz = -(bx - ax) / segL;
    const rg = new THREE.BoxGeometry(segL - 2.4, 2.5, 0.35);
    rg.rotateY(Math.atan2(nx, nz));
    rg.translate(mx + nx * 0.16, annexBaseY + 10.5, mz + nz * 0.16);
    ribbonGeos.push(rg);
  }
  group.add(meshOf(mergeSafe(ribbonGeos), M.glassBlue, false, true));

  // === TRANSPARENT GLASS BOX LOBBY PAVILION (exact way 448965349 on eastern podium corner) ===
  // The podium polygon leaves out the pavilion footprint altogether.
  // Continue the load-bearing plinth below the glass down to grade.
  const lobbyBase = extrudeLocalXZ(polyLobby, [], -1.5, 7.5);
  applyMeterUVs(lobbyBase,4.8,4.8);
  const baseMesh=meshOf(lobbyBase,M.graniteDark);
  baseMesh.name='体育馆门厅 · 台基';
  group.add(baseMesh);
  const lobbyDeck=extrudeLocalXZ(polyLobby,[],6,.28);
  applyMeterUVs(lobbyDeck,4,8);
  group.add(meshOf(lobbyDeck,M.stepStone,false,true));
  const gbX = -142.3;
  const gbZ = 553.3;
  const gbYaw = 1.0647;
  group.add(meshOf(gBox(8.5, 6.9, 9.6, gbX, 6.28, gbZ, gbYaw,3.45,6), M.glassBlue, false, true));
  group.add(meshOf(gBox(12.6, 7.5, 14.1, gbX, 6.28, gbZ, gbYaw, 3.8, 10), M.glassClear, false, true));
  group.add(meshOf(gBox(14.0, 0.55, 15.5, gbX, 13.78, gbZ, gbYaw), M.concretePlain, true, true));
  const mullGeos = [];
  for(const h of [6.34,10.01,12.28,13.61]){
    mullGeos.push(gBox(12.76,.097,14.28,gbX,h,gbZ,gbYaw));
  }
  const cg = Math.cos(gbYaw);
  const sg = Math.sin(gbYaw);
  for (let lz = -6.0; lz <= 6.0; lz += 2.0) {
    mullGeos.push(gBox(12.74, 7.5, 0.1, gbX + lz * sg, 6.28, gbZ + lz * cg, gbYaw));
  }
  for (let lx = -5.4; lx <= 5.4; lx += 1.8) {
    mullGeos.push(gBox(0.1, 7.5, 14.24, gbX + lx * cg, 6.28, gbZ - lx * sg, gbYaw));
  }
  group.add(meshOf(mergeSafe(mullGeos), M.silverFin, false, false));

  group.updateMatrixWorld(true);
  const anchor = new THREE.Vector3(-206, y0 + 36, 558);
  const camPos = new THREE.Vector3(-88, y0 + 34, 492);
  const target = new THREE.Vector3(-188, y0 + 13, 554);

  return {
    group,
    meta: {
      id: 'fang',
      name: '方肇周体育馆（火立方）',
      tag: '核心地标 · 火立方',
      desc: '南大学子昵称“火立方”，位于南雍大道西南侧。西南主馆以朱红竖向铝格栅配浅米白平屋面，北侧衔接低层清水混凝土副馆，东侧深灰花岗岩大台基托起通透玻璃盒门厅并经大台阶直通广场。',
      anchor,
      camPos,
      target,
      labelOffsetY: 6,
      group,
    },
  };
}

// ---------------- 4. Zuodijiang Observatory (obs_0.jpeg, obs_1.jpeg) ----------------
export function buildObservatory(M, data, groundSampler) {
  const { x: ox, z: oz } = data.landmarks.observatory;
  const group = new THREE.Group();
  group.name = '左涤江天文台';
  const baseY = groundSampler.height(ox, oz);
  group.position.set(ox, baseY, oz);
  group.rotation.y = -0.55;

  const terrace = meshOf(new THREE.CylinderGeometry(28, 30, 3.6, 48), M.stoneGrey);
  terrace.position.set(0, -1.5, 0);
  group.add(terrace);

  const makeSectorGeo = (rIn, rOut, a0, a1, yB, h) => {
    const shape = new THREE.Shape();
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (a1 - a0) * (i / steps);
      const px = rOut * Math.cos(a);
      const py = rOut * Math.sin(a);
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const a = a0 + (a1 - a0) * (i / steps);
      shape.lineTo(rIn * Math.cos(a), rIn * Math.sin(a));
    }
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, yB, 0);
    applyMeterUVs(g, 4.0, 6.0);
    return g;
  };

  const aStart = Math.PI * 0.12;
  const aEnd = Math.PI * 1.12;
  // Three cascading cream-stone crescent floors & recessed curved glass galleries
  group.add(meshOf(makeSectorGeo(5, 20.5, aStart, aEnd, 0.3, 3.5), M.stoneLight));
  group.add(meshOf(makeSectorGeo(4, 21.8, aStart - 0.02, aEnd + 0.02, 3.8, 0.45), M.whiteFrame));
  group.add(meshOf(makeSectorGeo(5.5, 19.8, aStart + 0.04, aEnd - 0.04, 4.25, 3.4), M.glassTeal, true, true));
  group.add(meshOf(makeSectorGeo(4, 22.8, aStart - 0.03, aEnd + 0.03, 7.65, 0.5), M.whiteFrame));
  group.add(meshOf(makeSectorGeo(6, 19.6, aStart + 0.06, aEnd - 0.06, 8.15, 3.5), M.glassTeal, true, true));
  group.add(meshOf(makeSectorGeo(5.2, 22.6, aStart - 0.03, aEnd + 0.03, 11.65, 0.75), M.stoneLight));
  group.add(meshOf(makeSectorGeo(5.0, 23.0, aStart - 0.04, aEnd + 0.04, 12.4, 0.38), M.whiteFrame));

  // Perimeter colonnade columns + triple-tier metal pipe balcony railings
  const colGeos = [];
  const railGeos = [];
  const nCol = 22;
  for (let i = 0; i <= nCol; i++) {
    const a = aStart + (aEnd - aStart) * (i / nCol);
    const cx = 20.6 * Math.cos(a);
    const cz = -20.6 * Math.sin(a);
    colGeos.push(gBox(0.55, 12.0, 0.55, cx, 0.3, cz, -a));
    if (i < nCol) {
      const aNext = aStart + (aEnd - aStart) * ((i + 1) / nCol);
      for (const [rad, ry] of [[21.4, 5.15], [22.4, 9.05], [22.6, 13.7]]) {
        railGeos.push(barGeoBetween(rad * Math.cos(a), ry, -rad * Math.sin(a), rad * Math.cos(aNext), ry, -rad * Math.sin(aNext), 0.065));
      }
    }
  }
  group.add(meshOf(mergeSafe(colGeos), M.stoneLight));
  group.add(meshOf(mergeSafe(railGeos), M.silverFin, false, false));

  // Main geodesic silver dome
  const geodMat = new THREE.MeshStandardMaterial({ color: '#d4dade', roughness: 0.34, metalness: 0.65, flatShading: true });
  {
    const dx = -9;
    const dz = -5;
    const drumH = 4.9;
    const drumR = 5.6;
    const r = 6.6;
    const drum = meshOf(new THREE.CylinderGeometry(drumR, drumR * 1.02, drumH, 32), M.stoneLight);
    drum.position.set(dx, 12.78 + drumH / 2, dz);
    group.add(drum);
    const winRing = meshOf(new THREE.CylinderGeometry(drumR + 0.06, drumR + 0.06, 1.2, 32), M.glassBlue, false, false);
    winRing.position.set(dx, 12.78 + drumH * 0.55, dz);
    group.add(winRing);
    const ico = meshOf(new THREE.IcosahedronGeometry(r, 2), geodMat, true, true);
    ico.scale.set(1, 0.96, 1);
    ico.position.set(dx, 12.78 + drumH + r * 0.35, dz);
    group.add(ico);
    const igslit = meshOf(new THREE.SphereGeometry(r + 0.07, 24, 14, -Math.PI / 2 - 0.055, 0.11, 0.15, Math.PI * 0.55), M.stoneDark, false, false);
    igslit.position.set(dx, 12.78 + drumH + r * 0.35, dz);
    group.add(igslit);
  }

  // Secondary white smooth dome
  {
    const dx = 8;
    const dz = -8;
    const drumH = 4.6;
    const drumR = 4.3;
    const r = 5.0;
    const drum = meshOf(new THREE.CylinderGeometry(drumR, drumR * 1.03, drumH, 32), M.stoneLight);
    drum.position.set(dx, 12.78 + drumH / 2, dz);
    group.add(drum);
    const winRing = meshOf(new THREE.CylinderGeometry(drumR + 0.06, drumR + 0.06, 1.1, 32), M.glassBlue, false, false);
    winRing.position.set(dx, 12.78 + drumH * 0.55, dz);
    group.add(winRing);
    const lip = meshOf(new THREE.CylinderGeometry(drumR + 0.85, drumR + 0.85, 0.35, 32), M.whiteFrame);
    lip.position.set(dx, 12.78 + drumH - 0.1, dz);
    group.add(lip);
    const sph = meshOf(new THREE.SphereGeometry(r, 36, 24), new THREE.MeshStandardMaterial({ color: '#f0f1ee', roughness: 0.4, metalness: 0.1 }), true, true);
    sph.position.set(dx, 12.78 + drumH + r * 0.5, dz);
    group.add(sph);
    const slit = meshOf(new THREE.SphereGeometry(r + 0.06, 24, 14, -Math.PI / 2 - 0.055, 0.11, 0.18, Math.PI * 0.52), M.stoneDark, false, false);
    slit.position.set(dx, 12.78 + drumH + r * 0.5, dz);
    group.add(slit);
  }

  // Adjacent cylindrical building with third ribbed silver dome
  const bx = 27;
  const bz = -14;
  const bldg = meshOf(new THREE.CylinderGeometry(10, 10.4, 11.2, 40), M.stoneLight);
  bldg.position.set(bx, 5.6, bz);
  group.add(bldg);
  const winBand3 = meshOf(new THREE.CylinderGeometry(10.15, 10.15, 2.4, 40), M.glassBlue, false, true);
  winBand3.position.set(bx, 8.2, bz);
  group.add(winBand3);
  const ribMat = new THREE.MeshStandardMaterial({ map: M.textures.ribbedDome, roughness: 0.36, metalness: 0.58 });
  const d3 = meshOf(new THREE.SphereGeometry(8.9, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.55), ribMat);
  d3.position.set(bx, 11.2, bz);
  group.add(d3);

  // Glass skybridge
  const bx0 = 16;
  const bz0 = -4;
  const bx1 = 24;
  const bz1 = -11;
  const bLen = Math.hypot(bx1 - bx0, bz1 - bz0) + 3;
  const bYaw = Math.atan2(bx1 - bx0, bz1 - bz0);
  group.add(meshOf(gBox(4.2, 3.4, bLen, (bx0 + bx1) / 2, 8.0, (bz0 + bz1) / 2, bYaw, 3.4, 10), M.glassTeal, false, true));

  const railRing = new THREE.Mesh(new THREE.TorusGeometry(27.4, 0.12, 8, 64), M.silverFin);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.y = 1.4;
  group.add(railRing);

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(4, 33, -6));
  const camPos = group.localToWorld(new THREE.Vector3(-34, 42, 88));
  const target = group.localToWorld(new THREE.Vector3(6, 14, -6));

  return {
    group,
    meta: {
      id: 'observatory',
      name: '左涤江天文台',
      tag: '山地地标 · 南雍山',
      desc: '坐落在南雍山山腰平台上的天文观测与科普地标，三层新月形挑台建筑上架设网格球壳与白顶两座主圆顶，玻璃连廊衔接东侧大型肋条银顶。',
      anchor,
      camPos,
      target,
      labelOffsetY: 4,
      group,
    },
  };
}

// ---------------- 5. Shen Xiaoping History Museum ----------------
export function buildHistoryMuseum(M, data, groundSampler) {
  const info = data.landmarks.historyMuseum;
  const group = new THREE.Group();
  group.name = '校史馆（沈小平楼）';
  group.position.set(info.x, groundSampler.height(info.x, info.z) + 0.1, info.z);
  group.rotation.y = -0.32;

  const redPanelMat = new THREE.MeshStandardMaterial({ color: '#8a2b2a', roughness: 0.62, metalness: 0.18 });
  const blocks = [
    { x: -22, z: -6, w: 24, d: 22, h: 13.5, r: 0.65 },
    { x: 4, z: 4, w: 28, d: 24, h: 15.5, r: 0.65 },
    { x: 25, z: -8, w: 20, d: 20, h: 11.5, r: -0.2 },
  ];
  for (const b of blocks) {
    group.add(meshOf(gBox(b.w, b.h, b.d, b.x, 0, b.z, b.r, 4.8, 4.8), M.stoneGrey));
    group.add(meshOf(gBox(b.w + 0.28, 3.2, b.d + 0.28, b.x, b.h - 3.2, b.z, b.r), redPanelMat));
    group.add(meshOf(gBox(b.w + 0.4, 2.2, 6.5, b.x, 1.2, b.z, b.r), M.glassBlue, false, true));
    const rg = gBox(b.w + 1.2, 1.4, b.d + 1.2, 0, 0, 0);
    rg.rotateZ(0.11);
    rg.rotateY(b.r);
    rg.translate(b.x, b.h + 0.4, b.z);
    group.add(meshOf(rg, redPanelMat));
  }
  group.updateMatrixWorld(true);
  return {
    group,
    meta: {
      id: 'history',
      name: '校史馆（沈小平楼）',
      tag: '文化场馆',
      desc: '位于敬文学生活动中心西北侧，以几何折块体量与暗红金属饰面构成，承载南京大学百年校史展陈。',
      anchor: new THREE.Vector3(info.x, group.position.y + 18, info.z),
      camPos: new THREE.Vector3(info.x - 75, group.position.y + 42, info.z + 82),
      target: new THREE.Vector3(info.x, group.position.y + 8, info.z),
      group,
    },
  };
}

// ---------------- 6. Xingyun Building (Art Museum / Conference Center, xingyun_0.jpeg!) ----------------
export function buildXingyun(M, data, groundSampler) {
  const group = new THREE.Group();
  group.name = '星云楼';
  const cx = 430;
  const cz = 391;
  const y0 = groundSampler.height(cx, cz) + 0.15;
  group.position.set(cx, y0, cz);
  group.rotation.y = 0.22;

  const reliefMat = new THREE.MeshStandardMaterial({ map: makeReliefWallTexture(), roughness: 0.7 });

  // Heavy overhanging LIGHT-GREY DRY-HUNG GRANITE "门" PORTAL FRAME (exact match to xingyun_0.jpeg!)
  group.add(meshOf(gBox(5.2, 27.5, 42, -50, 0, 0, 0, 4.8, 4.8), M.stoneLight)); // West cheek pier
  group.add(meshOf(gBox(5.2, 27.5, 42, 14, 0, 0, 0, 4.8, 4.8), M.stoneLight));  // East cheek pier
  group.add(meshOf(gBox(69.2, 5.2, 42, -18, 22.8, 0, 0, 4.8, 4.8), M.stoneLight)); // Top lintel beam

  // Warm cedar/terracotta slatted wood SOFFIT lining inside portal ceiling & cheek walls (xingyun_0.jpeg!)
  group.add(meshOf(gBox(58.8, 0.7, 40.5, -18, 22.15, 0.2, 0, 4.0, 4.0), M.woodSoffit, false, true));
  group.add(meshOf(gBox(0.65, 22.4, 40.5, -47.2, 0.2, 0.2, 0, 4.0, 4.0), M.woodSoffit, false, true));
  group.add(meshOf(gBox(0.65, 22.4, 40.5, 11.2, 0.2, 0.2, 0, 4.0, 4.0), M.woodSoffit, false, true));

  // Recessed main red-brick square-relief curtain facade inside portal
  group.add(meshOf(gBox(58.2, 22.2, 32, -18, 0, -4.5, 0, 4.8, 12), M.glassBlue));
  group.add(meshOf(gBox(57.8, 21.8, 1.2, -18, 0.2, 11.8), reliefMat));

  // East dark slate-grey granite gallery block with vertical white "星云楼" sign (xingyun_0.jpeg right!)
  group.add(meshOf(gBox(52, 24.5, 36, 40, 0, -4, 0, 4.8, 4.8), M.stoneGrey));
  // Subtle recessed side windows on east block
  for (let wx = 22; wx <= 54; wx += 8.2) {
    group.add(meshOf(gBox(4.8, 4.2, 0.5, wx, 15.0, 14.1), M.glassBlue, false, true));
    group.add(meshOf(gBox(4.8, 4.2, 0.5, wx, 8.6, 14.1), M.glassBlue, false, true));
  }
  const xySign = signPlane(M.signMats.xingyun, 2.2, 7.0);
  xySign.position.set(14.0, 18.8, 21.18);
  group.add(xySign);

  // Lower recessed conference entrance wing with warm wood interior doorway & clean plaza paving
  group.add(meshOf(gBox(46, 11.2, 24, 30, 0, 22, 0, 4.8, 4.8), M.stoneGrey));
  group.add(meshOf(gBox(26, 6.4, 1.0, 22, 0.1, 33.8), M.woodSoffit, false, true));
  group.add(meshOf(gBox(14, 4.2, 0.6, 22, 0.1, 34.4), M.glassClear, false, true));
  group.add(meshOf(gBox(45.5, 1.05, 0.14, 30, 11.2, 33.8), M.glassClear, false, false));

  // Stone front plaza inside/before portal frame (matching xingyun_0.jpeg!)
  group.add(meshOf(gBox(76, 0.16, 28, -18, 0.01, 29, 0, 4, 8), M.paving, false, true));
  // Pulled-back terracotta red entrance plaza apron (clears asphalt road completely!)
  group.add(meshOf(gBox(54, 0.22, 16.5, 14, 0.03, 37.5, 0, 4, 8), M.pavingPlazaRed, false, true));

  // Broad west granite amphitheater stairs leading up from lake side (rises east +X into west pier)
  group.add(meshOf(buildStairsGeo(38, 24, 4.2, 14, -76.5, 0, 14, -Math.PI / 2), M.stepStone, true, true));

  group.updateMatrixWorld(true);
  return {
    group,
    meta: {
      id: 'xingyun',
      name: '星云楼（美术馆 / 国际会议中心）',
      tag: '文化地标',
      desc: '位于藜照湖东岸，集合南京大学美术馆、博物馆与国际会议中心。厚重浅灰花岗岩门框内衬温暖木色格栅吊顶与红格浮雕幕墙，衔接标志性红橙色入口广场。',
      anchor: new THREE.Vector3(cx, y0 + 32, cz),
      camPos: new THREE.Vector3(cx - 58, y0 + 18, cz + 94),
      target: new THREE.Vector3(cx - 4, y0 + 11, cz + 12),
      group,
    },
  };
}

function makeReliefWallTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#9e432e';
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 16; y < 512; y += 48) {
    for (let x = 16; x < 512; x += 48) {
      ctx.fillStyle = '#d8cab8';
      ctx.fillRect(x, y, 22, 22);
      ctx.fillStyle = '#803121';
      ctx.fillRect(x + 2, y + 22, 20, 3);
      ctx.fillStyle = 'rgba(255,248,236,0.22)';
      ctx.fillRect(x, y, 22, 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2.4, 1.05);
  return t;
}

// ---------------- 7. South Gate (Open 4-Monolith "南""京""大""学" Gate) & West Gate (1933 NCU 3-Arch) ----------------
// The temporary 120th anniversary beds from the gate reference. Shape
// openings are real holes, so grass stays visible through the zeroes.
function southGateDates(M) {
  const shapes = {};
  const rounded = (path, x, y, w, h, r) => {
    path.moveTo(x+r,y);path.lineTo(x+w-r,y);path.quadraticCurveTo(x+w,y,x+w,y+r);
    path.lineTo(x+w,y+h-r);path.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    path.lineTo(x+r,y+h);path.quadraticCurveTo(x,y+h,x,y+h-r);
    path.lineTo(x,y+r);path.quadraticCurveTo(x,y,x+r,y);path.closePath();
    return path;
  };
  const zero = shapes[0] = rounded(new THREE.Shape(),0,0,2.19,5.5,.84);
  zero.holes.push(rounded(new THREE.Path(),.68,.64,.83,4.22,.36));
  const one = shapes[1] = new THREE.Shape();
  one.moveTo(.3,4.23);one.lineTo(1.19,5.5);one.lineTo(1.83,5.5);
  one.lineTo(1.83,0);one.lineTo(1.04,0);one.lineTo(1.04,4.19);one.lineTo(.3,3.46);one.closePath();
  const two = shapes[2] = new THREE.Shape();
  two.moveTo(0,3.84);two.lineTo(0,4.57);two.quadraticCurveTo(0,5.5,.86,5.5);
  two.lineTo(1.33,5.5);two.quadraticCurveTo(2.19,5.5,2.19,4.57);
  two.lineTo(2.19,3.69);two.quadraticCurveTo(2.19,3.14,1.82,2.65);
  two.lineTo(.73,.98);two.lineTo(.73,.7);two.lineTo(2.19,.7);two.lineTo(2.19,0);
  two.lineTo(0,0);two.lineTo(0,1);two.quadraticCurveTo(0,1.25,.29,1.72);
  two.lineTo(1.34,3.37);two.quadraticCurveTo(1.46,3.52,1.46,3.91);two.lineTo(1.46,4.42);
  two.quadraticCurveTo(1.46,4.84,1.1,4.84);two.quadraticCurveTo(.73,4.84,.73,4.42);
  two.lineTo(.73,3.84);two.closePath();
  const nine = shapes[9] = new THREE.Shape();
  nine.moveTo(0,.95);nine.quadraticCurveTo(.02,0,.89,0);nine.lineTo(1.35,0);
  nine.quadraticCurveTo(2.19,0,2.19,.99);nine.lineTo(2.19,4.5);nine.quadraticCurveTo(2.19,5.5,1.32,5.5);
  nine.lineTo(.89,5.5);nine.quadraticCurveTo(0,5.5,0,4.53);nine.lineTo(0,3.12);
  nine.quadraticCurveTo(0,2.22,.93,2.22);nine.lineTo(1.47,2.22);nine.lineTo(1.47,1.08);
  nine.quadraticCurveTo(1.47,.64,1.1,.64);nine.quadraticCurveTo(.73,.64,.73,1.1);
  nine.lineTo(.73,1.45);nine.lineTo(0,1.45);nine.closePath();
  nine.holes.push(rounded(new THREE.Path(),.69,2.94,.78,1.91,.37));
  const beds = [];
  for (const [year, x] of [['1902',-13.45],['2022',3.39]]) {
    for (const [i, digit] of [...year].entries()) {
      const g = new THREE.ExtrudeGeometry(shapes[digit],{depth:.2,bevelEnabled:false,curveSegments:4});
      g.rotateX(-Math.PI/2).translate(x+i*2.62,.394,50.12);
      applyMeterUVs(g,4,4,4);
      beds.push(g);
    }
  }
  const dates = meshOf(mergeSafe(beds),M.flowerMagenta);
  dates.name = '南门校庆花坛 · 1902—2022';
  return dates;
}

export function buildGates(M, data, groundSampler) {
  const results = [];

  // South Gate (Xianlin Ave 163 main entrance): exact satellite sequence from Xianlin Ave NNW to Sanjiang Rd & Inner Welcome Plaza
  // Local +X -> ENE parallel to Xianlin Ave/Sanjiang Rd, +Z -> SSE toward Xianlin Ave, -Z -> NNW toward Eryuan & Duxia Library
  const sgX = 240.0;
  const sgZ = 846.5;
  const sgRoot = new THREE.Group();
  sgRoot.name = '南大门';
  const sgY = groundSampler.height(sgX, sgZ) + 0.12;

  const sgGroup = new THREE.Group();
  sgGroup.position.set(sgX, sgY, sgZ);
  sgGroup.rotation.y = 0.160;
  sgRoot.add(sgGroup);

  const roundedRectShape = (w, d, r) => {
    const sh = new THREE.Shape();
    const hw = w * 0.5;
    const hd = d * 0.5;
    sh.moveTo(-hw + r, -hd);
    sh.lineTo(hw - r, -hd);
    sh.quadraticCurveTo(hw, -hd, hw, -hd + r);
    sh.lineTo(hw, hd - r);
    sh.quadraticCurveTo(hw, hd, hw - r, hd);
    sh.lineTo(-hw + r, hd);
    sh.quadraticCurveTo(-hw, hd, -hw, hd - r);
    sh.lineTo(-hw, -hd + r);
    sh.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    return sh;
  };
  const makeRoundedSlab = (w, d, r, depth, y, cz, mat) => {
    const g = new THREE.ExtrudeGeometry(roundedRectShape(w, d, r), { depth, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, cz);
    sgGroup.add(meshOf(g, mat, false, true));
  };

  // === ZONE A: South-Most Rounded Floral Crest Lawn Island (matches OSM G[0], z=884..902) ===
  makeRoundedSlab(33.4, 15.8, 5.6, 0.32, 0.0, 47.0, M.stoneLight);
  makeRoundedSlab(32.2, 14.6, 5.0, 0.36, 0.04, 47.0, M.stadiumTurf);
  sgGroup.add(southGateDates(M));
  const crestPlane = meshOf(new THREE.PlaneGeometry(5.95, 8.1), M.southGateCrest, true, true);
  crestPlane.name = '校徽花坛 · HELLO,NJU';
  crestPlane.rotation.x = -Math.PI / 2;
  crestPlane.position.set(0, 0.585, 46.32);
  sgGroup.add(crestPlane);
  const shield = new THREE.Shape();
  shield.moveTo(-2.76,2.53);shield.lineTo(2.76,2.53);shield.lineTo(2.76,-.56);
  shield.quadraticCurveTo(2.71,-2.79,0,-3.65);shield.quadraticCurveTo(-2.71,-2.79,-2.76,-.56);shield.closePath();
  const raised = new THREE.ExtrudeGeometry(shield,{depth:.185,bevelEnabled:false}).rotateX(-Math.PI/2);
  raised.translate(0,.395,46.32);
  sgGroup.add(meshOf(raised,M.marbleWhite));
  sgGroup.add(meshOf(gBox(5.5,.186,.99,0,.395,42.93),M.hedge));

  // === ZONE B: Wide Open Light-Grey Stone Forecourt Plaza (lz = +10.2 .. +39.0) ===
  sgGroup.add(meshOf(gBox(33.6, 0.24, 28.8, 0, 0.04, 24.6, 0, 4, 8), M.paving, false, true));
  // Subtle dark-granite border bands framing the forecourt
  sgGroup.add(meshOf(gBox(33.6, 0.25, 1.0, 0, 0.04, 10.7), M.stoneGrey, false, true));
  sgGroup.add(meshOf(gBox(33.6, 0.25, 1.0, 0, 0.04, 38.5), M.stoneGrey, false, true));
  sgGroup.add(meshOf(gBox(1.0, 0.25, 28.8, -16.3, 0.04, 24.6), M.stoneGrey, false, true));
  sgGroup.add(meshOf(gBox(1.0, 0.25, 28.8, 16.3, 0.04, 24.6), M.stoneGrey, false, true));

  // Symmetrical rows of 10 low granite bollards lining both inner road edges of forecourt
  const sgBollards = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const bz = 12.5 + i * 2.65;
      sgBollards.push(new THREE.CylinderGeometry(0.16, 0.22, 0.78, 8).translate(side * 15.6, 0.66, bz));
    }
  }
  sgGroup.add(meshOf(mergeSafe(sgBollards), M.stoneLight, true, true));

  // 8 Tall Reddish-Brown Cylindrical Ceremonial Totem Pillars (4 on each outer driveway edge!)
  const totemPlinths = [];
  const totemShafts = [];
  const totemCaps = [];
  for (const side of [-1, 1]) {
    for (const tz of [15.0, 22.5, 30.0, 37.5]) {
      const tx = side * 31.8;
      totemPlinths.push(gBox(1.75, 0.85, 1.75, tx, 0.0, tz));
      totemShafts.push(new THREE.CylinderGeometry(0.64, 0.68, 4.5, 16).translate(tx, 0.85 + 2.25, tz));
      totemCaps.push(new THREE.CylinderGeometry(0.76, 0.68, 0.26, 16).translate(tx, 0.85 + 4.5 + 0.13, tz));
    }
  }
  sgGroup.add(meshOf(mergeSafe(totemPlinths), M.stoneGrey, true, true));
  sgGroup.add(meshOf(mergeSafe(totemShafts), M.totemRedBrown, true, true));
  sgGroup.add(meshOf(mergeSafe(totemCaps), M.bronze, true, false));

  // === ZONE C: 4-Monolith "南""京""大""学" Threshold (lz = +1.0 .. +10.2, aligned flush with gatehouse wings) ===
  makeRoundedSlab(32.4, 7.6, 1.2, 0.34, 0.0, 6.4, M.stoneLight);
  makeRoundedSlab(31.6, 6.8, 0.9, 0.38, 0.02, 6.4, M.stadiumTurf);

  const makeWavyRibbon = (xHalf, zBack, zFront, amp, freq, phase, height, yBase, mat) => {
    const sh = new THREE.Shape();
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = -xHalf + t * xHalf * 2;
      const z = zBack + amp * Math.sin(t * Math.PI * 2 * freq + phase);
      if (i === 0) sh.moveTo(x, -z);
      else sh.lineTo(x, -z);
    }
    for (let i = N; i >= 0; i--) {
      const t = i / N;
      const x = -xHalf + t * xHalf * 2;
      const z = zFront + amp * Math.sin(t * Math.PI * 2 * freq + phase + 0.45);
      sh.lineTo(x, -z);
    }
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, yBase, 0);
    applyMeterUVs(g, 0.75, 0.75);
    sgGroup.add(meshOf(g, mat, false, true));
  };
  makeWavyRibbon(15.4, 3.6, 6.6, 0.55, 2.0, 0.2, 0.5, 0.36, M.flowerCrimson);
  makeWavyRibbon(15.2, 6.3, 8.3, 0.48, 2.0, 0.35, 0.36, 0.36, M.flowerGold);

  // Continuous low light-grey granite backing wall linking the 4 monoliths
  sgGroup.add(meshOf(gBox(31.6, 2.0, 0.92, 0, 0.2, 2.05, 0, 4.8, 4.8), M.stoneLight, true, true));
  sgGroup.add(meshOf(gBox(31.85, 0.16, 1.08, 0, 2.2, 2.05), M.stoneGrey, true, true));

  // Four iconic slanted light-grey granite monoliths inscribed with gilded "南" "京" "大" "学"
  const blockW = 4.65;
  const blockH = 3.25;
  const zBack = 1.55;
  const zFrontBot = 4.25;
  const zFrontTop = 3.25;
  const alpha = Math.atan2(zFrontBot - zFrontTop, blockH);
  const faceLen = Math.hypot(blockH, zFrontBot - zFrontTop);
  const blockShape = new THREE.Shape();
  blockShape.moveTo(-zBack, 0);
  blockShape.lineTo(-zFrontBot, 0);
  blockShape.lineTo(-zFrontTop, blockH);
  blockShape.lineTo(-zBack, blockH);
  blockShape.closePath();
  const blockGeo = new THREE.ExtrudeGeometry(blockShape, { depth: blockW, bevelEnabled: false });
  blockGeo.rotateY(Math.PI / 2);
  blockGeo.translate(-blockW * 0.5, 0, 0);
  applyMeterUVs(blockGeo, 4.0, 4.0);

  const charMats = [M.signMats.sgChar0, M.signMats.sgChar1, M.signMats.sgChar2, M.signMats.sgChar3];
  const blockXs = [-11.4, -3.8, 3.8, 11.4];
  const uplightGeos = [];
  for (let i = 0; i < 4; i++) {
    const bx = blockXs[i];
    const bMesh = meshOf(blockGeo.clone(), M.stoneLight, true, true);
    bMesh.position.set(bx, 0.28, 0);
    sgGroup.add(bMesh);

    const facePlane = meshOf(new THREE.PlaneGeometry(blockW - 0.08, faceLen - 0.08), charMats[i], false, true);
    facePlane.rotation.x = -alpha;
    const ny = Math.sin(alpha);
    const nz = Math.cos(alpha);
    facePlane.position.set(bx, 0.28 + blockH * 0.5 + ny * 0.035, (zFrontBot + zFrontTop) * 0.5 + nz * 0.035);
    sgGroup.add(facePlane);

    uplightGeos.push(gBox(0.55, 0.14, 0.28, bx, 0.44, 5.05));
  }
  blockGeo.dispose();
  sgGroup.add(meshOf(mergeSafe(uplightGeos), M.stoneDark, false, false));

  // === ZONE D: Crisp Rectangular North Lawn Island up to Sanjiang Rd (lz = -21.5 .. +1.5) ===
  sgGroup.add(meshOf(gBox(32.6, 0.16, 23.0, 0, 0.0, -10.0, 0, 4, 8), M.paving, false, true));
  makeRoundedSlab(27.8, 19.6, 2.0, 0.28, 0.02, -10.2, M.stoneLight);
  makeRoundedSlab(26.8, 18.6, 1.6, 0.34, 0.04, -10.2, M.stadiumTurf);
  sgGroup.add(meshOf(gBox(24.0, 0.55, 0.9, 0, 0.36, -18.8), M.hedge, true, true));
  sgGroup.add(meshOf(gBox(24.0, 0.55, 0.9, 0, 0.36, -1.6), M.hedge, true, true));

  // === ZONE E: Wide Inner Welcome Stone Plaza North of Sanjiang Rd (lz = -51.0 .. -29.2, matches satellite!) ===
  sgGroup.add(meshOf(gBox(34.6, 0.22, 21.8, 0, 0.05, -40.1, 0, 4, 8), M.paving, false, true));
  sgGroup.add(meshOf(gBox(6.8, 0.24, 21.8, 0, 0.05, -40.1), M.stoneGrey, false, true));
  sgGroup.add(meshOf(gBox(34.8, 0.26, 0.65, 0, 0.05, -29.5), M.stoneLight, false, true));
  sgGroup.add(meshOf(gBox(34.8, 0.26, 0.65, 0, 0.05, -50.7), M.stoneLight, false, true));
  for (const side of [-1, 1]) {
    for (const bz of [-35.0, -45.2]) {
      sgGroup.add(meshOf(gBox(2.8, 0.5, 0.72, side * 14.5, 0.27, bz), M.stoneLight, true, true));
    }
  }

  // Flanking modern vehicle barrier posts & compact glass guard booths alongside Jinda Rd / Zhongda Rd
  for (const side of [-1, 1]) {
    const gx = side * 14.6;
    sgGroup.add(meshOf(gBox(2.2, 2.55, 2.2, gx, 0.28, 2.0), M.stoneGrey, true, true));
    sgGroup.add(meshOf(gBox(2.3, 1.35, 2.3, gx, 1.12, 2.0), M.glassBlue, false, true));
    sgGroup.add(meshOf(gBox(2.7, 0.24, 2.7, gx, 2.8, 2.0), M.stoneDark, true, true));
    sgGroup.add(meshOf(gBox(0.28, 1.05, 0.28, side * 16.4, 0.2, 2.0), M.stoneDark, true, false));
    sgGroup.add(meshOf(gBox(4.8, 0.1, 0.08, side * 19.0, 0.98, 2.0), M.whiteFrame, false, false));
  }

  // Flanking 1-story modern grey-stone gatehouse wings (exact OSM w194504452 west & w194504460 east)
  const wings = data.landmarks.southGateWings;
  if (wings) {
    const wingsGroup = new THREE.Group();
    for (const poly of [wings.west, wings.east]) {
      if (!poly || poly.length < 3) continue;
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
      const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      const wy = groundSampler.height(cx, cz);
      const baseG = extrudeLocalXZ(poly, [], wy - 1.0, 1.6);
      applyMeterUVs(baseG, 4.8, 4.8);
      wingsGroup.add(meshOf(baseG, M.graniteDark, true, true));
      const bodyG = extrudeLocalXZ(poly, [], wy + 0.6, 3.4);
      applyMeterUVs(bodyG, 4.8, 4.8);
      wingsGroup.add(meshOf(bodyG, M.stoneLight, true, true));
      const roofG = extrudeLocalXZ(poly, [], wy + 4.0, 0.42);
      applyMeterUVs(roofG, 6.0, 6.0);
      wingsGroup.add(meshOf(roofG, M.stoneGrey, true, true));
      const p0 = poly[0];
      const p1 = poly[1];
      const p2 = poly[2];
      const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const a = d01 > d12 ? p0 : p1;
      const b = d01 > d12 ? p1 : p2;
      const len = Math.max(d01, d12);
      const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      wingsGroup.add(meshOf(gBox(6.25, 1.85, len - 4.0, cx, wy + 1.45, cz, yaw), M.glassBlue, false, true));
    }
    sgRoot.add(wingsGroup);
  }

  sgRoot.updateMatrixWorld(true);
  results.push({
    group: sgRoot,
    meta: {
      id: 'southgate',
      name: '南大门',
      tag: '主校门 · 仙林大道',
      desc: '仙林校区正南主入口（仙林大道 163 号）：临路设圆角校徽花卉绿岛，往北经两侧各立 4 根红褐色纪念柱的开阔浅灰石材迎宾广场，衔接四块斜面鎏金“南、京、大、学”巨石、北草坪、三江路内迎宾广场与茂密林荫中轴，直望二源广场南京大学鼎与杜厦图书馆。',
      anchor: new THREE.Vector3(sgX, sgY + 12, sgZ),
      camPos: sgGroup.localToWorld(new THREE.Vector3(0, 6.2, 37)),
      target: sgGroup.localToWorld(new THREE.Vector3(0, 3.6, -24)),
      group: sgRoot,
    },
  });

  // West Gate (Zhongda Gate): 1:1 Classical 1933 National Central University 3-Arch Triumphal Gate
  const wgX = -635;
  const wgZ = 27;
  const wgGroup = new THREE.Group();
  wgGroup.name = '西校门（中大门）';
  const wgY = groundSampler.height(wgX, wgZ) + 0.15;
  wgGroup.position.set(wgX, wgY, wgZ);
  // Local +Z faces outward WEST toward Jiuxianghe East Rd; local -Z faces inward EAST into Wenqu Rd
  wgGroup.rotation.y = -Math.PI / 2 - 0.12;

  // Flared stone-paved entry throat
  wgGroup.add(meshOf(gBox(34, 0.18, 26, 0, -0.06, 0, 0, 4, 8), M.paving, false, true));

  // Extruded 3-arch classical limestone gate facade (width 28m, depth 4.2m, arch soffits carved through!)
  {
    const gateShape = new THREE.Shape();
    gateShape.moveTo(-14.0, 0);
    gateShape.lineTo(-10.7, 0);
    // Left pedestrian arch (centered at x = -8.5, width 4.4m, spring y=3.6, crown y=5.8)
    gateShape.lineTo(-10.7, 3.6);
    gateShape.absarc(-8.5, 3.6, 2.2, Math.PI, 0, true);
    gateShape.lineTo(-6.3, 0);
    gateShape.lineTo(-3.7, 0);
    // Central grand carriage arch (centered at x = 0, width 7.4m, spring y=4.6, crown y=8.3)
    gateShape.lineTo(-3.7, 4.6);
    gateShape.absarc(0, 4.6, 3.7, Math.PI, 0, true);
    gateShape.lineTo(3.7, 0);
    gateShape.lineTo(6.3, 0);
    // Right pedestrian arch (centered at x = +8.5, width 4.4m)
    gateShape.lineTo(6.3, 3.6);
    gateShape.absarc(8.5, 3.6, 2.2, Math.PI, 0, true);
    gateShape.lineTo(10.7, 0);
    gateShape.lineTo(14.0, 0);
    gateShape.lineTo(14.0, 9.2);
    gateShape.lineTo(-14.0, 9.2);
    gateShape.closePath();

    const gateGeo = new THREE.ExtrudeGeometry(gateShape, { depth: 4.2, bevelEnabled: false, curveSegments: 20 });
    gateGeo.translate(0, 0, -2.1);
    applyMeterUVs(gateGeo, 4.8, 4.8);
    wgGroup.add(meshOf(gateGeo, M.stoneLight, true, true));
  }

  // 4 monumental classical fluted pilasters + plinth bases & capitals on both west/east faces
  const pilGeos = [];
  for (const px of [-12.2, -5.0, 5.0, 12.2]) {
    const isInner = Math.abs(px) < 8;
    const pw = isInner ? 1.8 : 1.5;
    const ph = 9.0;
    pilGeos.push(gBox(pw + 0.5, 1.15, 4.95, px, -0.05, 0)); // plinth base
    pilGeos.push(gBox(pw, ph - 1.5, 4.68, px, 1.1, 0)); // main pier shaft
    pilGeos.push(gBox(pw + 0.45, 0.55, 5.05, px, ph - 0.55, 0)); // classical capital
  }
  wgGroup.add(meshOf(mergeSafe(pilGeos), M.stoneLight, true, true));

  // Stepped classical architrave, frieze, projecting cornice & stepped attic parapet (total height 12.2m)
  wgGroup.add(meshOf(gBox(28.8, 0.6, 4.85, 0, 9.15, 0), M.stoneGrey, true, true));
  wgGroup.add(meshOf(gBox(29.4, 1.15, 4.65, 0, 9.75, 0), M.stoneLight, true, true));
  wgGroup.add(meshOf(gBox(30.4, 0.48, 5.45, 0, 10.9, 0), M.stoneGrey, true, true)); // cornice overhang
  wgGroup.add(meshOf(gBox(16.6, 0.85, 4.5, 0, 11.38, 0), M.stoneLight, true, true)); // central attic step
  wgGroup.add(meshOf(gBox(17.2, 0.25, 4.9, 0, 12.18, 0), M.stoneGrey, true, true));

  // Carved stone plaques: outer west face "南京大学", inner east face right-to-left "國立中央大學"
  const wgOuter = meshOf(new THREE.BoxGeometry(8.8, 1.85, 0.24), M.signMats.westGateOuter, false, false);
  wgOuter.position.set(0, 10.3, 2.42);
  wgGroup.add(wgOuter);
  const wgInner = meshOf(new THREE.BoxGeometry(9.6, 1.85, 0.24), M.signMats.westGateInner, false, false);
  wgInner.position.set(0, 10.3, -2.42);
  wgInner.rotation.y = Math.PI;
  wgGroup.add(wgInner);

  // Flanking classical stone wing walls + dark iron grilles (±14..±24m)
  const wingIron = [];
  for (const side of [-1, 1]) {
    wgGroup.add(meshOf(gBox(10.0, 1.35, 0.9, side * 19.0, -0.05, 0), M.stoneLight, true, true));
    wgGroup.add(meshOf(gBox(1.1, 3.6, 1.1, side * 24.0, -0.05, 0), M.stoneLight, true, true));
    wgGroup.add(meshOf(gBox(1.35, 0.3, 1.35, side * 24.0, 3.55, 0), M.stoneGrey, true, true));
    wingIron.push(gBox(9.2, 0.08, 0.08, side * 19.0, 2.95, 0));
    wingIron.push(gBox(9.2, 0.08, 0.08, side * 19.0, 1.55, 0));
    for (let ix = 14.8; ix <= 23.2; ix += 0.95) {
      wingIron.push(gBox(0.05, 1.75, 0.05, side * ix, 1.3, 0));
    }
  }
  wgGroup.add(meshOf(mergeSafe(wingIron), M.stoneDark, true, false));

  wgGroup.updateMatrixWorld(true);
  results.push({
    group: wgGroup,
    meta: {
      id: 'westgate',
      name: '西校门（中大门）',
      tag: '历史复刻 · 校门',
      desc: '按 1933 年杨廷宝设计国立中央大学南门 1:1 复刻的三拱简化西洋古典石质校门。外侧隽刻“南京大学”，内侧自右向左刻“國立中央大學”，西临九乡河东路。',
      anchor: new THREE.Vector3(wgX, wgY + 15, wgZ),
      camPos: new THREE.Vector3(wgX - 42, wgY + 12, wgZ + 12),
      target: new THREE.Vector3(wgX, wgY + 5.8, wgZ),
      group: wgGroup,
    },
  });

  return results;
}

// ---------------- 8. Eryuan Square (exact OSM G[16] polygon + twin steles + Nanjing University Bronze Ding!) ----------------
export function buildEryuanSquare(M, data, groundSampler) {
  const group = new THREE.Group();
  group.name = '二源广场';
  const y0 = groundSampler.height(192, 550) + 0.14;
  const axisYaw = 0.155;

  // Exact OSM Eryuan Square polygon (no longer swallows Jinda Rd / Zhongda Rd or 40m of central green!)
  const plazaPoly = [[168.9, 517.2], [179.9, 586.2], [215.6, 580.5], [205.2, 511.7]];
  const pmat = M.pavingWarm.clone();
  pmat.polygonOffset = true;
  pmat.polygonOffsetFactor = -2;
  pmat.polygonOffsetUnits = -4;
  const plazaGeo = extrudeLocalXZ(plazaPoly, [], y0 - 0.12, 0.24);
  applyMeterUVs(plazaGeo, 4, 8);
  group.add(meshOf(plazaGeo, pmat, false, true));

  // Darker ceremonial central stone runner connecting south mall through Bronze Ding to steles gap (ding_0.jpeg!)
  {
    const runner = gBox(6.4, 0.06, 65.0, 0, 0, 0);
    runner.rotateY(axisYaw);
    runner.translate(192.6, y0 + 0.12, 551.8);
    applyMeterUVs(runner, 4, 8);
    group.add(meshOf(runner, M.paving, false, true));
  }

  // Repositioned Twin "二源碑" Steles inside exact OSM G[17] & G[18] (clear of Jinda Rd & Zhongda Rd!)
  const steleDefs = [
    { x: 178.3, z: 522.2, mat: M.signMats.steleLeft },
    { x: 198.1, z: 519.3, mat: M.signMats.steleRight },
  ];
  for (const st of steleDefs) {
    const sy = groundSampler.height(st.x, st.z) + 0.26;
    const sg = new THREE.Group();
    sg.position.set(st.x, sy, st.z);
    sg.rotation.y = axisYaw;
    // Lawn panel beneath stele
    sg.add(meshOf(gBox(15.2, 0.08, 11.4, 0, -0.02, 0), M.stadiumTurf, false, true));
    // Authentic low wide stele proportions
    sg.add(meshOf(gBox(14.6, 0.45, 3.0, 0, 0.02, 0), M.graniteDark, false, true));
    sg.add(meshOf(gBox(13.6, 3.1, 1.55, 0, 0.42, 0, 0, 4.8, 4.8), M.stoneGrey, true, true));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(13.1, 2.85), st.mat);
    face.position.set(0, 1.98, 0.8);
    sg.add(face);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(13.1, 2.85), st.mat);
    back.rotation.y = Math.PI;
    back.position.set(0, 1.98, -0.8);
    sg.add(back);
    // Formal boxwood hedges & seasonal flowerbeds
    for (const fz of [2.6, -2.6]) {
      sg.add(meshOf(gBox(14.6, 0.46, 0.85, 0, 0.05, fz), M.hedge, true, true));
      sg.add(meshOf(gBox(14.0, 0.5, 0.65, 0, 0.08, fz * 0.72), M.flowerBand, false, true));
    }
    group.add(sg);
  }

  // Two signature polished white granite bollard spheres flanking central walkway between steles (ding_0.jpeg!)
  for (const [bx, bz] of [[186.2, 516.5], [190.0, 515.9]]) {
    const sp = meshOf(new THREE.SphereGeometry(0.45, 16, 12), M.marbleWhite, true, true);
    sp.position.set(bx, groundSampler.height(bx, bz) + 0.72, bz);
    group.add(sp);
  }

  group.updateMatrixWorld(true);
  return {
    group,
    meta: {
      id: 'eryuan',
      name: '二源广场',
      tag: '礼仪广场 · 南京大学鼎',
      desc: '纪念南京大学两大历史源头——金陵大学与国立中央大学。花岗岩广场南端矗立仿西周小克鼎铸造的“南京大学鼎”，北侧分列二源碑与白石球柱，北望杜厦图书馆构成庄重礼仪序列。',
      anchor: new THREE.Vector3(192, y0 + 10, 542),
      camPos: new THREE.Vector3(201.0, groundSampler.height(201.0, 608) + 8.8, 608),
      target: new THREE.Vector3(186.0, groundSampler.height(186.0, 480) + 9.0, 480),
      group,
    },
  };
}

// ---------------- 9. Xiangxuehai Hexagonal Plum Pavilion (open park clearing -444, -74!) ----------------
export function buildXiangxuehaiPavilion(M, data, groundSampler) {
  const px = -444;
  const pz = -74;
  const py = groundSampler.height(px, pz) + 0.08;
  const group = new THREE.Group();
  group.name = '香雪海六角梅亭';
  group.position.set(px, py, pz);

  // Hexagonal stone platform + steps
  const plat = meshOf(new THREE.CylinderGeometry(5.6, 5.9, 0.72, 6), M.stoneLight);
  plat.position.y = 0.25;
  group.add(plat);
  const rim = meshOf(new THREE.CylinderGeometry(5.2, 5.2, 0.14, 6), M.pavingWarm);
  rim.position.y = 0.65;
  group.add(rim);

  // 6 dark timber columns & carved seating bench balustrade
  const colR = 4.1;
  const colH = 4.4;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * colR;
    const z = Math.sin(a) * colR;
    const col = meshOf(new THREE.CylinderGeometry(0.18, 0.21, colH, 12), M.darkWood);
    col.position.set(x, 0.65 + colH / 2, z);
    group.add(col);
    // Stone column base drum
    const base = meshOf(new THREE.CylinderGeometry(0.28, 0.32, 0.34, 12), M.stoneGrey);
    base.position.set(x, 0.82, z);
    group.add(base);
    // Tie beam & decorative railing to next column (skip one opening for entrance)
    const aNext = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
    const xn = Math.cos(aNext) * colR;
    const zn = Math.sin(aNext) * colR;
    group.add(meshOf(barGeoBetween(x, 0.65 + colH - 0.35, z, xn, 0.65 + colH - 0.35, zn, 0.14), M.darkWood));
    if (i !== 1) {
      group.add(meshOf(barGeoBetween(x, 1.38, z, xn, 1.38, zn, 0.16), M.darkWood));
      group.add(meshOf(barGeoBetween(x, 1.98, z, xn, 1.98, zn, 0.08), M.darkWood));
    }
  }

  // Sweeping upturned hexagonal dark slate-tile roof (6 concave triangular facets!)
  const eaveY = 0.65 + colH - 0.15;
  const peakY = eaveY + 4.35;
  const rEave = 6.2;
  const rMid = 3.2;
  const pos = [];
  const uv = [];
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const a1 = ((i + 1) / 6) * Math.PI * 2 + Math.PI / 6;
    const e0 = [Math.cos(a0) * rEave, eaveY + 0.35, Math.sin(a0) * rEave]; // upturned corner!
    const e1 = [Math.cos(a1) * rEave, eaveY + 0.35, Math.sin(a1) * rEave];
    const em = [(Math.cos(a0) + Math.cos(a1)) * 0.5 * rEave * 0.88, eaveY - 0.12, (Math.sin(a0) + Math.sin(a1)) * 0.5 * rEave * 0.88];
    const m0 = [Math.cos(a0) * rMid, eaveY + 1.55, Math.sin(a0) * rMid];
    const m1 = [Math.cos(a1) * rMid, eaveY + 1.55, Math.sin(a1) * rMid];
    const peak = [0, peakY, 0];

    pos.push(...e0, ...em, ...m0, ...em, ...e1, ...m1, ...em, ...m1, ...m0, ...m0, ...m1, ...peak);
    uv.push(0, 0, 0.5, 0, 0.25, 0.5, 0.5, 0, 1, 0, 0.75, 0.5, 0.5, 0, 0.75, 0.5, 0.25, 0.5, 0.25, 0.5, 0.75, 0.5, 0.5, 1.0);
  }
  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  roofGeo.computeVertexNormals();
  group.add(meshOf(roofGeo, M.roofTileDark, true, true));

  // Raised ridge ribs & bronze finial spire
  const ribs = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    ribs.push(barGeoBetween(Math.cos(a) * rEave, eaveY + 0.42, Math.sin(a) * rEave, Math.cos(a) * rMid, eaveY + 1.62, Math.sin(a) * rMid, 0.08));
    ribs.push(barGeoBetween(Math.cos(a) * rMid, eaveY + 1.62, Math.sin(a) * rMid, 0, peakY + 0.08, 0, 0.08));
  }
  group.add(meshOf(mergeSafe(ribs), M.stoneDark, false, false));
  const finial = meshOf(new THREE.SphereGeometry(0.42, 16, 12), M.bronze);
  finial.position.y = peakY + 0.35;
  group.add(finial);
  const spire = meshOf(new THREE.ConeGeometry(0.18, 0.9, 12), M.bronze);
  spire.position.y = peakY + 0.95;
  group.add(spire);

  group.updateMatrixWorld(true);
  return {
    group,
    meta: {
      id: 'xiangxuehai',
      name: '香雪海梅亭',
      tag: '园林景观',
      desc: '仙林校区梅花胜境，六角飞檐黛瓦攒尖亭掩映在红白梅林之间，春日花海如雪，暗香浮动。',
      anchor: new THREE.Vector3(px, py + 12, pz),
      camPos: new THREE.Vector3(px + 24, py + 13, pz + 28),
      target: new THREE.Vector3(px, py + 4.2, pz),
      group,
    },
  };
}

// ---------------- 10. Students' 4th/5th/6th Canteen (四五六食堂 — exact way 99814434 + 2F east terrace!) ----------------
export function buildCanteen456(M, data, groundSampler) {
  const info = data.landmarks.canteen456;
  const group = new THREE.Group();
  group.name = '学生第四、五、六食堂';
  const y0 = groundSampler.height(info.cx, info.cz) + 0.1;
  group.position.set(info.cx, y0, info.cz);
  group.rotation.y = info.rotY;

  // Ground forecourt paved plaza along east side facing Hongyu Rd & green basketball courts (+Z local)
  group.add(meshOf(gBox(82, 0.22, 22, -3, -0.05, 32, 0, 4, 8), M.paving, false, true));

  // === 1F BASE VOLUME (4th Canteen, y = -1.2 .. 4.4m) preserving exact WSW C-notch ===
  const f1Geo = extrudeLocalXZ(info.outerLocal, [], -1.2, 5.6);
  applyMeterUVs(f1Geo, 4.8, 4.8);
  group.add(meshOf(f1Geo, M.stoneGrey, true, true));

  // Colonnaded 1F undercroft filling east recess (lx ∈ [4.5, 22.5], lz ∈ [12.0, 30.4]) supporting 2F platform
  group.add(meshOf(gBox(18.0, 4.35, 1.4, 13.5, 0.05, 13.0), M.glassBlue, false, true));
  const colGeos = [];
  for (const lx of [6.0, 10.8, 15.6, 20.4]) {
    colGeos.push(gBox(0.75, 4.4, 0.75, lx, 0.0, 29.4));
  }
  group.add(meshOf(mergeSafe(colGeos), M.stoneLight, true, true));

  // 1F floor-to-ceiling dining glass strips + flush warm terracotta horizontal spandrel lintel
  group.add(meshOf(gBox(26.0, 3.3, 0.45, -8.5, 0.35, 30.45), M.glassBlue, false, true));
  group.add(meshOf(gBox(8.5, 3.3, 0.45, -27.2, 0.35, 34.05), M.glassBlue, false, true));
  group.add(meshOf(gBox(9.0, 3.3, 0.45, 27.1, 0.35, 30.45), M.glassBlue, false, true));
  group.add(meshOf(gBox(63.4, 0.65, 0.7, 0.0, 3.9, 30.1), M.terracottaBrick, true, true));

  // === ICONIC EAST / SE 2ND-FLOOR OUTDOOR PLATFORM ("四五六食堂二楼大平台", y = 4.35..4.62m) ===
  const platMain = gBox(64.5, 0.32, 20.2, 0.0, 4.34, 24.0);
  applyMeterUVs(platMain, 4, 8);
  group.add(meshOf(platMain, M.pavingWarm, true, true));
  // Subtle SE balcony projection
  const platSE = gBox(10.8, 0.32, 6.2, -26.8, 4.34, 31.6);
  applyMeterUVs(platSE, 4, 8);
  group.add(meshOf(platSE, M.pavingWarm, true, true));
  // Outer platform edge fascia
  group.add(meshOf(gBox(54.2, 0.55, 0.45, 5.2, 4.18, 34.05), M.stoneLight, true, true));
  group.add(meshOf(gBox(11.0, 0.55, 0.45, -26.8, 4.18, 34.65), M.stoneLight, true, true));

  // Wide Main East Grand Staircase descending ENE onto Hongyu Rd forecourt (width 16m, run 8.5m, 18 steps)
  // buildStairsGeo rises toward -Z local -> yaw = 0 rises from lz=42.5 (-Z) into platform lz=34.0!
  group.add(meshOf(buildStairsGeo(16.0, 8.5, 4.5, 18, 4.0, 0.12, 42.5, 0), M.stepStone, true, true));
  // Sloped stone stair cheek walls (smooth triangular rise instead of blocky walls!)
  {
    const ecShape = new THREE.Shape();
    ecShape.moveTo(0, 0);
    ecShape.lineTo(8.7, 0);
    ecShape.lineTo(8.7, 4.95);
    ecShape.lineTo(0, 0.9);
    ecShape.closePath();
    const ecGeo = new THREE.ExtrudeGeometry(ecShape, { depth: 0.72, bevelEnabled: false });
    ecGeo.rotateY(Math.PI / 2); // shape +X -> local -Z
    for (const cx of [-4.68, 11.96]) {
      const m = meshOf(ecGeo.clone(), M.stoneLight, true, true);
      m.position.set(cx, 0.1, 42.6);
      group.add(m);
    }
    ecGeo.dispose();
  }

  // Southeast Side Staircase matching OSM way 974593082 (descending SSE along -X local)
  group.add(meshOf(buildStairsGeo(7.6, 7.5, 4.5, 16, -39.7, 0.12, 22.0, -Math.PI / 2), M.stepStone, true, true));
  // Sloped handrails on SE staircase
  const seRails = [];
  for (const rz of [18.4, 25.6]) {
    seRails.push(barGeoBetween(-39.5, 1.05, rz, -32.2, 5.55, rz, 0.042));
    seRails.push(barGeoBetween(-39.5, 0.12, rz, -39.5, 1.05, rz, 0.036));
  }
  group.add(meshOf(mergeSafe(seRails), M.silverFin, false, false));

  // Platform clear glass + silver metal railings along east/NE/SE perimeter (skipping stair mouths)
  const cRailGeos = [];
  const cGlassGeos = [];
  const addRailSeg = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.5) return;
    cRailGeos.push(barGeoBetween(x0, 5.76, z0, x1, 5.76, z1, 0.045));
    const nPosts = Math.max(1, Math.ceil(len / 3.2));
    for (let i = 0; i <= nPosts; i++) {
      const t = i / nPosts;
      cRailGeos.push(barGeoBetween(x0 + (x1 - x0) * t, 4.66, z0 + (z1 - z0) * t, x0 + (x1 - x0) * t, 5.76, z0 + (z1 - z0) * t, 0.032));
    }
    const pg = new THREE.BoxGeometry(0.05, 0.9, len - 0.08);
    pg.rotateY(Math.atan2(x1 - x0, z1 - z0));
    pg.translate((x0 + x1) * 0.5, 5.2, (z0 + z1) * 0.5);
    cGlassGeos.push(pg);
  };
  addRailSeg(-21.4, 34.0, -4.3, 34.0);
  addRailSeg(12.3, 34.0, 32.1, 34.0);
  addRailSeg(-32.1, 34.6, -21.4, 34.6);
  addRailSeg(32.1, 34.0, 32.1, 14.8);
  addRailSeg(-32.1, 34.6, -32.1, 25.8);
  addRailSeg(-32.1, 18.2, -32.1, 14.8);
  // Stair center handrails
  for (const off of [-4.0, 0, 4.0]) {
    cRailGeos.push(barGeoBetween(4.0 + off, 1.1, 42.3, 4.0 + off, 5.6, 34.1, 0.042));
  }
  group.add(meshOf(mergeSafe(cRailGeos), M.silverFin, false, false));
  group.add(meshOf(mergeSafe(cGlassGeos), M.glassClear, false, false));

  // Platform planter boxes with trimmed boxwood hedges (6 groups) + outdoor patio tables & umbrellas (10 sets)
  const planterStone = [];
  const planterHedge = [];
  for (const [px, pz, pw] of [[-15.5, 31.8, 5.8], [-9.0, 31.8, 4.2], [17.0, 31.8, 5.8], [24.5, 31.8, 5.0], [-26.5, 32.6, 5.2], [28.0, 21.5, 3.8]]) {
    planterStone.push(gBox(pw, 0.58, 1.35, px, 4.65, pz));
    planterHedge.push(gBox(pw - 0.35, 0.52, 0.95, px, 5.2, pz));
  }
  group.add(meshOf(mergeSafe(planterStone), M.stoneGrey, true, true));
  group.add(meshOf(mergeSafe(planterHedge), M.hedge, true, true));

  const tblMetal = [];
  const umbrellaTop = [];
  for (const [ux, uz] of [
    [-19.0, 26.2], [-13.0, 26.2], [-7.0, 26.2], [-1.0, 26.2], [5.0, 26.2],
    [11.0, 26.2], [17.0, 26.2], [23.0, 26.2], [-14.0, 20.5], [-4.0, 20.5],
  ]) {
    tblMetal.push(new THREE.CylinderGeometry(0.65, 0.65, 0.08, 10).translate(ux, 5.4, uz));
    tblMetal.push(new THREE.CylinderGeometry(0.05, 0.05, 2.35, 6).translate(ux, 5.82, uz));
    umbrellaTop.push(new THREE.ConeGeometry(1.55, 0.52, 8).translate(ux, 7.12, uz));
  }
  group.add(meshOf(mergeSafe(tblMetal), M.greyMetalPanel, true, true));
  group.add(meshOf(mergeSafe(umbrellaTop), M.canopyWhite, true, true));

  // === 2F & 3F STEPPED-BACK UPPER DINING HALLS (5th & 6th Canteens, y = 4.6 .. 13.0m) ===
  // Clip east edge back to lz = 15.0 so the entire east 2F platform stays open to the sky!
  const upperOuter = [
    [32.17, -33.65], [4.2, -33.99], [4.15, -13.02], [-5.9, -12.63], [-12.43, -33.26],
    [-31.56, -32.93], [-31.8, 14.8], [5.2, 14.8], [5.2, 24.8], [32.17, 24.8],
  ];
  const upperBody = extrudeLocalXZ(upperOuter, [], 4.6, 8.4);
  applyMeterUVs(upperBody, 4.8, 4.8);
  group.add(meshOf(upperBody, M.stoneLight, true, true));

  // Terracotta horizontal brick accent bands + upper parapet roof
  group.add(meshOf(gBox(37.2, 0.85, 0.6, -13.3, 8.55, 14.85), M.terracottaBrick, false, true));
  group.add(meshOf(gBox(27.2, 0.85, 0.6, 18.7, 8.55, 24.85), M.terracottaBrick, false, true));
  group.add(meshOf(gBox(37.2, 0.9, 0.5, -13.3, 12.15, 14.9), M.terracottaBrick, false, true));
  group.add(meshOf(gBox(27.2, 0.9, 0.5, 18.7, 12.15, 24.9), M.terracottaBrick, false, true));
  const upperRoof = extrudeLocalXZ(upperOuter, [], 13.0, 0.55);
  applyMeterUVs(upperRoof, 6.0, 6.0);
  group.add(meshOf(upperRoof, M.canteenRoof, true, true));

  // Expansive 2F & 3F dining curtain walls + horizontal sunshade louvers overlooking platform & basketball courts
  for (const fy of [5.2, 9.5]) {
    group.add(meshOf(gBox(34.5, 3.05, 0.4, -13.3, fy, 14.92), M.glassBlue, false, true));
    group.add(meshOf(gBox(24.0, 3.05, 0.4, 18.7, fy, 24.92), M.glassBlue, false, true));
    group.add(meshOf(gBox(35.0, 0.18, 0.72, -13.3, fy + 2.6, 15.18), M.greyMetalPanel, true, false));
    group.add(meshOf(gBox(24.4, 0.18, 0.72, 18.7, fy + 2.6, 25.18), M.greyMetalPanel, true, false));
  }

  // Prominent NE Gridded Glass Atrium Skylight (satellite verified in NE quadrant: +X, +Z!)
  {
    const skShape = new THREE.Shape();
    skShape.moveTo(-9.5, 0);
    skShape.lineTo(0, 2.2);
    skShape.lineTo(9.5, 0);
    skShape.closePath();
    const skGeo = new THREE.ExtrudeGeometry(skShape, { depth: 18.8, bevelEnabled: false });
    skGeo.translate(18.5, 13.5, -0.4);
    group.add(meshOf(skGeo, M.glassTeal, true, true));
    const skRibs = [];
    for (let rz = 0.0; rz <= 18.0; rz += 3.0) {
      skRibs.push(barGeoBetween(9.0, 13.55, rz, 18.5, 15.75, rz, 0.12));
      skRibs.push(barGeoBetween(18.5, 15.75, rz, 28.0, 13.55, rz, 0.12));
    }
    skRibs.push(gBox(0.28, 0.25, 19.0, 18.5, 15.62, 9.0));
    group.add(meshOf(mergeSafe(skRibs), M.stoneDark, false, false));
  }

  // Rooftop HVAC unit clusters on west/central roof
  const hvacGeos = [];
  for (const [hx, hz, hw, hd, hh] of [
    [-22, -20, 4.2, 2.8, 2.0], [-15, -20, 3.6, 2.6, 1.8], [-22, -10, 4.0, 3.0, 1.9],
    [-10, 2, 3.4, 2.8, 1.7], [-2, 6, 4.6, 2.6, 1.9], [-20, 4, 3.8, 2.6, 1.8],
  ]) {
    hvacGeos.push(gBox(hw, hh, hd, hx, 13.52, hz));
  }
  group.add(meshOf(mergeSafe(hvacGeos), M.roofEquip, true, true));

  // East-facing signage mounted cleanly inside a dark-slate fascia signboard above the 3F curtain wall
  group.add(meshOf(gBox(17.0, 2.45, 0.35, -13.3, 12.15, 15.16), M.stoneDark, false, false));
  const cSign = signPlane(M.signMats.canteen456, 15.8, 2.25);
  cSign.position.set(-13.3, 13.38, 15.4);
  group.add(cSign);

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(0, 18, 12));
  const camPos = group.localToWorld(new THREE.Vector3(-42, 22, 82));
  const target = group.localToWorld(new THREE.Vector3(2, 7.5, 18));

  return {
    group,
    meta: {
      id: 'canteen456',
      name: '学生第四、五、六食堂',
      tag: '校园餐饮 · 二楼平台',
      desc: '位于宏育路西侧、篮球场对面，分设四（1F）、五（2F）、六（3F）三层餐厅。东侧宽阔二楼露天大平台经双大台阶直落门前广场，西南保留 C 形露天中庭，东北屋顶设玻璃采光天窗。',
      anchor,
      camPos,
      target,
      labelOffsetY: 4,
      group,
    },
  };
}

// ---------------- 11. Swimming Pool (游泳馆 — exact way 187956616 + swim_0.jpeg!) ----------------
export function buildSwimmingPool(M, data, groundSampler) {
  const info = data.landmarks.swimmingPool;
  const group = new THREE.Group();
  group.name = '游泳馆';
  const y0 = groundSampler.height(info.cx, info.cz) + 0.1;
  group.position.set(info.cx, y0, info.cz);
  group.rotation.y = info.rotY;

  // Lower stepped grey service / locker annex covering full exact OSM footprint
  const baseGeo = extrudeLocalXZ(info.outerLocal, [], -1.5, 9.9);
  applyMeterUVs(baseGeo, 4.8, 4.8);
  group.add(meshOf(baseGeo, M.stoneGrey, true, true));
  const baseRoof = extrudeLocalXZ(info.outerLocal, [], 8.4, 0.35);
  applyMeterUVs(baseRoof, 6.0, 6.0);
  group.add(meshOf(baseRoof, M.roofLight, true, true));

  // Main 50m Olympic pool hall volume rising above annex with continuous upper clerestory glazing
  group.add(meshOf(gBox(56.0, 5.8, 34.0, -12.5, 8.4, 7.0, 0, 4.8, 4.8), M.stoneLight, true, true));
  group.add(meshOf(gBox(56.4, 2.3, 34.4, -12.5, 11.2, 7.0), M.glassTeal, false, true));

  // Smooth bright off-white gently vaulted standing-seam steel-truss roof (arch crest y = 17.6m)
  {
    const segs = 16;
    const hw = 18.2;
    const archH = 3.4;
    const sh = new THREE.Shape();
    sh.moveTo(-hw, 0);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = -hw + t * hw * 2;
      const y = Math.sin(t * Math.PI) * archH;
      sh.lineTo(x, y);
    }
    sh.lineTo(hw, -0.45);
    sh.lineTo(-hw, -0.45);
    sh.closePath();
    const rGeo = new THREE.ExtrudeGeometry(sh, { depth: 58.0, bevelEnabled: false });
    rGeo.rotateY(Math.PI / 2);
    rGeo.translate(-41.5, 14.2, 7.0);
    group.add(meshOf(rGeo, M.canopyWhite, true, true));

    // 9 transverse external structural steel arch ribs
    const ribs = [];
    for (let k = 0; k < 9; k++) {
      const rx = -39.0 + k * 6.6;
      const rg = new THREE.ExtrudeGeometry(sh, { depth: 0.42, bevelEnabled: false });
      rg.rotateY(Math.PI / 2);
      rg.scale(1, 1.06, 1.015);
      rg.translate(rx, 14.2, 7.0);
      ribs.push(rg);
    }
    group.add(meshOf(mergeSafe(ribs), M.silverFin, true, false));
  }

  // Ground-level horizontal clerestory window band along east/west wings
  group.add(meshOf(gBox(48.0, 2.2, 0.45, -14.0, 2.2, 22.35), M.glassTeal, false, true));
  const swSign = signPlane(M.signMats.swim, 14.0, 2.5);
  swSign.position.set(-12.5, 9.6, 24.15);
  group.add(swSign);

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(-12, 20, 6));
  const camPos = group.localToWorld(new THREE.Vector3(-68, 28, 72));
  const target = group.localToWorld(new THREE.Vector3(-10, 9, 4));

  return {
    group,
    meta: {
      id: 'swimming',
      name: '南京大学游泳馆',
      tag: '体育场馆',
      desc: '标准 50 米室内泳池场馆，采用大跨度浅白色微拱钢桁架屋面与四周横向采光高窗，西接低层服务附楼。',
      anchor,
      camPos,
      target,
      labelOffsetY: 4,
      group,
    },
  };
}

// ---------------- 12. Admin North / Yangzhou Building (exact way 187478946 + admin_n_1.jpeg!) ----------------
export function buildAdminNorth(M, data, groundSampler) {
  const info = data.landmarks.adminNorth;
  const group = new THREE.Group();
  group.name = '行政北楼（扬州楼）';
  const y0 = groundSampler.height(info.cx, info.cz) + 0.1;
  group.position.set(info.cx, y0, info.cz);
  group.rotation.y = info.rotY;

  // Continuous warm-grey stone pedestrian paving spanning portal & south plaza
  group.add(meshOf(gBox(48, 0.14, 68, 0, -0.05, 22.0, 0, 4, 8), M.paving, false, true));

  // === MAIN 7-STORY YANGZHOU BUILDING ===
  // Floors 1-3 split into West & East wings leaving monumental 12.4m × 11.2m central through-portal!
  const f13W = gBox(29.4, 12.2, 18.8, -20.9, -1.0, 0, 0, 3.8, 4.8);
  const f13E = gBox(29.4, 12.2, 18.8, 20.9, -1.0, 0, 0, 3.8, 4.8);
  group.add(meshOf(f13W, M.stoneGrey, true, true));
  group.add(meshOf(f13E, M.stoneGrey, true, true));

  // 2F-3F warm red-brown horizontal metal louver grille bands flanking central portal (admin_n_1.jpeg!)
  for (const sx of [-20.9, 20.9]) {
    group.add(meshOf(gBox(26.5, 2.0, 0.35, sx, 4.6, 9.5), M.terracottaBrick, false, true));
    group.add(meshOf(gBox(26.5, 2.0, 0.35, sx, 7.6, 9.5), M.terracottaBrick, false, true));
    group.add(meshOf(gBox(26.5, 3.2, 0.28, sx, 0.5, 9.48), M.glassBlue, false, true));
  }
  // Portal inner soffit terracotta accent band across bridge beam
  group.add(meshOf(gBox(12.6, 1.8, 18.2, 0, 9.4, 0), M.terracottaBrick, false, true));

  // Upper Floors 4-7 continuous body (y = 11.2 .. 26.6m)
  group.add(meshOf(gBox(71.2, 15.4, 18.8, 0, 11.2, 0), M.glassBlue, true, true));

  // Crisp 3D light-grey granite vertical pier & horizontal spandrel facade grid on BOTH front & back faces
  const gridGeos = [];
  for (let gx = -35.6; gx <= 35.61; gx += 4.45) {
    gridGeos.push(gBox(0.95, 15.6, 0.72, gx, 11.1, 9.42));
    gridGeos.push(gBox(0.95, 15.6, 0.72, gx, 11.1, -9.42));
  }
  for (let gy = 11.2; gy <= 26.4; gy += 3.85) {
    gridGeos.push(gBox(71.6, 0.92, 0.75, 0, gy, 9.42));
    gridGeos.push(gBox(71.6, 0.92, 0.75, 0, gy, -9.42));
  }
  // End flank masonry panels
  gridGeos.push(gBox(0.85, 15.6, 19.2, -35.6, 11.1, 0));
  gridGeos.push(gBox(0.85, 15.6, 19.2, 35.6, 11.1, 0));
  group.add(meshOf(mergeSafe(gridGeos), M.stoneLight, true, true));

  // Deep cantilevered dark-grey roof eaves canopy (admin_n_1.jpeg!)
  group.add(meshOf(gBox(74.5, 1.05, 22.8, 0, 26.6, 0), M.stoneDark, true, true));
  group.add(meshOf(gBox(74.8, 0.35, 23.0, 0, 27.62, 0), M.stoneLight, true, true));

  // Sign mounted above central portal
  const anSign = signPlane(M.signMats.adminNorth, 10.6, 2.3);
  anSign.position.set(0, 12.25, 9.88);
  group.add(anSign);

  // === ICONIC SOUTH PLAZA 3-BAY MONUMENTAL STONE COLONNADE SCREEN GATE (admin_n_1.jpeg foreground!) ===
  // Placed at lz = +28.5 so it cleanly clears the east-west service road (lz ≈ +20)
  const gateZ = 28.5;
  const colonnadeGeos = [];
  for (const px of [-13.3, -4.6, 4.6, 13.3]) {
    colonnadeGeos.push(gBox(2.4, 10.6, 2.8, px, -0.2, gateZ));
  }
  colonnadeGeos.push(gBox(29.2, 2.4, 3.0, 0, 8.4, gateZ));
  group.add(meshOf(mergeSafe(colonnadeGeos), M.stoneLight, true, true));

  // Flanking stone planter beds + twin slim ceremonial red vertical banner poles
  for (const side of [-1, 1]) {
    group.add(meshOf(gBox(7.8, 0.58, 3.2, side * 19.6, 0.0, gateZ + 5.8), M.stoneGrey, true, true));
    group.add(meshOf(gBox(7.1, 0.55, 2.5, side * 19.6, 0.55, gateZ + 5.8), M.hedge, true, true));
    group.add(meshOf(gBox(6.6, 0.25, 1.8, side * 19.6, 1.0, gateZ + 5.8), M.flowerBand, false, true));
    // Slim red banner stand
    const pole = meshOf(new THREE.CylinderGeometry(0.08, 0.1, 7.2, 8), M.silverFin, true, false);
    pole.position.set(side * 16.5, 3.6, gateZ + 12.0);
    group.add(pole);
    group.add(meshOf(gBox(1.25, 2.9, 0.06, side * 17.2, 3.4, gateZ + 12.0), M.redFascia, false, false));
    group.add(meshOf(gBox(1.25, 2.9, 0.06, side * 15.8, 3.4, gateZ + 12.0), M.redFascia, false, false));
  }

  group.updateMatrixWorld(true);
  const anchor = group.localToWorld(new THREE.Vector3(0, 32, 0));
  const camPos = group.localToWorld(new THREE.Vector3(-2, 6.2, 78));
  const target = group.localToWorld(new THREE.Vector3(0, 14.0, 0));

  return {
    group,
    meta: {
      id: 'adminNorth',
      name: '行政北楼（扬州楼）',
      tag: '行政地标',
      desc: '行政中轴北端主楼，7 层浅灰花岗岩网格立面配深挑檐与二三层红棕格栅带，中部设三层通高门洞，南广场立标志性三开间浅灰石材门廊照壁。',
      anchor,
      camPos,
      target,
      labelOffsetY: 5,
      group,
    },
  };
}

export function buildAllLandmarks(M, data, groundSampler, sculpture) {
  const builders = [
    buildDuxia,
    buildJingwen,
    buildFangGym,
    buildObservatory,
    buildHistoryMuseum,
    buildXingyun,
    buildXiangxuehaiPavilion,
    buildCanteen456,
    buildSwimmingPool,
    buildAdminNorth,
  ];
  const out = [];
  for (const b of builders) {
    out.push(b(M, data, groundSampler));
  }
  const gates = buildGates(M, data, groundSampler);
  out.push(...gates);
  out.push(buildEryuanSquare(M, data, groundSampler));
  out.push(buildUniversityDing(M, groundSampler));
  out.push(buildChuang(data, groundSampler, sculpture, M));
  for (const { group } of out) group.traverse(o => {
    if (o.material === M.hedge) applyMeterUVs(o.geometry, 1.3, 1.3, 1.3);
    if (o.material === M.flowerBand) applyMeterUVs(o.geometry, .56, 2.24, 1.3);
  });
  return out;
}
