import { createMobility } from './mobility.js';
import { TerrainSampler } from './utils.js';

let mobility;

self.addEventListener('message', ({ data: request }) => {
  try {
    if (request.type === 'init') {
      mobility = createMobility({ data: request.data, trunks: request.trunks, sampler: new TerrainSampler(request.data.terrain, request.data.landmarks?.observatory) });
    } else if (request.type === 'route') {
      const points = mobility.route(request.from, request.to, request.mode);
      self.postMessage({ type: 'result', id: request.id, points });
    }
  } catch {
    self.postMessage({ type: 'error', id: request.id });
  }
});
