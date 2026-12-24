import * as THREE from 'three';
import { mulberry32 } from './utils.js';
import {
  granitePBR, concreteFairPBR, titaniumZincPBR, waterNormalMap,
  roofMembranePBR, roofTileDarkPBR, woodSoffitPBR, hedgeMaterial,
} from './pbr.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTex(canvas, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  } else {
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function speckle(ctx, w, h, n, seed, alpha = 0.08) {
  const rnd = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const v = rnd() > 0.5 ? 255 : 20;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * (0.4 + rnd())})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.2, 1 + rnd() * 2.2);
  }
}

// Clean facade texture solely for small service structures (no diagonal fake reflection scribbles)
function serviceFacadeTextures(seed = 11) {
  const W = 512;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const e = makeCanvas(W, H);
  const ectx = e.getContext('2d');
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);

  const rnd = mulberry32(seed);
  ctx.fillStyle = '#a4a19a';
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 1500, seed + 5, 0.05);

  const bays = 4;
  const bw = W / bays;
  for (let b = 0; b < bays; b++) {
    const bx = b * bw;
    ctx.strokeStyle = 'rgba(50,48,45,0.18)';
    ctx.strokeRect(bx + 0.5, 0, bw - 1, H);
    const ww = bw * 0.44;
    const wh = H * 0.54;
    const wx = bx + (bw - ww) / 2;
    const wy = H * 0.22;
    ctx.fillStyle = '#3f454c';
    ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
    const g = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    g.addColorStop(0, '#2a4354');
    g.addColorStop(1, '#3d5a6d');
    ctx.fillStyle = g;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.fillStyle = '#3f454c';
    ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
    if (rnd() < 0.32) {
      const eg = ectx.createLinearGradient(wx, wy, wx, wy + wh);
      eg.addColorStop(0, 'rgba(255,214,145,0.75)');
      eg.addColorStop(1, 'rgba(255,180,95,0.22)');
      ectx.fillStyle = eg;
      ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
    }
  }
  ctx.fillStyle = '#c5c1b8';
  ctx.fillRect(0, 0, W, 6);
  return { map: toTex(c), emissiveMap: toTex(e) };
}

function simpleStoneTexture(base, line, seed = 5) {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 4200, seed, 0.06);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.2;
  for (let y = 0; y < 512; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    const off = (y / 32) % 2 ? 32 : 0;
    for (let x = off; x < 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 32);
      ctx.stroke();
    }
  }
  return toTex(c);
}

function pavingTexture() {
  const c = makeCanvas(512, 512);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#bfb9ac';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 4500, 42, 0.06);
  const rnd = mulberry32(43);
  for (let y = 0; y < 512; y += 32) {
    for (let x = 0; x < 512; x += 64) {
      const shade = 182 + Math.floor(rnd() * 24);
      ctx.fillStyle = `rgba(${shade + 6},${shade + 2},${shade - 6},0.48)`;
      ctx.fillRect(x + 1.5, y + 1.5, 61, 29);
    }
  }
  ctx.strokeStyle = 'rgba(85,82,76,0.40)';
  ctx.lineWidth = 1.5;
  for (let y = 0; y <= 512; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  for (let y = 0; y < 512; y += 32) {
    const off = (y / 32) % 2 ? 32 : 0;
    for (let x = off; x <= 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 32);
      ctx.stroke();
    }
  }
  return toTex(c);
}

// Architectural crimson red vertical louver backing with recessed horizontal window bands (fang_3.jpg)
function redLouverTexture() {
  // Glass and panel joints sit behind the physical aluminium blades.
  const c = makeCanvas(512,256), ctx=c.getContext('2d');
  ctx.fillStyle = '#691f22';
  ctx.fillRect(0,0,512,256);
  for (const y of [121,183]) {
    ctx.fillStyle = '#2c3b47';
    ctx.fillRect(0,y,512,26);
    ctx.fillStyle = '#354b59';
    ctx.fillRect(0,y,512,9);
  }
  for (let x=0;x<512;x+=32) {
    ctx.fillStyle = '#3d161b';
    ctx.fillRect(x,0,1.6,256);
    ctx.fillStyle = '#506778';
    for (const y of [121,183]) ctx.fillRect(x+2,y,1.3,26);
  }
  return toTex(c);
}

function standingSeamTexture(base = '#c4c2bd') {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    ctx.fillRect(x, 0, 2, 256);
    ctx.fillStyle = 'rgba(55,58,62,0.26)';
    ctx.fillRect(x + 5, 0, 1.6, 256);
  }
  return toTex(c);
}

// Realistic low-e curtain wall glazing with subtle spandrel floor bands & soft natural night glow
// (Fixes harsh high-contrast checkerboard mosaic in 09_jingwen_night.png!)
function glassCurtainTextures(seed = 12, tint = ['#24495a', '#4d7a8c']) {
  const W = 512;
  const H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const e = makeCanvas(W, H);
  const ectx = e.getContext('2d');
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);

  const cols = 10;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;
  const rnd = mulberry32(seed);

  for (let r = 0; r < rows; r++) {
    // Occasional lit bay clusters (like occupied office floors/studios)
    const rowActivity = 0.28 + rnd() * 0.2;
    for (let col = 0; col < cols; col++) {
      const x = col * cw;
      const y = r * ch;
      // Spandrel floor slab band at bottom 24% of each row (opaque dark structural glass)
      const spH = ch * 0.24;
      const g = ctx.createLinearGradient(x, y, x, y + ch - spH);
      g.addColorStop(0, tint[0]);
      g.addColorStop(1, tint[1]);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cw, ch - spH);

      ctx.fillStyle = '#1f323d';
      ctx.fillRect(x, y + ch - spH, cw, spH);

      // Subtle sky reflection sheen variation per pane
      ctx.fillStyle = `rgba(185,215,230,${0.04 + rnd() * 0.09})`;
      ctx.fillRect(x + 2, y + 2, cw - 4, ch - spH - 4);

      // Small hopper vent outline (signature Jingwen glass tower detail)
      ctx.fillStyle = 'rgba(20,38,48,0.42)';
      ctx.fillRect(x + cw * 0.34, y + ch * 0.22, cw * 0.32, ch * 0.14);

      // Soft natural interior night lighting (only ~32-38% lit, soft ceiling-to-floor falloff)
      if (rnd() < rowActivity) {
        const lum = 0.35 + rnd() * 0.55;
        const warm = rnd() > 0.38;
        const cr = warm ? 255 : 235;
        const cg = warm ? (188 + Math.floor(rnd() * 38)) : 226;
        const cb = warm ? (110 + Math.floor(rnd() * 45)) : 196;
        const eg = ectx.createLinearGradient(x, y + 2, x, y + ch - spH);
        eg.addColorStop(0, `rgba(${cr},${cg},${cb},${lum})`);
        eg.addColorStop(0.55, `rgba(${cr},${cg - 14},${cb - 18},${lum * 0.65})`);
        eg.addColorStop(1, `rgba(${cr},${cg - 30},${cb - 35},${lum * 0.18})`);
        ectx.fillStyle = eg;
        ectx.fillRect(x + 3, y + 3, cw - 6, ch - spH - 5);
        // Occasional half-drawn interior blind
        if (rnd() < 0.35) {
          ectx.fillStyle = 'rgba(0,0,0,0.48)';
          ectx.fillRect(x + 3, y + 3, (cw - 6) * (0.3 + rnd() * 0.25), ch - spH - 5);
        }
      }
    }
  }
  // Crisp structural mullions on top
  ctx.fillStyle = 'rgba(130,146,156,0.72)';
  for (let x = 0; x <= W; x += cw) ctx.fillRect(x - 1, 0, 2.2, H);
  ctx.fillStyle = 'rgba(115,132,144,0.82)';
  for (let y = 0; y <= H; y += ch) ctx.fillRect(0, y - 1.2, W, 2.6);

  ectx.fillStyle = '#000';
  for (let x = 0; x <= W; x += cw) ectx.fillRect(x - 1.5, 0, 3, H);
  for (let y = 0; y <= H; y += ch) ectx.fillRect(0, y - 1.5, W, 3);

  return { map: toTex(c), emissiveMap: toTex(e) };
}

function footballTexture() {
  const W = 512;
  const H = 760;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 ? '#42763a' : '#4a8140';
    ctx.fillRect(0, (i * H) / 16, W, H / 16 + 1);
  }
  speckle(ctx, W, H, 5000, 201, 0.05);
  ctx.strokeStyle = 'rgba(248,248,244,0.92)';
  ctx.lineWidth = 4;
  const m = 22;
  ctx.strokeRect(m, m, W - 2 * m, H - 2 * m);
  ctx.beginPath();
  ctx.moveTo(m, H / 2);
  ctx.lineTo(W - m, H / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  const bw = 220;
  const bh = 100;
  ctx.strokeRect(W / 2 - bw / 2, m, bw, bh);
  ctx.strokeRect(W / 2 - bw / 2, H - m - bh, bw, bh);
  const gw = 92;
  const gh = 38;
  ctx.strokeRect(W / 2 - gw / 2, m, gw, gh);
  ctx.strokeRect(W / 2 - gw / 2, H - m - gh, gw, gh);
  ctx.beginPath();
  ctx.arc(W / 2, m + 72, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W / 2, H - m - 72, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W / 2, m + 72, 48, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H - m - 72, 48, 1.2 * Math.PI, 1.8 * Math.PI);
  ctx.stroke();
  return toTex(c, { repeat: false });
}

function courtTileTexture(sport) {
  const W = 256;
  const H = 512;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  if (sport === 'tennis') {
    ctx.fillStyle = '#36607a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#3e775a';
    ctx.fillRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = '#eef1f2';
    ctx.lineWidth = 3;
    ctx.strokeRect(26, 40, W - 52, H - 80);
    ctx.beginPath();
    ctx.moveTo(W / 2, 40);
    ctx.lineTo(W / 2, H - 40);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(26, H * 0.3);
    ctx.lineTo(W - 26, H * 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(26, H * 0.7);
    ctx.lineTo(W - 26, H * 0.7);
    ctx.stroke();
  } else if (sport === 'volleyball') {
    // NJU Xianlin volleyball courts (satellite verified): emerald-green outer apron + terracotta-red inner court
    ctx.fillStyle = '#347555';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#b6503c';
    ctx.fillRect(28, 36, W - 56, H - 72);
    ctx.strokeStyle = 'rgba(248,248,244,0.92)';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 36, W - 56, H - 72);
    // Center net line
    ctx.beginPath();
    ctx.moveTo(20, H / 2);
    ctx.lineTo(W - 20, H / 2);
    ctx.stroke();
    // 3m attack lines (1/3 of half court from center)
    const attackOff = (H - 72) / 6;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(28, H / 2 - attackOff);
    ctx.lineTo(W - 28, H / 2 - attackOff);
    ctx.moveTo(28, H / 2 + attackOff);
    ctx.lineTo(W - 28, H / 2 + attackOff);
    ctx.stroke();
    // Subtle net post dots
    ctx.fillStyle = '#e5e7ea';
    ctx.beginPath();
    ctx.arc(20, H / 2, 4, 0, Math.PI * 2);
    ctx.arc(W - 20, H / 2, 4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // NJU Xianlin basketball courts (satellite verified): emerald-green acrylic + terracotta-red keys & center circle
    ctx.fillStyle = '#347555';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#3e8a64';
    ctx.fillRect(16, 30, W - 32, H - 60);
    // Painted terracotta/brick-red keys (3-second areas)
    ctx.fillStyle = '#b24a38';
    ctx.fillRect(W / 2 - 34, 30, 68, 92);
    ctx.fillRect(W / 2 - 34, H - 122, 68, 92);
    // Painted terracotta center circle
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 26, 0, Math.PI * 2);
    ctx.fill();
    // Crisp off-white court markings
    ctx.strokeStyle = 'rgba(248,248,244,0.92)';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(16, 30, W - 32, H - 60);
    ctx.beginPath();
    ctx.moveTo(16, H / 2);
    ctx.lineTo(W - 16, H / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(W / 2 - 34, 30, 68, 92);
    ctx.strokeRect(W / 2 - 34, H - 122, 68, 92);
    ctx.beginPath();
    ctx.arc(W / 2, 122, 34, 0, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H - 122, 34, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, 42, 86, 0.14 * Math.PI, 0.86 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H - 42, 86, 1.14 * Math.PI, 1.86 * Math.PI);
    ctx.stroke();
  }
  return toTex(c, { repeat: true });
}

function carvedStonePlaqueTexture(text, { w = 1024, h = 256, font = 'bold 126px "KaiTi", "STKaiti", "SimSun", serif', bg = '#d9d5cb', fg = '#3b372f' } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, 8000, 319, 0.09);
  ctx.strokeStyle = 'rgba(72,68,60,0.45)';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, w - 40, h - 40);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  const chars = [...text];
  const span = Math.min(165, (w - 140) / Math.max(1, chars.length));
  const sx = w / 2 - ((chars.length - 1) * span) / 2;
  for (let i = 0; i < chars.length; i++) {
    const x = sx + i * span;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillText(chars[i], x + 2, h / 2 + 3);
    ctx.fillStyle = fg;
    ctx.fillText(chars[i], x, h / 2);
  }
  return toTex(c, { repeat: false });
}

function graniteSteleTexture(text) {
  const W = 1024;
  const H = 384;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b8882';
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, W, H, 16000, 404, 0.16);
  ctx.strokeStyle = 'rgba(46,44,42,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(16, 16, W - 32, H - 32);
  ctx.strokeStyle = 'rgba(220,218,210,0.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, W - 44, H - 44);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 148px "KaiTi", "STKaiti", "SimSun", serif';
  const n = text.length;
  const span = Math.min(156, (W - 140) / n);
  const startX = W / 2 - ((n - 1) * span) / 2;
  for (let i = 0; i < n; i++) {
    const x = startX + i * span;
    ctx.fillStyle = 'rgba(35,28,12,0.52)';
    ctx.fillText(text[i], x + 4, H / 2 + 6);
    const g = ctx.createLinearGradient(x, 80, x, 300);
    g.addColorStop(0, '#f0d276');
    g.addColorStop(0.5, '#d4aa3e');
    g.addColorStop(1, '#a07420');
    ctx.fillStyle = g;
    ctx.fillText(text[i], x, H / 2 + 2);
  }
  return toTex(c, { repeat: false });
}

function textSignTexture(text, { color = '#e8e6df', font = 'bold 104px "SimSun", "Songti SC", serif', w = 1024, h = 192, vertical = false, shadow = true } = {}) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font;
  if (vertical) {
    const chars = [...text];
    const step = (h - 28) / chars.length;
    for (let i = 0; i < chars.length; i++) {
      const y = 14 + step * (i + 0.5);
      if (shadow) {
        ctx.fillStyle = 'rgba(20,18,16,0.48)';
        ctx.fillText(chars[i], w / 2 + 3, y + 4);
      }
      ctx.fillStyle = color;
      ctx.fillText(chars[i], w / 2, y);
    }
  } else {
    if (shadow) {
      ctx.fillStyle = 'rgba(20,18,16,0.45)';
      ctx.fillText(text, w / 2 + 4, h / 2 + 5);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, h / 2);
  }
  return toTex(c, { repeat: false });
}

function plaqueTexture() {
  const c = makeCanvas(1024, 384);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#532022';
  ctx.fillRect(0, 0, 1024, 384);
  speckle(ctx, 1024, 384, 3600, 77, 0.08);
  ctx.strokeStyle = '#c9a24e';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 996, 356);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 178px "KaiTi", "STKaiti", "SimSun", serif';
  ctx.fillStyle = '#e7c36a';
  ctx.fillText('南京大学', 512, 155);
  ctx.font = '600 44px Georgia, serif';
  ctx.fillStyle = '#dfc27a';
  ctx.fillText('NANJING UNIVERSITY', 512, 296);
  return toTex(c, { repeat: false });
}

function ribbedDomeTexture() {
  const c = makeCanvas(512, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cbd0d5';
  ctx.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 16) {
    ctx.fillStyle = 'rgba(72,82,92,0.38)';
    ctx.fillRect(x, 0, 2, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(x + 2, 0, 2, 256);
  }
  for (let y = 32; y < 256; y += 32) {
    ctx.fillStyle = 'rgba(85,95,105,0.22)';
    ctx.fillRect(0, y, 512, 1.5);
  }
  return toTex(c);
}

function flagTexture() {
  const c = makeCanvas(256, 170);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d42626';
  ctx.fillRect(0, 0, 256, 170);
  const star = (cx, cy, r, rot = -Math.PI / 2) => {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * 0.4;
      const a = rot + (i * Math.PI) / 5;
      const x = cx + rr * Math.cos(a);
      const y = cy + rr * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = '#f6d849';
    ctx.fill();
  };
  star(44, 44, 20);
  star(86, 22, 7);
  star(102, 42, 7);
  star(102, 68, 7);
  star(84, 86, 7);
  return toTex(c, { repeat: false });
}

function makeRadialGlowTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,244,210,0.92)');
  g.addColorStop(0.35, 'rgba(255,220,150,0.38)');
  g.addColorStop(1, 'rgba(255,200,110,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTex(c, { repeat: false });
}

function floralMassTexture(base, cols, seed = 620) {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(seed);
  for (let i = 0; i < 6500; i++) {
    ctx.fillStyle = cols[(rnd() * cols.length) | 0];
    ctx.beginPath();
    ctx.arc(rnd() * 256, rnd() * 256, 0.9 + rnd() * 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTex(c);
}

function southGateBlockTexture(char, seed = 520) {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c5c3bb';
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, S, 18000, seed, 0.12);
  // Subtle bush-hammered granite border tone
  ctx.strokeStyle = 'rgba(72,70,64,0.22)';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, S - 12, S - 12);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, S - 24, S - 24);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 310px "STXingkai", "KaiTi", "STKaiti", "SimSun", serif';
  // Recessed carved shadow
  ctx.fillStyle = 'rgba(42,30,10,0.58)';
  ctx.fillText(char, S * 0.5 + 5, S * 0.52 + 6);
  // Gilded gold gradient inscription
  const g = ctx.createLinearGradient(0, S * 0.18, 0, S * 0.85);
  g.addColorStop(0, '#f8e07c');
  g.addColorStop(0.5, '#dab03c');
  g.addColorStop(1, '#a97719');
  ctx.fillStyle = g;
  ctx.fillText(char, S * 0.5, S * 0.52);
  return toTex(c, { repeat: false });
}

// 120th anniversary display in the project's southgate_forecourt_ref photograph.
// The shield and greeting share one cutout; the two dates are raised beds.
function southGateCrestLawnTexture() {
  const c = makeCanvas(384, 512);
  const ctx = c.getContext('2d');
  const violet = '#532473', white = '#fff9e5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = white;
  ctx.font = '900 54px Arial,sans-serif';
  ctx.fillText('HELLO,NJU', 192, 41, 376);
  ctx.fill(new Path2D('M 14 96 L 370 96 L 370 292 Q 367 433 192 502 Q 17 433 14 292 Z'));
  ctx.fillStyle = violet;
  ctx.fill(new Path2D('M 30 112 L 354 112 L 354 292 Q 346 422 192 483 Q 38 422 30 292 Z'));
  ctx.fillStyle = white;
  ctx.font = 'bold 45px "KaiTi","STKaiti",serif';
  ctx.fillText('南 京 大 學', 192, 151, 295);
  ctx.fillRect(34, 186, 316, 7);
  ctx.fill(new Path2D('M 45 212 L 339 212 L 339 290 Q 338 350 293 392 L 91 392 Q 46 350 45 290 Z'));
  ctx.fillStyle = violet;
  ctx.fill(new Path2D('M 58 227 L 326 227 L 326 285 Q 321 351 281 378 L 103 378 Q 63 351 58 285 Z'));
  ctx.fillStyle = white;
  ctx.beginPath();ctx.arc(192,247,8,0,2*Math.PI);ctx.fill();
  for (let i = 0; i < 4; i++) {
    const y = 258 + 28 * i, w = 32 + i * 15;
    ctx.fillRect(192-w*.59,y+7,1.18*w,21);
    ctx.beginPath();
    ctx.moveTo(192,y-10);ctx.quadraticCurveTo(192+w*.7,y+6,192+w,y);
    ctx.lineTo(192+w*.83,y+10);ctx.lineTo(192-w*.83,y+10);
    ctx.lineTo(192-w,y);ctx.quadraticCurveTo(192-w*.7,y+6,192,y-10);ctx.fill();
    ctx.fillStyle = violet;
    for (const side of [-1,0,1]) ctx.fillRect(189+side*w*.37,y+12,6,8);
    ctx.fillStyle = white;
  }
  ctx.font = 'bold 47px Georgia,serif';
  ctx.fillText('1902',192,424);
  speckle(ctx,384,512,12500,1902,.22);
  return toTex(c, { repeat: false });
}

function flowerBandTexture() {
  const c = makeCanvas(256, 64);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#365428';
  ctx.fillRect(0, 0, 256, 64);
  const rnd = mulberry32(616);
  const cols = ['#d8434e', '#e9c84b', '#f28c45', '#d9789a', '#4f7a38'];
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = cols[(rnd() * cols.length) | 0];
    ctx.beginPath();
    ctx.arc(rnd() * 256, rnd() * 64, 2.2 + rnd() * 2.8, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTex(c);
}

export function createMaterialLibrary() {
  const nightMaterials = [];
  const registerNight = (mat, dusk = 0.22, night = 1.0) => {
    nightMaterials.push({ mat, day: 0.0, dusk, night });
    return mat;
  };

  const std = (opts) => new THREE.MeshStandardMaterial(opts);

  // Shared PBR sets (created once, reused across landmarks & campusBuilder)
  const gLight = granitePBR('#beb9af', 111, 4, 4.8);
  const gWarm = granitePBR('#b0aaa0', 112, 4, 4.8);
  const gGrey = granitePBR('#999893', 113, 4, 4.8);
  const gDark = granitePBR('#3d424a', 119, 4, 4.8);
  const cFair = concreteFairPBR('#b9b5ac', 155);
  const tZinc = titaniumZincPBR('#83888b', 188);
  const wNorm = waterNormalMap();
  wNorm.repeat.set(20, 20);
  const rMembrane = roofMembranePBR('#6c6e70', 755);
  const rMembraneLight = roofMembranePBR('#858684', 756);
  const rTileDark = roofTileDarkPBR();
  const wSoffit = woodSoffitPBR();

  const serviceTex = serviceFacadeTextures(11);
  const pavingMap = pavingTexture();
  const redLouverMap = redLouverTexture();
  const seamRoofMap = standingSeamTexture('#c6c1b5');
  const seamRoofGrey = standingSeamTexture('#8f9397');
  const glassTeal = glassCurtainTextures(12, ['#24495a', '#4d7a8c']);
  const glassBlue = glassCurtainTextures(13, ['#254257', '#4a6f87']);
  const glassBlock = glassCurtainTextures(14, ['#5b7a85', '#92aeb6']);

  const M = {
    // Shared PBR objects for campusBuilder
    pbr: {
      graniteLight: gLight,
      graniteWarm: gWarm,
      graniteGrey: gGrey,
      graniteDark: gDark,
    },

    facadeService: registerNight(std({
      map: serviceTex.map,
      emissiveMap: serviceTex.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.85,
      metalness: 0.05,
    }), 0.16, 0.8),

    roof: std({
      map: rMembrane.map,
      normalMap: rMembrane.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.94,
      metalness: 0.03,
    }),
    roofLight: std({
      map: rMembraneLight.map,
      normalMap: rMembraneLight.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.92,
      metalness: 0.03,
    }),
    roofTileDark: std({
      map: rTileDark.map,
      normalMap: rTileDark.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
    }),
    parapet: std({ color: '#aba79e', roughness: 0.86 }),
    roofEquip: std({ color: '#909496', roughness: 0.68, metalness: 0.25 }),

    standingSeam: std({ map: seamRoofMap, roughness: 0.48, metalness: 0.42 }),
    standingSeamGrey: std({ map: seamRoofGrey, roughness: 0.46, metalness: 0.45 }),
    titaniumZinc: std({
      map: tZinc.map,
      normalMap: tZinc.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: tZinc.roughnessMap,
      roughness: 0.44,
      metalness: 0.48,
    }),
    greyMetalPanel: std({ color: '#999da0', roughness: 0.42, metalness: 0.52 }),
    whiteFrame: std({ color: '#deddd7', roughness: 0.62, metalness: 0.1 }),

    stoneGrey: std({
      map: gGrey.map,
      normalMap: gGrey.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: gGrey.roughnessMap,
      roughness: 0.84,
      metalness: 0.04,
    }),
    stoneLight: std({
      map: gLight.map,
      normalMap: gLight.normalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: gLight.roughnessMap,
      roughness: 0.82,
      metalness: 0.04,
    }),
    graniteDark: std({
      map: gDark.map,
      normalMap: gDark.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: gDark.roughnessMap,
      roughness: 0.72,
      metalness: 0.08,
    }),
    stoneDark: std({ color: '#45484c', roughness: 0.82, map: simpleStoneTexture('#4d5054', 'rgba(20,22,25,0.28)') }),
    darkBrick: std({ color: '#4b525c', roughness: 0.84, map: simpleStoneTexture('#4f5761', 'rgba(22,26,32,0.42)') }),
    concreteFair: std({
      map: cFair.map,
      normalMap: cFair.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.88,
      metalness: 0.03,
    }),
    concretePlain: std({ color: '#b8b4ab', roughness: 0.88 }),

    silverFin: std({ color: '#d0d5d9', roughness: 0.34, metalness: 0.65 }),
    redLouver: std({ map: redLouverMap, roughness: 0.42, metalness: 0.36 }),
    redFin: std({ color: '#bf2e25', roughness: 0.36, metalness: 0.48 }),
    redCorten: std({ color: '#8f3823', roughness: 0.68, metalness: 0.25 }),
    redFascia: std({ color: '#aa2620', roughness: 0.44, metalness: 0.38 }),
    woodSoffit: std({
      map: wSoffit.map,
      normalMap: wSoffit.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.72,
      metalness: 0.06,
    }),
    darkWood: std({ color: '#4c2c1f', roughness: 0.72, metalness: 0.05 }),

    glassTeal: registerNight(std({
      map: glassTeal.map,
      emissiveMap: glassTeal.emissiveMap,
      emissive: new THREE.Color('#ffeed2'),
      emissiveIntensity: 0,
      roughness: 0.14,
      metalness: 0.48,
      envMapIntensity: 1.4,
      shadowSide: THREE.DoubleSide,
    }), 0.22, 0.92),
    glassBlue: registerNight(std({
      map: glassBlue.map,
      emissiveMap: glassBlue.emissiveMap,
      emissive: new THREE.Color('#ffeed2'),
      emissiveIntensity: 0,
      roughness: 0.13,
      metalness: 0.5,
      envMapIntensity: 1.45,
      shadowSide: THREE.DoubleSide,
    }), 0.2, 0.88),
    glassClear: std({
      color: '#4a7f90',
      roughness: 0.08,
      metalness: 0.35,
      transparent: true,
      opacity: 0.68,
      envMapIntensity: 1.55,
      shadowSide: THREE.DoubleSide,
    }),
    glassBlock: std({
      map: glassBlock.map,
      emissiveMap: glassBlock.emissiveMap,
      emissive: new THREE.Color('#9fd4ef'),
      emissiveIntensity: 0.05,
      roughness: 0.26,
      metalness: 0.25,
    }),

    paving: std({ map: pavingMap, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    pavingWarm: std({ map: pavingMap, color: '#e6dcc8', roughness: 0.85 }),
    pavingPlazaRed: std({ map: pavingMap, color: '#d45a3e', roughness: 0.82 }),
    stepStone: std({ color: '#c0bbb0', map: pavingMap, roughness: 0.88 }),
    marbleWhite: std({ color: '#e6e3dc', roughness: 0.55, metalness: 0.05 }),
    bronze: std({ color: '#9a7736', roughness: 0.34, metalness: 0.72 }),
    totemRedBrown: std({ color: '#8f432f', roughness: 0.72, metalness: 0.12, map: simpleStoneTexture('#964732', 'rgba(54,22,14,0.34)', 78) }),
    goldTrim: std({ color: '#cfab4f', roughness: 0.35, metalness: 0.7 }),

    roadCurb: std({ color: '#bab6ae', roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    roadLine: std({ color: '#ebe9e2', roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),
    roadYellowLine: std({ color: '#d9a938', roughness: 0.74, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }),

    waterNormalMap: wNorm,
    water: new THREE.MeshPhysicalMaterial({
      color: '#1e5260',
      normalMap: wNorm,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.55,
    }),

    trackRed: std({ color: '#a84432', roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5 }),
    trackLine: std({ color: '#f0ede4', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -7 }),
    football: std({ map: footballTexture(), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    basketball: std({ map: courtTileTexture('basketball'), roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    volleyball: std({ map: courtTileTexture('volleyball'), roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    tennis: std({ map: courtTileTexture('tennis'), roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    stadiumTurf: std({ color: '#467a3e', roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }),
    fieldSector: std({ color: '#c8b48e', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    terracottaBrick: std({ color: '#a8543c', roughness: 0.78, map: simpleStoneTexture('#ad5840', 'rgba(62,28,20,0.34)', 33) }),
    canteenRoof: std({ color: '#c9c6be', roughness: 0.88, metalness: 0.04 }),
    canopyWhite: std({ color: '#e6e5df', roughness: 0.58, metalness: 0.14 }),

    hedge: hedgeMaterial('#2a4822', 909),
    flowerBand: std({ map: flowerBandTexture(), roughness: 0.92 }),
    flowerCrimson: std({ map: floralMassTexture('#7f141e', ['#b81d2c', '#d12a38', '#8f1622', '#4a1c1a', '#c9212f'], 621), roughness: 0.92 }),
    flowerGold: std({ map: floralMassTexture('#6f7e24', ['#b8c42d', '#d6c130', '#8fa626', '#4d6c22', '#e0cc3a'], 622), roughness: 0.92 }),
    flowerMagenta: std({ map: floralMassTexture('#a63856', ['#ef7f9e', '#ffe3e2', '#e95b87', '#b73a62', '#ffc2d6'], 623), roughness: 0.92 }),
    southGateCrest: std({ map: southGateCrestLawnTexture(), alphaTest: .44, roughness: 0.93 }),
    lampBulb: new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: new THREE.Color('#ffdf9a'), emissiveIntensity: 0.25 }),
    lampGlow: new THREE.MeshBasicMaterial({
      map: makeRadialGlowTexture(),
      color: '#ffcf7a',
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -10,
    }),
    bridgeLightStrip: new THREE.MeshStandardMaterial({ color: '#ffe6b0', emissive: new THREE.Color('#ffd27a'), emissiveIntensity: 0.1 }),
  };

  M.textures = {
    steleLeft: graniteSteleTexture('學大陵金'),
    steleRight: graniteSteleTexture('學大央中立國'),
    plaque: plaqueTexture(),
    flag: flagTexture(),
    duxiaSign: textSignTexture('杜厦图书馆', { color: '#eef1f3', font: '600 108px "SimSun", serif', w: 1024, h: 192 }),
    fangSign: textSignTexture('方肇周体育馆', { color: '#e9dfc4', font: 'bold 108px "SimSun", serif', w: 1280, h: 192 }),
    jingwenSign: textSignTexture('敬文学生活动中心', { color: '#47433c', font: 'bold 124px "KaiTi", "STKaiti", serif', w: 200, h: 1500, vertical: true, shadow: false }),
    xingyunSign: textSignTexture('星云楼', { color: '#f0ebe0', font: 'bold 148px "KaiTi", "STKaiti", serif', w: 220, h: 720, vertical: true }),
    canteen456Sign: textSignTexture('学生第四、五、六食堂', { color: '#f3efe6', font: 'bold 92px "SimHei", "Microsoft YaHei", sans-serif', w: 1280, h: 192 }),
    adminNorthSign: textSignTexture('扬 州 楼', { color: '#46433e', font: 'bold 112px "KaiTi", "STKaiti", serif', w: 768, h: 192, shadow: false }),
    swimSign: textSignTexture('南京大学游泳馆', { color: '#3b4a56', font: 'bold 96px "SimSun", serif', w: 1024, h: 192, shadow: false }),
    westGateOuter: carvedStonePlaqueTexture('南京大学', { font: 'bold 132px "KaiTi", "STKaiti", "SimSun", serif', w: 1024, h: 256 }),
    westGateInner: carvedStonePlaqueTexture('學大央中立國', { font: 'bold 112px "KaiTi", "STKaiti", "SimSun", serif', w: 1152, h: 256 }),
    sgChar0: southGateBlockTexture('南', 521),
    sgChar1: southGateBlockTexture('京', 522),
    sgChar2: southGateBlockTexture('大', 523),
    sgChar3: southGateBlockTexture('学', 524),
    ribbedDome: ribbedDomeTexture(),
  };

  M.signMats = {
    duxia: new THREE.MeshStandardMaterial({ map: M.textures.duxiaSign, transparent: true, alphaTest: 0.05, roughness: 0.3, metalness: 0.4, emissive: new THREE.Color('#44484d'), emissiveIntensity: 0.25, depthWrite: false }),
    fang: new THREE.MeshStandardMaterial({ map: M.textures.fangSign, transparent: true, alphaTest: 0.05, roughness: 0.35, metalness: 0.4, emissive: new THREE.Color('#5a4318'), emissiveIntensity: 0.32, depthWrite: false }),
    jingwen: new THREE.MeshStandardMaterial({ map: M.textures.jingwenSign, transparent: true, alphaTest: 0.05, roughness: 0.45, metalness: 0.45, depthWrite: false }),
    xingyun: new THREE.MeshStandardMaterial({ map: M.textures.xingyunSign, transparent: true, alphaTest: 0.05, roughness: 0.35, metalness: 0.5, depthWrite: false }),
    canteen456: new THREE.MeshStandardMaterial({ map: M.textures.canteen456Sign, transparent: true, alphaTest: 0.05, roughness: 0.35, metalness: 0.25, emissive: new THREE.Color('#4a3c2e'), emissiveIntensity: 0.2, depthWrite: false }),
    adminNorth: new THREE.MeshStandardMaterial({ map: M.textures.adminNorthSign, transparent: true, alphaTest: 0.05, roughness: 0.45, metalness: 0.3, depthWrite: false }),
    swim: new THREE.MeshStandardMaterial({ map: M.textures.swimSign, transparent: true, alphaTest: 0.05, roughness: 0.4, metalness: 0.25, depthWrite: false }),
    westGateOuter: std({ map: M.textures.westGateOuter, roughness: 0.85, metalness: 0.05 }),
    westGateInner: std({ map: M.textures.westGateInner, roughness: 0.85, metalness: 0.05 }),
    sgChar0: std({ map: M.textures.sgChar0, roughness: 0.65, metalness: 0.18 }),
    sgChar1: std({ map: M.textures.sgChar1, roughness: 0.65, metalness: 0.18 }),
    sgChar2: std({ map: M.textures.sgChar2, roughness: 0.65, metalness: 0.18 }),
    sgChar3: std({ map: M.textures.sgChar3, roughness: 0.65, metalness: 0.18 }),
    plaque: std({ map: M.textures.plaque, roughness: 0.6, metalness: 0.2 }),
    flag: std({ map: M.textures.flag, roughness: 0.8, side: THREE.DoubleSide }),
    steleLeft: std({ map: M.textures.steleLeft, roughness: 0.88 }),
    steleRight: std({ map: M.textures.steleRight, roughness: 0.88 }),
  };

  M.nightMaterials = nightMaterials;
  return M;
}
