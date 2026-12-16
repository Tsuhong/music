import { existsSync, lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { root } from '../config.mjs';
import { atomicWrite, storage, uid } from './database.mjs';
import { validateEditorialAssets } from './editorial-assets.mjs';

const tables = { pop: 'pop/albums', classical: 'classical/releases' };
const directory = (kind, workspace) => join(workspace, 'data', 'covers', kind);
const validId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value);
const validWebP = bytes => bytes.length >= 20 &&
  bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' &&
  bytes.readUInt32LE(4) === bytes.length - 8;

export function validateCovers(db, workspace = root) {
  validateEditorialAssets(workspace, db);
  for (const [kind, table] of Object.entries(tables)) {
    const dir = directory(kind, workspace);
    if (!existsSync(dir)) continue;
    if (!lstatSync(dir).isDirectory()) throw new Error('封面目录无效');
    const ids = new Set(db[table].map(row => row.id));
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.webp') || !ids.has(entry.name.slice(0, -5)) ||
          !validWebP(readFileSync(join(dir, entry.name)))) {
        throw new Error('封面文件无效或无关联记录 ' + kind + '/' + entry.name);
      }
    }
  }
}

export async function encodeCover(input, { bitmapOnly = false } = {}) {
  if (input.length > 20 * 1024 * 1024) throw new Error('封面超过 20 MiB');
  const pipeline = sharp(input, { limitInputPixels: 36_000_000 });
  if (bitmapOnly && !['jpeg', 'png', 'webp', 'avif', 'heif', 'gif', 'tiff'].includes((await pipeline.metadata()).format)) {
    throw new Error('请选择受支持的位图图片');
  }
  return pipeline.rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
}

export function coverFile(kind, id, workspace = root) {
  if (!Object.hasOwn(tables, kind) || !validId(id)) throw new Error('无效的封面关联');
  return join(directory(kind, workspace), id + '.webp');
}

export async function changeCover(kind, id, input) {
  const image = input ? await encodeCover(input) : null;
  return writeCover(kind, id, image);
}

export function currentCover(kind, id) {
  const path = coverFile(kind, id);
  try {
    if (!lstatSync(path).isFile()) throw new Error('封面必須是一般檔案');
    return readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function writeCover(kind, id, image, { expected, matches } = {}) {
  const path = coverFile(kind, id);
  return storage.withSnapshot(db => {
    const row = db[tables[kind]].find(row => row.id === id);
    if (!row || matches && !matches(row)) throw new Error('封面的關聯記錄已變更');
    const before = currentCover(kind, id);
    if (image?.equals(before ?? Buffer.alloc(0))) return { changed: false };
    if (expected !== undefined && !(expected === null ? before === null : before && expected.equals(before))) {
      throw new Error('封面已變更，請重新預覽');
    }
    if (before) atomicWrite(join(root, 'local', 'backups', 'covers', kind, id + '-' + uid() + '.webp'), before);
    if (image) atomicWrite(path, image);
    else if (before) unlinkSync(path);
    return { changed: Boolean(image || before) };
  });
}
