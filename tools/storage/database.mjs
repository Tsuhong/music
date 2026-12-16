import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';
import { byId, catalog, defaults, legacyOptionalTables, validateDatabase } from '../../shared/schemas/music.mjs';
import { editorialTables } from '../../shared/utils/editorial.mjs';
import { root } from '../config.mjs';
import { prepareEditorialAssets, pruneEditorialAssets } from './editorial-assets.mjs';

export const kinds = Object.keys(catalog);
export const localComments = 'local/listening-comments';
export const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
};
export const json = value => JSON.stringify(canonical(value), null, 2) + '\n';
export const digest = value => createHash('sha256').update(json(value)).digest('hex');
export const uid = () => randomUUID();
const readJson = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));

export function migrateDatabase(db) {
  for (const kind of kinds) {
    if (!Array.isArray(db[kind])) continue;
    for (const row of db[kind]) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      delete row.locks;
      if (kind.endsWith('/listening')) {
        delete row.alternateRating;
        const manual = Object.fromEntries(['listenedOn', 'rating'].filter(key => row.fieldSources?.[key] === 'manual')
          .map(key => [key, 'manual']));
        if (Object.keys(manual).length) {
          row.fieldSources = manual;
          continue;
        }
      }
      delete row.fieldSources;
    }
  }
  if (Array.isArray(db['pop/community'])) {
    db['pop/community'] = db['pop/community'].filter(row => row?.source === 'rym');
    for (const row of db['pop/community']) {
      if (row.rating?.source === 'manual') row.rating = null;
    }
  }
  return db;
}

export function atomicWrite(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + '.' + uid() + '.tmp';
  const fd = openSync(temp, 'wx');
  try {
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function assertValid(db) {
  const errors = validateDatabase(db);
  if (errors.length) throw new Error(errors.join('\n'));
}

export function createStorage(workspace = root) {
  const local = join(workspace, 'local');
  const lock = join(local, 'database.lock');
  const journal = join(local, 'database.pending.json');
  const backups = join(local, 'backups');
  const file = kind => join(workspace, kind === localComments ? kind + '.json' : 'data/' + kind + '.json');
  const coverFile = id => join(workspace, 'data', 'covers', 'pop', id + '.webp');
  const readFiles = () => {
    const db = Object.fromEntries(kinds.map(kind =>
      [kind, legacyOptionalTables.includes(kind) && !existsSync(file(kind)) ? [] : readJson(file(kind))]));
    if (existsSync(file(localComments))) db[localComments] = readJson(file(localComments));
    return db;
  };

  function withLock(run) {
    mkdirSync(local, { recursive: true });
    let fd;
    try {
      fd = openSync(lock, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error('数据库正在操作，稍后重试。若上次进程异常退出，请先运行 music recover。');
      throw error;
    }
    try {
      writeFileSync(fd, String(process.pid));
      return run();
    } finally {
      closeSync(fd);
      rmSync(lock);
    }
  }

  function restorePending() {
    if (!existsSync(journal)) return;
    const pending = readJson(journal);
    const before = pending.database ?? pending;
    const valid = migrateDatabase(structuredClone(before));
    assertValid(valid);
    prepareEditorialAssets(workspace, valid, new Map(), atomicWrite);
    for (const kind of kinds) atomicWrite(file(kind), json(before[kind] ?? []));
    if (before[localComments]) atomicWrite(file(localComments), json(before[localComments]));
    else if (pending.database) rmSync(file(localComments), { force: true });
    for (const [id, bytes] of Object.entries(pending.removedCovers ?? {})) {
      if (!valid['pop/albums'].some(row => row.id === id)) throw new Error('備份封面 ID 無效');
      atomicWrite(coverFile(id), Buffer.from(bytes, 'base64'));
    }
    pruneEditorialAssets(workspace, valid, atomicWrite);
    rmSync(journal);
  }

  function update(mutate, expected, assets = new Map()) {
    return withLock(() => {
      restorePending();
      const raw = readFiles();
      const before = migrateDatabase(structuredClone(raw));
      assertValid(before);
      if (expected && digest(before) !== expected) throw new Error('数据库已经变化，请重新预览。');
      const after = structuredClone(before);
      const result = mutate(after);
      migrateDatabase(after);
      for (const kind of [...kinds, localComments]) after[kind]?.sort(byId);
      assertValid(after);
      const changed = [...kinds, localComments].filter(kind => json(raw[kind]) !== json(after[kind]));
      if (!changed.length) return { changed, result, backup: null };
      const backup = new Date().toISOString().replaceAll(':', '-') + '-' + uid() + '.json';
      const remaining = new Set(after['pop/albums'].map(row => row.id));
      const removedCovers = {};
      for (const { id } of before['pop/albums']) {
        if (remaining.has(id) || !existsSync(coverFile(id))) continue;
        const bytes = readFileSync(coverFile(id));
        atomicWrite(join(backups, 'covers', 'pop', id + '-' + uid() + '.webp'), bytes);
        removedCovers[id] = bytes.toString('base64');
      }
      atomicWrite(join(backups, backup), json(raw));
      atomicWrite(journal, json({ database: raw, removedCovers }));
      try {
        prepareEditorialAssets(workspace, after, assets, atomicWrite);
        for (const kind of changed) atomicWrite(file(kind), json(after[kind]));
        for (const id of Object.keys(removedCovers)) rmSync(coverFile(id));
        pruneEditorialAssets(workspace, after, atomicWrite);
        rmSync(journal);
      } catch (error) {
        restorePending();
        throw error;
      }
      return { changed, result, backup };
    });
  }

  return {
    inspect() {
      // Previews that promise no writes must not acquire a write lock or recover a journal.
      const check = () => {
        if (existsSync(lock) || existsSync(journal)) throw new Error('資料庫正在寫入或需要復原，請稍後重新預覽。');
      };
      check();
      const db = migrateDatabase(readFiles());
      check();
      if (digest(db) !== digest(migrateDatabase(readFiles()))) throw new Error('資料庫正在變更，請重新預覽。');
      check();
      assertValid(db);
      return db;
    },
    withSnapshot(run) {
      return withLock(() => {
        restorePending();
        const db = migrateDatabase(readFiles());
        assertValid(db);
        return run(db);
      });
    },
    read() { return this.withSnapshot(db => db); },
    update,
    recover() {
      const owner = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : null;
      if (owner !== null) {
        if (!Number.isSafeInteger(owner) || owner <= 0) throw new Error('无法确认锁的进程，检查 local/database.lock 后按维护文档恢复。');
        try {
          process.kill(owner, 0);
          throw new Error('数据库锁仍由运行中的进程持有。');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
        rmSync(lock);
      }
      return withLock(restorePending);
    },
    restore(backup, expected) {
      if (typeof backup !== 'string' || !/^[0-9TZ.-]+-[a-f0-9-]{36}\.json$/.test(backup)) throw new Error('备份文件名无效');
      const snapshot = migrateDatabase(readJson(join(backups, backup)));
      assertValid(snapshot);
      return update(db => Object.assign(db, Object.fromEntries(legacyOptionalTables.map(kind => [kind, []])), snapshot), expected);
    }
  };
}

export const storage = createStorage();

export function applyManualFields(db, kind, input) {
  if (editorialTables.includes(kind)) throw new Error('請使用 m editorial 編輯評論、季度或單曲');
  if (kind === 'pop/community') throw new Error('請以 RYM SingleFile 更新社群資料');
  const fields = defaults(kind);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('无效的编辑请求');
  const previous = input.id === undefined ? null : db[kind].find(row => row.id === input.id);
  if (input.id !== undefined && !previous) throw new Error('记录不存在');
  const row = previous ?? { id: uid(), ...fields };
  for (const [key, value] of Object.entries(input)) {
    if (key === 'id') continue;
    if (!Object.hasOwn(fields, key) || ['sourceKey', 'source'].includes(key) && kind.endsWith('/listening')) {
      throw new Error('不可直接修改字段 ' + key);
    }
    if (previous && json(row[key]) === json(value)) continue;
    row[key] = value;
    if (kind.endsWith('/listening') && row.source !== 'manual' && ['listenedOn', 'rating'].includes(key)) {
      (row.fieldSources ??= {})[key] = 'manual';
    }
  }
  if (!previous) db[kind].push(row);
  return row;
}

export function manualSave(kind, input, expected) {
  return storage.update(db => applyManualFields(db, kind, input), expected);
}

export function manualDelete(kind, id, expected) {
  if (editorialTables.includes(kind) && kind !== 'pop/tracks') throw new Error('請使用 m editorial 刪除評論或季度推介');
  defaults(kind);
  return storage.update(db => {
    const at = db[kind].findIndex(row => row.id === id);
    if (at === -1) throw new Error('记录不存在');
    const coverKind = { 'pop/albums': 'pop', 'classical/releases': 'classical' }[kind];
    if (coverKind && existsSync(join(root, 'data', 'covers', coverKind, id + '.webp'))) {
      throw new Error('请先移除这条记录的封面');
    }
    return db[kind].splice(at, 1)[0];
  }, expected);
}
