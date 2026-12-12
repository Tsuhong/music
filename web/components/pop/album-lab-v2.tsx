'use client';

import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import { dateOnly } from '../../../shared/schemas/music.mjs';
import { MusicBacklinks, useEditorialBacklinks } from '@/components/editorial/backlinks';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import CoverImage from '@/components/common/cover-image';
import './album-lab.css';
import './refinements.css';
import './lab-v2.css';
import './archive.css';
import PopNavigation from './pop-navigation';
import { choosePopView, popViews, readPopView, subscribeToPopView, type InternalView } from './pop-views';
import TimeEvolution from './time-evolution';
import RecordPassage from './record-passage/gallery';
import GenreLibrary from './genres/genre-library';
import SemanticConstellation from './semantic/constellation';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const withBasePath = (path: string) => path.startsWith('/') ? `${basePath}${path}` : path;
type Mode = 'any' | 'all';
type Metric = 'brightness' | 'contrast' | 'saturation' | 'detail' | 'entropy' | 'warmth' | 'colorfulness' | 'symmetry' | 'darkRatio' | 'lightRatio' | 'hue';
type DateSortKey = 'year' | 'listenedOn';
type SortKey = DateSortKey | 'userRating' | 'communityRating' | 'ratingCount' | 'title' | 'hue';
type DateDirections = Record<DateSortKey, 'asc' | 'desc'>;
export function BottomDock({ children, className = '', label }: { children: ReactNode; className?: string; label?: string }) {
    return <div className={`bottomDock ${className}`.trim()} role="group" aria-label={label}>{children}</div>;
}
export type Album = {
    id: string;
    title: string;
    artist: string | null;
    year: number | null;
    releaseDate?: string | null;
    listening?: { id: string; listenedOn: string | null; rating: number | null; manualRating: boolean; comment: string | null }[];
    links?: { rym: string | null; douban: string | null };
    userRating: number | null;
    communityRating: number | null;
    communitySource?: 'rym' | 'douban' | 'manual' | null;
    ratingCount: number | null;
    releaseType: string | null;
    language: string | null;
    durationSeconds: number | null;
    ranks: {
        position: number;
        scope: string;
        year: number | null;
    }[];
    genres: string[];
    descriptors: string[];
    cover: string;
    hasCover?: boolean;
    trackCount: number | null;
    avgTrackSeconds: number | null;
    visual: Record<Exclude<Metric, 'hue'>, number> & {
        dominant: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        };
        accent?: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        };
        palette: {
            hex: string;
            weight: number;
            h: number;
            s: number;
            l: number;
        }[];
        chromaticHue?: number;
        hueDiversity?: number;
    };
    url: string | null;
};
const defaultView = (): InternalView => 0;
const names: Record<Metric, string> = { brightness: '亮度', contrast: '明暗對比', saturation: '飽和度', detail: '細節密度', entropy: '視覺熵', warmth: '色温', colorfulness: '色彩豐富度', symmetry: '水平對稱', darkRatio: '暗部佔比', lightRatio: '亮部佔比', hue: '主題色相' };
const metrics = Object.keys(names) as Metric[];
const accent = (a: Album) => a.visual.accent ?? a.visual.palette.find(c => c.s >= 22 && c.l >= 12 && c.l <= 88) ?? a.visual.dominant;
const paletteDisplayWeight = (weight: number) => Math.log1p(24 * Math.max(0, weight));
const hue = (a: Album) => accent(a).h;
const value = (a: Album, m: Metric) => m === 'hue' ? hue(a) / 3.6 : a.visual[m];
const count = (xs: string[]) => Object.entries(xs.reduce((m, v) => (m[v] = (m[v] || 0) + 1, m), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]) as [
    string,
    number
][];
const match = (v: string[], s: string[], m: Mode) => !s.length || (m === 'all' ? s.every(x => v.includes(x)) : s.some(x => v.includes(x)));
export default function AlbumLab() {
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
        renderAlbums={albums => <Grid data={albums} open={setFocus} sorts={semanticSorts} setSorts={setSemanticSorts} inlineSort batchSize={24}/>}/>
      : <section data-ambient-visible={[1, 5, 7].includes(tab) ? '' : undefined} className={[3, 4, 6].includes(tab) ? 'chartSection' : undefined}>
        {tab !== 1 && <Title title={popViews[tab].title} count={data.length} total={all.length}/>}
        {tab !== 1 && emptyMessage && <p role="status">{emptyMessage}</p>}
        {tab === 1 && <GenreLibrary title={popViews[tab].title} all={all} data={data} ready={ready}
            filters={{ genres: gs, genreMode: gm, tags: ts, tagMode: tm, query: q }}
            renderAlbums={albums => <Grid data={albums} open={setFocus} sorts={genreSorts} setSorts={setGenreSorts} inlineSort/>}/>}
        {tab === 3 && <TimeEvolution all={all} data={data} open={setFocus}/>}
        {tab === 4 && <Visual data={data.filter(album => album.hasCover !== false)} open={setFocus}/>}
        {tab === 5 && <BasketView data={data} open={setFocus} sorts={sorts} setSorts={setSorts}/>}
        {tab === 6 && <ScatterOverview data={data} open={setFocus}/>}
        {tab === 7 && <Grid data={data} open={setFocus} sorts={sorts} setSorts={setSorts} archive={{
            dateDirections,
            toggleDirection: key => setDateDirections(current => ({
                ...current, [key]: current[key] === 'desc' ? 'asc' : 'desc',
            })),
        }}/>}
      </section>}</div>
    {focus && <Detail a={focus} close={() => {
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
function Ticks({ axis, values, format = (n: number) => String(n) }: {
    axis: 'x' | 'y';
    values: number[];
    format?: (n: number) => string;
}) { return <div className={'ticks ticks-' + axis}>{values.map((v, i) => <span key={i} style={axis === 'x' ? { left: `${i / (values.length - 1) * 100}%` } : { bottom: `${i / (values.length - 1) * 100}%` }}>{format(v)}</span>)}</div>; }
function ScatterOverview({ data, open }: { data: Album[]; open: (a: Album) => void; }) {
    const [view, setView] = useState<'duration' | 'ratings'>('duration');
    const extent=(xs:number[])=>xs.length?[Math.min(...xs),Math.max(...xs)]:[0,1], norm=(n:number,[lo,hi]:number[])=>hi===lo?50:3+(n-lo)/(hi-lo)*94, tickValues=([lo,hi]:number[])=>Array.from({length:6},(_,i)=>lo+(hi-lo)*i/5);
    const duration=data.filter(a=>a.avgTrackSeconds&&(a.trackCount ?? 0)>0), ratings=data.filter(a=>a.userRating != null && a.communityRating != null);
    const dx=extent(duration.map(a=>Math.log10(a.avgTrackSeconds!))),dy=extent(duration.map(a=>Math.log10((a.trackCount ?? 0)+1))),rx=extent(ratings.map(a=>a.communityRating!)),ry=extent(ratings.map(a=>a.userRating!));
    return <><div className="viewSwitch"><button className={view === 'duration' ? 'active' : ''} onClick={() => setView('duration')}>時長地形</button><button className={view === 'ratings' ? 'active' : ''} onClick={() => setView('ratings')}>評分關係</button></div><div className="plot chartPlot animatedPlot"><span className="axisY">{view==='duration'?'曲目數量 →':'個人評分 →'}</span><span className="axisX">{view==='duration'?'平均單曲時長 →':'社群評分 →'}</span>{view==='duration'?<><Ticks axis="x" values={tickValues(dx)} format={n=>{const seconds=Math.pow(10,n);return seconds<60?`${Math.round(seconds)}秒`:`${Math.round(seconds/60)}分`}}/><Ticks axis="y" values={tickValues(dy)} format={n=>String(Math.max(0,Math.round(Math.pow(10,n)-1)))}/></>:<><Ticks axis="x" values={tickValues(rx)} format={n=>n.toFixed(1)}/><Ticks axis="y" values={tickValues(ry)} format={n=>n.toFixed(1)}/></>}{data.map(a=>{const valid=view==='duration'?Boolean(a.avgTrackSeconds&&(a.trackCount ?? 0)>0):Boolean(a.userRating != null && a.communityRating != null),left=view==='duration'&&a.avgTrackSeconds?norm(Math.log10(a.avgTrackSeconds),dx):a.communityRating != null?norm(a.communityRating,rx):50,bottom=view==='duration'&&a.trackCount?norm(Math.log10((a.trackCount ?? 0)+1),dy):a.userRating != null?norm(a.userRating,ry):50;return <button tabIndex={valid ? 0 : -1} className={valid?'':'plotHidden'} title={a.title} onClick={()=>open(a)} key={a.id} style={{left:`${left}%`,bottom:`${bottom}%`}}><CoverImage src={a.cover} alt=""/></button>})}</div><p className="chartNote">兩種視圖均先歸一到 3–97% 的統一畫布座標；切換時同一專輯保持同一 DOM 節點並平滑遷移。</p></>;
}
function Duration({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) { const d = data.filter(a => a.avgTrackSeconds && (a.trackCount ?? 0) > 0), xs = d.map(a => a.avgTrackSeconds || 0), xmin = Math.min(...xs), xmax = Math.max(...xs), lxmin = Math.log10(xmin), lxmax = Math.log10(xmax), tracks = d.map(a => a.trackCount ?? 0), ymin = Math.min(...tracks), ymax = Math.max(...tracks), lymin = Math.log10(ymin + 1), lymax = Math.log10(ymax + 1), xpos = (n: number) => (Math.log10(n) - lxmin) / Math.max(.001, lxmax - lxmin) * 94 + 3, ypos = (n: number) => (Math.log10(n + 1) - lymin) / Math.max(.001, lymax - lymin) * 94 + 3, xt = [30, 60, 120, 180, 300, 600, 1200, 1800, 3600].filter(n => n >= xmin && n <= xmax), yt = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter(n => n >= ymin && n <= ymax); return <div className="plot chartPlot"><span className="axisY">曲目數量 →<small>對數位置，刻度仍為實際曲目數</small></span><span className="axisX">平均單曲時長 →<small>對數位置，刻度為實際時長</small></span><div className="logTicks logTicksX">{xt.map(n => <span key={n} style={{ left: `${(Math.log10(n) - lxmin) / Math.max(.001, lxmax - lxmin) * 100}%` }}>{n < 60 ? `${n}秒` : `${Math.round(n / 60)}分`}</span>)}</div><div className="logTicks">{yt.map(n => <span key={n} style={{ bottom: `${(Math.log10(n + 1) - lymin) / Math.max(.001, lymax - lymin) * 100}%` }}>{n}</span>)}</div>{d.map(a => <button title={`${a.title} · ${a.trackCount} 首`} onClick={() => open(a)} key={a.id} style={{ left: `${xpos(a.avgTrackSeconds || 0)}%`, bottom: `${ypos(a.trackCount ?? 0)}%` }}><CoverImage src={a.cover} alt=""/></button>)}</div>; }
function Ratings({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) { const d = data.filter(a => a.userRating && a.communityRating), xs = d.map(a => a.communityRating!), ys = d.map(a => a.userRating!), xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys), ticks = (a: number, b: number) => Array.from({ length: 6 }, (_, i) => a + (b - a) * i / 5); return <div className="plot chartPlot"><span className="axisY">個人評分 →</span><span className="axisX">社群評分 →</span><Ticks axis="x" values={ticks(xmin, xmax)} format={n => n.toFixed(1)}/><Ticks axis="y" values={ticks(ymin, ymax)} format={n => n.toFixed(1)}/>{d.map(a => <button title={`${a.title} · 個人 ${a.userRating} / RYM ${a.communityRating}`} onClick={() => open(a)} key={a.id} style={{ left: `${(a.communityRating! - xmin) / (xmax - xmin) * 94 + 3}%`, bottom: `${(a.userRating! - ymin) / (ymax - ymin) * 94 + 3}%` }}><CoverImage src={a.cover} alt=""/></button>)}</div>; }
function Visual({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) {
    const [x, setX] = useState<Metric>('hue'), [y, setY] = useState<Metric>('detail'), [axesOpen, setAxesOpen] = useState(false);
    const spreadMetrics = new Set<Metric>(['entropy', 'detail', 'symmetry']);
    const visualValue = (a: Album, m: Metric) => m === 'hue' ? hue(a) : value(a, m);
    const ordered = useMemo(() => new Map(metrics.map(m => {
        const albums = [...data].sort((a, b) => visualValue(a, m) - visualValue(b, m));
        const ranks = new Map<string, number>();
        for (let start = 0; start < albums.length;) {
            let end = start + 1;
            while (end < albums.length && visualValue(albums[end], m) === visualValue(albums[start], m)) end++;
            const rank = (start + end - 1) / 2;
            for (let i = start; i < end; i++) ranks.set(albums[i].id, rank);
            start = end;
        }
        return [m, { albums, ranks }] as const;
    })), [data]);
    const extent = (m: Metric) => {
        if (m === 'hue') return [0, 360];
        if (!data.length) return [0, 100];
        return [Math.min(...data.map(a => value(a, m))), Math.max(...data.map(a => value(a, m)))];
    };
    const ticks = (m: Metric) => {
        if (spreadMetrics.has(m)) {
            const albums = ordered.get(m)?.albums || [];
            if (!albums.length) return m === 'hue' ? [0, 72, 144, 216, 288, 360] : [0, 20, 40, 60, 80, 100];
            return Array.from({length: 6}, (_, i) => visualValue(albums[Math.min(albums.length - 1, Math.round(i * (albums.length - 1) / 5))], m));
        }
        const [lo, hi] = extent(m);
        return Array.from({length: 6}, (_, i) => lo + (hi - lo) * i / 5);
    };
    const pos = (a: Album, m: Metric) => {
        if (spreadMetrics.has(m)) {
            const rank = ordered.get(m)?.ranks.get(a.id) ?? 0;
            return rank / Math.max(1, data.length - 1) * 94 + 3;
        }
        const [lo, hi] = extent(m), v = visualValue(a, m);
        return hi === lo ? 50 : (v - lo) / (hi - lo) * 94 + 3;
    };
    const format = (m: Metric, n: number) => m === 'hue' ? `${Math.round(n)}°` : n.toFixed(1);
    return <><div className={`axes ${axesOpen ? 'open' : 'collapsed'}`}><button className="axesToggle" aria-expanded={axesOpen} onClick={() => setAxesOpen(v => !v)}><b>座標選項</b><span>{axesOpen ? '−' : '+'}</span></button><div><b>Y 縱軸</b>{metrics.map(m => <button className={y === m ? 'active' : ''} onClick={() => setY(m)} key={m}>{names[m]}</button>)}</div><button className="axesSwap" onClick={() => { const t = x; setX(y); setY(t); }}>⇄</button><div><b>X 橫軸</b>{metrics.map(m => <button className={x === m ? 'active' : ''} onClick={() => setX(m)} key={m}>{names[m]}</button>)}</div></div><div className="plot covers chartPlot"><span className="axisY">{names[y]} →</span><span className="axisX">{names[x]} →</span><Ticks axis="x" values={ticks(x)} format={n => format(x, n)}/><Ticks axis="y" values={ticks(y)} format={n => format(y, n)}/>{data.map(a => <button title={`${a.title} · ${names[x]} ${format(x, visualValue(a, x))} / ${names[y]} ${format(y, visualValue(a, y))}`} onClick={() => open(a)} key={a.id} style={{left: `${pos(a, x)}%`, bottom: `${pos(a, y)}%`}}><CoverImage src={a.cover} alt=""/></button>)}</div></>;
}
type ClusterKey = Metric | 'year' | 'userRating' | 'communityRating' | 'ratingCount' | 'duration' | 'trackCount' | 'avgTrack' | 'rank' | 'genres' | 'descriptors' | 'artist' | 'language' | 'releaseType';
const clusterOptions: [ClusterKey,string,string][] = [
    ['year','發行年份','檔案'],['userRating','個人評分','評分'],['communityRating','社群評分','評分'],['ratingCount','評分人數（對數）','評分'],['duration','總時長','結構'],['trackCount','曲目數','結構'],['avgTrack','平均曲長','結構'],['rank','最佳榜單排名（對數）','衍生'],
    ...metrics.map(m => [m,names[m],'封面視覺'] as [ClusterKey,string,string]),
    ['genres','流派集合','語義'],['descriptors','描述標籤集合','語義'],['artist','藝人','檔案'],['language','語言','檔案'],['releaseType','發行類型','檔案']
];
const defaultCluster: ClusterKey[] = ['year','userRating','communityRating','ratingCount','duration','trackCount','brightness','contrast','saturation','detail','warmth','colorfulness','hue','genres','descriptors'];
function hash01(s:string, salt:number){let h=2166136261^salt;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return((h>>>0)%10007)/10007;}
function rawCluster(a:Album,k:ClusterKey){if((metrics as string[]).includes(k))return value(a,k as Metric);if(k==='year')return a.year||0;if(k==='userRating')return a.userRating||0;if(k==='communityRating')return a.communityRating||0;if(k==='ratingCount')return Math.log1p(a.ratingCount ?? 0);if(k==='duration')return a.durationSeconds||0;if(k==='trackCount')return a.trackCount ?? 0;if(k==='avgTrack')return a.avgTrackSeconds||0;if(k==='rank')return Math.log1p(Math.min(...(a.ranks ?? []).map(r=>r.position),99999));const xs=k==='genres'?a.genres:k==='descriptors'?a.descriptors:[String((a as unknown as Record<string,unknown>)[k]||'未知')];return [0,1,2].map(s=>xs.length?xs.reduce((n,x)=>n+hash01(x,s),0)/xs.length:0);}
function Explore({data,open}:{data:Album[];open:(a:Album)=>void}){
    const [panel,setPanel]=useState<'walk'|'metrics'>('walk'),[mode,setMode]=useState<'2d'|'3d'>('2d'),[selected,setSelected]=useState<ClusterKey[]>(defaultCluster),[focus,setFocus]=useState<Album|null>(null),[rotation,setRotation]=useState(24);
    const sample=useMemo(()=>[...data].sort((a,b)=>(b.ratingCount ?? -1)-(a.ratingCount ?? -1)).filter((_,i)=>i<180||i%Math.max(1,Math.floor(data.length/90))===0).slice(0,240),[data]);
    const graph=useMemo(()=>{if(!sample.length)return{nodes:[] as {a:Album;x:number;y:number;z:number}[],edges:[] as [number,number][]};const stats=new Map<ClusterKey,[number,number]>();selected.forEach(k=>{const vs=sample.flatMap(a=>{const v=rawCluster(a,k);return Array.isArray(v)?[]:[v]});stats.set(k,[Math.min(...vs),Math.max(...vs)]);});const vectors=sample.map(a=>selected.flatMap(k=>{const v=rawCluster(a,k);if(Array.isArray(v))return v;const [lo,hi]=stats.get(k)!;return[(v-lo)/Math.max(.001,hi-lo)];}));const dist=(i:number,j:number)=>Math.sqrt(vectors[i].reduce((n,v,k)=>n+(v-vectors[j][k])**2,0)/Math.max(1,vectors[i].length));const edges:[number,number][]=[];vectors.forEach((_,i)=>{vectors.map((_,j)=>[j,i===j?Infinity:dist(i,j)] as [number,number]).sort((a,b)=>a[1]-b[1]).slice(0,3).forEach(([j])=>{if(i<j)edges.push([i,j]);});});const nodes=sample.map((a,i)=>{const v=vectors[i];return{a,x:v.reduce((n,x,k)=>n+(x-.5)*Math.sin(k*2.17+1),0)*70+(hash01(a.id,7)-.5)*20,y:v.reduce((n,x,k)=>n+(x-.5)*Math.cos(k*1.73+2),0)*70+(hash01(a.id,8)-.5)*20,z:v.reduce((n,x,k)=>n+(x-.5)*Math.sin(k*.91+4),0)*45};});for(let t=0;t<90;t++){const fx=nodes.map(()=>0),fy=nodes.map(()=>0);for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const dx=nodes[j].x-nodes[i].x,dy=nodes[j].y-nodes[i].y,d2=Math.max(80,dx*dx+dy*dy),f=32/d2;fx[i]-=dx*f;fy[i]-=dy*f;fx[j]+=dx*f;fy[j]+=dy*f;}edges.forEach(([i,j])=>{const dx=nodes[j].x-nodes[i].x,dy=nodes[j].y-nodes[i].y,d=Math.max(1,Math.hypot(dx,dy)),f=(d-34)*.004;fx[i]+=dx/d*f;fy[i]+=dy/d*f;fx[j]-=dx/d*f;fy[j]-=dy/d*f;});nodes.forEach((n,i)=>{n.x=(n.x+fx[i])*.995;n.y=(n.y+fy[i])*.995;});}return{nodes,edges};},[sample,selected]);
    const projected=useMemo(()=>{const rad=rotation*Math.PI/180,pts=graph.nodes.map(n=>{const rx=n.x*Math.cos(rad)-n.z*Math.sin(rad),z=n.x*Math.sin(rad)+n.z*Math.cos(rad);return{...n,px:rx,py:n.y,z:mode==='3d'?z:0};}),xs=pts.map(n=>n.px),ys=pts.map(n=>n.py),loX=Math.min(...xs),hiX=Math.max(...xs),loY=Math.min(...ys),hiY=Math.max(...ys);return pts.map(n=>({...n,left:5+(n.px-loX)/Math.max(1,hiX-loX)*90,top:5+(n.py-loY)/Math.max(1,hiY-loY)*90}));},[graph,mode,rotation]);
    const toggle=(k:ClusterKey)=>setSelected(s=>s.includes(k)?(s.length>1?s.filter(x=>x!==k):s):[...s,k]);return <div className="explore"><div className="exploreTabs"><button className={panel==='walk'?'active':''} onClick={()=>setPanel('walk')}>關係漫遊</button><button className={panel==='metrics'?'active':''} onClick={()=>setPanel('metrics')}>聚類指標 · {selected.length}</button></div>{panel==='metrics'?<div className="clusterConfig"><header><div><b>決定“相似”的屬性</b><span>數值先標準化，類別集合按穩定哈希向量比較；改動後力圖立即重算。</span></div><button onClick={()=>setSelected(defaultCluster)}>恢復推薦組合</button></header>{[...new Set(clusterOptions.map(x=>x[2]))].map(group=><section key={group}><h3>{group}</h3><div>{clusterOptions.filter(x=>x[2]===group).map(([k,n])=><button className={selected.includes(k)?'active':''} onClick={()=>toggle(k)} key={k}><i/>{n}</button>)}</div></section>)}</div>:<><div className="exploreBar"><div><button className={mode==='2d'?'active':''} onClick={()=>setMode('2d')}>二維</button><button className={mode==='3d'?'active':''} onClick={()=>setMode('3d')}>三維</button></div>{mode==='3d'&&<label>旋轉視角 <input type="range" min="-70" max="70" value={rotation} onChange={e=>setRotation(+e.target.value)}/></label>}<span>{sample.length} 個節點 · 每張連接 3 個最近鄰</span></div><div className={'forceWorld '+mode}><svg>{graph.edges.map(([i,j],k)=><line key={k} x1={`${projected[i]?.left}%`} y1={`${projected[i]?.top}%`} x2={`${projected[j]?.left}%`} y2={`${projected[j]?.top}%`}/>)}</svg>{projected.map(n=>{const active=focus?.id===n.a.id,scale=mode==='3d'?Math.max(.62,1+n.z/260):1;return <button className={active?'active':''} style={{left:`${n.left}%`,top:`${n.top}%`,transform:`translate(-50%,-50%) scale(${active?scale*1.45:scale})`,zIndex:Math.round(n.z+200),opacity:mode==='3d'?Math.max(.48,.78+n.z/240):1}} onClick={()=>setFocus(n.a)} onDoubleClick={()=>open(n.a)} key={n.a.id}><CoverImage src={n.a.cover} alt=""/><b>{n.a.title}</b></button>})}{focus&&<aside><button onClick={()=>setFocus(null)}>×</button><CoverImage src={focus.cover} alt=""/><small>{focus.year} · {focus.genres.slice(0,2).join(' / ')}</small><h2>{focus.title}</h2><h3>{focus.artist}</h3><p>{focus.descriptors.slice(0,6).join(' · ')}</p><button onClick={()=>open(focus)}>打開專輯檔案 →</button></aside>}</div></>}</div>;
}
const visualBasketDefs: [
    string,
    string,
    (a: Album) => boolean
][] = [['多色碰撞', '#f4bd35', a => (a.visual.hueDiversity || 0) >= 3], ['紅色主題', '#ef5548', a => hue(a) < 18 || hue(a) >= 342], ['橙黃主題', '#e9b72f', a => hue(a) >= 18 && hue(a) < 60], ['綠色主題', '#48b878', a => hue(a) >= 60 && hue(a) < 165], ['藍色主題', '#4d7de0', a => hue(a) >= 165 && hue(a) < 255], ['紫粉主題', '#b868c7', a => hue(a) >= 255 && hue(a) < 342], ['高密度', '#7256b8', a => a.visual.detail >= 18], ['極簡留白', '#dedbd0', a => a.visual.detail < 4 && a.visual.brightness > 55], ['感知低飽和', '#a8a69e', a => a.visual.saturation < 18], ['鮮明主色', '#fa725b', a => accent(a).s >= 62 && accent(a).weight >= .04], ['深色封面', '#282b35', a => a.visual.darkRatio > 55], ['明亮封面', '#f5d96b', a => a.visual.lightRatio > 30], ['高對稱', '#65baa3', a => a.visual.symmetry > 82], ['強反差', '#ff765f', a=>a.visual.contrast>68], ['柔和低反差','#9cbad0',a=>a.visual.contrast<28], ['高視覺熵','#795bd0',a=>a.visual.entropy>72], ['暖色傾向','#e99b44',a=>a.visual.warmth>64], ['冷色傾向','#55a9dc',a=>a.visual.warmth<42], ['暗底亮點','#32445e',a=>a.visual.darkRatio>45&&(a.visual.lightRatio>12||accent(a).s>58)]];
const hasWords=(a:Album,words:string[])=>[...a.genres,...a.descriptors].some(x=>words.some(w=>x.toLowerCase().includes(w)));
const semanticBasketDefs: typeof visualBasketDefs=[['氛圍與夢境','#9b86d7',a=>hasWords(a,['atmospheric','dream','ethereal','ambient'])],['躁動與侵略','#e75b4f',a=>hasWords(a,['aggressive','noisy','energetic','chaotic'])],['憂鬱與內省','#6688b8',a=>hasWords(a,['melancholic','introspective','lonely','sad'])],['明亮與歡快','#f0c744',a=>hasWords(a,['uplifting','happy','playful','optimistic'])],['黑暗與不祥','#3f4354',a=>hasWords(a,['dark','ominous','nocturnal','cold'])],['實驗與抽象','#6f55bd',a=>hasWords(a,['experimental','abstract','avant-garde','complex'])],['敍事與詩意','#d47ba5',a=>hasWords(a,['poetic','concept album','storytelling','literary'])],['靈性與冥想','#58aa91',a=>hasWords(a,['spiritual','meditative','hypnotic','ritualistic'])],['未來與機械','#4d9ec4',a=>hasWords(a,['futuristic','mechanical','sci-fi','cyberpunk'])],['復古與懷舊','#c58d59',a=>hasWords(a,['nostalgic','retro','vintage','sentimental'])],['迷幻感','#b16fcd',a=>hasWords(a,['psychedelic','surreal','trippy'])],['極繁主義','#ed7659',a=>hasWords(a,['maximalist','dense','wall of sound'])]];
const combinedBasketDefs: typeof visualBasketDefs=[['霓虹未來','#5c83ef',a=>accent(a).s>58&&hasWords(a,['futuristic','electronic','sci-fi','cyberpunk'])],['幽暗氛圍','#455074',a=>a.visual.darkRatio>45&&hasWords(a,['atmospheric','dark','nocturnal','ominous'])],['明亮治癒','#e8c83e',a=>a.visual.brightness>58&&hasWords(a,['uplifting','happy','warm','summer'])],['極簡冥想','#77b7a0',a=>a.visual.detail<8&&hasWords(a,['minimal','meditative','ambient','sparse'])],['多彩迷幻','#b16fcd',a=>(a.visual.hueDiversity||0)>=2&&hasWords(a,['psychedelic','surreal','trippy'])],['黑白內省','#71819b',a=>a.visual.saturation<24&&hasWords(a,['introspective','melancholic','lonely'])],['高密度實驗','#7354bd',a=>a.visual.detail>17&&hasWords(a,['experimental','complex','avant-garde','chaotic'])],['暖色懷舊','#d98b51',a=>a.visual.warmth>62&&hasWords(a,['nostalgic','retro','sentimental'])],['冷峻機械','#4b9db5',a=>a.visual.warmth<42&&hasWords(a,['mechanical','industrial','cold'])],['強烈躁動','#e85749',a=>a.visual.contrast>62&&hasWords(a,['aggressive','energetic','noisy'])]];
function BasketView(props:{data:Album[];open:(a:Album)=>void;sorts:SortKey[];setSorts:(sorts:SortKey[])=>void}){const [active,setActive]=useState(0),jump=(i:number)=>{setActive(i);document.querySelectorAll<HTMLElement>('.basketPanel, .basketPage>h2')[i]?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'})};return <div className="basketPage"><nav className="basketDirectory" aria-label="主題籃子章節">{['視覺籃子','語義籃子','綜合籃子','網格目錄'].map((label,i)=><button className={active===i?'active':''} onClick={()=>jump(i)} key={label}>{label}</button>)}</nav><Baskets {...props}/></div>}
function Baskets({ data, open, sorts, setSorts }: {
    data: Album[];
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { const [s, setS] = useState<string[]>([]), [m, setM] = useState<Mode>('all'), allDefs=[...visualBasketDefs,...semanticBasketDefs,...combinedBasketDefs], active = allDefs.filter(x => s.includes(x[0])), result = data.filter(a => !s.length || (m === 'all' ? active.every(x => x[2](a)) : active.some(x => x[2](a)))), toggle = (n: string) => setS(s.includes(n) ? s.filter(x => x !== n) : [...s, n]); const panel=(title:string,note:string,defs:typeof visualBasketDefs)=><section className="basketPanel"><header><h2 data-heading="section">{title}</h2><p>{note}</p></header><div className="baskets">{defs.map(d=>[...d,data.filter(d[2]).length] as const).sort((a,b)=>b[3]-a[3]).map(([n,,f,total]) => { const a = data.filter(f), selected = s.includes(n); return <article role="button" tabIndex={0} aria-pressed={selected} aria-label={`${n} · ${total} 張專輯`} className={selected ? 'active' : ''} onClick={() => toggle(n)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(n); } }} key={n}><header><b>{n}</b><span>{total}<em>張專輯</em></span></header><div>{a.slice(0, 48).map(x => <button className="basketAlbum" key={x.id} onClick={e => { e.stopPropagation(); open(x); }} aria-label={`查看 ${x.title}`}><CoverImage src={x.cover} alt=""/></button>)}</div></article>; })}</div></section>; return <><div className="tagTools basketTools"><button className={m === 'all' ? 'active' : ''} onClick={() => setM('all')}>交集 · 全部滿足</button><button className={m === 'any' ? 'active' : ''} onClick={() => setM('any')}>並集 · 滿足任一</button><button onClick={() => setS([])}>清空已選</button><span>三組籃子共用 · 已選 {s.length}</span></div>{panel('01 · 視覺顯著類型','由色相、明暗、飽和度、紋理密度、視覺熵、冷暖與對稱性直接提取。',visualBasketDefs)}{panel('02 · 流派 / 標籤語義','從流派與描述詞中歸併情緒、敍事、時代感和審美傾向。',semanticBasketDefs)}{panel('03 · 視覺 × 語義','將封面信號與音樂語義交叉，形成更具體的複合主題。',combinedBasketDefs)}<h2>組合結果 · {result.length} 張</h2><Grid data={result} open={open} sorts={sorts} setSorts={setSorts}/></>; }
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

function Grid({ data, open, sorts, setSorts, archive, inlineSort = false, batchSize }: {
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
function formatDate(a: Album) { if (!a.releaseDate)
    return a.year ? String(a.year) : '日期未知';
    if (!/\d{4}-\d{2}-\d{2}|\b\d{1,2}\s+[a-z]+\s+\d{4}\b/i.test(a.releaseDate)) return a.releaseDate;
    const d = new Date(a.releaseDate); return Number.isNaN(d.getTime()) ? a.releaseDate : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
export function Detail({ a, close }: { a: Album; close: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const related = useEditorialBacklinks();
    useEffect(() => {
        const node = dialog.current;
        if (!node) return;
        node.showModal();
        return () => { node.close(); };
    }, []);

    const source = a.communitySource === 'rym' ? 'RYM' : a.communitySource === 'douban' ? '豆瓣' : '社群';
    const yearRank = (a.ranks ?? []).find(rank => rank.scope === 'year');
    const overall = (a.ranks ?? []).find(rank => rank.scope === 'overall');
    const coverLabel = a.hasCover === false ? '暫無封面' : a.title + ' · 專輯封面';

    return <dialog ref={dialog} className="archiveDialog" aria-labelledby="album-detail-title" data-ambient-detail=""
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right ||
                event.clientY < bounds.top || event.clientY > bounds.bottom) close();
        }}>
        <article className="archiveDetail">
            <button className="detailClose archiveControl" aria-label="關閉專輯詳情" onClick={close}>×</button>
            <div className="detailArt">
                <CoverImage src={a.cover} alt={coverLabel}/>
                <div className="palette" aria-hidden="true">
                    {a.visual.palette.map((color, i) => <i key={i} style={{ background: color.hex, flex: paletteDisplayWeight(color.weight) }}/>)}
                </div>
            </div>
            <div className="detailCopy">
                <small>{formatDate(a)} · {a.releaseType} · {a.language || '無語言資訊'}</small>
                <h1 id="album-detail-title" data-heading="secondary" lang={headingLanguage(a.title)}>{a.title}</h1>
                <h3 className="musicName" lang={headingLanguage(a.artist)}>{a.artist}</h3>
                <div className="scores">
                    <span><b>{a.userRating ?? '—'}</b>個人評分 / 10</span>
                    <span><b>{a.communityRating ?? '—'}</b>{source}評分 / 10</span>
                    <span><b>{a.ratingCount?.toLocaleString() ?? '—'}</b>評分人數</span>
                    <span><b>{a.trackCount ?? '—'}</b>曲目</span>
                    <span><b>{a.durationSeconds ? Math.round(a.durationSeconds / 60) : '—'}</b>分鐘</span>
                    <span><b>{yearRank ? `#${yearRank.position}` : '—'} / {overall ? `#${overall.position}` : '—'}</b>年度 / 歷史排名</span>
                </div>
                <h4 data-heading="section">流派 · {a.genres.length}</h4>
                <p className="pills">{a.genres.map(genre => <i key={genre}>{genre}</i>)}</p>
                <h4 data-heading="section">語義標籤 · {a.descriptors.length}</h4>
                <p className="pills">{a.descriptors.map(tag => <i key={tag}>{tag}</i>)}</p>
                {a.hasCover !== false && <>
                    <h4 data-heading="section">視覺指標</h4>
                    <div className="metricBars">
                        {metrics.slice(0, 8).map(metric => <span key={metric}>{names[metric]}
                            <i><b style={{ width: `${value(a, metric)}%` }}/></i><em>{value(a, metric).toFixed(1)}</em>
                        </span>)}
                    </div>
                </>}
                {a.links?.rym && <a href={a.links.rym} target="_blank" rel="noreferrer">在 RYM 查看 ↗</a>}
                {a.links?.douban && <a href={a.links.douban} target="_blank" rel="noreferrer">在豆瓣查看 ↗</a>}
                <MusicBacklinks links={related['pop/albums/' + a.id]} />
                {Boolean(a.listening?.length) && <>
                    <h4 data-heading="section">聆聽記錄</h4>
                    <ul>{a.listening?.map(event => <li key={event.id}>
                        {event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}
                    </li>)}</ul>
                </>}
            </div>
        </article>
    </dialog>;
}
