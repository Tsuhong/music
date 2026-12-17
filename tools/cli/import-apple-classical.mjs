import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { parseAppleClassical } from '../importers/apple-classical/singlefile.mjs';
import { classicalKinds, planAppleClassical } from '../processors/apple-classical-plan.mjs';
import { assertValid, digest, json, storage } from '../storage/database.mjs';
import { currentCover, encodeCover, writeCover } from '../storage/covers.mjs';

const labels = { create: '新增', update: '更新', unchanged: '無變更' };

async function planCovers(covers, replace, io) {
  const scheduled = [];
  let success = true;
  for (const cover of new Map(covers.map(cover => [cover.id, cover])).values()) {
    try {
      const before = currentCover('classical', cover.id);
      if (before && !replace) continue;
      const image = await encodeCover(cover.bytes, { bitmapOnly: true });
      if (before?.equals(image)) continue;
      scheduled.push({ ...cover, image, before });
      io.print('  ' + (before ? '替換封面' : '新增封面') + '｜' + cover.title);
    } catch (error) {
      io.print('  封面失敗｜' + cover.title + '｜' + traditionalChinese(error.message));
      success = false;
    }
  }
  return { scheduled, success };
}

export async function importAppleClassical(files, options, io, preview) {
  if (!files.length) return true;
  const snapshots = [];
  let success = true;
  for (const { name, content } of files) {
    try {
      const snapshot = parseAppleClassical(content, { includeCover: !options['no-cover'] });
      snapshots.push({ ...snapshot, name });
    } catch (error) {
      io.print('未匯入｜' + name + '｜' + traditionalChinese(error.message));
      success = false;
    }
  }
  if (!snapshots.length) return false;
  const database = preview ?? storage.inspect();
  const { next, changes, covers } = planAppleClassical(database, snapshots);
  assertValid(next);
  for (const [kind, label] of Object.entries(classicalKinds)) {
    const rows = changes.filter(change => change.kind === kind);
    if (!rows.length) continue;
    io.print(label + '｜' + Object.entries(labels).map(([key, name]) =>
      name + ' ' + rows.filter(row => row.action === key).length).join('、'));
    for (const { action, file, before, after } of rows) {
      io.print('  ' + labels[action] + '｜' + (after.name ?? after.title) + ' [' + file + ' · 右側詳情]');
      if (options.detail && action !== 'unchanged') {
        io.json(Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== undefined &&
          json(value) !== json(before?.[key])).map(([key, value]) => [key, { before: before?.[key] ?? null, after: value }])));
      }
    }
  }
  const coverPlan = await planCovers(covers, options['replace-cover'], io);
  success &&= coverPlan.success;
  if (preview) {
    Object.assign(preview, next);
    return success;
  }
  if (changes.some(row => row.action !== 'unchanged')) {
    const result = storage.update(db => {
      for (const kind of Object.keys(classicalKinds)) db['classical/' + kind] = next['classical/' + kind];
    }, digest(database));
    io.print('資料寫入完成｜' + result.changed.join('、'));
  }
  for (const { id, key, title, image, before } of coverPlan.scheduled) {
    try {
      writeCover('classical', id, image, { expected: before, matches: row => row.appleClassicalKey === key });
    } catch (error) {
      io.print('  封面失敗｜' + title + '｜' + traditionalChinese(error.message));
      success = false;
    }
  }
  return success;
}
