'use client';

import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  return () => observer.disconnect();
}

export function useSemanticEnglish() {
  return useSyncExternalStore(subscribe, () => /^en(?:-|$)/i.test(document.documentElement.lang), () => false);
}

