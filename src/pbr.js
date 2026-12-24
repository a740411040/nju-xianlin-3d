import * as THREE from 'three';
import { mergeSafe, mulberry32 } from './utils.js';

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function texFromCanvas(c, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  } else {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  }
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

export function normalMapFromHeight(heightCanvas, strength = 2.0) {
  const W = heightCanvas.width;
  const H = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, W, H).data;
  const [out, octx] = canvas2d(W, H);
  const img = octx.createImageData(W, H);
  const d = img.data;
  const hv = (x, y) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (hv(x + 1, y) - hv(x - 1, y)) * strength;
      const dy = (hv(x, y + 1) - hv(x, y - 1)) * strength;
      let nx = -dx;
      let ny = dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      const idx = (y * W + x) * 4;
      d[idx] = ((nx / len) * 0.5 + 0.5) * 255;
      d[idx + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      d[idx + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      d[idx + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return texFromCanvas(out, { srgb: false });
}

// Fast pixel-level mineral noise directly via ImageData (much faster than thousands of fillRects)
function applyPixelNoise(ctx, hctx, W, H, seed, amp = 14, hAmp = 18) {
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const himg = hctx ? hctx.getImageData(0, 0, W, H) : null;
  const hd = himg ? himg.data : null;
  const rnd = mulberry32(seed);
  const total = W * H;
  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const n = (rnd() - 0.5) * 2 * amp;
    d[off] = Math.max(0, Math.min(255, d[off] + n));
    d[off + 1] = Math.max(0, Math.min(255, d[off + 1] + n));
    d[off + 2] = Math.max(0, Math.min(255, d[off + 2] + n));
    if (hd) {
      const hn = (rnd() - 0.5) * 2 * hAmp;
      const v = Math.max(0, Math.min(255, hd[off] + hn));
      hd[off] = hd[off + 1] = hd[off + 2] = v;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (hctx && himg) hctx.putImageData(himg, 0, 0);
}

// Granite dry-hang stone panels: 512x512 covers worldSize x worldSize
export function granitePBR(baseHex = '#b7b3aa', seed = 101, panels = 4, worldSize = 4.8) {
  const W = 512;
  const [c, ctx] = canvas2d(W, W);
  const [hc, hctx] = canvas2d(W, W);
  const [rc, rctx] = canvas2d(W, W);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, W, W);
  hctx.fillStyle = 'rgb(185,185,185)';
  hctx.fillRect(0, 0, W, W);
  rctx.fillStyle = 'rgb(208,208,208)';
  rctx.fillRect(0, 0, W, W);

  const rnd = mulberry32(seed);
  const step = W / panels;
  for (let py = 0; py < panels; py++) {
    for (let px = 0; px < panels; px++) {
      const v = (rnd() - 0.5) * 18;
      ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 248 : 0},${Math.abs(v) / 135})`;
      ctx.fillRect(px * step, py * step, step, step);
      const rv = 192 + Math.floor(rnd() * 34);
      rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rctx.fillRect(px * step, py * step, step, step);
    }
  }
  applyPixelNoise(ctx, hctx, W, W, seed + 7, 9, 14);

  // Subtle vertical rain weathering streaks
  for (let i = 0; i < 24; i++) {
    const sx = rnd() * W;
    const sw = 4 + rnd() * 14;
    ctx.fillStyle = `rgba(40,38,34,${0.015 + rnd() * 0.025})`;
    ctx.fillRect(sx, 0, sw, W);
  }

  // Mortar joints with beveled edge
  for (let k = 0; k <= panels; k++) {
    const p = k * step;
    ctx.fillStyle = 'rgba(42,40,38,0.52)';
    ctx.fillRect(0, p - 1.5, W, 3);
    ctx.fillRect(p - 1.5, 0, 3, W);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, p + 1.6, W, 1);
    ctx.fillRect(p + 1.6, 0, 1, W);
    hctx.fillStyle = 'rgb(28,28,28)';
    hctx.fillRect(0, p - 2, W, 4);
    hctx.fillRect(p - 2, 0, 4, W);
  }

  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.5),
    roughnessMap: texFromCanvas(rc, { srgb: false }),
    worldSize,
  };
}

// Fair-faced architectural concrete panels with subtle tie-rod holes (Fang wing / Jingwen base)
export function concreteFairPBR(baseHex = '#b8b4ab', seed = 155) {
  const W = 512;
  const [c, ctx] = canvas2d(W, W);
  const [hc, hctx] = canvas2d(W, W);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, W, W);
  hctx.fillStyle = 'rgb(180,180,180)';
  hctx.fillRect(0, 0, W, W);

  const rnd = mulberry32(seed);
  const cols = 4;
  const rows = 8;
  const cw = W / cols;
  const rh = W / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = (rnd() - 0.5) * 14;
      ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 252 : 0},${v > 0 ? 244 : 0},${Math.abs(v) / 160})`;
      ctx.fillRect(col * cw, r * rh, cw, rh);
    }
  }
  applyPixelNoise(ctx, hctx, W, W, seed + 19, 8, 12);

  for (let r = 0; r <= rows; r++) {
    const y = r * rh;
    ctx.fillStyle = 'rgba(65,63,58,0.42)';
    ctx.fillRect(0, y - 1, W, 2);
    hctx.fillStyle = 'rgb(60,60,60)';
    hctx.fillRect(0, y - 1.5, W, 3);
  }
  for (let col = 0; col <= cols; col++) {
    const x = col * cw;
    ctx.fillStyle = 'rgba(65,63,58,0.34)';
    ctx.fillRect(x - 1, 0, 2, W);
    hctx.fillStyle = 'rgb(75,75,75)';
    hctx.fillRect(x - 1.5, 0, 3, W);
  }
  // Tie-rod dimples (signature fair-faced concrete detail)
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      for (const fx of [0.22, 0.78]) {
        const px = col * cw + cw * fx;
        const py = r * rh + rh * 0.5;
        ctx.fillStyle = 'rgba(55,54,50,0.42)';
        ctx.beginPath();
        ctx.arc(px, py, 2.1, 0, Math.PI * 2);
        ctx.fill();
        hctx.fillStyle = 'rgb(30,30,30)';
        hctx.beginPath();
        hctx.arc(px, py, 2.5, 0, Math.PI * 2);
        hctx.fill();
      }
    }
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.0),
    worldSize: 8.0,
  };
}

// Matte titanium-zinc modular metal cladding (Jingwen folded ribbon & theater walls)
export function titaniumZincPBR(baseHex = '#82878a', seed = 188) {
  const W = 512;
  const [c, ctx] = canvas2d(W, W);
  const [hc, hctx] = canvas2d(W, W);
  const [rc, rctx] = canvas2d(W, W);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, W, W);
  hctx.fillStyle = 'rgb(180,180,180)';
  hctx.fillRect(0, 0, W, W);
  rctx.fillStyle = 'rgb(118,118,118)';
  rctx.fillRect(0, 0, W, W);

  const rnd = mulberry32(seed);
  const strips = 16;
  const sw = W / strips;
  for (let i = 0; i < strips; i++) {
    const shade = (rnd() - 0.5) * 18;
    ctx.fillStyle = `rgba(${shade > 0 ? 245 : 20},${shade > 0 ? 248 : 24},${shade > 0 ? 250 : 28},${Math.abs(shade) / 170})`;
    ctx.fillRect(i * sw, 0, sw, W);
    const rv = 104 + Math.floor(rnd() * 32);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(i * sw, 0, sw, W);

    // Standing seam groove
    ctx.fillStyle = 'rgba(28,32,36,0.45)';
    ctx.fillRect(i * sw - 1, 0, 2, W);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(i * sw + 1, 0, 1.2, W);
    hctx.fillStyle = 'rgb(40,40,40)';
    hctx.fillRect(i * sw - 1.5, 0, 3, W);
  }
  // Subtle horizontal cross joints
  for (let y = 0; y < W; y += 128) {
    ctx.fillStyle = 'rgba(28,32,36,0.28)';
    ctx.fillRect(0, y, W, 1.8);
    hctx.fillStyle = 'rgb(80,80,80)';
    hctx.fillRect(0, y, W, 2.2);
  }
  applyPixelNoise(ctx, hctx, W, W, seed + 5, 4, 5);
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.2),
    roughnessMap: texFromCanvas(rc, { srgb: false }),
    worldSize: 6.4,
  };
}

// NJU grey brick (南大灰砖): 512x512 covers 2.4m x 1.2m (10 bricks x 20 courses)
export function greyBrickPBR(baseTone = [122, 125, 130], seed = 202) {
  const W = 512;
  const H = 512;
  const [c, ctx] = canvas2d(W, H);
  const [hc, hctx] = canvas2d(W, H);
  ctx.fillStyle = '#aba9a2';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = 'rgb(55,55,55)';
  hctx.fillRect(0, 0, W, H);

  const rnd = mulberry32(seed);
  const rows = 20;
  const cols = 10;
  const bh = H / rows;
  const bw = W / cols;
  const gap = 2.2;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw / 2);
    for (let k = -1; k <= cols; k++) {
      const x = k * bw + off;
      const tone = (rnd() - 0.5) * 28;
      const rr = Math.max(0, Math.min(255, baseTone[0] + tone));
      const gg = Math.max(0, Math.min(255, baseTone[1] + tone));
      const bb = Math.max(0, Math.min(255, baseTone[2] + tone));
      ctx.fillStyle = `rgb(${rr | 0},${gg | 0},${bb | 0})`;
      ctx.fillRect(x + gap / 2, r * bh + gap / 2, bw - gap, bh - gap);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x + gap / 2, r * bh + gap / 2, bw - gap, 1.2);
      hctx.fillStyle = 'rgb(205,205,205)';
      hctx.fillRect(x + gap / 2, r * bh + gap / 2, bw - gap, bh - gap);
    }
  }
  applyPixelNoise(ctx, hctx, W, H, seed + 3, 6, 8);
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 1.3),
    worldW: 2.4,
    worldH: 1.2,
  };
}

// Low-e slate-blue architectural glazing for teaching/admin buildings
// shadowSide: DoubleSide guarantees watertight shadows from every sun direction!
export function windowGlassPBR() {
  const W = 256;
  const H = 256;
  const [c, ctx] = canvas2d(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#28465a');
  g.addColorStop(0.55, '#335469');
  g.addColorStop(1, '#3c5f74');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Subtle interior depth: dimmer upper ceiling shadow, faint venetian blind suggestion
  ctx.fillStyle = 'rgba(12,24,34,0.22)';
  ctx.fillRect(0, 0, W, H * 0.16);
  ctx.fillStyle = 'rgba(180,205,220,0.06)';
  ctx.fillRect(22, 18, 48, H - 30);
  ctx.fillRect(156, 20, 44, H - 36);
  // Subtle horizontal blind bands in upper pane
  ctx.fillStyle = 'rgba(215,224,230,0.08)';
  for (let y = 14; y < H * 0.25; y += 5) ctx.fillRect(8, y, W - 16, 2);

  // Charcoal-grey aluminum frame & mullions (matches admin_n_0.jpeg)
  ctx.fillStyle = '#3a4148';
  ctx.fillRect(0, 0, W, 9);
  ctx.fillRect(0, H - 9, W, 9);
  ctx.fillRect(0, 0, 9, H);
  ctx.fillRect(W - 9, 0, 9, H);
  ctx.fillRect(W / 2 - 3.5, 0, 7, H);
  ctx.fillRect(0, H * 0.27, W, 5.5);

  const map = texFromCanvas(c, { repeat: false });
  const nightUniform = { value: 0.0 };
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    color: '#ffffff',
    metalness: 0.42,
    roughness: 0.11,
    clearcoat: 0.7,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.45,
    shadowSide: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightGlow = nightUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWinRand;\nvarying vec2 vWinUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWinUv = uv;
#ifdef USE_INSTANCING
        vWinRand = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
#else
        vWinRand = 0.5;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNightGlow;\nvarying float vWinRand;\nvarying vec2 vWinUv;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec2 fw = abs(vWinUv - 0.5);
          float borderMask = (1.0 - smoothstep(0.45, 0.47, fw.x)) * (1.0 - smoothstep(0.45, 0.47, fw.y));
          float vMull = smoothstep(0.015, 0.028, abs(vWinUv.x - 0.5));
          float hMull = smoothstep(0.012, 0.024, abs(vWinUv.y - 0.73));
          float paneMask = borderMask * vMull * hMull;
          float lit = smoothstep(0.60, 0.65, vWinRand);
          float dimFactor = 0.42 + 0.58 * fract(vWinRand * 17.3);
          float vertGrad = 0.35 + 0.65 * smoothstep(0.08, 0.88, vWinUv.y);
          float curtain = mix(1.0, 0.45, step(0.72, fract(vWinRand * 41.9)) * step(0.54, vWinUv.x));
          vec3 warmCol = mix(vec3(1.0, 0.72, 0.36), vec3(0.95, 0.90, 0.78), step(0.55, fract(vWinRand * 23.1)));
          totalEmissiveRadiance += warmCol * uNightGlow * lit * dimFactor * vertGrad * curtain * paneMask;
        }`);
  };
  mat.userData.nightUniform = nightUniform;
  return mat;
}

// Dormitory recessed balcony glazing + subtle sliding door & warm curtain variation
export function dormBalconyGlassPBR() {
  const W = 256;
  const H = 256;
  const [c, ctx] = canvas2d(W, H);
  // Deep shaded balcony recess background
  ctx.fillStyle = '#3c4044';
  ctx.fillRect(0, 0, W, H);
  // Inner sliding glass door
  const g = ctx.createLinearGradient(0, 26, 0, H - 14);
  g.addColorStop(0, '#2a4152');
  g.addColorStop(1, '#3b5769');
  ctx.fillStyle = g;
  ctx.fillRect(16, 20, W - 32, H - 28);
  // Side concrete reveal walls (gives recessed balcony feel!)
  ctx.fillStyle = 'rgba(22,24,26,0.42)';
  ctx.fillRect(0, 0, 18, H);
  ctx.fillRect(W - 18, 0, 18, H);
  ctx.fillRect(0, 0, W, 22);
  // Subtle sheer curtain edge
  ctx.fillStyle = 'rgba(225,218,205,0.22)';
  ctx.fillRect(20, 24, 34, H - 40);
  ctx.fillRect(W - 50, 24, 28, H - 40);
  // Dark sliding door frame
  ctx.fillStyle = '#3a3f44';
  ctx.fillRect(W / 2 - 4, 20, 8, H - 28);
  ctx.fillRect(16, 20, W - 32, 6);
  // Balcony parapet frosted glass lower half
  ctx.fillStyle = 'rgba(135,152,162,0.22)';
  ctx.fillRect(6, H * 0.58, W - 12, H * 0.42);
  ctx.fillStyle = '#34393f';
  ctx.fillRect(0, H * 0.56, W, 7);

  const map = texFromCanvas(c, { repeat: false });
  const nightUniform = { value: 0.0 };
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    color: '#ffffff',
    metalness: 0.25,
    roughness: 0.22,
    clearcoat: 0.4,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.1,
    shadowSide: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNightGlow = nightUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWinRand;\nvarying vec2 vWinUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWinUv = uv;
#ifdef USE_INSTANCING
        vWinRand = fract(sin(dot(instanceMatrix[3].xyz, vec3(19.131, 63.727, 41.319))) * 29431.71);
#else
        vWinRand = 0.5;
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNightGlow;\nvarying float vWinRand;\nvarying vec2 vWinUv;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float maskX = smoothstep(0.08, 0.12, vWinUv.x) * (1.0 - smoothstep(0.88, 0.92, vWinUv.x));
          float maskY = smoothstep(0.10, 0.18, vWinUv.y) * (1.0 - smoothstep(0.86, 0.92, vWinUv.y));
          float railMask = smoothstep(0.02, 0.035, abs(vWinUv.y - 0.44));
          float lit = smoothstep(0.52, 0.58, vWinRand);
          float vertGrad = 0.4 + 0.6 * smoothstep(0.12, 0.86, vWinUv.y);
          vec3 warm = mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.84, 0.56), fract(vWinRand * 19.7));
          totalEmissiveRadiance += warm * uNightGlow * 0.92 * lit * vertGrad * maskX * maskY * railMask;
        }`);
  };
  mat.userData.nightUniform = nightUniform;
  return mat;
}

// Seamless periodic water ripple normal map
export function waterNormalMap() {
  const S = 256;
  const [hc, hctx] = canvas2d(S, S);
  const img = hctx.createImageData(S, S);
  const d = img.data;
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    const v = (y / S) * TAU;
    for (let x = 0; x < S; x++) {
      const u = (x / S) * TAU;
      let h = 0;
      h += Math.sin(u * 2 + v * 1) * 0.25;
      h += Math.sin(u * 3 - v * 2 + 1.2) * 0.2;
      h += Math.sin(u * 5 + v * 4 + 0.7) * 0.14;
      h += Math.sin(u * 7 - v * 6 + 2.4) * 0.1;
      h += Math.sin(u * 11 + v * 9 + 1.8) * 0.07;
      h += Math.cos(u * 13 - v * 12 + 0.3) * 0.05;
      const val = Math.max(0, Math.min(255, Math.floor(128 + h * 110)));
      const idx = (y * S + x) * 4;
      d[idx] = d[idx + 1] = d[idx + 2] = val;
      d[idx + 3] = 255;
    }
  }
  hctx.putImageData(img, 0, 0);
  return normalMapFromHeight(hc, 1.35);
}

// Desaturated realistic Jiangsu lawn (replaces overly vivid green)
export function grassPBR() {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  ctx.fillStyle = '#546c3a';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = 'rgb(128,128,128)';
  hctx.fillRect(0, 0, S, S);
  const rnd = mulberry32(501);

  // Soft soil/moss tonal patches wrapped seamlessly
  for (let i = 0; i < 90; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 18 + rnd() * 44;
    const dark = rnd() > 0.45;
    const dry = !dark && rnd() < 0.25;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -r || px > S + r || py < -r || py > S + r) continue;
        const g = ctx.createRadialGradient(px, py, 2, px, py, r);
        if (dry) g.addColorStop(0, 'rgba(132,126,84,0.20)');
        else if (dark) g.addColorStop(0, 'rgba(56,74,36,0.24)');
        else g.addColorStop(0, 'rgba(104,124,68,0.18)');
        g.addColorStop(1, 'rgba(84,108,58,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  applyPixelNoise(ctx, hctx, S, S, 503, 9, 14);

  const bladeColors = ['#435a2d', '#4d6533', '#577039', '#647d42', '#748a4c', '#7c7e52'];
  ctx.lineWidth = 1.05;
  for (let i = 0; i < 18000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const ang = (rnd() - 0.5) * 0.9;
    const len = 3.0 + rnd() * 5.5;
    ctx.strokeStyle = bladeColors[(rnd() * bladeColors.length) | 0];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len);
    ctx.stroke();
    if (i % 4 === 0) {
      hctx.strokeStyle = 'rgba(205,205,205,0.40)';
      hctx.beginPath();
      hctx.moveTo(x, y);
      hctx.lineTo(x, y - len);
      hctx.stroke();
    }
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 1.35),
    worldSize: 5.0,
  };
}

// Weathered dark charcoal asphalt road with fine aggregate, subtle wheel tracks & roughness map
export function asphaltPBR() {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  const [rc, rctx] = canvas2d(S, S);
  const img = ctx.createImageData(S, S);
  const himg = hctx.createImageData(S, S);
  const rimg = rctx.createImageData(S, S);
  const d = img.data;
  const hd = himg.data;
  const rd = rimg.data;
  const rnd = mulberry32(601);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      // Subtle longitudinal tire wear bands (UV.x across road width, UV.y along road)
      const u = x / S;
      const track = Math.exp(-Math.pow((u - 0.28) / 0.11, 2)) + Math.exp(-Math.pow((u - 0.72) / 0.11, 2));
      const agg = (rnd() - 0.5) * 32 + (rnd() > 0.96 ? 26 : 0);
      const base = 56 + track * 10 + agg;
      d[idx] = Math.max(24, Math.min(120, base));
      d[idx + 1] = Math.max(26, Math.min(122, base + 2));
      d[idx + 2] = Math.max(30, Math.min(128, base + 5));
      d[idx + 3] = 255;

      const hv = Math.max(0, Math.min(255, 128 + agg * 1.9));
      hd[idx] = hd[idx + 1] = hd[idx + 2] = hv;
      hd[idx + 3] = 255;

      // Roughness: 0.84..0.95 (214..242), slightly smoother in wheel tracks
      const rv = Math.max(210, Math.min(246, 236 - track * 16 + (rnd() - 0.5) * 14));
      rd[idx] = rd[idx + 1] = rd[idx + 2] = rv;
      rd[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  // Subtle asphalt patching/weathering stains
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(26,28,32,${0.04 + rnd() * 0.05})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * S, rnd() * S, 36 + rnd() * 70, 26 + rnd() * 44, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 1.4),
    roughnessMap: texFromCanvas(rc, { srgb: false }),
    worldSize: 8.0,
  };
}

// Sidewalk warm-grey stone slabs with beveled grout normal map
export function sidewalkPBR() {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  ctx.fillStyle = '#9d9990';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = 'rgb(75,75,75)';
  hctx.fillRect(0, 0, S, S);
  const rnd = mulberry32(701);
  const step = S / 4;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = 168 + Math.floor(rnd() * 20);
      ctx.fillStyle = `rgb(${v},${v - 3},${v - 8})`;
      ctx.fillRect(x * step + 2.5, y * step + 2.5, step - 5, step - 5);
      hctx.fillStyle = 'rgb(205,205,205)';
      hctx.fillRect(x * step + 2.5, y * step + 2.5, step - 5, step - 5);
    }
  }
  applyPixelNoise(ctx, hctx, S, S, 707, 8, 12);
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.0),
    worldSize: 2.4,
  };
}

// Realistic dark-grey waterproof roofing felt/gravel membrane
export function roofMembranePBR(baseHex = '#6c6e70', seed = 755) {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = 'rgb(140,140,140)';
  hctx.fillRect(0, 0, S, S);

  const rnd = mulberry32(seed);
  // Subtle rolled membrane seams
  for (let x = 0; x <= S; x += 64) {
    ctx.fillStyle = 'rgba(32,34,36,0.22)';
    ctx.fillRect(x - 1, 0, 2, S);
    hctx.fillStyle = 'rgb(100,100,100)';
    hctx.fillRect(x - 1, 0, 2, S);
  }
  // Rainwater grime/patches
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = rnd() > 0.4 ? `rgba(38,40,42,${0.06 + rnd() * 0.08})` : `rgba(145,146,144,${0.04 + rnd() * 0.06})`;
    ctx.beginPath();
    ctx.ellipse(rnd() * S, rnd() * S, 24 + rnd() * 68, 18 + rnd() * 48, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  applyPixelNoise(ctx, hctx, S, S, seed + 13, 10, 18);
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 1.5),
    worldSize: 12.0,
  };
}

// Dark slate-grey Chinese barrel tile roof (Xiangxuehai pavilion & north academic pitched roofs)
export function roofTileDarkPBR() {
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  ctx.fillStyle = '#383d44';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = 'rgb(100,100,100)';
  hctx.fillRect(0, 0, S, S);

  const cols = 16;
  const cw = S / cols;
  for (let i = 0; i < cols; i++) {
    const x = i * cw;
    const g = ctx.createLinearGradient(x, 0, x + cw, 0);
    g.addColorStop(0, '#2a2f35');
    g.addColorStop(0.5, '#525963');
    g.addColorStop(1, '#262b30');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, cw, S);

    const hg = hctx.createLinearGradient(x, 0, x + cw, 0);
    hg.addColorStop(0, 'rgb(40,40,40)');
    hg.addColorStop(0.5, 'rgb(230,230,230)');
    hg.addColorStop(1, 'rgb(40,40,40)');
    hctx.fillStyle = hg;
    hctx.fillRect(x, 0, cw, S);
  }
  for (let y = 0; y < S; y += 24) {
    ctx.fillStyle = 'rgba(18,22,26,0.45)';
    ctx.fillRect(0, y, S, 2.5);
    hctx.fillStyle = 'rgb(50,50,50)';
    hctx.fillRect(0, y, S, 3);
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.8),
  };
}

// Warm cedar/terracotta slatted wood soffit (Xingyun Building portal ceiling in xingyun_0.jpeg)
export function woodSoffitPBR() {
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  const [hc, hctx] = canvas2d(S, S);
  ctx.fillStyle = '#5c2d18';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = 'rgb(50,50,50)';
  hctx.fillRect(0, 0, S, S);
  const rnd = mulberry32(822);
  const slats = 16;
  const sw = S / slats;
  for (let i = 0; i < slats; i++) {
    const tone = (rnd() - 0.5) * 24;
    const r = Math.min(255, Math.max(0, 152 + tone));
    const g = Math.min(255, Math.max(0, 74 + tone * 0.6));
    const b = Math.min(255, Math.max(0, 38 + tone * 0.35));
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(i * sw + 1.5, 0, sw - 3, S);
    hctx.fillStyle = 'rgb(210,210,210)';
    hctx.fillRect(i * sw + 1.5, 0, sw - 3, S);
  }
  for (let y = 0; y < S; y += 64) {
    ctx.fillStyle = 'rgba(42,18,8,0.4)';
    ctx.fillRect(0, y, S, 2);
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.2),
  };
}

// Leaf cluster RGBA texture for cutout foliage cards (6 authentic Nanjing palettes)
export function leafClusterTexture(seed = 301, style = 'camphor') {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  ctx.clearRect(0, 0, S, S);
  const rnd = mulberry32(seed);

  const palettes = {
    camphor: ['#1f3a1c', '#2b4d25', '#3b6130', '#4d753b', '#628a48'],
    fresh: ['#365424', '#4a6d2f', '#60853a', '#789c46', '#8fae54'],
    autumnGold: ['#826c20', '#a68a2c', '#c6a439', '#d9b94c', '#e6ca66'],
    hillOchre: ['#3a4a27', '#4f592f', '#6b6437', '#857040', '#5c6835'],
    blossomPink: ['#b83d6a', '#d45c88', '#e684a7', '#f2adc6', '#fad4e2'],
    blossomWhite: ['#d8d5cf', '#e8e6e0', '#f4f3ef', '#faf9f7', '#ffffff'],
    boxwood: ['#1e391c', '#2b4b25', '#385d2e', '#466f37', '#557f40'],
    photinia: ['#243f1f', '#355427', '#5e2c26', '#7e3028', '#963b30'],
  };
  const cols = palettes[style] || palettes.camphor;

  ctx.strokeStyle = '#473a2d';
  ctx.lineCap = 'round';
  for (let b = 0; b < 14; b++) {
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 2.5;
    const len = 108 + rnd() * 120;
    const x0 = S * 0.5 + (rnd() - 0.5) * 42;
    const y0 = S * 0.56 + (rnd() - 0.5) * 30;
    ctx.lineWidth = 2.4 + rnd() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(ang) * len * 0.55, y0 + Math.sin(ang) * len * 0.55);
    ctx.lineTo(x0 + Math.cos(ang + (rnd() - 0.5) * 0.4) * len, y0 + Math.sin(ang + (rnd() - 0.5) * 0.4) * len);
    ctx.stroke();
  }

  const drawLeaf = (x, y, len, wid, ang, color) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.55);
    ctx.bezierCurveTo(wid * 0.62, -len * 0.2, wid * 0.55, len * 0.32, 0, len * 0.5);
    ctx.bezierCurveTo(-wid * 0.55, len * 0.32, -wid * 0.62, -len * 0.2, 0, -len * 0.55);
    ctx.fill();
    ctx.restore();
  };

  const N = 1280;
  for (let i = 0; i < N; i++) {
    const theta = rnd() * Math.PI * 2;
    const maxR = 205 + 26 * Math.sin(theta * 3 + seed) + 18 * Math.cos(theta * 5 - seed * 0.3);
    const rr = Math.sqrt(rnd()) * maxR;
    const cx = S * 0.5 + Math.cos(theta) * rr;
    const cy = S * 0.5 + Math.sin(theta) * rr * 0.94;
    if (Math.sin(cx * 0.05) * Math.cos(cy * 0.055) > 0.62) continue;
    const t = Math.min(4, Math.max(0, Math.floor((i / N) * 3.4 + rnd() * 1.9)));
    const len = (style === 'blossomPink' || style === 'blossomWhite') ? (11 + rnd() * 11) : (13 + rnd() * 13);
    const wid = len * ((style === 'blossomPink' || style === 'blossomWhite') ? 0.72 : (0.42 + rnd() * 0.18));
    drawLeaf(cx, cy, len, wid, rnd() * Math.PI * 2, cols[t]);
  }

  const t = texFromCanvas(c, { repeat: false });
  return new THREE.MeshStandardMaterial({
    map: t,
    alphaTest: style === 'boxwood' || style === 'photinia' ? 0.42 : 0.45,
    side: THREE.DoubleSide,
    roughness: 0.8,
    metalness: 0.0,
    envMapIntensity: 0.32,
  });
}

export function barkPBR() {
  const W = 256;
  const H = 512;
  const [c, ctx] = canvas2d(W, H);
  const [hc, hctx] = canvas2d(W, H);
  ctx.fillStyle = '#53483d';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = 'rgb(140,140,140)';
  hctx.fillRect(0, 0, W, H);
  const rnd = mulberry32(401);
  for (let i = 0; i < 360; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const len = 30 + rnd() * 120;
    const dark = rnd() > 0.4;
    ctx.strokeStyle = dark ? 'rgba(36,28,22,0.48)' : 'rgba(132,120,102,0.30)';
    ctx.lineWidth = 1 + rnd() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + (rnd() - 0.5) * 8, y + len * 0.3, x + (rnd() - 0.5) * 8, y + len * 0.7, x + (rnd() - 0.5) * 6, y + len);
    ctx.stroke();
    hctx.strokeStyle = dark ? 'rgba(50,50,50,0.6)' : 'rgba(210,210,210,0.4)';
    hctx.lineWidth = 1.5 + rnd() * 2.5;
    hctx.beginPath();
    hctx.moveTo(x, y);
    hctx.lineTo(x, y + len);
    hctx.stroke();
  }
  return {
    map: texFromCanvas(c),
    normalMap: normalMapFromHeight(hc, 2.5),
  };
}

function cylinderBetweenGeo(ax, ay, az, bx, by, bz, rTop, rBot, radial = 7) {
  const va = new THREE.Vector3(ax, ay, az);
  const vb = new THREE.Vector3(bx, by, bz);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(rTop, rBot, len, radial);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

export function buildLampBodyGeometry() {
  const parts = [];
  parts.push(new THREE.BoxGeometry(0.44, 0.06, 0.44).translate(0, 0.03, 0));
  parts.push(new THREE.CylinderGeometry(0.15, 0.19, 0.44, 10).translate(0, 0.25, 0));
  parts.push(new THREE.CylinderGeometry(0.062, 0.11, 7.6, 10).translate(0, 0.46 + 3.8, 0));
  parts.push(cylinderBetweenGeo(0, 7.85, 0, 0, 8.25, 0.42, 0.045, 0.055, 8));
  parts.push(cylinderBetweenGeo(0, 8.25, 0.42, 0, 8.36, 1.08, 0.04, 0.045, 8));
  parts.push(cylinderBetweenGeo(0, 8.36, 1.08, 0, 8.32, 1.44, 0.04, 0.04, 8));
  parts.push(cylinderBetweenGeo(0, 7.4, 0, 0, 8.18, 0.68, 0.022, 0.028, 6));
  const head = new THREE.BoxGeometry(0.28, 0.085, 0.64);
  head.rotateX(0.12);
  head.translate(0, 8.27, 1.7);
  parts.push(head);
  const cap = new THREE.BoxGeometry(0.2, 0.045, 0.52);
  cap.rotateX(0.12);
  cap.translate(0, 8.33, 1.68);
  parts.push(cap);
  return mergeSafe(parts);
}

export function buildLampLensGeometry() {
  const g = new THREE.BoxGeometry(0.21, 0.018, 0.5);
  g.rotateX(0.12);
  g.translate(0, 8.218, 1.71);
  return g;
}

// Leaf-cluster tree crown geometry: outward-oriented quads with soft spherical canopy normals
export function buildFoliageCrownGeometry(seed = 801, cards = 20, radiusX = 3.2, radiusY = 2.8, centerY = 5.5) {
  const rnd = mulberry32(seed);
  const pos = [];
  const norm = [];
  const uv = [];
  for (let i = 0; i < cards; i++) {
    const t = (i + 0.5) / cards;
    const y = 1 - 2 * t;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * Math.PI * (3 - Math.sqrt(5)) + seed * 0.37;
    const dx = Math.cos(phi) * r;
    const dy = y;
    const dz = Math.sin(phi) * r;
    const lobe = 1.0 + 0.14 * Math.sin(phi * 3 + seed);
    const dist = 0.44 + rnd() * 0.28;
    const cx = dx * radiusX * dist * lobe;
    const cy = centerY + dy * radiusY * dist;
    const cz = dz * radiusX * dist * lobe;
    let nx = dx * 0.72;
    let ny = dy * 0.58 + 0.4;
    let nz = dz * 0.72;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl;
    ny /= nl;
    nz /= nl;
    let ux = -nz;
    let uy = 0;
    let uz = nx;
    let ul = Math.hypot(ux, uy, uz);
    if (ul < 0.01) { ux = 1; uy = 0; uz = 0; ul = 1; }
    ux /= ul;
    uz /= ul;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    const s = 3.0 + rnd() * 1.15;
    const hw = s * 0.5;
    const hh = s * 0.5;
    const corners = [
      [cx - ux * hw - vx * hh, cy - uy * hw - vy * hh, cz - uz * hw - vz * hh],
      [cx + ux * hw - vx * hh, cy + uy * hw - vy * hh, cz + uz * hw - vz * hh],
      [cx + ux * hw + vx * hh, cy + uy * hw + vy * hh, cz + uz * hw + vz * hh],
      [cx - ux * hw + vx * hh, cy - uy * hw + vy * hh, cz - uz * hw + vz * hh],
    ];
    const triIdx = [0, 1, 2, 0, 2, 3];
    const uvList = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const ti of triIdx) {
      const p = corners[ti];
      pos.push(p[0], p[1], p[2]);
      const sx = p[0];
      const sy = p[1] - centerY;
      const sz = p[2];
      const sl = Math.hypot(sx, sy, sz) || 1;
      norm.push((sx / sl) * 0.85, (sy / sl) * 0.8 + 0.3, (sz / sl) * 0.85);
      uv.push(uvList[ti][0], uvList[ti][1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const nAttr = g.getAttribute('normal');
  const v = new THREE.Vector3();
  for (let i = 0; i < nAttr.count; i++) {
    v.fromBufferAttribute(nAttr, i).normalize();
    nAttr.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// Trunk with flared root collar & 6 natural forked main branches
export function buildTreeTrunkBranchesGeometry() {
  const parts = [];
  parts.push(new THREE.CylinderGeometry(0.24, 0.42, 0.85, 8).translate(0, 0.35, 0));
  parts.push(new THREE.CylinderGeometry(0.14, 0.25, 3.8, 8).translate(0, 2.55, 0));
  const branches = [
    [0, 3.0, 0, 1.35, 5.1, 0.85],
    [0, 3.2, 0, -1.25, 5.2, 0.95],
    [0, 3.4, 0, 0.75, 5.5, -1.3],
    [0, 2.9, 0, -0.95, 4.9, -1.15],
    [0, 3.6, 0, -1.45, 5.4, -0.25],
    [0, 3.8, 0, 0.2, 6.1, 0.2],
  ];
  for (const [x0, y0, z0, x1, y1, z1] of branches) {
    parts.push(cylinderBetweenGeo(x0, y0, z0, x1, y1, z1, 0.04, 0.095, 6));
  }
  return mergeSafe(parts);
}

// Natural multi-lobed low shrub cluster (9 crossed/tilted alpha-cutout leaf cards)
// Replaces icosahedron "bowling ball" shrubs completely!
export function buildShrubClusterGeometry(seed = 941) {
  const rnd = mulberry32(seed);
  const pos = [];
  const norm = [];
  const uv = [];
  const cardCount = 9;
  for (let i = 0; i < cardCount; i++) {
    const ang = (i / cardCount) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    const rad = i < 3 ? 0.14 : (0.34 + rnd() * 0.24);
    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;
    const w = 1.05 + rnd() * 0.45;
    const h = 0.72 + rnd() * 0.34;
    const cy = h * 0.44;
    const tilt = i < 3 ? (0.85 + rnd() * 0.35) : (0.32 + rnd() * 0.45);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, ang + (rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.25, 'YXZ'));
    const pts = [
      new THREE.Vector3(-w / 2, -h / 2, 0),
      new THREE.Vector3(w / 2, -h / 2, 0),
      new THREE.Vector3(w / 2, h / 2, 0),
      new THREE.Vector3(-w / 2, h / 2, 0),
    ];
    for (const p of pts) {
      p.applyQuaternion(q);
      p.x += cx;
      p.y = Math.max(0.02, p.y + cy);
      p.z += cz;
    }
    const idxList = [0, 1, 2, 0, 2, 3];
    const uvList = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const ti of idxList) {
      const p = pts[ti];
      pos.push(p.x, p.y, p.z);
      const nx = p.x;
      const ny = p.y + 0.55;
      const nz = p.z;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm.push(nx / nl, ny / nl, nz / nl);
      uv.push(uvList[ti][0], uvList[ti][1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export function shrubLeafMaterial(style = 'boxwood') {
  return leafClusterTexture(style === 'photinia' ? 377 : 366, style);
}

// Trimmed formal hedge texture with fine leaf bump (for plaza & axis borders)
export function hedgeMaterial(baseHex = '#2a4822', seed = 909) {
  const S = 256;
  const [c, ctx] = canvas2d(S, S);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  const rnd = mulberry32(seed);
  const cols = ['#213a1b', '#2f5026', '#3d6330', '#4c7539', '#5c8444'];
  for (let i = 0; i < 6000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    ctx.fillStyle = cols[(rnd() * cols.length) | 0];
    ctx.beginPath();
    ctx.ellipse(x, y, 2 + rnd() * 2.5, 3 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const map = texFromCanvas(c);
  const data = ctx.getImageData(0, 0, S, S).data;
  const [hc, hctx] = canvas2d(S, S);
  const img = hctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = data[i * 4 + 1];
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  hctx.putImageData(img, 0, 0);
  return new THREE.MeshStandardMaterial({
    map,
    normalMap: normalMapFromHeight(hc, 1.5),
    roughness: 0.88,
    metalness: 0,
  });
}
