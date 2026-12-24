import * as THREE from 'three';
import { mergeSafe } from './utils.js';

const CAR = { x: 1.04, z: 2.28, wheelX: 0.81, wheelZ: 1.36 };
const BIKE = { x: 0.34, z: 0.89, wheelX: 0, wheelZ: 0.53 };
const CLEARING = { x: -235.8, z: 626.7, r: 11 };
const UP = new THREE.Vector3(0, 1, 0);

function footprint(x, z, yaw, size) {
  return { x, z, ux: Math.cos(yaw), uz: -Math.sin(yaw), vx: Math.sin(yaw), vz: Math.cos(yaw), halfX: size.x, halfZ: size.z };
}

export function overlapsParking(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const axes = [[a.ux, a.uz], [a.vx, a.vz], [b.ux, b.uz], [b.vx, b.vz]];
  return axes.every(([x, z]) => {
    const extent = p => Math.abs(x * p.ux + z * p.uz) * p.halfX + Math.abs(x * p.vx + z * p.vz) * p.halfZ;
    return Math.abs(x * dx + z * dz) < extent(a) + extent(b) + 0.08;
  });
}

function meetsClearing(p) {
  const dx = CLEARING.x - p.x;
  const dz = CLEARING.z - p.z;
  const u = Math.abs(dx * p.ux + dz * p.uz);
  const v = Math.abs(dx * p.vx + dz * p.vz);
  return Math.hypot(Math.max(0, u - p.halfX), Math.max(0, v - p.halfZ)) < CLEARING.r;
}

function terrainPose(p, size, heightAt) {
  const sample = (u, v) => heightAt(p.x + p.ux * u + p.vx * v, p.z + p.uz * u + p.vz * v);
  const lf = sample(-size.wheelX, size.wheelZ);
  const rf = sample(size.wheelX, size.wheelZ);
  const lb = sample(-size.wheelX, -size.wheelZ);
  const rb = sample(size.wheelX, -size.wheelZ);
  const y = (lf + rf + lb + rb) / 4;
  const pitch = (lf + rf - lb - rb) / (4 * size.wheelZ);
  const roll = size.wheelX ? (rf + rb - lf - lb) / (4 * size.wheelX) : 0;
  const warp = Math.abs(lf + rb - rf - lb) / 4;
  if (!Number.isFinite(y) || Math.abs(pitch) > 0.24 || Math.abs(roll) > 0.21 || warp > 0.075) return null;
  const right = new THREE.Vector3(p.ux, roll, p.uz).normalize();
  const forward = new THREE.Vector3(p.vx, pitch, p.vz).normalize();
  const up = new THREE.Vector3().crossVectors(forward, right).normalize();
  forward.crossVectors(right, up);
  const rotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward));
  return { y: y - 0.008, rotation };
}

export function createParking(isBlocked) {
  const cars = [];
  const bikes = [];
  const placed = [];
  function place(list, size, x, z, yaw, ground, detailed) {
    const p = footprint(x, z, yaw, size);
    if (meetsClearing(p) || placed.some(other => overlapsParking(p, other))) return;
    for (const u of [-size.x, 0, size.x]) {
      for (const v of [-size.z, 0, size.z]) {
        if (isBlocked(x + p.ux * u + p.vx * v, z + p.uz * u + p.vz * v)) return;
      }
    }
    const pose = terrainPose(p, size, ground);
    if (!pose) return;
    const model = { ...p, ...pose, detailed };
    placed.push(model);
    list.push(model);
  }
  return {
    cars,
    bikes,
    addCar: (x, z, yaw, ground, detailed = true) => place(cars, CAR, x, z, yaw, ground, detailed),
    addBike: (x, z, yaw, ground, detailed = true) => place(bikes, BIKE, x, z, yaw, ground, detailed),
  };
}

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function roundBar(a, b, radius, sides = 5) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const direction = end.clone().sub(start);
  const rotation = new THREE.Quaternion().setFromUnitVectors(UP, direction.clone().normalize());
  const center = start.add(end).multiplyScalar(0.5);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), sides, 1, true);
  return geometry.applyQuaternion(rotation).translate(...center.toArray());
}

function loft(rows, flip = false) {
  const points = rows.flat(2);
  const columns = rows[0].length;
  const indices = [];
  for (let z = 1; z < rows.length; z++) {
    for (let i = 0; i < columns - 1; i++) {
      const a = (z - 1) * columns + i;
      const b = a + columns;
      if (flip) indices.push(a, b + 1, b, a, a + 1, b + 1);
      else indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function panel(a, b, c, d, flip = false) {
  return loft([[a, d], [b, c]], flip);
}

function tinted(geo, hex) {
  const color = new THREE.Color(hex);
  const colors = new Float32Array(geo.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function wheelCylinder(radiusA, radiusB, width, segments, x, y, z) {
  return new THREE.CylinderGeometry(radiusA, radiusB, width, segments).rotateZ(Math.PI / 2).translate(x, y, z);
}

function wheelBand(x, y, z, side, profile, segments) {
  const rows = profile.map(([axle, radius]) => {
    return Array.from({ length: segments + 1 }, (_, i) => {
      const angle = i * Math.PI * 2 / segments;
      return [x + axle * side, y + radius * Math.cos(angle), z + radius * Math.sin(angle)];
    });
  });
  return loft(rows, side > 0);
}

function sedanWheel(side, z, detailed) {
  const x = side * CAR.wheelX;
  const y = 0.327;
  if (!detailed) {
    const tread = wheelBand(x, y, z, side, [[-0.10, 0.295], [-0.061, 0.327], [0.073, 0.327], [0.104, 0.225]], 10);
    const hub = new THREE.CircleGeometry(0.225, 10).rotateY(side * Math.PI / 2).translate(x + side * 0.106, y, z);
    return [tinted(tread, '#27292c'), tinted(hub, '#818b94')];
  }
  const tire = wheelBand(x, y, z, side, [[-0.10, 0.24], [-0.076, 0.326], [0.072, 0.327], [0.104, 0.308], [0.104, 0.234]], 14);
  const face = new THREE.CircleGeometry(0.237, 14).rotateY(side * Math.PI / 2).translate(x + side * 0.106, y, z);
  const wheel = [tinted(tire, '#27292c'), tinted(face, '#414952')];
  wheel.push(tinted(wheelBand(x, y, z, side, [[0.115, 0.237], [0.11, 0.215]], 14), '#a4aaad'));
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const spoke = new THREE.PlaneGeometry(0.036, 0.172).translate(0, 0.119, 0).rotateY(side * Math.PI / 2).rotateX(angle);
    spoke.translate(x + side * 0.119, y, z);
    wheel.push(tinted(spoke, '#b7bdc1'));
  }
  wheel.push(tinted(wheelCylinder(0.062, 0.062, 0.022, 8, x + side * 0.128, y, z), '#838992'));
  return wheel;
}

function buildSedan(detailed) {
  const paint = [];
  const dark = [];
  const windowParts = [];
  // Z stations, half-width and crown height, from the rear bumper to the grille.
  const sections = [
    [-2.23, 0.69, 0.68], [-2.16, 0.83, 0.83], [-1.88, 0.89, 0.91],
    [-1.47, 0.93, 0.93], [-0.80, 0.94, 0.93], [0.42, 0.94, 0.89],
    [1.35, 0.92, 0.86], [1.86, 0.88, 0.81], [2.13, 0.82, 0.75], [2.23, 0.68, 0.59],
  ];
  const stations = new Set(sections.map(([z]) => z));
  const archSegments = detailed ? 6 : 4;
  for (const center of [-CAR.wheelZ, CAR.wheelZ]) {
    for (let i = 0; i <= archSegments; i++) stations.add(center - Math.cos(i * Math.PI / archSegments) * 0.384);
  }
  const body = [...stations].sort((a, b) => a - b).map(z => {
    const last = Math.max(1, sections.findIndex(station => station[0] >= z));
    const [az, aw, ay] = sections[last - 1];
    const [bz, bw, by] = sections[last];
    const t = (z - az) / (bz - az);
    const w = THREE.MathUtils.lerp(aw, bw, t);
    const crown = THREE.MathUtils.lerp(ay, by, t);
    const archX = Math.abs(Math.abs(z) - CAR.wheelZ);
    const arch = archX <= 0.384 ? 0.326 + Math.sqrt(Math.max(0, 0.384 ** 2 - archX ** 2)) : 0.294;
    return { z, w, crown, sill: Math.max(0.294, arch) };
  });
  const contour = ([z, w, crown]) => [
    [-w, crown - 0.108, z], [-w * 0.83, crown - 0.018, z],
    [-w * 0.50, crown + 0.017, z], [w * 0.50, crown + 0.017, z],
    [w * 0.83, crown - 0.018, z], [w, crown - 0.108, z],
  ];
  paint.push(loft(sections.map(contour)));
  for (const side of [-1, 1]) {
    paint.push(loft(body.map(({ z, w, crown, sill }) => [
      [side * w, crown - 0.108, z], [side * (w + 0.019), crown - 0.173, z],
      [side * (w - 0.022), Math.max(sill + 0.014, crown - 0.34), z],
      [side * (w - 0.085), sill, z],
    ]), side < 0));
    if (detailed) {
      dark.push(tinted(loft(body.map(({ z, w, sill }) => [
        [side * (w - 0.085), sill, z], [side * (w - 0.16), sill - 0.019, z],
      ]), side < 0), '#37363a'));
    }
  }
  for (const section of [sections[0], sections.at(-1)]) {
    const [z] = section;
    const top = contour(section);
    const bottom = top.map(([x, , z]) => [x * 0.92, 0.314, z]);
    paint.push(loft([bottom, top], z > 0));
  }
  dark.push(tinted(box(1.52, 0.10, 3.85, 0, 0.29, 0), '#22252a'));
  dark.push(tinted(box(1.49, 0.11, 0.033, 0, 0.368, 2.219), '#28282b'));
  dark.push(tinted(box(0.84, 0.148, 0.026, 0, 0.486, 2.239), '#192227'));
  dark.push(tinted(box(0.70, 0.014, 0.012, 0, 0.531, 2.256), '#a1a6a7'));
  dark.push(tinted(box(1.32, 0.10, 0.042, 0, 0.355, -2.224), '#303237'));

  const cabin = [
    { bz: -1.30, tz: -0.71, by: 0.93, ty: 1.42, bw: 0.775, tw: 0.626 },
    { bz: -0.87, tz: -0.57, by: 0.935, ty: 1.472, bw: 0.805, tw: 0.668 },
    { bz: -0.115, tz: -0.115, by: 0.93, ty: 1.491, bw: 0.813, tw: 0.678 },
    { bz: 0.63, tz: 0.355, by: 0.899, ty: 1.466, bw: 0.792, tw: 0.650 },
    { bz: 1.065, tz: 0.51, by: 0.875, ty: 1.405, bw: 0.748, tw: 0.596 },
  ];
  paint.push(loft(cabin.map(p => [
    [-p.tw, p.ty, p.tz], [-p.tw * 0.64, p.ty + 0.022, p.tz], [p.tw * 0.64, p.ty + 0.022, p.tz], [p.tw, p.ty, p.tz],
  ])));
  for (const p of [cabin[0], cabin.at(-1)]) {
    const rear = p.bz < 0;
    windowParts.push(tinted(panel(
      [-p.bw, p.by, p.bz], [-p.tw, p.ty, p.tz], [p.tw, p.ty, p.tz], [p.bw, p.by, p.bz], !rear,
    ), rear ? '#283641' : '#334657'));
  }
  for (const side of [-1, 1]) {
    function sidePoints(p) {
      return [[p.bw * side, p.by, p.bz], [p.tw * side, p.ty, p.tz]];
    }
    windowParts.push(tinted(loft(cabin.map(sidePoints), side > 0), '#30424d'));
    for (const [i, p] of cabin.entries()) {
      const [bottom, top] = sidePoints(p);
      bottom[0] += side * 0.003;
      top[0] += side * 0.003;
      const pillar = roundBar(bottom, top, i === 2 ? 0.032 : 0.021, 5);
      if (i === 2) dark.push(tinted(pillar, '#21272a'));
      else if (i === 0 || i === 4) paint.push(pillar);
    }
    const sill = cabin.map(p => [[side * (p.bw + 0.004), p.by - 0.019, p.bz], [side * (p.bw + 0.004), p.by + 0.010, p.bz]]);
    dark.push(tinted(loft(sill, side > 0), '#adadac'));
    const lamp = (front, color) => {
      const sign = front ? 1 : -1;
      const z = sign * 2.238;
      const points = [
        [side * 0.441, front ? 0.497 : 0.535, z],
        [side * 0.402, front ? 0.550 : 0.592, z],
        [side * 0.648, front ? 0.521 : 0.576, z],
        [side * 0.620, front ? 0.475 : 0.518, z],
      ];
      dark.push(tinted(panel(...points, side * sign > 0), color));
    };
    lamp(true, '#d2dde3');
    lamp(false, '#ae282b');
    paint.push(box(0.17, 0.086, 0.22, side * 0.93, 0.99, 0.64));
    dark.push(tinted(box(0.034, 0.056, 0.17, side * 1.027, 0.991, 0.626), '#6d7981'));
    if (detailed) {
      for (const z of [-0.54, 0.375]) dark.push(tinted(box(0.023, 0.026, 0.14, side * 0.946, 0.763, z), '#9ca2a5'));
    }
    for (const z of [-CAR.wheelZ, CAR.wheelZ]) dark.push(...sedanWheel(side, z, detailed));
  }
  for (const sign of [-1, 1]) {
    dark.push(tinted(box(0.42, 0.13, 0.028, 0, 0.527, sign * 2.249), '#365270'));
    for (const x of detailed ? [-0.143, -0.08, -0.034, 0.02, 0.07, 0.116, 0.151] : []) {
      dark.push(tinted(box(0.009, 0.064, 0.007, x, 0.526, sign * 2.266), '#d8dbe0'));
    }
  }
  return [mergeSafe(paint), mergeSafe(windowParts, true), mergeSafe(dark, true)];
}

function bikeWheel(z, detailed) {
  const y = 0.333;
  const profile = detailed ? [[-0.019, 0.288], [-0.026, 0.316], [0, 0.333], [0.026, 0.316], [0.019, 0.288]] : [[-0.018, 0.27], [0, 0.333], [0.018, 0.27]];
  const tire = wheelBand(0, y, z, 1, profile, detailed ? 14 : 10);
  const spokes = [tinted(tire, '#292b2e')];
  for (const side of [-1, 1]) {
    if (detailed) {
      const rim = wheelBand(0, y, z, side, [[0.019, 0.288], [0.019, 0.264]], 14);
      spokes.push(tinted(rim, '#8c9b9f'));
    }
    const count = detailed ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count + side * 0.057;
      const spoke = new THREE.PlaneGeometry(0.007, 0.264).translate(0, 0.132, 0).rotateY(side * Math.PI / 2).rotateX(angle);
      spoke.translate(side * 0.012, y, z);
      spokes.push(tinted(spoke, '#a3abaf'));
    }
  }
  spokes.push(tinted(wheelCylinder(0.030, 0.030, 0.109, 6, 0, y, z), '#717b82'));
  return spokes;
}

function buildBike(detailed) {
  const rear = [0, 0.333, -BIKE.wheelZ];
  const front = [0, 0.333, BIKE.wheelZ];
  const crank = [0, 0.323, -0.07];
  const seat = [0, 0.79, -0.295];
  const stem = [0, 0.775, 0.339];
  const fork = [0, 0.636, 0.386];
  const bars = [
    [seat, stem, 0.022], [seat, crank, 0.028], [crank, fork, 0.029],
    [stem, fork, 0.024], [rear, seat, 0.017], [rear, crank, 0.017],
  ].map(([a, b, r]) => roundBar(a, b, r));
  for (const side of [-1, 1]) bars.push(roundBar([side * 0.045, front[1], front[2]], [side * 0.033, fork[1], fork[2]], 0.014));
  const trim = [...bikeWheel(-BIKE.wheelZ, detailed), ...bikeWheel(BIKE.wheelZ, detailed)];
  trim.push(tinted(roundBar(seat, [0, 0.945, -0.34], 0.017), '#929ba0'));
  trim.push(tinted(box(0.17, 0.049, 0.15, 0, 0.951, -0.367), '#2c2e32'));
  trim.push(tinted(box(0.075, 0.035, 0.119, 0, 0.948, -0.264), '#313236'));
  const gripY = 0.964;
  const gripZ = 0.29;
  trim.push(tinted(roundBar(stem, [0, gripY - 0.021, 0.322], 0.017), '#77898f'));
  for (const side of [-1, 1]) {
    trim.push(tinted(roundBar([0, gripY - 0.021, 0.322], [side * 0.19, gripY, gripZ], 0.014), '#9fa8ab'));
    trim.push(tinted(roundBar([side * 0.18, gripY, gripZ], [side * 0.278, gripY, gripZ - 0.029], 0.02), '#24272c'));
    if (detailed) {
      trim.push(tinted(roundBar([side * 0.066, crank[1], crank[2]], [side * 0.092, crank[1] + side * 0.10, crank[2] - side * 0.04], 0.012), '#757e84'));
      trim.push(tinted(box(0.12, 0.028, 0.045, side * 0.131, crank[1] + side * 0.10, crank[2] - side * 0.04), '#353538'));
    }
  }
  trim.push(tinted(wheelCylinder(0.088, 0.088, 0.018, 8, 0.045, crank[1], crank[2]), '#565d62'));
  trim.push(tinted(roundBar([0.063, 0.296, -0.15], [0.143, 0.01, -0.25], 0.012, 4), '#424447'));
  trim.push(tinted(box(0.064, 0.029, 0.028, 0, 0.922, -0.448), '#ab3339'));
  return [mergeSafe(bars), mergeSafe(trim, true)];
}

function modelBatches(group, names, geometries, materials, placements, palette, random, detailed) {
  const source = new THREE.Object3D();
  const batches = geometries.map((geometry, i) => {
    const mesh = new THREE.InstancedMesh(geometry, materials[i], placements.length);
    mesh.name = names[i] + (detailed ? '' : ' · 简化');
    mesh.castShadow = i === 0 || (detailed && i === names.length - 1);
    mesh.userData.detailRange = names.length === 3 ? 480 : 215;
    mesh.receiveShadow = true;
    return mesh;
  });
  for (const [index, p] of placements.entries()) {
    source.position.set(p.x, p.y, p.z);
    source.quaternion.copy(p.rotation);
    source.updateMatrix();
    for (const batch of batches) batch.setMatrixAt(index, source.matrix);
    batches[0].setColorAt(index, palette[(random() * palette.length) | 0]);
  }
  for (const batch of batches) {
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    group.add(batch);
  }
}

export function addParkedVehicles(group, parking, random) {
  const paint = new THREE.MeshPhysicalMaterial({ roughness: 0.31, metalness: 0.26, clearcoat: 0.46, clearcoatRoughness: 0.22 });
  const glass = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.21, metalness: 0.36, clearcoat: 0.66 });
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.21 });
  const cars = ['#dbdad4', '#f2f0e6', '#98a1a7', '#444952', '#22282b', '#2f4862', '#7b3536', '#9f9282'].map(c => new THREE.Color(c));
  const bikes = ['#41464a', '#963d3a', '#347086', '#689592', '#a3aaa6', '#272c33', '#ac895a'].map(c => new THREE.Color(c));
  for (const detailed of [true, false]) {
    const sedans = parking.cars.filter(p => p.detailed === detailed);
    if (sedans.length) {
      modelBatches(group, ['停放轿车 · 车身', '停放轿车 · 分窗', '停放轿车 · 车轮与灯'], buildSedan(detailed), [paint, glass, trim], sedans, cars, random, detailed);
    }
    const cycles = parking.bikes.filter(p => p.detailed === detailed);
    if (cycles.length) {
      modelBatches(group, ['停放单车 · 车架', '停放单车 · 车轮与传动'], buildBike(detailed), [paint, trim], cycles, bikes, random, detailed);
    }
  }
}
