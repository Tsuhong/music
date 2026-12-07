import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { root } from '../config.mjs';
import { rating, webUrl } from '../../shared/schemas/music.mjs';
import { clean, doubanRecord, numberValue } from './douban/records.mjs';

export const inputLimit = 40 * 1024 * 1024;
const pythonDir = join(root, 'local', 'python');
const envPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';

function parsePython(source, ext, content) {
  const python = process.env.MUSIC_PYTHON || (existsSync(join(root, envPython)) ? join(root, envPython) : 'python');
  mkdirSync(join(root, 'local', 'cache'), { recursive: true });
  const dir = mkdtempSync(join(root, 'local', 'cache', 'parse-'));
  try {
    const file = join(dir, 'source' + ext);
    writeFileSync(file, content);
    const result = spawnSync(python, [join(root, 'tools', 'importers', 'parse_source.py'), source, file], {
      cwd: root, env: {
        ...process.env,
        PYTHONPATH: [pythonDir, process.env.PYTHONPATH].filter(Boolean).join(process.platform === 'win32' ? ';' : ':'),
        PYTHONUTF8: '1'
      },
      encoding: 'utf8', maxBuffer: inputLimit, timeout: 30000, windowsHide: true
    });
    if (result.error || /No module named/.test(result.stderr)) {
      throw new Error('解析需要 Python 3.11+ 和 requirements.txt 中的依赖。参见 README 的 Python 安装步骤。');
    }
    if (result.status !== 0) throw new Error(result.stderr.trim() || 'Python 解析失败');
    return JSON.parse(result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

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

function rymRecord(raw, personal) {
  const rymId = String(raw.id ?? '');
  const title = clean(raw.title);
  if (!/^\d{1,20}$/.test(rymId) || !title) throw new Error('缺少 RYM 发行 ID 或标题');
  const link = webUrl(raw.url?.split(/[?#]/)[0]);
  const url = link && /^https:\/\/rateyourmusic\.com\/release\/[^/]+\/[^/]+\/[^/]+\/?$/.test(link) ? link : null;
  const score = rating(raw.userRating === null ? null : raw.userRating / 2, 5, 'rym');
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
    listening: personal && score ? { listenedOn: null, rating: score, needsReview: ['listenedOn'] } : null
  };
}

export function parseInputs(source, files, personal = false) {
  if (!['douban', 'rym'].includes(source) || !Array.isArray(files)) throw new Error('未知导入类型');
  const items = [];
  const errors = [];
  const append = (name, error) => errors.push({ file: name, message: error.message });
  for (const { name, content } of files) {
    try {
      if (typeof name !== 'string' || typeof content !== 'string' || Buffer.byteLength(content) > inputLimit) throw new Error('导入文件无效或超过 40 MiB');
      const ext = extname(name).toLowerCase();
      let rows;
      if (source === 'douban' && ext === '.json') {
        const body = JSON.parse(content.replace(/^\uFEFF/, ''));
        rows = Array.isArray(body) ? body : body.records;
      } else if (['.html', '.htm'].includes(ext) || source === 'douban' && ext === '.csv') {
        rows = parsePython(source, ext, content);
      }
      if (!Array.isArray(rows) || !rows.length) throw new Error('没有找到可导入条目，检查文件格式及导出页面');
      for (const [index, row] of rows.entries()) {
        try {
          items.push(source === 'douban' ? doubanRecord(row) : rymRecord(row, personal));
        } catch (error) {
          append(name + ' #' + (index + 1), error);
        }
      }
    } catch (error) {
      append(name, error);
    }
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
