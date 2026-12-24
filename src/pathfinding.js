class MinHeap {
  items = [];

  push(item) {
    let index = this.items.length;
    this.items.push(item);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.items[parent].priority <= item.priority) break;
      this.items[index] = this.items[parent];
      index = parent;
    }
    this.items[index] = item;
  }

  pop() {
    const first = this.items[0];
    const tail = this.items.pop();
    if (!this.items.length) return first;
    let index = 0;
    while (index * 2 + 1 < this.items.length) {
      let child = index * 2 + 1;
      if (this.items[child + 1]?.priority < this.items[child].priority) child++;
      if (this.items[child].priority >= tail.priority) break;
      this.items[index] = this.items[child];
      index = child;
    }
    this.items[index] = tail;
    return first;
  }
}

const directions = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

export function createRouteGrid(bounds, spacing, costAt, segmentCost) {
  const [minX, minZ, maxX, maxZ] = bounds;
  const width = Math.ceil((maxX - minX) / spacing) + 1;
  const depth = Math.ceil((maxZ - minZ) / spacing) + 1;
  const count = width * depth;
  const travelCosts = new Float32Array(count);
  const probed = new Uint8Array(count);
  const openEdges = new Uint8Array(count);
  const costSoFar = new Float32Array(count);
  const parent = new Int32Array(count);
  const visited = new Uint32Array(count);
  let run = 0;

  const point = (id) => [minX + (id % width) * spacing, minZ + Math.floor(id / width) * spacing];

  function nodeCost(id, x, z) {
    if (travelCosts[id] === 0) travelCosts[id] = costAt(x, z) || -1;
    return travelCosts[id];
  }

  function connectors(endpoint) {
    const ix = Math.round((endpoint[0] - minX) / spacing);
    const iz = Math.round((endpoint[1] - minZ) / spacing);
    const nearby = [];
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const column = ix + dx, row = iz + dz;
        if (column < 0 || row < 0 || column >= width || row >= depth) continue;
        const id = column + row * width;
        const candidate = point(id);
        if (nodeCost(id, ...candidate) < 0) continue;
        const cost = segmentCost(endpoint, candidate);
        if (Number.isFinite(cost)) nearby.push({ id, cost });
      }
    }
    return nearby;
  }

  function simplify(points) {
    const result = [points[0]];
    let start = 0;
    while (start < points.length - 1) {
      let best = start + 1;
      let originalCost = 0;
      for (let end = start + 1; end < points.length && end <= start + 13; end++) {
        originalCost += segmentCost(points[end - 1], points[end]);
        const shortcutCost = segmentCost(points[start], points[end]);
        if (Number.isFinite(shortcutCost) && shortcutCost <= originalCost * 1.055 + 0.2) best = end;
      }
      result.push(points[best]);
      start = best;
    }
    return result;
  }

  return function findRoute(from, to) {
    if (Math.hypot(from[0] - to[0], from[1] - to[1]) < 12 && Number.isFinite(segmentCost(from, to))) return [from, to];
    const starts = connectors(from);
    const goals = new Map(connectors(to).map(({ id, cost }) => [id, cost]));
    if (!starts.length || !goals.size) return [];

    const queue = new MinHeap();
    run++;
    const push = (id, previous, cost, x, z) => {
      if (visited[id] === run && cost >= costSoFar[id] - 0.001) return;
      visited[id] = run;
      costSoFar[id] = cost;
      parent[id] = previous;
      const priority = cost + Math.hypot(x - to[0], z - to[1]) * 1.36;
      queue.push({ id, priority, cost });
    };
    for (const { id, cost } of starts) push(id, -1, cost, ...point(id));

    while (queue.items.length) {
      const { id, cost, reached } = queue.pop();
      if (id === -1) {
        const result = [to];
        for (let previous = reached; previous !== -1; previous = parent[previous]) result.push(point(previous));
        result.push(from);
        return simplify(result.reverse());
      }
      if (cost > costSoFar[id] + 0.001) continue;
      if (goals.has(id)) {
        queue.push({ id: -1, reached: id, priority: cost + goals.get(id) });
      }
      const ix = id % width, iz = Math.floor(id / width);
      const x = minX + ix * spacing, z = minZ + iz * spacing;
      const currentCost = nodeCost(id, x, z);
      for (let dir = 0; dir < directions.length; dir++) {
        const [dx, dz] = directions[dir];
        if (ix + dx < 0 || ix + dx >= width || iz + dz < 0 || iz + dz >= depth) continue;
        const next = id + dx + dz * width;
        const nx = x + dx * spacing, nz = z + dz * spacing;
        const nextCost = nodeCost(next, nx, nz);
        if (nextCost < 0) continue;
        const distance = dx && dz ? spacing * Math.SQRT2 : spacing;
        const arrival = cost + distance * (currentCost + nextCost) * 0.5;
        if (visited[next] === run && arrival >= costSoFar[next] - 0.001) continue;
        const bit = 1 << dir;
        if (!(probed[id] & bit)) {
          const opposite = 1 << ((dir + 4) % directions.length);
          probed[id] |= bit;
          probed[next] |= opposite;
          if (Number.isFinite(segmentCost([x, z], [nx, nz]))) {
            openEdges[id] |= bit;
            openEdges[next] |= opposite;
          }
        }
        if (openEdges[id] & bit) push(next, id, arrival, nx, nz);
      }
    }
    return [];
  };
}
