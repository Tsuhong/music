'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import './collection-base.css';
import './collection-controls.css';
import './collection-views.css';
import './collection-theme.css';
import type { Album } from './album';
import type { GenreTaxonomy } from '../../../shared/utils/genre-taxonomy.mjs';
import AlbumDetail from './album-detail';
import AlbumGrid, { type DateDirections, type SortKey } from './album-grid';
import ArchiveFilterPanel from './archive-filter-panel';
import { describeArchiveFilters, emptyFilters, filterArchive } from './archive-filters';
import { CoverScatterPlot, ScatterOverview } from './collection-charts';
import ThemeLibrary from './theme-library';
import PopNavigation from './pop-navigation';
import { choosePopView, popViews, readPopView, subscribeToPopView, type InternalView } from './pop-views';
import TimeEvolution from './time-evolution';
import RecordPassage from './record-passage/gallery';
import GenreLibrary from './genres/genre-library';
import SemanticConstellation from './semantic/constellation';
import { usePublicData } from './use-public-data';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const withBasePath = (path: string) => path.startsWith('/') ? `${basePath}${path}` : path;

const defaultView = (): InternalView => 0;
export default function MusicCollection() {
    const tab = useSyncExternalStore(subscribeToPopView, readPopView, defaultView);
    const [all, setAll] = useState<Album[]>([]);
    const [ready, setReady] = useState(false);
    const [albumError, setAlbumError] = useState(false);
    const [focus, setFocus] = useState<Album | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [navigationOpen, setNavigationOpen] = useState(false);
    const [q, setQ] = useState('');
    const [filters, setFilters] = useState(emptyFilters);
    const [sorts, setSorts] = useState<SortKey[]>([]);
    const [dateDirections, setDateDirections] = useState<DateDirections>({ year: 'desc', listenedOn: 'desc' });
    const [genreSorts, setGenreSorts] = useState<SortKey[]>([]);
    const [semanticSorts, setSemanticSorts] = useState<SortKey[]>([]);
    const taxonomy = usePublicData<GenreTaxonomy>('genre-taxonomy.json');
    useEffect(() => {
        let cancelled = false;
        fetch(`${basePath}/data/albums.json`)
            .then(response => {
                if (!response.ok) throw new Error(`Album data request failed: ${response.status}`);
                return response.json() as Promise<Album[]>;
            })
            .then(albums => {
                if (cancelled) return;
                const records = albums.map(album => ({ ...album, cover: withBasePath(album.cover) }));
                const id = new URLSearchParams(window.location.search).get('album');
                setAll(records);
                if (id) setFocus(records.find(album => album.id === id) ?? null);
                requestAnimationFrame(() => setReady(true));
            })
            .catch(error => {
                console.error(error);
                if (!cancelled) { setAlbumError(true); setReady(true); }
            });
        return () => { cancelled = true; };
    }, []);
    useEffect(() => {
        const restoreAfterBack = () => setReady(true);
        window.addEventListener('pageshow', restoreAfterBack);
        return () => window.removeEventListener('pageshow', restoreAfterBack);
    }, []);
    const classified = taxonomy === 'unavailable' ? null : taxonomy;
    const filtered = useMemo(() => filterArchive(all, filters, classified), [all, filters, classified]);
    const data = useMemo(() => {
        const query = q.toLowerCase();
        return query ? filtered.filter(album => `${album.title} ${album.artist}`.toLowerCase().includes(query)) : filtered;
    }, [filtered, q]);
    const filterScope = {
        query: q,
        summary: describeArchiveFilters(filters, classified?.families ?? []),
        englishSummary: describeArchiveFilters(filters, classified?.families ?? [], true),
    };
    const emptyMessage = ready && !data.length ? all.length ? '沒有符合篩選條件的專輯。' : '還沒有公開的現代音樂專輯。' : undefined;
    return <main className="popArchive" data-music-section="modern"><div className={`pageSurface ${ready || tab === 0 ? 'ready' : 'loading'}`}><div className="topChrome"><header>
      <PopNavigation current={tab} onViewChange={choosePopView} onOverlayChange={setNavigationOpen}/>
      <div className="archiveTools">
      <div className="archiveSearch"><label><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" aria-label="搜尋專輯或藝人" value={q} onChange={e => setQ(e.target.value)} placeholder="搜尋專輯 / 藝人"/></label>{q && <button onClick={() => setQ('')}>清空搜尋</button>}</div>
      <ArchiveFilterPanel open={filtersOpen} setOpen={setFiltersOpen} filters={filters} applyFilters={setFilters} taxonomy={taxonomy}/>
      </div>
    </header></div>
    {tab === 0 ? <section className="overviewSection">
        <RecordPassage albums={data} blocked={Boolean(focus) || filtersOpen || navigationOpen} emptyMessage={emptyMessage} open={setFocus}/>
      </section> : tab === 2 ? <SemanticConstellation all={all} data={data} ready={ready} albumError={albumError}
        detailOpen={Boolean(focus)} filters={filterScope}
        renderAlbums={albums => <AlbumGrid data={albums} open={setFocus} sorts={semanticSorts} setSorts={setSemanticSorts} inlineSort batchSize={24}/>}/>
      : <section data-ambient-visible={[1, 5, 7].includes(tab) ? '' : undefined} className={[3, 4, 6].includes(tab) ? 'chartSection' : undefined}>
        {tab !== 1 && <Title title={popViews[tab].title} count={data.length} total={all.length}/>}
        {tab !== 1 && tab !== 5 && emptyMessage && <p role="status">{emptyMessage}</p>}
        {tab === 1 && <GenreLibrary title={popViews[tab].title} all={all} data={data} ready={ready}
            filters={filterScope} taxonomy={taxonomy}
            renderAlbums={albums => <AlbumGrid data={albums} open={setFocus} sorts={genreSorts} setSorts={setGenreSorts} inlineSort/>}/>}
        {tab === 3 && <TimeEvolution all={all} data={data} open={setFocus} taxonomy={taxonomy}/>}
        {tab === 4 && <CoverScatterPlot data={data.filter(album => album.hasCover !== false)} open={setFocus}/>}
        {tab === 5 && <ThemeLibrary data={data} ready={ready}
            emptyMessage={albumError ? '無法載入專輯資料。請重新整理。' : emptyMessage}
            scope={[q && `搜尋「${q}」`, filterScope.summary].filter(Boolean).join(' · ')}
            open={setFocus} sorts={sorts} setSorts={setSorts}/>}
        {tab === 6 && <ScatterOverview data={data} open={setFocus}/>}
        {tab === 7 && <AlbumGrid data={data} open={setFocus} sorts={sorts} setSorts={setSorts} archive={{
            dateDirections,
            toggleDirection: key => setDateDirections(current => ({
                ...current, [key]: current[key] === 'desc' ? 'asc' : 'desc',
            })),
        }}/>}
      </section>}</div>
    {focus && <AlbumDetail a={focus} showTracks close={() => {
        setFocus(null);
        const url = new URL(window.location.href);
        if (url.searchParams.has('album')) {
            url.searchParams.delete('album');
            history.replaceState(history.state, '', url);
        }
    }}/>}</main>;
}
function Title({ title, count, total }: { title: string; count: number; total: number }) {
    return <header className="title"><h1 data-heading="secondary">{title}</h1><p aria-live="polite">{count === total ? `${total} 張專輯` : `${count} / ${total} 張專輯`}</p></header>;
}
