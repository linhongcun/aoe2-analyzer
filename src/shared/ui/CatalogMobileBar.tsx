import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type CompositionEvent,
} from 'react';
import { Icon } from './Icon';

export const CATALOG_MOBILE_BAR_QUERY = '(max-width: 720px)';

export type CatalogMobileBarFilterMode = 'scroll-to-panel' | 'drawer';

export interface CatalogMobileBarConfig {
  /** 当前目录键，用于生成唯一轻条搜索框 ID（cat-mobile-q-${current}）。 */
  current: 'units' | 'techs' | 'civs' | 'buildings';
  /** 轻条区域无障碍名称。 */
  regionLabel: string;
  /** 轻条搜索框 aria-label。 */
  searchLabel: string;
  /** 轻条搜索框 10 字占位文案。 */
  searchPlaceholder: string;
  /** 原始工具栏主搜索框 ID，用于离屏操作后焦点与光标接力。 */
  primaryInputId: string;
  /** 当前搜索词。 */
  query: string;
  /** 搜索词变更回调。 */
  onQueryChange: (value: string) => void;
  /** 全量非搜索条件计数。 */
  activeFilterCount: number;
  /** 筛选触发模式：三目录回顶展开面板，文明页原地拉起固定抽屉。 */
  filterMode: CatalogMobileBarFilterMode;
  /** 点击轻条「筛选」按钮回调。 */
  onFilterTrigger: () => void;
  /** 抽屉模式下的展开状态。 */
  filterExpanded?: boolean;
  /** 抽屉模式下的 aria-controls 目标 ID。 */
  filterControlsId?: string;
  /** 原始工具栏筛选按钮 ref，用于在非抽屉态且焦点位于轻条筛选钮时优雅交接。 */
  primaryFilterRef?: { readonly current: HTMLButtonElement | null };
  /** 暴露轻条筛选按钮节点回调，供文明页关闭未改条件的抽屉后回焦。 */
  onStickyFilterBtnNode?: (node: HTMLButtonElement | null) => void;
  /** 可选视图切换：窄屏中段直接切换网格/紧凑并以首项续读。 */
  view?: 'grid' | 'compact';
  onToggleView?: () => void;
}

interface CatalogMobileBarProps {
  config: CatalogMobileBarConfig;
  shellRef: { readonly current: HTMLDivElement | null };
  slotRef: { readonly current: HTMLDivElement | null };
}

type FocusHandoff =
  | { kind: 'search'; start: number | null; end: number | null }
  | { kind: 'filter' }
  | null;

const PANEL_SELECTOR = '.cat-filter-panel[data-open="true"], .catalog-filter-panel[data-open="true"], .b-more[open] .b-secondary';
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]):not([type="hidden"]), a[href], [tabindex]:not([tabindex="-1"])';

function subscribeNarrow(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(CATALOG_MOBILE_BAR_QUERY);
  const handle = () => onStoreChange();
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', handle);
    return () => media.removeEventListener('change', handle);
  }
  return () => {};
}

function getNarrowSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(CATALOG_MOBILE_BAR_QUERY).matches;
}

function getNarrowServerSnapshot(): boolean {
  return false;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function measureHeaderHeight(): number {
  if (typeof document === 'undefined') return 60;
  const header = document.querySelector<HTMLElement>('header.topbar');
  const height = header ? Math.round(header.getBoundingClientRect().height) : 60;
  return height > 0 ? height : 60;
}

function isSlotOffscreen(slotEl: HTMLElement | null, headerHeight: number): boolean {
  if (!slotEl) return false;
  const rect = slotEl.getBoundingClientRect();
  return rect.height > 0 && rect.bottom <= headerHeight;
}

/** 滚动对齐至目录原始工具栏筛选卡顶部（顶栏下方留白），尊重减弱动态偏好（issue 2055）。 */
export function scrollToCatalogToolbar(slotEl: HTMLElement | null, instant = false): void {
  if (typeof window === 'undefined' || !slotEl) return;
  const target = slotEl.querySelector<HTMLElement>('[data-cat-toolbar="filter-card"]') ?? slotEl;
  const headerHeight = measureHeaderHeight();
  const rect = target.getBoundingClientRect();
  const top = Math.max(0, window.scrollY + rect.top - headerHeight - 8);
  const behavior: ScrollBehavior = instant || prefersReducedMotion() ? 'auto' : 'smooth';
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top, behavior });
  }
}

/** 将焦点安全移入已展开的目录次级筛选面板首个可操作控件，避免抢断平滑滚动（issue 2055）。 */
export function focusCatalogFilterPanel(slotEl: HTMLElement | null): boolean {
  if (!slotEl) return false;
  const panel = slotEl.querySelector<HTMLElement>(PANEL_SELECTOR);
  if (!panel) return false;
  const control = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
  if (!control) return false;
  control.focus({ preventScroll: true });
  return true;
}

export function CatalogMobileBar({ config, shellRef, slotRef }: CatalogMobileBarProps) {
  const narrow = useSyncExternalStore(subscribeNarrow, getNarrowSnapshot, getNarrowServerSnapshot);
  const [offscreen, setOffscreen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [imeDraft, setImeDraft] = useState('');

  const offscreenRef = useRef(false);
  const composingRef = useRef(false);
  const handoffRef = useRef<FocusHandoff>(null);
  const suppressFilterHandoffRef = useRef(false);
  const prevVisibleRef = useRef(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const clearBtnRef = useRef<HTMLButtonElement>(null);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filterFocusRafRef = useRef<{ raf1: number; raf2: number }>({ raf1: 0, raf2: 0 });

  const visible = narrow && (offscreen || composing);
  const displayValue = composing ? imeDraft : config.query;

  const { onStickyFilterBtnNode } = config;
  const setFilterBtnEl = useCallback(
    (node: HTMLButtonElement | null) => {
      filterBtnRef.current = node;
      onStickyFilterBtnNode?.(node);
    },
    [onStickyFilterBtnNode],
  );

  useLayoutEffect(() => {
    if (!narrow || typeof window === 'undefined') return;
    const slotEl = slotRef.current;
    if (!slotEl) return;

    let currentHeaderH = measureHeaderHeight();
    shellRef.current?.style.setProperty('--cat-mobile-stick', `${currentHeaderH}px`);

    const syncOffscreen = () => {
      const headerH = measureHeaderHeight();
      if (headerH !== currentHeaderH) {
        currentHeaderH = headerH;
        shellRef.current?.style.setProperty('--cat-mobile-stick', `${headerH}px`);
      }
      const next = isSlotOffscreen(slotEl, headerH);
      if (!next && offscreenRef.current && !handoffRef.current) {
        const active = document.activeElement;
        if (active && (active === searchInputRef.current || active === clearBtnRef.current)) {
          handoffRef.current = {
            kind: 'search',
            start: searchInputRef.current?.selectionStart ?? null,
            end: searchInputRef.current?.selectionEnd ?? null,
          };
        } else if (active && active === filterBtnRef.current && !suppressFilterHandoffRef.current) {
          handoffRef.current = { kind: 'filter' };
        }
      }
      if (next !== offscreenRef.current) {
        offscreenRef.current = next;
        setOffscreen(next);
      }
    };

    let io: IntersectionObserver | null = null;
    const attachIntersection = (headerH: number) => {
      io?.disconnect();
      if (typeof IntersectionObserver !== 'function') return;
      io = new IntersectionObserver(
        () => {
          syncOffscreen();
        },
        { root: null, rootMargin: `-${headerH}px 0px 0px 0px`, threshold: 0 },
      );
      io.observe(slotEl);
    };

    attachIntersection(currentHeaderH);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        const nextHeaderH = measureHeaderHeight();
        if (nextHeaderH !== currentHeaderH) {
          currentHeaderH = nextHeaderH;
          shellRef.current?.style.setProperty('--cat-mobile-stick', `${nextHeaderH}px`);
          attachIntersection(nextHeaderH);
        }
        syncOffscreen();
      });
      ro.observe(slotEl);
      const headerEl = document.querySelector<HTMLElement>('header.topbar');
      if (headerEl) ro.observe(headerEl);
    }

    window.addEventListener('scroll', syncOffscreen, { passive: true });
    window.addEventListener('resize', syncOffscreen, { passive: true });
    window.addEventListener('pageshow', syncOffscreen);
    window.addEventListener('popstate', syncOffscreen);

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      syncOffscreen();
      raf2 = window.requestAnimationFrame(() => {
        syncOffscreen();
      });
    });

    return () => {
      io?.disconnect();
      ro?.disconnect();
      window.removeEventListener('scroll', syncOffscreen);
      window.removeEventListener('resize', syncOffscreen);
      window.removeEventListener('pageshow', syncOffscreen);
      window.removeEventListener('popstate', syncOffscreen);
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [narrow, shellRef, slotRef]);

  useLayoutEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!wasVisible || visible) return;

    const handoff = handoffRef.current;
    handoffRef.current = null;
    if (!handoff) return;

    if (handoff.kind === 'search') {
      const primary = document.getElementById(config.primaryInputId) as HTMLInputElement | null;
      if (primary) {
        primary.focus({ preventScroll: true });
        if (handoff.start !== null && handoff.end !== null) {
          try {
            primary.setSelectionRange(handoff.start, handoff.end);
          } catch {
            // 部分非文本输入类型不支持 setSelectionRange，忽略即可。
          }
        }
      }
      return;
    }

    if (handoff.kind === 'filter' && !suppressFilterHandoffRef.current) {
      if (config.filterMode === 'drawer' && config.filterExpanded) return;
      const fallbackBtn =
        config.primaryFilterRef?.current ?? slotRef.current?.querySelector<HTMLButtonElement>('.cat-filter-toggle') ?? null;
      fallbackBtn?.focus({ preventScroll: true });
    }
  }, [visible, config.primaryInputId, config.filterMode, config.filterExpanded, config.primaryFilterRef, slotRef]);

  useLayoutEffect(() => {
    const rafState = filterFocusRafRef.current;
    return () => {
      window.cancelAnimationFrame(rafState.raf1);
      window.cancelAnimationFrame(rafState.raf2);
    };
  }, []);

  const alignToolbarAfterSearch = useCallback(
    (start: number | null, end: number | null) => {
      if (!offscreenRef.current) return;
      handoffRef.current = { kind: 'search', start, end };
      scrollToCatalogToolbar(slotRef.current, true);
      offscreenRef.current = false;
      setOffscreen(false);
    },
    [slotRef],
  );

  const handleCompositionStart = useCallback((event: CompositionEvent<HTMLInputElement>) => {
    composingRef.current = true;
    setComposing(true);
    setImeDraft(event.currentTarget.value);
  }, []);

  const handleCompositionEnd = useCallback(
    (event: CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false;
      setComposing(false);
      const committed = event.currentTarget.value || event.data || imeDraft;
      setImeDraft('');
      config.onQueryChange(committed);
      const caret = committed.length;
      alignToolbarAfterSearch(caret, caret);
    },
    [config, imeDraft, alignToolbarAfterSearch],
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const next = event.target.value;
      const nativeEvent = event.nativeEvent as InputEvent | undefined;
      if (composingRef.current || nativeEvent?.isComposing) {
        composingRef.current = true;
        setComposing(true);
        setImeDraft(next);
        return;
      }
      config.onQueryChange(next);
      alignToolbarAfterSearch(event.target.selectionStart, event.target.selectionEnd);
    },
    [config, alignToolbarAfterSearch],
  );

  const handleClear = useCallback(() => {
    composingRef.current = false;
    setComposing(false);
    setImeDraft('');
    config.onQueryChange('');
    if (offscreenRef.current) {
      alignToolbarAfterSearch(0, 0);
    } else {
      searchInputRef.current?.focus();
    }
  }, [config, alignToolbarAfterSearch]);

  const handleFilterClick = useCallback(() => {
    config.onFilterTrigger();
    if (config.filterMode !== 'scroll-to-panel') return;

    suppressFilterHandoffRef.current = true;
    scrollToCatalogToolbar(slotRef.current);
    window.cancelAnimationFrame(filterFocusRafRef.current.raf1);
    window.cancelAnimationFrame(filterFocusRafRef.current.raf2);
    filterFocusRafRef.current.raf1 = window.requestAnimationFrame(() => {
      filterFocusRafRef.current.raf2 = window.requestAnimationFrame(() => {
        focusCatalogFilterPanel(slotRef.current);
        suppressFilterHandoffRef.current = false;
      });
    });
  }, [config, slotRef]);

  if (!visible) return null;

  const filterLabel = config.activeFilterCount > 0 ? `筛选（${config.activeFilterCount}）` : '筛选';
  const filterActive = config.activeFilterCount > 0 || Boolean(config.filterMode === 'drawer' && config.filterExpanded);

  return (
    <div className="cat-mobile-bar" data-cat-mobile-bar="true" role="region" aria-label={config.regionLabel}>
      <div className="cat-mobile-search">
        <Icon name="search" className="ic cat-mobile-search-icon" />
        <input
          ref={searchInputRef}
          id={`cat-mobile-q-${config.current}`}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={config.searchLabel}
          placeholder={config.searchPlaceholder}
          value={displayValue}
          onChange={handleInputChange}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
        />
        {displayValue && (
          <button ref={clearBtnRef} type="button" className="cat-mobile-clear" aria-label="清空搜索词" onClick={handleClear}>
            <span className="cat-mobile-clear-pill" aria-hidden="true">
              <Icon name="x" />
            </span>
          </button>
        )}
      </div>
      <button
        ref={setFilterBtnEl}
        type="button"
        className={filterActive ? 'cat-mobile-filter is-on' : 'cat-mobile-filter'}
        data-cat-mobile-filter="true"
        aria-expanded={config.filterMode === 'drawer' ? Boolean(config.filterExpanded) : undefined}
        aria-controls={config.filterMode === 'drawer' ? config.filterControlsId : undefined}
        onClick={handleFilterClick}
      >
        <Icon name="filter" />
        <span>{filterLabel}</span>
      </button>
      {config.view && config.onToggleView && (
        <button
          type="button"
          className="cat-mobile-view"
          data-cat-mobile-view="true"
          aria-label={config.view === 'grid' ? '切换到紧凑' : '切换到网格'}
          title={config.view === 'grid' ? '切换到紧凑' : '切换到网格'}
          onClick={config.onToggleView}
        >
          <Icon name={config.view === 'grid' ? 'list' : 'layout-grid'} />
        </button>
      )}
    </div>
  );
}
