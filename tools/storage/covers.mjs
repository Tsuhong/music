import { existsSync, lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { root } from '../config.mjs';
import { atomicWrite, storage, uid } from './database.mjs';

const tables = { pop: 'pop/albums', classical: 'classical/releases' };
const directory = kind => join(root, 'data', 'covers', kind);
const validId = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value);
const validWebP = bytes => bytes.length >= 20 &&
  bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' &&
  bytes.readUInt32LE(4) === bytes.length - 8;

export function validateCovers(db) {
  for (const [kind, table] of Object.entries(tables)) {
    if (!existsSync(directory(kind))) continue;
    if (!lstatSync(directory(kind)).isDirectory()) throw new Error('封面目录无效');
    const ids = new Set(db[table].map(row => row.id));
    for (const entry of readdirSync(directory(kind), { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.webp') || !ids.has(entry.name.slice(0, -5)) ||
          !validWebP(readFileSync(join(directory(kind), entry.name)))) {
        throw new Error('封面文件无效或无关联记录 ' + kind + '/' + entry.name);
      }
    }
  }
}

export function coverFile(kind, id) {
  if (!Object.hasOwn(tables, kind) || !validId(id)) throw new Error('无效的封面关联');
  return join(directory(kind), id + '.webp');
}

export async function changeCover(kind, id, input) {
  const path = coverFile(kind, id);
  if (input && input.length > 20 * 1024 * 1024) throw new Error('封面超过 20 MiB');
  const image = input ? await sharp(input, { limitInputPixels: 36_000_000 })
    .rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88 }).toBuffer() : null;
  return storage.withSnapshot(db => {
    if (!db[tables[kind]].some(row => row.id === id)) throw new Error('关联记录不存在');
    const exists = existsSync(path);
    if (exists && !lstatSync(path).isFile()) throw new Error('封面必须是常规文件');
    if (exists) atomicWrite(join(root, 'local', 'backups', 'covers', kind, id + '-' + uid() + '.webp'), readFileSync(path));
    if (image) atomicWrite(path, image);
    else if (exists) unlinkSync(path);
    return { changed: Boolean(image) || exists };
  });
}
