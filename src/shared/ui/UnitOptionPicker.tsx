/**
 * 共享精确单位选择器（issue 1933）：
 * 用于按具体单位 ID 或「单位 + 训练建筑」组合键精确选型的场景，严格保留各工具原有候选顺序。
 * 复用 useFixedPopover 桌面视口翻转与移动端底部抽屉骨架，不改动既有家族合并 UnitPicker。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { UNIT_ALIASES } from '../../data/aliases';
import type { UnitTier } from '../../domain/family';
import { norm, pyMatch } from '../../domain/search';
import { img } from './art';
import { Icon } from './Icon';
import { useFixedPopover } from './useFixedPopover';
import './UnitOptionPicker.css';

export interface UnitOptionItem {
  /** 唯一选择值（单位 ID 字符串或 "unitId:buildingId" 组合键） */
  value: string;
  /** 对应目录单位 ID（用于别名检索与调试标记） */
  unitId?: number;
  /** 单位正式中文名 */
  zh: string;
  /** 英文名（展示于展开行副信息并参与检索） */
  en?: string;
  /** 目录单位头像编号；缺省或 0 时降级为中性首字占位 */
  pic?: number | string | null;
  /** 实际档位：仅存在普通/精锐配对的单位传 'normal' | 'elite' */
  tier?: UnitTier;
  /** 训练建筑短标（收起态与展开态常显，如开局产兵目标/封建过渡） */
  siteBadge?: string;
  /** 收起态次要说明（如驻军类别或生产建筑）；与 zh 相同时自动省略 */
  triggerMeta?: string;
  /** 展开态副信息（如「英文名 · 类别」或「英文名 · 生产建筑」） */
  optionMeta?: string;
  /** 拼音全拼与首字母 */
  py?: string;
  pyi?: string;
  /** 额外参与检索的关键词（类别名、建筑名等） */
  keywords?: readonly string[];
}

export interface UnitOptionFallback {
  zh: string;
  en?: string;
  pic?: number | string | null;
  tier?: UnitTier;
  siteBadge?: string;
  triggerMeta?: string;
  /** true 时展示中性问号图标占位（未知编号） */
  unknown?: boolean;
  /** 默认「当前不可用」 */
  statusText?: string;
}

export interface UnitOptionPickerProps {
  id: string;
  value: string;
  options: readonly UnitOptionItem[];
  onChange: (value: string) => void;
  /** 字段标签，用于无障碍名称与弹层/抽屉标题「选择 {label}」 */
  label: string;
  /** 当前值不在可用候选列表时的兜底展示 */
  fallback?: UnitOptionFallback;
  /** 默认 true；短固定列表传 false */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** 可用候选为 0 项时的空态提示 */
  emptyText?: string;
  /** 触发器密度：compact 保持单行 44px（如跨文明训练对照） */
  triggerDensity?: 'default' | 'compact';
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

export interface UnitAvatarProps {
  pic?: number | string | null;
  zh: string;
  size?: 'sm' | 'md';
  invalid?: boolean;
  unknown?: boolean;
  className?: string;
}

/** 单位头像组件：支持缺图 / pic=0 / onError 自动降级为首字占位或未知问号占位。 */
export function UnitAvatar({ pic, zh, size = 'sm', invalid = false, unknown = false, className }: UnitAvatarProps) {
  const picKey = !unknown && pic !== undefined && pic !== null && pic !== '' && pic !== 0 && pic !== '0' ? String(pic) : '';
  const [brokenKey, setBrokenKey] = useState<string | null>(null);
  const showImg = Boolean(picKey) && brokenKey !== picKey;
  const sizeClass = size === 'md' ? ' uop-av-md' : '';
  const extraClass = className ? ` ${className}` : '';

  if (showImg) {
    return (
      <img
        className={`uico uop-av${sizeClass}${invalid ? ' is-invalid' : ''}${extraClass}`}
        src={img(`units/${picKey}.webp`)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setBrokenKey(picKey)}
      />
    );
  }

  const initial = unknown ? '' : (Array.from(zh.trim())[0] ?? '');
  return (
    <span className={`uop-noico${sizeClass}${invalid || unknown ? ' is-invalid' : ''}${extraClass}`} aria-hidden="true">
      {unknown || !initial ? <Icon name="circle-help" /> : initial}
    </span>
  );
}

/** 实际档位标签：仅对存在普通/精锐配对的具体单位显示「普通」或「精锐」。 */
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
  if (norm(opt.zh).includes(q)) return true;
  if (opt.en && norm(opt.en).includes(q)) return true;
  if (opt.siteBadge && norm(opt.siteBadge).includes(q)) return true;
  if (opt.triggerMeta && norm(opt.triggerMeta).includes(q)) return true;
  if (opt.optionMeta && norm(opt.optionMeta).includes(q)) return true;
  if (opt.keywords?.some((kw) => norm(kw).includes(q))) return true;
  if (opt.unitId !== undefined && UNIT_ALIASES[opt.unitId]?.some((alias) => norm(alias).includes(q))) return true;
  return pyMatch({ py: opt.py, pyi: opt.pyi }, q);
}

function visibleFocusables(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled]), [role="listbox"][tabindex="0"]')].filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  );
}

function buildTriggerAriaLabel(label: string, parts: readonly (string | undefined)[]): string {
  const deduped: string[] = [];
  for (const raw of parts) {
    const text = raw?.trim();
    if (!text) continue;
    if (deduped.at(-1) === text) continue;
    deduped.push(text);
  }
  return `${label}：${deduped.join('，')}`;
}

export function UnitOptionPicker({
  id,
  value,
  options,
  onChange,
  label,
  fallback,
  searchable = true,
  searchPlaceholder = '搜索单位（中文、英文或拼音）',
  emptyText = '当前没有可用单位',
  triggerDensity = 'default',
  disabled = false,
  invalid = false,
  describedBy,
  className,
}: UnitOptionPickerProps) {
  const [open, setOpen] = useState(false);
  const [prevDisabled, setPrevDisabled] = useState(disabled);
  const [q, setQ] = useState('');
  const [act, setAct] = useState(0);

  if (prevDisabled !== disabled) {
    setPrevDisabled(disabled);
    if (disabled && open) {
      setOpen(false);
      setQ('');
    }
  }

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

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      if (searchable && input.current) {
        input.current.focus();
      } else if (listRef.current && !listRef.current.hidden) {
        listRef.current.focus();
      } else {
        visibleFocusables(panel.current)[0]?.focus();
      }
    }, 0);
    const onDoc = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(false);
    };
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !panel.current?.contains(document.activeElement)) {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, close, searchable]);

  useEffect(() => {
    if (!isOpen || activeIdx < 0) return;
    const listEl = listRef.current;
    const item = listEl?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`);
    if (!listEl || !item) return;
    const listRect = listEl.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) {
      listEl.scrollTop -= listRect.top - itemRect.top;
    } else if (itemRect.bottom > listRect.bottom) {
      listEl.scrollTop += itemRect.bottom - listRect.bottom;
    }
  }, [activeIdx, isOpen, filtered.length]);

  const openMenu = () => {
    if (disabled) return;
    setQ('');
    const found = options.findIndex((opt) => opt.value === value);
    setAct(found < 0 ? 0 : found);
    setOpen(true);
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (isOpen) {
      close(true);
      return;
    }
    openMenu();
  };

  const pick = (nextValue: string) => {
    onChange(nextValue);
    close(true);
  };

  const commitActive = () => {
    if (searchable) {
      const liveQ = input.current?.value ?? q;
      if (norm(liveQ) === norm(q)) {
        const cur = activeIdx >= 0 ? filtered[activeIdx] : undefined;
        if (cur && optionMatches(cur, liveQ)) {
          pick(cur.value);
          return;
        }
      }
      const first = options.find((opt) => optionMatches(opt, liveQ));
      if (first) pick(first.value);
      return;
    }
    const cur = activeIdx >= 0 ? filtered[activeIdx] : undefined;
    if (cur) pick(cur.value);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.key === 'Tab') {
      const items = visibleFocusables(panel.current);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i === items.length - 1 ? 0 : i + 1;
      e.preventDefault();
      items[next]!.focus();
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;
    if (searchable && e.target !== input.current) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!filtered.length) return;
      setAct(Math.min(filtered.length - 1, Math.max(0, activeIdx) + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!filtered.length) return;
      setAct(Math.max(0, activeIdx - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (filtered.length) setAct(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (filtered.length) setAct(filtered.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitActive();
    } else if (!searchable && e.key === ' ') {
      e.preventDefault();
      commitActive();
    }
  };

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      openMenu();
    }
  };

  const isUnavailable = !selectedOption;
  const isInvalid = invalid || isUnavailable;
  const curZh = selectedOption?.zh ?? fallback?.zh ?? (value ? `单位 ${value}` : '未选择');
  const curPic = selectedOption ? selectedOption.pic : fallback?.pic;
  const curTier = selectedOption ? selectedOption.tier : fallback?.tier;
  const curSiteBadge = selectedOption ? selectedOption.siteBadge : fallback?.siteBadge;
  const curTriggerMeta = selectedOption ? selectedOption.triggerMeta : fallback?.triggerMeta;
  const isUnknown = isUnavailable && (fallback?.unknown ?? !fallback);
  const statusText = fallback?.statusText ?? '当前不可用';
  const showTriggerMeta = Boolean(triggerDensity !== 'compact' && curTriggerMeta && curTriggerMeta.trim() !== curZh.trim());

  const tierText = curTier === 'elite' ? '精锐' : curTier === 'normal' ? '普通' : undefined;
  const triggerAriaLabel = buildTriggerAriaLabel(label, [
    curZh,
    tierText,
    curSiteBadge,
    showTriggerMeta ? curTriggerMeta : undefined,
    isUnavailable ? statusText : undefined,
  ]);

  const dialog =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <>
            <div
              className="cp-mask up-mask uop-mask"
              onMouseDown={(event) => {
                event.preventDefault();
                close(true);
              }}
            />
            <div
              ref={panel}
              className={`cp-panel uop-panel${searchable ? '' : ' is-short'}`}
              data-placement={popover.placement}
              style={popover.style}
              role="dialog"
              aria-modal="true"
              aria-label={label}
              onKeyDown={onKey}
            >
              <div className="up-sheet-bar">
                <span className="up-grip" aria-hidden="true" />
                <div className="up-sheet-head">
                  <span className="up-sheet-title">{`选择 ${label}`}</span>
                  <button type="button" className="up-sheet-close" aria-label="关闭" onClick={() => close(true)}>
                    <Icon name="x" />
                  </button>
                </div>
              </div>
              {searchable ? (
                <div className="cp-head up-head uop-head">
                  <Icon name="search" />
                  <input
                    ref={input}
                    className="cp-q"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setAct(0);
                      if (listRef.current) listRef.current.scrollTop = 0;
                    }}
                    placeholder={searchPlaceholder}
                    role="combobox"
                    aria-expanded="true"
                    aria-controls={lid}
                    aria-activedescendant={activeIdx >= 0 ? `${lid}-${activeIdx}` : undefined}
                  />
                  {q && (
                    <button
                      type="button"
                      className="up-clear"
                      aria-label="清空搜索"
                      onClick={() => {
                        setQ('');
                        setAct(0);
                        if (listRef.current) listRef.current.scrollTop = 0;
                        input.current?.focus();
                      }}
                    >
                      <Icon name="x" />
                    </button>
                  )}
                  <button type="button" className="cp-x up-desktop-close" aria-label="关闭" onClick={() => close(true)}>
                    <Icon name="x" />
                  </button>
                </div>
              ) : (
                <div className="uop-compact-head">
                  <span className="uop-compact-title">{`选择 ${label}`}</span>
                  <button type="button" className="cp-x up-desktop-close" aria-label="关闭" onClick={() => close(true)}>
                    <Icon name="x" />
                  </button>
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
                  const actRow = idx === activeIdx;
                  return (
                    <div
                      key={opt.value}
                      id={`${lid}-${idx}`}
                      data-idx={idx}
                      data-option-value={opt.value}
                      data-unit={opt.unitId !== undefined ? String(opt.unitId) : undefined}
                      role="option"
                      aria-selected={sel}
                      className={'cp-opt uop-opt' + (actRow ? ' act' : '') + (sel ? ' sel' : '')}
                      onMouseMove={() => {
                        if (act !== idx) setAct(idx);
                      }}
                      onClick={() => pick(opt.value)}
                    >
                      <UnitAvatar pic={opt.pic} zh={opt.zh} size="md" />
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
                <div className="cp-empty up-empty uop-empty" role="status">
                  <Icon name="search" className="ic up-empty-ic" />
                  <p>{options.length === 0 ? emptyText : `没有找到匹配“${q.trim()}”的单位`}</p>
                  {options.length > 0 && q && (
                    <button
                      type="button"
                      className="up-empty-reset"
                      onClick={() => {
                        setQ('');
                        setAct(0);
                        input.current?.focus();
                      }}
                    >
                      <Icon name="rotate-ccw" />
                      清空搜索并查看全部
                    </button>
                  )}
                </div>
              )}
              <div className="up-foot uop-foot">
                <span className="up-foot-count">
                  已显示 <span className="num nw">{`${filtered.length} / ${options.length}`}</span> 项
                </span>
                <span className="up-foot-keys">方向键移动 · Enter 选择 · Esc 关闭</span>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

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
        onClick={toggleOpen}
        onKeyDown={onTriggerKeyDown}
      >
        <UnitAvatar pic={curPic} zh={curZh} invalid={isInvalid} unknown={isUnknown} />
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
      {dialog}
    </span>
  );
}
