import { defaults } from '../../shared/schemas/music.mjs';
import { musicKey, sectionKinds } from '../../shared/utils/editorial.mjs';
import { markdownHeadings } from '../../shared/utils/markdown.mjs';
import { seasonInfo, shanghaiDate } from '../../shared/utils/seasons.mjs';
import { traditionalChinese } from '../../shared/utils/traditional-chinese.mjs';
import { json, uid } from '../storage/database.mjs';

const sectionNames = new Map([['專輯', 'albums'], ['單曲', 'tracks']]);
const albumReference = /^(pop\/albums|classical\/releases)\/([a-z0-9][a-z0-9_-]*)$/;
const fold = value => traditionalChinese(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

function splitCredit(label) {
  const parts = /^(.+?)\s+[-–—]\s+(.+)$/.exec(label);
  return parts ? [parts[1].trim(), parts[2].trim()] : [label, null];
}

export function parseQuarter({ meta, bodyMarkdown }) {
  const period = seasonInfo(meta.quarter);
  if (!period) throw new Error('請在 YAML front matter 填寫 quarter，例如 2026-autumn');
  if (meta.title != null && typeof meta.title !== 'string') throw new Error('title 須為文字');
  const body = bodyMarkdown.replace(/\r\n?/g, '\n');
  const lines = body.split('\n');
  const headings = markdownHeadings(body).filter(heading => heading.level === 2 || heading.level === 3);
  const introduction = lines.slice(0, headings[0]?.start ?? lines.length).join('\n').trim() || null;
  const entries = [];
  let section;
  const seen = new Set();
  for (const [index, heading] of headings.entries()) {
    const label = heading.title.trim();
    const content = lines.slice(heading.end, headings[index + 1]?.start ?? lines.length).join('\n').trim();
    if (heading.level === 2) {
      section = sectionNames.get(traditionalChinese(label));
      if (!section || seen.has(section)) throw new Error('無效或重複的季度區塊：' + label + '（使用 ## 專輯 或 ## 單曲）');
      if (content) throw new Error('請將推薦文字放在 ### 推介標題之後：' + label);
      seen.add(section);
      continue;
    }
    if (!section || !label) throw new Error('請將推介標題放在 ## 專輯 或 ## 單曲 區塊內');
    entries.push({ section, label, content });
  }
  if (!entries.length) throw new Error('請在 ## 專輯 或 ## 單曲 下加入至少一項 ### 推介');
  return { period, title: meta.title?.trim() || null, introduction, entries };
}

function albumMatches(db, kinds, label) {
  const reference = albumReference.exec(label);
  const [title, artist] = splitCredit(label).map(fold);
  return kinds.flatMap(kind => db[kind].filter(row => {
    if (reference) return kind === reference[1] && row.id === reference[2];
    const credit = kind === 'pop/albums' ? row.artist : row.artists?.join(' / ');
    return fold(row.title) === title && (!artist || fold(credit) === artist);
  }).map(row => ({ kind, id: row.id })));
}

function uniqueAlbum(matches, label) {
  if (!matches.length) throw new Error('找不到專輯：' + label + '。請核對曲庫名稱或填寫資料表/ID');
  if (matches.length > 1) throw new Error('找到多張符合的專輯：' + label + '。請指定 ' + matches.map(musicKey).join('、'));
  return matches[0];
}

function resolveTrack(db, entry) {
  const { title, artist, album, label } = entry;
  const titleKey = fold(title), artistKey = fold(artist);
  const albumId = album ? uniqueAlbum(albumMatches(db, ['pop/albums'], album), album).id : null;
  const matching = db['pop/tracks'].filter(row => fold(row.title) === titleKey && fold(row.artist) === artistKey);
  const linked = albumId ? matching.filter(row => row.albumId === albumId) : [];
  const candidates = !albumId ? matching : linked.length ? linked : matching.filter(row => row.albumId === null);
  if (candidates.length > 1) throw new Error('曲庫有多筆同名單曲：' + label + '。請用「專輯：」指定所屬專輯，或在曲庫整理重複條目');
  const track = candidates[0];
  if (track?.albumId) return { track, created: false, linked: false };
  const albums = albumId ? [] : db['pop/albums'].filter(row => fold(row.artist) === artistKey &&
    row.tracks.some(item => fold(item.title) === titleKey));
  const parent = albumId ?? (albums.length === 1 ? albums[0].id : null);
  if (track) {
    track.albumId = parent;
    return { track, created: false, linked: Boolean(parent) };
  }
  const record = { ...defaults('pop/tracks'), id: uid(), title, artist, albumId: parent };
  db['pop/tracks'].push(record);
  return { track: record, created: true, linked: false };
}

export function saveQuarter(db, { period: { id, year, season }, title, introduction, entries }) {
  const previous = db['editorial/quarters'].find(row => row.id === id);
  const previousSelections = db['editorial/selections'].filter(row => row.quarterId === id);
  const previousByTarget = new Map(previousSelections.map(row => [musicKey(row.target), row]));
  const order = { albums: 0, tracks: 0 };
  const selected = new Set();
  const trackAlbums = new Map();
  const selections = [], groups = [];
  let pendingGroup;
  let createdTracks = 0, linkedTracks = 0;
  for (const [index, { section, label, content }] of entries.entries()) {
    if (pendingGroup && pendingGroup.section !== section) throw new Error('子類缺少推介項目：' + pendingGroup.title);
    const [musicTitle, artist] = splitCredit(label);
    const explicitGroup = /^(?:分類|分类)[：:]\s*(.*)$/.exec(label);
    const matches = section === 'albums' && !explicitGroup ? albumMatches(db, sectionKinds.albums, label) : [];
    const implicitGroup = !artist && !albumReference.test(label) && !matches.length && entries[index + 1]?.section === section;
    if (explicitGroup || implicitGroup) {
      if (pendingGroup) throw new Error('子類缺少推介項目：' + pendingGroup.title);
      const groupTitle = explicitGroup ? explicitGroup[1].trim() : label;
      if (!groupTitle) throw new Error('請填寫子類名稱');
      pendingGroup = { section, title: groupTitle, recommendationMarkdown: content || null };
      continue;
    }
    let target;
    let recommendationMarkdown = content;
    if (section === 'albums') target = uniqueAlbum(matches, label);
    else {
      if (!artist) throw new Error('請使用「曲名 - 藝人」：' + label);
      const albumLine = /^(?:專輯|专辑)[：:]([^\n]*)(?:\n|$)/.exec(content);
      const album = albumLine?.[1].trim();
      if (albumLine) {
        if (!album) throw new Error('缺少所屬專輯名稱：' + label);
        recommendationMarkdown = content.slice(albumLine[0].length).trim();
      }
      const credit = JSON.stringify([fold(musicTitle), fold(artist)]);
      if (trackAlbums.has(credit) && (!trackAlbums.get(credit) || !album)) {
        throw new Error('同一期推介多個單曲版本時，請分別用「專輯：」指定所屬專輯：' + label);
      }
      trackAlbums.set(credit, Boolean(album));
      const { track, created, linked } = resolveTrack(db, { title: musicTitle, artist, album, label });
      target = { kind: 'pop/tracks', id: track.id };
      createdTracks += Number(created);
      linkedTracks += Number(linked);
    }
    if (!recommendationMarkdown) throw new Error('缺少推薦文字：' + label);
    const key = musicKey(target);
    if (selected.has(key)) throw new Error('同一期有重複推介：' + label);
    selected.add(key);
    const selection = previousByTarget.get(key) ?? { ...defaults('editorial/selections'), id: uid() };
    selections.push({ ...selection, quarterId: id, section, order: ++order[section], target, recommendationMarkdown });
    if (pendingGroup) {
      groups.push({ title: pendingGroup.title, recommendationMarkdown: pendingGroup.recommendationMarkdown, firstSelectionId: selection.id });
      pendingGroup = undefined;
    }
  }
  if (pendingGroup) throw new Error('子類缺少推介項目：' + pendingGroup.title);
  const changed = !previous || previous.title !== title || previous.introduction !== introduction ||
    json(previous.groups ?? []) !== json(groups) ||
    previousSelections.length !== selections.length || createdTracks || linkedTracks ||
    selections.some(row => json(row) !== json(previousByTarget.get(musicKey(row.target))));
  if (changed) {
    const now = new Date();
    const row = { id, year, season, title, introduction, publishedOn: previous?.publishedOn ?? shanghaiDate(now),
      updatedAt: now.toISOString(), ...(groups.length ? { groups } : {}) };
    db['editorial/quarters'] = db['editorial/quarters'].filter(record => record.id !== id).concat(row);
    db['editorial/selections'] = db['editorial/selections'].filter(row => row.quarterId !== id).concat(selections);
  }
  const operation = !previous ? 'imported' : changed ? 'updated' : 'unchanged';
  return { id, operation, ...order, createdTracks };
}
