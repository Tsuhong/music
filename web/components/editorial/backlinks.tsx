'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { editorialBase, quarterUrl, reviewUrl, type Backlinks } from '@/lib/editorial-links';

let index: Promise<Record<string, Backlinks>> | undefined;

export function useEditorialBacklinks() {
  const [data, setData] = useState<Record<string, Backlinks>>({});
  useEffect(() => {
    let active = true;
    index ??= fetch(editorialBase + '/data/editorial-related.json').then(response => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    }).catch(error => { index = undefined; throw error; });
    index.then(items => { if (active) setData(items); }).catch(() => {});
    return () => { active = false; };
  }, []);
  return data;
}

export function MusicBacklinks({ links }: { links?: Backlinks }) {
  if (!links || !links.reviews.length && !links.quarters.length) return null;
  return <section className="editorialBacklinks">
    {links.reviews.length > 0 && <>
      <h4>相關音樂評論</h4>
      <ul>{links.reviews.map(row => <li key={row.slug}><Link href={reviewUrl(row.slug)}>{row.title}</Link></li>)}</ul>
    </>}
    {links.quarters.length > 0 && <>
      <h4>入選季度推介</h4>
      <ul>{links.quarters.map(row => <li key={row.id + '/' + (row.trackId ?? '')}><Link href={quarterUrl(row.id)}>
        {row.title}{row.track ? ' · 單曲《' + row.track + '》' : ''}
      </Link></li>)}</ul>
    </>}
  </section>;
}
