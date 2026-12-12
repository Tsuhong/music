'use client';

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import CoverImage from '@/components/common/cover-image';
import type { Album } from '../album-lab-v2';
import { connectCamera } from './camera';
import { passage } from './config';
import { albumHash, clamp, createScene, createView, projectCover, sceneWindow } from './scene';
import './gallery.css';

const { coverSize, entrance, input, material, vanishingPoint } = passage;
const sceneStyle = {
  '--passage-sleeve': `${coverSize}px`,
  '--passage-origin-x': `${100 * vanishingPoint[0]}%`,
  '--passage-origin-y': `${100 * vanishingPoint[1]}%`,
  '--passage-saturation': material.saturation,
  '--passage-warmth': material.warmth,
  '--passage-grain': material.grain,
  '--passage-wear': material.wear,
  '--passage-radius': `${material.radius}px`,
} as CSSProperties;

const notifyAmbient = () => document.dispatchEvent(new Event('archive:passage-settled'));

export default function RecordPassage({ albums, blocked, emptyMessage, open }: {
  albums: Album[];
  blocked: boolean;
  emptyMessage?: string;
  open: (album: Album) => void;
}) {
  const [seed, setSeed] = useState(1458);
  const scene = useMemo(() => createScene(albums, seed), [albums, seed]);
  const [windowed, setWindowed] = useState(() => ({ scene, range: sceneWindow(scene.nodes, 0) }));
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const space = useRef<HTMLDivElement>(null);
  const camera = useRef<ReturnType<typeof connectCamera> | null>(null);
  const view = useRef<ReturnType<typeof createView> | null>(null);
  const activeScene = useRef(scene);
  const activeWindow = useRef(windowed);
  const lastSeed = useRef(seed);
  const hasEntered = useRef(false);
  const entrancePending = useRef(false);
  const reveal = useRef<{ start: number; delays: Map<number, number>; duration: number } | null>(null);
  const revealFrame = useRef(0);
  const candidate = useRef<HTMLButtonElement | null>(null);
  const openedCover = useRef<HTMLButtonElement | null>(null);
  const instructions = useId();

  const stopReveal = useCallback(() => {
    cancelAnimationFrame(revealFrame.current);
    revealFrame.current = 0;
    reveal.current = null;
  }, []);

  const draw = useCallback(function drawFrame(position: number) {
    const elements = space.current;
    const projection = view.current;
    if (!elements || !projection) return;
    const currentScene = activeScene.current;
    const { nodes } = currentScene;
    const nextRange = sceneWindow(nodes, position);
    const previous = activeWindow.current;
    if (currentScene !== previous.scene || nextRange[0] !== previous.range[0] || nextRange[1] !== previous.range[1]) {
      const next = { scene: currentScene, range: nextRange };
      activeWindow.current = next;
      setWindowed(next);
    }

    const now = performance.now();
    if (entrancePending.current) {
      entrancePending.current = false;
      if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const visible: number[] = [];
        // Scene indices are ordered from nearest to farthest. Animate the covers in view at entry.
        for (let index = nextRange[0]; index < nextRange[1]; index++) {
          if (projectCover(nodes[index], position, projection)) visible.push(index);
        }
        if (visible.length) {
          const stagger = Math.min(entrance.staggerMs, entrance.maxStaggerMs / Math.max(1, visible.length - 1));
          reveal.current = {
            start: now,
            delays: new Map(visible.map((index, order) => [index, order * stagger])),
            duration: (visible.length - 1) * stagger + entrance.fadeMs,
          };
        }
      }
    }
    const sequence = reveal.current;
    const elapsed = sequence ? now - sequence.start : 0;
    if (sequence && elapsed >= sequence.duration) reveal.current = null;

    let best = 0;
    candidate.current = null;
    for (const child of elements.children) {
      const button = child as HTMLButtonElement;
      const index = Number(button.dataset.index);
      const node = nodes[index];
      const projected = node?.album.id === button.dataset.album ? projectCover(node, position, projection) : null;
      const delay = reveal.current?.delays.get(index);
      const progress = delay === undefined ? 1 : clamp((elapsed - delay) / entrance.fadeMs);
      const opacity = (projected?.opacity ?? 0) * progress * (2 - progress);
      const hidden = opacity === 0;
      if (hidden && document.activeElement === button) stage.current?.focus({ preventScroll: true });
      button.hidden = hidden;
      if (!projected) continue;
      const { transform, light, blur, area } = projected;
      button.style.transform = transform;
      button.style.setProperty('--passage-light', light.toFixed(3));
      button.style.setProperty('--passage-blur', blur >= .02 ? `blur(${blur.toFixed(2)}px)` : '');
      button.style.setProperty('--passage-opacity', String(opacity));
      if (!hidden && area > best) {
        best = area;
        candidate.current = button;
      }
    }
    if (reveal.current && !revealFrame.current) {
      revealFrame.current = requestAnimationFrame(() => {
        revealFrame.current = 0;
        drawFrame(camera.current?.position ?? 0);
        if (!reveal.current) notifyAmbient();
      });
    }
  }, []);

  useLayoutEffect(() => {
    const viewport = root.current!;
    const surface = stage.current!;
    const world = space.current!;
    const nav = document.querySelector<HTMLElement>('.siteNav');
    const chrome = viewport.closest('.pageSurface')?.querySelector<HTMLElement>('.topChrome');
    const coarse = matchMedia('(pointer: coarse)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const controller = connectCamera(surface, draw, notifyAmbient);
    camera.current = controller;
    const measure = () => {
      const offset = viewport.getBoundingClientRect().top + window.scrollY;
      viewport.style.setProperty('--passage-top', `${offset}px`);
      if (!surface.clientWidth || !surface.clientHeight) { view.current = null; return; }
      const economical = coarse.matches || (navigator.hardwareConcurrency || 4) <= 4;
      view.current = createView(surface.clientWidth, surface.clientHeight, economical);
      world.style.perspective = `${view.current.focal}px`;
      draw(controller.position);
      notifyAmbient();
    };
    const observer = new ResizeObserver(measure);
    const finishReveal = () => {
      if (!document.hidden && !reduced.matches) return;
      stopReveal();
      draw(controller.position);
      notifyAmbient();
    };
    const revealAfterRestore = (event: PageTransitionEvent) => {
      if (!event.persisted || !activeScene.current.nodes.length) return;
      stopReveal();
      entrancePending.current = true;
      draw(controller.position);
    };
    [viewport, nav, chrome].forEach(element => { if (element) observer.observe(element); });
    coarse.addEventListener('change', measure);
    reduced.addEventListener('change', finishReveal);
    document.addEventListener('visibilitychange', finishReveal);
    window.addEventListener('pageshow', revealAfterRestore);
    measure();
    return () => {
      stopReveal();
      entrancePending.current = false;
      hasEntered.current = false;
      controller.dispose();
      observer.disconnect();
      coarse.removeEventListener('change', measure);
      reduced.removeEventListener('change', finishReveal);
      document.removeEventListener('visibilitychange', finishReveal);
      window.removeEventListener('pageshow', revealAfterRestore);
      camera.current = null;
      view.current = null;
    };
  }, [draw, stopReveal]);

  useLayoutEffect(() => {
    camera.current?.setPaused(blocked);
    if (blocked || !openedCover.current) return;
    const focusFrame = requestAnimationFrame(() => {
      const cover = openedCover.current;
      openedCover.current = null;
      (cover?.isConnected && !cover.hidden ? cover : stage.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(focusFrame);
  }, [blocked]);

  useLayoutEffect(() => {
    const redrawn = seed !== lastSeed.current;
    stopReveal();
    if (!scene.nodes.length) entrancePending.current = false;
    else if (!hasEntered.current || redrawn) entrancePending.current = true;
    hasEntered.current ||= scene.nodes.length > 0;
    activeScene.current = scene;
    camera.current?.reset(scene.end, redrawn);
    lastSeed.current = seed;
    notifyAmbient();
  }, [scene, seed, stopReveal]);

  useLayoutEffect(() => { draw(camera.current?.position ?? 0); });

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (blocked || !albums.length || event.altKey || event.metaKey || event.ctrlKey) return;
    const key = event.key;
    if (key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault();
      candidate.current?.click();
      return;
    }
    const steps: Record<string, number> = {
      ArrowDown: input.step, ArrowRight: input.step, PageDown: input.page,
      ArrowUp: -input.step, ArrowLeft: -input.step, PageUp: -input.page,
    };
    if (!steps[key]) return;
    event.preventDefault();
    camera.current?.advance(steps[key]);
  }

  // The current render can briefly have an old window when the dataset changes. Use the new start immediately.
  const [start, end] = windowed.scene === scene ? windowed.range : sceneWindow(scene.nodes, 0);
  return <div className="recordPassage" ref={root} style={sceneStyle}>
    <div className="passageViewport" ref={stage} role="region" aria-label="唱片長廊"
      aria-describedby={albums.length ? instructions : undefined} tabIndex={albums.length ? 0 : -1}
      inert={blocked} onKeyDown={keyDown}>
      <div className="passageSpace" ref={space} data-ambient-passage="">
        {scene.nodes.slice(start, end).map(({ album }, i) => {
          const hash = albumHash(album.id);
          return <button className="passageCover" type="button" hidden key={album.id}
            data-index={start + i} data-album={album.id}
            style={{ '--paper-x': `${hash % 127}px`, '--paper-y': `${(hash >>> 8) % 127}px` } as CSSProperties}
            aria-label={`查看 ${album.title}${album.artist ? ` · ${album.artist}` : ''}`}
            onClick={event => {
              openedCover.current = event.currentTarget;
              camera.current?.setPaused(true);
              open(album);
            }}>
            <span className="passageSleeve">
              <CoverImage src={album.cover} decoding="async" draggable={false}/>
              <span className="passagePaper" aria-hidden="true"/>
            </span>
          </button>;
        })}
      </div>
    </div>
    <span className="popSrOnly" id={instructions}>使用方向鍵或 Page Up 和 Page Down 前後移動，按 Enter 打開專輯。</span>
    <button className="redraw passageRedraw" type="button" disabled={!albums.length || blocked}
      onClick={() => setSeed(n => n + 1)}>↻ 重抽</button>
    {emptyMessage && <p className="passageEmpty" role="status">{emptyMessage}</p>}
  </div>;
}
