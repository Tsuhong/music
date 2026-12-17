import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createGit } from '../tools/sync/git.mjs';
import { createStorage, kinds } from '../tools/storage/database.mjs';
import { newRow } from '../tools/processors/import-plan.mjs';
import { root } from '../tools/config.mjs';

const familiesPath = 'data/taxonomy/genre-families.json';
const mappingPath = 'data/taxonomy/genre-mapping.json';
const family = { id: 'jazz', name: 'Jazz', zh: '爵士', color: '#123456', order: 1 };
const genre = { id: 'jazz-pop', name: 'Jazz Pop', aliases: [], familyIds: ['jazz'], status: 'confirmed' };

test('Git 發布整個 data 目錄並保留其他路徑的修改', t => {
  const cache = join(root, 'local', 'cache');
  mkdirSync(cache, { recursive: true });
  const env = mkdtempSync(join(cache, 'music-git-test-'));
  t.after(() => rmSync(env, { recursive: true, force: true }));
  const bare = join(env, 'origin.git');
  const local = join(env, 'local');
  const other = join(env, 'other');
  const call = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const author = cwd => {
    call(cwd, 'config', 'user.name', 'Local Test');
    call(cwd, 'config', 'user.email', 'local@example.test');
  };
  call(env, 'init', '--bare', '-b', 'main', bare);
  call(env, 'clone', bare, local);
  author(local);
  writeFileSync(join(local, '.gitignore'), '/local/\n/data/ignored.txt\n');
  mkdirSync(join(local, 'tests'));
  writeFileSync(join(local, 'tests/example.txt'), 'Original test');
  for (const kind of kinds) {
    const path = join(local, 'data', kind + '.json');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '[]\n');
  }
  mkdirSync(dirname(join(local, familiesPath)), { recursive: true });
  writeFileSync(join(local, familiesPath), '[]\n');
  writeFileSync(join(local, 'data/obsolete.txt'), 'Old data');
  call(local, 'add', '.');
  call(local, 'commit', '-m', 'Initialize test');
  call(local, 'push', 'origin', 'main');
  call(env, 'clone', bare, other);
  author(other);
  const database = createStorage(local);
  let rejectCommit = false;
  let rejectPush = false;
  const service = createGit(local, { remote: 'origin', githubUser: 'fixture' }, database, () => {}, (bin, args, options) => {
    if (args[0] === 'remote' && args[1] === 'get-url') {
      return { status: 0, stdout: 'git@github.com:fixture/fixture.github.io.git\n', stderr: '' };
    }
    if (args[0] === 'commit' && rejectCommit) return { status: 1, stderr: 'Test commit failure' };
    if (args[0] === 'push' && rejectPush) return { status: 1, stderr: 'Test push failure' };
    return spawnSync(bin, args, options);
  });
  const update = title => database.update(db => {
    const row = newRow('pop/albums', 'demo');
    row.title = title;
    db['pop/albums'] = [row];
  });
  update('Public data');
  writeFileSync(join(local, 'notes.txt'), 'Local working file');
  writeFileSync(join(local, 'local', 'listening-comments.json'), '[{"id":"note","comment":"Private draft"}]\n');
  writeFileSync(join(local, 'data', 'editorial', 'reviews.json'), '[ ]\n');
  writeFileSync(join(local, familiesPath), JSON.stringify([family]));
  writeFileSync(join(local, mappingPath), JSON.stringify([genre]));
  writeFileSync(join(local, 'data/taxonomy/notes.txt'), 'Staged taxonomy notes');
  call(local, 'add', 'data/taxonomy/notes.txt');
  writeFileSync(join(local, 'data/taxonomy/notes.txt'), 'Updated taxonomy notes');
  rmSync(join(local, 'data/obsolete.txt'));
  mkdirSync(join(local, 'data/obsolete.txt'));
  writeFileSync(join(local, 'data/obsolete.txt', '[new].txt'), 'Replacement data');
  writeFileSync(join(local, 'data/ignored.txt'), 'Ignored data');
  writeFileSync(join(local, 'tests/example.txt'), 'Staged test');
  call(local, 'add', 'tests/example.txt');
  writeFileSync(join(local, 'tests/example.txt'), 'Working test');
  const checked = service.status();
  assert.deepEqual(checked.candidate.map(row => row.path).sort(), [
    'data/editorial/reviews.json', 'data/obsolete.txt', 'data/obsolete.txt/[new].txt', 'data/pop/albums.json',
    familiesPath, mappingPath, 'data/taxonomy/notes.txt'
  ]);
  const diff = service.diff();
  assert.match(diff.changes, /Public data/);
  assert.match(diff.changes, new RegExp(familiesPath));
  assert.deepEqual(diff.added, [
    { path: 'data/obsolete.txt/[new].txt', content: 'Replacement data' },
    { path: mappingPath, content: JSON.stringify([genre]) }
  ]);
  assert.doesNotMatch(diff.changes, /[ab]\/notes\.txt|listening-comments|Private draft|tests\/example\.txt|ignored\.txt/);
  const preview = service.publicationPreview();
  assert.equal(preview.revision, checked.revision);
  assert.deepEqual(preview.pendingCommits, []);
  assert.throws(() => service.publish('wrong-fingerprint'), /已改变/);
  assert.throws(() => service.publish(preview.revision, 'wrong-upstream'), /遠端 main 已變更/);
  rejectCommit = true;
  assert.throws(() => service.publish(preview.revision, preview.upstream), /Test commit failure/);
  assert.equal(call(local, 'show', ':data/taxonomy/notes.txt'), 'Staged taxonomy notes');
  assert.equal(call(local, 'show', ':tests/example.txt'), 'Staged test');
  rejectCommit = false;
  const published = service.publish(preview.revision, preview.upstream);
  assert.ok(published.commit);
  assert.deepEqual(call(bare, 'log', '-1', '--name-only', '--format=', 'main').split(/\r?\n/), [
    'data/editorial/reviews.json', 'data/obsolete.txt', 'data/obsolete.txt/[new].txt', 'data/pop/albums.json',
    familiesPath, mappingPath, 'data/taxonomy/notes.txt'
  ]);
  assert.equal(call(bare, 'show', 'main:data/taxonomy/notes.txt'), 'Updated taxonomy notes');
  assert.equal(call(bare, 'show', 'main:tests/example.txt'), 'Original test');
  assert.equal(call(local, 'show', ':tests/example.txt'), 'Staged test');
  assert.equal(readFileSync(join(local, 'tests/example.txt'), 'utf8'), 'Working test');
  assert.match(call(local, 'status', '--short'), /notes.txt/);

  writeFileSync(join(local, mappingPath), JSON.stringify([{ ...genre, familyIds: ['missing'] }]));
  const invalid = service.publicationPreview();
  assert.deepEqual(invalid.candidate.map(row => row.path), [mappingPath]);
  assert.throws(() => service.publish(invalid.revision, invalid.upstream), /家族引用無效/);
  assert.equal(call(local, 'rev-parse', 'HEAD'), published.commit);

  const revisedMapping = JSON.stringify([{ ...genre, zh: '爵士流行' }]);
  writeFileSync(join(local, mappingPath), revisedMapping);
  assert.throws(() => service.publish(invalid.revision, invalid.upstream), /已改变/);
  const taxonomyOnly = service.publicationPreview();
  rejectPush = true;
  assert.throws(() => service.publish(taxonomyOnly.revision, taxonomyOnly.upstream), /Test push failure/);
  assert.equal(call(bare, 'rev-parse', 'main'), published.commit);
  rejectPush = false;
  const retry = service.publicationPreview();
  assert.deepEqual(retry.candidate, []);
  assert.equal(retry.pendingCommits.length, 1);
  service.publish(retry.revision, retry.upstream);
  assert.equal(call(bare, 'log', '-1', '--name-only', '--format=', 'main'), mappingPath);
  assert.equal(call(bare, 'show', 'main:' + mappingPath), revisedMapping);

  call(local, 'add', 'tests/example.txt');
  call(local, 'commit', '-m', 'Update test');
  const testsCommit = call(local, 'rev-parse', 'HEAD');
  const pendingTests = service.publicationPreview();
  assert.throws(() => service.publish(pendingTests.revision, pendingTests.upstream), /data\/ 以外/);
  assert.equal(call(bare, 'show', 'main:tests/example.txt'), 'Original test');
  call(local, 'push', 'origin', 'main');
  assert.equal(call(bare, 'rev-parse', 'main'), testsCommit);
  assert.equal(call(bare, 'show', 'main:tests/example.txt'), 'Working test');

  call(other, 'pull', '--ff-only', 'origin', 'main');
  writeFileSync(join(other, 'remote.txt'), 'Remote work');
  call(other, 'add', '.');
  call(other, 'commit', '-m', 'Remote work');
  call(other, 'push', 'origin', 'main');
  update('Unpublished local data');
  assert.throws(() => service.sync(), /未保存/);
  assert.throws(() => service.publish(service.status().revision), /远程 main/);
  assert.equal(readFileSync(join(local, 'notes.txt'), 'utf8'), 'Local working file');
  assert.equal(database.read()['pop/albums'][0].title, 'Unpublished local data');
  assert.equal(call(bare, 'show', 'refs/heads/main:remote.txt'), 'Remote work');
});
