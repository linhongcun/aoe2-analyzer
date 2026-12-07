/**
 * 全站共享游戏时代单选原语（issue 1942）：
 * 支持 popover（配置/筛选下拉弹层与移动端底部抽屉）与 inline（平铺一键单选）双形态，
 * 统一时代图标、选中与焦点区分、键盘导航及无障碍契约。
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AGE_SHORT_ZH, AGE_ZH } from '../../domain/ratings';
import { img } from './art';
import { Icon } from './Icon';
import { radioKeyboard } from './radioKeyboard';
import { useFixedPopover, type FixedPopoverOptions } from './useFixedPopover';
import './AgePicker.css';

export type AgeNum = 1 | 2 | 3 | 4;
export type AgePickerVariant = 'popover' | 'inline';
export type AgePickerInlineStyle = 'chips' | 'segmented' | 'grid';
export type AgePickerWidthMode = 'full' | 'auto';

export interface AgePickerOption {
  /** 选中值字符串（如 '1'..'4'、''、'all'、'0'、'imperial'、'castle'） */
  value: string;
  /** 具体游戏时代编号；空选项/全量聚合项不传（严禁借用具体时代图标） */
  age?: AgeNum;
  /** 按钮或列表行展示内容；支持纯字符串或带 .num.nw / 响应式后缀的 ReactNode */
  label: ReactNode;
  /** 覆盖读屏名与触发器拼接文本（当 label 为 ReactNode 或短名需读全称时必传） */
  ariaLabel?: string;
  /** 单选项禁用（如单位 PK 不可用时代）；置灰、aria-disabled="true"、键盘跳过、点击无效 */
  disabled?: boolean;
  /** 单选项禁用行尾副标，默认 '不可用' */
  disabledNote?: string;
}

export interface AgePickerProps {
  variant: AgePickerVariant;
  /** popover 触发器 id（供兄弟 <label htmlFor={id}> 与测试定位） */
  id?: string;
  /** 字段无障碍名；popover 同时用作弹层/抽屉标题「选择 {label}」与触发器 aria-label 前缀 */
  label: string;
  /** inline 存在可见标题节点时优先关联 aria-labelledby（与 label 互斥输出） */
  labelledBy?: string;
  value: string;
  options: readonly AgePickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** 显式无效态；若当前 value 不在 options 中也会自动进入兜底告警态 */
  invalid?: boolean;
  /** 当前值无效时的触发器展示文案（如 `无效时代：${raw || '空'}` 或 `'无效时代'`） */
  invalidText?: string;
  /** 透传给触发器 aria-describedby（如混编 `${prefix}-age-error`） */
  describedBy?: string;
  /** popover 宽度策略：默认 'full' 占满表单列宽；'auto' 紧凑自适应（min-width: 136px，供 PK/模拟器） */
  widthMode?: AgePickerWidthMode;
  /** inline 布局样式：'chips' | 'segmented' | 'grid'（默认 'segmented'） */
  inlineStyle?: AgePickerInlineStyle;
  /** 紧凑模式（16x16 图标、更紧内边距；供目录/工作台/窄卡/4 列攻城） */
  compact?: boolean;
  /** 透传 data-testid（inline 挂在 radiogroup 根元素；popover 挂在外层 span） */
  testId?: string;
  className?: string;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export const AGE_POPOVER_OPTIONS: FixedPopoverOptions = {
  minWidth: 240,
  maxWidth: 360,
  matchTriggerWidth: true,
  maxHeight: 360,
  flipThreshold: 280,
  minComfortableHeight: 200,
};

function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function buildAgeOptions(
  ages: readonly AgeNum[] = [1, 2, 3, 4],
  opts?: { short?: boolean; isDisabled?: (age: AgeNum) => boolean; disabledNote?: string },
): AgePickerOption[] {
  return ages.map((age) => {
    const label = opts?.short ? AGE_SHORT_ZH[age] : (AGE_ZH[age] ?? `${age}时代`);
    const isDis = opts?.isDisabled ? opts.isDisabled(age) : false;
    return {
      value: String(age),
      age,
      label,
      ...(isDis ? { disabled: true, ...(opts?.disabledNote ? { disabledNote: opts.disabledNote } : {}) } : {}),
    };
  });
}

function optionAccessibleText(opt: AgePickerOption): string {
  if (opt.ariaLabel) return opt.ariaLabel;
  if (typeof opt.label === 'string' || typeof opt.label === 'number') return String(opt.label);
  return opt.age !== undefined ? (AGE_ZH[opt.age] ?? opt.value) : opt.value;
}

function edgeEnabledIndex(options: readonly AgePickerOption[], fromStart: boolean): number {
  if (fromStart) {
    return options.findIndex((opt) => !opt.disabled);
  }
  for (let i = options.length - 1; i >= 0; i -= 1) {
    if (!options[i]?.disabled) return i;
  }
  return -1;
}

function nextEnabledIndex(options: readonly AgePickerOption[], current: number, step: 1 | -1): number {
  const len = options.length;
  if (!len) return -1;
  if (current < 0 || current >= len) return edgeEnabledIndex(options, step > 0);
  for (let i = current + step; i >= 0 && i < len; i += step) {
    if (!options[i]?.disabled) return i;
  }
  return current;
}

function visibleFocusables(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return [...container.querySelectorAll<HTMLElement>('button:not([disabled]), [role="listbox"][tabindex="0"]')].filter(
    (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
  );
}

type GlyphSize = 'trigger' | 'option' | 'inline' | 'compact';

function AgeGlyph({ age, size }: { age: AgeNum; size: GlyphSize }) {
  const [brokenAge, setBrokenAge] = useState<AgeNum | null>(null);
  if (brokenAge === age) return null;
  return (
    <img
      className={`agep-ico is-${size}`}
      src={img(`ages/${age}.webp`)}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      onError={() => setBrokenAge(age)}
    />
  );
}

function AgePickerInline({
  label,
  labelledBy,
  value,
  options,
  onChange,
  disabled = false,
  inlineStyle = 'segmented',
  compact = false,
  testId,
  className,
}: AgePickerProps) {
  const firstEnabledIdx = useMemo(() => edgeEnabledIndex(options, true), [options]);
  const hasChecked = useMemo(() => options.some((opt) => opt.value === value && !opt.disabled), [options, value]);

  return (
    <div
      className={cx('agep-inline', `is-${inlineStyle}`, compact && 'is-compact', className)}
      role="radiogroup"
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      data-testid={testId}
      onKeyDown={radioKeyboard}
    >
      {options.map((opt, idx) => {
        const checked = opt.value === value;
        const optDisabled = Boolean(disabled || opt.disabled);
        const tabIndex = optDisabled ? -1 : checked || (!hasChecked && idx === firstEnabledIdx) ? 0 : -1;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={opt.ariaLabel}
            tabIndex={tabIndex}
            disabled={optDisabled}
            data-value={opt.value}
            data-v={opt.value}
            data-age={opt.age !== undefined ? String(opt.age) : undefined}
            className={cx('agep-radio', checked && 'is-on')}
            onClick={() => {
              if (!optDisabled) onChange(opt.value);
            }}
          >
            {opt.age !== undefined && <AgeGlyph age={opt.age} size={compact ? 'compact' : 'inline'} />}
            <span className="agep-radio-label ds-inline-sm">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function AgePickerPopover({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
  invalid = false,
  invalidText,
  describedBy,
  widthMode = 'full',
  testId,
  className,
}: AgePickerProps) {
  const [open, setOpen] = useState(false);
  const [prevDisabled, setPrevDisabled] = useState(disabled);
  const [act, setAct] = useState(-1);

  if (prevDisabled !== disabled) {
    setPrevDisabled(disabled);
    if (disabled && open) {
      setOpen(false);
    }
  }

  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const isOpen = open && !disabled;

  const selectedIdx = useMemo(() => options.findIndex((opt) => opt.value === value), [options, value]);
  const selectedOpt = selectedIdx >= 0 ? options[selectedIdx] : undefined;
  const firstEnabledIdx = useMemo(() => edgeEnabledIndex(options, true), [options]);
  const activeIdx = act >= 0 && act < options.length && !options[act]?.disabled ? act : firstEnabledIdx;

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) btnRef.current?.focus();
  }, []);

  const closeOffscreen = useCallback(() => close(false), [close]);
  const popover = useFixedPopover(isOpen, btnRef, panelRef, closeOffscreen, AGE_POPOVER_OPTIONS);

  useIsomorphicLayoutEffect(() => {
    if (!isOpen) return;
    listRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !panelRef.current?.contains(target) && !btnRef.current?.contains(target)) {
        close(false);
      }
    };
    const onEsc = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !panelRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        close(true);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isOpen, close]);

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
  }, [activeIdx, isOpen, options.length]);

  const openMenu = () => {
    if (disabled) return;
    const initial = selectedOpt && !selectedOpt.disabled ? selectedIdx : firstEnabledIdx;
    setAct(initial);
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

  const pick = (opt: AgePickerOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    close(true);
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      openMenu();
    }
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      const items = visibleFocusables(panelRef.current);
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? (idx <= 0 ? items.length - 1 : idx - 1) : idx === items.length - 1 ? 0 : idx + 1;
      event.preventDefault();
      items[next]?.focus();
      return;
    }
    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest?.('button')) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setAct(nextEnabledIndex(options, activeIdx, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setAct(nextEnabledIndex(options, activeIdx, -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setAct(edgeEnabledIndex(options, true));
    } else if (event.key === 'End') {
      event.preventDefault();
      setAct(edgeEnabledIndex(options, false));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const cur = activeIdx >= 0 ? options[activeIdx] : undefined;
      if (cur && !cur.disabled) pick(cur);
    }
  };

  const isInvalid = Boolean(invalid || !selectedOpt);
  const fallbackText = invalidText ?? (value ? `无效时代：${value}` : '无效时代');
  const currentDisplay: ReactNode = selectedOpt ? selectedOpt.label : fallbackText;
  const currentAccessibleText = selectedOpt ? optionAccessibleText(selectedOpt) : fallbackText;

  const dialog =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <>
            {popover.mobile && (
              <div
                className="cp-mask agep-mask"
                onMouseDown={(event) => {
                  event.preventDefault();
                  close(true);
                }}
              />
            )}
            <div
              ref={panelRef}
              className="cp-panel agep-panel"
              data-placement={popover.placement}
              style={popover.style}
              role="dialog"
              aria-modal="true"
              aria-label={label}
              onKeyDown={onPanelKeyDown}
            >
              <div className="agep-sheet-bar">
                <span className="agep-grip" aria-hidden="true" />
                <div className="agep-sheet-head">
                  <span className="agep-sheet-title">{`选择 ${label}`}</span>
                  <button type="button" className="agep-sheet-close" aria-label="关闭" onClick={() => close(true)}>
                    <Icon name="x" />
                  </button>
                </div>
              </div>
              <div className="agep-head">
                <span className="agep-head-title">{`选择 ${label}`}</span>
                <button type="button" className="cp-x agep-desktop-close" aria-label="关闭" onClick={() => close(true)}>
                  <Icon name="x" />
                </button>
              </div>
              <div
                ref={listRef}
                id={listId}
                className="agep-list"
                role="listbox"
                tabIndex={0}
                aria-label={label}
                aria-activedescendant={activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined}
              >
                {options.map((opt, idx) => {
                  const sel = opt.value === value;
                  const actRow = idx === activeIdx && !opt.disabled;
                  return (
                    <div
                      key={opt.value}
                      id={`${listId}-${idx}`}
                      data-idx={idx}
                      data-option-value={opt.value}
                      data-age={opt.age !== undefined ? String(opt.age) : undefined}
                      role="option"
                      aria-selected={sel}
                      aria-disabled={opt.disabled ? 'true' : undefined}
                      className={cx('cp-opt agep-opt', actRow && 'act', sel && 'sel', opt.disabled && 'dis')}
                      onMouseMove={() => {
                        if (!opt.disabled && act !== idx) setAct(idx);
                      }}
                      onClick={() => pick(opt)}
                    >
                      {opt.age !== undefined ? (
                        <AgeGlyph age={opt.age} size="option" />
                      ) : (
                        <span className="cp-noico agep-noico is-option" aria-hidden="true" />
                      )}
                      <span className="agep-opt-label">{opt.label}</span>
                      {opt.disabled && (
                        <span className="agep-dis-meta ds-inline-sm ds-muted-xs">
                          <span className="agep-dis-note nw">{opt.disabledNote ?? '不可用'}</span>
                          <Icon name="ban" className="ic agep-ban" />
                        </span>
                      )}
                      {sel && <Icon name="check" className="ic agep-check" />}
                    </div>
                  );
                })}
              </div>
              <div className="agep-foot">
                <span className="agep-foot-keys">方向键 · Enter 确认 · Esc 关闭</span>
              </div>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <span className={cx('civpick agep-pick', widthMode === 'auto' && 'is-auto', className)} data-testid={testId}>
      <button
        ref={btnRef}
        id={id}
        type="button"
        className="cp-trigger agep-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-label={`${label}：${currentAccessibleText}`}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy}
        data-value={value}
        data-age={selectedOpt?.age !== undefined ? String(selectedOpt.age) : undefined}
        onClick={toggleOpen}
        onKeyDown={onTriggerKeyDown}
      >
        {isInvalid && !selectedOpt ? (
          <span className="agep-warn-ico ds-center" aria-hidden="true">
            <Icon name="triangle-alert" />
          </span>
        ) : selectedOpt?.age !== undefined ? (
          <AgeGlyph age={selectedOpt.age} size="trigger" />
        ) : (
          <span className="cp-noico agep-noico" aria-hidden="true" />
        )}
        <span className="agep-trigger-text">{currentDisplay}</span>
        <Icon name="chevron-down" className="ic agep-chevron" />
      </button>
      {dialog}
    </span>
  );
}

export function AgePicker(props: AgePickerProps) {
  return props.variant === 'inline' ? <AgePickerInline {...props} /> : <AgePickerPopover {...props} />;
}
