import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
const shotDir = path.join(root, 'verification', 'final');
const exportDir = path.join(root, 'export');
fs.mkdirSync(shotDir, { recursive: true });
fs.mkdirSync(exportDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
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
const baseUrl = `http://127.0.0.1:${port}/`;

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
    if (msg.type() === 'error') { errors.push(msg.text()); console.log('CONSOLE ERR:', msg.text().slice(0, 260)); }
  });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__campusApp, null, { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 30000 });
  await page.waitForTimeout(800);

  const waitFrames = async (n = 4) => page.evaluate(count => new Promise(res => {
    let i = 0;
    const step = () => { if (++i >= count) res(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), n);

  const fpsInfo = await page.evaluate(() => new Promise(resolve => {
    let frames = 0;
    const t0 = performance.now();
    function step() {
      frames++;
      if (performance.now() - t0 < 1800) requestAnimationFrame(step);
      else resolve({ fps: +(frames * 1000 / (performance.now() - t0)).toFixed(1), stats: window.__campusApp.getStats() });
    }
    requestAnimationFrame(step);
  }));
  console.log('OVERVIEW FPS & STATS:', JSON.stringify(fpsInfo));

  // 01 overview day
  await page.evaluate(() => {
    window.__campusApp.setLighting('day');
    window.__campusApp.setLabelsVisible(true);
    window.__campusApp.setView('overview', true);
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '01_overview_day.png') });

  // Hide labels for clean architectural shots
  await page.evaluate(() => {
    window.__campusApp.setLabelsVisible(false);
    document.getElementById('place-card').classList.add('hidden');
  });

  // 02 duxia front (from Eryuan Plaza matching lib_1.jpeg / ding_0.jpeg)
  await page.evaluate(() => window.__campusApp.setView('eryuan', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '02_duxia_front_day.png') });

  // 03 duxia west wing + flaring louver top coping + bikes closeup
  await page.evaluate(() => window.__campusApp.setCamera([120, 18, 488], [150, 14, 422]));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '03_duxia_closeup.png') });

  // 04 jingwen 520 plaza (matching jing_2.jpg)
  await page.evaluate(() => window.__campusApp.setView('jingwen', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '04_jingwen_day.png') });

  // 05 fang gym (matching fang_3.jpg)
  await page.evaluate(() => window.__campusApp.setView('fang', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '05_fang_day.png') });

  // 06 observatory (confirm NO w448907852 overlap!)
  await page.evaluate(() => window.__campusApp.setView('observatory', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '06_observatory_day.png') });

  // 07 xingyun building (matching xingyun_0.jpeg)
  await page.evaluate(() => window.__campusApp.setView('xingyun', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '07_xingyun_day.png') });

  // 08 street close-up: dark asphalt + 14cm curb + stone sidewalk + road markings + lamp + natural shrubs + ZERO waffle shadows
  await page.evaluate(() => {
    const app = window.__campusApp;
    let lampIM = null;
    app.scene.getObjectByName('路灯')?.children.forEach(ch => { if (ch.isInstancedMesh && !lampIM) lampIM = ch; });
    const la = lampIM.instanceMatrix.array;
    const lamps = [];
    for (let i = 0; i < lampIM.count; i++) lamps.push([la[i * 16 + 12], la[i * 16 + 13], la[i * 16 + 14]]);

    let best = null;
    const insideAny = (x, z) => app.data.buildings.some(bb => {
      let inside = false;
      const p = bb.outer;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if (((p[i][1] > z) !== (p[j][1] > z)) && (x < (p[j][0] - p[i][0]) * (z - p[i][1]) / ((p[j][1] - p[i][1]) || 1e-9) + p[i][0])) inside = !inside;
      }
      return inside;
    });
    for (const b of app.data.buildings) {
      if (b.levels < 4 || b.category === 'service') continue;
      for (let i = 0; i < b.outer.length; i++) {
        const a = b.outer[i];
        const c = b.outer[(i + 1) % b.outer.length];
        const segL = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (segL < 25) continue;
        const mx = (a[0] + c[0]) / 2;
        const mz = (a[1] + c[1]) / 2;
        const cx = b.outer.reduce((s, p) => s + p[0], 0) / b.outer.length;
        const cz = b.outer.reduce((s, p) => s + p[1], 0) / b.outer.length;
        let nx = -(c[1] - a[1]) / segL;
        let nz = (c[0] - a[0]) / segL;
        if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
        for (const L of lamps) {
          const d = Math.hypot(L[0] - mx, L[2] - mz);
          if (d > 14 && d < 28 && (L[0] - mx) * nx + (L[2] - mz) * nz > 8) {
            const tx = (c[0] - a[0]) / segL;
            const tz = (c[1] - a[1]) / segL;
            const camX = L[0] + nx * 14 - tx * 22;
            const camZ = L[2] + nz * 14 - tz * 22;
            if (insideAny(camX, camZ)) continue;
            const score = Math.abs(d - 20);
            if (!best || score < best.score) best = { b, a, c, segL, nx, nz, mx, mz, L, score };
          }
        }
      }
    }
    const { b, a, c, segL, nx, nz, L } = best;
    const tx = (c[0] - a[0]) / segL;
    const tz = (c[1] - a[1]) / segL;
    app.setCamera(
      [L[0] + nx * 14 - tx * 22, b.yBase + 8.5, L[2] + nz * 14 - tz * 22],
      [L[0] - nx * 10 + tx * 10, b.yBase + 5.2, L[2] - nz * 10 + tz * 10]
    );
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '08_street_closeup.png') });

  // 09 dorm courtyard close-up: balconies + natural shrubs + ZERO waffle shadows
  await page.evaluate(() => {
    const app = window.__campusApp;
    const b = app.data.buildings.find(bb => bb.category === 'dorm' && bb.levels === 6);
    const cx = b.outer.reduce((s, p) => s + p[0], 0) / b.outer.length;
    const cz = b.outer.reduce((s, p) => s + p[1], 0) / b.outer.length;
    const p0 = b.outer[0];
    const vx = p0[0] - cx;
    const vz = p0[1] - cz;
    const l = Math.hypot(vx, vz);
    app.setCamera([p0[0] + vx / l * 28, b.yBase + 9.5, p0[1] + vz / l * 28], [p0[0] - vx / l * 4, b.yBase + 7.5, p0[1] - vz / l * 4]);
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '09_dorm_courtyard.png') });

  // 10 xiangxuehai hexagonal plum pavilion
  await page.evaluate(() => window.__campusApp.setView('xiangxuehai', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '10_xiangxuehai_day.png') });

  // 11 lizhao lake with rippled water looking toward Xingyun
  await page.evaluate(() => window.__campusApp.setView('lake', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '11_lake_day.png') });

  // 12 duxia dusk
  await page.evaluate(() => {
    window.__campusApp.setView('eryuan', true);
    window.__campusApp.setLighting('dusk');
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '12_duxia_dusk.png') });

  // 13 jingwen night (natural soft window glow, NO checkerboard mosaic!)
  await page.evaluate(() => {
    window.__campusApp.setView('jingwen', true);
    window.__campusApp.setLighting('night');
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '13_jingwen_night.png') });

  // 14 overview night with dark-glass HUD readable
  await page.evaluate(() => {
    window.__campusApp.setLabelsVisible(true);
    window.__campusApp.setView('overview', true);
  });
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '14_overview_night.png') });

  // Round 3 precision calibration daytime shots (clean without labels)
  await page.evaluate(() => {
    window.__campusApp.setLighting('day');
    window.__campusApp.setLabelsVisible(false);
    document.getElementById('place-card').classList.add('hidden');
  });

  // 15 canteen 4-5-6 (east 2F platform, grand stairs, skylight, forecourt)
  await page.evaluate(() => window.__campusApp.setView('canteen456', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '15_canteen456_day.png') });

  // 16 weihua stadium + 10 green basketball courts + 4 terracotta/green volleyball courts + rebuilt Fang Gym
  await page.evaluate(() => window.__campusApp.setCamera([-235, 92, 765], [-105, 4, 630]));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '16_weihua_stadium_day.png') });

  // 17 west gate (1933 NCU 3-arch classical triumphal gate)
  await page.evaluate(() => window.__campusApp.setView('westgate', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '17_westgate_day.png') });

  // 18 admin north (Yangzhou Building + 3-bay monumental stone colonnade screen)
  await page.evaluate(() => window.__campusApp.setView('adminNorth', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '18_admin_north_day.png') });

  // 19 south gate (open 4-monolith "南""京""大""学" granite gate + floral lawn + low flanking wings)
  await page.evaluate(() => window.__campusApp.setView('southgate', true));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '19_southgate_day.png') });

  // 20 south entrance axis aerial (Xianlin Ave -> Crest Island -> Forecourt & 8 Pillars -> 4 Monoliths -> Welcome Plaza -> Tree-lined Central Mall -> Eryuan & Ding -> Duxia)
  await page.evaluate(() => window.__campusApp.setCamera([268, 72, 996], [216, 4, 710]));
  await waitFrames(5);
  await page.screenshot({ path: path.join(shotDir, '20_south_axis_aerial_day.png') });

  // Close-up day FPS check
  await page.evaluate(() => {
    window.__campusApp.setLighting('day');
    window.__campusApp.setView('duxia', true);
  });
  await waitFrames(4);
  const fpsClose = await page.evaluate(() => new Promise(resolve => {
    let frames = 0;
    const t0 = performance.now();
    function step() {
      frames++;
      if (performance.now() - t0 < 1500) requestAnimationFrame(step);
      else resolve(+(frames * 1000 / (performance.now() - t0)).toFixed(1));
    }
    requestAnimationFrame(step);
  }));
  console.log('CLOSEUP FPS:', fpsClose);

  // Export single canonical GLB
  console.log('Exporting GLB...');
  const dlPromise = page.waitForEvent('download', { timeout: 300000 });
  await page.click('#btn-settings');
  await page.click('#btn-export');
  const dl = await dlPromise;
  const glbPath = path.join(exportDir, '南京大学仙林校区_3D.glb');
  await dl.saveAs(glbPath);
  console.log('GLB size MB:', (fs.statSync(glbPath).size / 1048576).toFixed(2));
  console.log('ERRORS:', errors.length ? errors : 'NONE');
} finally {
  await browser.close();
  server.close();
}
