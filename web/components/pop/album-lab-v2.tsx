'use client';
import { startTransition, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import CoverImage from '@/components/common/cover-image';
import { chartColor } from '@/lib/chart-theme';
import './album-lab.css';
import './refinements.css';
import './lab-v2.css';
import './archive.css';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const withBasePath = (path: string) => path.startsWith('/') ? `${basePath}${path}` : path;
type Mode = 'any' | 'all';
type Metric = 'brightness' | 'contrast' | 'saturation' | 'detail' | 'entropy' | 'warmth' | 'colorfulness' | 'symmetry' | 'darkRatio' | 'lightRatio' | 'hue';
type SortKey = 'year' | 'userRating' | 'communityRating' | 'ratingCount' | 'title' | 'hue';
export function BottomDock({ children, className = '', label }: { children: ReactNode; className?: string; label?: string }) {
    return <div className={`bottomDock ${className}`.trim()} role="group" aria-label={label}>{children}</div>;
}
function FloatingExpandButton({ expanded, onClick, collapsedLabel, expandedLabel, className = '' }: { expanded: boolean; onClick: () => void; collapsedLabel: string; expandedLabel: string; className?: string }) {
    return <BottomDock className={`expandDock ${className}`.trim()} label="内容显示范围"><button aria-expanded={expanded} onClick={onClick}>{expanded ? expandedLabel : collapsedLabel}</button></BottomDock>;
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
const tabs = ['总览', '流派星系', '标签语义', '年代演化', '封面视觉', '主题篮子', '时长与评分', '专辑档案', '关系漫游', '年度报告'];
const names: Record<Metric, string> = { brightness: '亮度', contrast: '明暗对比', saturation: '饱和度', detail: '细节密度', entropy: '视觉熵', warmth: '色温', colorfulness: '色彩丰富度', symmetry: '水平对称', darkRatio: '暗部占比', lightRatio: '亮部占比', hue: '主题色相' };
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
    const [all, setAll] = useState<Album[]>([]), [tab, setTab] = useState(0), [ready, setReady] = useState(false), [focus, setFocus] = useState<Album | null>(null), [filtersOpen, setFiltersOpen] = useState(false), [tabsCollapsed, setTabsCollapsed] = useState(false), [portraitMenuOpen, setPortraitMenuOpen] = useState(false);
    const restoreMenuControls=useRef<null|(()=>void)>(null);
    const menuButton = useRef<HTMLButtonElement>(null);
    const viewNav = useRef<HTMLElement>(null);
    const [q, setQ] = useState(''), [gs, setGs] = useState<string[]>([]), [ts, setTs] = useState<string[]>([]), [gm, setGm] = useState<Mode>('any'), [tm, setTm] = useState<Mode>('any'), [sorts,setSorts]=useState<SortKey[]>([]);
    useEffect(() => {
        let cancelled = false;
        const saved = Number(localStorage.getItem('chroma-tab'));
        const restoredTab = Number.isInteger(saved) && saved >= 0 && saved < 8 ? saved : 0;
        fetch(`${basePath}/data/albums.json`)
            .then(response => {
                if (!response.ok) throw new Error(`Album data request failed: ${response.status}`);
                return response.json() as Promise<Album[]>;
            })
            .then(albums => {
                if (cancelled) return;
                setTab(restoredTab);
                setAll(albums.map(album => ({ ...album, cover: withBasePath(album.cover) })));
                requestAnimationFrame(() => setReady(true));
            })
            .catch(error => {
                console.error(error);
                if (!cancelled) setReady(true);
            });
        return () => { cancelled = true; };
    }, []);
    useEffect(() => {
        let touchY = 0;
        const portrait = window.matchMedia('(orientation: portrait)');
        const changeForDirection = (down: boolean) => {
            if (!portrait.matches || filtersOpen || window.scrollY < 72) setTabsCollapsed(false);
            else setTabsCollapsed(down);
        };
        const onWheel = (event: WheelEvent) => { if (Math.abs(event.deltaY) > 4) changeForDirection(event.deltaY > 0); };
        const onTouchStart = (event: TouchEvent) => { touchY = event.touches[0]?.clientY ?? 0; };
        const onTouchMove = (event: TouchEvent) => { const y = event.touches[0]?.clientY ?? touchY; if (Math.abs(y - touchY) > 10) { changeForDirection(y < touchY); touchY = y; } };
        const onScroll = () => { if (window.scrollY < 72) setTabsCollapsed(false); };
        const onOrientation = () => { if (!portrait.matches) setTabsCollapsed(false); };
        window.addEventListener('wheel', onWheel, { passive: true });
        window.addEventListener('touchstart', onTouchStart, { passive: true });
        window.addEventListener('touchmove', onTouchMove, { passive: true });
        window.addEventListener('scroll', onScroll, { passive: true });
        portrait.addEventListener('change', onOrientation);
        return () => { window.removeEventListener('wheel', onWheel); window.removeEventListener('touchstart', onTouchStart); window.removeEventListener('touchmove', onTouchMove); window.removeEventListener('scroll', onScroll); portrait.removeEventListener('change', onOrientation); };
    }, [filtersOpen]);
    useEffect(() => {
        const restoreAfterBack = () => setReady(true);
        window.addEventListener('pageshow', restoreAfterBack);
        return () => window.removeEventListener('pageshow', restoreAfterBack);
    }, []);
    useEffect(() => {
        const nav = viewNav.current;
        const active = nav?.querySelector('button[aria-pressed="true"]');
        if (!nav || !active) return;
        const reveal = () => {
            const rail = nav.getBoundingClientRect(), item = active.getBoundingClientRect();
            if (item.left < rail.left) nav.scrollLeft += item.left - rail.left;
            if (item.right > rail.right) nav.scrollLeft += item.right - rail.right;
        };
        const observer = new ResizeObserver(reveal);
        observer.observe(nav);
        reveal();
        return () => observer.disconnect();
    }, [tab]);
    useEffect(() => {
        if (!portraitMenuOpen) return;
        const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>('#portrait-menu-layer button')?.focus());
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPortraitMenuOpen(false);
                menuButton.current?.focus();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => { cancelAnimationFrame(frame); window.removeEventListener('keydown', onKey); };
    }, [portraitMenuOpen]);
    useEffect(() => {
        const portrait = window.matchMedia('(orientation: portrait)');
        const host = document.getElementById('portrait-menu-layer');
        if (!host) return;
        const restore = () => {
            restoreMenuControls.current?.();
            restoreMenuControls.current = null;
        };
        const placeControls = () => {
            restore();
            if (!portrait.matches) { setPortraitMenuOpen(false); return; }
            const selectors = ['.tagTools', '.viewSwitch', '.timelineTools', '.axes', '.sorter', '.genreDirectory', '.basketDirectory'];
            const moved = [...document.querySelectorAll<HTMLElement>(selectors.map(selector => '.pageSurface ' + selector).join(','))].map(node => {
                const marker = document.createComment('menu-control');
                node.before(marker);
                host.appendChild(node);
                return { node, marker };
            });
            restoreMenuControls.current = () => moved.forEach(({ node, marker }) => marker.replaceWith(node));
        };
        placeControls();
        portrait.addEventListener('change', placeControls);
        return () => { portrait.removeEventListener('change', placeControls); restore(); };
    },[tab]);
    const chooseTab = (n: number) => { restoreMenuControls.current?.(); restoreMenuControls.current=null; startTransition(() => setTab(n)); setTabsCollapsed(false); setPortraitMenuOpen(false); window.scrollTo({top: 0}); localStorage.setItem('chroma-tab', String(n)); };
    const handlePageClick = (event: React.MouseEvent<HTMLElement>) => {
        if (portraitMenuOpen && (event.target as HTMLElement).closest('.genreDirectory button,.basketDirectory button')) {
            setPortraitMenuOpen(false);
            menuButton.current?.focus();
        }
    };
    const genres = useMemo(() => count(all.flatMap(a => [...new Set(a.genres)])), [all]);
    const tags = useMemo(() => count(all.flatMap(a => [...new Set(a.descriptors)])), [all]);
    const data = useMemo(() => all.filter(a => match(a.genres, gs, gm) && match(a.descriptors, ts, tm) && (!q || `${a.title} ${a.artist}`.toLowerCase().includes(q.toLowerCase()))), [all, gs, ts, gm, tm, q]);
    return <main className={portraitMenuOpen ? 'popArchive portraitMenuOpen' : 'popArchive'} onClick={handlePageClick}><div inert={portraitMenuOpen} className={`pageSurface ${ready ? 'ready' : 'loading'}`}><div className={'topChrome ' + (tabsCollapsed ? 'tabsCollapsed' : '')}><header><nav ref={viewNav} aria-label="现代音乐视图">{tabs.map((x, i) => i >= 8
        ? <Link href={i === 8 ? '/music/pop/relations/' : '/music/pop/year-in-music/'} key={x}>{x}</Link>
        : <button aria-pressed={tab === i} className={tab === i ? 'active' : ''} onClick={() => chooseTab(i)} key={x}>{x}</button>)}</nav>
      <div className="archiveSearch"><label><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" aria-label="搜索专辑或艺术家" value={q} onChange={e => setQ(e.target.value)} placeholder="搜索专辑 / 艺术家"/></label>{q && <button onClick={() => setQ('')}>清空搜索</button>}</div>
      <button className="filterButton" aria-expanded={filtersOpen} aria-controls="archive-filters" onClick={() => setFiltersOpen(!filtersOpen)}>筛选{gs.length + ts.length ? ' · ' + (gs.length + ts.length) : ''} {filtersOpen ? '−' : '＋'}</button>
    </header>
    <aside id="archive-filters" inert={!filtersOpen} className={'filters ' + (filtersOpen ? 'open' : '')}><Group title="流派" list={genres} sel={gs} set={setGs} mode={gm} setMode={setGm}/><Group title="标签" list={tags} sel={ts} set={setTs} mode={tm} setMode={setTm}/></aside></div>
    <section data-ambient-visible={[0, 1, 2, 5, 7].includes(tab) ? '' : undefined} className={tab === 0 ? 'overviewSection' : [3, 4, 6].includes(tab) ? 'chartSection' : undefined}><Title title={tab === 0 ? '现代音乐' : tabs[tab]} count={data.length} total={all.length}/>{ready && !data.length && <p role="status">{all.length ? "没有符合筛选条件的专辑。" : "还没有公开的现代音乐专辑。"}</p>}{tab === 0 && <Home data={data} go={chooseTab} open={setFocus}/>} {tab === 1 && <Genres data={data} list={genres} sel={gs} set={setGs} mode={gm} setMode={setGm} open={setFocus} sorts={sorts} setSorts={setSorts}/>} {tab === 2 && <Tags data={data} list={tags} sel={ts} set={setTs} mode={tm} setMode={setTm} open={setFocus} sorts={sorts} setSorts={setSorts}/>} {tab === 3 && <Timeline data={data} genres={genres} tags={tags} open={setFocus}/>} {tab === 4 && <Visual data={data.filter(album => album.hasCover !== false)} open={setFocus}/>} {tab === 5 && <BasketView data={data} open={setFocus} sorts={sorts} setSorts={setSorts}/>} {tab === 6 && <ScatterOverview data={data} open={setFocus}/>} {tab === 7 && <Grid data={data} open={setFocus} sorts={sorts} setSorts={setSorts}/>}</section></div>
    <div id="portrait-menu-layer" className="portraitMenuLayer" inert={!portraitMenuOpen}/>
    {tab > 0 && <button ref={menuButton} className="portraitMenuButton" aria-label={portraitMenuOpen ? '关闭页面菜单' : '打开页面菜单'} aria-expanded={portraitMenuOpen} aria-controls="portrait-menu-layer" onClick={() => setPortraitMenuOpen(open => !open)}><i/><i/><i/></button>}
    {focus && <Detail a={focus} close={() => setFocus(null)}/>}</main>;
}
function Title({ title, count, total }: { title: string; count: number; total: number }) {
    return <header className="title"><h1>{title}</h1><p aria-live="polite">{count === total ? `${total} 张专辑` : `${count} / ${total} 张专辑`}</p></header>;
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
    return <fieldset><legend><b>{title}</b><span>{sel.length ? `已选 ${sel.length}` : '全部'}</span><i><button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>并集</button><button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>交集</button></i><button onClick={() => set([])}>清空{title}</button></legend><div>{sorted.map(([x, n]) => <button aria-pressed={sel.includes(x)} className={sel.includes(x) ? 'active' : ''} onClick={() => set(sel.includes(x) ? sel.filter(v => v !== x) : [...sel, x])} key={x}>{x}<sup>{n}</sup></button>)}</div></fieldset>;
}
function Home({ data, go, open }: {
    data: Album[];
    go: (n: number) => void;
    open: (a: Album) => void;
}) {
    const [draw, setDraw] = useState(0);
    const sample = useMemo(() => [...data].sort((a,b)=>hash01(a.id,draw+101)-hash01(b.id,draw+101)), [data,draw]);
    return <div className="home"><article><span>点击封面查看详情</span><button className="redraw" onClick={()=>setDraw(n=>n+1)}>↻ 重抽</button><div>{sample.map(a => <button key={a.id} onClick={() => open(a)} aria-label={`查看 ${a.title}`}><CoverImage src={a.cover} alt="" loading="lazy"/></button>)}</div></article>{[1, 2, 3, 4, 5, 6, 7, 8].map(i => i === 8 ? <Link key={i} className="relationEntry" href="/music/pop/relations/"><h2>{tabs[i]}</h2><span>打开漫游 →</span></Link> : <button key={i} onClick={() => go(i)}><h2>{tabs[i]}</h2><span>进入视图 →</span></button>)}</div>;
}
function ChoiceCloud({ list, sel, set, limit = 120 }: {
    list: [
        string,
        number
    ][];
    sel: string[];
    set: (x: string[]) => void;
    limit?: number;
}) { return <div className="choiceCloud">{list.slice(0, limit).map(([x, n]) => <button aria-pressed={sel.includes(x)} className={sel.includes(x) ? 'active' : ''} onClick={() => set(sel.includes(x) ? sel.filter(v => v !== x) : [...sel, x])} key={x}>{x}<sup>{n}</sup></button>)}</div>; }
function Genres({ data, list, sel, set, mode, setMode, open, sorts, setSorts }: {
    data: Album[];
    list: [
        string,
        number
    ][];
    sel: string[];
    set: (x: string[]) => void;
    mode: Mode;
    setMode: (x: Mode) => void;
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { const [optionsExpanded, setOptionsExpanded] = useState(false), [gridExpanded, setGridExpanded] = useState(false), [active,setActive]=useState(0), sections=[['genre-options','流派选项'],['genre-baskets','流派篮子'],['genre-results','筛选结果']], baskets=list.map(([g])=>({genre:g,albums:data.filter(a=>a.genres.includes(g))})).filter(b=>b.albums.length), toggleGenre=(g:string)=>set(sel.includes(g)?sel.filter(x=>x!==g):[...sel,g]), jump=(id:string,i:number)=>{setActive(i);document.getElementById(id)?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'})}; return <div className="genrePage"><nav className="genreDirectory" aria-label="流派星系章节">{sections.map(([id,label],i)=><button className={active===i?'active':''} onClick={()=>jump(id,i)} key={id}>{label}</button>)}</nav><div className="tagTools paperRail"><button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>并集</button><button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>交集</button><button onClick={() => set([])}>清空流派</button></div><div id="genre-options" className="expandStage"><ChoiceCloud list={list} sel={sel} set={set} limit={optionsExpanded ? list.length : 72}/><button className={`expandButton ${optionsExpanded ? 'expanded' : ''}`} onClick={() => setOptionsExpanded(!optionsExpanded)}>{optionsExpanded ? '收起选项 ↑' : '展开全部流派 ↓'}</button></div><div id="genre-baskets" className="basketStage"><div className="genreGrid">{baskets.slice(0, gridExpanded ? baskets.length : 48).map(({genre:g,albums}) => { const selected=sel.includes(g); return <article key={g} role="button" tabIndex={0} aria-pressed={selected} className={selected?'active':''} onClick={()=>toggleGenre(g)} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();toggleGenre(g)}}}><h2>{g}</h2><span>{albums.length} 张</span><div>{albums.slice(0, 24).map(a => <button onClick={e => {e.stopPropagation();open(a)}} key={a.id} aria-label={`查看 ${a.title}`}><CoverImage src={a.cover} alt="" loading="lazy"/></button>)}</div></article>})}</div><button className={`expandButton gridToggle ${gridExpanded ? 'expanded' : ''}`} onClick={() => setGridExpanded(!gridExpanded)}>{gridExpanded ? '折叠流派篮子 ↑' : `展开全部流派篮子 · ${baskets.length} ↓`}</button></div><div id="genre-results"><ResultGrid data={data} open={open} sorts={sorts} setSorts={setSorts}/></div></div>; }
function Tags({ data, list, sel, set, mode, setMode, open, sorts, setSorts }: {
    data: Album[];
    list: [
        string,
        number
    ][];
    sel: string[];
    set: (x: string[]) => void;
    mode: Mode;
    setMode: (x: Mode) => void;
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { const shown = data.filter(a => match(a.descriptors, sel, mode)), [expanded, setExpanded] = useState(false), [active,setActive]=useState(0), sections=[['tag-options','标签选项'],['tag-results','筛选结果'],['tag-matrix','年代矩阵']], jump=(id:string,i:number)=>{setActive(i);document.getElementById(id)?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'})}; return <div className="tagPage"><nav className="genreDirectory" aria-label="标签语义章节">{sections.map(([id,label],i)=><button className={active===i?'active':''} onClick={()=>jump(id,i)} key={id}>{label}</button>)}</nav><div className="tagTools paperRail"><button className={mode === 'any' ? 'active' : ''} onClick={() => setMode('any')}>并集</button><button className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>交集</button><button onClick={() => set([])}>清空标签</button></div><div id="tag-options" className="expandStage"><ChoiceCloud list={list} sel={sel} set={set} limit={expanded ? list.length : 72}/><button className={`expandButton ${expanded ? 'expanded' : ''}`} onClick={() => setExpanded(!expanded)}>{expanded ? '收起标签 ↑' : `展开全部标签 · ${list.length} ↓`}</button></div><div id="tag-results"><ResultGrid data={shown} open={open} sorts={sorts} setSorts={setSorts}/></div><div id="tag-matrix"><TagMatrix data={data} list={list}/></div></div>; }
function ResultGrid({ data, open, sorts, setSorts }: {
    data: Album[];
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { return <div className="resultBlock"><h2>筛选结果 · {data.length} 张</h2><Grid data={data} open={open} sorts={sorts} setSorts={setSorts}/></div>; }
function TagMatrix({ data, list }: {
    data: Album[];
    list: [
        string,
        number
    ][];
}) { const years = data.flatMap(a => a.year ? [a.year] : []), start = Math.floor(Math.min(...years) / 5) * 5, end = Math.floor(Math.max(...years) / 5) * 5, periods = [] as number[]; for (let y = start; y <= end; y += 5)
    if (data.some(a => a.year && a.year >= y && a.year < y + 5))
        periods.push(y); return <div className="matrixScroll"><div className="matrix" style={{ gridTemplateColumns: `150px repeat(${periods.length},minmax(58px,1fr))` }}><i />{periods.map(y => <b key={y}>{y}–{y + 4}</b>)}{list.slice(0, 16).map(([t]) => <div key={t}><span>{t}</span>{periods.map(y => { const n = data.filter(a => a.descriptors.includes(t) && a.year && a.year >= y && a.year < y + 5).length; return <i key={y} style={{ background: `color-mix(in srgb, var(--chart-blue) ${Math.min(65, 15 + n * 10)}%, var(--bg-primary))` }}>{n || ''}</i>; })}</div>)}</div></div>; }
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
    return <><div className="viewSwitch"><button className={view === 'duration' ? 'active' : ''} onClick={() => setView('duration')}>时长地形</button><button className={view === 'ratings' ? 'active' : ''} onClick={() => setView('ratings')}>评分关系</button></div><div className="plot chartPlot animatedPlot"><span className="axisY">{view==='duration'?'曲目数量 →':'个人评分 →'}</span><span className="axisX">{view==='duration'?'平均单曲时长 →':'社群评分 →'}</span>{view==='duration'?<><Ticks axis="x" values={tickValues(dx)} format={n=>{const seconds=Math.pow(10,n);return seconds<60?`${Math.round(seconds)}秒`:`${Math.round(seconds/60)}分`}}/><Ticks axis="y" values={tickValues(dy)} format={n=>String(Math.max(0,Math.round(Math.pow(10,n)-1)))}/></>:<><Ticks axis="x" values={tickValues(rx)} format={n=>n.toFixed(1)}/><Ticks axis="y" values={tickValues(ry)} format={n=>n.toFixed(1)}/></>}{data.map(a=>{const valid=view==='duration'?Boolean(a.avgTrackSeconds&&(a.trackCount ?? 0)>0):Boolean(a.userRating != null && a.communityRating != null),left=view==='duration'&&a.avgTrackSeconds?norm(Math.log10(a.avgTrackSeconds),dx):a.communityRating != null?norm(a.communityRating,rx):50,bottom=view==='duration'&&a.trackCount?norm(Math.log10((a.trackCount ?? 0)+1),dy):a.userRating != null?norm(a.userRating,ry):50;return <button tabIndex={valid ? 0 : -1} className={valid?'':'plotHidden'} title={a.title} onClick={()=>open(a)} key={a.id} style={{left:`${left}%`,bottom:`${bottom}%`}}><CoverImage src={a.cover} alt=""/></button>})}</div><p className="chartNote">两种视图均先归一到 3–97% 的统一画布坐标；切换时同一专辑保持同一 DOM 节点并平滑迁移。</p></>;
}
function Duration({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) { const d = data.filter(a => a.avgTrackSeconds && (a.trackCount ?? 0) > 0), xs = d.map(a => a.avgTrackSeconds || 0), xmin = Math.min(...xs), xmax = Math.max(...xs), lxmin = Math.log10(xmin), lxmax = Math.log10(xmax), tracks = d.map(a => a.trackCount ?? 0), ymin = Math.min(...tracks), ymax = Math.max(...tracks), lymin = Math.log10(ymin + 1), lymax = Math.log10(ymax + 1), xpos = (n: number) => (Math.log10(n) - lxmin) / Math.max(.001, lxmax - lxmin) * 94 + 3, ypos = (n: number) => (Math.log10(n + 1) - lymin) / Math.max(.001, lymax - lymin) * 94 + 3, xt = [30, 60, 120, 180, 300, 600, 1200, 1800, 3600].filter(n => n >= xmin && n <= xmax), yt = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter(n => n >= ymin && n <= ymax); return <div className="plot chartPlot"><span className="axisY">曲目数量 →<small>对数位置，刻度仍为实际曲目数</small></span><span className="axisX">平均单曲时长 →<small>对数位置，刻度为实际时长</small></span><div className="logTicks logTicksX">{xt.map(n => <span key={n} style={{ left: `${(Math.log10(n) - lxmin) / Math.max(.001, lxmax - lxmin) * 100}%` }}>{n < 60 ? `${n}秒` : `${Math.round(n / 60)}分`}</span>)}</div><div className="logTicks">{yt.map(n => <span key={n} style={{ bottom: `${(Math.log10(n + 1) - lymin) / Math.max(.001, lymax - lymin) * 100}%` }}>{n}</span>)}</div>{d.map(a => <button title={`${a.title} · ${a.trackCount} 首`} onClick={() => open(a)} key={a.id} style={{ left: `${xpos(a.avgTrackSeconds || 0)}%`, bottom: `${ypos(a.trackCount ?? 0)}%` }}><CoverImage src={a.cover} alt=""/></button>)}</div>; }
function Ratings({ data, open }: {
    data: Album[];
    open: (a: Album) => void;
}) { const d = data.filter(a => a.userRating && a.communityRating), xs = d.map(a => a.communityRating!), ys = d.map(a => a.userRating!), xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys), ticks = (a: number, b: number) => Array.from({ length: 6 }, (_, i) => a + (b - a) * i / 5); return <div className="plot chartPlot"><span className="axisY">个人评分 →</span><span className="axisX">社群评分 →</span><Ticks axis="x" values={ticks(xmin, xmax)} format={n => n.toFixed(1)}/><Ticks axis="y" values={ticks(ymin, ymax)} format={n => n.toFixed(1)}/>{d.map(a => <button title={`${a.title} · 个人 ${a.userRating} / RYM ${a.communityRating}`} onClick={() => open(a)} key={a.id} style={{ left: `${(a.communityRating! - xmin) / (xmax - xmin) * 94 + 3}%`, bottom: `${(a.userRating! - ymin) / (ymax - ymin) * 94 + 3}%` }}><CoverImage src={a.cover} alt=""/></button>)}</div>; }
function greedyCover(data: Album[], options: [
    string,
    number
][], type: 'genres' | 'tags') { const uncovered = new Set(data.map(a => a.id)), out: string[] = []; while (uncovered.size && out.length < 7) {
    let best = '', gain = 0;
    for (const [key] of options) {
        if (out.includes(key))
            continue;
        const n = data.filter(a => uncovered.has(a.id) && (type === 'genres' ? a.genres : a.descriptors).includes(key)).length;
        if (n > gain) {
            gain = n;
            best = key;
        }
    }
    if (!best || !gain)
        break;
    out.push(best);
    data.forEach(a => { if ((type === 'genres' ? a.genres : a.descriptors).includes(best))
        uncovered.delete(a.id); });
} return out; }
function YearAlbumRail({ albums, capacity, open }: { albums: Album[]; capacity: number; open: (a: Album) => void }) {
    const rail = useRef<HTMLDivElement>(null), [edges, setEdges] = useState({ left: true, right: false });
    const updateEdges = () => { const node=rail.current; if(node)setEdges({left:node.scrollLeft<=1,right:node.scrollLeft+node.clientWidth>=node.scrollWidth-1}) };
    useEffect(() => { const node=rail.current; if(!node)return; updateEdges(); const observer=new ResizeObserver(updateEdges); observer.observe(node); return()=>observer.disconnect() }, [albums.length]);
    let largeCount=albums.length;
    const minimumLarge=Math.min(3,albums.length);
    while(largeCount>minimumLarge&&largeCount+Math.ceil((albums.length-largeCount)/4)>capacity)largeCount--;
    const large=albums.slice(0,largeCount), compact=albums.slice(largeCount), groups=Array.from({length:Math.ceil(compact.length/4)},(_,i)=>compact.slice(i*4,i*4+4));
    return <div className={`yearAlbumRail ${edges.left?'atLeft':''} ${edges.right?'atRight':''}`}><div ref={rail} className="yearAlbums" onScroll={updateEdges}>{large.map(a=><button className="yearAlbumLarge" key={a.id} onClick={()=>open(a)} title={`${a.title} · ${a.artist}`}><CoverImage src={a.cover} alt=""/></button>)}{groups.map((group,i)=><div className={`yearAlbumCluster cluster-${group.length}`} key={`cluster-${i}`}>{group.map(a=><button key={a.id} onClick={()=>open(a)} title={`${a.title} · ${a.artist}`}><CoverImage src={a.cover} alt=""/></button>)}</div>)}</div></div>;
}
function Timeline({ data, genres, tags, open }: {
    data: Album[];
    genres: [
        string,
        number
    ][];
    tags: [
        string,
        number
    ][];
    open: (a: Album) => void;
}) {
    const [type, setType] = useState<'genres' | 'tags'>('genres'), [keys, setKeys] = useState<string[] | null>(null), [more, setMore] = useState(false), [yearsExpanded, setYearsExpanded] = useState(false), [rowCapacity, setRowCapacity] = useState(Number.POSITIVE_INFINITY);
    const yearRowsRef = useRef<HTMLDivElement>(null);
    const options = type === 'genres' ? genres : tags, defaults = useMemo(() => greedyCover(data, options, type), [data, options, type]), shownKeys=keys??defaults;
    const years=useMemo(()=>[...new Set(data.flatMap(a=>a.year?[a.year]:[]))].sort((a,b)=>b-a),[data]);
    useEffect(()=>{const node=yearRowsRef.current;if(!node)return;const measure=()=>{const rail=node.querySelector<HTMLElement>('.yearAlbums'), large=rail?.querySelector<HTMLElement>('.yearAlbumLarge'), gap=rail?parseFloat(getComputedStyle(rail).columnGap)||0:0, pitch=(large?.getBoundingClientRect().width||177)+gap;setRowCapacity(Math.max(1,Math.floor(((rail?.clientWidth??node.clientWidth)+gap)/pitch)))};measure();const observer=new ResizeObserver(measure);observer.observe(node);return()=>observer.disconnect()},[]);
    const changeType=(next:'genres'|'tags')=>{setType(next);setKeys(null)};
    return <div className="timelinePage">
        <div ref={yearRowsRef} data-ambient-visible="" className={`yearRows ${yearsExpanded?'expanded':'collapsed'}`}>{years.map(year=>{const albums=data.filter(a=>a.year===year).sort((a,b)=>(b.userRating??-Infinity)-(a.userRating??-Infinity)||(b.communityRating??-Infinity)-(a.communityRating??-Infinity)||(b.ratingCount ?? -1)-(a.ratingCount ?? -1)||a.title.localeCompare(b.title)); return <section className="yearRow" key={year}><header><h2>{year}</h2><span>{albums.length} 张专辑</span></header><YearAlbumRail albums={albums} capacity={rowCapacity} open={open}/></section>})}</div>
        <section className="timelineChart"><div className="timelineNote"><b>逐年 · 对数厚度河流图</b><span>每年一组；纵轴以 log(1 + 数量) 展开窄色带，悬停可查看该年对应类别的专辑。</span></div><div className="timelineTools"><button className={type === 'genres' ? 'active' : ''} onClick={() => changeType('genres')}>按流派</button><button className={type === 'tags' ? 'active' : ''} onClick={() => changeType('tags')}>按标签</button>{options.slice(0, more ? options.length : 24).map(([x]) => <button className={shownKeys.includes(x) ? 'picked' : ''} aria-pressed={shownKeys.includes(x)} onClick={() => setKeys(s => {const current=s??defaults; return current.includes(x) ? current.filter(v => v !== x) : current.length < 7 ? [...current, x] : [...current.slice(0,6),x]})} key={x}>{shownKeys.includes(x) && <i className="seriesSwatch" style={{ background: chartColor(x) }} aria-hidden="true"/>}{x}</button>)}<button onClick={() => setMore(!more)}>{more ? '收起' : '更多类别 ＋'}</button></div><StreamArea data={data} keys={shownKeys} type={type} open={open}/></section>
        <FloatingExpandButton className="timelineExpandDock" expanded={yearsExpanded} onClick={()=>setYearsExpanded(v=>!v)} collapsedLabel={`展开全部年份 · ${years.length} ↓`} expandedLabel="收起大部分年份 ↑"/>
    </div>;
}
function smoothPath(points: [number, number][], move = 'M') {
    if (!points.length) return '';
    if (points.length < 3) return `${move}${points.map(p => p.join(',')).join(' L')}`;
    let d = `${move}${points[0][0]},${points[0][1]}`;
    for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
        d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    }
    return d;
}
function StreamArea({ data, keys, type, open }: {
    data: Album[];
    keys: string[];
    type: 'genres' | 'tags';
    open: (a: Album) => void;
}) { const [tip, setTip] = useState<{year:number;key:string;albums:Album[];x:number;y:number}|null>(null), years = data.flatMap(a => a.year ? [a.year] : []); if (!years.length || !keys.length)
    return <div className="area stream emptyStream">暂无可绘制的年代数据</div>; const start = Math.min(...years), end = Math.max(...years), periods = Array.from({length:end-start+1},(_,i)=>start+i), series = periods.map(year => { const albums = data.filter(a => a.year === year); return {albums, values:keys.map(key => albums.filter(a => (type === 'genres' ? a.genres : a.descriptors).includes(key)).length)}; }), transformed = series.map(s => s.values.map(n => Math.log1p(n))), max = Math.max(1, ...transformed.map(v => v.reduce((sum,n)=>sum+n,0))), width = 1000, height = 620, xAt = (i: number) => 35 + i * (width - 60) / Math.max(1, periods.length - 1), yAt = (values: number[], keyIndex: number, top: boolean) => { const total = values.reduce((sum, n) => sum + n, 0), before = values.slice(0, keyIndex + (top ? 1 : 0)).reduce((sum, n) => sum + n, 0); return height / 2 + (total / 2 - before) * ((height - 55) / max); }, pathFor = (keyIndex: number) => { const upper = transformed.map((values, i) => [xAt(i), yAt(values, keyIndex, true)] as [number,number]), lower = [...transformed].reverse().map((values, reverseIndex) => { const i = transformed.length - 1 - reverseIndex; return [xAt(i), yAt(values, keyIndex, false)] as [number,number]; }); return `${smoothPath(upper)} ${smoothPath(lower, 'L')} Z`; }, labelYears=periods.filter((_,i)=>i%Math.max(1,Math.ceil(periods.length/12))===0); return <div className="area stream" onMouseLeave={()=>setTip(null)} onMouseMove={e=>{const r=e.currentTarget.getBoundingClientRect(), px=(e.clientX-r.left)/r.width*width, py=(e.clientY-r.top)/r.height*height, si=Math.max(0,Math.min(periods.length-1,Math.round((px-35)/(width-60)*(periods.length-1)))), values=transformed[si]; let ki=0; for(;ki<keys.length;ki++) if(py>=yAt(values,ki,true)&&py<=yAt(values,ki,false)) break; if(ki>=keys.length){setTip(null);return;} const key=keys[ki], albums=series[si].albums.filter(a=>(type==='genres'?a.genres:a.descriptors).includes(key)); setTip({year:periods[si],key,albums,x:e.clientX-r.left,y:e.clientY-r.top});}}><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label="年代演化河流图">{keys.map((key, i) => <path key={key} d={pathFor(i)} fill={chartColor(key)} fillOpacity={.89}><title>{key}</title></path>)}</svg><div className="streamYears">{labelYears.map(year=><span key={year} style={{left:`${(year-start)/Math.max(1,end-start)*100}%`}}>{year}</span>)}</div><span className="rawScale">对数纵轴 · 峰值 {Math.max(...series.map(s=>s.values.reduce((a,b)=>a+b,0)))} 张</span>{tip&&<aside style={{left:Math.min(tip.x,innerWidth-290),top:Math.max(45,tip.y-45)}}><b>{tip.year} · {tip.key}</b><span>{tip.albums.length} 张专辑</span><div>{tip.albums.slice(0,10).map(a=><button onClick={()=>open(a)} key={a.id}><CoverImage src={a.cover} alt=""/></button>)}</div></aside>}</div>; }
function StreamAreaLegacy({ data, keys, type, open }: {
    data: Album[];
    keys: string[];
    type: 'genres' | 'tags';
    open: (a: Album) => void;
}) { const ref = useRef<HTMLCanvasElement>(null), years = data.flatMap(a => a.year ? [a.year] : []), start = Math.floor(Math.min(...years) / 5) * 5, end = Math.floor(Math.max(...years) / 5) * 5, periods = [] as number[]; for (let y = start; y <= end; y += 5)
    if (data.some(a => a.year && a.year >= y && a.year < y + 5))
        periods.push(y); const series = periods.map(y => { const a = data.filter(x => x.year && x.year >= y && x.year < y + 5); return { y, a, v: keys.map(k => a.filter(x => (type === 'genres' ? x.genres : x.descriptors).includes(k)).length) }; }), max = Math.max(1, ...series.map(s => s.v.reduce((a, b) => a + b, 0))); useEffect(() => { const c = ref.current; if (!c || !periods.length)
    return; const w = c.clientWidth, h = c.clientHeight, z = devicePixelRatio; c.width = w * z; c.height = h * z; const x = c.getContext('2d')!; x.scale(z, z); x.clearRect(0, 0, w, h); keys.forEach((_, ki) => { x.beginPath(); series.forEach((s, i) => { const total = s.v.reduce((a, b) => a + b, 0), before = s.v.slice(0, ki).reduce((a, b) => a + b, 0), px = 45 + i * (w - 70) / Math.max(1, series.length - 1), py = h / 2 + (total / 2 - before - s.v[ki]) * ((h - 80) / max); i ? x.lineTo(px, py) : x.moveTo(px, py); }); [...series].reverse().forEach((s, j) => { const i = series.length - 1 - j, total = s.v.reduce((a, b) => a + b, 0), before = s.v.slice(0, ki + 1).reduce((a, b) => a + b, 0), px = 45 + i * (w - 70) / Math.max(1, series.length - 1), py = h / 2 + (total / 2 - before) * ((h - 80) / max); x.lineTo(px, py); }); x.closePath(); x.fillStyle = getComputedStyle(c).getPropertyValue('--chart-blue') + 'd9'; x.fill(); }); x.fillStyle = '#333'; x.font = '10px Arial'; periods.forEach((y, i) => x.fillText(String(y), 28 + i * (w - 70) / Math.max(1, periods.length - 1), h - 12)); }, [data, keys, type]); return <div className="area stream"><canvas ref={ref}/><span className="rawScale">峰值叠加数量 {max}</span></div>; }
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
    return <><div className={`axes ${axesOpen ? 'open' : 'collapsed'}`}><button className="axesToggle" aria-expanded={axesOpen} onClick={() => setAxesOpen(v => !v)}><b>坐标选项</b><span>{axesOpen ? '−' : '+'}</span></button><div><b>Y 纵轴</b>{metrics.map(m => <button className={y === m ? 'active' : ''} onClick={() => setY(m)} key={m}>{names[m]}</button>)}</div><button className="axesSwap" onClick={() => { const t = x; setX(y); setY(t); }}>⇄</button><div><b>X 横轴</b>{metrics.map(m => <button className={x === m ? 'active' : ''} onClick={() => setX(m)} key={m}>{names[m]}</button>)}</div></div><div className="plot covers chartPlot"><span className="axisY">{names[y]} →</span><span className="axisX">{names[x]} →</span><Ticks axis="x" values={ticks(x)} format={n => format(x, n)}/><Ticks axis="y" values={ticks(y)} format={n => format(y, n)}/>{data.map(a => <button title={`${a.title} · ${names[x]} ${format(x, visualValue(a, x))} / ${names[y]} ${format(y, visualValue(a, y))}`} onClick={() => open(a)} key={a.id} style={{left: `${pos(a, x)}%`, bottom: `${pos(a, y)}%`}}><CoverImage src={a.cover} alt=""/></button>)}</div></>;
}
type ClusterKey = Metric | 'year' | 'userRating' | 'communityRating' | 'ratingCount' | 'duration' | 'trackCount' | 'avgTrack' | 'rank' | 'genres' | 'descriptors' | 'artist' | 'language' | 'releaseType';
const clusterOptions: [ClusterKey,string,string][] = [
    ['year','发行年份','档案'],['userRating','个人评分','评分'],['communityRating','社群评分','评分'],['ratingCount','评分人数（对数）','评分'],['duration','总时长','结构'],['trackCount','曲目数','结构'],['avgTrack','平均曲长','结构'],['rank','最佳榜单排名（对数）','衍生'],
    ...metrics.map(m => [m,names[m],'封面视觉'] as [ClusterKey,string,string]),
    ['genres','流派集合','语义'],['descriptors','描述标签集合','语义'],['artist','艺术家','档案'],['language','语言','档案'],['releaseType','发行类型','档案']
];
const defaultCluster: ClusterKey[] = ['year','userRating','communityRating','ratingCount','duration','trackCount','brightness','contrast','saturation','detail','warmth','colorfulness','hue','genres','descriptors'];
function hash01(s:string, salt:number){let h=2166136261^salt;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return((h>>>0)%10007)/10007;}
function rawCluster(a:Album,k:ClusterKey){if((metrics as string[]).includes(k))return value(a,k as Metric);if(k==='year')return a.year||0;if(k==='userRating')return a.userRating||0;if(k==='communityRating')return a.communityRating||0;if(k==='ratingCount')return Math.log1p(a.ratingCount ?? 0);if(k==='duration')return a.durationSeconds||0;if(k==='trackCount')return a.trackCount ?? 0;if(k==='avgTrack')return a.avgTrackSeconds||0;if(k==='rank')return Math.log1p(Math.min(...(a.ranks ?? []).map(r=>r.position),99999));const xs=k==='genres'?a.genres:k==='descriptors'?a.descriptors:[String((a as unknown as Record<string,unknown>)[k]||'未知')];return [0,1,2].map(s=>xs.length?xs.reduce((n,x)=>n+hash01(x,s),0)/xs.length:0);}
function Explore({data,open}:{data:Album[];open:(a:Album)=>void}){
    const [panel,setPanel]=useState<'walk'|'metrics'>('walk'),[mode,setMode]=useState<'2d'|'3d'>('2d'),[selected,setSelected]=useState<ClusterKey[]>(defaultCluster),[focus,setFocus]=useState<Album|null>(null),[rotation,setRotation]=useState(24);
    const sample=useMemo(()=>[...data].sort((a,b)=>(b.ratingCount ?? -1)-(a.ratingCount ?? -1)).filter((_,i)=>i<180||i%Math.max(1,Math.floor(data.length/90))===0).slice(0,240),[data]);
    const graph=useMemo(()=>{if(!sample.length)return{nodes:[] as {a:Album;x:number;y:number;z:number}[],edges:[] as [number,number][]};const stats=new Map<ClusterKey,[number,number]>();selected.forEach(k=>{const vs=sample.flatMap(a=>{const v=rawCluster(a,k);return Array.isArray(v)?[]:[v]});stats.set(k,[Math.min(...vs),Math.max(...vs)]);});const vectors=sample.map(a=>selected.flatMap(k=>{const v=rawCluster(a,k);if(Array.isArray(v))return v;const [lo,hi]=stats.get(k)!;return[(v-lo)/Math.max(.001,hi-lo)];}));const dist=(i:number,j:number)=>Math.sqrt(vectors[i].reduce((n,v,k)=>n+(v-vectors[j][k])**2,0)/Math.max(1,vectors[i].length));const edges:[number,number][]=[];vectors.forEach((_,i)=>{vectors.map((_,j)=>[j,i===j?Infinity:dist(i,j)] as [number,number]).sort((a,b)=>a[1]-b[1]).slice(0,3).forEach(([j])=>{if(i<j)edges.push([i,j]);});});const nodes=sample.map((a,i)=>{const v=vectors[i];return{a,x:v.reduce((n,x,k)=>n+(x-.5)*Math.sin(k*2.17+1),0)*70+(hash01(a.id,7)-.5)*20,y:v.reduce((n,x,k)=>n+(x-.5)*Math.cos(k*1.73+2),0)*70+(hash01(a.id,8)-.5)*20,z:v.reduce((n,x,k)=>n+(x-.5)*Math.sin(k*.91+4),0)*45};});for(let t=0;t<90;t++){const fx=nodes.map(()=>0),fy=nodes.map(()=>0);for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const dx=nodes[j].x-nodes[i].x,dy=nodes[j].y-nodes[i].y,d2=Math.max(80,dx*dx+dy*dy),f=32/d2;fx[i]-=dx*f;fy[i]-=dy*f;fx[j]+=dx*f;fy[j]+=dy*f;}edges.forEach(([i,j])=>{const dx=nodes[j].x-nodes[i].x,dy=nodes[j].y-nodes[i].y,d=Math.max(1,Math.hypot(dx,dy)),f=(d-34)*.004;fx[i]+=dx/d*f;fy[i]+=dy/d*f;fx[j]-=dx/d*f;fy[j]-=dy/d*f;});nodes.forEach((n,i)=>{n.x=(n.x+fx[i])*.995;n.y=(n.y+fy[i])*.995;});}return{nodes,edges};},[sample,selected]);
    const projected=useMemo(()=>{const rad=rotation*Math.PI/180,pts=graph.nodes.map(n=>{const rx=n.x*Math.cos(rad)-n.z*Math.sin(rad),z=n.x*Math.sin(rad)+n.z*Math.cos(rad);return{...n,px:rx,py:n.y,z:mode==='3d'?z:0};}),xs=pts.map(n=>n.px),ys=pts.map(n=>n.py),loX=Math.min(...xs),hiX=Math.max(...xs),loY=Math.min(...ys),hiY=Math.max(...ys);return pts.map(n=>({...n,left:5+(n.px-loX)/Math.max(1,hiX-loX)*90,top:5+(n.py-loY)/Math.max(1,hiY-loY)*90}));},[graph,mode,rotation]);
    const toggle=(k:ClusterKey)=>setSelected(s=>s.includes(k)?(s.length>1?s.filter(x=>x!==k):s):[...s,k]);return <div className="explore"><div className="exploreTabs"><button className={panel==='walk'?'active':''} onClick={()=>setPanel('walk')}>关系漫游</button><button className={panel==='metrics'?'active':''} onClick={()=>setPanel('metrics')}>聚类指标 · {selected.length}</button></div>{panel==='metrics'?<div className="clusterConfig"><header><div><b>决定“相似”的属性</b><span>数值先标准化，类别集合按稳定哈希向量比较；改动后力图立即重算。</span></div><button onClick={()=>setSelected(defaultCluster)}>恢复推荐组合</button></header>{[...new Set(clusterOptions.map(x=>x[2]))].map(group=><section key={group}><h3>{group}</h3><div>{clusterOptions.filter(x=>x[2]===group).map(([k,n])=><button className={selected.includes(k)?'active':''} onClick={()=>toggle(k)} key={k}><i/>{n}</button>)}</div></section>)}</div>:<><div className="exploreBar"><div><button className={mode==='2d'?'active':''} onClick={()=>setMode('2d')}>二维</button><button className={mode==='3d'?'active':''} onClick={()=>setMode('3d')}>三维</button></div>{mode==='3d'&&<label>旋转视角 <input type="range" min="-70" max="70" value={rotation} onChange={e=>setRotation(+e.target.value)}/></label>}<span>{sample.length} 个节点 · 每张连接 3 个最近邻</span></div><div className={'forceWorld '+mode}><svg>{graph.edges.map(([i,j],k)=><line key={k} x1={`${projected[i]?.left}%`} y1={`${projected[i]?.top}%`} x2={`${projected[j]?.left}%`} y2={`${projected[j]?.top}%`}/>)}</svg>{projected.map(n=>{const active=focus?.id===n.a.id,scale=mode==='3d'?Math.max(.62,1+n.z/260):1;return <button className={active?'active':''} style={{left:`${n.left}%`,top:`${n.top}%`,transform:`translate(-50%,-50%) scale(${active?scale*1.45:scale})`,zIndex:Math.round(n.z+200),opacity:mode==='3d'?Math.max(.48,.78+n.z/240):1}} onClick={()=>setFocus(n.a)} onDoubleClick={()=>open(n.a)} key={n.a.id}><CoverImage src={n.a.cover} alt=""/><b>{n.a.title}</b></button>})}{focus&&<aside><button onClick={()=>setFocus(null)}>×</button><CoverImage src={focus.cover} alt=""/><small>{focus.year} · {focus.genres.slice(0,2).join(' / ')}</small><h2>{focus.title}</h2><h3>{focus.artist}</h3><p>{focus.descriptors.slice(0,6).join(' · ')}</p><button onClick={()=>open(focus)}>打开专辑档案 →</button></aside>}</div></>}</div>;
}
const visualBasketDefs: [
    string,
    string,
    (a: Album) => boolean
][] = [['多色碰撞', '#f4bd35', a => (a.visual.hueDiversity || 0) >= 3], ['红色主题', '#ef5548', a => hue(a) < 18 || hue(a) >= 342], ['橙黄主题', '#e9b72f', a => hue(a) >= 18 && hue(a) < 60], ['绿色主题', '#48b878', a => hue(a) >= 60 && hue(a) < 165], ['蓝色主题', '#4d7de0', a => hue(a) >= 165 && hue(a) < 255], ['紫粉主题', '#b868c7', a => hue(a) >= 255 && hue(a) < 342], ['高密度', '#7256b8', a => a.visual.detail >= 18], ['极简留白', '#dedbd0', a => a.visual.detail < 4 && a.visual.brightness > 55], ['感知低饱和', '#a8a69e', a => a.visual.saturation < 18], ['鲜明主色', '#fa725b', a => accent(a).s >= 62 && accent(a).weight >= .04], ['深色封面', '#282b35', a => a.visual.darkRatio > 55], ['明亮封面', '#f5d96b', a => a.visual.lightRatio > 30], ['高对称', '#65baa3', a => a.visual.symmetry > 82], ['强反差', '#ff765f', a=>a.visual.contrast>68], ['柔和低反差','#9cbad0',a=>a.visual.contrast<28], ['高视觉熵','#795bd0',a=>a.visual.entropy>72], ['暖色倾向','#e99b44',a=>a.visual.warmth>64], ['冷色倾向','#55a9dc',a=>a.visual.warmth<42], ['暗底亮点','#32445e',a=>a.visual.darkRatio>45&&(a.visual.lightRatio>12||accent(a).s>58)]];
const hasWords=(a:Album,words:string[])=>[...a.genres,...a.descriptors].some(x=>words.some(w=>x.toLowerCase().includes(w)));
const semanticBasketDefs: typeof visualBasketDefs=[['氛围与梦境','#9b86d7',a=>hasWords(a,['atmospheric','dream','ethereal','ambient'])],['躁动与侵略','#e75b4f',a=>hasWords(a,['aggressive','noisy','energetic','chaotic'])],['忧郁与内省','#6688b8',a=>hasWords(a,['melancholic','introspective','lonely','sad'])],['明亮与欢快','#f0c744',a=>hasWords(a,['uplifting','happy','playful','optimistic'])],['黑暗与不祥','#3f4354',a=>hasWords(a,['dark','ominous','nocturnal','cold'])],['实验与抽象','#6f55bd',a=>hasWords(a,['experimental','abstract','avant-garde','complex'])],['叙事与诗意','#d47ba5',a=>hasWords(a,['poetic','concept album','storytelling','literary'])],['灵性与冥想','#58aa91',a=>hasWords(a,['spiritual','meditative','hypnotic','ritualistic'])],['未来与机械','#4d9ec4',a=>hasWords(a,['futuristic','mechanical','sci-fi','cyberpunk'])],['复古与怀旧','#c58d59',a=>hasWords(a,['nostalgic','retro','vintage','sentimental'])],['迷幻感','#b16fcd',a=>hasWords(a,['psychedelic','surreal','trippy'])],['极繁主义','#ed7659',a=>hasWords(a,['maximalist','dense','wall of sound'])]];
const combinedBasketDefs: typeof visualBasketDefs=[['霓虹未来','#5c83ef',a=>accent(a).s>58&&hasWords(a,['futuristic','electronic','sci-fi','cyberpunk'])],['幽暗氛围','#455074',a=>a.visual.darkRatio>45&&hasWords(a,['atmospheric','dark','nocturnal','ominous'])],['明亮治愈','#e8c83e',a=>a.visual.brightness>58&&hasWords(a,['uplifting','happy','warm','summer'])],['极简冥想','#77b7a0',a=>a.visual.detail<8&&hasWords(a,['minimal','meditative','ambient','sparse'])],['多彩迷幻','#b16fcd',a=>(a.visual.hueDiversity||0)>=2&&hasWords(a,['psychedelic','surreal','trippy'])],['黑白内省','#71819b',a=>a.visual.saturation<24&&hasWords(a,['introspective','melancholic','lonely'])],['高密度实验','#7354bd',a=>a.visual.detail>17&&hasWords(a,['experimental','complex','avant-garde','chaotic'])],['暖色怀旧','#d98b51',a=>a.visual.warmth>62&&hasWords(a,['nostalgic','retro','sentimental'])],['冷峻机械','#4b9db5',a=>a.visual.warmth<42&&hasWords(a,['mechanical','industrial','cold'])],['强烈躁动','#e85749',a=>a.visual.contrast>62&&hasWords(a,['aggressive','energetic','noisy'])]];
function BasketView(props:{data:Album[];open:(a:Album)=>void;sorts:SortKey[];setSorts:(sorts:SortKey[])=>void}){const [active,setActive]=useState(0),jump=(i:number)=>{setActive(i);document.querySelectorAll<HTMLElement>('.basketPanel, .basketPage>h2')[i]?.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'})};return <div className="basketPage"><nav className="basketDirectory" aria-label="主题篮子章节">{['视觉篮子','语义篮子','综合篮子','网格目录'].map((label,i)=><button className={active===i?'active':''} onClick={()=>jump(i)} key={label}>{label}</button>)}</nav><Baskets {...props}/></div>}
function Baskets({ data, open, sorts, setSorts }: {
    data: Album[];
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { const [s, setS] = useState<string[]>([]), [m, setM] = useState<Mode>('all'), allDefs=[...visualBasketDefs,...semanticBasketDefs,...combinedBasketDefs], active = allDefs.filter(x => s.includes(x[0])), result = data.filter(a => !s.length || (m === 'all' ? active.every(x => x[2](a)) : active.some(x => x[2](a)))), toggle = (n: string) => setS(s.includes(n) ? s.filter(x => x !== n) : [...s, n]); const panel=(title:string,note:string,defs:typeof visualBasketDefs)=><section className="basketPanel"><header><h2>{title}</h2><p>{note}</p></header><div className="baskets">{defs.map(d=>[...d,data.filter(d[2]).length] as const).sort((a,b)=>b[3]-a[3]).map(([n,,f,total]) => { const a = data.filter(f), selected = s.includes(n); return <article role="button" tabIndex={0} aria-pressed={selected} aria-label={`${n} · ${total} 张专辑`} className={selected ? 'active' : ''} onClick={() => toggle(n)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(n); } }} key={n}><header><b>{n}</b><span>{total}<em>张专辑</em></span></header><div>{a.slice(0, 48).map(x => <button className="basketAlbum" key={x.id} onClick={e => { e.stopPropagation(); open(x); }} aria-label={`查看 ${x.title}`}><CoverImage src={x.cover} alt=""/></button>)}</div></article>; })}</div></section>; return <><div className="tagTools basketTools"><button className={m === 'all' ? 'active' : ''} onClick={() => setM('all')}>交集 · 全部满足</button><button className={m === 'any' ? 'active' : ''} onClick={() => setM('any')}>并集 · 满足任一</button><button onClick={() => setS([])}>清空已选</button><span>三组篮子共用 · 已选 {s.length}</span></div>{panel('01 · 视觉显著类型','由色相、明暗、饱和度、纹理密度、视觉熵、冷暖与对称性直接提取。',visualBasketDefs)}{panel('02 · 流派 / 标签语义','从流派与描述词中归并情绪、叙事、时代感和审美倾向。',semanticBasketDefs)}{panel('03 · 视觉 × 语义','将封面信号与音乐语义交叉，形成更具体的复合主题。',combinedBasketDefs)}<h2>组合结果 · {result.length} 张</h2><Grid data={result} open={open} sorts={sorts} setSorts={setSorts}/></>; }
function Grid({ data, open, sorts, setSorts }: {
    data: Album[];
    open: (a: Album) => void;
    sorts: SortKey[];
    setSorts: (sorts: SortKey[]) => void;
}) { const opts: [
    SortKey,
    string
][] = [['year', '年份'], ['userRating', '个人评分'], ['communityRating', '社群评分'], ['ratingCount', '评分人数'], ['title', '标题'], ['hue', '主题色相']]; const sorted = useMemo(() => [...data].sort((a, b) => { for (const k of sorts) {
    const av = k === 'hue' ? hue(a) : a[k], bv = k === 'hue' ? hue(b) : b[k];
    const d = av === null || bv === null ? Number(av === null) - Number(bv === null) :
        typeof av === 'string' ? av.localeCompare(String(bv)) : Number(bv) - av;
    if (d)
        return d;
} return 0; }), [data, sorts]), [sortOpen,setSortOpen]=useState(true); return <><div className={`sorter ${sortOpen?'open':'collapsed'}`}><button className="sorterToggle" aria-expanded={sortOpen} onClick={()=>setSortOpen(v=>!v)}><b>排序优先级</b><span aria-hidden="true">{sortOpen?'−':'＋'}</span></button><div className="sorterOptions">{opts.map(([k, n]) => <button className={sorts.includes(k) ? 'active' : ''} onClick={() => setSorts(sorts.includes(k) ? sorts.filter(x => x !== k) : [...sorts, k])} key={k}>{sorts.includes(k) ? `${sorts.indexOf(k) + 1} · ` : ''}{n}</button>)}<button className="sortClear" onClick={() => setSorts([])}>清除排序 ×</button></div></div><div className="grid">{sorted.map(a => <button onClick={() => open(a)} key={a.id}><span className="albumCover"><CoverImage src={a.cover} alt={a.hasCover === false ? '暂无封面' : ''} loading="lazy"/></span><div className="albumLine"><b>{a.title}</b><span className="personalScore" aria-label={a.userRating === null ? '暂无个人评分' : '个人评分：' + a.userRating}>{a.userRating ?? '—'}</span></div><span>{a.artist}</span><span>{a.year}</span></button>)}</div></>; }
function formatDate(a: Album) { if (!a.releaseDate)
    return a.year ? String(a.year) : '日期未知';
    if (!/\d{4}-\d{2}-\d{2}|\b\d{1,2}\s+[a-z]+\s+\d{4}\b/i.test(a.releaseDate)) return a.releaseDate;
    const d = new Date(a.releaseDate); return Number.isNaN(d.getTime()) ? a.releaseDate : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
export function Detail({ a, close }: { a: Album; close: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const node = dialog.current;
        if (!node) return;
        node.showModal();
        return () => { node.close(); };
    }, []);

    const source = a.communitySource === 'rym' ? 'RYM' : a.communitySource === 'douban' ? '豆瓣' : '社群';
    const yearRank = (a.ranks ?? []).find(rank => rank.scope === 'year');
    const overall = (a.ranks ?? []).find(rank => rank.scope === 'overall');
    const coverLabel = a.hasCover === false ? '暂无封面' : a.title + ' · 专辑封面';

    return <dialog ref={dialog} className="archiveDialog" aria-labelledby="album-detail-title" data-ambient-detail=""
        onCancel={event => { event.preventDefault(); close(); }}
        onClick={event => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right ||
                event.clientY < bounds.top || event.clientY > bounds.bottom) close();
        }}>
        <article className="archiveDetail">
            <button className="detailClose archiveControl" aria-label="关闭专辑详情" onClick={close}>×</button>
            <div className="detailArt">
                <CoverImage src={a.cover} alt={coverLabel}/>
                <div className="palette" aria-hidden="true">
                    {a.visual.palette.map((color, i) => <i key={i} style={{ background: color.hex, flex: paletteDisplayWeight(color.weight) }}/>)}
                </div>
            </div>
            <div className="detailCopy">
                <small>{formatDate(a)} · {a.releaseType} · {a.language || '无语言信息'}</small>
                <h1 id="album-detail-title">{a.title}</h1>
                <h3>{a.artist}</h3>
                <div className="scores">
                    <span><b>{a.userRating ?? '—'}</b>个人评分 / 10</span>
                    <span><b>{a.communityRating ?? '—'}</b>{source}评分 / 10</span>
                    <span><b>{a.ratingCount?.toLocaleString() ?? '—'}</b>评分人数</span>
                    <span><b>{a.trackCount ?? '—'}</b>曲目</span>
                    <span><b>{a.durationSeconds ? Math.round(a.durationSeconds / 60) : '—'}</b>分钟</span>
                    <span><b>{yearRank ? `#${yearRank.position}` : '—'} / {overall ? `#${overall.position}` : '—'}</b>年度 / 历史排名</span>
                </div>
                <h4>流派 · {a.genres.length}</h4>
                <p className="pills">{a.genres.map(genre => <i key={genre}>{genre}</i>)}</p>
                <h4>语义标签 · {a.descriptors.length}</h4>
                <p className="pills">{a.descriptors.map(tag => <i key={tag}>{tag}</i>)}</p>
                {a.hasCover !== false && <>
                    <h4>视觉指标</h4>
                    <div className="metricBars">
                        {metrics.slice(0, 8).map(metric => <span key={metric}>{names[metric]}
                            <i><b style={{ width: `${value(a, metric)}%` }}/></i><em>{value(a, metric).toFixed(1)}</em>
                        </span>)}
                    </div>
                </>}
                {a.links?.rym && <a href={a.links.rym} target="_blank" rel="noreferrer">在 RYM 查看 ↗</a>}
                {a.links?.douban && <a href={a.links.douban} target="_blank" rel="noreferrer">在豆瓣查看 ↗</a>}
                {Boolean(a.listening?.length) && <>
                    <h4>聆听记录</h4>
                    <ul>{a.listening?.map(event => <li key={event.id}>
                        {event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}
                    </li>)}</ul>
                </>}
            </div>
        </article>
    </dialog>;
}
