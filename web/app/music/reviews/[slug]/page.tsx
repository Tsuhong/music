import { headingLanguage } from '../../../../../shared/utils/heading-language.mjs';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import CoverImage from '@/components/common/cover-image';
import ReadingProgress from '@/components/editorial/reading-progress';
import { review, reviews } from '@/lib/editorial';
import { editorialBase, musicNames, musicUrl, reviewUrl } from '@/lib/editorial-links';
import { categories, emptyEditorialPath, roles } from '../../../../../shared/utils/editorial.mjs';
import { renderMarkdown } from '../../../../../shared/utils/markdown.mjs';
import '@/styles/editorial.css';

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  const paths = reviews().map(({ slug }) => ({ slug }));
  // Next.js static export requires at least one parameter. The reserved value renders a 404.
  return paths.length ? paths : [{ slug: emptyEditorialPath }];
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = review((await params).slug);
  return article ? { title: article.title, description: article.excerpt } : {};
}

export default async function ReviewPage({ params }: Props) {
  const article = review((await params).slug);
  if (!article) notFound();
  const rows = reviews();
  const index = rows.findIndex(row => row.slug === article.slug);
  const body = renderMarkdown(article.bodyMarkdown, { assetPrefix: editorialBase, namespace: 'review' });
  const long = article.minutes >= 4 || body.headings.length >= 4;
  const toc = long && body.headings.length > 0 && <ul>{body.headings.map(heading =>
    <li key={heading.id} data-level={heading.level}><a href={'#' + heading.id}>{heading.title}</a></li>)}</ul>;

  return <main className="editorialPage reviewReading" data-music-section="editorial">
    {long && <ReadingProgress />}
    <header className="editorialHeader">
      <Link href="/music/reviews/">← 音樂評論</Link>
      <h1 data-heading="secondary" lang={headingLanguage(article.title)}>{article.title}</h1>
      {article.subtitle && <p className="editorialSubtitle">{article.subtitle}</p>}
      <p className="editorialMeta"><time dateTime={article.writtenOn}>{article.writtenOn}</time> · {categories[article.category as keyof typeof categories]} · {article.minutes} 分鐘</p>
      {article.tags.length > 0 && <p className="editorialMeta">{article.tags.join(' / ')}</p>}
      {article.cover && <figure className="reviewCover">
        <CoverImage src={editorialBase + article.cover} alt={article.coverCaption ? '' : article.title + ' · 題圖'} />
        {article.coverCaption && <figcaption>{article.coverCaption}</figcaption>}
      </figure>}
    </header>
    <div className="reviewBodyLayout">
      {toc && <nav className="reviewToc" aria-label="正文目錄">
        <div><p>目錄</p>{toc}</div><details><summary>正文目錄</summary>{toc}</details>
      </nav>}
      <article id="review-body" className="editorialMarkdown" dangerouslySetInnerHTML={{ __html: body.html }} />
    </div>
    <footer className="reviewEnd">
      {article.relatedMusic.length > 0 && <section>
        <h2 data-heading="section">相關音樂</h2>
        <ul>{article.relatedMusic.map(item => {
          const href = musicUrl(item);
          return <li key={item.kind + '/' + item.id}>{href ? <Link href={href}>{item.title}</Link> : item.title}
            <small>{[item.artist, musicNames[item.kind], item.role && roles[item.role as keyof typeof roles]].filter(Boolean).join(' · ')}</small></li>;
        })}</ul>
      </section>}
      <nav className="reviewAdjacent" aria-label="相鄰評論">
        {rows[index - 1] && <Link href={reviewUrl(rows[index - 1].slug)}>上一篇 · {rows[index - 1].title}</Link>}
        {rows[index + 1] && <Link href={reviewUrl(rows[index + 1].slug)}>下一篇 · {rows[index + 1].title}</Link>}
      </nav>
    </footer>
  </main>;
}
