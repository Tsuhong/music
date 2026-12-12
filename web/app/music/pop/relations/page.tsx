'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import PopNavigation from '@/components/pop/pop-navigation';
import { popViewHref } from '@/components/pop/pop-views';
import styles from './relations.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function RelationsPage() {
  const router = useRouter();
  useEffect(() => {
    const returnToAtlas = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) router.push(popViewHref(0));
    };
    window.addEventListener('keydown', returnToAtlas);
    return () => window.removeEventListener('keydown', returnToAtlas);
  }, [router]);

  return <>
    <div className="popNavBar"><PopNavigation current={8} /></div>
    <iframe title="關係漫遊" src={basePath + '/relation-walk/explore.html'} className={styles.walk} />
  </>;
}
