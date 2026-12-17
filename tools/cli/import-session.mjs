import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { root } from '../config.mjs';
import { atomicWrite, storage } from '../storage/database.mjs';
import { currentCover, encodeCover, writeCover } from '../storage/covers.mjs';
import { applyPreparedImport, planImport, prepareImport } from '../importers/drafts.mjs';
import { parseInputs, singleFileSource } from '../importers/input.mjs';
import { importPlan, matchesAlbum, missingRymDurations } from '../processors/import-plan.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { inbox, inputFile } from './files.mjs';
import { lookup } from './library.mjs';
import { importAppleClassical } from './import-apple-classical.mjs';

const actions = { create: '新增', update: '更新', unchanged: '無變更', match: '待匹配', skip: '略過' };
const coverLabels = {
  absent: '無內嵌封面', add: '新增封面', replace: '替換封面', protected: '保留現有封面',
  same: '相同封面', disabled: '停用封面', failed: '封面失敗', pending: '匹配後檢查封面'
};
const receipt = hash => join(root, 'local', 'singlefile-imported', hash);
const isHtml = name => /\.html?$/i.test(name);

function inboxFiles() {
  const directory = inbox();
  try {
    return readdirSync(directory, { withFileTypes: true }).filter(entry => entry.isFile() && isHtml(entry.name))
      .map(entry => join(directory, entry.name));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function readSource(path, sources, seen, readAlbums, includeCovers) {
  const name = basename(path);
  try {
    if (!isHtml(name)) throw new Error('請指定 SingleFile HTML 或 HTM 檔');
    const { content } = inputFile(path, null);
    const fingerprint = createHash('sha256').update(content).digest('hex');
    if (seen.has(fingerprint)) return { name, duplicate: true };
    const html = content.toString('utf8');
    const source = singleFileSource(html);
    if (!source) throw new Error('無法辨認頁面來源');
    if (!sources.includes(source)) return { name };
    const file = { name, content: html, fingerprint, source, modified: statSync(path).mtimeMs };
    seen.add(fingerprint);
    if (source !== 'apple-classical' && existsSync(receipt(fingerprint))) {
      const { items, errors } = parseInputs(source, [file]);
      const albums = readAlbums();
      const matches = items.map(({ album }) => albums.find(row => matchesAlbum(row, source, album[source])));
      if (!errors.length && matches.every(Boolean)) {
        if (source === 'rym' && items.length) {
          const [item] = items;
          const [album] = matches;
          const hasMissingDuration = Object.keys(missingRymDurations(album, item.album)).length > 0;
          const hasMissingCover = includeCovers && item.coverBase64 && !currentCover('pop', album.id);
          if (hasMissingDuration || hasMissingCover) return { ...file, previouslyImported: true };
        }
        return { name, duplicate: true };
      }
    }
    return file;
  } catch (error) {
    return { name, readError: error.message };
  }
}

async function planCovers(source, draft, diagnostics, changes, options) {
  const covers = new Map();
  if (source !== 'rym') return covers;
  const scheduled = new Map();
  for (const change of changes) {
    const { index, albumId, action } = change;
    if (action === 'skip') continue;
    const { cover } = diagnostics.rows[index];
    if (options['no-cover'] || cover === 'absent' || !albumId) {
      covers.set(index, { status: options['no-cover'] ? 'disabled' : cover === 'absent' ? 'absent' : 'pending' });
      continue;
    }
    try {
      const before = scheduled.has(albumId) ? scheduled.get(albumId) : currentCover('pop', albumId);
      const replace = options['replace-cover'] && !draft.items[index].previouslyImported;
      if (before && !replace && !scheduled.has(albumId)) {
        covers.set(index, { status: 'protected' });
        continue;
      }
      if (cover === 'invalid') throw new Error('內嵌圖片格式無效或超過大小限制');
      const image = await encodeCover(Buffer.from(draft.items[index].coverBase64, 'base64'), { bitmapOnly: true });
      const same = before && image.equals(before);
      if (!same && before && !replace) {
        covers.set(index, { status: 'protected' });
        continue;
      }
      covers.set(index, { status: same ? 'same' : before ? 'replace' : 'add', image, before });
      scheduled.set(albumId, image);
    } catch (error) {
      covers.set(index, { status: 'failed', error: traditionalChinese(error.message) });
    }
  }
  return covers;
}

function show(io, source, diagnostics, changes, covers, details) {
  const count = action => changes.filter(row => row.action === action).length;
  const pending = changes.filter(row => row.needsReview?.length).length;
  const errors = diagnostics.files.flatMap(file => file.errors);
  io.print(source + '｜' + Object.entries(actions).map(([key, label]) => label + ' ' + count(key)).join('、') +
    '、解析錯誤 ' + errors.length + '、待補錄 ' + pending);
  for (const { file, message } of errors) io.print('  ' + file + '：' + traditionalChinese(message));
  let missingShortReview = false;
  for (const change of changes) {
    const { fileIndex, line, missingShortReview: missing = false } = diagnostics.rows[change.index];
    const cover = covers.get(change.index);
    const reviewMissing = missing && change.action !== 'skip';
    missingShortReview ||= reviewMissing;
    const notes = [actions[change.action], coverLabels[cover?.status], cover?.error,
      reviewMissing ? 'HTML 未包含短評' : null,
      change.needsReview?.length ? '待補錄 ' + change.needsReview.join('、') : null].filter(Boolean);
    io.print('  ' + change.index + ' ' + change.title + ' [' + diagnostics.files[fileIndex].name + ' #' + line + '] ' + notes.join('｜'));
    if (details && change.diff) io.json(change.diff);
  }
  if (missingShortReview) io.print('  請在豆瓣顯示自己的短評，確認能看到第一行日期，再用 SingleFile 儲存整頁並重新匯入。');
}


function albumLabel(row) {
  return [row.artist, row.title].filter(Boolean).join(' — ') + (row.year ? ' (' + row.year + ')' : '');
}

async function resolveMatch(pending, io) {
  io.print('發現可能重複的專輯｜' + albumLabel(pending));
  pending.candidates.forEach(row => io.print('  現有｜' + albumLabel(row) + '｜' + row.sources.join('、')));
  io.print('  [1] 合併至現有專輯\n  [2] 新建專輯\n  [3] 跳過此條目');
  for (;;) {
    const answer = await io.ask('請選擇');
    if (answer === '2') return 'new';
    if (answer === '3' || answer === 'q' || answer === null) return 'skip';
    if (answer !== '1') continue;
    if (pending.candidates.length === 1) return pending.candidates[0].id;
    pending.candidates.forEach((row, index) =>
      io.print('  [' + (index + 1) + '] ' + albumLabel(row) + '｜' + row.sources.join('、') + '｜' + row.id));
    const number = await io.ask('選擇現有專輯編號');
    if (number === null || number === 'q') return 'skip';
    if (/^[1-9]\d*$/.test(number) && pending.candidates[Number(number) - 1]) return pending.candidates[Number(number) - 1].id;
  }
}

async function selectDoubanAlbum(database, title, io) {
  const search = query => lookup(database, 'pop/albums', query).filter(row => !row.douban);
  let matches = search(title);
  for (;;) {
    matches.forEach((row, index) => io.print('  [' + (index + 1) + '] ' + albumLabel(row) + '｜' + row.id));
    const answer = await io.ask('輸入編號，或以專輯名、藝人或 ID 搜尋。按 Enter 返回，輸入 q 取消匯入');
    if (answer === null || answer === 'q') return null;
    if (!answer) return undefined;
    if (/^[1-9]\d*$/.test(answer) && matches[Number(answer) - 1]) return matches[Number(answer) - 1].id;
    matches = search(answer);
    if (!matches.length) io.print('找不到符合且尚未綁定豆瓣的專輯。');
  }
}

async function decideDouban(album, database, io) {
  const albums = database['pop/albums'];
  const bound = albums.find(row => matchesAlbum(row, 'douban', album.douban));
  if (bound) io.print('  已綁定｜' + albumLabel(bound) + '｜' + bound.id);
  io.print('  [1] 更新既有專輯\n  [2] 新建專輯\n  [3] 跳過此條目');
  for (;;) {
    const answer = await io.ask('請選擇，或輸入 q 取消匯入');
    if (answer === null || answer === 'q') return null;
    if (answer === '3') return 'skip';
    if (answer === '2') {
      if (!bound) return 'new';
      io.print('此豆瓣 ID 已綁定專輯，可選擇更新或跳過。');
    }
    if (answer === '1') {
      if (bound) return bound.id;
      if (!albums.some(row => !row.douban)) {
        io.print('沒有尚未綁定豆瓣的既有專輯，可選擇新建或跳過。');
        continue;
      }
      const selected = await selectDoubanAlbum(database, album.title, io);
      if (selected !== undefined) return selected;
    }
  }
}

async function reviewDouban(draft, database, diagnostics, io) {
  const decisions = {};
  let preview = database;
  for (const [index, item] of draft.items.entries()) {
    const { fileIndex, line } = diagnostics.rows[index];
    io.print('豆瓣 ' + (index + 1) + '/' + draft.items.length + '｜' + albumLabel(item.album) +
      ' [' + diagnostics.files[fileIndex].name + ' #' + line + ']');
    const decision = await decideDouban(item.album, preview, io);
    if (decision === null) return null;
    decisions[index] = decision;
    if (decision !== 'skip') preview = importPlan(preview, [item], { 0: decision }, draft.createdAt).next;
  }
  return decisions;
}

async function importSource(source, files, options, io, previewDatabase) {
  if (!files.length) return true;
  const database = previewDatabase ?? (source === 'douban' ? storage.inspect() : storage.read());
  const diagnostics = { files: [], rows: [] };
  const draft = prepareImport(source, files, database, diagnostics);
  for (const { index, fileIndex } of diagnostics.rows) {
    if (files[fileIndex].previouslyImported) draft.items[index].previouslyImported = true;
  }
  if (previewDatabase) {
    const { next, changes } = importPlan(database, draft.items);
    const covers = await planCovers(source, draft, diagnostics, changes, options);
    show(io, source, diagnostics, changes, covers, options.detail);
    Object.assign(previewDatabase, next);
    return !draft.errors.length && ![...covers.values()].some(cover => cover.status === 'failed');
  }
  if (source === 'douban' && draft.items.length && !io.interactive) {
    throw new Error('豆瓣匯入需要在互動終端逐項選擇，請在終端機重新執行，或使用 --dry-run 預覽');
  }
  const decisions = source === 'douban' ? await reviewDouban(draft, database, diagnostics, io) : {};
  if (!decisions) {
    io.print('已取消豆瓣匯入。');
    return null;
  }
  let changes = planImport(draft, database, decisions);
  let deferred = false;
  for (let pending; (pending = changes.find(row => row.action === 'match'));) {
    decisions[pending.index] = io.interactive ? await resolveMatch(pending, io) : 'skip';
    if (!io.interactive) {
      io.print('待匹配｜' + albumLabel(pending) + '，請在終端機重新執行');
      deferred = true;
    }
    try {
      changes = planImport(draft, database, decisions);
    } catch (error) {
      delete decisions[pending.index];
      io.print(traditionalChinese(error.message));
    }
  }

  const covers = await planCovers(source, draft, diagnostics, changes, options);
  show(io, source, diagnostics, changes, covers, options.detail);
  if (!changes.some(change => change.albumId)) return !deferred && !draft.errors.length;
  if (source === 'douban' && !await io.confirm('確認寫入本次豆瓣匯入？')) {
    io.print('已取消豆瓣匯入。');
    return null;
  }

  const result = applyPreparedImport(draft, decisions);
  io.print('資料寫入完成｜' + (result.changed.join('、') || '無資料表需要重寫'));
  const completed = new Set(diagnostics.files.filter(file => !file.errors.length && file.parsed).map(file => file.fileIndex));
  let success = !deferred && !draft.errors.length;
  for (const { index, albumId, action } of changes) {
    const { fileIndex } = diagnostics.rows[index];
    if (action === 'skip') completed.delete(fileIndex);
    const cover = covers.get(index);
    if (!cover) continue;
    try {
      if (cover.status === 'failed') throw new Error(cover.error);
      if (cover.status === 'protected' && !currentCover('pop', albumId)) throw new Error('預期保留的封面不存在');
      if (cover.image) {
        writeCover('pop', albumId, cover.image, {
          expected: cover.before, matches: row => matchesAlbum(row, 'rym', draft.items[index].album.rym)
        });
      }
    } catch (error) {
      completed.delete(fileIndex);
      success = false;
      io.print('封面失敗｜' + files[fileIndex].name + '｜' + traditionalChinese(error.message));
    }
  }
  for (const [index, file] of files.entries()) {
    if (completed.has(index)) atomicWrite(receipt(file.fingerprint), '');
    else io.print('保留待處理來源｜' + file.name);
  }
  return success;
}

export async function importSession(sources, paths, options, io) {
  const seen = new Set();
  let albums;
  const readAlbums = () => albums ??= storage.inspect()['pop/albums'];
  const files = [...new Set((paths.length ? paths : inboxFiles()).map(path => resolve(path)))]
    .map(path => readSource(path, sources, seen, readAlbums, !options['no-cover']));
  const skipped = files.filter(file => file.duplicate).length;
  if (skipped) io.print('跳過已處理或重複檔案 ' + skipped);
  const failed = files.filter(file => file.readError);
  for (const file of failed) io.print('未匯入｜' + file.name + '｜' + traditionalChinese(file.readError));
  if (!files.length) io.print('local/inbox 無 SingleFile 頁面');
  let success = !failed.length;
  const previewDatabase = options['dry-run'] && files.some(file => file.source) ? storage.inspect() : undefined;
  for (const source of sources) {
    const selected = files.filter(file => file.source === source)
      .sort((a, b) => a.modified - b.modified || a.name.localeCompare(b.name));
    const result = await (source === 'apple-classical'
      ? importAppleClassical(selected, options, io, previewDatabase)
      : importSource(source, selected, options, io, previewDatabase));
    if (result === null) break;
    if (!result) success = false;
  }
  return success ? 0 : 1;
}
