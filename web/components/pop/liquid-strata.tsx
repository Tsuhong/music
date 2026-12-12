'use client';

import { useMemo, useRef, useState, useEffect, type PointerEvent, type RefObject } from 'react';
import { centeredBounds, strataSegments, thicknessAt } from '../../../shared/utils/liquid-strata.mjs';
import type { Category, Measure } from '../../../shared/utils/time-evolution.mjs';
import type { Stratum, StratumSegment } from '../../../shared/utils/liquid-strata.mjs';

export const plotMargin = 23;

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
type Period = Stratum & { label: string; partial?: string; total: number };
export type BandDetails = { period: Period; category: Category; value: Stratum['values'][number]; measure: Measure; listening: boolean; family: boolean };

export const percent = (value: number) => (value * 100).toLocaleString('zh-Hant', { maximumFractionDigits: 1 }) + '%';

export function BandStatistics({ detail }: { detail: BandDetails }) {
  const { period, value, measure, listening, family } = detail;
  const unit = listening ? '條聆聽記錄' : '張唱片';
  return <>
    <span>{period.label}</span>
    {period.partial && <span>{period.partial}</span>}
    <span>{value.count} {unit}{listening && ` · ${value.albumIds.length} 張唱片`}</span>
    <span>{measure === 'composition'
      ? `${family ? '家族內分數計權構成' : '分數計權構成'} ${percent(value.weight)}`
      : `${measure === 'log' ? '對數' : '線性'}尺度`} · 區間共 {period.total} {unit}</span>
  </>;
}

type PlotProps = {
  label: string;
  periods: Period[];
  series: Category[];
  domain: { start: number; end: number };
  ticks: PlotTick[];
  scale: number;
  measure: Measure;
  listening: boolean;
  family: boolean;
  highlight?: string | null;
  onDetails: (info: BandDetails) => void;
  transitionKey: string;
  markers?: PlotMarker[];
  onMarker?: (id: string) => void;
  svgRef?: RefObject<SVGSVGElement | null>;
  onDrag?: (fraction: number, reset: boolean) => void;
};

export function LiquidStrata({ label, periods, series, domain, ticks, scale, measure, listening, family, highlight, onDetails, transitionKey, markers, onMarker, svgRef, onDrag }: PlotProps) {
  const margin = plotMargin;
  const ownRef = useRef<SVGSVGElement>(null);
  const ref = svgRef ?? ownRef;
  const [size, setSize] = useState({ width: 600, height: 350 });
  const [tip, setTip] = useState<{ start: number; end: number; key: string; keyboard: boolean; context: string } | null>(null);
  const gesture = useRef<{ id: number; x: number; y: number; started: boolean } | null>(null);
  const tap = useRef(false);
  const visible = useMemo(() => strataSegments(periods, measure === 'composition'), [periods, measure]);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: Math.max(1, entry.contentRect.width), height: Math.max(1, entry.contentRect.height) }));
    observer.observe(svg);
    return () => observer.disconnect();
  }, [ref]);

  const { width, height } = size, chartWidth = Math.max(1, width - margin * 2);
  const center = (height + (listening ? 23 : 0) - 30) / 2;
  const unit = Math.max(1, height - (listening ? 86 : 64)) / scale;
  const xAt = (x: number) => margin + (x - domain.start) / (domain.end - domain.start) * chartWidth;
  const yAt = (y: number) => center - y * unit;
  const { start, end } = domain;
  const geometry = useMemo(() => paths(visible, x => margin + (x - start) / (end - start) * chartWidth,
    y => center - y * unit, series.length), [visible, start, end, chartWidth, center, unit, series.length, margin]);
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
  const details = (i: number, j: number): BandDetails => ({ period: periods[i], value: periods[i].values[j], category: series[j], measure, listening, family });
  const focusPeriod = (i: number, j: number, keyboard: boolean) => {
    const { start, end } = periods[i];
    setTip(current => current?.start === start && current?.end === end && current?.key === series[j].key &&
      current?.keyboard === keyboard && current?.context === transitionKey ? current : { start, end, key: series[j].key, keyboard, context: transitionKey });
  };
  function inspect(event: Pick<PointerEvent<SVGSVGElement>, 'currentTarget' | 'clientX' | 'clientY'>, activate: boolean) {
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
        if (activate) {
          ref.current?.focus({ preventScroll: true });
          setTip(null);
          onDetails(details(sample, layer));
        } else focusPeriod(sample, layer, false);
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
    if (event.pointerType === 'mouse') inspect(event, false);
  }

  const titleX = activeTip ? xAt((period.start + period.end) / 2) : 0;
  return <div className="liquidStrata" onPointerLeave={() => {
      if (!gesture.current?.started) gesture.current = null;
      if (!activeTip?.keyboard) setTip(null);
    }}
    onKeyDown={event => { if (event.key === 'Escape' && activeTip) { event.stopPropagation(); ref.current?.focus(); setTip(null); } }}>
    <svg ref={ref} className={onDrag ? 'strataSvg isPannable' : 'strataSvg'} viewBox={'0 0 ' + width + ' ' + height}
      aria-label={label + '。用左右方向鍵查看時期，上下方向鍵切換色帶，按 Enter 查看相關唱片。'} role="group" tabIndex={0}
      onBlur={() => setTip(current => current?.keyboard ? null : current)}
      onKeyDown={event => {
        if ((event.key === 'Enter' || event.key === ' ') && activeTip) {
          event.preventDefault();
          onDetails(details(periodIndex, seriesIndex));
          return;
        }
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
        tap.current = false;
        if (event.isPrimary && event.button === 0) gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, started: false };
        else if (!event.isPrimary) gesture.current = null;
      }}
      onPointerMove={pointerMove}
      onPointerUp={event => {
        const drag = gesture.current;
        gesture.current = null;
        tap.current = drag?.id === event.pointerId && !drag.started && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7;
      }}
      onClick={event => {
        // A touch generates a click after pointerup. Open here so that click stays on the plot.
        if (tap.current) inspect(event, true);
        tap.current = false;
      }}
      onPointerCancel={() => { gesture.current = null; }}
      onLostPointerCapture={() => { gesture.current = null; }}>
      <g aria-hidden="true" pointerEvents="none">
        {ticks.filter(tick => tick.major || tickLabels.includes(tick)).map(tick =>
          <line key={tick.at} className="strataGrid" x1={xAt(tick.at)} x2={xAt(tick.at)} y1={listening ? 28 : 15} y2={height - 28}/>)}
        <line className="strataBaseline" x1={margin} x2={width - margin} y1={center} y2={center}/>
        <line className="strataGrid" x1={margin} x2={width - margin} y1={height - 28} y2={height - 28}/>
        {tickLabels.map(tick => <text key={tick.at} x={xAt(tick.at)} y={height - 10} textAnchor={xAt(tick.at) < 40 ? 'start' : xAt(tick.at) > width - 42 ? 'end' : 'middle'}>{tick.label}</text>)}
        <g key={transitionKey} className="strataLayers">
          {series.map((item, i) => geometry[i]?.fill &&
            <g key={item.key} data-category={item.key} className={'strataLayer' + (activeTip || highlight ? item.key === (activeTip ? entry?.key : highlight) ? ' isActive' : ' isMuted' : '')}>
              <path d={geometry[i].fill} className="strataFill" fill={item.color}/>
              <path d={geometry[i].outline} className="strataOutline" fill="none" stroke={item.color}/>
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
    {activeTip && value && <aside className="strataTip" role="tooltip" aria-live={activeTip.keyboard ? 'polite' : 'off'}
      style={{ left: Math.max(4, Math.min(titleX + 8, width - Math.min(252, width - 4))) }}>
      <strong>{entry.label}</strong>
      <BandStatistics detail={details(periodIndex, seriesIndex)}/>
    </aside>}
  </div>;
}

