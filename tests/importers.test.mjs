import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cases } from './fixtures/importer-cases.mjs';
import { inputLimit, parseInputs } from '../tools/importers/input.mjs';

// Normalized results from the previous parser, using only synthetic exports.
const baseline = JSON.parse(readFileSync(new URL('./fixtures/importer-baseline.json', import.meta.url), 'utf8'));
for (const { id, source, files, personal } of cases) {
  test(`解析基準 ${id}`, () => {
    assert.deepEqual(parseInputs(source, files, personal), baseline[id]);
  });
}

test('RYM 個人評分只取目前發行 ID 的欄位', () => {
  const { files: [file] } = cases.find(item => item.id === 'rym-rich-personal-opt-in');
  const content = file.content.replace('id=rating_num_l_456123', 'id=rating_num_l_4561234');
  const result = parseInputs('rym', [{ ...file, content }], true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.items[0].listening, null);
  assert.equal(result.items[0].community.rating.value, 8.25);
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
