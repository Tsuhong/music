import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { defaults, rating } from '../shared/schemas/music.mjs';
import { latestRating } from '../shared/utils/listening.mjs';
import { root } from '../tools/config.mjs';
import { applyListeningBatch } from '../tools/cli/listening-review.mjs';
import { parseShortReview } from '../tools/importers/douban/records.mjs';
import { parseInputs } from '../tools/importers/input.mjs';
import { importPlan, newRow } from '../tools/processors/import-plan.mjs';
import { assertValid, createStorage, digest, kinds } from '../tools/storage/database.mjs';
import { generatePublic } from '../tools/build/public-data.mjs';
import { cliWorkspace } from './fixtures/cli-workspace.mjs';

const empty = () => Object.fromEntries(kinds.map(kind => [kind, []]));
const fixture = name => ({ name, content: readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8') });
const at = '2026-12-06T00:00:00.000Z';
const douban = () => parseInputs('douban', [fixture('douban.json')]).items;
const rym = () => parseInputs('rym', [fixture('rym-no-rating.html')]);
const tmp = t => {
  mkdirSync(join(root, 'local', 'cache'), { recursive: true });
  const path = mkdtempSync(join(root, 'local', 'cache', 'test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};

const inboxFile = name => 'local/inbox/' + name;
const rymHtml = fixture('rym-no-rating.html').content;

function doubanPage({ comment = '', tracks = '' } = {}) {
  return `<!doctype html>
<!-- Page saved with SingleFile
url: https://music.douban.com/subject/123456789/
-->
<h1>Synthetic Release</h1>
<div id=info><a rel="v:starring">Mock Artist</a><span property="v:initialReleaseDate">2020-05-10</span></div>
<div id=interest_sectl><span class=rating5-t></span><textarea name=comment>${comment}</textarea></div>
<div id=tracklist>${tracks}</div>
<div class=short>2022-01-01<br>1.0</div>`;
}

const editPath = result => result.output[0].slice('編輯草稿 '.length).split('｜')[0];
const confirmImport = (...answers) => ({ interactive: true, answers, confirm: async () => true });

test('補登清單逐筆列出缺項，整批儲存並避免覆蓋或重複新增', async t => {
  const { database, run } = await cliWorkspace(t);
  const work = { kind: 'works', id: 'work' };
  const release = { kind: 'releases', id: 'release' };
  database.update(db => {
    for (const id of ['album-one', 'album-two', 'album-three']) {
      db['pop/albums'].push({ ...newRow('pop/albums', id), title: id });
    }
    const record = (id, albumId, fields) => ({ ...newRow('pop/listening', id), albumId, ...fields });
    db['pop/listening'].push(
      record('missing-rating', 'album-one', {
        listenedOn: '2024-04-10', source: 'douban', sourceKey: 'one', needsReview: ['rating'],
        comment: '豆瓣短評', publicComment: true
      }),
      record('missing-date', 'album-one', { rating: rating(0, 10, 'manual') }),
      record('complete', 'album-three', { listenedOn: '2024-03-01', rating: rating(0, 10, 'manual') })
    );
    db['classical/composers'].push({ ...newRow('classical/composers', 'composer'), name: 'Test Composer' });
    db['classical/works'].push({ ...newRow('classical/works', work.id), title: 'Work', composerId: 'composer' });
    db['classical/recordings'].push({ ...newRow('classical/recordings', 'recording'), title: 'Recording', workIds: [work.id] });
    db['classical/releases'].push({ ...newRow('classical/releases', release.id), title: 'Release', recordingIds: ['recording'] });
    db['classical/listening'].push({ ...newRow('classical/listening', 'classical-review'), target: work });
  });
  const before = database.inspect();
  const [pending] = (await run(['pending', '--list'])).objects;
  assert.deepEqual(pending.incomplete.map(row => row.id), ['missing-date', 'missing-rating', 'classical-review']);
  assert.equal(pending.incomplete[0].rating, 0);
  assert.deepEqual(pending.unlogged.map(row => row.albumId ?? row.target), ['album-two', release]);
  assert.deepEqual(database.inspect(), before);

  const changes = [
    { id: 'missing-rating', albumId: 'album-one', rating: 8.5 },
    { id: 'missing-date', albumId: 'album-one', listenedOn: '2024-02-29' },
    { id: null, albumId: 'album-two', rating: 0 },
    { id: 'classical-review', target: work, rating: 8, listenedOn: '2024-02-29' },
    { id: null, target: release, rating: 6, listenedOn: '2024-03-01' }
  ];
  const save = entries => database.update(db => applyListeningBatch(db, entries)).result;
  assert.throws(() => save([changes[0], { ...changes[1], listenedOn: '2025-02-29' }]), /日期無效/);
  assert.throws(() => save([{ ...changes[0], listenedOn: '2024-01-01' }]), /日期已填寫/);
  assert.deepEqual(database.inspect(), before);
  const result = save(changes);
  assert.equal(result.saved, 5);
  assert.deepEqual(result.unlogged, []);
  assert.deepEqual(result.incomplete.map(row => [row.albumId, row.rating, row.listenedOn]), [['album-two', 0, null]]);
  const after = database.inspect();
  assert.throws(() => save([changes[2]]), /待補項目已變更/);
  assert.deepEqual(database.inspect(), after);
  const edited = after['pop/listening'].find(row => row.id === 'missing-rating');
  assert.equal(edited.listenedOn, '2024-04-10');
  assert.equal(edited.comment, '豆瓣短評');
  assert.deepEqual(edited.fieldSources, { rating: 'manual' });
  assert.deepEqual(edited.needsReview, []);
  assert.equal(after['pop/listening'].find(row => row.id === 'missing-date').listenedOn, '2024-02-29');
  assert.equal(after['classical/listening'].find(row => row.target.id === work.id).rating.value, 8);
  assert.equal(after['classical/listening'].find(row => row.target.id === release.id).listenedOn, '2024-03-01');
});

test('混合 SingleFile 匯入、人工三欄、社群重匯及刪除的完整流程', async t => {
  const { workspace, put, run, database } = await cliWorkspace(t);
  const savedDouban = put(inboxFile('豆瓣 頁面.html'), doubanPage());
  const savedRym = put(inboxFile('RYM.html'), rymHtml);
  put('local/cache/舊位置.html', '<h1>Unrelated page</h1>');
  await run(['i', '--dry-run']);
  assert.equal(database.inspect()['pop/albums'].length, 0);
  assert.equal(existsSync(join(workspace, 'local', 'singlefile-imported')), false);
  const initial = await run(['i'], confirmImport('2', '1'));
  assert.equal(initial.code, 0);
  assert.match(initial.output.join('\n'), /發現可能重複的專輯[\s\S]*\[1\] 合併至現有專輯/);

  const before = database.inspect();
  assert.equal(before['pop/albums'].length, 1);
  const album = before['pop/albums'][0];
  assert.equal(album.douban.id, '123456789');
  assert.equal(album.rym.id, '987654321');
  assert.equal(before['pop/community'][0].ratingCount, 120);
  const listening = before['pop/listening'][0];
  assert.deepEqual(listening.needsReview, ['listenedOn', 'rating']);
  assert.equal(listening.rating, null);
  assert.equal(listening.alternateRating, undefined);
  assert.ok(existsSync(savedDouban) && existsSync(savedRym));

  const path = editPath(await run(['e', listening.id, '--draft']));
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { rating: null, listenedOn: null, comment: null });
  writeFileSync(path, JSON.stringify({ rating: 9.5, listenedOn: '2024-03-01', comment: '本機短評' }));
  await run(['e', '--apply', path, '--confirm']);
  assert.doesNotMatch(readFileSync(join(workspace, 'data/pop/listening.json'), 'utf8'), /本機短評|alternateRating|"locks"/);

  put(inboxFile('複製.html'), rymHtml);
  const nextRym = rymHtml.replace('3.75', '4.1').replace('content="120"', 'content="156"');
  put(inboxFile('RYM.html'), nextRym);
  assert.match((await run(['i'])).output.join('\n'), /跳過已處理或重複檔案 2/);
  put(inboxFile('豆瓣新版.html'), doubanPage({ comment: '2024-02-29\n8.5' }));
  await run(['i'], confirmImport('1'));
  const next = database.inspect();
  assert.equal(next['pop/albums'].length, 1);
  assert.equal(next['pop/community'].length, 1);
  assert.equal(next['pop/community'][0].ratingCount, 156);
  assert.equal(next['pop/community'][0].rating.value, 8.2);
  assert.equal(next['pop/listening'].length, 1);
  assert.equal(next['pop/listening'][0].listenedOn, '2024-03-01');
  assert.equal(next['pop/listening'][0].rating.value, 9.5);
  assert.deepEqual(next['pop/listening'][0].needsReview, []);
  assert.deepEqual(next['local/listening-comments'], [{ id: listening.id, comment: '本機短評' }]);

  const cover = join(workspace, 'data/covers/pop', album.id + '.webp');
  assert.ok(existsSync(cover));
  await run(['rm', album.id]);
  assert.equal(database.inspect()['pop/albums'].length, 1);
  await run(['rm', album.id, '--confirm']);
  const after = database.inspect();
  assert.deepEqual(after['pop/albums'], []);
  assert.deepEqual(after['pop/listening'], []);
  assert.deepEqual(after['pop/community'], []);
  assert.deepEqual(after['local/listening-comments'], []);
  assert.equal(existsSync(cover), false);
  assert.equal(readdirSync(join(workspace, 'local/backups/covers/pop')).length, 1);
  const reimport = await run(['i'], confirmImport('2', '1', '1'));
  assert.equal(reimport.code, 0);
  const restored = database.inspect();
  assert.equal(restored['pop/albums'].length, 1);
  assert.equal(restored['pop/albums'][0].douban.id, album.douban.id);
  assert.equal(restored['pop/albums'][0].rym.id, album.rym.id);
  assert.equal(restored['pop/listening'].length, 1);
  assert.equal(restored['pop/community'].length, 1);
  assert.ok(existsSync(cover));
});

test('預設掃描收件匣時重新匯入已刪除的專輯', async t => {
  const { put, run, database } = await cliWorkspace(t);
  const path = put(inboxFile('rym.html'), rymHtml);
  await run(['i', 'r', path]);
  const [album] = database.inspect()['pop/albums'];
  await run(['rm', album.id, '--confirm']);

  assert.match((await run(['i', '--dry-run'])).output.join('\n'), /新增 1/);
  assert.deepEqual(database.inspect()['pop/albums'], []);

  assert.equal((await run(['i'])).code, 0);
  const restored = database.inspect();
  assert.deepEqual(restored['pop/albums'], [album]);
  assert.equal(restored['pop/community'].length, 1);
  assert.match((await run(['i'])).output.join('\n'), /跳過已處理或重複檔案 1/);
  assert.deepEqual(database.inspect(), restored);
});

test('豆瓣批次逐項更新、新建或跳過，核對整批後才寫入', async t => {
  const { workspace, put, run, database } = await cliWorkspace(t);
  database.update(db => db['pop/albums'].push(
    { ...newRow('pop/albums', 'bound'), title: 'Already bound', douban: { id: '1001', url: null } },
    { ...newRow('pop/albums', 'from-rym'), title: 'Catalogue title', rym: { id: '5001', url: null } }
  ));
  const rows = [
    ['1001', 'Already bound', '8.1'],
    ['1002', 'Different source title', '8.2'],
    ['1003', 'New release', '8.3'],
    ['1004', 'Classical release', '8.4']
  ];
  const input = put(inboxFile('豆瓣清單.html'), rows.map(([id, title, score]) =>
    '<div class="subject-item"><a href="https://music.douban.com/subject/' + id + '/">' + title +
    '</a><span class="comment">2026-01-01<br>' + score + '</span></div>').join('\n'));
  const before = database.inspect();
  const receipts = join(workspace, 'local', 'singlefile-imported');
  await assert.rejects(run(['i', 'd', input, '--confirm']), /需要在互動終端逐項選擇/);

  const aborted = await run(['i', 'd', input], { interactive: true, answers: ['1', 'q'] });
  assert.match(aborted.output.join('\n'), /已取消豆瓣匯入/);
  assert.deepEqual(database.inspect(), before);

  const answers = ['2', '1', '1', 'Catalogue title', '1', '2', '3'];
  for (const confirmed of [false, true]) {
    let confirmations = 0;
    const result = await run(['i', 'd', input, '--confirm'], {
      interactive: true,
      answers: [...answers],
      confirm: async (prompt, explicit) => {
        confirmations++;
        assert.match(prompt, /確認寫入本次豆瓣匯入/);
        assert.equal(explicit, undefined);
        assert.deepEqual(database.inspect(), before);
        assert.equal(existsSync(receipts), false);
        return confirmed;
      }
    });
    assert.equal(result.code, 0);
    assert.equal(confirmations, 1);
    assert.equal(result.output.filter(line => line.includes('[1] 更新既有專輯\n  [2] 新建專輯\n  [3] 跳過此條目')).length, 4);
    assert.match(result.output.join('\n'), /新增 1、更新 2、無變更 0、待匹配 0、略過 1/);
    if (!confirmed) assert.deepEqual(database.inspect(), before);
  }

  const after = database.inspect();
  const added = after['pop/albums'].find(row => row.title === 'New release');
  assert.equal(after['pop/albums'].length, 3);
  assert.equal(after['pop/albums'].find(row => row.id === 'from-rym').douban.id, '1002');
  assert.equal(added.douban.id, '1003');
  assert.deepEqual(new Map(after['pop/listening'].map(row => [row.albumId, row.rating.value])),
    new Map([['bound', 8.1], ['from-rym', 8.2], [added.id, 8.3]]));
  assert.equal(existsSync(receipts), false);
});

test('相同的藝人、年份及曲序可自動配對，略過的來源可重試', async t => {
  const { put, run, database } = await cliWorkspace(t);
  put(inboxFile('douban.html'), doubanPage({ tracks: 'Track A' }));
  put(inboxFile('rym.html'), rymHtml);
  assert.equal((await run(['i'], confirmImport('2'))).code, 0);
  assert.equal(database.inspect()['pop/albums'].length, 1);
  put(inboxFile('rym-edition.html'), rymHtml.replace('987654321', '987654322')
    .replace('/synthetic-release/', '/synthetic-release-deluxe/'));
  assert.equal((await run(['i'])).code, 1);
  await run(['i'], { interactive: true, answers: ['3'] });
  assert.equal(database.inspect()['pop/albums'].length, 1);
  await run(['i'], { interactive: true, answers: ['2'] });
  assert.equal(database.inspect()['pop/albums'].length, 2);
});

test('豆瓣預覽提示短評缺失，補存短評後以第一行日期更新原聆聽紀錄', async t => {
  const { put, run, database } = await cliWorkspace(t);
  const link = '<a href="https://music.douban.com/subject/123456789/">Synthetic Release</a>';
  const path = put(inboxFile('豆瓣清單.html'), `<div class="grid-view">
    <div class="item comment-item sf-unselected"></div>
    <div class="item comment-item"><div class="info"><ul><li class="title">${link}</li></ul></div></div>
  </div>`);
  const missing = await run(['i', 'd', path], confirmImport('2'));
  const [original] = database.inspect()['pop/listening'];
  assert.match(missing.output.join('\n'), /HTML 未包含短評/);
  assert.equal(original.listenedOn, null);

  put(inboxFile('豆瓣清單.html'), `<div class="list-view"><div class="item comment-item">
    <div class="info"><ul><li class="title">${link}</li>
    <li><span class="date">2026-12-16</span></li>
    <li><div>2026.08.28</div><div>8.5</div></li></ul></div></div></div>`);
  const preview = await run(['i', 'd', path, '--dry-run', '--detail']);
  assert.equal(preview.objects[0].listening.listenedOn.after, '2026-08-28');
  assert.deepEqual(database.inspect()['pop/listening'], [original]);

  await run(['i', 'd', path], confirmImport('1'));
  const records = database.inspect()['pop/listening'];
  assert.equal(records.length, 1);
  assert.equal(records[0].id, original.id);
  assert.equal(records[0].listenedOn, '2026-08-28');
  assert.equal(records[0].rating.value, 8.5);
  assert.deepEqual(records[0].needsReview, []);
});

test('豆瓣單張專輯頁只讀取個人短評，新建及重匯沿用同一筆聆聽紀錄', async t => {
  const { put, run, database } = await cliWorkspace(t);
  const albumPage = comment => `<link rel=canonical href=https://music.douban.com/subject/123456789/>
    <meta property=music:musician content="Mock Artist">
    <h1>Synthetic Release</h1>
    <div id=info><span class=pl>发行时间:</span>&nbsp;2020-05-10<br></div>
    <div id=interest_sectl><strong property=v:average>9.5</strong></div>
    <div id=interest_sect_level><div class="j a_stars">
      <span class=mr10>我听过这张唱片</span><span class=color_gray>2026-12-17</span>
      <a class=collect_btn>修改</a><br>我的评价:
      <span id=rating><span class=allstar40>推荐</span></span><br>${comment}
    </div></div>
    <div class=comment-item><a href=https://music.douban.com/subject/123456788/>Another Release</a>
      <span class=short>2022.01.01<br>1.0</span></div>`;
  const path = put(inboxFile('單張專輯.html'), albumPage('<span>2026.10.21\n8.4\n個人短評</span>'));
  const preview = await run(['i', 'd', path, '--dry-run', '--detail']);
  assert.equal(preview.code, 0);
  assert.equal(preview.objects.length, 1);
  assert.equal(preview.objects[0].listening.listenedOn.after, '2026-10-21');
  assert.deepEqual(preview.objects[0].listening.rating.after, rating(8.4, 10, 'douban'));
  assert.equal(database.inspect()['pop/albums'].length, 0);

  assert.equal((await run(['i', 'd', path], confirmImport('2'))).code, 0);
  const initial = database.inspect();
  const [album] = initial['pop/albums'];
  const [original] = initial['pop/listening'];
  assert.equal(initial['pop/albums'].length, 1);
  assert.equal(album.artist, 'Mock Artist');
  assert.equal(album.year, 2020);

  put(inboxFile('單張專輯.html'), albumPage('<span>2026.10.22<br>8.7</span>'));
  assert.equal((await run(['i', 'd', path], confirmImport('1'))).code, 0);
  const updated = database.inspect();
  assert.deepEqual(updated['pop/albums'], [album]);
  assert.equal(updated['pop/listening'].length, 1);
  const [record] = updated['pop/listening'];
  assert.equal(record.id, original.id);
  assert.equal(record.listenedOn, '2026-10-22');
  assert.deepEqual(record.rating, rating(8.7, 10, 'douban'));

  const missing = parseInputs('douban', [{ name: 'no-review.html', content: albumPage('') }]);
  assert.equal(missing.items.length, 1);
  assert.deepEqual(missing.items[0].listening, {
    listenedOn: null, rating: null, needsReview: ['listenedOn', 'rating']
  });
});

test('封面處理失敗的內容可以重試，有效頁面照常匯入', async t => {
  const { workspace, put, run, database } = await cliWorkspace(t);
  const original = rymHtml.match(/base64,([^"]+)/)[1];
  put(inboxFile('無效封面.html'), rymHtml.replace(original, 'aW52YWxpZA=='));
  put(inboxFile('豆瓣.html'), doubanPage());
  await run(['i'], confirmImport('2', '1'));
  const album = database.inspect()['pop/albums'][0];
  assert.equal(album.rym.id, '987654321');
  assert.equal(readdirSync(join(workspace, 'local/singlefile-imported')).length, 1);
  assert.equal((await run(['i', '--no-cover'])).code, 0);
  assert.equal(readdirSync(join(workspace, 'local/singlefile-imported')).length, 2);
  assert.equal(database.inspect()['pop/albums'].length, 1);
});

test('已匯入的 RYM 頁面可補回封面並保留後續更新的資料', async t => {
  const { workspace, put, run, database } = await cliWorkspace(t);
  const original = put(inboxFile('RYM.html'), rymHtml);
  assert.equal((await run(['i', 'r', original, '--no-cover'])).code, 0);
  const updated = put('local/RYM-new.html', rymHtml.replace('3.75', '4.1').replace('Track A', 'Updated track'));
  assert.equal((await run(['i', 'r', updated, '--no-cover'])).code, 0);
  const before = database.inspect();
  const [album] = before['pop/albums'];
  const cover = join(workspace, 'data/covers/pop', album.id + '.webp');
  assert.equal(album.tracks[0].title, 'Updated track');
  assert.equal(before['pop/community'][0].rating.value, 8.2);

  assert.match((await run(['i', 'r', '--no-cover'])).output.join('\n'), /跳過已處理或重複檔案 1/);
  assert.match((await run(['i', 'r', '--dry-run'])).output.join('\n'), /無變更｜新增封面/);
  assert.equal(existsSync(cover), false);
  const result = await run(['i', 'r']);
  assert.equal(result.code, 0);
  assert.match(result.output.join('\n'), /無變更｜新增封面/);
  assert.equal(readFileSync(cover).toString('ascii', 8, 12), 'WEBP');
  assert.deepEqual(database.inspect(), before);
  assert.match((await run(['i', 'r'])).output.join('\n'), /跳過已處理或重複檔案 1/);
});

test('RYM 讀取有值的桌面版總長，已匯入的原檔也可補回時長', async t => {
  const { put, run, database } = await cliWorkspace(t);
  const html = rymHtml.replace('<ul id="tracks"><li>', `
    <ul id="tracks_mobile" class="sf-hidden"><li><span class="tracklist_total"></span></li></ul>
    <ul id="tracks"><li itemscope itemtype="https://schema.org/MusicRecording">`)
    .replace('<span class="tracklist_duration">3:10</span>',
      '<span class="tracklist_duration" itemprop="duration" content="PT0M00S"></span>')
    .replace(/<\/ul>(\r?\n<\/div>)/, '<li><span class="tracklist_total">Total length: 49:55</span></li></ul>$1');
  const file = put(inboxFile('RYM.html'), html);
  const args = ['i', 'r', file, '--no-cover'];
  assert.equal((await run(args)).code, 0);
  const [imported] = database.inspect()['pop/albums'];
  assert.equal(imported.durationSeconds, 2995);
  assert.equal(imported.avgTrackSeconds, 2995);
  assert.equal(imported.tracks[0].durationSeconds, null);

  const newer = put('local/RYM-new.html', html.replace('3.75', '4.1').replace('Track A', 'Updated track')
    .replace('Total length: 49:55', 'Total length:'));
  assert.equal((await run(['i', 'r', newer, '--no-cover'])).code, 0);
  // Reproduce a library imported before the total was recognized, keeping its receipt.
  database.update(db => Object.assign(db['pop/albums'][0], { durationSeconds: null, avgTrackSeconds: null }));
  const before = database.inspect();
  assert.equal(before['pop/community'][0].rating.value, 8.2);
  assert.equal(before['pop/albums'][0].tracks[0].title, 'Updated track');
  assert.match((await run(['i', 'r', newer, '--no-cover'])).output.join('\n'), /跳過已處理或重複檔案 1/);

  const preview = await run([...args, '--dry-run', '--detail']);
  assert.deepEqual(preview.objects, [{ album: {
    durationSeconds: { before: null, after: 2995 }, avgTrackSeconds: { before: null, after: 2995 }
  } }]);
  assert.deepEqual(database.inspect(), before);
  assert.equal((await run(args)).code, 0);
  Object.assign(before['pop/albums'][0], { durationSeconds: 2995, avgTrackSeconds: 2995 });
  assert.deepEqual(database.inspect(), before);
  assert.match((await run(args)).output.join('\n'), /跳過已處理或重複檔案 1/);
});

test('編輯草稿限制為三欄、驗證日期及版本，新增聆聽可獨立儲存', async t => {
  const { put, run, database } = await cliWorkspace(t);
  put(inboxFile('豆瓣.html'), doubanPage({ comment: '2024-02-29\n8.5' }));
  await run(['i'], confirmImport('2'));
  const album = database.inspect()['pop/albums'][0];
  const path = editPath(await run(['e', album.id, '--listening', 'new', '--draft']));
  writeFileSync(path, JSON.stringify({ rating: 8, listenedOn: '2025-02-29' }));
  await assert.rejects(run(['e', '--apply', path, '--confirm']), /listenedOn/);
  writeFileSync(path, JSON.stringify({ artist: '不可修改' }));
  await assert.rejects(run(['e', '--apply', path, '--confirm']), /草稿只接受/);
  writeFileSync(path, JSON.stringify({ rating: 8, listenedOn: '2025-02-28' }));
  await run(['e', '--apply', path, '--confirm']);
  assert.equal(database.inspect()['pop/listening'].length, 2);
  await assert.rejects(run(['e', '--apply', path, '--confirm']), /資料庫已變更/);
});

test('Windows 匯入啟動器可以接收含有空格的中文檔名', async t => {
  if (process.platform !== 'win32') return t.skip('Windows 專用啟動器');
  const { workspace, put, database } = await cliWorkspace(t);
  const html = put('local/中文 發行.html', rymHtml);
  const result = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'import-singlefile.cmd', html], {
    cwd: workspace, encoding: 'utf8', windowsHide: true
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(database.inspect()['pop/albums'].length, 1);
});

test('m g lists unregistered tags and assigns multiple families by name', async t => {
  const { workspace, put, run, node, database } = await cliWorkspace(t);
  put('data/taxonomy/genre-families.json', readFileSync(join(root, 'data/taxonomy/genre-families.json')));
  const path = put('data/taxonomy/genre-mapping.json', '[]\n');
  const mapping = () => JSON.parse(readFileSync(path, 'utf8'));
  database.update(db => {
    db['pop/albums'].push({ ...newRow('pop/albums', 'test-release'), title: 'Test release' });
    db['pop/community'].push({ ...newRow('pop/community', 'test-community'),
      albumId: 'test-release', genres: ['Jazz Pop'] });
  });

  assert.match((await run(['help'])).output[0], /m genre \/ g/);
  assert.match((await run(['g'])).output[0], /Jazz Pop\t建議家族 jazz, pop/);
  assert.match((await run(['g', 'f'])).output.join('\n'), /^pop\tPop$/m);
  assert.deepEqual(mapping(), []);

  const args = ['g', 'set', 'Jazz Pop', 'jazz,pop', '--alias', 'Pop Jazz'];
  const launch = { cwd: workspace, encoding: 'utf8', windowsHide: true };
  const result = process.platform === 'win32' ?
    spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'm.cmd', ...args], launch) :
    spawnSync('sh', ['./m', ...args], launch);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.deepEqual(mapping()[0], {
    id: 'raw:jazz%20pop', name: 'Jazz Pop', aliases: ['Pop Jazz'], familyIds: ['jazz', 'pop'], status: 'confirmed'
  });
  assert.deepEqual((await run(['genre', 'pending'])).output, ['0 筆待確認。']);
  await assert.rejects(run(['g', 'set', 'Jazz Pop', 'jazz', '--families', 'pop']), /只指定一組/);
  await assert.rejects(run(['g', 'set', 'Jazz Pop', 'missing']), /家族引用無效/);
  assert.deepEqual(mapping()[0].familyIds, ['jazz', 'pop']);

  const legacy = node('tools/cli/genre-taxonomy.mjs', 'set', 'raw:jazz%20pop', '--zh', '爵士流行');
  assert.equal(legacy.status, 0, legacy.stderr);
  assert.equal(mapping()[0].zh, '爵士流行');
  await run(['g', 'set', 'Pop Jazz', '--families=']);
  assert.equal(mapping()[0].status, 'pending');
  database.update(db => db['pop/community'][0].genres.push('Other Genre'));
  assert.match((await run(['g', 's'])).output[0], /新增 1 筆/);
  assert.match((await run(['g', 's'])).output[0], /新增 0 筆/);
  assert.match((await run(['g', 'c'])).output[0], /2 筆已保存映射，0 筆可同步/);
});

test('m g accept previews and applies pending suggestions in one confirmed batch', async t => {
  const { put, run, node, database } = await cliWorkspace(t);
  put('data/taxonomy/genre-families.json', readFileSync(join(root, 'data/taxonomy/genre-families.json')));
  const saved = [
    { id: 'library-jazz', name: 'Library Jazz', zh: '圖書館爵士', aliases: ['Library Bop'], familyIds: [], status: 'pending' },
    { id: 'folk-jazz', name: 'Folk Jazz', aliases: [], familyIds: ['folk'], status: 'confirmed' }
  ];
  const initial = JSON.stringify(saved);
  const path = put('data/taxonomy/genre-mapping.json', initial);
  const mapping = () => readFileSync(path, 'utf8');
  database.update(db => {
    db['pop/albums'].push({ ...newRow('pop/albums', 'test-release'), title: 'Test release' });
    db['pop/community'].push({ ...newRow('pop/community', 'test-community'),
      albumId: 'test-release', genres: ['Jazz Pop', 'Other Genre', 'Folk Jazz'] });
  });

  const preview = await run(['genre', 'accept', '--dry-run'], {
    confirm: async () => assert.fail('dry-run must not ask for confirmation')
  });
  assert.deepEqual(preview.output, ['Library Jazz\tjazz', 'Jazz Pop\tjazz, pop', '2 筆可批量確認，1 筆沒有家族建議。']);
  assert.equal(mapping(), initial);
  const cancelled = await run(['g', 'a'], { interactive: true, confirm: async () => false });
  assert.match(cancelled.output.at(-1), /已取消/);
  assert.equal(mapping(), initial);
  await assert.rejects(run(['g', 'a', '--dry-run', '--confirm']), /不能同時使用/);

  await assert.rejects(run(['g', 'a'], {
    interactive: true,
    confirm: async () => {
      database.update(db => db['pop/community'][0].genres.push('Ambient Rock'));
      return true;
    }
  }), /家族建議已變更/);
  assert.equal(mapping(), initial);

  const result = node('tools/cli/shortcut.mjs', 'g', 'a', '--confirm');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /已確認 3 筆/);
  const confirmed = mapping();
  assert.deepEqual(JSON.parse(confirmed), [
    { ...saved[0], familyIds: ['jazz'], status: 'confirmed' }, saved[1],
    { id: 'raw:ambient%20rock', name: 'Ambient Rock', aliases: [], familyIds: ['ambient', 'rock'], status: 'confirmed' },
    { id: 'raw:jazz%20pop', name: 'Jazz Pop', aliases: [], familyIds: ['jazz', 'pop'], status: 'confirmed' }
  ]);
  assert.match((await run(['g'])).output[0], /Other Genre\t建議家族 —/);
  const repeated = await run(['g', 'a'], { confirm: async () => assert.fail('nothing new to confirm') });
  assert.deepEqual(repeated.output, ['0 筆可批量確認，1 筆沒有家族建議。']);
  assert.equal(mapping(), confirmed);
});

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
  assert.equal(html.items[0].listening.alternateRating, undefined);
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

test('重复导入保持事件数和人工评分，跨平台标题相同须确认绑定', () => {
  const database = importPlan(empty(), douban(), {}, at).next;
  assert.equal(database['pop/albums'].length, 2);
  assert.equal(database['pop/listening'].length, 3);
  const album = database['pop/albums'][0];
  const event = database['pop/listening'][0];
  event.rating = rating(9.5, 10, 'manual');
  event.fieldSources = { rating: 'manual' };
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
