'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ambient, paintAmbient, paletteRamp, rampSize, type PaletteIndex,
} from '@/lib/ambient';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const links = [
  ['/music/', '音乐'],
  ['/music/pop/', '现代音乐'],
  ['/music/classical/', '古典音乐'],
  ['/music/pop/year-in-music/', '年度报告'],
  ['/music/pop/relations/', '关系漫游'],
];
const covers = '[data-archive-cover]';
const sources = ['[data-ambient-detail]', '[data-ambient-year]', '[data-ambient-visible]'];
const emptyRamp = new Float32Array(rampSize * 3);

function coverKey(image: HTMLImageElement) {
  if (!image.complete || !image.naturalWidth) return '';
  const path = new URL(image.currentSrc || image.src).pathname;
  return path.startsWith(basePath + '/covers/') ? path.slice(basePath.length) : '';
}

export default function ArchiveShell() {
  const pathname = usePathname();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<{ refresh: () => void; setEnabled: (enabled: boolean) => void } | null>(null);
  const [preference, setPreference] = useState({ enabled: true, ready: false, reduced: false });

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: false });
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const supported = Boolean(context) && typeof IntersectionObserver !== 'undefined';
    let enabled = true;
    try { enabled = localStorage.getItem(ambient.storageKey) !== 'off'; } catch {}
    const updatePreference = () => setPreference({ enabled, ready: supported, reduced: motion.matches });
    const preferenceFrame = requestAnimationFrame(updatePreference);
    if (!canvas || !context || !supported) return () => cancelAnimationFrame(preferenceFrame);

    const low = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 4) <= 4;
    const resolution = low ? ambient.lowResolution : ambient.resolution;
    const frameInterval = 1000 / (low ? ambient.lowFps : ambient.fps);
    const controller = new AbortController();
    const visible = new Map<HTMLImageElement, number>();
    let observed = new Set<HTMLImageElement>();
    let palettes: PaletteIndex = {};
    let image: ImageData;
    let previous = 0, time = 0, clock = 0, start = 0, frame = 0, timer = 0;
    let from = emptyRamp, target = emptyRamp;
    const current = new Float32Array(emptyRamp.length);
    let signature = '';

    const stop = () => { cancelAnimationFrame(frame); frame = 0; previous = 0; };
    const draw = (now: number) => {
      frame = 0;
      if (!enabled || document.hidden || context.isContextLost?.()) return;
      if (!previous || now - previous >= frameInterval - 1) {
        const elapsed = previous ? Math.min(now - previous, 100) : 0;
        clock += elapsed;
        if (!motion.matches) time += elapsed / 1000 * ambient.speed;
        previous = now;
        const t = motion.matches ? 1 : Math.min(1, (clock - start) / ambient.transitionMs);
        const amount = t * t * (3 - 2 * t);
        for (let i = 0; i < current.length; i++) current[i] = from[i] + (target[i] - from[i]) * amount;
        canvas.hidden = t === 1 && target === emptyRamp;
        if (!canvas.hidden) {
          paintAmbient(image, time, current);
          context.putImageData(image, 0, 0);
        }
      }
      if (!motion.matches && (!canvas.hidden || target !== emptyRamp)) frame = requestAnimationFrame(draw);
      else previous = 0;
    };
    const render = () => {
      if (!frame && enabled && !document.hidden) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      const scale = resolution / Math.max(innerWidth, innerHeight, 1);
      canvas.width = Math.max(1, Math.round(innerWidth * scale));
      canvas.height = Math.max(1, Math.round(innerHeight * scale));
      image = context.createImageData(canvas.width, canvas.height);
      previous = 0;
      render();
    };

    const refreshPalette = () => {
      const detail = document.querySelector('[data-ambient-detail][open]');
      const feature = detail ?? document.querySelector('[data-ambient-year]');
      const areas = new Map<string, number>();
      const images = feature ? feature.querySelectorAll<HTMLImageElement>(covers) : visible.keys();
      for (const image of images) {
        const key = coverKey(image);
        if (!palettes[key]?.length) continue;
        const area = feature ? 1 : visible.get(image) ?? 0;
        if (area) areas.set(key, (areas.get(key) ?? 0) + area);
      }
      const strength = motion.matches ? ambient.staticStrength : detail ? ambient.detailStrength : ambient.strength;
      const nextSignature = JSON.stringify([strength, [...areas].sort().map(([key, area]) => [key, feature ? area : Math.max(1, Math.round(area / 192))])]);
      if (nextSignature === signature) return;
      signature = nextSignature;
      from = current.slice();
      target = areas.size ? paletteRamp(areas, palettes, strength) : emptyRamp;
      if (!target.some(Boolean)) target = emptyRamp;
      if (target === emptyRamp && !from.some(Boolean)) { canvas.hidden = true; stop(); return; }
      start = clock;
      render();
    };
    const schedule = () => {
      clearTimeout(timer);
      if (enabled && !document.hidden) timer = window.setTimeout(refreshPalette, ambient.settleMs);
    };
    const watcher = new IntersectionObserver(entries => {
      for (const { target, isIntersecting, intersectionRect } of entries) {
        const img = target as HTMLImageElement;
        const area = intersectionRect.width * intersectionRect.height;
        if (isIntersecting && area && observed.has(img)) visible.set(img, area);
        else visible.delete(img);
      }
      schedule();
    }, { threshold: [0, .1, .25, .5, .75, .9, 1] });
    const scan = () => {
      const next = new Set(document.querySelectorAll<HTMLImageElement>(sources.map(source => source + ' ' + covers).join(',')));
      for (const element of observed) if (!next.has(element)) {
        watcher.unobserve(element);
        visible.delete(element);
      }
      for (const element of next) if (!observed.has(element)) watcher.observe(element);
      observed = next;
      schedule();
    };
    const changes = new MutationObserver(scan);
    const visibility = () => {
      if (document.hidden) { stop(); clearTimeout(timer); }
      else { scan(); render(); }
    };
    const motionChanged = () => {
      updatePreference();
      stop();
      refreshPalette();
      render();
    };
    const coverChanged = (event: Event) => {
      if (event.target instanceof HTMLImageElement && observed.has(event.target)) schedule();
    };
    const setEnabled = (value: boolean) => {
      enabled = value;
      try { localStorage.setItem(ambient.storageKey, value ? 'on' : 'off'); } catch {}
      updatePreference();
      if (enabled) { signature = ''; scan(); render(); }
      else { clearTimeout(timer); stop(); canvas.hidden = true; }
    };
    const contextLost = () => { stop(); canvas.hidden = true; };
    const contextRestored = () => { resize(); scan(); };
    engine.current = { refresh: scan, setEnabled };

    resize();
    scan();
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'open', 'data-ambient-visible'] });
    document.addEventListener('load', coverChanged, true);
    document.addEventListener('error', coverChanged, true);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resize);
    motion.addEventListener('change', motionChanged);
    canvas.addEventListener('contextlost', contextLost);
    canvas.addEventListener('contextrestored', contextRestored);
    fetch(basePath + '/data/ambient-palettes.json', { signal: controller.signal })
      .then(response => response.ok ? response.json() : {})
      .then((data: PaletteIndex) => { palettes = data; schedule(); })
      .catch(() => {});

    return () => {
      engine.current = null;
      cancelAnimationFrame(preferenceFrame);
      clearTimeout(timer);
      stop();
      controller.abort();
      watcher.disconnect();
      changes.disconnect();
      document.removeEventListener('load', coverChanged, true);
      document.removeEventListener('error', coverChanged, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resize);
      motion.removeEventListener('change', motionChanged);
      canvas.removeEventListener('contextlost', contextLost);
      canvas.removeEventListener('contextrestored', contextRestored);
    };
  }, []);

  useEffect(() => { engine.current?.refresh(); }, [pathname]);

  return <>
    <canvas className="ambientCanvas" ref={canvasRef} aria-hidden="true" hidden />
    <header className="siteNav">
      <div className="siteNavInner">
        <Link className="siteBrand" href="/music/" aria-label="CHROMA · 音乐首页">CHROMA</Link>
        <nav className="siteLinks" aria-label="全站导航">
          {links.map(([href, label]) => <Link key={href} href={href}
            aria-current={pathname === href || pathname + '/' === href || (href === '/music/' && pathname === '/') ? 'page' : undefined}>
            {label}
          </Link>)}
        </nav>
        <button className="ambientSetting" type="button" aria-pressed={preference.enabled} disabled={!preference.ready}
          onClick={() => engine.current?.setEnabled(!preference.enabled)}>
          背景 · {preference.enabled ? preference.reduced ? '静态' : '动态' : '关闭'}
        </button>
      </div>
    </header>
  </>;
}

