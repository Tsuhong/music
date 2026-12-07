import { communityFields, authorizedExport, parseInputs } from '../importers/input.mjs';
import { matchesAlbum, mergeFields, newRow } from '../processors/import-plan.mjs';
import { storage, digest } from '../storage/database.mjs';
import { log } from '../storage/log.mjs';

export function applyCommunity(db, rows, at) {
  let matched = 0;
  let updated = 0;
  const unmatched = [];
  const seen = new Set();
  for (const row of rows) {
    if (!['rym', 'douban'].includes(row.source) || !/^\d{1,20}$/.test(String(row.platformId ?? ''))) {
      throw new Error('更新条目必须有受支持的来源和平台 ID');
    }
    const platformId = String(row.platformId);
    const key = row.source + ':' + platformId;
    if (seen.has(key)) throw new Error('社群数据源存在重复条目 ' + key);
    seen.add(key);
    const album = db['pop/albums'].find(entry => matchesAlbum(entry, row.source, { id: platformId }));
    const fields = communityFields(row, row.source);
    if (!Object.values(fields).some(value => value !== null)) throw new Error('缺少可更新的社群属性 ' + key);
    if (!album) {
      unmatched.push(key);
      continue;
    }
    matched++;
    const table = db['pop/community'];
    let entry = table.find(item => item.albumId === album.id && item.source === row.source);
    if (!entry) {
      entry = newRow('pop/community', 'community-' + digest([album.id, row.source]).slice(0, 32));
      table.push(entry);
    }
    const changed = mergeFields(entry, { albumId: album.id, source: row.source, ...fields, updatedAt: at }, row.source);
    if (changed) updated++;
  }
  return { matched, updated, unmatched };
}

export async function updateCommunity(files = [], request) {
  try {
    if (!files.length) {
      const file = await authorizedExport('COMMUNITY', request);
      if (file) files = [file];
    }
    if (!files.length) {
      const message = '未配置授权社群数据源。请提供社群 JSON 或保存的 RYM 发行页。';
      log('community', 'skipped', message);
      return { status: 'skipped', message };
    }
    const rows = files.flatMap(file => {
      if (/\.html?$/i.test(file.name)) {
        const result = parseInputs('rym', [file]);
        if (result.errors.length) throw new Error('无法解析社群更新文件: ' + result.errors[0].message);
        return result.items.map(item => ({
          source: 'rym', platformId: item.album.rym.id, ...item.community,
          rating: item.community.rating?.original ?? null, scale: item.community.rating?.scale ?? 5
        }));
      }
      if (!/\.json$/i.test(file.name)) throw new Error('社群更新支持 JSON 或 RYM HTML');
      const body = JSON.parse(file.content.replace(/^\uFEFF/, ''));
      const entries = Array.isArray(body) ? body : body.records;
      if (!Array.isArray(entries)) throw new Error('社群 JSON 应包含 records 数组');
      return entries;
    });
    if (!rows.length) throw new Error('社群数据源未返回条目');
    const result = storage.update(db => applyCommunity(db, rows, new Date().toISOString()));
    log('community', 'ok', JSON.stringify(result.result));
    return { status: 'ok', ...result };
  } catch (error) {
    log('community', 'error', error.message);
    throw error;
  }
}
