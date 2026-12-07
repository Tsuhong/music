'use client';

import { useEffect } from 'react';
import styles from './relations.module.css';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export default function RelationsPage() {
  useEffect(() => {
    const returnToAtlas = (event: KeyboardEvent) => {
      if (event.key === 'Escape') window.location.assign(basePath + '/music/pop/');
    };
    window.addEventListener('keydown', returnToAtlas);
    return () => window.removeEventListener('keydown', returnToAtlas);
  }, []);

  return <iframe title="关系漫游" src={basePath + '/relation-walk/explore.html'} className={styles.walk} />;
}
