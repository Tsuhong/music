'use client';

import { useMemo, useState } from 'react';
import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import { dateOnly } from '../../../shared/schemas/music.mjs';
import CoverImage from '@/components/common/cover-image';
import { hue, type Album } from './album';

type DateSortKey = 'year' | 'listenedOn';
export type SortKey = DateSortKey | 'userRating' | 'communityRating' | 'ratingCount' | 'title' | 'hue';
export type DateDirections = Record<DateSortKey, 'asc' | 'desc'>;

const releaseMonths = 'january february march april may june july august september october november december'.split(' ');

function releaseSortDate(album: Album) {
    const date = album.releaseDate?.trim() ?? '';
    const yearStart = album.year == null ? null : `${String(album.year).padStart(4, '0')}-01-01`;
    const fullDate = dateOnly(date);
    if (fullDate) return fullDate;

    // Sort partial dates using the first day of the known month or year.
    const partial = /^(\d{4})(?:-(\d{1,2}))?$/.exec(date);
    if (partial) return dateOnly(`${partial[1]}-${partial[2] ?? '1'}-1`) ?? yearStart;

    const englishDate = /^(?:(\d{1,2})\s+)?([a-z]+)\s+(\d{4})$/i.exec(date);
    if (englishDate) {
        const [, day = '1', name, year] = englishDate;
        const month = name.toLowerCase();
        const index = releaseMonths.findIndex(value => value === month || value.slice(0, 3) === month);
        if (index >= 0) return dateOnly(`${year}-${index + 1}-${day}`) ?? yearStart;
    }

    return yearStart;
}

function firstListeningDate(album: Album) {
    let earliest: string | null = null;
    for (const { listenedOn } of album.listening ?? []) {
        if (listenedOn && (earliest === null || listenedOn < earliest)) earliest = listenedOn;
    }
    return earliest;
}

const archiveDateOptions = [['year', '發行日期'], ['listenedOn', '聆聽日期']] as const;
const gridSortOptions = [['userRating', '個人評分'], ['communityRating', '社群評分'],
    ['ratingCount', '評分人數'], ['title', '標題'], ['hue', '主題色相']] as const;

export default function AlbumGrid({ data, open, sorts, setSorts, archive, inlineSort = false, batchSize }: {
    data: Album[];
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
    archive?: { dateDirections: DateDirections; toggleDirection: (key: DateSortKey) => void };
    inlineSort?: boolean;
    batchSize?: number;
}) {
    const isArchive = Boolean(archive);
    const [sortOpen, setSortOpen] = useState(!isArchive && !batchSize && !inlineSort);
    const [limit, setLimit] = useState(batchSize ?? Infinity);
    const directions = archive?.dateDirections;
    const activeSorts = useMemo(() => isArchive ? sorts : sorts.filter(key => key !== 'listenedOn'), [isArchive, sorts]);
    const dateValues = useMemo(() => isArchive ? new Map(data.map(album => [album, {
        year: releaseSortDate(album), listenedOn: firstListeningDate(album),
    }])) : null, [data, isArchive]);
    const sorted = useMemo(() => {
        if (!activeSorts.length) return data;
        const sortValue = (album: Album, key: SortKey) => {
            if (key === 'listenedOn' || (key === 'year' && dateValues)) return dateValues?.get(album)?.[key] ?? null;
            return key === 'hue' ? hue(album) : album[key];
        };
        return [...data].sort((a, b) => {
            for (const key of activeSorts) {
                const av = sortValue(a, key), bv = sortValue(b, key);
                if (av === null || bv === null) {
                    if (av !== bv) return av === null ? 1 : -1;
                    continue;
                }
                const comparison = typeof av === 'string' ? av.localeCompare(String(bv)) : Number(bv) - av;
                if (comparison) return (key === 'year' || key === 'listenedOn') && directions?.[key] === 'desc'
                    ? -comparison : comparison;
            }
            return 0;
        });
    }, [data, activeSorts, directions, dateValues]);

    const sortButton = (key: SortKey, label: string) => {
        const index = activeSorts.indexOf(key);
        return <button type="button" key={key} className={index >= 0 ? 'active' : ''} aria-pressed={index >= 0}
            onClick={() => setSorts(index >= 0 ? sorts.filter(value => value !== key) : [...sorts, key])}>
            {index >= 0 ? `${index + 1} · ` : ''}{label}
        </button>;
    };

    return <>
        <div className={`${inlineSort ? 'genreAlbumSort' : 'sorter'} ${sortOpen ? 'open' : 'collapsed'}`}>
            <button type="button" className={inlineSort ? 'genreSortToggle' : 'sorterToggle'} aria-expanded={sortOpen}
                onClick={() => setSortOpen(value => !value)}>
                <b>排序優先級</b><span aria-hidden="true">{sortOpen ? '−' : '＋'}</span>
            </button>
            <div className={inlineSort ? 'genreSortOptions' : 'sorterOptions'}>
                {archive ? <div className="sortDateOptions">{archiveDateOptions.map(([key, label]) => {
                    const descending = archive.dateDirections[key] === 'desc';
                    const directionLabel = `${label}：${descending ? '從新到舊，切換為從舊到新' : '從舊到新，切換為從新到舊'}`;
                    return <div className="sortDateOption" key={key}>
                        {sortButton(key, label)}
                        <button type="button" className="sortDirection" aria-label={directionLabel} title={directionLabel}
                            onClick={() => archive.toggleDirection(key)}>{descending ? '↓' : '↑'}</button>
                    </div>;
                })}</div> : sortButton('year', '年份')}
                {gridSortOptions.map(([key, label]) => sortButton(key, label))}
                <button type="button" className="sortClear" onClick={() => setSorts(archive ? [] : sorts.filter(key => key === 'listenedOn'))}>清除排序 ×</button>
            </div>
        </div>
        <div className={`grid${archive ? ' archiveGrid' : ''}`}>{(batchSize ? sorted.slice(0, limit) : sorted).map(album => {
            const rating = archive ? album.userRating?.toFixed(1) : album.userRating;
            return <button onClick={() => open(album)} key={album.id}>
                <span className="albumCover"><CoverImage src={album.cover} alt={album.hasCover === false ? '暫無封面' : ''} loading="lazy"/></span>
                <div className="albumLine">
                    <b className="musicName" lang={headingLanguage(album.title)}>{album.title}</b>
                    <span className="personalScore" aria-label={rating == null ? '暫無個人評分' : `個人評分：${rating}`}>{rating ?? '—'}</span>
                </div>
                <span className="musicName" lang={headingLanguage(album.artist)}>{album.artist}</span>
                <span>{album.year}</span>
            </button>;
        })}</div>
        {batchSize && limit < sorted.length && <button className="semanticMore" type="button"
            onClick={() => setLimit(limit + batchSize)}>載入更多 · {limit} / {sorted.length}</button>}
    </>;
}
