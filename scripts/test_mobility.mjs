import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMobility, eyeHeight } from '../src/mobility.js';
import { TerrainSampler, pipAnyHole } from '../src/utils.js';

const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url), 'utf8'));
const sampler = new TerrainSampler(data.terrain, data.landmarks?.observatory);
const mobility = createMobility({ data, sampler });
const destination = mobility.destination;
const withTree = createMobility({data, sampler, trunks:[[...mobility.spawn, .31]]});
for (const mode of ['walk','bike']) {
  assert(withTree.blocked(...mobility.spawn,mode), 'tree trunk must block ground travel');
  assert(!withTree.blocked(...withTree.snap(...mobility.spawn,mode),mode));
}
assert(!withTree.blocked(...mobility.spawn,'fly'));
const ids = [
  'southgate', 'westgate', 'duxia', 'jingwen', 'fang', 'chuang', 'observatory', 'history', 'xingyun',
  'eryuan', 'ding', 'xiangxuehai', 'canteen456', 'swimming', 'adminNorth', 'lake', 'weihua',
];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const at = (state) => [state.x, state.z];
const stateAt = (point, mode = 'walk', yaw = 0) => ({
  x: point[0], z: point[1], y: mobility.ground(...point) + eyeHeight(mode), yaw, pitch: 0, speed: 0,
});

for (const id of ids) {
  const point = destination(id);
  assert(point?.length === 2, `missing destination ${id}`);
  assert(!mobility.blocked(...point), `${id} entrance is obstructed`);
  assert(Number.isFinite(mobility.ground(...point)), `${id} has an invalid elevation`);
}
assert.equal(destination('missing-place'), null);
for (const mode of ['walk','bike']) {
  assert(mobility.blocked(-235.8,626.7,mode), 'the pedestal must be solid');
  assert(!mobility.blocked(...destination('chuang'),mode), 'the sculpture must be approachable');
  assert(!mobility.canTraverse(destination('chuang'),[-235.8,626.7],mode));
}
assert(!mobility.blocked(...mobility.spawn));
assert.deepEqual(destination('adminnorth'), destination('adminNorth'));

let routeCount = 0;
let longestCalculationMs = 0;
for (const mode of ['walk', 'bike']) {
  for (const id of ids.slice(1)) {
    const start = performance.now();
    const path = mobility.route(destination('southgate'), destination(id), mode);
    longestCalculationMs = Math.max(longestCalculationMs, performance.now() - start);
    assert(path.length >= 2, `${mode} route to ${id} is disconnected`);
    assert.deepEqual(path[0], destination('southgate'));
    const terminal = path.at(-1);
    const endsBeforeStairs = mode === 'bike' && ['duxia', 'fang', 'canteen456'].includes(id);
    if (endsBeforeStairs) {
      assert(distance(terminal, destination(id)) < 40, `${id} bicycle approach is too far from the entrance`);
      assert(mobility.ground(...destination(id)) - mobility.ground(...terminal) > 2.5, `${id} bicycle route is not at the bottom of its steps`);
    } else {
      assert.deepEqual(terminal, destination(id));
    }
    for (let i = 1; i < path.length; i++) {
      assert(mobility.canTraverse(path[i - 1], path[i], mode), `${mode} route to ${id} crosses an obstacle at waypoint ${i}`);
    }
    if (mode === 'walk') {
      // Actually traverse all waypoints at high refresh rate. A successful
      // route query by itself can miss a joint narrower than one grid sample.
      const walker = stateAt(path[0]);
      for (const [x, z] of path.slice(1)) {
        let previous = Infinity;
        while (true) {
          const dx = x - walker.x, dz = z - walker.z;
          const remaining = Math.hypot(dx, dz);
          if (remaining < 1e-5) break;
          assert(remaining < previous - 1e-8,
            id + ' blocked on approach at ' + walker.x.toFixed(3) + ', ' + walker.z.toFixed(3));
          previous = remaining;
          walker.yaw = Math.atan2(dx, -dz);
          mobility.step(walker, { forward: 1, sprint: true }, Math.min(1/240, remaining/5.15), mode);
        }
      }
      assert(distance(at(walker), terminal) < .01);
    }
    routeCount++;
  }
}
const duxiaPath = mobility.route(destination('southgate'), destination('duxia'));
const duxiaDistance = duxiaPath.slice(1).reduce((total, point, i) => total + distance(duxiaPath[i], point), 0);
assert(duxiaDistance < 565, 'the route bypasses the bridge in front of the library');

// The approach, deck, and exit of the two library crossings and the two bridges near Jingwen.
for (const id of [187478937, 187478938, 164252642, 164252644]) {
  const bridge = data.roads.find((road) => road.id === id);
  const [ax, az] = bridge.pts[0], [bx, bz] = bridge.pts.at(-1);
  const length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const from = [ax - 22 * ux, az - 22 * uz], to = [bx + 22 * ux, bz + 22 * uz];
  const deck = [(ax + bx) / 2, (az + bz) / 2];
  assert(mobility.ground(...deck) > 1.6, `${id} deck must be above the canal`);
  assert(mobility.canTraverse(from, to), `${id} is not continuous on foot`);
  assert(mobility.canTraverse(from, to, 'bike'), `${id} is not continuous by bike`);
}

// Regression: a player turning west off the east bridge used to meet a
// 56 cm seam even though the route planner had accepted this same crossing.
const seam = [205.44254, 449.2713];
for (const hz of [10,60,120,240]) {
  const crossing = stateAt(seam, 'walk', -1.71667);
  for (let i = 0; i < hz; i++) mobility.step(crossing, {forward:1, sprint:true}, 1/hz);
  assert(Math.abs(distance(at(crossing), seam) - 5.15) < .001, 'blocked at the east bridge at '+hz+' Hz');
}

// Walk up the library's actual staircase through a lane between two handrails.
const library = data.landmarks.duxia;
const viewAngle = library.rotY;
const localPoint = (u, v) => [library.cx + u * Math.cos(viewAngle) + v * Math.sin(viewAngle),
  library.cz - u * Math.sin(viewAngle) + v * Math.cos(viewAngle)];
// Probe both sides and the centre of the former half-metre seam. Each
// tread must be continuous across the full entrance and meet the landing.
for (const u of [-13, 4, 13.98, 14.25, 14.52, 17.5]) {
  let last = mobility.ground(...localPoint(u, 49.7));
  for (let v = 49.45; v > 27; v -= .23) {
    const ground = mobility.ground(...localPoint(u,v));
    assert(ground >= last-.09 && ground <= last+.27, 'unexpected riser or hole at '+u+', '+v);
    last = ground;
  }
}
const bottom = localPoint(3.5, 53);
const top = destination('duxia');
assert(mobility.canTraverse(bottom, top));
assert(!mobility.canTraverse(bottom, top, 'bike'));
assert(mobility.blocked(...top, 'bike'));
const bikeStart = stateAt(top);
mobility.step(bikeStart, {}, 1 / 60, 'bike');
assert(!mobility.blocked(...at(bikeStart), 'bike') && distance(at(bikeStart), bottom) < 12);
const climber = stateAt(bottom, 'walk', -viewAngle);
const stairsY = climber.y;
for (let i = 0; i < 560; i++) mobility.step(climber, { forward: 1 }, 1 / 60, 'walk');
assert(climber.y - stairsY > 3.7, 'walking must climb the library steps');
assert(distance(at(climber), top) < 1.5, 'walking must reach the library entrance without entering its glass facade');
assert(Math.abs(climber.y - mobility.ground(...at(climber)) - eyeHeight('walk')) < 1e-6);

// Through the open bays at the west and administrative gates, with the adjacent masonry solid.
assert(mobility.canTraverse([-645, 25.8], [-622, 28.6]));
assert(mobility.blocked(-635.62, 32.13));
const admin = data.landmarks.adminNorth;
const adminPoint = (u, v) => [admin.cx + u * Math.cos(admin.rotY) + v * Math.sin(admin.rotY),
  admin.cz - u * Math.sin(admin.rotY) + v * Math.cos(admin.rotY)];
assert(mobility.canTraverse(adminPoint(0, -15), adminPoint(0, 34)));
assert(mobility.blocked(...adminPoint(14, 0)));
assert(mobility.blocked(-720, 48));

// Walking toward the lake stops at the shoreline. Flying can cross it and gain altitude.
const lake = data.waters.find((water) => water.name === '藜照湖');
const lakeCenter = [276, 388];
assert(mobility.blocked(...lakeCenter));
assert(mobility.blocked(...lakeCenter, 'bike'));
const lakeWalker = stateAt([319, 388], 'walk', -Math.PI / 2);
for (let i = 0; i < 420; i++) mobility.step(lakeWalker, { forward: 1, sprint: true }, 1 / 60, 'walk');
assert(!pipAnyHole(lakeWalker.x, lakeWalker.z, lake.outer, lake.inners));
assert(!mobility.blocked(...at(lakeWalker)));
assert(lakeWalker.x < 318, 'the player should reach the shore before stopping');
const shore = at(lakeWalker);
for (let i = 0; i < 60; i++) mobility.step(lakeWalker, { forward: 1, sprint: true }, 1 / 60, 'walk');
assert(distance(at(lakeWalker), shore) < 0.1);
const flyer = stateAt([319, 388], 'fly', -Math.PI / 2);
const initialY = flyer.y;
for (let i = 0; i < 100; i++) mobility.step(flyer, { forward: 1, up: 0.8 }, 1 / 60, 'fly');
assert(pipAnyHole(flyer.x, flyer.z, lake.outer, lake.inners));
assert(flyer.y > initialY + 20);

// The stadium interior provides a clear space for acceleration and braking measurements.
const cyclist = stateAt(destination('weihua'), 'bike');
mobility.step(cyclist, { right: 1 }, 1 / 60, 'bike');
assert.equal(cyclist.yaw, 0);
for (let i = 0; i < 70; i++) mobility.step(cyclist, { forward: 1 }, 1 / 60, 'bike');
assert(cyclist.speed > 4.5 && cyclist.speed < 5.4);
const acceleratedSpeed = cyclist.speed;
for (let i = 0; i < 20; i++) mobility.step(cyclist, { right: 1 }, 1 / 60, 'bike');
assert(cyclist.yaw > 0.15 && cyclist.speed > acceleratedSpeed - 0.6);
for (let i = 0; i < 35; i++) mobility.step(cyclist, { brake: true }, 1 / 60, 'bike');
assert(cyclist.speed < 0.02, 'braking must stop the bicycle');

// Synthetic walls exercise continuous collision and a courtyard hole with no exit.
const testData = {
  boundary: [[-30, -30], [30, -30], [30, 30], [-30, 30]], roads: [],
  buildings: [
    { outer: [[-0.1, -8], [0.1, -8], [0.1, 8], [-0.1, 8]] },
    { outer: [[10, 10], [25, 10], [25, 25], [10, 25]], inners: [[[14, 14], [21, 14], [21, 21], [14, 21]]] },
  ],
};
const sample = createMobility({ data: testData, sampler: { height: () => 0 } });
assert(!sample.canTraverse([-2, 0], [2, 0]));
assert(sample.route([-2, 0], [2, 0]).length >= 3);
assert(!sample.blocked(17, 17));
assert.deepEqual(sample.route([8, 8], [17, 17]), []);
const sliding = { x: -2, z: 5, y: 1.68, yaw: Math.PI / 4, pitch: 0, speed: 0 };
for (let i = 0; i < 22; i++) sample.step(sliding, { forward: 1, sprint: true }, 1 / 20, 'walk');
assert(sliding.x < -0.4 && sliding.z < 1.6, 'movement should slide along the thin wall without tunneling');

console.log(`Validated ${ids.length} entrances, ${routeCount} campus routes, including ${ids.length - 1} full 240 Hz walks, four canal crossings, and movement physics.`);
console.log(`South Gate to Duxia walk ${Math.round(duxiaDistance)} m. Slowest route calculation ${Math.round(longestCalculationMs)} ms.`);
