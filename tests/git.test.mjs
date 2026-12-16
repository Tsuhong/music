import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createGit } from '../tools/sync/git.mjs';
import { createStorage, kinds } from '../tools/storage/database.mjs';
import { newRow } from '../tools/processors/import-plan.mjs';
import { root } from '../tools/config.mjs';

test('Git 发布只提交确认的音乐数据，冲突保留双方修改', t => {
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
  writeFileSync(join(local, '.gitignore'), '/local/\n');
  for (const kind of kinds) {
    const path = join(local, 'data', kind + '.json');
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '[]\n');
  }
  call(local, 'add', '.');
  call(local, 'commit', '-m', 'Initialize test');
  call(local, 'push', 'origin', 'main');
  call(env, 'clone', bare, other);
  author(other);
  const database = createStorage(local);
  const service = createGit(local, { remote: 'origin', githubUser: 'fixture' }, database, () => {}, (bin, args, options) => {
    if (args[0] === 'remote' && args[1] === 'get-url') {
      return { status: 0, stdout: 'git@github.com:fixture/fixture.github.io.git\n', stderr: '' };
    }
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
  const checked = service.status();
  assert.deepEqual(checked.candidate.map(row => row.path), ['data/editorial/reviews.json', 'data/pop/albums.json']);
  const diff = service.diff();
  assert.match(diff.changes, /Public data/);
  assert.doesNotMatch(diff.changes, /notes.txt|listening-comments|Private draft/);
  const preview = service.publicationPreview();
  assert.equal(preview.revision, checked.revision);
  assert.deepEqual(preview.pendingCommits, []);
  assert.throws(() => service.publish('wrong-fingerprint'), /已改变/);
  assert.throws(() => service.publish(preview.revision, 'wrong-upstream'), /遠端 main 已變更/);
  call(local, 'add', 'notes.txt');
  assert.throws(() => service.publish(service.publicationPreview().revision), /暂存区/);
  call(local, 'restore', '--staged', 'notes.txt');
  const published = service.publish(preview.revision, preview.upstream);
  assert.ok(published.commit);
  assert.deepEqual(call(local, 'log', '-1', '--name-only', '--format=').split(/\r?\n/), ['data/editorial/reviews.json', 'data/pop/albums.json']);
  assert.match(call(local, 'status', '--short'), /notes.txt/);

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
