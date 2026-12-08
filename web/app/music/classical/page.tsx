import Link from 'next/link';
import ClassicalBrowser from '@/components/classical/browser';

export default function ClassicalPage() {
  return <main className="musicLanding">
    <header className="classicalHeading">
      <Link href="/music/">← 返回音乐首页</Link>
      <h1>古典音乐</h1>
    </header>
    <ClassicalBrowser />
  </main>;
}
