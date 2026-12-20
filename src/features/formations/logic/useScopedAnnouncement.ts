import { useCallback, useEffect, useState } from 'react';

interface AnnouncementEntry<T> {
  readonly expectedSearch: string;
  readonly payload: T;
}

/** 将礼貌播报绑定到目标 search，并在 hashchange/popstate 时清空以防过期播报滞留或回退复活。 */
export function useScopedAnnouncement<T>(search: string) {
  const [entry, setEntry] = useState<AnnouncementEntry<T> | null>(null);

  useEffect(() => {
    const clearEntry = () => setEntry(null);
    window.addEventListener('hashchange', clearEntry);
    window.addEventListener('popstate', clearEntry);
    return () => {
      window.removeEventListener('hashchange', clearEntry);
      window.removeEventListener('popstate', clearEntry);
    };
  }, []);

  const announce = useCallback((expectedSearch: string, payload: T) => {
    setEntry({ expectedSearch, payload });
  }, []);

  const clear = useCallback(() => setEntry(null), []);
  const activePayload = entry && entry.expectedSearch === search ? entry.payload : null;
  return { activePayload, announce, clear };
}
