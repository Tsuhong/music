import { buildGenreCollection, parentGenreIds, unclassifiedId } from './genre-collection.mjs';
import { descriptorKey } from './semantic-descriptors.mjs';
import { calendarDay, formatDay, listeningEvents } from './listening-timeline.mjs';
import { analyzeStyleMoments } from './style-moments.mjs';

/** @typedef {'family' | 'genre' | 'descriptor'} Dimension */
/** @typedef {'log' | 'linear' | 'composition'} Measure */
/** @typedef {{key: string, label: string, color: string, aliases: string[], parents: string[], count: number}} Category */
/** @typedef {{id: string, albumId: string, day: number}} RecordEntry */
/** @typedef {import('./listening-timeline.mjs').DateRange} DateRange */
/** @typedef {Parameters<typeof buildGenreCollection>[0][number] & {releaseDate?: string | null, listening?: import('./listening-timeline.mjs').ListeningAlbum['listening'], listeningDate?: string | null}} EvolutionAlbum */

export const unknownKey = ':unknown';
export const otherKey = ':other';
export const unknownCategory = { key: unknownKey, label: '未分類（缺少資料）', color: '#aaa8a6', aliases: [], parents: [], count: 0 };
export const otherCategory = { key: otherKey, label: '其他', color: '#797d84', aliases: [], parents: [], count: 0 };

/** @param {string} key */
function colorHash(key) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** @param {string} key */
function categoryColor(key) {
  const hash = colorHash(key);
  return `hsl(${hash % 360} ${30 + (hash >>> 10) % 15}% ${56 + (hash >>> 19) % 14}%)`;
}

/** @param {EvolutionAlbum[]} albums @param {import('./genre-taxonomy.mjs').GenreTaxonomy} taxonomy */
export function evolutionIndex(albums, taxonomy) {
  const { families, genres, albumGenres, effective } = buildGenreCollection(albums, taxonomy, albums);
  /** @type {Map<string, Category>} */
  const descriptors = new Map();
  /** @type {Map<string, Record<Dimension, string[]>>} */
  const memberships = new Map();
  let missingFamilies = 0;
  for (const album of effective.values()) {
    const genre = [...albumGenres.get(album.id)];
    const family = [...new Set(genre.flatMap(id => parentGenreIds(genres.get(id))))];
    const tags = new Map(album.descriptors.map(name => [descriptorKey(name), name.trim()]));
    tags.delete('');
    for (const [key, label] of tags) {
      const entry = descriptors.get(key);
      if (entry) entry.count++;
      else descriptors.set(key, { key, label, color: categoryColor(`descriptor:${key}`), aliases: [], parents: [], count: 1 });
    }
    if (!family.length) missingFamilies++;
    memberships.set(album.id, { family, genre, descriptor: [...tags.keys()] });
  }
  const byName = (/** @type {Category} */ a, /** @type {Category} */ b) => a.label.localeCompare(b.label, 'en') || a.key.localeCompare(b.key, 'en');
  /** @type {Category[]} */
  const pending = families.get(unclassifiedId);
  const familyOptions = [...taxonomy.families, ...(pending ? [pending] : [])].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id, 'en'))
    .map(family => ({ key: family.id, label: family.id === unclassifiedId ? '未分類（待確認）' : family.zh || family.name,
      color: family.color || '#8f8e90', aliases: [family.name, family.zh], parents: [], count: families.get(family.id)?.ids.size ?? 0 }));
  const genreOptions = [...genres.values()].map(genre => ({ key: genre.id, label: genre.name, color: categoryColor(`genre:${genre.id}`),
    aliases: [genre.zh ?? '', ...genre.aliases], parents: parentGenreIds(genre), count: genre.ids.size })).sort(byName);
  const children = new Map(familyOptions.map(family => [family.key, genreOptions.filter(genre => genre.parents.includes(family.key))
    .map(genre => {
      const hash = colorHash(genre.key);
      const tone = hash % 2 ? '#e0e1e8' : `hsl(${(hash >>> 8) % 360} 24% 37%)`;
      const mix = 18 + (hash >>> 16) % 36;
      return { ...genre, color: `color-mix(in oklch, ${family.color}, ${tone} ${mix}%)` };
    })]));
  if (missingFamilies) familyOptions.push({ ...unknownCategory, count: missingFamilies });
  return { options: { family: familyOptions, genre: genreOptions, descriptor: [...descriptors.values()].sort(byName) }, memberships, children };
}

/** @param {EvolutionAlbum[]} albums */
export function releaseRecords(albums) {
  return albums.flatMap(album => {
    const date = calendarDay(album.releaseDate ?? null);
    const year = Number.isInteger(album.year) && album.year >= 1 && album.year <= 9999
      ? album.year : date === null ? null : Number(formatDay(date).slice(0, 4));
    return year === null ? [] : [{ id: album.id, albumId: album.id, day: year }];
  }).sort((a, b) => a.day - b.day);
}

/** @param {EvolutionAlbum[]} albums */
export function recordedListening(albums) {
  return listeningEvents(albums.map(album => album.listening || !album.listeningDate ? album : {
    ...album, listening: [{ id: `listening:${album.id}`, listenedOn: album.listeningDate }]
  }));
}

/** @param {ReturnType<typeof evolutionIndex>} index */
export function familyMomentLabels(index) {
  return new Map(index.options.family.map(item => [`family:${item.key}`, item.label]));
}

/**
 * The full family memberships supply the weights. A report may bound the analysis
 * with a date scope while retaining the archive for first-recorded evidence.
 * @param {ReturnType<typeof recordedListening>} archive
 * @param {ReturnType<typeof evolutionIndex>} index
 * @param {DateRange} [scope]
 * @param {string[]} [legacyTargets]
 */
export function familyStyleMoments(archive, index, scope, legacyTargets = []) {
  const labels = familyMomentLabels(index);
  const events = archive.map(event => ({ ...event, genres: (index.memberships.get(event.albumId)?.family ?? []).map(id => `family:${id}`) }));
  const automatic = analyzeStyleMoments(events, scope, { label: id => labels.get(id) ?? id, categoryName: '流派家族' });
  if (!legacyTargets.length) return automatic;
  const targets = new Set(automatic.map(event => event.id));
  const unmatched = new Set(legacyTargets.filter(id => !targets.has(id)));
  const legacy = unmatched.size ? analyzeStyleMoments(archive, scope).filter(event => unmatched.has(event.id)) : [];
  return [...automatic, ...legacy];
}

/** @param {RecordEntry[]} records @param {DateRange} range @param {number} step */
export function releaseBuckets(records, range, step) {
  let offset = records.findIndex(record => record.day >= range.start);
  if (offset < 0) offset = records.length;
  const buckets = [];
  for (let fullStart = Math.floor(range.start / step) * step; fullStart < range.end; fullStart += step) {
    const fullEnd = Math.min(10000, fullStart + step);
    const start = Math.max(fullStart, range.start), end = Math.min(fullEnd, range.end);
    let next = offset;
    while (next < records.length && records[next].day < end) next++;
    buckets.push({ start, end, fullStart: Math.max(1, fullStart), fullEnd, events: records.slice(offset, next) });
    offset = next;
  }
  return buckets;
}

/** @param {ReturnType<typeof evolutionIndex>} index @param {Dimension} dimension @param {string | null} family */
export function categoryScope(index, dimension, family) {
  const legal = new Set(family ? index.children.get(family)?.map(item => item.key) : []);
  return (/** @type {string} */ albumId) => {
    const member = index.memberships.get(albumId);
    if (!member) return [];
    return family ? member.genre.filter(key => legal.has(key)) : member[dimension];
  };
}

/**
 * Each selected category gets its raw match count. All hidden memberships in the same
 * record contribute one Other match and retain their combined fractional weight.
 * @param {(DateRange & {fullStart: number, fullEnd: number, events: RecordEntry[]})[]} buckets
 * @param {Category[]} series @param {ReturnType<typeof categoryScope>} categories @param {Measure} measure
 */
export function evolutionBuckets(buckets, series, categories, measure) {
  const positions = new Map(series.map(({ key }, i) => [key, i]));
  return buckets.map(({ events, ...period }) => {
    const values = series.map(() => ({ count: 0, ids: new Set(), weight: 0 }));
    for (const event of events) {
      const ids = categories(event.albumId);
      const keys = ids.length ? ids : [unknownKey];
      let hidden = 0;
      for (const key of keys) {
        const position = positions.get(key);
        if (position === undefined) { hidden++; continue; }
        const value = values[position];
        value.count++;
        value.ids.add(event.albumId);
        value.weight += 1 / keys.length;
      }
      const other = values[positions.get(otherKey) ?? -1];
      if (hidden && other) {
        other.count++;
        other.ids.add(event.albumId);
        other.weight += hidden / keys.length;
      }
    }
    return { ...period, total: events.length, values: values.map(({ count, ids, weight }) => {
      const proportion = events.length ? weight / events.length : 0;
      return { count, albumIds: [...ids], weight: proportion,
        thickness: measure === 'composition' ? proportion : measure === 'linear' ? count : Math.log1p(count) };
    }) };
  });
}
