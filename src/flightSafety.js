import { TERRACE, STAIR, FLAG_SQUARE, PANEL_X, PANEL_Z, grade } from './librarySite.js';
import { centroid, insetPolygon, mulberry32, pipAnyHole, signedArea } from './utils.js';

const TILE = 32;
const RADIUS = 0.46;
const ABOVE_ROOF = 0.65;
const BELOW_CEILING = 0.35;
const SKIN = 0.002;
const EPSILON = 1e-7;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function horizontalBounds(ring, radius = 0) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX - radius, minZ - radius, maxX + radius, maxZ + radius];
}

function ringEdges(ring, hole) {
  const sign = (signedArea(ring) >= 0 ? 1 : -1) * (hole ? -1 : 1);
  const edges = [];
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], [nextX, nextZ] = ring[(i + 1) % ring.length];
    const length = Math.hypot(nextX - x, nextZ - z);
    if (length < EPSILON) continue;
    const tx = (nextX - x) / length, tz = (nextZ - z) / length;
    edges.push({ x, z, length, tx, tz, nx: tz * sign, nz: -tx * sign });
  }
  return edges;
}

function containsXZ(volume, x, z) {
  const [minX, minZ, maxX, maxZ] = volume.bounds;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
  if (pipAnyHole(x, z, volume.outer, volume.inners)) return true;
  for (const { x: ax, z: az, tx, tz, length } of volume.edges) {
    const u = clamp((x - ax) * tx + (z - az) * tz, 0, length);
    if ((x - ax - tx * u) ** 2 + (z - az - tz * u) ** 2 < RADIUS ** 2 - EPSILON) return true;
  }
  return false;
}

function sweepVolume(volume, x, y, z, dx, dy, dz, best) {
  let entry = 0, exit = 1, verticalNormal = 0;
  if (Math.abs(dy) < EPSILON) {
    if (y <= volume.low || y >= volume.high) return best;
  } else {
    const lowTime = (volume.low - y) / dy, highTime = (volume.high - y) / dy;
    entry = Math.max(0, Math.min(lowTime, highTime));
    exit = Math.min(1, Math.max(lowTime, highTime));
    if (entry > exit || entry > (best?.time ?? 1)) return best;
    if (Math.min(lowTime, highTime) >= -EPSILON) verticalNormal = dy < 0 ? 1 : -1;
  }

  if (verticalNormal && containsXZ(volume, x + dx * entry, z + dz * entry)) {
    return { time: entry, nx: 0, ny: verticalNormal, nz: 0 };
  }
  const motionSq = dx * dx + dz * dz;
  if (motionSq < EPSILON ** 2) return best;
  // A swept disk meets an edge along its face, or a corner along the rounded buffer.
  for (const edge of volume.edges) {
    const ox = x - edge.x, oz = z - edge.z;
    const approach = dx * edge.nx + dz * edge.nz;
    if (approach < -EPSILON) {
      const time = (RADIUS - ox * edge.nx - oz * edge.nz) / approach;
      if (time >= entry - EPSILON && time <= exit && time < (best?.time ?? Infinity)) {
        const u = (ox + dx * time) * edge.tx + (oz + dz * time) * edge.tz;
        if (u >= 0 && u <= edge.length) best = { time: Math.max(0, time), nx: edge.nx, ny: 0, nz: edge.nz };
      }
    }
    const dot = ox * dx + oz * dz;
    const discriminant = dot * dot - motionSq * (ox * ox + oz * oz - RADIUS * RADIUS);
    if (dot < 0 && discriminant > EPSILON ** 2) {
      const time = (-dot - Math.sqrt(discriminant)) / motionSq;
      if (time >= entry - EPSILON && time <= exit && time < (best?.time ?? Infinity)) {
        best = { time: Math.max(0, time), nx: (ox + dx * time) / RADIUS, ny: 0, nz: (oz + dz * time) / RADIUS };
      }
    }
  }
  return best;
}

export function createFlightSafety(volumes) {
  const tiles = new Map();
  const key = (x, z) => x * 8192 + z;
  const tile = (point) => Math.floor(point / TILE);
  for (const { outer, inners = [], bottom, top } of volumes) {
    if (!outer || outer.length < 3 || !Number.isFinite(bottom) || !Number.isFinite(top) || top <= bottom) continue;
    const bounds = horizontalBounds(outer, RADIUS + SKIN);
    const volume = { outer, inners, bounds, low: bottom - BELOW_CEILING, high: top + ABOVE_ROOF,
      edges: [...ringEdges(outer, false), ...inners.flatMap((ring) => ringEdges(ring, true))] };
    for (let iz = tile(bounds[1]); iz <= tile(bounds[3]); iz++) {
      for (let ix = tile(bounds[0]); ix <= tile(bounds[2]); ix++) {
        const id = key(ix, iz);
        if (!tiles.has(id)) tiles.set(id, []);
        tiles.get(id).push(volume);
      }
    }
  }

  function recover(state) {
    let inside = false;
    let clearY = state.y;
    for (const candidate of tiles.get(key(tile(state.x), tile(state.z))) || []) {
      if (!containsXZ(candidate, state.x, state.z)) continue;
      if (state.y > candidate.low && state.y < candidate.high) inside = true;
      clearY = Math.max(clearY, candidate.high + SKIN);
    }
    if (inside) state.y = clearY;
  }

  function move(state, dx, dy, dz) {
    for (let iteration = 0; iteration < 5; iteration++) {
      const { x, y, z } = state;
      const length = Math.hypot(dx, dy, dz);
      if (length <= EPSILON) return;
      const minY = Math.min(y, y + dy), maxY = Math.max(y, y + dy);
      let hit = null;
      const seen = new Set();
      for (let iz = tile(Math.min(z, z + dz)); iz <= tile(Math.max(z, z + dz)); iz++) {
        for (let ix = tile(Math.min(x, x + dx)); ix <= tile(Math.max(x, x + dx)); ix++) {
          for (const volume of tiles.get(key(ix, iz)) || []) {
            if (minY > volume.high || maxY < volume.low || seen.has(volume)) continue;
            seen.add(volume);
            const [minX, minZ, maxX, maxZ] = volume.bounds;
            if (Math.min(x, x + dx) > maxX || Math.max(x, x + dx) < minX ||
                Math.min(z, z + dz) > maxZ || Math.max(z, z + dz) < minZ) continue;
            hit = sweepVolume(volume, x, y, z, dx, dy, dz, hit);
          }
        }
      }
      if (!hit) {
        state.x += dx;
        state.y += dy;
        state.z += dz;
        return;
      }
      state.x += dx * hit.time + hit.nx * SKIN;
      state.y += dy * hit.time + hit.ny * SKIN;
      state.z += dz * hit.time + hit.nz * SKIN;
      const remaining = 1 - hit.time;
      const intoSurface = Math.min(0, dx * hit.nx + dy * hit.ny + dz * hit.nz);
      dx = (dx - intoSurface * hit.nx) * remaining;
      dy = (dy - intoSurface * hit.ny) * remaining;
      dz = (dz - intoSurface * hit.nz) * remaining;
    }
  }

  return { recover, move };
}

function shapeTransform(x = 0, z = 0, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return ([u, v]) => [x + c * u + s * v, z - s * u + c * v];
}

function rectangle(x, z, width, depth, yaw = 0) {
  const transform = shapeTransform(x, z, yaw);
  const w = width / 2, d = depth / 2;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(transform);
}

function circle(x, z, radius, sides = 24) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = i * Math.PI * 2 / sides;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

function stableBuildingSeed(id = '') {
  let value = 2166136261;
  for (let i = 0; i < id.length; i++) value = Math.imul(value ^ id.charCodeAt(i), 16777619);
  return value >>> 0;
}

function roofFrame(outer) {
  const [originX, originZ] = centroid(outer);
  let best = null;
  const probe = (yaw) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const [minU, minV, maxU, maxV] = horizontalBounds(outer.map(([x, z]) => {
      const dx = x - originX, dz = z - originZ;
      return [dx * c + dz * s, -dx * s + dz * c];
    }));
    const len = maxU - minU, wid = maxV - minV;
    if (best && len * wid >= best.area) return;
    const center = shapeTransform(originX, originZ, -yaw)([(minU + maxU) / 2, (minV + maxV) / 2]);
    best = { center, len, wid, yaw, area: len * wid };
  };
  // Match the two-degree coarse fit followed by the renderer's 0.05° refinement.
  const radians = Math.PI / 180;
  for (let degree = 0; degree < 90; degree += 2) probe(degree * radians);
  let refineYaw = best.yaw;
  for (let step = -20; step <= 20; step++) {
    const start = best;
    probe(refineYaw + step * 0.05 * radians);
    if (best !== start) refineYaw = best.yaw;
  }
  return best.len >= best.wid ? best : { ...best, len: best.wid, wid: best.len, yaw: best.yaw + Math.PI / 2 };
}

function landmarkVolumes(info, terrain, add) {
  const world = shapeTransform();
  const local = ({ cx, cz, rotY }) => shapeTransform(cx, cz, rotY);
  const poly = (frame, y, ring, bottom, top, holes = []) => add(ring?.map(frame), y + bottom, y + top, holes.map((hole) => hole.map(frame)));
  const box = (frame, y, x, z, w, d, low, high, yaw) => poly(frame, y, rectangle(x, z, w, d, yaw), low, high);
  const disc = (frame, y, x, z, radius, low, high, sides) => poly(frame, y, circle(x, z, radius, sides), low, high);
  const dome = (frame, y, x, z, radius, base, rise) => {
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      disc(frame, y, x, z, radius * Math.sqrt(1 - t ** 2), base, base + rise * (t + 0.2));
    }
  };

  if (info.duxia) {
    const d = info.duxia, frame = local(d);
    const y = Math.max(terrain(d.cx, d.cz + 45), terrain(d.cx, d.cz - 30)) + 0.15;
    poly(frame, y, TERRACE, -1.2, STAIR.rise + .08);
    const stepRun = STAIR.run / STAIR.count;
    for (let i = 0; i < STAIR.count; i++) {
      const tread = STAIR.start - (i + .5) * stepRun;
      box(frame, y, STAIR.x, tread, STAIR.width, stepRun, 0, (i + 1) * STAIR.rise / STAIR.count);
    }
    box(frame, y, -54.5, 1, 31.8, 94.8, 4, 27.57);
    const arc = Array.from({ length: 33 }, (_, i) => {
      const t = i / 32, u = 1 - t;
      return [16.5 * u ** 2 + 90 * u * t + 67 * t ** 2, 26 * u ** 2 + 103 * u * t + 42.5 * t ** 2];
    });
    poly(frame, y, [...arc, [64.5, -54.5], [21, -54.5], [15, -36]], 4, 26.7);
    box(frame, y, -1, 16.5, 30.4, 20.8, 4, 18.8);
    const flag=shapeTransform(FLAG_SQUARE.x, FLAG_SQUARE.z, FLAG_SQUARE.yaw);
    const bankY=grade(FLAG_SQUARE, terrain);
    box(flag, bankY, 0, 0, 4.9, 4.9, 0, 1.96);
    disc(flag, bankY, 0, 0, .16, .76, 25.9, 10);
    for (const x of PANEL_X) box(flag, bankY, x, PANEL_Z, 8.34, .22, 0, 4.59);
    box(frame, y, -3, -20, 33, 8.2, 16, 23.2);
    for (const x of [-16.6, 31]) box(frame, y, x, 40, 1.2, 20, 0, 4.5);
  }
  if (info.jingwen) {
    const d = info.jingwen, frame = local(d), y = terrain(d.cx, d.cz + 30) + 0.2;
    box(frame, y, -45, -3, 42, 41, 0.4, 11);
    box(frame, y, -45, -3, 46.6, 44.6, 10.8, 13.9);
    box(frame, y, -45, -3, 34, 32, 13.8, 17);
    box(frame, y, -45, -3, 23, 21, 16.9, 20);
    box(frame, y, -45, -3, 17, 11, 19.9, 22.7);
    disc(frame, y, -60, 19.2, 6, 0.4, 7.73);
    box(frame, y, -7, 17, 24.8, 21.8, 0.4, 6.6);
    box(frame, y, -7, 17, 29, 26, 6.4, 44.9);
    box(frame, y, -7, 17, 15.08, 11.44, 44.2, 45.96);
    for (let i = 0; i < 12; i++) {
      const w = 47 / 12;
      box(frame, y, 14 + (i + 0.5) * w, 4, w, 37, 0.4, 13 + 21.9 * (i + 1) / 12);
    }
  }
  if (info.fang) {
    const y = terrain(-202, 558) + 0.1;
    const { polys } = info.fang;
    poly(world, y, polys['99814425'], -1.5, 27.7);
    poly(world, y, polys['187971157'], -1.5, 16.35);
    poly(world, y, polys['187971155'], -1.5, 6.28);
    poly(world, y, polys['448965349'], -1.5, 14.33);
  }
  if (info.observatory) {
    const { x, z } = info.observatory, frame = shapeTransform(x, z, -0.55), y = terrain(x, z);
    disc(frame, y, 0, 0, 28, -3.3, 0.3, 48);
    const sector = (inner, outer) => {
      const ring = [];
      for (let i = 0; i <= 30; i++) {
        const a = Math.PI * (0.12 + i / 30);
        ring.push([Math.cos(a) * outer, -Math.sin(a) * outer]);
      }
      for (let i = 30; i >= 0; i--) {
        const a = Math.PI * (0.12 + i / 30);
        ring.push([Math.cos(a) * inner, -Math.sin(a) * inner]);
      }
      return ring;
    };
    poly(frame, y, sector(5, 20.5), 0.3, 3.8);
    poly(frame, y, sector(4, 21.8), 3.8, 4.25);
    poly(frame, y, sector(5.5, 20), 4.25, 7.65);
    poly(frame, y, sector(4, 22.8), 7.65, 8.15);
    poly(frame, y, sector(6, 19.6), 8.15, 11.65);
    poly(frame, y, sector(5, 23), 11.65, 12.78);
    disc(frame, y, -9, -5, 5.8, 12.78, 17.68);
    disc(frame, y, 8, -8, 4.45, 12.78, 17.38);
    dome(frame, y, -9, -5, 6.6, 17.68, 8.65);
    dome(frame, y, 8, -8, 5, 17.38, 7.5);
    disc(frame, y, 27, -14, 10.4, 0, 11.2);
    dome(frame, y, 27, -14, 8.9, 11.2, 8.9);
    box(frame, y, 20, -7.5, 4.2, Math.hypot(8, 7) + 3, 8, 11.4, Math.atan2(8, -7));
  }
  if (info.historyMuseum) {
    const { x, z } = info.historyMuseum, y = terrain(x, z) + 0.1, frame = shapeTransform(x, z, -0.32);
    box(frame, y, -22, -6, 25.2, 23.2, 0, 16.3, 0.65);
    box(frame, y, 4, 4, 29.2, 25.2, 0, 18.35, 0.65);
    box(frame, y, 25, -8, 21.2, 21.2, 0, 13.8, -0.2);
  }
  if (info.xingyun) {
    const frame = shapeTransform(430, 391, 0.22), y = terrain(430, 391) + 0.15;
    for (const x of [-50, 14]) box(frame, y, x, 0, 5.2, 42, 0, 27.5);
    box(frame, y, -18, 0, 69.2, 42, 22.15, 28);
    box(frame, y, -18, -4.5, 58.2, 33.8, 0, 22.3);
    box(frame, y, 40, -4, 52, 36, 0, 24.5);
    box(frame, y, 30, 22, 46, 25, 0, 12.25);
  }
  if (info.canteen456) {
    const d = info.canteen456, frame = local(d), y = terrain(d.cx, d.cz) + 0.1;
    poly(frame, y, d.outerLocal, -1.2, 4.4, d.innersLocal);
    poly(frame, y, [
      [32.17, -33.65], [4.2, -33.99], [4.15, -13.02], [-5.9, -12.63], [-12.43, -33.26],
      [-31.56, -32.93], [-31.8, 14.8], [5.2, 14.8], [5.2, 24.8], [32.17, 24.8],
    ], 4.6, 13.55);
    box(frame, y, 0, 24, 64.5, 20.2, 4.34, 4.66);
    box(frame, y, -26.8, 31.6, 10.8, 6.2, 4.34, 4.66);
    box(frame, y, 13.5, 13, 18, 1.4, 0, 4.4);
    for (const x of [6, 10.8, 15.6, 20.4]) box(frame, y, x, 29.4, 0.75, 0.75, 0, 4.4);
  }
  if (info.swimmingPool) {
    const d = info.swimmingPool, frame = local(d), y = terrain(d.cx, d.cz) + 0.1;
    poly(frame, y, d.outerLocal, -1.5, 8.75, d.innersLocal);
    box(frame, y, -12.5, 7, 56.4, 34.4, 8.4, 14.2);
    for (let i = 0; i < 5; i++) {
      const t = i / 5;
      const depth = 36 * (1 - 2 * Math.asin(t) / Math.PI);
      box(frame, y, -12.5, 7, 58, depth, 14.2, 14.2 + 3.53 * (t + 0.2));
    }
  }
  if (info.adminNorth) {
    const d = info.adminNorth, frame = local(d), y = terrain(d.cx, d.cz) + 0.1;
    for (const x of [-20.9, 20.9]) box(frame, y, x, 0, 29.4, 18.8, -1, 11.2);
    box(frame, y, 0, 0, 12.6, 18.2, 9.4, 11.2);
    box(frame, y, 0, 0, 71.2, 18.8, 11.2, 26.6);
    box(frame, y, 0, 0, 74.8, 23, 26.6, 27.97);
    for (const x of [-13.3, -4.6, 4.6, 13.3]) box(frame, y, x, 28.5, 2.4, 2.8, -0.2, 10.4);
    box(frame, y, 0, 28.5, 29.2, 3, 8.4, 10.8);
  }
  if (info.southGateWings) {
    for (const wing of Object.values(info.southGateWings)) poly(world, terrain(...centroid(wing)), wing, -1, 4.7);
    const south = shapeTransform(240, 846.5, 0.16), southY = terrain(240, 846.5) + 0.12;
    box(south, southY, 0, 2.05, 31.85, 1.08, 0.2, 2.36);
    for (const x of [-11.4, -3.8, 3.8, 11.4]) box(south, southY, x, 2.9, 4.65, 2.7, 0.28, 3.53);

    const west = shapeTransform(-635, 27, -Math.PI / 2 - 0.12), westY = terrain(-635, 27) + 0.15;
    for (const x of [-12.2, -5, 5, 12.2]) box(west, westY, x, 0, Math.abs(x) > 8 ? 3.3 : 2.6, 5.05, -0.05, 9.55);
    for (const x of [-19, 19]) box(west, westY, x, 0, 10.9, 1.1, -0.05, 2.99);
    // The stepped springline leaves room to fly through all three modeled arches.
    for (const [center, radius, spring] of [[-8.5, 2.2, 3.6], [0, 3.7, 4.6], [8.5, 2.2, 3.6]]) {
      const width = radius / 4;
      for (let i = -4; i < 4; i++) {
        const u = Math.max(Math.abs(i), Math.abs(i + 1)) * width;
        const low = spring + Math.sqrt(radius * radius - u * u);
        box(west, westY, center + (i + 0.5) * width, 0, width, 4.2, low, 9.2);
      }
    }
    box(west, westY, 0, 0, 30.4, 5.45, 9.15, 11.38);
    box(west, westY, 0, 0, 17.2, 4.9, 11.38, 12.43);
  }
  if (info.duxia) {
    const pad = terrain(192, 550) + 0.32;
    box(world, pad, 195, 565.4, 3.73, 3.73, 0, .78, .155);
    disc(world, pad, 195, 565.4, 1.43, .78, 3.73);
    for (const [x, z] of [[178.3, 522.2], [198.1, 519.3]]) box(world, terrain(x, z) + 0.26, x, z, 13.6, 1.55, 0, 3.52, 0.155);
    const y = terrain(-444, -74) + 0.08;
    disc(world, y, -444, -74, 5.6, -0.11, 0.72, 6);
    disc(world, y, -444, -74, 6.2, 4.9, 6.15, 6);
    dome(world, y, -444, -74, 5, 5.75, 3.6);
    for (const [x, z] of circle(-444, -74, 4.1, 6)) disc(world, y, x, z, 0.32, 0.64, 5.05, 12);
  }
}

export function campusFlightVolumes(data, terrain, extra = []) {
  const volumes = [];
  const add = (outer, bottom, top, inners = []) => {
    if (outer?.length >= 3) volumes.push({ outer, bottom, top, inners });
  };
  genericVolumes(data.buildings || [], add);
  landmarkVolumes(data.landmarks || {}, terrain, add);
  return volumes.concat(extra);
}

function genericVolumes(buildings, add) {
  for (const b of buildings) {
    if (!b.outer?.length || !Number.isFinite(b.yBase) || !Number.isFinite(b.height)) continue;
    const top = b.yBase + b.height;
    const bottom = Number.isFinite(b.yBottom) ? b.yBottom : b.yBase;
    add(b.outer, bottom, top, b.inners);
    const seed = stableBuildingSeed(b.id);
    const shape = roofFrame(b.outer);
    const isSmall = Math.abs(signedArea(b.outer)) < 280 || b.levels <= 1 || b.category === 'service';
    const hipRoof = !isSmall && b.category === 'teaching' && b.levels <= 4 && !b.inners?.length && b.outer.length <= 6 &&
      shape.center[1] < 200 && shape.len / Math.max(1, shape.wid) >= 1.28 && shape.wid < 24 && seed % 3 !== 0;
    if (hipRoof) {
      const halfWidth = shape.len / 2 + 0.55, halfDepth = shape.wid / 2 + 0.55;
      const ridgeHalf = Math.max(1.2, halfWidth - halfDepth * 0.85);
      const rise = Math.min(5.2, shape.wid * 0.25);
      for (let tier = 0; tier < 5; tier++) {
        const t = tier / 5;
        const w = 2 * (halfWidth + (ridgeHalf - halfWidth) * t), d = 2 * halfDepth * (1 - t);
        add(rectangle(...shape.center, w, d, -shape.yaw), top, top + 0.15 + rise * (t + 0.2));
      }
      continue;
    }

    add(b.outer, top, top + 1.13, [insetPolygon(b.outer, 0.84)]);
    if (shape.area <= 600 || b.levels < 3) continue;
    const rnd = mulberry32(seed);
    const local = shapeTransform(...shape.center, -shape.yaw);
    for (let i = 0; i < Math.min(3, Math.floor(shape.area / 2100) + 1); i++) {
      const [x, z] = local([(rnd() - 0.5) * shape.len * 0.45, (rnd() - 0.5) * shape.wid * 0.4]);
      if (!pipAnyHole(x, z, b.outer, b.inners)) continue;
      const width = 4.2 + rnd() * 5.2, depth = 3.6 + rnd() * 4.2, height = 2.6 + rnd() * 1.8;
      add(rectangle(x, z, width, depth, -shape.yaw), top, top + 0.15 + height);
    }
    for (let i = 0; i < 4; i++) {
      const [x, z] = local([(rnd() - 0.5) * shape.len * 0.52, (rnd() - 0.5) * shape.wid * 0.42]);
      if (pipAnyHole(x, z, b.outer, b.inners)) add(rectangle(x, z, 2, 1.15, -shape.yaw), top, top + 1.045);
    }
  }
}
