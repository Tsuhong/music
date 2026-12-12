import { genreKey, genreNames, includeGenres } from './genre-taxonomy.mjs';

/** @typedef {import('./genre-taxonomy.mjs').Genre} Genre */
/** @typedef {{id: string, genres: string[], descriptors: string[], artist: string | null, year: number | null, userRating: number | null}} GenreAlbum */
/** @typedef {{id: string, name: string, zh?: string, description?: string, ids: Set<string>}} Entry */
/** @typedef {Genre & Entry} GenreEntry */
/** @typedef {import('./genre-taxonomy.mjs').GenreFamily & Entry & {children: GenreEntry[]}} FamilyEntry */

export const unclassifiedId = ':unclassified';
const unclassified = { id: unclassifiedId, name: '未分類', zh: '', color: '', order: Infinity };

/**
 * @template {GenreAlbum} Album
 * @param {Album[]} albums
 * @param {import('./genre-taxonomy.mjs').GenreTaxonomy} taxonomy
 * @param {Album[]} matching
 */
export function buildGenreCollection(albums, taxonomy, matching) {
  const unique = new Map(albums.map(album => [album.id, album]));
  const allowed = new Set(matching.map(album => album.id));
  const effective = new Map([...unique].filter(([id]) => allowed.has(id)));
  const entries = includeGenres(taxonomy.genres, [...unique.values()].flatMap(album => album.genres));
  const names = genreNames(entries);
  /** @type {Map<string, GenreEntry>} */
  const genres = new Map();
  /** @type {Map<string, Set<string>>} */
  const albumGenres = new Map();
  for (const album of unique.values()) {
    /** @type {Set<string>} */
    const ids = new Set();
    for (const name of album.genres) {
      const genre = names.get(genreKey(name));
      if (!genre) continue;
      ids.add(genre.id);
      let entry = genres.get(genre.id);
      if (!entry) {
        entry = { ...genre, ids: new Set() };
        genres.set(genre.id, entry);
      }
      if (effective.has(album.id)) entry.ids.add(album.id);
    }
    albumGenres.set(album.id, ids);
  }

  /** @type {Map<string, FamilyEntry>} */
  const families = new Map([...taxonomy.families, unclassified].map(family =>
    [family.id, { ...family, children: [], ids: new Set() }]));
  for (const genre of genres.values()) {
    for (const id of parentGenreIds(genre)) {
      const family = families.get(id);
      if (!family) continue;
      family.children.push(genre);
      for (const albumId of genre.ids) family.ids.add(albumId);
    }
  }
  return { total: unique.size, effective, genres, albumGenres, families: new Map([...families].filter(([, family]) => family.children.length)) };
}

/** @param {Genre} genre */
export function parentGenreIds(genre) {
  return genre.familyIds.length ? genre.familyIds : [unclassifiedId];
}

/** @param {Iterable<string>} available @param {Set<string>[]} conditions @param {'any' | 'all'} mode */
export function combineGenreAlbums(available, conditions, mode) {
  return [...available].filter(id => !conditions.length || (mode === 'all'
    ? conditions.every(ids => ids.has(id))
    : conditions.some(ids => ids.has(id))));
}

/** @param {Iterable<GenreAlbum>} albums */
export function genreStats(albums) {
  let rated = 0, sum = 0, first = Infinity, last = -Infinity;
  const ids = new Set(), artists = new Set();
  for (const { id, userRating, artist, year } of albums) {
    if (ids.has(id)) continue;
    ids.add(id);
    if (typeof userRating === 'number' && Number.isFinite(userRating) && userRating >= 0 && userRating <= 10) {
      sum += userRating;
      rated++;
    }
    if (artist?.trim()) artists.add(artist);
    if (typeof year === 'number' && Number.isInteger(year) && year >= 1 && year <= 9999) {
      first = Math.min(first, year);
      last = Math.max(last, year);
    }
  }
  return { albums: ids.size, artists: artists.size, average: rated ? sum / rated : null,
    years: first === Infinity ? null : { first, last } };
}

/** @param {Iterable<Iterable<string>>} rows */
export function genreFrequencies(rows) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const row of rows) {
    for (const term of new Set(row)) counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts].sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, 'en') || (a < b ? -1 : Number(a > b)));
}
