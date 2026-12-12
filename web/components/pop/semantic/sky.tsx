'use client';

import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { GraphIndex, Point } from './model';
import { Viewport, type Scene } from './viewport';

const midpoint = ([a, b]: Point[]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const gap = ([a, b]: Point[]) => Math.hypot(a.x - b.x, a.y - b.y);

export default function Sky({ index, scene, override, onViewport, english, onSelect, onFocus, onReset, onDragStart }: {
  index: GraphIndex;
  scene: Scene;
  override: readonly Point[] | null;
  onViewport: (viewport: Viewport | null) => void;
  english: boolean;
  onSelect: (id: number | null, shift: boolean) => void;
  onFocus: (id: number) => void;
  onReset: () => void;
  onDragStart: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<Viewport>(null);
  const zoom = useRef<HTMLOutputElement>(null);
  const initial = useRef(scene);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ moved: boolean; start: Point; node: number | null }>({
    moved: false, start: { x: 0, y: 0 }, node: null,
  });
  const lastClick = useRef<{ id: number; when: number } | null>(null);
  const [tooltip, setTooltip] = useState<{ id: number; point: Point; right: boolean } | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useLayoutEffect(() => {
    const element = canvas.current!;
    if (!element.getContext('2d')) {
      // Canvas failure leaves search and details accessible.
      queueMicrotask(() => setUnavailable(true));
      return;
    }
    const view = new Viewport(element, index, initial.current, (scale, hover, point) => {
      if (zoom.current) {
        const value = Math.round(scale * 100) + '%';
        if (zoom.current.value !== value) zoom.current.value = value;
      }
      setTooltip(current => hover === null || !point ? null
        : current?.id === hover && current.point.x === point.x && current.point.y === point.y ? current
        : { id: hover, point, right: point.x > element.clientWidth / 2 });
    });
    viewport.current = view;
    onViewport(view);
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 15 : event.deltaMode === 2 ? rect.height : 1);
      view.zoom(Math.exp(-Math.max(-140, Math.min(140, delta)) * .0027),
        { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', wheel);
      viewport.current = null;
      onViewport(null);
      view.destroy();
    };
  }, [index, onViewport]);

  useLayoutEffect(() => { viewport.current?.update(scene, override); }, [viewport, scene, override]);

  const coordinates = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const point = coordinates(event);
    const active = pointers.current;
    if (!active.size) gesture.current = { moved: false, start: point, node: viewport.current?.hit(point) ?? null };
    else {
      if (!gesture.current.moved) onDragStart();
      viewport.current?.releaseNode();
      gesture.current.moved = true;
      gesture.current.node = null;
    }
    active.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.pointerType === 'mouse') event.currentTarget.focus({ preventScroll: true });
    viewport.current?.hover(null);
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const next = coordinates(event);
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!previous) {
      if (event.pointerType === 'mouse' && !active.size) viewport.current?.hover(next);
      return;
    }
    const before = [...active.values()];
    active.set(event.pointerId, next);
    if (active.size === 2) {
      const after = [...active.values()];
      viewport.current?.zoom(Math.max(1, gap(after)) / Math.max(1, gap(before)), midpoint(before), midpoint(after));
    } else if (active.size === 1) {
      const gestureState = gesture.current;
      if (!gestureState.moved && Math.hypot(next.x - gestureState.start.x, next.y - gestureState.start.y) < 5) return;
      const origin = gestureState.moved ? previous : gestureState.start;
      if (!gestureState.moved) onDragStart();
      if (gestureState.node !== null) {
        if (!gestureState.moved) viewport.current?.startNodeDrag(gestureState.node);
        viewport.current?.dragNode(next.x - origin.x, next.y - origin.y);
      } else viewport.current?.pan(next.x - origin.x, next.y - origin.y);
      gestureState.moved = true;
    }
  };
  const up = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (!pointers.current.size) viewport.current?.releaseNode();
    if (pointers.current.size || gesture.current.moved || event.type !== 'pointerup') {
      lastClick.current = null;
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const id = viewport.current?.hit(coordinates(event)) ?? null;
    const previous = lastClick.current;
    const now = performance.now();
    if (id !== null && event.pointerType === 'mouse' && !event.shiftKey && previous?.id === id && now - previous.when < 345) {
      lastClick.current = null;
      onFocus(id);
      return;
    }
    lastClick.current = id !== null && event.pointerType === 'mouse' && !event.shiftKey ? { id, when: now } : null;
    onSelect(id, event.shiftKey);
  };

  return <>
    <canvas ref={canvas} className="semanticCanvas" tabIndex={0}
      aria-label={english ? 'Descriptor map. Use arrows to pan, plus and minus to zoom, or search to select a descriptor.' : '語義星圖。方向鍵平移，加減鍵縮放，可使用搜尋選取語義。'}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
      onPointerLeave={() => viewport.current?.hover(null)}
      onKeyDown={event => {
        const moves: Record<string, [number, number]> = { ArrowLeft: [52, 0], ArrowRight: [-52, 0], ArrowUp: [0, 52], ArrowDown: [0, -52] };
        if (moves[event.key]) viewport.current?.pan(...moves[event.key]);
        else if (event.key === '+' || event.key === '=') viewport.current?.zoom(1.3);
        else if (event.key === '-') viewport.current?.zoom(1 / 1.3);
        else if (event.key === 'Home') onReset();
        else return;
        event.preventDefault();
      }}/>
    {unavailable && <p className="semanticStatus" role="status">{english ? 'The map is unavailable. Search or open the descriptor list.' : '星圖無法顯示。仍可使用搜尋或完整標籤列表。'}</p>}
    {tooltip && <div className={'semanticTooltip' + (tooltip.right ? ' toLeft' : '')} role="tooltip"
      style={{ left: tooltip.point.x, top: Math.max(44, tooltip.point.y) }}>
      <strong>{index.graph.nodes[tooltip.id].label}</strong>
      <span>{scene.stats.counts[tooltip.id]} / {index.graph.nodes[tooltip.id].albums.length} {english ? 'albums' : '張唱片'}</span>
    </div>}
    <div className="semanticZoom" role="group" aria-label={english ? 'Map zoom' : '星圖縮放'}>
      <button type="button" aria-label={english ? 'Zoom out' : '縮小'} onClick={() => viewport.current?.zoom(1 / 1.3)}>−</button>
      <output ref={zoom}/>
      <button type="button" aria-label={english ? 'Zoom in' : '放大'} onClick={() => viewport.current?.zoom(1.3)}>+</button>
    </div>
  </>;
}

