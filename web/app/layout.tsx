import type { Metadata } from 'next';
import ArchiveShell from '@/components/common/archive-shell';
import '../styles/globals.css';
import '../styles/music.css';

export const metadata: Metadata = {
  title: 'Tsuhong的個人音樂檔案',
  description: '從專輯封面、聆聽數據與關係聚類中探索收藏的視覺聲紋。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-HK">
      <head><link rel="stylesheet" href={(process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/fonts/i-ming.css'} /></head>
      <body><ArchiveShell />{children}</body>
    </html>
  );
}
