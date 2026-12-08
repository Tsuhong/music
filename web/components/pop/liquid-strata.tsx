'use client';

import { useMemo, useRef, useState, useEffect, type PointerEvent, type RefObject } from 'react';
import CoverImage from '@/components/common/cover-image';
import type { Album } from './album-lab-v2';
import { centeredBounds, strataSegments, thicknessAt } from '../../../shared/utils/liquid-strata.mjs';
import type { Series } from '../../../shared/utils/listening-timeline.mjs';
import type { Stratum, StratumSegment } from '../../../shared/utils/liquid-strata.mjs';

const minerals = ['#9CBBDB', '#C4A5C8', '#D5AB94', '#89C5B1', '#ACA4DF', '#D6CB96', '#D496AC'];
const margin = 23;

export function mineralColor(series: Series) {
  if (series.kind === 'other') return '#8295AA';
  if (series.kind === 'unknown') return '#ADA9A3';
  let hash = 2166136261;
  for (const char of series.label) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash ^= hash >>> 13;
  const tone = (hash >>> 0) % (minerals.length * 3);
  const mix = 15 + ((hash >>> 12) % 19);
  const base = minerals[tone % minerals.length];
  return tone < minerals.length ? base : tone < minerals.length * 2
    ? 'color-mix(in srgb, ' + base + ', #d7dfed ' + mix + '%)'
    : 'color-mix(in srgb, ' + base + ', #605973 ' + mix + '%)';
}

export function AlbumCovers({ ids, albums, open }: { ids: string[]; albums: Map<string, Album>; open: (album: Album) => void }) {
  return <div className="strataCovers">{ids.map(id => {
    const album = albums.get(id);
    return album && <button key={id} onClick={() => open(album)} title={album.title} aria-label={'查看专辑 ' + album.title}>
      <CoverImage src={album.cover} alt=""/>
    </button>;
  })}</div>;
}

function paths(segments: StratumSegment[], xAt: (x: number) => number, yAt: (y: number) => number, count: number) {
  if (!segments.length) return [];
  const curves = segments.map(({ x0, x1, controls }) => {
    const dx = (x1 - x0) / 3;
    return {
      x: [x0, x0 + dx, x1 - dx, x1].map(xAt),
      y: [0, 1, 2, 3].map(i => centeredBounds(controls.map(row => row[i])).map(yAt)),
      painted: controls.map(row => row.some(value => value > 0))
    };
  });
  return Array.from({ length: count }, (_, j) => {
    const point = (curve: typeof curves[number], i: number, edge: number) => curve.x[i].toFixed(2) + ',' + curve.y[i][edge].toFixed(2);
    const runs: typeof curves[] = [];
    for (const [i, curve] of curves.entries()) {
      if (!curve.painted[j]) continue;
      if (curves[i - 1]?.painted[j]) runs[runs.length - 1].push(curve);
      else runs.push([curve]);
    }
    return runs.reduce((result, run) => {
      const first = run[0], last = run[run.length - 1];
      const top = 'M' + point(first, 0, j) + run.map(curve => 'C' + [1, 2, 3].map(i => point(curve, i, j)).join(' ')).join('');
      const bottom = 'M' + point(last, 3, j + 1) + [...run].reverse().map(curve => 'C' + [2, 1, 0].map(i => point(curve, i, j + 1)).join(' ')).join('');
      return { fill: result.fill + top + 'L' + bottom.slice(1) + 'Z', outline: result.outline + top + bottom };
    }, { fill: '', outline: '' });
  });
}

export type PlotTick = { at: number; label: string; major?: boolean };
export type PlotMarker = { id: string; at: number; title: string; active: boolean; span: number; priority: number };

type PlotProps = {
  label: string;
  periods: (Stratum & { label: string; partial?: string })[];
  series: Series[];
  domain: { start: number; end: number };
  ticks: PlotTick[];
  scale: number;
  albums: Map<string, Album>;
  open: (album: Album) => void;
  relative?: boolean;
  listening?: boolean;
  transitionKey?: string;
  markers?: PlotMarker[];
  onMarker?: (id: string) => void;
  svgRef?: RefObject<SVGSVGElement | null>;
  onDrag?: (fraction: number, reset: boolean) => void;
};

export function LiquidStrata({ label, periods, series, domain, ticks, scale, albums, open, relative, listening, transitionKey, markers, onMarker, svgRef, onDrag }: PlotProps) {
  const ownRef = useRef<SVGSVGElement>(null);
  const ref = svgRef ?? ownRef;
  const [size, setSize] = useState({ width: 600, height: 350 });
  const [tip, setTip] = useState<{ start: number; end: number; key: string; pinned: boolean; context?: string } | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number; started: boolean } | null>(null);
  const visible = useMemo(() => strataSegments(periods, relative), [periods, relative]);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.max(1, entry.contentRect.width), height: Math.max(1, entry.contentRect.height) }));
    observer.observe(svg);
    return () => observer.disconnect();
  }, [ref]);

  const { width, height } = size, chartWidth = Math.max(1, width - margin * 2);
  const center = (height + (markers ? 23 : 0) - 30) / 2;
  const unit = Math.max(1, height - (markers ? 86 : 64)) / scale;
  const xAt = (x: number) => margin + (x - domain.start) / (domain.end - domain.start) * chartWidth;
  const yAt = (y: number) => center - y * unit;
  const { start, end } = domain;
  const geometry = useMemo(() => paths(visible, x => margin + (x - start) / (end - start) * chartWidth,
    y => center - y * unit, series.length), [visible, start, end, chartWidth, center, unit, series.length]);
  const tickGap = width <= 460 ? 67 : 83;
  const tickLabels: PlotTick[] = [];
  for (const tick of [...ticks].sort((a, b) => Number(b.major ?? false) - Number(a.major ?? false))) {
    if (tickLabels.every(other => Math.abs(xAt(other.at) - xAt(tick.at)) >= tickGap)) tickLabels.push(tick);
  }
  // Greedy placement favors longer and higher-impact events as the viewport zooms out.
  const shownMarkers: PlotMarker[] = [];
  for (const marker of [...(markers ?? [])].sort((a, b) =>
    Number(b.active) - Number(a.active) || (b.priority + b.span) - (a.priority + a.span) || a.id.localeCompare(b.id)
  )) {
    if (shownMarkers.every(other => Math.abs(xAt(other.at) - xAt(marker.at)) >= 36)) shownMarkers.push(marker);
  }

  const periodIndex = tip?.context === transitionKey ? periods.findIndex(period => period.start === tip?.start && period.end === tip?.end) : -1;
  const seriesIndex = series.findIndex(item => item.key === tip?.key);
  const period = periods[periodIndex], entry = series[seriesIndex];
  const value = period?.values[seriesIndex];
  const activeTip = value?.count > 0 ? tip : null;
  const focusPeriod = (i: number, j: number, pinned: boolean) => {
    if (!periods[i]?.values[j]?.count) {
      if (!pinned) setTip(null);
      return;
    }
    const { start, end } = periods[i];
    setTip(current => current?.start === start && current?.end === end && current?.key === series[j].key &&
      current?.pinned === pinned && current?.context === transitionKey ? current : { start, end, key: series[j].key, pinned, context: transitionKey });
  };
  function inspect(event: PointerEvent<SVGSVGElement>, pinned: boolean) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left, y = event.clientY - box.top;
    const at = domain.start + (x - margin) / chartWidth * (domain.end - domain.start);
    const bounds = centeredBounds(thicknessAt(visible, at));
    const layer = bounds.findIndex((edge, i) => y >= yAt(edge) && y <= yAt(bounds[i + 1]) && edge > bounds[i + 1]);
    const i = periods.findIndex((period, i) => at >= period.start && (at < period.end || (i === periods.length - 1 && at === period.end)));
    if (i >= 0 && layer >= 0) {
      const bucket = periods[i];
      const sample = bucket.values[layer]?.count ? i : i + (at < (bucket.start + bucket.end) / 2 ? -1 : 1);
      if (periods[sample]?.values[layer]?.count) {
        focusPeriod(sample, layer, pinned);
        return;
      }
    }
    setTip(null);
  }
  function pointerMove(event: PointerEvent<SVGSVGElement>) {
    const drag = gesture.current;
    if (drag && drag.id === event.pointerId && onDrag) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (drag.started || (Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy))) {
        if (!drag.started) {
          drag.started = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          setTip(null);
          onDrag(0, true);
        }
        onDrag(dx / chartWidth, false);
      }
      return;
    }
    if (event.pointerType === 'mouse' && !activeTip?.pinned) inspect(event, false);
  }

  const titleX = activeTip ? xAt((period.start + period.end) / 2) : 0;
  return <div className="liquidStrata" onPointerLeave={() => {
      if (!gesture.current?.started) gesture.current = null;
      if (!activeTip?.pinned) setTip(null);
    }}
    onKeyDown={event => { if (event.key === 'Escape' && activeTip) { event.stopPropagation(); ref.current?.focus(); setTip(null); } }}>
    <svg ref={ref} className={onDrag ? 'strataSvg isPannable' : 'strataSvg'} viewBox={'0 0 ' + width + ' ' + height}
      aria-label={label + '。用左右方向键查看时期，上下方向键切换色带。'} role="group" tabIndex={0}
      onKeyDown={event => {
        const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        if (!vertical && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const step = forward ? 1 : -1;
        if (vertical && periodIndex >= 0) {
          for (let j = seriesIndex + step; j >= 0 && j < series.length; j += step) {
            if (period.values[j]?.count) { focusPeriod(periodIndex, j, true); return; }
          }
          return;
        }
        for (let i = periodIndex >= 0 ? periodIndex + step : forward ? 0 : periods.length - 1; i >= 0 && i < periods.length; i += step) {
          const j = periods[i].values[seriesIndex]?.count ? seriesIndex : periods[i].values.findIndex(item => item.count);
          if (j >= 0) { focusPeriod(i, j, true); return; }
        }
      }}
      onPointerDown={event => {
        if (event.isPrimary && event.button === 0) gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, started: false };
        else if (!event.isPrimary) gesture.current = null;
      }}
      onPointerMove={pointerMove}
      onPointerUp={event => {
        const drag = gesture.current;
        gesture.current = null;
        if (drag?.id === event.pointerId && !drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) inspect(event, true);
      }}
      onPointerCancel={() => { gesture.current = null; }}
      onLostPointerCapture={() => { gesture.current = null; }}>
      <g aria-hidden="true" pointerEvents="none">
        {ticks.filter(tick => tick.major || tickLabels.includes(tick)).map(tick =>
          <line key={tick.at} className="strataGrid" x1={xAt(tick.at)} x2={xAt(tick.at)} y1={markers ? 28 : 15} y2={height - 28}/>)}
        <line className="strataBaseline" x1={margin} x2={width - margin} y1={center} y2={center}/>
        <line className="strataGrid" x1={margin} x2={width - margin} y1={height - 28} y2={height - 28}/>
        {tickLabels.map(tick => <text key={tick.at} x={xAt(tick.at)} y={height - 10} textAnchor={xAt(tick.at) < 40 ? 'start' : xAt(tick.at) > width - 42 ? 'end' : 'middle'}>{tick.label}</text>)}
        <g key={transitionKey} className="strataLayers">
          {series.map((item, i) => geometry[i]?.fill &&
            <g key={item.key} className={'strataLayer' + (activeTip ? item.key === entry?.key ? ' isActive' : ' isMuted' : '')}>
              <path d={geometry[i].fill} className="strataFill" fill={mineralColor(item)}/>
              <path d={geometry[i].outline} className="strataOutline" fill="none" stroke={mineralColor(item)}/>
            </g>)}
        </g>
        {activeTip && <line className="strataGuide" x1={titleX} x2={titleX} y1={25} y2={height - 28}/>}
        {shownMarkers.map(marker => <line key={marker.id} className="strataMomentLine" x1={xAt(marker.at)} x2={xAt(marker.at)} y1={19} y2={34}/>)}
      </g>
    </svg>
    {shownMarkers.map(marker => <button key={marker.id} className="strataMarker" type="button" aria-label={marker.title}
      aria-expanded={marker.active} style={{ left: xAt(marker.at) }} onClick={() => onMarker?.(marker.id)}>
      <i aria-hidden="true"/><span className={xAt(marker.at) > width / 2 ? 'alignRight' : undefined}>{marker.title}</span>
    </button>)}
    {activeTip && value && <aside className="strataTip" aria-live={activeTip.pinned ? 'polite' : 'off'}
      style={{ left: Math.max(4, Math.min(titleX + 8, width - Math.min(252, width - 4))) }}>
      <div><strong>{entry.label}</strong><button className="strataClose" aria-label="关闭色带详情" onClick={() => { setTip(null); ref.current?.focus(); }}>×</button></div>
      <span>{period.label}</span>
      {period.partial && <span>{period.partial}</span>}
      <span>{relative && (value.weight * 100).toLocaleString('zh', { maximumFractionDigits: 1 }) + '% · '}
        {listening ? value.count + ' 条聆听 · ' + value.albumIds.length + ' 张专辑' : value.count + ' 张专辑'}</span>
      <AlbumCovers ids={value.albumIds} albums={albums} open={open}/>
    </aside>}
  </div>;
}

