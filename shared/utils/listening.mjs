import { byId } from '../schemas/music.mjs';

export function preferredCommunity(rows) {
  return rows.find(row => row.source === 'rym');
}

export function latestRating(records) {
  return records.filter(row => row.rating !== null).sort((a, b) =>
    (b.listenedOn ?? '').localeCompare(a.listenedOn ?? '') ||
    Number(b.rating.source === 'manual' || b.fieldSources?.rating === 'manual') -
      Number(a.rating.source === 'manual' || a.fieldSources?.rating === 'manual') ||
    Number(b.rating.source === 'douban') - Number(a.rating.source === 'douban') ||
    byId(a, b))[0]?.rating.value ?? null;
}
