import { buildGenreCollection } from '../../../shared/utils/genre-collection.mjs';
import type { GenreFamily, GenreTaxonomy } from '../../../shared/utils/genre-taxonomy.mjs';
import { releaseSortDate, type Album } from './album';

export const rangeFields = [
    { key: 'releaseYear', label: '發行年份', english: 'Release year', min: 1, max: 9999, digits: 0 },
    { key: 'listeningYear', label: '聆聽年份', english: 'Listening year', min: 1, max: 9999, digits: 0 },
    { key: 'communityRating', label: '社群評分', english: 'Community rating', min: 0, max: 10, digits: 2 },
    { key: 'userRating', label: '個人評分', english: 'Personal rating', min: 0, max: 10, digits: 1 },
] as const;

export type RangeField = typeof rangeFields[number];
type Range = { min: number | null; max: number | null };
export type ArchiveFilters = {
    ranges: Partial<Record<RangeField['key'], Range>>;
    families: string[];
    mode: 'all' | 'any';
};
export type FilterScope = { query: string; summary: string; englishSummary: string };

export const emptyFilters: ArchiveFilters = { ranges: {}, families: [], mode: 'all' };

export function activeFilterCount({ ranges, families }: ArchiveFilters) {
    return Object.keys(ranges).length + Number(families.length > 0);
}

function inRange(value: number | null, { min, max }: Range) {
    return value !== null && Number.isFinite(value) && (min === null || value >= min) && (max === null || value <= max);
}

export function filterArchive(albums: Album[], filters: ArchiveFilters, taxonomy: GenreTaxonomy | null) {
    if (!activeFilterCount(filters)) return albums;

    const { ranges, families, mode } = filters;
    const conditions: ((album: Album) => boolean)[] = [];
    if (ranges.releaseYear) {
        const range = ranges.releaseYear;
        conditions.push(album => inRange(album.year ?? Number(releaseSortDate(album)?.slice(0, 4)), range));
    }
    if (ranges.listeningYear) {
        const range = ranges.listeningYear;
        conditions.push(album => (album.listening ?? []).some(({ listenedOn }) =>
            listenedOn !== null && inRange(Number(listenedOn.slice(0, 4)), range)));
    }
    for (const key of ['communityRating', 'userRating'] as const) {
        const range = ranges[key];
        if (range) conditions.push(album => inRange(album[key], range));
    }
    if (families.length) {
        const collection = taxonomy && buildGenreCollection(albums, taxonomy, albums);
        const familyAlbumIds = new Set(families.flatMap(id => [...(collection?.families.get(id)?.ids ?? [])]));
        conditions.push(album => familyAlbumIds.has(album.id));
    }
    return albums.filter(album => mode === 'all'
        ? conditions.every(matches => matches(album))
        : conditions.some(matches => matches(album)));
}

export function describeArchiveFilters({ ranges, families, mode }: ArchiveFilters, options: GenreFamily[], english = false) {
    const descriptions = rangeFields.flatMap(({ key, label, english: englishLabel, digits }) => {
        const range = ranges[key];
        if (!range) return [];
        const min = range.min?.toFixed(digits), max = range.max?.toFixed(digits);
        const value = min === undefined ? `≤ ${max}` : max === undefined ? `≥ ${min}` : `${min}–${max}`;
        return [`${english ? englishLabel : label} ${value}`];
    });
    if (families.length) {
        const names = families.map(id => options.find(family => family.id === id)?.name ?? id);
        descriptions.push(`${english ? 'Genre families' : '流派家族'} ${names.join(english ? ', ' : '、')}`);
    }
    return descriptions.join(mode === 'all' ? ' ∩ ' : ' ∪ ');
}
