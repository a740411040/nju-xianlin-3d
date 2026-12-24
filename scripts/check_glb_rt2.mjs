import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.glb': 'model/gltf-binary',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end('<!DOCTYPE html><html><head><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script></head><body></body></html>');
    return;
  }
  const filePath = path.join(root, urlPath);
  if (!filePath.startsWith(root) || !fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const exe = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-gl=angle', '--use-angle=default'] });
try {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => { errs.push(e.message); console.log('ERR:', e.message); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
  const res = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const buf = await fetch('/export/南京大学仙林校区_3D.glb').then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    });
    const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buf, '', resolve, reject));
    let meshes = 0;
    let instanced = 0;
    let instancesTotal = 0;
    gltf.scene.traverse(o => {
      if (o.isInstancedMesh) { instanced++; instancesTotal += o.count; meshes++; }
      else if (o.isMesh) meshes++;
    });
    const box = new THREE.Box3().setFromObject(gltf.scene);
    return {
      sizeMB: +(buf.byteLength / 1048576).toFixed(2),
      meshes,
      instancedMeshes: instanced,
      instancesTotal,
      bboxMin: box.min.toArray().map(v => Math.round(v)),
      bboxMax: box.max.toArray().map(v => Math.round(v)),
    };
  });
  console.log('GLB ROUND-TRIP:', JSON.stringify(res));
  console.log('ERRORS:', errs.length ? errs : 'NONE');
} finally {
  await browser.close();
  server.close();
}
