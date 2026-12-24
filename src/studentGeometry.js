import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Profiles run from the bottom to the top of a garment or body part. +Z is forward.
function profile(rings, segments, colorAt, deform) {
  const positions = [], colors = [], indices = [];
  for (let row = 0; row < rings.length; row++) {
    const [level, width, depth, center = 0] = rings[row];
    for (let col = 0; col < segments; col++) {
      const theta = col * Math.PI * 2 / segments;
      const x = Math.sin(theta) * width;
      const z = Math.cos(theta) * depth + center;
      positions.push(...(deform ? deform(x, level, z, theta, row) : [x, level, z]));
      if (colorAt) colors.push(...colorAt(x, level, z, theta, row));
      if (row === rings.length - 1) continue;
      const a = row * segments + col;
      const b = row * segments + (col + 1) % segments;
      indices.push(a, b, a + segments, b, b + segments, a + segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors.length) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function colored(geometry, value) {
  const color = new THREE.Color(value);
  const rgb = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}

function oval(value, x, y, z, width, height, depth, tilt = 0, segments = 10) {
  return colored(new THREE.SphereGeometry(1, segments, 6).scale(width, height, depth)
    .rotateZ(tilt).translate(x, y, z), value);
}

function join(parts) {
  const geometry = mergeGeometries(parts);
  for (const original of parts) original.dispose();
  return geometry;
}

const HEAD_RINGS = [
  [-.111, .009, .026, .025], [-.105, .035, .044, .020], [-.088, .052, .061, .014],
  [-.067, .061, .075, .008], [-.049, .067, .079, .006], [-.033, .073, .081, .003],
  [-.025, .075, .082, .003], [-.015, .076, .083, .003], [-.004, .077, .084, .003],
  [.012, .076, .085, .002], [.026, .075, .084, .001], [.047, .075, .085, -.003],
  [.075, .068, .075, -.008], [.097, .051, .057, -.011], [.113, .024, .027, -.012],
  [.117, .004, .004, -.012],
];

function faceContour(x, y, front) {
  const xx = x * x;
  const cheek = Math.exp(-((Math.abs(x) - .045) ** 2) / .00028);
  const socket = cheek * Math.exp(-((y - .013) ** 2) / .00027);
  const ridge = Math.exp(-xx / .00021) * Math.exp(-((y + .002) ** 2) / .00130) * .014;
  const tip = Math.exp(-xx / .00019) * Math.exp(-((y + .020) ** 2) / .00019) * .020;
  const wings = Math.exp(-((Math.abs(x) - .011) ** 2) / .00009 - ((y + .027) ** 2) / .00009) * .008;
  return front + cheek * Math.exp(-((y + .030) ** 2) / .00066) * .0048 - socket * .0076 + ridge + tip + wings;
}

function faceHeight(x, y) {
  const next = Math.max(1, HEAD_RINGS.findIndex(ring => ring[0] >= y));
  const [y0, w0, d0, c0] = HEAD_RINGS[next - 1];
  const [y1, w1, d1, c1] = HEAD_RINGS[next];
  const k = THREE.MathUtils.clamp((y - y0) / (y1 - y0), 0, 1);
  const w = THREE.MathUtils.lerp(w0, w1, k);
  const theta = Math.asin(THREE.MathUtils.clamp(x / w, -.999, .999));
  return faceContour(x, y, THREE.MathUtils.lerp(c0, c1, k) + Math.cos(theta) * THREE.MathUtils.lerp(d0, d1, k));
}

function headProfile(segments, fine) {
  const rings = fine ? HEAD_RINGS : HEAD_RINGS.filter((_, row) => row % 2 === 0 || row === HEAD_RINGS.length - 1);
  return profile(rings, segments, (x, y, z) => {
    const warmth = z > .043 ? Math.max(0, 1 - Math.abs(y + .026) * 18) : 0;
    const base = .92 + Math.min(.08, (y + .12) * .42);
    return [base, base - .041 * warmth, base - .056 * warmth];
  }, (x, y, z, theta) => [x, y, Math.cos(theta) > 0 ? faceContour(x, y, z) : z]);
}

// Eyelids, lips and brows follow the face itself, so they hold their shape in profile.
function onFace(color, x, y, width, height, offset, roll = 0, sides = 12) {
  const pos = [x, y, faceHeight(x, y) + offset + .0006];
  const triangles = [];
  const sin = Math.sin(roll);
  const cos = Math.cos(roll);
  for (let i = 0; i < sides; i++) {
    const theme = i * Math.PI * 2 / sides;
    const dx = Math.cos(theme) * width;
    const dy = Math.sin(theme) * height;
    const px = x + dx * cos - dy * sin;
    const py = y + dx * sin + dy * cos;
    pos.push(px, py, faceHeight(px, py) + offset);
    triangles.push(0, i + 1, (i + 1) % sides + 1);
  }
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  patch.setIndex(triangles);
  patch.computeVertexNormals();
  return colored(patch, color);
}

function face() {
  const skin = [];
  const features = [];
  for (const sign of [-1, 1]) {
    skin.push(oval(0xf6e3d8, sign * .071, -.014, -.001, .010, .023, .013, sign * -.12));
    skin.push(oval(0xc69888, sign * .077, -.015, .007, .004, .013, .003, sign * -.12));
    const eye = sign * .0318;
    const angle = -sign * .088;
    features.push(
      onFace(0x72584e, eye, .011, .0167, .0064, .0038, angle),
      onFace(0xb8b3a7, eye, .010, .0140, .0039, .00460, angle),
      onFace(0x443b30, eye + .0011, .0101, .0047, .0039, .00530),
      onFace(0x1d2020, eye + .0011, .0106, .0027, .0030, .0059),
      onFace(0xeae8e4, eye + .0026, .0121, .00075, .00072, .0064, 0, 6),
      onFace(0x5a483d, eye + sign * .001, .031, .0165, .00265, .0028, -sign * .15),
      onFace(0x825550, sign * .0101, -.032, .0023, .0011, .0030, -sign * .07, 7),
    );
  }
  features.push(onFace(0x96675d, 0, -.057, .0184, .0036, .0025));
  features.push(onFace(0x6e473f, 0, -.058, .0162, .00095, .0030));
  return { head: join([headProfile(28, true), ...skin]), features: join(features) };
}
function hair(style) {
  const rings = [[0, .075, .087, -.006], [.19, .081, .098, -.012], [.41, .083, .100, -.011],
    [.62, .071, .087, -.012], [.80, .051, .064, -.012], [.94, .027, .034, -.011], [1, .002, .002, -.011]];
  return profile(rings, 20,
    (x, f, z, theta) => {
      const streak = .78 + .12 * Math.sin(theta * 7 + f * 2) ** 2 + .10 * f;
      return [streak, streak * .97, streak * .94];
    },
    (x, fraction, z, theta) => {
      const forward = Math.cos(theta);
      const fringe = style === 'crop' ? .069 : style === 'part' ? .057 : .043;
      const frontLine = fringe + .011 * Math.sin(theta * (style === 'part' ? 3 : 2) + .4);
      const backLine = style === 'long' ? -.077 : style === 'crop' ? -.026 : -.056;
      const edge = THREE.MathUtils.lerp(backLine, frontLine, THREE.MathUtils.smoothstep(forward, -.3, .76));
      const crown = style === 'crop' ? .122 : style === 'part' ? .138 : .134;
      const volume = style === 'part' ? 1 + .08 * Math.sin(theta + .38) * Math.sin(fraction * Math.PI) : 1;
      const y = THREE.MathUtils.lerp(edge, crown, fraction);
      const row = HEAD_RINGS.findIndex(ring => ring[0] >= y);
      if (row < 1) return [x * volume, y, z * volume];
      const [y0, w0, d0, c0] = HEAD_RINGS[row - 1];
      const [y1, w1, d1, c1] = HEAD_RINGS[row];
      const t = (y - y0) / (y1 - y0);
      const lateral = Math.sin(theta);
      const coveredX = lateral * (THREE.MathUtils.lerp(w0, w1, t) + .004);
      const coveredZ = THREE.MathUtils.lerp(c0, c1, t) + forward * (THREE.MathUtils.lerp(d0, d1, t) + .006);
      return [Math.sign(lateral) * Math.max(Math.abs(x * volume), Math.abs(coveredX)), y,
        forward > 0 ? Math.max(z * volume, coveredZ) : Math.min(z * volume, coveredZ)];
    });
}

function jacket() {
  return profile([
    [-.216, .104, .074, -.002], [-.196, .146, .086, -.009],
    [-.148, .152, .090, -.010], [-.058, .150, .097, -.005],
    [.056, .175, .113, -.001], [.151, .190, .098, .001], [.188, .163, .083, 0],
    [.215, .083, .067, .012], [.217, .050, .048, .018],
  ], 12, (x, y, z, theta, row) => {
    const seam = .91 + .09 * Math.abs(Math.cos(theta * 2));
    const light = row === 1 ? .72 : row === 0 ? .70 : row === 7 ? .86 : 1;
    return [seam * light, seam * light, seam * light];
  });
}

function backpack() {
  return profile([
    [-.195, .102, .045, 0], [-.174, .139, .060, .006], [-.110, .151, .072, 0],
    [.010, .150, .075, 0], [.114, .137, .070, .004], [.169, .116, .043, .013],
    [.187, .065, .028, .021], [.188, .009, .004, .022],
  ], 12, (x, y, z, theta, row) => {
    const binding = (row === 1 || row === 6 ? .72 : .91) - Math.abs(Math.sin(theta)) * .06;
    return [binding, binding, binding];
  });
}

function sneaker() {
  const shape = profile([
    [-.085, .029, .019, .024], [-.065, .037, .028, .029],
    [-.021, .042, .036, .037], [.033, .045, .027, .029],
    [.093, .047, .020, .022], [.127, .040, .018, .020],
    [.141, .010, .009, .019],
  ], 10, (x, level, z) => {
    const rubber = z < .018;
    return rubber ? [.62, .62, .61] : [.96, .95, .9];
  });
  return shape.rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, .009, 0);
}

function segments(rings, tone) {
  return profile(rings, 9, (x, y, z, theta, row) => {
    const value = .92 + .08 * Math.cos(theta) - (row === 0 || row === rings.length - 1 ? tone : 0);
    return [value, value, value];
  });
}

export function makeStudentGeometries() {
  const { head, features } = face();
  return {
    head, features, headMid: headProfile(10, false),
    hairCrop: hair('crop'), hairPart: hair('part'), hairLong: hair('long'),
    torso: jacket(),
    pelvis: profile([
      [-.089,.054,.052],[-.073,.097,.076],[-.050,.128,.091],
      [.012,.141,.091],[.066,.137,.084],[.083,.127,.078],
    ], 12, (_, y) => [.88 + y * .33, .89 + y * .32, .91 + y * .32]),
    collar: colored(new THREE.TorusGeometry(1, .115, 5, 18).rotateX(-Math.PI / 2), 0xece4d6),
    upper: segments([[-.575,.13,.14],[-.55,.60,.64],[-.44,.78,.81],[-.17,.90,.93],[.16,1,1],[.47,.91,.91],[.54,.67,.66],[.585,.14,.14]], .02),
    lower: segments([[-.56,.13,.14],[-.53,.55,.56],[-.40,.70,.72],[-.1,.88,.94],[.16,1,1],[.42,.95,.87],[.55,.76,.73],[.585,.14,.14]], .04),
    packBody: backpack(),
    shoes: sneaker(),
    hand: join([
      oval(0xffe5d5, 0, .003, 0, .028, .048, .019),
      oval(0xf6d7c8, .016, .011, .009, .014, .027, .010, .28),
    ]),
    glasses: join([
      ...[-1, 1].flatMap(sign => {
        const x = sign * .035;
        return [
          colored(new THREE.TorusGeometry(.017, .00155, 4, 14).scale(1.05, .72, 1).translate(x, .013, .078), 0x4a4945),
          colored(new THREE.BoxGeometry(.0025, .0026, .068).rotateY(sign * -.25).translate(sign * .060, .021, .051), 0x4a4945),
        ];
      }),
      colored(new THREE.BoxGeometry(.018, .0023, .003).translate(0, .019, .081), 0x4a4945),
    ]),
  };
}
