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

const CHAPTER_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const setCssVar = (el: HTMLElement | null, name: string, value: string) => {
  if (el?.style && el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};

export function observeDetailChapterSpy(opts: {
  nav: HTMLElement; itemIds: readonly string[]; firstId: string | null; fallbackBarHeight: number; fallbackBottom: number;
  extraObserve?: HTMLElement | null; onSyncExtra?: () => void;
  getPreferredId: () => string | null; clearPreferredId: () => void; onActiveId: (id: string | null) => void;
}): { schedule: () => void; disconnect: () => void } {
  const { nav, itemIds, firstId, fallbackBarHeight, fallbackBottom, extraObserve, onSyncExtra, getPreferredId, clearPreferredId, onActiveId } = opts;
  const shell = nav.closest<HTMLElement>('.ds-shell') ?? nav.parentElement;
  const queryTopbar = () => (typeof document !== 'undefined' && typeof document.querySelector === 'function' ? document.querySelector<HTMLElement>('header.topbar') : null);
  const getById = (id: string) => (typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(id) : null);
  const syncLayoutVars = () => {
    const topbarHeight = queryTopbar()?.getBoundingClientRect().height ?? 0;
    if (topbarHeight > 0) setCssVar(shell, '--detail-nav-top', `${topbarHeight}px`);
    setCssVar(shell, '--detail-chapter-bar-h', `${nav.getBoundingClientRect().height || fallbackBarHeight}px`);
  };
  let frame = 0;
  const readLayoutAndActive = () => {
    frame = 0; syncLayoutVars(); onSyncExtra?.();
    const boundary = (nav.getBoundingClientRect().bottom || fallbackBottom) + 12;
    const mountedIds = itemIds.filter((id) => getById(id) !== null);
    if (!mountedIds.length) { onActiveId(firstId); return; }
    const docHeight = typeof document !== 'undefined' ? (document.documentElement?.scrollHeight ?? 0) : 0;
    const winHeight = window.innerHeight ?? 0, winScrollY = window.scrollY ?? 0;
    let current = mountedIds[0] ?? firstId;
    if (docHeight > 0 && winHeight + winScrollY >= docHeight - 2 && winScrollY > 0) current = mountedIds[mountedIds.length - 1] ?? current;
    else {
      let nearest = -Infinity;
      const preferred = getPreferredId();
      for (const id of mountedIds) {
        const el = getById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= boundary + 0.5 && (top > nearest + 1 || (Math.abs(top - nearest) <= 1 && preferred === id))) { current = id; nearest = top; }
      }
    }
    onActiveId(current);
  };
  const schedule = () => { if (typeof window.requestAnimationFrame === 'function' && !frame) frame = window.requestAnimationFrame(readLayoutAndActive); };
  const onKeyScroll = (e: KeyboardEvent) => { if (CHAPTER_SCROLL_KEYS.has(e.key)) clearPreferredId(); };
  syncLayoutVars(); onSyncExtra?.(); schedule();
  window.addEventListener('scroll', schedule, { passive: true }); window.addEventListener('resize', schedule);
  window.addEventListener('wheel', clearPreferredId, { passive: true }); window.addEventListener('touchmove', clearPreferredId, { passive: true }); window.addEventListener('keydown', onKeyScroll);
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
  for (const el of [queryTopbar(), shell, nav, extraObserve ?? null]) if (el) observer?.observe(el);
  for (const id of itemIds) { const el = getById(id); if (el) observer?.observe(el); }
  return {
    schedule,
    disconnect: () => {
      window.removeEventListener('scroll', schedule); window.removeEventListener('resize', schedule);
      window.removeEventListener('wheel', clearPreferredId); window.removeEventListener('touchmove', clearPreferredId); window.removeEventListener('keydown', onKeyScroll);
      observer?.disconnect();
      if (frame && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(frame);
    },
  };
}
