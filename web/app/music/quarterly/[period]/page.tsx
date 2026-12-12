import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import QuarterGallery from '@/components/editorial/quarter-gallery';
import { quarter, quarters } from '@/lib/editorial';
import { emptyEditorialPath } from '../../../../../shared/utils/editorial.mjs';
import '@/styles/editorial.css';

type Props = { params: Promise<{ period: string }> };
export function generateStaticParams() {
  const paths = quarters().map(({ id }) => ({ period: id }));
  // Next.js static export requires at least one parameter. The reserved value renders a 404.
  return paths.length ? paths : [{ period: emptyEditorialPath }];
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const issue = quarter((await params).period);
  return issue ? { title: issue.title + ' · 季度推介', description: issue.theme ?? issue.months } : {};
}

export default async function QuarterPage({ params }: Props) {
  const issue = quarter((await params).period);
  if (!issue) notFound();
  return <QuarterGallery issue={issue} archive={quarters()} />;
}
