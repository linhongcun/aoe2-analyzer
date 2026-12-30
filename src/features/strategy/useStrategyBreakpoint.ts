/** 战略工作台断点订阅 Hook（issue 2681，SSR/jsdom 安全回退）。 */
import { useSyncExternalStore } from 'react';

function subscribeMedia(query: string, onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(query);
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}

function getMediaSnapshot(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(query).matches;
}

const COMPACT_QUERY = '(max-width: 900px)';
const MOBILE_TOP_QUERY = '(max-width: 720px)';

export function useStrategyBreakpoint(): {
  /** <= 900px：单栏、摘要条、条件原地展开。 */
  readonly isCompact: boolean;
  /** <= 720px：顶部三下拉两行顺序 map -> size -> topic、窄屏底栏短文案。 */
  readonly isMobileTop: boolean;
} {
  const isCompact = useSyncExternalStore(
    (cb) => subscribeMedia(COMPACT_QUERY, cb),
    () => getMediaSnapshot(COMPACT_QUERY),
    () => false,
  );
  const isMobileTop = useSyncExternalStore(
    (cb) => subscribeMedia(MOBILE_TOP_QUERY, cb),
    () => getMediaSnapshot(MOBILE_TOP_QUERY),
    () => false,
  );
  return { isCompact, isMobileTop };
}
