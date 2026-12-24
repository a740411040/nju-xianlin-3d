import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker as NodeWorker } from 'node:worker_threads';
import { Scene } from 'three';
import { createMobility } from '../src/mobility.js';
import { createNavigation } from '../src/navigation.js';
import { TerrainSampler } from '../src/utils.js';

class FakeWorker {
  static latest;
  listeners = new Map();
  messages = [];

  constructor(url, options) {
    assert(url.pathname.endsWith('/routing.worker.js'));
    assert.equal(options.type, 'module');
    FakeWorker.latest = this;
  }

  addEventListener(type, callback) { this.listeners.set(type, callback); }
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
  result(id, points) { this.listeners.get('message')({ data: { type: 'result', id, points } }); }
  error() { this.listeners.get('error')({}); }
  routes() { return this.messages.filter((message) => message.type === 'route'); }
}

const originalWorker = globalThis.Worker;
globalThis.Worker = FakeWorker;
const scene = new Scene();
const mobility = {
  ground: (x, z) => x * 0.04 + z * 0.01,
  canTraverse: () => true,
  route: (from, to) => [from, to],
};
const navigation = createNavigation({ scene, data: {}, mobility });
const worker = FakeWorker.latest;
const group = scene.getObjectByName('步行导航');
assert(group?.isGroup);
assert.equal(worker.messages[0].type, 'init');

const old = navigation.start([0, 0], [10, 0], 'walk', '过时目标');
const active = navigation.start([0, 0], [20, 24], 'walk', '图书馆');
assert.equal(await old, false);
assert.equal(worker.routes().length, 1, 'only one route may execute while another is queued');
assert.equal(navigation.getState().status, 'planning');
assert.equal(navigation.getState().name, '图书馆');
worker.result(worker.routes()[0].id, [[0, 0], [10, 0]]);
assert.equal(worker.routes().length, 2);
assert.equal(group.children.length, 0, 'guide must ignore a stale worker result');
worker.result(worker.routes()[0].id, [[0, 0], [10, 0]]);
assert.equal(navigation.getState().status, 'planning');
worker.result(worker.routes()[1].id, [[0, 0], [20, 0], [20, 24]]);
assert.equal(await active, true);
assert.equal(navigation.getState().remaining, 44);
assert.equal(navigation.getState().status, 'following');
assert(group.children.length >= 5);

const ribbon = group.children[0];
const ribbonPositions = ribbon.geometry.getAttribute('position');
for (let i = 0; i < ribbonPositions.count; i++) {
  const clearance = ribbonPositions.getY(i) - mobility.ground(ribbonPositions.getX(i), ribbonPositions.getZ(i));
  assert(clearance > 0.06 && clearance < 0.08, 'ribbon must follow the slope within its clearance');
}
navigation.update(6, 0.1, 'walk', 0.2);
assert.equal(navigation.getState().remaining, 38);
assert.deepEqual(navigation.getState().points, [[6, 0], [20, 0], [20, 24]]);
assert.deepEqual(navigation.getState().next, [20, 0]);
assert(ribbon.geometry.drawRange.start > 0, 'the travelled section must stop rendering');

for (let i = 0; i < 4; i++) navigation.update(6, -12, 'walk', 0.28);
assert.equal(navigation.getState().status, 'planning');
assert(group.children.length >= 5, 'the previous guide should remain visible during an off-course recalculation');
const recalc = worker.routes().at(-1);
assert.deepEqual(recalc.from, [6, -12]);

navigation.update(6, -12, 'bike', 0.23);
assert.equal(navigation.getState().mode, 'bike');
assert.equal(group.children.length, 0, 'switching mode must remove the previous mode guide');
worker.result(recalc.id, [[6, -12], [20, 24]]);
const bike = worker.routes().at(-1);
assert.equal(bike.mode, 'bike');
assert.deepEqual(bike.to, [20, 24]);
worker.result(bike.id, [[6, -12], [18, -12], [18, 24]]);
assert.equal(navigation.getState().status, 'following');
assert.deepEqual(navigation.getState().end, [18, 24]);
navigation.update(18, 22, 'bike', 0.2);
assert.equal(navigation.getState().status, 'arrived');
assert.equal(navigation.getState().remaining, 0);
assert.deepEqual(navigation.getState().points, []);
assert.equal(group.children.length, 0);
navigation.update(18, 22, 'walk', 0.2);
assert.equal(navigation.getState().status, 'arrived');

const cancelled = navigation.start([0, 0], [30, 30], 'walk', '取消');
const cancelledId = worker.routes().at(-1).id;
navigation.cancel();
assert.equal(await cancelled, false);
worker.result(cancelledId, [[0, 0], [30, 30]]);
assert.equal(navigation.getState().status, 'idle');
assert.equal(group.children.length, 0);

const unreachable = navigation.start([0, 0], [35, 35], 'walk', '无路');
worker.result(worker.routes().at(-1).id, []);
assert.equal(await unreachable, false);
assert.equal(navigation.getState().status, 'unreachable');
const backup = navigation.start([0, 0], [9, 0], 'walk', '后备');
const idBeforeFailure = worker.routes().at(-1).id;
worker.error();
worker.result(idBeforeFailure, [[0, 0], [99, 0]]);
assert.equal(await backup, true);
assert(worker.terminated);
assert.deepEqual(navigation.getState().end, [9, 0]);
navigation.dispose();
assert(!scene.getObjectByName('步行导航'));
assert.equal(await navigation.start([0, 0], [1, 0], 'walk', '关闭'), false);
if (originalWorker === undefined) Reflect.deleteProperty(globalThis, 'Worker');
else globalThis.Worker = originalWorker;

// Run the browser Worker module in an actual Node thread with the same message interface.
const data = JSON.parse(readFileSync(new URL('../public/data/campus.json', import.meta.url), 'utf8'));
const realMobility = createMobility({ data, sampler: new TerrainSampler(data.terrain, data.landmarks?.observatory) });
const workerUrl = new URL('../src/routing.worker.js', import.meta.url).href;
const nodeAdapter = `
  import { parentPort } from 'node:worker_threads';
  globalThis.self = {
    addEventListener: (_, handler) => parentPort.on('message', (data) => handler({data})),
    postMessage: (message) => parentPort.postMessage(message),
  };
  await import(${JSON.stringify(workerUrl)});
`;
const thread = new NodeWorker(new URL(`data:text/javascript,${encodeURIComponent(nodeAdapter)}`));
try {
  const from = realMobility.destination('southgate');
  const to = realMobility.destination('duxia');
  const result = new Promise((resolve, reject) => {
    thread.once('message', resolve);
    thread.once('error', reject);
  });
  thread.postMessage({ type: 'init', data });
  thread.postMessage({ type: 'route', id: 43, from, to, mode: 'bike' });
  const message = await result;
  assert.equal(message.type, 'result');
  assert.equal(message.id, 43);
  assert.deepEqual(message.points[0], from);
  assert(message.points.length > 3);
  assert.notDeepEqual(message.points.at(-1), to, 'the bike thread must resolve the approach at the foot of the stairs');
  for (let i = 1; i < message.points.length; i++) {
    assert(realMobility.canTraverse(message.points[i - 1], message.points[i], 'bike'));
  }
} finally {
  await thread.terminate();
}

console.log('Validated worker routing, stale results, cancellation, rerouting, mode changes, arrival, fallback, and the ground guide.');
