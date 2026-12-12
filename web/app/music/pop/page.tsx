import type { Metadata } from 'next';
import AlbumLab from '@/components/pop/album-lab-v2';

export const metadata: Metadata = { title: '現代音樂', description: '瀏覽專輯收藏、流派與聆聽記錄。' };

export default function PopPage() {
  return <AlbumLab />;
}
