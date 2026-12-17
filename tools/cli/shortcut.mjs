import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { root } from '../config.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { git } from '../sync/git.mjs';
import { runMusic } from './music.mjs';
import { importSession } from './import-session.mjs';
import { deleteMusic, editMusic, findMusic } from './library.mjs';
import { runListeningReview } from './listening-review.mjs';
import { editorial, editorialUsage } from './editorial.mjs';
import { genreUsage, runGenreTaxonomy } from './genre-taxonomy.mjs';

const aliases = { h: 'help', i: 'import', f: 'find', e: 'edit', g: 'genre', rm: 'delete', c: 'check', d: 'dev', b: 'build',
  st: 'status', dt: 'diff', s: 'sync', p: 'publish' };
const importSources = { d: 'douban', douban: 'douban', r: 'rym', rym: 'rym', c: 'apple-classical', 'apple-classical': 'apple-classical' };
const usage = [
  '在 PowerShell 使用 .\\m.cmd，在 Git Bash、Linux 或 macOS 使用 ./m。',
  '  m help / h                                  顯示用法',
  '  m import / i [檔案...]                       匯入豆瓣、RYM 和 Apple Music Classical SingleFile',
  '    i d / i r / i c 限定來源   --dry-run 預覽   --detail 顯示變更',
  '    豆瓣逐項選擇更新、新建或跳過，最後確認寫入',
  '    --no-cover 停用封面   --replace-cover 允許替換封面',
  '  m find / f 關鍵字或ID [--table 資料表]',
  '  m edit / e 關鍵字或ID [--listening ID|new]    編輯個人評分、聆聽日期及本機短評',
  '  m edit / e --apply 草稿檔 [--confirm]         套用本機草稿',
  '    --draft 只建立草稿',
  '  m pending [--list]                          批量補登聆聽資料，或只列出待補項目',
  '  m genre / g                                 查看待確認流派與家族建議',
  '    g a 批量確認建議   g set "Jazz Pop" jazz,pop   g h 查看流派維護指令',
  '  m delete / rm 關鍵字或ID [--confirm]          確認刪除專輯',
  '  m check / c                                 校驗資料、引用與封面',
  '  m dev / d   | build / b                      啟動網站預覽或構建',
  '  m refresh                                   重新產生開發網站的公開資料',
  '  m status / st | diff / dt                    查看 Git 狀態與發布範圍差異',
  '  m sync / s   | publish / p [--confirm]        快進同步或核對後發布 data/ 變更',
  '  m editorial help                            查看評論、季度推介、圖片及草稿指令',
  '  npm run music -- --help                     進階資料表、封面、匯入及復原指令',
  '',
  '範例　./m i --dry-run　./m f "專輯 標題"　.\\m.cmd e "專輯 標題"'
].join('\n');

const strings = new Set(['table', 'apply', 'listening', 'key', 'target', 'role', 'album', 'source', 'selection', 'track']);
const forms = {
  help: [0, 0], import: [0, Infinity, 'dry-run detail confirm no-cover replace-cover'],
  find: [1, 1, 'table'], edit: [0, 1, 'listening draft apply confirm'], delete: [1, 1, 'confirm'],
  pending: [0, 0, 'list'], check: [0, 0], dev: [0, 0], build: [0, 0], refresh: [0, 0],
  status: [0, 0], diff: [0, 0], sync: [0, 0], publish: [0, 0, 'confirm']
};
const editorialForms = {
  list: [0, 0], open: [1, 2], 'open-key': [1, 1], import: [1, 1, 'key target new'], export: [1, 1], save: [1, 1],
  'import-quarter': [1, 1],
  relate: [3, 3, 'role'], track: [3, 3, 'album'], select: [4, 4], image: [2, 2, 'cover source selection track'],
  preview: [1, 1], publish: [1, 1, 'confirm'], 'delete-draft': [1, 1, 'confirm'], delete: [2, 2, 'detach confirm']
};

function argumentsFor(args, form) {
  if (!form) throw new Error('未知命令');
  const [min, max, flags = ''] = form;
  const options = Object.fromEntries(flags.split(' ').filter(Boolean).map(flag =>
    [flag, { type: strings.has(flag) ? 'string' : 'boolean' }]));
  const result = parseArgs({ args, options, allowPositionals: true });
  if (result.positionals.length < min || result.positionals.length > max) throw new Error('參數數量不符');
  return result;
}

function exclusive(...values) {
  if (values.filter(Boolean).length > 1) throw new Error('這些選項不能同時使用');
}

function runSite(command) {
  const options = { cwd: root, stdio: 'inherit' };
  const result = command === 'refresh' ? spawnSync(process.execPath, ['tools/build/build.mjs'], options) :
    process.platform === 'win32' ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm.cmd', 'run', command], options) :
      spawnSync('npm', ['run', command], options);
  if (result.error) throw result.error;
  return result.status ?? (result.signal === 'SIGINT' ? 130 : 1);
}

export function terminal() {
  const io = {
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
    print: value => console.log(value),
    json: value => console.log(JSON.stringify(value, null, 2)),
    async ask(prompt) {
      if (!io.interactive) return null;
      // Use the Windows console's line editing so a raw input read cannot hold the process open.
      const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.platform !== 'win32' });
      const abort = new AbortController();
      rl.once('close', () => abort.abort());
      try {
        return (await rl.question(prompt + ' ', { signal: abort.signal })).trim();
      } catch (error) {
        if (abort.signal.aborted) return null;
        throw error;
      } finally {
        rl.close();
      }
    },
    async yes(prompt) {
      return /^(y|yes|是)$/i.test(await io.ask(prompt + ' [y/N]'));
    },
    async confirm(prompt, confirmed) {
      if (confirmed) return true;
      if (!io.interactive) throw new Error('非互動操作需要 --confirm');
      return io.yes(prompt);
    }
  };
  return io;
}

async function status(io) {
  const result = git.status();
  try {
    result.validation = await runMusic(['validate']);
  } catch (error) {
    result.validation = { valid: false, message: traditionalChinese(error.message) };
  }
  io.json(result);
  return result.validation.valid ? 0 : 1;
}

export async function runShortcut(argv, io) {
  const [name, ...args] = argv;
  const command = Object.hasOwn(aliases, name) ? aliases[name] : name;
  if (!name || ['-h', '--help'].includes(name)) return io.print(usage);
  if (command === 'editorial' && (!args.length || ['help', '-h', '--help'].includes(args[0]))) return io.print(editorialUsage);
  if (command !== 'genre' && args.length === 1 && ['-h', '--help'].includes(args[0])) return io.print(usage);
  try {
    if (command === 'genre') return await runGenreTaxonomy(args, io);
    if (command === 'editorial') {
      const [action, ...parameters] = args;
      const { positionals, values } = argumentsFor(parameters, Object.hasOwn(editorialForms, action) && editorialForms[action]);
      exclusive(values.key, values.target, values.new);
      exclusive(values.cover, values.source);
      exclusive(values.selection, values.track);
      return await editorial(action, positionals, values, io);
    }
    const { positionals, values } = argumentsFor(args, Object.hasOwn(forms, command) && forms[command]);
    const [first, ...rest] = positionals;
    switch (command) {
      case 'help': return io.print(usage);
      case 'import': {
        const source = Object.hasOwn(importSources, first) ? importSources[first] : null;
        exclusive(values['no-cover'], values['replace-cover']);
        exclusive(values['dry-run'], values.confirm);
        return await importSession(source ? [source] : ['douban', 'rym', 'apple-classical'], source ? rest : positionals, values, io);
      }
      case 'find': return findMusic(first, values, io);
      case 'edit':
        exclusive(values.apply, first);
        if (!first && !values.apply) throw new Error('請指定搜尋關鍵字、ID 或 --apply');
        if (values.apply && (values.listening || values.draft)) throw new Error('套用草稿時只可使用 --confirm');
        return await editMusic(first, values, io);
      case 'pending': return await runListeningReview(values, io);
      case 'delete': return await deleteMusic(first, values, io);
      case 'check': return io.json(await runMusic(['validate']));
      case 'dev':
      case 'build':
      case 'refresh': return runSite(command);
      case 'status': return await status(io);
      case 'diff': {
        const { candidate, changes, added } = git.diff();
        io.json(candidate);
        if (changes) io.print(changes);
        for (const entry of added) io.print(entry.path + '\n' + entry.content);
        return;
      }
      case 'sync': {
        const result = git.sync();
        return io.json({ ...result, message: traditionalChinese(result.message) });
      }
      case 'publish': {
        const { branch, candidate, pendingCommits, remote, revision, upstream } = git.publicationPreview();
        io.json({ branch, candidate, pendingCommits, remote });
        if (!await io.confirm('確認發布以上 data/ 變更及待推送提交？', values.confirm)) return;
        const result = git.publish(revision, upstream);
        return io.json({ ...result, message: traditionalChinese(result.message) });
      }
    }
  } catch (error) {
    if (error.code?.startsWith('ERR_PARSE_ARGS') || error.message === '未知命令' || error.message === '參數數量不符') {
      const flag = /['"](-[^'"]+)['"]/.exec(error.message)?.[1];
      const message = error.code ? (error.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? '未知選項' : '請檢查選項及其值') : error.message;
      const help = command === 'genre' ? genreUsage : command === 'editorial' ? editorialUsage : usage;
      throw new Error('參數無效。' + message + (flag ? ' ' + flag : '') + '\n' + help);
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.chdir(root);
    const result = await runShortcut(process.argv.slice(2), terminal());
    if (typeof result === 'number') process.exitCode = result;
  } catch (error) {
    console.error(traditionalChinese(error.message));
    process.exitCode = 1;
  }
}
