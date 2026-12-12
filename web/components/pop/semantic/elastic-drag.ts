import { otherEnd, type GraphIndex, type GraphStats, type Point } from './model';

type Spring = Point & { vx: number; vy: number; coupling: number };
const spring = (coupling: number): Spring => ({ x: 0, y: 0, vx: 0, vy: 0, coupling });
const stretch = .44;
const maxStretchPixels = 112;

function settle(point: Spring, targetX: number, targetY: number, step: number, rest: number) {
  const damping = .75 ** step;
  point.vx = (point.vx + (targetX - point.x) * .19 * step) * damping;
  point.vy = (point.vy + (targetY - point.y) * .19 * step) * damping;
  point.x += point.vx * step;
  point.y += point.vy * step;
  if (Math.hypot(point.x - targetX, point.y - targetY, point.vx, point.vy) >= rest) return true;
  point.x = targetX;
  point.y = targetY;
  point.vx = point.vy = 0;
  return false;
}

export class ElasticDrag {
  readonly anchor = spring(1);
  readonly offsets: ReadonlyMap<number, Spring>;
  grabbed = true;

  constructor(readonly id: number, index: GraphIndex, stats: GraphStats) {
    const linked = (stats.counts[id] ? stats.edges : index.graph.edges);
    const offsets = new Map<number, Spring>([[id, this.anchor]]);
    for (const edge of index.links[id]) {
      const row = linked[edge];
      if (!row[2]) continue;
      offsets.set(otherEnd(row, id), spring(.35 + .45 * Math.sqrt(row[4])));
    }
    this.offsets = offsets;
  }

  pull(dx: number, dy: number, scale: number): Point {
    const { x, y } = this.anchor;
    const nextX = x + dx / scale * stretch;
    const nextY = y + dy / scale * stretch;
    const length = Math.hypot(nextX, nextY);
    const factor = length ? Math.min(1, maxStretchPixels / (length * scale)) : 1;
    this.anchor.x = nextX * factor;
    this.anchor.y = nextY * factor;
    // Move the whole world, with enough stretch left to keep the anchor under the pointer.
    return { x: dx - (this.anchor.x - x) * scale, y: dy - (this.anchor.y - y) * scale };
  }

  step(elapsed: number, scale: number, reduced: boolean) {
    const step = Math.min(1.6, Math.max(.25, elapsed / (1000 / 60)));
    const rest = .09 / scale;
    let moving = false;
    if (!this.grabbed) {
      if (reduced) this.anchor.x = this.anchor.y = 0;
      else moving = settle(this.anchor, 0, 0, step, rest);
    }
    for (const [id, offset] of this.offsets) {
      if (id === this.id) continue;
      const x = this.anchor.x * offset.coupling;
      const y = this.anchor.y * offset.coupling;
      if (reduced) { offset.x = x; offset.y = y; }
      else moving = settle(offset, x, y, step, rest) || moving;
    }
    return moving;
  }
}
