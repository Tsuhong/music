import { dateOnly, rating, webUrl } from '../../../shared/schemas/music.mjs';

export const clean = value => typeof value === 'string' && value.trim() ? value.trim() : null;
export const numberValue = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = clean(value);
  return raw && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : null;
};

export function parseShortReview(value) {
  const raw = clean(value)?.normalize('NFKC') ?? '';
  const lines = raw.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean);
  const first = lines[0];
  const scoreOnly = lines.length === 1 && numberValue(first) !== null;
  let listenedOn = dateOnly(first);
  let scoreIndex = 1;

  while (listenedOn !== null && scoreIndex < lines.length) {
    const nextDate = dateOnly(lines[scoreIndex]);
    if (nextDate === null) break;
    listenedOn = nextDate;
    scoreIndex += 1;
  }

  const primary = rating(numberValue(scoreOnly ? first : lines[scoreIndex]), 10, 'douban');
  return {
    listenedOn, rating: primary,
    needsReview: [
      ...(listenedOn === null ? ['listenedOn'] : []),
      ...(primary === null ? ['rating'] : [])
    ]
  };
}

export function doubanRecord(raw) {
  const url = webUrl(clean(raw.url)?.split(/[?#]/)[0]);
  const urlId = url && /^https:\/\/music\.douban\.com\/subject\/(\d+)\/?$/.exec(url)?.[1];
  const explicitId = clean(String(raw.doubanId ?? ''));
  if (explicitId && !/^\d{1,20}$/.test(explicitId)) throw new Error('豆瓣 ID 格式无效');
  if (raw.url && !urlId) throw new Error('需要豆瓣音乐条目链接');
  if (explicitId && urlId && explicitId !== urlId) throw new Error('豆瓣 ID 与条目链接不符');
  const doubanId = explicitId ?? urlId;
  const title = clean(raw.title);
  if (!title || !doubanId) throw new Error('缺少豆瓣条目 ID 或标题');
  const review = clean(raw.review ?? raw.comment)?.slice(0, 8000) ?? null;
  const parsed = parseShortReview(review);
  const stars = numberValue(raw.stars);
  return {
    source: 'douban',
    identity: clean(String(raw.reviewId ?? '')) ?? null,
    album: {
      title, artist: clean(raw.artist),
      douban: { id: doubanId, url: 'https://music.douban.com/subject/' + doubanId + '/' }
    },
    listening: { ...parsed, alternateRating: stars && Number.isInteger(stars) ? rating(stars, 5, 'douban') : null },
    rawReview: review
  };
}
