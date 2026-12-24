import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pip(x, z, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

export function pipAnyHole(x, z, outer, inners) {
  if (!pip(x, z, outer)) return false;
  for (const inn of inners || []) {
    if (pip(x, z, inn)) return false;
  }
  return true;
}

export function signedArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

export function centroid(poly) {
  let x = 0, z = 0;
  for (const p of poly) { x += p[0]; z += p[1]; }
  return [x / poly.length, z / poly.length];
}

// Convert [x, z] (Three XZ plane, y up) to THREE.Vector2 for THREE.Shape.
// ShapeGeometry / ExtrudeGeometry map shape (x, y) -> local (x, y, zExtrude);
// after rotateX(-PI/2), shape (x, y) -> world (x, 0, -y). So pass shapeY = -z to get world z!
export function shapeFromXZ(poly, inners = []) {
  const outerCCW = signedArea(poly) < 0 ? poly : [...poly].reverse();
  const shape = new THREE.Shape(outerCCW.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const hole of inners) {
    if (hole.length < 3) continue;
    const h = signedArea(hole) > 0 ? hole : [...hole].reverse();
    shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  }
  return shape;
}

// Flat horizontal polygon geometry in XZ plane at y = 0 with holes.
export function flatPolygonGeometry(poly, inners = []) {
  const shape = shapeFromXZ(poly, inners);
  const geo = new THREE.ShapeGeometry(shape, 2);
  geo.rotateX(-Math.PI / 2);
  // Ensure upward normals after rotation (rotateX(-PI/2) maps +z normal to +y)
  geo.computeVertexNormals();
  return geo;
}

// Normalizes attributes so any set of geometries can merge cleanly while PRESERVING index buffers.
export function normalizeGeo(geo, withColor = false) {
  const g = geo.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const count = g.getAttribute('position').count;
  if (!g.index) {
    const idx = count <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (withColor && !g.getAttribute('color')) {
    const arr = new Float32Array(count * 3).fill(1);
    g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && !(withColor && key === 'color')) {
      g.deleteAttribute(key);
    }
  }
  return g;
}

export function mergeSafe(geos, withColor = false) {
  const clean = geos.filter(Boolean).map(g => normalizeGeo(g, withColor));
  if (!clean.length) return null;
  const merged = mergeGeometries(clean, false);
  for (const g of clean) g.dispose();
  return merged;
}

export function boxGeo(w, h, d, x = 0, y = 0, z = 0, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

// Extrude a polygon given in local XZ (where +z is local front/south) upward along local +Y.
// Returns geometry with base at y = yBase and height h.
export function extrudeLocalXZ(poly, inners, yBase, h, bevel = false) {
  // Build shape in (x, -z) then rotateX(-PI/2) so extrusion +z_shape becomes +y_world? Check:
  // shape (sx, sy), extrude depth d along +z_e. rotateX(-PI/2): (x, y, z) -> (x, z, -y).
  // So local world X = sx, local world Y = z_e (0..d), local world Z = -sy.
  // To get local world Z = z_poly, set sy = -z_poly. Then local world Z = z_poly, Y = z_e.
  const shape = shapeFromXZ(poly, inners);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: bevel,
    bevelThickness: bevel ? 0.25 : 0,
    bevelSize: bevel ? 0.25 : 0,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yBase, 0);
  return geo;
}

// Set UVs in meters based on world/local coordinates so textures tile consistently.
// wallFloorH: vertical meters per texture tile; wallTileW: horizontal meters per texture tile.
export function applyMeterUVs(geo, floorH = 3.6, tileW = 14.4, roofTile = 18) {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  if (!norm) geo.computeVertexNormals();
  const n = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ny = n.getY(i), nx = n.getX(i), nz = n.getZ(i);
    if (Math.abs(ny) > 0.75) {
      uv[i * 2] = x / roofTile;
      uv[i * 2 + 1] = z / roofTile;
    } else {
      // tangent along wall in XZ is (-nz, nx)
      const u = x * (-nz) + z * nx;
      uv[i * 2] = u / tileW;
      uv[i * 2 + 1] = y / floorH;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Inset a polygon by moving each vertex along average inward normal (approx for convex-ish rings).
export function insetPolygon(poly, dist) {
  const n = poly.length;
  const area = signedArea(poly);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = poly[(i - 1 + n) % n], p1 = poly[i], p2 = poly[(i + 1) % n];
    let e1x = p1[0] - p0[0], e1z = p1[1] - p0[1];
    let e2x = p2[0] - p1[0], e2z = p2[1] - p1[1];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    // For CCW in xz with positive signedArea (x right, z down = CW visually), inward normal is (ez, -ex) or (-ez, ex)
    const sign = area > 0 ? -1 : 1;
    const n1x = sign * e1z / l1, n1z = -sign * e1x / l1;
    const n2x = sign * e2z / l2, n2z = -sign * e2x / l2;
    let nx = n1x + n2x, nz = n1z + n2z;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl; nz /= nl;
    out.push([p1[0] + nx * dist, p1[1] + nz * dist]);
  }
  if (Math.abs(signedArea(out)) > Math.abs(area) && Math.abs(dist) > 0.001) {
    return out.map((p, i) => {
      const ox = poly[i][0], oz = poly[i][1];
      return [ox - (p[0] - ox), oz - (p[1] - oz)];
    });
  }
  return out;
}

export function resampleRing(poly, N) {
  const n = poly.length;
  const closed = [...poly, poly[0]];
  const segs = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = closed[i], b = closed[i + 1];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push({ a, b, start: total, len: d });
    total += d;
  }
  const out = [];
  let idx = 0;
  for (let k = 0; k < N; k++) {
    const target = (k / N) * total;
    while (idx < segs.length - 1 && target > segs[idx].start + segs[idx].len) idx++;
    const s = segs[idx];
    const t = s.len > 1e-6 ? (target - s.start) / s.len : 0;
    out.push([s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]);
  }
  return out;
}

export function scalePolygon(poly, factor) {
  const [cx, cz] = centroid(poly);
  return poly.map(([x, z]) => [cx + (x - cx) * factor, cz + (z - cz) * factor]);
}

export function pointToSegmentDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx, qz = az + t * dz;
  return { dist: Math.hypot(px - qx, pz - qz), t, qx, qz };
}

export class TerrainSampler {
  constructor(tData, observatory) {
    this.x0 = tData.x0;
    this.z0 = tData.z0;
    this.step = tData.step;
    this.nx = tData.nx;
    this.nz = tData.nz;
    this.scale = tData.scale;
    this.h = tData.heights;
    this.carveWaters = [];
    if (observatory) {
      const { x, z } = observatory;
      this.terrace = { x, z, y: this.rawHeight(x, z) };
    }
  }

  addWaterCarves(waters) {
    this.carveWaters = waters.map(w => ({ outer: w.outer, inners: w.inners || [], level: w.level }));
  }

  rawHeight(x, z) {
    const fx = (x - this.x0) / this.step;
    const fz = (z - this.z0) / this.step;
    const ix = Math.max(0, Math.min(this.nx - 2, Math.floor(fx)));
    const iz = Math.max(0, Math.min(this.nz - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix));
    const tz = Math.max(0, Math.min(1, fz - iz));
    const i00 = iz * this.nx + ix;
    const h00 = this.h[i00], h10 = this.h[i00 + 1];
    const h01 = this.h[i00 + this.nx], h11 = this.h[i00 + this.nx + 1];
    const a = h00 + (h10 - h00) * tx;
    const b = h01 + (h11 - h01) * tx;
    const y = (a + (b - a) * tz) * this.scale;
    // The source grid has 25 m cells. Grade the observatory site across the
    // crescent and adjoining dome so the hill cannot cut through the doors.
    const pad = this.terrace;
    if (pad && Math.abs(x - pad.x) < 76 && Math.abs(z - pad.z) < 76) {
      const r = Math.hypot(x - pad.x, z - pad.z);
      return THREE.MathUtils.lerp(pad.y, y, THREE.MathUtils.smoothstep(r, 42, 76));
    }
    return y;
  }

  height(x, z) {
    let h = this.rawHeight(x, z);
    for (const w of this.carveWaters) {
      const level = w.level;
      if (h < level - 1.5 || h > level + 8) {
        // quick vertical reject only if far below/above; still test pip for robustness
      }
      if (pip(x, z, w.outer)) {
        let inHole = false;
        for (const inn of w.inners) if (pip(x, z, inn)) { inHole = true; break; }
        if (!inHole) h = Math.min(h, level - 1.6);
      }
    }
    return h;
  }
}

// Parapet ring geometry sitting at yTop around outer edge.
export function parapetGeo(outer, inners, yTop, thick = 0.65, h = 1.1) {
  const inner = insetPolygon(outer, thick);
  const geo = extrudeLocalXZ(outer, [inner], yTop, h);
  applyMeterUVs(geo, 4, 16);
  const list = [geo];
  for (const inn of inners || []) {
    if (inn.length < 3) continue;
    // thin ring on inner courtyard edge (slightly inside courtyard)
    const ringShape = outerShapeRing(inn, 0.7);
    if (ringShape) list.push(ringShape.translate(0, yTop, 0));
  }
  return mergeSafe(list);
}

function outerShapeRing(inn, thick) {
  const inner = insetPolygon(inn, thick);
  const g = extrudeLocalXZ(inn, [inner], 0, 0.9);
  applyMeterUVs(g, 4, 16);
  return g;
}

