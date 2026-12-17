import { createHash } from 'node:crypto';
import { defaults } from '../../shared/schemas/music.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { json } from '../storage/database.mjs';

export const classicalKinds = { composers: '作曲家', works: '作品', recordings: '錄音', releases: '唱片' };
const normalized = value => traditionalChinese(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
const names = values => [...new Set((values ?? []).map(normalized))].sort().join('\u0000');
const selectionArtists = selection => selection?.subtitle?.split(/\s*[,，、]\s*/u) ?? [];
const catalog = value => normalized(value).replace(/[.\s]/gu, '');
const oneMatch = rows => rows.length === 1 ? rows[0] : null;
const sourceKey = (kind, parts) => 'amc-' + createHash('sha256').update(JSON.stringify([kind, ...parts])).digest('hex').slice(0, 32);
const sameCatalog = (first, second) => !first || !second || catalog(first) === catalog(second);

export function planAppleClassical(database, files) {
  const next = structuredClone(database);
  const changes = new Map();
  const rows = kind => next['classical/' + kind];
  const covers = [];
  const composerAliases = new Map();

  function save(kind, data, identity, legacyIdentity, match, fields, file) {
    const entries = rows(kind);
    const appleClassicalKey = sourceKey(kind, data.catalogId ? ['catalog', data.catalogId] : identity);
    const legacyKey = legacyIdentity && sourceKey(kind, legacyIdentity);
    let row = entries.find(row => row.appleClassicalKey === appleClassicalKey) ??
      (legacyKey ? entries.find(row => row.appleClassicalKey === legacyKey) : null) ?? oneMatch(entries.filter(match));
    if (!row) {
      row = { id: appleClassicalKey, ...defaults('classical/' + kind) };
      entries.push(row);
    }
    const id = row.id;
    const key = kind + '/' + id;
    if (!changes.has(key)) {
      changes.set(key, { kind, file, before: database['classical/' + kind].find(entry => entry.id === id) ?? null, after: row });
    }
    row.appleClassicalKey ??= appleClassicalKey;
    for (const [field, value] of Object.entries(fields)) {
      if (value == null) continue;
      if (row[field] == null || row[field] === '' || Array.isArray(row[field]) && !row[field].length) row[field] = value;
    }
    return row;
  }

  function findComposer(...labels) {
    const wanted = labels.map(normalized).filter(Boolean);
    return oneMatch(rows('composers').filter(row =>
      [normalized(row.name), ...(composerAliases.get(row.id) ?? [])].some(name => wanted.includes(name))));
  }

  function composer(data, file) {
    const name = normalized(data.name);
    const alias = normalized(data.selection?.title);
    const candidate = findComposer(data.name, data.selection?.title);
    const row = save('composers', data, ['name', name], alias && ['name', alias], item => item === candidate,
      { name: data.name, born: data.born, died: data.died }, file);
    const aliases = composerAliases.get(row.id) ?? new Set();
    for (const label of [name, alias].filter(Boolean)) aliases.add(label);
    composerAliases.set(row.id, aliases);
  }

  function work(data, file) {
    const composerId = findComposer(data.composerName, data.selection?.composer)?.id;
    const composerName = normalized(data.composerName);
    const title = normalized(data.title);
    const selectedTitle = normalized(data.selection?.title);
    const selectedCatalog = data.selection?.subtitle?.split(/\s+·\s+/u)[0];
    const match = row => [title, selectedTitle].includes(normalized(row.title)) &&
      (composerId && row.composerId === composerId || composerName && normalized(row.composerName) === composerName) &&
      sameCatalog(row.catalogNumber, data.catalogNumber);
    const legacy = composerId && selectedTitle ? [composerId, selectedTitle, catalog(selectedCatalog)] : null;
    save('works', data, [composerName, title, catalog(data.catalogNumber)], legacy, match,
      { title: data.title, composerId, composerName: data.composerName, catalogNumber: data.catalogNumber }, file);
  }

  function recording(data, file) {
    const composerId = findComposer(data.composerName)?.id;
    const composerName = normalized(data.composerName);
    const work = composerName && oneMatch(rows('works').filter(row =>
      normalized(row.title) === normalized(data.work.title) && sameCatalog(row.catalogNumber, data.work.catalogNumber) &&
      (composerId && row.composerId === composerId || normalized(row.composerName) === composerName)));
    const title = normalized(data.title);
    const performers = names(data.performers);
    const legacy = data.selection?.title && [normalized(data.selection.title), names(selectionArtists(data.selection)), null];
    const match = row => normalized(row.title) === title && names(row.performers) === performers &&
      (!row.composerName || !composerName || normalized(row.composerName) === composerName);
    save('recordings', data, [composerName, title, performers], legacy, match,
      { title: data.title, performers: data.performers, composerName: data.composerName, conductor: data.conductor,
        ensemble: data.ensemble, workIds: work ? [work.id] : undefined }, file);
  }

  function release(data, file) {
    const title = normalized(data.title);
    const artists = names(data.artists);
    const legacy = data.selection?.title && [normalized(data.selection.title), names(selectionArtists(data.selection))];
    const match = row => normalized(row.title) === title && names(row.artists) === artists &&
      (row.releasedOn == null || data.releasedOn == null || row.releasedOn === data.releasedOn);
    const row = save('releases', data, [title, artists], legacy, match,
      { title: data.title, artists: data.artists, label: data.label, releasedOn: data.releasedOn }, file);
    if (data.cover) covers.push({ id: row.id, key: row.appleClassicalKey, title: data.title, bytes: data.cover });
  }

  const handlers = { composers: composer, works: work, recordings: recording, releases: release };
  for (const [kind, handle] of Object.entries(handlers)) {
    for (const file of files.filter(file => file.kind === kind)) handle(file.data, file.name);
  }
  return {
    next, covers,
    changes: [...changes.values()].map(change => ({
      ...change, action: !change.before ? 'create' : json(change.before) === json(change.after) ? 'unchanged' : 'update'
    }))
  };
}
