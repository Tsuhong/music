import { parse } from 'csv-parse/sync';
import { ancestor, attribute, elements, firstElement, hasClass, htmlDocument, labelText, reviewText, savedPageUrl } from '../html.mjs';

const itemElement = node => hasClass(node, 'subject-item') || hasClass(node, 'comment-item') ||
  hasClass(node, 'item') && ancestor(node, parent => hasClass(parent, 'grid-view') || hasClass(parent, 'list-view'));

function commentElement(item) {
  const explicit = firstElement(item, node => ['comment', 'short', 'comment-content'].some(name => hasClass(node, name)));
  if (explicit) return explicit;
  const marked = firstElement(item, node => hasClass(node, 'date') && node.parentNode?.tagName === 'li' &&
    node.parentNode.parentNode?.tagName === 'ul' && hasClass(node.parentNode.parentNode.parentNode, 'info'));
  if (!marked) return undefined;
  const current = marked.parentNode;
  const siblings = current.parentNode.childNodes;
  const next = siblings.slice(siblings.indexOf(current) + 1).find(node => node.tagName);
  return next?.tagName === 'li' && !attribute(next, 'class')?.trim() ? next : undefined;
}

export function doubanHtml(content) {
  const page = htmlDocument(content.replace(/^\uFEFF/, ''));
  const detail = doubanDetail(page, savedPageUrl(content));
  if (detail) return [detail];
  const rows = [];
  for (const item of elements(page, itemElement)) {
    const link = firstElement(item, node => node.tagName === 'a' && attribute(node, 'href')?.includes('/subject/'));
    if (!link) continue;
    const href = attribute(link, 'href');
    const comment = commentElement(item);
    const artist = firstElement(item, node => hasClass(node, 'artist') || attribute(node, 'data-artist') !== undefined);
    rows.push({
      url: href.startsWith('/subject/') ? 'https://music.douban.com' + href : href,
      title: attribute(link, 'title') || labelText(link) || attribute(firstElement(link, node => node.tagName === 'img'), 'alt') || null,
      artist: attribute(artist, 'data-artist') || (artist ? labelText(artist) : null),
      review: comment ? reviewText(comment) : null
    });
  }
  return rows;
}

function doubanDetail(page, savedUrl) {
  const canonical = firstElement(page, node => node.tagName === 'link' &&
    attribute(node, 'rel')?.split(/\s+/).includes('canonical'));
  const meta = key => attribute(firstElement(page, node => node.tagName === 'meta' &&
    attribute(node, 'property') === key), 'content');
  const url = [savedUrl, attribute(canonical, 'href'), meta('og:url')].find(value =>
    /^https:\/\/music\.douban\.com\/subject\/\d+\/?(?:[?#].*)?$/.test(value ?? ''));
  if (!url) return null;
  const info = firstElement(page, node => attribute(node, 'id') === 'info');
  const interest = firstElement(page, node => attribute(node, 'id') === 'interest_sect_level');
  const legacyInterest = firstElement(page, node => attribute(node, 'id') === 'interest_sectl');
  const ownStatus = firstElement(interest, node => hasClass(node, 'a_stars'));
  // The displayed short review is an unlabelled span directly inside the personal status block.
  const inlineComment = ownStatus?.childNodes.find(node => node.tagName === 'span' && !node.attrs.length);
  const commentIn = section => firstElement(section, node => (node.tagName === 'textarea' && attribute(node, 'name') === 'comment') ||
    ['comment', 'short-comment', 'usercomment'].includes(attribute(node, 'id')) || hasClass(node, 'short-comment'));
  const artist = firstElement(info, node => attribute(node, 'rel') === 'v:starring');
  const released = firstElement(info, node => attribute(node, 'property') === 'v:initialReleaseDate');
  const year = /\b\d{4}\b/.exec(attribute(released, 'content') || labelText(released))?.[0] ??
    /(?:发行时间|發行時間)\s*[:：]\s*(\d{4})\b/.exec(reviewText(info))?.[1];
  const trackList = firstElement(page, node => attribute(node, 'id') === 'tracklist' || hasClass(node, 'track-list'));
  const trackItems = Array.from(elements(trackList, node => node.tagName === 'li'), node => labelText(node));
  const titles = trackItems.length ? trackItems : reviewText(trackList).split(/\r?\n/);
  return {
    url, title: labelText(firstElement(page, node => node.tagName === 'h1')) || meta('og:title'),
    artist: labelText(artist) || meta('music:musician'), year: year ? Number(year) : null,
    tracks: titles.map(line => line.trim()).filter(Boolean)
      .map(title => ({ title, durationSeconds: null })),
    review: [commentIn(interest), inlineComment, commentIn(legacyInterest)].map(reviewText).find(text => text.trim()) ?? null
  };
}

const fieldLimit = 131072;
function checkCsvFields(fields) {
  for (const field of fields) {
    if (field.length <= fieldLimit) continue;
    for (let i = 0, length = 0; i < field.length; i++, length++) {
      if (length === fieldLimit) throw new Error('field larger than field limit (131072)');
      if (field.codePointAt(i) > 0xffff) i++;
    }
  }
  return fields;
}

// The previous CSV reader accepted EOF inside an open quote and treated text
// after a closing quote as part of that field. Normalize those two cases.
function compatibleQuotes(content) {
  const delimiter = /[,\r\n]/g;
  const parts = [];
  let cursor = content.startsWith('\uFEFF') ? 1 : 0;
  let copiedThrough = 0;
  while (cursor < content.length) {
    let close = cursor;
    if (content[cursor] === '"') {
      close = content.indexOf('"', cursor + 1);
      while (close >= 0 && content[close + 1] === '"') close = content.indexOf('"', close + 2);
      if (close < 0) return parts.join('') + content.slice(copiedThrough) + '"';
      delimiter.lastIndex = close + 1;
    } else {
      delimiter.lastIndex = cursor;
    }
    const end = delimiter.exec(content)?.index ?? content.length;
    if (content[cursor] === '"' && end !== close + 1) {
      parts.push(content.slice(copiedThrough, close), content.slice(close + 1, end).replaceAll('"', '""'), '"');
      copiedThrough = end;
    }
    cursor = end + 1;
  }
  return parts.length ? parts.join('') + content.slice(copiedThrough) : content;
}

export function doubanCsv(content) {
  const [header = [], ...rows] = parse(compatibleQuotes(content), {
    bom: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true,
    record_delimiter: ['\r\n', '\n', '\r'], on_record: checkCsvFields
  });
  return rows.map(row => Object.fromEntries(header.map((name, index) => [name, row[index] ?? null])));
}
