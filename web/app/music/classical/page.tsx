import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import ClassicalBrowser from '@/components/classical/browser';

export const metadata: Metadata = { title: '古典音樂', description: '按作曲家、作品、錄音和唱片查找聆聽記錄。' };

export default function ClassicalPage() {
  return <main className="musicLanding" data-music-section="classical">
    <header className="classicalHeading">
      <Link href="/music/">← 返回音樂首頁</Link>
      <h1 data-heading="primary">古典音樂</h1>
    </header>
    <Suspense fallback={<p role="status">正在載入…</p>}>
      <ClassicalBrowser />
    </Suspense>
  </main>;
}
