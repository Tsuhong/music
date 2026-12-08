import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../../tools/config.mjs';
import { catalog, defaults } from '../../shared/schemas/music.mjs';
import { preferredCommunity } from '../../shared/utils/listening.mjs';
import { formatDay, listeningEvents } from '../../shared/utils/listening-timeline.mjs';
import { analyzeStyleMoments } from '../../shared/utils/style-moments.mjs';
import { digest, manualDelete, manualSave, storage } from '../../tools/storage/database.mjs';
import { changeCover, validateCovers } from '../../tools/storage/covers.mjs';
import { preview, review, applyImport, applyImportedCover } from '../../tools/importers/drafts.mjs';
import { authorizedExport, inputLimit } from '../../tools/importers/input.mjs';
import { updateCommunity } from '../../tools/updaters/community.mjs';
import { log, logs } from '../../tools/storage/log.mjs';
import { git } from '../../tools/sync/git.mjs';
import { previewWebsite, stopPreview } from './preview.mjs';

const hosts = new Set(['localhost:3000', '127.0.0.1:3000']);
const staticFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/admin.js', ['admin.js', 'text/javascript']],
  ['/forms.js', ['forms.js', 'text/javascript']],
  ['/admin.css', ['admin.css', 'text/css']]
]);

const requireConfirmation = body => {
  if (body.confirmed !== true) throw new Error('请先确认这项操作');
};
const validate = () => {
  validateCovers(storage.read());
  return { message: '数据库及封面校验通过' };
};
const snapshot = () => {
  const data = storage.read();
  const community = Map.groupBy(data['pop/community'], row => row.albumId);
  const listening = Map.groupBy(data['pop/listening'], row => row.albumId);
  const events = listeningEvents(data['pop/albums'].map(({ id }) => {
    const source = preferredCommunity(community.get(id) ?? []);
    return { id, genres: source?.genres ?? [], descriptors: source?.descriptors ?? [], listening: listening.get(id) ?? [] };
  }));
  const automaticMoments = analyzeStyleMoments(events).map(({ id, title, start, end }) =>
    ({ id, title, startsOn: formatDay(start), endsOn: formatDay(end - 1) }));
  return { data, automaticMoments, revision: digest(data),
    fields: Object.fromEntries(Object.keys(catalog).map(kind => [kind, defaults(kind)])) };
};

const actions = {
  async import(body) {
    const files = Array.isArray(body.files) ? body.files : [];
    if (body.remote) {
      if (body.source !== 'douban') throw new Error('只有豆瓣支持授权个人导出地址');
      const remote = await authorizedExport('DOUBAN');
      if (!remote) throw new Error('请配置 MUSIC_DOUBAN_URL');
      files.push(remote);
    }
    if (!files.length) throw new Error('请选择导入文件');
    return preview(body.source, files, body.personal === true);
  },
  review(body) { return review(body.token, body.decisions); },
  apply(body) { requireConfirmation(body); return applyImport(body.token, body.decisions); },
  save(body) {
    if (typeof body.revision !== 'string') throw new Error('请刷新数据库');
    return manualSave(body.table, body.record, body.unlock, body.revision);
  },
  delete(body) {
    requireConfirmation(body);
    if (typeof body.revision !== 'string') throw new Error('请刷新数据库');
    return manualDelete(body.table, body.id, body.revision);
  },
  'import-cover'(body) { requireConfirmation(body); return applyImportedCover(body.token, body.index); },
  cover(body) {
    requireConfirmation(body);
    if (!body.remove && typeof body.base64 !== 'string') throw new Error('请提供封面文件');
    return changeCover(body.kind, body.id, body.remove ? null : Buffer.from(body.base64, 'base64'));
  },
  validate,
  community(body) { return updateCommunity(body.files ?? []); },
  sync() { return git.sync(); },
  publish(body) { requireConfirmation(body); return git.publish(body.revision); },
  preview: previewWebsite
};

async function bodyOf(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) throw new Error('请求需要 JSON');
  const parts = [];
  let length = 0;
  for await (const part of request) {
    length += part.length;
    if (length > inputLimit) throw new Error('请求超过 40 MiB');
    parts.push(part);
  }
  const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求格式无效');
  return body;
}

function send(response, code, body, mime = 'application/json') {
  response.writeHead(code, {
    'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
  }).end(mime === 'application/json' ? JSON.stringify(body) : body);
}

const logged = new Set(['apply', 'save', 'delete', 'cover', 'import-cover', 'sync', 'publish', 'preview']);
const server = createServer(async (request, response) => {
  const { host, origin, 'sec-fetch-site': fetchSite } = request.headers;
  const local = hosts.has(host) && (!origin || origin === 'http://' + host) &&
    (!fetchSite || ['none', 'same-origin'].includes(fetchSite));
  if (!local || request.method === 'POST' && origin !== 'http://' + host) {
    send(response, 403, { error: '仅允许从管理页面发送同源请求' });
    return;
  }
  const name = request.url.replace(/^\/api\//, '');
  try {
    if (request.method === 'GET') {
      const entry = staticFiles.get(request.url);
      if (entry) {
        const [file, mime] = entry;
        return send(response, 200, readFileSync(join(root, 'admin', 'ui', file)), mime);
      }
      if (request.url === '/api/data') return send(response, 200, snapshot());
      if (request.url === '/api/status') return send(response, 200, git.status());
      if (request.url === '/api/logs') return send(response, 200, logs());
    }
    if (request.method === 'POST' && request.url === '/api/' + name && Object.hasOwn(actions, name)) {
      const result = await actions[name](await bodyOf(request));
      if (logged.has(name)) log(name, 'ok', result.message ?? '操作完成');
      return send(response, 200, result);
    }
    send(response, 404, { error: '找不到请求的资源' });
  } catch (error) {
    if (logged.has(name)) log(name, 'error', error.message);
    if (!response.destroyed) send(response, 400, { error: error.message });
  }
});

server.listen(3000, '127.0.0.1', () => console.log('音乐管理系统 http://localhost:3000/'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopPreview(); server.close(); });
