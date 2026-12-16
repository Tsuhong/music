import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import sharp from 'sharp';
import { defaults, legacyOptionalTables } from '../shared/schemas/music.mjs';
import { currentSeason, seasonForDate, seasonInfo, compareSeasons } from '../shared/utils/seasons.mjs';
import { markdownText, renderMarkdown, reviewExcerpt } from '../shared/utils/markdown.mjs';
import { root } from '../tools/config.mjs';
import { createStorage, digest, kinds, uid } from '../tools/storage/database.mjs';
import { createEditorial } from '../tools/importers/editorial.mjs';
import { generatePublic } from '../tools/build/public-data.mjs';
import { cliWorkspace } from './fixtures/cli-workspace.mjs';

test('從終端建立古典引用、隱藏風格標註，以及編輯與公開評論和季度推介', async t => {
  const { workspace, put, run, node, database } = await cliWorkspace(t);
  const save = (table, fields) => {
    const path = put('local/record.json', JSON.stringify(fields));
    const result = node('tools/cli/music.mjs', 'save', table, path);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).result.id;
  };
  const composer = save('classical/composers', { name: '示範 作曲家' });
  const work = save('classical/works', { title: '示範 作品', composerId: composer });
  const recording = save('classical/recordings', { title: '示範 錄音', workIds: [work] });
  const release = save('classical/releases', { title: '示範 唱片', recordingIds: [recording] });
  const listened = save('classical/listening', { target: { kind: 'releases', id: release }, listenedOn: '2026-01-02' });
  assert.equal((await run(['find', '示範 作品', '--table', 'classical/works'])).objects[0][0].id, work);
  save('classical/listening', { id: listened, rating: { value: 8, original: 8, scale: 10, source: 'manual' } });
  assert.equal(database.read()['classical/listening'][0].rating.value, 8);

  const moment = save('pop/style-moments', { targetId: 'dominant-synthetic-target', hidden: true, note: '本機註記' });
  assert.equal(database.read()['pop/style-moments'][0].id, moment);

  const markdown = put('local/評論 範例.md', '---\ntitle: 音樂評論\nslug: cli-essay\n---\n# 聆聽\n\n![題圖](image.png)\n');
  await run(['editorial', 'import', markdown]);
  const review = (await run(['editorial', 'list'])).objects[0].drafts[0].key;
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#c8aabb' } }).png().toBuffer();
  const image = put('local/題圖 檔.png', png);
  await run(['editorial', 'image', review, image, '--source', 'image.png']);
  await run(['editorial', 'image', review, image, '--cover']);
  const related = await run(['editorial', 'relate', review, 'classical/works', work, '--role', 'primary']);
  const editFile = related.output[0].split('｜').at(-1);
  const body = JSON.parse(readFileSync(editFile, 'utf8'));
  body.row.subtitle = '本機草稿';
  writeFileSync(editFile, JSON.stringify(body));
  await run(['editorial', 'save', editFile]);
  await assert.rejects(run(['editorial', 'save', editFile]), /草稿已变更/);
  const preview = await run(['editorial', 'preview', review]);
  const html = readFileSync(preview.output[0].slice('在瀏覽器開啟本機預覽 '.length), 'utf8');
  assert.match(html, /本機草稿/);
  assert.match(html, /\.\/covers\/editorial\//);
  assert.equal(database.read()['editorial/reviews'].length, 0);
  const published = (await run(['editorial', 'publish', review, '--confirm'])).objects[0].id;

  await run(['editorial', 'open', 'quarter']);
  const quarter = (await run(['editorial', 'list'])).objects[0].drafts.find(row => row.type === 'quarter').key;
  await run(['editorial', 'select', quarter, 'albums', 'classical/releases', release]);
  const track = await run(['editorial', 'track', quarter, '示範 單曲', '示範 藝人']);
  const quarterFile = track.output[0].split('｜').at(-1);
  const quarterDraft = JSON.parse(readFileSync(quarterFile, 'utf8'));
  quarterDraft.selections.forEach(row => { row.recommendationMarkdown = '試聽心得'; });
  quarterDraft.selections[0].reviewId = published;
  writeFileSync(quarterFile, JSON.stringify(quarterDraft));
  await run(['editorial', 'save', quarterFile]);
  await run(['editorial', 'publish', quarter, '--confirm']);
  const db = database.read();
  assert.equal(db['editorial/selections'].length, 2);
  assert.equal(db['pop/tracks'].length, 1);
  assert.equal(db['editorial/reviews'][0].relatedMusic[0].id, work);
  assert.ok(existsSync(join(workspace, 'data', db['editorial/reviews'][0].cover)));
  await assert.rejects(run(['editorial', 'delete', 'review', published, '--confirm']), /解除关联/);
  await run(['editorial', 'delete', 'review', published, '--confirm', '--detach']);
  assert.equal(database.read()['editorial/reviews'].length, 0);
});

const base64 = value => Buffer.from(value).toString('base64');
const row = (kind, id, fields) => ({ ...defaults(kind), id, ...fields });

test('自定义季节边界按上海日期计算，跨年和闰日按起始年归档', () => {
  const edges = {
    '2027-01-01': '2026-winter', '2027-02-28': '2026-winter', '2027-03-01': '2027-spring',
    '2027-05-31': '2027-spring', '2027-06-01': '2027-summer', '2027-08-31': '2027-summer',
    '2027-09-01': '2027-autumn', '2027-11-30': '2027-autumn', '2027-12-01': '2027-winter',
    '2028-02-29': '2027-winter', '2028-03-01': '2028-spring'
  };
  for (const [date, expected] of Object.entries(edges)) assert.equal(seasonForDate(date), expected);
  for (const date of ['2027-02-29', '2027-04-31', '2027-00-02', '2027-13-01']) assert.equal(seasonForDate(date), null);
  assert.equal(seasonInfo('2026-winter').endsOn, '2027-02-28');
  assert.equal(seasonInfo('2027-winter').endsOn, '2028-02-29');
  assert.equal(currentSeason(new Date('2027-02-28T16:00:00Z')), '2027-spring');
  assert.deepEqual(['2026-summer', '2026-autumn', '2027-spring', '2026-winter'].sort(compareSeasons),
    ['2027-spring', '2026-winter', '2026-autumn', '2026-summer']);
});

test('Markdown 安全渲染、脚注、目录及章首纯文本摘要', () => {
  const markdown = '# 标题\n\n**加粗**[^foot]\n\n<script>alert(1)</script>\n\n[危险](javascript:alert(1))\n\n[^foot]: 脚注';
  const { html, headings } = renderMarkdown(markdown, { namespace: 'review' });
  assert.deepEqual(headings.map(item => item.title), ['標題']);
  assert.match(html, /<h1[^>]*data-heading="section"[^>]*lang="zh-Hant-HK">標題<\/h1>/);
  assert.match(html, /<strong>加粗<\/strong>/);
  assert.match(html, /class="footnotes"/);
  assert.doesNotMatch(html, /<script|href="javascript:/);
  assert.match(renderMarkdown('[评论](/music/reviews/)', { assetPrefix: '/project' }).html, /href="\/project\/music\/reviews\/"/);
  const localized = renderMarkdown('听这张《流行乐》唱片。\n\n> 保留这段引文\n\n`原始链接`').html;
  assert.match(localized, /聽這張《流行乐》唱片/);
  assert.match(localized, /保留这段引文/);
  assert.match(localized, /<code>原始链接<\/code>/);
  assert.equal(reviewExcerpt(markdownText('正文 **强调** ![示意](temporary.png)')).trim(), '正文 强调');
  const text = '音'.repeat(140) + '。' + '乐'.repeat(60);
  assert.equal(reviewExcerpt(text), '音'.repeat(140) + '。');
});

test('评论和季度编辑、图片、旧库、引用、事务和静态清理', async t => {
  const cache = join(root, 'local', 'cache');
  mkdirSync(cache, { recursive: true });
  const workspace = mkdtempSync(join(cache, 'editorial-test-'));
  t.after(() => {
    const path = realpathSync(workspace);
    if (path.startsWith(realpathSync(cache) + sep)) rmSync(path, { recursive: true, force: true });
  });
  const output = join(workspace, 'public');
  for (const kind of kinds.filter(kind => !legacyOptionalTables.includes(kind))) {
    const path = join(workspace, 'data', kind + '.json');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '[]\n');
  }
  const db = createStorage(workspace);
  const editor = createEditorial(workspace);
  const exports = name => JSON.parse(readFileSync(join(output, 'data', name + '.json'), 'utf8'));
  const published = () => generatePublic(output, db.read(), workspace);
  const save = draft => editor.saveEditorial(draft);
  const publish = draft => editor.publishEditorial({ ...draft, confirmed: true }).result;
  assert.deepEqual(db.read()['editorial/reviews'], []);
  const seed = db.update(data => {
    data['pop/albums'].push(row('pop/albums', 'album-a', { title: '同名唱片', artist: '音乐家 A', year: 1987,
      tracks: [{ title: '片段', durationSeconds: 62 }] }));
    data['pop/albums'].push(row('pop/albums', 'album-b', { title: '同名唱片', artist: '音乐家 B' }));
    data['classical/composers'].push(row('classical/composers', 'composer-a', { name: '作曲家' }));
    data['classical/works'].push(row('classical/works', 'work-a', { composerId: 'composer-a', title: '作品' }));
    data['classical/recordings'].push(row('classical/recordings', 'recording-a', {
      workIds: ['work-a'], performers: ['演奏者'], title: '录音'
    }));
    data['classical/releases'].push(row('classical/releases', 'release-a', { recordingIds: ['recording-a'], title: '古典发行' }));
  });
  const legacy = JSON.parse(readFileSync(join(workspace, 'local', 'backups', seed.backup), 'utf8'));
  for (const kind of legacyOptionalTables) delete legacy[kind];
  writeFileSync(join(workspace, 'local', 'backups', seed.backup), JSON.stringify(legacy));
  const md = '---\ntitle: 音乐评论\ndate: 2026-12-04\nslug: essay-one\ntags: [唱片, 钢琴]\n---\n\n# 听感\n\n正文全文搜索\n\n![唱片][art]\n\n[art]: <art disc.png> "图注"\n';
  const parsed = editor.parseEditorialMarkdown({ base64: base64(md) });
  assert.deepEqual(parsed.fields.tags, ['唱片', '钢琴']);
  let draft = editor.openEditorial({ type: 'review' });
  Object.assign(draft.row, parsed.fields, { category: 'mixed', relatedMusic: [
    { kind: 'pop/albums', id: 'album-b', role: 'primary' }, { kind: 'classical/works', id: 'work-a' },
    { kind: 'classical/recordings', id: 'recording-a' }, { kind: 'classical/releases', id: 'release-a' }
  ] });
  draft = save(draft);
  assert.match(editor.parseEditorialMarkdown({ base64: base64(md) }).drafts[0].slug, /essay-one/);
  const preview = editor.editorialPreview({ key: draft.key, markdown: draft.row.bodyMarkdown });
  assert.deepEqual(preview.warnings, ['art%20disc.png']);
  assert.throws(() => publish(draft), /未关联/);
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#98694f' } }).png().toBuffer();
  const asset = await editor.uploadEditorialImage({
    key: draft.key, base64: base64(png), markdown: draft.row.bodyMarkdown, source: preview.warnings[0]
  });
  draft.row.bodyMarkdown = asset.markdown;
  draft.row.cover = asset.ref;
  draft.row.coverCaption = '照片';
  draft = save(draft);
  assert.ok(editor.previewEditorialImage(draft.key, asset.ref));
  assert.match(editor.editorialPreview({ key: draft.key, markdown: draft.row.bodyMarkdown }).html, /圖注/);
  assert.equal(existsSync(join(workspace, 'data', asset.ref.slice(1))), false);
  await published();
  assert.deepEqual(exports('reviews'), []);
  assert.throws(() => editor.publishEditorial(draft), /确认/);
  const original = publish(draft);
  assert.equal(original.slug, 'essay-one');
  assert.equal(editor.parseEditorialMarkdown({ base64: base64(md) }).matches[0].id, original.id);
  const edit = editor.openEditorial({ type: 'review', id: original.id });
  Object.assign(edit.row, { title: '改题', slug: 'attempted-change' });
  const saved = save(edit);
  assert.equal(db.read()['editorial/reviews'][0].title, '音乐评论');
  assert.equal(publish(saved).slug, original.slug);
  const duplicate = editor.openEditorial({ type: 'review' });
  Object.assign(duplicate.row, { title: '重复', slug: original.slug, bodyMarkdown: '正文', writtenOn: '2026-12-01' });
  assert.throws(() => publish(save(duplicate)), /重复 slug/);
  assert.throws(() => db.update(data => { data['classical/works'] = []; }), /引用不存在/);

  let quarter = editor.openEditorial({ type: 'quarter' });
  Object.assign(quarter.row, { year: 2026, season: 'winter', introduction: '编者按' });
  const track = uid(), single = uid();
  quarter.tracks = [
    { id: track, title: '片段', artist: '音乐家 A', durationSeconds: 62, releaseYear: 1987, albumId: 'album-a' },
    { id: single, title: '独立单曲', artist: '音乐家 C', links: ['https://example.test/listen?source=music'] }
  ];
  const selection = (section, kind, id, title, reviewId = null) =>
    ({ id: uid(), section, target: { kind, id }, recommendationMarkdown: '**' + title + '**', reviewId });
  quarter.selections = [
    selection('albums', 'classical/releases', 'release-a', '古典推介', original.id),
    selection('albums', 'pop/albums', 'album-a', '旧唱片推介'),
    selection('tracks', 'pop/tracks', track, '专辑曲目'),
    selection('tracks', 'pop/tracks', single, '手动录入')
  ];
  quarter = save(quarter);
  assert.deepEqual(db.read()['pop/tracks'], []);
  assert.deepEqual(db.read()['editorial/quarters'], []);
  quarter.selections.push(selection('albums', 'pop/albums', 'album-a', '重复'));
  assert.throws(() => publish(save(quarter)), /重复推介/);
  assert.deepEqual(db.read()['pop/tracks'], []);
  quarter = editor.openEditorial({ key: quarter.key });
  quarter.selections.pop();
  assert.equal(publish(save(quarter)).id, '2026-winter');
  let spring = editor.openEditorial({ type: 'quarter' });
  Object.assign(spring.row, { year: 2027, season: 'spring' });
  spring.selections = [selection('albums', 'pop/albums', 'album-a', '下一期有独立推介语')];
  spring = save(spring);
  publish(spring);
  const repeatedIssue = editor.openEditorial({ type: 'quarter' });
  Object.assign(repeatedIssue.row, { year: 2026, season: 'winter' });
  assert.throws(() => save(repeatedIssue), /已有公开版本/);
  await published();
  const winter = exports('quarters/2026-winter');
  assert.deepEqual(winter.sections.albums.map(item => item.id), ['release-a', 'album-a']);
  assert.equal(winter.sections.albums[0].artist, '演奏者');
  assert.equal(winter.sections.albums[0].reviews[0].slug, 'essay-one');
  assert.equal(winter.sections.tracks[0].album.id, 'album-a');
  assert.deepEqual(exports('quarters').map(item => item.id), ['2027-spring', '2026-winter']);
  assert.equal(exports('reviews')[0].bodyMarkdown, undefined);
  assert.match(exports('reviews-search')['essay-one'], /全文搜索/);
  assert.equal(exports('editorial-related')['pop/albums/album-a'].quarters.some(item => item.track === '片段'), true);
  assert.equal(exports('editorial-related')['classical/works/work-a'].reviews[0].slug, 'essay-one');
  assert.equal(existsSync(join(output, asset.ref.slice(1))), true);
  const revision = digest(db.read());
  assert.throws(() => editor.deleteEditorial({ type: 'review', id: original.id, confirmed: true, revision }), /引用不存在/);
  const deletion = editor.deleteEditorial({ type: 'review', id: original.id, confirmed: true, revision, detach: true });
  editor.deleteEditorial({ type: 'quarter', id: '2026-winter', confirmed: true, revision: digest(db.read()) });
  await published();
  assert.equal(existsSync(join(output, 'data', 'reviews', 'essay-one.json')), false);
  assert.equal(existsSync(join(output, 'data', 'quarters', '2026-winter.json')), false);
  assert.equal(existsSync(join(output, asset.ref.slice(1))), false);
  assert.equal(db.read()['pop/tracks'].length, 2);
  db.restore(deletion.backup);
  assert.equal(existsSync(join(workspace, 'data', asset.ref.slice(1))), true);
  writeFileSync(join(workspace, 'local', 'database.pending.json'), JSON.stringify(legacy));
  db.recover();
  assert.deepEqual(db.read()['editorial/reviews'], []);
  assert.deepEqual(db.read()['pop/tracks'], []);
  assert.equal(existsSync(join(workspace, 'data', asset.ref.slice(1))), false);
});
