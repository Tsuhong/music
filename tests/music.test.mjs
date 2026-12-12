import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaults, rating } from '../shared/schemas/music.mjs';
import { latestRating } from '../shared/utils/listening.mjs';
import { root } from '../tools/config.mjs';
import { parseShortReview } from '../tools/importers/douban/records.mjs';
import { parseInputs } from '../tools/importers/input.mjs';
import { importPlan, newRow } from '../tools/processors/import-plan.mjs';
import { updateCommunity, applyCommunity } from '../tools/updaters/community.mjs';
import { assertValid, createStorage, digest, kinds } from '../tools/storage/database.mjs';
import { generatePublic } from '../tools/build/public-data.mjs';

const empty = () => Object.fromEntries(kinds.map(kind => [kind, []]));
const fixture = name => ({ name, content: readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8') });
const at = '2026-12-06T00:00:00.000Z';
const douban = () => parseInputs('douban', [fixture('douban.json')]).items;
const rym = () => parseInputs('rym', [fixture('rym-no-rating.html')], true);
const tmp = t => {
  mkdirSync(join(root, 'local', 'cache'), { recursive: true });
  const path = mkdtempSync(join(root, 'local', 'cache', 'test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};

test('豆瓣短评独立解析日期与 10 分制评分', () => {
  assert.deepEqual(parseShortReview(' 2024. 2. 29\r\n\r\n８.５ '), {
    listenedOn: '2024-02-29', rating: rating(8.5, 10, 'douban'), needsReview: []
  });
  assert.deepEqual(parseShortReview('2026.02.30\n 9 '), {
    listenedOn: null, rating: rating(9, 10, 'douban'), needsReview: ['listenedOn']
  });
  assert.deepEqual(parseShortReview('2024年2月29日\n4 stars'), {
    listenedOn: '2024-02-29', rating: null, needsReview: ['rating']
  });
  assert.deepEqual(parseShortReview('9.5').rating, rating(9.5, 10, 'douban'));
  assert.equal(parseShortReview('2024/02/29\n0').rating.value, 0);
  assert.equal(parseShortReview('2024/02/29\n10.1').rating, null);
});

test('豆瓣 HTML、CSV 解析保留短评换行，标记日期不参与聆听日期', () => {
  const [html, csv] = [
    parseInputs('douban', [fixture('douban.html')]),
    parseInputs('douban', [{ name: 'export.csv', content: 'doubanId,title,artist,review,markedOn\r\n123456789,Synthetic Release,Mock Artist,"2024.02.29\n8.5",2026-01-01\r\n' }])
  ];
  for (const result of [html, csv]) {
    assert.deepEqual(result.errors, []);
    assert.equal(result.items[0].listening.listenedOn, '2024-02-29');
    assert.equal(result.items[0].listening.rating.value, 8.5);
  }
  assert.equal(html.items[0].listening.alternateRating.value, 8);
  assert.equal(douban()[2].listening.listenedOn, null);
});

test('RYM 无个人评分仍导入曲目、社群评分及内嵌封面', () => {
  const input = rym();
  assert.deepEqual(input.errors, []);
  assert.equal(input.items[0].listening, null);
  assert.equal(input.items[0].community.rating.value, 7.5);
  assert.equal(input.items[0].community.rating.original, 3.75);
  assert.equal(input.items[0].album.tracks[0].title, 'Track A');
  assert.ok(input.items[0].coverBase64);
  const result = importPlan(empty(), input.items, {}, at).next;
  assert.equal(result['pop/albums'].length, 1);
  assert.equal(result['pop/listening'].length, 0);
  assert.equal(result['pop/community'].length, 1);
});

test('重复导入保持事件数和人工锁定，跨平台标题相同须确认绑定', () => {
  const database = importPlan(empty(), douban(), {}, at).next;
  assert.equal(database['pop/albums'].length, 2);
  assert.equal(database['pop/listening'].length, 3);
  const album = database['pop/albums'][0];
  const event = database['pop/listening'][0];
  event.rating = rating(9.5, 10, 'manual');
  event.locks = ['rating'];
  event.fieldSources.rating = 'manual';
  const repeated = importPlan(database, douban(), {}, '2026-12-13T00:00:00.000Z');
  assert.deepEqual(repeated.next, database);
  assert.equal(latestRating(database['pop/listening'].filter(row => row.albumId === album.id)), 7.5);
  const input = rym().items;
  const ambiguous = importPlan(database, input, {}, at);
  assert.equal(ambiguous.changes[0].action, 'match');
  assert.deepEqual(ambiguous.next, database);
  const bound = importPlan(database, input, { 0: album.id }, at).next;
  assert.equal(bound['pop/albums'].length, 2);
  assert.equal(bound['pop/albums'][0].rym.id, '987654321');
  assert.equal(bound['pop/listening'][0].rating.value, 9.5);
});

test('存储验证、备份、检测过期预览并恢复中断事务', t => {
  const path = tmp(t);
  for (const kind of kinds) {
    const target = join(path, 'data', kind + '.json');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, '[]\n');
  }
  const db = createStorage(path);
  const previous = db.read();
  const target = join(path, 'data', 'pop', 'albums.json');
  const saved = db.update(data => Object.assign(data, importPlan(data, douban(), {}, at).next), digest(previous));
  assert.equal(db.read()['pop/albums'].length, 2);
  assert.ok(existsSync(join(path, 'local', 'backups', saved.backup)));
  assert.throws(() => db.update(() => {}, digest(previous)), /变化/);
  assert.throws(() => db.update(data => { data['pop/albums'] = []; }), /引用不存在/);
  assert.equal(db.read()['pop/albums'].length, 2);
  writeFileSync(join(path, 'local', 'database.pending.json'), JSON.stringify(previous));
  const lock = join(path, 'local', 'database.lock');
  writeFileSync(lock, String(process.pid));
  assert.throws(() => db.recover(), /运行中的进程/);
  rmSync(lock);
  db.recover();
  assert.deepEqual(JSON.parse(readFileSync(target, 'utf8')), []);
  assert.deepEqual(db.read(), previous);
});

test('社群成功更新时保留人工值，来源失败不改变数据库', async () => {
  const database = importPlan(empty(), rym().items, {}, at).next;
  const score = database['pop/community'][0];
  score.rating = rating(9, 10, 'manual');
  score.locks = ['rating'];
  score.fieldSources.rating = 'manual';
  const result = applyCommunity(database, [{ source: 'rym', platformId: '987654321', rating: 4, ratingCount: 130 }], at);
  assert.equal(result.matched, 1);
  assert.equal(score.rating.value, 9);
  assert.equal(score.ratingCount, 130);
  const previous = createStorage().read();
  const url = process.env.MUSIC_COMMUNITY_URL;
  process.env.MUSIC_COMMUNITY_URL = 'https://example.test/allowed.json';
  try {
    await assert.rejects(updateCommunity([], async () => new Response('', { status: 503 })), /503/);
  } finally {
    if (url === undefined) delete process.env.MUSIC_COMMUNITY_URL;
    else process.env.MUSIC_COMMUNITY_URL = url;
  }
  assert.deepEqual(createStorage().read(), previous);
});

test('古典关系与公开白名单，空库能生成静态资源', async t => {
  const dir = tmp(t);
  await generatePublic(dir, empty(), dir);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'data', 'albums.json'))), []);
  assert.ok(existsSync(join(dir, 'relation-walk', 'explore-3d.bundle.js')));
  const database = importPlan(empty(), douban(), {}, at).next;
  const insert = (name, data) => {
    const row = { ...defaults('classical/' + name), ...newRow('classical/' + name, name + '-demo'), ...data };
    database['classical/' + name].push(row);
    return row.id;
  };
  const composerId = insert('composers', { name: 'Example Composer' });
  const workId = insert('works', { title: 'Example Work', composerId });
  const recordingId = insert('recordings', { title: 'Example Performance', workIds: [workId] });
  const releaseId = insert('releases', { title: 'Example Release', recordingIds: [recordingId] });
  insert('listening', { target: { kind: 'releases', id: releaseId }, rating: rating(8, 10, 'manual') });
  assertValid(database);
  await generatePublic(dir, database, dir);
  const albums = readFileSync(join(dir, 'data', 'albums.json'), 'utf8');
  assert.doesNotMatch(albums, /sourceKey|rawReview|locks|alternateRating|fieldSources|entry-a/);
  const classical = JSON.parse(readFileSync(join(dir, 'data', 'classical.json')));
  assert.equal(classical.recordings[0].workIds[0], workId);
  assert.equal(classical.listening[0].target.id, releaseId);
  assert.equal(classical.listening[0].rating, 8);
  database['classical/recordings'] = [];
  assert.throws(() => assertValid(database), /引用不存在/);
});
