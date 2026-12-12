import { closeSync, openSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { includeGenres } from '../../shared/utils/genre-taxonomy.mjs';
import { root } from '../config.mjs';
import { atomicWrite, storage } from '../storage/database.mjs';
import { genreMappingPath, readGenreTaxonomy, replaceGenreMapping, suggestGenreFamilies, validateGenreTaxonomy } from '../storage/genre-taxonomy.mjs';

function run(command, id, options) {
  const taxonomy = readGenreTaxonomy(root);
  const { families, genres } = taxonomy;
  const names = storage.read()['pop/community'].flatMap(row => row.genres);
  let mapping = includeGenres(genres, names);

  if (command === 'validate') {
    validateGenreTaxonomy({ families, genres: mapping });
    console.log(`${families.length} 個家族，${genres.length} 筆已保存映射，${mapping.length - genres.length} 筆可同步。`);
    return;
  }
  if (command === 'pending') {
    const pending = mapping.filter(genre => genre.status === 'pending');
    for (const genre of pending) {
      const candidates = suggestGenreFamilies(genre.name, families);
      console.log(`${genre.id}\t${genre.name}\t建議家族 ${candidates.join(', ') || '—'}`);
    }
    console.log(`${pending.length} 筆待確認。`);
    return;
  }

  let message = `新增 ${mapping.length - genres.length} 筆待確認映射。`;
  if (command === 'set') {
    const entry = mapping.find(genre => genre.id === id);
    if (!entry) throw new Error(`找不到流派 ID：${id}`);
    const genre = { ...entry };
    if (options.families !== undefined) {
      genre.familyIds = options.families.split(',').map(value => value.trim()).filter(Boolean);
      genre.status = genre.familyIds.length ? 'confirmed' : 'pending';
    }
    if (options.alias !== undefined) genre.aliases = options.alias.map(value => value.trim());
    if (options['clear-aliases']) genre.aliases = [];
    if (options.zh !== undefined) genre.zh = options.zh.trim();
    if (options.description !== undefined) genre.description = options.description.trim();
    mapping = includeGenres(replaceGenreMapping(mapping, genre), names);
    message = `已更新 ${genre.name}（${genre.id}）。`;
  }
  validateGenreTaxonomy({ families, genres: mapping });
  if (command === 'set' || mapping.length !== genres.length) {
    const rows = mapping.map(genre => '  ' + JSON.stringify(genre));
    atomicWrite(genreMappingPath(root), `[\n${rows.join(',\n')}\n]\n`);
  }
  console.log(message);
}

try {
  const { positionals: [command, id, ...extra], values } = parseArgs({
    allowPositionals: true,
    options: {
      families: { type: 'string' }, alias: { type: 'string', multiple: true },
      'clear-aliases': { type: 'boolean' }, zh: { type: 'string' }, description: { type: 'string' }
    }
  });
  const write = command === 'sync' || command === 'set';
  const hasOptions = Object.keys(values).length > 0;
  if (extra.length || (command === 'set' ? !id || !hasOptions || (values.alias && values['clear-aliases']) :
    id || hasOptions || !['sync', 'validate', 'pending'].includes(command))) {
    throw new Error('用法：genre-taxonomy.mjs sync | validate | pending | set ID [--families jazz,funk] [--alias 名稱] [--clear-aliases] [--zh 譯名] [--description 簡介]');
  }
  if (write) {
    const lock = genreMappingPath(root) + '.lock';
    const fd = openSync(lock, 'wx');
    try { run(command, id, values); }
    finally { closeSync(fd); rmSync(lock); }
  } else run(command, id, values);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
