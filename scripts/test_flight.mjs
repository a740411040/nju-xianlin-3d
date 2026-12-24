import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMobility } from '../src/mobility.js';
import { centroid, pipAnyHole, TerrainSampler } from '../src/utils.js';

const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url), 'utf8'));
const sampler = new TerrainSampler(data.terrain);
const mobility = createMobility({ data, sampler });
const building = data.buildings.find(({ id }) => id === 'r8461730');
const roof = building.yBase + building.height;
const fly = (x, y, z, yaw = 0, pitch = 0) => ({ x, y, z, yaw, pitch, speed: 0 });
const heading = (from, to) => Math.atan2(to[0] - from[0], from[1] - to[1]);
const move = (m, state, input, hz, seconds, verify = () => {}) => {
  for (let i = 0; i < Math.round(hz * seconds); i++) {
    m.step(state, input, 1 / hz, 'fly');
    verify(state);
  }
  return state;
};
const entrance=mobility.prepareFlight(fly(-142.3,2.4,553.3));
assert(Math.abs(entrance.y-(sampler.height(-202,558)+.1+14.33+.65))<.015,
  'the gym lobby sits on a solid podium all the way down to the street');
const overBuilding = (state) => pipAnyHole(state.x, state.z, building.outer, building.inners);

const roofLanding = move(mobility, fly(-320, roof + 4, -430), { up: -1, sprint: true }, 10, 0.9);
assert(Math.abs(roofLanding.y - (roof + 0.65)) < 0.01, 'the 19.25 m building roof stops vertical descent');
assert(Math.abs(roofLanding.speed) < 0.01);
const recovered = mobility.prepareFlight(fly(-320, roof - 5, -430));
assert(Math.abs(recovered.y - roofLanding.y) < 0.01, 'entering flight inside a building recovers to its roof');
const directFlight = move(mobility, fly(-320, roof - 5, -430), { up: -1 }, 240, 0.05);
assert(directFlight.y >= roof + 0.64, 'flight step also recovers an embedded spawn');

const approaches = [
  { from: [-320, -470], to: [-320, -430], reached: (s) => s.z > -452 && s.z < -448 },
  { from: [-390, -421], to: [-368, -421], reached: (s) => s.x > -388 && s.x < -384 },
  { from: [-317, -330], to: [-317, -365], reached: (s) => s.z > -342 && s.z < -338 },
  { from: [-205, -430], to: [-245, -430], reached: (s) => s.x > -227 && s.x < -223 },
];
for (const { from, to, reached } of approaches) {
  const state = move(mobility, fly(from[0], 9, from[1], heading(from, to)), { forward: 1, sprint: true }, 10, 0.5,
    (sample) => assert(!overBuilding(sample), 'cardinal sprinting must remain outside the wall'));
  assert(reached(state), 'the player should reach the actual facade before being stopped');
  assert.equal(state.y, 9, 'a wall stop must not move the player to the roof');
}

const diagonal = move(mobility, fly(-350, 9, -475, Math.PI), { forward: 1, right: -1, sprint: true }, 10, 0.75,
  (sample) => assert(!overBuilding(sample), 'diagonal sprinting must remain outside the wall'));
assert(diagonal.x > -315, 'diagonal flight should slide along the facade');
assert(diagonal.z < -446 && diagonal.y === 9);

const flyover = move(mobility, fly(-320, roof + 7, -470, Math.PI), { forward: 1, sprint: true }, 60, 0.75);
assert(overBuilding(flyover), 'the same footprint is traversable above the roof and equipment');
assert.equal(flyover.y, roof + 7);
assert(Math.abs(flyover.z - (-470 + 72 * 0.75)) < 1e-7);

const courtyard = data.buildings.find(({ id }) => id === 'r2534398');
const [courtX, courtZ] = centroid(courtyard.inners[0]);
const courtFloor = mobility.ground(courtX, courtZ) + mobility.eyeHeight('fly');
const courtStart = fly(courtX, courtyard.yBase + courtyard.height + 5, courtZ);
const courtLanding = move(mobility, courtStart, { up: -1, sprint: true }, 60, 1);
assert(Math.abs(courtLanding.y - courtFloor) < 0.01, 'an open generic courtyard must remain vertically accessible');
const insideCourt = fly(courtX, courtFloor + 0.75, courtZ);
mobility.prepareFlight(insideCourt);
assert(Math.abs(insideCourt.y - courtFloor - 0.75) < 1e-7, 'entering flight inside an open courtyard keeps its altitude');

function fromLocal({ cx, cz, rotY }, x, z) {
  return [cx + Math.cos(rotY) * x + Math.sin(rotY) * z, cz - Math.sin(rotY) * x + Math.cos(rotY) * z];
}

const library = data.landmarks.duxia;
const [wingX, wingZ] = fromLocal(library, -53, 0);
const libraryBase = Math.max(sampler.rawHeight(library.cx, library.cz + 45), sampler.rawHeight(library.cx, library.cz - 30)) + 0.15;
const libraryLanding = move(mobility, fly(wingX, libraryBase + 39, wingZ), { up: -1 }, 60, 1);
assert(Math.abs(libraryLanding.y - (libraryBase + 27.57 + 0.65)) < 0.01, 'the Duxia Library wing must stop a descent above its terrace');

const admin = data.landmarks.adminNorth;
const flyPortal = (frame, startZ, endZ, eyeY) => {
  const a = fromLocal(frame, 0, startZ), b = fromLocal(frame, 0, endZ);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const state = move(mobility, fly(a[0], eyeY, a[1], heading(a, b)), { forward: 1 }, 240, length / 25);
  assert(Math.hypot(state.x - b[0], state.z - b[1]) < 0.2, 'the modeled opening should pass low flight');
};
flyPortal(admin, 35, -16, 5.4);
flyPortal({ cx: -635, cz: 27, rotY: -Math.PI / 2 - 0.12 }, 12, -10, 5.6);
const [adminX, adminZ] = fromLocal(admin, 0, 0);
const adminRoof = sampler.rawHeight(admin.cx, admin.cz) + 0.1 + 27.97;
const overAdmin = move(mobility, fly(adminX, adminRoof + 3, adminZ), { up: -1, sprint: true }, 10, 0.8);
assert(Math.abs(overAdmin.y - (adminRoof + 0.65)) < 0.01, 'the admin gate remains solid at roof altitude');

const sandbox = {
  boundary: [[-50, -50], [50, -50], [50, 50], [-50, 50]], roads: [],
  buildings: [{ id: 'test', levels: 3, category: 'teaching', yBase: 0, yBottom: -1, height: 12,
    outer: [[-10, -10], [10, -10], [10, 10], [-10, 10]] }],
};
const testMobility = createMobility({ data: sandbox, sampler: { height: () => 0 }, flightVolumes: [
  { outer: [[22, -7], [22.05, -7], [22.05, 7], [22, 7]], bottom: 0, top: 6 },
  { outer: [[-4, 21], [4, 21], [4, 25], [-4, 25]], bottom: 7, top: 8 },
] });

const slide = (hz) => move(testMobility, fly(-15, 8, -8, -Math.PI / 2), { forward: -1, right: -1, sprint: true }, hz, 0.3,
  (sample) => assert(sample.x <= -10.46 + 1e-6));
const lowRate = slide(10), highRate = slide(240);
assert(Math.abs(lowRate.x - highRate.x) < 0.01 && Math.abs(lowRate.z - highRate.z) < 0.01,
  '10 and 240 Hz must produce the same side-wall sliding');
assert(Math.abs(lowRate.z - (-8 + 72 * 0.3 / Math.SQRT2)) < 0.01, 'only motion into the wall should be removed');
assert(Math.abs(lowRate.y - 8) < 1e-8);

const thinWall = move(testMobility, fly(17, 3, 0, Math.PI / 2), { forward: 1, sprint: true }, 10, 0.4);
assert(Math.abs(thinWall.x - 21.54) < 0.01, 'a 5 cm wall must not be tunnelled through at 72 m/s');
const underCanopy = move(testMobility, fly(0, 4, 16, Math.PI), { forward: 1, sprint: true }, 10, 0.2);
assert(underCanopy.z > 29 && underCanopy.y === 4, 'an elevated connector must remain passable from below');
const canopy = move(testMobility, fly(0, 4, 23), { up: 1, sprint: true }, 10, 0.3);
assert(Math.abs(canopy.y - 6.65) < 0.01, 'pitching up into a suspended ceiling must stop on the underside');
const free = move(testMobility, fly(30, 21, 0, 1, 1.25), { forward: 1, right: 1, up: 1, sprint: true }, 10, 0.1);
assert(Math.abs(free.speed - 72) < 1e-8, 'combined pitch, strafe, and vertical input must respect the sprint speed');

console.log(`Validated roof ${roof.toFixed(2)} m, flight stopped at ${roofLanding.y.toFixed(2)} m, four facade approaches, diagonal sprint and flyover.`);
console.log(`10/240 Hz slides held x=${lowRate.x.toFixed(3)} / ${highRate.x.toFixed(3)}; courtyards, gates, thin walls and an elevated connector passed.`);
