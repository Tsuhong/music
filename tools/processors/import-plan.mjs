import { defaults, webUrl } from '../../shared/schemas/music.mjs';
import { digest, assertValid, json } from '../storage/database.mjs';

const fold = value => value?.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() ?? '';
const compareUrl = value => webUrl(value)?.replace(/\/$/, '');
const equal = (a, b) => json(a) === json(b);
const diff = (before, after, keys) => Object.fromEntries(keys.filter(key => !equal(before[key], after[key]))
  .map(key => [key, { before: before[key], after: after[key] }]));
const deterministicId = (prefix, ...values) => prefix + '-' + digest(values).slice(0, 32);

export function newRow(kind, id) {
  return { id, ...defaults(kind), locks: [], fieldSources: {} };
}

export function mergeFields(row, incoming, source) {
  let changed = false;
  for (const [key, value] of Object.entries(incoming)) {
    if (value == null || row.locks.includes(key) || equal(row[key], value)) continue;
    if (key === 'rating' && row.rating && source === 'rym' && row.rating.source === 'douban') continue;
    row[key] = value;
    row.fieldSources[key] = source;
    changed = true;
  }
  return changed;
}

export function matchesAlbum(row, source, identity) {
  const entry = row[source];
  if (!entry || !identity) return false;
  if (identity.id && entry.id) return identity.id === entry.id;
  if (source === 'douban' && identity.id && entry.url) return compareUrl(entry.url) === 'https://music.douban.com/subject/' + identity.id;
  return Boolean(identity.url && entry.url && compareUrl(identity.url) === compareUrl(entry.url));
}

export function importPlan(db, items, decisions = {}, now = new Date().toISOString()) {
  const next = structuredClone(db);
  const albums = next['pop/albums'];
  const changes = [];
  for (const [index, item] of items.entries()) {
    const { source } = item;
    const identity = item.album[source];
    const sameSource = albums.filter(row => matchesAlbum(row, source, identity));
    const similar = albums.filter(row => fold(row.title) === fold(item.album.title) &&
      (!row.artist || !item.album.artist || fold(row.artist) === fold(item.album.artist)));
    const decision = decisions[index];
    if (decision === 'skip') {
      changes.push({ index, title: item.album.title, action: 'skip' });
      continue;
    }
    let row = sameSource[0];
    const explicit = decision && decision !== 'new' ? albums.find(album => album.id === decision) : null;
    if (decision && decision !== 'new' && !explicit) throw new Error('指定匹配的专辑不存在');
    if (row && decision && decision !== row.id) throw new Error('该平台 ID 已绑定其他专辑，先在专辑档案中修正绑定');
    if (explicit?.[source]?.id && explicit[source].id !== identity.id) throw new Error('所选专辑已绑定不同的平台 ID');
    if (!row && !explicit && similar.length && decision !== 'new') {
      changes.push({ index, title: item.album.title, action: 'match', candidates: similar.map(({ id, title, artist }) => ({ id, title, artist })) });
      continue;
    }
    row ??= explicit;
    const created = !row;
    if (!row) {
      row = newRow('pop/albums', deterministicId('album', source, identity.id ?? identity.url));
      albums.push(row);
    }
    const incomingAlbum = { ...item.album };
    if (!created && row.fieldSources.title !== source) delete incomingAlbum.title;
    if (!created && row.artist && row.fieldSources.artist !== source) delete incomingAlbum.artist;
    if (item.album.tracks?.length === 0 && row.tracks.length) delete incomingAlbum.tracks;
    if (incomingAlbum[source] && row[source]) {
      incomingAlbum[source] = {
        id: identity.id ?? row[source].id,
        url: identity.url ?? row[source].url
      };
    }
    if (row.locks.includes(source) && !matchesAlbum(row, source, identity)) {
      throw new Error('平台绑定已锁定，请先在专辑档案中手动绑定或解除锁定');
    }
    const previous = structuredClone(row);
    mergeFields(row, incomingAlbum, source);
    const detail = { index, title: item.album.title, albumId: row.id, action: created ? 'create' : 'unchanged', fields: [], needsReview: [] };
    const albumDiff = diff(previous, row, Object.keys(incomingAlbum));
    detail.diff = { album: albumDiff };
    detail.fields = Object.keys(albumDiff);
    if (item.community) {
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
    if (item.listening) {
      const records = next['pop/listening'];
      const sourceKey = deterministicId('source', source, identity.id ?? identity.url,
        item.identity ?? item.listening.listenedOn ?? '');
      const existing = records.find(record => record.source === source && record.sourceKey === sourceKey);
      const entry = existing ?? newRow('pop/listening', deterministicId('listen', sourceKey));
      const before = structuredClone(entry);
      if (!existing) records.push(entry);
      const changed = mergeFields(entry, { ...item.listening, albumId: row.id, source, sourceKey }, source);
      const needsReview = item.listening.needsReview.filter(key => entry[key] === null && !entry.locks.includes(key));
      if (!equal(entry.needsReview, needsReview) && !entry.locks.includes('needsReview')) entry.needsReview = needsReview;
      detail.needsReview = entry.needsReview;
      const listeningDiff = diff(before, entry, [...Object.keys(item.listening), 'albumId']);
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
