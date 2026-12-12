import { preferenceKeys, readPreference, writePreference } from '@/relation-walk/browser-storage.js';

const popPath = '/music/pop/';
const viewChange = 'pop-view-change';

// Array positions are the original persisted view indices.
export const popViews = [
  { label: '總覽', title: '總覽', hash: 'view-overview' },
  { label: '流派', title: '流派', hash: 'view-genres' },
  { label: '風格', title: '風格', hash: 'view-tags' },
  { label: '時間演化', title: '時間演化', hash: 'view-timeline' },
  { label: '封面', title: '封面視覺', hash: 'view-covers' },
  { label: '主題', title: '主題籃子', hash: 'view-themes' },
  { label: '時長與評分', title: '時長與評分', hash: 'view-duration-ratings' },
  { label: '檔案', title: '專輯檔案', hash: 'view-archive' },
  { label: '關係漫遊', title: '關係漫遊', path: `${popPath}relations/` },
  { label: '年度報告', title: '年度報告', path: `${popPath}year-in-music/` },
] as const;

export type InternalView = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type PopView = InternalView | 8 | 9;

export function popViewHref(index: PopView) {
  const view = popViews[index];
  return 'hash' in view ? `${popPath}#${view.hash}` : view.path;
}

export function readPopView(): InternalView {
  const index = popViews.findIndex(view => 'hash' in view && `#${view.hash}` === location.hash);
  if (index >= 0) return index as InternalView;
  const saved = Number(readPreference(preferenceKeys.popView));
  if (Number.isInteger(saved) && saved >= 0 && saved < 8) return saved as InternalView;
  return 0;
}

export function subscribeToPopView(onChange: () => void) {
  const sync = () => {
    const path = (process.env.NEXT_PUBLIC_BASE_PATH ?? '') + popPath;
    if (location.pathname !== path && location.pathname + '/' !== path) return;
    const view = readPopView();
    // Pin the restored default so revisiting this history entry restores the same view.
    if (!location.hash) history.replaceState(history.state, '', `#${popViews[view].hash}`);
    writePreference(preferenceKeys.popView, String(view));
    onChange();
  };
  sync();
  const events = ['hashchange', 'popstate', 'pageshow', viewChange];
  events.forEach(event => window.addEventListener(event, sync));
  return () => events.forEach(event => window.removeEventListener(event, sync));
}

export function choosePopView(view: InternalView) {
  const hash = popViews[view].hash;
  if (location.hash !== `#${hash}`) {
    history.pushState(null, '', `#${hash}`);
    dispatchEvent(new Event(viewChange));
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}
