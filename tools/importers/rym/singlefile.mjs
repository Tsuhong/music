import { ancestor, attribute, classes, elements, firstElement, hasClass, htmlDocument, labelText } from '../html.mjs';
import { embeddedCover } from './embedded-cover.mjs';

const rymOrigin = 'https://rateyourmusic.com';
const challengeTitle = /just a moment|captcha|access denied|security check|请稍候|请稍等|安全验证/i;
const challengeIds = new Set(['challenge-form', 'cf-challenge-running', 'challenge-running']);
const challengeClasses = new Set(['g-recaptcha', 'cf-turnstile']);
const headProperties = new Set(['name', 'url', 'ratingValue', 'ratingCount', 'numTracks', 'datePublished', 'image']);

function albumProperty(head, release, name) {
  for (const node of elements(release, node => attribute(node, 'itemprop') === name)) {
    let parent = node.parentNode;
    while (parent && parent !== release) {
      if (attribute(parent, 'itemscope') !== undefined && !attribute(parent, 'itemtype')?.endsWith('/AggregateRating')) break;
      parent = parent.parentNode;
    }
    if (parent === release) return attribute(node, 'content') || labelText(node);
  }
  if (headProperties.has(name)) {
    const metadata = elements(head, node => node.tagName === 'meta' && attribute(node, 'itemprop') === name);
    const values = new Set(Array.from(metadata, node => attribute(node, 'content')).filter(Boolean));
    if (values.size === 1) return values.values().next().value;
  }
  return null;
}

function releaseRows(page) {
  const rows = new Map();
  for (const row of elements(page, node => node.tagName === 'tr' && ancestor(node, parent => hasClass(parent, 'album_info')))) {
    const heading = firstElement(row, node => node.tagName === 'th');
    const value = firstElement(row, node => node.tagName === 'td');
    if (heading && value) rows.set(labelText(heading).replace(/:+$/, '').toLowerCase(), value);
  }
  return rows;
}

function artistCredit(cell) {
  const credits = new Map();
  for (const link of elements(cell, node => node.tagName === 'a' && attribute(node, 'href')?.includes('/artist/'))) {
    let name = labelText(link);
    if (labelText(firstElement(link, node => hasClass(node, 'subtext'))) === '[Ahmed]') name = '[Ahmed]';
    else if (name === '许嵩 [Xu Song]') name = '许嵩';
    const href = attribute(link, 'href');
    credits.set(JSON.stringify([name, URL.parse(href, rymOrigin)?.href ?? href]), name);
  }
  if (credits.size) return [...credits.values()].join(' & ');
  const credited = elements(cell, node => attribute(node, 'itemprop') === 'name' &&
    ancestor(node, parent => parent !== cell && hasClass(parent, 'credited_name')));
  const names = [...new Set(Array.from(credited, node => labelText(node)).filter(Boolean))];
  return names.join(' & ');
}

function releaseId(release, html) {
  const primary = new Set();
  const votes = new Set();
  for (const node of elements(release, node => attribute(node, 'class') !== undefined)) {
    for (const name of classes(node)) {
      const id = /^coverart_(\d+)$/.exec(name)?.[1];
      if (id) primary.add(id);
    }
  }
  for (const node of elements(release, node => node.tagName === 'a' && attribute(node, 'href') !== undefined)) {
    const url = URL.parse(attribute(node, 'href'), rymOrigin);
    if (url?.host !== 'rateyourmusic.com' || url.username || url.password) continue;
    const ids = url.searchParams.getAll('album_id').filter(value => /^\d+$/.test(value));
    if (['/releases/ac', '/admin/corq/'].includes(url.pathname)) ids.forEach(id => primary.add(id));
    if (['/rgenre/set', '/rdescriptor/set'].includes(url.pathname)) ids.forEach(id => votes.add(id));
  }
  const preferred = primary.size ? primary : votes;
  if (preferred.size === 1) return preferred.values().next().value;
  return /(?:album_id|release_id)["'\s:=_-]+(\d+)/i.exec(html)?.[1] ??
    /\/release\/view\/(\d+)/i.exec(html)?.[1] ??
    /(?:rate|catalog|release)[^\n]{0,120}?data-id=["'](\d+)/i.exec(html)?.[1] ?? null;
}

function canonicalUrl(page, property) {
  // Preserve the saved page URL when the release has no separate album-level URL.
  const declared = firstElement(page, node => node.tagName === 'link' &&
    attribute(node, 'href') && attribute(node, 'rel')?.toLowerCase().includes('canonical'));
  const social = Array.from(elements(page, node => node.tagName === 'meta' && attribute(node, 'content') &&
    (attribute(node, 'property') || attribute(node, 'name'))?.toLowerCase() === 'og:url')).at(-1);
  const saved = attribute(declared, 'href') || attribute(social, 'content') || rymOrigin + '/';
  const canonicalLink = firstElement(page, node => node.tagName === 'link' &&
    attribute(node, 'rel')?.split(/\s+/).includes('canonical'));
  const socialLink = firstElement(page, node => node.tagName === 'meta' && attribute(node, 'property') === 'og:url');
  const canonical = attribute(canonicalLink, 'href') || property('url') || attribute(socialLink, 'content') || saved;
  if (canonical === saved) return saved;
  const url = URL.parse(canonical, rymOrigin);
  if (!url || url.origin !== rymOrigin || url.username || url.password ||
      !/^\/release\/[^/]+\/[^/]+\/[^/]+\/$/.test(url.pathname)) {
    throw new Error('Unsupported RYM release URL: ' + canonical);
  }
  return url.href;
}

function duration(raw) {
  const value = raw?.trim() ?? '';
  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (iso?.slice(1).some(Boolean)) return Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0);
  if (/^\d+:\d{2}(?::\d{2})?$/.test(value)) return value.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
  return null;
}

function releaseTracks(page) {
  const tracks = [];
  for (const row of elements(page, node => node.tagName === 'li' && ancestor(node, parent => attribute(parent, 'id') === 'tracks'))) {
    const position = firstElement(row, node => hasClass(node, 'tracklist_num'));
    const title = firstElement(row, node => hasClass(node, 'tracklist_title'));
    const name = firstElement(title, node => attribute(node, 'itemprop') === 'name' || hasClass(node, 'rendered_text')) ?? title;
    if (ancestor(name, node => node.tagName === 'li') !== row || position && !labelText(position)) continue;
    const length = firstElement(row, node => hasClass(node, 'tracklist_duration') || attribute(node, 'itemprop') === 'duration');
    const visible = labelText(length);
    const seconds = duration(attribute(length, 'content') || visible);
    const titleText = labelText(name, node => node.tagName === 'meta' || hasClass(node, 'tracks_lyric_link') ||
      hasClass(node, 'tracklist_duration'));
    tracks.push({ title: titleText, durationSeconds: seconds === 0 && !visible ? null : seconds });
  }
  return tracks;
}

function pageNumber(raw, integer = false) {
  const value = raw?.replace(/[,\s]/g, '').replace(/(?<=\d)_(?=\d)/g, '');
  if (!value || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && (!integer || Number.isInteger(parsed)) ? parsed : null;
}

function halfStars(page, id) {
  const byId = value => firstElement(page, node => attribute(node, 'id')?.toLowerCase() === value);
  const numeric = /^([0-5](?:\.5)?)$/.exec(labelText(byId(`rating_num_l_${id}`)));
  if (numeric) return Number(numeric[1]) * 2;
  const star = /\bstar-(\d{1,2})m?\b/i.exec(attribute(byId(`rating_stars_l_${id}`), 'class') ?? '');
  const count = Number(star?.[1]);
  return count >= 1 && count <= 10 ? count : null;
}

function averageDuration(seconds, count) {
  if (!seconds || !count) return null;
  const average = seconds / count;
  const whole = Math.floor(average);
  // Match the previous parser's half-even rounding.
  return average - whole === 0.5 ? whole + whole % 2 : Math.round(average);
}

export function parseSingleFile(content) {
  const page = htmlDocument(content);
  const head = firstElement(page, node => node.tagName === 'head');
  if (challengeTitle.test(labelText(firstElement(page, node => node.tagName === 'title'))) ||
      firstElement(page, node => challengeIds.has(attribute(node, 'id')) || classes(node).some(name => challengeClasses.has(name)))) {
    throw new Error('blocked: challenge page');
  }
  const release = firstElement(page, node => hasClass(node, 'release_page') || attribute(node, 'itemtype')?.endsWith('/MusicAlbum'));
  if (!release) {
    const headings = elements(page, node => ['title', 'h1', 'h2'].includes(node.tagName));
    if (/\b404\b|\bnot\s+found\b/i.test(Array.from(headings, node => labelText(node)).join(' '))) throw new Error('not_found: page not found');
    throw new Error('schema: missing release container');
  }
  const property = name => albumProperty(head, release, name);
  const url = canonicalUrl(page, property);
  const id = releaseId(release, content);
  if (!id) throw new Error('找不到 RYM release/album ID；请确认保存的是专辑发行页，而非榜单页');
  const rows = releaseRows(page);
  const artist = rows.get('artist') ?? rows.get('artists') ??
    firstElement(release, node => attribute(node, 'itemprop') === 'byArtist');
  const releaseDate = labelText(rows.get('released')) || property('datePublished');
  const year = /\b(\d{4})\b/.exec(releaseDate ?? '')?.[1];
  const tracks = releaseTracks(page);
  const total = firstElement(page, node => hasClass(node, 'tracklist_total_length') || hasClass(node, 'tracklist_total'));
  const displayedTotal = /\b\d+:\d{2}(?::\d{2})?\b/.exec(labelText(total))?.[0];
  const trackSum = tracks.length && tracks.every(track => track.durationSeconds !== null)
    ? tracks.reduce((sum, track) => sum + track.durationSeconds, 0) : null;
  const seconds = duration(property('duration')) ?? duration(labelText(rows.get('length'))) ?? duration(displayedTotal) ?? trackSum;
  const count = pageNumber(property('numTracks'), true) || tracks.length || null;
  const genres = container => new Set(Array.from(elements(page, node => node.tagName === 'a' &&
    hasClass(node, 'genre') && ancestor(node, parent => hasClass(parent, container))), node => labelText(node)).filter(Boolean));
  const ranks = Array.from(labelText(rows.get('ranked')).matchAll(/#\s*([\d,]+)\s+(?:for\s+(\d{4})\b|(overall)\b)/gi), match => ({
    position: Number(match[1].replaceAll(',', '')),
    scope: match[2] ? 'year' : 'overall',
    year: match[2] ? Number(match[2]) : null
  }));
  return {
    id, url, title: property('name') || labelText(firstElement(page, node => hasClass(node, 'album_title'))),
    artist: artistCredit(artist), year: year ? Number(year) : null, releaseDate,
    releaseType: labelText(rows.get('type')), language: labelText(rows.get('language') ?? rows.get('languages')),
    communityRating: pageNumber(property('ratingValue')), ratingCount: pageNumber(property('ratingCount'), true),
    genres: [...genres('release_pri_genres'), ...genres('release_sec_genres')],
    descriptors: labelText(firstElement(page, node => hasClass(node, 'release_pri_descriptors')))
      .split(',').map(tag => tag.trim()).filter(Boolean),
    ranks, durationSeconds: seconds, avgTrackSeconds: averageDuration(seconds, count), trackCount: count,
    tracks: tracks.filter(track => track.title), userRating: halfStars(page, id), coverBase64: embeddedCover(page)
  };
}
