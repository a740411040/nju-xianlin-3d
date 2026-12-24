import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const shotDir = path.join(root, 'verification', 'closeup');
const exportDir = path.join(root, 'export');
fs.mkdirSync(shotDir, { recursive: true });
fs.mkdirSync(exportDir, { recursive: true });

const exe = fs.existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=default', '--ignore-gpu-blocklist'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR:', e.message); });
  page.on('console', msg => {
    if (msg.type() === 'error') { errors.push(msg.text()); console.log('CONSOLE ERR:', msg.text().slice(0, 240)); }
  });

  await page.goto('http://localhost:5178/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__campusApp, null, { timeout: 120000 });
  await page.waitForTimeout(1500);

  // Measure FPS
  const fpsInfo = await page.evaluate(() => new Promise(resolve => {
    let frames = 0;
    const t0 = performance.now();
    function step() {
      frames++;
      if (performance.now() - t0 < 2000) requestAnimationFrame(step);
      else resolve({ fps: +(frames * 1000 / (performance.now() - t0)).toFixed(1), stats: window.__campusApp.getStats() });
    }
    requestAnimationFrame(step);
  }));
  console.log('FPS & stats:', JSON.stringify(fpsInfo));

  // Close-up 1: building corner at user's screenshot scale (~28m away)
  await page.evaluate(() => {
    const app = window.__campusApp;
    app.setLighting('day');
    app.setLabelsVisible(false);
    document.getElementById('place-card').classList.add('hidden');
    const b = app.data.buildings.find(bb => bb.category === 'teaching' && bb.levels >= 5 && Math.abs(bb.outer[0][0] - bb.outer[3][0]) > 40);
    // Use a clean corner of outer polygon
    const p0 = b.outer[0], p1 = b.outer[1];
    const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
    const len = Math.hypot(dx, dz);
    const nx = -dz / len, nz = dx / len;
    // Find outward dir using building centroid
    const cx = b.outer.reduce((s, p) => s + p[0], 0) / b.outer.length;
    const cz = b.outer.reduce((s, p) => s + p[1], 0) / b.outer.length;
    const outSign = ((p0[0] + p1[0]) / 2 - cx) * nx + ((p0[1] + p1[1]) / 2 - cz) * nz > 0 ? 1 : -1;
    const ox = nx * outSign, oz = nz * outSign;
    // Camera 30m outside facade normal + 14m along tangent
    const tx = dx / len, tz = dz / len;
    const cam = [p0[0] + ox * 32 + tx * 8, b.yBase + 13, p0[1] + oz * 32 + tz * 8];
    const target = [p0[0] + tx * 16, b.yBase + 9.5, p0[1] + tz * 16];
    app.setCamera(cam, target);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shotDir, 'c1_facade_corner_day.png') });

  // User-like medium close-up: pick building corner near a road/lamp so building + road + lamp + lawn + trees all in frame
  await page.evaluate(() => {
    const app = window.__campusApp;
    // Read lamp positions from scene
    let lampIM = null;
    app.scene.getObjectByName('路灯')?.children.forEach(ch => { if (ch.isInstancedMesh && !lampIM) lampIM = ch; });
    const la = lampIM.instanceMatrix.array;
    const lamps = [];
    for (let i = 0; i < lampIM.count; i++) lamps.push([la[i*16+12], la[i*16+13], la[i*16+14]]);

    let best = null;
    for (const b of app.data.buildings) {
      if (b.levels < 4 || b.category === 'service') continue;
      // test edge midpoints distance to a lamp
      for (let i = 0; i < b.outer.length; i++) {
        const a = b.outer[i], c = b.outer[(i + 1) % b.outer.length];
        const segL = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (segL < 25) continue;
        const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
        for (const L of lamps) {
          const d = Math.hypot(L[0] - mx, L[2] - mz);
          if (d > 16 && d < 30) {
            // outward normal from building centroid
            const cx = b.outer.reduce((s,p)=>s+p[0],0)/b.outer.length;
            const cz = b.outer.reduce((s,p)=>s+p[1],0)/b.outer.length;
            let nx = -(c[1]-a[1])/segL, nz = (c[0]-a[0])/segL;
            if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
            // Lamp should be roughly outward from facade (not behind building)
            const lx = L[0] - mx, lz = L[2] - mz;
            const lampOut = lx * nx + lz * nz;
            if (lampOut > 8) {
              const score = Math.abs(d - 22);
              if (!best || score < best.score) best = { b, a, c, segL, nx, nz, mx, mz, L, score };
            }
          }
        }
      }
    }
    const { b, a, c, segL, nx, nz, mx, mz, L } = best;
    const tx = (c[0] - a[0]) / segL, tz = (c[1] - a[1]) / segL;
    // Camera placed just behind the lamp on outer side, looking along facade toward lamp & corner (~36m from facade)
    const cam = [L[0] + nx * 18 - tx * 22, b.yBase + 12.5, L[2] + nz * 18 - tz * 22];
    const target = [L[0] - nx * 14 + tx * 8, b.yBase + 9.5, L[2] - nz * 14 + tz * 8];
    app.setCamera(cam, target);
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(shotDir, 'c0_user_angle_day.png') });

  // Close-up 2: right next to a lamp post showing luminaire + road + curb + tree + facade behind
  await page.evaluate(() => {
    const app = window.__campusApp;
    let lampIM = null;
    app.scene.getObjectByName('路灯')?.children.forEach(ch => { if (ch.isInstancedMesh && !lampIM) lampIM = ch; });
    const m = [];
    // pick lamp index 30
    const arr = lampIM.instanceMatrix.array;
    const idx = Math.min(30, lampIM.count - 1);
    const lx = arr[idx * 16 + 12], ly = arr[idx * 16 + 13], lz = arr[idx * 16 + 14];
    // arm direction from quaternion column: local +z is (m02, m12, m22) = arr[8], arr[9], arr[10]
    const ax = arr[idx * 16 + 8], az = arr[idx * 16 + 10];
    // camera 13m to side of lamp looking along arm toward road/buildings
    const cam = [lx + ax * 12 + az * 4, ly + 2.4, lz + az * 12 - ax * 4];
    const target = [lx + ax * 2, ly + 5.2, lz + az * 2];
    app.setCamera(cam, target);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shotDir, 'c2_lamp_road_close.png') });

  // Close-up 3: Duxia library west wing & flaring curtain close-up
  await page.evaluate(() => {
    window.__campusApp.setCamera([125, 22, 505], [148, 14, 432]);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shotDir, 'c3_duxia_detail.png') });

  // Close-up 4: Dormitory residential facade close-up (dorm style)
  await page.evaluate(() => {
    const app = window.__campusApp;
    const b = app.data.buildings.find(bb => bb.category === 'dorm' && bb.levels === 6);
    const cx = b.outer.reduce((s, p) => s + p[0], 0) / b.outer.length;
    const cz = b.outer.reduce((s, p) => s + p[1], 0) / b.outer.length;
    const p0 = b.outer[0];
    const vx = p0[0] - cx, vz = p0[1] - cz, l = Math.hypot(vx, vz);
    app.setCamera([p0[0] + vx / l * 32, b.yBase + 11, p0[1] + vz / l * 32], [p0[0] - vx / l * 4, b.yBase + 9, p0[1] - vz / l * 4]);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(shotDir, 'c4_dorm_facade_close.png') });

  // Wide day & night
  await page.evaluate(() => {
    window.__campusApp.setView('overview', true);
    window.__campusApp.setLighting('day');
    window.__campusApp.setLabelsVisible(true);
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(shotDir, 'w1_overview_day.png') });

  await page.evaluate(() => {
    window.__campusApp.setLabelsVisible(false);
    window.__campusApp.setLighting('night');
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(shotDir, 'w2_overview_night.png') });

  // FPS at close-up
  await page.evaluate(() => window.__campusApp.setLighting('day'));
  await page.waitForTimeout(600);
  const fpsClose = await page.evaluate(() => new Promise(resolve => {
    let frames = 0; const t0 = performance.now();
    function step() {
      frames++;
      if (performance.now() - t0 < 1500) requestAnimationFrame(step);
      else resolve(+(frames * 1000 / (performance.now() - t0)).toFixed(1));
    }
    requestAnimationFrame(step);
  }));
  console.log('FPS close-up:', fpsClose);

  // Export GLB
  console.log('Exporting GLB...');
  const dlPromise = page.waitForEvent('download', { timeout: 300000 });
  await page.click('#btn-settings');
  await page.click('#btn-export');
  const dl = await dlPromise;
  const glbPath = path.join(exportDir, 'nju-xianlin-campus.glb');
  await dl.saveAs(glbPath);
  fs.copyFileSync(glbPath, path.join(exportDir, '南京大学仙林校区_3D.glb'));
  console.log('GLB size MB:', (fs.statSync(glbPath).size / 1048576).toFixed(2));

  console.log('ERRORS:', errors.length ? errors : 'NONE');
} finally {
  await browser.close();
}
