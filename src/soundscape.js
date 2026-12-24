const TRACKS = [
  { id: 'day', cutoff: 4400, rate: 1 },
  { id: 'night', cutoff: 3650, rate: 1 },
  { id: 'rain', cutoff: 4200, rate: 1 },
  { id: 'lake', cutoff: 2850, rate: 1 },
  { id: 'plaza', cutoff: 2900, rate: 1 },
  { id: 'step', cutoff: 2700, rate: 1 },
  { id: 'bike', cutoff: 2900, rate: 1 },
];

const saturate = n => Math.max(0, Math.min(1, n));
const clipUrl = `${import.meta.env?.BASE_URL || '/'}audio/campus.mp3`;
const lake = { x: 283, z: 416 };
const plaza = { x: -35, z: 453 };

function smooth(parameter, value, time, duration) {
  parameter.setTargetAtTime(value, time, duration);
}

function disconnect(node) {
  try { node?.disconnect(); } catch { /* Browser already released this node. */ }
}

export function createSoundscape(camera, mobility, zones) {
  let context = null;
  let master = null;
  let buffer = null;
  let request = null;
  let generation = 0;
  let enabled = false;
  let indoors = false;
  let closed = false;
  let error = '';
  let lastMixTime = -1;
  let lastX = Infinity;
  let lastZ = Infinity;
  let groundHeight = 0;
  const clips = TRACKS.map((track, index) => ({
    ...track, index, gain: null, pan: null, filter: null, next: 0, active: new Set(), level: 0,
  }));

  function init() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) throw new Error('Web Audio unavailable');
    context = new Audio({ latencyHint: 'playback' });
    master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    for (const track of clips) {
      track.gain = context.createGain();
      track.gain.gain.value = 0;
      track.filter = context.createBiquadFilter();
      track.filter.type = 'lowpass';
      track.filter.frequency.value = track.cutoff;
      track.filter.Q.value = 0.38;
      track.filter.connect(track.gain);
      if (context.createStereoPanner) {
        track.pan = context.createStereoPanner();
        track.gain.connect(track.pan);
        track.pan.connect(master);
      } else {
        track.gain.connect(master);
      }
    }
  }

  async function load() {
    const response = await fetch(clipUrl);
    if (!response.ok) throw new Error(`环境音资源 HTTP ${response.status}`);
    return context.decodeAudioData(await response.arrayBuffer());
  }

  async function setEnabled(on) {
    if (closed) return false;
    const ticket = ++generation;
    enabled = Boolean(on);
    if (!enabled) {
      if (master) smooth(master.gain, 0, context.currentTime, 0.05);
      return false;
    }
    try {
      if (!context) init();
      if (context.state !== 'running') await context.resume();
      if (closed || ticket !== generation) return enabled && Boolean(buffer);
      if (!buffer) {
        request ||= load().catch(reason => {
          request = null;
          throw reason;
        });
        const decoded = await request;
        if (closed) return false;
        buffer = decoded;
      }
      if (closed || ticket !== generation) return enabled && Boolean(buffer);
      error = '';
      if (!indoors) smooth(master.gain, 0.60, context.currentTime, 0.18);
      return true;
    } catch (reason) {
      if (ticket === generation) {
        enabled = false;
        error = reason.message || '环境音加载失败';
      }
      return false;
    }
  }

  function enqueue(track, time, rate) {
    if (track.next > time + 0.20) return;
    const offset = track.index * 10 + 0.72;
    const seconds = Math.min(8.55, buffer.duration - offset - 0.40);
    if (seconds < 1) return;
    const crossfade = 0.63;
    const start = Math.max(time + 0.025, track.next);
    const length = seconds / rate;
    const ending = start + length;
    const source = context.createBufferSource();
    const fade = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(fade);
    fade.connect(track.filter);
    fade.gain.setValueAtTime(0, start);
    fade.gain.linearRampToValueAtTime(1, start + crossfade);
    fade.gain.setValueAtTime(1, ending - crossfade);
    fade.gain.linearRampToValueAtTime(0, ending);
    source.start(start, offset, seconds);
    track.next = ending - crossfade;
    track.active.add(source);
    source.onended = () => {
      track.active.delete(source);
      disconnect(source);
      disconnect(fade);
    };
  }

  function update({ hour, weather, season, mode, speed, indoors: inRoom, night }) {
    const roomChanged = inRoom !== indoors;
    indoors = inRoom;
    if (!context || !master || closed) return;
    const time = context.currentTime;
    if (roomChanged) smooth(master.gain, enabled && buffer && !indoors ? 0.60 : 0, time, 0.07);
    if (!enabled || !buffer || indoors || time - lastMixTime < 0.075) return;
    lastMixTime = time;

    const { x, y, z } = camera.position;
    if (Math.hypot(x - lastX, z - lastZ) > 4) {
      groundHeight = mobility.ground(x, z);
      lastX = x;
      lastZ = z;
    }
    const height = Math.max(0, y - groundHeight);
    const heightGain = Math.max(0.10, 1 - height / 139);
    const lakeProximity = saturate(1 - Math.hypot(x - lake.x, z - lake.z) / 112);
    let crowdProximity = 0;
    let nearest = plaza;
    for (const zone of zones) {
      if (!['jingwen', 'eryuan', 'duxia', 'canteen456'].includes(zone.id)) continue;
      const proximity = saturate(1 - Math.hypot(x - zone.x, z - zone.z) / 72);
      if (proximity <= crowdProximity) continue;
      crowdProximity = proximity;
      nearest = zone;
    }
    const dark = Math.max(night ?? 0, hour < 5.5 || hour >= 21.5 ? 0.91 : 0);
    const drizzle = weather === 'rain';
    const snowy = weather === 'snow';
    const gait = Math.abs(Number(speed) || 0);
    const mix = [
      (1 - dark) * (drizzle || snowy ? 0.17 : season === 'winter' ? 0.44 : 1) * (0.1 + 0.02 * Math.sin(time * 0.21)),
      0.10 * dark * (drizzle || snowy || season === 'winter' ? 0.28 : 1),
      drizzle ? 0.16 : 0,
      0.19 * lakeProximity * lakeProximity,
      0.17 * crowdProximity * crowdProximity * (1 - dark * 0.88) * (drizzle ? 0.54 : 1),
      mode === 'walk' && gait > 0.16 ? 0.26 * saturate(gait / 1.7) : 0,
      mode === 'bike' && gait > 0.24 ? 0.23 * saturate(gait / 5.2) : 0,
    ];
    const matrix = camera.matrixWorld.elements;
    for (const track of clips) {
      const { index } = track;
      const emission = index === 3 ? lake : index === 4 ? nearest : null;
      const dx = emission ? emission.x - x : 0;
      const dz = emission ? emission.z - z : 0;
      if (track.pan) {
        const horizontal = Math.hypot(dx, dz);
        const pan = horizontal > 0.01 ? (matrix[0] * dx + matrix[2] * dz) / horizontal : index === 0 ? Math.sin(time * 0.18) * 0.34 : 0;
        smooth(track.pan.pan, pan * 0.74, time, 0.16);
      }
      track.level = mix[index] * (index >= 5 ? 1 : heightGain);
      smooth(track.gain.gain, track.level, time, index >= 5 ? 0.12 : 0.35);
      smooth(track.filter.frequency, track.cutoff * (index >= 5 ? (snowy ? 0.62 : 1) : 0.6 + 0.4 * heightGain), time, 0.3);
      if (track.level >= 0.002) {
        const rate = index === 5 ? 0.78 + 0.40 * saturate(gait / 2.2) : index === 6 ? 0.84 + 0.34 * saturate(gait / 8) : track.rate;
        enqueue(track, time, rate);
      }
    }
  }

  function dispose() {
    if (closed) return;
    closed = true;
    generation++;
    enabled = false;
    if (!context) return;
    for (const track of clips) {
      for (const source of track.active) {
        try { source.stop(); } catch { /* Source has ended. */ }
      }
      track.active.clear();
      disconnect(track.filter);
      disconnect(track.gain);
      disconnect(track.pan);
    }
    disconnect(master);
    buffer = null;
    context.close().catch(() => {});
  }

  return {
    setEnabled, update, dispose,
    stats() {
      return {
        enabled, ready: Boolean(buffer), muted: indoors || !enabled,
        context: context?.state || 'idle', error,
        sources: clips.reduce((count, clip) => count + clip.active.size, 0),
      };
    },
  };
}
