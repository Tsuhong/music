import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dateOnly } from '../../shared/schemas/music.mjs';
import { storage, uid } from '../storage/database.mjs';
import { updateListening } from './library.mjs';

const classicalKinds = { works: '古典作品', recordings: '古典錄音', releases: '古典唱片' };
const targetKey = ({ albumId, target }) => target ? 'classical/' + target.kind + ':' + target.id : 'album:' + albumId;
const entryKey = row => row.id == null ? targetKey(row) : (row.target ? 'classical:' : 'pop:') + row.id;

export function pendingListening(db) {
  const records = Map.groupBy(db['pop/listening'], row => row.albumId);
  const classicalRecords = Map.groupBy(db['classical/listening'], targetKey);
  const incomplete = [];
  const unlogged = [];
  const collect = (item, listening, canAdd) => {
    if (!listening) {
      if (canAdd) unlogged.push(item);
      return;
    }
    for (const row of listening) {
      if (row.rating === null || row.listenedOn === null) {
        incomplete.push({ ...item, id: row.id, rating: row.rating?.value ?? null, listenedOn: row.listenedOn });
      }
    }
  };
  for (const { id, title, artist, year } of db['pop/albums']) {
    collect({ albumId: id, title, artist, year }, records.get(id), true);
  }
  for (const [kind, type] of Object.entries(classicalKinds)) {
    for (const { id, title } of db['classical/' + kind]) {
      const item = { target: { kind, id }, title, type };
      collect(item, classicalRecords.get(targetKey(item)), kind === 'releases');
    }
  }
  return { incomplete, unlogged };
}

export function applyListeningBatch(db, entries) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('請至少填寫一個欄位。');
  const { incomplete, unlogged } = pendingListening(db);
  const pending = new Map([...incomplete, ...unlogged].map(row => [entryKey(row), row]));
  const seen = new Set();
  const changes = entries.map(entry => {
    const { id, rating, listenedOn } = entry ?? {};
    const key = entryKey(entry ?? {});
    const row = pending.get(key);
    if (!row || id !== (row.id ?? null) || targetKey(row) !== targetKey(entry) || seen.has(key)) {
      throw new Error('待補項目已變更或重複列出。請重新整理清單。');
    }
    seen.add(key);
    const label = [row.artist, row.title].filter(Boolean).join(' — ');
    const edits = {};
    if (rating !== undefined) {
      if (id !== null && row.rating !== null) throw new Error(label + ' 的評分已填寫。請重新整理清單。');
      if (!Number.isFinite(rating) || rating < 0 || rating > 10) throw new Error(label + ' 的評分須為 0 至 10。');
      edits.rating = rating;
    }
    if (listenedOn !== undefined) {
      if (id !== null && row.listenedOn !== null) throw new Error(label + ' 的聆聽日期已填寫。請重新整理清單。');
      const date = dateOnly(listenedOn);
      if (!date) throw new Error(label + ' 的聆聽日期無效，請使用 YYYY-MM-DD。');
      edits.listenedOn = date;
    }
    if (!Object.keys(edits).length) throw new Error(label + ' 須至少填寫評分或聆聽日期。');
    return { row, id, edits };
  });
  for (const { row, id, edits } of changes) {
    updateListening(db, row.target ? 'classical/listening' : 'pop/listening', row, id, edits);
  }
  return { saved: changes.length, ...pendingListening(db) };
}

function openBrowser(url) {
  const [command, ...args] = process.platform === 'win32'
    ? [process.env.ComSpec || 'cmd.exe', '/d', '/c', 'start', '', url]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  const child = spawn(command, args, { stdio: 'ignore', windowsHide: true });
  child.on('error', () => {}); // The terminal also prints the URL for manual opening.
  child.unref();
}

export async function runListeningReview({ list }, io) {
  const initial = pendingListening(storage.inspect());
  if (list) return io.json(initial);

  const pagePath = '/' + uid() + '/';
  const assets = new Map([
    [pagePath, ['index.html', 'text/html; charset=utf-8']],
    [pagePath + 'review.css', ['review.css', 'text/css; charset=utf-8']],
    [pagePath + 'review.mjs', ['review.mjs', 'text/javascript; charset=utf-8']]
  ].map(([path, [file, type]]) => [path, { type, body: readFileSync(new URL('./listening-review/' + file, import.meta.url)) }]));
  const dataPath = pagePath + 'data';
  const host = '127.0.0.1';
  let origin;

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const sendJson = (status, value) => response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      .end(JSON.stringify(value));
    try {
      const asset = assets.get(request.url);
      if (request.headers.host !== new URL(origin).host) return response.writeHead(404).end();
      if (request.method === 'GET' && asset) return response.writeHead(200, { 'Content-Type': asset.type }).end(asset.body);
      if (request.url !== dataPath) return response.writeHead(404).end();
      if (request.method === 'GET') return sendJson(200, pendingListening(storage.inspect()));
      if (request.method !== 'POST' || request.headers.origin !== origin ||
          request.headers['content-type'] !== 'application/json') return response.writeHead(403).end();
      const snapshot = storage.inspect();
      const { incomplete, unlogged } = pendingListening(snapshot);
      const maxBytes = (incomplete.length + unlogged.length + 1) * 512;
      const length = Number(request.headers['content-length']);
      if (!Number.isSafeInteger(length) || length < 2 || length > maxBytes) {
        return sendJson(413, { error: '補登資料大小無效。' });
      }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const entries = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const { result } = storage.update(db => applyListeningBatch(db, entries));
      return sendJson(200, result);
    } catch (error) {
      if (!response.destroyed) return sendJson(400, { error: error.message });
    }
  });
  server.listen(0, host);
  await once(server, 'listening');
  origin = 'http://' + host + ':' + server.address().port;
  const url = origin + pagePath;
  io.print('待補聆聽記錄 ' + initial.incomplete.length + ' 筆，暫無聆聽記錄的專輯與唱片 ' + initial.unlogged.length + ' 張。');
  io.print('聆聽補登 ' + url + ' （按 Ctrl+C 結束）');
  if (io.interactive) openBrowser(url);
}
