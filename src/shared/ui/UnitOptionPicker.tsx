/** 共享精确单位选择器（issue 1933）：按具体单位 ID 或「单位 + 训练建筑」组合键精确选型。 */
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { UNIT_ALIASES } from '../../data/aliases';
import type { UnitTier } from '../../domain/family';
import { norm, pyMatch } from '../../domain/searchText';
import { img } from './art';
import { visibleFocusables, PICKER_FOCUSABLE_SELECTOR } from './focusTrap';
import { Icon, type IconName } from './Icon';
import { PickerEmptyState, PickerFoot, PickerPortalDialog, PickerSearchHead, handlePickerKeyDown, usePickerDismiss, useResetOnDisable, useScrollActiveOption } from './PickerShell';
import { useFixedPopover } from './useFixedPopover';
import './UnitOptionPicker.css';

export interface UnitOptionItem {
  value: string;
  unitId?: number;
  zh: string;
  en?: string;
  pic?: number | string | null;
  fallbackIcon?: IconName;
  tier?: UnitTier;
  siteBadge?: string;
  triggerMeta?: string;
  optionMeta?: string;
  py?: string;
  pyi?: string;
  keywords?: readonly string[];
}

export interface UnitOptionFallback {
  zh: string;
  en?: string;
  pic?: number | string | null;
  fallbackIcon?: IconName;
  tier?: UnitTier;
  siteBadge?: string;
  triggerMeta?: string;
  unknown?: boolean;
  statusText?: string;
}

export interface UnitOptionPickerProps {
  id: string;
  value: string;
  options: readonly UnitOptionItem[];
  onChange: (value: string) => void;
  label: string;
  fallback?: UnitOptionFallback;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  triggerDensity?: 'default' | 'compact';
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

export interface UnitAvatarProps {
  pic?: number | string | null;
  fallbackIcon?: IconName;
  zh: string;
  size?: 'sm' | 'md';
  invalid?: boolean;
  unknown?: boolean;
  className?: string;
}

export function UnitAvatar({ pic, fallbackIcon, zh, size = 'sm', invalid = false, unknown = false, className }: UnitAvatarProps) {
  const picKey = !unknown && pic !== undefined && pic !== null && pic !== '' && pic !== 0 && pic !== '0' ? String(pic) : '';
  const [brokenKey, setBrokenKey] = useState<string | null>(null);
  const cls = `${size === 'md' ? ' uop-av-md' : ''}${className ? ` ${className}` : ''}`;
  if (picKey && brokenKey !== picKey) {
    return <img className={`uico uop-av${cls}${invalid ? ' is-invalid' : ''}`} src={img(`units/${picKey}.webp`)} alt="" loading="lazy" decoding="async" onError={() => setBrokenKey(picKey)} />;
  }
  const initial = unknown ? '' : (Array.from(zh.trim())[0] ?? '');
  return (
    <span className={`uop-noico${cls}${invalid || unknown ? ' is-invalid' : ''}`} aria-hidden="true">
      {fallbackIcon ? <Icon name={fallbackIcon} /> : unknown || !initial ? <Icon name="circle-help" /> : initial}
    </span>
  );
}

export function UnitTierBadge({ tier }: { tier?: UnitTier }) {
  if (!tier) return null;
  const elite = tier === 'elite';
  return (
    <span className={`uop-tier ${elite ? 'is-elite' : 'is-normal'} nw`} title={elite ? '实际档位：精锐' : '实际档位：普通'}>
      {elite ? '精锐' : '普通'}
    </span>
  );
}

function optionMatches(opt: UnitOptionItem, rawQuery: string): boolean {
  const q = norm(rawQuery);
  if (!q) return true;
  if (
    norm(opt.zh).includes(q) ||
    (opt.en && norm(opt.en).includes(q)) ||
    (opt.siteBadge && norm(opt.siteBadge).includes(q)) ||
    (opt.triggerMeta && norm(opt.triggerMeta).includes(q)) ||
    (opt.optionMeta && norm(opt.optionMeta).includes(q)) ||
    opt.keywords?.some((kw) => norm(kw).includes(q)) ||
    (opt.unitId !== undefined && UNIT_ALIASES[opt.unitId]?.some((alias) => norm(alias).includes(q)))
  ) {
    return true;
  }
  return pyMatch({ py: opt.py, pyi: opt.pyi }, q);
}

function buildTriggerAriaLabel(label: string, parts: readonly (string | undefined)[]): string {
  const deduped: string[] = [];
  for (const raw of parts) {
    const text = raw?.trim();
    if (text && deduped.at(-1) !== text) deduped.push(text);
  }
  return `${label}：${deduped.join('，')}`;
}

export function UnitOptionPicker({
  id, value, options, onChange, label, fallback, searchable = true,
  searchPlaceholder = '搜索单位（中文、英文或拼音）', emptyText = '当前没有可用单位',
  triggerDensity = 'default', disabled = false, invalid = false, describedBy, className,
}: UnitOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);
  useResetOnDisable(disabled, open, () => { setOpen(false); setQ(''); });

  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lid = useId();
  const isOpen = open && !disabled;

  const selectedOption = useMemo(() => options.find((opt) => opt.value === value), [options, value]);
  const filtered = useMemo(() => (searchable && norm(q) ? options.filter((opt) => optionMatches(opt, q)) : options), [options, q, searchable]);
  const activeIdx = filtered.length === 0 ? -1 : Math.min(act, filtered.length - 1);

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    setQ('');
    if (restoreFocus) btn.current?.focus();
  }, []);
  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btn, panel, closeOffscreen);
  const focusInitial = useCallback(() => {
    if (searchable && input.current) input.current.focus();
    else if (listRef.current && !listRef.current.hidden) listRef.current.focus();
    else visibleFocusables(panel.current, PICKER_FOCUSABLE_SELECTOR)[0]?.focus();
  }, [searchable]);

  usePickerDismiss(isOpen, panel, btn, close, { onFocusOpen: focusInitial });
  useScrollActiveOption(isOpen, listRef, activeIdx, filtered.length);

  const openMenu = () => {
    if (disabled) return;
    setQ('');
    const found = options.findIndex((opt) => opt.value === value);
    setAct(found < 0 ? 0 : found);
    setOpen(true);
  };
  const pick = (nextValue: string) => { onChange(nextValue); close(true); };
  const commitActive = () => {
    if (searchable) {
      const liveQ = input.current?.value ?? q;
      if (norm(liveQ) === norm(q)) {
        const cur = activeIdx >= 0 ? filtered[activeIdx] : undefined;
        if (cur && optionMatches(cur, liveQ)) return pick(cur.value);
      }
      const first = options.find((opt) => optionMatches(opt, liveQ));
      if (first) pick(first.value);
      return;
    }
    const cur = activeIdx >= 0 ? filtered[activeIdx] : undefined;
    if (cur) pick(cur.value);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(e, {
      panel: panel.current,
      focusSelector: PICKER_FOCUSABLE_SELECTOR,
      onEscape: () => close(true),
      canNavigate: (ev) => !(ev.target as HTMLElement | null)?.closest('button') && (!searchable || ev.target === input.current),
      onArrow: (step) => { if (filtered.length) setAct(Math.max(0, Math.min(filtered.length - 1, (step > 0 ? Math.max(0, activeIdx) : activeIdx) + step))); },
      onEdge: (start) => { if (filtered.length) setAct(start ? 0 : filtered.length - 1); },
      onEnter: commitActive,
      allowSpace: !searchable,
    });

  const isUnavailable = !selectedOption;
  const isInvalid = invalid || isUnavailable;
  const curZh = selectedOption?.zh ?? fallback?.zh ?? (value ? `单位 ${value}` : '未选择');
  const curPic = selectedOption ? selectedOption.pic : fallback?.pic;
  const curFallbackIcon = selectedOption ? selectedOption.fallbackIcon : fallback?.fallbackIcon;
  const curTier = selectedOption ? selectedOption.tier : fallback?.tier;
  const curSiteBadge = selectedOption ? selectedOption.siteBadge : fallback?.siteBadge;
  const curTriggerMeta = selectedOption ? selectedOption.triggerMeta : fallback?.triggerMeta;
  const isUnknown = isUnavailable && (fallback?.unknown ?? !fallback);
  const statusText = fallback?.statusText ?? '当前不可用';
  const showTriggerMeta = Boolean(triggerDensity !== 'compact' && curTriggerMeta && curTriggerMeta.trim() !== curZh.trim());
  const triggerAriaLabel = buildTriggerAriaLabel(label, [
    curZh, curTier === 'elite' ? '精锐' : curTier === 'normal' ? '普通' : undefined,
    curSiteBadge, showTriggerMeta ? curTriggerMeta : undefined, isUnavailable ? statusText : undefined,
  ]);

  return (
    <span className={`civpick uop-pick${className ? ` ${className}` : ''}`}>
      <button
        ref={btn}
        id={id}
        type="button"
        className={`cp-trigger uop-trigger${triggerDensity === 'compact' ? ' is-compact' : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={triggerAriaLabel}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        data-value={value}
        onClick={() => (isOpen ? close(true) : openMenu())}
        onKeyDown={(e) => { if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openMenu(); } }}
      >
        <UnitAvatar pic={curPic} fallbackIcon={curFallbackIcon} zh={curZh} invalid={isInvalid} unknown={isUnknown} />
        <span className="uop-trigger-body">
          <span className="uop-trigger-line ds-row-wrap">
            <span className="uop-trigger-zh">{curZh}</span>
            <UnitTierBadge tier={curTier} />
            {curSiteBadge && <span className="uop-site nw">{curSiteBadge}</span>}
            {isUnavailable && <span className="uop-status-bad nw">{statusText}</span>}
          </span>
          {showTriggerMeta && <span className="uop-trigger-meta ds-muted-xs">{curTriggerMeta}</span>}
        </span>
        <Icon name="chevron-down" className="ic uop-chevron" />
      </button>
      <PickerPortalDialog
        isOpen={isOpen}
        label={label}
        panelRef={panel}
        panelClassName={`cp-panel uop-panel${searchable ? '' : ' is-short'}`}
        maskClassName="cp-mask up-mask uop-mask"
        placement={popover.placement}
        style={popover.style}
        sheetPrefix="up"
        onClose={() => close(true)}
        onKeyDown={onKey}
      >
        {searchable ? (
          <PickerSearchHead
            className="cp-head up-head uop-head"
            inputRef={input}
            value={q}
            onChange={(v) => { setQ(v); setAct(0); if (listRef.current) listRef.current.scrollTop = 0; }}
            onClear={() => { setQ(''); setAct(0); if (listRef.current) listRef.current.scrollTop = 0; input.current?.focus(); }}
            onClose={() => close(true)}
            placeholder={searchPlaceholder}
            listId={lid}
            activeDescendant={activeIdx >= 0 ? `${lid}-${activeIdx}` : undefined}
          />
        ) : (
          <div className="uop-compact-head">
            <span className="uop-compact-title">{`选择 ${label}`}</span>
            <button type="button" className="cp-x up-desktop-close" aria-label="关闭" onClick={() => close(true)}><Icon name="x" /></button>
          </div>
        )}
        <div
          ref={listRef}
          className="cp-list uop-list"
          id={lid}
          role="listbox"
          tabIndex={searchable ? undefined : 0}
          aria-label={label}
          aria-activedescendant={!searchable && activeIdx >= 0 ? `${lid}-${activeIdx}` : undefined}
          hidden={!filtered.length}
        >
          {filtered.map((opt, idx) => {
            const sel = opt.value === value;
            return (
              <div
                key={opt.value}
                id={`${lid}-${idx}`}
                data-idx={idx}
                data-option-value={opt.value}
                data-unit={opt.unitId !== undefined ? String(opt.unitId) : undefined}
                role="option"
                aria-selected={sel}
                className={'cp-opt uop-opt' + (idx === activeIdx ? ' act' : '') + (sel ? ' sel' : '')}
                onMouseMove={() => act !== idx && setAct(idx)}
                onClick={() => pick(opt.value)}
              >
                <UnitAvatar pic={opt.pic} fallbackIcon={opt.fallbackIcon} zh={opt.zh} size="md" />
                <span className="uop-opt-body">
                  <span className="uop-opt-main ds-row-wrap">
                    <span className="uop-opt-zh">{opt.zh}</span>
                    <UnitTierBadge tier={opt.tier} />
                    {opt.siteBadge && <span className="uop-site nw">{opt.siteBadge}</span>}
                  </span>
                  {opt.optionMeta && <span className="uop-opt-sub ds-muted-xs">{opt.optionMeta}</span>}
                </span>
                {sel && <Icon name="check" className="ic uop-check" />}
              </div>
            );
          })}
        </div>
        {!filtered.length && (
          <PickerEmptyState
            className="cp-empty up-empty uop-empty"
            message={options.length === 0 ? emptyText : `没有找到匹配“${q.trim()}”的单位`}
            resetLabel={options.length > 0 && q ? '清空搜索并查看全部' : undefined}
            onReset={() => { setQ(''); setAct(0); input.current?.focus(); }}
          />
        )}
        <PickerFoot className="up-foot uop-foot" shown={filtered.length} total={options.length} />
      </PickerPortalDialog>
    </span>
  );
}
