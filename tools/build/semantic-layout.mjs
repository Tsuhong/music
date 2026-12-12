export const layoutVersion = 2;
const step = Math.PI * (3 - Math.sqrt(5));
const separation = 32;
const round = value => Math.round(value * 100) / 100;

export function seedOf(id) {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
  return (hash >>> 0) / 4294967296;
}

export function layOut(nodes, edges, groups, old) {
  const centers = new Map();
  const grouped = groups.filter(group => group.members.length > 1);
  // Space group centers by their footprint before relaxing individual points.
  const footprint = separation * Math.sqrt(nodes.length);
  for (const [i, group] of grouped.entries()) {
    const previous = group.members.flatMap(index => {
      const point = old.get(nodes[index].id);
      return point ? [point] : [];
    });
    if (previous.length) {
      const [x, y] = previous.reduce(([sx, sy], [px, py]) =>
        [sx + px / previous.length, sy + py / previous.length], [0, 0]);
      centers.set(group.id, { x, y });
      continue;
    }
    const angle = i * step;
    const radius = i ? footprint * Math.sqrt(i / grouped.length) : 0;
    centers.set(group.id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }

  const best = new Map();
  for (const { a, b, weight } of edges) {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (old.has(nodes[from].id)) continue;
      const anchor = old.get(nodes[to].id);
      if (anchor && weight > (best.get(from)?.weight ?? 0)) best.set(from, { neighbor: to, anchor, weight });
    }
  }

  const offsets = new Map();
  let isolates = 0;
  const points = nodes.map((node, i) => {
    const anchor = old.get(node.id);
    if (anchor) return [...anchor];
    const center = centers.get(node.community);
    const neighbor = best.get(i)?.anchor;
    if (neighbor) {
      const seed = seedOf(node.id);
      const spread = center && Math.hypot(neighbor[0] - center.x, neighbor[1] - center.y) > 1;
      const angle = spread ? Math.atan2(neighbor[1] - center.y, neighbor[0] - center.x) + (seed - .5) * .8
        : seed * 2 * Math.PI;
      return [neighbor[0] + Math.cos(angle) * separation, neighbor[1] + Math.sin(angle) * separation];
    }
    if (!center) {
      if (nodes.length === 1) return [0, 0];
      const angle = isolates * step;
      const radius = footprint * 1.45 + separation * Math.sqrt(isolates++);
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    }
    const index = (offsets.get(node.community) ?? 0) + 1;
    offsets.set(node.community, index);
    const angle = index * step;
    const radius = separation * Math.sqrt(index);
    return [center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius];
  });

  const anchors = nodes.map(node => old.get(node.id));
  for (let iteration = 0; iteration < 105; iteration++) {
    const grid = new Map();
    const forces = points.map(() => [0, 0]);
    for (const [i, [x, y]] of points.entries()) {
      const gx = Math.floor(x / (2 * separation)), gy = Math.floor(y / (2 * separation));
      for (let row = gy - 1; row <= gy + 1; row++) {
        for (let col = gx - 1; col <= gx + 1; col++) {
          for (const j of grid.get(col + ',' + row) ?? []) {
            const dx = x - points[j][0], dy = y - points[j][1];
            const distance = Math.hypot(dx, dy);
            if (distance >= 2 * separation) continue;
            const amount = (2 * separation - distance) * .12;
            const fx = distance ? dx / distance * amount : amount;
            const fy = distance ? dy / distance * amount : 0;
            forces[i][0] += fx; forces[i][1] += fy;
            forces[j][0] -= fx; forces[j][1] -= fy;
          }
        }
      }
      const key = gx + ',' + gy;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(i);
    }
    for (const { a, b, weight } of edges) {
      const dx = points[b][0] - points[a][0], dy = points[b][1] - points[a][1];
      const distance = Math.hypot(dx, dy);
      if (!distance) continue;
      const sameGroup = nodes[a].community === nodes[b].community;
      const nearPrevious = best.get(a)?.neighbor === b || best.get(b)?.neighbor === a;
      const desired = nearPrevious ? 59 + 28 * (1 - weight)
        : sameGroup ? 48 + 90 * (1 - weight) : footprint * .65 + 75;
      const force = (distance - desired) * weight * (nearPrevious ? .11 : sameGroup ? .045 : .012);
      const fx = dx / distance * force, fy = dy / distance * force;
      forces[a][0] += fx; forces[a][1] += fy;
      forces[b][0] -= fx; forces[b][1] -= fy;
    }
    const cooling = 1 - .88 * iteration / 105;
    for (const [i, point] of points.entries()) {
      const anchor = anchors[i];
      const center = centers.get(nodes[i].community);
      const fx = forces[i][0] + (anchor ? (anchor[0] - point[0]) * .48 : center ? (center.x - point[0]) * .012 : 0);
      const fy = forces[i][1] + (anchor ? (anchor[1] - point[1]) * .48 : center ? (center.y - point[1]) * .012 : 0);
      const limit = cooling * (anchor ? 6 : 18);
      point[0] += Math.max(-limit, Math.min(limit, fx));
      point[1] += Math.max(-limit, Math.min(limit, fy));
    }
  }
  if (!old.size && points.length > 1) {
    // Orient a new layout along its widest axis to fit landscape viewports.
    const mean = points.reduce(([sx, sy], [x, y]) => [sx + x / points.length, sy + y / points.length], [0, 0]);
    const [xx, yy, xy] = points.reduce(([xx, yy, xy], [x, y]) => {
      const dx = x - mean[0], dy = y - mean[1];
      return [xx + dx * dx, yy + dy * dy, xy + dx * dy];
    }, [0, 0, 0]);
    const angle = -.5 * Math.atan2(2 * xy, xx - yy);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    return points.map(([x, y]) => [round(x * cos - y * sin), round(x * sin + y * cos)]);
  }
  return points.map(point => point.map(round));
}

