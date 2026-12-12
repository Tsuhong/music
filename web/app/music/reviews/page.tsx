import type { Metadata } from 'next';
import ReviewList from '@/components/editorial/review-list';
import { reviews } from '@/lib/editorial';
import '@/styles/editorial.css';

export const metadata: Metadata = { title: '音樂評論', description: '個人音樂檔案中的長篇樂評與音樂隨筆。' };

export default function ReviewsPage() {
  return <main className="editorialPage reviewIndex" data-music-section="editorial">
    <header className="editorialHeader"><h1 data-heading="primary">音樂評論</h1></header>
    <ReviewList rows={reviews()} />
  </main>;
}
