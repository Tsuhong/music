'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  dateBuckets, formatDay, grainFor, panWindow, recentYear, zoomWindow,
  type DateRange, type Grain, type ListeningEvent,
} from '../../../shared/utils/listening-timeline.mjs';
import { evolutionBuckets, releaseBuckets, type Category, type Measure, type RecordEntry } from '../../../shared/utils/time-evolution.mjs';
import { streamScale } from '../../../shared/utils/liquid-strata.mjs';
import { LiquidStrata, plotMargin, type BandDetails, type PlotMarker } from './liquid-strata';
import { TimelineNavigator, rangeLabel } from './time-evolution-navigator';

const grainNames: Record<Grain, string> = { day: '日', week: '週', month: '月', quarter: '日曆季度', year: '年' };
const releaseStep = (span: number) => span > 1200 ? 50 : span > 400 ? 10 : span > 160 ? 5 : 1;
const yearsLabel = ({ start, end }: DateRange) => start + 1 === end ? `${start} 年` : `${start}–${end - 1} 年`;

type ChartSource = { kind: 'listening'; records: ListeningEvent[]; archive: ListeningEvent[] } | { kind: 'release'; records: RecordEntry[] };
type ChartProps = {
  source: ChartSource;
  domain: DateRange;
  series: Category[];
  categories: (id: string) => string[];
  measure: Measure;
  family: boolean;
  highlight: string | null;
  onDetails: (info: BandDetails) => void;
  chronicle?: (window: DateRange) => { markers?: PlotMarker[]; onMarker: (id: string) => void; list?: ReactNode };
};

export function EvolutionChart({ source, domain, series, categories, measure, family, highlight, onDetails, chronicle }: ChartProps) {
  const listening = source.kind === 'listening';
  const [view, setView] = useState(() => {
    const window = listening ? recentYear(domain) : domain;
    return { window, grain: grainFor(window.end - window.start) };
  });
  const { window, grain } = view;
  const span = window.end - window.start;
  const yearStep = listening ? 1 : releaseStep(span);
  const formatRange = listening ? rangeLabel : yearsLabel;
  const ref = useRef<SVGSVGElement>(null);
  const dragStart = useRef(window);
  const wheelRemainder = useRef(0);
  const buckets = useMemo(() => source.kind === 'listening'
    ? dateBuckets(source.records, window, grain) : releaseBuckets(source.records, window, yearStep), [source, window, grain, yearStep]);
  const periods = useMemo(() => evolutionBuckets(buckets, series, categories, measure).map(period => ({
    ...period, label: formatRange({ start: period.fullStart, end: period.fullEnd }),
    partial: period.start !== period.fullStart || period.end !== period.fullEnd ? '不完整區間 · 實計 ' + formatRange(period) : undefined,
  })), [buckets, series, categories, measure, formatRange]);
  const scale = useMemo(() => {
    if (measure === 'composition') return 1;
    const full = source.kind === 'listening' ? dateBuckets(source.records, domain, grain) : releaseBuckets(source.records, domain, yearStep);
    return streamScale(evolutionBuckets(full, series, categories, measure));
  }, [source, domain, grain, yearStep, categories, series, measure]);
  const changeWindow = (transform: (previous: DateRange) => DateRange, resetGrain = false) => {
    setView(current => {
      const next = transform(current.window);
      if (next.start === current.window.start && next.end === current.window.end) return current;
      return { window: next, grain: listening ? grainFor(next.end - next.start, resetGrain ? undefined : current.grain) : current.grain };
    });
  };
  const wheel = useEffectEvent((event: WheelEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const width = Math.max(1, box.width - plotMargin * 2);
    const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.width : 1;
    if (event.ctrlKey && event.deltaY) {
      event.preventDefault();
      const anchor = (event.clientX - box.left - plotMargin) / width;
      const factor = Math.exp(Math.min(150, Math.max(-150, event.deltaY * multiplier)) * 0.008);
      changeWindow(previous => zoomWindow(domain, previous, factor, anchor));
    } else if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && span < domain.end - domain.start) {
      event.preventDefault();
      const offset = span * event.deltaX * multiplier / width + wheelRemainder.current;
      const shift = Math.trunc(offset);
      wheelRemainder.current = offset - shift;
      if (shift) changeWindow(previous => panWindow(domain, previous, shift));
    }
  });
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const handleWheel = (event: WheelEvent) => wheel(event);
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, []);

  const ticks = useMemo(() => periods.map(({ start, end, fullStart }, index) => {
    if (!listening) return { at: (start + end) / 2, label: String(fullStart), major: index === 0 || fullStart % 10 === 0 };
    const [year, month, day] = formatDay(fullStart).split('-');
    const label = grain === 'year' ? year : grain === 'quarter' ? `${year} 第${Math.ceil(Number(month) / 3)}季` :
      grain === 'month' ? `${year}-${month}` : `${month}-${day}`;
    return { at: start, label, major: index === 0 || month === '01' && day === '01' };
  }), [periods, grain, listening]);
  const annotations = chronicle?.(window);
  const empty = !series.length ? '請選擇要顯示的分類。' : periods.some(period => period.values.some(value => value.count)) ? null :
    periods.some(period => period.total) ? '此區間沒有符合所選分類的記錄。' : '此區間沒有符合篩選條件的記錄。';
  const title = listening ? '個人聆聽演化' : '音樂年代演化';

  return <>
    <div className="evolutionPlot">
      {empty && <p className="evolutionPlotEmpty" role="status">{empty}</p>}
      <LiquidStrata label={title} periods={periods} series={series} domain={window} ticks={ticks} scale={scale} measure={measure}
        listening={listening} family={family} highlight={highlight} onDetails={onDetails} svgRef={ref}
        transitionKey={JSON.stringify([grain, yearStep, measure, family, series.map(item => item.color + item.key)])}
        markers={annotations?.markers} onMarker={annotations?.onMarker}
        onDrag={(fraction, reset) => {
          if (reset) dragStart.current = window;
          else changeWindow(() => panWindow(domain, dragStart.current, -fraction * (dragStart.current.end - dragStart.current.start)));
        }}/>
    </div>
    <div className="evolutionNavigation" role="group" aria-label={listening ? '聆聽日期範圍' : '唱片發行年份範圍'}>
      <output>{formatRange(window)} · {listening ? '按' + grainNames[grain] : yearStep === 1 ? '按年' : `${yearStep} 年一組`}</output>
      <div>
        <button onClick={() => changeWindow(() => domain, true)}>查看全部</button>
        {listening && <button onClick={() => changeWindow(() => recentYear(domain), true)}>最近一年</button>}
        <button aria-label="向較早時間平移" disabled={window.start === domain.start}
          onClick={() => changeWindow(previous => panWindow(domain, previous, -Math.max(1, span / 4)))}>←</button>
        <button aria-label="向較晚時間平移" disabled={window.end === domain.end}
          onClick={() => changeWindow(previous => panWindow(domain, previous, Math.max(1, span / 4)))}>→</button>
        <button aria-label="放大時間軸" disabled={span <= 1}
          onClick={() => changeWindow(previous => zoomWindow(domain, previous, 0.66, 0.5))}>＋</button>
        <button aria-label="縮小時間軸" disabled={span >= domain.end - domain.start}
          onClick={() => changeWindow(previous => zoomWindow(domain, previous, 1.5, 0.5))}>−</button>
      </div>
    </div>
    {source.kind === 'listening' && <TimelineNavigator domain={domain} window={window} events={source.archive} changeWindow={changeWindow}/>}
    {annotations?.list}
  </>;
}
