import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases } from './fixtures/importer-cases.mjs';
import { inputLimit, parseInputs } from '../tools/importers/input.mjs';

// Normalized results from the previous parser, using only synthetic exports.
const baseline = JSON.parse(readFileSync(new URL('./fixtures/importer-baseline.json', import.meta.url), 'utf8'));
for (const { id, source, files } of cases) {
  test(`解析基準 ${id}`, () => {
    assert.deepEqual(parseInputs(source, files), baseline[id]);
  });
}

test('RYM 頁面只匯入社群評分', () => {
  const { files: [file] } = cases.find(item => item.id === 'rym-rich-personal-opt-in');
  const result = parseInputs('rym', [file]);
  assert.deepEqual(result.errors, []);
  assert.equal(result.items[0].listening, null);
  assert.equal(result.items[0].community.rating.value, 8.25);
});

test('RYM 專輯標題略過手機版藝人署名並保留標題本身的 By', () => {
  const { files: [file] } = cases.find(item => item.id === 'rym-no-rating');
  const content = file.content.replace('<h1 itemprop="name">Synthetic Release</h1>', `
    <div class="album_title">Walking <em>By</em>
      <input class="album_shortcut">
      <div class="show-for-small album_artist_small sf-hidden">By <span>Mock Artist</span> &amp; Guest</div>
    </div>`);
  const result = parseInputs('rym', [{ ...file, content }]);
  assert.deepEqual(result.errors, []);
  assert.equal(result.items[0].album.title, 'Walking By');
  assert.equal(result.items[0].album.artist, 'Mock Artist');
});

test('檔案大小與格式錯誤維持在個別檔案，不影響同批有效檔案', () => {
  const valid = cases.find(item => item.id === 'douban-html').files[0];
  const result = parseInputs('douban', [
    { name: 'oversized.html', content: '界'.repeat(Math.floor(inputLimit / 3) + 1) },
    { name: 'unsupported.txt', content: valid.content },
    valid
  ]);
  assert.deepEqual(result.items, baseline['douban-html'].items);
  assert.deepEqual(result.errors, [
    { file: 'oversized.html', message: '导入文件无效或超过 40 MiB' },
    { file: 'unsupported.txt', message: '没有找到可导入条目，检查文件格式及导出页面' }
  ]);
});

test('匯入診斷保留檔案和記錄索引，並區分缺失與無效的內嵌封面', () => {
  const names = ['rym-no-rating', 'rym-bad-cover', 'rym-remote-cover', 'rym-not-found'];
  const files = names.map(id => cases.find(row => row.id === id).files[0]);
  const diagnostics = { files: [], rows: [] };
  const result = parseInputs('rym', files, diagnostics);
  assert.deepEqual(result, parseInputs('rym', files));
  assert.deepEqual(diagnostics.rows, [
    { fileIndex: 0, index: 0, line: 1, cover: 'available' },
    { fileIndex: 1, index: 1, line: 1, cover: 'invalid' },
    { fileIndex: 2, index: 2, line: 1, cover: 'absent' }
  ]);
  assert.equal(diagnostics.files[3].errors.length, 1);
});
