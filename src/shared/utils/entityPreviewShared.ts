import { civByEn } from '../../data';
import type { CatalogResultState } from '../../domain/catalogResultCount';
import { DLCS } from '../../domain/dlc';

export const VALID_CATALOG_AGES: ReadonlySet<string> = new Set(['1', '2', '3', '4']);

export function isValidDlcIndex(raw: string, extraAllowed?: readonly string[]): boolean {
  if (raw === 'none' || extraAllowed?.includes(raw)) return true;
  if (!/^\d+$/.test(raw)) return false;
  const idx = Number(raw);
  return Number.isInteger(idx) && idx >= 0 && idx < DLCS.length;
}

export interface CatalogInvalidParam<K extends string = string> { key: K; dimLabel: string; label: string; }
export interface CatalogFieldSpec<K extends string> { readonly key: K; readonly dimLabel: string; readonly validate?: (val: string) => boolean; }

export function readEntityCatalogQuery<K extends string, S extends string>(
  params: URLSearchParams,
  fields: readonly CatalogFieldSpec<K>[],
  validSorts: ReadonlySet<string>,
): { values: Record<K, string>; sort: S | 'default'; invalidParams: CatalogInvalidParam<K>[]; sortInvalid: boolean; hasInvalidFilters: boolean } {
  const invalidParams: CatalogInvalidParam<K>[] = [];
  const values = {} as Record<K, string>;
  for (const { key, dimLabel, validate } of fields) {
    const all = params.getAll(key);
    if (all.length > 1) { invalidParams.push({ key, dimLabel, label: `${dimLabel}重复 · ${all.join('、')}` }); values[key] = ''; }
    else {
      const raw = all[0] ?? '';
      if (raw && validate && !validate(raw)) { invalidParams.push({ key, dimLabel, label: `${dimLabel}无效 · ${raw}` }); values[key] = ''; }
      else values[key] = raw;
    }
  }
  const sortVals = params.getAll('sort');
  let sort: S | 'default' = 'default', sortInvalid = false;
  if (sortVals.length > 1) sortInvalid = true;
  else if (sortVals.length === 1 && sortVals[0]) {
    if (validSorts.has(sortVals[0])) sort = sortVals[0] as S;
    else sortInvalid = true;
  }
  return { values, sort, invalidParams, sortInvalid, hasInvalidFilters: invalidParams.length > 0 };
}

export function writeEntityCatalogQuery<K extends string>(
  entries: readonly (readonly [K, string])[],
  sort: string,
  preserveInvalid?: URLSearchParams,
): URLSearchParams {
  const next = new URLSearchParams();
  for (const [key, rawVal] of entries) {
    const val = key === 'q' ? rawVal.trim() : rawVal;
    if (val) next.set(key, val);
  }
  if (sort !== 'default') next.set('sort', sort);
  if (preserveInvalid) {
    for (const [key] of entries) {
      if (next.has(key)) continue;
      const vals = preserveInvalid.getAll(key);
      if (vals.length > 1) for (const v of vals) next.append(key, v);
    }
  }
  return next;
}

export const finiteNumberOrNull = (value: unknown, nonNegative = false): number | null =>
  typeof value === 'number' && Number.isFinite(value) && (!nonNegative || value >= 0) ? value : null;

export function sortByNullableNumber<T>(items: readonly T[], getValue: (item: T) => number | null, desc: boolean): T[] {
  return items
    .map((item, idx) => ({ item, idx, val: getValue(item) }))
    .sort((a, b) =>
      a.val === null && b.val === null ? a.idx - b.idx
      : a.val === null ? 1
      : b.val === null ? -1
      : a.val !== b.val ? (desc ? b.val - a.val : a.val - b.val)
      : a.idx - b.idx,
    )
    .map((x) => x.item);
}

export const parsePreviewAge = (raw: string): number | null => (/^[1-4]$/.test(raw) ? Number(raw) : null);

export function resolvePreviewCiv(
  civs: readonly string[],
  options: { filterCiv?: string; pickedCiv?: string; exclusiveOverride?: string; fallbackTrialCiv?: string },
): { effectiveCiv: string; civLocked: boolean; civZh: string; civBadge: string; isTrialCiv: boolean } {
  const filterCiv = options.filterCiv && civs.includes(options.filterCiv) ? options.filterCiv : '';
  const uniqueCiv = !filterCiv ? (options.exclusiveOverride || (civs.length === 1 ? (civs[0] ?? '') : '')) : '';
  const pickedCiv = !filterCiv && !uniqueCiv && options.pickedCiv && (options.fallbackTrialCiv ? true : civs.includes(options.pickedCiv)) ? options.pickedCiv : '';
  const isTrialCiv = Boolean(!filterCiv && !uniqueCiv && !pickedCiv && options.fallbackTrialCiv);
  const effectiveCiv = filterCiv || uniqueCiv || pickedCiv || (options.fallbackTrialCiv ?? '');
  const civZh = effectiveCiv ? (civByEn(effectiveCiv)?.zh ?? effectiveCiv) : '';
  return { effectiveCiv, civLocked: Boolean(filterCiv || uniqueCiv), civZh, civBadge: filterCiv ? `${civZh} · 已筛选` : uniqueCiv ? `${civZh} · 专属` : '', isTrialCiv };
}

export const summarizePreviewNames = (names: readonly string[], max = 3): string =>
  names.length <= max ? names.join('、') : `${names.slice(0, max).join('、')} 等`;

export const CATALOG_FILTERED_EMPTY_BODY = '可在上方逐项移除条件，或清空筛选查看全部。';

export function isCatalogFilteredEmpty(opts: {
  loading: boolean;
  error: boolean;
  invalid: boolean;
  total: number;
  filtered: boolean;
  matched: number;
}): boolean {
  return !opts.loading && !opts.error && !opts.invalid && opts.total > 0 && opts.filtered && opts.matched === 0;
}

export function isCatalogResultFilteredEmpty(state: CatalogResultState, blockedOrLoading = false): boolean {
  return !blockedOrLoading && state.kind === 'count' && state.total > 0 && state.filtered && state.matched === 0;
}

export type CatalogStateBox =
  | { kind: 'loading'; title: string; testId: string }
  | { kind: 'error' | 'invalid' | 'empty'; title: string; body: string; actionLabel?: string; onAction?: () => void; className?: string; testId: string }
  | null;

export function buildCatalogStatusAndBox(opts: {
  prefix: 'units' | 'buildings' | 'techs';
  entityZh: string;
  countUnit: string;
  emptyClassName: string;
  corePending: boolean;
  coreError: boolean;
  hasInvalidFilters: boolean;
  matched: number;
  total: number;
  filtered: boolean;
  onRetry: () => void;
  onReset: () => void;
}): { resultState: CatalogResultState; stateBox: CatalogStateBox; showActiveBarReset: boolean } {
  const { prefix, entityZh, countUnit, emptyClassName, corePending, coreError, hasInvalidFilters, matched, total, filtered, onRetry, onReset } = opts;
  const filteredEmpty = isCatalogFilteredEmpty({
    loading: corePending,
    error: coreError,
    invalid: hasInvalidFilters,
    total,
    filtered,
    matched,
  });
  const resultState: CatalogResultState = corePending ? { kind: 'status', label: '读取中' }
    : coreError ? { kind: 'status', label: '加载失败' }
    : hasInvalidFilters ? { kind: 'status', label: '条件有误' }
    : { kind: 'count', matched, total, unit: countUnit, filtered };
  const stateBox: CatalogStateBox = corePending ? { kind: 'loading', title: `正在读取${entityZh}资料…`, testId: `${prefix}-loading` }
    : coreError ? { kind: 'error', title: `${entityZh}资料加载失败`, body: '已保留筛选条件，请检查网络后重试。', actionLabel: '重试', onAction: onRetry, testId: `${prefix}-error` }
    : hasInvalidFilters ? { kind: 'invalid', title: '链接中的筛选条件有误', body: '请移除上方无效条件，或清空筛选后再试。', actionLabel: '清空筛选', onAction: onReset, testId: `${prefix}-invalid` }
    : filteredEmpty ? { kind: 'empty', title: `没有符合条件的${entityZh}`, body: CATALOG_FILTERED_EMPTY_BODY, actionLabel: '清空筛选', onAction: onReset, className: emptyClassName, testId: `${prefix}-empty` }
    : matched === 0 ? { kind: 'empty', title: `暂无${entityZh}资料`, body: `当前没有可显示的${entityZh}资料。`, className: emptyClassName, testId: `${prefix}-empty` }
    : null;
  return { resultState, stateBox, showActiveBarReset: !filteredEmpty };
}

export interface DetailChapterFadeState {
  readonly left: boolean;
  readonly right: boolean;
}

export interface DetailChapterSpyController {
  readonly schedule: () => void;
  readonly lockTarget: (id: string, resolveTargetEl?: () => HTMLElement | null) => void;
  readonly clearLock: () => void;
  readonly syncFade: () => void;
  readonly disconnect: () => void;
}

const CHAPTER_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const CHAPTER_BOUNDARY_TOLERANCE_PX = 0.5;
const CHAPTER_TIE_TOLERANCE_PX = 1;
const CHAPTER_OVERFLOW_TOLERANCE_PX = 2;
const CHAPTER_FADE_SAFE_PAD_PX = 42;
const CHAPTER_LOCK_TIMEOUT_MS = 1800;

const setCssVar = (el: HTMLElement | null, name: string, value: string) => {
  if (el?.style && el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};

export function measureChapterFade(track: HTMLElement | null | undefined): DetailChapterFadeState {
  if (!track || track.scrollWidth <= track.clientWidth + CHAPTER_OVERFLOW_TOLERANCE_PX) return { left: false, right: false };
  return {
    left: track.scrollLeft > CHAPTER_OVERFLOW_TOLERANCE_PX,
    right: track.scrollLeft + track.clientWidth < track.scrollWidth - CHAPTER_OVERFLOW_TOLERANCE_PX,
  };
}

export function applyChapterFadeClasses(track: HTMLElement | null | undefined, fade: DetailChapterFadeState): void {
  track?.classList?.toggle('has-left-fade', fade.left);
  track?.classList?.toggle('has-right-fade', fade.right);
}

export function scrollChapterItemIntoView(
  track: HTMLElement | null | undefined,
  itemEl: HTMLElement | null | undefined,
  isFirst: boolean,
  isLast: boolean,
): void {
  if (!track || !itemEl || track.scrollWidth <= track.clientWidth + CHAPTER_OVERFLOW_TOLERANCE_PX) return;
  const maxLeft = Math.max(0, track.scrollWidth - track.clientWidth);
  const trackRect = typeof track.getBoundingClientRect === 'function' ? track.getBoundingClientRect() : null;
  const elRect = typeof itemEl.getBoundingClientRect === 'function' ? itemEl.getBoundingClientRect() : null;
  const itemWidth = elRect && elRect.width > 0 ? elRect.width : itemEl.offsetWidth;
  const itemLeft = trackRect && elRect && trackRect.width > 0 ? elRect.left - trackRect.left + track.scrollLeft : itemEl.offsetLeft;
  const itemRight = itemLeft + itemWidth;
  const safePad = Math.min(CHAPTER_FADE_SAFE_PAD_PX, Math.max(0, (track.clientWidth - itemWidth) / 2));
  const padLeft = isFirst ? 0 : safePad;
  const padRight = isLast ? 0 : safePad;
  let targetLeft: number | null = null;
  if (isFirst) targetLeft = 0;
  else if (isLast) targetLeft = maxLeft;
  else if (itemLeft < track.scrollLeft + padLeft) targetLeft = Math.max(0, itemLeft - padLeft);
  else if (itemRight > track.scrollLeft + track.clientWidth - padRight) targetLeft = Math.min(maxLeft, itemRight + padRight - track.clientWidth);
  if (targetLeft !== null && Math.abs(targetLeft - track.scrollLeft) > 0.5) {
    if (typeof track.scrollTo === 'function') track.scrollTo({ left: targetLeft, behavior: 'auto' });
    else track.scrollLeft = targetLeft;
  }
}

export function observeDetailChapterSpy(opts: {
  nav: HTMLElement;
  track?: HTMLElement | null;
  itemIds: readonly string[];
  firstId: string | null;
  fallbackBarHeight: number;
  fallbackBottom: number;
  heightCssVar?: string;
  clearBelowId?: string;
  rootEl?: HTMLElement | null;
  hash?: string;
  extraObserve?: HTMLElement | readonly (HTMLElement | null | undefined)[] | null;
  observeSelectors?: readonly string[];
  onSyncExtra?: () => void;
  getExcludedIds?: () => ReadonlySet<string>;
  getPreferredId: () => string | null;
  clearPreferredId: () => void;
  onFade?: (fade: DetailChapterFadeState) => void;
  onActiveId: (id: string | null) => void;
}): DetailChapterSpyController {
  const {
    nav, track = null, itemIds, firstId, fallbackBarHeight, fallbackBottom, heightCssVar, clearBelowId, rootEl,
    hash = '', extraObserve, observeSelectors, onSyncExtra, getExcludedIds, getPreferredId, clearPreferredId, onFade, onActiveId,
  } = opts;
  const root = rootEl ?? nav.closest<HTMLElement>('.ds-shell') ?? nav.parentElement;
  const queryTopbar = () => (typeof document !== 'undefined' && typeof document.querySelector === 'function' ? document.querySelector<HTMLElement>('header.topbar') : null);
  const getById = (id: string) => (typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(id) : null);

  let frame = 0;
  let lockFrame = 0;
  let lockTimer = 0;
  let lockedId: string | null = null;
  let lockedTargetResolver: (() => HTMLElement | null) | null = null;
  let lockStartScrollY = 0;
  let lockLastScrollY = 0;
  let lockStableFrames = 0;
  let lockFrames = 0;
  let lockMoved = false;
  let lockSawIncluded = false;
  let disposed = false;
  const observedEls = new Set<Element>();

  const stopLockLoop = () => {
    if (lockFrame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(lockFrame);
    lockFrame = 0;
    if (lockTimer) window.clearTimeout(lockTimer);
    lockTimer = 0;
  };

  const clearLock = () => {
    if (lockedId === null && !lockFrame && !lockTimer) return;
    lockedId = null;
    lockedTargetResolver = null;
    lockStableFrames = 0;
    lockFrames = 0;
    lockMoved = false;
    lockSawIncluded = false;
    stopLockLoop();
  };

  const syncLayoutVars = () => {
    const topbarHeight = queryTopbar()?.getBoundingClientRect().height ?? 0;
    if (topbarHeight > 0) setCssVar(root, '--detail-nav-top', `${topbarHeight}px`);
    const barHeightValue = `${nav.getBoundingClientRect().height || fallbackBarHeight}px`;
    setCssVar(root, '--detail-chapter-bar-h', barHeightValue);
    if (heightCssVar) setCssVar(root, heightCssVar, barHeightValue);
  };

  const syncFade = () => {
    if (!track) return;
    const next = measureChapterFade(track);
    applyChapterFadeClasses(track, next);
    onFade?.(next);
  };

  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => schedule());
  const ensureObserved = (el: Element | null | undefined) => {
    if (!el || !observer || observedEls.has(el)) return;
    observedEls.add(el);
    observer.observe(el);
  };

  const syncObserved = () => {
    if (!observer) return;
    ensureObserved(queryTopbar());
    ensureObserved(root);
    ensureObserved(nav);
    ensureObserved(track);
    const extras = Array.isArray(extraObserve) ? extraObserve : extraObserve ? [extraObserve] : [];
    for (const el of extras) ensureObserved(el);
    for (const id of itemIds) ensureObserved(getById(id));
    if (clearBelowId) ensureObserved(getById(clearBelowId));
    if (observeSelectors && typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      for (const sel of observeSelectors) ensureObserved(document.querySelector(sel));
    }
  };

  const readLayoutAndActive = () => {
    frame = 0;
    if (disposed) return;
    syncLayoutVars();
    syncFade();
    onSyncExtra?.();
    syncObserved();

    if (lockedId !== null) {
      const excluded = getExcludedIds?.();
      if (excluded?.has(lockedId)) {
        if (lockSawIncluded) {
          clearLock();
        } else {
          onActiveId(lockedId);
          return;
        }
      } else {
        lockSawIncluded = true;
        onActiveId(lockedId);
        return;
      }
    }

    const boundary = (nav.getBoundingClientRect().bottom || fallbackBottom) + 12;
    if (clearBelowId) {
      const clearEl = getById(clearBelowId);
      if (clearEl && clearEl.getBoundingClientRect().top <= boundary + CHAPTER_BOUNDARY_TOLERANCE_PX) {
        onActiveId(null);
        return;
      }
    }

    const excluded = getExcludedIds?.();
    const mountedIds = itemIds.filter((id) => !excluded?.has(id) && getById(id) !== null);
    if (!mountedIds.length) { onActiveId(firstId); return; }

    const docHeight = typeof document !== 'undefined' ? (document.documentElement?.scrollHeight ?? 0) : 0;
    const winHeight = window.innerHeight ?? 0;
    const winScrollY = window.scrollY ?? 0;
    let current = mountedIds[0] ?? firstId;
    if (docHeight > 0 && winHeight + winScrollY >= docHeight - 2 && winScrollY > 0) {
      current = mountedIds[mountedIds.length - 1] ?? current;
    } else {
      let nearest = -Infinity;
      const preferred = getPreferredId();
      for (const id of mountedIds) {
        const el = getById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        const tied = Math.abs(top - nearest) <= CHAPTER_TIE_TOLERANCE_PX;
        const isPreferred = (hash !== '' && hash === `#${id}`) || preferred === id;
        if (top <= boundary + CHAPTER_BOUNDARY_TOLERANCE_PX && (top > nearest + CHAPTER_TIE_TOLERANCE_PX || (tied && isPreferred))) {
          current = id;
          nearest = top;
        }
      }
    }
    onActiveId(current);
  };

  const schedule = () => {
    if (disposed || typeof window.requestAnimationFrame !== 'function' || frame) return;
    frame = window.requestAnimationFrame(readLayoutAndActive);
  };

  const tickLock = () => {
    lockFrame = 0;
    if (disposed || lockedId === null) return;
    const curY = window.scrollY ?? 0;
    const docHeight = typeof document !== 'undefined' ? (document.documentElement?.scrollHeight ?? 0) : 0;
    const winHeight = window.innerHeight ?? 0;
    const atLimit = curY <= 1 || (docHeight > 0 && winHeight + curY >= docHeight - 2);
    const targetEl = lockedTargetResolver?.() ?? getById(lockedId);
    const navBottom = nav.getBoundingClientRect().bottom || fallbackBottom;
    const atTarget = targetEl ? Math.abs(targetEl.getBoundingClientRect().top - (navBottom + 12)) <= 2 : false;
    lockFrames += 1;
    if (Math.abs(curY - lockLastScrollY) >= 0.5) {
      lockMoved = true;
      lockStableFrames = 0;
    } else {
      lockStableFrames += 1;
    }
    lockLastScrollY = curY;
    const atDestinationLimit = atLimit && (lockMoved || Math.abs(curY - lockStartScrollY) >= 0.5);
    const neverMovedSettled = !lockMoved && lockFrames >= 15;
    if (((lockMoved || atTarget || atDestinationLimit) && lockStableFrames >= 2) || neverMovedSettled) {
      clearLock();
      schedule();
      return;
    }
    if (typeof window.requestAnimationFrame === 'function') lockFrame = window.requestAnimationFrame(tickLock);
  };

  const lockTarget = (id: string, resolveTargetEl?: () => HTMLElement | null) => {
    if (disposed) return;
    clearLock();
    lockedId = id;
    lockedTargetResolver = resolveTargetEl ?? null;
    lockStartScrollY = window.scrollY ?? 0;
    lockLastScrollY = lockStartScrollY;
    lockStableFrames = 0;
    lockFrames = 0;
    lockMoved = false;
    lockSawIncluded = !getExcludedIds?.().has(id);
    onActiveId(id);
    if (typeof window.setTimeout === 'function') {
      lockTimer = window.setTimeout(() => {
        if (disposed) return;
        clearLock();
        schedule();
      }, CHAPTER_LOCK_TIMEOUT_MS);
    }
    if (typeof window.requestAnimationFrame === 'function') lockFrame = window.requestAnimationFrame(tickLock);
  };

  const handleUserInterrupt = () => {
    clearPreferredId();
    if (lockedId !== null) {
      clearLock();
      schedule();
    }
  };
  const onKeyScroll = (e: KeyboardEvent) => {
    if (CHAPTER_SCROLL_KEYS.has(e.key)) handleUserInterrupt();
  };
  const onTrackFocusIn = (e: FocusEvent) => {
    if (!track || !(e.target instanceof HTMLElement)) return;
    const btn = e.target.closest<HTMLElement>('a, button');
    if (!btn || !track.contains(btn)) return;
    const buttons = [...track.querySelectorAll<HTMLElement>('a, button')];
    const idx = buttons.indexOf(btn);
    if (idx < 0) return;
    scrollChapterItemIntoView(track, btn, idx === 0, idx === buttons.length - 1);
    syncFade();
  };

  syncLayoutVars();
  syncFade();
  onSyncExtra?.();
  syncObserved();
  schedule();

  track?.addEventListener('scroll', syncFade, { passive: true });
  track?.addEventListener('focusin', onTrackFocusIn);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('wheel', handleUserInterrupt, { passive: true });
  window.addEventListener('touchmove', handleUserInterrupt, { passive: true });
  window.addEventListener('keydown', onKeyScroll);

  return {
    schedule,
    lockTarget,
    clearLock,
    syncFade,
    disconnect: () => {
      disposed = true;
      clearLock();
      track?.removeEventListener('scroll', syncFade);
      track?.removeEventListener('focusin', onTrackFocusIn);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', handleUserInterrupt);
      window.removeEventListener('touchmove', handleUserInterrupt);
      window.removeEventListener('keydown', onKeyScroll);
      observer?.disconnect();
      observedEls.clear();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    },
  };
}
