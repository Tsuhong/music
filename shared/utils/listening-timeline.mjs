import { dateOnly } from '../schemas/music.mjs';

/** @typedef {'genres' | 'descriptors'} CategoryField */
/** @typedef {'day' | 'week' | 'month' | 'quarter' | 'year'} Grain */
/** @typedef {{start: number, end: number}} DateRange End is exclusive. */
/** @typedef {{id: string, genres: string[], descriptors: string[], listening?: {id: string, listenedOn: string | null}[]}} ListeningAlbum */
/** @typedef {{id: string, day: number, albumId: string, genres: string[], descriptors: string[]}} ListeningEvent */
/** @typedef {{kind: 'category' | 'other' | 'unknown', key: string, label: string}} Series */
/** @typedef {{count: number, albumIds: string[], weight: number, thickness: number}} BucketValue */
/** @typedef {{start: number, end: number, fullStart: number, fullEnd: number, events: ListeningEvent[]}} Bucket */

const dayMs = 86_400_000;

/** @param {string | null} value */
export function calendarDay(value) {
  if (!value || dateOnly(value) !== value) return null;
  return Date.parse(value + 'T00:00:00Z') / dayMs;
}

/** @param {number} day */
export const formatDay = day => new Date(day * dayMs).toISOString().split('T')[0];

/** @param {number} year @param {number} month @param {number} [day] */
function fromParts(year, month, day = 1) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return +date / dayMs;
}

/** @param {number} day @param {number} months */
export function addMonths(day, months) {
  const date = new Date(day * dayMs);
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + months;
  const last = fromParts(year, month + 1) - fromParts(year, month);
  return fromParts(year, month, Math.min(last, date.getUTCDate()));
}

/** @param {number} day @param {Grain} grain */
export function bucketStart(day, grain) {
  const date = new Date(day * dayMs);
  if (grain === 'day') return day;
  if (grain === 'week') return day - (date.getUTCDay() + 6) % 7;
  const month = date.getUTCMonth();
  return fromParts(date.getUTCFullYear(), grain === 'year' ? 0 : grain === 'quarter' ? month - month % 3 : month);
}

/** @param {number} start @param {Grain} grain */
function bucketEnd(start, grain) {
  if (grain === 'day') return start + 1;
  if (grain === 'week') return start + 7;
  return addMonths(start, grain === 'year' ? 12 : grain === 'quarter' ? 3 : 1);
}

/** Approximate calendar spans for zoom thresholds. Buckets use exact calendar boundaries. */
export const zoomGrains = /** @type {const} */ ([
  ['day', 31], ['week', 92], ['month', 731], ['quarter', 1827], ['year', Infinity]
]);

/** @param {number} span @param {Grain} [previous] */
export function grainFor(span, previous) {
  const current = zoomGrains.findIndex(([grain]) => grain === previous);
  if (current >= 0 && span > (zoomGrains[current - 1]?.[1] ?? 0) * 0.95 && span <= zoomGrains[current][1] * 1.05) {
    return zoomGrains[current][0];
  }
  return zoomGrains.find(([, max]) => span <= max)?.[0] ?? 'year';
}

/** @param {DateRange} domain @param {DateRange} range */
export function clampWindow(domain, range) {
  const span = Math.min(domain.end - domain.start, Math.max(1, Math.round(range.end - range.start)));
  const start = Math.min(domain.end - span, Math.max(domain.start, Math.round(range.start)));
  return { start, end: start + span };
}

/** @param {DateRange} domain */
export const recentYear = domain => clampWindow(domain, { start: addMonths(domain.end, -12), end: domain.end });

/** @param {DateRange} domain @param {DateRange} range @param {number} shift */
export const panWindow = (domain, range, shift) => clampWindow(domain, { start: range.start + shift, end: range.end + shift });

/** @param {DateRange} domain @param {DateRange} range @param {number} factor @param {number} anchor */
export function zoomWindow(domain, range, factor, anchor) {
  const length = range.end - range.start;
  const span = Math.min(domain.end - domain.start, Math.max(1, Math.round(length * factor)));
  const start = range.start + (length - span) * Math.max(0, Math.min(1, anchor));
  return clampWindow(domain, { start, end: start + span });
}

/** @param {DateRange} domain @param {DateRange} range @param {'start' | 'end'} edge @param {number} day */
export function resizeWindow(domain, range, edge, day) {
  day = Math.round(day);
  return edge === 'start'
    ? { start: Math.max(domain.start, Math.min(range.end - 1, day)), end: range.end }
    : { start: range.start, end: Math.min(domain.end, Math.max(range.start + 1, day)) };
}

/** @param {ListeningAlbum[]} albums */
export function listeningEvents(albums) {
  /** @type {ListeningEvent[]} */
  const events = [];
  for (const album of albums) {
    const genres = [...new Set(album.genres)], descriptors = [...new Set(album.descriptors)];
    for (const record of album.listening ?? []) {
      const day = calendarDay(record.listenedOn);
      if (day !== null) events.push({ id: record.id, albumId: album.id, day, genres, descriptors });
    }
  }
  return events.sort((a, b) => a.day - b.day || a.id.localeCompare(b.id, 'en'));
}

/** @param {ListeningEvent[]} sortedEvents */
export function listeningDomain(sortedEvents) {
  if (!sortedEvents.length) return null;
  return { start: sortedEvents[0].day, end: sortedEvents[sortedEvents.length - 1].day + 1 };
}

/** @param {ListeningEvent[]} sortedEvents @param {number} day */
function eventIndex(sortedEvents, day) {
  let first = 0, end = sortedEvents.length;
  while (first < end) {
    const mid = (first + end) >>> 1;
    if (sortedEvents[mid].day < day) first = mid + 1;
    else end = mid;
  }
  return first;
}

/** @param {ListeningEvent[]} sortedEvents @param {DateRange} range @param {Grain} grain */
export function dateBuckets(sortedEvents, range, grain) {
  /** @type {Bucket[]} */
  const buckets = [];
  let offset = eventIndex(sortedEvents, range.start);
  for (let fullStart = bucketStart(range.start, grain); fullStart < range.end;) {
    const fullEnd = bucketEnd(fullStart, grain);
    const start = Math.max(fullStart, range.start), end = Math.min(fullEnd, range.end);
    let next = offset;
    while (next < sortedEvents.length && sortedEvents[next].day < end) next++;
    buckets.push({ start, end, fullStart, fullEnd, events: sortedEvents.slice(offset, next) });
    offset = next;
    fullStart = fullEnd;
  }
  return buckets;
}

/** @param {ListeningEvent[]} events @param {CategoryField} [field] */
export function distribution(events, field = 'genres') {
  const weights = new Map(/** @type {[string | null, number][]} */ ([]));
  for (const event of events) {
    for (const [key, share] of eventShares(event, field)) weights.set(key, (weights.get(key) ?? 0) + share);
  }
  for (const [key, weight] of weights) weights.set(key, weight / events.length);
  return weights;
}

/** @param {ListeningEvent} event @param {CategoryField} field @returns {[string | null, number][]} */
function eventShares(event, field) {
  const keys = event[field].length ? event[field] : [null];
  return keys.map(key => [key, 1 / keys.length]);
}

/** @param {Map<string | null, number>} weights */
export function rankedGenres(weights) {
  return [...weights]
    .filter(/** @returns {entry is [string, number]} */ entry => entry[0] !== null)
    .sort(([a, x], [b, y]) => Math.abs(y - x) > 1e-10 ? y - x : a.localeCompare(b, 'en'));
}

/** @param {Map<string | null, number>} weights */
export function entropy(weights) {
  return [...weights.values()].reduce((sum, p) => p > 0 ? sum - p * Math.log2(p) : sum, 0);
}

/** @param {Map<string | null, number>} before @param {Map<string | null, number>} after */
export function divergence(before, after) {
  const mean = new Map([...new Set([...before.keys(), ...after.keys()])].map(key =>
    [key, ((before.get(key) ?? 0) + (after.get(key) ?? 0)) / 2]));
  return Math.max(0, entropy(mean) - (entropy(before) + entropy(after)) / 2);
}

/** @param {string[]} keys @param {boolean} relative @returns {Series[]} */
export function timelineSeries(keys, relative = false) {
  const visible = [...new Set(keys)].sort((a, b) => a.localeCompare(b, 'en'));
  /** @type {Series[]} */
  const series = visible.map(label => ({ kind: 'category', key: 'category:' + label, label }));
  if (relative) series.push({ kind: 'other', key: 'other', label: 'Other · 其他' }, { kind: 'unknown', key: 'unknown', label: 'Unknown · 未分类' });
  return series;
}

/** @param {Bucket[]} buckets @param {Series[]} series @param {CategoryField} field @param {boolean} relative */
export function aggregateListening(buckets, series, field, relative) {
  const lookup = new Map(series.map(({ key }, i) => [key, i]));
  return buckets.map(({ events, ...period }) => {
    const rows = series.map(() => ({ count: 0, albums: new Set(/** @type {string[]} */ ([])), weight: 0 }));
    for (const event of events) {
      const shares = new Map(/** @type {[number, number][]} */ ([]));
      for (const [label, share] of eventShares(event, field)) {
        const index = label === null ? lookup.get('unknown') :
          lookup.get('category:' + label) ?? lookup.get('other');
        if (index !== undefined) shares.set(index, (shares.get(index) ?? 0) + share);
      }
      for (const [index, weight] of shares) {
        rows[index].count++;
        rows[index].albums.add(event.albumId);
        rows[index].weight += weight;
      }
    }
    return {
      ...period,
      values: rows.map(({ count, albums, weight }) => {
        const share = events.length ? weight / events.length : 0;
        return { count, albumIds: [...albums], weight: share, thickness: relative ? share : Math.log1p(count) };
      })
    };
  });
}
