'use client';

import CoverImage from '@/components/common/cover-image';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { classicalEntries, type Kind, type Library } from '@/lib/classical';

const labels = { composers: '作曲家', works: '作品', recordings: '录音', releases: '唱片' };
const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function ClassicalBrowser() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [error, setError] = useState(false);
  const [kind, setKind] = useState<Kind>('composers');
  const [query, setQuery] = useState('');
  const [rated, setRated] = useState(false);
  const [sort, setSort] = useState('title');
  useEffect(() => {
    const controller = new AbortController();
    fetch(base + '/data/classical.json', { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then(setLibrary).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  const entries = useMemo(() => {
    if (!library) return [];
    const term = query.trim().toLowerCase();
    return classicalEntries(library, kind).filter(entry =>
      (!rated || entry.rating !== null) && [entry.title, ...entry.metadata.map(([, value]) => value)].join(' ').toLowerCase().includes(term)
    ).sort((a, b) => (sort === 'rating' ? (b.rating ?? -1) - (a.rating ?? -1) : 0) || a.title.localeCompare(b.title, 'zh'));
  }, [library, kind, query, rated, sort]);

  return <>
    <div className="classicalFilters">
      <label>类别<select value={kind} onChange={e => { setKind(e.target.value as Kind); setRated(false); }}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>搜索<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <label>评分筛选<select value={String(rated)} disabled={kind === 'composers'} onChange={e => setRated(e.target.value === 'true')}>
        <option value="false">全部</option><option value="true">已有个人评分</option>
      </select></label>
      <label>排序<select value={sort} onChange={e => setSort(e.target.value)}>
        <option value="title">名称</option><option value="rating">个人评分</option>
      </select></label>
    </div>
    {!entries.length && <p role="status">{error ? '古典音乐数据暂时无法加载。' : !library ? '正在加载…' :
      library[kind].length ? '没有符合条件的条目。' : '还没有公开的' + labels[kind] + '资料。'}</p>}
    <div className="classicalItems" data-ambient-visible="">
      {entries.map(entry => <details key={entry.id}>
        <summary>{entry.title}{entry.rating !== null && <span>{entry.rating} / 10</span>}</summary>
        {entry.cover && <CoverImage src={base + entry.cover} width={240} height={240} alt={entry.title + ' · 唱片封面'} loading="lazy" />}
        <dl>{entry.metadata.filter(([, value]) => value !== null && value !== '').map(([label, value]) =>
          <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>
        {entry.events.length > 0 && <ul>{entry.events.map(event =>
          <li key={event.id}>{event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}</li>)}</ul>}
      </details>)}
    </div>
  </>;
}
