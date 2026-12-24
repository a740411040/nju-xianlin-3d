import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { ribbonSideCurbGeo } from '../src/campusBuilder.js';
import { createMobility } from '../src/mobility.js';
import { computeStripNormals, createRoadJunctions } from '../src/roadJunctions.js';
import { centroid, TerrainSampler } from '../src/utils.js';

const near = (actual, expected) => assert(Math.abs(actual - expected) < 0.001, `${actual} differs from ${expected}`);
const road = (id, pts, width, type = 'residential') => ({ id, pts, width, type });
const level = [0, 0];
const a = road(1, [[-18, 0], [18, 0]], 8);
const b = road(2, [[0, -16], [0, 0]], 6, 'service');
const nearbyPath = road(3, [[-9, -11], [9, -11]], 3.2, 'footway');
const junctions = createRoadJunctions();
for (const way of [a, b]) junctions.add(way, way.pts, computeStripNormals(way.pts), level);
const side = (clip, y = 0) => ribbonSideCurbGeo(a.pts, computeStripNormals(a.pts), 4, 1.55, 1, () => y, 0.48, 0.22, 2.4, clip);
const surfaceAt = (geometry, x, z) => {
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  const ray = new Raycaster(new Vector3(x, 25, z), new Vector3(0, -1, 0));
  return ray.intersectObject(mesh)[0]?.point.y;
};
const trimmed = side({ junctions, roadId: a.id, lifts: level });
assert.equal(surfaceAt(trimmed, 0, -4.7), undefined, 'the curb must end at the joined asphalt');
near(surfaceAt(trimmed, 8, -4.7), 0.48);
near(surfaceAt(side(null), 0, -4.7), 0.48);
near(surfaceAt(side({ junctions, roadId: a.id, lifts: [2, 2] }, 2), 0, -4.7), 2.48);
const positions = trimmed.getAttribute('position');
let endCap = false;
for (let i = 0; i < positions.count; i++) {
  if (Math.abs(Math.abs(positions.getX(i)) - 3) < 1e-4 && positions.getY(i) < 0.24 && positions.getZ(i) < -4.8) endCap = true;
}
assert(endCap, 'the exposed cut should have a closed side face');

const testData = { boundary: [[-30, -30], [30, -30], [30, 30], [-30, 30]], roads: [a, b, nearbyPath] };
const flat = createMobility({ data: testData, sampler: { height: () => 0 } });
near(flat.ground(0, -4.7), 0.34);
near(flat.ground(0, -11), 0.34);
near(flat.ground(8, -4.7), 0.48);
near(flat.ground(8, -11), 0.36);
assert(flat.canTraverse([0, -15], [0, 8], 'bike'));

const stitched = createRoadJunctions();
for (const way of [road(4, [[-18, 0], [0, 0]], 9.5), road(5, [[0, 0], [18, 1.8]], 8)]) {
  stitched.add(way, way.pts, computeStripNormals(way.pts), level);
}
const seams = stitched.closeSeams();
assert(seams.length > 0, 'a small gap between angled road continuations should be filled');
for (const seam of seams) assert(stitched.covers(...centroid(seam)), 'the asphalt fill must also be part of the shared coverage');

const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url), 'utf8'));
const sampler = new TerrainSampler(data.terrain);
const mobility = createMobility({ data, sampler });
for (const [x, z] of [
  [-256.84, 623.91], [-256.84, 626.7], [-256.1, 621.1], [-255, 625.8], [-252.75, 623.5],
  [-244.92, 622.48], [-244.5, 623.5], [-224, 620.7], [-222.52, 620.91], [-222, 618.9], [-220, 622],
  [238, 200.8], [241, 200.6], [237.2, 198.7], [236.5, 201.1],
]) near(mobility.ground(x, z) - sampler.rawHeight(x, z), 0.34);

console.log('Validated continuous carriageway height at 15 real campus probes, plus curb meshes, closed cuts, retained bridge curbs and joined asphalt.');
