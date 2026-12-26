/** 带清晰游戏建筑图标的防御建筑定制选择器（复用 PickerShell 与 useFixedPopover，issue 2636）。 */
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { buildingAge } from '../../domain/availabilityAge';
import { AGE_ZH } from '../../domain/ratings';
import { norm, pyMatch } from '../../domain/searchText';
import type { Building, Trees } from '../../domain/types';
import { BuildingThumb } from './art';
import { PICKER_FOCUSABLE_SELECTOR, visibleFocusables } from './focusTrap';
import { Icon } from './Icon';
import { handlePickerKeyDown, PickerEmptyState, PickerFoot, PickerPortalDialog, PickerSearchHead, usePickerDismiss, useResetOnDisable, useScrollActiveOption } from './PickerShell';
import { useFixedPopover } from './useFixedPopover';

export interface BuildingOptionPickerProps {
  readonly id: string;
  readonly value: string;
  readonly options: readonly Building[];
  readonly fallbackBuilding?: Building;
  readonly civ: string;
  readonly trees: Trees;
  readonly label: string;
  readonly dialogTitle?: string;
  readonly searchable?: boolean;
  readonly optionMeta?: (b: Building) => ReactNode;
  readonly triggerMeta?: ReactNode;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  readonly onChange: (bid: string) => void;
}

const buildingMatches = (b: Building, rawQuery: string) => {
  const q = norm(rawQuery);
  return !q || norm(b.zh).includes(q) || norm(b.en).includes(q) || pyMatch({ py: b.py, pyi: b.pyi }, q);
};

export function BuildingOptionPicker({
  id,
  value,
  options,
  fallbackBuilding,
  civ,
  trees,
  label,
  dialogTitle,
  searchable = true,
  optionMeta,
  triggerMeta,
  invalid = false,
  disabled = false,
  describedBy,
  onChange,
}: BuildingOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  useResetOnDisable(disabled, open, () => { setOpen(false); setQ(''); });

  const btn = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), listRef = useRef<HTMLDivElement>(null);
  const lid = useId();
  const isOpen = open && !disabled;

  const selected = useMemo(() => options.find((b) => String(b.id) === value), [options, value]);
  const filtered = useMemo(() => (searchable && norm(q) ? options.filter((b) => buildingMatches(b, q)) : options), [options, q, searchable]);
  const activeIdx = filtered.length === 0 ? -1 : Math.min(act, filtered.length - 1);

  const close = useCallback((restoreFocus = true) => { setOpen(false); setQ(''); if (restoreFocus) btn.current?.focus(); }, []);
  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btn, panel, closeOffscreen);
  const focusInitial = useCallback(() => {
    if (searchable && input.current) {
      input.current.focus();
      return;
    }
    const targetIdx = Math.max(0, activeIdx);
    const optEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${targetIdx}"]`);
    (optEl ?? visibleFocusables(panel.current, PICKER_FOCUSABLE_SELECTOR)[0])?.focus();
  }, [activeIdx, searchable]);

  usePickerDismiss(isOpen, panel, btn, close, { onFocusOpen: focusInitial });
  useScrollActiveOption(isOpen, listRef, activeIdx, filtered.length);

  const openMenu = () => {
    if (disabled) return;
    setQ('');
    const idx = options.findIndex((b) => String(b.id) === value);
    setAct(idx < 0 ? 0 : idx);
    setOpen(true);
  };
  const pick = (nextBid: string) => { onChange(nextBid); close(true); };
  const resetSearch = (focusInput = false) => { setQ(''); setAct(0); if (listRef.current) listRef.current.scrollTop = 0; if (focusInput) input.current?.focus(); };
  const focusOptionAt = (idx: number) => {
    setAct(idx);
    if (!searchable) {
      listRef.current?.querySelector<HTMLElement>(`[data-idx="${idx}"]`)?.focus();
    }
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: searchable ? PICKER_FOCUSABLE_SELECTOR : '[role="option"], button:not(:disabled)',
      onEscape: () => close(true),
      canNavigate: (ev) => searchable
        ? !(ev.target as HTMLElement | null)?.closest('button') && ev.target === input.current
        : (ev.target as HTMLElement | null)?.getAttribute('role') === 'option',
      onArrow: (step) => {
        if (!filtered.length) return;
        const nextIdx = Math.max(0, Math.min(filtered.length - 1, (step > 0 ? Math.max(0, activeIdx) : activeIdx) + step));
        focusOptionAt(nextIdx);
      },
      onEdge: (start) => {
        if (!filtered.length) return;
        focusOptionAt(start ? 0 : filtered.length - 1);
      },
      onEnter: () => {
        if (!searchable) {
          const hit = activeIdx >= 0 ? filtered[activeIdx] : undefined;
          if (hit) pick(String(hit.id));
          return;
        }
        const liveQ = input.current?.value ?? q;
        const cur = norm(liveQ) === norm(q) && activeIdx >= 0 ? filtered[activeIdx] : undefined;
        const hit = cur && buildingMatches(cur, liveQ) ? cur : options.find((b) => buildingMatches(b, liveQ));
        if (hit) pick(String(hit.id));
      },
    });

  const displayBuilding = selected ?? fallbackBuilding;
  const isUnavailable = !selected && value !== '';
  const isInvalid = invalid || isUnavailable;
  const curZh = displayBuilding?.zh ?? (value ? `建筑 ${value}` : '选择防御建筑');
  const defaultMeta = displayBuilding ? `生命 ${displayBuilding.hp} · 射程 ${displayBuilding.rng} · 容量 ${displayBuilding.gar}` : '';
  const hasTriggerMeta = triggerMeta !== undefined ? triggerMeta !== null : Boolean(defaultMeta);

  return (
    <span className="civpick uop-pick mix-bldg-picker">
      <button
        ref={btn} id={id} type="button" className="cp-trigger uop-trigger" disabled={disabled}
        aria-haspopup="listbox" aria-expanded={isOpen}
        aria-label={`${label}：${curZh}${!triggerMeta && defaultMeta ? `，${defaultMeta}` : ''}${isUnavailable ? '，不可建造' : ''}`}
        aria-describedby={describedBy} aria-invalid={isInvalid || undefined} data-value={value}
        onClick={() => (isOpen ? close(true) : openMenu())}
        onKeyDown={(e) => { if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openMenu(); } }}
      >
        <BuildingThumb pic={displayBuilding?.pic} invalid={isInvalid} />
        <span className="uop-trigger-body">
          <span className="uop-trigger-line ds-row-wrap"><span className="uop-trigger-zh">{curZh}</span>{isUnavailable && <span className="uop-status-bad nw">不可建造</span>}</span>
          {hasTriggerMeta && <span className="uop-trigger-meta ds-muted-xs num">{triggerMeta !== undefined ? triggerMeta : defaultMeta}</span>}
        </span>
        <Icon name="chevron-down" className="ic uop-chevron" />
      </button>
      <PickerPortalDialog isOpen={isOpen} label={dialogTitle ?? label} panelRef={panel} panelClassName="cp-panel uop-panel" maskClassName="cp-mask up-mask uop-mask" placement={popover.placement} style={popover.style} sheetPrefix="up" onClose={() => close(true)} onKeyDown={onKey}>
        {searchable ? (
          <PickerSearchHead
            className="cp-head up-head uop-head" inputRef={input} value={q}
            onChange={(v) => { setQ(v); setAct(0); if (listRef.current) listRef.current.scrollTop = 0; }}
            onClear={() => resetSearch(true)} onClose={() => close(true)}
            placeholder="搜索防御建筑（中文或英文）" listId={lid} activeDescendant={activeIdx >= 0 ? `${lid}-${activeIdx}` : undefined}
          />
        ) : (
          <div className="cp-head up-head uop-head" style={{ justifyContent: 'space-between' }}>
            <strong className="uop-dialog-title">{dialogTitle ?? label}</strong>
            <button type="button" className="up-close" aria-label="关闭" onClick={() => close(true)}><Icon name="x" className="ic" /></button>
          </div>
        )}
        <div ref={listRef} className="cp-list uop-list" id={lid} role="listbox" aria-label={label} hidden={!filtered.length}>
          {filtered.map((b, idx) => {
            const sel = String(b.id) === value;
            const bAge = civ && trees.t[civ] ? buildingAge(b, civ, trees) : b.age;
            return (
              <div
                key={b.id} id={`${lid}-${idx}`} data-idx={idx} data-option-value={String(b.id)} data-building={String(b.id)}
                role="option" aria-selected={sel} tabIndex={!searchable ? (idx === activeIdx ? 0 : -1) : undefined}
                className={'cp-opt uop-opt' + (idx === activeIdx ? ' act' : '') + (sel ? ' sel' : '')}
                onMouseMove={() => act !== idx && setAct(idx)}
                onClick={() => pick(String(b.id))}
                onKeyDown={(e) => {
                  if (!searchable && (e.key === ' ' || e.key === 'Enter')) {
                    e.preventDefault();
                    pick(String(b.id));
                  }
                }}
              >
                <BuildingThumb pic={b.pic} size="md" />
                <span className="uop-opt-body">
                  <span className="uop-opt-main ds-row-wrap"><span className="uop-opt-zh">{b.zh}</span><span className="uop-site nw">{AGE_ZH[bAge] ?? ''}</span></span>
                  <span className="uop-opt-sub ds-muted-xs">
                    {optionMeta ? optionMeta(b) : <>生命 <span className="num nw">{b.hp}</span> · 射程 <span className="num nw">{b.rng}</span> · 容量 <span className="num nw">{b.gar}</span></>}
                  </span>
                </span>
                {sel && <Icon name="check" className="ic uop-check" />}
              </div>
            );
          })}
        </div>
        {!filtered.length && <PickerEmptyState className="cp-empty up-empty uop-empty" message={options.length === 0 ? '当前文明与时代没有可用防御建筑' : `没有找到匹配“${q.trim()}”的防御建筑`} resetLabel={options.length > 0 && q ? '清空搜索并查看全部' : undefined} onReset={() => resetSearch(true)} />}
        <PickerFoot className="up-foot uop-foot" shown={filtered.length} total={options.length} />
      </PickerPortalDialog>
    </span>
  );
}
