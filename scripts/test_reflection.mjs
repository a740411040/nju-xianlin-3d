import assert from 'node:assert/strict';
import { readFile, access, mkdir } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import { chromium } from 'playwright-core';
import { createLakeReflection } from '../src/lakeReflection.js';

function makeFixture(T) {
  const scene = new T.Scene();
  scene.background = new T.Color(0x324967);
  const world = new T.Group();
  const material = new T.MeshPhysicalMaterial({ color: 0x153941, roughness: 0.23, metalness: 0.05 });
  const M = { water: material };
  scene.add(world);
  const createWater = (x, z, width, length, level) => {
    const mesh = new T.Mesh(new T.PlaneGeometry(width, length).rotateX(-Math.PI / 2), material);
    mesh.position.set(x, level, z);
    world.add(mesh);
    return mesh;
  };
  const lake = createWater(275, 398, 72, 132, -0.38);
  const canal = createWater(209, 478, 60, 28, -0.29);
  const sky = new T.Object3D();
  sky.name = '天穹';
  sky.position.set(7, 8, 9);
  scene.add(sky);
  const weather = new T.Group();
  weather.name = '天气粒子';
  scene.add(weather);
  const navigation = new T.Group();
  navigation.name = '步行导航';
  scene.add(navigation);
  const camera = new T.PerspectiveCamera(47, 4 / 3, 0.15, 1200);
  camera.position.set(277, 15, 462);
  camera.lookAt(265, 3, 377);
  return { scene, world, M, lake, canal, sky, weather, navigation, camera };
}

const fixture = makeFixture(THREE);
const originalCompile = fixture.M.water.onBeforeCompile;
const originalKey = fixture.M.water.customProgramCacheKey;
const priorTarget = { name: 'caller-target' };
const records = [];
let activeTarget = priorTarget;
let restoredViewport = null;
let fail = false;
const mock = {
  xr: { enabled: true },
  shadowMap: { autoUpdate: true, needsUpdate: true },
  autoClear: false, autoClearDepth: false, autoClearColor: true, autoClearStencil: true,
  extensions: { has: () => true },
  info: { render: { calls: 12, triangles: 215 } },
  getRenderTarget: () => activeTarget,
  getActiveCubeFace: () => 4,
  getActiveMipmapLevel: () => 2,
  getCurrentViewport: viewport => viewport.set(2, 3, 125, 80),
  state: { viewport: viewport => { restoredViewport = viewport.toArray(); } },
  setRenderTarget: (target, face, mip) => {
    activeTarget = target;
    if (target === priorTarget) assert.deepEqual([face, mip], [4, 2]);
  },
  render: (scene, camera) => {
    assert.equal(scene, fixture.scene);
    assert.equal(mock.xr.enabled, false);
    assert.equal(mock.shadowMap.autoUpdate, false);
    assert.equal(mock.shadowMap.needsUpdate, false);
    assert.ok(mock.autoClear && mock.autoClearColor && mock.autoClearDepth && !mock.autoClearStencil);
    assert.ok(!fixture.lake.visible && !fixture.canal.visible);
    assert.ok(!fixture.weather.visible && !fixture.navigation.visible);
    assert.ok(fixture.sky.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position) < 0.001);
    const level = activeTarget.texture.name.endsWith('lake') ? -0.38 : -0.29;
    assert.ok(Math.abs(camera.position.y - (2 * level - fixture.camera.position.y)) < 0.0001);
    assert.equal(camera.position.x, fixture.camera.position.x);
    const above = new THREE.Vector3(266, level + 1, 385).project(camera);
    const below = new THREE.Vector3(266, level - 1, 385).project(camera);
    assert.ok(above.z > -1 && below.z < -1, 'mirror near plane keeps the world above the water');
    records.push([level, activeTarget.width, activeTarget.height]);
    if (fail) throw new Error('simulated framebuffer failure');
  },
};
const local = createLakeReflection({ scene: fixture.scene, camera: fixture.camera, renderer: mock, modelRoot: fixture.world, M: fixture.M });
const shader = {
  uniforms: {},
  vertexShader: '#include <common>\n#include <worldpos_vertex>',
  fragmentShader: '#include <common>\n#include <opaque_fragment>',
};
fixture.M.water.onBeforeCompile(shader, mock);
assert.match(shader.vertexShader, /campusWaterPosition =/);
assert.match(shader.fragmentShader, /campusPlanarWater/);
assert.ok(shader.uniforms.campusLakeMap && shader.uniforms.campusCanalMap);

local.update(0.016, { quality: 'low' });
assert.equal(records.length, 0);
local.update(0.016, { quality: 'high', indoors: true });
assert.equal(records.length, 0);
fixture.camera.lookAt(277, 12, 530);
local.update(0.016, { quality: 'high' });
assert.equal(records.length, 0, 'camera close to the lake still needs it in front');
fixture.camera.lookAt(265, 3, 377);
local.update(0.016, { quality: 'high' });
assert.equal(records.length, 1);
assert.deepEqual(records[0], [-0.38, 640, 480]);
assert.equal(activeTarget, priorTarget);
assert.equal(mock.xr.enabled, true);
assert.equal(mock.shadowMap.autoUpdate, true);
assert.equal(mock.shadowMap.needsUpdate, true);
assert.equal(mock.autoClear, false);
assert.equal(mock.autoClearDepth, false);
assert.equal(mock.autoClearColor, true);
assert.equal(mock.autoClearStencil, true);
assert.deepEqual(fixture.sky.position.toArray(), [7, 8, 9]);
assert.ok(fixture.weather.visible && fixture.navigation.visible && fixture.lake.visible && fixture.canal.visible);
assert.deepEqual(restoredViewport, [2, 3, 125, 80]);
for (let i = 0; i < 4; i++) local.update(0.02, { quality: 'high' });
assert.equal(records.length, 1, 'nearby frame does not schedule another pass');
assert.ok(local.getStats().surfaces.lake.intensity > 0);
local.update(0.05, { quality: 'high', weather: 'rain', night: 0.8 });
assert.ok(local.getStats().surfaces.lake.intensity < 0.5);
fixture.camera.position.set(234, 12, 518);
fixture.camera.lookAt(221, 1, 467);
for (let i = 0; i < 12; i++) local.update(0.10, { quality: 'medium' });
assert.ok(local.getStats().surfaces.canal.frames > 0, 'adjacent canal has a separate planar camera');
assert.ok(records.some(([level, w, h]) => level === -0.29 && w === 384 && h === 288));
fixture.camera.position.set(820, 720, 1380);
fixture.camera.lookAt(275, 0, 400);
const beforeFar = records.length;
local.update(0.15, { quality: 'high' });
assert.equal(records.length, beforeFar);
fixture.camera.position.set(265, 10, 445);
fixture.camera.lookAt(265, 2, 380);
fail = true;
local.update(0.15, { quality: 'high' });
assert.equal(local.getStats().status, 'retry');
assert.ok(fixture.lake.visible && fixture.weather.visible && activeTarget === priorTarget);
local.dispose();
assert.equal(fixture.M.water.onBeforeCompile, originalCompile);
assert.equal(fixture.M.water.customProgramCacheKey, originalKey);
assert.equal(local.getStats().status, 'disposed');
console.log('Planar projection, clipping, culling, throttle and renderer state checks passed.');

if (process.argv.includes('--mock')) process.exit(0);

const candidates = [
  process.env.NJU_TEST_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
let executablePath;
for (const candidate of candidates) {
  if (await access(candidate).then(() => true, () => false)) { executablePath = candidate; break; }
}
assert.ok(executablePath, 'A local Chromium executable is required for the WebGL pixel test');
const browser = await chromium.launch({
  executablePath, headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const page = await browser.newPage({ viewport: { width: 720, height: 540 } });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('console', message => { if (message.type() === 'error') failures.push(message.text()); });
  const entries = new Map([
    ['/lakeReflection.js', new URL('../src/lakeReflection.js', import.meta.url)],
    ['/three.module.js', new URL('../node_modules/three/build/three.module.js', import.meta.url)],
    ['/three.core.js', new URL('../node_modules/three/build/three.core.js', import.meta.url)],
  ]);
  await page.route('http://reflection.test/**', async route => {
    const location = new URL(route.request().url()).pathname;
    if (location === '/') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><script type="importmap">{"imports":{"three":"/three.module.js"}}</script><style>body{margin:0}</style></head><body></body></html>' });
    } else if (entries.has(location)) {
      await route.fulfill({ contentType: 'text/javascript', body: await readFile(entries.get(location)) });
    } else {
      await route.fulfill({ status: 204 });
    }
  });
  await page.goto('http://reflection.test/');
  const pixels = await page.evaluate(async fixtureSource => {
    const T = await import('three');
    const { createLakeReflection } = await import('/lakeReflection.js');
    const make = (new Function('return (' + fixtureSource + ')'))();
    const fixture = make(T);
    const { camera, M, scene, world } = fixture;
    camera.position.set(275, 12, 450);
    camera.lookAt(275, 2, 361);
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(720, 540);
    renderer.debug.checkShaderErrors = true;
    document.body.appendChild(renderer.domElement);
    scene.add(new T.AmbientLight(0xffffff, 0.40));
    const facade = (y, h, color) => {
      const mesh = new T.Mesh(new T.BoxGeometry(24, h, 2), new T.MeshBasicMaterial({ color }));
      mesh.position.set(275, y, 340);
      world.add(mesh);
    };
    facade(4, 8, 0x4583fa);
    facade(12, 8, 0xfa633e);
    const reflection = createLakeReflection({ scene, camera, renderer, modelRoot: world, M });
    const target = new T.WebGLRenderTarget(720, 540);
    const pixel = new Uint8Array(4);
    function read(y) {
      const ndc = new T.Vector3(275, 2 * -0.38 - y, 341).project(camera);
      const x = Math.floor((ndc.x * 0.5 + 0.5) * target.width);
      const py = Math.floor((ndc.y * 0.5 + 0.5) * target.height);
      renderer.readRenderTargetPixels(target, x, py, 1, 1, pixel);
      return [...pixel];
    }
    function frame() {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      return { upper: read(12), lower: read(4) };
    }
    const off = frame();
    reflection.update(0.016, { quality: 'high' });
    const on = frame();
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    return { off, on, stats: reflection.getStats() };
  }, makeFixture.toString());
  assert.deepEqual(failures, [], failures.join('\n'));
  assert.ok(pixels.stats.frames >= 1 && pixels.stats.surfaces.lake.drawCalls > 0, JSON.stringify(pixels));
  assert.ok(pixels.on.upper[0] > pixels.off.upper[0] + 22 && pixels.on.upper[0] > pixels.on.upper[2], JSON.stringify(pixels));
  assert.ok(pixels.on.lower[2] > pixels.off.lower[2] + 22 && pixels.on.lower[2] > pixels.on.lower[0], JSON.stringify(pixels));
  if (process.env.NJU_REFLECTION_ARTIFACTS) {
    await mkdir(process.env.NJU_REFLECTION_ARTIFACTS, { recursive: true });
    await page.screenshot({ path: path.join(process.env.NJU_REFLECTION_ARTIFACTS, 'reflection-webgl-fixture.png') });
  }
  console.log(JSON.stringify(pixels));
} finally {
  await browser.close();
}
