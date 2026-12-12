import { bounds, groupColors, PointIndex, type Bounds, type Camera, type GraphIndex, type GraphStats, type Neighborhood, type Point } from './model';
import { ElasticDrag } from './elastic-drag';

export type Scene = {
  stats: GraphStats;
  selected: ReadonlySet<number>;
  neighborhood: Neighborhood | null;
  cluster: string | null;
  density: number;
  colors: boolean;
  labels: boolean;
  combo: boolean;
};

type Box = { x: number; y: number; w: number; h: number };
type Dot = Point & { id: number; r: number; color: string; alpha: number; priority: number };
const empty = new Set<number>();
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
const smooth = (t: number) => 1 - (1 - t) ** 3;
const blend = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = <T extends Point>(a: T, b: T, t: number) => ({ x: blend(a.x, b.x, t), y: blend(a.y, b.y, t) });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

class LabelSpace {
  private cells = new Map<string, Box[]>();

  private keys({ x, y, w, h }: Box) {
    const keys: string[] = [];
    for (let row = Math.floor(y / 36); row <= Math.floor((y + h) / 36); row++) {
      for (let col = Math.floor(x / 96); col <= Math.floor((x + w) / 96); col++) keys.push(col + ',' + row);
    }
    return keys;
  }

  occupy(box: Box, guarded = true) {
    const keys = this.keys(box);
    if (guarded && keys.some(key => this.cells.get(key)?.some(other =>
      other.x < box.x + box.w && box.x < other.x + other.w
      && other.y < box.y + box.h && box.y < other.y + other.h))) return false;
    for (const key of keys) {
      const cell = this.cells.get(key) ?? [];
      cell.push(box);
      this.cells.set(key, cell);
    }
    return true;
  }
}

export class Viewport {
  private ctx: CanvasRenderingContext2D;
  private readonly base: PointIndex;
  private baseForView: readonly Point[];
  private index: PointIndex;
  private positions: readonly Point[];
  private layout: ReadonlyMap<number, Point> | null = null;
  private motion: { start: number; from: Map<number, Point> } | null = null;
  private frame = 0;
  private size = { w: 0, h: 0, dpr: 1 };
  private scene: Scene;
  private rank: number[] = [];
  private rankedEdges: number[] = [];
  private hovered: number | null = null;
  private hoveredPoint: Point | null = null;
  private hoverEdges: ReadonlySet<number> = empty;
  private hoverNodes: ReadonlySet<number> = empty;
  private flash: { id: number; until: number } | null = null;
  private flight: { start: number; from: Camera; to: Camera } | null = null;
  private elastic: ElasticDrag | null = null;
  private elasticFrame = 0;
  private camera: Camera = { x: 0, y: 0, scale: 1 };
  private fitScale = 1;
  private trackingFit = true;
  private resizeObserver: ResizeObserver;
  private readonly reduce = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly colors;
  private readonly maxCount;
  private readonly representatives;
  private readonly font;
  private readonly text;
  private readonly neutral;
  private readonly fontSizes = new Map<string, number>();

  constructor(private canvas: HTMLCanvasElement, readonly data: GraphIndex, scene: Scene,
    private onFrame: (zoom: number, hovered: number | null, point: Point | null) => void) {
    this.ctx = canvas.getContext('2d', { alpha: true })!;
    this.base = this.index = new PointIndex(data.graph.nodes);
    this.positions = data.graph.nodes;
    this.baseForView = data.graph.nodes;
    this.scene = scene;
    this.maxCount = data.graph.nodes.reduce((max, node) => Math.max(max, node.albums.length), 1);
    this.representatives = new Set(data.graph.groups.map(({ members }) => members.reduce((best, i) =>
      data.graph.nodes[i].albums.length > data.graph.nodes[best].albums.length ? i : best)));
    const style = getComputedStyle(canvas);
    this.colors = groupColors.map(name => style.getPropertyValue('--chart-' + name).trim());
    this.font = style.getPropertyValue('--font-text').trim();
    this.text = style.getPropertyValue('--text-emphasis').trim();
    this.neutral = style.getPropertyValue('--chart-gold').trim();
    this.sortEdges();
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas);
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  destroy() {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.resize);
    cancelAnimationFrame(this.frame);
  }

  private resize = () => {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (w === this.size.w && h === this.size.h && dpr === this.size.dpr) return;
    this.size = { w, h, dpr };
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const fitted = this.fitCamera(bounds(this.baseForView), this.available(null, false), 4, true);
    this.fitScale = fitted.scale;
    if (this.trackingFit) this.camera = fitted;
    this.drawSoon();
  };

  private sortEdges() {
    const edges = this.scene.stats.edges;
    this.rank = new Array(edges.length);
    const ranked = edges.flatMap((edge, i) => edge[2] ? [i] : []);
    ranked.sort((a, b) => edges[b][4] - edges[a][4] || a - b);
    ranked.forEach((edge, i) => { this.rank[edge] = i; });
    this.rankedEdges = ranked;
  }

  update(scene: Scene, override: readonly Point[] | null) {
    const target = scene.neighborhood?.points ?? null;
    const newBase = override ?? this.data.graph.nodes;
    const previousBase = this.baseForView;
    const newLayout = target !== this.layout || newBase !== previousBase;
    if (scene.stats.edges !== this.scene.stats.edges) this.sortAfter(scene);
    this.scene = scene;
    if (newLayout) {
      this.clearElastic();
      const moving = target?.size || this.layout?.size || 0;
      const from = new Map<number, Point>();
      if (!this.reduce.matches && (moving || previousBase !== newBase)) {
        const ids = previousBase !== newBase
          ? this.data.graph.nodes.keys() : new Set([...(target?.keys() ?? []), ...(this.layout?.keys() ?? []), ...(this.motion?.from.keys() ?? [])]);
        for (const i of ids) from.set(i, this.currentPoint(i, performance.now()));
      }
      this.baseForView = newBase;
      this.positions = target ? newBase.map((point, i) => target.get(i) ?? point) : newBase;
      this.index = this.positions === this.data.graph.nodes ? this.base : new PointIndex(this.positions);
      this.layout = target;
      this.motion = from.size ? { from, start: performance.now() } : null;
    }
    this.updateHoverLinks();
    this.drawSoon();
  }

  private sortAfter(scene: Scene) {
    this.scene = scene;
    this.sortEdges();
  }

  getCamera() { return { ...this.camera }; }

  private box() {
    return { x: 0, y: 0, w: this.size.w, h: this.size.h };
  }

  available(panel: HTMLElement | null, includeContext = true) {
    const box = this.box();
    const space = this.canvas.getBoundingClientRect();
    const toolbar = this.canvas.parentElement?.querySelector(includeContext ? '.semanticTop' : '.semanticStats')?.getBoundingClientRect();
    const y = toolbar ? Math.min(box.h * .45, toolbar.bottom - space.top + 10) : 0;
    const bottom = Math.max(y + 1, box.h - 55);
    const panelBox = panel?.getBoundingClientRect();
    if (!panelBox) return { ...box, y, h: bottom - y };
    if (panelBox.width > space.width * .65) return { ...box, y, h: Math.max(45, Math.min(bottom, panelBox.top - space.top - 10) - y) };
    return { ...box, y, h: bottom - y, w: Math.max(120, panelBox.left - space.left) };
  }

  private fitCamera(area: Bounds, box: Box, maximum = 2.35, overview = false): Camera {
    const margin = overview ? Math.min(28, box.w * .065, box.h * .09) : Math.min(62, box.w * .105, box.h * .17);
    const minimumSpan = overview ? 110 : 60;
    const scale = Math.min(maximum, Math.max(1, box.w - 2 * margin) / Math.max(minimumSpan, area.right - area.left),
      Math.max(1, box.h - 2 * margin) / Math.max(minimumSpan, area.bottom - area.top));
    return this.centered({ x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 }, scale, box);
  }

  private centered(point: Point, scale: number, box: Box): Camera {
    return {
      x: point.x + (this.size.w / 2 - box.x - box.w / 2) / scale,
      y: point.y + (this.size.h / 2 - box.y - box.h / 2) / scale,
      scale,
    };
  }

  flyTo(camera: Camera, trackingFit = false) {
    this.clearElastic();
    this.trackingFit = trackingFit;
    if (this.reduce.matches) {
      this.camera = camera;
      this.flight = null;
    } else {
      this.flight = { start: performance.now(), from: this.getCamera(), to: camera };
    }
    this.drawSoon();
  }

  fit() {
    const fitted = this.fitCamera(bounds(this.baseForView), this.available(null), 4, true);
    this.fitScale = fitted.scale;
    this.flyTo(fitted, true);
  }

  showCluster(points: Iterable<Point>, panel: HTMLElement | null) {
    this.flyTo(this.fitCamera(bounds(points), this.available(panel)));
  }

  showFocus(focus: Neighborhood, panel: HTMLElement | null) {
    const box = this.available(panel);
    const center = focus.points.get(focus.center)!;
    const area = bounds(focus.points.values());
    const width = 2 * Math.max(center.x - area.left, area.right - center.x);
    const height = 2 * Math.max(center.y - area.top, area.bottom - center.y);
    const scale = Math.min(1.35, Math.max(1, box.w - 76) / Math.max(60, width),
      Math.max(1, box.h - 70) / Math.max(60, height));
    this.flyTo(this.centered(center, scale, box));
  }

  locate(id: number, panel: HTMLElement | null) {
    const scale = Math.max(this.camera.scale, Math.min(1.65, this.fitScale * 2.4));
    const point = this.positions[id];
    const available = this.available(panel);
    this.flyTo(this.centered(point, scale, available));
    this.flash = { id, until: performance.now() + (this.reduce.matches ? 1200 : 1550) };
    if (this.reduce.matches) window.setTimeout(() => this.drawSoon(), 1200);
  }

  ensureVisible(id: number, panel: HTMLElement | null) {
    const box = this.available(panel);
    const point = this.project(this.positions[id]);
    if (point.x < 30 || point.x > box.w - 42 || point.y < box.y + 14 || point.y > box.y + box.h - 18) {
      this.flyTo(this.centered(this.positions[id], this.camera.scale, box));
    }
  }

  zoom(factor: number, at: Point = { x: this.size.w / 2, y: this.size.h / 2 }, after = at) {
    this.flight = null;
    this.trackingFit = false;
    const point = this.world(at);
    const scale = clamp(this.camera.scale * factor, this.fitScale * .25, Math.max(this.fitScale * 3, 12));
    this.camera = {
      x: point.x - (after.x - this.size.w / 2) / scale,
      y: point.y - (after.y - this.size.h / 2) / scale,
      scale,
    };
    this.drawSoon();
  }

  pan(dx: number, dy: number) {
    this.flight = null;
    this.trackingFit = false;
    this.camera.x -= dx / this.camera.scale;
    this.camera.y -= dy / this.camera.scale;
    this.drawSoon();
  }

  startNodeDrag(id: number) {
    this.clearElastic();
    this.elastic = new ElasticDrag(id, this.data, this.scene.stats);
    this.elasticFrame = performance.now();
  }

  dragNode(dx: number, dy: number) {
    if (!this.elastic?.grabbed) { this.pan(dx, dy); return; }
    const shift = this.elastic.pull(dx, dy, this.camera.scale);
    this.pan(shift.x, shift.y);
  }

  releaseNode() {
    if (!this.elastic?.grabbed) return;
    this.elastic.grabbed = false;
    this.elasticFrame = performance.now();
    this.drawSoon();
  }

  private clearElastic() {
    if (!this.elastic) return;
    this.camera.x -= this.elastic.anchor.x;
    this.camera.y -= this.elastic.anchor.y;
    this.elastic = null;
  }

  private advanceElastic(now: number) {
    const elastic = this.elastic;
    if (!elastic) return false;
    const { x, y } = elastic.anchor;
    const moving = elastic.step(now - this.elasticFrame, this.camera.scale, this.reduce.matches);
    this.elasticFrame = now;
    if (!elastic.grabbed) {
      // As the spring recovers, distant nodes catch up while the dragged node holds its position.
      this.camera.x += elastic.anchor.x - x;
      this.camera.y += elastic.anchor.y - y;
      if (!moving) this.elastic = null;
    }
    return moving;
  }

  hit(point: Point) {
    const world = this.world(point), radius = 17 / this.camera.scale;
    const now = performance.now();
    const ids = this.visible({ left: world.x - radius, right: world.x + radius, top: world.y - radius, bottom: world.y + radius });
    let closest: number | null = null, score = Infinity;
    for (const id of ids) {
      const gap = distance(point, this.project(this.currentPoint(id, now)));
      if (gap <= Math.max(10, this.radius(id) + 4) && gap < score) {
        closest = id; score = gap;
      }
    }
    return closest;
  }

  hover(pointer: Point | null) {
    const id = pointer && this.hit(pointer);
    if (id === this.hovered && this.hoveredPoint === null && !pointer) return;
    if (id !== this.hovered) {
      this.hovered = id;
      this.updateHoverLinks();
    }
    this.hoveredPoint = pointer;
    this.drawSoon();
  }

  private updateHoverLinks() {
    const id = this.hovered;
    const edges = id === null ? [] : this.data.links[id].filter(i =>
      (this.scene.stats.counts[id] ? this.scene.stats.edges : this.data.graph.edges)[i][2] > 0);
    this.hoverEdges = new Set(edges);
    this.hoverNodes = new Set(edges.map(i => {
      const [a, b] = this.data.graph.edges[i];
      return a === id ? b : a;
    }));
  }

  private radius(id: number) {
    const all = this.data.graph.nodes[id].albums.length;
    const count = this.scene.stats.counts[id] || all;
    return 2 + 5.7 * Math.sqrt(count / this.maxCount) * clamp(this.camera.scale / this.fitScale, .66, 1.3);
  }

  private world({ x, y }: Point): Point {
    return { x: (x - this.size.w / 2) / this.camera.scale + this.camera.x,
      y: (y - this.size.h / 2) / this.camera.scale + this.camera.y };
  }

  private project({ x, y }: Point): Point {
    return { x: (x - this.camera.x) * this.camera.scale + this.size.w / 2,
      y: (y - this.camera.y) * this.camera.scale + this.size.h / 2 };
  }

  private currentPoint(i: number, now: number) {
    const from = this.motion?.from.get(i);
    const point = from && this.motion ? mix(from, this.positions[i], smooth(clamp((now - this.motion.start) / 480, 0, 1)))
      : this.positions[i];
    const offset = this.elastic?.offsets.get(i);
    return offset ? { x: point.x + offset.x, y: point.y + offset.y } : point;
  }

  private visible(area: Bounds) {
    const ids = new Set(this.index.visible(area));
    if (this.motion) for (const id of this.motion.from.keys()) ids.add(id);
    if (this.elastic) for (const id of this.elastic.offsets.keys()) ids.add(id);
    return ids;
  }

  private drawSoon() {
    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  }

  private draw = (now: number) => {
    this.frame = 0;
    const { w, h, dpr } = this.size;
    if (!w || !h) return;
    if (this.flight) {
      const { from, to, start } = this.flight;
      const t = smooth(clamp((now - start) / 480, 0, 1));
      this.camera = { ...mix(from, to, t), scale: blend(from.scale, to.scale, t) };
      if (t >= 1) this.flight = null;
    }
    if (this.motion && now - this.motion.start >= 480) this.motion = null;
    if (this.flash && now >= this.flash.until) this.flash = null;
    const settling = this.advanceElastic(now);

    const start = this.world({ x: -22, y: -22 }), end = this.world({ x: w + 22, y: h + 22 });
    const ids = this.visible({ left: start.x, top: start.y, right: end.x, bottom: end.y });
    const dots = new Map<number, Dot>();
    const { neighborhood, stats, selected, cluster } = this.scene;
    const zoom = this.camera.scale / this.fitScale;
    for (const id of ids) {
      const point = this.project(this.currentPoint(id, now));
      if (point.x < -22 || point.x > w + 22 || point.y < -22 || point.y > h + 22) continue;
      const node = this.data.graph.nodes[id];
      const active = selected.has(id) || id === this.hovered || id === this.flash?.id || id === neighborhood?.center
        || (this.elastic?.grabbed && this.elastic.id === id);
      const local = neighborhood?.points.has(id);
      const muted = (neighborhood && !local) || (cluster && node.community !== cluster) || (this.scene.combo && selected.size > 0);
      const group = node.community ? this.data.groups.get(node.community) : undefined;
      const priority = active ? 5 : this.hoverNodes.has(id) ? 4 : local ? 3 : cluster && node.community === cluster ? 2 : 0;
      const alpha = active ? 1 : !stats.counts[id] ? .16 : priority >= 3 ? .94 : muted ? .29 : .8;
      dots.set(id, { ...point, id, r: this.radius(id), color: this.scene.colors && group ? this.colors[group.color] : this.neutral,
        alpha, priority });
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.drawEdges(dots, w, h, zoom);
    const labels = new LabelSpace();
    for (const dot of dots.values()) {
      const { x, y, r, color, alpha, priority } = dot;
      ctx.fillStyle = color;
      if (priority >= 4 || (r >= 5.5 && alpha >= .6)) {
        ctx.globalAlpha = alpha * .14;
        ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 2 * Math.PI); ctx.fill();
      }
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
      if (selected.has(dot.id) || this.flash?.id === dot.id || neighborhood?.center === dot.id) {
        ctx.strokeStyle = this.text;
        ctx.globalAlpha = this.flash?.id === dot.id && !this.reduce.matches ? .65 + .3 * Math.sin(now / 75) : .9;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, r + 3.5, 0, 2 * Math.PI); ctx.stroke();
      }
      labels.occupy({ x: x - r - 1, y: y - r - 1, w: (r + 1) * 2, h: (r + 1) * 2 }, false);
    }
    this.drawLabels(dots, labels, w, h, zoom);
    ctx.globalAlpha = 1;
    const hoverPoint = this.hovered === null ? null : dots.get(this.hovered);
    this.onFrame(this.camera.scale, hoverPoint ? this.hovered : null, hoverPoint ?? this.hoveredPoint);
    if (settling || this.flight || this.motion || (this.flash && !this.reduce.matches)) this.drawSoon();
  };

  private drawEdges(dots: Map<number, Dot>, w: number, h: number, zoom: number) {
    const ctx = this.ctx;
    const { neighborhood, density, stats, cluster } = this.scene;
    const fraction = .025 + .975 * (density / 100) ** 1.65;
    const cutoff = Math.ceil(this.rankedEdges.length * blend(fraction, 1, clamp((zoom - 1) * .15, 0, .72)));
    // Budget of strokes per screen area. Zoom adds local detail without dropping graph data.
    const limit = Math.ceil((w * h) / 160 * clamp(zoom, 1, 3));
    const best: number[] = [];
    const highlighted = new Set([...(neighborhood?.visibleEdges ?? []), ...this.hoverEdges]);
    const onScreen = (i: number) => {
      const [a, b] = stats.edges[i];
      return dots.has(a) && dots.has(b);
    };
    if (!neighborhood && dots.size >= this.data.graph.nodes.length * .23) {
      for (let rank = 0; rank < cutoff && best.length < limit; rank++) {
        const i = this.rankedEdges[rank];
        if (!highlighted.has(i) && onScreen(i)) best.push(i);
      }
    } else if (!neighborhood) {
      for (const [id] of dots) {
        for (const i of this.data.links[id]) {
          const [a, b] = stats.edges[i];
          if (a === id && dots.has(b) && this.rank[i] < cutoff && !highlighted.has(i)) best.push(i);
        }
      }
      best.sort((a, b) => this.rank[a] - this.rank[b]);
    }
    const draw = (i: number, prominent: boolean) => {
      const row = stats.edges[i][2] ? stats.edges[i] : this.data.graph.edges[i];
      const [a, b, , , weight] = row;
      const from = dots.get(a)!, to = dots.get(b)!;
      const faded = cluster && !prominent && (this.data.graph.nodes[a].community !== cluster || this.data.graph.nodes[b].community !== cluster);
      ctx.strokeStyle = from.color;
      ctx.globalAlpha = (prominent ? .22 + weight * .48 : .047 + weight * .37) * (faded ? .4 : 1);
      ctx.lineWidth = .45 + weight * (prominent ? 2 : 1.6);
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    };
    for (const i of best.slice(0, limit).reverse()) draw(i, false);
    for (const i of highlighted) if (onScreen(i)) draw(i, true);
  }

  private drawLabels(dots: Map<number, Dot>, occupied: LabelSpace, w: number, h: number, zoom: number) {
    const ctx = this.ctx;
    const { nodes } = this.data.graph;
    const countFloor = Math.max(1, Math.ceil(this.maxCount * .35 / Math.max(.68, zoom) ** 2));
    const ranked = [...dots.values()].filter(dot => dot.priority >= 4 || (this.scene.labels
      && (dot.priority > 0 || (dot.alpha >= .5
        && (this.scene.stats.counts[dot.id] >= countFloor || this.representatives.has(dot.id))))));
    ranked.sort((a, b) => b.priority - a.priority || nodes[b.id].albums.length - nodes[a.id].albums.length || a.id - b.id);
    ctx.font = '13px ' + this.font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = this.text;
    ctx.strokeStyle = '#0c0c0f';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    for (const { id, x, y, r, alpha, priority } of ranked) {
      const label = nodes[id].label;
      let width = this.fontSizes.get(label);
      if (width === undefined) {
        width = Math.min(220, ctx.measureText(label).width);
        this.fontSizes.set(label, width);
      }
      const placements = [{ x: x + r + 7, y }, { x: x - r - width - 7, y },
        { x: x - width / 2, y: y - r - 10 }, { x: x - width / 2, y: y + r + 10 }];
      const spot = placements.find(p => p.x >= 6 && p.x + width <= w - 6 && p.y >= 10 && p.y <= h - 10
        && occupied.occupy({ x: p.x - 3, y: p.y - 8, w: width + 6, h: 16 }));
      if (!spot) continue;
      ctx.globalAlpha = priority >= 4 ? 1 : alpha;
      ctx.strokeText(label, spot.x, spot.y, width);
      ctx.fillText(label, spot.x, spot.y, width);
    }
  }
}

