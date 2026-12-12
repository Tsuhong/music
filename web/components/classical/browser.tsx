'use client';

import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import CoverImage from '@/components/common/cover-image';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { classicalEntries, type Kind, type Library } from '@/lib/classical';
import { MusicBacklinks, useEditorialBacklinks } from '@/components/editorial/backlinks';

const labels = { composers: '作曲家', works: '作品', recordings: '錄音', releases: '唱片' };
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function ClassicalBrowser() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState(false);
  const [kind, setKind] = useState<Kind>('composers');
  const [query, setQuery] = useState('');
  const [rated, setRated] = useState(false);
  const [sort, setSort] = useState('title');
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const related = useEditorialBacklinks();
  useEffect(() => {
    const controller = new AbortController();
    fetch(base + '/data/classical.json', { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then((data: Library) => {
      const params = new URLSearchParams(window.location.search);
      const kind = params.get('kind');
      const id = params.get('id');
      if (kind && id && Object.hasOwn(labels, kind)) {
        setKind(kind as Kind);
        setDeepLink(id);
      }
      setLibrary(data);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  const entries = useMemo(() => {
    if (!library) return [];
    const term = query.trim().toLowerCase();
    return classicalEntries(library, kind).filter(entry =>
      (!rated || entry.rating !== null) && [entry.title, ...entry.metadata.map(([, value]) => value)].join(' ').toLowerCase().includes(term)
    ).sort((a, b) => (sort === 'rating' ? (b.rating ?? -1) - (a.rating ?? -1) : 0) || a.title.localeCompare(b.title, 'zh'));
  }, [library, kind, query, rated, sort]);
  useEffect(() => {
    const entry = deepLink ? document.getElementById('classical-' + deepLink) : null;
    if (!(entry instanceof HTMLDetailsElement)) return;
    entry.open = true;
    entry.scrollIntoView({ block: 'start' });
  }, [deepLink, entries]);

  return <>
    <div className="classicalFilters">
      <label>類別<select value={kind} onChange={e => { setKind(e.target.value as Kind); setRated(false); setDeepLink(null); }}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>搜尋<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label>評分篩選<select value={String(rated)} disabled={kind === 'composers'} onChange={e => setRated(e.target.value === 'true')}>
        <option value="false">全部</option><option value="true">已有個人評分</option>
      </select></label>
      <label>排序<select value={sort} onChange={e => setSort(e.target.value)}>
        <option value="title">名稱</option><option value="rating">個人評分</option>
      </select></label>
    </div>
    {!entries.length && <p role="status">{error ? '古典音樂數據暫時無法載入。' : !library ? '正在載入…' :
      library[kind].length ? '沒有符合條件的條目。' : '還沒有公開的' + labels[kind] + '資料。'}</p>}
    <div className="classicalItems" data-ambient-visible="">
      {entries.map(entry => <details key={entry.id} id={'classical-' + entry.id}>
        <summary><span className="musicName" lang={headingLanguage(entry.title)}>{entry.title}</span>{entry.rating !== null && <span className="classicalRating">{entry.rating} / 10</span>}</summary>
        {entry.cover && <CoverImage src={base + entry.cover} width={240} height={240} alt={entry.title + ' · 唱片封面'} loading="lazy" />}
        <dl>{entry.metadata.filter(([, value]) => value !== null && value !== '').map(([label, value]) =>
          <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>
        {entry.events.length > 0 && <ul>{entry.events.map(event =>
          <li key={event.id}>{event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}</li>)}</ul>}
        <MusicBacklinks links={related['classical/' + kind + '/' + entry.id]} />
      </details>)}
    </div>
  </>;
}
