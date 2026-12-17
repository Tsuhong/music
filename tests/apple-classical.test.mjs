import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { cliWorkspace } from './fixtures/cli-workspace.mjs';

const item = (key, content) => `<div data-testid=${key}>${content}</div>`;
const row = (title, subtitle, { heading = '', selected = false } = {}) =>
  `<div data-testid=list-page-item aria-selected=${selected}>${item('list-page-item-heading', heading)}
    ${item('list-page-item-title', title)}${item('list-page-item-subtitle', subtitle)}</div>`;
const snapshot = (kind, rows, detail, total = rows.length) =>
  `<!doctype html><!-- Page saved with SingleFile
url: https://classical.music.apple.com/library/${kind}
-->${item('list-page', `<div data-testid=virtual-rows style="min-height:${total * 60}px;--rowHeight:60px">
  ${rows.join('')}</div>`)}${detail == null ? '' : item('details-container', detail)}`;
const header = (title, artists, art = '') => item('container-detail-header',
  item('non-editable-product-title', title) + item('product-subtitles', artists.map(name => `<a>${name}</a>`).join('')) + art);

test('Apple Classical 每份快照只匯入右側主條目並可補封面及重匯', async t => {
  const { database, put, run, workspace } = await cliWorkspace(t);
  const image = await sharp({ create: { width: 12, height: 12, channels: 3, background: 'red' } }).webp().toBuffer();
  const art = `<img srcset="data:image/webp;base64,${image.toString('base64')} 12w">`;
  const title = '第一號鋼琴奏鳴曲';
  const workTitle = title + ', Op. 5';
  const composerName = '珍・範例';
  const details = [
    header('右側唱片', ['亞歷克斯'], art),
    item('tracklist', item('work-header',
      item('work-header-first-row', '另一位作曲家') + item('work-header-second-row', '另一部作品')) +
      item('track-list-item', item('track-title-by-line', '<a>Alex Piano</a>'))),
    item('shelf-list-item-title', 'Unsaved recommendation')
  ].join('');
  const paths = [
    put('local/inbox/唱片.html', snapshot('albums', [
      row('Selected Album', 'Alex Piano', { selected: true }), row('List Only Album', 'Sam Piano')
    ], details, 17)),
    put('local/inbox/作品.html', snapshot('works', [
      row('Piano Sonata No. 1', 'Op. 5', { heading: 'Example', selected: true }), row('Another Work', 'Op. 5')
    ], item('work-header-title', title) + item('work-header-composer', composerName) + item('work-header-subtitle', 'Op. 5'))),
    put('local/inbox/錄音.html', snapshot('recordings', [
      row('Example: Piano Sonata No. 1, Op. 5', 'Alex Piano', { selected: true }), row('Other Recording', 'Sam Piano')
    ], header(workTitle, ['亞歷克斯']) + item('ellipse-lockup',
      item('ellipse-lockup__title', composerName) + item('ellipse-lockup__sub-title', '作曲家')))),
    put('local/inbox/作曲家.html', snapshot('composers', [
      row('Jane Example', 'Composer', { selected: true }), row('Other Composer', 'Composer')
    ], item('artist-header-name', composerName) + item('artist-subtitle', 'Composer · 1881–1955')))
  ];
  const preview = await run(['i', 'c', ...paths, '--dry-run', '--detail']);
  assert.equal(preview.code, 0, preview.output.join('\n'));
  assert.equal(preview.output.filter(line => line.includes('右側詳情]')).length, 4);
  assert.equal(database.inspect()['classical/releases'].length, 0);
  assert.equal(existsSync(join(workspace, 'data', 'covers', 'classical')), false);
  assert.equal(existsSync(join(workspace, 'local', 'backups')), false);

  const imported = await run(['i', '--no-cover']);
  assert.equal(imported.code, 0, imported.output.join('\n'));
  const data = database.inspect();
  const [composer] = data['classical/composers'];
  assert.equal(data['classical/composers'].length, 1);
  assert.equal(composer.name, composerName);
  assert.equal(composer.born, 1881);
  assert.equal(composer.died, 1955);
  assert.equal(data['classical/works'].length, 1);
  const [work] = data['classical/works'];
  assert.equal(work.title, title);
  assert.equal(work.composerId, composer.id);
  assert.equal(data['classical/recordings'].length, 1);
  assert.equal(data['classical/recordings'][0].title, workTitle);
  assert.deepEqual(data['classical/recordings'][0].workIds, [work.id]);
  assert.deepEqual(data['classical/listening'], []);

  assert.equal(data['classical/releases'].length, 1);
  const [release] = data['classical/releases'];
  assert.equal(release.title, '右側唱片');
  assert.deepEqual(release.artists, ['亞歷克斯']);
  assert.deepEqual(release.recordingIds, []);
  assert.equal(release.releasedOn, null);

  database.update(db => { db['classical/releases'].find(row => row.id === release.id).notes = '手動備註'; });
  const before = database.inspect();
  const reimported = await run(['i', 'c', ...paths]);
  assert.equal(reimported.code, 0, reimported.output.join('\n'));
  assert.deepEqual(database.inspect(), before);
  assert.equal(existsSync(join(workspace, 'data', 'covers', 'classical', release.id + '.webp')), true);

  const detailSnapshot = put('唱片補錄.html', snapshot('albums', [], header('右側唱片', ['亞歷克斯']) +
    item('tracklist-footer-description', '2010年3月4日') + item('tracklist-footer-link', 'Example Label')));
  const supplemented = await run(['i', 'c', detailSnapshot]);
  assert.equal(supplemented.code, 0, supplemented.output.join('\n'));
  const supplementedReleases = database.inspect()['classical/releases'];
  assert.equal(supplementedReleases.length, 1);
  assert.equal(supplementedReleases[0].id, release.id);
  assert.equal(supplementedReleases[0].releasedOn, '2010-03-04');
  assert.equal(supplementedReleases[0].label, 'Example Label');
  assert.equal(supplementedReleases[0].notes, '手動備註');
  assert.equal((await run(['check'])).code, 0);
});

test('古典匯入需要右側詳情並可保留未入庫的作曲家署名', async t => {
  const { put, run, database } = await cliWorkspace(t);
  const invalid = put('無效.html', snapshot('artists', [row('A performer', 'Piano')]));
  const listOnly = put('作曲家清單.html', snapshot('composers', [row('Composer in List', 'Composer', { selected: true })]));
  const valid = put('作品.html', snapshot('works', [], item('work-header-title', '獨立作品') +
    item('work-header-composer', '未入庫的作曲家')));
  const result = await run(['i', 'c', invalid, listOnly, valid]);
  assert.equal(result.code, 1);
  assert.ok(result.output.some(line => line.includes('未匯入｜無效.html')));
  assert.ok(result.output.some(line => line.includes('找不到右側詳情')));
  const data = database.inspect();
  assert.deepEqual(data['classical/composers'], []);
  assert.equal(data['classical/works'].length, 1);
  assert.equal(data['classical/works'][0].composerName, '未入庫的作曲家');
  assert.equal(data['classical/works'][0].composerId, null);
});
