import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { root } from '../tools/config.mjs';
import { buildGenreCollection, combineGenreAlbums, genreFrequencies, genreStats, unclassifiedId } from '../shared/utils/genre-collection.mjs';
import { includeGenres } from '../shared/utils/genre-taxonomy.mjs';
import { preferredCommunity } from '../shared/utils/listening.mjs';
import { readGenreTaxonomy, replaceGenreMapping, suggestGenreFamilies, validateGenreTaxonomy } from '../tools/storage/genre-taxonomy.mjs';

const taxonomy = readGenreTaxonomy(root);
const album = (id, genres, attributes = {}) => ({ id, genres, descriptors: [], artist: null, year: null, userRating: null, ...attributes });

test('A Love Supreme counts once in Jazz, and Jazz-Funk shares one entry across two families', () => {
  const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const release = load('../data/pop/albums.json').find(row => row.title === 'A Love Supreme');
  const { genres: sourceGenres } = preferredCommunity(load('../data/pop/community.json').filter(row => row.albumId === release.id));
  const records = [album(release.id, sourceGenres), album('fusion', ['Jazz-Funk'])];
  const { families, genres } = buildGenreCollection(records, taxonomy, records);
  const jazz = families.get('jazz'), funk = families.get('randb-soul-funk');
  assert.ok(jazz.children.filter(child => child.ids.has(release.id)).length > 1);
  assert.deepEqual([...jazz.ids], [release.id, 'fusion']);
  assert.deepEqual([...funk.ids], ['fusion']);
  assert.equal(jazz.children.find(genre => genre.id === 'jazz-funk'), genres.get('jazz-funk'));
  assert.equal(funk.children.find(genre => genre.id === 'jazz-funk'), genres.get('jazz-funk'));
});

test('mixed family and genre conditions use deduplicated album sets within global constraints', () => {
  const a = album('a', ['Modal Jazz', 'Folk Rock']), b = album('b', ['Jazz-Funk']), c = album('c', ['Folk Rock']);
  const records = [a, b, c, b, album('d', [])];
  const { effective, families, genres, total } = buildGenreCollection(records, taxonomy, [a, b, c, b]);
  const conditions = [families.get('jazz').ids, genres.get('folk-rock').ids];
  assert.equal(total, 4);
  assert.deepEqual(combineGenreAlbums(effective.keys(), conditions, 'any'), ['a', 'b', 'c']);
  assert.deepEqual(combineGenreAlbums(effective.keys(), conditions, 'all'), ['a']);
  assert.deepEqual(combineGenreAlbums(effective.keys(), [], 'all'), ['a', 'b', 'c']);
  const filtered = buildGenreCollection(records, taxonomy, [c]);
  assert.equal(filtered.families.get('jazz').ids.size, 0);
  assert.equal(filtered.genres.get('folk-rock').ids.size, 1);
});

test('sync keeps unknown tags searchable as pending until a manual mapping confirms them', () => {
  const raw = ['  Library Jazz  ', 'library jazz'];
  const records = [album('test', raw)];
  const pending = includeGenres(taxonomy.genres, raw);
  assert.deepEqual(includeGenres(pending, raw), pending);
  const entry = pending.at(-1);
  assert.deepEqual(suggestGenreFamilies(entry.name, taxonomy.families), ['jazz']);
  assert.equal(entry.status, 'pending');
  assert.deepEqual(entry.familyIds, []);
  const initial = buildGenreCollection(records, taxonomy, records);
  assert.deepEqual([...initial.families.get(unclassifiedId).ids], ['test']);
  assert.equal(initial.genres.get(entry.id).name, 'Library Jazz');

  const revised = replaceGenreMapping(pending, { ...entry, familyIds: ['jazz'], status: 'confirmed', aliases: ['Library Bop'] });
  const updated = { ...taxonomy, genres: revised };
  validateGenreTaxonomy(updated);
  assert.deepEqual(includeGenres(updated.genres, raw), revised);
  const alias = album('alias', [' LIBRARY BOP ']);
  const combined = buildGenreCollection([...records, alias], updated, [...records, alias]);
  assert.deepEqual([...combined.families.get('jazz').ids], ['test', 'alias']);
  assert.equal(combined.genres.size, 1);
  assert.deepEqual(records[0].genres, ['  Library Jazz  ', 'library jazz']);
});

test('manual aliases can merge a pending spelling and cannot silently replace confirmed entries', () => {
  const genre = taxonomy.genres.find(row => row.id === 'jazz-funk');
  const mapping = includeGenres(taxonomy.genres, ['Jazz Funk']);
  const updated = replaceGenreMapping(mapping, { ...genre, aliases: ['Jazz Funk'] });
  validateGenreTaxonomy({ ...taxonomy, genres: updated });
  assert.equal(includeGenres(updated, ['Jazz Funk']).length, taxonomy.genres.length);
  const conflict = replaceGenreMapping(mapping, { ...genre, aliases: ['Modal Jazz'] });
  assert.throws(() => validateGenreTaxonomy({ ...taxonomy, genres: conflict }), /名稱或別名重複/);
  const badFamily = replaceGenreMapping(mapping, { ...genre, familyIds: ['missing'] });
  assert.throws(() => validateGenreTaxonomy({ ...taxonomy, genres: badFamily }), /家族引用無效/);
});

test('statistics count each album and tag once, and skip missing ratings and years', () => {
  const rated = album('a', [], { artist: 'Artist', year: 1965, userRating: 8 });
  const unrated = album('b', [], { artist: 'Artist' });
  const zero = album('c', [], { year: 1970, userRating: 0 });
  assert.deepEqual(genreStats([rated, rated, unrated, zero]), {
    albums: 3, artists: 1, average: 4, years: { first: 1965, last: 1970 }
  });
  assert.deepEqual(genreStats([]), { albums: 0, artists: 0, average: null, years: null });
  assert.equal(genreStats([unrated]).average, null);
  assert.deepEqual(genreFrequencies([['warm', 'warm', 'brisk'], ['warm']]), [['warm', 2], ['brisk', 1]]);
});
