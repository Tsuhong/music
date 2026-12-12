'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { IssueSummary } from '@/lib/editorial';
import { quarterUrl } from '@/lib/editorial-links';
import { seasonNames } from '../../../shared/utils/seasons.mjs';

export default function QuarterPicker({ archive, period }: { archive: IssueSummary[]; period: string }) {
  const router = useRouter();
  const [selected, setSelected] = useState(period);
  const current = archive.find(row => row.id === selected) ?? archive[0];
  const years = [...new Set(archive.map(row => row.year))];
  const inYear = archive.filter(row => row.year === current.year);
  return <form className="editorialFilters quarterPicker" onSubmit={event => {
    event.preventDefault();
    router.push(quarterUrl(selected));
  }}>
    <label>年份<select value={current.year} onChange={event => {
      const next = archive.find(row => row.year === Number(event.target.value));
      if (next) setSelected(next.id);
    }}>{years.map(year => <option key={year}>{year}</option>)}</select></label>
    <label>季節<select value={current.id} onChange={event => setSelected(event.target.value)}>
      {inYear.map(row => <option value={row.id} key={row.id}>{seasonNames[row.season as keyof typeof seasonNames]}</option>)}
    </select></label><button type="submit">查看</button>
  </form>;
}
