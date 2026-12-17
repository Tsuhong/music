'use client';

import { useId, useMemo, useRef, useState, type RefObject } from 'react';
import type { Copy } from './copy';
import { normalizeSearch, type GraphIndex, type GraphStats } from './model';

const pageSize = 40;

export default function DescriptorSearch({ index, stats, copy, open, setOpen, input, choose }: {
  index: GraphIndex;
  stats: GraphStats;
  copy: Copy;
  open: boolean;
  setOpen: (value: boolean) => void;
  input: RefObject<HTMLInputElement | null>;
  choose: (i: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const results = useRef<HTMLUListElement>(null);
  const id = useId();
  const match = useMemo(() => {
    const key = normalizeSearch(query);
    const { nodes } = index.graph;
    const matches = nodes.flatMap(({ id }, i) => id.includes(key) ? [i] : []);
    if (!key) return matches.sort((a, b) => nodes[a].label.localeCompare(nodes[b].label, 'en'));
    return matches.sort((a, b) => Number(nodes[b].id.startsWith(key)) - Number(nodes[a].id.startsWith(key))
      || nodes[b].albums.length - nodes[a].albums.length || a - b);
  }, [index, query]);
  const visible = match.slice(page * pageSize, (page + 1) * pageSize);
  const pick = (i: number) => {
    choose(i);
    setOpen(false);
  };
  const focusResult = (i: number) => results.current?.querySelectorAll('button')[i]?.focus();

  return <div className="semanticSearch" role="search" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget) && event.relatedTarget) setOpen(false);
  }}>
    <input ref={input} type="search" value={query} aria-label={copy.search} placeholder={copy.search}
      aria-controls={id} onChange={event => { setQuery(event.target.value); setPage(0); setOpen(true); }}
      onClick={() => { if (query) setOpen(true); }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setOpen(true);
          requestAnimationFrame(() => focusResult(0));
        }
        if (event.key === 'Enter' && visible[0] !== undefined) { event.preventDefault(); pick(visible[0]); }
      }}/>
    <button type="button" aria-controls={id} aria-expanded={open} onClick={() => {
      if (!open) { setQuery(''); setPage(0); }
      setOpen(!open);
    }}>{copy.list}</button>
    <div id={id} className="semanticPopover semanticMatches" hidden={!open}>
      {open && <>
        {!visible.length && <p role="status">{copy.noMatches}</p>}
        <ul ref={results} aria-label={copy.list}>{visible.map((i, position) => {
          const node = index.graph.nodes[i];
          return <li key={node.id}><button type="button" onClick={() => pick(i)} onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            if (position === 0 && event.key === 'ArrowUp') input.current?.focus();
            else focusResult(position + (event.key === 'ArrowDown' ? 1 : -1));
          }}><span>{node.label}</span><small>{stats.counts[i]} / {node.albums.length} {copy.albums}</small></button></li>;
        })}</ul>
        {match.length > pageSize && <div className="semanticPagination">
          <button type="button" disabled={page === 0} onClick={() => { setPage(page - 1); requestAnimationFrame(() => focusResult(0)); }}>{copy.prev}</button>
          <span>{page + 1} / {Math.ceil(match.length / pageSize)}</span>
          <button type="button" disabled={(page + 1) * pageSize >= match.length}
            onClick={() => { setPage(page + 1); requestAnimationFrame(() => focusResult(0)); }}>{copy.next}</button>
        </div>}
      </>}
    </div>
  </div>;
}

