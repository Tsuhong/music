import {
  constants, copyFileSync, existsSync, readFileSync, readdirSync, rmdirSync, unlinkSync
} from 'node:fs';
import { join } from 'node:path';

function flatten(directory, page, segments) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const source = join(directory, entry.name);
    if (entry.isDirectory()) {
      flatten(source, page, [...segments, entry.name]);
    } else if (entry.isFile() && entry.name.endsWith('.txt')) {
      const target = join(page, [...segments, entry.name].join('.'));
      if (!existsSync(target)) copyFileSync(source, target, constants.COPYFILE_EXCL);
      else if (!readFileSync(source).equals(readFileSync(target))) {
        throw new Error('Next.js 靜態預取檔名衝突：' + target);
      }
      unlinkSync(source);
    }
  }
  if (!readdirSync(directory).length) rmdirSync(directory);
}

export function normalizeExportSegments(directory) {
  const page = existsSync(join(directory, '__next._tree.txt'));
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(directory, entry.name);
    // On Windows, Next.js can retain path separators that the browser expects as dots.
    if (page && entry.name.startsWith('__next.')) flatten(path, directory, [entry.name]);
    else normalizeExportSegments(path);
  }
}
