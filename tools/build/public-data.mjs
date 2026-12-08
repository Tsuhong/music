import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { root } from '../config.mjs';
import { latestRating, preferredCommunity } from '../../shared/utils/listening.mjs';
import { atomicWrite, storage } from '../storage/database.mjs';
import { coverFile, validateCovers } from '../storage/covers.mjs';
import { albumVisual } from './palettes.mjs';
import { ambientPalette } from './ambient-palettes.mjs';

const placeholder = { hex: '#77756c', weight: 1, h: 49, s: 5, l: 44 };
const noVisual = {
  dominant: placeholder, accent: placeholder, palette: [],
  brightness: 0, contrast: 0, saturation: 0, detail: 0, entropy: 0, warmth: 0,
  colorfulness: 0, symmetry: 0, darkRatio: 0, lightRatio: 0, chromaticHue: 49, hueDiversity: 0
};
const forRecord = ({ id, listenedOn, rating, publicComment, comment, fieldSources }) => ({
  id, listenedOn, rating: rating?.value ?? null, manualRating: fieldSources.rating === 'manual',
  comment: publicComment ? comment : null
});
const output = (dir, file, value) => atomicWrite(join(dir, 'data', file), JSON.stringify(value) + '\n');
const copies = ['album-adapter.js', 'explore.html', 'explore.css', 'explore-shared.css',
  'explore.js', 'explore-3d.html', 'explore-3d.css', 'similarity-settings.js', 'obsidian.css'];

function removeStale(dir, keep) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeStale(join(dir, entry.name), new Set([...keep].filter(key => key.startsWith(entry.name + '/')).map(key => key.slice(entry.name.length + 1))));
    } else if (!keep.has(entry.name)) rmSync(join(dir, entry.name), { force: true });
  }
}

export async function generatePublic(dir = join(root, 'web', 'public'), db = storage.read()) {
  validateCovers(db);
  const covers = new Set();
  const palettes = {};
  const community = Map.groupBy(db['pop/community'], row => row.albumId);
  const personal = Map.groupBy(db['pop/listening'], row => row.albumId);
  function exportCover(kind, id) {
    const source = coverFile(kind, id);
    if (!existsSync(source)) return null;
    const key = kind + '/' + id + '.webp';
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
      cover: cover ?? '/cover-placeholder.svg', hasCover: Boolean(cover), visual: cover ? await albumVisual(join(dir, cover.slice(1))) : noVisual,
      userRating: latestRating(records), listening: records.map(forRecord),
      communityRating: selected?.rating?.value ?? null, communitySource: selected?.source ?? null, ratingCount: selected?.ratingCount ?? null,
      ranks: selected?.ranks ?? [], genres: selected?.genres ?? [], descriptors: selected?.descriptors ?? [],
      community: scores.map(({ source, rating, ratingCount, ranks, genres, descriptors, updatedAt }) =>
        ({ source, rating: rating?.value ?? null, ratingCount, ranks, genres, descriptors, updatedAt }))
    });
  }
  const classical = {
    composers: db['classical/composers'].map(({ id, name, born, died, notes }) => ({ id, name, born, died, notes })),
    works: db['classical/works'].map(({ id, title, composerId, catalogNumber, year, form, notes }) =>
      ({ id, title, composerId, catalogNumber, year, form, notes })),
    recordings: db['classical/recordings'].map(({ id, title, workIds, performers, conductor, ensemble, recordedOn, notes }) =>
      ({ id, title, workIds, performers, conductor, ensemble, recordedOn, notes })),
    releases: db['classical/releases'].map(({ id, title, recordingIds, label, catalogNumber, releasedOn, notes }) =>
      ({ id, title, recordingIds, label, catalogNumber, releasedOn, notes, cover: exportCover('classical', id) })),
    listening: db['classical/listening'].map(row => ({ ...forRecord(row), target: { kind: row.target.kind, id: row.target.id } }))
  };
  output(dir, 'albums.json', albums);
  output(dir, 'style-moments.json', (db['pop/style-moments'] ?? []).map(
    ({ id, targetId, title, note, startsOn, endsOn, categories, albumIds, hidden }) =>
      ({ id, targetId, title, note, startsOn, endsOn, categories, albumIds, hidden })));
  output(dir, 'classical.json', classical);
  for (const key of covers) {
    const palette = await ambientPalette(join(dir, 'covers', key));
    if (palette.length) palettes['/covers/' + key] = palette;
  }
  output(dir, 'ambient-palettes.json', palettes);
  removeStale(join(dir, 'data'), new Set(['albums.json', 'style-moments.json', 'classical.json', 'ambient-palettes.json']));
  removeStale(join(dir, 'covers'), covers);

  const source = join(root, 'web', 'relation-walk');
  const destination = join(dir, 'relation-walk');
  mkdirSync(destination, { recursive: true });
  for (const name of copies) copyFileSync(join(source, name), join(destination, name));
  copyFileSync(join(root, 'web', 'styles', 'tokens.css'), join(destination, 'tokens.css'));
  await build({
    entryPoints: [join(source, 'explore-3d.js')], outfile: join(destination, 'explore-3d.bundle.js'),
    bundle: true, minify: true, target: 'es2017', format: 'iife', legalComments: 'eof'
  });
  removeStale(destination, new Set([...copies, 'explore-3d.bundle.js', 'tokens.css']));
  return { albums: albums.length, works: classical.works.length, covers: covers.size };
}
