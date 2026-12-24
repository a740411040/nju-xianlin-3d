import * as THREE from 'three';

const QUALITY = {
  high: { resolution: 640, distance: 180, cadence: 0.105, idle: 0.32 },
  medium: { resolution: 384, distance: 135, cadence: 0.175, idle: 0.54 },
};
const BODIES = [
  { id: 'lake', level: -0.38 },
  { id: 'canal', level: -0.29, area: new THREE.Box3(new THREE.Vector3(-142, -0.34, 367), new THREE.Vector3(325, -0.24, 521)) },
];
const EXCLUDED = new Set(['天气粒子', '步行导航']);
const UP = new THREE.Vector3(0, 1, 0);
const PROJECTION_BIAS = new THREE.Matrix4().set(
  0.5, 0, 0, 0.5,
  0, 0.5, 0, 0.5,
  0, 0, 0.5, 0.5,
  0, 0, 0, 1,
);

const VERTEX_DECLARATION = /* glsl */`
  varying vec3 campusWaterPosition;
`;
const FRAGMENT_DECLARATION = /* glsl */`
  varying vec3 campusWaterPosition;
  uniform sampler2D campusLakeMap;
  uniform sampler2D campusCanalMap;
  uniform mat4 campusLakeProjection;
  uniform mat4 campusCanalProjection;
  uniform vec2 campusReflectionStrength;
  uniform vec2 campusRipple;

  vec3 campusPlanarWater(vec3 surfaceLight, sampler2D reflectionMap, mat4 projection, float strength) {
    vec4 clip = projection * vec4(campusWaterPosition, 1.0);
    if (clip.w < 0.001) return surfaceLight;
    vec2 point = campusWaterPosition.xz;
    float wave1 = sin(dot(point, vec2(1.27, 0.73)) + campusRipple.x * 1.7);
    float wave2 = sin(dot(point, vec2(-0.73, 1.91)) - campusRipple.x * 1.1);
    float wave3 = sin(dot(point, vec2(2.39, -1.16)) + campusRipple.x * 2.6);
    vec2 wave = vec2(wave1 + 0.34 * wave3, wave2 + 0.24 * wave1);
    vec2 screenUV = clip.xy / clip.w + wave * campusRipple.y;
    float edge = min(min(screenUV.x, screenUV.y), min(1.0 - screenUV.x, 1.0 - screenUV.y));
    if (edge <= 0.001) return surfaceLight;
    vec3 sight = normalize(cameraPosition - campusWaterPosition);
    vec3 normal = normalize(vec3(wave.x * 0.021, 1.0, wave.y * 0.021));
    float grazing = 1.0 - clamp(dot(sight, normal), 0.0, 1.0);
    float fresnel = 0.12 + 0.88 * pow(grazing, 2.2);
    float weight = strength * fresnel * smoothstep(0.002, 0.052, edge);
    vec3 reflected = texture2D(reflectionMap, screenUV).rgb;
    reflected = reflected * vec3(0.82, 0.91, 0.95) + surfaceLight * 0.12;
    return mix(surfaceLight, reflected, weight);
  }
`;
const REFLECTION_BLEND = /* glsl */`
  if (campusReflectionStrength.x > 0.001 && abs(campusWaterPosition.y + 0.38) < 0.025) {
    outgoingLight = campusPlanarWater(outgoingLight, campusLakeMap, campusLakeProjection, campusReflectionStrength.x);
  } else if (campusReflectionStrength.y > 0.001 && abs(campusWaterPosition.y + 0.29) < 0.025) {
    vec2 worldXZ = campusWaterPosition.xz;
    float reach = smoothstep(-142.0, -111.0, worldXZ.x) * (1.0 - smoothstep(312.0, 325.0, worldXZ.x));
    reach *= smoothstep(367.0, 397.0, worldXZ.y) * (1.0 - smoothstep(513.0, 521.0, worldXZ.y));
    if (reach > 0.001) outgoingLight = campusPlanarWater(outgoingLight, campusCanalMap, campusCanalProjection, campusReflectionStrength.y * reach);
  }
`;

function createSurface({ id, level, area }) {
  return {
    id, level, area, boxes: [], bounds: new THREE.Box3(), target: null, texture: { value: null },
    projection: { value: new THREE.Matrix4() }, nowProjection: new THREE.Matrix4(),
    frames: 0, eligible: false, last: -Infinity, position: new THREE.Vector3(),
    rotation: new THREE.Quaternion(), resolution: [0, 0], drawCalls: 0, triangles: 0,
  };
}

function catalogWater(modelRoot, material, surfaces) {
  const meshes = [];
  const bounds = new THREE.Box3();
  const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  modelRoot.updateWorldMatrix(true, true);
  modelRoot.traverse(object => {
    if (!object.isMesh || object.material !== material) return;
    meshes.push(object);
    const pos = object.geometry.getAttribute('position');
    const index = object.geometry.index;
    if (!pos) return;
    const count = index?.count || pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (let j = 0; j < 3; j++) {
        vertices[j].fromBufferAttribute(pos, index ? index.getX(i + j) : i + j).applyMatrix4(object.matrixWorld);
      }
      for (const water of surfaces) {
        if (vertices.some(vertex => Math.abs(vertex.y - water.level) > 0.026)) continue;
        bounds.setFromPoints(vertices).expandByScalar(0.1);
        if (water.area) bounds.intersect(water.area);
        if (!bounds.isEmpty()) {
          water.boxes.push(bounds.clone());
          water.bounds.union(bounds);
        }
      }
    }
  });
  return meshes;
}

export function createLakeReflection({ scene, camera, renderer, modelRoot, M }) {
  const surfaces = BODIES.map(createSurface);
  const [lake, canal] = surfaces;
  const meshList = catalogWater(modelRoot, M.water, surfaces);
  const material = M.water;
  const originalCompile = material.onBeforeCompile;
  const originalCacheKey = material.customProgramCacheKey;
  const strength = new THREE.Vector2();
  const ripple = new THREE.Vector2(0, 0.0024);
  const uniforms = {
    campusLakeMap: lake.texture,
    campusCanalMap: canal.texture,
    campusLakeProjection: lake.projection,
    campusCanalProjection: canal.projection,
    campusReflectionStrength: { value: strength },
    campusRipple: { value: ripple },
  };
  const hook = function (shader, activeRenderer) {
    originalCompile.call(this, shader, activeRenderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERTEX_DECLARATION)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n campusWaterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT_DECLARATION)
      .replace('#include <opaque_fragment>', REFLECTION_BLEND + '\n#include <opaque_fragment>');
  };
  const key = function () { return originalCacheKey.call(this) + '|campus-planar-water-v1'; };
  const available = surfaces.some(surface => surface.boxes.length > 0);
  if (available) {
    material.onBeforeCompile = hook;
    material.customProgramCacheKey = key;
    material.needsUpdate = true;
  }

  const reflectedCamera = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  const target = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const worldToClip = new THREE.Matrix4();
  const clipPlane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const viewport = new THREE.Vector4();
  const hidden = [];
  const movedSky = [];
  let elapsed = 0;
  let lastPass = -Infinity;
  let lastWeather, lastSeason, lastHour;
  let waitUntil = 0;
  let renderActive = false;
  let disposed = false;
  let status = available ? 'idle' : 'unavailable';
  let lastError = '';
  let frames = 0;

  function configureMirror(surface) {
    const { level } = surface;
    reflectedCamera.position.set(eye.x, 2 * level - eye.y, eye.z);
    target.set(0, 0, -1).applyQuaternion(orientation).reflect(UP).add(reflectedCamera.position);
    reflectedCamera.up.copy(UP).applyQuaternion(orientation).reflect(UP);
    reflectedCamera.lookAt(target);
    reflectedCamera.near = camera.near;
    reflectedCamera.far = camera.far;
    reflectedCamera.layers.mask = camera.layers.mask;
    reflectedCamera.updateMatrixWorld();
    reflectedCamera.projectionMatrix.copy(camera.projectionMatrix);
    surface.nowProjection.copy(PROJECTION_BIAS).multiply(reflectedCamera.projectionMatrix).multiply(reflectedCamera.matrixWorldInverse);

    // Push the near plane to the water surface, leaving only the world above it in the mirror.
    clipPlane.setComponents(0, 1, 0, -level - 0.023).applyMatrix4(reflectedCamera.matrixWorldInverse);
    clip.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);
    const p = reflectedCamera.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    const denominator = clip.dot(q);
    if (!Number.isFinite(denominator) || Math.abs(denominator) < 0.00001) return false;
    clip.multiplyScalar(2 / denominator);
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1 - 0.00018;
    p[14] = clip.w;
    reflectedCamera.projectionMatrixInverse.copy(reflectedCamera.projectionMatrix).invert();
    return true;
  }

  function prepareTarget(surface, width, height) {
    if (!surface.target) {
      const canUseHDR = renderer.extensions?.has('EXT_color_buffer_float');
      surface.target = new THREE.WebGLRenderTarget(width, height, {
        type: canUseHDR ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
        depthBuffer: true,
        stencilBuffer: false,
      });
      surface.target.texture.name = `校园水体倒影 ${surface.id}`;
      surface.texture.value = surface.target.texture;
    } else if (surface.target.width !== width || surface.target.height !== height) {
      surface.target.setSize(width, height);
    }
    surface.resolution[0] = width;
    surface.resolution[1] = height;
  }

  async function prepare() {
    if (!available || disposed) return;
    // A render target uses linear output shaders. Link them asynchronously
    // before the first visit to the lakeshore to avoid a synchronous GPU stall.
    const previous = renderer.getRenderTarget();
    let pending;
    try {
      prepareTarget(lake, 64, 64);
      renderer.setRenderTarget(lake.target);
      pending = renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
    await pending;
  }

  function capture(surface, width, height) {
    if (!configureMirror(surface)) return false;
    prepareTarget(surface, width, height);
    const lastTarget = renderer.getRenderTarget();
    const lastCubeFace = renderer.getActiveCubeFace?.() || 0;
    const lastMipmapLevel = renderer.getActiveMipmapLevel?.() || 0;
    const hasViewport = Boolean(renderer.getCurrentViewport);
    if (hasViewport) renderer.getCurrentViewport(viewport);
    const xr = renderer.xr.enabled;
    const shadowUpdate = renderer.shadowMap.autoUpdate;
    const shadowNeedsUpdate = renderer.shadowMap.needsUpdate;
    const autoClear = renderer.autoClear;
    const autoClearColor = renderer.autoClearColor;
    const autoClearDepth = renderer.autoClearDepth;
    const autoClearStencil = renderer.autoClearStencil;
    renderActive = true;
    try {
      for (const object of meshList) {
        if (object.visible) hidden.push(object);
      }
      scene.traverseVisible(object => {
        if (EXCLUDED.has(object.name) && !hidden.includes(object)) hidden.push(object);
        if (object.name === '天穹' || object.name === '云穹' || object.renderOrder === -90) {
          movedSky.push([object, object.position.clone()]);
          object.position.copy(reflectedCamera.position);
          object.parent?.worldToLocal(object.position);
          object.updateMatrixWorld();
        }
      });
      for (const object of hidden) object.visible = false;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      renderer.autoClear = renderer.autoClearColor = renderer.autoClearDepth = true;
      renderer.autoClearStencil = false;
      renderer.setRenderTarget(surface.target);
      renderer.render(scene, reflectedCamera);
      surface.drawCalls = renderer.info?.render.calls || 0;
      surface.triangles = renderer.info?.render.triangles || 0;
      surface.projection.value.copy(surface.nowProjection);
      surface.position.copy(eye);
      surface.rotation.copy(orientation);
      surface.last = elapsed;
      surface.frames++;
      frames++;
      return true;
    } catch (error) {
      lastError = error.message || String(error);
      surface.last = -Infinity;
      waitUntil = elapsed + 2.5;
      return false;
    } finally {
      renderer.xr.enabled = xr;
      renderer.shadowMap.autoUpdate = shadowUpdate;
      renderer.shadowMap.needsUpdate = shadowNeedsUpdate;
      renderer.autoClear = autoClear;
      renderer.autoClearColor = autoClearColor;
      renderer.autoClearDepth = autoClearDepth;
      renderer.autoClearStencil = autoClearStencil;
      for (const object of hidden) object.visible = true;
      hidden.length = 0;
      for (const [object, position] of movedSky) {
        object.position.copy(position);
        object.updateMatrixWorld();
      }
      movedSky.length = 0;
      renderActive = false;
      renderer.setRenderTarget(lastTarget, lastCubeFace, lastMipmapLevel);
      if (hasViewport) renderer.state?.viewport?.(viewport);
    }
  }

  function update(dt, { quality = 'medium', weather = 'clear', night = 0, indoors = false, season, hour } = {}) {
    if (disposed || !available || renderActive) return;
    elapsed += THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : 0, 0, 0.25);
    const preset = QUALITY[quality];
    // A manual time jump should never leave yesterday's sky in the water.
    if (lastWeather !== weather || lastSeason !== season || Math.abs(hour - lastHour) > .2) {
      for (const surface of surfaces) surface.last = -Infinity;
    }
    lastHour = hour;
    lastWeather = weather;
    lastSeason = season;
    if (indoors || !preset || !camera.isPerspectiveCamera) {
      strength.set(0, 0);
      for (const surface of surfaces) surface.eligible = false;
      status = indoors ? 'indoors' : !preset ? 'low' : 'unsupported-camera';
      return;
    }

    camera.updateWorldMatrix(true, false);
    eye.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldQuaternion(orientation);
    worldToClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(worldToClip);
    const aspect = camera.aspect || 1;
    const width = Math.max(64, Math.round(preset.resolution * Math.min(1, aspect)));
    const height = Math.max(64, Math.round(preset.resolution / Math.max(1, aspect)));
    let next = null;
    for (const surface of surfaces) {
      const { boxes, bounds } = surface;
      surface.eligible = boxes.length > 0 && eye.y >= surface.level + 0.24 && bounds.distanceToPoint(eye) < preset.distance &&
        frustum.intersectsBox(bounds) && boxes.some(box => frustum.intersectsBox(box));
      if (!surface.eligible) continue;
      const needsMotionUpdate = surface.position.distanceToSquared(eye) > 0.09 || Math.abs(surface.rotation.dot(orientation)) < 0.99995;
      const delay = needsMotionUpdate ? 0 : preset.idle;
      const needsResize = surface.resolution[0] !== width || surface.resolution[1] !== height;
      if ((needsResize || elapsed - surface.last >= delay) && (!next || surface.last < next.last)) next = surface;
    }
    if (next && elapsed >= waitUntil && elapsed - lastPass >= preset.cadence) {
      lastPass = elapsed;
      if (capture(next, width, height)) lastError = '';
    }
    ripple.set(elapsed, weather === 'rain' ? 0.0055 : weather === 'snow' ? 0.0028 : 0.00225);
    const atmospheric = (weather === 'rain' ? 0.62 : weather === 'snow' ? 0.74 : 1) * (1 - 0.33 * THREE.MathUtils.clamp(night, 0, 1));
    for (let i = 0; i < surfaces.length; i++) {
      const surface = surfaces[i];
      const stale = surface.position.distanceToSquared(eye) > 64 || Math.abs(surface.rotation.dot(orientation)) < 0.982;
      const active = surface.eligible && !stale && elapsed - surface.last < 1.3;
      strength.setComponent(i, active ? atmospheric * (i === 0 ? 0.95 : 0.78) : 0);
    }
    status = lastError && elapsed < waitUntil ? 'retry' : surfaces.some(surface => surface.eligible) ? 'visible' : 'out-of-view';
  }

  return {
    prepare, update,
    getStats() {
      return {
        frames, status, error: lastError,
        surfaces: Object.fromEntries(surfaces.map((surface, i) => [surface.id, {
          level: surface.level, frames: surface.frames, visible: surface.eligible,
          intensity: strength.getComponent(i), size: surface.resolution.slice(),
          drawCalls: surface.drawCalls, triangles: surface.triangles,
        }])),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      strength.set(0, 0);
      for (const surface of surfaces) surface.target?.dispose();
      if (material.onBeforeCompile === hook) material.onBeforeCompile = originalCompile;
      if (material.customProgramCacheKey === key) material.customProgramCacheKey = originalCacheKey;
      if (available) material.needsUpdate = true;
      status = 'disposed';
    },
  };
}
