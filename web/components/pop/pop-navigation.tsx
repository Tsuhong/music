'use client';

import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { popViewHref, popViews, type InternalView, type PopView } from './pop-views';
import { useSemanticEnglish } from './semantic/language';
import './pop-navigation.css';

const navigation: (PopView | { label: string; views: PopView[] })[] = [
  0,
  7,
  { label: '探索', views: [1, 2, 5, 8] },
  { label: '洞察', views: [3, 4, 6] },
  9,
];

export default function PopNavigation({ current, onViewChange, onOverlayChange }: {
  current: PopView;
  onViewChange?: (view: InternalView) => void;
  onOverlayChange?: (open: boolean) => void;
}) {
  const id = useId();
  const english = useSemanticEnglish();
  const viewLabel = (view: PopView) => english && view === 2 ? 'Descriptors' : popViews[view].label;
  const [open, setOpen] = useState<string | null>(null);
  const dropdown = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const drawerButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => { onOverlayChange?.(open !== null); }, [open, onOverlayChange]);

  useLayoutEffect(() => {
    const panel = dropdown.current;
    const trigger = panel?.previousElementSibling;
    if (!open || open === 'drawer' || !panel || !(trigger instanceof HTMLButtonElement)) return;
    const group = panel.parentElement;
    const position = () => {
      const anchor = trigger.getBoundingClientRect();
      const left = Math.max(8, Math.min(anchor.left, document.documentElement.clientWidth - panel.offsetWidth - 8));
      const below = window.innerHeight - anchor.bottom - 12;
      const above = anchor.top - 12;
      const flip = below < panel.scrollHeight && above > below;
      panel.style.left = `${left}px`;
      panel.style.top = flip ? 'auto' : `${anchor.bottom + 4}px`;
      panel.style.bottom = flip ? `${window.innerHeight - anchor.top + 4}px` : 'auto';
      panel.style.maxHeight = `${Math.max(0, flip ? above : below)}px`;
    };
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !group?.contains(event.target)) setOpen(null);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      trigger.focus({ preventScroll: true });
      setOpen(null);
    };
    const close = () => setOpen(null);
    position();
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onEscape);
    window.addEventListener('scroll', position, { passive: true });
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onEscape);
      window.removeEventListener('scroll', position);
      window.removeEventListener('blur', close);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      drawer.current?.close();
      setOpen(null);
    };
    const events = ['resize', 'orientationchange', 'popstate', 'hashchange'];
    events.forEach(event => window.addEventListener(event, close));
    return () => events.forEach(event => window.removeEventListener(event, close));
  }, [open]);

  const closeDrawer = () => {
    drawer.current?.close();
    setOpen(null);
    drawerButton.current?.focus({ preventScroll: true });
  };

  const link = (view: PopView) => <Link key={view} href={popViewHref(view)}
    aria-current={view === current ? 'page' : undefined}
    onNavigate={event => {
      if (open === 'drawer') closeDrawer();
      else {
        if (open) (dropdown.current?.previousElementSibling as HTMLButtonElement | null)?.focus({ preventScroll: true });
        setOpen(null);
      }
      if (onViewChange && view < 8) {
        event.preventDefault();
        onViewChange(view as InternalView);
      }
    }}>{viewLabel(view)}</Link>;

  return <nav className="popNavigation" aria-label="現代音樂視圖">
    <div className="popDesktopNav">
      {navigation.map((entry, index) => {
        if (typeof entry === 'number') return link(entry);
        const panelId = `${id}-${index}`;
        const expanded = open === panelId;
        return <div className="popNavGroup" key={panelId} onBlur={event => {
          if (expanded && !event.currentTarget.contains(event.relatedTarget)) setOpen(null);
        }}>
          <button type="button" aria-expanded={expanded} aria-controls={panelId}
            data-current={entry.views.includes(current) || undefined}
            onClick={() => setOpen(expanded ? null : panelId)}>
            {entry.label} <span aria-hidden="true">▾</span>
          </button>
          <div id={panelId} ref={expanded ? dropdown : null} className="popDropdown" hidden={!expanded}>
            {entry.views.map(link)}
          </div>
        </div>;
      })}
    </div>
    <button ref={drawerButton} className="popDrawerTrigger" type="button" aria-haspopup="dialog"
      aria-expanded={open === 'drawer'} aria-controls={`${id}-drawer`}
      onClick={() => {
        drawer.current?.showModal();
        setOpen('drawer');
      }}>
      <span aria-hidden="true">☰</span>
      <span className="popCurrentView">{viewLabel(current)}</span>
      <span className="popSrOnly">打開視圖菜單</span>
    </button>
    <dialog id={`${id}-drawer`} className="popDrawer" ref={drawer} aria-labelledby={`${id}-title`}
      onCancel={event => { event.preventDefault(); closeDrawer(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); }
      }}
      onClick={event => { if (event.target === event.currentTarget) closeDrawer(); }}>
      <div className="popDrawerPanel">
        <div className="popDrawerHeader">
          <b id={`${id}-title`}>現代音樂視圖</b>
          <button className="archiveControl" type="button" aria-label="關閉視圖菜單" onClick={closeDrawer}>×</button>
        </div>
        {navigation.map(entry => typeof entry === 'number' ? link(entry) :
          <div className="popDrawerGroup" key={entry.label}>
            <h2 data-current={entry.views.includes(current) || undefined}>{entry.label}</h2>
            {entry.views.map(link)}
          </div>
        )}
      </div>
    </dialog>
  </nav>;
}
