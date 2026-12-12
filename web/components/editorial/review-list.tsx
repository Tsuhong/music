'use client';

import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import CoverImage from '@/components/common/cover-image';
import { editorialBase, reviewUrl, type ReviewIndex } from '@/lib/editorial-links';
import { categories } from '../../../shared/utils/editorial.mjs';

function filtersFromURL() {
  const params = new URLSearchParams(window.location.search);
  return { category: params.get('category') ?? '', year: params.get('year') ?? '', query: params.get('q') ?? '', old: params.get('sort') === 'old' };
}
const defaults = { category: '', year: '', query: '', old: false };

export default function ReviewList({ rows }: { rows: ReviewIndex[] }) {
  const [filters, setFilters] = useState(defaults);
  const [count, setCount] = useState(12);
  const [fulltext, setFulltext] = useState<Record<string, string> | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const query = filters.query.trim().toLowerCase();
  useEffect(() => {
    const restore = () => {
      setFilters(filtersFromURL());
      const saved = history.state?.reviewScroll;
      if (saved) setCount(saved.count);
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  useEffect(() => {
    if (!query || fulltext) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(editorialBase + '/data/reviews-search.json', { signal: controller.signal }).then(response => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      }).then(data => { setFulltext(data); setSearchFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setSearchFailed(true); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, fulltext]);

  function change(next: typeof defaults) {
    setFilters(next);
    setCount(12);
    const url = new URL(window.location.href);
    const params = { category: next.category, year: next.year, q: next.query, sort: next.old ? 'old' : '' };
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState({ ...history.state, reviewScroll: null }, '', url);
  }
  function savePosition() {
    history.replaceState({ ...history.state, reviewScroll: { y: window.scrollY, count } }, '');
  }
  useEffect(() => {
    const y = history.state?.reviewScroll?.y;
    if (typeof y !== 'number' || query && !fulltext && !searchFailed) return;
    const frame = requestAnimationFrame(() => window.scrollTo(0, y));
    return () => cancelAnimationFrame(frame);
  }, [count, query, fulltext, searchFailed]);

  const years = [...new Set(rows.map(row => row.writtenOn.slice(0, 4)))];
  const visible = rows.filter(row =>
    (!filters.category || filters.category === row.category) && (!filters.year || row.writtenOn.startsWith(filters.year)) &&
    (!query || [row.title, row.subtitle, row.excerpt, ...row.tags, fulltext?.[row.slug],
      ...row.relatedMusic.flatMap(item => [item.title, item.artist])].some(value => value?.toLowerCase().includes(query))));
  if (filters.old) visible.sort((a, b) => a.writtenOn.localeCompare(b.writtenOn));
  if (!rows.length) return <p className="editorialEmpty">還沒有公開的音樂評論。</p>;

  return <>
    <div className="editorialFilters">
      <label>搜尋<input type="search" placeholder="標題、正文、關聯音樂" value={filters.query} onChange={e => change({ ...filters, query: e.target.value })} /></label>
      <label>類別<select value={filters.category} onChange={e => change({ ...filters, category: e.target.value })}>
        <option value="">全部類別</option>
        {Object.entries(categories).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select></label>
      <label>年份<select value={filters.year} onChange={e => change({ ...filters, year: e.target.value })}>
        <option value="">全部年份</option>{years.map(year => <option key={year}>{year}</option>)}
      </select></label>
      <label>排序<select value={String(filters.old)} onChange={e => change({ ...filters, old: e.target.value === 'true' })}>
        <option value="false">由新到舊</option><option value="true">由舊到新</option>
      </select></label>
    </div>
    {!visible.length && <p className="editorialEmpty" role="status">{query && !fulltext && !searchFailed ? '正在搜尋正文…' : '沒有符合條件的評論。'}</p>}
    {query && searchFailed && <p role="status">正文搜尋暫時不可用，仍可搜尋標題、摘要和關聯音樂。</p>}
    <div className="reviewStream">
      {visible.slice(0, count).map(row => <article className={row.cover ? 'reviewRow withCover' : 'reviewRow'} key={row.slug}>
        <div>
          <p className="editorialMeta"><time dateTime={row.writtenOn}>{row.writtenOn}</time> · {categories[row.category as keyof typeof categories]} · {row.minutes} 分鐘</p>
          <h2 data-heading="secondary" lang={headingLanguage(row.title)}><Link href={reviewUrl(row.slug)} prefetch={false} onClick={savePosition}>{row.title}</Link></h2>
          {row.subtitle && <p className="editorialSubtitle">{row.subtitle}</p>}
          {row.excerpt && <p>{row.excerpt}</p>}
          {row.relatedMusic.length > 0 && <p className="editorialMeta">{row.relatedMusic.map(item => item.title).join(' · ')}</p>}
          {!!row.tags.length && <p className="editorialMeta">{row.tags.join(' / ')}</p>}
          <Link className="editorialRead" href={reviewUrl(row.slug)} prefetch={false} onClick={savePosition}>閲讀全文 <span aria-hidden="true">→</span></Link>
        </div>
        {row.cover && <CoverImage src={editorialBase + row.cover} alt="" loading="lazy" />}
      </article>)}
    </div>
    {visible.length > count && <button className="editorialMore" onClick={() => setCount(count + 12)}>載入更多</button>}
  </>;
}
