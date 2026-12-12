import type { Metadata } from 'next';
import QuarterGallery from '@/components/editorial/quarter-gallery';
import { quarter, quarters } from '@/lib/editorial';
import '@/styles/editorial.css';

export const metadata: Metadata = { title: '季度推介', description: '按季度推介值得聆聽的專輯與單曲。' };

export default function QuarterlyPage() {
  const archive = quarters();
  return <QuarterGallery issue={archive.length ? quarter(archive[0].id) : null} archive={archive} landing />;
}
