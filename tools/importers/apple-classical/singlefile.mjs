import { dateOnly } from '../../../shared/schemas/music.mjs';
import { traditionalChinese } from '../../../shared/utils/traditional-chinese.mjs';
import { attribute, elements, firstElement, hasClass, htmlDocument, labelText, savedPageUrl } from '../html.mjs';

const tabs = { albums: 'releases', works: 'works', recordings: 'recordings', composers: 'composers' };
const titleIds = {
  composers: 'artist-header-name', works: 'work-header-title',
  recordings: 'non-editable-product-title', releases: 'non-editable-product-title'
};
const catalogTypes = { composers: 'artist', works: 'work', recordings: 'recording', releases: 'album' };
const host = 'classical.music.apple.com';
const testId = name => node => attribute(node, 'data-testid') === name;
const one = (root, name) => firstElement(root, testId(name));
const all = (root, name) => [...elements(root, testId(name))];
const clean = value => traditionalChinese(value?.replace(/\s+/gu, ' ').trim() || null);
const text = node => clean(labelText(node, child => ['script', 'style', 'svg'].includes(child.tagName)));
const field = (root, name) => text(one(root, name));
const unique = values => [...new Set(values)];

function appleUrl(value) {
  const url = URL.parse(value ?? '', 'https://' + host);
  return url?.origin === 'https://' + host && !url.username && !url.password ? url : null;
}

function catalogLink(root, type) {
  for (const link of elements(root, node => node.tagName === 'a')) {
    const parts = appleUrl(attribute(link, 'href'))?.pathname.split('/').filter(Boolean);
    if (parts?.at(-2) === type && /^[a-z0-9-]+$/i.test(parts.at(-1))) return parts.at(-1);
  }
  return null;
}

function workTitle(value) {
  const match = /^(.*?)\s*[,，]\s*((?:Op\.?|WoO|BWV|K[V.]?|D\.?|Hob\.?|S\.?|M\.?|B\.?|RV|TWV|SC|JW|Sz\.?|BB|L\.?|Wq\.?|Anh\.?)\s+[\divx].*)$/iu.exec(value);
  return match ? { title: clean(match[1]), catalogNumber: clean(match[2]) } : { title: value };
}

function coverFrom(header) {
  for (const node of elements(header, node => node.tagName === 'img' || node.tagName === 'source')) {
    for (const attr of ['srcset', 'src']) {
      const bytes = /^data:image\/(?:webp|jpe?g|png|avif|gif);base64,([a-z\d+/]+={0,2})(?=\s|,|$)/i.exec(attribute(node, attr) ?? '')?.[1];
      if (bytes && bytes.length % 4 === 0) return Buffer.from(bytes, 'base64');
    }
  }
  return null;
}

function headingArtists(header) {
  const subtitle = one(header, 'product-subtitles');
  const linked = [...elements(subtitle, node => node.tagName === 'a')].map(text).filter(Boolean);
  return unique(linked.length ? linked : (text(subtitle)?.split(/\s*[,，、]\s*/u).filter(Boolean) ?? []));
}

function recordingDetails(detail, header, title) {
  const roles = all(detail, 'ellipse-lockup').map(node => ({
    name: field(node, 'ellipse-lockup__title'), role: field(node, 'ellipse-lockup__sub-title') ?? ''
  })).filter(row => row.name);
  const composers = unique(roles.filter(row => /作曲家|\bcomposer\b/i.test(row.role)).map(row => row.name));
  const composerName = composers.length === 1 ? composers[0] :
    text(firstElement(header, node => hasClass(node, 'headings__metadata-top')));
  const performers = headingArtists(header);
  const credited = roles.filter(row => performers.includes(row.name));
  return {
    title, composerName, performers, work: workTitle(title),
    conductor: credited.find(row => /指揮|\bconductor\b/i.test(row.role))?.name,
    ensemble: credited.find(row => /樂團|合唱團|\borchestra\b|\bensemble\b|\bchoir\b/i.test(row.role))?.name
  };
}

function parseDetail(kind, detail, title, includeCover) {
  if (kind === 'composers') {
    const years = /\b(\d{4})\s*[-–—−]\s*(\d{4})\b/u.exec(field(detail, 'artist-subtitle') ?? '');
    return { name: title,
      ...(years && Number(years[1]) > 0 && Number(years[2]) >= Number(years[1]) ? { born: Number(years[1]), died: Number(years[2]) } : {}) };
  }
  if (kind === 'works') {
    const work = workTitle(title);
    return { ...work, composerName: field(detail, 'work-header-composer'),
      catalogNumber: field(detail, 'work-header-subtitle')?.split(/\s+·\s+/u)[0] ?? work.catalogNumber };
  }
  const header = one(detail, 'container-detail-header');
  if (kind === 'recordings') return recordingDetails(detail, header, title);
  const footer = field(detail, 'tracklist-footer-description') ?? '';
  const date = /\d{4}年\s*\d{1,2}月\s*\d{1,2}日|\b\d{4}-\d{2}-\d{2}\b/u.exec(footer)?.[0];
  return { title, artists: headingArtists(header), label: field(detail, 'tracklist-footer-link'),
    releasedOn: dateOnly(date), cover: includeCover ? coverFrom(header) : null };
}

export function appleClassicalPage(url) {
  return appleUrl(url)?.hostname === host && /^https:\/\//i.test(url ?? '');
}

export function parseAppleClassical(content, { includeCover = true } = {}) {
  const page = htmlDocument(content);
  const declared = attribute(firstElement(page, node => node.tagName === 'link' && attribute(node, 'rel') === 'canonical'), 'href') ??
    attribute(firstElement(page, node => node.tagName === 'meta' && attribute(node, 'property') === 'og:url'), 'content');
  const url = appleUrl(savedPageUrl(content) ?? declared);
  const kind = tabs[/^\/(?:[a-z]{2}\/)?library\/(albums|works|recordings|composers)\/?$/i.exec(url?.pathname ?? '')?.[1]?.toLowerCase()];
  if (!kind) throw new Error('請儲存 Apple Music Classical 收藏庫的唱片、作品、錄音或作曲家頁面');
  const detail = one(page, 'details-container');
  if (!detail) throw new Error('找不到右側詳情，請先開啟要匯入的條目再儲存快照');
  const title = field(detail, titleIds[kind]);
  if (!title) throw new Error('右側詳情缺少條目名稱');

  // The selected row can identify an entry saved earlier under a different label.
  const selected = all(one(page, 'list-page'), 'list-page-item').filter(node =>
    attribute(node, 'aria-selected') === 'true' || hasClass(node, 'is-selected'));
  const row = selected.length === 1 ? selected[0] : null;
  const selection = row ? {
    title: field(row, 'list-page-item-title'), subtitle: field(row, 'list-page-item-subtitle'),
    composer: field(row, 'list-page-item-heading')
  } : null;
  return { kind, data: { ...parseDetail(kind, detail, title, includeCover),
    catalogId: catalogLink(row, catalogTypes[kind]), selection } };
}
