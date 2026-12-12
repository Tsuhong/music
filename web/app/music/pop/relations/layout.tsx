import type { Metadata } from 'next';

export const metadata: Metadata = { title: '關係漫遊', description: '沿着相似流派與音樂特徵探索專輯收藏。' };

export default function RelationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
