import { association, descriptorKey } from '../../../../shared/utils/semantic-descriptors.mjs';

export type Point = { x: number; y: number };
export type Camera = Point & { scale: number };
export type SemanticNode = Point & { id: string; label: string; albums: string[]; community: string | null };
export type SemanticEdge = [a: number, b: number, shared: number, jaccard: number, weight: number];
export type SemanticGroup = { id: string; label: string; color: number; members: number[] };
export type SemanticGraph = {
  schema: number;
  smoothing: number;
  fingerprint: string;
  nodes: SemanticNode[];
  groups: SemanticGroup[];
  edges: SemanticEdge[];
};

export const groupColors = ['blue', 'ochre', 'green', 'purple', 'rose', 'gold'];
export const normalizeSearch = descriptorKey;

export function indexGraph(graph: SemanticGraph) {
  const links: number[][] = graph.nodes.map(() => []);
  const byAlbum = new Map<string, number[]>();
  const byId = new Map(graph.nodes.map(({ id }, i) => [id, i]));
  graph.nodes.forEach((node, i) => {
    for (const id of node.albums) {
      let postings = byAlbum.get(id);
      if (!postings) byAlbum.set(id, postings = []);
      postings.push(i);
    }
  });
  graph.edges.forEach(([a, b], i) => {
    links[a].push(i);
    links[b].push(i);
  });
  return { graph, links, byId, byAlbum, groups: new Map(graph.groups.map(group => [group.id, group])) };
}

export type GraphIndex = ReturnType<typeof indexGraph>;

// Accepts any eligible album set, including a future time slice.
export function measureGraph(index: GraphIndex, eligible?: ReadonlySet<string>) {
  const { graph, byAlbum } = index;
  if (!eligible) return { counts: graph.nodes.map(node => node.albums.length), edges: graph.edges };
  const counts = graph.nodes.map(() => 0);
  const coOccurrences = graph.nodes.map(() => new Map<number, number>());
  for (const id of eligible) {
    const tags = byAlbum.get(id);
    if (!tags) continue;
    tags.forEach((a, i) => {
      counts[a]++;
      const row = coOccurrences[a];
      for (let j = i + 1; j < tags.length; j++) {
        const b = tags[j];
        row.set(b, (row.get(b) ?? 0) + 1);
      }
    });
  }
  const edges = graph.edges.map(([a, b]): SemanticEdge => {
    const shared = coOccurrences[a].get(b) ?? 0;
    const { jaccard, weight } = association(shared, counts[a], counts[b], graph.smoothing);
    return [a, b, shared, jaccard, weight];
  });
  return { counts, edges };
}

export type GraphStats = ReturnType<typeof measureGraph>;

export function matchingAlbums(index: GraphIndex, eligible: ReadonlySet<string>, selected: string[], mode: 'any' | 'all') {
  if (!selected.length) return eligible;
  const counts = new Map<string, number>();
  const tags = new Set(selected);
  for (const key of tags) {
    const node = index.byId.get(key);
    if (node === undefined) continue;
    for (const id of index.graph.nodes[node].albums) {
      if (eligible.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return new Set([...counts].filter(([, count]) => mode === 'any' || count === tags.size).map(([id]) => id));
}

export const otherEnd = ([a, b]: SemanticEdge, i: number) => a === i ? b : a;

export function focusNeighborhood(index: GraphIndex, stats: GraphStats, center: number, secondOrder: boolean) {
  // An inactive label can still be explored in the complete catalogue.
  const weights = stats.counts[center] ? stats.edges : index.graph.edges;
  const direct = new Map<number, { weight: number; edge: number }>();
  const indirect = new Map<number, { weight: number; edge: number; through: number }>();
  const visibleEdges = new Set<number>();
  for (const edge of index.links[center]) {
    const row = weights[edge];
    if (!row[2]) continue;
    direct.set(otherEnd(row, center), { weight: row[4], edge });
    visibleEdges.add(edge);
  }
  if (secondOrder) {
    for (const [through, first] of direct) {
      for (const edge of index.links[through]) {
        const row = weights[edge];
        const node = otherEnd(row, through);
        const weight = Math.min(first.weight, row[4]);
        if (node === center || direct.has(node) || weight <= (indirect.get(node)?.weight ?? 0)) continue;
        indirect.set(node, { weight, edge, through });
      }
    }
  }
  for (const { edge } of indirect.values()) visibleEdges.add(edge);

  const origin = index.graph.nodes[center];
  const points = new Map<number, Point>([[center, origin]]);
  const occupied = new Map<string, Point[]>();
  const cell = 53;
  const place = (members: typeof direct, outer: boolean) => {
    const ranked = [...members].sort((a, b) => b[1].weight - a[1].weight || a[0] - b[0]);
    const strength = ranked[0]?.[1].weight || 1;
    ranked.forEach(([id, { weight }], i) => {
      let angle = i * Math.PI * (3 - Math.sqrt(5));
      let radius = (outer ? 265 + 22 * Math.sqrt(direct.size) : 105) + 154 * (1 - weight / strength);
      for (;;) {
        const x = origin.x + radius * Math.cos(angle), y = origin.y + radius * Math.sin(angle);
        const col = Math.floor(x / cell), row = Math.floor(y / cell);
        let clear = true;
        for (let dy = -1; dy <= 1 && clear; dy++) {
          for (let dx = -1; dx <= 1 && clear; dx++) {
            clear = !(occupied.get((col + dx) + ',' + (row + dy)) ?? [])
              .some(point => Math.hypot(x - point.x, y - point.y) < cell);
          }
        }
        if (clear) {
          const key = col + ',' + row, point = { x, y };
          points.set(id, point);
          const bucket = occupied.get(key) ?? [];
          bucket.push(point);
          occupied.set(key, bucket);
          break;
        }
        angle += .6;
        radius += 9;
      }
    });
  };
  place(direct, false);
  place(indirect, true);
  return { points, visibleEdges, center };
}

export type Neighborhood = ReturnType<typeof focusNeighborhood>;

export function bounds(points: Iterable<Point>) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return Number.isFinite(left) ? { left, top, right, bottom } : { left: 0, top: 0, right: 0, bottom: 0 };
}

export type Bounds = ReturnType<typeof bounds>;

export class PointIndex {
  private cells = new Map<string, number[]>();
  private cell = 96;
  readonly bounds;

  constructor(readonly points: readonly Point[]) {
    this.bounds = bounds(points);
    points.forEach(({ x, y }, i) => {
      const key = Math.floor(x / this.cell) + ',' + Math.floor(y / this.cell);
      const entries = this.cells.get(key) ?? [];
      entries.push(i);
      this.cells.set(key, entries);
    });
  }

  visible({ left, top, right, bottom }: Bounds) {
    const minX = Math.floor(Math.max(left, this.bounds.left) / this.cell);
    const maxX = Math.floor(Math.min(right, this.bounds.right) / this.cell);
    const minY = Math.floor(Math.max(top, this.bounds.top) / this.cell);
    const maxY = Math.floor(Math.min(bottom, this.bounds.bottom) / this.cell);
    if ((maxX - minX + 1) * (maxY - minY + 1) > this.points.length * 2) {
      return this.points.flatMap(({ x, y }, i) => x >= left && x <= right && y >= top && y <= bottom ? [i] : []);
    }
    const found: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        for (const i of this.cells.get(x + ',' + y) ?? []) {
          const point = this.points[i];
          if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) found.push(i);
        }
      }
    }
    return found;
  }
}

