import { createContext, useContext, useState, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export interface NavigationEntry {
  key: string;
  idx: number;
  formationReturn?: string;
  pathname?: string;
  mapStatsToken?: string;
  nativeIdx?: number | null;
}

const NavigationEntryContext = createContext<NavigationEntry | undefined>(undefined);

/** 跟随 HashRouter 的同文档条目。刷新后没有上一条应用内记录。 */
export function NavigationEntryProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const type = useNavigationType();
  const [entries, setEntries] = useState<{ current?: NavigationEntry; previous?: NavigationEntry }>({});
  if (entries.current?.key !== location.key || entries.current?.pathname !== location.pathname) {
    const current = {
      key: location.key,
      idx: window.history.state?.idx,
      formationReturn: location.state?.formationReturn,
      pathname: location.pathname,
      mapStatsToken: location.state?.mapStatsFrom?.token,
      nativeIdx: window.history.state?.idx ?? null,
    };
    setEntries({ current, previous: type === 'POP' ? entries.current : undefined });
  }
  return <NavigationEntryContext.Provider value={entries.previous}>{children}</NavigationEntryContext.Provider>;
}

export function usePreviousHistoryEntry() {
  return useContext(NavigationEntryContext);
}
