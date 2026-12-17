import { closeSync, openSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { genreKey, genreNames, includeGenres } from '../../shared/utils/genre-taxonomy.mjs';
import { root } from '../config.mjs';
import { atomicWrite, digest, storage } from '../storage/database.mjs';
import { genreMappingPath, readGenreTaxonomy, replaceGenreMapping, suggestGenreFamilies, validateGenreTaxonomy } from '../storage/genre-taxonomy.mjs';

export const genreUsage = [
  '流派維護（PowerShell 使用 .\\m.cmd，Git Bash、Linux 或 macOS 使用 ./m）',
  '  m g / g p / genre pending               查看待確認流派與家族建議',
  '  m g f / genre families                  列出家族 ID 與名稱',
  '  m g set "Jazz Pop" jazz,pop              以流派名稱或 ID 設定家族',
  '    --families 家族ID,家族ID 也可指定家族，--families= 恢復待確認',
  '    --alias 名稱（可重複）或 --clear-aliases 更新別名',
  '    --zh 譯名   --description 簡介         更新譯名及簡介',
  '  m g a / genre accept                    批量確認待確認流派的家族建議',
  '    --dry-run 只預覽   --confirm 直接套用',
  '  m g s / genre sync                      登記新流派為待確認',
  '  m g c / genre validate                  校驗流派分類',
  '  m g h / genre help                      顯示用法'
].join('\n');

const aliases = { p: 'pending', f: 'families', a: 'accept', s: 'sync', c: 'validate', check: 'validate', h: 'help' };
const sourceGenres = database => database['pop/community'].flatMap(row => row.genres);

function withMappingLock(run) {
  const lock = genreMappingPath(root) + '.lock';
  const fd = openSync(lock, 'wx');
  try { return run(); }
  finally { closeSync(fd); rmSync(lock); }
}

function writeMapping(families, genres) {
  validateGenreTaxonomy({ families, genres });
  const rows = genres.map(genre => '  ' + JSON.stringify(genre));
  atomicWrite(genreMappingPath(root), `[\n${rows.join(',\n')}\n]\n`);
}

function confirmationPlan(database) {
  const { families, genres } = readGenreTaxonomy(root);
  const pending = includeGenres(genres, sourceGenres(database)).filter(genre => genre.status === 'pending');
  const suggested = pending.flatMap(genre => {
    const familyIds = suggestGenreFamilies(genre.name, families);
    return familyIds.length ? [{ ...genre, familyIds, status: 'confirmed' }] : [];
  });
  return { families, genres, suggested, withoutSuggestions: pending.length - suggested.length };
}

async function acceptSuggestions(options, print, confirm) {
  const { suggested, withoutSuggestions } = confirmationPlan(storage.inspect());
  for (const { name, familyIds } of suggested) print(`${name}\t${familyIds.join(', ')}`);
  print(`${suggested.length} 筆可批量確認，${withoutSuggestions} 筆沒有家族建議。`);
  if (options['dry-run'] || !suggested.length) return;
  if (!await confirm(`確認套用以上 ${suggested.length} 筆家族建議？`, options.confirm)) {
    print('已取消批量確認。');
    return;
  }

  withMappingLock(() => storage.withSnapshot(database => {
    const current = confirmationPlan(database);
    if (digest(current.suggested) !== digest(suggested)) throw new Error('家族建議已變更，請重新執行批量確認。');
    const mapping = new Map(current.genres.map(genre => [genre.id, genre]));
    for (const genre of current.suggested) mapping.set(genre.id, genre);
    writeMapping(current.families, [...mapping.values()]);
  }));
  print(`已確認 ${suggested.length} 筆流派映射。`);
}

function run(command, selector, options, print, database) {
  const { families, genres } = readGenreTaxonomy(root);
  const names = sourceGenres(database);
  let mapping = includeGenres(genres, names);

  if (command === 'validate') {
    validateGenreTaxonomy({ families, genres: mapping });
    print(`${families.length} 個家族，${genres.length} 筆已保存映射，${mapping.length - genres.length} 筆可同步。`);
    return;
  }
  if (command === 'pending') {
    const pending = mapping.filter(genre => genre.status === 'pending');
    for (const genre of pending) {
      const candidates = suggestGenreFamilies(genre.name, families);
      print(`${genre.id}\t${genre.name}\t建議家族 ${candidates.join(', ') || '—'}`);
    }
    print(`${pending.length} 筆待確認。`);
    return;
  }

  let message = `新增 ${mapping.length - genres.length} 筆待確認映射。`;
  if (command === 'set') {
    const entry = mapping.find(genre => genre.id === selector) ?? genreNames(mapping).get(genreKey(selector));
    if (!entry) throw new Error(`找不到流派：${selector}。可用 m g 查看待確認名稱與 ID。`);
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
  if (command === 'set' || mapping.length !== genres.length) writeMapping(families, mapping);
  print(message);
}

function confirmFromFlag(_prompt, explicit) {
  if (!explicit) throw new Error('請使用 --confirm 套用，或執行 m g a 進行互動確認。');
  return true;
}

export async function runGenreTaxonomy(args, { print = console.log, confirm = confirmFromFlag } = {}) {
  const { positionals: [action = 'pending', selector, familyIds, ...extra], values: { help, ...options } } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'dry-run': { type: 'boolean' }, confirm: { type: 'boolean' },
      families: { type: 'string' }, alias: { type: 'string', multiple: true },
      'clear-aliases': { type: 'boolean' }, zh: { type: 'string' }, description: { type: 'string' }
    }
  });
  const command = Object.hasOwn(aliases, action) ? aliases[action] : action;
  if (help) return print(genreUsage);
  if (command === 'accept') {
    if (selector !== undefined || Object.keys(options).some(key => key !== 'dry-run' && key !== 'confirm')) {
      throw new Error('批量確認只接受 --dry-run 或 --confirm。\n' + genreUsage);
    }
    if (options['dry-run'] && options.confirm) throw new Error('--dry-run 與 --confirm 不能同時使用。');
    return acceptSuggestions(options, print, confirm);
  }
  if (options['dry-run'] || options.confirm) throw new Error('--dry-run 與 --confirm 只適用於批量確認。\n' + genreUsage);
  const hasOptions = Object.keys(options).length > 0;
  if (command === 'set') {
    if (!selector?.trim() || extra.length || (familyIds === undefined && !hasOptions)) {
      throw new Error('請指定流派名稱或 ID 及要更新的欄位。\n' + genreUsage);
    }
    if (familyIds !== undefined && options.families !== undefined) throw new Error('請只指定一組家族 ID。');
    if (options.alias && options['clear-aliases']) throw new Error('--alias 與 --clear-aliases 不能同時使用。');
    if (familyIds !== undefined) options.families = familyIds;
  } else {
    if (selector !== undefined || hasOptions || !['sync', 'validate', 'pending', 'families', 'help'].includes(command)) {
      throw new Error('流派命令或參數無效。\n' + genreUsage);
    }
    if (command === 'help') return print(genreUsage);
  }

  if (command === 'families') {
    const { families } = readGenreTaxonomy(root);
    for (const family of [...families].sort((a, b) => a.order - b.order)) {
      print(`${family.id}\t${family.name}`);
    }
    return;
  }
  if (command !== 'sync' && command !== 'set') return run(command, selector, options, print, storage.read());
  return withMappingLock(() => storage.withSnapshot(database => run(command, selector, options, print, database)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) try {
  await runGenreTaxonomy(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
