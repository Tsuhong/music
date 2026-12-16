import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../../tools/config.mjs';
import { createStorage, kinds } from '../../tools/storage/database.mjs';

export async function cliWorkspace(t) {
  const cache = join(root, 'local', 'cache');
  mkdirSync(cache, { recursive: true });
  const workspace = mkdtempSync(join(cache, 'cli-test-'));
  t.after(() => {
    const target = realpathSync(workspace);
    assert.ok(target.startsWith(realpathSync(cache) + sep));
    rmSync(target, { recursive: true, force: true });
  });
  for (const name of ['tools', 'shared', 'config', 'package.json', 'm', 'm.cmd', 'import-singlefile.cmd', 'import-rym-singlefile.cmd']) {
    cpSync(join(root, name), join(workspace, name), { recursive: true });
  }
  chmodSync(join(workspace, 'm'), 0o755);
  const put = (path, content) => {
    const file = join(workspace, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    return file;
  };
  for (const kind of kinds) put('data/' + kind + '.json', '[]\n');
  const { runShortcut } = await import(pathToFileURL(join(workspace, 'tools', 'cli', 'shortcut.mjs')).href);
  const database = createStorage(workspace);
  const run = async (args, settings = {}) => {
    const output = [], objects = [];
    const io = {
      interactive: Boolean(settings.interactive),
      print: value => { output.push(value); },
      json: value => { objects.push(value); },
      ask: async () => settings.answers?.shift() ?? 'q',
      yes: settings.yes ?? (async prompt => prompt.includes('確認')),
      confirm: settings.confirm ?? (async (prompt, explicit) => Boolean(explicit))
    };
    const code = await runShortcut(args, io);
    return { code: code ?? 0, output, objects };
  };
  const node = (...args) => spawnSync(process.execPath, args, { cwd: workspace, encoding: 'utf8' });
  return { workspace, database, put, run, node };
}
