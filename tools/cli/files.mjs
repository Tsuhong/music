import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { root } from '../config.mjs';
import { inputLimit } from '../importers/input.mjs';

export const jsonFile = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
export const inbox = (source = '') => join(root, 'local', 'inbox', source);

export function inputFile(path, encoding = 'utf8') {
  if (statSync(path).size > inputLimit) throw new Error('导入文件超过 40 MiB: ' + basename(path));
  return { name: basename(path), content: readFileSync(path, encoding) };
}

export function scan(source) {
  try {
    return readdirSync(inbox(source), { withFileTypes: true })
      .filter(entry => entry.isFile() && (source === 'rym' ? /\.html?$/i : /\.(html?|json|csv)$/i).test(entry.name))
      .map(entry => join(inbox(source), entry.name)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
