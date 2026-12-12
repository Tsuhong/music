'use client';

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import CoverImage from '@/components/common/cover-image';
import type { Album } from './album-lab-v2';
import type { GenreTaxonomy } from '../../../shared/utils/genre-taxonomy.mjs';
import { listeningDomain, formatDay, type DateRange } from '../../../shared/utils/listening-timeline.mjs';
import { mergeStyleMoments, type StyleEdit, type StyleMoment } from '../../../shared/utils/style-moments.mjs';
import {
  categoryScope, evolutionIndex, familyMomentLabels, familyStyleMoments, otherCategory, recordedListening, releaseRecords, unknownCategory, unknownKey,
  type Category, type Dimension, type Measure,
} from '../../../shared/utils/time-evolution.mjs';
import { EvolutionChart } from './time-evolution-chart';
import { BandStatistics, percent, type BandDetails } from './liquid-strata';
import { rangeLabel } from './time-evolution-navigator';
import './liquid-strata.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const dimensions = { family: '流派家族', genre: '具體流派', descriptor: '語義標籤' } as const;
const scales = { linear: '線性', log: '對數' } as const;
const momentTypes = { dominant: '主導家族', emerging: '佔比上升', shift: '風格轉向', discovery: '首次記錄', diversity: '多樣性高峰', manual: '手動紀事' };
const momentPriorities = { dominant: 0, emerging: 1, shift: 4, discovery: 0.5, diversity: 2, manual: 3 };

function usePublicData<T>(filename: string) {
  const [value, setValue] = useState<T | 'unavailable' | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`${basePath}/data/${filename}`, { signal: abort.signal }).then(response => {
      if (!response.ok) throw new Error(`Failed to read ${filename}`);
      return response.json() as Promise<T>;
    }).then(setValue).catch(() => { if (!abort.signal.aborted) setValue('unavailable'); });
    return () => abort.abort();
  }, [filename]);
  return value;
}

function ControlPopover({ label, children }: { label: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  function close() {
    setExpanded(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!expanded) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) setExpanded(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [expanded]);
  return <div className="evolutionPopoverAnchor" ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && expanded) { event.stopPropagation(); close(); }
  }}>
    <button ref={trigger} aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={() => setExpanded(value => !value)}>{label}</button>
    {expanded && <section id={id} aria-label={label} className="evolutionPopover">
      <div className="evolutionPanelHeading"><strong>{label}</strong><button onClick={close}>完成</button></div>
      {children}
    </section>}
  </div>;
}

function CategoryPicker({ options, groups, selected, change, defaults, all }: {
  options: Category[]; groups: Category[]; selected: Set<string>; change: (ids: string[]) => void; defaults: string[]; all: boolean;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);
  const term = query.trim().normalize('NFC').toLowerCase();
  const visible = options.filter(item => (!group || item.parents.includes(group)) &&
    [item.label, ...item.aliases].some(name => name.normalize('NFC').toLowerCase().includes(term)));
  return <>
    <input ref={search} type="search" placeholder="搜尋分類" aria-label="搜尋分類" value={query} onChange={event => setQuery(event.target.value)}/>
    {groups.length > 0 && <label className="evolutionPickerGroup">按家族瀏覽
      <select value={group} onChange={event => setGroup(event.target.value)}><option value="">全部流派家族</option>
        {groups.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </label>}
    <div className="evolutionPickerActions">
      {all && <button onClick={() => change(options.map(item => item.key))}>全選</button>}
      <button onClick={() => change([])}>清空</button><button onClick={() => change(defaults)}>恢復預設</button>
      <span aria-live="polite">已選 {selected.size}</span>
    </div>
    <ul className="evolutionPickerList">{visible.map(item => <li key={item.key}>
      <label><input type="checkbox" checked={selected.has(item.key)} onChange={event => change(event.target.checked
        ? [...selected, item.key] : [...selected].filter(key => key !== item.key))}/>
        <Swatch category={item}/><span>{item.label}</span><small>{item.count}</small>
      </label>
    </li>)}</ul>
    {!visible.length && <p role="status">沒有符合的分類。</p>}
  </>;
}

function Swatch({ category }: { category: Category }) {
  return <i className="evolutionSwatch" style={{ backgroundColor: category.color }} aria-hidden="true"/>;
}

function FloatingDetail({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const dismiss = () => { ref.current?.close(); close(); };
  return <dialog className="evolutionDetail" ref={ref} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); dismiss(); }} onClick={event => {
      if (event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dismiss();
    }}>
    <header className="evolutionPanelHeading"><h3 id={titleId}>{title}</h3><button autoFocus onClick={dismiss}>關閉</button></header>
    {children}
  </dialog>;
}

function RelatedAlbums({ ids, albums, open }: { ids: string[]; albums: Map<string, Album>; open: (album: Album) => void }) {
  const [query, search] = useState('');
  const [limit, setLimit] = useState(24);
  const term = query.trim().toLowerCase();
  const matches = ids.flatMap(id => {
    const album = albums.get(id);
    return album && `${album.title} ${album.artist ?? ''}`.toLowerCase().includes(term) ? [album] : [];
  });
  if (!ids.length) return null;
  return <div className="evolutionRelated">
    {ids.length > 24 && <input type="search" value={query} aria-label="搜尋相關唱片" placeholder="搜尋相關唱片"
      onChange={event => { search(event.target.value); setLimit(24); }}/>}
    <ul>{matches.slice(0, limit).map(album => <li key={album.id}>
      <button onClick={() => open(album)} title={album.title}>
        <CoverImage src={album.cover} alt="" loading="lazy"/><span>{album.title}</span>
      </button>
    </li>)}</ul>
    {matches.length > limit && <button onClick={() => setLimit(value => value + 24)}>顯示更多唱片</button>}
    {!matches.length && <p role="status">沒有符合的唱片。</p>}
  </div>;
}

type Detail = { kind: 'band'; info: BandDetails } | { kind: 'moment'; info: StyleMoment };

export default function TimeEvolution({ all, data, open }: { all: Album[]; data: Album[]; open: (album: Album) => void }) {
  const taxonomy = usePublicData<GenreTaxonomy>('genre-taxonomy.json');
  const edits = usePublicData<StyleEdit[]>('style-moments.json');
  const [dimension, setDimension] = useState<Dimension>('family');
  const [composition, setComposition] = useState(false);
  const [scale, setScale] = useState<'log' | 'linear'>('log');
  const [choices, setChoices] = useState<Partial<Record<Dimension, string[]>>>({});
  const [childChoices, setChildChoices] = useState<Record<string, string[]>>({});
  const [family, setFamily] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<Record<string, string | null>>({});
  const [showMoments, setShowMoments] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const index = useMemo(() => taxonomy && taxonomy !== 'unavailable' ? evolutionIndex(all, taxonomy) : null, [all, taxonomy]);
  const familyEntry = index?.options.family.find(item => item.key === family);
  const context = family ?? dimension;
  const measure: Measure = composition ? 'composition' : scale;
  const { options, defaults } = useMemo(() => {
    const options = (family ? index?.children.get(family) : index?.options[dimension]) ?? [];
    const initial = family ? options : dimension === 'family' ? options.filter(item => item.count > 0) : dimension === 'genre'
      ? [...options].sort((a, b) => b.count - a.count).slice(0, 6) : [];
    return { options, defaults: initial.map(item => item.key) };
  }, [index, dimension, family]);
  const series = useMemo(() => {
    const choice = new Set((family ? childChoices[family] : choices[dimension]) ?? defaults);
    const selected = new Set(options.filter(item => choice.has(item.key)).map(item => item.key));
    const visible = options.filter(item => selected.has(item.key) && (!composition || item.key !== unknownKey));
    return { selected, visible: composition && selected.size ? [...visible, otherCategory, ...(!family ? [unknownCategory] : [])] : visible };
  }, [options, defaults, family, choices, childChoices, dimension, composition]);
  const categories = useMemo(() => index ? categoryScope(index, dimension, family) : () => [], [index, dimension, family]);
  const albums = useMemo(() => new Map(all.map(album => [album.id, album])), [all]);
  const activeIds = useMemo(() => new Set(data.map(album => album.id)), [data]);
  const allReleases = useMemo(() => releaseRecords(all), [all]);
  const allListening = useMemo(() => recordedListening(all), [all]);
  const listeningCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { albumId } of allListening) counts.set(albumId, (counts.get(albumId) ?? 0) + 1);
    return counts;
  }, [allListening]);
  const releaseDomain = useMemo(() => listeningDomain(allReleases), [allReleases]);
  const listenDomain = useMemo(() => listeningDomain(allListening), [allListening]);
  const release = useMemo(() => ({ kind: 'release' as const, records: allReleases.filter(row => activeIds.has(row.albumId) && (!family || categories(row.albumId).length)) }), [allReleases, activeIds, family, categories]);
  const listening = useMemo(() => ({ kind: 'listening' as const, archive: allListening,
    records: allListening.filter(row => activeIds.has(row.albumId) && (!family || categories(row.albumId).length)) }), [allListening, activeIds, family, categories]);
  const missingRelease = useMemo(() => {
    const dated = new Set(allReleases.map(row => row.albumId));
    return data.filter(album => (!family || categories(album.id).length) && !dated.has(album.id)).length;
  }, [allReleases, data, family, categories]);
  const missingListening = useMemo(() => {
    return data.filter(album => (!family || categories(album.id).length) && !listeningCounts.has(album.id)).length;
  }, [listeningCounts, data, family, categories]);

  const momentLabels = useMemo(() => index ? familyMomentLabels(index) : new Map<string, string>(), [index]);
  const moments = useMemo(() => {
    if (edits === null) return [];
    const manual = Array.isArray(edits) ? edits : [];
    if (!index) return mergeStyleMoments([], manual);
    const targets = manual.flatMap(edit => edit.targetId && !edit.hidden ? [edit.targetId] : []);
    return mergeStyleMoments(familyStyleMoments(allListening, index, undefined, targets), manual);
  }, [edits, index, allListening]);

  function select(ids: string[]) {
    if (family) setChildChoices(value => ({ ...value, [family]: ids }));
    else setChoices(value => ({ ...value, [dimension]: ids }));
  }
  function drill(id: string) {
    if (index?.children.get(id)?.length) setFamily(id);
  }
  function chronicle(window: DateRange) {
    if (!showMoments) return { onMarker: () => {} };
    const visible = moments.filter(moment => moment.start < window.end && moment.end > window.start);
    const onMarker = (id: string) => {
      const info = visible.find(moment => moment.id === id);
      if (info) setDetail({ kind: 'moment', info });
    };
    return {
      onMarker,
      markers: visible.map(event => ({
        id: event.id, title: event.title, active: detail?.kind === 'moment' && event.id === detail.info.id,
        at: (Math.max(event.start, window.start) + Math.min(event.end, window.end)) / 2,
        span: Math.log1p(event.end - event.start) / Math.max(1, Math.log1p(window.end - window.start)),
        priority: momentPriorities[event.type] + (event.metrics.jsd ?? 0),
      })),
      list: visible.length > 0 && <details className="momentList"><summary>聆聽紀事 · {visible.length}</summary>
        <p>自動紀事採用完整聆聽檔案與流派家族的分數計權構成。</p>
        <ul>{visible.map(event => <li key={event.id}><button onClick={() => onMarker(event.id)}>
          {formatDay(event.start)} · {event.title}</button></li>)}</ul>
      </details>,
    };
  }
  const highlight = series.visible.some(item => item.key === highlights[context]) ? highlights[context] : null;
  const props = { categories, series: series.visible, measure, family: Boolean(family), highlight, onDetails: (info: BandDetails) => setDetail({ kind: 'band', info }) };
  const canDrill = (key: string) => dimension === 'family' && !family && Boolean(index?.children.get(key)?.length);

  return <div className="timelinePage evolutionPage">
    <div className="evolutionControls" role="group" aria-label="時間演化設定">
      <div className="evolutionControlRow">
        <div role="group" aria-label="分類維度"><span>分類維度</span>{(Object.keys(dimensions) as Dimension[]).map(key =>
          <button key={key} aria-pressed={dimension === key} onClick={() => {
            if (dimension !== key) { setDimension(key); setFamily(null); }
          }}>{dimensions[key]}</button>)}</div>
        <div role="group" aria-label="統計方式"><span>統計方式</span>
          <button aria-pressed={!composition} onClick={() => setComposition(false)}>數量</button>
          <button aria-pressed={composition} onClick={() => setComposition(true)}>構成</button>
        </div>
        {!composition && <div role="group" aria-label="數量尺度"><span>尺度</span>{(['linear', 'log'] as const).map(key =>
          <button key={key} aria-pressed={scale === key} onClick={() => setScale(key)}>{scales[key]}</button>)}</div>}
        <div className="evolutionActions">
          <ControlPopover label="選擇分類"><CategoryPicker key={context} options={options} selected={series.selected} change={select}
            groups={dimension === 'genre' && !family ? (index?.options.family.filter(item => item.key !== unknownKey && item.count > 0) ?? []) : []}
            defaults={defaults} all={dimension === 'family' && !family}/></ControlPopover>
          <ControlPopover label="顯示設定">
            <label className="evolutionSetting"><input type="checkbox" checked={showMoments} onChange={event => setShowMoments(event.target.checked)}/>顯示聆聽紀事</label>
          </ControlPopover>
        </div>
      </div>
      {familyEntry && <nav className="evolutionCrumb" aria-label="流派家族鑽取路徑"><button onClick={() => setFamily(null)}>全部流派家族</button>
        <span aria-hidden="true">→</span><span aria-current="location">{familyEntry.label}</span></nav>}
      {composition && <p className="evolutionMeasure">{family ? '家族內分數計權構成' : '分數計權構成'} · 每條記錄的權重平均分配給其分類。</p>}
      {series.visible.length > 0 && <ul className="evolutionLegend" aria-label="共用分類圖例">{series.visible.map(item => <li key={item.key}>
        <button aria-pressed={highlight === item.key} onClick={() => setHighlights(value => ({ ...value, [context]: value[context] === item.key ? null : item.key }))}
          onDoubleClick={canDrill(item.key) ? () => drill(item.key) : undefined}>
          <Swatch category={item}/>{item.label}
        </button>
        {canDrill(item.key) && <button className="evolutionLegendAction" aria-label={`展開具體流派 · ${item.label}`} title="展開具體流派" onClick={() => drill(item.key)}>↳</button>}
        {dimension === 'descriptor' && series.selected.has(item.key) && <button className="evolutionLegendAction" aria-label={`移除 ${item.label}`}
          onClick={() => select([...series.selected].filter(key => key !== item.key))}>×</button>}
      </li>)}</ul>}
    </div>
    {taxonomy === 'unavailable' && <p role="status">無法讀取流派分類資料。</p>}
    <section className="evolutionChart" aria-labelledby="release-evolution-heading">
      <header className="strataHeading"><h2 id="release-evolution-heading" data-heading="section">音樂年代演化</h2>
        <p>以唱片發行時間為橫軸{missingRelease > 0 && ` · ${missingRelease} 張唱片缺少有效發行年份`}</p>
      </header>
      {index && releaseDomain ? <EvolutionChart source={release} domain={releaseDomain} {...props}/> :
        <p className="evolutionEmpty" role="status">{!taxonomy ? '正在讀取分類資料…' : !releaseDomain ? '沒有有效的唱片發行年份。' : '分類資料暫時無法使用。'}</p>}
    </section>
    <section className="evolutionChart" aria-labelledby="listening-evolution-heading">
      <header className="strataHeading"><h2 id="listening-evolution-heading" data-heading="section">個人聆聽演化</h2>
        <p>以個人聆聽時間為橫軸{missingListening > 0 && ` · ${missingListening} 張唱片缺少有效聆聽日期`}</p>
      </header>
      {index && listenDomain ? <EvolutionChart source={listening} domain={listenDomain} {...props} chronicle={chronicle}/> :
        <p className="evolutionEmpty" role="status">{!taxonomy ? '正在讀取分類資料…' : !listenDomain ? '沒有有效的個人聆聽日期。' : '分類資料暫時無法使用。'}</p>}
      {edits === 'unavailable' && <p role="status">無法讀取手動聆聽紀事。</p>}
    </section>
    {detail && <FloatingDetail title={detail.kind === 'band' ? detail.info.category.label : detail.info.title} close={() => setDetail(null)}>
        {detail.kind === 'band' ? <div className="evolutionStatistics"><BandStatistics detail={detail.info}/>
          {!detail.info.listening && <span>這些唱片共有 {detail.info.value.albumIds.reduce((sum, id) => sum + (listeningCounts.get(id) ?? 0), 0)} 條有效聆聽記錄</span>}
          {canDrill(detail.info.category.key) && <button onClick={() => { drill(detail.info.category.key); setDetail(null); }}>展開具體流派</button>}
        </div> : <div className="evolutionStatistics">
          <span>{detail.info.source === 'manual' ? '手動紀事' : momentTypes[detail.info.type]} · {rangeLabel(detail.info)}</span>
          {detail.info.source === 'manual' && detail.info.categories.length > 0 && <span>{detail.info.categories.map(key => momentLabels.get(key) ?? key).join('、')}</span>}
          {detail.info.note && <p>{detail.info.note}</p>}
          {detail.info.metrics.maxIncrease !== undefined && <span>最大增幅 {(detail.info.metrics.maxIncrease * 100).toFixed(1)} 個百分點</span>}
          {detail.info.metrics.matchingEvents !== undefined && <span>當天有 {detail.info.metrics.matchingEvents} 條相關聆聽記錄</span>}
          {detail.info.metrics.jsd !== undefined && <span>Jensen–Shannon 散度 {detail.info.metrics.jsd.toFixed(3)}</span>}
          {detail.info.metrics.entropy !== undefined && <span>Shannon 熵 {detail.info.metrics.entropy.toFixed(2)} bit · 比較 {detail.info.metrics.comparedMonths} 個月</span>}
          {detail.info.evidence.length > 0 && <ul>{detail.info.evidence.map(item => <li key={item.start}>
            {rangeLabel(item)} · {item.count} 條聆聽記錄
            {Object.entries(item.shares).map(([key, share]) => <span key={key}> · {momentLabels.get(key) ?? key} {percent(share)}</span>)}
          </li>)}</ul>}
        </div>}
        <RelatedAlbums ids={detail.kind === 'band' ? detail.info.value.albumIds : detail.info.albumIds} albums={albums}
          open={album => { setDetail(null); open(album); }}/>
    </FloatingDetail>}
  </div>;
}
