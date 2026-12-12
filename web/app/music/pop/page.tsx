import type { Metadata } from 'next';
import MusicCollection from '@/components/pop/music-collection';

export const metadata: Metadata = { title: '現代音樂', description: '瀏覽專輯收藏、流派與聆聽記錄。' };

export default function PopPage() {
  return <MusicCollection />;
}
