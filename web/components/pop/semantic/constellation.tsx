'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Album } from '../album-lab-v2';
import { language } from './copy';
import { useSemanticEnglish } from './language';
import { bounds, focusNeighborhood, indexGraph, matchingAlbums, measureGraph, type Camera, type Point, type SemanticGraph } from './model';
import SemanticPanel from './panel';
import DescriptorSearch from './search';
import Sky from './sky';
import type { Viewport } from './viewport';
import './constellation.css';

type Filters = { genres: string[]; genreMode: 'any' | 'all'; tags: string[]; tagMode: 'any' | 'all'; query: string };
type Props = {
  all: Album[];
  data: Album[];
  ready: boolean;
  albumError: boolean;
  filters: Filters;
  detailOpen: boolean;
  renderAlbums: (records: Album[]) => ReactNode;
};
type Focus = { id: number; second: boolean };
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const fitNextFrame = (action: () => void) => requestAnimationFrame(action);

export default function SemanticConstellation(props: Props) {
  const english = useSemanticEnglish();
  const copy = language(english);
  const [graph, setGraph] = useState<SemanticGraph | null>(null);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = page.current!;
    const measure = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      element.style.setProperty('--semantic-top', `${top}px`);
    };
    const observer = new ResizeObserver(measure);
    for (const header of [element.previousElementSibling, document.querySelector('.siteNav')]) {
      if (header) observer.observe(header);
    }
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch(base + '/data/semantic-graph.json', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Descriptor graph request failed: ' + response.status);
        const graph = await response.json() as SemanticGraph;
        if (graph.schema !== 1 || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)
          || !Array.isArray(graph.groups) || !Number.isFinite(graph.smoothing)) throw new Error('Invalid descriptor graph');
        if (!controller.signal.aborted) setGraph(graph);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  return <div className="semanticPage" ref={page}>
    {(failed || props.albumError || !graph || !props.ready || !graph.nodes.length) &&
      <h1 className="semanticLoadingTitle" data-heading="secondary">{copy.title}</h1>}
    {failed || props.albumError ? <div className="semanticLoading" role="status">
      <p>{copy.failed}</p><button type="button" onClick={() => {
        if (props.albumError) window.location.reload();
        else { setFailed(false); setRetry(retry + 1); }
      }}>{copy.retry}</button>
    </div> : !graph || !props.ready ? <p className="semanticLoading" role="status">{copy.loading}</p>
      : !graph.nodes.length ? <p className="semanticLoading" role="status">{copy.empty}</p>
        : <Explorer key={graph.fingerprint} {...props} graph={graph} english={english}/>}
  </div>;
}

function Explorer({ all, data, filters, graph, english, detailOpen, renderAlbums }: Props & { graph: SemanticGraph; english: boolean }) {
  const copy = language(english);
  const index = useMemo(() => indexGraph(graph), [graph]);
  const filtered = filters.genres.length > 0 || filters.tags.length > 0 || Boolean(filters.query);
  const eligible = useMemo(() => new Set(data.map(album => album.id)), [data]);
  const stats = useMemo(() => measureGraph(index, filtered ? eligible : undefined), [index, filtered, eligible]);
  const [combo, setCombo] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [combine, setCombine] = useState<'any' | 'all'>('any');
  const [selected, setSelected] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [fromFocus, setFromFocus] = useState<{ focus: Focus; camera: Camera }[]>([]);
  const [cluster, setCluster] = useState<string | null>(null);
  const [density, setDensity] = useState(40);
  const [colors, setColors] = useState(true);
  const [labels, setLabels] = useState(true);
  const [search, setSearch] = useState(false);
  const [settings, setSettings] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [override, setOverride] = useState<Point[] | null>(null);
  const arrangement = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const viewport = useRef<Viewport>(null);
  const registerViewport = useCallback((view: Viewport | null) => { viewport.current = view; }, []);
  const searchInput = useRef<HTMLInputElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const panelOrigin = useRef<HTMLElement | null>(null);
  const beforeFocus = useRef<Camera | null>(null);
  const nudge = useRef<number>(0);

  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', change);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      window.clearTimeout(nudge.current);
    };
  }, []);

  const neighborhood = useMemo(() => focus ? focusNeighborhood(index, stats, focus.id, focus.second) : null,
    [index, stats, focus]);
  const highlighted = useMemo(() => new Set(combo ? tags.flatMap(id => {
    const i = index.byId.get(id);
    return i === undefined ? [] : [i];
  }) : selected === null ? [] : [selected]), [combo, index, selected, tags]);

  const results = useMemo(() => {
    if (!panelOpen) return [];
    const selection = combo ? tags : selected === null ? [] : [graph.nodes[selected].id];
    const matches = matchingAlbums(index, eligible, selection, combo ? combine : 'all');
    const seen = new Set<string>();
    return data.filter(({ id }) => matches.has(id) && !seen.has(id) && seen.add(id));
  }, [panelOpen, data, index, eligible, graph, combo, tags, combine, selected]);

  const showPanel = (origin?: HTMLElement | null, focusPanel = false) => {
    if (origin) panelOrigin.current = origin;
    else if (!panelOpen && document.activeElement instanceof HTMLElement) panelOrigin.current = document.activeElement;
    setPanelOpen(true);
    setCollapsed(false);
    if (focusPanel) fitNextFrame(() => panel.current?.focus({ preventScroll: true }));
  };
  const closePanel = (restore = true) => {
    window.clearTimeout(nudge.current);
    setPanelOpen(false);
    setSelected(null);
    if (restore) {
      const origin = panelOrigin.current;
      const target = origin?.isConnected && origin.getClientRects().length ? origin : searchInput.current;
      target?.focus({ preventScroll: true });
    }
  };

  const exitFocus = (restore = true) => {
    window.clearTimeout(nudge.current);
    setFocus(null);
    setFromFocus([]);
    if (restore && beforeFocus.current) viewport.current?.flyTo(beforeFocus.current);
    beforeFocus.current = null;
  };
  const fit = () => {
    exitFocus(false);
    setCluster(null);
    fitNextFrame(() => viewport.current?.fit());
  };
  const pickCluster = (id: string) => {
    if (!id) { fit(); return; }
    const group = index.groups.get(id);
    if (!group) return;
    exitFocus(false);
    setCluster(id);
    viewport.current?.showCluster(group.members.map(i => (override ?? graph.nodes)[i]), panel.current);
    setSettings(false);
    settingsButton.current?.focus({ preventScroll: true });
  };

  const startFocus = (id: number) => {
    if (combo) return;
    window.clearTimeout(nudge.current);
    const view = viewport.current;
    if (!view) return;
    const camera = view.getCamera();
    if (!focus) beforeFocus.current = camera;
    else if (focus.id !== id) setFromFocus(previous => [...previous, { focus, camera }]);
    const next = { id, second: focus?.id === id && focus.second };
    setSelected(id);
    setFocus(next);
    showPanel();
    fitNextFrame(() => view.showFocus(focusNeighborhood(index, stats, id, next.second), panel.current));
  };
  const changeDepth = (second: boolean) => {
    if (!focus) return;
    setFocus({ ...focus, second });
    fitNextFrame(() => viewport.current?.showFocus(focusNeighborhood(index, stats, focus.id, second), panel.current));
  };
  const goBack = () => {
    const previous = fromFocus.at(-1);
    if (!previous) { exitFocus(); return; }
    setFromFocus(fromFocus.slice(0, -1));
    setFocus(previous.focus);
    setSelected(previous.focus.id);
    viewport.current?.flyTo(previous.camera);
  };

  const select = (id: number | null, shift = false, locate = false, fromSearch = false) => {
    window.clearTimeout(nudge.current);
    if (id === null) {
      if (!combo) closePanel(false);
      return;
    }
    if (combo || shift) {
      if (!combo) {
        setCombo(true);
        setSelected(null);
        exitFocus();
      }
      const key = graph.nodes[id].id;
      setTags(current => current.includes(key) ? current.filter(tag => tag !== key) : [...current, key]);
    } else {
      setSelected(id);
      if (locate && focus && !neighborhood?.points.has(id)) exitFocus(false);
    }
    if (locate && cluster && graph.nodes[id].community !== cluster) setCluster(null);
    showPanel(fromSearch ? searchInput.current : undefined, fromSearch);
    if (locate) fitNextFrame(() => viewport.current?.locate(id, panel.current));
    else nudge.current = window.setTimeout(() => viewport.current?.ensureVisible(id, panel.current), 355);
  };
  const toggleMode = () => {
    if (!combo) {
      exitFocus();
      setCombo(true);
      setSelected(null);
      showPanel();
    } else {
      setCombo(false);
      setTags([]);
      setCombine('any');
      closePanel();
    }
  };

  const reArrange = () => {
    exitFocus(false);
    setCluster(null);
    const next = ++arrangement.current;
    const angle = next * Math.PI * (3 - Math.sqrt(5));
    const centers = new Map(graph.groups.map(group => {
      const box = bounds(group.members.map(i => graph.nodes[i]));
      return [group.id, { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }];
    }));
    const rotate = (point: Point, a: number) => ({
      x: point.x * Math.cos(a) - point.y * Math.sin(a), y: point.x * Math.sin(a) + point.y * Math.cos(a),
    });
    setOverride(graph.nodes.map(node => {
      const center = node.community ? centers.get(node.community) : undefined;
      if (!center) return rotate(node, angle);
      const shifted = rotate(center, angle);
      const local = rotate({ x: node.x - center.x, y: node.y - center.y }, -angle * .52);
      return { x: shifted.x + local.x, y: shifted.y + local.y };
    }));
    fitNextFrame(() => viewport.current?.fit());
  };

  const toggleFullscreen = async () => {
    if (pseudoFullscreen) { setPseudoFullscreen(false); return; }
    if (fullscreen) { await document.exitFullscreen(); return; }
    try {
      if (!stage.current?.requestFullscreen) throw new Error();
      await stage.current.requestFullscreen();
    } catch {
      setPseudoFullscreen(true);
    }
  };

  const describeFilters = [
    filters.genres.length ? copy.genre + ' ' + filters.genres.join(filters.genreMode === 'all' ? ' ∩ ' : ' ∪ ') : '',
    filters.tags.length ? copy.globalTags + ' ' + filters.tags.join(filters.tagMode === 'all' ? ' ∩ ' : ' ∪ ') : '',
    filters.query ? copy.globalQuery + ' “' + filters.query + '”' : '',
  ].filter(Boolean);

  return <div ref={stage} className={'semanticStage' + (pseudoFullscreen ? ' isFullscreen' : '')}
    data-view={focus ? 'focus' : cluster ? 'cluster' : 'global'} onKeyDown={event => {
      if (event.key !== 'Escape' || detailOpen) return;
      if (search) { setSearch(false); searchInput.current?.focus(); }
      else if (settings) { setSettings(false); settingsButton.current?.focus(); }
      else if (panelOpen) closePanel();
      else if (focus) exitFocus();
      else if (pseudoFullscreen) setPseudoFullscreen(false);
      else return;
      event.stopPropagation();
      event.preventDefault();
    }}>
    <Sky index={index} onViewport={registerViewport} override={override} english={english}
      scene={{ stats, selected: highlighted, neighborhood, cluster, density, colors, labels, combo }}
      onSelect={select} onFocus={startFocus} onReset={fit} onDragStart={() => window.clearTimeout(nudge.current)}/>
    <div className="semanticTop">
      <h1 className="semanticHeading" data-heading="secondary">{copy.title}</h1>
      <div className="semanticToolbar" role="group" aria-label={copy.controls}>
        <DescriptorSearch index={index} stats={stats} copy={copy} open={search} input={searchInput}
          setOpen={value => { setSearch(value); if (value) setSettings(false); }} choose={id => select(id, false, true, true)}/>
        <div className="semanticActions">
          <button type="button" aria-pressed={!combo} onClick={() => { if (combo) toggleMode(); }}>{copy.free}</button>
          <button type="button" aria-pressed={combo} onClick={() => { if (!combo) toggleMode(); }}>{copy.combo}</button>
          <div className="semanticSettings">
            <button type="button" ref={settingsButton} aria-expanded={settings} aria-controls="semantic-settings"
              onClick={() => { setSettings(!settings); setSearch(false); }}>{copy.settings}</button>
            <div className="semanticPopover" id="semantic-settings" hidden={!settings}>
              <label className="semanticDensity">{copy.density}
                <input type="range" min="0" max="100" value={density} onChange={event => setDensity(+event.target.value)}/>
                <span><small>{copy.strongest}</small><small>{copy.rich}</small></span>
              </label>
              <label><input type="checkbox" checked={colors} onChange={event => setColors(event.target.checked)}/> {copy.color}</label>
              <label><input type="checkbox" checked={labels} onChange={event => setLabels(event.target.checked)}/> {copy.labels}</label>
              {!!graph.groups.length && <label>{copy.clusters}
                <select value={cluster ?? ''} onChange={event => pickCluster(event.target.value)}>
                  <option value="">{copy.allClusters}</option>
                  {graph.groups.map(group => <option value={group.id} key={group.id}>{group.label}</option>)}
                </select></label>}
              <div className="semanticPanelActions">
                <button type="button" onClick={reArrange}>{copy.relayout}</button>
                {override && <button type="button" onClick={() => {
                  setOverride(null); exitFocus(false); setCluster(null);
                  fitNextFrame(() => viewport.current?.fit());
                }}>{copy.restore}</button>}
              </div>
            </div>
          </div>
          <button type="button" onClick={fit}>{copy.fit}</button>
          <button type="button" onClick={toggleFullscreen}>{fullscreen || pseudoFullscreen ? copy.exitFull : copy.full}</button>
        </div>
      </div>
      <div className="semanticStats" aria-live="polite">
        <span>{copy.total} {all.length} {copy.albums}</span><span>{copy.eligible} {eligible.size} {copy.albums}</span>
        {!!describeFilters.length && <span className="semanticFilterScope" title={describeFilters.join(' · ')}>{copy.global} · {describeFilters.join(' · ')}</span>}
      </div>
      {cluster && !focus && <div className="semanticContext">
        <span>{index.groups.get(cluster)?.label}</span><button type="button" onClick={fit}>{copy.fit}</button>
      </div>}
      {focus && <div className="semanticContext" aria-label={graph.nodes[focus.id].label}>
        <button type="button" aria-pressed={!focus.second} onClick={() => changeDepth(false)}>{copy.direct}</button>
        <button type="button" aria-pressed={focus.second} onClick={() => changeDepth(true)}>{copy.second}</button>
        {!!fromFocus.length && <button type="button" onClick={goBack}>{copy.stepBack}</button>}
        <button type="button" onClick={() => exitFocus()}>{copy.exitFocus}</button>
      </div>}
      {combo && <div className="semanticContext semanticCombo">
        <button type="button" aria-pressed={combine === 'any'} onClick={() => { setCombine('any'); showPanel(); }}>{copy.union}</button>
        <button type="button" aria-pressed={combine === 'all'} onClick={() => { setCombine('all'); showPanel(); }}>{copy.intersection}</button>
        <button type="button" disabled={!tags.length} onClick={() => { setTags([]); showPanel(); }}>{copy.clear}</button>
        {!panelOpen && <button type="button" onClick={() => showPanel()}>{copy.showResults}</button>}
        {!!tags.length && <div className="semanticChips">{tags.map((tag, i) => {
          const label = graph.nodes[index.byId.get(tag)!].label;
          return <button type="button" aria-label={copy.clear + ' ' + label} key={tag} onClick={event => {
            const buttons = event.currentTarget.parentElement?.querySelectorAll('button');
            (buttons?.[i + 1] ?? buttons?.[i - 1] ?? searchInput.current)?.focus();
            setTags(tags.filter(key => key !== tag));
            showPanel();
          }}>{label} ×</button>;
        })}</div>}
      </div>}
    </div>
    {panelOpen && (combo || selected !== null) && <SemanticPanel index={index} stats={stats} id={combo ? null : selected}
      combo={combo} hasSelection={tags.length > 0} records={results} panelRef={panel} copy={copy} collapsed={collapsed} close={closePanel}
      collapse={() => {
        setCollapsed(!collapsed);
        if (selected !== null) fitNextFrame(() => viewport.current?.ensureVisible(selected, panel.current));
      }} focus={startFocus} add={id => select(id, true)} select={id => select(id, false, true)} renderAlbums={renderAlbums}/>}
  </div>;
}

