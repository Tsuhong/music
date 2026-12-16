import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { defaults } from '../../shared/schemas/music.mjs';
import { digest, manualDelete, manualSave, storage } from '../storage/database.mjs';
import { validateCovers, changeCover } from '../storage/covers.mjs';
import { logs, log } from '../storage/log.mjs';
import { authorizedExport } from '../importers/input.mjs';
import { applyImport, applyImportedCover, preview, review } from '../importers/drafts.mjs';
import { git } from '../sync/git.mjs';
import { inputFile as file, jsonFile, scan } from './files.mjs';

const usage = `npm run music -- <命令>
  doctor | validate | list TABLE | logs | status | sync
  save TABLE RECORD.json
  delete TABLE ID --confirm
  cover pop|classical ID IMAGE --confirm
  cover pop|classical ID --remove --confirm
  import douban|rym [FILE ...] [--remote]
  review TOKEN [--decisions FILE]
  apply TOKEN --confirm [--decisions FILE]
  import-cover TOKEN INDEX --confirm
  publish [--confirm --revision REVISION]
  restore BACKUP.json --confirm | recover
没有指定导入文件时，从 local/inbox/douban 或 local/inbox/rym 读取。
豆瓣 --remote 使用配置的授权导出。
匹配决定文件格式示例 {"0":"new","2":"skip","4":"现有专辑的内部ID"}。`;

const options = {
  confirm: { type: 'boolean' }, remote: { type: 'boolean' }, remove: { type: 'boolean' },
  decisions: { type: 'string' }, revision: { type: 'string' }, help: { type: 'boolean', short: 'h' }
};
export async function runMusic(args) {
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
  const [command, first, second, third] = positionals;
  const confirm = () => { if (!values.confirm) throw new Error('核对后使用 --confirm 确认操作'); };
  const decisions = () => values.decisions ? jsonFile(values.decisions) : undefined;
  if (values.help || !command) return usage;
  switch (command) {
    case 'doctor': {
      const { spawnSync } = await import('node:child_process');
      const check = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true });
      return { node: process.version, git: check.stdout?.trim() || '未找到', minimumNode: '22.13.0' };
    }
    case 'validate': {
      const db = storage.read();
      validateCovers(db);
      return { valid: true, rows: Object.fromEntries(Object.entries(db).map(([key, rows]) => [key, rows.length])) };
    }
    case 'list': defaults(first); return storage.read()[first];
    case 'save': {
      if (values.decisions) throw new Error('欄位解鎖已移除');
      return manualSave(first, jsonFile(second), values.revision);
    }
    case 'delete': confirm(); return manualDelete(first, second, values.revision);
    case 'cover':
      confirm();
      if (!values.remove && (!third || statSync(third).size > 20 * 1024 * 1024)) throw new Error('需要小于 20 MiB 的封面文件');
      return changeCover(first, second, values.remove ? null : readFileSync(third));
    case 'import': {
      if (!['douban', 'rym'].includes(first)) throw new Error('导入来源必须为 douban 或 rym');
      const paths = positionals.slice(2);
      let files = (paths.length ? paths : values.remote ? [] : scan(first)).map(path => file(path));
      if (values.remote) {
        if (first !== 'douban') throw new Error('只有豆瓣支持可配置的个人导出地址');
        const remote = await authorizedExport('DOUBAN');
        if (!remote) throw new Error('请配置 MUSIC_DOUBAN_URL');
        files = [...files, remote];
      }
      if (!files.length) throw new Error('请指定导入文件或将文件放入 local/inbox/' + first);
      return preview(first, files);
    }
    case 'review': return review(first, decisions());
    case 'apply': confirm(); return applyImport(first, decisions());
    case 'import-cover': confirm(); return applyImportedCover(first, Number(second));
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) try {
  const result = await runMusic(process.argv.slice(2));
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
