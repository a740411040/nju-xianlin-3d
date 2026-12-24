import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createCampusLife } from '../src/campusLife.js';
import { createMobility } from '../src/mobility.js';
import { createSoundscape } from '../src/soundscape.js';
import { pip, TerrainSampler } from '../src/utils.js';

const data = JSON.parse(await readFile(new URL('../public/data/campus.json', import.meta.url), 'utf8'));
const sampler = new TerrainSampler(data.terrain, data.landmarks?.observatory);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
const mobility = createMobility({ data, sampler });
const life = createCampusLife({ scene, data, sampler, mobility, camera });
const daytime = { hour: 12.15, weather: 'clear', season: 'spring', quality: 'high' };

function at(x, y, z, condition = daytime) {
  camera.position.set(x, y, z);
  life.update(0.08, condition);
  return life.getStats();
}

assert.ok(scene.children.includes(life.root));
const noon = at(179, 10, 485);
assert.ok(noon.walkers >= 30 && noon.cyclists >= 6 && noon.birds > 0);
assert.equal(noon.sound.context, 'idle', 'audio waits for opt-in');
assert.ok(noon.zones.duxia.visible > 0 && noon.zones.eryuan.visible > 0);
const campusStats = {
  duxia: noon.zones.duxia.visible,
  eryuan: noon.zones.eryuan.visible,
  jingwen: at(-42, 10, 454).zones.jingwen.visible,
  canteen456: at(-290, 10, 694).zones.canteen456.visible,
};
assert.ok(campusStats.jingwen >= 8 && campusStats.canteen456 >= 8);
assert.ok(at(-44, 8, 631).runners >= 2, 'runners use the track');

at(179, 10, 485);
const limbs = life.root.getObjectByName('四肢与车架');
const wheels = life.root.getObjectByName('自行车轮');
const motionBefore = [...limbs.instanceMatrix.array.slice(0, 128)];
const wheelsBefore = [...wheels.instanceMatrix.array.slice(0, 32)];
for (let i = 0; i < 8; i++) life.update(0.1, daytime);
assert.notDeepEqual([...limbs.instanceMatrix.array.slice(0, 128)], motionBefore, 'limb pose responds to time');
assert.notDeepEqual([...wheels.instanceMatrix.array.slice(0, 32)], wheelsBefore, 'bicycles move down their paths');
const rain = at(179, 10, 485, { ...daytime, weather: 'rain' });
assert.ok(rain.walkers < noon.walkers && rain.cyclists < noon.cyclists && rain.birds < noon.birds);
assert.ok(life.root.getObjectByName('学生撑伞').count > 0, 'students open umbrellas in rain');
at(179, 10, 485, daytime);
assert.equal(life.root.getObjectByName('学生撑伞').count, 0);
const sleep = at(179, 10, 485, { ...daytime, hour: 2, night: 1 });
assert.ok(sleep.walkers < rain.walkers && sleep.birds === 0);
assert.ok(sleep.shuttles.every(bus => !bus.visible));
assert.ok(at(179, 10, 485, { ...daytime, quality: 'low' }).instances < noon.instances);
assert.equal(at(820, 720, 1380).instances, 0);
const indoor = at(179, 10, 485, { ...daytime, indoors: true });
assert.equal(life.root.visible, false);
assert.equal(indoor.instances, 0);
assert.ok(indoor.sound.muted && indoor.shuttles.every(bus => !bus.visible));
assert.ok(at(179, 10, 485).instances > 0 && life.root.visible);

const close = at(182, 4, 452);
const portraitHeads = life.root.getObjectByName('学生面部');
const portraitFeatures = life.root.getObjectByName('眼眉与唇线');
const walkingArms = life.root.getObjectByName('磨圆上臂与大腿');
const shoes = life.root.getObjectByName('运动鞋');
assert.ok(close.peopleDetail.close >= 3 && close.peopleDetail.middle > 0);
assert.ok(portraitHeads.count === portraitFeatures.count && portraitHeads.count === close.peopleDetail.close);
assert.ok(close.peopleDetail.triangles < 185000 && close.peopleDetail.draws <= 23);
assert.ok(shoes.count > 0 && walkingArms.count > 0);

const shape = new THREE.Matrix4();
const vertex = new THREE.Vector3();
const shoePositions = shoes.geometry.getAttribute('position');
function lowestSole() {
  let lowest = Infinity;
  for (let i = 0; i < shoes.count; i++) {
    shoes.getMatrixAt(i, shape);
    for (let n = 0; n < shoePositions.count; n++) {
      vertex.fromBufferAttribute(shoePositions, n).applyMatrix4(shape);
      lowest = Math.min(lowest, vertex.y - mobility.ground(vertex.x, vertex.z));
    }
  }
  return lowest;
}
const sole = lowestSole();
assert.ok(sole > -.08 && sole < .04, 'minimum rendered shoe height near the pavement: ' + sole);
walkingArms.getMatrixAt(0, shape);
const limbBefore = shape.elements.slice(0, 12);
for (let i = 0; i < 6; i++) life.update(.04, daytime);
walkingArms.getMatrixAt(0, shape);
assert.notDeepEqual(shape.elements.slice(0, 12), limbBefore, 'joint angle changes during a real walking step');

const lower = at(182, 4, 452, { ...daytime, quality: 'low' });
assert.ok(lower.peopleDetail.close < close.peopleDetail.close);
assert.ok(lower.peopleDetail.triangles < close.peopleDetail.triangles);
const elevated = at(182, 73, 452);
assert.ok(elevated.peopleDetail.far > 0 && elevated.peopleDetail.close === 0 && portraitFeatures.count === 0);

at(182, 4, 452);
portraitHeads.getMatrixAt(0, shape);
vertex.setFromMatrixPosition(shape);
const cameraOverlap = vertex.clone();
camera.position.copy(cameraOverlap);
life.update(0, { ...daytime, mode: 'walk' });
for (let i = 0; i < portraitHeads.count; i++) {
  portraitHeads.getMatrixAt(i, shape);
  assert.ok(vertex.setFromMatrixPosition(shape).distanceTo(cameraOverlap) >= 1.08, 'the existing close-camera guard still culls faces');
}

// Whole strides, including the edges of the Duxia stair flights and
// cyclists passing between the pavement and the tree-lined court.
let soleSamples = 0, worstSole = Infinity;
for (const point of [[182,4,452],[233,2,437],[178,4,434],[-236,4,626],[195,3,565],[247,3,871]]) {
  for (let i=0;i<48;i++) {
    at(...point);
    soleSamples += shoes.count;
    worstSole = Math.min(worstSole, lowestSole());
  }
}
assert(soleSamples > 3000 && worstSole > -.03, 'shoes buried at the edge of a step or kerb: '+worstSole);
camera.position.copy(cameraOverlap);

const observedStops = new Set();
let moving = false;
let openDoors = false;
let previousDistance = null;
let wrapped = false;
for (let i = 0; i < 2250; i++) {
  life.update(0.15, { ...daytime, quality: 'low' });
  if (i % 5 !== 0) continue;
  const bus = life.getStats().shuttles[0];
  if (bus.atStop) {
    observedStops.add(bus.atStop);
    assert.equal(bus.speed, 0);
    if (bus.door > 0.9) openDoors = true;
  }
  if (bus.speed > 6) moving = true;
  if (previousDistance !== null && previousDistance > bus.distance + 1000) wrapped = true;
  previousDistance = bus.distance;
  assert.ok(!mobility.blocked(bus.x, bus.z, 'bike'));
  assert.ok(!data.buildings.some(building => pip(bus.x, bus.z, building.outer)));
  assert.ok(!data.waters.some(water => pip(bus.x, bus.z, water.outer)));
  assert.ok(Math.abs(bus.y - sampler.height(bus.x, bus.z) - 0.35) < 0.015);
}
assert.deepEqual([...observedStops].sort(), ['图书馆', '大学生活动中心', '学生食堂', '南大门'].sort());
assert.ok(moving && openDoors && wrapped, 'shuttle drives, opens its doors at stops and closes the loop');
life.dispose();
assert.equal(scene.children.includes(life.root), false);
assert.equal(await life.setSound(true), false);

class Parameter {
  value = 0;
  events = [];
  add(value, time, fade = 0) { this.value = value; this.events.push({ value, time, fade }); }
  setTargetAtTime(value, time, fade) { this.add(value, time, fade); }
  setValueAtTime(value, time) { this.add(value, time); }
  linearRampToValueAtTime(value, time) { this.add(value, time); }
}

class AudioNode {
  gain = new Parameter();
  pan = new Parameter();
  frequency = new Parameter();
  playbackRate = new Parameter();
  Q = { value: 0 };
  connect() {}
  disconnect() {}
  stop() { this.onended?.(); }
}

const clipsStarted = [];
class BrowserAudioMock {
  static latest;
  state = 'suspended';
  currentTime = 0;
  gains = [];
  constructor() { BrowserAudioMock.latest = this; }
  createGain() {
    const node = new AudioNode();
    this.gains.push(node);
    return node;
  }
  createStereoPanner() { return new AudioNode(); }
  createBiquadFilter() { return new AudioNode(); }
  createBufferSource() {
    const node = new AudioNode();
    node.start = (when, offset, duration) => clipsStarted.push({ when, offset, duration });
    return node;
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  decodeAudioData() { return Promise.resolve({ duration: 70 }); }
}

const realFetch = globalThis.fetch;
const realAudio = globalThis.AudioContext;
let loads = 0;
globalThis.AudioContext = BrowserAudioMock;
globalThis.fetch = async url => {
  loads++;
  assert.match(url, /\/audio\/campus\.mp3$/);
  return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
};
camera.position.set(283, 2, 416);
const mixer = createSoundscape(camera, mobility, [{ id: 'duxia', x: 283, z: 416 }]);
const conditions = { hour: 11, weather: 'rain', season: 'spring', mode: 'walk', speed: 1.8, indoors: false, night: 0 };
try {
  mixer.update(conditions);
  assert.equal(BrowserAudioMock.latest, undefined);
  assert.equal(await mixer.setEnabled(true), true);
  assert.equal(loads, 1);
  assert.equal(mixer.stats().ready, true);
  mixer.update(conditions);
  const offsets = clipsStarted.map(clip => clip.offset);
  assert.ok([0.72, 20.72, 30.72, 40.72, 50.72].every(offset => offsets.includes(offset)));
  assert.ok(clipsStarted.every(clip => clip.duration === 8.55));
  const context = BrowserAudioMock.latest;
  const firstLake = clipsStarted.find(clip => clip.offset === 30.72);
  context.currentTime = 8;
  mixer.update({ ...conditions, mode: 'bike', speed: 5 });
  const secondLake = clipsStarted.filter(clip => clip.offset === 30.72).at(-1);
  assert.ok(secondLake.when > firstLake.when && secondLake.when < firstLake.when + firstLake.duration);
  assert.ok(clipsStarted.some(clip => clip.offset === 60.72));
  assert.ok(context.gains[0].gain.value > 0);
  mixer.update({ ...conditions, indoors: true });
  assert.ok(mixer.stats().muted && context.gains[0].gain.value === 0);
  mixer.update(conditions);
  assert.ok(context.gains[0].gain.value > 0);
  assert.equal(await mixer.setEnabled(false), false);
  assert.equal(context.gains[0].gain.value, 0);
  assert.equal(await mixer.setEnabled(true), true);
  assert.equal(loads, 1, 'enabling sound again reuses the decoded source');
} finally {
  mixer.dispose();
  globalThis.fetch = realFetch;
  globalThis.AudioContext = realAudio;
}
assert.equal(BrowserAudioMock.latest.state, 'closed');
console.log(JSON.stringify({
  daytime: { walkers: noon.walkers, cyclists: noon.cyclists, runners: noon.runners, birds: noon.birds },
  campusStats, closeDetail: close.peopleDetail, plantedSole: sole, soleSamples, worstSole, shuttleStops: [...observedStops], samples: clipsStarted.length,
}));
