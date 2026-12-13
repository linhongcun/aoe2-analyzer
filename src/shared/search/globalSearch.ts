/** 页头与顶栏共用 Layout 里的那一套全局搜索，避免各页再做一套结果。 */
export type SearchTriggerKind = 'home-search' | 'home-hot' | 'topbar-search' | 'not-found-search' | 'hotkey';

export interface GlobalSearchOpenOptions {
  readonly kind?: SearchTriggerKind;
  readonly term?: string;
  readonly triggerEl?: HTMLElement | null;
}

type GlobalSearchBinding = {
  open: (initialQuery?: string, options?: GlobalSearchOpenOptions) => void;
  preload?: () => void;
};

let binding: GlobalSearchBinding | null = null;

export function bindGlobalSearch(next: GlobalSearchBinding) {
  binding = next;
  return () => {
    if (binding === next) binding = null;
  };
}

export function requestGlobalSearch(initialQuery?: string, options?: GlobalSearchOpenOptions) {
  binding?.open(initialQuery, options);
}

export function preloadGlobalSearch() {
  binding?.preload?.();
}
