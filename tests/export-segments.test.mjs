import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { normalizeExportSegments } from '../tools/build/export-segments.mjs';

test('Next.js 靜態匯出將 Windows 預取檔對齊瀏覽器路徑，保留一般資產', t => {
  const root = mkdtempSync(join(tmpdir(), 'music-export-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const read = path => readFileSync(join(root, path), 'utf8');
  write('music/pop/__next._tree.txt', 'segment tree');
  write('music/pop/__next.music.txt', 'already flat');
  write('music/pop/__next.music/pop.txt', 'layout');
  write('music/pop/__next.music/pop/__PAGE__.txt', 'page');
  write('music/reviews/sample/__next._tree.txt', 'segment tree');
  write('music/reviews/sample/__next.music/reviews/$d$slug/__PAGE__.txt', 'dynamic page');
  write('fonts/__next.manual/font.txt', 'manual asset');
  normalizeExportSegments(root);
  normalizeExportSegments(root);
  assert.equal(read('music/pop/__next.music.txt'), 'already flat');
  assert.equal(read('music/pop/__next.music.pop.txt'), 'layout');
  assert.equal(read('music/pop/__next.music.pop.__PAGE__.txt'), 'page');
  assert.equal(read('music/reviews/sample/__next.music.reviews.$d$slug.__PAGE__.txt'), 'dynamic page');
  assert.equal(read('fonts/__next.manual/font.txt'), 'manual asset');
  assert.equal(existsSync(join(root, 'music/pop/__next.music')), false);
});
