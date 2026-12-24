const PATH_TYPES = new Set(['footway', 'path', 'steps', 'cycleway', 'track', 'pedestrian']);
const CELL = 16;
const EPSILON = 1e-6;

export const isPedestrianRoad = ({ type }) => PATH_TYPES.has(type);
export const sidewalkWidth = (width) => width >= 18 ? 2.2 : 1.55;
export const elevatedRoadSegment = (lifts, end) => Math.max(lifts[end - 1], lifts[end]) > 0.09;

export function computeStripNormals(points) {
  return points.map((_, i) => {
    const [ax, az] = points[Math.max(0, i - 1)], [bx, bz] = points[Math.min(points.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    return [(bz - az) / length, (ax - bx) / length];
  });
}

function bounds(points) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX, minZ, maxX, maxZ];
}

function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i], [nx, nz] = points[(i + 1) % points.length];
    area += x * nz - z * nx;
  }
  return area / 2;
}

const key = (x, z) => x * 8192 + z;
const cell = (value) => Math.floor(value / CELL);

function inside(edge, [x, z]) { return edge.nx * (x - edge.x) + edge.nz * (z - edge.z); }

function convexArea(roadId, ring) {
  const area = signedArea(ring);
  if (Math.abs(area) < EPSILON) return null;
  const winding = Math.sign(area);
  const edges = [];
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const length = Math.hypot(bx - x, bz - z);
    if (length > EPSILON) edges.push({ x, z, nx: (z - bz) * winding / length, nz: (bx - x) * winding / length });
  }
  return { roadId, bounds: bounds(ring), edges };
}

export function createRoadJunctions() {
  const cells = new Map();
  const ends = new Map();

  function register(area) {
    if (!area) return;
    const [minX, minZ, maxX, maxZ] = area.bounds;
    for (let z = cell(minZ); z <= cell(maxZ); z++) {
      for (let x = cell(minX); x <= cell(maxX); x++) {
        const id = key(x, z);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(area);
      }
    }
  }

  function add(road, points, normals, lifts) {
    if (isPedestrianRoad(road) || road.type === 'motorway') return;
    const half = road.width * 0.5;
    const edgePoint = (i, sign) => [points[i][0] + normals[i][0] * half * sign,
      points[i][1] + normals[i][1] * half * sign];
    for (const [i, neighbor] of [[0, 1], [points.length - 1, points.length - 2]]) {
      if (elevatedRoadSegment(lifts, Math.max(i, neighbor))) continue;
      const center = points[i];
      const dx = points[neighbor][0] - center[0], dz = points[neighbor][1] - center[1];
      const length = Math.hypot(dx, dz);
      if (length < EPSILON) continue;
      const id = center.map((value) => Math.round(value * 10000)).join(',');
      if (!ends.has(id)) ends.set(id, []);
      ends.get(id).push({ roadId: road.id, center, dx: dx / length, dz: dz / length, side: [edgePoint(i, 1), edgePoint(i, -1)] });
    }
    function addSpan(first, last) {
      const ring = [edgePoint(first, 1), edgePoint(first, -1), edgePoint(last, -1), edgePoint(last, 1)];
      const area = convexArea(road.id, ring);
      if (area && area.edges.every((edge) => ring.every((point) => inside(edge, point) >= -EPSILON))) register(area);
      else {
        register(convexArea(road.id, [ring[0], ring[1], ring[2]]));
        register(convexArea(road.id, [ring[0], ring[2], ring[3]]));
      }
    }
    let first = 0;
    for (let i = 1; i < points.length; i++) {
      if (elevatedRoadSegment(lifts, i)) { first = i; continue; }
      const [ax, az] = points[first], [bx, bz] = points[i];
      const [nx, nz] = normals[first];
      const next = points[i + 1];
      const keepStraight = next && !elevatedRoadSegment(lifts, i + 1) && Math.hypot(bx - ax, bz - az) < 56 &&
        Math.abs(nx * (next[0] - ax) + nz * (next[1] - az)) < EPSILON &&
        Math.hypot(normals[i][0] - nx, normals[i][1] - nz) < EPSILON &&
        Math.hypot(normals[i + 1][0] - nx, normals[i + 1][1] - nz) < EPSILON;
      if (!keepStraight) { addSpan(first, i); first = i; }
    }
  }

  function overlapping(points, roadId) {
    const [minX, minZ, maxX, maxZ] = bounds(points);
    let result;
    for (let z = cell(minZ); z <= cell(maxZ); z++) {
      for (let x = cell(minX); x <= cell(maxX); x++) {
        for (const area of cells.get(key(x, z)) || []) {
          if (area.roadId === roadId) continue;
          const [ax, az, bx, bz] = area.bounds;
          if (maxX < ax || minX > bx || maxZ < az || minZ > bz) continue;
          if (!result) result = new Set();
          result.add(area);
        }
      }
    }
    return result ? [...result] : [];
  }

  function covers(x, z, roadId) {
    for (const area of cells.get(key(cell(x), cell(z))) || []) {
      if (area.roadId === roadId) continue;
      const [ax, az, bx, bz] = area.bounds;
      if (x < ax || x > bx || z < az || z > bz) continue;
      if (area.edges.every((edge) => edge.nx * (x - edge.x) + edge.nz * (z - edge.z) >= -EPSILON)) return true;
    }
    return false;
  }

  function closeSeams() {
    const seams = [];
    for (const connections of ends.values()) {
      for (let i = 0; i < connections.length; i++) {
        const a = connections[i];
        for (let j = i + 1; j < connections.length; j++) {
          const b = connections[j];
          if (a.roadId === b.roadId || a.dx * b.dx + a.dz * b.dz > -0.79) continue;
          const [x, z] = a.center;
          const [ax, az] = a.side[0], [bx, bz] = b.side[0];
          const matched = (ax - x) * (bx - x) + (az - z) * (bz - z) > 0 ? b.side : [b.side[1], b.side[0]];
          for (let side = 0; side < 2; side++) {
            const gap = [a.center, a.side[side], matched[side]];
            if (Math.abs(signedArea(gap)) < 0.006) continue;
            for (const piece of outsideCarriageways(gap, overlapping(gap))) {
              seams.push(piece);
              register(convexArea(null, piece));
            }
          }
        }
      }
    }
    ends.clear();
    return seams;
  }

  return { add, overlapping, covers, closeSeams };
}

const interpolate = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);

function split(polygon, edge) {
  const included = [], excluded = [];
  const append = (points, point) => {
    const last = points.at(-1);
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > EPSILON) points.push(point);
  };
  let a = polygon.at(-1), d = inside(edge, a);
  for (const b of polygon) {
    const next = inside(edge, b);
    if ((d > 0) !== (next > 0)) {
      const cross = interpolate(a, b, d / (d - next));
      append(included, cross);
      append(excluded, cross);
    }
    if (next >= 0) append(included, b);
    if (next <= 0) append(excluded, b);
    a = b;
    d = next;
  }
  for (const points of [included, excluded]) {
    if (points.length > 1 && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) <= EPSILON) points.pop();
  }
  return [included, excluded];
}

function subtract(polygon, area) {
  const outside = [];
  let clip = polygon;
  for (const edge of area.edges) {
    const [included, excluded] = split(clip, edge);
    if (included.length < 3 || Math.abs(signedArea(included)) <= EPSILON) return [polygon];
    if (excluded.length >= 3 && Math.abs(signedArea(excluded)) > EPSILON) outside.push(excluded);
    clip = included;
  }
  return outside;
}

// Vertices begin with XZ. Height and UV components are interpolated at each cut.
export function outsideCarriageways(polygon, areas) {
  let portions = [polygon];
  for (const area of areas) {
    portions = portions.flatMap((portion) => subtract(portion, area));
    if (!portions.length) break;
  }
  return portions;
}

export function uncoveredEdge(a, b, areas) {
  let runs = [[0, 1]];
  for (const area of areas) {
    let first = 0, last = 1;
    for (const edge of area.edges) {
      const start = inside(edge, a), end = inside(edge, b);
      if (start <= EPSILON && end <= EPSILON) { first = 1; last = 0; break; }
      if (start >= EPSILON && end >= EPSILON) continue;
      const t = (EPSILON - start) / (end - start);
      if (start < end) first = Math.max(first, t);
      else last = Math.min(last, t);
    }
    if (last - first <= EPSILON) continue;
    runs = runs.flatMap(([from, to]) => {
      if (last <= from + EPSILON || first >= to - EPSILON) return [[from, to]];
      const pieces = [];
      if (first > from + EPSILON) pieces.push([from, first]);
      if (last < to - EPSILON) pieces.push([last, to]);
      return pieces;
    });
    if (!runs.length) break;
  }
  return runs;
}
