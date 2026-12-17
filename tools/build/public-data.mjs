import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { root } from '../config.mjs';
import { latestRating, preferredCommunity } from '../../shared/utils/listening.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { includeGenres } from '../../shared/utils/genre-taxonomy.mjs';
import { atomicWrite, storage } from '../storage/database.mjs';
import { readGenreTaxonomy } from '../storage/genre-taxonomy.mjs';
import { coverFile, validateCovers } from '../storage/covers.mjs';
import { albumVisual } from './palettes.mjs';
import { ambientPalette } from './ambient-palettes.mjs';
import { editorialData } from './editorial-data.mjs';
import { buildSemanticGraph, readSemanticSnapshot } from './semantic-graph.mjs';

const placeholder = { hex: '#77756c', weight: 1, h: 49, s: 5, l: 44 };
const noVisual = {
  dominant: placeholder, accent: placeholder, palette: [],
  brightness: 0, contrast: 0, saturation: 0, detail: 0, entropy: 0, warmth: 0,
  colorfulness: 0, symmetry: 0, darkRatio: 0, lightRatio: 0, chromaticHue: 49, hueDiversity: 0
};
const forRecord = ({ id, listenedOn, rating, publicComment, comment, fieldSources }) => ({
  id, listenedOn, rating: rating?.value ?? null, manualRating: rating?.source === 'manual' || fieldSources?.rating === 'manual',
  comment: publicComment ? traditionalChinese(comment) : null
});
const output = (dir, file, value) => atomicWrite(join(dir, 'data', file), JSON.stringify(value) + '\n');
const copies = ['album-adapter.js', 'explore.html', 'explore.css', 'explore-shared.css',
  'explore.js', 'explore-3d.html', 'explore-3d.css', 'similarity-settings.js', 'browser-storage.js', 'obsidian.css'];

function removeStale(dir, keep) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeStale(join(dir, entry.name), new Set([...keep].filter(key => key.startsWith(entry.name + '/')).map(key => key.slice(entry.name.length + 1))));
    } else if (!keep.has(entry.name)) unlinkSync(join(dir, entry.name));
  }
}

export async function generatePublic(dir = join(root, 'web', 'public'), db = storage.read(), workspace = root) {
  validateCovers(db, workspace);
  const genreTaxonomy = readGenreTaxonomy(workspace);
  const covers = new Set();
  const dataFiles = new Set();
  const writeData = (name, value) => { output(dir, name, value); dataFiles.add(name); };
  const palettes = {};
  const community = Map.groupBy(db['pop/community'], row => row.albumId);
  const personal = Map.groupBy(db['pop/listening'], row => row.albumId);
  function exportCover(kind, id) {
    const source = coverFile(kind, id, workspace);
    if (!existsSync(source)) return null;
    return copyCover(kind + '/' + id + '.webp', source);
  }

  function copyCover(key, source) {
    const target = join(dir, 'covers', key);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    covers.add(key);
    return '/covers/' + key;
  }

  const albums = [];
  for (const album of db['pop/albums']) {
    const { id, title, artist, year, releaseDate, releaseType, language, durationSeconds, trackCount, avgTrackSeconds, tracks, rym, douban } = album;
    const scores = community.get(id) ?? [];
    const selected = preferredCommunity(scores);
    const records = personal.get(id) ?? [];
    const cover = exportCover('pop', id);
    albums.push({
      id, title, artist, year, releaseDate, releaseType, language, durationSeconds, trackCount, avgTrackSeconds, tracks,
      url: rym?.url ?? douban?.url ?? null, links: { rym: rym?.url ?? null, douban: douban?.url ?? null },
      cover: cover ?? '/cover-placeholder.svg', hasCover: Boolean(cover),
      visual: cover ? await albumVisual(readFileSync(join(dir, cover.slice(1)))) : noVisual,
      userRating: latestRating(records), listening: records.map(forRecord),
      communityRating: selected?.rating?.value ?? null, communitySource: selected?.source ?? null, ratingCount: selected?.ratingCount ?? null,
      ranks: selected?.ranks ?? [], genres: selected?.genres ?? [], descriptors: selected?.descriptors ?? [],
      community: scores.map(({ source, rating, ratingCount, ranks, genres, descriptors, updatedAt }) =>
        ({ source, rating: rating?.value ?? null, ratingCount, ranks, genres, descriptors, updatedAt }))
    });
  }
  const classical = {
    composers: db['classical/composers'].map(({ id, name, born, died, notes }) => ({ id, name, born, died, notes: traditionalChinese(notes) })),
    works: db['classical/works'].map(({ id, title, composerId, composerName, catalogNumber, year, form, notes }) =>
      ({ id, title, composerId, composerName, catalogNumber, year, form: traditionalChinese(form), notes: traditionalChinese(notes) })),
    recordings: db['classical/recordings'].map(({ id, title, workIds, performers, composerName, conductor, ensemble, recordedOn, notes }) =>
      ({ id, title, workIds, performers, composerName, conductor, ensemble, recordedOn, notes: traditionalChinese(notes) })),
    releases: db['classical/releases'].map(({ id, title, artists, recordingIds, label, catalogNumber, releasedOn, notes }) =>
      ({ id, title, artists: artists ?? [], recordingIds, label, catalogNumber, releasedOn, notes: traditionalChinese(notes), cover: exportCover('classical', id) })),
    listening: db['classical/listening'].map(row => ({ ...forRecord(row), target: { kind: row.target.kind, id: row.target.id } }))
  };
  writeData('albums.json', albums);
  writeData('semantic-graph.json', buildSemanticGraph(albums, readSemanticSnapshot(workspace)));
  writeData('genre-taxonomy.json', {
    families: genreTaxonomy.families,
    genres: includeGenres(genreTaxonomy.genres, albums.flatMap(album => album.genres))
  });
  writeData('style-moments.json', (db['pop/style-moments'] ?? []).map(
    ({ id, targetId, title, note, startsOn, endsOn, categories, albumIds, hidden }) =>
      ({ id, targetId, title: traditionalChinese(title), note: traditionalChinese(note), startsOn, endsOn, categories, albumIds, hidden })));
  writeData('classical.json', classical);
  editorialData(db, albums, classical, ref => copyCover(ref.slice('/covers/'.length), join(workspace, 'data', ref.slice(1))), writeData);
  for (const key of covers) {
    const palette = await ambientPalette(readFileSync(join(dir, 'covers', key)));
    if (palette.length) palettes['/covers/' + key] = palette;
  }
  writeData('ambient-palettes.json', palettes);
  removeStale(join(dir, 'data'), dataFiles);
  removeStale(join(dir, 'covers'), covers);

  const source = join(root, 'web', 'relation-walk');
  const destination = join(dir, 'relation-walk');
  mkdirSync(destination, { recursive: true });
  for (const name of copies) copyFileSync(join(source, name), join(destination, name));
  const sharedStyles = ['tokens.css', 'headings.css'];
  for (const name of sharedStyles) copyFileSync(join(root, 'web', 'styles', name), join(destination, name));
  const headingLanguageFile = 'heading-language.mjs';
  copyFileSync(join(root, 'shared', 'utils', headingLanguageFile), join(destination, headingLanguageFile));
  await build({
    entryPoints: [join(source, 'explore-3d.js')], outfile: join(destination, 'explore-3d.bundle.js'),
    bundle: true, minify: true, target: 'es2017', format: 'iife', legalComments: 'eof'
  });
  removeStale(destination, new Set([...copies, 'explore-3d.bundle.js', ...sharedStyles, headingLanguageFile]));
  return { albums: albums.length, works: classical.works.length, covers: covers.size };
}
