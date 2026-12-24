import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInteriors } from '../src/interiors.js';

const interiors = createInteriors();
const ids = ['duxia', 'jingwen', 'canteen456', 'fang', 'observatory'];
assert.deepEqual(interiors.getStats().availableIds, ids);
assert.equal(interiors.has('toString'), false);
assert.equal(interiors.enter('missing'), null);

function reachableHotspots(spawn, points) {
  const initial = { ...spawn, speed: 5, yaw: 0 };
  const states = [initial];
  const visited = new Set();
  const found = new Map();
  for (let i = 0; i < states.length && found.size < points.length; i++) {
    const state = states[i];
    const key = `${state.x.toFixed(2)},${state.z.toFixed(2)}`;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const point of points) {
      if (found.has(point.label)) continue;
      const facing = { ...state, yaw: Math.atan2(point.x - state.x, state.z - point.z) };
      if (interiors.prompt(facing) === point.label) found.set(point.label, facing);
    }
    for (const [right, forward] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const next = { ...state };
      interiors.step(next, { forward, right }, 0.1);
      if (next.x !== state.x || next.z !== state.z) states.push(next);
    }
  }
  return found;
}

for (const id of ids) {
  assert.equal(interiors.has(id), true);
  const { scene, spawn, name } = interiors.enter(id);
  const stats = interiors.getStats();
  assert.equal(stats.activeId, id);
  assert.equal(stats.name, name);
  assert.ok(scene.isScene && scene.children.length > 20);
  assert.ok(stats.collisionCount >= 5);
  assert.ok(spawn.y >= 1.5 && spawn.y <= 1.8);
  assert.equal(interiors.prompt(spawn), '');
  assert.equal(interiors.interact(spawn), '');

  const a = { ...spawn };
  const b = { ...spawn, yaw: Math.PI / 2 };
  interiors.step(a, { forward: 1, right: 0 }, 0.1);
  interiors.step(b, { forward: 1, right: 0 }, 0.1);
  assert.ok(a.z < spawn.z && Math.abs(a.x - spawn.x) < 1e-9);
  assert.ok(b.x > spawn.x && Math.abs(b.z - spawn.z) < 1e-9);
  const wall = { ...spawn, yaw: Math.PI };
  for (let i = 0; i < 100; i++) interiors.step(wall, { forward: 1, right: 0, sprint: true }, 0.49);
  assert.ok(wall.z < stats.bounds.far - 0.28 && wall.z > spawn.z);

  const states = reachableHotspots(spawn, stats.hotspots);
  assert.equal(states.size, stats.hotspots.length, `${id} has unreachable hotspots`);
  for (const [label, state] of states) {
    assert.equal(interiors.prompt(state), label);
    const on = interiors.interact(state);
    if (label === '离开室内') {
      assert.equal(on, 'exit');
    } else {
      assert.ok(on.length > 0 && on !== 'exit');
      assert.notEqual(interiors.interact(state), on, `${id} hotspot did not toggle`);
    }
  }
  interiors.update(0.033, { hour: 13, night: false });
  const daylight = scene.background.clone();
  interiors.update(0.033, { hour: 23, night: true });
  assert.ok(scene.background.r < daylight.r);

  const geometry = scene.children.find(child => child.isInstancedMesh).geometry;
  let disposed = false;
  geometry.addEventListener('dispose', () => { disposed = true; });
  interiors.exit();
  assert.ok(disposed && scene.children.length === 0);
  assert.equal(interiors.getStats().activeId, null);
  assert.equal(interiors.prompt(spawn), '');
  console.log(`${id}: movement, bounds, ${states.size} reachable hotspots, light and disposal passed`);
}

const library = interiors.enter('duxia');
const bookshelf = { ...library.spawn, x: 6.05, z: 7.1, yaw: 0 };
for (let i = 0; i < 15; i++) interiors.step(bookshelf, { forward: 1 }, 0.1);
assert.ok(bookshelf.z > 6.68 && bookshelf.z < 7.1, 'walking through a bookshelf');
const replacement = interiors.enter('fang');
assert.equal(library.scene.children.length, 0);
assert.notEqual(replacement.scene, library.scene);
interiors.dispose();
interiors.dispose();
console.log('Furniture collision, room replacement and repeated disposal passed');

const previewArg = process.argv.indexOf('--preview');
if (previewArg >= 0) {
  const shotDir = resolve(process.argv[previewArg + 1]);
  const views = [
    ...ids.map(id => ({ id, name: id, width: 1440, height: 900 })),
    ...ids.map(id => ({ id, name: `${id}_narrow`, width: 390, height: 844 })),
    { id: 'duxia', name: 'duxia_sign', detail: 'sign', width: 1440, height: 900 },
    { id: 'duxia', name: 'duxia_sign_narrow', detail: 'sign', width: 390, height: 844 },
    { id: 'duxia', name: 'duxia_reading_desks', detail: 'desks', width: 1440, height: 900 },
  ];
  const files = views.map(({ name }) => resolve(shotDir, `interior_${name}.png`));
  for (const file of files) assert.ok(!existsSync(file), `Preview already exists: ${file}`);
  mkdirSync(shotDir, { recursive: true });
  const { chromium } = await import('playwright-core');
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : edge,
    headless: true,
    args: ['--use-gl=angle', '--use-angle=default', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const preview = 'http://interiors.test';
    const html = '<!doctype html><style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/three.module.js"}}</script>';
    await page.route(`${preview}/`, route => route.fulfill({ contentType: 'text/html; charset=UTF-8', body: html }));
    for (const [url, file] of [['three.module.js', '../node_modules/three/build/three.module.js'], ['interiors.js', '../src/interiors.js']]) {
      const body = readFileSync(new URL(file, import.meta.url), 'utf8');
      await page.route(`${preview}/${url}`, route => route.fulfill({ contentType: 'text/javascript; charset=UTF-8', body }));
    }
    await page.goto(preview);
    await page.evaluate(async () => {
      const [THREE, module] = await Promise.all([import('/three.module.js'), import('/interiors.js')]);
      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      document.body.appendChild(renderer.domElement);
      function checkSigns(scene) {
        let checkedSigns = 0;
        let checkedRows = 0;
        scene.traverse(object => {
          const layout = object.userData.signLayout;
          if (!layout) return;
          const canvas = object.material.map.image;
          const { width, height } = canvas;
          const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
          const inkByRow = Array(height).fill(0);
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const i = (y * width + x) * 4;
              const distance = Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) + Math.abs(pixels[i + 2] - pixels[2]);
              if (distance > 44) {
                if (x < width * 0.025 || x > width * 0.975) throw Error(`Horizontal clipping of ${object.name}`);
                inkByRow[y]++;
              }
            }
          }
          const inkBands = new Set();
          for (const [i, row] of layout.entries()) {
            if (row.left < width * 0.035 || row.right > width * 0.965 || row.top < height * 0.085 || row.bottom > height * 0.915) {
              throw Error(`Insufficient padding on ${object.name}: ${JSON.stringify(row)}`);
            }
            if (i && row.top - layout[i - 1].bottom < height * 0.056) throw Error(`Insufficient line gap on ${object.name}`);
            const span = Math.ceil(row.bottom + 1) - Math.floor(row.top - 1) + 1;
            const ink = inkByRow.slice(Math.floor(row.top - 1), Math.ceil(row.bottom + 1) + 1);
            if (ink.reduce((a, b) => a + b, 0) < span * 3) throw Error(`Missing raster ink for ${row.text}`);
            for (let y = Math.floor(row.top - 1); y <= Math.ceil(row.bottom + 1); y++) inkBands.add(y);
          }
          if (inkByRow.some((ink, y) => ink > 0 && !inkBands.has(y))) throw Error(`Ink crosses a measured line boundary on ${object.name}`);
          checkedSigns++;
          checkedRows += layout.length;
        });
        return { checkedSigns, checkedRows };
      }
      window.renderInterior = ({ id, detail, name }) => {
        renderer.setSize(innerWidth, innerHeight);
        const api = window.rooms ??= module.createInteriors();
        const { scene, spawn } = api.enter(id);
        const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.06, 100);
        camera.position.set(spawn.x, spawn.y, spawn.z);
        const yaw = id === 'fang' ? -0.18 : 0;
        camera.lookAt(camera.position.x + Math.sin(yaw), camera.position.y + (id === 'observatory' ? 0.17 : 0), camera.position.z - Math.cos(yaw));
        if (detail === 'sign') {
          camera.position.set(0, 1.68, innerWidth < 500 ? 3.4 : -5.1);
          camera.lookAt(0, 3.2, -13.25);
        } else if (detail === 'desks') {
          camera.position.set(9.11, 1.75, 10.91);
          camera.lookAt(8.97, 1.09, 6.6);
        }
        api.update(0.033, { hour: 13, night: false });
        renderer.render(scene, camera);
        const dimensions = name === id ? checkSigns(scene) : {};
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, ...dimensions };
      };
    });
    for (const [index, view] of views.entries()) {
      await page.setViewportSize({ width: view.width, height: view.height });
      const info = await page.evaluate(view => window.renderInterior(view), view);
      assert.ok(info.calls >= 15 && info.triangles > 1000 && info.textures >= 3, JSON.stringify(info));
      if (view.name === view.id) assert.ok(info.checkedSigns > 4 && info.checkedRows > 7);
      await page.screenshot({ path: files[index] });
      console.log(`${view.name}: WebGL ${JSON.stringify(info)}, ${files[index]}`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
