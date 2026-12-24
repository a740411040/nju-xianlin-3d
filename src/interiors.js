import * as THREE from 'three';

const EYE = 1.68;
const RADIUS = 0.29;
const UP = new THREE.Vector3(0, 1, 0);
const DAY_SKY = new THREE.Color(0xc1dded);
const matte = (color, roughness = 0.82) => new THREE.MeshStandardMaterial({ color, roughness });
const glow = (color, intensity = 0.4) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.65 });

function surfaceTexture(kind) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 410721;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296 - 0.5) * 2;
  };
  const lattice = Float32Array.from({ length: 32 * 32 }, random);
  const sample = (x, y, nx, ny) => {
    const u = x / size * nx;
    const v = y / size * ny;
    const ix = Math.floor(u);
    const iy = Math.floor(v);
    const fx = THREE.MathUtils.smoothstep(u - ix, 0, 1);
    const fy = THREE.MathUtils.smoothstep(v - iy, 0, 1);
    const a = lattice[iy * 32 + ix];
    const b = lattice[iy * 32 + (ix + 1) % nx];
    const c = lattice[((iy + 1) % ny) * 32 + ix];
    const d = lattice[((iy + 1) % ny) * 32 + (ix + 1) % nx];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, fx), THREE.MathUtils.lerp(c, d, fx), fy);
  };
  for (let y = 0; y < size; y++) {
    const v = y / size * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const fleck = random();
      let tone;
      if (kind === 'wood') {
        const sweep = sample(x, y, 3, 9);
        const pore = Math.sin(57 * v + 3 * sweep);
        tone = 229 + 17 * sample(x, y, 2, 28) + 7 * sweep + 3 * fleck - 9 * Math.max(0, pore) ** 5;
      } else {
        const seam = Math.min(x, y, size - x - 1, size - y - 1);
        const mineral = sample(x, y, 4, 5) * 8 + sample(x, y, 22, 23) * 6;
        tone = 234 + mineral + fleck * 8;
        if (kind === 'tile' && seam < 3) tone -= (3 - seam) * 12;
      }
      const offset = (x + size * y) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = Math.round(tone);
      pixels[offset + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function drawSign(canvas, rows, bg, fg, centered) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  const paddingX = Math.round(width * 0.046);
  const paddingY = Math.round(height * 0.11);
  const gap = Math.max(4, Math.round(height * 0.073));
  const lineSpace = height - 2 * paddingY - (rows.length - 1) * gap;
  const weightSum = rows.reduce((sum, row) => sum + row.weight, 0);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let top = paddingY;
  return rows.map(({ text, weight, bold, kicker }) => {
    const rowHeight = lineSpace * weight / weightSum;
    let fontSize = Math.ceil(rowHeight * 1.42);
    let metrics;
    do {
      ctx.font = `${bold} ${fontSize}px "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
      metrics = ctx.measureText(text);
      const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
      if (inkHeight <= rowHeight && metrics.width <= width - paddingX * 2) break;
    } while (--fontSize > 1);
    const textX = centered ? (width - metrics.width) / 2 : paddingX;
    const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
    const baseline = top + (rowHeight - inkHeight) / 2 + metrics.actualBoundingBoxAscent;
    ctx.fillStyle = kicker ? '#e7cca2' : fg;
    ctx.fillText(text, textX, baseline);
    top += rowHeight + gap;
    return {
      text,
      fontSize,
      left: textX - metrics.actualBoundingBoxLeft,
      right: textX + metrics.actualBoundingBoxRight,
      top: baseline - metrics.actualBoundingBoxAscent,
      bottom: baseline + metrics.actualBoundingBoxDescent,
    };
  });
}

const ROOMS = {
  duxia: { name: '杜厦图书馆', subtitle: '阅读大厅　/　READING HALL', width: 23, depth: 28, height: 6.7, accent: 0x486958, floor: 0xbeb5a2, wall: 0xe0d8c5, ceiling: 0xe7dfcf, build: library },
  jingwen: { name: '敬文大学生活动中心', subtitle: '校园展厅　/　STUDENT GALLERY', width: 22, depth: 27, height: 6.8, accent: 0x593951, floor: 0xc0b6b1, wall: 0xeadfd5, ceiling: 0xd8cfc7, build: gallery },
  canteen456: { name: '四五六食堂', subtitle: '用餐大厅　/　DINING HALL', width: 25, depth: 26, height: 5.25, accent: 0xb76141, floor: 0xc2a487, wall: 0xeed9be, ceiling: 0xe3d7bc, build: canteen },
  fang: { name: '方肇周体育馆', subtitle: '篮球训练场　/　BASKETBALL COURT', width: 30, depth: 38, height: 10.4, accent: 0xa45035, floor: 0x544941, wall: 0xb29982, ceiling: 0x504947, build: gym },
  observatory: { name: '左涤江天文台', subtitle: '观测大厅　/　OBSERVATION HALL', width: 15, depth: 18, height: 6.9, accent: 0x486186, floor: 0x6e7f87, wall: 0x97a8b0, ceiling: 0x646f83, build: observatory },
};

function makeRoom(id, spec) {
  const { width, depth, height } = spec;
  const xEdge = width / 2;
  const zEdge = depth / 2;
  const scene = new THREE.Scene();
  scene.name = spec.name;
  const sky = DAY_SKY.clone();
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 25, 88);
  const materials = [];
  const textures = [];
  const boxGeometry = new THREE.BoxGeometry();
  const shapes = [boxGeometry];
  const batches = new Map();
  const colliders = [];
  const hotspots = [];
  const dummy = new THREE.Object3D();
  const doorX = id === 'fang' ? 4.6 : 0;
  const spawn = { x: doorX, y: EYE, z: zEdge - 1.75, yaw: 0, pitch: 0, speed: 3.25 };
  const hemi = new THREE.HemisphereLight(0xe1edff, 0xbba593, 1.6);
  const windowLight = new THREE.DirectionalLight(0xffe2bf, 1.45);
  windowLight.position.set(-8, 9, 3);
  const bounce = new THREE.DirectionalLight(0xc5dcff, 0.55);
  bounce.position.set(9, 5, 6);
  const floorBounce = new THREE.DirectionalLight(0xf1dbc0, 0.44);
  floorBounce.position.set(1, -6, -3);
  scene.add(hemi, windowLight, bounce, floorBounce);
  const m = (color, roughness) => {
    const material = matte(color, roughness);
    materials.push(material);
    return material;
  };
  const luminous = (color, power) => {
    const material = glow(color, power);
    materials.push(material);
    return material;
  };
  const wall = m(spec.wall);
  const ceiling = m(spec.ceiling);
  const floor = m(spec.floor, 0.72);
  const frame = m(0x363e43, 0.46);
  const accent = m(spec.accent);
  const wood = m(0xad7c50);
  const metal = m(0x44494d, 0.43);
  const white = m(0xf3ece0);
  const lamp = luminous(0xffe9c5, 0.55);
  const woodGrain = surfaceTexture('wood');
  textures.push(woodGrain);
  wood.map = woodGrain;

  function block(x, z, sx, sz) {
    colliders.push({ left: x - sx / 2, right: x + sx / 2, near: z - sz / 2, far: z + sz / 2 });
  }

  function box(mat, x, y, z, sx, sy, sz, solid = false, ry = 0) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    if (!batches.has(mat)) batches.set(mat, []);
    batches.get(mat).push(dummy.matrix.clone());
    if (solid) block(x, z, sx, sz);
  }

  function mesh(shape, mat, x, y, z) {
    const object = new THREE.Mesh(shape, mat);
    object.position.set(x, y, z);
    scene.add(object);
    return object;
  }

  function shape(geometry) {
    shapes.push(geometry);
    return geometry;
  }

  function tube(mat, a, b, radius, radiusBottom = radius, segments = 18) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const direction = end.clone().sub(start);
    const object = mesh(shape(new THREE.CylinderGeometry(radius, radiusBottom, direction.length(), segments)), mat, ...start.addScaledVector(direction, 0.5).toArray());
    object.quaternion.setFromUnitVectors(UP, direction.normalize());
    return object;
  }

  function sign(lines, x, y, z, w, h, { angle = 0, bg = '#24312e', fg = '#fff5dc', kicker = '', centered = false } = {}) {
    const options = { color: bg, side: THREE.FrontSide };
    let layout;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = Math.round(canvas.width * h / w);
      const rows = lines.map((text, i) => ({ text, weight: i === 0 ? 1 : 0.48, bold: i === 0 ? 700 : 540 }));
      if (kicker) rows.unshift({ text: kicker, weight: 0.34, bold: 600, kicker: true });
      layout = drawSign(canvas, rows, bg, fg, centered);
      options.map = new THREE.CanvasTexture(canvas);
      options.map.colorSpace = THREE.SRGBColorSpace;
      options.map.anisotropy = 4;
      options.color = 0xffffff;
      textures.push(options.map);
    }
    const material = new THREE.MeshBasicMaterial(options);
    materials.push(material);
    const object = mesh(shape(new THREE.PlaneGeometry(w, h)), material, x, y, z);
    object.rotation.y = angle;
    object.name = lines[0];
    if (layout) object.userData.signLayout = layout;
    return object;
  }

  const marker = luminous(0xf4d698, 0.38);
  function hotspot(label, x, z, run, range = 2.8, y = 1.18) {
    const bead = mesh(shape(new THREE.OctahedronGeometry(0.105)), marker, x, y, z);
    bead.name = label;
    hotspots.push({ label, x, z, y, range, bead, run });
  }

  const outsideGrass = m(0x71846b);
  const outsideLeaves = [m(0x6f866e), m(0x87956f), m(0x588473), m(0xa3a481)];
  const outsideTrunk = m(0x73695e);
  const canopy = shape(new THREE.IcosahedronGeometry(1, 1));
  for (const side of [-1, 1]) {
    box(outsideGrass, side * (xEdge + 18), -0.28, 0, 36, 0.3, depth + 48);
    for (let i = 0; i < 9; i++) {
      const x = side * (xEdge + 3.8 + (i % 3) * 4.8);
      const z = -zEdge + i * depth / 8;
      const size = 1.8 + (i % 4) * 0.45;
      box(outsideTrunk, x, 1.5, z, 0.26, 3, 0.26);
      const tree = mesh(canopy, outsideLeaves[i % 4], x, 2.7 + size * 0.53, z);
      tree.scale.set(size, size * (1 + i % 2 * 0.24), size);
    }
  }

  const flooring = surfaceTexture(id === 'observatory' || id === 'fang' ? 'mineral' : 'tile');
  const slab = shape(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2));
  const slabUV = slab.getAttribute('uv');
  const tileSize = id === 'duxia' ? 1.15 : 1.05;
  for (let i = 0; i < slabUV.count; i++) slabUV.setXY(i, slabUV.getX(i) * width / tileSize, slabUV.getY(i) * depth / tileSize);
  floor.map = flooring;
  textures.push(flooring);
  mesh(slab, floor, 0, 0, 0);
  box(ceiling, 0, height + 0.1, 0, width + 0.24, 0.25, depth + 0.3);
  box(wall, 0, height / 2, -zEdge, width, height, 0.35);
  box(accent, 0, 0.11, -zEdge + 0.2, width, 0.22, 0.05);
  const doorWidth = 2.75;
  const doorHeight = 2.85;
  for (const side of [-1, 1]) {
    const wing = (width - doorWidth) / 2 - side * doorX;
    box(wall, doorX + side * (wing + doorWidth) / 2, height / 2, zEdge, wing, height, 0.36);
    box(frame, doorX + side * doorWidth / 2, doorHeight / 2, zEdge - 0.03, 0.15, doorHeight, 0.39);
    box(wood, doorX + side * 1.04, 1.28, zEdge - 0.19, 0.58, 2.55, 0.09);
    box(metal, doorX + side * 0.81, 1.09, zEdge - 0.26, 0.08, 0.32, 0.04);
  }
  box(wall, doorX, (height + doorHeight) / 2, zEdge, doorWidth, height - doorHeight, 0.35);
  box(frame, doorX, doorHeight, zEdge - 0.04, doorWidth, 0.15, 0.36);
  box(outsideGrass, 0, -0.25, zEdge + 3, width + 4, 0.3, 6);
  box(floor, doorX, -0.09, zEdge + 1, 3.7, 0.16, 2);
  sign(['出口　EXIT'], doorX - 0.69, 2.53, zEdge - 0.24, 1.43, 0.34, { angle: Math.PI, bg: '#286451' });
  hotspot('离开室内', doorX, zEdge - 0.38, () => 'exit', 2.55, 1.15);

  const windowFrame = m(0x495c5b, 0.52);
  const bayCount = id === 'observatory' ? 4 : 6;
  const bay = depth / bayCount;
  const sill = id === 'fang' ? 3.7 : 0.97;
  const head = id === 'fang' ? 8.1 : Math.min(height - 1.13, 4.12);
  const glass = new THREE.MeshStandardMaterial({ color: 0xd4e8ef, transparent: true, opacity: 0.12, roughness: 0.12, depthWrite: false });
  materials.push(glass);
  for (const side of [-1, 1]) {
    const x = side * xEdge;
    box(wall, x, sill / 2, 0, 0.36, sill, depth);
    box(wall, x, (head + height) / 2, 0, 0.36, height - head, depth);
    box(windowFrame, x - side * 0.13, sill, 0, 0.46, 0.1, depth);
    box(windowFrame, x - side * 0.13, head, 0, 0.35, 0.09, depth);
    box(accent, x - side * 0.2, 0.12, 0, 0.05, 0.22, depth);
    for (let i = 0; i < bayCount; i++) {
      const z = -zEdge + (i + 0.5) * bay;
      const panelY = (sill + head) / 2;
      box(wall, x - side * 0.07, panelY, z - bay / 2, 0.62, head - sill, 0.33);
      box(windowFrame, x, panelY, z, 0.15, head - sill, 0.09);
      box(windowFrame, x, head - 0.62, z, 0.15, 0.07, bay);
      box(glass, x, panelY, z, 0.022, head - sill - 0.06, bay - 0.34);
    }
  }

  if (id !== 'fang') {
    for (const x of [-xEdge + 1.05, xEdge - 1.05]) {
      box(accent, x, 0.004, 0, 0.12, 0.008, depth - 0.4);
    }
  }
  for (const x of [-width * 0.29, width * 0.29]) {
    for (let z = -zEdge + 2.55; z < zEdge - 1.3; z += id === 'fang' ? 5.15 : 4.35) {
      box(frame, x, height - 0.2, z, 0.24, 0.12, 2.76);
      box(lamp, x, height - 0.28, z, 0.17, 0.05, 2.48);
    }
  }

  const ctx = { xEdge, zEdge, width, depth, height, scene, materials, textures, m, luminous, box, block, mesh, shape, tube, sign, hotspot, accent, wood, woodGrain, metal, white, lamp, hemi };
  const animate = spec.build(ctx);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const context = canvas.getContext('2d');
    const data = context.createImageData(96, 96);
    for (let y = 0; y < 96; y++) {
      for (let x = 0; x < 96; x++) {
        const dx = Math.abs(x - 47.5) / 47.5;
        const dy = Math.abs(y - 47.5) / 47.5;
        const nearestEdge = 1 - Math.max(dx, dy);
        const shadow = THREE.MathUtils.smoothstep(nearestEdge, 0.01, 0.25) * (id === 'duxia' ? 92 : 74);
        data.data[(y * 96 + x) * 4 + 3] = Math.round(shadow);
      }
    }
    context.putImageData(data, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    const contact = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
    textures.push(map);
    materials.push(contact);
    const plane = shape(new THREE.PlaneGeometry());
    plane.rotateX(-Math.PI / 2);
    const shadows = new THREE.InstancedMesh(plane, contact, colliders.length);
    const y = id === 'fang' ? 0.034 : 0.014;
    for (const [i, { left, right, near, far }] of colliders.entries()) {
      dummy.position.set((left + right) / 2, y, (near + far) / 2);
      dummy.scale.set(right - left + 0.66, 1, far - near + 0.60);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      shadows.setMatrixAt(i, dummy.matrix);
    }
    shadows.computeBoundingSphere();
    scene.add(shadows);
  }
  for (const [material, matrices] of batches) {
    const group = new THREE.InstancedMesh(boxGeometry, material, matrices.length);
    matrices.forEach((matrix, i) => group.setMatrixAt(i, matrix));
    group.computeBoundingSphere();
    scene.add(group);
  }
  const bounds = { left: -xEdge + 0.22, right: xEdge - 0.22, near: -zEdge + 0.21, far: zEdge - 0.18 };
  return { id, spec, scene, spawn, bounds, colliders, hotspots, sky, hemi, windowLight, lamp, animate, materials, textures, shapes, clock: 0 };
}

function chair(room, x, z, seat, rotate = 0) {
  const { box, metal } = room;
  const orient = Math.cos(rotate) < 0 ? -1 : 1;
  box(seat, x, 0.43, z, 0.48, 0.09, 0.48);
  box(seat, x, 0.73, z + orient * 0.22, 0.47, 0.34, 0.07);
  box(metal, x, 0.365, z, 0.43, 0.048, 0.43);
  for (const dx of [-0.16, 0.16]) box(metal, x + dx, 0.58, z + orient * 0.20, 0.036, 0.32, 0.043);
  for (const dx of [-0.18, 0.18]) {
    for (const dz of [-0.18, 0.18]) box(metal, x + dx, 0.2, z + dz, 0.056, 0.4, 0.056);
  }
}

function table(room, x, z, sx, top) {
  const { box, metal } = room;
  box(top, x, 0.78, z, sx, 0.105, 0.88);
  box(metal, x, 0.709, z, sx - 0.18, 0.028, 0.72);
  for (const dx of [-1, 1]) {
    box(metal, x + dx * (sx / 2 - 0.21), 0.34, z, 0.11, 0.68, 0.7);
  }
}

function library(room) {
  const { xEdge, zEdge, height, scene, box, block, m, sign, hotspot, wood, woodGrain, metal, accent, lamp, white } = room;
  const oak = m(0xc3a173, 0.63);
  oak.map = woodGrain;
  const trim = m(0x5a4633, 0.65);
  const brass = m(0xb99c6b, 0.41);
  brass.metalness = 0.42;
  const upholstery = m(0x3f6253, 0.9);
  const book = [0x883b34, 0x426e75, 0xb29760, 0xe0c9a4, 0x657d52, 0x535466, 0xb8795d].map(color => m(color, 0.71));
  const deskLight = room.luminous(0xffe5b5, 0.72);
  const cord = m(0x5d594d);
  const fascia = m(0xddd1b9);
  const mat = m(0x384840);
  const lamps = [];
  const rearSign = '#263e35';
  const rear = -zEdge + 0.43;
  box(mat, 0, 2.47, rear, 11.7, 4.94, 0.28);
  for (let x = -5.78; x <= 5.8; x += 0.20) box(oak, x, 2.47, rear + 0.2, 0.104, 4.94, 0.18);
  box(trim, 0, 3.38, rear + 0.325, 8.94, 1.97, 0.18);
  box(brass, 0, 3.38, rear + 0.427, 8.64, 1.79, 0.036);
  sign(['杜厦图书馆', '阅读大厅　/　READING HALL'], 0, 3.38, rear + 0.449, 8.55, 1.70, { bg: rearSign, kicker: '南京大学 · 仙林', centered: true });
  box(lamp, 0, 4.50, rear + 0.39, 5.1, 0.038, 0.095);
  box(oak, 0, 0.55, -zEdge + 2.63, 5.9, 1.1, 0.78, true);
  box(wood, 0, 1.14, -zEdge + 2.63, 6.04, 0.14, 0.89);
  box(trim, 0, 0.096, -zEdge + 3.027, 5.78, 0.17, 0.047);
  for (const x of [-2.04, 2.04]) box(accent, x, 0.62, -zEdge + 3.03, 1.38, 0.53, 0.042);
  sign(['借阅服务　SERVICE'], 0, 0.72, -zEdge + 3.058, 2.40, 0.34, { bg: '#493f34', centered: true });
  box(metal, 2.04, 1.45, -zEdge + 2.305, 1.10, 0.632, 0.09);
  box(metal, 2.04, 1.224, -zEdge + 2.43, 0.26, 0.048, 0.25);
  const terminal = sign(['馆藏查询', '开放阅览 · 安静阅读'], 2.04, 1.45, -zEdge + 2.357, 1.02, 0.56, { bg: '#274853' });
  const terminalSleep = sign(['馆藏查询', '按 E 启用'], 2.04, 1.45, -zEdge + 2.356, 1.02, 0.56, { bg: '#383837' });
  terminal.visible = false;
  hotspot('切换馆藏查询屏', 2.05, -zEdge + 3.24, () => {
    terminal.visible = !terminal.visible;
    terminalSleep.visible = !terminal.visible;
    return terminal.visible ? '馆藏查询屏已开启' : '馆藏查询屏已休眠';
  });

  for (const side of [-1, 1]) {
    const x = side * 6.05;
    box(trim, side * 2.66, 0.0025, 0, 0.055, 0.005, 21.9);
    box(brass, side * 2.59, 0.003, 0, 0.027, 0.006, 21.9);
    box(fascia, side * 4.25, height - 0.24, 0, 0.26, 0.53, 27.65);
    box(oak, side * 4.25, height - 0.505, 0, 0.25, 0.049, 27.60);
    for (let z = -11.9; z < 13.0; z += 4.2) {
      box(fascia, side * 7.75, height - 0.18, z, 6.70, 0.37, 0.25);
      box(oak, side * 7.75, height - 0.374, z, 6.65, 0.04, 0.25);
    }
    for (const [row, z] of [-8.45, -3.65, 1.1, 5.95].entries()) {
      block(x, z, 4.64, 0.93);
      box(wood, x, 1.14, z, 4.58, 2.28, 0.11);
      box(trim, x, 0.136, z, 4.53, 0.27, 0.76);
      box(oak, x, 2.30, z, 4.81, 0.105, 1.0);
      for (const dx of [-2.28, 0, 2.28]) box(oak, x + dx, 1.15, z, 0.10, 2.29, 0.95);
      for (const facing of [-1, 1]) {
        for (const y of [0.29, 0.78, 1.27, 1.76]) {
          box(wood, x, y, z + facing * 0.276, 4.62, 0.062, 0.43);
          box(oak, x, y + 0.006, z + facing * 0.497, 4.64, 0.054, 0.020);
        }
        for (let shelf = 0; shelf < 4; shelf++) {
          for (let i = 0; i < 27; i++) {
            const mix = (i * 17 + row * 7 + shelf * 13 + facing * 4 + side * 2 + 91) % 43;
            if (i === 13 || mix % 11 === 0 || (row === 3 && shelf === 3 && i > 21)) continue;
            const h = 0.245 + (mix % 11) * 0.014;
            const w = 0.078 + (mix % 7) * 0.012;
            const d = 0.206 + (mix % 5) * 0.026;
            const px = x + (i - 13) * 0.166 + (mix % 3 - 1) * 0.012;
            const py = 0.324 + shelf * 0.49 + h * 0.5;
            const pz = z + facing * (0.09 + d / 2);
            box(book[(mix + Math.floor(i / 3)) % book.length], px, py, pz, w, h, d);
            box(white, px, py + h * 0.502, pz - facing * 0.015, w * 0.77, 0.0035, d - 0.045);
            if (mix % 3 !== 0) {
              const ink = mix % 7 < 3 ? trim : brass;
              box(ink, px, py + h * 0.29, pz + facing * (d / 2 + 0.001), w * 0.59, 0.009, 0.004);
              box(ink, px, py - h * 0.34, pz + facing * (d / 2 + 0.001), w * 0.66, 0.006, 0.004);
            }
          }
        }
      }
      const rowTitle = ['人文 HUMANITIES', '社会 SCIENCES', '历史 HISTORY', '文学 LITERATURE'][row];
      const plateX = x - side * 1.42;
      box(trim, plateX, 2.48, z + 0.409, 1.63, 0.32, 0.059);
      sign([rowTitle], plateX, 2.48, z + 0.441, 1.55, 0.26, { bg: '#344e40', centered: true });
    }
    for (const z of [-5.0, 1.6, 8.3]) {
      const tx = side * (xEdge - 1.7);
      table(room, tx, z, 2.15, oak);
      box(brass, tx, 1.074, z, 0.035, 0.50, 0.035);
      box(metal, tx, 0.846, z, 0.26, 0.031, 0.19);
      box(accent, tx, 1.349, z, 0.69, 0.132, 0.299);
      box(deskLight, tx, 1.275, z, 0.58, 0.019, 0.25);
      box(book[side > 0 ? 3 : 0], tx + 0.54, 0.841, z + 0.02, 0.37, 0.034, 0.28);
      box(white, tx + 0.54, 0.855, z + 0.02, 0.36, 0.020, 0.264);
      if (z !== 1.6) {
        const deskGlow = new THREE.PointLight(0xffd49a, 0.55, 2.60, 2);
        deskGlow.position.set(tx, 1.22, z);
        lamps.push(deskGlow);
        scene.add(deskGlow);
      }
      chair(room, tx - 0.52, z + 0.61, upholstery);
      chair(room, tx + 0.52, z + 0.61, upholstery);
      chair(room, tx - 0.52, z - 0.61, upholstery, Math.PI);
      chair(room, tx + 0.52, z - 0.61, upholstery, Math.PI);
      block(tx, z, 2.15, 1.68);
    }
    const xLamp = side * 1.72;
    for (const z of [-8.3, -3.4, 1.5, 6.4]) {
      box(cord, xLamp, (height + 3.93) / 2, z, 0.047, height - 3.93, 0.047);
      box(oak, xLamp, 3.90, z, 1.61, 0.166, 0.43);
      box(trim, xLamp, 3.821, z, 1.54, 0.049, 0.377);
      box(lamp, xLamp, 3.792, z, 1.47, 0.029, 0.296);
      for (const dx of [-0.71, 0.71]) box(brass, xLamp + dx, 3.865, z, 0.027, 0.119, 0.427);
    }
  }
  for (const [x, y, z, intensity] of [[-2.0, 3.61, 7.89, 12], [1.7, 3.67, -3.6, 15], [0, 4.59, -12.06, 10]]) {
    const light = new THREE.PointLight(0xffe0ae, intensity, 8.6, 2);
    light.position.set(x, y, z);
    scene.add(light);
  }
  hotspot('切换阅览桌灯', -2.4, 9.2, () => {
    deskLight.emissiveIntensity = deskLight.emissiveIntensity > 0.3 ? 0.05 : 0.72;
    const enabled = deskLight.emissiveIntensity > 0.3;
    for (const light of lamps) light.intensity = enabled ? 0.55 : 0.03;
    return enabled ? '阅览桌灯已开启' : '阅览桌灯已调暗';
  });
  box(oak, -2.4, 0.48, 8.94, 0.37, 0.96, 0.34, true);
  box(trim, -2.4, 0.04, 8.94, 0.40, 0.08, 0.37);
  box(wood, -2.4, 1.05, 8.96, 0.67, 0.20, 0.34);
  sign(['阅览桌灯　E'], -2.4, 1.055, 9.136, 0.64, 0.173, { bg: rearSign, centered: true });
}

function gallery(room) {
  const { xEdge, zEdge, height, box, m, sign, hotspot, accent, metal, white, lamp, hemi } = room;
  const plum = m(0x754b60);
  const curtain = m(0x613749);
  const dark = m(0x33303b);
  const maple = m(0xb78967);
  const artwork = [m(0xc38067), m(0x586c81), m(0x8d9a83), m(0xdba98a), m(0x7d4d65)];
  const stageZ = -zEdge + 2.65;
  box(dark, 0, 0.23, stageZ, 11.6, 0.46, 4.15, true);
  box(plum, 0, 0.51, stageZ, 11.53, 0.12, 4.12);
  for (const side of [-1, 1]) {
    const x = side * 6.0;
    box(metal, x, 2.7, stageZ, 0.30, 5.4, 0.4, true);
    for (let i = 0; i < 12; i++) box(i % 3 ? curtain : plum, side * (3.61 + i * 0.19), 2.73, -zEdge + 0.46, 0.24, 5.04, 0.44);
  }
  box(metal, 0, 5.48, stageZ, 12.3, 0.26, 0.34);
  for (let i = -4; i <= 4; i++) {
    box(dark, i * 1.29, 5.19, stageZ, 0.42, 0.4, 0.45);
    box(lamp, i * 1.29, 5.05, stageZ + 0.24, 0.29, 0.21, 0.045);
  }
  sign(['敬文大学生活动中心', '校园展厅　/　STUDENT GALLERY'], 0, 4.07, -zEdge + 0.51, 7.04, 1.39, { bg: '#51384d', kicker: 'NJU STUDENT LIFE', centered: true });
  const slideA = sign(['学生社团展', '舞台活动　｜　校园展览'], 0, 2.51, -zEdge + 0.58, 5.4, 1.63, { bg: '#57374f', kicker: '展厅公告' });
  const slideB = sign(['校园创作展', '摄影　｜　海报　｜　设计'], 0, 2.51, -zEdge + 0.57, 5.4, 1.63, { bg: '#375466', kicker: '展厅公告' });
  slideB.visible = false;
  const controlX = 2.1;
  box(dark, controlX, 0.51, stageZ + 2.60, 0.6, 1.02, 0.54, true);
  sign(['展讯屏'], controlX, 1.29, stageZ + 2.91, 0.96, 0.34, { bg: '#57374f' });
  hotspot('切换展讯屏', controlX, stageZ + 2.99, () => {
    slideA.visible = !slideA.visible;
    slideB.visible = !slideA.visible;
    hemi.color.set(slideA.visible ? 0xe1edff : 0xd1e6ff);
    return slideA.visible ? '当前展讯为学生社团展' : '当前展讯为校园创作展';
  });

  for (const side of [-1, 1]) {
    for (const [i, z] of [-6.35, -1.3, 3.75, 8.8].entries()) {
      const x = side * 6.51;
      box(plum, x, 1.66, z, 0.24, 3.32, 2.54, true);
      box(dark, x, 0.08, z, 0.69, 0.16, 2.79, true);
      box(dark, x - side * 0.127, 1.97, z, 0.08, 2.00, 2.27);
      box(white, x - side * 0.171, 1.97, z, 0.025, 1.92, 2.18);
      for (let j = 0; j < 4; j++) {
        const color = artwork[(i + j + (side === 1 ? 2 : 0)) % artwork.length];
        const yy = 2.12 + Math.sin(j * 2.14 + i) * 0.24;
        const zz = z - 0.73 + 0.49 * j;
        const panelHeight = 0.65 + ((j + i) % 3) * 0.29;
        box(color, x - side * 0.189, yy, zz, 0.018, panelHeight, 0.40);
        const patch = artwork[(i * 3 + j + 2) % artwork.length];
        box(patch, x - side * 0.201, yy + panelHeight * 0.13, zz + 0.047, 0.009, panelHeight * 0.36, 0.22);
        for (let line = 0; line < 3; line++) {
          box(white, x - side * 0.203, yy - panelHeight * 0.24 - line * 0.042, zz - 0.017, 0.008, 0.010, 0.21 - line * 0.033);
        }
      }
      const title = ['社团风采', '校园巡演', '学生摄影', '作品展墙'][i];
      sign([title], x - side * 0.209, 1.17, z, 1.75, 0.43, { angle: -side * Math.PI / 2, bg: '#443545' });
      box(maple, side * 3.28, 0.47, z + 1.15, 1.23, 0.17, 0.54);
      box(dark, side * 3.28, 0.20, z + 1.15, 1.05, 0.40, 0.43, true);
    }
    sign([side < 0 ? '展览　←' : '活动　→'], side * 2.4, 3.4, zEdge - 5.74, 1.85, 0.53, { bg: '#51384d' });
    box(metal, side * 2.4, (height + 3.66) / 2, zEdge - 5.74, 0.045, height - 3.66, 0.045);
  }
  for (let x = -4.1; x <= 4.1; x += 0.5) box(accent, x, 0.006, stageZ + 3.92, 0.24, 0.011, 0.063);
}

function canteen(room) {
  const { zEdge, height, width, scene, box, block, m, sign, hotspot, white, metal, accent, wood, lamp } = room;
  const terracotta = m(0xb55d42);
  const tile = m(0xe9d7bc, 0.42);
  const green = m(0x597263);
  const red = m(0xa43f31);
  const counterTop = m(0xc7c9c6, 0.36);
  const tray = [m(0x958778), m(0xd7b77d), m(0xa46a4b), m(0x8a9d65)];
  const food = [m(0xb78951), m(0x90885c), m(0x799560), m(0xcf9560), m(0xc1a36d)];
  box(accent, 0, 4.43, -zEdge + 0.23, 7.48, 1.31, 0.15);
  sign(['四五六食堂', '用餐大厅　/　DINING HALL'], 0, 4.43, -zEdge + 0.311, 7.27, 1.19, { bg: '#834c3b', kicker: '南京大学 · 仙林', centered: true });
  for (const z of [-7.30, -1.40, 4.50, 10.40]) {
    box(tile, 0, height - 0.18, z, width - 0.36, 0.36, 0.25);
    box(terracotta, 0, height - 0.369, z, width - 0.4, 0.028, 0.23);
  }
  for (const x of [-5.3, 5.3]) {
    const stallsGlow = new THREE.PointLight(0xffdec4, 9, 8.7, 2);
    stallsGlow.position.set(x, 3.63, -zEdge + 4.03);
    scene.add(stallsGlow);
  }
  const stalls = ['热炒套餐', '面食汤粉', '家常简餐', '轻食与饮品'];
  const stallZ = -zEdge + 1.85;
  for (let i = 0; i < stalls.length; i++) {
    const x = (i - 1.5) * 5.15;
    box(i % 2 ? green : terracotta, x, 0.53, stallZ, 4.69, 1.06, 1.24, true);
    box(counterTop, x, 1.10, stallZ, 4.75, 0.14, 1.43);
    box(tile, x, 1.77, stallZ - 1.43, 4.77, 3.54, 0.13);
    for (let dx = -2.15; dx < 2.2; dx += 0.36) box(accent, x + dx, 0.50, stallZ + 0.628, 0.036, 0.89, 0.024);
    for (const j of [-1, 0, 1]) {
      box(tray[(i + j + 4) % tray.length], x + j * 0.98, 1.21, stallZ - 0.06, 0.69, 0.10, 0.49);
      for (let k = 0; k < 4; k++) {
        box(food[(i + j + k + 5) % food.length], x + j * 0.98 - 0.22 + k * 0.14, 1.275, stallZ - 0.07 + (k % 2) * 0.08, 0.11, 0.075, 0.27);
      }
    }
    box(metal, x - 2.12, 1.46, stallZ, 0.055, 0.71, 0.07);
    box(metal, x + 2.12, 1.46, stallZ, 0.055, 0.71, 0.07);
    box(lamp, x, 1.79, stallZ, 4.2, 0.075, 0.32);
    sign([stalls[i], '校园餐饮服务'], x, 2.81, stallZ + 0.53, 4.46, 1.12, { bg: i % 2 ? '#405e52' : '#9a563d', kicker: `窗口 0${i + 1}` });
    box(accent, x, 0.006, stallZ + 2.75, 3.7, 0.012, 0.064);
  }
  for (const side of [-1, 1]) {
    for (const [row, z] of [-5, -1.65, 1.7, 5.05, 8.4].entries()) {
      for (const x of [side * 4.0, side * 8.65]) {
        table(room, x, z, 2.86, row % 2 ? white : wood);
        for (const dx of [-0.93, 0, 0.93]) {
          chair(room, x + dx, z + 0.66, row % 2 ? terracotta : green);
          chair(room, x + dx, z - 0.66, row % 2 ? terracotta : green, Math.PI);
        }
        block(x, z, 2.86, 1.78);
      }
      const x = side * 5.83;
      box(metal, x, (height + 2.96) / 2, z, 0.044, height - 2.96, 0.043);
      box(terracotta, x, 2.89, z, 2.2, 0.19, 0.40);
      box(lamp, x, 2.779, z, 1.99, 0.043, 0.31);
    }
  }
  const menu = sign(['今日菜单', '家常简餐　｜　面食汤粉'], -1.12, 1.78, -8.66, 1.88, 1.25, { bg: '#744c38', kicker: '窗口一览' });
  const notice = sign(['餐盘回收', '请将餐盘送至入口旁回收台'], -1.12, 1.78, -8.67, 1.88, 1.25, { bg: '#4c6357', kicker: '餐厅提示' });
  notice.visible = false;
  box(metal, -1.12, 0.59, -8.82, 0.49, 1.18, 0.38, true);
  hotspot('切换食堂公告屏', -1.12, -8.54, () => {
    menu.visible = !menu.visible;
    notice.visible = !menu.visible;
    return menu.visible ? '已显示今日菜单' : '已显示餐盘回收提示';
  });
  box(green, -4.45, 0.6, zEdge - 1.35, 2.73, 1.2, 0.82, true);
  sign(['餐盘回收　TRAY RETURN'], -4.45, 1.31, zEdge - 1.81, 2.51, 0.48, { angle: Math.PI, bg: '#436052' });
  for (let i = 0; i < 5; i++) box(i % 2 ? red : tray[0], -4.45, 1.24 + i * 0.043, zEdge - 1.37, 0.65, 0.035, 0.42);
}

function gym(room) {
  const { xEdge, zEdge, height, box, m, shape, mesh, tube, sign, hotspot, textures, woodGrain, white, metal, lamp, accent } = room;
  const grain = woodGrain.clone();
  grain.center.set(0.5, 0.5);
  grain.rotation = Math.PI / 2;
  grain.needsUpdate = true;
  textures.push(grain);
  const oak = [0xc08a58, 0xc39061, 0xc49a6c, 0xbc8d5f, 0xb88757].map(color => {
    const wood = m(color, 0.55);
    wood.map = grain;
    return wood;
  });
  const courtLine = m(0xf1e5cb);
  const safety = m(0x765140);
  const orange = m(0xc36739, 0.38);
  const courtW = 15;
  const courtL = 28;
  const woodW = courtW + 3;
  const woodL = courtL + 4.8;
  for (let x = -woodW / 2 + 0.122, i = 0; x < woodW / 2; x += 0.244, i++) {
    let z = -woodL / 2;
    for (let j = 0; z < woodL / 2 - 0.02; j++) {
      const stock = j ? 3.10 + (i * 5 + j * 3) % 7 * 0.24 : 0.65 + (i * 3 % 9) * 0.37;
      const length = Math.min(stock, woodL / 2 - z);
      box(oak[(i * 3 + j * 2) % oak.length], x, 0.008, z + length / 2, 0.241, 0.016, length - 0.009);
      z += length;
    }
  }
  const line = (x, z, sx, sz) => box(courtLine, x, 0.022, z, sx, 0.012, sz);
  const arc = (x, z, r, lo, hi) => {
    const strip = mesh(shape(new THREE.RingGeometry(r - 0.035, r + 0.035, 64, 1, lo, hi - lo)), courtLine, x, 0.031, z);
    strip.rotation.x = -Math.PI / 2;
  };
  line(0, 0, courtW, 0.075);
  arc(0, 0, 1.81, 0, Math.PI * 2);
  for (const side of [-1, 1]) {
    line(side * courtW / 2, 0, 0.075, courtL);
    line(0, side * courtL / 2, courtW, 0.075);
    line(0, side * 8.2, 4.9, 0.074);
    line(-2.45, side * 11.10, 0.071, 5.8);
    line(2.45, side * 11.10, 0.071, 5.8);
    arc(0, side * 8.2, 1.8, side > 0 ? 0 : Math.PI, side > 0 ? Math.PI : 2 * Math.PI);
    const cornerX = 6.60;
    const arcRadius = 6.75;
    const basketZ = 12.25;
    const halfArc = Math.asin(cornerX / arcRadius);
    const middle = side > 0 ? Math.PI / 2 : Math.PI * 1.5;
    arc(0, side * basketZ, arcRadius, middle - halfArc, middle + halfArc);
    const arcEnd = basketZ - Math.sqrt(arcRadius ** 2 - cornerX ** 2);
    const cornerLength = courtL / 2 - arcEnd;
    const cornerZ = side * (courtL / 2 + arcEnd) / 2;
    line(-cornerX, cornerZ, 0.069, cornerLength);
    line(cornerX, cornerZ, 0.069, cornerLength);

    box(safety, 0, 0.65, side * 15.95, 0.88, 1.30, 0.92, true);
    tube(metal, [0, 0.95, side * 15.94], [0, 3.67, side * 15.94], 0.12);
    tube(metal, [0, 3.67, side * 15.94], [0, 3.67, side * 12.75], 0.09);
    tube(metal, [0, 2.53, side * 15.94], [0, 3.67, side * 13.72], 0.055);
    box(white, 0, 3.58, side * 12.65, 1.82, 1.06, 0.081);
    box(metal, 0, 3.40, side * 12.604, 0.59, 0.37, 0.014);
    box(white, 0, 3.40, side * 12.594, 0.512, 0.287, 0.012);
    box(metal, 0, 3.40, side * 12.696, 0.59, 0.37, 0.014);
    box(white, 0, 3.40, side * 12.705, 0.512, 0.287, 0.012);
    const hoopZ = side * 12.31;
    const rim = mesh(shape(new THREE.TorusGeometry(0.226, 0.026, 9, 32)), orange, 0, 3.05, hoopZ);
    rim.rotation.x = Math.PI / 2;
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      const b = a + 0.36;
      tube(white, [Math.cos(a) * 0.22, 3.05, hoopZ + Math.sin(a) * 0.22], [Math.cos(b) * 0.14, 2.66, hoopZ + Math.sin(b) * 0.14], 0.009, 0.009, 5);
    }
    const rimNet = mesh(shape(new THREE.TorusGeometry(0.14, 0.009, 7, 20)), white, 0, 2.66, hoopZ);
    rimNet.rotation.x = Math.PI / 2;
  }

  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      const x = side * (10.48 + row * 0.73);
      const y = 0.20 + row * 0.35;
      for (const z of [-8.1, 8.1]) {
        box(metal, x, y / 2, z, 0.74, y, 13.8, true);
        box(row % 2 ? safety : accent, x, y + 0.12, z, 0.62, 0.23, 13.8, true);
        for (let i = 0; i < 18; i++) {
          const seatZ = z - 6.6 + i * 0.77;
          box(orange, x, y + 0.19, seatZ, 0.47, 0.075, 0.60);
          box(orange, x + side * 0.23, y + 0.38, seatZ, 0.056, 0.30, 0.60);
        }
      }
    }
    for (let z = -zEdge + 2; z <= zEdge - 2; z += 4.25) {
      box(metal, side * (xEdge - 0.52), height / 2, z, 0.41, height, 0.44, true);
    }
    sign(['看台　STANDS'], side * 10.98, 2.51, zEdge - 3.01, 2.88, 0.55, { bg: '#5a4338' });
  }
  for (let z = -zEdge + 2; z < zEdge; z += 5.4) {
    box(metal, 0, height - 0.39, z, xEdge * 2 - 0.8, 0.48, 0.38);
    box(metal, 0, height - 0.84, z, xEdge * 2 - 1.5, 0.16, 0.27);
    for (let x = -13; x < 13; x += 1.55) box(metal, x, height - 0.61, z, 0.09, 0.76, 0.11);
    for (const x of [-10, -4.2, 4.2, 10]) box(lamp, x, height - 1.04, z, 1.13, 0.10, 0.63);
  }
  sign(['方肇周体育馆', '篮球训练场　/　BASKETBALL COURT'], 0, 7.62, -zEdge + 0.23, 10.3, 1.72, { bg: '#64392c', kicker: 'NJU SPORTS', centered: true });
  const boardOn = sign(['练习计时　05:00', '主队　00　｜　客队　00'], 0, 5.72, -zEdge + 0.27, 5.63, 1.14, { bg: '#333538', fg: '#ffd393', centered: true });
  const boardOff = sign(['训练记分牌', '使用场边终端开启'], 0, 5.72, -zEdge + 0.25, 5.63, 1.14, { bg: '#3d3936', centered: true });
  boardOn.visible = false;
  box(metal, -4.3, 0.59, zEdge - 6.01, 0.64, 1.18, 0.62, true);
  sign(['记分牌控制'], -4.3, 1.48, zEdge - 5.65, 1.35, 0.45, { bg: '#4d453f' });
  hotspot('切换训练记分牌', -4.3, zEdge - 5.59, () => {
    boardOn.visible = !boardOn.visible;
    boardOff.visible = !boardOn.visible;
    return boardOn.visible ? '训练记分牌已开启' : '训练记分牌已关闭';
  });
}

function observatory(room) {
  const { zEdge, height, scene, materials, box, block, m, luminous, shape, mesh, tube, sign, hotspot, white, metal, accent } = room;
  const slate = m(0x4b596b);
  const lens = luminous(0x739ac6, 0.61);
  const silver = m(0xc4d0d4, 0.41);
  const ring = m(0xa1b5c4, 0.56);
  const baseZ = -2.49;
  mesh(shape(new THREE.CylinderGeometry(3.07, 3.20, 0.36, 48)), slate, 0, 0.18, baseZ);
  mesh(shape(new THREE.CylinderGeometry(2.94, 2.94, 0.11, 48)), ring, 0, 0.365, baseZ);
  block(0, baseZ, 4.23, 5.32);
  block(0, baseZ, 5.63, 3.86);
  for (let i = 0; i < 11; i++) {
    const a = Math.PI * 0.16 + i * 0.268;
    const x = Math.cos(a) * 3.02;
    const z = baseZ - Math.sin(a) * 3.02;
    tube(metal, [x, 0.34, z], [x, 1.36, z], 0.043, 0.05, 8);
  }
  const handRail = mesh(shape(new THREE.TorusGeometry(3.02, 0.052, 8, 41, Math.PI * 0.91)), metal, 0, 1.36, baseZ);
  handRail.rotation.set(-Math.PI / 2, 0, Math.PI * 0.045);
  mesh(shape(new THREE.CylinderGeometry(0.69, 0.93, 0.4, 32)), metal, 0, 0.63, baseZ);
  tube(accent, [0, 0.82, baseZ], [0, 1.96, baseZ], 0.41, 0.47);
  mesh(shape(new THREE.SphereGeometry(0.46, 20, 12)), metal, 0, 2.06, baseZ);

  const scope = new THREE.Group();
  scope.position.set(0, 2.44, baseZ);
  scene.add(scope);
  const attach = (geometry, mat, y) => {
    const item = new THREE.Mesh(shape(geometry), mat);
    item.position.y = y;
    scope.add(item);
  };
  attach(new THREE.CylinderGeometry(0.63, 0.58, 2.83, 36), white, 0.10);
  attach(new THREE.CylinderGeometry(0.68, 0.68, 0.24, 36), metal, 1.52);
  attach(new THREE.CylinderGeometry(0.56, 0.56, 0.035, 36), lens, 1.654);
  attach(new THREE.CylinderGeometry(0.62, 0.62, 0.17, 36), accent, -0.94);
  attach(new THREE.CylinderGeometry(0.41, 0.58, 0.31, 32), silver, -1.40);
  attach(new THREE.CylinderGeometry(0.24, 0.33, 0.32, 24), metal, -1.70);
  scope.rotation.set(-0.82, 0, -0.43);

  const ceilingZ = -2.20;
  const domeRadius = 5.48;
  const dome = mesh(shape(new THREE.SphereGeometry(domeRadius, 44, 18, 0, Math.PI * 2, 0, Math.PI * 0.42)), m(0x4c6380), 0, 1.53, ceilingZ);
  dome.material.side = THREE.BackSide;
  for (const y of [3.68, 4.7, 5.63]) {
    const r = Math.sqrt(domeRadius ** 2 - (y - 1.53) ** 2) - 0.056;
    const band = mesh(shape(new THREE.TorusGeometry(r, 0.045, 8, 56)), metal, 0, y, ceilingZ);
    band.rotation.x = Math.PI / 2;
  }
  const stars = new Float32Array(82 * 3);
  for (let i = 0; i < 82; i++) {
    const phi = i * 2.399963;
    const theta = 0.22 + (i * 37 % 83) / 83 * 0.94;
    stars[i * 3] = Math.sin(theta) * Math.cos(phi) * 5.35;
    stars[i * 3 + 1] = 1.53 + Math.cos(theta) * 5.35;
    stars[i * 3 + 2] = ceilingZ + Math.sin(theta) * Math.sin(phi) * 5.35;
  }
  const starGeo = shape(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(stars, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffe8c1, size: 0.064, sizeAttenuation: true });
  materials.push(starMat);
  const constellation = new THREE.Points(starGeo, starMat);
  constellation.visible = false;
  scene.add(constellation);

  for (const x of [-1.52, 1.52]) box(metal, x, (height + 4.52) / 2, 3.46, 0.041, height - 3.93, 0.041);
  box(slate, 0, 3.86, 3.46, 3.44, 1.02, 0.125);
  box(ring, 0, 3.86, 3.528, 3.30, 0.916, 0.024);
  sign(['左涤江天文台', '观测大厅　/　OBSERVATION HALL'], 0, 3.86, 3.544, 3.25, 0.875, { bg: '#35465c', kicker: '南京大学 · 仙林', centered: true });
  for (const side of [-1, 1]) {
    box(accent, side * 4.18, 0.55, -6.89, 1.77, 1.10, 0.91, true);
    sign([side < 0 ? '光学望远镜' : '校园天文观测', side < 0 ? '物镜 · 镜筒 · 赤道仪' : '星图演示 · 观测仪器'], side * 4.18, 1.49, -6.39, 2.45, 1.14, { bg: '#435571', kicker: '天文科普' });
    tube(silver, [side * 4.18, 1.12, -6.90], [side * 4.45, 1.51, -7.08], 0.086);
    box(metal, side * 4.51, (height + 3.77) / 2, 2.96, 0.04, height - 3.77, 0.045);
    sign([side < 0 ? '控制台　←' : '望远镜　↑'], side * 4.51, 3.54, 2.96, 1.55, 0.46, { bg: '#35465c' });
  }
  const consoleX = -3.66;
  const consoleZ = 1.51;
  box(slate, consoleX, 0.52, consoleZ, 1.42, 1.04, 0.68, true);
  sign(['星图演示'], consoleX, 1.48, consoleZ + 0.35, 1.43, 0.52, { bg: '#425677' });
  hotspot('切换穹顶星图', consoleX, consoleZ + 0.47, () => {
    constellation.visible = !constellation.visible;
    dome.material.color.set(constellation.visible ? 0x293b59 : 0x4c6380);
    return constellation.visible ? '穹顶星图已开启' : '穹顶星图已关闭';
  });
  box(accent, 3.64, 0.49, 1.35, 1.42, 0.98, 0.67, true);
  sign(['望远镜演示'], 3.64, 1.42, 1.71, 1.42, 0.52, { bg: '#425677' });
  let tracking = false;
  hotspot('调整望远镜演示方位', 3.64, 1.82, () => {
    tracking = !tracking;
    return tracking ? '望远镜已切换至追踪演示' : '望远镜已恢复待机示意';
  });
  return (time, dt) => {
    const x = tracking ? -0.74 + Math.sin(time * 0.62) * 0.16 : -0.82;
    const z = tracking ? 0.12 + Math.cos(time * 0.54) * 0.20 : -0.43;
    scope.rotation.x = THREE.MathUtils.damp(scope.rotation.x, x, 3.2, dt);
    scope.rotation.z = THREE.MathUtils.damp(scope.rotation.z, z, 3.2, dt);
  };
}

function pickHotspot(room, state) {
  const xForward = Math.sin(state.yaw);
  const zForward = -Math.cos(state.yaw);
  let best = null;
  let bestScore = Infinity;
  for (const point of room.hotspots) {
    const dx = point.x - state.x;
    const dz = point.z - state.z;
    const distance = Math.hypot(dx, dz);
    if (distance > point.range) continue;
    const alignment = (dx * xForward + dz * zForward) / Math.max(distance, 0.001);
    if (distance > 0.64 && alignment < 0.42) continue;
    const obstructed = room.colliders.some(obstacle => {
      for (let fraction = 0.2; fraction < 0.99; fraction += 0.15) {
        const x = state.x + dx * fraction;
        const z = state.z + dz * fraction;
        if (x > obstacle.left && x < obstacle.right && z > obstacle.near && z < obstacle.far) return true;
      }
      return false;
    });
    if (obstructed) continue;
    const score = distance - alignment * 0.48;
    if (score < bestScore) {
      best = point;
      bestScore = score;
    }
  }
  return best;
}

function blocked(bounds, colliders, x, z) {
  if (x - RADIUS < bounds.left || x + RADIUS > bounds.right || z - RADIUS < bounds.near || z + RADIUS > bounds.far) return true;
  return colliders.some(({ left, right, near, far }) => {
    const dx = x - THREE.MathUtils.clamp(x, left, right);
    const dz = z - THREE.MathUtils.clamp(z, near, far);
    return dx * dx + dz * dz < RADIUS * RADIUS;
  });
}

function disposeRoom(room) {
  if (!room) return;
  room.scene.traverse(object => {
    if (object.isInstancedMesh) object.dispose();
  });
  room.shapes.forEach(geometry => geometry.dispose());
  room.materials.forEach(material => material.dispose());
  room.textures.forEach(texture => texture.dispose());
  room.scene.clear();
}

export function createInteriors() {
  let active = null;
  const exit = () => {
    disposeRoom(active);
    active = null;
  };
  const has = id => Object.hasOwn(ROOMS, id);
  return {
    has,
    enter(id) {
      if (!has(id)) return null;
      exit();
      active = makeRoom(id, ROOMS[id]);
      return { scene: active.scene, spawn: { ...active.spawn }, name: active.spec.name };
    },
    exit,
    step(state, input, dt) {
      if (!active || !Number.isFinite(dt) || dt <= 0) return;
      const forward = Number(input.forward) || 0;
      const right = Number(input.right) || 0;
      const scale = Math.max(1, Math.hypot(forward, right));
      const speed = (state.speed ?? active.spawn.speed) * (input.sprint ? 1.65 : 1);
      const distance = speed * Math.min(dt, 0.1) / scale;
      const dx = (Math.sin(state.yaw) * forward + Math.cos(state.yaw) * right) * distance;
      const dz = (-Math.cos(state.yaw) * forward + Math.sin(state.yaw) * right) * distance;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (RADIUS * 0.52)));
      for (let i = 0; i < steps; i++) {
        const x = state.x + dx / steps;
        const z = state.z + dz / steps;
        if (!blocked(active.bounds, active.colliders, x, state.z)) state.x = x;
        if (!blocked(active.bounds, active.colliders, state.x, z)) state.z = z;
      }
      state.y = EYE;
    },
    update(dt, { hour, night } = {}) {
      if (!active) return;
      const elapsed = THREE.MathUtils.clamp(Number(dt) || 0, 0, 0.1);
      active.clock += elapsed;
      const daylight = night ? 0 : Number.isFinite(hour) ? THREE.MathUtils.clamp(Math.sin((hour - 5.4) / 13.9 * Math.PI), 0, 1) : 1;
      active.sky.set(0x152842).lerp(DAY_SKY, daylight);
      active.scene.fog.color.copy(active.sky);
      active.windowLight.intensity = 0.12 + daylight * 1.33;
      active.hemi.intensity = active.id === 'duxia' ? 0.87 + daylight * 0.32 : 1.13 + daylight * 0.47;
      active.lamp.emissiveIntensity = 0.65 - daylight * 0.16;
      for (const point of active.hotspots) {
        point.bead.rotation.y = active.clock * 0.95;
        point.bead.position.y = point.y + Math.sin(active.clock * 2.65) * 0.045;
      }
      active.animate?.(active.clock, elapsed);
    },
    prompt(state) {
      return active ? pickHotspot(active, state)?.label ?? '' : '';
    },
    interact(state) {
      return active ? pickHotspot(active, state)?.run() ?? '' : '';
    },
    getStats() {
      return {
        activeId: active?.id ?? null,
        name: active?.spec.name ?? null,
        bounds: active ? { ...active.bounds } : null,
        collisionCount: active?.colliders.length ?? 0,
        hotspots: active?.hotspots.map(({ label, x, z, range }) => ({ label, x, z, range })) ?? [],
        availableIds: Object.keys(ROOMS),
      };
    },
    dispose: exit,
  };
}
