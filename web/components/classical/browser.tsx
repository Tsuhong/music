'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import CoverImage from '@/components/common/cover-image';
import { MusicBacklinks, useEditorialBacklinks } from '@/components/editorial/backlinks';
import { classicalCatalog, classicalLabels, classicalRelations, isClassicalKind, type Catalog, type Entry, type Kind, type Library } from '@/lib/classical';
import { classicalUrl, type Backlinks } from '@/lib/editorial-links';

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const relationLabels = { composers: '作曲家', works: '作品', recordings: '錄音版本', releases: '收錄唱片' };
const kinds = Object.keys(classicalLabels) as Kind[];

function EntryLink({ entry, selected, showCover = false }: { entry: Entry; selected?: boolean; showCover?: boolean }) {
  return <Link className="classicalEntryLink" href={classicalUrl(entry.kind, entry.id)} scroll={false} aria-current={selected ? 'page' : undefined}>
    {showCover && entry.cover && <CoverImage src={base + entry.cover} width={48} height={48} alt="" loading="lazy" />}
    <span className="classicalEntryText">
      <span className="musicName" lang={headingLanguage(entry.title)}>{entry.title}</span>
      {entry.subtitle && <span className="classicalEntrySubtitle">{entry.subtitle}</span>}
    </span>
    {entry.rating !== null && <span className="classicalRating">{entry.rating} / 10</span>}
  </Link>;
}

function CatalogList({ catalog, kind, selectedId }: { catalog: Catalog; kind: Kind; selectedId: string | null }) {
  const [query, setQuery] = useState('');
  const [rated, setRated] = useState(false);
  const [sort, setSort] = useState('title');
  const entries = useMemo(() => {
    const term = query.trim().toLowerCase();
    return [...catalog[kind].values()].filter(entry => {
      if (rated && entry.rating === null) return false;
      if (!term) return true;
      const names = classicalRelations(catalog, entry).flatMap(section => section.items.map(item => item.title));
      return [entry.title, entry.subtitle, ...entry.metadata.map(([, value]) => value), ...names]
        .join(' ').toLowerCase().includes(term);
    }).sort((a, b) => (sort === 'rating' ? (b.rating ?? -1) - (a.rating ?? -1) : 0) || a.title.localeCompare(b.title, 'zh'));
  }, [catalog, kind, query, rated, sort]);

  return <section className="classicalList" aria-label={classicalLabels[kind] + '列表'}>
    <div className="classicalFilters">
      <label>搜尋<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>排序<select value={sort} onChange={event => setSort(event.target.value)}>
        <option value="title">名稱</option><option value="rating">個人評分</option>
      </select></label>
      {kind !== 'composers' && <label>評分篩選<select value={String(rated)} onChange={event => setRated(event.target.value === 'true')}>
        <option value="false">全部</option><option value="true">已有個人評分</option>
      </select></label>}
    </div>
    {entries.length ? <ul className="classicalEntryList">
      {entries.map(entry => <li key={entry.id}><EntryLink entry={entry} selected={entry.id === selectedId} showCover /></li>)}
    </ul> : <p role="status">{catalog[kind].size ? '沒有符合條件的條目。' : '還沒有公開的' + classicalLabels[kind] + '資料。'}</p>}
  </section>;
}

function EntryDetail({ catalog, entry, backlinks }: { catalog: Catalog; entry: Entry; backlinks?: Backlinks }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, [entry]);

  const metadata = entry.metadata.filter(([, value]) => value !== null && value !== '');
  return <article aria-labelledby="classical-detail-title">
    <header className="classicalDetailHeader">
      {entry.cover && <CoverImage className="classicalDetailCover" src={base + entry.cover} width={240} height={240} alt={entry.title + ' · 唱片封面'} />}
      <div>
        <h2 ref={heading} id="classical-detail-title" tabIndex={-1} data-heading="secondary" lang={headingLanguage(entry.title)}>{entry.title}</h2>
        {entry.rating !== null && <div className="classicalRating">個人評分 {entry.rating} / 10</div>}
        {metadata.length > 0 && <dl>
          {metadata.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
        </dl>}
      </div>
    </header>
    {classicalRelations(catalog, entry).map(({ kind, items }) => <section key={kind} className="classicalRelation">
      <h3 data-heading="section">{entry.kind === 'releases' ? '收錄錄音' : relationLabels[kind]}</h3>
      {items.length ? <ul className="classicalEntryList">
        {items.map(item => <li key={item.id}><EntryLink entry={item} showCover /></li>)}
      </ul> : <p>收藏庫暫無相關{classicalLabels[kind]}。</p>}
    </section>)}
    {entry.events.length > 0 && <section className="classicalRelation">
      <h3 data-heading="section">聆聽記錄</h3>
      <ul>{entry.events.map(event => <li key={event.id}>
        {event.listenedOn ?? '日期未知'} · {event.rating ?? '—'} / 10 {event.comment}
      </li>)}</ul>
    </section>}
    <MusicBacklinks links={backlinks} />
  </article>;
}

export default function ClassicalBrowser() {
  const params = useSearchParams();
  const requestedKind = params.get('kind');
  const kind = isClassicalKind(requestedKind) ? requestedKind : 'composers';
  const selectedId = isClassicalKind(requestedKind) ? params.get('id') : null;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState(false);
  const related = useEditorialBacklinks();

  useEffect(() => {
    const controller = new AbortController();
    fetch(base + '/data/classical.json', { signal: controller.signal }).then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).then((data: Library) => setCatalog(classicalCatalog(data)))
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);

  const selected = selectedId ? catalog?.[kind].get(selectedId) : undefined;
  return <>
    <nav className="classicalCategories" aria-label="古典音樂類別">
      {kinds.map(item => <Link key={item} href={classicalUrl(item)} scroll={false} aria-current={item === kind ? 'page' : undefined}>
        {classicalLabels[item]}
      </Link>)}
    </nav>
    {catalog ? <div className="classicalBrowser" data-entry-selected={selectedId ? '' : undefined}>
      <CatalogList key={kind} catalog={catalog} kind={kind} selectedId={selectedId} />
      <div className="classicalDetail" data-ambient-visible="">
        {selectedId && <Link className="classicalReturn" href={classicalUrl(kind)} scroll={false}>← 返回{classicalLabels[kind]}列表</Link>}
        {selected ? <EntryDetail catalog={catalog} entry={selected} backlinks={related['classical/' + kind + '/' + selected.id]} /> :
          <p role="status">{selectedId ? '找不到這個條目。' : catalog[kind].size ? '選擇條目以查看詳情。' : null}</p>}
      </div>
    </div> : <p role="status">{error ? '古典音樂資料暫時無法載入。' : '正在載入…'}</p>}
  </>;
}
