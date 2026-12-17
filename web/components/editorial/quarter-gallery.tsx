import { headingLanguage } from '../../../shared/utils/heading-language.mjs';
import { groupQuarterSelections } from '../../../shared/utils/editorial.mjs';
import Link from 'next/link';
import CoverImage from '@/components/common/cover-image';
import { type Issue, type IssueSummary, type Selection } from '@/lib/editorial';
import { albumUrl, editorialBase, musicUrl, quarterUrl, reviewUrl } from '@/lib/editorial-links';
import { renderMarkdown } from '../../../shared/utils/markdown.mjs';
import QuarterPicker from './quarter-picker';

function Entry({ row, grouped }: { row: Selection; grouped: boolean }) {
  const duration = row.durationSeconds;
  const meta = [row.artist, row.year, row.genres?.join(' / '),
    duration && Math.floor(duration / 60) + ':' + String(duration % 60).padStart(2, '0')].filter(Boolean);
  const href = row.kind !== 'pop/tracks' && musicUrl(row);
  const Heading = grouped ? 'h4' : 'h3';
  const { html } = renderMarkdown(row.recommendationMarkdown, { assetPrefix: editorialBase, namespace: 'selection-' + row.selectionId });
  return <article className="galleryEntry">
    <figure><CoverImage src={editorialBase + (row.cover ?? '/cover-placeholder.svg')} alt={row.cover ? row.title + ' · 封面' : ''} loading="lazy" /></figure>
    <div className="galleryCopy">
      <Heading className="musicName" lang={headingLanguage(row.title)}>{href ? <Link href={href}>{row.title}</Link> : row.title}</Heading>
      {!!meta.length && <p className="editorialMeta">{meta.join(' · ')}</p>}
      {!!row.composers?.length && <p className="editorialMeta">作曲 · {row.composers.join('、')}</p>}
      {row.album && <p className="editorialMeta">所屬專輯 · <Link href={albumUrl(row.album.id)}>{row.album.title}</Link></p>}
      <div className="editorialMarkdown" dangerouslySetInnerHTML={{ __html: html }} />
      {!!row.links.length && <ul className="galleryLinks" aria-label="外部聆聽鏈接">{row.links.map(url =>
        <li key={url}><a href={url}>{new URL(url).hostname.replace(/^www\./, '')} ↗</a></li>)}</ul>}
      {!!row.reviews.length && <ul className="galleryLinks" aria-label="相關長評">{row.reviews.map(link =>
        <li key={link.slug}><Link href={reviewUrl(link.slug)}>{link.title}</Link></li>)}</ul>}
    </div>
  </article>;
}

export default function QuarterGallery({ issue, archive, landing = false }: {
  issue: Issue | null; archive: IssueSummary[]; landing?: boolean;
}) {
  if (!issue) return <main className="editorialPage quarterPage" data-music-section="seasonal">
    <header className="editorialHeader"><h1 data-heading="primary">季度推介</h1></header>
    <p className="editorialEmpty">還沒有公開的季度推介。</p>
  </main>;
  const intro = renderMarkdown(issue.introduction, { assetPrefix: editorialBase, namespace: 'introduction' });
  return <main className="editorialPage quarterPage" data-music-section="seasonal" data-ambient-visible="">
    <header className="editorialHeader">
      {landing ? <>
        <h1 data-heading="primary">季度推介</h1>
        <h2 data-heading="secondary">{issue.title}</h2>
      </> : <>
        <Link href="/music/quarterly/">季度推介</Link>
        <h1 data-heading="secondary">{issue.title}</h1>
      </>}
      <p className="editorialMeta">{issue.months}</p>
      {issue.theme && <p className="editorialSubtitle">{issue.theme}</p>}
      {issue.introduction && <div className="editorialMarkdown quarterIntro" dangerouslySetInnerHTML={{ __html: intro.html }} />}
      <QuarterPicker key={issue.id} period={issue.id} archive={archive} />
      <nav className="galleryLinks" aria-label="本期區塊"><a href="#albums">專輯</a><a href="#tracks">單曲</a></nav>
    </header>
    {(['albums', 'tracks'] as const).map(section => <section className={'gallerySection gallery-' + section} id={section} key={section}>
      <h2 data-heading="section">{section === 'albums' ? '專輯' : '單曲'} <span lang="en">{section === 'albums' ? 'Albums' : 'Tracks'}</span></h2>
      {issue.sections[section].length === 0 && <p className="editorialEmpty">本期沒有{section === 'albums' ? '專輯' : '單曲'}推介。</p>}
      {groupQuarterSelections(issue.sections[section], issue.groups, row => row.selectionId).map(({ heading, selections }) => {
        const rows = <div className="galleryRows" key={selections[0].selectionId}>
          {selections.map(row => <Entry key={row.selectionId} row={row} grouped={Boolean(heading)} />)}
        </div>;
        if (!heading) return rows;
        const { html } = renderMarkdown(heading.recommendationMarkdown, { assetPrefix: editorialBase, namespace: 'group-' + heading.firstSelectionId });
        return <section className="galleryGroup" key={heading.firstSelectionId}>
          <h3 data-heading="section" lang={headingLanguage(heading.title)}>{heading.title}</h3>
          {html && <div className="editorialMarkdown" dangerouslySetInnerHTML={{ __html: html }} />}
          {rows}
        </section>;
      })}
    </section>)}
    <nav className="quarterArchive" aria-label="季度推介歸檔">
      <h2 data-heading="section">往期歸檔</h2>
      <ul className="galleryLinks">{archive.map(row => <li key={row.id}>
        <Link href={quarterUrl(row.id)} aria-current={row.id === issue.id ? 'page' : undefined}>{row.title}{row.theme ? ' · ' + row.theme : ''}</Link>
      </li>)}</ul>
    </nav>
  </main>;
}
