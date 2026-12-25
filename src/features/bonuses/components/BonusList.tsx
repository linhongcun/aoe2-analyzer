/** 文明加成：按文明分组，搜索、类别和计入档筛选，窄屏只吸顶搜索行。 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { civByEn, civs } from '../../../data';
import { allCivBonuses, BONUS_CATS, type CivBonusEnt } from '../../../domain/civBonus';
import { bonusLevel, LEVEL_ZH, type BonusLevel } from '../../../domain/bonusUsage';
import type { CatalogResultState } from '../../../domain/catalogResultCount';
import { CivIcon } from '../../../shared/ui/art';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { CatalogFilterToggle, CatalogResultCount, CatalogShell, useCatalogFilterFold } from '../../../shared/ui/CatalogShell';
import { SearchInput } from '../../../shared/ui/widgets';
import { useSticky } from '../../../shared/utils/sticky';
import { correctBonusScrollForElements } from './bonusReturnGeometry';
import { BonusRowText } from './bonusRowText';
import {
  bonusTargetInRows,
  currentBonusHistoryEntryKey,
  hasAppliedBonusIncomingKey,
  markAppliedBonusIncomingKey,
  useBonusListReturn,
} from './useBonusListReturn';
import './bonusList.css';

const ALL = allCivBonuses(civs);
const LEVEL = new Map(ALL.map((b) => [b.id, bonusLevel(b)]));
const LEVEL_CLASS: Record<BonusLevel, string> = { all: 'ok', part: 'part', none: 'txt' };
const TOTAL = new Map<string, number>();
for (const b of ALL) TOTAL.set(b.civ, (TOTAL.get(b.civ) ?? 0) + 1);
const levelOf = (b: CivBonusEnt): BonusLevel => LEVEL.get(b.id) ?? bonusLevel(b);
const BONUS_NARROW_QUERY = '(max-width: 720px)';
const SEARCH_DEBOUNCE_MS = 140;

const matchQuery = (b: CivBonusEnt, ql: string) =>
  !ql || b.zh.includes(ql) || b.en.toLowerCase().includes(ql) || civByEn(b.civ)!.zh.includes(ql) || b.civ.toLowerCase().includes(ql);
const matchCat = (b: CivBonusEnt, cat: string) => !cat || (cat === '团队' ? b.team : b.cats.includes(cat as never));
const matchLevel = (b: CivBonusEnt, lv: string) => (!lv ? true : lv === 'none' ? levelOf(b) === 'none' : levelOf(b) !== 'none');

function measureSettledStickyBottom(topbar: HTMLElement | null, stickyBar: HTMLElement | null): number {
  const topbarBottom = topbar?.getBoundingClientRect().bottom ?? 0;
  if (!stickyBar) return topbarBottom;
  const rect = stickyBar.getBoundingClientRect();
  const cssTop = Number.parseFloat(window.getComputedStyle(stickyBar).top);
  const settledTop = Number.isFinite(cssTop) ? Math.max(topbarBottom, cssTop) : topbarBottom;
  return Math.max(topbarBottom, settledTop + rect.height);
}

function useBonusStick(root: RefObject<HTMLElement | null>, filter: RefObject<HTMLElement | null>, search: RefObject<HTMLElement | null>) {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const host = root.current;
    const header = document.querySelector('header.topbar');
    const media = window.matchMedia(BONUS_NARROW_QUERY);
    let observedBar: Element | null = null;
    const observer = new ResizeObserver(() => apply());
    const syncObserve = () => {
      const targetBar = media.matches ? search.current : filter.current;
      const next = targetBar && getComputedStyle(targetBar).display !== 'contents' ? targetBar : null;
      if (next === observedBar) return;
      observer.disconnect();
      if (header && getComputedStyle(header).display !== 'contents') observer.observe(header);
      if (next) observer.observe(next);
      observedBar = next;
    };
    const syncStuck = () => {
      const searchEl = search.current;
      if (!searchEl) return;
      if (!media.matches) {
        searchEl.removeAttribute('data-stuck');
        return;
      }
      const topbarBottom = header?.getBoundingClientRect().bottom ?? 0;
      const stuck = searchEl.getBoundingClientRect().top <= topbarBottom + 0.5 && window.scrollY > 0;
      if (stuck) searchEl.setAttribute('data-stuck', 'true');
      else searchEl.removeAttribute('data-stuck');
    };
    const apply = () => {
      setNarrow(media.matches);
      if (!host) return;
      syncObserve();
      const bar = media.matches ? search.current : filter.current;
      host.style.setProperty('--bon-stick', `${header?.getBoundingClientRect().height ?? 0}px`);
      host.style.setProperty('--bon-filter-h', `${bar?.getBoundingClientRect().height ?? 0}px`);
      syncStuck();
    };
    apply();
    media.addEventListener('change', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('scroll', syncStuck, { passive: true });
    return () => {
      observer.disconnect();
      media.removeEventListener('change', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('scroll', syncStuck);
    };
  }, [root, filter, search]);
  return narrow;
}

function Segment({
  label,
  value,
  options,
  className,
  describedBy,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: ReactNode }[];
  className?: string;
  describedBy?: string;
  onChange: (value: string) => void;
}) {
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const index = Math.max(0, buttons.findIndex((button) => button.getAttribute('aria-checked') === 'true'));
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (index + 1) % options.length
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (index + options.length - 1) % options.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? options.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next]!.value);
    buttons[next]?.focus();
  };
  return (
    <div className={className ? `bon-line ds-row ${className}` : 'bon-line ds-row'}>
      <span className="bon-k ds-muted-sm" aria-hidden="true">{label}</span>
      <div className="bon-seg ds-row" role="radiogroup" aria-label={label} aria-describedby={describedBy} onKeyDown={onKey}>
        {options.map((option) => {
          const on = value === option.value;
          return (
            <button key={option.value || 'all'} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={on ? 'on' : undefined} onClick={() => onChange(option.value)}>
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function BonusList({ invalidNotice }: { invalidNotice?: string } = {}) {
  const location = useLocation();
  const [q, setQ] = useSticky('bon.q', '');
  const [cat, setCat] = useSticky('bon.cat', '');
  const [lv, setLv] = useSticky('bon.lv', '');
  const rootRef = useRef<HTMLElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const resetCondsRef = useRef<HTMLButtonElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const onToolbarKeyDown = useCatalogFilterFold({ open: filtersOpen, close: closeFilters, toggleRef, panelRef });
  const [dismissedInvalidKey, setDismissedInvalidKey] = useState<string | null>(null);
  const [draftQ, setDraftQ] = useState(q);
  const [draftQBase, setDraftQBase] = useState(q);
  const composingRef = useRef(false);
  const debounceRef = useRef<number | null>(null);
  const pendingQRef = useRef<string | null>(null);
  const pendingResetRef = useRef(false);
  const [resetTick, setResetTick] = useState(0);
  const cancelPendingDebounce = useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingQRef.current = null;
  }, []);
  const applyFilters = useCallback(
    (next: { q: string; cat: string; lv: string }) => {
      setQ(next.q);
      setCat(next.cat);
      setLv(next.lv);
    },
    [setCat, setLv, setQ],
  );
  const getLiveFilters = useCallback(() => ({ q: pendingQRef.current ?? q, cat, lv }), [q, cat, lv]);
  const ql = q.trim().toLowerCase();
  const inCat = ALL.filter((b) => matchQuery(b, ql) && matchCat(b, cat));
  const nOn = inCat.filter((b) => levelOf(b) !== 'none').length;
  const nText = inCat.length - nOn;
  const matched = inCat.filter((b) => matchLevel(b, lv));
  const filtering = Boolean(ql || cat || lv);
  const groups: { en: string; zh: string; rows: CivBonusEnt[] }[] = [];
  for (const b of matched) {
    const last = groups[groups.length - 1];
    if (last && last.en === b.civ) last.rows.push(b);
    else groups.push({ en: b.civ, zh: civByEn(b.civ)!.zh, rows: [b] });
  }
  const bonusReturn = useBonusListReturn({
    q,
    cat,
    lv,
    applyFilters,
    rootRef,
    getFilters: getLiveFilters,
    getTargetPresence: (target) => bonusTargetInRows(target, matched),
  });

  // 外部更新（?q= 水合、POP 恢复、useSticky 初值）在渲染期校准草稿，防止旧草稿回写覆写恢复出的 q。
  if (draftQBase !== q) {
    setDraftQBase(q);
    setDraftQ(q);
  }
  // 渲染提交后同步丢弃未决防抖定时器与待提交草稿（仅触碰 ref，不置状态）。
  useLayoutEffect(() => {
    cancelPendingDebounce();
  }, [q, cancelPendingDebounce]);
  useEffect(
    () => () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    },
    [],
  );
  const urlQuery = new URLSearchParams(location.search).get('q');
  const historyEntryKey = currentBonusHistoryEntryKey(location.key);
  const incomingToken = urlQuery !== null ? `${location.key}:${historyEntryKey ?? 'fresh'}:${urlQuery}` : null;
  const [appliedIncomingToken, setAppliedIncomingToken] = useState<string | null>(null);
  if (incomingToken !== null && appliedIncomingToken !== incomingToken) {
    setAppliedIncomingToken(incomingToken);
    const persistedKey = historyEntryKey ? `${historyEntryKey}:${urlQuery}` : null;
    const alreadyApplied = persistedKey !== null && hasAppliedBonusIncomingKey(persistedKey);
    if (persistedKey) markAppliedBonusIncomingKey(persistedKey);
    if (!alreadyApplied && !bonusReturn.ownsRestore) {
      setDraftQBase(urlQuery!);
      setDraftQ(urlQuery!);
      setQ(urlQuery!);
      setCat('');
      setLv('');
    }
  }
  useLayoutEffect(() => {
    if (incomingToken !== null && appliedIncomingToken === incomingToken) cancelPendingDebounce();
  }, [incomingToken, appliedIncomingToken, cancelPendingDebounce]);
  const narrow = useBonusStick(rootRef, filterRef, searchRef);
  // 窄屏放宽到桌面（issue 2566）：若焦点在即将隐藏的筛选钮或重置按钮上，转交当前类别已选项。
  const wasNarrowRef = useRef(narrow);
  const mobileFocusRef = useRef<'toggle' | 'reset' | null>(null);
  useEffect(() => {
    const track = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (target && toggleRef.current?.contains(target)) mobileFocusRef.current = 'toggle';
      else if (target && resetCondsRef.current?.contains(target)) mobileFocusRef.current = 'reset';
      else mobileFocusRef.current = null;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, []);
  useLayoutEffect(() => {
    const wasNarrow = wasNarrowRef.current;
    wasNarrowRef.current = narrow;
    if (wasNarrow && !narrow && mobileFocusRef.current) {
      const active = document.activeElement;
      const lost = !active || active === document.body || active === toggleRef.current || active === resetCondsRef.current;
      if (lost) {
        mobileFocusRef.current = null;
        panelRef.current?.querySelector<HTMLButtonElement>('.bon-line-cat [role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
      }
    }
  }, [narrow]);
  const requestReset = () => {
    pendingResetRef.current = true;
    setResetTick((tick) => tick + 1);
  };
  const commitDraft = (next: string, reset: boolean) => {
    cancelPendingDebounce();
    setDismissedInvalidKey(location.key);
    setDraftQ(next);
    bonusReturn.clearReturnNotice();
    if (next !== q) setQ(next);
    if (reset) requestReset();
  };
  const handleDraftChange = (next: string) => {
    setDraftQ(next);
    if (composingRef.current) return;
    pendingQRef.current = next;
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      pendingQRef.current = null;
      if (composingRef.current) return;
      setDismissedInvalidKey(location.key);
      bonusReturn.clearReturnNotice();
      if (next !== q) setQ(next);
      requestReset();
    }, SEARCH_DEBOUNCE_MS);
  };
  const flushPendingQ = () => {
    const pending = pendingQRef.current;
    cancelPendingDebounce();
    if (pending !== null && pending !== q) setQ(pending);
  };
  // 主动筛选归位：仅消费显式交互置位的一次性标记，POP 恢复/水合/跳文明/手动滚动均不触发。
  useLayoutEffect(() => {
    if (!pendingResetRef.current) return;
    pendingResetRef.current = false;
    if (bonusReturn.ownsRestore) return;
    const root = rootRef.current;
    if (!root) return;
    const isNarrow = window.matchMedia(BONUS_NARROW_QUERY).matches;
    const stickyBar = root.querySelector<HTMLElement>(isNarrow ? '.bon-filter-main' : '.bon-filter');
    const topbar = document.querySelector<HTMLElement>('header.topbar');
    const stickyBottom = measureSettledStickyBottom(topbar ?? null, stickyBar);
    const anchor = isNarrow ? root.querySelector<HTMLElement>('.bon-result-row') : root.querySelector<HTMLElement>('#blist');
    const anchorRect = anchor?.getBoundingClientRect();
    if (!anchorRect) return;
    const safeTop = stickyBottom + 8;
    if (anchorRect.top < safeTop) {
      window.scrollTo({ top: Math.max(0, window.scrollY + anchorRect.top - safeTop), behavior: 'auto' });
    }
  }, [resetTick, bonusReturn.ownsRestore, rootRef]);
  const chipChange = (setter: (v: string) => void, next: string) => {
    setDismissedInvalidKey(location.key);
    bonusReturn.clearReturnNotice();
    flushPendingQ();
    setter(next);
    requestReset();
  };
  const handleCatChange = (next: string) => chipChange(setCat, next);
  const handleLvChange = (next: string) => chipChange(setLv, next);
  const resetConditions = () => {
    setDismissedInvalidKey(location.key);
    bonusReturn.clearReturnNotice();
    flushPendingQ();
    setCat('');
    setLv('');
    requestReset();
    toggleRef.current?.focus({ preventScroll: true });
  };
  const activeFilterCount = (cat ? 1 : 0) + (lv ? 1 : 0);
  const activeSummary = [cat, lv === 'on' ? '有计入' : lv === 'none' ? '仅文本' : ''].filter(Boolean).join(' · ');
  const lvNoteText = '「有计入」包括已计入和部分计入。';
  const clear = () => {
    setDismissedInvalidKey(location.key);
    bonusReturn.clearReturnNotice();
    cancelPendingDebounce();
    setDraftQ('');
    setQ('');
    setCat('');
    setLv('');
    requestReset();
    document.getElementById('bq')?.focus({ preventScroll: true });
  };
  const handleFilterControlFocus = useCallback((event: ReactFocusEvent<HTMLElement>) => {
    if (!window.matchMedia(BONUS_NARROW_QUERY).matches) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest('.cp-panel')) return;
    const root = rootRef.current;
    if (root) correctBonusScrollForElements(root, [{ element: target, focusFrame: true }]);
  }, []);
  const handleRowClick =
    (target: { kind: 'bonus' | 'civ'; civ: string; idx: string; destinationPath: string }) =>
    (event: ReactMouseEvent<HTMLAnchorElement>) => {
      bonusReturn.captureRowClick(target)(event);
      flushPendingQ();
    };
  const jumpTo = (en: string) => {
    if (!en) return;
    const card = document.getElementById(`bg-${en}`);
    card?.scrollIntoView({ block: 'start' });
    card?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true });
  };
  const invalidText = invalidNotice && dismissedInvalidKey !== location.key ? invalidNotice : '';
  const missingText = bonusReturn.returnNotice;
  const resultState: CatalogResultState = {
    kind: 'count',
    matched: matched.length,
    total: ALL.length,
    unit: '条',
    filtered: filtering,
    secondary: { count: filtering ? groups.length : civs.length, unit: '个文明' },
  };
  const searchRole = { role: 'search' as const, 'aria-label': '筛选文明加成' };

  return (
    <section id="bonuses" className="pane" ref={rootRef}>
      <CatalogShell
        current="bonuses"
        title="文明加成"
        en="Civ Bonuses"
        description="查游戏原文、作用对象和工具计入范围。"
        contextLink={{ to: '/civs', icon: 'shield', label: '浏览全部文明' }}
      />
      {invalidText && (
        <p className="bon-notice" role="status" aria-live="polite" data-testid="bon-notice">
          <Icon name="info" className="ic" />
          <span>{invalidText}</span>
        </p>
      )}
      <div className="bon-filter" ref={filterRef} onKeyDown={onToolbarKeyDown} {...(narrow ? {} : searchRole)}>
        <div className="bon-filter-main ds-row" ref={searchRef} {...(narrow ? searchRole : {})}>
          <SearchInput
            id="bq"
            label="搜文明或加成（中英）"
            value={draftQ}
            onChange={handleDraftChange}
            onCompositionStart={() => {
              composingRef.current = true;
              cancelPendingDebounce();
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false;
              commitDraft(e.currentTarget.value, true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitDraft(e.currentTarget.value, true);
              }
            }}
            placeholder="搜文明或加成（中英）"
          />
        </div>
        <div className={filtersOpen ? 'bon-filter-jump is-open' : 'bon-filter-jump'} onFocus={handleFilterControlFocus}>
          <div className="bon-jump-wrap">
            <CivPicker
              id="bon-jump"
              label="跳到文明"
              value=""
              allowed={groups.map((group) => group.en)}
              scope={{ kind: 'bonuses' }}
              disabled={groups.length === 0}
              emptyText="跳到文明…"
              compactTrigger
              restoreFocusOnSelect={false}
              onChange={jumpTo}
            />
          </div>
          {narrow && (
            <CatalogFilterToggle
              ref={toggleRef}
              count={activeFilterCount}
              open={filtersOpen}
              controls="bon-filter-panel"
              onClick={() => setFiltersOpen((open) => !open)}
            />
          )}
        </div>
        <div className={filtersOpen ? 'bon-filter-sub is-open' : 'bon-filter-sub'} onFocus={handleFilterControlFocus}>
          <div id="bon-filter-panel" ref={panelRef} className="bon-filter-segs" data-open={filtersOpen ? 'true' : 'false'}>
            <div className="bon-seg-scroll ds-row">
              <Segment
                label="类别"
                className="bon-line-cat"
                value={cat}
                onChange={handleCatChange}
                options={['', ...BONUS_CATS, '团队'].map((value) => ({ value, label: value || '全部' }))}
              />
              <span className="bon-seg-sep" aria-hidden="true" />
              <Segment
                label="计入"
                className="bon-line-lv"
                value={lv}
                describedBy={narrow ? 'bon-lv-note-mobile' : 'bon-lv-note-desktop'}
                onChange={handleLvChange}
                options={[
                  { value: '', label: '全部' },
                  { value: 'on', label: <>有计入 <span className="num nw">{nOn}</span></> },
                  { value: 'none', label: <>仅文本 <span className="num nw">{nText}</span></> },
                ]}
              />
            </div>
            {narrow && <p className="bon-lv-note" id="bon-lv-note-mobile">{lvNoteText}</p>}
          </div>
        </div>
      </div>
      <div className="bon-result-row">
        <div className="bon-result-left">
          {narrow && !filtersOpen && activeSummary && (
            <div className="bon-active-summary" data-testid="bon-active-summary">
              <span className="bon-active-chips">{activeSummary}</span>
              {groups.length > 0 && (
                <button ref={resetCondsRef} type="button" className="bon-reset-conds" onClick={resetConditions}>
                  重置条件
                </button>
              )}
            </div>
          )}
          <div className="bon-result-count">
            <CatalogResultCount id="bcnt" tabIndex={-1} state={resultState} />
            <span className="bon-result-scope">1v1 口径</span>
          </div>
        </div>
        {!narrow && <span className="bon-lv-note bon-lv-note-desktop" id="bon-lv-note-desktop">{lvNoteText}</span>}
      </div>
      {missingText && (
        <p className="bon-notice" role="status" aria-live="polite" data-testid="bon-notice" data-bon-return="true">
          <Icon name="info" className="ic" />
          <span>{missingText}</span>
        </p>
      )}
      {groups.length === 0 ? (
        <div className="bon-empty" id="blist" role="status">
          <p>没有符合条件的加成。</p>
          <button type="button" onClick={clear}><Icon name="x" />清除筛选</button>
        </div>
      ) : (
        <div className={groups.length === 1 ? 'bg-grid is-single' : 'bg-grid'} id="blist">
          {groups.map((group) => {
            const total = TOTAL.get(group.en) ?? group.rows.length;
            const nameId = `bg-name-${group.en}`;
            return (
              <section key={group.en} className="bg-card" id={`bg-${group.en}`} aria-labelledby={nameId}>
                <header className="bg-head">
                  <Link
                    to={`/civ/${group.en}`}
                    data-civ-head={group.en}
                    onClick={handleRowClick({ kind: 'civ', civ: group.en, idx: 'head', destinationPath: `/civ/${group.en}` })}
                  >
                    <CivIcon c={{ en: group.en }} alt="" />
                    <h2 id={nameId}>{group.zh}</h2>
                    <span className="bg-en">{group.en}</span>
                  </Link>
                  <span className="bg-n num nw">{filtering ? `${group.rows.length} / ${total} 条` : `${total} 条`}</span>
                </header>
                <ul className="bg-rows">
                  {group.rows.map((b) => {
                    const level = levelOf(b);
                    const dest = `/civ/${b.civ}/bonus/${b.idx}`;
                    return (
                      <li key={b.id} className={b.team ? 'bg-row is-team' : 'bg-row'}>
                        <Link
                          to={dest}
                          data-bonus-key={`${b.civ}:${b.idx}`}
                          onClick={handleRowClick({ kind: 'bonus', civ: b.civ, idx: String(b.idx), destinationPath: dest })}
                        >
                          <span className="bg-row-body">
                            <span className="bg-zh"><BonusRowText b={b} /></span>
                            <span className="bg-meta">
                              {b.team ? (
                                <span className="bg-team-note">团队加成 · 1v1 本方常驻</span>
                              ) : b.cats.length > 0 ? (
                                <span className="bg-cats">
                                  {b.cats.map((c, index) => (
                                    <span key={c} className="bg-cat">{index < b.cats.length - 1 ? `${c}、` : c}</span>
                                  ))}
                                </span>
                              ) : null}
                              <span className={`bg-lv ${LEVEL_CLASS[level]}`}>{LEVEL_ZH[level]}</span>
                            </span>
                          </span>
                          <Icon name="chevron-right" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <p className="bon-legend note">
        <b>标签说明。</b>
        「团队加成 · 1v1 本方常驻」表示 1v1
        对局中本文明团队加成对本方常驻生效；已计入表示有可计算的效果；部分计入表示只有部分工具计入；仅文本表示只展示游戏说明。点开单条加成可查看适用对象和各工具的计入情况。
      </p>
    </section>
  );
}
