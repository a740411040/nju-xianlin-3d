import * as THREE from 'three';
import { buildLibrarySquare } from './librarySquare.js';
import { buildForecourt } from './forecourt.js';
import { createArchitecture } from './architecture.js';
import { BRIDGE_RAMP, roadSurfaceSamples } from './mobility.js';
import {
  computeStripNormals, createRoadJunctions, elevatedRoadSegment, isPedestrianRoad,
  outsideCarriageways, sidewalkWidth, uncoveredEdge,
} from './roadJunctions.js';
import {
  greyBrickPBR, windowGlassPBR, dormBalconyGlassPBR, leafClusterTexture, barkPBR,
  grassPBR, asphaltPBR, sidewalkPBR, buildLampBodyGeometry, buildLampLensGeometry,
  buildFoliageCrownGeometry, buildTreeTrunkBranchesGeometry, buildShrubClusterGeometry,
  shrubLeafMaterial,
} from './pbr.js';
import {
  pip, pipAnyHole, signedArea, centroid, flatPolygonGeometry, mergeSafe,
  applyMeterUVs, insetPolygon, pointToSegmentDist, mulberry32, parapetGeo,
} from './utils.js';
import {
  makeWorldHeightFn, buildOuterWorldTerrain, buildContextSkyline, buildPerimeterFence,
} from './environment.js';
import { buildCampusProps } from './props.js';

// Min-area oriented bounding box in XZ: local +u along long axis.
export function computeOBB(poly) {
  let cx = 0;
  let cz = 0;
  for (const [x, z] of poly) { cx += x; cz += z; }
  cx /= poly.length;
  cz /= poly.length;
  let best = null;
  for (let deg = 0; deg < 90; deg += 2) {
    const th = (deg * Math.PI) / 180;
    const c = Math.cos(th);
    const s = Math.sin(th);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of poly) {
      const dx = x - cx;
      const dz = z - cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, th, u0, u1, v0, v1 };
  }
  for (let d = -20; d <= 20; d++) {
    const th = best.th + (d * 0.05 * Math.PI) / 180;
    const c = Math.cos(th);
    const s = Math.sin(th);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const [x, z] of poly) {
      const dx = x - cx;
      const dz = z - cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < best.area) best = { area, th, u0, u1, v0, v1 };
  }
  let { th, u0, u1, v0, v1 } = best;
  let len = u1 - u0;
  let wid = v1 - v0;
  if (wid > len) {
    th += Math.PI / 2;
    const tmp = wid;
    wid = len;
    len = tmp;
    const c = Math.cos(th);
    const s = Math.sin(th);
    let nu0 = Infinity;
    let nu1 = -Infinity;
    let nv0 = Infinity;
    let nv1 = -Infinity;
    for (const [x, z] of poly) {
      const dx = x - cx;
      const dz = z - cz;
      const u = dx * c + dz * s;
      const v = -dx * s + dz * c;
      nu0 = Math.min(nu0, u);
      nu1 = Math.max(nu1, u);
      nv0 = Math.min(nv0, v);
      nv1 = Math.max(nv1, v);
    }
    u0 = nu0;
    u1 = nu1;
    v0 = nv0;
    v1 = nv1;
  }
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const ocx = cx + um * c - vm * s;
  const ocz = cz + um * s + vm * c;
  const rotY = -th;
  return { cx: ocx, cz: ocz, th, c, s, cosY: Math.cos(rotY), sinY: Math.sin(rotY), rotY, u0, u1, v0, v1, len: u1 - u0, wid: v1 - v0 };
}

function obbLocalToWorld(obb, u, v) {
  return [obb.cx + u * obb.c - v * obb.s, obb.cz + u * obb.s + v * obb.c];
}

function conformingPolyGeo(outer, inners, surfH, offsetY, maxEdge = 16, uvMode = 'obb', uvScaleU = 1, uvScaleV = 1) {
  const cleanOuter = outer.map(([x, z]) => new THREE.Vector2(x, z));
  const cleanHoles = (inners || []).filter(h => h.length >= 3).map(h => h.map(([x, z]) => new THREE.Vector2(x, z)));
  const tris = THREE.ShapeUtils.triangulateShape(cleanOuter, cleanHoles);
  const allPts = [...cleanOuter, ...cleanHoles.flat()];
  let polys = tris.map(([a, b, c]) => [[allPts[a].x, allPts[a].y], [allPts[b].x, allPts[b].y], [allPts[c].x, allPts[c].y]]);

  for (let iter = 0; iter < 5; iter++) {
    const next = [];
    let splitAny = false;
    for (const tri of polys) {
      const d0 = Math.hypot(tri[0][0] - tri[1][0], tri[0][1] - tri[1][1]);
      const d1 = Math.hypot(tri[1][0] - tri[2][0], tri[1][1] - tri[2][1]);
      const d2 = Math.hypot(tri[2][0] - tri[0][0], tri[2][1] - tri[0][1]);
      if (Math.max(d0, d1, d2) > maxEdge) {
        splitAny = true;
        const m01 = [(tri[0][0] + tri[1][0]) / 2, (tri[0][1] + tri[1][1]) / 2];
        const m12 = [(tri[1][0] + tri[2][0]) / 2, (tri[1][1] + tri[2][1]) / 2];
        const m20 = [(tri[2][0] + tri[0][0]) / 2, (tri[2][1] + tri[0][1]) / 2];
        next.push([tri[0], m01, m20], [m01, tri[1], m12], [m20, m12, tri[2]], [m01, m12, m20]);
      } else {
        next.push(tri);
      }
    }
    polys = next;
    if (!splitAny) break;
  }

  const obb = (uvMode === 'obb' || uvMode === 'obb_rot90') ? computeOBB(outer) : null;
  const pos = [];
  const uv = [];
  for (const tri of polys) {
    const [a, b, c] = tri;
    const crossY = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    const ordered = crossY > 0 ? [a, b, c] : [a, c, b];
    for (const p of ordered) {
      pos.push(p[0], surfH(p[0], p[1]) + offsetY, p[1]);
      if (uvMode === 'obb') {
        const dx = p[0] - obb.cx;
        const dz = p[1] - obb.cz;
        const u = (dx * obb.c + dz * obb.s - obb.u0) / (obb.len || 1);
        const v = (-dx * obb.s + dz * obb.c - obb.v0) / (obb.wid || 1);
        uv.push(v * uvScaleV, u * uvScaleU);
      } else if (uvMode === 'obb_rot90') {
        const dx = p[0] - obb.cx;
        const dz = p[1] - obb.cz;
        const u = (dx * obb.c + dz * obb.s - obb.u0) / (obb.len || 1);
        const v = (-dx * obb.s + dz * obb.c - obb.v0) / (obb.wid || 1);
        uv.push(u * uvScaleU, v * uvScaleV);
      } else {
        uv.push(p[0] / 14, p[1] / 14);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

function extrudeWallsOnly(outer, inners, yBottom, totalHeight, floorH, tileW) {
  const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const inn of inners || []) {
    if (inn.length < 3) continue;
    shape.holes.push(new THREE.Path(inn.map(([x, z]) => new THREE.Vector2(x, -z))));
  }
  const ext = new THREE.ExtrudeGeometry(shape, { depth: totalHeight, bevelEnabled: false, curveSegments: 2 });
  ext.rotateX(-Math.PI / 2);
  const nonIdx = ext.index ? ext.toNonIndexed() : ext;
  if (nonIdx !== ext) ext.dispose();
  const grp = nonIdx.groups.find(g => g.materialIndex === 1);
  const count = grp ? grp.count : nonIdx.getAttribute('position').count;
  const start = grp ? grp.start : 0;
  const srcPos = nonIdx.getAttribute('position');
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const si = start + i;
    pos[i * 3] = srcPos.getX(si);
    pos[i * 3 + 1] = srcPos.getY(si) + yBottom;
    pos[i * 3 + 2] = srcPos.getZ(si);
  }
  nonIdx.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  applyMeterUVs(geo, floorH, tileW);
  return geo;
}

function densifyPolyline(pts, maxLen = 4, closed = false) {
  const src = closed ? [...pts, pts[0]] : pts;
  const dense = [];
  for (let i = 0; i < src.length - 1; i++) {
    const [ax, az] = src[i];
    const [bx, bz] = src[i + 1];
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / maxLen));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      dense.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  if (dense.length) dense.push(src[src.length - 1].slice());
  return dense;
}

function ensureUpwardNormals(geo) {
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  let nySum = 0;
  for (let i = 0; i < nrm.count; i++) nySum += nrm.getY(i);
  if (nySum < 0) {
    const p = geo.getAttribute('position');
    const u = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i += 3) {
      for (const attr of u ? [p, u] : [p]) {
        const size = attr.itemSize;
        const a = (i + 1) * size;
        const b = (i + 2) * size;
        for (let k = 0; k < size; k++) {
          const tmp = attr.array[a + k];
          attr.array[a + k] = attr.array[b + k];
          attr.array[b + k] = tmp;
        }
        attr.needsUpdate = true;
      }
    }
    geo.computeVertexNormals();
  }
  return geo;
}

function ribbonGeo(pts, width, elevFn, offsetY, closed = false, preDensified = null, uvTile = 8, clip = null) {
  const dense = preDensified || densifyPolyline(pts, 4, closed);
  if (dense.length < 2) return { geo: null, samples: [], leftPts: [], rightPts: [] };

  const normals = computeStripNormals(dense);
  const leftPts = [];
  const rightPts = [];
  const cum = [0];
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  }
  for (let i = 0; i < dense.length; i++) {
    const [nx, nz] = normals[i];
    const ox = nx * (width / 2);
    const oz = nz * (width / 2);
    const [px, pz] = dense[i];
    leftPts.push([px + ox, pz + oz]);
    rightPts.push([px - ox, pz - oz]);
  }

  const pos = [];
  const uv = [];
  const indices = [];
  const shared = clip ? new Map() : null;
  function addVertex(point) {
    if (shared) {
      const id = point.map((value) => Math.round(value * 100000)).join(',');
      if (shared.has(id)) {
        indices.push(shared.get(id));
        return;
      }
      const index = pos.length / 3;
      indices.push(index);
      shared.set(id, index);
    }
    const [x, z, y, u, v] = point;
    pos.push(x, y, z);
    uv.push(u, v);
  }
  for (let i = 0; i < dense.length - 1; i++) {
    const l0 = leftPts[i];
    const r0 = rightPts[i];
    const l1 = leftPts[i + 1];
    const r1 = rightPts[i + 1];
    const yL0 = elevFn(l0[0], l0[1], i) + offsetY;
    const yR0 = elevFn(r0[0], r0[1], i) + offsetY;
    const yL1 = elevFn(l1[0], l1[1], i + 1) + offsetY;
    const yR1 = elevFn(r1[0], r1[1], i + 1) + offsetY;
    const v0 = cum[i] / uvTile;
    const v1 = cum[i + 1] / uvTile;
    const uMax = width / uvTile;
    const a = [...l0, yL0, 0, v0], b = [...r0, yR0, uMax, v0];
    const c = [...r1, yR1, uMax, v1], d = [...l1, yL1, 0, v1];
    const crossings = clip && !elevatedRoadSegment(clip.lifts, i + 1)
      ? clip.junctions.overlapping([a, b, c, d], clip.roadId) : [];
    for (const triangle of [[a, b, c], [a, c, d]]) {
      for (const piece of outsideCarriageways(triangle, crossings)) {
        for (let j = 2; j < piece.length; j++) {
          addVertex(piece[0]);
          addVertex(piece[j - 1]);
          addVertex(piece[j]);
        }
      }
    }
  }
  const geo = pos.length ? new THREE.BufferGeometry() : null;
  if (geo) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (shared) {
      geo.setIndex(indices);
      geo.computeVertexNormals();
    } else {
      ensureUpwardNormals(geo);
    }
  }
  return { geo, samples: dense, leftPts, rightPts, normals };
}

// The top, road-facing side and junction caps retain separate vertices for crisp curb edges.
export function ribbonSideCurbGeo(dense, normals, roadHalfW, sidewalkW, sideSign, elevFn, topOffset, bottomOffset, uvTile, clip) {
  const vertices = [];
  const indices = [];
  const sections = [];
  const faceHeight = topOffset - bottomOffset;
  let distance = 0;
  const vertex = (point) => vertices.push(point) - 1;
  for (let i = 0; i < dense.length; i++) {
    const [nx, nz] = normals[i], [x, z] = dense[i];
    if (i > 0) distance += Math.hypot(x - dense[i - 1][0], z - dense[i - 1][1]);
    const v = distance / uvTile;
    const inner = [x + nx * sideSign * roadHalfW, z + nz * sideSign * roadHalfW];
    const outer = [x + nx * sideSign * (roadHalfW + sidewalkW), z + nz * sideSign * (roadHalfW + sidewalkW)];
    const innerY = elevFn(...inner, i) + topOffset, outerY = elevFn(...outer, i) + topOffset;
    sections.push({ inner: vertex([...inner, innerY, 0, v]), outer: vertex([...outer, outerY, sidewalkW / uvTile, v]),
      foot: vertex([...inner, innerY - faceHeight, v, 0]), rim: vertex([...inner, innerY, v, 0.22]) });
  }

  function face(a, b, c, d) {
    if (sideSign > 0) indices.push(a, d, b, a, c, d);
    else indices.push(a, b, d, a, d, c);
  }

  const topVertices = new Map();
  const capVertices = new Map();
  const caps = new Set();
  const key = (point) => point.map((number) => Math.round(number * 100000)).join(',');
  function sharedVertex(cache, point) {
    const id = key(point);
    if (!cache.has(id)) cache.set(id, vertex(point));
    return cache.get(id);
  }
  for (const { inner, outer } of sections) {
    topVertices.set(key(vertices[inner]), inner);
    topVertices.set(key(vertices[outer]), outer);
  }

  function junctionCap(a, b) {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length < 0.01) return;
    const x = (a[0] + b[0]) * 0.5, z = (a[1] + b[1]) * 0.5;
    const nx = dz / length * 0.007, nz = -dx / length * 0.007;
    const right = clip.junctions.covers(x + nx, z + nz, clip.roadId);
    if (right === clip.junctions.covers(x - nx, z - nz, clip.roadId)) return;
    const capKey = [key(a), key(b)].sort().join('|');
    if (caps.has(capKey)) return;
    caps.add(capKey);
    const edgeVertex = (p, high) => sharedVertex(capVertices,
      [p[0], p[1], p[2] - (high ? 0 : faceHeight), (p[0] + p[1]) / uvTile, high ? 0.22 : 0]);
    const one = edgeVertex(a, true), two = edgeVertex(b, true), three = edgeVertex(b, false), four = edgeVertex(a, false);
    if (right) indices.push(one, two, three, one, three, four);
    else indices.push(one, three, two, one, four, three);
  }

  const lerpVertex = (a, b, t) => vertex(vertices[a].map((v, i) => v + (vertices[b][i] - v) * t));
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i];
    const crossings = clip && !elevatedRoadSegment(clip.lifts, i)
      ? clip.junctions.overlapping([a.inner, a.outer, b.inner, b.outer].map((id) => vertices[id]), clip.roadId) : [];
    if (!crossings.length) {
      face(a.inner, a.outer, b.inner, b.outer);
      face(a.foot, a.rim, b.foot, b.rim);
      continue;
    }
    const top = sideSign > 0 ? [[a.inner, b.outer, a.outer], [a.inner, b.inner, b.outer]]
      : [[a.inner, a.outer, b.outer], [a.inner, b.outer, b.inner]];
    for (const corners of top) {
      const triangle = corners.map((id) => vertices[id]);
      const pieces = outsideCarriageways(triangle, crossings);
      if (pieces.length === 1 && pieces[0] === triangle) {
        indices.push(...corners);
        continue;
      }
      for (const piece of pieces) {
        const ids = piece.map((point) => sharedVertex(topVertices, point));
        for (let j = 2; j < ids.length; j++) indices.push(ids[0], ids[j - 1], ids[j]);
        for (let j = 0; j < piece.length; j++) junctionCap(piece[j], piece[(j + 1) % piece.length]);
      }
    }
    for (const [from, to] of uncoveredEdge(vertices[a.inner], vertices[b.inner], crossings)) {
      const footA = from === 0 ? a.foot : lerpVertex(a.foot, b.foot, from);
      const rimA = from === 0 ? a.rim : lerpVertex(a.rim, b.rim, from);
      const footB = to === 1 ? b.foot : lerpVertex(a.foot, b.foot, to);
      const rimB = to === 1 ? b.rim : lerpVertex(a.rim, b.rim, to);
      face(footA, rimA, footB, rimB);
    }
  }

  if (!indices.length) return null;
  const positions = [];
  const uv = [];
  const remapped = new Int32Array(vertices.length).fill(-1);
  for (let i = 0; i < indices.length; i++) {
    const id = indices[i];
    if (remapped[id] === -1) {
      const [x, z, y, u, v] = vertices[id];
      remapped[id] = positions.length / 3;
      positions.push(x, y, z);
      uv.push(u, v);
    }
    indices[i] = remapped[id];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function pushFlatQuad(pos, norm, uv, idx, cx, y, cz, w, len, yaw) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const hw = w * 0.5;
  const hl = len * 0.5;
  const base = pos.length / 3;
  const corners = [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]];
  for (const [lx, lz] of corners) {
    pos.push(cx + lx * c + lz * s, y, cz - lx * s + lz * c);
    norm.push(0, 1, 0);
  }
  uv.push(0, 0, 1, 0, 1, 1, 0, 1);
  // Upward facing (+Y): (-hw,-hl) -> (-hw,hl) -> (hw,hl)
  idx.push(base, base + 3, base + 2, base, base + 2, base + 1);
}

function addZebraCrosswalk(buf, cx, cz, dirX, dirZ, roadWidth, surfY) {
  const len = Math.hypot(dirX, dirZ) || 1;
  const tx = dirX / len;
  const tz = dirZ / len;
  const yaw = Math.atan2(tx, tz);
  const nx = -tz;
  const nz = tx;
  const stripeW = 0.48;
  const stripeLen = 3.6;
  const spacing = 1.05;
  const half = roadWidth * 0.46;
  for (let off = -half; off <= half; off += spacing) {
    pushFlatQuad(buf.pos, buf.norm, buf.uv, buf.idx, cx + nx * off, surfY + 0.375, cz + nz * off, stripeW, stripeLen, yaw);
  }
}

function makeFlatBufferMesh(buf, mat, name) {
  if (!buf.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.norm, 3));
  // Road paint is solid. Do not ship unused coordinates on every stripe.
  if (mat.map || mat.normalMap) g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setIndex(buf.idx);
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

export function buildCampus(M, data, sampler) {
  const root = new THREE.Group();
  root.name = '南京大学仙林校区';
  const boundary = data.boundary;

  const modelWaters = data.waters.filter(w => {
    const [cx, cz] = centroid(w.outer);
    if (pip(cx, cz, boundary)) return true;
    const insideCount = w.outer.filter(p => pip(p[0], p[1], boundary)).length;
    return insideCount >= Math.ceil(w.outer.length * 0.3);
  });
  sampler.addWaterCarves(modelWaters);
  const rawH = (x, z) => sampler.rawHeight(x, z);
  const surfH = (x, z) => sampler.height(x, z);

  const bx0 = data.meta.bbox[0];
  const bz0 = data.meta.bbox[1];
  const bx1 = data.meta.bbox[2];
  const bz1 = data.meta.bbox[3];
  const cxP = (bx0 + bx1) * 0.5;
  const czP = (bz0 + bz1) * 0.5;

  // Continuous world height function (zero cliffs, natural hills out to 12km)
  const worldH = makeWorldHeightFn(boundary, surfH, cxP, czP);

  // ---------------- Spatial hash of road segments ----------------
  const CELL = 40;
  const segGrid = new Map();
  const roadSegs = [];
  const cellKey = (cx, cz) => `${cx},${cz}`;
  for (const r of data.roads) {
    const pts = r.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const idx = roadSegs.length;
      roadSegs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], w: r.width, type: r.type });
      const minCx = Math.floor((Math.min(a[0], b[0]) - r.width - 30) / CELL);
      const maxCx = Math.floor((Math.max(a[0], b[0]) + r.width + 30) / CELL);
      const minCz = Math.floor((Math.min(a[1], b[1]) - r.width - 30) / CELL);
      const maxCz = Math.floor((Math.max(a[1], b[1]) + r.width + 30) / CELL);
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const key = cellKey(cx, cz);
          if (!segGrid.has(key)) segGrid.set(key, []);
          segGrid.get(key).push(idx);
        }
      }
    }
  }
  const nearRoad = (x, z, extra = 2.5) => {
    const list = segGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const idx of list) {
      const s = roadSegs[idx];
      if (pointToSegmentDist(x, z, s.ax, s.az, s.bx, s.bz).dist < s.w / 2 + extra) return true;
    }
    return false;
  };

  // ---------------- Campus terrain & seamless continuous world ----------------
  const gp = grassPBR();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: gp.map,
    normalMap: gp.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });

  const insetBound = insetPolygon(boundary, 10);
  const forestGreens = data.greens.filter(g => g.kind === 'forest');
  const otherGreens = data.greens.filter(g => g.kind !== 'forest');
  const cGrass = new THREE.Color('#dfe4d4');
  const cGrassLush = new THREE.Color('#c6d2b2');
  const cGrassDry = new THREE.Color('#d2cfb2');
  const cForest = new THREE.Color('#8e9c78');
  const cForestDark = new THREE.Color('#6f805e');
  const tmpColor = new THREE.Color();

  const vertexColorAt = (x, z, h) => {
    tmpColor.copy(cGrass);
    const n1 = 0.5 + 0.5 * Math.sin(x * 0.022 + z * 0.017) * Math.cos(x * 0.014 - z * 0.021);
    const n2 = 0.5 + 0.5 * Math.sin(x * 0.006 - z * 0.007);
    tmpColor.lerp(cGrassLush, n1 * 0.45);
    tmpColor.lerp(cGrassDry, n2 * 0.22);
    if (h > 6.0) {
      const w = Math.min(1, (h - 6.0) / 14);
      tmpColor.lerp(cForest, w * 0.85);
    }
    for (const g of forestGreens) {
      if (pipAnyHole(x, z, g.outer, g.inners)) {
        tmpColor.copy(cForestDark).lerp(cForest, n1 * 0.48);
        break;
      }
    }
    for (const g of otherGreens) {
      if (pipAnyHole(x, z, g.outer, g.inners)) {
        tmpColor.lerp(cGrassLush, 0.36);
        break;
      }
    }
    return tmpColor;
  };

  {
    const step = 8;
    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];
    const vMap = new Map();
    const getVert = (vx, vz) => {
      const key = `${vx},${vz}`;
      if (vMap.has(key)) return vMap.get(key);
      const vy = surfH(vx, vz);
      const id = positions.length / 3;
      positions.push(vx, vy, vz);
      uvs.push(vx / gp.worldSize, vz / gp.worldSize);
      const col = vertexColorAt(vx, vz, vy);
      colors.push(col.r, col.g, col.b);
      vMap.set(key, id);
      return id;
    };
    const xStart = Math.floor((bx0 - 16) / step) * step;
    const zStart = Math.floor((bz0 - 16) / step) * step;
    for (let z = zStart; z < bz1 + 16; z += step) {
      for (let x = xStart; x < bx1 + 16; x += step) {
        if (!pip(x + step / 2, z + step / 2, insetBound)) continue;
        const a = getVert(x, z);
        const b = getVert(x, z + step);
        const c = getVert(x + step, z + step);
        const d = getVert(x + step, z);
        indices.push(a, b, c, a, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.name = '校区地形';
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    root.add(terrainMesh);
  }

  // Seamless boundary collar using IDENTICAL terrainMat & world UVs (eliminates boundary strip!)
  {
    const B = boundary.length;
    const innerR = insetPolygon(boundary, 11);
    const pos = [];
    const colors = [];
    const uvs = [];
    for (let i = 0; i < B; i++) {
      const j = (i + 1) % B;
      const o0 = boundary[i];
      const o1 = boundary[j];
      const n0 = innerR[i];
      const n1 = innerR[j];
      const tri = [n0, o0, o1, n0, o1, n1];
      for (const [vx, vz] of tri) {
        const vy = surfH(vx, vz) + 0.015;
        pos.push(vx, vy, vz);
        uvs.push(vx / gp.worldSize, vz / gp.worldSize);
        const col = vertexColorAt(vx, vz, vy);
        colors.push(col.r, col.g, col.b);
      }
    }
    const collarGeo = new THREE.BufferGeometry();
    collarGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    collarGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    collarGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    ensureUpwardNormals(collarGeo);
    const collar = new THREE.Mesh(collarGeo, terrainMat);
    collar.receiveShadow = true;
    root.add(collar);
  }

  // Continuous outer landscape + distant hills + Xianlin University Town skyline (outside GLB core)
  const outerWorld = buildOuterWorldTerrain(boundary, worldH, gp);
  const contextSkyline = buildContextSkyline(M, data, boundary, worldH, nearRoad);
  const outsideScenery = [outerWorld, contextSkyline];

  // ---------------- Water surfaces, stone banks & white canal balustrades ----------------
  const waterOuterOnly = modelWaters.map(w => ({ outer: w.outer, level: w.level }));
  {
    const waterGeos = [];
    const curbGeos = [];
    const railGeos = [];
    for (const w of modelWaters) {
      const g = flatPolygonGeometry(w.outer, w.inners);
      const p = g.getAttribute('position');
      const uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        uv[i * 2] = p.getX(i) / 48;
        uv[i * 2 + 1] = p.getZ(i) / 48;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.translate(0, w.level, 0);
      waterGeos.push(g);

      if (ringLen(w.outer) > 40) {
        const inner = insetPolygon(w.outer, 1.0);
        const shape = new THREE.Shape(w.outer.map(([x, z]) => new THREE.Vector2(x, -z)));
        shape.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, -z))));
        const cg = new THREE.ExtrudeGeometry(shape, { depth: 1.05, bevelEnabled: false });
        cg.rotateX(-Math.PI / 2);
        cg.translate(0, w.level - 0.55, 0);
        applyMeterUVs(cg, 2.4, 4.8);
        curbGeos.push(cg);

        // White carved granite balustrades along main canal fronting Duxia & Jingwen (lib_2.jpeg)
        if (w.name === '' && ringLen(w.outer) > 800) {
          for (let i = 0; i < w.outer.length; i++) {
            const a = w.outer[i];
            const b = w.outer[(i + 1) % w.outer.length];
            const mx = (a[0] + b[0]) * 0.5;
            const mz = (a[1] + b[1]) * 0.5;
            if (mx < -118 || mx > 226 || mz < 452 || mz > 512) continue;
            const segL = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (segL < 2) continue;
            if (nearRoad(mx, mz, 5.4)) continue;
            const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
            const by = w.level + 0.52;
            const railTop = new THREE.BoxGeometry(0.24, 0.14, segL);
            railTop.rotateY(yaw);
            railTop.translate(mx, by + 0.88, mz);
            railGeos.push(railTop);
            const railBase = new THREE.BoxGeometry(0.28, 0.22, segL);
            railBase.rotateY(yaw);
            railBase.translate(mx, by + 0.11, mz);
            railGeos.push(railBase);
            const nPosts = Math.max(1, Math.floor(segL / 2.2));
            for (let k = 0; k <= nPosts; k++) {
              const t = k / nPosts;
              const px = a[0] + (b[0] - a[0]) * t;
              const pz = a[1] + (b[1] - a[1]) * t;
              const post = new THREE.BoxGeometry(0.28, 1.0, 0.28);
              post.translate(px, by + 0.5, pz);
              railGeos.push(post);
            }
          }
        }
      }
    }
    const wMesh = new THREE.Mesh(mergeSafe(waterGeos), M.water);
    wMesh.name = '水系';
    wMesh.receiveShadow = true;
    root.add(wMesh);
    const curbMesh = new THREE.Mesh(mergeSafe(curbGeos), M.stoneGrey);
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = false;
    root.add(curbMesh);
    if (railGeos.length) {
      const rm = new THREE.Mesh(mergeSafe(railGeos), M.marbleWhite);
      rm.name = '水渠白石护栏';
      rm.castShadow = true;
      rm.receiveShadow = true;
      root.add(rm);
    }
  }

  // ---------------- Roads: SEPARATED dark asphalt & 14cm raised sidewalks + flat quad markings + arched bridges ----------------
  const curbGeos = [];
  const asphaltGeos = [];
  const pathGeos = [];
  const bridgePavingGeos = [];
  const bridgeDeckGeos = [];
  const whiteLineBuf = { pos: [], norm: [], uv: [], idx: [] };
  const yellowLineBuf = { pos: [], norm: [], uv: [], idx: [] };
  const bridgeRailGeos = [];
  const bridgePostMats = [];
  const tmpDummy = new THREE.Object3D();

  const clipRect = (pts, x0, z0, x1, z1) => {
    const out = [];
    let cur = [];
    const clipSeg = (a, b) => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      let t0 = 0;
      let t1 = 1;
      const p = [-dx, dx, -dz, dz];
      const q = [a[0] - x0, x1 - a[0], a[1] - z0, z1 - a[1]];
      for (let k = 0; k < 4; k++) {
        if (Math.abs(p[k]) < 1e-9) { if (q[k] < 0) return null; continue; }
        const r = q[k] / p[k];
        if (p[k] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
        else { if (r < t0) return null; if (r < t1) t1 = r; }
      }
      return [[a[0] + t0 * dx, a[1] + t0 * dz], [a[0] + t1 * dx, a[1] + t1 * dz]];
    };
    for (let i = 0; i < pts.length - 1; i++) {
      const seg = clipSeg(pts[i], pts[i + 1]);
      if (!seg) {
        if (cur.length >= 2) out.push(cur);
        cur = [];
        continue;
      }
      if (cur.length && Math.hypot(cur[cur.length - 1][0] - seg[0][0], cur[cur.length - 1][1] - seg[0][1]) > 0.5) {
        if (cur.length >= 2) out.push(cur);
        cur = [];
      }
      if (!cur.length) cur.push(seg[0]);
      cur.push(seg[1]);
    }
    if (cur.length >= 2) out.push(cur);
    return out;
  };

  const junctions = createRoadJunctions();
  const profiles = [];
  for (const road of data.roads) {
    const clippedParts = clipRect(road.pts, -1060, -1080, 1060, 1120);
    for (const part of clippedParts) {
      const profile = roadSurfaceSamples(part, road, waterOuterOnly, worldH);
      if (profile.dense.length < 2) continue;
      const normals = computeStripNormals(profile.dense);
      junctions.add(road, profile.dense, normals, profile.lifts);
      profiles.push({ part, road, normals, ...profile });
    }
  }
  const seamPositions = [];
  const seamUv = [];
  for (const polygon of junctions.closeSeams()) {
    if (signedArea(polygon) > 0) polygon.reverse();
    for (let i = 2; i < polygon.length; i++) {
      for (const [x, z] of [polygon[0], polygon[i - 1], polygon[i]]) {
        seamPositions.push(x, worldH(x, z) + 0.34, z);
        seamUv.push(x * 0.125, z * 0.125);
      }
    }
  }
  if (seamPositions.length) {
    const seams = new THREE.BufferGeometry();
    seams.setAttribute('position', new THREE.Float32BufferAttribute(seamPositions, 3));
    seams.setAttribute('uv', new THREE.Float32BufferAttribute(seamUv, 2));
    asphaltGeos.push(ensureUpwardNormals(seams));
  }
  for (const profile of profiles) buildSingleRoad(profile);

  function buildSingleRoad({ part: rPts, road: r, normals, dense, heights, lifts, bridgeLevel, first, last }) {
    const t = r.type;
    const isPath = isPedestrianRoad(r);
    const rawElev = worldH;
    const clip = { junctions, lifts, roadId: r.id };
    const elevFn = (x, z, idx = -1) => {
      if (first >= 0 && idx >= first - BRIDGE_RAMP && idx <= last + BRIDGE_RAMP) return heights[idx] + lifts[idx];
      return rawElev(x, z);
    };

    const width = r.width;
    const isCanalOrnamentalBridge = bridgeLevel !== null && (t === 'service' || t === 'footway') &&
      dense.some(([x, z]) => x > -130 && x < 245 && z > 445 && z < 520);

    if (isPath) {
      const { geo } = ribbonGeo(rPts, width, elevFn, 0.36, false, dense, 2.4, clip);
      if (geo) (isCanalOrnamentalBridge ? bridgePavingGeos : pathGeos).push(geo);
    } else {
      const sidewalkW = sidewalkWidth(width);

      // Asphalt surface at +0.34 (OR warm stone paving on ornamental Duxia/Jingwen canal bridges!)
      const { geo: ag, leftPts, rightPts } = ribbonGeo(rPts, width, elevFn, 0.34, false, dense, 8.0);
      if (ag) {
        if (isCanalOrnamentalBridge) bridgePavingGeos.push(ag);
        else asphaltGeos.push(ag);
      }

      const leftCurb = ribbonSideCurbGeo(dense, normals, width / 2, sidewalkW, 1, elevFn, 0.48, 0.22, 2.4, clip);
      const rightCurb = ribbonSideCurbGeo(dense, normals, width / 2, sidewalkW, -1, elevFn, 0.48, 0.22, 2.4, clip);
      if (leftCurb) curbGeos.push(leftCurb);
      if (rightCurb) curbGeos.push(rightCurb);

      // Flat quad road lane markings at +0.37 (huge GLB size savings vs 6-sided BoxGeometry!)
      if (!isCanalOrnamentalBridge && width >= 8.5 && r.type !== 'service') {
        const isMajor = width >= 18;
        for (let i = 0; i < dense.length - 1; i++) {
          const [x0, z0] = dense[i];
          const [x1, z1] = dense[i + 1];
          const mx = (x0 + x1) * 0.5;
          const mz = (z0 + z1) * 0.5;
          if (Math.abs(mx) > 960 || Math.abs(mz) > 1120) continue;
          const my = (elevFn(x0, z0, i) + elevFn(x1, z1, i + 1)) * 0.5 + 0.368;
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.6) continue;
          const yaw = Math.atan2(x1 - x0, z1 - z0);
          const [nx, nz] = normals[i];

          for (const side of [-1, 1]) {
            pushFlatQuad(
              whiteLineBuf.pos, whiteLineBuf.norm, whiteLineBuf.uv, whiteLineBuf.idx,
              mx + nx * side * (width / 2 - 0.32), my, mz + nz * side * (width / 2 - 0.32),
              0.16, len + 0.08, yaw
            );
          }

          if (isMajor) {
            for (const off of [-0.22, 0.22]) {
              pushFlatQuad(
                yellowLineBuf.pos, yellowLineBuf.norm, yellowLineBuf.uv, yellowLineBuf.idx,
                mx + nx * off, my, mz + nz * off, 0.15, len + 0.08, yaw
              );
            }
            if (i % 2 === 0) {
              for (const off of [-width * 0.25, width * 0.25]) {
                pushFlatQuad(
                  whiteLineBuf.pos, whiteLineBuf.norm, whiteLineBuf.uv, whiteLineBuf.idx,
                  mx + nx * off, my, mz + nz * off, 0.15, Math.min(len * 0.62, 3.2), yaw
                );
              }
            }
          } else if (i % 2 === 0) {
            pushFlatQuad(
              whiteLineBuf.pos, whiteLineBuf.norm, whiteLineBuf.uv, whiteLineBuf.idx,
              mx, my, mz, 0.18, Math.min(len * 0.62, 3.2), yaw
            );
          }
        }
      }

      // Bridge underside deck thickness, instanced posts & white granite balustrades
      if (bridgeLevel !== null && leftPts) {
        for (let i = 0; i < dense.length - 1; i++) {
          if (Math.max(lifts[i], lifts[i + 1]) < 0.7) continue;
          const [x0, z0] = dense[i];
          const [x1, z1] = dense[i + 1];
          const mx = (x0 + x1) * 0.5;
          const mz = (z0 + z1) * 0.5;
          const my = (elevFn(x0, z0, i) + elevFn(x1, z1, i + 1)) * 0.5;
          const len = Math.hypot(x1 - x0, z1 - z0) + 0.2;
          const yaw = Math.atan2(x1 - x0, z1 - z0);
          const deck = new THREE.BoxGeometry(width + sidewalkW * 2, 0.62, len);
          deck.rotateY(yaw);
          deck.translate(mx, my - 0.02, mz);
          bridgeDeckGeos.push(deck);
        }
        for (const side of [leftPts, rightPts]) {
          for (let i = 0; i < side.length - 1; i++) {
            const [ax, az] = side[i];
            const [bx, bz] = side[i + 1];
            if (Math.max(lifts[i], lifts[i + 1]) <= 0.75) continue;
            const ha = elevFn(ax, az, i) + 0.45;
            const hb = elevFn(bx, bz, i + 1) + 0.45;
            const mx = (ax + bx) * 0.5;
            const mz = (az + bz) * 0.5;
            const my = (ha + hb) * 0.5;
            const len = Math.hypot(bx - ax, bz - az) + 0.16;
            const yaw = Math.atan2(bx - ax, bz - az);
            const rail = new THREE.BoxGeometry(0.28, 0.18, len);
            rail.rotateY(yaw);
            rail.translate(mx, my + 1.05, mz);
            bridgeRailGeos.push(rail);
            const railBase = new THREE.BoxGeometry(0.32, 0.22, len);
            railBase.rotateY(yaw);
            railBase.translate(mx, my + 0.11, mz);
            bridgeRailGeos.push(railBase);
            tmpDummy.position.set(ax, ha, az);
            tmpDummy.rotation.set(0, 0, 0);
            tmpDummy.scale.set(1, 1, 1);
            tmpDummy.updateMatrix();
            bridgePostMats.push(...tmpDummy.matrix.elements);
          }
        }
      }
    }
  }

  // Signature zebra crosswalks (matching lib_2.jpeg foreground & main junctions!)
  addZebraCrosswalk(whiteLineBuf, 180.5, 496.5, 0.99, -0.14, 9.5, surfH(180.5, 496.5));
  addZebraCrosswalk(whiteLineBuf, 165.0, 514.5, 0.99, -0.14, 9.5, surfH(165.0, 514.5));
  addZebraCrosswalk(whiteLineBuf, 206.0, 504.0, 0.99, -0.14, 9.5, surfH(206.0, 504.0));
  addZebraCrosswalk(whiteLineBuf, -28.0, 516.0, 0.99, -0.15, 9.5, surfH(-28.0, 516.0));
  addZebraCrosswalk(whiteLineBuf, -110.0, 520.0, -0.45, 0.89, 9.5, surfH(-110.0, 520.0));
  addZebraCrosswalk(whiteLineBuf, 258.0, 818.0, 0.98, -0.19, 11.0, surfH(258.0, 818.0));
  // Central entrance axis crosswalks: Sanjiang Rd, Liangjiang Rd, Xianlin Ave South Gate crossing
  addZebraCrosswalk(whiteLineBuf, 235.5, 821.3, 0.16, 0.987, 9.5, surfH(235.5, 821.3));
  addZebraCrosswalk(whiteLineBuf, 218.2, 709.0, 0.16, 0.987, 9.5, surfH(218.2, 709.0));
  addZebraCrosswalk(whiteLineBuf, 248.5, 906.0, 0.16, 0.987, 16.0, surfH(248.5, 906.0));

  const addMerged = (geos, mat, name, cast = false, receive = true) => {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeSafe(geos), mat);
    m.name = name || '';
    m.castShadow = cast;
    m.receiveShadow = receive;
    root.add(m);
    return m;
  };
  const asp = asphaltPBR();
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asp.map,
    normalMap: asp.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: asp.roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const sw = sidewalkPBR();
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sw.map,
    normalMap: sw.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.86,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  addMerged(curbGeos, sidewalkMat, '人行道与路缘');
  addMerged(pathGeos, sidewalkMat, '步道');
  addMerged(bridgePavingGeos, M.paving, '石桥铺装');
  addMerged(bridgeDeckGeos, M.stoneGrey, '桥板结构', true, true);
  addMerged(asphaltGeos, asphaltMat, '车行道');
  const wlm = makeFlatBufferMesh(whiteLineBuf, M.roadLine, '白色标线与斑马线');
  if (wlm) root.add(wlm);
  const ylm = makeFlatBufferMesh(yellowLineBuf, M.roadYellowLine, '黄色中心线');
  if (ylm) root.add(ylm);
  const rail = addMerged(bridgeRailGeos, M.marbleWhite, '桥梁石栏杆', true, false);
  if (rail && !M.marbleWhite.map && !M.marbleWhite.normalMap) rail.geometry.deleteAttribute('uv');
  if (bridgePostMats.length) {
    const postGeo = mergeSafe([
      new THREE.BoxGeometry(0.28, 1.12, 0.28).translate(0, 0.56, 0),
      new THREE.BoxGeometry(0.36, 0.12, 0.36).translate(0, 1.16, 0),
    ]);
    const postIM = new THREE.InstancedMesh(postGeo, M.marbleWhite, bridgePostMats.length / 16);
    postIM.instanceMatrix.array.set(bridgePostMats);
    postIM.castShadow = true;
    postIM.name = '桥梁石柱';
    postIM.computeBoundingSphere();
    root.add(postIM);
  }

  // ---------------- Campus perimeter fence (granite base + pillars + iron railings) ----------------
  root.add(buildPerimeterFence(M, boundary, surfH, waterOuterOnly, nearRoad));

  // ---------------- Plazas ----------------
  const plazaGeos = [];
  for (const p of data.plazas) {
    const [px, pz] = centroid(p.outer);
    if (Math.hypot(px - 225.6, pz + 478.6) < 70) continue;
    plazaGeos.push(conformingPolyGeo(p.outer, [], surfH, 0.32, 12, 'uv'));
  }
  addMerged(plazaGeos, M.paving, '广场铺装');

  // ---------------- Pitches, courts, running tracks, stadiums ----------------
  const pitchFootballGeos = [];
  const pitchBasketGeos = [];
  const pitchVolleyGeos = [];
  const pitchTennisGeos = [];
  const trackGeos = [];
  const trackLineGeos = [];
  const stadiumTurfGeos = [];
  const stadiumCurbGeos = [];
  const fieldSectorGeos = [];
  const standGoalGeos = [];
  const standRoofGeos = [];
  const standCanopyGeos = [];
  const standSeatGeos = [];
  const floodlightMetalGeos = [];
  const floodlightBulbGeos = [];

  for (const p of data.pitches) {
    if (p.kind === 'track') continue;
    const [pcx, pcz] = centroid(p.outer);
    if ((data.stadiums || []).some(st => pip(pcx, pcz, st.outer))) continue;
    const obb = computeOBB(p.outer);
    const absA = Math.abs(signedArea(p.outer));
    if (absA < 180) continue;

    if (p.sport === 'soccer' || (obb.len > 70 && obb.wid > 40 && p.sport !== 'basketball' && p.sport !== 'tennis' && p.sport !== 'volleyball')) {
      pitchFootballGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.26, 14, 'obb', 1, 1));
    } else if (p.sport === 'basketball' || p.sport === 'handball' || p.sport === 'multi') {
      if (obb.len > 85 && obb.wid > 65) {
        // Weihua 10-court complex: 5 rows along NNW-SSE (u) × 2 cols long-axis ENE-WSW (v)
        pitchBasketGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.27, 10, 'obb_rot90', 5, 2));
      } else {
        const nU = Math.max(1, Math.round(obb.len / 28));
        const nV = Math.max(1, Math.round(obb.wid / 15));
        pitchBasketGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.27, 10, 'obb', nU, nV));
      }
    } else if (p.sport === 'volleyball') {
      if (obb.len > 55 && obb.wid > 18 && obb.wid < 36) {
        // Weihua south 4-court terracotta/green volleyball row
        pitchVolleyGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.27, 10, 'obb_rot90', 4, 1));
      } else {
        const nU = Math.max(1, Math.round(obb.len / 22));
        const nV = Math.max(1, Math.round(obb.wid / 12));
        pitchVolleyGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.27, 10, 'obb', nU, nV));
      }
    } else if (p.sport === 'tennis' || p.sport === 'badminton') {
      const nU = Math.max(1, Math.round(obb.len / 24));
      const nV = Math.max(1, Math.round(obb.wid / 12));
      pitchTennisGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.27, 10, 'obb', nU, nV));
    } else {
      pitchFootballGeos.push(conformingPolyGeo(p.outer, p.inners, surfH, 0.24, 14, 'uv'));
    }
  }
  addMerged(pitchFootballGeos, M.football, '足球场');
  addMerged(pitchBasketGeos, M.basketball, '篮球场');
  addMerged(pitchVolleyGeos, M.volleyball, '排球场');
  addMerged(pitchTennisGeos, M.tennis, '网球场');

  for (const st of data.stadiums || []) {
    const obb = computeOBB(st.outer);
    const toW = (u, v) => obbLocalToWorld(obb, u, v);
    const L = Math.min(obb.len * 0.92, 200);
    const W = Math.min(obb.wid * 0.9, 132);
    const trackW = 9.2;
    const straight = Math.max(10, L - W);
    const rOut = W / 2;
    const rIn = W / 2 - trackW;

    // Guarantee grandstand ALWAYS sits on the WEST side (smaller world X)
    const standSide = toW(0, rOut)[0] < toW(0, -rOut)[0] ? 1 : -1;
    // Guarantee north curve identification (smaller world Z = north)
    const northSign = toW(1, 0)[1] < toW(-1, 0)[1] ? 1 : -1;

    const stadiumRing = (rOuter, rInner, offY) => {
      const N = 64;
      const pos = [];
      const uv = [];
      for (let i = 0; i < N; i++) {
        const t0 = i / N;
        const t1 = (i + 1) / N;
        const o0 = stadiumCapsulePt(rOuter, straight, t0);
        const o1 = stadiumCapsulePt(rOuter, straight, t1);
        const i0 = stadiumCapsulePt(rInner, straight, t0);
        const i1 = stadiumCapsulePt(rInner, straight, t1);
        const w0 = toW(o0[0], o0[1]);
        const w1 = toW(o1[0], o1[1]);
        const q0 = toW(i0[0], i0[1]);
        const q1 = toW(i1[0], i1[1]);
        const yo0 = surfH(w0[0], w0[1]) + offY;
        const yo1 = surfH(w1[0], w1[1]) + offY;
        const yi0 = surfH(q0[0], q0[1]) + offY;
        const yi1 = surfH(q1[0], q1[1]) + offY;
        pos.push(q0[0], yi0, q0[1], w0[0], yo0, w0[1], w1[0], yo1, w1[1]);
        pos.push(q0[0], yi0, q0[1], w1[0], yo1, w1[1], q1[0], yi1, q1[1]);
        for (let k = 0; k < 6; k++) uv.push(0, 0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return ensureUpwardNormals(geo);
    };

    const stadiumFilledCapsule = (rad, offY) => {
      const N = 64;
      const pos = [];
      const uv = [];
      const cy = surfH(obb.cx, obb.cz) + offY;
      for (let i = 0; i < N; i++) {
        const p0 = stadiumCapsulePt(rad, straight, i / N);
        const p1 = stadiumCapsulePt(rad, straight, (i + 1) / N);
        const w0 = toW(p0[0], p0[1]);
        const w1 = toW(p1[0], p1[1]);
        pos.push(obb.cx, cy, obb.cz, w0[0], surfH(w0[0], w0[1]) + offY, w0[1], w1[0], surfH(w1[0], w1[1]) + offY, w1[1]);
        uv.push(0.5, 0.5, 0, 0, 1, 0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return ensureUpwardNormals(geo);
    };

    // Outer & inner lush green capsule turf aprons (replaces protruding grey rectangle!)
    stadiumTurfGeos.push(stadiumFilledCapsule(rOut + 4.5, 0.22));
    stadiumCurbGeos.push(stadiumRing(rOut + 0.9, rOut, 0.37));
    trackGeos.push(stadiumRing(rOut, rIn, 0.36));
    stadiumTurfGeos.push(stadiumFilledCapsule(rIn + 0.2, 0.35));
    for (let lane = 1; lane <= 6; lane++) {
      const r = rIn + (trackW * lane) / 7;
      trackLineGeos.push(stadiumRing(r + 0.07, r - 0.07, 0.39));
    }

    // Two beige/tan field-event sectors inside the NORTH semicircle (satellite verified!)
    for (const sgnV of [-1, 1]) {
      const uCenter = northSign * (straight * 0.5 + rIn * 0.38);
      const vCenter = sgnV * rIn * 0.34;
      const a0 = northSign > 0 ? -0.55 : Math.PI - 0.55;
      const segs = 8;
      const radius = rIn * 0.34;
      const pos = [];
      const uv = [];
      const wc = toW(uCenter, vCenter);
      const yc = surfH(wc[0], wc[1]) + 0.39;
      for (let k = 0; k < segs; k++) {
        const th0 = a0 + (k / segs) * 1.1;
        const th1 = a0 + ((k + 1) / segs) * 1.1;
        const wp0 = toW(uCenter + Math.cos(th0) * radius * 0.85, vCenter + Math.sin(th0) * radius * 0.72);
        const wp1 = toW(uCenter + Math.cos(th1) * radius * 0.85, vCenter + Math.sin(th1) * radius * 0.72);
        pos.push(wc[0], yc, wc[1], wp0[0], surfH(wp0[0], wp0[1]) + 0.39, wp0[1], wp1[0], surfH(wp1[0], wp1[1]) + 0.39, wp1[1]);
        uv.push(0.5, 0.5, 0, 0, 1, 0);
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      fieldSectorGeos.push(ensureUpwardNormals(sg));
    }

    // Inner football pitch + 3D white soccer goal frames at both ends
    {
      let fieldW = 2 * (rIn - 3.0) * 0.84;
      let fieldL = fieldW * 1.54;
      for (let k = 0; k < 30; k++) {
        const hw = fieldW / 2;
        const hl = fieldL / 2;
        const maxDx = Math.max(0, hl - straight / 2);
        if (Math.hypot(maxDx, hw) <= rIn - 1.5) break;
        fieldW *= 0.94;
        fieldL = fieldW * 1.54;
      }
      const fg = new THREE.PlaneGeometry(fieldL, fieldW, 24, 16);
      fg.rotateX(-Math.PI / 2);
      fg.rotateY(-obb.th);
      const pa = fg.getAttribute('position');
      for (let i = 0; i < pa.count; i++) {
        const wx = obb.cx + pa.getX(i);
        const wz = obb.cz + pa.getZ(i);
        pa.setXYZ(i, wx, surfH(wx, wz) + 0.42, wz);
      }
      fg.computeVertexNormals();
      const fm = new THREE.Mesh(fg, M.football);
      fm.receiveShadow = true;
      root.add(fm);

      // White soccer goals
      const goalW = 7.32;
      const goalH = 2.44;
      const goalD = 2.1;
      for (const endSign of [-1, 1]) {
        const gu = endSign * (fieldL * 0.47);
        const [gx, gz] = toW(gu, 0);
        const gy = surfH(gx, gz) + 0.42;
        const gGroup = [
          new THREE.BoxGeometry(0.14, goalH, 0.14).translate(0, goalH * 0.5, -goalW * 0.5),
          new THREE.BoxGeometry(0.14, goalH, 0.14).translate(0, goalH * 0.5, goalW * 0.5),
          new THREE.BoxGeometry(0.14, 0.14, goalW + 0.14).translate(0, goalH, 0),
          new THREE.BoxGeometry(goalD, 0.1, 0.1).translate(endSign * goalD * 0.5, 0.08, -goalW * 0.5),
          new THREE.BoxGeometry(goalD, 0.1, 0.1).translate(endSign * goalD * 0.5, 0.08, goalW * 0.5),
          new THREE.BoxGeometry(goalD, 0.1, 0.1).translate(endSign * goalD * 0.5, goalH - 0.1, -goalW * 0.5),
          new THREE.BoxGeometry(goalD, 0.1, 0.1).translate(endSign * goalD * 0.5, goalH - 0.1, goalW * 0.5),
          new THREE.BoxGeometry(0.1, 0.1, goalW).translate(endSign * goalD, 0.08, 0),
        ];
        const gg = mergeSafe(gGroup);
        gg.rotateY(-obb.th);
        gg.translate(gx, gy, gz);
        standGoalGeos.push(gg);
      }
    }

    // Authentic 3-bay WEST grandstand (facing basketball courts & Fang Gym!)
    const standLen = Math.min(straight * 0.96, 100);
    for (let t = 0; t < 8; t++) {
      const vCenter = standSide * (rOut + 2.2 + t * 1.45);
      const h = 0.9 + t * 0.82;
      const [wx, wz] = toW(0, vCenter);
      const bg = new THREE.BoxGeometry(standLen, h, 1.5);
      bg.rotateY(-obb.th);
      bg.translate(wx, surfH(wx, wz) + h * 0.5, wz);
      standSeatGeos.push(bg);
    }
    // Solid rear concourse wall + side cheek walls
    {
      const [rx, rz] = toW(0, standSide * (rOut + 13.8));
      const rw = new THREE.BoxGeometry(standLen + 1.4, 7.6, 1.4);
      rw.rotateY(-obb.th);
      rw.translate(rx, surfH(rx, rz) + 3.8, rz);
      standSeatGeos.push(rw);
      for (const eSign of [-1, 1]) {
        const [ex, ez] = toW(eSign * (standLen * 0.5 + 0.5), standSide * (rOut + 7.6));
        const ew = new THREE.BoxGeometry(1.1, 6.2, 12.6);
        ew.rotateY(-obb.th);
        ew.translate(ex, surfH(ex, ez) + 3.1, ez);
        standSeatGeos.push(ew);
      }
    }
    // Three contiguous rectangular flat/low-sloped off-white canopy bays + slender columns
    const bayLen = standLen / 3 - 1.2;
    const canopyTilt = standSide > 0 ? -0.06 : 0.06;
    for (let b = -1; b <= 1; b++) {
      const bu = b * (standLen / 3);
      const [bx, bz] = toW(bu, standSide * (rOut + 7.8));
      const by = surfH(bx, bz) + 12.2;
      const roofGeo = new THREE.BoxGeometry(bayLen, 0.52, 13.5);
      roofGeo.rotateX(canopyTilt);
      roofGeo.rotateY(-obb.th);
      roofGeo.translate(bx, by, bz);
      standCanopyGeos.push(roofGeo);
      // Thin fascia beam
      const fas = new THREE.BoxGeometry(bayLen, 0.68, 0.55);
      fas.rotateY(-obb.th);
      const [fx, fz] = toW(bu, standSide * (rOut + 1.3));
      fas.translate(fx, by - 0.1, fz);
      standRoofGeos.push(fas);
    }
    for (let i = 0; i <= 6; i++) {
      const u = -standLen * 0.5 + (standLen * i) / 6;
      const [cxp, czp] = toW(u, standSide * (rOut + 13.3));
      const cg = new THREE.BoxGeometry(0.5, 12.0, 0.5);
      cg.rotateY(-obb.th);
      cg.translate(cxp, surfH(cxp, czp) + 6.0, czp);
      standRoofGeos.push(cg);
    }

    // 4 tall stadium floodlight towers (2 west behind grandstand corners, 2 east)
    const mastDefs = [
      [-(straight * 0.5 + 12), standSide * (rOut + 15)],
      [straight * 0.5 + 12, standSide * (rOut + 15)],
      [-(straight * 0.5 + 12), -standSide * (rOut + 7)],
      [straight * 0.5 + 12, -standSide * (rOut + 7)],
    ];
    for (const [mu, mv] of mastDefs) {
      const [mx, mz] = toW(mu, mv);
      const my = surfH(mx, mz);
      const pole = new THREE.CylinderGeometry(0.24, 0.52, 24.0, 8);
      pole.translate(mx, my + 12.0, mz);
      floodlightMetalGeos.push(pole);
      // Aim head toward stadium center
      const aimYaw = Math.atan2(obb.cx - mx, obb.cz - mz);
      const head = new THREE.BoxGeometry(4.6, 2.2, 0.48);
      head.rotateX(0.32);
      head.rotateY(aimYaw);
      head.translate(mx, my + 24.3, mz);
      floodlightMetalGeos.push(head);
      const face = new THREE.BoxGeometry(4.2, 1.85, 0.12);
      face.translate(0, 0, 0.25);
      face.rotateX(0.32);
      face.rotateY(aimYaw);
      face.translate(mx, my + 24.3, mz);
      floodlightBulbGeos.push(face);
    }
  }
  addMerged(stadiumTurfGeos, M.stadiumTurf, '体育场草坪外圈');
  addMerged(stadiumCurbGeos, M.roadCurb, '体育场跑道缘石');
  addMerged(trackGeos, M.trackRed, '塑胶跑道');
  addMerged(trackLineGeos, M.trackLine, '跑道分道线');
  addMerged(fieldSectorGeos, M.fieldSector, '田赛扇形区');
  addMerged(standGoalGeos, M.whiteFrame, '足球门架', true, false);
  addMerged(standSeatGeos, M.stoneGrey, '看台台阶', true, true);
  addMerged(standRoofGeos, M.standingSeamGrey, '看台钢构与柱', true, true);
  addMerged(standCanopyGeos, M.canopyWhite, '看台三跨雨棚', true, true);
  addMerged(floodlightMetalGeos, M.greyMetalPanel, '体育场灯塔', true, false);
  addMerged(floodlightBulbGeos, M.lampBulb, '体育场灯盘', false, false);

  // ---------------- Detailed watertight campus buildings ----------------
  const bResult = buildDetailedBuildings(M, data, root, surfH);
  const hitBoxes = bResult.hitBoxes;

  // ---------------- Natural vegetation (6 leaf palettes + multi-lobed shrub clusters) ----------------
  const treePlacements = buildTreePlacements(data, boundary, surfH, rawH, nearRoad);
  const forecourt = buildForecourt(data, surfH, M, treePlacements);
  if (forecourt) root.add(forecourt);
  root.add(buildLibrarySquare(M, surfH, treePlacements));
  const trees = createTreeMeshes(treePlacements);
  root.add(trees.group);
  buildShrubs(data, root, surfH, boundary, nearRoad);

  // ---------------- Street lamps aligned cleanly onto raised sidewalks ----------------
  const lamps = createStreetLamps(M, data, boundary, surfH, waterOuterOnly);
  root.add(lamps.group);

  // ---------------- Campus street props (cars, bikes, bollards, benches, banners) ----------------
  const props = buildCampusProps(M, data, boundary, surfH, nearRoad);
  root.add(props);

  return {
    root,
    hitBoxes,
    outsideScenery, treePlacements, lampPositions: lamps.positions,
    lampBulbMat: lamps.bulbMat,
    lampGlowMat: lamps.glowMat,
    stats: {
      genericBuildings: data.buildings.length,
      trees: treePlacements.length,
      roads: data.roads.length,
    },
  };
}

function ringLen(poly) {
  let l = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    l += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return l;
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function categoryLabel(cat) {
  return { dorm: '学生公寓', teaching: '教学科研', dining: '餐饮服务', venue: '文体场馆', landmark: '图书文博', service: '校园配套' }[cat] || '校园建筑';
}

function stadiumCapsulePt(r, straight, t) {
  const half = straight / 2;
  const lineLen = straight;
  const arcLen = Math.PI * r;
  const total = 2 * lineLen + 2 * arcLen;
  let s = ((t % 1) + 1) % 1 * total;
  if (s < lineLen) return [half - s, -r];
  s -= lineLen;
  if (s < arcLen) {
    const a = -Math.PI / 2 - (s / arcLen) * Math.PI;
    return [-half + r * Math.cos(a), r * Math.sin(a)];
  }
  s -= arcLen;
  if (s < lineLen) return [-half + s, r];
  s -= lineLen;
  const a = Math.PI / 2 - (s / arcLen) * Math.PI;
  return [half + r * Math.cos(a), r * Math.sin(a)];
}

function buildTreePlacements(data, boundary, surfH, rawH, nearRoad) {
  const placements = [];
  const rnd = mulberry32(20261224);
  const buildingList = data.buildings;

  const excludeCircles = [
    { x: 171, z: 392, r: 86 },
    { x: 188, z: 521, r: 22 },
    { x: 194, z: 556, r: 26 },
    { x: -45, z: 425, r: 72 },
    { x: 25, z: 455, r: 40 },
    { x: -186, z: 548, r: 66 },
    { x: 233, z: 809, r: 22 },
    { x: 244, z: 870, r: 34 },
    { x: 239, z: 842, r: 22 },
    { x: 185, z: 854, r: 28 },
    { x: 296, z: 838, r: 28 },
    { x: -635, z: 27, r: 24 },
    { x: -4, z: 339, r: 44 },
    { x: 430, z: 391, r: 74 },
    { x: 225.6, z: -478.6, r: 42 },
    { x: -58, z: 638, r: 102 },
    { x: -519, z: -322, r: 92 },
    { x: -297, z: 706, r: 39 },
    { x: 5.5, z: 159.4, r: 46 },
    { x: 437.5, z: 534.3, r: 42 },
    { x: 441, z: 560, r: 22 },
    { x: -444, z: -74, r: 12 }, // Keep Xiangxuehai hexagonal pavilion clear
  ];
  const inExclude = (x, z) => excludeCircles.some(c => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r);
  const inBuilding = (x, z) => buildingList.some(b => pip(x, z, b.outer));
  const inWater = (x, z) => data.waters.some(w => pipAnyHole(x, z, w.outer, w.inners));
  const inPitch = (x, z) => data.pitches.some(p => pipAnyHole(x, z, p.outer, p.inners));

  const canPlace = (x, z, marginRoad = 3.2) => {
    if (x > 136 && x < 222 && z > 460 && z < 548) return false;
    if (inExclude(x, z) || inWater(x, z) || inBuilding(x, z) || inPitch(x, z) || nearRoad(x, z, marginRoad)) return false;
    return true;
  };

  // 1) Hill forests & wooded polygons (natural mixed evergreen/ochre/gold species)
  for (let z = -900; z <= 900; z += 12.2) {
    for (let x = -680; x <= 660; x += 12.2) {
      const jx = x + (rnd() - 0.5) * 9.5;
      const jz = z + (rnd() - 0.5) * 9.5;
      if (!pip(jx, jz, boundary)) continue;
      const h = rawH(jx, jz);
      let density = 0;
      if (h > 7) density = h > 18 ? 0.88 : 0.6;
      if (!density) {
        for (const g of data.greens) {
          if (g.kind === 'forest' && pip(jx, jz, g.outer)) { density = 0.74; break; }
        }
      }
      if (density > 0 && rnd() < density && canPlace(jx, jz, 3.4)) {
        const r = rnd();
        let species = 'camphor';
        if (h > 9) species = r < 0.44 ? 'camphor' : r < 0.84 ? 'hillOchre' : 'autumnGold';
        else species = r < 0.55 ? 'camphor' : r < 0.82 ? 'fresh' : 'hillOchre';
        placements.push({ x: jx, z: jz, y: surfH(jx, jz), s: 0.9 + rnd() * 0.65, tint: rnd(), species });
      }
    }
  }

  // 2) Park & garden trees (rich pink + white plum blossoms in Xiangxuehai!)
  for (let z = -880; z <= 880; z += 16) {
    for (let x = -660; x <= 650; x += 16) {
      const jx = x + (rnd() - 0.5) * 10;
      const jz = z + (rnd() - 0.5) * 10;
      if (!pip(jx, jz, boundary)) continue;
      let inPark = false;
      let isGarden = false;
      let isXXH = false;
      for (const g of data.greens) {
        if (g.kind === 'park' || g.kind === 'garden') {
          if (pip(jx, jz, g.outer)) {
            inPark = true;
            isGarden = g.kind === 'garden';
            if (g.name === '香雪海' || (jx < -390 && jx > -510 && jz < -70 && jz > -190)) isXXH = true;
            break;
          }
        }
      }
      if (inPark && rnd() < (isXXH ? 0.82 : isGarden ? 0.65 : 0.44) && canPlace(jx, jz, 3.4)) {
        let species = rnd() < 0.58 ? 'camphor' : rnd() < 0.86 ? 'fresh' : 'autumnGold';
        if (isXXH) species = rnd() < 0.5 ? 'blossomPink' : 'blossomWhite';
        else if (isGarden && rnd() < 0.16) species = rnd() < 0.5 ? 'blossomPink' : 'blossomWhite';
        placements.push({ x: jx, z: jz, y: surfH(jx, jz), s: 0.78 + rnd() * 0.5, tint: rnd(), species });
      }
    }
  }
  // Extra dense ring of plum blossoms framing Xiangxuehai hexagonal pavilion (-444, -74)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const rr = 13 + rnd() * 20;
    const tx = -444 + Math.cos(a) * rr;
    const tz = -74 + Math.sin(a) * rr;
    if (!inWater(tx, tz) && !inBuilding(tx, tz) && !nearRoad(tx, tz, 2.2)) {
      placements.push({
        x: tx, z: tz, y: surfH(tx, tz),
        s: 0.72 + rnd() * 0.34, tint: rnd(),
        species: i % 2 === 0 ? 'blossomPink' : 'blossomWhite',
      });
    }
  }

  // 3) Street avenue trees (camphor / plane tree / ginkgo mix)
  for (const r of data.roads) {
    if (!['residential', 'tertiary', 'living_street', 'service', 'secondary'].includes(r.type)) continue;
    const pts = r.pts;
    let carry = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 1) continue;
      const dx = (bx - ax) / segLen;
      const dz = (bz - az) / segLen;
      const nx = dz;
      const nz = -dx;
      let d = carry;
      while (d < segLen) {
        const px = ax + dx * d;
        const pz = az + dz * d;
        for (const side of [-1, 1]) {
          if (rnd() < 0.14) continue;
          const off = r.width / 2 + 4.4 + rnd() * 1.1;
          const tx = px + nx * off * side;
          const tz = pz + nz * off * side;
          if (!pip(tx, tz, boundary)) continue;
          if (canPlace(tx, tz, 2.4)) {
            const rv = rnd();
            const species = rv < 0.56 ? 'camphor' : rv < 0.87 ? 'fresh' : 'autumnGold';
            placements.push({ x: tx, z: tz, y: surfH(tx, tz), s: 1.02 + rnd() * 0.48, tint: rnd(), species });
          }
        }
        d += 12 + rnd() * 5.0;
      }
      carry = d - segLen;
    }
  }

  // 3b) Curated ceremonial central-axis boulevard tree allee (4 symmetrical shade rows flanking Jinda & Zhongda Rds!)
  // Intentionally ignores adjacent pedestrian footways so the real lush mall canopy renders continuously (satellite_south_axis_2026.png)
  for (let z = 592; z <= 814; z += 10.5) {
    if ((z > 699 && z < 721) || (z > 813 && z < 828)) continue; // keep Liangjiang & Sanjiang junctions open
    const ax = 198.5 + ((z - 586) / (893 - 586)) * (247.0 - 198.5);
    for (const off of [-32.0, -15.8, 15.8, 32.0]) {
      const tx = ax + off;
      const tz = z;
      if (!pip(tx, tz, boundary)) continue;
      if (inExclude(tx, tz) || inBuilding(tx, tz) || inWater(tx, tz) || inPitch(tx, tz)) continue;
      const rv = rnd();
      const species = rv < 0.62 ? 'camphor' : rv < 0.9 ? 'fresh' : 'autumnGold';
      placements.push({ x: tx, z: tz, y: surfH(tx, tz), s: 1.18 + rnd() * 0.42, tint: rnd(), species });
    }
  }
  // Framing shade rows outside the 8 South Gate totem pillars (z = 856..896)
  for (let z = 856; z <= 896; z += 10.0) {
    const ax = 198.5 + ((z - 586) / (893 - 586)) * (247.0 - 198.5);
    for (const off of [-39.0, 39.0]) {
      const tx = ax + off;
      const tz = z;
      if (!pip(tx, tz, boundary)) continue;
      if (inExclude(tx, tz) || inBuilding(tx, tz) || inWater(tx, tz) || inPitch(tx, tz) || nearRoad(tx, tz, 2.2)) continue;
      placements.push({ x: tx, z: tz, y: surfH(tx, tz), s: 0.95 + rnd() * 0.25, tint: rnd(), species: rnd() < 0.72 ? 'camphor' : 'fresh' });
    }
  }

  // Fine-grain lakeside plantings, with gaps for the paths, bridges and library stairs.
  for (const [x,z,n] of [[306,409,11],[309,379,9],[284,318,7],[121,455,5],[227,444,4],[-78,467,6],[-25,466,3]]) {
    for(let k=0;k<n;k++) {
      const tx=x+(rnd()-0.5)*14, tz=z+(k-n/2)*4.3;
      if(inWater(tx,tz) || inBuilding(tx,tz) || nearRoad(tx,tz,1) || (tx<243 && tz<438 && tx>90)) continue;
      placements.push({x:tx, z:tz, y:surfH(tx,tz), s:0.95+rnd()*0.64, tint:rnd(), species:rnd()<0.65?'fresh':'camphor'});
    }
  }

  // 4) Courtyard trees inside building inner holes
  for (const b of buildingList) {
    for (const inn of b.inners || []) {
      const [cx, cz] = centroid(inn);
      if (Math.abs(signedArea(inn)) > 140 && pip(cx, cz, inn)) {
        placements.push({ x: cx + (rnd() - 0.5) * 4, z: cz + (rnd() - 0.5) * 4, y: surfH(cx, cz), s: 0.78, tint: rnd(), species: rnd() < 0.7 ? 'camphor' : 'fresh' });
      }
    }
  }

  return placements;
}

function createTreeMeshes(placements) {
  const group = new THREE.Group();
  group.name = '校园植被';

  const bark = barkPBR();
  const trunkMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughness: 0.94, metalness: 0 });
  const trunkGeo = buildTreeTrunkBranchesGeometry();

  const canopyBroad = buildFoliageCrownGeometry(801, 20, 3.3, 2.8, 5.5);
  const canopyTall = buildFoliageCrownGeometry(802, 18, 2.45, 3.25, 6.1);
  const canopyBlossom = buildFoliageCrownGeometry(803, 18, 2.8, 2.3, 4.8);

  const speciesConfig = {
    camphor: { geo: canopyBroad, mat: leafClusterTexture(301, 'camphor'), scale: [1.0, 1.0, 1.0], list: [] },
    fresh: { geo: canopyTall, mat: leafClusterTexture(302, 'fresh'), scale: [0.9, 1.08, 0.9], list: [] },
    autumnGold: { geo: canopyTall, mat: leafClusterTexture(304, 'autumnGold'), scale: [0.86, 1.12, 0.86], list: [] },
    hillOchre: { geo: canopyBroad, mat: leafClusterTexture(305, 'hillOchre'), scale: [1.08, 0.94, 1.08], list: [] },
    blossomPink: { geo: canopyBlossom, mat: leafClusterTexture(306, 'blossomPink'), scale: [0.98, 0.82, 0.98], list: [] },
    blossomWhite: { geo: canopyBlossom, mat: leafClusterTexture(307, 'blossomWhite'), scale: [0.98, 0.82, 0.98], list: [] },
  };
  for (const t of placements) {
    (speciesConfig[t.species] || speciesConfig.camphor).list.push(t);
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  placements.forEach((t, i) => {
    const isBlossom = t.species === 'blossomPink' || t.species === 'blossomWhite';
    dummy.position.set(t.x, t.y - 0.12, t.z);
    dummy.rotation.set(0, t.tint * Math.PI * 2, 0);
    const trunk = t.plaza ? t.s * .65 : t.s;
    dummy.scale.set(trunk, t.s * (isBlossom ? 0.8 : 1.0), trunk);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(trunkMesh);

  for (const [key, cfg] of Object.entries(speciesConfig)) {
    if (!cfg.list.length) continue;
    const im = new THREE.InstancedMesh(cfg.geo, cfg.mat, cfg.list.length);
    im.name = '树冠_' + key;
    im.castShadow = true;
    im.receiveShadow = true;
    cfg.list.forEach((t, i) => {
      dummy.position.set(t.x, t.y - 0.08, t.z);
      dummy.rotation.set(0, t.tint * 6.283 + i * 0.71, 0);
      dummy.scale.set(t.s * cfg.scale[0], t.s * cfg.scale[1] * (0.94 + t.tint * 0.16), t.s * cfg.scale[2]);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      if (key.startsWith('blossom')) col.setRGB(0.98 + t.tint * 0.02, 0.96 + t.tint * 0.04, 0.97 + t.tint * 0.03);
      else col.setRGB(0.88 + t.tint * 0.22, 0.90 + t.tint * 0.16, 0.84 + t.tint * 0.18);
      im.setColorAt(i, col);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    group.add(im);
  }

  return { group, trunkMesh };
}

// Natural multi-lobed alpha-cutout shrub clusters (boxwood + red-tip photinia), zero bowling balls!
function buildShrubs(data, root, surfH, boundary, nearRoad) {
  const boxList = [];
  const photiniaList = [];
  const rnd = mulberry32(7744);
  const waterIn = (x, z) => data.waters.some(w => pip(x, z, w.outer));

  for (const b of data.buildings) {
    if (b.category === 'service') continue;
    const ring = b.outer;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const p2 = ring[(i + 1) % ring.length];
      const segLen = Math.hypot(p2[0] - a[0], p2[1] - a[1]);
      if (segLen < 6) continue;
      const mx = (a[0] + p2[0]) / 2;
      const mz = (a[1] + p2[1]) / 2;
      let nx = -(p2[1] - a[1]) / segLen;
      let nz = (p2[0] - a[0]) / segLen;
      if (pip(mx + nx * 0.8, mz + nz * 0.8, ring)) { nx = -nx; nz = -nz; }

      // Organic planting clusters with intentional gaps (not evenly spaced dots!)
      let s = 2.0 + rnd() * 1.6;
      while (s < segLen - 2.0) {
        if (rnd() < 0.34) { s += 2.2 + rnd() * 2.8; continue; }
        const clusterLen = 2 + Math.floor(rnd() * 3);
        const isPhotinia = rnd() < 0.28;
        for (let k = 0; k < clusterLen && s < segLen - 1.5; k++) {
          const off = 1.45 + rnd() * 1.25;
          const x = a[0] + (p2[0] - a[0]) * (s / segLen) + nx * off;
          const z = a[1] + (p2[1] - a[1]) * (s / segLen) + nz * off;
          s += 1.45 + rnd() * 0.7;
          if (!pip(x, z, boundary) || waterIn(x, z) || nearRoad(x, z, 1.8) || pip(x, z, ring)) continue;
          const entry = [x, surfH(x, z), z, 0.85 + rnd() * 0.75, 0.75 + rnd() * 0.65, rnd() * 6.28];
          (isPhotinia ? photiniaList : boxList).push(entry);
        }
        s += 1.6 + rnd() * 2.4;
      }
    }
  }

  const dummy = new THREE.Object3D();
  const makeBatch = (list, style, name, seed) => {
    if (!list.length) return;
    const g = buildShrubClusterGeometry(seed);
    const im = new THREE.InstancedMesh(g, shrubLeafMaterial(style), list.length);
    im.castShadow = true;
    im.receiveShadow = true;
    list.forEach(([x, y, z, sx, sy, r], i) => {
      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, r, 0);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.name = name;
    root.add(im);
  };
  makeBatch(boxList, 'boxwood', '黄杨灌木丛', 941);
  makeBatch(photiniaList, 'photinia', '红叶石楠灌木丛', 957);
}

function createStreetLamps(M, data, boundary, surfH, waters) {
  const group = new THREE.Group();
  group.name = '路灯';

  const positions = [];
  const usedGrid = new Set();
  for (const r of data.roads) {
    if (!['residential', 'tertiary', 'secondary', 'primary'].includes(r.type)) continue;
    const pts = r.pts;
    const sidewalkW = r.width >= 18 ? 2.2 : 1.55;
    let carry = 18;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1) continue;
      const dx = (bx - ax) / len;
      const dz = (bz - az) / len;
      let d = carry;
      while (d < len) {
        const side = (positions.length % 2 === 0) ? 1 : -1;
        // Stand cleanly on raised sidewalk centerline (+0.48), arm sweeping over asphalt road
        const off = r.width / 2 + sidewalkW * 0.5;
        const toRoadX = -dz * side;
        const toRoadZ = dx * side;
        const x = ax + dx * d - toRoadX * off;
        const z = az + dz * d - toRoadZ * off;
        const inWater = waters.some(w => pip(x, z, w.outer));
        const key = `${Math.round(x / 8)},${Math.round(z / 8)}`;
        if (!inWater && pip(x, z, boundary) && !usedGrid.has(key) && !(x > 130 && x < 236 && z > 460 && z < 575)) {
          usedGrid.add(key);
          const yaw = Math.atan2(toRoadX, toRoadZ);
          const gy = surfH(x, z) + 0.48;
          positions.push({ x, y: gy, z, yaw, gx: x + toRoadX * 1.85, gz: z + toRoadZ * 1.85, roadY: surfH(x + toRoadX * 1.85, z + toRoadZ * 1.85) });
        }
        d += 34;
      }
      carry = d - len;
    }
  }

  const bodyGeo = buildLampBodyGeometry();
  const lensGeo = buildLampLensGeometry();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#2e3338', roughness: 0.46, metalness: 0.58 });
  const poleMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, positions.length);
  const bulbMesh = new THREE.InstancedMesh(lensGeo, M.lampBulb, positions.length);
  poleMesh.castShadow = true;
  poleMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  positions.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(i, dummy.matrix);
    bulbMesh.setMatrixAt(i, dummy.matrix);
  });

  const glowGeo = new THREE.PlaneGeometry(24, 24);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMesh = new THREE.InstancedMesh(glowGeo, M.lampGlow, positions.length);
  positions.forEach((p, i) => {
    dummy.position.set(p.gx, p.roadY + 0.42, p.gz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    glowMesh.setMatrixAt(i, dummy.matrix);
  });
  glowMesh.renderOrder = 5;
  group.add(poleMesh, bulbMesh, glowMesh);
  return { group, bulbMat: M.lampBulb, glowMat: M.lampGlow, positions };
}

function facadeBoxUV(w, h, d, tileU, tileV, x, yBottom, z, yaw) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, h / 2, 0);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i);
    const py = p.getY(i);
    const pz = p.getZ(i);
    if (Math.abs(n.getY(i)) > 0.5) {
      uv[i * 2] = px / tileU;
      uv[i * 2 + 1] = pz / tileU;
    } else if (Math.abs(n.getX(i)) > 0.5) {
      uv[i * 2] = pz / tileU;
      uv[i * 2 + 1] = py / tileV;
    } else {
      uv[i * 2] = px / tileU;
      uv[i * 2 + 1] = py / tileV;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (yaw) g.rotateY(yaw);
  g.translate(x, yBottom, z);
  return g;
}

// Clean four-slope hip roof matching north academic groups in lib_2.jpeg
function buildHipRoofGeo(obb, yBase, rise) {
  const hw = obb.len * 0.5 + 0.55;
  const hd = obb.wid * 0.5 + 0.55;
  const ridgeHalf = Math.max(1.2, hw - hd * 0.85);
  const toW = (u, y, v) => [obb.cx + u * obb.c - v * obb.s, y, obb.cz + u * obb.s + v * obb.c];
  const fl = toW(-hw, yBase, hd);
  const fr = toW(hw, yBase, hd);
  const br = toW(hw, yBase, -hd);
  const bl = toW(-hw, yBase, -hd);
  const rl = toW(-ridgeHalf, yBase + rise, 0);
  const rr = toW(ridgeHalf, yBase + rise, 0);
  const pos = [
    ...fl, ...fr, ...rr, ...fl, ...rr, ...rl,
    ...br, ...bl, ...rl, ...br, ...rl, ...rr,
    ...bl, ...fl, ...rl,
    ...fr, ...br, ...rr,
  ];
  const uv = [];
  for (let i = 0; i < pos.length; i += 3) {
    uv.push(pos[i] / 6.0, pos[i + 2] / 6.0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return ensureUpwardNormals(g);
}

function buildDetailedBuildings(M, data, root, surfH) {
  const architecture = createArchitecture(root);
  const graniteLight = M.pbr.graniteLight;
  const graniteWarm = M.pbr.graniteWarm;
  const graniteGrey = M.pbr.graniteGrey;
  const brickGrey = greyBrickPBR([112, 116, 122], 211);
  const brickWarm = greyBrickPBR([134, 125, 114], 212);

  const mkStoneMat = (t, rough = 0.84) => new THREE.MeshStandardMaterial({
    map: t.map,
    normalMap: t.normalMap,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughnessMap: t.roughnessMap || null,
    roughness: rough,
    metalness: 0.03,
  });
  const matGraniteLight = mkStoneMat(graniteLight, 0.82);
  const matGraniteWarm = mkStoneMat(graniteWarm, 0.84);
  const matGraniteGrey = mkStoneMat(graniteGrey, 0.84);
  matGraniteGrey.color.set('#c5cccf');
  matGraniteWarm.color.set('#f7e7d1');
  const matBrickGrey = mkStoneMat(brickGrey, 0.86);
  matBrickGrey.normalScale.set(0.45, 0.45);
  const matBrickWarm = mkStoneMat(brickWarm, 0.86);
  matBrickWarm.normalScale.set(0.45, 0.45);
  matBrickWarm.color.set('#e8b79d');
  matBrickGrey.color.set('#b7c7d0');
  const matCoping = new THREE.MeshStandardMaterial({ color: '#c4c0b6', roughness: 0.78, metalness: 0.04 });
  const matSill = new THREE.MeshStandardMaterial({ color: '#c8c4ba', roughness: 0.76, metalness: 0.04 });
  const matMetalDark = new THREE.MeshStandardMaterial({ color: '#343a40', roughness: 0.45, metalness: 0.58 });
  const matGlass = windowGlassPBR();
  const matDormGlass = dormBalconyGlassPBR();

  const buckets = {
    graniteLight: { mat: matGraniteLight, geos: [], tu: graniteLight.worldSize, tv: graniteLight.worldSize },
    graniteWarm: { mat: matGraniteWarm, geos: [], tu: graniteWarm.worldSize, tv: graniteWarm.worldSize },
    graniteGrey: { mat: matGraniteGrey, geos: [], tu: graniteGrey.worldSize, tv: graniteGrey.worldSize },
    brickGrey: { mat: matBrickGrey, geos: [], tu: brickGrey.worldW, tv: brickGrey.worldH },
    brickWarm: { mat: matBrickWarm, geos: [], tu: brickWarm.worldW, tv: brickWarm.worldH },
  };
  const simpleWallGeos = [];
  const roofGeos = [];
  const roofLightGeos = [];
  const hipRoofGeos = [];
  const parapetGeos = [];
  const copingGeos = [];
  const equipGeos = [];
  const plinthGeos = [];
  const metalDetailGeos = [];
  const dormRailMats = [];
  const canopyGeos = [];

  const teachGlassMats = [];
  const teachGlassCols = [];
  const dormGlassMats = [];
  const dormGlassCols = [];
  const sillMats = [];
  const hitBoxes = [];

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const eul = new THREE.Euler();
  const col = new THREE.Color();

  const chooseScheme = (b) => {
    const hsh = hashString(b.id + b.name);
    if (b.category === 'dorm') {
      const s = hsh % 3;
      return {
        pier: s === 0 ? 'graniteWarm' : s === 1 ? 'brickWarm' : 'graniteLight',
        span: s === 0 ? 'brickWarm' : s === 1 ? 'graniteWarm' : 'brickWarm',
        bayTarget: 3.6, pierRatio: 0.27, spanRatio: 0.25,
      };
    }
    if (b.category === 'dining') return { pier:'graniteLight',span:'brickWarm',bayTarget:4.75,pierRatio:0.24,spanRatio:0.34 };
    if (/实验|工程|信息|科学/.test(b.name)) return { pier:'graniteGrey',span:'brickGrey',bayTarget:4.6,pierRatio:0.22,spanRatio:0.33 };
    const s = hsh % 4;
    if (s === 0) return { pier: 'graniteLight', span: 'brickGrey', bayTarget: 3.9, pierRatio: 0.32, spanRatio: 0.30 };
    if (s === 1) return { pier: 'graniteWarm', span: 'graniteWarm', bayTarget: 4.1, pierRatio: 0.30, spanRatio: 0.28 };
    if (s === 2) return { pier: 'graniteGrey', span: 'graniteLight', bayTarget: 3.8, pierRatio: 0.31, spanRatio: 0.30 };
    return { pier: 'graniteLight', span: 'brickWarm', bayTarget: 3.7, pierRatio: 0.31, spanRatio: 0.29 };
  };

  data.buildings.forEach((b, idx) => {
    const h = b.height;
    const yTop = b.yBase + h;
    const floorH = Math.max(2.9, h / Math.max(1, b.levels));
    const area = Math.abs(signedArea(b.outer));
    const isSmall = area < 280 || b.levels <= 1 || b.category === 'service';
    const isDorm = b.category === 'dorm';
    const obb = computeOBB(b.outer);

    // Pitched dark-tile hip roofs for select north/mid-campus low rectangular academic buildings (lib_2.jpeg!)
    const useHipRoof = !isSmall && b.category === 'teaching' && b.levels <= 4 &&
      (!b.inners || b.inners.length === 0) && b.outer.length <= 6 &&
      obb.cz < 200 && obb.len / Math.max(1, obb.wid) >= 1.28 && obb.wid < 24 && (hashString(b.id) % 3 !== 0);

    if (useHipRoof) {
      hipRoofGeos.push(buildHipRoofGeo(obb, yTop + 0.15, Math.min(5.2, obb.wid * 0.25)));
    } else {
      const roofGeo = flatPolygonGeometry(b.outer, b.inners);
      roofGeo.translate(0, yTop, 0);
      (isDorm ? roofLightGeos : roofGeos).push(roofGeo);
      const pg = parapetGeo(b.outer, [], yTop, 0.62, 0.95);
      if (pg) parapetGeos.push(pg);
      const copIn = insetPolygon(b.outer, 0.84);
      const copShape = new THREE.Shape(b.outer.map(([x, z]) => new THREE.Vector2(x, -z)));
      copShape.holes.push(new THREE.Path(copIn.map(([x, z]) => new THREE.Vector2(x, -z))));
      const cg = new THREE.ExtrudeGeometry(copShape, { depth: 0.18, bevelEnabled: false });
      cg.rotateX(-Math.PI / 2);
      cg.translate(0, yTop + 0.95, 0);
      copingGeos.push(cg);

      if (obb.len * obb.wid > 600 && b.levels >= 3) {
        const rnd = mulberry32(hashString(b.id));
        const nBoxes = Math.min(3, Math.floor(obb.len * obb.wid / 2100) + 1);
        for (let k = 0; k < nBoxes; k++) {
          const lx = (rnd() - 0.5) * obb.len * 0.45;
          const lz = (rnd() - 0.5) * obb.wid * 0.4;
          const wx = obb.cx + lx * obb.c - lz * obb.s;
          const wz = obb.cz + lx * obb.s + lz * obb.c;
          if (!pipAnyHole(wx, wz, b.outer, b.inners)) continue;
          const bw = 4.2 + rnd() * 5.2;
          const bd = 3.6 + rnd() * 4.2;
          const bh = 2.6 + rnd() * 1.8;
          const eg = new THREE.BoxGeometry(bw, bh, bd);
          eg.rotateY(-obb.th);
          eg.translate(wx, yTop + bh / 2 + 0.15, wz);
          equipGeos.push(eg);
        }
        for (let k = 0; k < 4; k++) {
          const wx = obb.cx + (rnd() - 0.5) * obb.len * 0.52;
          const wz = obb.cz + (rnd() - 0.5) * obb.wid * 0.42;
          if (!pipAnyHole(wx, wz, b.outer, b.inners)) continue;
          const eg = new THREE.BoxGeometry(2.0, 1.05, 1.15);
          eg.rotateY(-obb.th);
          eg.translate(wx, yTop + 0.52, wz);
          equipGeos.push(eg);
        }
      }
    }

    if (isSmall) {
      simpleWallGeos.push(extrudeWallsOnly(b.outer, b.inners, b.yBottom, yTop - b.yBottom, floorH, floorH * 7.2));
    } else {
      const insetDepth = 0.42;
      const scheme = chooseScheme(b);
      let longestEdge = null;
      let longestLen = 0;

      const processRing = (ring, isHole) => {
        const nRing = ring.length;
        for (let e = 0; e < nRing; e++) {
          const A = ring[e];
          const B = ring[(e + 1) % nRing];
          const dx = B[0] - A[0];
          const dz = B[1] - A[1];
          const L = Math.hypot(dx, dz);
          if (L < 0.35) continue;

          const tx = dx / L;
          const tz = dz / L;
          const mx = (A[0] + B[0]) / 2;
          const mz = (A[1] + B[1]) / 2;
          let nx = -tz;
          let nz = tx;
          let ok = false;
          for (const testOff of [0.8, 1.8, 3.2]) {
            if (pip(mx + nx * testOff, mz + nz * testOff, ring) === isHole) { ok = true; break; }
            if (pip(mx - nx * testOff, mz - nz * testOff, ring) === isHole) { nx = -nx; nz = -nz; ok = true; break; }
          }
          if (!ok && !isHole && pip(mx + nx, mz + nz, b.outer)) { nx = -nx; nz = -nz; }

          const yaw = Math.atan2(-tz, tx);
          const bPier = buckets[scheme.pier];
          const bSpan = buckets[scheme.span];

          // Short corner segment -> solid granite filler column (closes all corner light leaks!)
          if (L < 2.4) {
            const off = -insetDepth / 2 + 0.03;
            const wx = mx + off * nx;
            const wz = mz + off * nz;
            bPier.geos.push(facadeBoxUV(L + 0.25, yTop - b.yBottom, insetDepth + 0.14, bPier.tu, bPier.tv, wx, b.yBottom, wz, yaw));
            continue;
          }

          if (!isHole && L > longestLen) {
            longestLen = L;
            longestEdge = { A, B, mx, mz, tx, tz, nx, nz, yaw, L };
          }

          // Dark granite base plinth grounding wall cleanly to lawn
          if (!isHole) {
            const plOff = -insetDepth / 2 + 0.09;
            const pg = new THREE.BoxGeometry(L + 0.16, b.yBase - b.yBottom + 0.65, insetDepth + 0.16);
            pg.rotateY(yaw);
            pg.translate(mx + plOff * nx, (b.yBottom + b.yBase + 0.65) * 0.5, mz + plOff * nz);
            plinthGeos.push(pg);
          }

          // Tall teaching building top cornice overhang eaves (echoing admin_n_0.jpeg!)
          if (!isHole && b.category === 'teaching' && b.levels >= 6) {
            const eg = new THREE.BoxGeometry(L + 0.3, 0.35, 1.35);
            eg.rotateY(yaw);
            eg.translate(mx + 0.52 * nx, yTop - 0.15, mz + 0.52 * nz);
            metalDetailGeos.push(eg);
          }

          const nBays = Math.max(1, Math.round(L / scheme.bayTarget));
          const bayW = L / nBays;
          const pierW = Math.min(1.65, Math.max(0.75, bayW * scheme.pierRatio));
          const sh = floorH * scheme.spanRatio;

          // Vertical continuous piers
          for (let j = 0; j <= nBays; j++) {
            const u = j * bayW;
            const off = -insetDepth / 2 + 0.03;
            const wx = A[0] + u * tx + off * nx;
            const wz = A[1] + u * tz + off * nz;
            bPier.geos.push(facadeBoxUV(pierW, yTop - b.yBottom, insetDepth + 0.08, bPier.tu, bPier.tv, wx, b.yBottom, wz, yaw));
          }

          for (let f = 0; f < b.levels; f++) {
            const spanH = f === 0 ? sh + (b.yBase - b.yBottom) : sh;
            const yBottomSpan = f === 0 ? b.yBottom : b.yBase + f * floorH;
            const offSpan = -0.22;
            const wx = mx + offSpan * nx;
            const wz = mz + offSpan * nz;
            bSpan.geos.push(facadeBoxUV(L, spanH, 0.40, bSpan.tu, bSpan.tv, wx, yBottomSpan, wz, yaw));

            const yOpen0 = b.yBase + f * floorH + sh;
            const yOpen1 = b.yBase + (f + 1) * floorH;
            const wyCenter = (yOpen0 + yOpen1) / 2;
            const wh = (yOpen1 - yOpen0) + 0.36; // Generous vertical overlap seals spandrel seam

            for (let j = 0; j < nBays; j++) {
              const u = (j + 0.5) * bayW;
              const ow = bayW - pierW + 0.28; // Generous horizontal overlap seals pier seam
              if (ow < 0.5) continue;
              const offGlass = -0.24;
              const gx = A[0] + u * tx + offGlass * nx;
              const gz = A[1] + u * tz + offGlass * nz;
              const groundY = surfH(gx, gz);
              if (yOpen1 < groundY + 0.05) continue;

              eul.set(0, Math.atan2(nx, nz), 0);
              q.setFromEuler(eul);
              pos.set(gx, wyCenter, gz);
              scl.set(ow, wh, 1);
              m4.compose(pos, q, scl);

              const rHash = ((idx * 73856093) ^ ((e + (isHole ? 17 : 0)) * 19349663) ^ (f * 83492791) ^ (j * 2654435761)) >>> 0;
              const r1 = (rHash % 1000) / 1000;
              if (r1 < 0.16) col.setRGB(0.86, 0.89, 0.92);
              else if (r1 < 0.24) col.setRGB(1.08, 1.02, 0.92);
              else col.setRGB(1, 1, 1);

              if (isDorm) {
                dormGlassMats.push(...m4.elements);
                dormGlassCols.push(col.r, col.g, col.b);
                // Dormitory projecting balcony handrail bars (instanced for tiny GLB!)
                if (f >= 1 && !isHole) {
                  const railOff = 0.02;
                  const rx = A[0] + u * tx + railOff * nx;
                  const rz = A[1] + u * tz + railOff * nz;
                  pos.set(rx, yOpen0, rz);
                  eul.set(0, yaw, 0);
                  q.setFromEuler(eul);
                  scl.set(bayW - pierW + 0.04, 1, 1);
                  m4.compose(pos, q, scl);
                  dormRailMats.push(...m4.elements);
                }
              } else {
                teachGlassMats.push(...m4.elements);
                teachGlassCols.push(col.r, col.g, col.b);
              }

              // Projecting stone window sill
              const sillOff = -0.10;
              const sx = A[0] + u * tx + sillOff * nx;
              const sz = A[1] + u * tz + sillOff * nz;
              pos.set(sx, yOpen0 - 0.09, sz);
              eul.set(0, yaw, 0);
              q.setFromEuler(eul);
              scl.set(ow + 0.12, 0.11, isDorm ? 0.82 : 0.66);
              m4.compose(pos, q, scl);
              sillMats.push(...m4.elements);
            }
          }
        }
      };

      processRing(b.outer, false);
      for (const inn of b.inners || []) processRing(inn, true);

      // Entrance glass vestibule canopy + 2 stone entry steps on main facade (if L > 24m)
      if (longestEdge && longestEdge.L > 24) {
        const { mx, mz, nx, nz, yaw } = longestEdge;
        architecture.decorate(b, longestEdge, yTop, scheme);
        const cOff = 1.65;
        const canopy = new THREE.BoxGeometry(8.8, 0.32, 3.3);
        canopy.rotateY(yaw);
        canopy.translate(mx + cOff * nx, b.yBase + 4.15, mz + cOff * nz);
        canopyGeos.push(canopy);
        const step = new THREE.BoxGeometry(9.4, 0.38, 2.2);
        step.rotateY(yaw);
        step.translate(mx + 1.15 * nx, b.yBase + 0.12, mz + 1.15 * nz);
        plinthGeos.push(step);
      }
    }

    if (b.name) {
      const hg = new THREE.BoxGeometry(obb.len, yTop - b.yBottom, obb.wid);
      const hm = new THREE.Mesh(hg, new THREE.MeshBasicMaterial());
      hm.rotation.y = -obb.th;
      hm.position.set(obb.cx, (yTop + b.yBottom) / 2, obb.cz);
      hm.userData = {
        isBuilding: true,
        id: 'building-' + b.id, campusId: b.id,
        name: b.name,
        tag: categoryLabel(b.category),
        desc: `${b.levels} 层 · 高约 ${Math.round(h)} 米（轮廓来自 OpenStreetMap，层数与高度按标签及用途推算）`,
        anchor: new THREE.Vector3(obb.cx, yTop + 2, obb.cz),
        camPos: new THREE.Vector3(obb.cx + obb.len * 0.9 + 40, yTop + 38, obb.cz + obb.wid * 0.9 + 55),
        target: new THREE.Vector3(obb.cx, yTop * 0.45, obb.cz),
      };
      hitBoxes.push(hm);
    }
  });

  for (const key of Object.keys(buckets)) {
    const bk = buckets[key];
    if (!bk.geos.length) continue;
    const m = new THREE.Mesh(mergeSafe(bk.geos), bk.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = `立面构件_${key}`;
    root.add(m);
  }

  architecture.finish();
  M.detailWindowMats = [matGlass, matDormGlass];

  if (simpleWallGeos.length) {
    const m = new THREE.Mesh(mergeSafe(simpleWallGeos), M.facadeService);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  // WATERTIGHT GLASS SHADOWS: castShadow = true + shadowSide = DoubleSide -> ZERO waffle shadows!
  if (teachGlassMats.length) {
    const count = teachGlassMats.length / 16;
    const gm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), matGlass, count);
    gm.instanceMatrix.array.set(teachGlassMats);
    gm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(teachGlassCols), 3);
    gm.castShadow = true;
    gm.receiveShadow = true;
    gm.name = '教学楼内退玻璃窗';
    gm.computeBoundingSphere();
    root.add(gm);
  }
  if (dormGlassMats.length) {
    const count = dormGlassMats.length / 16;
    const dm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), matDormGlass, count);
    dm.instanceMatrix.array.set(dormGlassMats);
    dm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(dormGlassCols), 3);
    dm.castShadow = true;
    dm.receiveShadow = true;
    dm.name = '宿舍阳台推拉门窗';
    dm.computeBoundingSphere();
    root.add(dm);
  }
  if (sillMats.length) {
    const count = sillMats.length / 16;
    const sm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), matSill, count);
    sm.instanceMatrix.array.set(sillMats);
    sm.castShadow = true;
    sm.receiveShadow = true;
    sm.name = '石材窗台板';
    sm.computeBoundingSphere();
    root.add(sm);
  }

  const addM = (geos, mat, name, cast = true, rec = true) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeSafe(geos), mat);
    m.castShadow = cast;
    m.receiveShadow = rec;
    m.name = name;
    root.add(m);
  };
  addM(roofGeos, M.roof, '建筑屋面', true, true);
  addM(roofLightGeos, M.roofLight, '宿舍屋面', true, true);
  addM(hipRoofGeos, M.roofTileDark, '坡屋顶', true, true);
  addM(parapetGeos, M.parapet, '屋顶女儿墙', true, true);
  addM(copingGeos, matCoping, '女儿墙压顶', true, true);
  addM(equipGeos, M.roofEquip, '屋顶设备间', true, true);
  addM(plinthGeos, M.graniteDark, '建筑深色勒脚与台阶', true, true);
  addM(metalDetailGeos, matMetalDark, '高层遮阳挑檐', true, true);
  addM(canopyGeos, matMetalDark, '入口雨棚', true, true);
  if (dormRailMats.length) {
    const railUnitGeo = mergeSafe([
      new THREE.BoxGeometry(1, 0.07, 0.07).translate(0, 0.96, 0),
      new THREE.BoxGeometry(1, 0.045, 0.05).translate(0, 0.50, 0),
    ]);
    const dormRailIM = new THREE.InstancedMesh(railUnitGeo, matMetalDark, dormRailMats.length / 16);
    dormRailIM.instanceMatrix.array.set(dormRailMats);
    dormRailIM.receiveShadow = true;
    dormRailIM.name = '宿舍阳台栏杆';
    dormRailIM.computeBoundingSphere();
    root.add(dormRailIM);
  }

  return { hitBoxes };
}
