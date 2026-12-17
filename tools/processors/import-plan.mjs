import { defaults, webUrl } from '../../shared/schemas/music.mjs';
import { digest, assertValid, json } from '../storage/database.mjs';

const fold = value => value?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() ?? '';
const compareUrl = value => webUrl(value)?.replace(/\/$/, '');
const equal = (a, b) => json(a) === json(b);
const diff = (before, after, keys) => Object.fromEntries(keys.filter(key => !equal(before[key], after[key]))
  .map(key => [key, { before: before[key], after: after[key] }]));
const deterministicId = (prefix, ...values) => prefix + '-' + digest(values).slice(0, 32);

export function newRow(kind, id) {
  return { id, ...defaults(kind) };
}

export function mergeFields(row, incoming) {
  let changed = false;
  for (const [key, value] of Object.entries(incoming)) {
    if (value == null || row.fieldSources?.[key] === 'manual' || equal(row[key], value)) continue;
    if (key === 'rating' && row.rating?.source === 'manual') continue;
    row[key] = value;
    changed = true;
  }
  return changed;
}

function sameRelease(row, incoming) {
  return row.artist && incoming.artist && fold(row.artist) === fold(incoming.artist) &&
    row.year && row.year === incoming.year && row.tracks.length > 0 &&
    equal(row.tracks.map(track => fold(track.title)), incoming.tracks?.map(track => fold(track.title)));
}

export function matchesAlbum(row, source, identity) {
  const entry = row[source];
  if (!entry || !identity) return false;
  if (identity.id && entry.id) return identity.id === entry.id;
  if (source === 'douban' && identity.id && entry.url) return compareUrl(entry.url) === 'https://music.douban.com/subject/' + identity.id;
  return Boolean(identity.url && entry.url && compareUrl(identity.url) === compareUrl(entry.url));
}

export function missingRymDurations(row, incoming) {
  const fields = {};
  if (row.durationSeconds == null && incoming.durationSeconds > 0) {
    fields.durationSeconds = incoming.durationSeconds;
  }
  const total = fields.durationSeconds ?? row.durationSeconds;
  if (row.avgTrackSeconds == null && incoming.avgTrackSeconds > 0 &&
      total === incoming.durationSeconds && (row.trackCount == null || row.trackCount === incoming.trackCount)) {
    fields.avgTrackSeconds = incoming.avgTrackSeconds;
  }
  return fields;
}

export function importPlan(db, items, decisions = {}, now = new Date().toISOString()) {
  const next = structuredClone(db);
  const albums = next['pop/albums'];
  const changes = [];
  for (const [index, item] of items.entries()) {
    const { source } = item;
    const identity = item.album[source];
    const sameSource = albums.filter(row => matchesAlbum(row, source, identity));
    if (item.previouslyImported) {
      const row = sameSource[0];
      if (!row) throw new Error('已匯入檔案的關聯記錄已變更，請重新匯入');
      const incoming = missingRymDurations(row, item.album);
      const fields = Object.keys(incoming);
      const album = diff(row, { ...row, ...incoming }, fields);
      mergeFields(row, incoming);
      changes.push({ index, title: row.title, albumId: row.id, action: fields.length ? 'update' : 'unchanged',
        ...(fields.length ? { fields, diff: { album } } : {}) });
      continue;
    }
    const similar = albums.filter(row => fold(row.title) === fold(item.album.title) || sameRelease(row, item.album));
    const decision = decisions[index];
    if (decision === 'skip') {
      changes.push({ index, title: item.album.title, action: 'skip' });
      continue;
    }
    let row = sameSource[0];
    const explicit = decision && decision !== 'new' ? albums.find(album => album.id === decision) : null;
    if (decision && decision !== 'new' && !explicit) throw new Error('指定匹配的专辑不存在');
    if (row && decision && decision !== row.id) throw new Error('该平台 ID 已绑定其他专辑，先在专辑档案中修正绑定');
    if (explicit?.[source] && !matchesAlbum(explicit, source, identity)) throw new Error('所選專輯已綁定不同的平台 ID');
    const confirmed = similar.filter(candidate => !candidate[source] && sameRelease(candidate, item.album));
    if (!row && !decision && confirmed.length === 1) row = confirmed[0];
    if (!row && !explicit && similar.length && decision !== 'new') {
      changes.push({ index, title: item.album.title, artist: item.album.artist, year: item.album.year,
        action: 'match', candidates: similar.map(({ id, title, artist, year, douban, rym }) => ({
          id, title, artist, year, sources: [douban && '豆瓣', rym && 'RYM'].filter(Boolean)
        })) });
      continue;
    }
    row ??= explicit;
    const created = !row;
    if (!row) {
      row = newRow('pop/albums', deterministicId('album', source, identity.id ?? identity.url));
      albums.push(row);
    }
    const incomingAlbum = { ...item.album };
    if (!created) {
      delete incomingAlbum.title;
      if (row.artist) delete incomingAlbum.artist;
      if (source === 'douban' && row.rym) {
        if (row.year) delete incomingAlbum.year;
        if (row.tracks.length) delete incomingAlbum.tracks;
      }
    }
    if (item.album.tracks?.length === 0 && row.tracks.length) delete incomingAlbum.tracks;
    if (incomingAlbum[source] && row[source]) {
      incomingAlbum[source] = {
        id: identity.id ?? row[source].id,
        url: identity.url ?? row[source].url
      };
    }
    const previous = structuredClone(row);
    mergeFields(row, incomingAlbum, source);
    const detail = { index, title: item.album.title, albumId: row.id, action: created ? 'create' : 'unchanged', fields: [], needsReview: [] };
    const albumDiff = diff(previous, row, Object.keys(incomingAlbum));
    detail.diff = { album: albumDiff };
    detail.fields = Object.keys(albumDiff);
    if (source === 'rym' && item.community) {
      const community = next['pop/community'];
      const record = community.find(entry => entry.albumId === row.id && entry.source === source);
      const entry = record ?? newRow('pop/community', deterministicId('community', row.id, source));
      const observed = Object.entries(item.community).filter(([, value]) => value !== null);
      if (observed.length) {
        const before = structuredClone(entry);
        if (!record) community.push(entry);
        const changed = mergeFields(entry, { albumId: row.id, source, ...item.community }, source);
        if (changed || !record) {
          mergeFields(entry, { updatedAt: now }, source);
          detail.fields.push('community');
          detail.diff.community = diff(before, entry, [...Object.keys(item.community), 'updatedAt']);
        }
      }
    }
    if (source === 'douban' && item.listening) {
      const records = next['pop/listening'];
      const sourceKey = deterministicId('source', source, identity.id ?? identity.url,
        item.identity ?? item.listening.listenedOn ?? '');
      const unresolvedKey = deterministicId('source', source, identity.id ?? identity.url, '');
      const imported = records.filter(record => record.albumId === row.id && record.source === source);
      const existing = imported.find(record => record.sourceKey === sourceKey) ??
        (!item.identity && item.listening.listenedOn
          ? imported.find(record => record.sourceKey === unresolvedKey) : undefined) ??
        (item.snapshot && imported.length === 1 ? imported[0] : undefined);
      const entry = existing ?? newRow('pop/listening', deterministicId('listen', sourceKey));
      const before = structuredClone(entry);
      if (!existing) records.push(entry);
      const changed = mergeFields(entry, { listenedOn: item.listening.listenedOn, rating: item.listening.rating,
        albumId: row.id, source, sourceKey });
      const needsReview = ['listenedOn', 'rating'].filter(key => entry[key] === null && entry.fieldSources?.[key] !== 'manual');
      entry.needsReview = needsReview;
      detail.needsReview = entry.needsReview;
      const listeningDiff = diff(before, entry, ['listenedOn', 'rating', 'needsReview', 'albumId']);
      if (changed || !existing || Object.keys(listeningDiff).length) {
        detail.fields.push('listening');
        detail.diff.listening = listeningDiff;
      }
    }
    if (!created && detail.fields.length) detail.action = 'update';
    changes.push(detail);
  }
  assertValid(next);
  return { changes, next };
}
