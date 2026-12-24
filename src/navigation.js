import * as THREE from 'three';

const MOVE_MODES = new Set(['walk', 'bike']);
const SURFACE_STEP = 0.72;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const validPoint = (point) => point?.length === 2 && point.every(Number.isFinite);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function routeSegments(points) {
  const segments = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = distance(a, b);
    if (length < 0.01) continue;
    segments.push({ a, b, length, start: total, tx: (b[0] - a[0]) / length, tz: (b[1] - a[1]) / length });
    total += length;
  }
  return { segments, total };
}

const pointAt = (segment, offset) => [segment.a[0] + segment.tx * offset, segment.a[1] + segment.tz * offset];

function groundGuide(group, ground) {
  const layers = [
    { width: 0.53, height: 0.070, color: 0x39e5b6, opacity: 0.15 },
    { width: 0.20, height: 0.085, color: 0xc5fff4, opacity: 0.86 },
    { width: 0.13, height: 0.100, color: 0x10dbc5, opacity: 0.94 },
  ];
  let clips = [];

  function clear() {
    for (const mesh of group.children.slice()) {
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    clips = [];
  }

  function mesh(positions, color, opacity, order) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false });
    const object = new THREE.Mesh(geo, mat);
    object.renderOrder = order;
    group.add(object);
    return object;
  }

  function setRoute(path) {
    clear();
    const samples = [];
    const { segments, total } = path;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const steps = Math.ceil(segment.length / SURFACE_STEP);
      for (let j = 0; j < steps; j++) {
        const offset = segment.length * j / steps;
        const previous = !j && i > 0 ? segments[i - 1] : segment;
        const nx = previous.tz + segment.tz, nz = -previous.tx - segment.tx;
        const n = Math.max(1.22, Math.hypot(nx, nz));
        samples.push({ point: pointAt(segment, offset), nx: nx / n, nz: nz / n, along: segment.start + offset });
      }
    }
    const last = segments.at(-1);
    if (last) samples.push({ point: last.b, nx: last.tz, nz: -last.tx, along: total });

    const along = samples.slice(1).map((sample) => sample.along);
    for (const [index, layer] of layers.entries()) {
      const positions = [];
      let previous;
      for (const sample of samples) {
        const edge = (side) => {
          const x = sample.point[0] + sample.nx * side * layer.width;
          const z = sample.point[1] + sample.nz * side * layer.width;
          return [x, ground(x, z) + layer.height, z];
        };
        const left = edge(-1), right = edge(1);
        if (previous) positions.push(...previous[0], ...previous[1], ...right, ...previous[0], ...right, ...left);
        previous = [left, right];
      }
      if (positions.length) clips.push({ object: mesh(positions, layer.color, layer.opacity, 6 + index), along, stride: 6, cursor: 0 });
    }

    const arrows = [];
    const arrowEnds = [];
    const shoulders = [
      [[-0.41, -0.28], [-0.34, -0.39], [0, 0.06], [0, 0.29]],
      [[0, 0.29], [0, 0.06], [0.34, -0.39], [0.41, -0.28]],
    ];
    let index = 0;
    for (let step = 3.6; step < total - 1.4; step += 5.2) {
      while (segments[index].start + segments[index].length < step) index++;
      const segment = segments[index];
      const center = pointAt(segment, step - segment.start);
      for (const shoulder of shoulders) {
        const [a, b, c, d] = shoulder.map(([side, forward]) => {
          const x = center[0] + segment.tz * side + segment.tx * forward;
          const z = center[1] - segment.tx * side + segment.tz * forward;
          return [x, ground(x, z) + 0.118, z];
        });
        arrows.push(...a, ...b, ...c, ...a, ...c, ...d);
      }
      arrowEnds.push(step + 0.38);
    }
    if (arrows.length) clips.push({ object: mesh(arrows, 0xe6fff6, 0.96, 9), along: arrowEnds, stride: 12, cursor: 0 });

    const [x, z] = path.end;
    const ring = [];
    const ringPoint = (angle, radius) => {
      const px = x + Math.cos(angle) * radius, pz = z + Math.sin(angle) * radius;
      return [px, ground(px, pz) + 0.13, pz];
    };
    for (let i = 0; i < 30; i++) {
      const a = i * Math.PI / 15, b = (i + 1) * Math.PI / 15;
      const innerA = ringPoint(a, 0.54), innerB = ringPoint(b, 0.54);
      const outerA = ringPoint(a, 0.65), outerB = ringPoint(b, 0.65);
      ring.push(...innerA, ...outerA, ...outerB, ...innerA, ...outerB, ...innerB);
    }
    mesh(ring, 0xc2fff1, 0.94, 9);

    const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.18),
      new THREE.MeshBasicMaterial({ color: 0x8effe3, toneMapped: false }));
    pin.scale.y = 1.65;
    pin.position.set(x, ground(x, z) + 0.69, z);
    group.add(pin);
  }

  function clip(progress) {
    for (const item of clips) {
      while (item.cursor < item.along.length && item.along[item.cursor] < progress) item.cursor++;
      item.object.geometry.setDrawRange(item.cursor * item.stride, (item.along.length - item.cursor) * item.stride);
    }
  }

  return { setRoute, clip, clear };
}

export function createNavigation({ scene, data, mobility, trunks = [] }) {
  const group = new THREE.Group();
  group.name = '步行导航';
  scene.add(group);
  const guide = groundGuide(group, mobility.ground);
  let worker = null;
  let fallback = null;
  let inFlight = null;
  let latest = null;
  let queued = null;
  let serial = 0;
  let disposed = false;

  let target = null;
  let path = null;
  let status = 'idle';
  let progress = 0;
  let segmentIndex = 0;
  let offRoute = 0;
  let cooldown = 0;
  let lastPosition = null;

  function clearPath() {
    guide.clear();
    path = null;
    progress = 0;
    segmentIndex = 0;
    offRoute = 0;
  }

  function complete(id, points) {
    if (inFlight?.id !== id) return;
    const job = inFlight;
    inFlight = null;
    let success = false;
    if (latest === job && !disposed) {
      latest = null;
      clearPath();
      success = Array.isArray(points) && points.length > 0 && points.every(validPoint);
      if (success) {
        path = { ...routeSegments(points), end: points.at(-1) };
        status = 'following';
        guide.setRoute(path);
      } else {
        status = 'unreachable';
      }
    }
    job.resolve(success);
    pump();
  }

  function failWorker() {
    if (!worker) return;
    worker.terminate();
    worker = null;
    if (inFlight === latest && !queued) queued = inFlight;
    inFlight = null;
    pump();
  }

  function pump() {
    if (inFlight || !queued || disposed) return;
    const job = queued;
    inFlight = job;
    queued = null;
    if (worker) {
      try {
        worker.postMessage({ type: 'route', id: job.id, from: job.from, to: job.goal.to, mode: job.goal.mode });
      } catch {
        failWorker();
      }
      return;
    }
    fallback = setTimeout(() => {
      fallback = null;
      let points = [];
      if (latest === job && !disposed) {
        try {
          points = mobility.route(job.from, job.goal.to, job.goal.mode);
        } catch {
          // The UI uses the same unreachable state when no route can be computed.
        }
      }
      complete(job.id, points);
    }, 0);
  }

  if (typeof Worker !== 'undefined') {
    try {
      const instance = new Worker(new URL('./routing.worker.js', import.meta.url), { type: 'module' });
      worker = instance;
      instance.addEventListener('message', ({ data: message }) => {
        if (worker !== instance) return;
        if (message.type === 'result') complete(message.id, message.points);
        else if (message.type === 'error') failWorker();
      });
      const onFailure = (event) => {
        if (worker !== instance) return;
        event.preventDefault?.();
        failWorker();
      };
      instance.addEventListener('error', onFailure);
      instance.addEventListener('messageerror', onFailure);
      instance.postMessage({ type: 'init', data, trunks });
    } catch {
      failWorker();
    }
  }

  function plan(from, goal, keepPath) {
    latest?.resolve(false);
    target = goal;
    if (!keepPath) clearPath();
    status = 'planning';
    lastPosition = from.slice();
    const promise = new Promise((resolve) => {
      latest = { id: ++serial, from: from.slice(), goal, resolve };
      queued = latest;
    });
    pump();
    return promise;
  }

  function start(from, to, mode, name = '') {
    if (disposed || !validPoint(from) || !validPoint(to) || !MOVE_MODES.has(mode)) return Promise.resolve(false);
    cooldown = 0;
    return plan(from, { to: to.slice(), mode, name: String(name) }, false);
  }

  function cancel() {
    latest?.resolve(false);
    latest = null;
    queued = null;
    target = null;
    lastPosition = null;
    cooldown = 0;
    status = 'idle';
    clearPath();
  }

  function advance(point, moved) {
    const limit = progress + Math.max(26, moved * 1.7 + 10);
    let nearestDistance = Infinity;
    let nearest = progress;
    for (let i = Math.max(0, segmentIndex - 1); i < path.segments.length; i++) {
      const s = path.segments[i];
      if (s.start > limit) break;
      const offset = clamp((point[0] - s.a[0]) * s.tx + (point[1] - s.a[1]) * s.tz,
        Math.max(0, progress - 3 - s.start), Math.min(s.length, limit - s.start));
      if (offset > s.length) continue;
      const gap = distance(point, pointAt(s, offset));
      if (gap < nearestDistance - 0.005) {
        nearestDistance = gap;
        nearest = s.start + offset;
      }
    }
    if (nearestDistance < (target.mode === 'bike' ? 7.5 : 6)) {
      progress = Math.max(progress, nearest);
      while (segmentIndex + 1 < path.segments.length && path.segments[segmentIndex + 1].start <= progress) segmentIndex++;
      guide.clip(progress);
    }
    return nearestDistance;
  }

  function update(x, z, mode, dt) {
    if (disposed || !target || !MOVE_MODES.has(mode) || !Number.isFinite(x) || !Number.isFinite(z)) return;
    if (status === 'arrived') return;
    const point = [x, z];
    if (mode !== target.mode) {
      cooldown = 0;
      plan(point, { ...target, mode }, false);
      return;
    }
    const elapsed = Number.isFinite(dt) ? clamp(dt, 0, 0.3) : 0;
    const moved = lastPosition ? distance(point, lastPosition) : 0;
    lastPosition = point;
    cooldown = Math.max(0, cooldown - elapsed);
    if (!path) return;
    const gap = path.segments.length ? advance(point, moved) : distance(point, path.end);
    const arrivalRadius = mode === 'bike' ? 3.25 : 2.0;
    if (status === 'following' && distance(point, path.end) <= arrivalRadius && path.total - progress <= 5.5 &&
      (mobility.canTraverse?.(point, path.end, mode) ?? true)) {
      clearPath();
      status = 'arrived';
      return;
    }
    if (status !== 'following') return;
    offRoute = gap > (mode === 'bike' ? 11 : 8) ? offRoute + elapsed : 0;
    if (offRoute >= 0.9 && cooldown === 0) {
      offRoute = 0;
      cooldown = 3;
      plan(point, target, true);
    }
  }

  function getState() {
    const segment = path?.segments[segmentIndex];
    const points = segment
      ? [pointAt(segment, progress - segment.start), ...path.segments.slice(segmentIndex).map((s) => s.b.slice())]
      : path ? [path.end.slice()] : [];
    return {
      status, points, remaining: path ? Math.max(0, path.total - progress) : 0,
      next: points[1] ?? points[0] ?? null, name: target?.name ?? '', mode: target?.mode ?? null,
      destination: target?.to.slice() ?? null, end: path?.end.slice() ?? null,
    };
  }

  function dispose() {
    cancel();
    disposed = true;
    worker?.terminate();
    worker = null;
    inFlight = null;
    if (fallback !== null) clearTimeout(fallback);
    scene.remove(group);
  }

  return { start, cancel, update, getState, dispose };
}
