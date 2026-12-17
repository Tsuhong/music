import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { genreKey } from '../../shared/utils/genre-taxonomy.mjs';

export const genreTaxonomyFiles = {
  families: 'data/taxonomy/genre-families.json',
  mapping: 'data/taxonomy/genre-mapping.json'
};

const text = value => typeof value === 'string' && value.trim().length > 0;
const optionalText = value => value === undefined || typeof value === 'string';
const slug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const fail = message => { throw new Error(`流派分類：${message}`); };

export function validateGenreTaxonomy({ families, genres }) {
  if (!Array.isArray(families) || !Array.isArray(genres)) fail('家族和映射皆須為陣列。');
  const familyIds = new Set();
  for (const family of families) {
    if (!family || !slug(family.id) || !text(family.name) ||
        !/^#[\da-f]{6}$/i.test(family.color) || !Number.isSafeInteger(family.order) ||
        !optionalText(family.description)) fail(`家族格式無效：${family?.id}`);
    if (familyIds.has(family.id)) fail(`家族 ID 重複：${family.id}`);
    familyIds.add(family.id);
  }

  const genreIds = new Set(), names = new Map();
  for (const genre of genres) {
    if (!genre || !text(genre.name) || (!slug(genre.id) && genre.id !== `raw:${encodeURIComponent(genreKey(genre.name))}`) ||
        !Array.isArray(genre.aliases) || !genre.aliases.every(text) || !Array.isArray(genre.familyIds) ||
        !['confirmed', 'pending'].includes(genre.status) || !optionalText(genre.zh) ||
        !optionalText(genre.description)) fail(`映射格式無效：${genre?.id}`);
    if (genreIds.has(genre.id)) fail(`流派 ID 重複：${genre.id}`);
    genreIds.add(genre.id);
    if (genre.familyIds.some(id => !familyIds.has(id)) || new Set(genre.familyIds).size !== genre.familyIds.length) {
      fail(`家族引用無效或重複：${genre.id}`);
    }
    if ((genre.status === 'confirmed') !== (genre.familyIds.length > 0)) fail(`分類狀態與家族不一致：${genre.id}`);
    for (const name of [genre.name, ...genre.aliases]) {
      const key = genreKey(name);
      if (names.has(key)) fail(`名稱或別名重複：${name}（${names.get(key)}／${genre.id}）`);
      names.set(key, genre.id);
    }
  }
}

export function genreMappingPath(workspace) {
  return join(workspace, genreTaxonomyFiles.mapping);
}

export function readGenreTaxonomy(workspace) {
  const familyFile = join(workspace, genreTaxonomyFiles.families);
  const mappingFile = genreMappingPath(workspace);
  if (!existsSync(familyFile) && !existsSync(mappingFile)) return { families: [], genres: [] };
  const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const taxonomy = { families: read(familyFile), genres: read(mappingFile) };
  validateGenreTaxonomy(taxonomy);
  return taxonomy;
}

export function suggestGenreFamilies(name, families) {
  const words = value => genreKey(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
  const label = ` ${words(name)} `;
  return families.filter(family => family.name.split('/').some(part => label.includes(` ${words(part)} `)))
    .map(family => family.id);
}

export function replaceGenreMapping(mapping, replacement) {
  const aliases = new Set(replacement.aliases.map(genreKey));
  return mapping.flatMap(genre => {
    if (genre.id === replacement.id) return [replacement];
    // A manually confirmed alias can absorb an untouched pending row with that source name.
    if (aliases.has(genreKey(genre.name)) && genre.status === 'pending' && !genre.aliases.length &&
        !genre.zh?.trim() && !genre.description?.trim()) return [];
    return [genre];
  });
}
