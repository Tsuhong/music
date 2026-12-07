import { byId } from '../schemas/music.mjs';

export function latestRating(records) {
  return records.filter(row => row.rating !== null).sort((a, b) =>
    (b.listenedOn ?? '').localeCompare(a.listenedOn ?? '') ||
    Number(b.fieldSources.rating === 'manual') - Number(a.fieldSources.rating === 'manual') ||
    Number(b.rating.source === 'douban') - Number(a.rating.source === 'douban') ||
    byId(a, b))[0]?.rating.value ?? null;
}
