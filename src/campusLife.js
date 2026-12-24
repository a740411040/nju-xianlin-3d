import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { computeOBB } from './campusBuilder.js';
import { mulberry32 } from './utils.js';
import { createSoundscape } from './soundscape.js';
import { makeStudentGeometries } from './studentGeometry.js';

const TAU = Math.PI * 2;
const SIDES = [-1, 1];
const CAMERA_RANGE = { low: 145, medium: 235, high: 365 };
const CAMPUS_ZONES = [
  ['duxia', 179, 452, 17],
  ['eryuan', 192, 551, 14],
  ['jingwen', -40, 462, 18],
  ['canteen456', -260, 707, 20],
  ['fang', -171, 531, 9],
  ['adminNorth', 390, 558, 9],
  ['southgate', 255, 825, 11],
  ['learning', -416, -339, 10],
];
const SHUTTLE_LOOP = [
  [448869992, [207.94, 505.59], [-177.21, 435.12]],
  [608727830, [-177.21, 435.12], [-195.12, 442.84]],
  [448869985, [-195.12, 442.84], [-321.31, 495.85]],
  [448869962, [-321.31, 495.85], [-420.31, 537.59]],
  [448869982, [-420.31, 537.59], [-250.13, 897.1]],
  [164253941, [-250.13, 897.1], [259.3, 817.69]],
  [99661844, [259.3, 817.69], [207.94, 505.59]],
];
const SHUTTLE_STOPS = [
  ['图书馆', [207.94, 505.59], 16],
  ['大学生活动中心', [-46.32, 525.37], 8],
  ['学生食堂', [-365.92, 668.72], 24],
  ['南大门', [259.3, 817.69], -25],
];

const palette = colors => colors.map(color => new THREE.Color(color));
const SKIN = palette([0xe8b899, 0xc79070, 0xf2c5a7, 0x9b694c, 0xdba17e]);
const TOP = palette([0x354c65, 0xc66d52, 0x2d6a64, 0xc6a463, 0x694965, 0xb5bfc4, 0x7b8e65, 0xb65265]);
const PANTS = palette([0x27323d, 0x586674, 0x38343e, 0x6e6254]);
const HAIR = palette([0x222024, 0x3b2a23, 0x171c20]);
const PACKS = palette([0x3f4658, 0x536053, 0x9e6749, 0x433745, 0x7d7466]);
const SHOES = palette([0xd8d5cb, 0xd3bbaa, 0x272b31, 0xaabfc1]);
const FRAMES = palette([0x94b7ab, 0x884762, 0xd7a65a, 0x456681, 0xa06a52]);
const UMBRELLAS = palette([0x525c89, 0x6f7f93, 0xa77351, 0x384b64, 0x9b5d68]);
const TIRES = new THREE.Color(0x253036);
const METAL = new THREE.Color(0xbcc9ca);
const GULL = new THREE.Color(0xdfe2dd);
const GULL_TIP = new THREE.Color(0x5d6871);
const WHITE = new THREE.Color(0xffffff);

const clamp = THREE.MathUtils.clamp;
const mod = THREE.MathUtils.euclideanModulo;
const equalPoint = (a, b) => Math.abs(a[0] - b[0]) < 0.025 && Math.abs(a[1] - b[1]) < 0.025;
const distanceTo = (position, x, z) => Math.hypot(position.x - x, position.z - z);
const targetBlend = (current, target, dt, response) => current + (target - current) * (1 - Math.exp(-response * dt));
const angleBlend = (current, target, dt) => current + (mod(target - current + Math.PI, TAU) - Math.PI) * (1 - Math.exp(-8 * dt));

function compilePath(points, closed = false) {
  const vertices = points.filter((point, i) => i === 0 || !equalPoint(point, points[i - 1]));
  if (closed && vertices.length && !equalPoint(vertices[0], vertices.at(-1))) vertices.push(vertices[0]);
  if (vertices.length < 2) return null;
  const offsets = new Float64Array(vertices.length);
  for (let i = 1; i < offsets.length; i++) {
    offsets[i] = offsets[i - 1] + Math.hypot(vertices[i][0] - vertices[i - 1][0], vertices[i][1] - vertices[i - 1][1]);
  }
  return { vertices, offsets, length: offsets.at(-1), closed };
}

function samplePath(path, distance, out) {
  const target = path.closed ? mod(distance, path.length) : clamp(distance, 0, path.length);
  const { offsets, vertices } = path;
  let first = 0;
  let last = vertices.length - 1;
  while (last - first > 1) {
    const middle = (first + last) >> 1;
    if (target < offsets[middle]) last = middle;
    else first = middle;
  }
  const ratio = (target - offsets[first]) / (offsets[last] - offsets[first]);
  const a = vertices[first];
  const b = vertices[last];
  out.x = a[0] + (b[0] - a[0]) * ratio;
  out.z = a[1] + (b[1] - a[1]) * ratio;
  out.dx = b[0] - a[0];
  out.dz = b[1] - a[1];
  return out;
}

function walkableRoutes(data, mobility, from, mode) {
  const [x, z] = from;
  const targets = [];
  const usedSectors = new Set();
  const bike = mode === 'bike';
  for (const road of data.roads) {
    if (road.width < (bike ? 3.5 : 2) || ['motorway', 'trunk', 'primary', 'secondary', 'steps'].includes(road.type)) continue;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      const d = Math.hypot(bx - ax, bz - az);
      const subdivisions = Math.max(1, Math.ceil(d / 24));
      for (let j = 0; j < subdivisions; j++) {
        const t = (j + 0.5) / subdivisions;
        const px = ax + (bx - ax) * t;
        const pz = az + (bz - az) * t;
        const range = Math.hypot(px - x, pz - z);
        if (range < (bike ? 60 : 22) || range > (bike ? 200 : 104)) continue;
        if (mobility.blocked(px, pz, mode)) continue;
        targets.push({ px, pz, score: Math.abs(range - (bike ? 112 : 65)), sector: Math.floor((Math.atan2(pz - z, px - x) + Math.PI) / (TAU / 8)) });
      }
    }
  }
  targets.sort((a, b) => a.score - b.score);
  const paths = [];
  const probe = {};
  let attempts = 0;
  for (const target of targets) {
    if (usedSectors.has(target.sector)) continue;
    const waypoints = mobility.route(from, [target.px, target.pz], mode);
    const path = Array.isArray(waypoints) && waypoints.length > 1 ? compilePath(waypoints) : null;
    attempts++;
    if (path && path.length >= 16 && path.length <= (bike ? 255 : 170)) {
      let safe = true;
      for (let distance = 0; distance < path.length; distance += 1.8) {
        samplePath(path, distance, probe);
        if (!mobility.blocked(probe.x, probe.z, mode)) continue;
        safe = false;
        break;
      }
      if (safe) {
        paths.push(path);
        usedSectors.add(target.sector);
      }
    }
    if (paths.length >= (bike ? 2 : 3) || attempts >= 12) break;
  }
  return paths;
}

function buildTrack(stadium, lane) {
  const obb = computeOBB(stadium.outer);
  const width = Math.min(obb.wid * 0.9, 132);
  const straight = Math.max(10, Math.min(obb.len * 0.92, 200) - width);
  const radius = width / 2 - 2.3 - lane * 1.55;
  const arc = Math.PI * radius;
  const length = straight * 2 + arc * 2;
  const vertices = [];
  for (let i = 0; i < 144; i++) {
    let s = i * length / 144;
    let u, v;
    if (s < straight) {
      u = straight / 2 - s;
      v = -radius;
    } else if ((s -= straight) < arc) {
      const angle = -Math.PI / 2 - s / radius;
      u = -straight / 2 + radius * Math.cos(angle);
      v = radius * Math.sin(angle);
    } else if ((s -= arc) < straight) {
      u = -straight / 2 + s;
      v = radius;
    } else {
      s -= straight;
      const angle = Math.PI / 2 - s / radius;
      u = straight / 2 + radius * Math.cos(angle);
      v = radius * Math.sin(angle);
    }
    vertices.push([obb.cx + u * obb.c - v * obb.s, obb.cz + u * obb.s + v * obb.c]);
  }
  return compilePath(vertices, true);
}

function makeActor(path, kind, index, total, rng) {
  const gap = path.length / total;
  const at = (index + 0.25 + rng() * 0.35) * gap;
  const persona = Math.floor(at * 1729 + index * 997) % 8192;
  return {
    path, kind,
    along: at,
    direction: kind !== 'runner' && index % 3 === 0 ? -1 : 1,
    pause: 0,
    pace: kind === 'bike' ? 4.3 + rng() * 1.6 : kind === 'runner' ? 2.65 + rng() : 1.05 + rng() * 0.56,
    moving: 0,
    persona,
    body: .89 + persona % 23 * .0105,
    wheel: 0,
    gaze: 0,
    side: 0,
    sway: (rng() - 0.5) * 0.52,
    phase: rng() * TAU,
    yaw: null,
    height: 0.92 + rng() * 0.16,
    enableAt: (index + rng() * 0.7) / total,
    skin: SKIN[Math.floor(rng() * SKIN.length)],
    hair: HAIR[Math.floor(rng() * HAIR.length)],
    top: TOP[(index + Math.floor(rng() * TOP.length)) % TOP.length],
    pants: PANTS[Math.floor(rng() * PANTS.length)],
    shoes: SHOES[Math.floor(rng() * SHOES.length)],
    pack: kind !== 'runner' && rng() > 0.24 ? PACKS[Math.floor(rng() * PACKS.length)] : null,
    coat: UMBRELLAS[Math.floor(rng() * UMBRELLAS.length)],
    frame: FRAMES[Math.floor(rng() * FRAMES.length)],
    hasUmbrella: kind === 'walk' && rng() < 0.76,
    longHair: rng() < 0.31,
    x: 0, y: 0, z: 0, dx: 0, dz: 0,
  };
}

function createZones(data, mobility) {
  const rng = mulberry32(241266);
  const zones = [];
  for (const [id, x, z, count] of CAMPUS_ZONES) {
    const from = mobility.destination(id) || mobility.snap(x, z);
    if (!from) continue;
    const walks = walkableRoutes(data, mobility, from, 'walk');
    const bikeStart = mobility.snap(from[0], from[1], 'bike');
    const bikes = bikeStart ? walkableRoutes(data, mobility, bikeStart, 'bike') : [];
    const actors = [];
    for (let i = 0; i < count && walks.length; i++) actors.push(makeActor(walks[i % walks.length], 'walk', i, count, rng));
    const bikeCount = id === 'canteen456' || id === 'eryuan' ? 6 : 4;
    for (let i = 0; i < bikeCount && bikes.length; i++) actors.push(makeActor(bikes[i % bikes.length], 'bike', i, bikeCount, rng));
    zones.push({ id, x: from[0], z: from[1], actors });
  }

  for (const stadium of data.stadiums || []) {
    const path1 = buildTrack(stadium, 0);
    const path2 = buildTrack(stadium, 2);
    const center = computeOBB(stadium.outer);
    const actors = [];
    for (let i = 0; i < 8; i++) actors.push(makeActor(i % 2 ? path1 : path2, 'runner', i, 8, rng));
    zones.push({ id: stadium.name, x: center.cx, z: center.cz, actors });
  }
  return zones;
}

function createBatch(root, name, geo, material, capacity) {
  const mesh = new THREE.InstancedMesh(geo, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, WHITE);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  root.add(mesh);
  return { geo, mesh, count: 0, capacity };
}

function createActorsRenderer(root, total, mobility, sampler) {
  const surface = new THREE.MeshStandardMaterial({ roughness: 0.84 });
  const soft = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const fabric = new THREE.MeshStandardMaterial({ roughness: 0.88, vertexColors: true });
  const wingGeo = new THREE.BufferGeometry();
  wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.18, 0.48, 0.03, 0.04, 0.85, 0, -0.20,
    0, 0, 0.18, 0.85, 0, -0.20, 0.37, 0, -0.28,
    0, 0, 0.18, 0.37, 0, -0.28, 0, 0, -0.15,
  ], 3));
  wingGeo.computeVertexNormals();
  const wings = new THREE.MeshStandardMaterial({ roughness: 0.88, side: THREE.DoubleSide });
  const batch = {
    box: createBatch(root, '衣物与随身物品', new THREE.BoxGeometry(), surface, total * 7 + 4),
    round: createBatch(root, '头部与关节', new THREE.SphereGeometry(1, 8, 6), surface, total * 7 + 60),
    limb: createBatch(root, '四肢与车架', new THREE.CylinderGeometry(0.88, 1, 1, 6), surface, total * 22 + 4),
    tire: createBatch(root, '自行车轮', new THREE.TorusGeometry(1, 0.074, 5, 24).rotateY(Math.PI / 2), surface, total * 2 + 4),
    canopy: createBatch(root, '学生撑伞', new THREE.SphereGeometry(1, 12, 4, 0, TAU, 0, Math.PI / 2), surface, total + 4),
    shadow: createBatch(root, '动态物体接地阴影', new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2), soft, total * 3 + 4),
    wing: createBatch(root, '鸟群双翼', wingGeo, wings, 48),
  };
  const geometry = makeStudentGeometries();
  const studentNames = {
    head: '学生面部', features: '眼眉与唇线', headMid: '学生头部', glasses: '学生镜框',
    hairCrop: '贴头短发', hairPart: '偏分短发', hairLong: '披肩长发与马尾',
    torso: '衬衣与外套', pelvis: '裤腰', collar: '缝线领口', upper: '磨圆上臂与大腿', lower: '磨圆前臂与裤腿',
    packBody: '帆布书包', shoes: '运动鞋', hand: '手掌',
  };
  for (const [key, geo] of Object.entries(geometry)) {
    const capacity = key === 'upper' || key === 'lower' ? total * 5 : key === 'shoes' || key === 'hand' ? total * 2 : total;
    batch[key] = createBatch(root, studentNames[key], geo, fabric, capacity);
  }
  const batches = Object.values(batch);
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  const yawQuat = new THREE.Quaternion();
  const tilt = new THREE.Quaternion(), axle = new THREE.Vector3(1,0,0);
  let gradeSin = 0, gradeCos = 1;
  const shade = new THREE.Color(0x252b2b);
  const collar = new THREE.Color(0xede7d7);
  const details = new THREE.Color();
  const soles = new THREE.Color();
  const belt = new THREE.Color(0x343639);
  const phone = new THREE.Color(0x252c33);
  let baseX = 0, baseY = 0, baseZ = 0;
  let sin = 0, cos = 1, yaw = 0, scale = 1;

  function frame(x, y, z, angle, modelScale = 1) {
    baseX = x;
    baseY = y;
    baseZ = z;
    sin = Math.sin(angle);
    cos = Math.cos(angle);
    yaw = angle;
    yawQuat.setFromAxisAngle(up, angle);
    gradeSin = 0;
    gradeCos = 1;
    scale = modelScale;
  }

  function setPosition(x, y, z) {
    const along = y * gradeSin + z * gradeCos;
    dummy.position.set(baseX + (x * cos + along * sin) * scale,
      baseY + (y * gradeCos - z * gradeSin) * scale, baseZ + (along * cos - x * sin) * scale);
  }

  function renderPart(parts, color) {
    if (parts.count >= parts.capacity) return;
    dummy.updateMatrix();
    parts.mesh.setMatrixAt(parts.count, dummy.matrix);
    parts.mesh.setColorAt(parts.count++, color);
  }

  function part(parts, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    setPosition(x, y, z);
    if (gradeSin) {
      dummy.rotation.set(rx, ry, rz, 'YXZ');
      dummy.quaternion.premultiply(yawQuat);
    } else dummy.rotation.set(rx, yaw + ry, rz, 'YXZ');
    dummy.scale.set(sx * scale, sy * scale, sz * scale);
    renderPart(parts, color);
  }

  function segment(parts, color, rx, rz, ax, ay, az, bx, by, bz) {
    setPosition((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    direction.set(bx - ax, by - ay, bz - az);
    const length = direction.length();
    if (length < 0.0001) return;
    dummy.quaternion.setFromUnitVectors(up, direction.multiplyScalar(1 / length)).premultiply(yawQuat);
    dummy.scale.set(rx * scale, length * scale, rz * scale);
    renderPart(parts, color);
  }

  function rod(color, radius, ax, ay, az, bx, by, bz) {
    segment(batch.limb, color, radius, radius, ax, ay, az, bx, by, bz);
  }

  function head(actor, lod, x, y, z, pitch, turn, lean = 0) {
    const long = actor.longHair;
    const width = .94 + actor.persona % 12 * .010;
    const height = .94 + actor.persona % 9 * .012;
    const hairSet = long ? batch.hairLong : actor.persona % 3 > 0 ? batch.hairPart : batch.hairCrop;
    if (!lod) {
      part(batch.round, actor.skin, x, y - .008, z, .075, .108, .087, pitch, turn);
      part(batch.round, actor.hair, x, y + .052, z - .020, .080, .064, .084, pitch, turn);
      return;
    }
    part(lod > 1 ? batch.head : batch.headMid, actor.skin, x, y, z, width, height, 1, pitch, turn, lean);
    part(hairSet, actor.hair, x, y, z, width, height, 1, pitch, turn, lean);
    if (long && lod > 1) {
      if (actor.persona % 3 === 1) {
        part(batch.round, actor.hair, x - .012, y - .115, z - .088, .038, .113, .039, -.22 + pitch, turn, lean - .11);
      } else {
        for (const side of SIDES) {
          part(batch.round, actor.hair, x + side * .063, y - .065, z - .034, .022, .099, .045, .11 + pitch, turn, side * .13);
        }
      }
    }
    if (lod < 2) return;
    part(batch.features, WHITE, x, y, z, width, height, 1, pitch, turn, lean);
    if (actor.persona % 5 === 0) part(batch.glasses, WHITE, x, y, z, width, height, 1, pitch, turn, lean);
  }

  function clothing(actor, lod, x, y, z, pitch, roll, twist) {
    const width = actor.body;
    if (!lod) {
      part(batch.round, actor.top, x, y, z, .177 * width, .216, .110, pitch, twist, roll);
      return;
    }
    part(batch.torso, actor.top, x, y, z, width, 1, 1, pitch, twist, roll);
    const leanSin = Math.sin(pitch);
    const leanCos = Math.cos(pitch);
    const collarY = y + .207 * leanCos - .022 * leanSin;
    const collarZ = z + .207 * leanSin + .022 * leanCos;
    part(batch.round, actor.skin, x, collarY + .034, collarZ + .014, .036, .062, .038, pitch, twist, roll);
    if (lod > 1) {
      const varsity = actor.persona % 5 === 0;
      const zipped = actor.persona % 3 === 0;
      details.copy(actor.top).multiplyScalar(.59);
      if (varsity) {
        part(batch.collar, collar, x, collarY, collarZ, .053, .048, .050, pitch + .20, twist, roll);
        part(batch.box, collar, x + .086 * width, y + .089, z + .105, .028, .029, .004, pitch, twist, roll);
      } else {
        part(batch.collar, details, x, collarY, collarZ, .052, .044, .051, pitch + .24, twist, roll);
        if (zipped) {
          strap(batch.lower, details, y, z, leanSin, leanCos, .0045, .0045, x, -.174, .091, x, .188, .076);
          part(batch.box, collar, x + .001, y + .091, z + .114, .013, .018, .006, pitch, twist);
        }
      }
    }
    if (!actor.pack) return;
    const packX = x + (actor.persona % 7 === 2 ? .033 : 0);
    const packZ = z - .123;
    const packY = y - .005;
    part(batch.packBody, actor.pack, packX, packY, packZ, width, .97, 1, pitch, twist, roll);
    if (lod > 1) {
      details.copy(actor.pack).multiplyScalar(.72);
      part(batch.packBody, details, packX, packY - .077, packZ - .037, .77 * width, .47, .74, pitch, twist, roll);
      const handleY = packY + .171 * leanCos;
      const handleZ = packZ + .171 * leanSin;
      rod(details, .005, packX - .045, handleY, handleZ, packX + .046, handleY + .010, handleZ);
      rod(collar, .003, packX - .058, packY - .022, packZ - .085, packX + .064, packY - .022, packZ - .085);
      part(batch.box, belt, packX + .048, packY - .013, packZ - .085, .021, .012, .006, pitch, twist, roll);
    }
    for (const side of SIDES) {
      const shoulder = x + side * .112 * width;
      const trim = details.copy(actor.pack).multiplyScalar(.57);
      strap(batch.upper, trim, y, z, leanSin, leanCos, .019, .008, shoulder - side * .005, .081, .095, shoulder, .156, .084);
      strap(batch.lower, trim, y, z, leanSin, leanCos, .019, .009, shoulder, .156, .084, shoulder - side * .012, .194, .027);
      strap(batch.upper, trim, y, z, leanSin, leanCos, .018, .010, shoulder - side * .012, .193, .032, shoulder - side * .014, .178, -.069);
      strap(batch.lower, trim, y, z, leanSin, leanCos, .017, .008, shoulder - side * .019, -.116, .080, shoulder - side * .005, .087, .097);
    }
  }

  function strap(parts, color, y, z, leanSin, leanCos, radius, thickness, ax, ay, az, bx, by, bz) {
    segment(parts, color, radius, thickness,
      ax, y + ay * leanCos - az * leanSin, z + ay * leanSin + az * leanCos,
      bx, y + by * leanCos - bz * leanSin, z + by * leanSin + bz * leanCos);
  }

  function leg(actor, lod, x, hy, hz, fy, fz, footPitch = 0, groundContact = null) {
    const ankle = fy + .050;
    const dy = ankle - hy;
    const dz = fz - hz;
    const distance = Math.max(.08, Math.hypot(dy, dz));
    const bend = Math.sqrt(Math.max(.0001, .443 * .443 - (distance * .52) ** 2));
    const ky = hy + dy * .52 + dz / distance * bend;
    const kz = hz + dz * .52 - dy / distance * bend;
    const width = .89 + actor.body * .11;
    if (lod) {
      segment(batch.upper, actor.pants, .071 * width, .074, x, ky, kz, x, hy + .031, hz);
      segment(batch.lower, actor.pants, .054 * width, .056, x, ankle + .011, fz, x, ky, kz);
      soles.copy(actor.shoes).lerp(collar, .20);
      part(batch.shoes, soles, x, fy, fz, width, 1, 1, footPitch);
      if (groundContact !== null && lod > 1) part(batch.shadow, shade, x, groundContact - .009, fz + .031, .064, 1, .128);
    } else {
      rod(actor.pants, .070, x, hy, hz, x, ky, kz);
      rod(actor.pants, .049, x, ky, kz, x, ankle, fz);
      part(batch.box, actor.shoes, x, fy + .033, fz + .045, .092, .053, .165, footPitch);
    }
  }

  function arm(actor, lod, sx, sy, sz, ex, ey, ez, hx, hy, hz) {
    if (!lod) {
      rod(actor.top, .046, sx, sy, sz, ex, ey, ez);
      rod(actor.top, .035, ex, ey, ez, hx, hy, hz);
      return;
    }
    const shortSleeves = actor.kind === 'runner' || actor.persona % 5 < 2;
    part(batch.round, actor.top, sx - Math.sign(sx) * .019, sy - .023, sz, .064, .069, .059);
    segment(batch.upper, actor.top, .061, .060, ex, ey, ez, sx, sy, sz);
    segment(batch.lower, shortSleeves ? actor.skin : actor.top, .039, .045, hx, hy, hz, ex, ey, ez);
    if (lod > 1) {
      const handX = hx + (hx - ex) * .105;
      const handY = hy + (hy - ey) * .105;
      const handZ = hz + (hz - ez) * .105;
      part(batch.hand, actor.skin, handX, handY, handZ, 1, 1, 1, -Math.atan2(hz - ez, ey - hy), hx >= 0 ? -.15 : .20);
    } else {
      part(batch.round, actor.skin, hx, hy, hz, .024, .036, .024);
    }
  }

  function alignBike() {
    // The rider, crank and both wheels share a rigid frame. Estimate the
    // support at either axle, including the curved shoulder of the tyre
    // while it crosses the lip of a path. Pitch about the axle line.
    function support(z) {
      return Math.max(groundAtLocal(false,0,z),
        groundAtLocal(false,0,z-.2)-.062*scale, groundAtLocal(false,0,z+.2)-.062*scale);
    }
    const rear = support(-.57), front = support(.61);
    gradeSin = clamp((rear-front)/(1.18*scale), -.32, .32);
    gradeCos = Math.sqrt(1-gradeSin*gradeSin);
    yawQuat.multiply(tilt.setFromAxisAngle(axle, Math.asin(gradeSin)));
    const dy = .35*gradeSin*scale;
    baseX -= sin*dy;
    baseZ -= cos*dy;
    baseY = Math.max(rear-.57*gradeSin*scale, front+.61*gradeSin*scale, baseY-.14)
      + (.355-.35*gradeCos)*scale;
  }

  function renderBicycle(actor, lod) {
    const color = actor.frame;
    const crank = actor.phase;
    const roll = actor.wheel;
    const pedaling = clamp(actor.moving / actor.pace, 0, 1);
    const bodyRock = Math.sin(crank) * .025 * pedaling;
    const center = .35;
    const rear = -.57;
    const front = .61;
    for (const z of [rear, front]) {
      part(batch.tire, TIRES, 0, center, z, .35, .331, .331);
      if (!lod) continue;
      part(batch.tire, METAL, 0, center, z, .079, .300, .300);
      part(batch.round, belt, 0, center, z, .043, .029, .029);
      const spokes = lod > 1 ? 6 : 3;
      for (let i = 0; i < spokes; i++) {
        const turn = roll + Math.PI * i / spokes;
        const y = Math.cos(turn) * .298;
        const spokeZ = Math.sin(turn) * .298;
        rod(METAL, .0036, 0, center - y, z - spokeZ, 0, center + y, z + spokeZ);
      }
    }
    rod(color, .023, 0, center, rear, 0, .394, -.129);
    rod(color, .017, 0, center, rear, 0, .686, -.267);
    rod(color, .032, 0, .394, -.129, 0, .724, .407);
    rod(color, .024, 0, .686, -.267, 0, .747, .415);
    rod(color, .023, 0, .394, -.129, 0, .780, -.295);
    rod(TIRES, .018, 0, .758, -.289, 0, .854, -.313);
    for (const side of SIDES) {
      rod(color, .018, side * .052, center, front, side * .021, .791, .436);
      if (lod) rod(TIRES, .013, side * .055, center, rear, side * .052, .685, -.270);
    }
    part(batch.round, TIRES, 0, .852, -.306, .084, .026, .115);
    rod(TIRES, .016, 0, .741, .407, 0, .951, .440);
    rod(TIRES, .015, -.23, .951, .44, .23, .951, .44);
    if (lod) {
      rod(TIRES, .012, 0, .864, .426, 0, .864, .466);
      part(batch.round, WHITE, 0, .865, .473, .027, .022, .020);
      rod(TIRES, .010, 0, .84, -.365, 0, .81, -.411);
      part(batch.round, actor.coat, 0, .807, -.417, .023, .018, .012);
      part(batch.round, belt, 0, .394, -.129, .025, .100, .100);
      rod(belt, .009, .041, .38, -.596, .041, .471, -.135);
    }
    for (const side of SIDES) {
      const footY = .393 + side * Math.sin(crank) * .154;
      const footZ = -.129 + side * Math.cos(crank) * .162;
      const footX = side * .108;
      if (lod) {
        rod(METAL, .011, side * .039, .394, -.129, footX, footY, footZ);
        part(batch.box, TIRES, footX, footY - .014, footZ + .030, .10, .027, .077);
      }
      leg(actor, lod, footX, .916, -.296, footY, footZ);
      arm(actor, lod, side * .173 * actor.body + bodyRock, 1.294, -.028, side * .225, 1.078, .219, side * .218, .955, .440);
    }
    if (lod) part(batch.pelvis, actor.pants, bodyRock * .5, .899, -.273, actor.body, .91, 1, .30);
    else part(batch.round, actor.pants, bodyRock * .5, .898, -.273, .131, .079, .095, .30);
    clothing(actor, lod, bodyRock, 1.115, -.150, .50, bodyRock, 0);
    head(actor, lod, bodyRock * .74, 1.438, -.004, .023, actor.gaze * .3);
  }

  function groundAtLocal(runner, x, z) {
    const worldX = baseX + (x * cos + z * sin) * scale;
    const worldZ = baseZ + (z * cos - x * sin) * scale;
    if (runner && sampler) return sampler.height(worldX, worldZ) + .365;
    return mobility.ground(worldX, worldZ) + .012;
  }

  function footGround(runner, x, z, pitch, width) {
    // A kerb can cut diagonally across a single heel. Sample both edges
    // of the pitched shoe, including the heel counter and the rounded toe.
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const heel = z - .087 * c + (s < 0 ? .051 : .013) * s;
    const toe = z + .142 * c + (s < 0 ? .014 : .044) * s;
    const half = .048 * width;
    const floor = Math.max(
      groundAtLocal(runner, x - half, heel), groundAtLocal(runner, x + half, heel),
      groundAtLocal(runner, x - half, z + .033), groundAtLocal(runner, x + half, z + .033),
      groundAtLocal(runner, x - half, toe), groundAtLocal(runner, x + half, toe));
    return clamp(floor - baseY, -.27, .52) / scale;
  }

  function renderWalker(actor, lod, weather, moving) {
    const runner = actor.kind === 'runner';
    const open = weather === 'rain' && actor.hasUmbrella;
    const phase = actor.phase;
    const cycle = phase / TAU;
    const pitch = runner ? .186 : .037;
    const stance = runner ? .46 : .62;
    const step = (runner ? .38 : .33) * moving;
    const lift = (runner ? .225 : .115) * moving;
    const bob = (.5 - .5 * Math.cos(phase * 2)) * (runner ? .084 : .025) * moving;
    const weight = Math.sin(phase) * moving;
    const roll = weight * (runner ? .056 : .035);
    const twist = weight * (runner ? .108 : .065);
    const x = weight * .019;
    const hipY = (runner ? .902 : .884) + bob;
    const torsoY = 1.143 + bob;
    const shoulderY = 1.285 + bob;
    const glance = actor.gaze;
    const checkingPhone = actor.persona % 13 === 0 && !runner && !open && glance > .12;

    if (lod) part(batch.pelvis, actor.pants, x, hipY + .005, -.006, actor.body, 1, 1, -.02, -twist, -.55 * roll);
    else part(batch.round, actor.pants, x, hipY + .012, 0, .127 * actor.body, .083, .087, -.03, -twist, -.55 * roll);
    clothing(actor, lod, x * .8, torsoY, .011 + pitch * .09, pitch, roll, twist);
    head(actor, lod, x * .5, 1.532 + bob, .049 + pitch * .09, checkingPhone ? .20 : -.016, glance, roll * .36);
    for (const side of SIDES) {
      const t = mod(cycle + (side > 0 ? .5 : 0), 1);
      const rise = t > stance ? (t - stance) / (1 - stance) : 0;
      const swingZ = t < stance ? (1 - 2 * t / stance) * step : (-1 + 2 * rise * rise * (3 - 2 * rise)) * step;
      const footPitch = rise > 0 ? (Math.cos(rise * Math.PI) - .15) * .40 * moving : Math.max(0, t / stance - .76) * .38 * moving;
      const shoeLift = rise > 0 ? Math.sin(rise * Math.PI) * lift : 0;
      const toeClearance = Math.max(0, Math.sin(footPitch)) * .115 + Math.max(0, -Math.sin(footPitch)) * .078;
      const footX = side * .091 * actor.body + x * .25;
      const floor = lod ? footGround(runner, footX, swingZ, footPitch, .89 + actor.body * .11) : 0;
      const footY = floor + shoeLift + toeClearance;
      leg(actor, lod, footX, hipY, side * twist * .073, footY, swingZ, footPitch, t < stance ? floor : null);

      const shoulderX = x + side * .169 * actor.body;
      const front = (Math.cos(phase) * side) * moving;
      const elbowY = shoulderY - (runner ? .206 : .231);
      const forward = front * (runner ? .226 : .141);
      if ((open || checkingPhone) && side === 1) {
        const handY = checkingPhone ? 1.16 + bob : 1.266 + bob;
        const handZ = checkingPhone ? .249 : .154;
        arm(actor, lod, shoulderX, shoulderY, .018, .223, 1.056 + bob, .076, .166, handY, handZ);
        if (checkingPhone && lod > 1) part(batch.box, phone, .156, handY + .038, handZ + .014, .057, .102, .011, -.44, -.14);
      } else {
        const handY = runner ? elbowY + .063 : elbowY - .228 + .022 * Math.abs(front);
        const handZ = forward * 1.55 + (runner ? .187 : .040);
        arm(actor, lod, shoulderX, shoulderY, .014 + side * twist * .09,
          shoulderX + side * .028, elbowY, forward, shoulderX + side * .026, handY, handZ);
      }
    }
    if (open) {
      rod(METAL, .010, .166, 1.22 + bob, .154, .144, 1.96 + bob, .152);
      part(batch.canopy, actor.coat, .144, 1.82 + bob, .151, .515, .214, .515, -.05);
    }
  }

  function actor(agent, lod, weather) {
    frame(agent.x, agent.y, agent.z, agent.yaw, agent.height);
    if (agent.kind === 'bike' && lod) alignBike();
    if (lod) part(batch.shadow, shade, 0, -.009, 0, .24, 1, agent.kind === 'bike' ? .76 : .23);
    if (agent.kind === 'bike') renderBicycle(agent, lod);
    else renderWalker(agent, lod, weather, clamp(agent.moving / agent.pace, 0, 1));
  }
  function bird(x, y, z, angle, flap, size) {
    frame(x, y, z, angle, size);
    part(batch.round, GULL, 0, 0, 0, 0.115, 0.09, 0.28);
    part(batch.round, GULL_TIP, 0, 0.035, 0.23, 0.082, 0.074, 0.13);
    part(batch.wing, GULL, 0.05, 0, -0.03, 1, 1, 1, 0, 0, flap);
    part(batch.wing, GULL, -0.05, 0, -0.03, -1, 1, 1, 0, 0, -flap);
  }

  return {
    actor, bird,
    clear() { for (const item of batches) item.count = 0; },
    flush() {
      for (const { mesh, count } of batches) {
        mesh.count = count;
        if (!count) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.clearUpdateRanges();
        mesh.instanceColor.addUpdateRange(0, count * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    },
    count() { return batches.reduce((sum, item) => sum + item.count, 0); },
    complexity() {
      let draws = 0;
      let triangles = 0;
      for (const { geo, count } of batches) {
        if (!count) continue;
        draws++;
        triangles += count * (geo.index?.count || geo.attributes.position.count) / 3;
      }
      return { draws, triangles };
    },
    dispose() {
      for (const { mesh, geo } of batches) {
        mesh.dispose();
        geo.dispose();
      }
      for (const mat of [surface, soft, wings, fabric]) mat.dispose();
    },
  };
}
function makeShuttlePath(data) {
  const roads = new Map(data.roads.map(road => [Number(road.id), road]));
  const points = [];
  for (const [id, from, to] of SHUTTLE_LOOP) {
    const road = roads.get(id);
    if (!road || road.bridge) return null;
    const start = road.pts.findIndex(point => equalPoint(point, from));
    const end = road.pts.findIndex(point => equalPoint(point, to));
    if (start < 0 || end < 0 || start === end) return null;
    const direction = Math.sign(end - start);
    for (let i = start; i !== end + direction; i += direction) points.push(road.pts[i]);
  }
  const path = compilePath(points, true);
  if (!path) return null;
  const stops = SHUTTLE_STOPS.map(([name, point, offset]) => {
    const index = path.vertices.findIndex(candidate => equalPoint(point, candidate));
    return { name, distance: mod(path.offsets[index] + offset, path.length) };
  }).filter(stop => Number.isFinite(stop.distance)).sort((a, b) => a.distance - b.distance);
  return { path, stops };
}

function createShuttles(root, data, sampler, mobility) {
  const route = makeShuttlePath(data);
  if (!route) return null;
  const materials = Object.fromEntries(Object.entries({
    cream: 0xe8e6e0, trim: 0x613858, band: 0x795073, glass: 0x2b424a,
    rubber: 0x293033, steel: 0x87918f, black: 0x262b2e, seat: 0x648586,
    headlight: 0xf1dec1, brake: 0xa23c47, sign: 0xf4c58d, white: 0xe1ebe5,
  }).map(([id, color]) => [id, new THREE.MeshStandardMaterial({
    color, roughness: id === 'glass' ? 0.32 : .67,
    emissive: ['brake', 'headlight', 'sign'].includes(id) ? color : 0,
    emissiveIntensity: 0.25,
  })]));
  const wheelGeo = new THREE.CylinderGeometry(0.417, 0.417, 0.21, 14).rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.245, 0.245, 0.025, 10).rotateZ(Math.PI / 2);
  const buses = [];
  const asphalt = (x, z) => sampler ? sampler.height(x, z) + 0.34 : mobility.ground(x, z);
  const sample = {};
  const before = {};
  const after = {};

  function build(index) {
    const group = new THREE.Group();
    group.name = `仙林校园环线 0${index + 1}`;
    root.add(group);
    const bodies = new Map();
    function box(mat, x, y, z, w, h, d) {
      if (!bodies.has(mat)) bodies.set(mat, []);
      bodies.get(mat).push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    }
    box('cream', 0, 1.42, 0, 2.29, 1.64, 7.28);
    box('cream', 0, 2.29, -0.11, 2.18, 0.22, 6.95);
    box('trim', 0, 0.91, 0, 2.33, 0.49, 7.33);
    box('rubber', 0, 0.60, 0, 1.9, 0.25, 7.10);
    box('black', 0, 0.59, 3.66, 2.21, 0.18, 0.12);
    box('black', 0, 0.59, -3.66, 2.21, 0.18, 0.12);
    box('band', 0, 1.14, 0, 2.31, 0.14, 7.30);
    box('glass', 0, 1.75, 3.65, 2.08, 0.73, 0.028);
    box('glass', 0, 1.73, -3.65, 1.88, 0.65, 0.028);
    box('black', 0, 2.16, 3.663, 1.54, 0.18, 0.033);
    box('cream', 0, 1.75, 3.674, 0.039, 0.73, 0.024);
    box('black', 0, 0.95, 3.678, 0.51, 0.142, 0.026);
    box('white', 0, 0.96, 3.696, 0.37, 0.067, 0.012);
    box('seat', 0, 2.43, -0.83, 1.57, 0.16, 1.55);
    for (let i = 0; i < 13; i++) box('sign', (i - 6) * 0.085, 2.15 + (i % 2) * 0.03, 3.686, 0.045, 0.045, 0.014);
    for (const side of SIDES) {
      const x = side * 1.16;
      for (const z of [-2.62, -1.35, -0.08, 1.18, 2.71]) {
        if (side === 1 && z > 1) continue;
        box('glass', x, 1.78, z, 0.035, 0.61, 1.12);
        box('black', x, 1.465, z, 0.036, 0.034, 1.13);
      }
      box('headlight', side * 0.81, 0.81, 3.69, 0.35, 0.17, 0.039);
      box('brake', side * 0.90, 0.88, -3.69, 0.22, 0.32, 0.039);
      box('black', side * 1.27, 1.77, 3.27, 0.29, 0.045, 0.12);
      box('black', side * 1.41, 1.78, 3.27, 0.072, 0.28, 0.17);
      box('steel', side * 1.453, 1.78, 3.28, 0.016, 0.23, 0.13);
      for (const z of [-2.38, 2.32]) box('rubber', side * 1.107, 0.71, z, 0.246, 0.28, 0.99);
    }
    box('black', 1.172, 1.33, 2.08, 0.052, 1.62, 1.13);
    for (const [mat, geos] of bodies) {
      const geo = mergeGeometries(geos);
      for (const part of geos) part.dispose();
      group.add(new THREE.Mesh(geo, materials[mat]));
    }
    const wheels = [];
    for (const x of [-1.12, 1.12]) for (const z of [-2.38, 2.32]) {
      const wheel = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeo, materials.rubber);
      const hub = new THREE.Mesh(hubGeo, materials.steel);
      hub.position.x = Math.sign(x) * 0.118;
      const boltGeo = new THREE.BoxGeometry(0.02, 0.04, 0.07);
      const bolt = new THREE.Mesh(boltGeo, materials.rubber);
      bolt.position.set(Math.sign(x) * 0.14, 0.15, 0);
      wheel.add(tire, hub, bolt);
      wheel.position.set(x, 0.43, z);
      wheels.push(wheel);
      group.add(wheel);
    }
    const doors = [];
    for (const sign of [-1, 1]) {
      const leaf = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.034, 1.58, 0.52), materials.trim);
      const window = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.77, 0.46), materials.glass);
      window.position.y = 0.35;
      window.position.x = 0.01;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.21, 0.033), materials.steel);
      handle.position.set(0.026, -.13, -sign * 0.19);
      leaf.add(frame, window, handle);
      group.add(leaf);
      doors.push({ leaf, sign });
    }

    const distance = index === 0 ? route.stops[0]?.distance || 0 : route.path.length * 0.51;
    const stopIndex = route.stops.findIndex(stop => stop.distance > distance + 0.01);
    return {
      group, wheels, doors, distance, moving: 0, nextStop: Math.max(0, stopIndex),
      dwell: index === 0 ? 5.6 : 0, stoppedAt: index === 0 ? route.stops[0]?.name || null : null,
      opening: 0, roll: 0, x: 0, y: 0, z: 0,
    };
  }

  buses.push(build(0), build(1));

  function updateBus(bus, dt, enabled, camera, range, weather) {
    if (!enabled) {
      bus.group.visible = false;
      return;
    }
    if (bus.dwell > 0) {
      bus.dwell = Math.max(0, bus.dwell - dt);
      bus.moving = 0;
      bus.opening = targetBlend(bus.opening, bus.dwell > 0.8 ? 1 : 0, dt, 5);
    } else {
      const next = route.stops[bus.nextStop];
      const gap = next ? mod(next.distance - bus.distance, route.path.length) : Infinity;
      const maxPace = weather === 'rain' ? 6.1 : weather === 'snow' ? 5.1 : 7.4;
      const target = Math.min(maxPace, Math.sqrt(Math.max(0, 3.7 * gap)));
      bus.moving = targetBlend(bus.moving, target, dt, target < bus.moving ? 3.9 : 1.2);
      const amount = bus.moving * dt;
      if (next && gap <= Math.max(0.12, amount)) {
        bus.distance = next.distance;
        bus.nextStop = (bus.nextStop + 1) % route.stops.length;
        bus.stoppedAt = next.name;
        bus.dwell = 7.4;
        bus.moving = 0;
      } else {
        bus.distance = mod(bus.distance + amount, route.path.length);
        bus.roll -= amount / 0.417;
        if (bus.moving > 0.2) bus.stoppedAt = null;
      }
    }
    samplePath(route.path, bus.distance, sample);
    samplePath(route.path, bus.distance - 2.3, before);
    samplePath(route.path, bus.distance + 2.3, after);
    const angle = Math.atan2(after.x - before.x, after.z - before.z);
    bus.x = sample.x + Math.cos(angle) * 1.45;
    bus.z = sample.z - Math.sin(angle) * 1.45;
    const yFront = asphalt(after.x, after.z);
    const yRear = asphalt(before.x, before.z);
    bus.y = asphalt(bus.x, bus.z) + 0.01;
    bus.group.visible = Math.hypot(camera.position.x - bus.x, camera.position.y - bus.y, camera.position.z - bus.z) < range + 140;
    if (!bus.group.visible) return;
    bus.group.position.set(bus.x, bus.y, bus.z);
    bus.group.rotation.set(-Math.atan2(yFront - yRear, 4.6), angle, 0, 'YXZ');
    for (const wheel of bus.wheels) wheel.rotation.x = bus.roll;
    for (const { leaf, sign } of bus.doors) leaf.position.set(1.20, 1.34, 2.08 + sign * (0.266 + 0.36 * bus.opening));
  }

  return {
    update(dt, camera, range, hour, weather, indoors, quality) {
      const operating = !indoors && hour >= 6.5 && hour < 22.75;
      for (let i = 0; i < buses.length; i++) updateBus(buses[i], dt, operating && (i === 0 || quality !== 'low'), camera, range, weather);
    },
    stats() {
      return buses.map(bus => ({
        x: bus.x, y: bus.y, z: bus.z, speed: bus.moving, visible: bus.group.visible,
        atStop: bus.stoppedAt, distance: bus.distance, door: bus.opening,
      }));
    },
    dispose() {
      const geometries = new Set();
      for (const bus of buses) bus.group.traverse(object => { if (object.isMesh) geometries.add(object.geometry); });
      for (const geometry of geometries) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}

function crowdLevel(zone, hour, weather, season, quality) {
  const meal = Math.max(0, 1 - Math.abs(hour - 12.25) / 1.55, 1 - Math.abs(hour - 18.05) / 1.5);
  const classTraffic = Math.max(0, 1 - Math.abs(hour - 8.25) / 2.6, 1 - Math.abs(hour - 16.6) / 2.55);
  const daytime = hour >= 6.75 && hour < 21.85;
  let level = daytime ? 0.63 + classTraffic * 0.33 : hour < 5 || hour >= 23 ? 0.025 : 0.15;
  if (zone === 'canteen456' && daytime) level = 0.46 + 0.58 * meal;
  if (zone === 'duxia' && daytime) level = 0.64 + 0.32 * Math.max(classTraffic, meal * 0.7);
  if (zone === 'jingwen' && daytime) level = 0.66 + 0.31 * Math.max(meal, classTraffic);
  const exposure = weather === 'rain' ? 0.64 : weather === 'snow' ? 0.53 : 1;
  const detail = quality === 'low' ? 0.60 : quality === 'medium' ? 0.84 : 1;
  return level * exposure * detail * (season === 'winter' ? 0.92 : 1);
}

function advanceActor(actor, dt, mob, sampler, camera, mode, weather, peers, placed) {
  const { path, kind } = actor;
  const runner = kind === 'runner';
  const bike = kind === 'bike';
  const travelMode = bike ? 'bike' : 'walk';
  samplePath(path, actor.along, actor);
  const direction = Math.atan2(actor.dx * actor.direction, actor.dz * actor.direction);
  if (actor.yaw === null) actor.yaw = direction;
  let side = actor.sway + (runner ? 0 : bike ? 0.49 : 0.32);
  const x0 = actor.x;
  const z0 = actor.z;
  const forwardX = Math.sin(direction);
  const forwardZ = Math.cos(direction);
  let slower = 1;
  for (let i = 0; i < placed && !runner; i++) {
    const other = peers[i];
    const dx = other.x - x0;
    const dz = other.z - z0;
    if (Math.abs(dx) > 2.2 || Math.abs(dz) > 2.2) continue;
    const ahead = dx * forwardX + dz * forwardZ;
    const clearance = side - (dx * forwardZ - dz * forwardX);
    if (ahead < -.62 || ahead > 1.75 || Math.abs(clearance) >= (bike ? .94 : .73)) continue;
    const escape = Math.abs(clearance) < .06 ? (actor.persona % 2 ? 1 : -1) : Math.sign(clearance);
    side += escape * (bike ? .67 : .51);
    if (ahead > 0.18) slower = Math.min(slower, bike ? .64 : .76);
  }
  if (!runner && (mode === 'walk' || mode === 'bike') && distanceTo(camera.position, x0, z0) < (bike ? 2.5 : 1.35)) {
    side += 0.55;
    slower *= 0.48;
  }
  if (actor.pause > 0) actor.pause = Math.max(0, actor.pause - dt);
  const wet = weather === 'rain' || weather === 'snow';
  const pace = actor.pause > 0 ? 0 : actor.pace * slower * (wet ? (bike ? 0.71 : 0.89) : 1);
  actor.moving = targetBlend(actor.moving, pace, dt, 8);
  const gaitDistance = (runner ? 1.57 : bike ? 3.2 : 1.09) * actor.height;
  actor.phase = mod(actor.phase + actor.moving * dt * TAU / gaitDistance, TAU);
  if (bike) actor.wheel = mod(actor.wheel + actor.moving * dt / .35, TAU);
  const gaze = Math.sin(actor.phase * .57 + actor.persona * .63) * (bike ? .11 : .28);
  actor.gaze = targetBlend(actor.gaze, gaze, dt, 2.9);
  const lastAlong = actor.along;
  const along = lastAlong + actor.direction * actor.moving * dt;
  if (!path.closed && (along >= path.length || along <= 0)) {
    actor.direction *= -1;
    actor.pause = bike ? 0.40 : 0.18;
  }
  actor.along = path.closed ? mod(along, path.length) : clamp(along, 0.03, path.length - 0.03);
  samplePath(path, actor.along, actor);
  actor.yaw = angleBlend(actor.yaw, Math.atan2(actor.dx * actor.direction, actor.dz * actor.direction), dt);
  actor.side = targetBlend(actor.side, clamp(side, -.92, 1.22), dt, 4);
  if (!runner) {
    const nudgedX = actor.x + Math.cos(actor.yaw) * actor.side;
    const nudgedZ = actor.z - Math.sin(actor.yaw) * actor.side;
    // Passing another student must not sidestep off a landing or a kerb.
    if (!mob.blocked(nudgedX, nudgedZ, travelMode) &&
        Math.abs(mob.ground(nudgedX,nudgedZ)-mob.ground(actor.x,actor.z)) <= (bike ? .2 : .28)) {
      actor.x = nudgedX;
      actor.z = nudgedZ;
    } else if (mob.blocked(actor.x, actor.z, travelMode)) {
      actor.direction *= -1;
      actor.along = lastAlong;
      return false;
    }
  }
  actor.y = runner ? (sampler?.height(actor.x, actor.z) ?? mob.ground(actor.x, actor.z)) + 0.365 : mob.ground(actor.x, actor.z) + 0.015;
  return Number.isFinite(actor.y);
}

export function createCampusLife({ scene, data, sampler, mobility, camera }) {
  const root = new THREE.Group();
  root.name = '可交互校园生活';
  root.visible = false;
  scene.add(root);
  const zones = createZones(data, mobility);
  const capacity = zones.reduce((count, zone) => count + zone.actors.length, 0);
  const renderer = createActorsRenderer(root, capacity, mobility, sampler);
  const shuttles = createShuttles(root, data, sampler, mobility);
  const birds = [
    { x: 296, z: 406, altitude: 42, radius: 30, phase: 0.4 },
    { x: -42, z: 634, altitude: 33, radius: 51, phase: 2.1 },
    { x: -102, z: -37, altitude: 38, radius: 60, phase: 4.7 },
  ];
  for (const bird of birds) bird.altitude += mobility.ground(bird.x, bird.z);
  const sound = createSoundscape(camera, mobility, zones);
  const peers = [];
  let clock = 0;
  let disposed = false;
  let walkers = 0, cyclists = 0, runners = 0, flying = 0;
  let closePeople = 0, middlePeople = 0, farPeople = 0;
  let inside = false;
  let lastQuality = 'medium';
  let dryWeather = 'clear';

  function update(dt, { hour = 12, weather = 'clear', season = 'spring', mode = 'orbit', speed = 0, indoors = false, quality = 'medium', night = 0 } = {}) {
    if (disposed) return;
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.15);
    clock += step;
    root.visible = !indoors;
    inside = indoors;
    lastQuality = quality;
    dryWeather = weather;
    walkers = cyclists = runners = flying = 0;
    closePeople = middlePeople = farPeople = 0;
    const range = CAMERA_RANGE[quality] || CAMERA_RANGE.medium;
    shuttles?.update(step, camera, range, hour, weather, indoors, quality);
    sound.update({ hour, weather, season, mode, speed, indoors, night });
    renderer.clear();
    const closeRange = quality === 'low' ? 8 : quality === 'medium' ? 15 : 26;
    const middleRange = quality === 'low' ? 22 : quality === 'medium' ? 34 : 58;

    for (const zone of zones) {
      zone.visible = 0;
      if (indoors) continue;
      if (distanceTo(camera.position, zone.x, zone.z) > range + 160) continue;
      const level = crowdLevel(zone.id, hour, weather, season, quality);
      let placed = 0;
      for (const actor of zone.actors) {
        const runner = actor.kind === 'runner';
        const bike = actor.kind === 'bike';
        const suitable = runner && weather === 'rain' ? 0.26 : runner && weather === 'snow' ? 0.12 : bike && weather !== 'clear' ? 0.59 : 1;
        if (actor.enableAt > level * suitable) continue;
        if (!advanceActor(actor, step, mobility, sampler, camera, mode, weather, peers, placed)) continue;
        peers[placed++] = actor;
        const distance = Math.hypot(camera.position.x - actor.x, camera.position.y - actor.y, camera.position.z - actor.z);
        if (distance > range) continue;
        // Do not draw a full-screen face if a pedestrian passes through the
        // viewpoint. Their gait and sidestep keep updating outside the lens.
        if ((mode === 'walk' || mode === 'bike') &&
          Math.abs(camera.position.y - actor.y - 1.6) < 1.9 &&
          distanceTo(camera.position, actor.x, actor.z) < (bike ? 1.74 : 1.18)) continue;
        const lod = distance < closeRange ? 2 : distance < middleRange ? 1 : 0;
        if (lod === 2) closePeople++;
        else if (lod === 1) middlePeople++;
        else farPeople++;
        renderer.actor(actor, lod, weather);
        zone.visible++;
        if (runner) runners++;
        else if (bike) cyclists++;
        else walkers++;
      }
    }
    if (!indoors && hour >= 6 && hour < 20.4 && night < 0.65 && weather !== 'snow') {
      for (const flock of birds) {
        const horizontal = distanceTo(camera.position, flock.x, flock.z);
        if (Math.hypot(horizontal, camera.position.y - flock.altitude) > range + 25) continue;
        const count = weather === 'rain' ? 2 : quality === 'low' ? 3 : quality === 'medium' ? 5 : 7;
        for (let i = 0; i < count; i++) {
          const turn = clock * 0.22 + flock.phase + i * 0.079;
          const radius = flock.radius + (i % 2) * 4;
          const x = flock.x + Math.cos(turn) * radius;
          const z = flock.z + Math.sin(turn) * radius * 0.59;
          const y = flock.altitude + Math.sin(turn * 2.0 + i * 0.15) * 3 + i * 0.25;
          const yaw = Math.atan2(-Math.sin(turn), Math.cos(turn) * 0.59);
          const flap = 0.22 + Math.sin(clock * (8.6 + i * 0.12) + i) * 0.61;
          renderer.bird(x, y, z, yaw, flap, 0.83 + i * 0.026);
          flying++;
        }
      }
    }
    renderer.flush();
  }

  return {
    root, update,
    setSound(enabled) { return disposed ? Promise.resolve(false) : sound.setEnabled(enabled); },
    getStats() {
      return {
        walkers, cyclists, runners, birds: flying, instances: renderer.count(), indoors: inside,
        totalAgents: capacity, quality: lastQuality, weather: dryWeather,
        peopleDetail: { close: closePeople, middle: middlePeople, far: farPeople, ...renderer.complexity() },
        zones: Object.fromEntries(zones.map(zone => [zone.id, { visible: zone.visible || 0, routes: new Set(zone.actors.map(agent => agent.path)).size }])),
        shuttles: shuttles?.stats() || [],
        sound: sound.stats(),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      renderer.dispose();
      shuttles?.dispose();
      sound.dispose();
    },
  };
}
