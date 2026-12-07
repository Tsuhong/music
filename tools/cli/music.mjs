import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { root } from '../config.mjs';
import { defaults } from '../../shared/schemas/music.mjs';
import { digest, manualDelete, manualSave, storage } from '../storage/database.mjs';
import { validateCovers, changeCover } from '../storage/covers.mjs';
import { logs, log } from '../storage/log.mjs';
import { authorizedExport, inputLimit } from '../importers/input.mjs';
import { applyImport, applyImportedCover, preview, review } from '../importers/drafts.mjs';
import { updateCommunity } from '../updaters/community.mjs';
import { git } from '../sync/git.mjs';

const usage = `npm run music -- <命令>
  doctor | validate | list TABLE | logs | status | sync
  save TABLE RECORD.json [--decisions UNLOCK.json]
  delete TABLE ID --confirm
  cover pop|classical ID IMAGE --confirm
  cover pop|classical ID --remove --confirm
  import douban|rym [FILE ...] [--remote] [--personal]
  review TOKEN [--decisions FILE]
  apply TOKEN --confirm [--decisions FILE]
  import-cover TOKEN INDEX --confirm
  community [FILE ...]
  publish [--confirm --revision REVISION]
  restore BACKUP.json --confirm | recover
没有指定导入文件时，从 local/inbox/douban 或 local/inbox/rym 读取。
豆瓣 --remote 使用配置的授权导出；RYM --personal 读取保存页面上明确显示的个人评分。
匹配决定文件格式示例 {"0":"new","2":"skip","4":"现有专辑的内部ID"}。`;

const options = {
  confirm: { type: 'boolean' }, remote: { type: 'boolean' }, personal: { type: 'boolean' }, remove: { type: 'boolean' },
  decisions: { type: 'string' }, revision: { type: 'string' }, help: { type: 'boolean', short: 'h' }
};
const jsonFile = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
function file(path) {
  if (statSync(path).size > inputLimit) throw new Error('导入文件超过 40 MiB: ' + basename(path));
  return { name: basename(path), content: readFileSync(path, 'utf8') };
}

function scan(source) {
  const directory = join(root, 'local', 'inbox', source);
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && (source === 'rym' ? /\.html?$/i : /\.(html?|json|csv)$/i).test(entry.name))
      .map(entry => join(directory, entry.name)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function run() {
  const { values, positionals } = parseArgs({ options, allowPositionals: true });
  const [command, first, second, third] = positionals;
  const confirm = () => { if (!values.confirm) throw new Error('核对后使用 --confirm 确认操作'); };
  const decisions = () => values.decisions ? jsonFile(values.decisions) : undefined;
  if (values.help || !command) return usage;
  switch (command) {
    case 'doctor': {
      const { spawnSync } = await import('node:child_process');
      const versions = Object.fromEntries(['git', 'python'].map(tool => {
        const command = tool === 'python' && process.env.MUSIC_PYTHON ? process.env.MUSIC_PYTHON : tool;
        const check = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true });
        return [tool, check.stdout?.trim() || '未找到'];
      }));
      return { node: process.version, ...versions, minimumNode: '22.13.0', pythonUse: 'HTML、CSV 与 RYM SingleFile' };
    }
    case 'validate': {
      const db = storage.read();
      validateCovers(db);
      return { valid: true, rows: Object.fromEntries(Object.entries(db).map(([key, rows]) => [key, rows.length])) };
    }
    case 'list': defaults(first); return storage.read()[first];
    case 'save': return manualSave(first, jsonFile(second), decisions(), values.revision);
    case 'delete': confirm(); return manualDelete(first, second, values.revision);
    case 'cover':
      confirm();
      if (!values.remove && (!third || statSync(third).size > 20 * 1024 * 1024)) throw new Error('需要小于 20 MiB 的封面文件');
      return changeCover(first, second, values.remove ? null : readFileSync(third));
    case 'import': {
      if (!['douban', 'rym'].includes(first)) throw new Error('导入来源必须为 douban 或 rym');
      const paths = positionals.slice(2);
      let files = (paths.length ? paths : values.remote ? [] : scan(first)).map(file);
      if (values.remote) {
        if (first !== 'douban') throw new Error('只有豆瓣支持可配置的个人导出地址');
        const remote = await authorizedExport('DOUBAN');
        if (!remote) throw new Error('请配置 MUSIC_DOUBAN_URL');
        files = [...files, remote];
      }
      if (!files.length) throw new Error('请指定导入文件或将文件放入 local/inbox/' + first);
      return preview(first, files, values.personal);
    }
    case 'review': return review(first, decisions());
    case 'apply': confirm(); return applyImport(first, decisions());
    case 'import-cover': confirm(); return applyImportedCover(first, Number(second));
    case 'community': return updateCommunity(positionals.slice(1).map(file));
    case 'logs': return logs();
    case 'status': return git.status();
    case 'sync': return git.sync();
    case 'publish':
      if (!values.confirm) return git.status();
      if (!values.revision) throw new Error('先运行 npm run publish 核对变更并取得 revision');
      return git.publish(values.revision);
    case 'restore':
      confirm(); return storage.restore(first, values.revision ?? digest(storage.read()));
    case 'recover':
      storage.recover(); return { recovered: true };
    default: throw new Error(usage);
  }
}

try {
  const result = await run();
  if (typeof result === 'string') console.log(result);
  else console.log(JSON.stringify(result, null, 2));
  if (['apply', 'save', 'delete', 'restore', 'cover', 'sync', 'publish'].includes(process.argv[2])) {
    log(process.argv[2], 'ok', result?.message ?? '操作完成');
  }
} catch (error) {
  log(process.argv[2] ?? 'cli', 'error', error.message);
  console.error(error.message);
  process.exitCode = 1;
}
