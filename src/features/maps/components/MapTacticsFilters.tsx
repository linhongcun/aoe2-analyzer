/**
 * Issue 1571：地图战术库多维筛选栏。
 * 内置 56 国可搜索文明选择器（Portal + 移动端底部抽屉 + 桌面整页滚动越界由 useFixedPopover 自动关闭）、
 * 攻防视角（未选文明时禁用后两项并给单行引导）、战术层级与时代窗口筛选。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { civByEn, civs } from '../../../data';
import { DLCS } from '../../../domain/dlc';
import {
  AGE_LABEL,
  MAP_TACTIC_AGES,
  MAP_TACTIC_ROLES,
  MAP_TACTIC_TIERS,
  ROLE_LABEL,
  TIER_LABEL,
  hasActiveMapTacticsFilters,
  type MapTacticAgeFilter,
  type MapTacticRole,
  type MapTacticTierFilter,
  type MapTacticsFilters,
} from '../../../domain/mapTactics';
import type { Civ } from '../../../domain/types';
import { CivIcon, DlcImg } from '../../../shared/ui/art';
import { civMatches } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { useFixedPopover } from '../../../shared/ui/useFixedPopover';

export interface MapTacticsFiltersProps {
  filters: MapTacticsFilters;
  matchedCount: number;
  hasTactics?: boolean;
  mechanicCivs?: ReadonlySet<string>;
  matchedMechanicsCount?: number;
  onChange: (next: MapTacticsFilters) => void;
  onReset: () => void;
}

type CivRow = { kind: 'head'; key: string; dlc: number | null; title: string } | { kind: 'opt'; key: string; en: string; c?: Civ };

function visibleFocusables(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])')].filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  );
}

export function MapTacticsFilters({
  filters,
  matchedCount,
  hasTactics = true,
  mechanicCivs,
  matchedMechanicsCount = 0,
  onChange,
  onReset,
}: MapTacticsFiltersProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const civFieldId = useId();

  const civFieldLabel = hasTactics ? '按文明反查' : '按文明查看本图专属机制';
  const selectedCiv = filters.civ ? civByEn(filters.civ) : undefined;
  const isActive = hasActiveMapTacticsFilters(filters);

  const rows: CivRow[] = useMemo(() => {
    const ql = query.trim().toLowerCase();
    const out: CivRow[] = [];
    if (!ql) out.push({ kind: 'opt', key: '__all', en: '' });
    if (ql) {
      civs.filter((c) => civMatches(c, ql)).forEach((c) => out.push({ kind: 'opt', key: c.en, en: c.en, c }));
      return out;
    }
    const groups = new Map<number | null, Civ[]>();
    for (const c of civs) {
      const bucket = groups.get(c.dlc);
      if (bucket) bucket.push(c);
      else groups.set(c.dlc, [c]);
    }
    [...groups.entries()]
      .sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99))
      .forEach(([dlc, items]) => {
        out.push({ kind: 'head', key: `h-${dlc}`, dlc, title: dlc == null ? '其他' : `${DLCS[dlc]!.zh} · ${DLCS[dlc]!.year}` });
        items.forEach((c) => out.push({ kind: 'opt', key: c.en, en: c.en, c }));
      });
    return out;
  }, [query]);

  const options = useMemo(() => rows.filter((row): row is Extract<CivRow, { kind: 'opt' }> => row.kind === 'opt'), [rows]);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(open, triggerRef, panelRef, closeOffscreen);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    const onMouseDown = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node) && !triggerRef.current?.contains(event.target as Node)) {
        close(false);
      }
    };
    const onEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !panelRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        close(true);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open || !options.length) return;
    const listEl = listRef.current;
    const item = listEl?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    if (!listEl || !item) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) listEl.scrollTop -= listRect.top - itemRect.top;
    else if (itemRect.bottom > listRect.bottom) listEl.scrollTop += itemRect.bottom - listRect.bottom;
  }, [activeIndex, open, options.length]);

  const pickCiv = (en: string) => {
    const nextRole: MapTacticRole = en ? filters.role : 'all';
    onChange({ ...filters, civ: en, role: nextRole });
    close(true);
  };

  const handleToggle = () => {
    if (open) {
      close(true);
      return;
    }
    setQuery('');
    const idx = options.findIndex((item) => item.en === filters.civ);
    setActiveIndex(idx < 0 ? 0 : idx);
    setOpen(true);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      const items = visibleFocusables(panelRef.current);
      if (!items.length) return;
      const cur = items.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (cur <= 0 ? items.length - 1 : cur - 1) : cur === items.length - 1 ? 0 : cur + 1;
      event.preventDefault();
      items[next]!.focus();
      return;
    }
    if (event.target !== inputRef.current) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((idx) => Math.min(Math.max(0, options.length - 1), idx + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((idx) => Math.max(0, idx - 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, options.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = options[activeIndex];
      if (target) pickCiv(target.en);
    }
  };

  const summaryParts: string[] = [];
  if (selectedCiv) summaryParts.push(selectedCiv.zh);
  if (selectedCiv && filters.role !== 'all') summaryParts.push(ROLE_LABEL[filters.role]);
  if (filters.tier !== 'all') summaryParts.push(TIER_LABEL[filters.tier]);
  if (filters.age !== 'all') summaryParts.push(AGE_LABEL[filters.age]);

  let optIdx = -1;
  const dialog =
    open && typeof document !== 'undefined'
      ? createPortal(
          <>
            <div
              className="mt-pop-mask"
              onMouseDown={(event) => {
                event.preventDefault();
                close(true);
              }}
            />
            <div
              ref={panelRef}
              className="mt-pop-panel"
              data-placement={popover.placement}
              style={popover.style}
              role="dialog"
              aria-modal="true"
              aria-label={civFieldLabel}
              onKeyDown={handleKeyDown}
            >
              <div className="mt-sheet-bar">
                <span className="mt-sheet-grip" aria-hidden="true" />
                <div className="mt-sheet-head">
                  <span className="mt-sheet-title">{civFieldLabel}</span>
                  <button type="button" className="mt-sheet-close" aria-label="关闭" onClick={() => close(true)}>
                    <Icon name="x" />
                  </button>
                </div>
              </div>
              <div className="mt-pop-head">
                <Icon name="search" />
                <input
                  ref={inputRef}
                  className="mt-pop-input"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder="搜索文明（中文、英文或拼音）"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={listId}
                  aria-activedescendant={options[activeIndex] ? `${listId}-${activeIndex}` : undefined}
                />
                {query && (
                  <button
                    type="button"
                    className="mt-pop-icon-btn"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQuery('');
                      setActiveIndex(0);
                      inputRef.current?.focus();
                    }}
                  >
                    <Icon name="x" />
                  </button>
                )}
                <button type="button" className="mt-pop-icon-btn mt-desktop-close" aria-label="关闭" onClick={() => close(true)}>
                  <Icon name="x" />
                </button>
              </div>
              <div ref={listRef} className="mt-pop-list" id={listId} role="listbox" aria-label="选择文明">
                {rows.map((row) => {
                  if (row.kind === 'head') {
                    return (
                      <div key={row.key} className="mt-pop-gh" role="presentation">
                        {row.dlc != null && <DlcImg i={row.dlc} className="mt-pop-dlc" />}
                        <span>{row.title}</span>
                      </div>
                    );
                  }
                  optIdx += 1;
                  const idx = optIdx;
                  const selected = row.en === filters.civ;
                  return (
                    <div
                      key={row.key}
                      id={`${listId}-${idx}`}
                      data-idx={idx}
                      data-civ={row.en || '__all'}
                      role="option"
                      aria-selected={selected}
                      className={`mt-pop-opt${idx === activeIndex ? ' is-act' : ''}${selected ? ' is-sel' : ''}${row.c ? '' : ' is-all'}`}
                      onMouseMove={() => setActiveIndex(idx)}
                      onClick={() => pickCiv(row.en)}
                    >
                      {row.c ? <CivIcon c={row.c} alt="" /> : <Icon name="search" className="ic mt-pop-all-ic" />}
                      <span className="mt-pop-name">
                        <span>{row.c ? row.c.zh : `全部文明（${civs.length} 国）`}</span>
                        {row.c && <small lang="en">{row.c.en}</small>}
                      </span>
                      {row.c && mechanicCivs?.has(row.c.en) && <span className="mcm-opt-badge">专属机制</span>}
                      {selected && <Icon name="check" />}
                    </div>
                  );
                })}
                {options.length === 0 && (
                  <div className="mt-pop-empty" role="status">
                    <p>没有找到匹配「{query.trim()}」的文明</p>
                  </div>
                )}
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <div className="mt-filters" data-testid="map-tactics-filters">
      <div className={`mt-filter-grid${hasTactics ? '' : ' is-civ-only'}`}>
        <div className="mt-field">
          <label className="mt-field-label" htmlFor={civFieldId}>
            {civFieldLabel}
          </label>
          <div className="mt-civ-row">
            <button
              ref={triggerRef}
              id={civFieldId}
              type="button"
              className="mt-civ-trigger"
              data-testid="map-tactics-civ-trigger"
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-label={selectedCiv ? `${civFieldLabel}：${selectedCiv.zh}（${selectedCiv.en}）` : `${civFieldLabel}：全部文明（${civs.length} 国）`}
              onClick={handleToggle}
            >
              {selectedCiv ? <CivIcon c={selectedCiv} alt="" /> : <Icon name="search" className="ic mt-civ-search-ic" />}
              <span className="mt-civ-trigger-text">
                {selectedCiv ? (
                  <>
                    <span>{selectedCiv.zh}</span>
                    <span className="mt-civ-en" lang="en">
                      （{selectedCiv.en}）
                    </span>
                  </>
                ) : (
                  <>
                    全部文明（<span className="num nw">{civs.length} 国</span>）
                  </>
                )}
              </span>
              <Icon name="chevron-down" className="ic mt-civ-chevron" />
            </button>
            {selectedCiv && (
              <button type="button" className="mt-civ-clear" aria-label="清空文明筛选" onClick={() => onChange({ ...filters, civ: '', role: 'all' })}>
                <Icon name="x" />
              </button>
            )}
          </div>
          {dialog}
        </div>

        {hasTactics && (
          <>
            <div className="mt-field">
              <span className="mt-field-label">攻防视角</span>
              <div className="mt-seg" role="group" aria-label="攻防视角">
                {MAP_TACTIC_ROLES.map((role) => {
                  const disabled = role !== 'all' && !filters.civ;
                  const pressed = filters.role === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      className={`mt-seg-btn${pressed ? ' is-active' : ''}${disabled ? ' is-disabled' : ''}`}
                      aria-pressed={pressed}
                      disabled={disabled}
                      onClick={() => onChange({ ...filters, role })}
                    >
                      {ROLE_LABEL[role]}
                    </button>
                  );
                })}
              </div>
              {!filters.civ && (
                <p className="mt-role-hint" data-testid="map-tactics-role-hint">
                  <Icon name="info" />
                  <span>先选定具体文明，即可按「我方可用」或「针对或提防」视角筛选。</span>
                </p>
              )}
            </div>

            <div className="mt-field">
              <span className="mt-field-label">战术层级</span>
              <div className="mt-seg" role="group" aria-label="战术层级">
                {(['all', ...MAP_TACTIC_TIERS] as MapTacticTierFilter[]).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    className={`mt-seg-btn${filters.tier === tier ? ' is-active' : ''}`}
                    aria-pressed={filters.tier === tier}
                    onClick={() => onChange({ ...filters, tier })}
                  >
                    {tier === 'all' ? '全部' : TIER_LABEL[tier]}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-field mt-field-ages">
              <span className="mt-field-label">时代窗口</span>
              <div className="mt-seg mt-seg-ages" role="group" aria-label="时代窗口">
                {(['all', ...MAP_TACTIC_AGES] as MapTacticAgeFilter[]).map((age) => (
                  <button
                    key={age}
                    type="button"
                    className={`mt-seg-btn${filters.age === age ? ' is-active' : ''}`}
                    aria-pressed={filters.age === age}
                    onClick={() => onChange({ ...filters, age })}
                  >
                    {age === 'all' ? '全部时代' : AGE_LABEL[age]}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      {isActive && (
        <div className="mt-active-bar" data-testid="map-tactics-active-bar">
          <span className="mt-active-summary">
            当前筛选：{summaryParts.join(' · ')} ·{' '}
            {!hasTactics ? (
              <>
                命中 <span className="num nw">{matchedMechanicsCount > 0 ? '1 项专属机制' : '0 项'}</span>
              </>
            ) : matchedMechanicsCount > 0 ? (
              <>
                命中 <span className="num nw">{matchedMechanicsCount} 项</span>专属机制 · <span className="num nw">{matchedCount} 条</span>通用战术
              </>
            ) : (
              <>
                命中 <span className="num nw">{matchedCount} 条</span>
              </>
            )}
          </span>
          <button type="button" className="mt-clear-btn" onClick={onReset}>
            <Icon name="rotate-ccw" />
            <span>清空筛选</span>
          </button>
        </div>
      )}
    </div>
  );
}
