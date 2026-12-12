'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import './collection-base.css';
import './collection-controls.css';
import './collection-views.css';
import './collection-theme.css';
import type { Album } from './album';
import AlbumDetail from './album-detail';
import AlbumGrid, { type DateDirections, type SortKey } from './album-grid';
import { CoverScatterPlot, ScatterOverview } from './collection-charts';
import ThemeBaskets from './theme-baskets';
import PopNavigation from './pop-navigation';
import { choosePopView, popViews, readPopView, subscribeToPopView, type InternalView } from './pop-views';
import TimeEvolution from './time-evolution';
import RecordPassage from './record-passage/gallery';
import GenreLibrary from './genres/genre-library';
import SemanticConstellation from './semantic/constellation';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const withBasePath = (path: string) => path.startsWith('/') ? `${basePath}${path}` : path;

type Mode = 'any' | 'all';
const defaultView = (): InternalView => 0;
const count = (xs: string[]) => Object.entries(xs.reduce((m, v) => (m[v] = (m[v] || 0) + 1, m), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]) as [
    string,
    number
][];
const match = (v: string[], s: string[], m: Mode) => !s.length || (m === 'all' ? s.every(x => v.includes(x)) : s.some(x => v.includes(x)));
export default function MusicCollection() {
    const tab = useSyncExternalStore(subscribeToPopView, readPopView, defaultView);
    const [all, setAll] = useState<Album[]>([]);
    const [ready, setReady] = useState(false);
    const [albumError, setAlbumError] = useState(false);
    const [focus, setFocus] = useState<Album | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [navigationOpen, setNavigationOpen] = useState(false);
    const [q, setQ] = useState(''), [gs, setGs] = useState<string[]>([]), [ts, setTs] = useState<string[]>([]), [gm, setGm] = useState<Mode>('any'), [tm, setTm] = useState<Mode>('any'), [sorts,setSorts]=useState<SortKey[]>([]);
    const [dateDirections, setDateDirections] = useState<DateDirections>({ year: 'desc', listenedOn: 'desc' });
    const [genreSorts, setGenreSorts] = useState<SortKey[]>([]);
    const [semanticSorts, setSemanticSorts] = useState<SortKey[]>([]);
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
    const genres = useMemo(() => count(all.flatMap(a => [...new Set(a.genres)])), [all]);
    const tags = useMemo(() => count(all.flatMap(a => [...new Set(a.descriptors)])), [all]);
    const data = useMemo(() => all.filter(a => match(a.genres, gs, gm) && match(a.descriptors, ts, tm) && (!q || `${a.title} ${a.artist}`.toLowerCase().includes(q.toLowerCase()))), [all, gs, ts, gm, tm, q]);
    const emptyMessage = ready && !data.length ? all.length ? '沒有符合篩選條件的專輯。' : '還沒有公開的現代音樂專輯。' : undefined;
    return <main className="popArchive" data-music-section="modern"><div className={`pageSurface ${ready || tab === 0 ? 'ready' : 'loading'}`}><div className="topChrome"><header>
      <PopNavigation current={tab} onViewChange={choosePopView} onOverlayChange={setNavigationOpen}/>
      <div className="archiveTools">
      <div className="archiveSearch"><label><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" aria-label="搜尋專輯或藝人" value={q} onChange={e => setQ(e.target.value)} placeholder="搜尋專輯 / 藝人"/></label>{q && <button onClick={() => setQ('')}>清空搜尋</button>}</div>
      <button className="filterButton" aria-expanded={filtersOpen} aria-controls="archive-filters" onClick={() => setFiltersOpen(!filtersOpen)}>篩選{gs.length + ts.length ? ' · ' + (gs.length + ts.length) : ''} {filtersOpen ? '−' : '＋'}</button>
      </div>
    </header>
    <aside id="archive-filters" inert={!filtersOpen} className={'filters ' + (filtersOpen ? 'open' : '')}><Group title="流派" list={genres} sel={gs} set={setGs} mode={gm} setMode={setGm}/><Group title="標籤" list={tags} sel={ts} set={setTs} mode={tm} setMode={setTm}/></aside></div>
    {tab === 0 ? <section className="overviewSection">
        <RecordPassage albums={data} blocked={Boolean(focus) || filtersOpen || navigationOpen} emptyMessage={emptyMessage} open={setFocus}/>
      </section> : tab === 2 ? <SemanticConstellation all={all} data={data} ready={ready} albumError={albumError}
        detailOpen={Boolean(focus)} filters={{ genres: gs, genreMode: gm, tags: ts, tagMode: tm, query: q }}
        renderAlbums={albums => <AlbumGrid data={albums} open={setFocus} sorts={semanticSorts} setSorts={setSemanticSorts} inlineSort batchSize={24}/>}/>
      : <section data-ambient-visible={[1, 5, 7].includes(tab) ? '' : undefined} className={[3, 4, 6].includes(tab) ? 'chartSection' : undefined}>
        {tab !== 1 && <Title title={popViews[tab].title} count={data.length} total={all.length}/>}
        {tab !== 1 && emptyMessage && <p role="status">{emptyMessage}</p>}
        {tab === 1 && <GenreLibrary title={popViews[tab].title} all={all} data={data} ready={ready}
            filters={{ genres: gs, genreMode: gm, tags: ts, tagMode: tm, query: q }}
            renderAlbums={albums => <AlbumGrid data={albums} open={setFocus} sorts={genreSorts} setSorts={setGenreSorts} inlineSort/>}/>}
        {tab === 3 && <TimeEvolution all={all} data={data} open={setFocus}/>}
        {tab === 4 && <CoverScatterPlot data={data.filter(album => album.hasCover !== false)} open={setFocus}/>}
        {tab === 5 && <ThemeBaskets data={data} open={setFocus} sorts={sorts} setSorts={setSorts}/>}
        {tab === 6 && <ScatterOverview data={data} open={setFocus}/>}
        {tab === 7 && <AlbumGrid data={data} open={setFocus} sorts={sorts} setSorts={setSorts} archive={{
            dateDirections,
            toggleDirection: key => setDateDirections(current => ({
                ...current, [key]: current[key] === 'desc' ? 'asc' : 'desc',
            })),
        }}/>}
      </section>}</div>
    {focus && <AlbumDetail a={focus} close={() => {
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
function Group({ title, list, sel, set, mode, setMode }: {
    title: string;
    list: [
        string,
        number
    ][];
    sel: string[];
    set: (x: string[]) => void;
    mode: Mode;
    setMode: (x: Mode) => void;
}) {
    const sorted = useMemo(() => [...list].sort(([a], [b]) => a.localeCompare(b, 'en')), [list]);
    return <fieldset><legend><b>{title}</b><span>{sel.length ? `已選 ${sel.length}` : '全部'}</span><i><button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>並集</button><button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>交集</button></i><button onClick={() => set([])}>清空{title}</button></legend><div>{sorted.map(([x, n]) => <button aria-pressed={sel.includes(x)} className={sel.includes(x) ? 'active' : ''} onClick={() => set(sel.includes(x) ? sel.filter(v => v !== x) : [...sel, x])} key={x}>{x}<sup>{n}</sup></button>)}</div></fieldset>;
}
