import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import { managedImage } from './editorial.mjs';
import { headingLanguage } from './heading-language.mjs';
import { traditionalChinese } from './traditional-chinese.mjs';

const markdown = new MarkdownIt({ html: false, linkify: false }).use(footnote);
const safeLink = markdown.validateLink.bind(markdown);
markdown.validateLink = value => safeLink(value) &&
  !/^\/\//.test(value) && (!/^[a-z][a-z0-9+.-]*:/i.test(value) || /^(https?|mailto):/i.test(value));
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const href = token.attrGet('href');
  if (env.linkPrefix && href?.startsWith('/')) token.attrSet('href', env.linkPrefix + href);
  return renderer.renderToken(tokens, index, options);
};
const image = markdown.renderer.rules.image;
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = token.attrGet('src');
  if (!managedImage(src)) return '<span class="missingImage">〔圖片未關聯：' + markdown.utils.escapeHtml(token.content) + '〕</span>';
  token.attrSet('src', (env.assetPrefix ?? '') + src);
  token.attrSet('loading', 'lazy');
  const tag = image(tokens, index, options, env, renderer);
  const caption = token.attrGet('title');
  return caption ? tag + '<span class="imageCaption">' + markdown.utils.escapeHtml(caption) + '</span>' : tag;
};

function tokensFor(source, env = {}) {
  return markdown.parse(source ?? '', env);
}

export function markdownHeadings(source) {
  const tokens = tokensFor(source);
  return tokens.flatMap((token, index) => token.type === 'heading_open' && token.level === 0 ? [{
    level: Number(token.tag.slice(1)), title: tokens[index + 1].content,
    start: token.map[0], end: token.map[1]
  }] : []);
}

export function markdownImages(source) {
  return [...new Set(tokensFor(source).flatMap(token => (token.children ?? [])
    .filter(child => child.type === 'image').map(child => child.attrGet('src'))))];
}

export function replaceMarkdownImage(source, target, asset) {
  const replace = (_, lead, value) => {
    const url = value.startsWith('<') ? value.slice(1, -1) : value;
    return lead + (markdown.normalizeLink(markdown.utils.unescapeAll(url)) === target ? asset : value);
  };
  return source
    .replace(/(!\[(?:\\.|[^\\\]\n])*\]\(\s*)(<[^>\n]+>|(?:\\.|[^\s()\\]|\([^()\n]*\))+)/g, replace)
    .replace(/^( {0,3}\[[^\]\n]+\]:[ \t]*)(<[^>\n]+>|[^\s]+)/gm, replace);
}

export function markdownText(source) {
  return tokensFor(source).flatMap(token => {
    if (token.type === 'fence' || token.type === 'code_block') return [token.content];
    return [token.children?.map(child => ['text', 'code_inline'].includes(child.type) ? child.content :
      ['softbreak', 'hardbreak'].includes(child.type) ? ' ' : '').join('') ?? ''];
  }).filter(Boolean).join('\n').trim();
}

export function reviewExcerpt(plainText) {
  const points = Array.from(plainText);
  if (points.length <= 180) return plainText;
  const last = points.slice(0, 180).findLastIndex(char => /[。！？.!?\n]/u.test(char));
  return last >= 119 ? points.slice(0, last + 1).join('').trimEnd() : points.slice(0, 180).join('').trimEnd() + '…';
}

export function readingMinutes(plainText) {
  const cjk = plainText.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? [];
  const words = plainText.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, ' ')
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  return Math.max(1, Math.ceil(cjk.length / 360 + words.length / 220));
}

export function renderMarkdown(source, { assetPrefix = '', linkPrefix = assetPrefix, namespace = 'markdown' } = {}) {
  const env = { assetPrefix, linkPrefix, docId: namespace };
  const tokens = tokensFor(source, env);
  const headings = [];
  let quotes = 0;
  tokens.forEach((token, index) => {
    if (token.type === 'blockquote_open') quotes++;
    if (token.type === 'blockquote_close') quotes--;
    if (!quotes && token.children) translateInline(token.children);
    if (token.type !== 'heading_open') return;
    const id = namespace + '-heading-' + (headings.length + 1);
    const inline = tokens[index + 1];
    const title = (inline.children ?? []).map(child =>
      ['text', 'image'].includes(child.type) && !quotes ? traditionalChinese(child.content) : child.content
    ).join('');
    token.attrSet('id', id);
    if (!quotes) {
      token.attrSet('data-heading', 'section');
      token.attrSet('lang', headingLanguage(title));
    }
    headings.push({ id, title, level: Number(token.tag.slice(1)) });
  });
  return { html: markdown.renderer.render(tokens, markdown.options, env), headings };
}

function translateInline(tokens) {
  for (const token of tokens) {
    if (token.type === 'text' || token.type === 'image') token.content = traditionalChinese(token.content);
    if (token.children) translateInline(token.children);
    const title = token.attrGet('title');
    if (title) token.attrSet('title', traditionalChinese(title));
  }
}
