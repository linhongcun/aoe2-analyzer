/** A failed write makes memory authoritative even when storage can still return stale data. */
export function sessionSlot(key: string, storage = () => window.sessionStorage) {
  let cached: string | null = null;
  let unsaved = false;
  return {
    read(): string | null {
      if (!unsaved) {
        try {
          cached = storage().getItem(key);
        } catch {
          // The latest successful read or write is still usable.
        }
      }
      return cached;
    },
    write(value: string | null) {
      cached = value;
      try {
        if (value === null) storage().removeItem(key);
        else storage().setItem(key, value);
        unsaved = false;
      } catch {
        unsaved = true;
      }
    },
  };
}
