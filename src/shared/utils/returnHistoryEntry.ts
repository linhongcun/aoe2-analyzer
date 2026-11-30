const KEY = 'aoe2ReturnEntry';

export function readReturnHistoryEntry() {
  const state = typeof window === 'undefined' ? null : (window.history.state as Record<string, unknown> | null);
  const key = state?.[KEY];
  const idx = state?.idx;
  return {
    key: typeof key === 'string' && key ? key : null,
    idx: typeof idx === 'number' && Number.isFinite(idx) ? idx : -1,
  };
}

// A tab with an opener can inherit sessionStorage, but not this history entry.
export function markReturnHistoryEntry() {
  const { idx } = readReturnHistoryEntry();
  const key = Array.from(window.crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(16).padStart(8, '0')).join('');
  const state = window.history.state;
  // HashRouter reads a native entry as idx: null. A marker alone would make its next PUSH add 1 to undefined.
  window.history.replaceState({ ...state, idx: state?.idx ?? null, [KEY]: key }, '');
  return { key, idx };
}
