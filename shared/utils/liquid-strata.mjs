/** @typedef {import('./listening-timeline.mjs').BucketValue} BucketValue */
/** @typedef {{start: number, end: number, values: BucketValue[]}} Stratum */
/** @typedef {{x0: number, x1: number, controls: number[][]}} StratumSegment */

/** @param {Stratum[]} periods */
export function streamScale(periods) {
  return periods.reduce((peak, { values }, i) => Math.max(peak, values.reduce((sum, value, j) =>
    sum + Math.max(value.thickness, periods[i - 1]?.values[j].thickness ?? 0), 0)), 0) || 1;
}

/** @param {Stratum[]} periods @param {boolean} [relative] @returns {StratumSegment[]} */
export function strataSegments(periods, relative = false) {
  if (!relative) return interpolate(periods, false);
  // A hard boundary beside an empty bucket keeps populated buckets at 100% across their complete width.
  const runs = [];
  for (const period of periods) {
    const empty = period.values.every(value => value.thickness === 0);
    const last = runs.at(-1);
    if (last?.empty === empty) last.periods.push(period);
    else runs.push({ empty, periods: [period] });
  }
  return runs.flatMap(run => interpolate(run.periods, true));
}

/** @param {Stratum[]} periods @param {boolean} relative @returns {StratumSegment[]} */
function interpolate(periods, relative) {
  if (!periods.length) return [];
  const zero = periods[0].values.map(() => 0);
  const knots = new Map(/** @type {[number, number[]][]} */ ([]));
  for (const [i, period] of periods.entries()) {
    const values = period.values.map(({ thickness }) => thickness);
    const empty = values.every(value => value === 0);
    if (i === 0 || empty) knots.set(period.start, values);
    knots.set((period.start + period.end) / 2, values);
    if (i === periods.length - 1 || empty) knots.set(period.end, empty ? zero : values);
  }
  const points = [...knots];
  const steps = points.slice(1).map(([x], i) => x - points[i][0]);
  const slopes = steps.map((step, i) => points[i][1].map((y, j) => (points[i + 1][1][j] - y) / step));
  const derivatives = points.map(([, values], i) => values.map((_, j) => {
    const left = slopes[i - 1]?.[j], right = slopes[i]?.[j];
    // Horizontal tangents preserve flat runs, and a common easing curve in percentage mode preserves unit total.
    if (relative || !left || !right || Math.sign(left) !== Math.sign(right)) return 0;
    const a = 2 * steps[i] + steps[i - 1], b = steps[i] + 2 * steps[i - 1];
    return (a + b) / (a / left + b / right);
  }));
  return steps.map((step, i) => ({
    x0: points[i][0], x1: points[i + 1][0],
    controls: points[i][1].map((first, j) => {
      const last = points[i + 1][1][j];
      return [first, first + step * derivatives[i][j] / 3, last - step * derivatives[i + 1][j] / 3, last];
    })
  }));
}

/** @param {StratumSegment[]} segments @param {number} x */
export function thicknessAt(segments, x) {
  let lo = 0, hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (x >= segments[mid].x1) lo = mid + 1;
    else hi = mid;
  }
  const segment = segments[lo];
  if (!segment) return [];
  const t = Math.max(0, Math.min(1, (x - segment.x0) / (segment.x1 - segment.x0))), u = 1 - t;
  return segment.controls.map(([a, b, c, d]) => a * u ** 3 + 3 * b * u ** 2 * t + 3 * c * u * t ** 2 + d * t ** 3);
}

/** @param {number[]} thickness */
export function centeredBounds(thickness) {
  let edge = thickness.reduce((sum, value) => sum + value, 0) / 2;
  return [edge, ...thickness.map(value => (edge -= value))];
}
