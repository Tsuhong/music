'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildGenreCollection, combineGenreAlbums, genreFrequencies, genreStats, parentGenreIds, unclassifiedId,
    type Entry, type FamilyEntry } from '../../../../shared/utils/genre-collection.mjs';
import { headingLanguage } from '../../../../shared/utils/heading-language.mjs';
import type { GenreTaxonomy } from '../../../../shared/utils/genre-taxonomy.mjs';
import type { Album } from '../album-lab-v2';
import GenreIndex, { selectionKey, type IndexSort, type Selection } from './genre-index';
import './genre-library.css';

type Mode = 'any' | 'all';
type View = { mode: 'browse'; selection: Selection | null } | { mode: 'combine'; conditions: Selection[]; match: Mode };
type Filters = { genres: string[]; genreMode: Mode; tags: string[]; tagMode: Mode; query: string };
const home: View = { mode: 'browse', selection: null };
const emptyTaxonomy: GenreTaxonomy = { families: [], genres: [] };
const drawerWidth = '(max-width: 820px)';
const formatCount = (value: number) => value.toLocaleString('zh-Hant');
const compareName = (a: Entry, b: Entry) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en');

function Stats({ values }: { values: [string, number | string][] }) {
    return <dl className="genreStats">{values.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{typeof value === 'number' ? formatCount(value) : value}</dd>
    </div>)}</dl>;
}

function Distribution({ title, entries, choose, parentId }: {
    title: string; entries: Entry[]; choose: (selection: Selection) => void; parentId?: string;
}) {
    if (!entries.length) return null;
    const familyRows = parentId === undefined;
    const max = entries.reduce((highest, entry) => Math.max(highest, entry.ids.size), 1);
    return <section className="genreGallerySection">
        {familyRows ? <h2 data-heading="section">{title}</h2> : <h3 data-heading="section">{title}</h3>}
        {familyRows && <p>同一張唱片可歸入多個家族。</p>}
        <ul className="genreDistribution">{entries.map(entry => <li key={entry.id}>
            <button type="button" onClick={() => choose({ kind: familyRows ? 'family' : 'genre', id: entry.id, parentId })}>
                <span>{entry.name}</span>
                <span className="genreBar" aria-hidden="true"><i style={{ width: `${entry.ids.size / max * 100}%` }}/></span>
                <span className="genreCount">{formatCount(entry.ids.size)} 張</span>
            </button>
        </li>)}</ul>
    </section>;
}

function Drawer({ close, children }: { close: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        const viewport = matchMedia(drawerWidth);
        const resize = () => { if (!viewport.matches) close(); };
        viewport.addEventListener('change', resize);
        return () => {
            viewport.removeEventListener('change', resize);
            node.close();
        };
    }, [close]);
    return <dialog className="genreDrawer" ref={dialog} aria-label="流派索引"
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => {
            if (event.target !== event.currentTarget) return;
            const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
            if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
        }}>{children}</dialog>;
}

export default function GenreLibrary({ title, all, data, ready, filters, renderAlbums }: {
    title: string; all: Album[]; data: Album[]; ready: boolean; filters: Filters; renderAlbums: (albums: Album[]) => ReactNode;
}) {
    const [taxonomy, setTaxonomy] = useState<GenreTaxonomy | null>(null);
    const [taxonomyError, setTaxonomyError] = useState(false);
    const [view, setView] = useState<View>(home);
    const [expanded, setExpanded] = useState(new Set<string>());
    const [query, search] = useState('');
    const [order, sort] = useState<IndexSort>('count');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const drawerTrigger = useRef<HTMLButtonElement>(null);
    const pageHeading = useRef<HTMLHeadingElement>(null);
    const galleryHeading = useRef<HTMLHeadingElement>(null);
    const closeDrawer = useCallback(() => {
        setDrawerOpen(false);
        requestAnimationFrame(() => drawerTrigger.current?.focus({ preventScroll: true }));
    }, []);

    useEffect(() => {
        const request = new AbortController();
        fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/data/genre-taxonomy.json`, { signal: request.signal })
            .then(response => {
                if (!response.ok) throw new Error(`Genre taxonomy request failed: ${response.status}`);
                return response.json() as Promise<GenreTaxonomy>;
            })
            .then(setTaxonomy)
            .catch(() => { if (!request.signal.aborted) setTaxonomyError(true); });
        return () => request.abort();
    }, []);

    const collection = useMemo(() => buildGenreCollection(all, taxonomy ?? emptyTaxonomy, data), [all, data, taxonomy]);
    const { effective, families, genres, albumGenres } = collection;
    const active = view.mode === 'browse' ? view.selection : null;
    const family = active?.kind === 'family' ? families.get(active.id) : undefined;
    const genre = active?.kind === 'genre' ? genres.get(active.id) : undefined;
    const current = family ?? genre;
    const parents = genre ? parentGenreIds(genre).flatMap(id => {
        const parent = families.get(id);
        return parent ? [parent] : [];
    }).sort((a, b) => Number(b.id === active?.parentId) - Number(a.id === active?.parentId)) : [];
    const conditions = view.mode === 'combine' ? view.conditions : [];
    const chosen = new Set((active ? [active] : conditions).map(selectionKey));
    const getEntry = ({ kind, id }: Selection) => (kind === 'family' ? families : genres).get(id);
    const resultIds = view.mode === 'combine' ? new Set(combineGenreAlbums(effective.keys(),
        conditions.map(condition => getEntry(condition)?.ids ?? new Set<string>()), view.match)) : current?.ids;
    const albums = resultIds ? [...effective.values()].filter(album => resultIds.has(album.id)) : [];
    const hasFilters = Boolean(filters.query || filters.genres.length || filters.tags.length);
    const collectionFamilies = useMemo(() => [...families.values()].sort((a, b) =>
        b.ids.size - a.ids.size || a.order - b.order || compareName(a, b)), [families]);
    const index = useMemo(() => {
        const sortEntries = <T extends Entry,>(entries: T[]) => {
            const scores = order === 'rating' ? new Map(entries.map(entry => [entry.id, genreStats(
                [...entry.ids].map(id => effective.get(id)!)).average ?? -1])) : null;
            return [...entries].sort((a, b) => {
                const primary = scores ? scores.get(b.id)! - scores.get(a.id)! : order === 'count' ? b.ids.size - a.ids.size : 0;
                return primary || compareName(a, b);
            });
        };
        const sorted = sortEntries(collectionFamilies.filter(entry => entry.id !== unclassifiedId));
        const pending = families.get(unclassifiedId);
        if (pending) sorted.push(pending);
        return { sorted, children: new Map(sorted.map(entry => [entry.id, sortEntries(entry.children)])) };
    }, [collectionFamilies, effective, families, order]);

    const browse = (selection: Selection | null, fromGallery = false) => {
        setView({ mode: 'browse', selection });
        const entry = selection?.kind === 'genre' ? genres.get(selection.id) : undefined;
        if (entry) setExpanded(previous => new Set([...previous, ...parentGenreIds(entry)]));
        if (drawerOpen) closeDrawer();
        requestAnimationFrame(() => {
            const bounds = pageHeading.current?.getBoundingClientRect();
            const navigation = document.querySelector('.popArchive .topChrome')?.getBoundingClientRect();
            if (bounds && (bounds.top < (navigation?.bottom ?? 0) || bounds.bottom > window.innerHeight)) {
                pageHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
            }
            if (fromGallery) galleryHeading.current?.focus({ preventScroll: true });
        });
    };
    const toggleCondition = (selection: Selection) => setView(previous => {
        if (previous.mode !== 'combine') return previous;
        const key = selectionKey(selection);
        const next = previous.conditions.some(value => selectionKey(value) === key)
            ? previous.conditions.filter(value => selectionKey(value) !== key) : [...previous.conditions, selection];
        return { ...previous, conditions: next };
    });
    const changeMode = (mode: View['mode']) => setView(previous => previous.mode === mode ? previous
        : mode === 'browse' ? home : { mode, conditions: [], match: 'any' });
    const indexProps = {
        families: index.sorted, childrenFor: (entry: FamilyEntry) => index.children.get(entry.id) ?? [], query, search, order, sort,
        expanded, toggleFamily: (id: string) => setExpanded(previous => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        }),
        chosen, mode: view.mode, changeMode, home: () => browse(null),
        choose: (value: Selection) => view.mode === 'browse' ? browse(value) : toggleCondition(value),
    };

    const stats = current ? genreStats(albums) : null;
    const related = genre ? genreFrequencies(albums.map(album => albumGenres.get(album.id) ?? []))
        .filter(([id]) => id !== genre.id) : [];
    const descriptors = genre ? genreFrequencies(albums.map(album => album.descriptors)) : [];
    const heading = view.mode === 'combine' ? '組合結果' : current?.name;
    const path = current ? [...(parents.length ? [parents[0].name] : []), current.name].join(' / ')
        : view.mode === 'combine' ? `組合 · ${conditions.length} 項` : '全部流派';

    return <div className="genreLibrary">
        <header className="title"><h1 ref={pageHeading} data-heading="secondary">{title}</h1></header>
        {!ready || (!taxonomy && !taxonomyError) ? <p role="status">正在載入流派資料…</p> : <>
            {taxonomyError && <p role="status">目前無法載入家族分類，仍可瀏覽唱片的原始流派。</p>}
            <div className="genreMobileBar">
                <button ref={drawerTrigger} type="button" aria-haspopup="dialog" aria-expanded={drawerOpen}
                    onClick={() => setDrawerOpen(true)}>流派索引</button>
                <span>{path}</span>
            </div>
            {drawerOpen && <Drawer close={closeDrawer}><GenreIndex {...indexProps} drawerActions={
                <button type="button" onClick={closeDrawer}>{view.mode === 'combine' ? '查看結果' : '關閉'}</button>
            }/></Drawer>}
            <div className="genreLayout">
                <aside className="genreSidebar"><GenreIndex {...indexProps}/></aside>
                <div className="genreGallery">
                    {heading && <h2 ref={galleryHeading} tabIndex={-1} data-heading="secondary" lang={headingLanguage(heading)}>{heading}</h2>}
                    {hasFilters && <div className="genreScope" role="status">
                        <strong>目前符合全域條件 {formatCount(effective.size)} 張 · 館藏總數 {formatCount(collection.total)} 張</strong>
                        {filters.genres.length > 0 && <span>流派（{filters.genreMode === 'all' ? '交集' : '並集'}）{filters.genres.join('、')}</span>}
                        {filters.tags.length > 0 && <span>標籤（{filters.tagMode === 'all' ? '交集' : '並集'}）{filters.tags.join('、')}</span>}
                        {filters.query && <span>專輯／藝人搜尋「{filters.query}」</span>}
                    </div>}
                    {view.mode === 'browse' && !current && <>
                        <Stats values={[[hasFilters ? '符合條件唱片' : '館藏唱片', effective.size],
                            ['具體流派', [...genres.values()].filter(entry => entry.ids.size).length],
                            ['流派家族', collectionFamilies.filter(entry => entry.id !== unclassifiedId && entry.ids.size).length]]}/>
                        {effective.size === 0 ? <p role="status">{hasFilters ? '沒有符合全域篩選條件的唱片。' : '還沒有公開的現代音樂唱片。'}</p>
                            : !collectionFamilies.some(entry => entry.ids.size) ? <p role="status">目前範圍內的唱片尚無流派標籤。</p> : null}
                        <Distribution title="家族館藏分佈" entries={collectionFamilies.filter(entry => entry.ids.size)}
                            choose={selection => browse(selection, true)}/>
                    </>}
                    {current && stats && <>
                        {current.zh && <p className="genreTranslation">{current.zh}</p>}
                        {parents.length > 0 && <nav className="genrePaths" aria-label="所屬家族">
                            {parents.map(parent => <button type="button" key={parent.id}
                                onClick={() => browse({ kind: 'family', id: parent.id }, true)}>{parent.name}</button>)}
                        </nav>}
                        {current.description?.trim() && <p className="genreDescription">{current.description}</p>}
                        <Stats values={[
                            [hasFilters ? '符合條件唱片' : '館藏唱片', stats.albums],
                            ...(family ? [['旗下流派', family.children.filter(child => child.ids.size).length] as [string, number]] : []),
                            ['藝人', stats.artists], ['個人平均評分', stats.average?.toFixed(1) ?? '—'],
                            ['發行年份', stats.years ? stats.years.first === stats.years.last ? String(stats.years.first)
                                : `${stats.years.first}–${stats.years.last}` : '—'],
                        ]}/>
                        {family && <Distribution title="旗下流派" parentId={family.id}
                            entries={[...family.children].sort((a, b) => b.ids.size - a.ids.size || compareName(a, b))}
                            choose={selection => browse(selection, true)}/>}
                    </>}
                    {view.mode === 'combine' && <div className="genreCombination">
                        <div className="genreControls" role="group" aria-label="組合條件">
                            {(['any', 'all'] as const).map(match => <button type="button" key={match} aria-pressed={view.match === match}
                                onClick={() => setView({ ...view, match })}>{match === 'any' ? '並集' : '交集'}</button>)}
                            <button type="button" disabled={!conditions.length} onClick={() => setView({ ...view, conditions: [] })}>清空</button>
                        </div>
                        {conditions.length ? <ul className="genrePills" aria-label="已選條件">{conditions.map(condition => {
                            const name = getEntry(condition)?.name ?? condition.id;
                            return <li key={selectionKey(condition)}><button type="button" onClick={() => toggleCondition(condition)}
                                aria-label={`移除條件 ${name}`}>{name} <span aria-hidden="true">×</span></button></li>;
                        })}</ul> : <p>尚未選擇流派條件，顯示目前範圍內的全部唱片。</p>}
                    </div>}
                    {(current || view.mode === 'combine') && <section className="genreGallerySection genreAlbumStage" aria-label="唱片陳列"
                        key={active ? selectionKey(active) : 'combine'}>
                        <h3 data-heading="section" aria-live="polite">唱片陳列 · {formatCount(albums.length)} 張</h3>
                        {albums.length ? renderAlbums(albums) : <p role="status">目前沒有符合條件的唱片。</p>}
                    </section>}
                    {related.length > 0 && <section className="genreGallerySection">
                        <h3 data-heading="section">相關流派</h3>
                        <ul className="genrePills">{related.map(([id, count]) => <li key={id}>
                            <button type="button" onClick={() => browse({ kind: 'genre', id }, true)}>{genres.get(id)?.name} · {count} 張</button>
                        </li>)}</ul>
                    </section>}
                    {descriptors.length > 0 && <section className="genreGallerySection">
                        <h3 data-heading="section">高頻語義標籤</h3>
                        <ul className="genrePills">{descriptors.map(([name, count]) => <li key={name}>{name} · {count} 張</li>)}</ul>
                    </section>}
                </div>
            </div>
        </>}
    </div>;
}
