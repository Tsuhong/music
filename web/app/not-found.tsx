import Link from 'next/link';

export default function NotFound() {
  return <main className="musicLanding">
    <h1 data-heading="secondary">找不到頁面</h1>
    <Link href="/music/">返回首頁</Link>
  </main>;
}
