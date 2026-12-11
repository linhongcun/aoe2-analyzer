/**
 * issue 2075：带清晰游戏建筑图标的防御建筑定制选择器（复用 PickerShell 与 useFixedPopover）。
 * 严守无障碍约束：aria-label 含 curMeta，PickerSearchHead 传 className="cp-head up-head" 与 listId={lid}。
 */
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { buildingAge } from '../../../domain/availabilityAge';
import { AGE_ZH } from '../../../domain/ratings';
import { norm, pyMatch } from '../../../domain/search';
import type { Building, Trees } from '../../../domain/types';
import { img } from '../../../shared/ui/art';
import { PICKER_FOCUSABLE_SELECTOR, visibleFocusables } from '../../../shared/ui/focusTrap';
import { Icon } from '../../../shared/ui/Icon';
import {
  handlePickerKeyDown,
  PickerEmptyState,
  PickerFoot,
  PickerPortalDialog,
  PickerSearchHead,
  usePickerDismiss,
  useResetOnDisable,
  useScrollActiveOption,
} from '../../../shared/ui/PickerShell';
import { useFixedPopover } from '../../../shared/ui/useFixedPopover';

export interface BuildingOptionPickerProps {
  readonly id: string;
  readonly value: string;
  readonly options: readonly Building[];
  readonly fallbackBuilding?: Building;
  readonly civ: string;
  readonly trees: Trees;
  readonly label: string;
  readonly invalid?: boolean;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  readonly onChange: (bid: string) => void;
}

export function BuildingThumb({ pic, size = 'sm', invalid = false }: { pic?: number | string | null; size?: 'sm' | 'md'; invalid?: boolean }) {
  const key = pic !== undefined && pic !== null && String(pic) !== '' ? String(pic) : '';
  const [broken, setBroken] = useState<string | null>(null);
  const cls = size === 'md' ? ' uop-av-md' : '';
  if (key && broken !== key) {
    return (
      <img
        className={`uico uop-av${cls}${invalid ? ' is-invalid' : ''}`}
        src={img(`buildings/${key}.webp`)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setBroken(key)}
      />
    );
  }
  return (
    <span className={`uop-noico${cls}${invalid ? ' is-invalid' : ''}`} aria-hidden="true">
      <Icon name="castle" />
    </span>
  );
}

function buildingMatches(b: Building, rawQuery: string): boolean {
  const q = norm(rawQuery);
  if (!q) return true;
  if (norm(b.zh).includes(q) || norm(b.en).includes(q)) return true;
  return pyMatch({ py: b.py, pyi: b.pyi }, q);
}

function formatBuildingMeta(b: Building): string {
  return `生命 ${b.hp} · 射程 ${b.rng} · 容量 ${b.gar}`;
}

export function BuildingOptionPicker({
  id,
  value,
  options,
  fallbackBuilding,
  civ,
  trees,
  label,
  invalid = false,
  disabled = false,
  describedBy,
  onChange,
}: BuildingOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  useResetOnDisable(disabled, open, () => {
    setOpen(false);
    setQ('');
  });

  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lid = useId();
  const isOpen = open && !disabled;

  const selected = useMemo(() => options.find((b) => String(b.id) === value), [options, value]);
  const filtered = useMemo(() => (norm(q) ? options.filter((b) => buildingMatches(b, q)) : options), [options, q]);
  const activeIdx = filtered.length === 0 ? -1 : Math.min(act, filtered.length - 1);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQ('');
    if (restoreFocus) btn.current?.focus();
  }, []);
  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btn, panel, closeOffscreen);
  const focusInitial = useCallback(() => {
    if (input.current) input.current.focus();
    else visibleFocusables(panel.current, PICKER_FOCUSABLE_SELECTOR)[0]?.focus();
  }, []);

  usePickerDismiss(isOpen, panel, btn, close, { onFocusOpen: focusInitial });
  useScrollActiveOption(isOpen, listRef, activeIdx, filtered.length);

  const openMenu = () => {
    if (disabled) return;
    setQ('');
    const idx = options.findIndex((b) => String(b.id) === value);
    setAct(idx < 0 ? 0 : idx);
    setOpen(true);
  };

  const pick = (nextBid: string) => {
    onChange(nextBid);
    close(true);
  };

  const commitActive = () => {
    const liveQ = input.current?.value ?? q;
    if (norm(liveQ) === norm(q)) {
      const cur = activeIdx >= 0 ? filtered[activeIdx] : undefined;
      if (cur && buildingMatches(cur, liveQ)) return pick(String(cur.id));
    }
    const first = options.find((b) => buildingMatches(b, liveQ));
    if (first) pick(String(first.id));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: PICKER_FOCUSABLE_SELECTOR,
      onEscape: () => close(true),
      canNavigate: (ev) => !(ev.target as HTMLElement | null)?.closest('button') && ev.target === input.current,
      onArrow: (step) => {
        if (filtered.length) setAct(Math.max(0, Math.min(filtered.length - 1, (step > 0 ? Math.max(0, activeIdx) : activeIdx) + step)));
      },
      onEdge: (start) => {
        if (filtered.length) setAct(start ? 0 : filtered.length - 1);
      },
      onEnter: commitActive,
    });

  const displayBuilding = selected ?? fallbackBuilding;
  const isUnavailable = !selected;
  const isInvalid = invalid || isUnavailable;
  const curZh = displayBuilding?.zh ?? (value ? `建筑 ${value}` : '选择防御建筑');
  const curMeta = displayBuilding ? formatBuildingMeta(displayBuilding) : '';
  const triggerAriaLabel = `${label}：${curZh}${curMeta ? `，${curMeta}` : ''}${isUnavailable ? '，不可建造' : ''}`;

  return (
    <span className="civpick uop-pick mix-bldg-picker">
      <button
        ref={btn}
        id={id}
        type="button"
        className="cp-trigger uop-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={triggerAriaLabel}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        data-value={value}
        onClick={() => (isOpen ? close(true) : openMenu())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <BuildingThumb pic={displayBuilding?.pic} invalid={isInvalid} />
        <span className="uop-trigger-body">
          <span className="uop-trigger-line ds-row-wrap">
            <span className="uop-trigger-zh">{curZh}</span>
            {isUnavailable && <span className="uop-status-bad nw">不可建造</span>}
          </span>
          {curMeta && <span className="uop-trigger-meta ds-muted-xs num">{curMeta}</span>}
        </span>
        <Icon name="chevron-down" className="ic uop-chevron" />
      </button>
      <PickerPortalDialog
        isOpen={isOpen}
        label={label}
        panelRef={panel}
        panelClassName="cp-panel uop-panel"
        maskClassName="cp-mask up-mask uop-mask"
        placement={popover.placement}
        style={popover.style}
        sheetPrefix="up"
        onClose={() => close(true)}
        onKeyDown={onKey}
      >
        <PickerSearchHead
          className="cp-head up-head uop-head"
          inputRef={input}
          value={q}
          onChange={(v) => {
            setQ(v);
            setAct(0);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          onClear={() => {
            setQ('');
            setAct(0);
            if (listRef.current) listRef.current.scrollTop = 0;
            input.current?.focus();
          }}
          onClose={() => close(true)}
          placeholder="搜索防御建筑（中文或英文）"
          listId={lid}
          activeDescendant={activeIdx >= 0 ? `${lid}-${activeIdx}` : undefined}
        />
        <div ref={listRef} className="cp-list uop-list" id={lid} role="listbox" aria-label={label} hidden={!filtered.length}>
          {filtered.map((b, idx) => {
            const sel = String(b.id) === value;
            const bAge = civ && trees.t[civ] ? buildingAge(b, civ, trees) : b.age;
            return (
              <div
                key={b.id}
                id={`${lid}-${idx}`}
                data-idx={idx}
                data-option-value={String(b.id)}
                data-building={String(b.id)}
                role="option"
                aria-selected={sel}
                className={'cp-opt uop-opt' + (idx === activeIdx ? ' act' : '') + (sel ? ' sel' : '')}
                onMouseMove={() => act !== idx && setAct(idx)}
                onClick={() => pick(String(b.id))}
              >
                <BuildingThumb pic={b.pic} size="md" />
                <span className="uop-opt-body">
                  <span className="uop-opt-main ds-row-wrap">
                    <span className="uop-opt-zh">{b.zh}</span>
                    <span className="uop-site nw">{AGE_ZH[bAge] ?? ''}</span>
                  </span>
                  <span className="uop-opt-sub ds-muted-xs">
                    生命 <span className="num nw">{b.hp}</span> · 射程 <span className="num nw">{b.rng}</span> · 容量 <span className="num nw">{b.gar}</span>
                  </span>
                </span>
                {sel && <Icon name="check" className="ic uop-check" />}
              </div>
            );
          })}
        </div>
        {!filtered.length && (
          <PickerEmptyState
            className="cp-empty up-empty uop-empty"
            message={options.length === 0 ? '当前文明与时代没有可用防御建筑' : `没有找到匹配“${q.trim()}”的防御建筑`}
            resetLabel={options.length > 0 && q ? '清空搜索并查看全部' : undefined}
            onReset={() => {
              setQ('');
              setAct(0);
              input.current?.focus();
            }}
          />
        )}
        <PickerFoot className="up-foot uop-foot" shown={filtered.length} total={options.length} />
      </PickerPortalDialog>
    </span>
  );
}
