import { extname } from 'node:path';
import '../config.mjs';
import { rating, webUrl } from '../../shared/schemas/music.mjs';
import { clean, doubanRecord, numberValue } from './douban/records.mjs';
import { doubanCsv, doubanHtml } from './douban/exports.mjs';
import { parseSingleFile } from './rym/singlefile.mjs';
import { attribute, firstElement, htmlDocument, savedPageUrl } from './html.mjs';
import { appleClassicalPage } from './apple-classical/singlefile.mjs';

export const inputLimit = 40 * 1024 * 1024;

export function communityFields(raw, source) {
  const original = numberValue(raw.communityRating ?? raw.rating);
  const scale = numberValue(raw.scale) ?? (source === 'rym' ? 5 : 10);
  const publicRating = original === null ? null : rating(original, scale, source);
  if (original !== null && !publicRating) throw new Error('社群评分或尺度无效');
  const count = numberValue(raw.ratingCount);
  if (count !== null && !Number.isSafeInteger(count)) throw new Error('社群评分人数无效');
  for (const key of ['ranks', 'genres', 'descriptors']) {
    if (raw[key] != null && !Array.isArray(raw[key])) throw new Error('社群字段必须为数组 ' + key);
  }
  return {
    rating: publicRating, ratingCount: count,
    ranks: raw.ranks ?? null,
    genres: raw.genres == null ? null : [...new Set(raw.genres)],
    descriptors: raw.descriptors == null ? null : [...new Set(raw.descriptors)]
  };
}

function rymRecord(raw) {
  const rymId = String(raw.id ?? '');
  const title = clean(raw.title);
  if (!/^\d{1,20}$/.test(rymId) || !title) throw new Error('缺少 RYM 发行 ID 或标题');
  const link = webUrl(raw.url?.split(/[?#]/)[0]);
  const url = link && /^https:\/\/rateyourmusic\.com\/release\/[^/]+\/[^/]+\/[^/]+\/?$/.test(link) ? link : null;
  return {
    source: 'rym',
    identity: null,
    album: {
      title, artist: clean(raw.artist), year: raw.year ?? null, releaseDate: clean(raw.releaseDate),
      releaseType: clean(raw.releaseType), language: clean(raw.language), rym: { id: rymId, url },
      durationSeconds: raw.durationSeconds ?? null, avgTrackSeconds: raw.avgTrackSeconds ?? null,
      trackCount: raw.trackCount ?? null, tracks: raw.tracks ?? []
    },
    community: communityFields({
      ...raw, ranks: raw.ranks?.length ? raw.ranks : null,
      genres: raw.genres?.length ? raw.genres : null, descriptors: raw.descriptors?.length ? raw.descriptors : null
    }, 'rym'),
    coverBase64: raw.coverBase64 ?? null,
    listening: null
  };
}

export function singleFileSource(content) {
  const sourceFor = value => {
    if (appleClassicalPage(value)) return 'apple-classical';
    const host = URL.parse(value ?? '')?.hostname;
    return host === 'music.douban.com' ? 'douban' : host === 'rateyourmusic.com' ? 'rym' : null;
  };
  const saved = sourceFor(savedPageUrl(content));
  if (saved) return saved;
  const page = htmlDocument(content);
  const canonical = firstElement(page, node => node.tagName === 'link' &&
    attribute(node, 'rel')?.toLowerCase().split(/\s+/).includes('canonical'));
  const social = firstElement(page, node => node.tagName === 'meta' && attribute(node, 'property') === 'og:url');
  const declared = sourceFor(attribute(canonical, 'href')) ?? sourceFor(attribute(social, 'content'));
  if (declared) return declared;
  if (firstElement(page, node => node.tagName === 'a' &&
      /^https:\/\/music\.douban\.com\/subject\/\d+/i.test(attribute(node, 'href') ?? ''))) return 'douban';
  return null;
}

export function parseInputs(source, files, diagnostics) {
  if (!['douban', 'rym'].includes(source) || !Array.isArray(files)) throw new Error('未知导入类型');
  const items = [];
  const errors = [];
  const append = (name, error) => errors.push({ file: name, message: error.message });
  for (const [fileIndex, { name, content, readError }] of files.entries()) {
    const diagnostic = { fileIndex, cover: 'absent' };
    const firstError = errors.length;
    const firstItem = items.length;
    try {
      if (readError) throw new Error(readError);
      if (typeof name !== 'string' || typeof content !== 'string' || Buffer.byteLength(content) > inputLimit) throw new Error('导入文件无效或超过 40 MiB');
      const ext = extname(name).toLowerCase();
      let rows;
      if (source === 'douban' && ext === '.json') {
        const body = JSON.parse(content.replace(/^\uFEFF/, ''));
        rows = Array.isArray(body) ? body : body.records;
      } else if (source === 'douban' && ext === '.csv') {
        rows = doubanCsv(content);
      } else if (ext === '.html' || ext === '.htm') {
        rows = source === 'douban' ? doubanHtml(content) : [parseSingleFile(content, diagnostic)];
      }
      if (!Array.isArray(rows) || !rows.length) throw new Error('没有找到可导入条目，检查文件格式及导出页面');
      for (const [index, row] of rows.entries()) {
        try {
          const item = source === 'douban' ? doubanRecord(row) : rymRecord(row);
          if (source === 'douban' && /\.html?$/.test(ext)) item.snapshot = true;
          items.push(item);
          diagnostics?.rows.push({ ...diagnostic, line: index + 1, index: items.length - 1,
            cover: row.coverBase64 ? 'available' : diagnostic.cover,
            ...(item.snapshot && !clean(row.review) ? { missingShortReview: true } : {}) });
        } catch (error) {
          append(name + ' #' + (index + 1), error);
        }
      }
    } catch (error) {
      append(name, error);
    }
    diagnostics?.files.push({ fileIndex, name, parsed: items.length - firstItem, errors: errors.slice(firstError) });
  }
  return { items, errors };
}

export async function authorizedExport(prefix, request = fetch) {
  const value = process.env['MUSIC_' + prefix + '_URL'];
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('数据源应为无登录信息的 HTTPS URL');
  const token = process.env['MUSIC_' + prefix + '_TOKEN'];
  const response = await request(url, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    redirect: 'error', signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('授权数据源请求失败 HTTP ' + response.status);
  const decoder = new TextDecoder();
  let bytes = 0;
  let content = '';
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > inputLimit) throw new Error('授权数据源超过 40 MiB');
    content += decoder.decode(chunk, { stream: true });
  }
  content += decoder.decode();
  const type = response.headers.get('content-type') ?? '';
  const ext = type.includes('json') ? '.json' : type.includes('csv') ? '.csv' :
    type.includes('html') ? '.html' : extname(url.pathname) || '.json';
  return { name: prefix.toLowerCase() + ext, content };
}
