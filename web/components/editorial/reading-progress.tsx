'use client';

import { useEffect, useRef } from 'react';

export default function ReadingProgress() {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const article = document.getElementById('review-body');
    if (!article) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = article.getBoundingClientRect();
        const read = (innerHeight - rect.top) / Math.max(innerHeight, rect.height);
        if (bar.current) bar.current.style.transform = 'scaleX(' + Math.max(0, Math.min(1, read)) + ')';
      });
    };
    const resize = new ResizeObserver(update);
    resize.observe(article);
    addEventListener('scroll', update, { passive: true });
    addEventListener('resize', update);
    update();
    return () => {
      resize.disconnect();
      removeEventListener('scroll', update);
      removeEventListener('resize', update);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <div className="reviewProgress" aria-hidden="true" ref={bar} />;
}
