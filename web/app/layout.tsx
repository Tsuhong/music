import type { Metadata } from 'next';
import ArchiveShell from '@/components/common/archive-shell';
import '../styles/globals.css';
import '../styles/music.css';

export const metadata: Metadata = {
  title: 'CHROMA / 音乐数据图谱',
  description: '从专辑封面、聆听数据与关系聚类中探索收藏的视觉声纹。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body><ArchiveShell />{children}</body>
    </html>
  );
}
