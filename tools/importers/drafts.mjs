import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../config.mjs';
import { storage, digest, atomicWrite, json, uid } from '../storage/database.mjs';
import { parseInputs } from './input.mjs';
import { changeCover } from '../storage/covers.mjs';
import { matchesAlbum, importPlan } from '../processors/import-plan.mjs';

const file = token => {
  if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) throw new Error('导入预览编号无效');
  return join(root, 'local', 'drafts', token + '.json');
};

function calculate(draft, database, decisions) {
  if (draft.revision !== digest(database)) throw new Error('数据库已经变化，请重新导入预览');
  return importPlan(database, draft.items, decisions, draft.createdAt);
}

function summary(token, draft, plan) {
  return {
    token, errors: draft.errors, changes: plan.changes,
    detail: draft.items.map(({ album, listening, source, coverBase64 }) => ({
      source, album, listening, hasCover: Boolean(coverBase64)
    }))
  };
}

export function prepareImport(source, files, database, diagnostics) {
  return { ...parseInputs(source, files, diagnostics), revision: digest(database), createdAt: new Date().toISOString() };
}

export function storeImport(draft, token = uid()) {
  atomicWrite(file(token), json(draft));
  return token;
}

export function preview(source, files) {
  const database = storage.read();
  const draft = prepareImport(source, files, database);
  const plan = calculate(draft, database, {});
  const token = storeImport(draft);
  return summary(token, draft, plan);
}

export function planImport(draft, database, decisions) {
  return calculate(draft, database, decisions).changes;
}

export function review(token, decisions = {}) {
  const draft = JSON.parse(readFileSync(file(token), 'utf8'));
  return summary(token, draft, calculate(draft, storage.read(), decisions));
}

export function applyImport(token, decisions = {}) {
  const draft = JSON.parse(readFileSync(file(token), 'utf8'));
  return applyPreparedImport(draft, decisions);
}

export function applyPreparedImport(draft, decisions = {}) {
  return storage.update(database => {
    const plan = calculate(draft, database, decisions);
    if (plan.changes.some(change => change.action === 'match')) throw new Error('请先处理所有待匹配专辑');
    if (!draft.items.length) throw new Error('没有可写入的导入记录');
    Object.assign(database, plan.next);
    return plan.changes;
  }, draft.revision);
}

export function applyImportedCover(token, index) {
  const draft = JSON.parse(readFileSync(file(token), 'utf8'));
  const item = Number.isSafeInteger(index) && index >= 0 ? draft.items[index] : null;
  if (!item?.coverBase64 || item.source !== 'rym') throw new Error('这条导入记录没有可保存的内嵌封面');
  const album = storage.read()['pop/albums'].find(row => matchesAlbum(row, 'rym', item.album.rym));
  if (!album) throw new Error('请先完成该专辑的导入或绑定');
  return changeCover('pop', album.id, Buffer.from(item.coverBase64, 'base64'));
}
