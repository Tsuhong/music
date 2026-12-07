'use client';

import Link from 'next/link';
import { useEffect } from 'react';

export default function Relocated({ href }: { href: string }) {
  useEffect(() => {
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
    window.location.replace(base + href + window.location.search + window.location.hash);
  }, [href]);

  return <main className="musicLanding"><Link href={href}>打开新页面</Link></main>;
}
