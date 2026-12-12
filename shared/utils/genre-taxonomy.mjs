/** @typedef {{id: string, name: string, zh: string, color: string, order: number, description?: string}} GenreFamily */
/** @typedef {{id: string, name: string, aliases: string[], familyIds: string[], status: 'confirmed' | 'pending', zh?: string, description?: string}} Genre */
/** @typedef {{families: GenreFamily[], genres: Genre[]}} GenreTaxonomy */

/** @param {string} name */
export const genreKey = name => name.trim().normalize('NFC').toLowerCase();

/** @param {Genre[]} genres */
export function genreNames(genres) {
  return new Map(genres.flatMap(genre => [genre.name, ...genre.aliases].map(name =>
    /** @type {[string, Genre]} */ ([genreKey(name), genre]))));
}

/** @param {Genre[]} existing @param {Iterable<string>} names */
export function includeGenres(existing, names) {
  const known = genreNames(existing);
  /** @type {Genre[]} */
  const added = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = genreKey(name);
    if (!key || known.has(key)) continue;
    /** @type {Genre} */
    const genre = { id: `raw:${encodeURIComponent(key)}`, name, aliases: [], familyIds: [], status: 'pending' };
    added.push(genre);
    known.set(key, genre);
  }
  return [...existing, ...added.sort((a, b) => a.id.localeCompare(b.id, 'en'))];
}
