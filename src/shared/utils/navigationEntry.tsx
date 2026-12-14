import { createContext, useContext, useState, type ReactNode } from 'react';
import { useLocation, useNavigationType, type NavigationType } from 'react-router-dom';

export interface NavigationEntry {
  key: string;
  idx: number;
  formationReturn?: string;
  pathname?: string;
  search?: string;
  hash?: string;
  nativeIdx?: number | null;
}

export interface RouteTransition {
  readonly from?: NavigationEntry;
  readonly navType: NavigationType;
}

interface EntryState {
  current?: NavigationEntry;
  previous?: NavigationEntry;
  transition?: RouteTransition;
}

const NavigationEntryContext = createContext<NavigationEntry | undefined>(undefined);
const RouteTransitionContext = createContext<RouteTransition | undefined>(undefined);

function isSameToolMode(pathname: string, prevSearch: string | undefined, nextSearch: string): boolean {
  if (pathname === '/duel') {
    return new URLSearchParams(prevSearch ?? '').get('m') === new URLSearchParams(nextSearch).get('m');
  }
  if (pathname === '/production') {
    return new URLSearchParams(prevSearch ?? '').get('mode') === new URLSearchParams(nextSearch).get('mode');
  }
  return true;
}

/** 跟随 HashRouter 的同文档条目。刷新后没有上一条应用内记录。 */
export function NavigationEntryProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const type = useNavigationType();
  const [entries, setEntries] = useState<EntryState>({});
  const changed =
    entries.current?.key !== location.key ||
    entries.current?.pathname !== location.pathname ||
    entries.current?.search !== location.search ||
    entries.current?.hash !== location.hash;

  if (changed) {
    const rawIdx = window.history.state?.idx;
    const idx = typeof rawIdx === 'number' && Number.isFinite(rawIdx) ? rawIdx : undefined;
    const rawReturn = (location.state as { formationReturn?: string } | null)?.formationReturn;
    const sameReplaceSlot =
      type === 'REPLACE' &&
      entries.current !== undefined &&
      entries.current.pathname === location.pathname &&
      Object.is(entries.current.idx, idx) &&
      isSameToolMode(location.pathname, entries.current.search, location.search);
    const inheritedReturn = rawReturn ?? (sameReplaceSlot ? entries.current?.formationReturn : undefined);
    const current: NavigationEntry = {
      key: location.key,
      idx: idx as number,
      formationReturn: inheritedReturn,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
      nativeIdx: idx ?? null,
    };
    setEntries({
      current,
      previous: type === 'POP' ? entries.current : undefined,
      transition: { from: entries.current, navType: type },
    });
  }
  return (
    <NavigationEntryContext.Provider value={entries.previous}>
      <RouteTransitionContext.Provider value={entries.transition}>{children}</RouteTransitionContext.Provider>
    </NavigationEntryContext.Provider>
  );
}

export function usePreviousHistoryEntry() {
  return useContext(NavigationEntryContext);
}

export function useLastRouteTransition() {
  return useContext(RouteTransitionContext);
}
