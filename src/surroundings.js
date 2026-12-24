import * as THREE from 'three';
import { insetPolygon, mergeSafe, mulberry32, pip, pointToSegmentDist } from './utils.js';

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const lerp = THREE.MathUtils.lerp;
const terrainRings = [{ limit: 1152, step: 16 }, { limit: 2304, step: 48 }, { limit: 6912, step: 144 }, { limit: 13824, step: 288 }];
const roadClip = { west: -1060, east: 1060, north: -1080, south: 1120 };
const ridges = [
  [-1900, 440, 480, 830, -0.48, 62], [-2780, -1250, 630, 420, 0.53, 88],
  [-3720, -110, 800, 660, -0.70, 113], [-4800, -1120, 980, 650, -0.60, 139],
  [900, -2800, 790, 440, 0.26, 63], [2080, -3210, 1010, 640, -0.55, 103],
  [2950, -3040, 670, 480, -0.58, 76], [2040, 1930, 650, 530, 0.37, 66],
  [3240, 2180, 840, 510, 0.38, 114], [4880, 2530, 930, 620, 0.25, 104],
  [50, 3760, 1180, 510, -0.17, 62], [-1540, 3360, 730, 660, -0.17, 54],
].map(([x, z, rx, rz, angle, height]) => ({ x, z, rx, rz, c: Math.cos(angle), s: Math.sin(angle), height }));

function noise(x, z, scale, salt) {
  const px = x / scale;
  const pz = z / scale;
  const ix = Math.floor(px);
  const iz = Math.floor(pz);
  const u = smooth(0, 1, px - ix);
  const v = smooth(0, 1, pz - iz);
  const at = (nx, nz) => {
    const key = Math.imul(nx + salt, 374761393) ^ Math.imul(nz - salt, 668265263);
    const bits = Math.imul(key ^ (key >>> 13), 1274126177);
    return ((bits ^ (bits >>> 16)) >>> 0) / 4294967295;
  };
  return lerp(lerp(at(ix, iz), at(ix + 1, iz), u), lerp(at(ix, iz + 1), at(ix + 1, iz + 1), u), v);
}

function boundaryDistance(x, z, boundary) {
  let dist = Infinity;
  for (let i = 0; i < boundary.length; i++) {
    const [ax, az] = boundary[i];
    const [bx, bz] = boundary[(i + 1) % boundary.length];
    const dx = bx - ax;
    const dz = bz - az;
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const qx = x - ax - dx * t;
    const qz = z - az - dz * t;
    dist = Math.min(dist, qx * qx + qz * qz);
  }
  return Math.sqrt(dist);
}

export function makeWorldHeightFn(boundary, surfH, cxP, czP) {
  return (x, z) => {
    const sampled = surfH(x, z);
    if (pip(x, z, boundary)) return sampled;
    const distance = boundaryDistance(x, z, boundary);
    const near = smooth(0, 90, distance);
    const lowRoll = 1.6 * Math.sin(x * 0.0042) * Math.cos(z * 0.0038) + 0.9 * Math.sin((x - z) * 0.0025);
    const roadside = sampled * (1 - near * 0.72) + Math.max(0, lowRoll * near) * 0.6;
    if (distance <= 320) return roadside;

    const weave = (noise(x, z, 1050, 55) - 0.5) * 94;
    let hills = 0;
    for (const ridge of ridges) {
      const dx = x - ridge.x + weave;
      const dz = z - ridge.z - weave * 0.58;
      const u = dx * ridge.c + dz * ridge.s;
      const v = dz * ridge.c - dx * ridge.s;
      hills += ridge.height * Math.exp(-0.5 * ((u / ridge.rx) ** 2 + (v / ridge.rz) ** 2));
    }
    const bluff = 0.81 + 0.26 * noise(x, z, 460, 31) + 0.14 * noise(x, z, 198, 93);
    const roll = 7 * (noise(x, z, 610, 18) - 0.22) + 3.2 * (noise(x, z, 230, 54) - 0.5);
    const local = 1 - smooth(420, 1370, distance);
    return lerp(roll, roadside, local) + hills * bluff * smooth(320, 1040, distance);
  };
}

function groundAt(worldH, x, z) {
  const radius = Math.max(Math.abs(x), Math.abs(z));
  const ring = terrainRings.find(level => radius <= level.limit) ?? terrainRings.at(-1);
  const step = ring.step;
  const gridX = Math.floor(x / step) * step;
  const gridZ = Math.floor(z / step) * step;
  const nextRing = terrainRings[terrainRings.indexOf(ring) + 1];
  const height = (vx, vz) => {
    if (!nextRing || Math.max(Math.abs(vx), Math.abs(vz)) !== ring.limit) return worldH(vx, vz);
    const vertical = Math.abs(vx) === ring.limit;
    const along = vertical ? vz : vx;
    const low = Math.floor(along / nextRing.step) * nextRing.step;
    const high = low + nextRing.step;
    const mix = (along - low) / nextRing.step;
    return vertical ? lerp(worldH(vx, low), worldH(vx, high), mix) : lerp(worldH(low, vz), worldH(high, vz), mix);
  };
  const u = (x - gridX) / step;
  const v = (z - gridZ) / step;
  const a = height(gridX, gridZ);
  const c = height(gridX + step, gridZ + step);
  if (u < v) return a * (1 - v) + height(gridX, gridZ + step) * (v - u) + c * u - 0.05;
  return a * (1 - u) + c * v + height(gridX + step, gridZ) * (u - v) - 0.05;
}

function groveDensity(x, z) {
  return noise(x, z, 530, 77) * 0.54 + noise(x + z * 0.18, z, 224, 118) * 0.34 + noise(x, z, 90, 27) * 0.12;
}

export function buildOuterWorldTerrain(boundary, worldH, grassPBRData) {
  const group = new THREE.Group();
  group.name = '仙林外围山麓地形';
  const inset = insetPolygon(boundary, 22);
  const grass = new THREE.Color('#b7c4d3');
  const clearing = new THREE.Color('#c9c5bf');
  const scrub = new THREE.Color('#99aeaa');
  const forest = new THREE.Color('#668788');
  const distant = new THREE.Color('#7d92a2');
  const shade = new THREE.Color();
  const uvScale = grassPBRData.worldSize;

  for (const [index, ring] of terrainRings.entries()) {
    const { limit, step } = ring;
    const inner = terrainRings[index - 1]?.limit ?? 0;
    const next = terrainRings[index + 1];
    const vertices = new Map();
    const positions = [];
    const colors = [];
    const uvs = [];
    const faces = [];
    const colorAt = (x, z, y) => {
      const density = groveDensity(x, z);
      const transition = smooth(700, 2040, Math.hypot(x * 1.12, z));
      const ridgeForest = smooth(6, 55, y) * 0.57;
      shade.copy(grass).lerp(clearing, transition * (1 - density) * 0.68);
      shade.lerp(scrub, smooth(0.32, 0.69, density) * transition * 0.65);
      shade.lerp(forest, Math.min(0.79, ridgeForest + smooth(0.48, 0.71, density) * transition * 0.51));
      shade.lerp(distant, smooth(2500, 5800, Math.hypot(x, z)) * 0.32);
      return shade.clone();
    };
    const point = (x, z) => {
      const key = `${x},${z}`;
      if (vertices.has(key)) return vertices.get(key);
      const i = positions.length / 3;
      const atSeam = next && Math.max(Math.abs(x), Math.abs(z)) === limit;
      let y = worldH(x, z) - 0.05;
      let color = colorAt(x, z, y);
      if (atSeam) {
        const vertical = Math.abs(x) === limit;
        const t = vertical ? z : x;
        const lo = Math.floor(t / next.step) * next.step;
        const hi = lo + next.step;
        const loPoint = vertical ? [x, lo] : [lo, z];
        const hiPoint = vertical ? [x, hi] : [hi, z];
        const loY = worldH(...loPoint) - 0.05;
        const hiY = worldH(...hiPoint) - 0.05;
        const mix = (t - lo) / next.step;
        y = lerp(loY, hiY, mix);
        color = colorAt(...loPoint, loY).lerp(colorAt(...hiPoint, hiY), mix);
      }
      if (!index && pip(x, z, inset)) y -= 0.48;
      positions.push(x, y, z);
      colors.push(color.r, color.g, color.b);
      uvs.push(x / uvScale, z / uvScale);
      vertices.set(key, i);
      return i;
    };

    for (let z = -limit; z < limit; z += step) {
      for (let x = -limit; x < limit; x += step) {
        if (inner && x >= -inner && x + step <= inner && z >= -inner && z + step <= inner) continue;
        const corners = [[x, z], [x, z + step], [x + step, z + step], [x + step, z]];
        if (!index && corners.every(([vx, vz]) => pip(vx, vz, inset))) continue;
        const [a, b, c, d] = corners.map(([vx, vz]) => point(vx, vz));
        faces.push(a, b, c, a, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      map: grassPBRData.map,
      normalMap: index === 0 ? grassPBRData.normalMap : null,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.98,
      vertexColors: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = ['校园衔接草地', '起伏郊野', '外围山脊', '雾中远地'][index];
    mesh.receiveShadow = index === 0;
    group.add(mesh);
  }
  return group;
}

const primaryTypes = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
const districts = [
  // Indicative blocks along the far side of the campus ring roads. Keep the
  // actual campus boundary and mapped roads clear of the background geometry.
  { line: [[-822,52],[-871,-196],[-877,-479],[-913,-822]], blocks: [[-845,-84],[-873,-329],[-896,-623]], kind: 'homes' },
  { line: [[-895,69],[-859,267],[-758,504],[-680,750],[-530,1010]], blocks: [[-864,219],[-770,477],[-654,798]], kind: 'office' },
  { line: [[828,-669],[845,-433],[820,-212],[822,85],[883,320],[961,577]], blocks: [[839,-523],[824,-282],[821,-22],[868,263],[929,496]], kind: 'low' },
  { line: [[-511,1065],[-240,1103],[49,1062],[303,1023],[606,917],[836,789],[983,561]], blocks: [[-322,1091],[-50,1076],[225,1035],[503,954],[763,830]], kind: 'shops' },
  // West from Tiangong Road and Weidi Road.
  { line: [[-1036.23, 96.24], [-1220, 112], [-1378, 193], [-1530, 289], [-1690, 291]], blocks: [[-1236, 113], [-1480, 257]], kind: 'shops' },
  { line: [[-1056.38, -822.47], [-1220, -790], [-1450, -776], [-1726, -840], [-1920, -1030]], blocks: [[-1266, -787], [-1550, -799], [-1770, -884]], kind: 'homes' },
  // East from Guangzhi Road.
  { line: [[1368.79, -715.12], [1508, -658], [1680, -520], [1709, -340], [1825, -242]], blocks: [[1464, -676], [1673, -526], [1705, -365]], kind: 'shops' },
  // South from Xianlin Avenue and Jiuxianghe East Road.
  { line: [[-677.04, 1061], [-820, 1120], [-970, 1245], [-950, 1465], [-1140, 1600]], blocks: [[-849, 1144], [-966, 1290], [-985, 1490]], kind: 'homes' },
  { line: [[-144.25, 1416.83], [25, 1511], [246, 1470], [482, 1536], [702, 1480]], blocks: [[54, 1506], [295, 1484], [503, 1531]], kind: 'low' },
  // North from the science park road and Weidi Road.
  { line: [[58.34, -1170.32], [-22, -1210], [-112, -1360], [-390, -1472], [-649, -1432]], blocks: [[-82, -1310], [-250, -1416], [-521, -1452]], kind: 'office' },
  { line: [[653.03, -1224.13], [716, -1354], [872, -1480], [1134, -1575], [1438, -1530]], blocks: [[760, -1390], [952, -1509], [1260, -1556]], kind: 'low' },
];

function localTangent(x, z, line) {
  let best = Infinity;
  let tangent = [1, 0];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const distance = pointToSegmentDist(x, z, ax, az, bx, bz).dist;
    if (distance >= best) continue;
    best = distance;
    const length = Math.hypot(bx - ax, bz - az);
    tangent = [(bx - ax) / length, (bz - az) / length];
  }
  return tangent;
}

// Continue the existing roads solely outside the rectangle used by buildCampus.
function outsideIntervals(a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const stops = [0, 1];
  const borders = [[roadClip.west, a[0], dx], [roadClip.east, a[0], dx], [roadClip.north, a[1], dz], [roadClip.south, a[1], dz]];
  for (const [edge, start, delta] of borders) {
    if (!delta) continue;
    const t = (edge - start) / delta;
    if (t > 0 && t < 1) stops.push(t);
  }
  stops.sort((u, v) => u - v);
  const runs = [];
  for (let i = 1; i < stops.length; i++) {
    const mid = (stops[i - 1] + stops[i]) * 0.5;
    const x = a[0] + dx * mid;
    const z = a[1] + dz * mid;
    if (x >= roadClip.west && x <= roadClip.east && z >= roadClip.north && z <= roadClip.south) continue;
    runs.push(stops.slice(i - 1, i + 1));
  }
  return runs;
}

function appendStrip(buffer, a, b, width, shift, lift, ground, tint, nSteps) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return;
  const nx = -dz / len;
  const nz = dx / len;
  const start = buffer.pos.length / 3;
  for (let i = 0; i <= nSteps; i++) {
    const t = i / nSteps;
    const x = a[0] + dx * t + nx * shift;
    const z = a[1] + dz * t + nz * shift;
    for (const sign of [-1, 1]) {
      const px = x + sign * nx * width / 2;
      const pz = z + sign * nz * width / 2;
      buffer.pos.push(px, ground(px, pz) + lift, pz);
      buffer.colors.push(tint.r, tint.g, tint.b);
    }
    if (i === 0) continue;
    const j = start + i * 2;
    buffer.indices.push(j - 2, j - 1, j + 1, j - 2, j + 1, j);
  }
}

function buildRoadNetwork(group, data, worldH) {
  const roads = [];
  const buffer = () => ({ pos: [], colors: [], indices: [] });
  const streets = buffer();
  const sidewalks = buffer();
  const paint = buffer();
  const roadTint = new THREE.Color('#45484d');
  const localTint = new THREE.Color('#636563');
  const curbTint = new THREE.Color('#a09d90');
  const white = new THREE.Color('#c0b9a3');
  const height = (x, z) => {
    const outside = Math.max(roadClip.west - x, x - roadClip.east, roadClip.north - z, z - roadClip.south, 0);
    const atJoin = smooth(0, 35, outside);
    const ground = groundAt(worldH, x, z) + 0.05;
    return atJoin === 1 ? ground : lerp(worldH(x, z), ground, atJoin);
  };
  const draw = (a, b, width, real) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.08) return;
    const n = Math.ceil(length / 8);
    roads.push({ a, b, width });
    appendStrip(streets, a, b, width, 0, 0.345, height, real ? roadTint : localTint, n);
    for (const side of [-1, 1]) {
      appendStrip(sidewalks, a, b, real ? 1.9 : 1.35, side * (width / 2 + (real ? 0.95 : 0.68)), 0.48, height, curbTint, n);
    }
    if (width < 10) return;
    for (let m = 7; m < length - 4; m += width > 16 ? 16 : 23) {
      const from = [lerp(a[0], b[0], m / length), lerp(a[1], b[1], m / length)];
      const to = [lerp(a[0], b[0], (m + 4) / length), lerp(a[1], b[1], (m + 4) / length)];
      appendStrip(paint, from, to, width > 16 ? 0.25 : 0.16, 0, 0.375, height, white, 1);
    }
  };
  for (const road of data.roads) {
    if (!primaryTypes.has(road.type)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1];
      const b = road.pts[i];
      for (const [first, last] of outsideIntervals(a, b)) {
        draw([lerp(a[0], b[0], first), lerp(a[1], b[1], first)], [lerp(a[0], b[0], last), lerp(a[1], b[1], last)], road.width, true);
      }
    }
  }
  for (const district of districts) {
    for (let i = 1; i < district.line.length; i++) draw(district.line[i - 1], district.line[i], district.kind === 'low' ? 7.4 : 9.2, false);
    for (const [block, [x, z]] of district.blocks.entries()) {
      const [tx, tz] = localTangent(x, z, district.line);
      for (const side of [-1, 1]) {
        if (district.kind === 'shops' && block % 2 && side < 0) continue;
        const length = 68 + (block % 3) * 14;
        draw([x, z], [x - tz * side * length + tx * 11, z + tx * side * length + tz * 11], 6.5, false);
      }
    }
  }

  for (const [data, name] of [[streets, '延续干道与街巷'], [sidewalks, '外围路缘步道'], [paint, '外缘车道标示']]) {
    if (!data.indices.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(data.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
    geo.setIndex(data.indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
    mesh.name = name;
    group.add(mesh);
  }
  return roads;
}

function facadeTexture(seed, offices) {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  const lit = new Uint8Array(pixels.length);
  const random = mulberry32(seed);
  const columns = offices ? 8 : 7;
  const floors = offices ? 9 : 8;
  const rooms = Array.from({ length: columns * floors }, () => random());
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const floor = z * floors / size;
      const col = x * columns / size;
      const u = col % 1;
      const v = floor % 1;
      const p = (z * size + x) * 4;
      const sash = u > (offices ? 0.11 : 0.20) && u < 0.78 && v > 0.27 && v < 0.78;
      const balcony = !offices && v > 0.22 && v < 0.30 && u > 0.14 && u < 0.87;
      const id = Math.floor(floor) * columns + Math.floor(col);
      const window = rooms[id];
      const color = sash ? [80 + window * 18, 98 + window * 17, 111 + window * 16] : balcony ? [171, 169, 159] : [222, 220, 207];
      const joint = Math.min(u, v) < 0.055 ? 12 : 0;
      for (let c = 0; c < 3; c++) {
        pixels[p + c] = color[c] - joint;
        lit[p + c] = sash && window > 0.73 ? 115 + window * 105 : 0;
      }
      pixels[p + 3] = lit[p + 3] = 255;
    }
  }
  return [pixels, lit].map(data => {
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
  });
}

function instances(group, name, geometry, material, placements) {
  if (!placements.length) return;
  const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
  const matrix = new THREE.Object3D();
  for (const [i, [x, y, z, w, h, d, yaw, tint]] of placements.entries()) {
    matrix.position.set(x, y, z);
    matrix.rotation.set(0, yaw, 0);
    matrix.scale.set(w, h, d);
    matrix.updateMatrix();
    mesh.setMatrixAt(i, matrix.matrix);
    if (tint) mesh.setColorAt(i, tint);
  }
  mesh.computeBoundingSphere();
  mesh.name = name;
  group.add(mesh);
}

function buildBuildings(group, M, boundary, worldH, clear, random) {
  const blocks = [[], []];
  const roofs = [];
  const bases = [];
  const occupied = [];
  const facadeColors = ['#ddd5c1', '#c0c7c7', '#b8aaa0', '#bfc5bc', '#a9b6bb'].map(color => new THREE.Color(color));
  const topColors = ['#9e9990', '#b6ada0', '#9da2a2', '#b8b8ad'].map(color => new THREE.Color(color));
  const put = (x, z, w, h, d, yaw, office) => {
    const radius = Math.min(w, d) * 0.52 + 3;
    if (pip(x, z, boundary) || !clear(x, z, radius) || boundaryDistance(x, z, boundary) < 35 + radius) return;
    if (occupied.some(other => Math.hypot(other.x - x, other.z - z) < other.r + Math.max(w, d) * 0.46)) return;
    const y = groundAt(worldH, x, z);
    const slope = Math.max(Math.abs(y - groundAt(worldH, x + w * 0.5, z)), Math.abs(y - groundAt(worldH, x - w * 0.5, z)), Math.abs(y - groundAt(worldH, x, z + d * 0.5)), Math.abs(y - groundAt(worldH, x, z - d * 0.5)));
    if (slope > 5.4 || y > 84) return;
    occupied.push({ x, z, r: Math.max(w, d) * 0.46 });
    const base = 0.85 + slope;
    bases.push([x, y - 0.48 - slope, z, w * 1.08, base, d * 1.1, yaw, topColors[0]]);
    blocks[office ? 1 : 0].push([x, y + 0.24, z, w, h, d, yaw, facadeColors[Math.floor(random() * facadeColors.length)]]);
    roofs.push([x, y + h + 0.17, z, w * 1.025, 0.76 + random() * 0.45, d * 1.03, yaw, topColors[Math.floor(random() * topColors.length)]]);
    if (h > 19) roofs.push([x + w * 0.11, y + h + 0.95, z - d * 0.12, w * 0.30, 1.35 + random() * 1.3, d * 0.37, yaw, topColors[2]]);
  };

  for (const [districtIndex, district] of districts.entries()) {
    for (const [block, [x, z]] of district.blocks.entries()) {
      const [tx, tz] = localTangent(x, z, district.line);
      const angle = -Math.atan2(tz, tx);
      const office = district.kind === 'office' || district.kind === 'shops';
      for (const side of [-1, 1]) {
        for (const setback of [22, 56, 92]) {
          for (const frontage of [-92, -47, 41, 86]) {
            if (random() < 0.16 + (setback === 92 ? 0.17 : 0)) continue;
            const u = frontage + (random() - 0.5) * 21;
            const v = side * (setback + random() * 11);
            const bx = x + tx * u - tz * v;
            const bz = z + tz * u + tx * v;
            const tower = district.kind === 'homes' && setback > 22 && random() < 0.65;
            const officeTower = district.kind === 'office' && setback > 22 && random() < 0.25;
            const h = tower ? 27 + random() * 24 : officeTower ? 24 + random() * 16 : 7.5 + random() * (district.kind === 'low' ? 7 : 12);
            const w = (tower ? 25 : 20) + random() * (office ? 24 : 14);
            const d = 11 + random() * (tower ? 8 : 11);
            const yaw = angle + (districtIndex % 2 && block % 2 ? 0.13 : 0) + (random() - 0.5) * 0.09;
            put(bx, bz, w, h, d, yaw, office);
          }
        }
      }
    }
  }

  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  for (const [i, buildings] of blocks.entries()) {
    const [map, emissiveMap] = facadeTexture(909 + i, i === 1);
    const mat = new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#ffe7bd', emissiveIntensity: 0, roughness: 0.84 });
    M.nightMaterials.push({ mat, day: 0, dusk: 0.10, night: 0.32 });
    instances(group, i === 0 ? '错落住宅楼' : '街区商业与教学背景', box, mat, buildings);
  }
  instances(group, '低模屋顶与机房', box, new THREE.MeshStandardMaterial({ roughness: 0.94 }), roofs);
  instances(group, '街区基座', box, new THREE.MeshStandardMaterial({ roughness: 0.93 }), bases);
  return occupied;
}

function buildWoodland(group, boundary, worldH, roads, occupied, clear, random) {
  const avenue = [];
  const trunks = [];
  const farCanopy = [];
  const conifers = [];
  const palette = ['#58734c', '#6c8254', '#70895e', '#486746', '#879065', '#5a7657'].map(color => new THREE.Color(color));
  const tree = (x, z, size, near, pine) => {
    const radius = size * 0.53;
    if (pip(x, z, boundary) || !clear(x, z, radius) || boundaryDistance(x, z, boundary) < radius + 16) return;
    if (occupied.some(other => Math.hypot(other.x - x, other.z - z) < other.r + radius + 2)) return;
    const y = groundAt(worldH, x, z);
    const yaw = random() * 6.283;
    const tint = palette[Math.floor(random() * palette.length)];
    const h = size * (pine ? 1.32 : 1.10) * (0.81 + random() * 0.28);
    const w = size * (0.89 + random() * 0.19);
    // The planted gate island reaches beyond the OSM campus boundary.
    // Leave its stone kerb and the entire floral crest free of street trees.
    const dx = x - 240, dz = z - 846.5;
    if (Math.abs(dx * Math.cos(.16) - dz * Math.sin(.16)) < 16.7 + radius &&
        Math.abs(dx * Math.sin(.16) + dz * Math.cos(.16) - 47) < 7.9 + radius) return;
    if (near) {
      trunks.push([x, y, z, size * 0.11, size * 0.71, size * 0.10, yaw]);
      avenue.push([x, y + size * 0.64, z, w, h, w * 0.88, yaw, tint]);
    } else if (pine) {
      conifers.push([x, y - 0.3, z, w, h, w * 0.91, yaw, tint]);
    } else {
      farCanopy.push([x, y + size * 0.40, z, w, h, w * 0.9, yaw, tint]);
    }
  };

  // A few clear lines remain legible at the urban edge. Further back the canopies gather in groves.
  let avenueCount = 0;
  for (const { a, b, width } of roads) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 30 || avenueCount >= 255) continue;
    const nx = (a[1] - b[1]) / length;
    const nz = (b[0] - a[0]) / length;
    for (let t = 15 + random() * 11; t < length - 10; t += 26 + random() * 17) {
      for (const side of [-1, 1]) {
        const verge = (width * 0.5 + 6 + random() * 3) * side;
        tree(lerp(a[0], b[0], t / length) + nx * verge, lerp(a[1], b[1], t / length) + nz * verge, 3.1 + random() * 3.1, width >= 10, false);
      }
      if (++avenueCount >= 255) break;
    }
  }
  for (let i = 0; i < boundary.length; i++) {
    const [ax, az] = boundary[i];
    const [bx, bz] = boundary[(i + 1) % boundary.length];
    const length = Math.hypot(bx - ax, bz - az);
    const nx = (az - bz) / Math.max(1, length);
    const nz = (bx - ax) / Math.max(1, length);
    const direction = pip((ax + bx) / 2 + nx * 13, (az + bz) / 2 + nz * 13, boundary) ? -1 : 1;
    for (let t = 22 + random() * 17; t < length - 12; t += 31 + random() * 24) {
      const off = (42 + random() * 29) * direction;
      tree(lerp(ax, bx, t / length) + nx * off, lerp(az, bz, t / length) + nz * off, 3.6 + random() * 4.6, true, false);
    }
  }
  for (let i = 0; i < 4800 && farCanopy.length + conifers.length < 1920; i++) {
    const angle = random() * Math.PI * 2;
    const distance = 470 + 4070 * random() ** 1.28;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance * 0.94;
    const density = groveDensity(x, z);
    if (density < 0.52 || random() > smooth(0.48, 0.77, density) * 0.87 + 0.08) continue;
    if (distance < 1120 && density < 0.60) continue;
    const groupSize = distance > 1870 ? 9.4 + random() * 12.7 : 5.4 + random() * 8.6;
    tree(x, z, groupSize, false, random() < (distance > 1600 ? 0.30 : 0.12));
  }
  const groves = [
    [-890, -504, 110, 230], [-925, -195, 115, 155], [-1134, 482, 140, 185],
    [-1680, -340, 275, 166], [-1777, 604, 256, 185], [-2345, -749, 375, 245],
    [-2780, 670, 360, 290], [-427, -1136, 130, 105], [-418, -1680, 245, 185],
    [376, -1880, 245, 220], [1120, -1760, 167, 192], [1790, -1610, 310, 247],
    [995, -344, 235, 158], [993, 185, 220, 167], [1200, 657, 190, 169],
    [1715, 855, 253, 205], [2210, 1490, 340, 270], [3090, 1930, 370, 305],
    [687, 1070, 120, 160], [455, 1790, 210, 188], [234, 2280, 210, 320],
    [-583, 1885, 315, 230], [-1621, 1298, 264, 206], [1271, 2665, 276, 290],
  ];
  for (const [index, [cx, cz, rx, rz]] of groves.entries()) {
    const number = 78 + Math.round(Math.sqrt(rx * rz) / 4);
    const tilt = (index % 5 - 2) * 0.18;
    const pc = Math.cos(tilt);
    const ps = Math.sin(tilt);
    for (let i = 0; i < number && farCanopy.length + conifers.length < 3470; i++) {
      const angle = i * 2.399963 + (random() - 0.5) * 0.17;
      const distance = Math.sqrt((i + 0.25) / number) * (0.65 + random() * 0.55);
      const u = Math.cos(angle) * distance * rx;
      const v = Math.sin(angle) * distance * rz;
      const size = 6 + Math.sqrt(rx * rz) * 0.012 + random() * 7;
      tree(cx + u * pc - v * ps, cz + u * ps + v * pc, size, false, random() < (index % 3 ? 0.19 : 0.39));
    }
  }
  const bark = new THREE.MeshStandardMaterial({ color: '#655849', roughness: 1 });
  const leaves = new THREE.MeshStandardMaterial({color:'#ccdece', roughness: 0.98 });
  const broadleaf = new THREE.DodecahedronGeometry(0.62, 0);
  const lowPoly = new THREE.IcosahedronGeometry(0.67, 0);
  const pines = mergeSafe([
    new THREE.ConeGeometry(0.63, 0.79, 6).translate(0, 0.48, 0),
    new THREE.ConeGeometry(0.46, 0.62, 6).translate(0, 0.82, 0),
  ]);
  instances(group, '近郊树干', new THREE.CylinderGeometry(0.33, 0.48, 1, 5).translate(0, 0.5, 0), bark, trunks);
  instances(group, '道路阔叶树', broadleaf, leaves, avenue);
  instances(group, '山麓混交林', lowPoly, leaves, farCanopy);
  instances(group, '外围松林', pines, leaves, conifers);
}

export function buildContextSkyline(M, data, boundary, worldH, nearRoad) {
  const group = new THREE.Group();
  group.name = '仙林外围街区与林带示意';
  const random = mulberry32(20261224);
  const roads = buildRoadNetwork(group, data, worldH);
  const clear = (x, z, radius) => {
    if (nearRoad(x, z, radius)) return false;
    if (data.waters.some(water => pip(x, z, water.outer))) return false;
    return !roads.some(({ a, b, width }) => pointToSegmentDist(x, z, ...a, ...b).dist < radius + width / 2);
  };
  const occupied = buildBuildings(group, M, boundary, worldH, clear, random);
  buildWoodland(group, boundary, worldH, roads, occupied, clear, random);
  return group;
}
