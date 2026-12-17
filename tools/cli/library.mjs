import { join, resolve, basename } from 'node:path';
import { root } from '../config.mjs';
import { defaults, rating } from '../../shared/schemas/music.mjs';
import { latestRating } from '../../shared/utils/listening.mjs';
import { applyManualFields, assertValid, atomicWrite, digest, json, localComments, storage, uid } from '../storage/database.mjs';
import { currentCover } from '../storage/covers.mjs';
import { jsonFile } from './files.mjs';
import { openEditor } from './editor.mjs';

const listeningTable = 'pop/listening';
const albumTable = 'pop/albums';
const editFolder = join(root, 'local', 'drafts', 'edits');
const listenFields = ['rating', 'listenedOn', 'comment'];
const fold = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
const platformUrl = value => fold(value).replace(/[?#].*$/, '').replace(/\/+$/, '');
const albumLabel = ({ title, artist, year }) => [artist, title].filter(Boolean).join(' — ') + (year ? ' (' + year + ')' : '');

export function lookup(db, table, search) {
  defaults(table);
  const rows = db[table];
  const query = fold(search);
  const exact = rows.filter(row => row.id === search);
  if (exact.length) return exact;
  return rows.filter(row => {
    if (table === albumTable && ['douban', 'rym'].some(source => {
      const entry = row[source];
      return entry && (entry.id === query || entry.url && (platformUrl(entry.url) === platformUrl(search) ||
        source === 'douban' && /^\d+$/.test(query) && platformUrl(entry.url).endsWith('/' + query)));
    })) return true;
    return [row.title, row.artist, row.name, row.composerName, row.catalogNumber, ...(row.performers ?? []), ...(row.artists ?? [])]
      .some(value => value != null && fold(value).includes(query));
  });
}

function listeningFor(db, albumId) {
  return db[listeningTable].filter(record => record.albumId === albumId);
}

function listeningLabel(row) {
  return [row.listenedOn ?? '日期待填', row.rating?.value ?? '評分待填', row.id].join('｜');
}

export function findMusic(search, { table = albumTable }, io) {
  const db = storage.inspect();
  const rows = lookup(db, table, search);
  if (!rows.length) return io.print('找不到符合的記錄。');
  if (table !== albumTable) return io.json(rows.map(row => ({ id: row.id, title: row.title ?? row.name })));
  io.json(rows.map(row => {
    const listening = listeningFor(db, row.id);
    return { id: row.id, title: row.title, artist: row.artist, year: row.year, rating: latestRating(listening),
      listening: listening.map(record => ({ id: record.id, date: record.listenedOn, rating: record.rating?.value ?? null,
        ...(record.needsReview.length ? { needsReview: record.needsReview } : {}) })) };
  }));
}

async function pick(rows, label, render, io, allowNew = false) {
  if (rows.length === 1 && !allowNew) return rows[0];
  if (!io.interactive) throw new Error('請用精確 ID 或 --listening new 指定' + label);
  rows.forEach((row, index) => io.print('  [' + (index + 1) + '] ' + render(row)));
  if (allowNew) io.print('  [new] 新增聆聽記錄');
  for (;;) {
    const answer = await io.ask('選擇' + label + '，或輸入 q 取消');
    if (answer === null || answer === 'q') return null;
    if (allowNew && answer === 'new') return { id: null };
    if (/^[1-9]\d*$/.test(answer) && rows[Number(answer) - 1]) return rows[Number(answer) - 1];
  }
}

async function selectAlbum(db, search, io) {
  const candidates = lookup(db, albumTable, search);
  if (!candidates.length) throw new Error('找不到符合的專輯');
  return pick(candidates, '專輯', row => albumLabel(row) + '｜' + row.id, io);
}

function commentFor(db, row) {
  return db[localComments]?.find(note => note.id === row.id)?.comment ?? row.comment;
}

export function updateListening(db, table, { albumId, target }, id, edits) {
  if (!edits || typeof edits !== 'object' || Array.isArray(edits) ||
      Object.keys(edits).some(key => !listenFields.includes(key))) throw new Error('草稿只接受評分、聆聽日期和短評');
  const previous = id ? db[table].find(row => row.id === id && (target
    ? row.target.kind === target.kind && row.target.id === target.id
    : row.albumId === albumId)) : defaults(table);
  if (!previous) throw new Error('該聆聽記錄已不存在');
  const input = id ? { id } : target ? { target } : { albumId };
  const diff = {};
  for (const [key, value] of Object.entries(edits)) {
    const old = key === 'rating' ? previous.rating?.value ?? null : key === 'comment' ? commentFor(db, previous) : previous[key];
    if (value === old) continue;
    diff[key] = { before: old, after: value };
    if (key === 'rating' && value !== null) {
      input.rating = rating(value, 10, 'manual');
      if (!input.rating) throw new Error('評分須為 0 至 10 的數字，或以 null 清除');
    } else if (key !== 'comment') {
      input[key] = value;
    }
  }
  if (!Object.keys(diff).length) return { diff, id };
  if (previous.source !== 'manual') {
    input.needsReview = previous.needsReview.filter(key => !Object.hasOwn(diff, key));
  }
  if (Object.hasOwn(diff, 'comment') && previous.comment) {
    input.comment = null;
    input.publicComment = false;
  }
  const row = applyManualFields(db, table, input);
  if (Object.hasOwn(diff, 'comment')) {
    const notes = (db[localComments] ?? []).filter(note => note.id !== row.id);
    if (edits.comment !== null) notes.push({ id: row.id, comment: edits.comment });
    db[localComments] = notes;
  }
  return { diff, id: row.id };
}

async function applyEdit(path, db, metadata, io, options) {
  const draft = jsonFile(path);
  const { albumId, id, revision } = metadata;
  if (revision !== digest(db)) throw new Error('資料庫已變更，請重新開啟編輯');
  const next = structuredClone(db);
  const preview = updateListening(next, listeningTable, { albumId }, id, draft);
  assertValid(next);
  if (!Object.keys(preview.diff).length) return io.print('草稿無變更。');
  io.json(preview.diff);
  if (!await io.confirm('確認儲存聆聽記錄？', options.confirm)) return io.print('已取消，草稿已保留。');
  const result = storage.update(value => updateListening(value, listeningTable, { albumId }, id, draft), revision);
  io.print('已儲存 ' + result.result.id);
}

export async function editMusic(search, options, io) {
  const db = storage.inspect();
  if (options.apply) {
    const path = resolve(options.apply);
    const name = basename(path);
    if (!/^[0-9a-f-]{36}\.json$/.test(name) || path !== join(editFolder, name)) throw new Error('請指定本機編輯草稿的路徑');
    return applyEdit(path, db, jsonFile(join(editFolder, name + '.meta')), io, options);
  }

  const direct = db[listeningTable].find(row => row.id === search);
  if (direct && options.listening) throw new Error('已用 ID 指定聆聽記錄');
  const album = direct ? db[albumTable].find(row => row.id === direct.albumId) : await selectAlbum(db, search, io);
  if (!album) return;
  const records = listeningFor(db, album.id);
  let row = direct;
  if (!row && options.listening && options.listening !== 'new') {
    row = records.find(record => record.id === options.listening);
    if (!row) throw new Error('該聆聽記錄不屬於選定專輯');
  } else if (!row && options.listening !== 'new' && records.length) {
    row = await pick(records, '聆聽記錄', listeningLabel, io, records.length > 1);
    if (!row) return;
  }

  const metadata = { albumId: album.id, id: row?.id ?? null, revision: digest(db) };
  const draft = { rating: row?.rating?.value ?? null, listenedOn: row?.listenedOn ?? null,
    comment: row?.id ? commentFor(db, row) : null };
  const path = join(editFolder, uid() + '.json');
  atomicWrite(path + '.meta', json(metadata));
  atomicWrite(path, JSON.stringify(draft, null, 2) + '\n');
  io.print('編輯草稿 ' + path + '｜' + albumLabel(album));
  io.print('短評儲存在本機。重新套用：m edit --apply "' + path + '"');
  if (options.draft || !io.interactive) return;
  if (!openEditor(path)) return io.print('請編輯上列草稿後重新套用。');
  return applyEdit(path, db, metadata, io, options);
}

export async function deleteMusic(search, options, io) {
  const db = storage.inspect();
  const album = await selectAlbum(db, search, io);
  if (!album) return;
  const id = album.id;
  const pointsToAlbum = target => target?.kind === albumTable && target.id === id;
  const reviews = db['editorial/reviews'].filter(row => row.relatedMusic.some(pointsToAlbum)).map(row => row.title);
  const quarters = [...new Set(db['editorial/selections'].filter(row => pointsToAlbum(row.target)).map(row => row.quarterId))];
  const tracks = db['pop/tracks'].filter(row => row.albumId === id).map(row => row.title);
  const styleMoments = db['pop/style-moments'].filter(row => row.albumIds.includes(id)).map(row => row.title ?? row.id);
  if ([reviews, quarters, tracks, styleMoments].some(rows => rows.length)) {
    io.json({ reviews, quarters, tracks, styleMoments });
    throw new Error('請處理以上對專輯的引用，再執行刪除');
  }
  const listeningIds = new Set(listeningFor(db, id).map(row => row.id));
  const community = db['pop/community'].filter(row => row.albumId === id).length;
  io.print(albumLabel(album) + '｜聆聽記錄 ' + listeningIds.size + '｜社群資料 ' + community +
    '｜封面 ' + (currentCover('pop', id) ? '有' : '無'));
  if (!await io.confirm('確認刪除此專輯及上述資料？', options.confirm)) return io.print('已取消。');
  storage.update(next => {
    next[albumTable] = next[albumTable].filter(row => row.id !== id);
    next[listeningTable] = next[listeningTable].filter(row => row.albumId !== id);
    next['pop/community'] = next['pop/community'].filter(row => row.albumId !== id);
    if (next[localComments]) next[localComments] = next[localComments].filter(row => !listeningIds.has(row.id));
  }, digest(db));
  io.print('已刪除 ' + albumLabel(album));
}

