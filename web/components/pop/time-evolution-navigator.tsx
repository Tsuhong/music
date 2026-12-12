'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { dateBuckets, formatDay, grainFor, panWindow, resizeWindow, type DateRange, type ListeningEvent } from '../../../shared/utils/listening-timeline.mjs';

export const rangeLabel = ({ start, end }: DateRange) => start + 1 === end
  ? formatDay(start) : formatDay(start) + ' 至 ' + formatDay(end - 1);

export function TimelineNavigator({ domain, window, events, changeWindow }: {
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
    <p>時間導覽器 <span>{rangeLabel(domain)}</span></p>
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
        aria-label={'平移選區 ' + rangeLabel(window)} onKeyDown={event => keyboard(event, 'range')}/>
      {(['start', 'end'] as const).map(part => {
        const first = part === 'start';
        const value = first ? window.start : window.end - 1;
        return <button key={part} className={'navigatorHandle ' + part} data-part={part} role="slider"
          style={{ left: x(window[part]) * 100 + '%' }} aria-label={first ? '開始日期' : '結束日期'}
          aria-valuemin={first ? domain.start : window.start} aria-valuemax={first ? window.end - 1 : domain.end - 1}
          aria-valuenow={value} aria-valuetext={formatDay(value)}
          onKeyDown={event => keyboard(event, part)}/>;
      })}
    </div>
  </div>;
}

