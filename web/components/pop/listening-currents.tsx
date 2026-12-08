'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Album } from './album-lab-v2';
import { AlbumCovers, LiquidStrata, mineralColor, type PlotTick } from './liquid-strata';
import {
  aggregateListening, dateBuckets, formatDay, grainFor, listeningDomain, listeningEvents, panWindow,
  recentYear, resizeWindow, timelineSeries, zoomWindow
} from '../../../shared/utils/listening-timeline.mjs';
import { streamScale } from '../../../shared/utils/liquid-strata.mjs';
import { analyzeStyleMoments, mergeStyleMoments, type StyleEdit } from '../../../shared/utils/style-moments.mjs';
import type { CategoryField, DateRange, Grain, ListeningEvent } from '../../../shared/utils/listening-timeline.mjs';
import './liquid-strata.css';

type CategoryOptions = [string, number][];
type ChartData = {
  data: Album[];
  genres: CategoryOptions;
  tags: CategoryOptions;
  open: (album: Album) => void;
};

const grainNames: Record<Grain, string> = { day: '日', week: '周', month: '月', quarter: '季度', year: '年' };
const momentTypes = { dominant: '主导流派', emerging: '新兴兴趣', shift: '风格转向', discovery: '风格探索', diversity: '多样性高峰', manual: '手动标注' };
const momentPriorities = { dominant: 0, emerging: 1, shift: 4, discovery: 0.5, diversity: 2, manual: 3 };
const percent = (share: number) => (share * 100).toLocaleString('zh', { maximumFractionDigits: 1 }) + '%';
const rangeLabel = ({ start, end }: DateRange) => start + 1 === end
  ? formatDay(start) : formatDay(start) + ' 至 ' + formatDay(end - 1);
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function greedyCover(data: Album[], options: CategoryOptions, field: CategoryField) {
  const uncovered = new Set(data.map(a => a.id));
  const keys: string[] = [];
  while (uncovered.size && keys.length < 7) {
    let best = '', gain = 0;
    for (const [key] of options) {
      if (keys.includes(key)) continue;
      const n = data.filter(a => uncovered.has(a.id) && a[field].includes(key)).length;
      if (n > gain) {
        gain = n;
        best = key;
      }
    }
    if (!best || !gain) break;
    keys.push(best);
    data.forEach(a => { if (a[field].includes(best)) uncovered.delete(a.id); });
  }
  return keys;
}

function useCategories(data: Album[], genres: CategoryOptions, tags: CategoryOptions) {
  const [field, setField] = useState<CategoryField>('genres');
  const [keys, setKeys] = useState<string[] | null>(null);
  const [more, setMore] = useState(false);
  const options = field === 'genres' ? genres : tags;
  const defaults = useMemo(() => greedyCover(data, options, field), [data, options, field]);
  const selected = keys ?? defaults;
  return {
    field, selected, options, more, setMore,
    change: (value: CategoryField) => { setField(value); setKeys(null); },
    toggle: (key: string) => setKeys(previous => {
      const current = previous ?? defaults;
      if (current.includes(key)) return current.filter(value => value !== key);
      return [...current.slice(0, 6), key];
    })
  };
}

function CategoryTools({ controls, listening }: { controls: ReturnType<typeof useCategories>; listening?: boolean }) {
  const { field, selected, options, more, setMore, change, toggle } = controls;
  return <div className={listening ? 'currentsCategories' : 'timelineTools'} role="group" aria-label={listening ? '聆听分类' : '发行分类'}>
    <button className={field === 'genres' ? 'active' : ''} aria-pressed={field === 'genres'} onClick={() => change('genres')}>按流派</button>
    <button className={field === 'descriptors' ? 'active' : ''} aria-pressed={field === 'descriptors'} onClick={() => change('descriptors')}>按标签</button>
    {options.slice(0, more ? options.length : 24).map(([key]) => <button key={key} aria-pressed={selected.includes(key)}
      className={selected.includes(key) ? 'picked' : ''} onClick={() => toggle(key)}>
      {selected.includes(key) && <i className="seriesSwatch" style={{ background: mineralColor({ kind: 'category', key, label: key }) }} aria-hidden="true"/>}{key}
    </button>)}
    {options.length > 24 && <button aria-expanded={more} onClick={() => setMore(!more)}>{more ? '收起' : '更多类别 ＋'}</button>}
  </div>;
}

export function ReleaseStrata({ data, genres, tags, open }: ChartData) {
  const controls = useCategories(data, genres, tags);
  const { field, selected } = controls;
  const series = useMemo(() => timelineSeries(selected), [selected]);
  const albums = useMemo(() => new Map(data.map(album => [album.id, album])), [data]);
  const periods = useMemo(() => {
    const byYear = new Map<number, Album[]>();
    for (const album of data) {
      if (!album.year) continue;
      const releases = byYear.get(album.year) ?? [];
      releases.push(album);
      byYear.set(album.year, releases);
    }
    if (!byYear.size) return [];
    const years = [...byYear.keys()];
    const start = Math.min(...years), end = Math.max(...years);
    return Array.from({ length: end - start + 1 }, (_, index) => {
      const year = start + index;
      const releases = byYear.get(year) ?? [];
      return {
        start: year - 0.5, end: year + 0.5, label: year + ' 年',
        values: series.map(({ label }) => {
          const albumIds = releases.filter(album => album[field].includes(label)).map(album => album.id);
          return { count: albumIds.length, albumIds, weight: 0, thickness: Math.log1p(albumIds.length) };
        })
      };
    });
  }, [data, field, series]);
  const ticks = periods.flatMap(({ start, label }, i): PlotTick[] => {
    const year = start + 0.5, major = year % 10 === 0;
    return major || i === 0 || i === periods.length - 1 || periods.length < 10 ? [{ at: year, label: label.slice(0, -2), major }] : [];
  });
  return <section className="timelineChart">
    <header className="timelineNote strataHeading"><h2>Liquid Strata · 液态岩层</h2>
      <p>按发行年份汇总，色带厚度为 log(1 + 专辑数)。一张专辑可计入多个类别。</p></header>
    <CategoryTools controls={controls}/>
    <div className="releaseStrata">
      {!periods.some(period => period.values.some(value => value.count)) ? <p className="strataEmpty" role="status">当前没有可绘制的发行记录。</p> :
        <LiquidStrata label="专辑发行年代演化图" periods={periods} series={series} ticks={ticks}
          domain={{ start: periods[0].start, end: periods[periods.length - 1].end }} scale={streamScale(periods)}
          albums={albums} open={open} transitionKey={field + JSON.stringify(selected)}/>}
    </div>
  </section>;
}

export function ListeningCurrents({ all, data, genres, tags, open }: ChartData & { all: Album[] }) {
  const events = useMemo(() => listeningEvents(all), [all]);
  const domain = useMemo(() => listeningDomain(events), [events]);
  const dataIds = useMemo(() => new Set(data.map(album => album.id)), [data]);
  const filtered = useMemo(() => events.filter(event => dataIds.has(event.albumId)), [events, dataIds]);
  const [edits, setEdits] = useState<StyleEdit[] | 'unavailable' | null>(null);
  useEffect(() => {
    if (!domain) return;
    const abort = new AbortController();
    fetch(basePath + '/data/style-moments.json', { signal: abort.signal }).then(response => {
      if (!response.ok) throw new Error('读取风格标注失败');
      return response.json() as Promise<StyleEdit[]>;
    }).then(setEdits).catch(() => { if (!abort.signal.aborted) setEdits('unavailable'); });
    return () => abort.abort();
  }, [domain]);
  return <section className="timelineChart currentsChart">
    <header className="timelineNote strataHeading"><h2>Listening Currents · 个人聆听风格演化</h2>
      <p>以实际聆听日期为时间轴。拖动平移，Ctrl + 滚轮或 ＋／− 放缩。</p></header>
    {domain ? <CurrentsWindow key={domain.start + ':' + domain.end} domain={domain} events={events} filtered={filtered}
      edits={edits} all={all} data={data} genres={genres} tags={tags} open={open}/> :
      <p className="strataEmpty" role="status">还没有有效的个人聆听日期。</p>}
  </section>;
}

function CurrentsWindow({ domain, events, filtered, edits, all, data, genres, tags, open }: ChartData & {
  domain: DateRange; events: ListeningEvent[]; filtered: ListeningEvent[]; edits: StyleEdit[] | 'unavailable' | null; all: Album[];
}) {
  const [view, setView] = useState(() => {
    const window = recentYear(domain);
    return { window, grain: grainFor(window.end - window.start) };
  });
  const { window, grain } = view;
  const [relative, setRelative] = useState(false);
  const [showMoments, setShowMoments] = useState(true);
  const [selectedMoment, setSelectedMoment] = useState<string | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const dragStart = useRef(window);
  const wheelRemainder = useRef(0);
  const eligible = useMemo(() => {
    const ids = new Set(filtered.map(event => event.albumId));
    return data.filter(album => ids.has(album.id));
  }, [data, filtered]);
  const controls = useCategories(eligible, genres, tags);
  const { selected, field } = controls;
  const albums = useMemo(() => new Map(all.map(album => [album.id, album])), [all]);
  const series = useMemo(() => timelineSeries(selected, relative), [selected, relative]);
  const scope = useMemo(() => dateBuckets(filtered, window, grain), [filtered, grain, window]);
  const periods = useMemo(() => aggregateListening(scope, series, field, relative).map(period => ({
    ...period, label: rangeLabel({ start: period.fullStart, end: period.fullEnd }),
    partial: period.start !== period.fullStart || period.end !== period.fullEnd ? '不完整区间 · 实计 ' + rangeLabel(period) : undefined
  })), [scope, series, field, relative]);
  const scale = useMemo(() => relative ? 1 :
    streamScale(aggregateListening(dateBuckets(filtered, domain, grain), series, field, false)), [domain, filtered, grain, series, field, relative]);
  const automatic = useMemo(() => analyzeStyleMoments(events), [events]);
  const moments = useMemo(() => Array.isArray(edits) ? mergeStyleMoments(automatic, edits) : [], [automatic, edits]);
  const visibleMoments = showMoments ? moments.filter(moment => moment.start < window.end && moment.end > window.start) : [];
  const moment = visibleMoments.find(event => event.id === selectedMoment);
  const markers = visibleMoments.map(event => ({
    id: event.id,
    at: (Math.max(event.start, window.start) + Math.min(event.end, window.end)) / 2,
    title: event.title,
    active: moment?.id === event.id,
    span: Math.log1p(event.end - event.start) / Math.max(1, Math.log1p(window.end - window.start)),
    priority: momentPriorities[event.type] + (event.metrics.jsd ?? 0)
  }));
  const selectMoment = (id: string) => setSelectedMoment(previous => previous === id ? null : id);
  const ticks = periods.map(({ start, fullStart }, index): PlotTick => {
    const [year, month, day] = formatDay(fullStart).split('-');
    const label = grain === 'year' ? year : grain === 'quarter' ? year + ' Q' + Math.ceil(Number(month) / 3) :
      grain === 'month' ? year + '-' + month : month + '-' + day;
    return { at: start, label, major: index === 0 || month === '01' && day === '01' };
  });

  const changeWindow = (transform: (previous: DateRange) => DateRange, resetGrain = false) => {
    setView(current => {
      const next = transform(current.window);
      const grain = grainFor(next.end - next.start, resetGrain ? undefined : current.grain);
      return next.start === current.window.start && next.end === current.window.end && grain === current.grain
        ? current : { window: next, grain };
    });
  };
  const wheel = useEffectEvent((event: WheelEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.width : 1;
    if (event.ctrlKey && event.deltaY) {
      event.preventDefault();
      const anchor = (event.clientX - box.left - 23) / Math.max(1, box.width - 46);
      const factor = Math.exp(Math.min(150, Math.max(-150, event.deltaY * multiplier)) * 0.008);
      changeWindow(previous => zoomWindow(domain, previous, factor, anchor));
    } else if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      event.preventDefault();
      const shift = (window.end - window.start) * event.deltaX * multiplier / Math.max(1, box.width - 46) + wheelRemainder.current;
      const days = Math.trunc(shift);
      wheelRemainder.current = shift - days;
      if (days) changeWindow(previous => panWindow(domain, previous, days));
    }
  });
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const handleWheel = (event: WheelEvent) => wheel(event);
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, []);

  const span = window.end - window.start;
  return <div className="currentsBody">
    <CategoryTools controls={controls} listening/>
    <div className="currentsTools">
      <div role="group" aria-label="聆听统计模式">
        <button aria-pressed={!relative} onClick={() => setRelative(false)}>聆听数量</button>
        <button aria-pressed={relative} onClick={() => setRelative(true)}>风格构成</button>
      </div>
      {Array.isArray(edits) && <button aria-pressed={showMoments} onClick={() => setShowMoments(value => !value)}>
        {showMoments ? '隐藏风格标注' : '显示风格标注'}</button>}
    </div>
    <p className="strataCaption">{relative ? '多类别聆听按 1/m 分配权重，含 Other 与 Unknown。' :
      '厚度为 log(1 + 聆听条数)。一次聆听可计入多个类别。'}</p>
    {relative && <div className="currentsLegend">{series.filter(({ kind }) => kind !== 'category').map(item =>
      <span key={item.key}><i className="seriesSwatch" style={{ background: mineralColor(item) }}/>{item.label}</span>)}</div>}
    <div className="currentsTools timelineNavigation" role="group" aria-label="聆听日期范围">
      <output>{rangeLabel(window)} · 按{grainNames[grain]}</output>
      <div>
        <button onClick={() => changeWindow(() => domain, true)}>查看全部</button>
        <button onClick={() => changeWindow(() => recentYear(domain), true)}>最近一年</button>
        <button aria-label="向较早日期平移" disabled={window.start === domain.start}
          onClick={() => changeWindow(previous => panWindow(domain, previous, -Math.max(1, span / 4)))}>←</button>
        <button aria-label="向较晚日期平移" disabled={window.end === domain.end}
          onClick={() => changeWindow(previous => panWindow(domain, previous, Math.max(1, span / 4)))}>→</button>
        <button aria-label="放大时间轴" disabled={span <= 1}
          onClick={() => changeWindow(previous => zoomWindow(domain, previous, 0.66, 0.5))}>＋</button>
        <button aria-label="缩小时间轴" disabled={span >= domain.end - domain.start}
          onClick={() => changeWindow(previous => zoomWindow(domain, previous, 1.5, 0.5))}>−</button>
      </div>
    </div>
    <div className="currentsPlot">
      {!periods.some(period => period.values.some(value => value.count)) &&
        <p className="currentsEmpty" role="status">{scope.some(period => period.events.length) ? '当前类别没有匹配的聆听记录。' : '当前范围没有匹配的聆听记录。'}</p>}
      <LiquidStrata label="个人聆听风格演化图" periods={periods} series={series} domain={window} ticks={ticks} scale={scale}
        albums={albums} open={open} listening relative={relative} svgRef={ref}
        transitionKey={JSON.stringify([grain, relative, field, selected])} markers={markers} onMarker={selectMoment}
        onDrag={(fraction, reset) => {
          if (reset) dragStart.current = window;
          else changeWindow(() => panWindow(domain, dragStart.current, -fraction * (dragStart.current.end - dragStart.current.start)));
        }}/>
    </div>
    <TimelineNavigator domain={domain} window={window} events={events} changeWindow={changeWindow}/>
    {edits === 'unavailable' && <p className="strataCaption" role="status">风格标注文件读取失败。</p>}
    {moment && <aside className="momentDetails" aria-label="风格标注详情"
      onKeyDown={event => { if (event.key === 'Escape') setSelectedMoment(null); }}>
      <div><span>{momentTypes[moment.type]} · {rangeLabel(moment)}</span>
        <button className="strataClose" aria-label="关闭风格标注详情" onClick={() => setSelectedMoment(null)}>×</button></div>
      <strong>{moment.title}</strong>
      {moment.categories.length > 0 && <p>{moment.categories.join('、')}</p>}
      {moment.note && <p>{moment.note}</p>}
      {moment.metrics.maxIncrease !== undefined && <p>最大增幅 {(moment.metrics.maxIncrease * 100).toFixed(1)} 个百分点</p>}
      {moment.metrics.matchingEvents !== undefined && <p>当天该流派有 {moment.metrics.matchingEvents} 条记录</p>}
      {moment.metrics.jsd !== undefined && <p>Jensen–Shannon 散度 {moment.metrics.jsd.toFixed(3)}</p>}
      {moment.metrics.entropy !== undefined && <p>Shannon 熵 {moment.metrics.entropy.toFixed(2)} bit · 比较 {moment.metrics.comparedMonths} 个月</p>}
      {moment.evidence.length > 0 && <ul>{moment.evidence.map(item => <li key={item.start}>
        {rangeLabel(item)} · {item.count} 条聆听
        {Object.entries(item.shares).map(([genre, share]) => <span key={genre}> · {genre} {percent(share)}</span>)}
      </li>)}</ul>}
      <AlbumCovers ids={moment.albumIds} albums={albums} open={open}/>
    </aside>}
    {visibleMoments.length > 0 && <details className="momentList">
      <summary>当前范围的风格标注 · {visibleMoments.length}</summary>
      <p>按完整聆听档案中的流派与实际事件分析。</p>
      <ul>{visibleMoments.map(event => <li key={event.id}><button aria-expanded={event.id === moment?.id} onClick={() => selectMoment(event.id)}>
        {formatDay(event.start)} · {momentTypes[event.type]} · {event.title}
      </button></li>)}</ul>
    </details>}
  </div>;
}

function TimelineNavigator({ domain, window, events, changeWindow }: {
  domain: DateRange; window: DateRange; events: ListeningEvent[]; changeWindow: (transform: (previous: DateRange) => DateRange) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(400);
  const drag = useRef<{ id: number; x: number; range: DateRange; part: 'start' | 'end' | 'range' } | null>(null);
  const span = domain.end - domain.start;
  const x = (day: number) => (day - domain.start) / span;
  const histogram = useMemo(() => dateBuckets(events, domain, grainFor(domain.end - domain.start)), [events, domain]);
  const max = histogram.reduce((peak, period) => Math.max(peak, period.events.length), 1);
  useEffect(() => {
    if (!ref.current) return;
    const resize = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    resize.observe(ref.current);
    return () => resize.disconnect();
  }, []);
  const outline = histogram.map(bucket => {
    const y = 42 - 35 * Math.log1p(bucket.events.length) / Math.log1p(max);
    return 'V' + y.toFixed(2) + 'H' + (x(bucket.end) * width).toFixed(2);
  }).join('');
  function move(event: PointerEvent<HTMLDivElement>) {
    const pending = drag.current;
    if (!pending || pending.id !== event.pointerId) return;
    const shift = (event.clientX - pending.x) / width * span;
    const { part, range } = pending;
    changeWindow(() => part === 'range' ? panWindow(domain, range, shift) : resizeWindow(domain, range, part, range[part] + shift));
  }
  function keyboard(event: KeyboardEvent, part: 'start' | 'end' | 'range') {
    const directions: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -10, PageUp: 10 };
    const direction = directions[event.key];
    const first = event.key === 'Home', last = event.key === 'End';
    if (!direction && !first && !last) return;
    event.preventDefault();
    const step = event.shiftKey ? Math.max(1, Math.round((window.end - window.start) / 10)) : 1;
    changeWindow(previous => {
      const shift = first ? -span : last ? span : step * direction;
      return part === 'range' ? panWindow(domain, previous, shift) : resizeWindow(domain, previous, part, previous[part] + shift);
    });
  }

  return <div className="timelineNavigator">
    <p>时间导航器 <span>{rangeLabel(domain)}</span></p>
    <div className="navigatorTrack" ref={ref} onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      const part = (event.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part as 'start' | 'end' | 'range' | undefined;
      const box = event.currentTarget.getBoundingClientRect();
      const range = part ? window : panWindow(domain, window, (event.clientX - box.left) / width * span + domain.start - (window.start + window.end) / 2);
      if (!part) changeWindow(() => range);
      drag.current = { id: event.pointerId, x: event.clientX, range, part: part ?? 'range' };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
    onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
      <svg viewBox={'0 0 ' + width + ' 46'} aria-hidden="true"><path d={'M0 42' + outline + 'V42Z'}/></svg>
      <button className="navigatorWindow" data-part="range" style={{ left: x(window.start) * 100 + '%', width: (x(window.end) - x(window.start)) * 100 + '%' }}
        aria-label={'平移选区 ' + rangeLabel(window)} onKeyDown={event => keyboard(event, 'range')}/>
      {(['start', 'end'] as const).map(part => {
        const first = part === 'start';
        const value = first ? window.start : window.end - 1;
        return <button key={part} className={'navigatorHandle ' + part} data-part={part} role="slider"
          style={{ left: x(window[part]) * 100 + '%' }} aria-label={first ? '开始日期' : '结束日期'}
          aria-valuemin={first ? domain.start : window.start} aria-valuemax={first ? window.end - 1 : domain.end - 1}
          aria-valuenow={value} aria-valuetext={formatDay(value)}
          onKeyDown={event => keyboard(event, part)}/>;
      })}
    </div>
  </div>;
}

