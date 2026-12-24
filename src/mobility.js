import { APRON, APRON_RISE, STAIR, TERRACE, BIKE_RACKS, FLAG_SQUARE, QUAY, PANEL_X, PANEL_Z, grade, PARK_X, PARK_Z } from './librarySite.js';
import { chuangSite, PLAZA, PITS, BOLLARDS } from './chuangSite.js';
import { createRouteGrid } from './pathfinding.js';
import { centroid, pip, pipAnyHole } from './utils.js';
import { makeWorldHeightFn } from './environment.js';
import { campusFlightVolumes, createFlightSafety } from './flightSafety.js';
import { computeStripNormals, createRoadJunctions, elevatedRoadSegment, isPedestrianRoad, sidewalkWidth } from './roadJunctions.js';

const CELL_SIZE = 24;
const BIKE_RADIUS = 0.54;
const WALK_RADIUS = 0.33;
const SAMPLE_SPACING = 0.24;
// Four samples keep the raised section on the banks, clear of the cross street.
export const BRIDGE_RAMP = 4;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const cityRoad = (road) => road.type === 'primary' || road.type === 'primary_link' || road.type === 'motorway';

function boundsOf(points, margin = 0) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX - margin, minZ - margin, maxX + margin, maxZ + margin];
}

function createSpatialIndex() {
  const cells = new Map();
  const key = (ix, iz) => ix * 8192 + iz;
  const cell = (coordinate) => Math.floor(coordinate / CELL_SIZE);
  return {
    add([minX, minZ, maxX, maxZ], value) {
      for (let iz = cell(minZ); iz <= cell(maxZ); iz++) {
        for (let ix = cell(minX); ix <= cell(maxX); ix++) {
          const id = key(ix, iz);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(value);
        }
      }
    },
    at(x, z) { return cells.get(key(cell(x), cell(z))); },
  };
}

function segment(a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  return { x: a[0], z: a[1], dx, dz, invLengthSq: 1 / (dx * dx + dz * dz || 1) };
}

const fraction = (x, z, edge) => ((x - edge.x) * edge.dx + (z - edge.z) * edge.dz) * edge.invLengthSq;
const projection = (x, z, edge) => clamp(fraction(x, z, edge), 0, 1);

function distanceSq(x, z, edge, t = projection(x, z, edge)) {
  return (x - edge.x - t * edge.dx) ** 2 + (z - edge.z - t * edge.dz) ** 2;
}

const edgesOf = (ring) => ring.map((point, index) => segment(point, ring[(index + 1) % ring.length]));

function nearPolygon(x, z, shape, radius) {
  const [minX, minZ, maxX, maxZ] = shape.bounds;
  if (x < minX - radius || z < minZ - radius || x > maxX + radius || z > maxZ + radius) return false;
  if (pipAnyHole(x, z, shape.outer, shape.inners)) return true;
  const radiusSq = radius * radius;
  return shape.edges.some((edge) => distanceSq(x, z, edge) < radiusSq);
}

function frame(x, z, yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    point: (u, v) => [x + c * u + s * v, z - s * u + c * v],
    local: (a, b) => [c * (a - x) - s * (b - z), s * (a - x) + c * (b - z)],
  };
}

function rectangle(x, z, width, depth, yaw = 0) {
  const s = frame(x, z, yaw);
  const w = width / 2, d = depth / 2;
  return [s.point(-w, -d), s.point(w, -d), s.point(w, d), s.point(-w, d)];
}

function circle(x, z, radius, count = 18) {
  return Array.from({ length: count }, (_, i) => {
    const angle = i / count * Math.PI * 2;
    return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
  });
}

function densify(points, maxLength) {
  const samples = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLength));
    for (let j = 0; j < n; j++) samples.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
  }
  if (points.length) samples.push(points.at(-1));
  return samples;
}

export function roadSurfaceSamples(points, road, waters, baseHeight) {
  const coarse = densify(points, 10);
  const useFine = road.bridge || coarse.some(([x, z]) => waters.some((water) => pip(x, z, water.outer))) ||
    coarse.some(([x, z], i) => i > 0 && Math.abs(baseHeight(x, z) - baseHeight(...coarse[i - 1])) > 1.2);
  const densified = useFine ? densify(points, 4.5) : coarse;
  let first = -1, last = -1, bridgeLevel = null;
  for (const water of waters) {
    const wet = densified.map(([x, z]) => pip(x, z, water.outer));
    if (!wet.some((flag, i) => flag && wet[i - 1])) continue;
    first = wet.indexOf(true);
    last = wet.lastIndexOf(true);
    bridgeLevel = water.level + 2;
    break;
  }
  if (first < 0 && road.bridge) {
    first = Math.floor(densified.length * 0.15);
    last = Math.min(densified.length - 1, Math.ceil(densified.length * 0.85));
    bridgeLevel = baseHeight(...densified[Math.floor(densified.length / 2)]) + 1.8;
  }

  // OSM splits short bridges from the ways on their banks. Complete their ramp profile before the connecting road.
  let dense = densified;
  if (first >= 0 && dense.length > 1) {
    const neededAtStart = Math.max(0, BRIDGE_RAMP - first);
    const neededAtEnd = Math.max(0, BRIDGE_RAMP - (dense.length - 1 - last));
    const extension = (a, b, count) => {
      const factor = 4.2 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      return Array.from({ length: count }, (_, i) => [a[0] - (b[0] - a[0]) * factor * (i + 1), a[1] - (b[1] - a[1]) * factor * (i + 1)]);
    };
    dense = [...extension(dense[0], dense[1], neededAtStart).reverse(), ...dense, ...extension(dense.at(-1), dense.at(-2), neededAtEnd)];
    first += neededAtStart;
    last += neededAtStart;
  }
  const heights = dense.map(([x, z]) => baseHeight(x, z));
  const lifts = new Float32Array(dense.length);
  if (first >= 0) {
    for (let i = first - BRIDGE_RAMP + 1; i < last + BRIDGE_RAMP; i++) {
      if (i >= first && i <= last) {
        const arch = 0.55 * Math.sin(Math.PI * (i - first) / Math.max(1, last - first));
        lifts[i] = Math.max(0, bridgeLevel + arch - heights[i]);
      } else {
        const offset = i < first ? first - i : i - last;
        const blend = 0.5 * (1 + Math.cos(Math.PI * offset / BRIDGE_RAMP));
        lifts[i] = blend * Math.max(0, bridgeLevel - heights[i]);
      }
    }
  }
  return { dense, lifts, heights, bridgeLevel, first, last };
}

function indexRoads(data, waters, baseHeight, bounds) {
  const index = createSpatialIndex();
  const junctions = createRoadJunctions();
  for (const road of data.roads) {
    if (road.type === 'motorway' || road.pts.length < 2) continue;
    const [minX, minZ, maxX, maxZ] = boundsOf(road.pts);
    if (maxX < bounds[0] || minX > bounds[2] || maxZ < bounds[1] || minZ > bounds[3]) continue;
    const waterNearby = waters.filter(({ outer }) => {
      const [wx, wz, sx, sz] = boundsOf(outer);
      return minX - 1 <= sx && maxX + 1 >= wx && minZ - 1 <= sz && maxZ + 1 >= wz;
    });
    const { dense: points, heights, lifts, first, last } = roadSurfaceSamples(road.pts, road, waterNearby, baseHeight);
    const isPath = isPedestrianRoad(road);
    const half = road.width / 2;
    const edge = half + (isPath ? 0 : sidewalkWidth(road.width));
    junctions.add(road, points, computeStripNormals(points), lifts);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const span = segment(a, b);
      if (!span.dx && !span.dz) continue;
      index.add(boundsOf([a, b], edge + 1.0), {
        ...span, half, edge, isPath, type: road.type, cityRoad: cityRoad(road),
        elevated: elevatedRoadSegment(lifts, i),
        previous: first >= 0 && i > 1 ? segment(points[i-2], a) : null,
        next: first >= 0 && i + 1 < points.length ? segment(b, points[i+1]) : null,
        bridge: first >= 0 && i > first - BRIDGE_RAMP && i <= last + BRIDGE_RAMP,
        startY: heights[i - 1] + lifts[i - 1], endY: heights[i] + lifts[i],
      });
    }
  }
  junctions.closeSeams();
  return { index, junctions };
}

function createLandmarkSurfaces(data, terrainHeight, addObstacle, addSurface, gateOpenings) {
  const info = data.landmarks || {};
  const doors = {};
  const bikeApproaches = {};
  const floor = (ring, height, walkOnly = false) => addSurface(ring, () => height, false, walkOnly);
  const steps = (basis, x, z, width, run, rise, count, y, yaw = 0) => {
    const stairFrame = frame(x, z, yaw);
    const ring = rectangle(...stairFrame.point(0, -run / 2), width, run, yaw).map(([u, v]) => basis.point(u, v));
    addSurface(ring, (a, b) => {
      const along = -stairFrame.local(...basis.local(a, b))[1];
      return y + rise * clamp(1 + Math.floor(along / run * count), 1, count) / count;
    }, true);
  };
  const world = frame(0, 0);
  const forLandmark = (id, apply) => {
    const item = info[id];
    if (item) apply(item, frame(item.cx, item.cz, item.rotY));
  };
  const localBox = (basis, x, z, w, d, yaw) => rectangle(x, z, w, d, yaw).map(([u, v]) => basis.point(u, v));
  const block = (basis, x, z, width, depth, yaw) => addObstacle(localBox(basis, x, z, width, depth, yaw));
  const line = (basis, a, b, thickness) => {
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
    block(basis, x, z, thickness, Math.hypot(b[0] - a[0], b[1] - a[1]), Math.atan2(b[0] - a[0], b[1] - a[1]));
  };
  forLandmark('duxia', (item, basis) => {
    const y = Math.max(terrainHeight(item.cx, item.cz + 45), terrainHeight(item.cx, item.cz - 30)) + 0.15;
    // Terrace perimeter, its curved east wing and recessed entrance follow buildDuxia.
    floor(TERRACE.map(([x, z]) => basis.point(x, z)), y + STAIR.rise + .08, true);
    steps(basis, STAIR.x, STAIR.start, STAIR.width, STAIR.run, STAIR.rise, STAIR.count, y);
    block(basis, -54.5, 1, 31, 94);
    block(basis, -1, 16.5, 30, 19.8);
    const east = Array.from({ length: 25 }, (_, i) => {
      const t = i / 24, u = 1 - t;
      return [16.5 * u ** 2 + 90 * u * t + 67 * t ** 2, 26 * u ** 2 + 103 * u * t + 42.5 * t ** 2];
    });
    addObstacle([...east, [64.5, -54.5], [21, -54.5], [15, -36]].map(([x, z]) => basis.point(x, z)));
    block(basis, -16.6, 40, 1.2, 20);
    block(basis, 31, 40, 1.2, 20);
    for (const x of STAIR.rails) block(basis, x, STAIR.start - STAIR.run / 2, .14, STAIR.run - .6);
    floor(APRON.map(([x, z]) => basis.point(x, z)), y + APRON_RISE);
    for (const [left, right, mid] of BIKE_RACKS) {
      block(basis, (left+right)/2, mid, right-left+.74, 7.17);
    }
    for (const side of [FLAG_SQUARE, QUAY]) {
      const bank = frame(side.x, side.z, side.yaw);
      floor(localBox(bank, 0, 0, side.w, side.d), grade(side, terrainHeight));
      if (side === FLAG_SQUARE) {
        block(bank, 0, 0, 4.9, 4.9);
        block(bank, 0, 3.2, 2.45, 1.6);
        for (const x of PANEL_X) block(bank, x, PANEL_Z, 8.34, .22);
        block(bank, 0, -4.06, 51.2, 1.58);
      } else {
        for (const x of PARK_X) block(bank, x, PARK_Z, 2.08, 4.56);
        block(bank, 0, 2.79, 51.2, 1.58);
      }
    }
    doors.duxia = basis.point(3.5, 28);
    bikeApproaches.duxia = basis.point(3.5, 63);
  });
  forLandmark('jingwen', (item, basis) => {
    const y = terrainHeight(item.cx, item.cz + 30) + 0.2;
    floor(localBox(basis, 8, 38, 128, 44), y + 0.4);
    steps(basis, 12, 65.5, 96, 8, 1.8, 8, y - 1.4);
    block(basis, -45, -3, 42, 41);
    block(basis, -7, 17, 24.8, 21.8);
    block(basis, 37.5, 4, 47, 37);
    block(basis, 37.1, 26.3, 48.2, 0.55);
    for (let x = -19.1; x <= 5.5; x += 4.8) {
      block(basis, x, 29.5, 0.75, 0.75);
      block(basis, x, 4.5, 0.75, 0.75);
    }
    doors.jingwen = basis.point(-7, 32.2);
  });
  const chuang = chuangSite(data, terrainHeight);
  if (chuang) {
    floor(PLAZA, chuang.y);
    addObstacle(chuang.base);
    for (const [x, z] of PITS) addObstacle(circle(x, z, 0.82));
    for (const [x, z] of BOLLARDS) addObstacle(circle(x, z, 0.15));
    doors.chuang = chuang.approach;
  }
  if (info.fang) {
    const { polys } = info.fang;
    const y = terrainHeight(-202, 558) + 0.1;
    for (const id of ['99814425', '187971157', '448965349']) addObstacle(polys[id]);
    floor(polys['187971155'], y + 6.28, true);
    const base = [-150.85 + 0.488 * 9.2, 541.3 - 0.873 * 9.2];
    const yaw = Math.atan2(0.488, -0.873);
    steps(world, ...base, 12.2, 9.2, 6.28, 22, y, yaw);
    const stairFrame = frame(...base, yaw);
    for (const x of [-6.4, -2, 2, 6.4]) block(stairFrame, x, -4.6, x ** 2 > 16 ? 0.52 : 0.13, 9.2);
    doors.fang = [-151.8, 543.5];
    bikeApproaches.fang = stairFrame.point(0, 2.5);
  }
  if (info.observatory) {
    const { x, z } = info.observatory;
    const basis = frame(x, z, -0.55);
    floor(circle(x, z, 28), terrainHeight(x, z) + 0.3);
    const crescent = [];
    for (let i = 0; i <= 18; i++) {
      const a = Math.PI * (0.12 + i / 18);
      crescent.push(basis.point(Math.cos(a) * 20.8, -Math.sin(a) * 20.8));
    }
    for (let i = 18; i >= 0; i--) {
      const a = Math.PI * (0.12 + i / 18);
      crescent.push(basis.point(Math.cos(a) * 5, -Math.sin(a) * 5));
    }
    addObstacle(crescent);
    addObstacle(circle(...basis.point(27, -14), 10.4));
    doors.observatory = basis.point(-11.3, 8.5);
  }
  if (info.historyMuseum) {
    const { x, z } = info.historyMuseum;
    const basis = frame(x, z, -0.32);
    block(basis, -22, -6, 24, 22, 0.65);
    block(basis, 4, 4, 28, 24, 0.65);
    block(basis, 25, -8, 20, 20, -0.2);
    doors.history = basis.point(4, 22.5);
  }
  if (info.xingyun) {
    const basis = frame(430, 391, 0.22);
    const y = terrainHeight(430, 391) + 0.15;
    block(basis, -50, 0, 5.2, 42);
    block(basis, 14, 0, 5.2, 42);
    block(basis, -18, -4.5, 58.2, 33.8);
    block(basis, 40, -4, 52, 36);
    block(basis, 30, 22, 46, 25.4);
    floor(localBox(basis, -18, 29, 76, 28), y + 0.17);
    floor(localBox(basis, 14, 37.5, 54, 16.5), y + 0.25);
    steps(basis, -76.5, 14, 38, 24, 4.2, 14, y, -Math.PI / 2);
    doors.xingyun = basis.point(22, 37);
  }
  forLandmark('canteen456', (item, basis) => {
    const y = terrainHeight(item.cx, item.cz) + 0.1;
    const outer = item.outerLocal.map(([x, z]) => basis.point(x, z));
    const lower = (x, z) => {
      const [u, v] = basis.local(x, z);
      // The ground-floor footprint extends beneath the walkable terrace.
      // Include the player's radius on the left-hand stair landing.
      return v >= 14.8 && v <= 34.7 && u >= -32.2 - WALK_RADIUS && u <= 32.2;
    };
    addObstacle(outer, [], lower);
    block(basis, -13.3, -4.5, 37.8, 38.7);
    block(basis, 18.7, 5.5, 27, 38.7);
    block(basis, 13.5, 13, 18, 1.4);
    floor(localBox(basis, -3, 32, 82, 22), y + 0.17);
    floor(localBox(basis, 0, 24, 64.5, 20.2), y + 4.66, true);
    floor(localBox(basis, -26.8, 31.6, 10.8, 6.2), y + 4.66, true);
    steps(basis, 4, 42.5, 16, 8.5, 4.5, 18, y + 0.12);
    steps(basis, -39.7, 22, 7.6, 7.5, 4.5, 16, y + 0.12, -Math.PI / 2);
    for (const x of [-4.45, 0, 4, 8, 12.45]) block(basis, x, 38.25, x < -4 || x > 12 ? 0.65 : 0.12, 8.25);
    for (const [a, b] of [
      [[-21.4, 34], [-4.3, 34]], [[12.3, 34], [32.1, 34]], [[-32.1, 34.6], [-21.4, 34.6]],
      [[32.1, 34], [32.1, 14.8]], [[-32.1, 34.6], [-32.1, 25.8]], [[-32.1, 18.2], [-32.1, 14.8]],
    ]) line(basis, a, b, 0.15);
    doors.canteen456 = basis.point(-.8, 17.2);
    bikeApproaches.canteen456 = basis.point(6, 44.7);
  });
  forLandmark('swimmingPool', (item, basis) => {
    addObstacle(item.outerLocal.map(([x, z]) => basis.point(x, z)), item.innersLocal.map((ring) => ring.map(([x, z]) => basis.point(x, z))));
    doors.swimming = basis.point(-12.5, 25.5);
  });
  forLandmark('adminNorth', (item, basis) => {
    const y = terrainHeight(item.cx, item.cz) + 0.1;
    floor(localBox(basis, 0, 22, 48, 68), y + 0.09);
    for (const x of [-20.9, 20.9]) block(basis, x, 0, 29.4, 18.8);
    for (const x of [-13.3, -4.6, 4.6, 13.3]) block(basis, x, 28.5, 2.4, 2.8);
    for (const x of [-19.6, 19.6]) block(basis, x, 34.3, 7.8, 3.2);
    doors.adminNorth = basis.point(0, 12);
  });

  if (info.southGateWings) {
    const south = frame(240, 846.5, 0.16);
    const y = terrainHeight(240, 846.5) + 0.12;
    for (const wing of Object.values(info.southGateWings)) addObstacle(wing);
    block(south, 0, 5.4, 32.4, 8.3);
    block(south, 0, 47, 30.8, 13.2);
    block(south, 0, -1.6, 24, 0.9);
    block(south, 0, -18.8, 24, 0.9);
    for (const x of [-23.8, 23.8]) block(south, x, 2, 2.2, 2.2);
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 10; i++) block(south, sign * 15.6, 12.5 + i * 2.65, 0.44, 0.44);
      for (const z of [15, 22.5, 30, 37.5]) block(south, sign * 31.8, z, 1.75, 1.75);
    }
    floor(localBox(south, 0, 24.6, 33.6, 28.8), y + 0.28);
    floor(localBox(south, 0, -10, 32.6, 23), y + 0.16);
    gateOpenings.push(localBox(south, 0, 11, 52, 59));
    doors.southgate = south.point(0, 28);

    const west = frame(-635, 27, -Math.PI / 2 - 0.12);
    const westY = terrainHeight(-635, 27) + 0.15;
    for (const x of [-12.22, -5.1, 5.1, 12.22]) block(west, x, 0, x ** 2 > 100 ? 3.25 : 2.25, 5);
    for (const x of [-19, 19]) block(west, x, 0, 10.9, 1.05);
    floor(localBox(west, 0, 0, 27, 11), westY + 0.16);
    gateOpenings.push(localBox(west, 0, 5, 42, 44));
    doors.westgate = west.point(0, -6.5);
  }

  if (info.duxia) {
    const squareY = terrainHeight(192, 550) + 0.26;
    floor([[168.9, 517.2], [179.9, 586.2], [215.6, 580.5], [205.2, 511.7]], squareY);
    floor(rectangle(192.6, 551.8, 6.4, 65, 0.155), squareY + 0.06);
    for (const [x, z] of [[178.3, 522.2], [198.1, 519.3]]) {
      addObstacle(rectangle(x, z, 14.6, 6.1, 0.155));
    }
    addObstacle(rectangle(195, 565.4, 3.73, 3.73, 0.155));
    doors.ding = frame(195, 565.4, 0.155).point(1.4, 4.85);
    for (const [x, z] of [[186.2, 516.5], [190, 515.9]]) addObstacle(circle(x, z, 0.45, 10));
    doors.eryuan = [190, 542];
    const pavilionY = terrainHeight(-444, -74) + 0.08;
    floor(circle(-444, -74, 5.6, 6), pavilionY + 0.61);
    floor(circle(-444, -74, 5.2, 6), pavilionY + 0.72);
    const postRing = circle(-444, -74, 4.1, 6).map(([x, z]) => frame(-444, -74, -Math.PI / 6).point(x + 444, z + 74));
    for (let i = 0; i < postRing.length; i++) {
      const [x, z] = postRing[i];
      addObstacle(circle(x, z, 0.32, 9));
      if (i !== 1) line(world, postRing[i], postRing[(i + 1) % postRing.length], 0.18);
    }
    doors.xiangxuehai = [-444, -66];
  }
  return { doors, bikeApproaches };
}

export const eyeHeight = (mode) => mode === 'bike' ? 1.82 : 1.68;

export function createMobility({ data, sampler, landmarks = [], trunks = [], flightVolumes = [] }) {
  const boundary = data.boundary;
  const routeBounds = boundsOf(boundary, 44);
  const flightBounds = boundsOf(boundary, 650);
  const boundaryEdges = createSpatialIndex();
  const obstacles = createSpatialIndex();
  // Tree trunks and lamp posts use the same circles for walking, cycling
  // and worker-planned routes. The canopy remains passable.
  const posts = createSpatialIndex();
  for (const [x, z, r] of trunks) {
    const margin = r + Math.max(BIKE_RADIUS, WALK_RADIUS);
    posts.add([x - margin, z - margin, x + margin, z + margin], { x, z, r });
  }
  const waters = createSpatialIndex();
  const surfaces = createSpatialIndex();
  const gateOpenings = [];
  const classifyCells = new Map();
  const roadsWithBridges = (data.waters || []).filter(({ outer }) =>
    pip(...centroid(outer), boundary) || outer.filter(([x, z]) => pip(x, z, boundary)).length >= Math.ceil(outer.length * 0.3));

  for (let i = 0; i < boundary.length; i++) {
    const a = boundary[i], b = boundary[(i + 1) % boundary.length];
    boundaryEdges.add(boundsOf([a, b], 1), segment(a, b));
  }
  function insertShape(index, outer, inners, extra) {
    if (!outer || outer.length < 3) return;
    const bounds = boundsOf(outer);
    index.add(boundsOf(outer, 1), { outer, inners, bounds, edges: [outer, ...inners].flatMap(edgesOf), ...extra });
  }
  const addObstacle = (outer, inners = [], opening = null) => insertShape(obstacles, outer, inners, { opening });
  const addSurface = (outer, height, stairs = false, walkOnly = false) => insertShape(surfaces, outer, [], { height, stairs, walkOnly });
  for (const building of data.buildings || []) addObstacle(building.outer, building.inners || []);
  for (const water of roadsWithBridges) insertShape(waters, water.outer, water.inners || [], { level: water.level });

  function terrainHeight(x, z) {
    let y = sampler.rawHeight ? sampler.rawHeight(x, z) : sampler.height(x, z);
    for (const water of waters.at(x, z) || []) {
      if (pipAnyHole(x, z, water.outer, water.inners)) y = Math.min(y, water.level - 1.6);
    }
    return y;
  }
  function inBoundary(x, z, edges) {
    if (edges) return pip(x, z, boundary);
    const ix = Math.floor(x / CELL_SIZE), iz = Math.floor(z / CELL_SIZE);
    const key = ix * 8192 + iz;
    if (!classifyCells.has(key)) classifyCells.set(key, pip((ix + 0.5) * CELL_SIZE, (iz + 0.5) * CELL_SIZE, boundary));
    return classifyCells.get(key);
  }

  const outerHeight = makeWorldHeightFn(boundary, terrainHeight);
  const terrainAt = (x, z) => inBoundary(x, z, boundaryEdges.at(x, z)) ? terrainHeight(x, z) : outerHeight(x, z);
  const { index: roads, junctions } = indexRoads(data, roadsWithBridges, terrainAt, routeBounds);
  const { doors, bikeApproaches } = createLandmarkSurfaces(data, terrainHeight, addObstacle, addSurface, gateOpenings);
  for (const { meta } of landmarks) {
    if (!doors[meta.id] && meta.anchor) doors[meta.id] = [meta.anchor.x, meta.anchor.z];
  }
  if (data.waters?.some(({ name }) => name === '藜照湖')) doors.lake = [321, 403];
  const stadium = data.stadiums?.find(({ name }) => name === '炜华体育场');
  if (stadium) {
    doors.weihua = [-63, 639];
    addSurface(stadium.outer, (x, z) => terrainHeight(x, z) + 0.36);
  }

  // These gates open into bounded forecourts. The rest of the perimeter is fenced.
  function allowedByBoundary(x, z, radius) {
    const nearby = boundaryEdges.at(x, z);
    if (inBoundary(x, z, nearby) && (!nearby || !nearby.some((edge) => distanceSq(x, z, edge) < (radius + 0.2) ** 2))) return true;
    return gateOpenings.some((opening) => pip(x, z, opening));
  }

  function groundAndCost(x, z, mode, testCollision) {
    const bike = mode === 'bike';
    const radius = bike ? BIKE_RADIUS : WALK_RADIUS;
    if (testCollision) {
      if (!allowedByBoundary(x, z, radius)) return null;
      for (const trunk of posts.at(x, z) || []) {
        if ((trunk.x-x)**2+(trunk.z-z)**2<(trunk.r+radius)**2) return null;
      }
      for (const shape of obstacles.at(x, z) || []) {
        if (!shape.opening?.(x, z) && nearPolygon(x, z, shape, radius)) return null;
      }
    }
    const baseY = terrainAt(x, z);
    let y = baseY, cost = bike ? 3.4 : 2.55;
    let onBridge = false;
    let onSteps = false;
    let onStreet = false;
    let onPavement = false;
    for (const road of roads.at(x, z) || []) {
      const rawT = fraction(x, z, road);
      // On the outside of a curved bridge, projections can lie beyond the
      // end of one span AND before the start of the next. Fill just this
      // wedge at their shared endpoint, never extend the ramp along travel.
      if (road.bridge) {
        if (rawT < 0 && (!road.previous || fraction(x, z, road.previous) < 1)) continue;
        if (rawT > 1 && (!road.next || fraction(x, z, road.next) > 0)) continue;
      }
      const t = clamp(rawT, 0, 1);
      const distSq = distanceSq(x, z, road, t);
      if (distSq > road.edge ** 2) continue;
      const onSidewalk = !road.isPath && distSq > road.half ** 2;
      if (!road.elevated && (road.isPath || onSidewalk) && junctions.covers(x, z)) continue;
      const bridgeWidth = road.isPath ? road.edge : road.half;
      if (road.bridge && bridgeWidth > radius && distSq <= (bridgeWidth - radius) ** 2) onBridge = true;
      const roadBase = road.bridge ? road.startY + (road.endY - road.startY) * t : baseY;
      y = Math.max(y, roadBase + (road.isPath ? 0.36 : onSidewalk ? 0.48 : 0.34));
      if (road.type === 'steps') {
        onSteps = true;
        cost = Math.min(cost, 1.15);
      } else if (!road.cityRoad) {
        onStreet = true;
        if (bike) cost = Math.min(cost, road.type === 'cycleway' ? 1 : road.isPath ? 1.44 : onSidewalk ? 1.3 : 1.04);
        else cost = Math.min(cost, road.isPath ? 1 : onSidewalk ? 1.04 : 1.14);
      }
    }
    if (testCollision && !onBridge) {
      for (const water of waters.at(x, z) || []) {
        if (nearPolygon(x, z, water, radius + 0.18)) return null;
      }
    }
    for (const surface of surfaces.at(x, z) || []) {
      if (!pip(x, z, surface.outer)) continue;
      const height = surface.height(x, z);
      if (bike && testCollision && (surface.stairs || surface.walkOnly) && height >= y - 0.04) return null;
      if (surface.stairs && height >= y - 0.04) cost = Math.min(cost, 1.12);
      if (!surface.stairs) {
        onPavement = true;
        cost = Math.min(cost, bike ? 1.45 : 1.11);
      }
      y = Math.max(y, height);
    }
    if (bike && onSteps && !onStreet && !onPavement && testCollision) return null;
    return { y, cost };
  }

  const ground = (x, z) => groundAndCost(x, z, 'walk', false).y;
  function blocked(x, z, mode = 'walk') {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return true;
    if (mode === 'fly') return x < flightBounds[0] || z < flightBounds[1] || x > flightBounds[2] || z > flightBounds[3];
    return !groundAndCost(x, z, mode, true);
  }

  function nearestAllowed(x, z, mode, maxRadius) {
    if (!blocked(x, z, mode)) return [x, z];
    for (let radius = 0.6; radius <= maxRadius; radius *= 1.32) {
      const count = Math.max(12, Math.ceil(Math.PI * Math.min(radius, 35)));
      for (let i = 0; i < count; i++) {
        const theta = Math.PI * 2 * i / count;
        const nx = x + Math.cos(theta) * radius, nz = z + Math.sin(theta) * radius;
        if (!blocked(nx, nz, mode)) return [nx, nz];
      }
    }
    return null;
  }

  const spawnPoint = doors.southgate || centroid(boundary);
  const spawn = nearestAllowed(...spawnPoint, 'walk', 180) || boundary[0].slice();
  const byId = new Map();
  for (const [id, point] of Object.entries(doors)) byId.set(id.toLowerCase(), nearestAllowed(...point, 'walk', 26));
  for (const [alias, id] of [['historymuseum', 'history'], ['swimmingpool', 'swimming'], ['lizhaolake', 'lake'], ['weihuastadium', 'weihua']]) {
    if (byId.has(id)) byId.set(alias, byId.get(id));
  }
  function destination(id) { return byId.get(String(id).toLowerCase())?.slice() ?? null; }

  function snap(x, z, mode = 'walk') {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return spawn.slice();
    if (mode === 'fly') return [clamp(x, flightBounds[0], flightBounds[2]), clamp(z, flightBounds[1], flightBounds[3])];
    if (mode === 'bike' && blocked(x, z, mode)) {
      for (const [id, approachPoint] of Object.entries(bikeApproaches)) {
        if (distanceToEntrance(x, z, id) < 14) {
          const approach = nearestAllowed(...approachPoint, mode, 16);
          if (approach) return approach;
        }
      }
    }
    const nx = clamp(x, routeBounds[0], routeBounds[2]), nz = clamp(z, routeBounds[1], routeBounds[3]);
    return nearestAllowed(nx, nz, mode, 180) || spawn.slice();
  }

  function distanceToEntrance(x, z, id) {
    const entrance = byId.get(id);
    return entrance ? Math.hypot(x - entrance[0], z - entrance[1]) : Infinity;
  }

  function compatibleHeight(a, b, mode) {
    // Both routines substep at <= SAMPLE_SPACING. The maximum kerb rise must
    // be the same for a planned sample and a single 240 Hz movement frame.
    return Math.abs(a - b) <= (mode === 'bike' ? 0.485 : 0.50);
  }

  function segmentCost(from, to, mode = 'walk') {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.max(1, Math.ceil(distance / SAMPLE_SPACING));
    const delta = distance / steps;
    let previous = groundAndCost(from[0], from[1], mode, true);
    if (!previous) return Infinity;
    let cost = previous.cost * 0.5;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = from[0] + (to[0] - from[0]) * t, z = from[1] + (to[1] - from[1]) * t;
      const sample = groundAndCost(x, z, mode, true);
      if (!sample || !compatibleHeight(previous.y, sample.y, mode)) return Infinity;
      cost += sample.cost * (i === steps ? 0.5 : 1);
      previous = sample;
    }
    return cost * delta;
  }

  const grids = new Map();
  function route(from, to, mode = 'walk') {
    if (![from, to].every((point) => point?.length === 2 && point.every(Number.isFinite))) return [];
    if (mode === 'fly') return [snap(...from, mode), snap(...to, mode)];
    const start = snap(...from, mode);
    let finish = to;
    if (mode === 'bike') {
      for (const [id, approach] of Object.entries(bikeApproaches)) {
        if (distanceToEntrance(...to, id) < 1.2) finish = approach;
      }
    }
    finish = snap(...finish, mode);
    for (const spacing of [3.6, 2.1]) {
      const id = `${mode}${spacing}`;
      if (!grids.has(id)) {
        grids.set(id, createRouteGrid(routeBounds, spacing,
          (x, z) => groundAndCost(x, z, mode, true)?.cost,
          (a, b) => segmentCost(a, b, mode)));
      }
      const result = grids.get(id)(start, finish);
      if (result.length) return result;
    }
    return [];
  }

  const movement = new WeakMap();
  const inputAxis = (key) => clamp(Number(key) || 0, -1, 1);
  const approach = (value, goal, delta) => value + clamp(goal - value, -delta, delta);
  let flightSafety;

  function flightFloor(x, z) {
    let base = ground(x, z);
    for (const water of waters.at(x, z) || []) {
      if (pipAnyHole(x, z, water.outer, water.inners)) base = Math.max(base, water.level);
    }
    return base + eyeHeight('fly');
  }

  function prepareFlight(state) {
    flightSafety ??= createFlightSafety(campusFlightVolumes(data, terrainHeight, flightVolumes));
    if (blocked(state.x, state.z, 'fly')) [state.x, state.z] = snap(state.x, state.z, 'fly');
    const floor = flightFloor(state.x, state.z);
    state.y = clamp(Number.isFinite(state.y) ? state.y : floor + 1.32, floor, 650);
    flightSafety.recover(state);
    return state;
  }

  function stepFlight(state, input, forward, right, up, time) {
    prepareFlight(state);
    const { x, y, z } = state;
    const speed = input.sprint ? 72 : 25;
    const horizontal = forward * Math.cos(state.pitch);
    const vx = horizontal * Math.sin(state.yaw) + right * Math.cos(state.yaw);
    const vz = -horizontal * Math.cos(state.yaw) + right * Math.sin(state.yaw);
    const vy = forward * Math.sin(state.pitch) + up;
    const distance = speed * time / Math.max(1, Math.hypot(vx, vy, vz));
    const [tx, tz] = snap(x + vx * distance, z + vz * distance, 'fly');
    const ty = clamp(y + vy * distance, flightFloor(x, z), 650);
    flightSafety.move(state, tx - x, ty - y, tz - z);
    const floor = flightFloor(state.x, state.z);
    if (state.y < floor) flightSafety.move(state, 0, floor - state.y, 0);
    state.speed = Math.hypot(state.x - x, state.y - y, state.z - z) / time;
    return state;
  }

  function step(state, input = {}, dt, mode = 'walk') {
    if (!Number.isFinite(dt) || dt <= 0) return state;
    const time = Math.min(dt, 0.1);
    if (blocked(state.x, state.z, mode)) [state.x, state.z] = snap(state.x, state.z, mode);
    if (!Number.isFinite(state.yaw)) state.yaw = 0;
    if (!Number.isFinite(state.pitch)) state.pitch = 0;
    const forward = inputAxis(input.forward), right = inputAxis(input.right), up = inputAxis(input.up);
    const normal = Math.max(1, Math.hypot(forward, right));
    let dx, dz;
    const previous = movement.get(state);
    const motion = previous?.mode === mode ? previous : { mode, direction: 1, steer: 0 };
    movement.set(state, motion);

    if (mode === 'fly') return stepFlight(state, input, forward, right, up, time);

    let speed;
    if (mode === 'bike') {
      const velocity = previous?.mode === 'bike' ? (Number(state.speed) || 0) * motion.direction : 0;
      const target = input.brake ? 0 : forward * (forward < 0 ? 2.5 : input.sprint ? 11.5 : 8.2);
      const rate = input.brake ? 13 : Math.abs(forward) > 0.02 ? 4.4 : 0.82;
      const nextVelocity = approach(velocity, target, rate * time);
      motion.direction = Math.sign(nextVelocity) || 1;
      motion.steer = approach(motion.steer, right, time * 5.6);
      const steeringRate = Math.min(0.64 + Math.abs(nextVelocity) * 0.22, 1.95);
      if (Math.abs(nextVelocity) > 0.06) state.yaw += motion.steer * steeringRate * motion.direction * time;
      speed = Math.abs(nextVelocity);
      dx = Math.sin(state.yaw) * nextVelocity * time;
      dz = -Math.cos(state.yaw) * nextVelocity * time;
    } else {
      speed = input.sprint ? 5.15 : 2.65;
      dx = (forward * Math.sin(state.yaw) + right * Math.cos(state.yaw)) * speed * time / normal;
      dz = (-forward * Math.cos(state.yaw) + right * Math.sin(state.yaw)) * speed * time / normal;
    }

    const startX = state.x, startZ = state.z;
    const substeps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SAMPLE_SPACING));
    const deltaX = dx / substeps, deltaZ = dz / substeps;
    let y = ground(state.x, state.z);
    const tryDirection = (mx, mz) => {
      if (!mx && !mz) return false;
      const x = state.x + mx, z = state.z + mz;
      const next = groundAndCost(x, z, mode, true);
      if (!next || !compatibleHeight(y, next.y, mode)) return false;
      state.x = x;
      state.z = z;
      y = next.y;
      return true;
    };
    for (let i = 0; i < substeps; i++) {
      if (!tryDirection(deltaX, deltaZ)) {
        const moved = Math.abs(deltaX) >= Math.abs(deltaZ)
          ? tryDirection(deltaX, 0) || tryDirection(0, deltaZ)
          : tryDirection(0, deltaZ) || tryDirection(deltaX, 0);
        if (!moved) break;
      }
    }
    state.y = y + eyeHeight(mode);
    const actualSpeed = Math.hypot(state.x - startX, state.z - startZ) / time;
    state.speed = mode === 'bike' && actualSpeed >= speed - 0.01 ? speed : actualSpeed;
    return state;
  }

  return { ground, blocked, snap, destination, route, step, prepareFlight, spawn: spawn.slice(), eyeHeight,
    canTraverse: (from, to, mode = 'walk') => Number.isFinite(segmentCost(from, to, mode)) };
}
