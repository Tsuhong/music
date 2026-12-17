import { categories, editorialTables, managedImage, musicKey, reviewKinds, reviewSlug, roles, sectionKinds } from '../utils/editorial.mjs';
import { seasonInfo, seasonNames } from '../utils/seasons.mjs';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const year = value => Number.isInteger(value) && value >= 1 && value <= 9999;
const number = value => Number.isFinite(value) && value >= 0;
const nullable = check => value => value === null || check(value);
const list = check => value => Array.isArray(value) && value.every(check);
const shape = fields => value => isObject(value) && Object.keys(value).every(key =>
  Object.hasOwn(fields, key)) && Object.entries(fields).every(([key, check]) => check(value[key]));
const dictionary = (keyCheck, check) => value => isObject(value) &&
  Object.entries(value).every(([key, entry]) => keyCheck(key) && check(entry));
const some = (...values) => value => values.includes(value);
export const sources = ['manual', 'douban', 'rym'];
export const byId = (a, b) => a.id < b.id ? -1 : Number(a.id > b.id);

export function dateOnly(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})\s*([.\/-])\s*(\d{1,2})\s*\2\s*(\d{1,2})$|^(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日$/.exec(value.trim());
  if (!match) return null;
  const [y, m, d] = match[1] ? [match[1], match[3], match[4]] : match.slice(5);
  const iso = [y, m.padStart(2, '0'), d.padStart(2, '0')].join('-');
  const date = new Date(iso + 'T00:00:00Z');
  return Number(y) && Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function webUrl(value) {
  try {
    if (!text(value)) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.href : null;
  } catch {
    return null;
  }
}

export function rating(original, scale, source) {
  if (!number(original) || ![5, 10].includes(scale) || original > scale || !sources.includes(source)) return null;
  return { value: original * (10 / scale), original, scale, source };
}
const score = value => shape({ value: number, original: number, scale: some(5, 10), source: some(...sources) })(value) &&
  rating(value.original, value.scale, value.source)?.value === value.value;
const platform = nullable(shape({ id: nullable(value => typeof value === 'string' && /^\d{1,20}$/.test(value)), url: nullable(value => webUrl(value) === value) }));
const reference = shape({ kind: some('works', 'recordings', 'releases'), id });
const isoDate = value => dateOnly(value) === value && typeof value === 'string';
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const rank = shape({ position: value => integer(value) && value > 0, scope: text, year: nullable(year) });
const track = shape({ title: text, durationSeconds: nullable(integer) });
const appleClassicalKey = [value => value === undefined || typeof value === 'string' && /^amc-[0-9a-f]{32}$/.test(value), undefined];
const optionalText = [value => value === undefined || text(value), undefined];
const selectionTarget = shape({ kind: some(...Object.values(sectionKinds).flat()), id });
const quarterGroup = shape({ firstSelectionId: uuid, title: text, recommendationMarkdown: nullable(text) });
const reviewTarget = shape({ kind: some(...reviewKinds), id, role: value => value === undefined || value === null || Object.hasOwn(roles, value) });
const positive = value => integer(value) && value > 0;
const externalLink = value => {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch { return false; }
};
export const legacyOptionalTables = ['pop/style-moments', ...editorialTables];
const listening = {
  listenedOn: nullable(isoDate), rating: nullable(score),
  comment: nullable(text), publicComment: value => typeof value === 'boolean', source: some(...sources),
  sourceKey: nullable(id), needsReview: list(text)
};

export const catalog = {
  'pop/albums': {
    title: [text, ''], artist: [nullable(text), null], year: [nullable(year), null],
    releaseDate: [nullable(text), null], releaseType: [nullable(text), null],
    language: [nullable(text), null], durationSeconds: [nullable(integer), null],
    trackCount: [nullable(integer), null], avgTrackSeconds: [nullable(integer), null],
    tracks: [list(track), []], douban: [platform, null], rym: [platform, null]
  },
  'pop/listening': Object.assign(Object.fromEntries(Object.entries(listening).map(([key, check]) => [
    key, [check, ({ publicComment: false, source: 'manual', needsReview: [] })[key] ?? null]
  ])), { albumId: [id, ''] }),
  'pop/community': {
    albumId: [id, ''], source: [some('rym'), 'rym'], rating: [nullable(score), null],
    ratingCount: [nullable(integer), null], ranks: [list(rank), []], genres: [list(text), []],
    descriptors: [list(text), []], updatedAt: [nullable(timestamp), null]
  },
  'pop/style-moments': {
    targetId: [nullable(value => typeof value === 'string' && /^(dominant|emerging|shift|discovery|diversity)-[a-z0-9_-]+$/.test(value)), null],
    title: [nullable(text), null], note: [nullable(text), null],
    startsOn: [nullable(isoDate), null], endsOn: [nullable(isoDate), null],
    categories: [list(text), []], albumIds: [list(id), []],
    hidden: [value => typeof value === 'boolean', false]
  },
  'classical/composers': { name: [text, ''], born: [nullable(year), null], died: [nullable(year), null], notes: [nullable(text), null], appleClassicalKey },
  'classical/works': {
    title: [text, ''], composerId: [nullable(id), null], composerName: optionalText, catalogNumber: [nullable(text), null],
    year: [nullable(year), null], form: [nullable(text), null], notes: [nullable(text), null], appleClassicalKey
  },
  'classical/recordings': {
    title: [text, ''], workIds: [list(id), []], performers: [list(text), []], composerName: optionalText,
    conductor: [nullable(text), null], ensemble: [nullable(text), null],
    recordedOn: [nullable(isoDate), null], notes: [nullable(text), null], appleClassicalKey
  },
  'classical/releases': {
    title: [text, ''], recordingIds: [list(id), []], label: [nullable(text), null],
    catalogNumber: [nullable(text), null], releasedOn: [nullable(isoDate), null], notes: [nullable(text), null],
    artists: [value => value === undefined || list(text)(value), undefined], appleClassicalKey
  },
  'classical/listening': Object.assign(Object.fromEntries(Object.entries(listening).map(([key, check]) => [
    key, [check, ({ publicComment: false, source: 'manual', needsReview: [] })[key] ?? null]
  ])), { target: [reference, null] }),
  'editorial/reviews': {
    slug: [reviewSlug, ''], title: [text, ''], subtitle: [nullable(text), null],
    writtenOn: [isoDate, null], publishedOn: [isoDate, null], updatedAt: [timestamp, null],
    category: [some(...Object.keys(categories)), 'essay'], tags: [list(text), []], excerpt: [nullable(text), null],
    bodyMarkdown: [text, ''], cover: [nullable(managedImage), null], coverCaption: [nullable(text), null],
    relatedMusic: [list(reviewTarget), []]
  },
  'editorial/quarters': {
    year: [year, null], season: [some(...Object.keys(seasonNames)), 'spring'],
    title: [nullable(text), null], introduction: [nullable(text), null],
    groups: [value => value === undefined || list(quarterGroup)(value), undefined],
    publishedOn: [isoDate, null], updatedAt: [timestamp, null]
  },
  'editorial/selections': {
    quarterId: [value => Boolean(seasonInfo(value)), ''], section: [some('albums', 'tracks'), 'albums'],
    order: [positive, 1], target: [selectionTarget, null], recommendationMarkdown: [text, ''],
    reviewId: [nullable(id), null], cover: [nullable(managedImage), null], links: [list(externalLink), []]
  },
  'pop/tracks': {
    title: [text, ''], artist: [text, ''], albumId: [nullable(id), null],
    durationSeconds: [nullable(integer), null], releaseYear: [nullable(year), null],
    cover: [nullable(managedImage), null], links: [list(externalLink), []]
  }
};

export function defaults(kind) {
  if (!Object.hasOwn(catalog, kind)) throw new Error('未知数据表');
  return Object.fromEntries(Object.entries(catalog[kind]).map(([key, [, value]]) => [key, structuredClone(value)]));
}

export function validateDatabase(db) {
  const errors = [];
  const tables = {};
  const unique = (items, message) => { if (new Set(items).size !== items.length) errors.push(message); };
  for (const [kind, fields] of Object.entries(catalog)) {
    const records = legacyOptionalTables.includes(kind) && !Object.hasOwn(db, kind) ? [] : db[kind];
    if (!Array.isArray(records)) {
      errors.push(kind + ' 必须是数组');
      tables[kind] = new Map();
      continue;
    }
    const check = shape({ id: editorialTables.includes(kind) && kind !== 'editorial/quarters' ? uuid : id,
      ...(kind.endsWith('/listening') ? {
        fieldSources: value => value === undefined || dictionary(some('listenedOn', 'rating'), some('manual'))(value)
      } : {}),
      ...Object.fromEntries(Object.entries(fields).map(([key, [checkField]]) => [key, checkField])) });
    const valid = records.filter((row, index) => {
      if (!check(row)) {
        const bad = isObject(row) ? Object.entries(fields).filter(([key, [checkField]]) => !checkField(row[key])).map(([key]) => key) : [];
        errors.push(kind + ' [' + (row?.id ?? index) + '] 字段无效' + (bad.length ? ' (' + bad.join(', ') + ')' : ''));
        return false;
      }
      return true;
    });
    tables[kind] = new Map(valid.map(row => [row.id, row]));
    unique(valid.map(row => row.id), kind + ' 存在重复内部 ID');
  }
  const rows = kind => [...tables[kind].values()];
  const localComments = db['local/listening-comments'] ?? [];
  if (!list(shape({ id, comment: text }))(localComments)) errors.push('本機聆聽短評格式無效');
  else unique(localComments.map(row => row.id), '本機聆聽短評存在重複 ID');
  const ref = (kind, key, owner) => {
    if (!tables[kind]?.has(key)) errors.push(owner + ' 引用不存在的 ' + kind + ' ' + key);
  };
  const platformKeys = (row, source) => {
    const entry = row[source];
    if (!entry) return [];
    const keys = [];
    if (entry.id) keys.push('id:' + entry.id);
    if (entry.url) {
      const url = new URL(entry.url);
      const path = url.pathname.replace(/\/+$/, '');
      if (source === 'douban') {
        const match = /^\/subject\/(\d{1,20})$/.exec(path);
        if (url.host !== 'music.douban.com' || !match || (entry.id && entry.id !== match[1])) errors.push(row.id + ' 豆瓣链接与平台 ID 不匹配');
        else if (!entry.id) keys.push('id:' + match[1]);
      } else if (url.host !== 'rateyourmusic.com' || !/^\/release\/[^/]+\/[^/]+\/[^/]+$/.test(path)) {
        errors.push(row.id + ' RYM 链接必须是发行页面');
      }
      keys.push('url:' + url.origin + path);
    }
    if (!keys.length) errors.push(row.id + ' 缺少 ' + source + ' ID 或链接');
    return keys;
  };
  for (const source of ['douban', 'rym']) unique(rows('pop/albums').flatMap(row => platformKeys(row, source)), source + ' 存在重复平台标识');
  for (const kind of ['pop/listening', 'classical/listening']) {
    for (const row of rows(kind)) {
      if (row.comment && !row.publicComment) errors.push(row.id + ' 正式数据库只接受确认公开的评论');
    }
    unique(rows(kind).flatMap(row => row.sourceKey ? [row.source + ':' + row.sourceKey] : []), kind + ' 存在重复导入记录');
  }
  for (const row of rows('pop/listening')) ref('pop/albums', row.albumId, row.id);
  for (const row of rows('pop/community')) {
    ref('pop/albums', row.albumId, row.id);
    if (row.rating && row.rating.source !== row.source) errors.push(row.id + ' 社群评分来源与记录不一致');
  }
  unique(rows('pop/community').map(row => row.albumId + ':' + row.source), '存在重复专辑社群来源');
  const moments = rows('pop/style-moments');
  unique(moments.flatMap(row => row.targetId ? [row.targetId] : []), '存在重复的自动标注覆盖');
  for (const row of moments) {
    if (!row.targetId && !(row.title && row.startsOn && row.endsOn)) errors.push(row.id + ' 手动标注需要标题与起止日期');
    if (Boolean(row.startsOn) !== Boolean(row.endsOn)) errors.push(row.id + ' 调整标注日期时需要同时填写起止日期');
    if (row.startsOn && row.endsOn && row.startsOn > row.endsOn) errors.push(row.id + ' 起止日期顺序错误');
    unique(row.categories, row.id + ' 存在重复标注流派');
    unique(row.albumIds, row.id + ' 存在重复关联专辑');
    for (const album of row.albumIds) ref('pop/albums', album, row.id);
  }
  for (const row of rows('classical/composers')) {
    if (row.born && row.died && row.died < row.born) errors.push(row.id + ' 生卒年份顺序错误');
  }
  for (const kind of ['composers', 'works', 'recordings', 'releases']) {
    unique(rows('classical/' + kind).flatMap(row => row.appleClassicalKey ? [row.appleClassicalKey] : []),
      kind + ' 存在重複 Apple Music Classical 識別碼');
  }
  for (const row of rows('classical/works')) {
    if (row.composerId !== null || !row.appleClassicalKey) ref('classical/composers', row.composerId, row.id);
  }
  for (const row of rows('classical/recordings')) {
    if (!row.workIds.length && !row.appleClassicalKey) errors.push(row.id + ' 至少关联一部作品');
    unique(row.workIds, row.id + ' 重复作品');
    for (const key of row.workIds) ref('classical/works', key, row.id);
  }
  for (const row of rows('classical/releases')) {
    if (!row.recordingIds.length && !row.appleClassicalKey) errors.push(row.id + ' 至少关联一条录音');
    unique(row.recordingIds, row.id + ' 重复录音');
    for (const key of row.recordingIds) ref('classical/recordings', key, row.id);
  }
  for (const row of rows('classical/listening')) ref('classical/' + row.target.kind, row.target.id, row.id);
  const reviews = rows('editorial/reviews');
  unique(reviews.map(row => row.slug), '音乐评论存在重复 slug');
  for (const row of reviews) {
    unique(row.relatedMusic.map(musicKey), row.slug + ' 存在重复关联音乐');
    for (const target of row.relatedMusic) ref(target.kind, target.id, '音乐评论 ' + row.slug + '（请先解除关联）');
  }
  for (const row of rows('editorial/quarters')) {
    const info = seasonInfo(row.id);
    if (!info || info.year !== row.year || info.season !== row.season) errors.push(row.id + ' 季节 ID 与年份或季节不一致');
    const starts = (row.groups ?? []).map(group => group.firstSelectionId);
    unique(starts, row.id + ' 有多个子类从同一条推荐开始');
    for (const start of starts) {
      if (tables['editorial/selections'].get(start)?.quarterId !== row.id) errors.push(row.id + ' 子类须从本期选条开始：' + start);
    }
  }
  const selections = rows('editorial/selections');
  unique(selections.map(row => [row.quarterId, row.section, musicKey(row.target)].join(':')), '同一期同一区块存在重复推介');
  unique(selections.map(row => [row.quarterId, row.section, row.order].join(':')), '同一期同一区块的排序重复');
  for (const row of selections) {
    const owner = '季度推介 ' + row.quarterId + '（请先解除关联）';
    ref('editorial/quarters', row.quarterId, owner);
    ref(row.target.kind, row.target.id, owner);
    if (!sectionKinds[row.section].includes(row.target.kind)) errors.push(owner + ' 目标类型与区块不一致');
    if (row.reviewId) ref('editorial/reviews', row.reviewId, owner);
  }
  for (const row of rows('pop/tracks')) if (row.albumId) ref('pop/albums', row.albumId, '单曲 ' + row.title + '（请先解除所属专辑）');
  return errors;
}
