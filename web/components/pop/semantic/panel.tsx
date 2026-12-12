'use client';

import { useMemo, type ReactNode, type RefObject } from 'react';
import { headingLanguage } from '../../../../shared/utils/heading-language.mjs';
import type { Album } from '../album-lab-v2';
import type { Copy } from './copy';
import { otherEnd, type GraphIndex, type GraphStats } from './model';

export default function SemanticPanel({ index, stats, id, records, combo, hasSelection, collapsed, panelRef, copy,
  close, collapse, focus, add, select, renderAlbums }: {
  index: GraphIndex;
  stats: GraphStats;
  id: number | null;
  records: Album[];
  combo: boolean;
  hasSelection: boolean;
  collapsed: boolean;
  panelRef: RefObject<HTMLElement | null>;
  copy: Copy;
  close: () => void;
  collapse: () => void;
  focus: (i: number) => void;
  add: (i: number) => void;
  select: (i: number) => void;
  renderAlbums: (albums: Album[]) => ReactNode;
}) {
  const node = id === null ? null : index.graph.nodes[id];
  const aggregates = useMemo(() => {
    let ratingTotal = 0, rated = 0;
    const genres = new Map<string, number>();
    for (const album of records) {
      if (album.userRating !== null && Number.isFinite(album.userRating)) {
        ratingTotal += album.userRating;
        rated++;
      }
      for (const genre of new Set(album.genres)) genres.set(genre, (genres.get(genre) ?? 0) + 1);
    }
    return {
      average: rated ? (ratingTotal / rated).toFixed(1) : '—',
      genres: [...genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    };
  }, [records]);
  const links = useMemo(() => id === null ? [] : [...index.links[id]].sort((a, b) =>
    stats.edges[b][4] - stats.edges[a][4] || index.graph.edges[b][4] - index.graph.edges[a][4] || a - b), [id, index, stats]);

  return <aside className={'semanticPanel' + (collapsed ? ' isCollapsed' : '')} aria-labelledby="semantic-panel-title" ref={panelRef} tabIndex={-1}>
    <header>
      <div><h2 id="semantic-panel-title" data-heading="section" lang={combo ? undefined : headingLanguage(node?.label)}>{combo ? copy.results : node?.label}</h2>
        <p aria-live="polite">{copy.eligible} {records.length} {copy.albums}{node && <> · {copy.total} {node.albums.length}</>}</p></div>
      <button className="semanticCollapse" type="button" aria-expanded={!collapsed} aria-controls="semantic-panel-body" onClick={collapse}>{collapsed ? copy.expand : copy.collapse}</button>
      <button type="button" aria-label={copy.close} title={copy.close} onClick={close}>×</button>
    </header>
    <div id="semantic-panel-body" hidden={collapsed}>
      {id !== null && !combo && <>
        <p>{copy.average} <strong>{aggregates.average}</strong>{aggregates.average !== '—' && ' / 10'}</p>
        <div className="semanticPanelActions">
          <button type="button" onClick={() => focus(id)}>{copy.focus}</button>
          <button type="button" onClick={() => add(id)}>{copy.add}</button>
        </div>
      </>}
      {combo && !hasSelection && <p>{copy.noSelection}</p>}
      <section>
        {!combo && <h3>{copy.records}</h3>}
        {!records.length ? <p role="status">{copy.noAlbums}</p> : renderAlbums(records)}
      </section>
      {id !== null && !combo && <>
        <details key={id} className="semanticRelated"><summary>{copy.related} · {links.length}</summary>
          {!links.length && <p>{copy.noRelated}</p>}
          <ul>{links.map(edge => {
            const row = stats.edges[edge], all = index.graph.edges[edge];
            const neighbor = otherEnd(row, id);
            return <li key={edge}><button type="button" onClick={() => select(neighbor)}>
              <span>{index.graph.nodes[neighbor].label}</span>
              <small>{row[2]} / {all[2]} {copy.albums} · J {row[3].toFixed(2)} · w {row[4].toFixed(2)}</small>
            </button></li>;
          })}</ul>
        </details>
        <details className="semanticRelated"><summary>{copy.genres}</summary>
          {aggregates.genres.length ? <><p>{copy.multiGenre}</p><ul>{aggregates.genres.map(([genre, count]) =>
            <li className="semanticGenre" key={genre}><span>{genre}</span><small>{count} {copy.albums}</small></li>)}</ul></> : <p>—</p>}
        </details>
      </>}
    </div>
  </aside>;
}

