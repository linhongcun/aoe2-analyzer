/** 全站共享游戏时代单选原语（issue 1942）：支持 popover 与 inline 双形态。 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AGE_SHORT_ZH, AGE_ZH } from '../../domain/ratings';
import { img } from './art';
import { PickerPortalDialog, handlePickerKeyDown, usePickerDismiss, useResetOnDisable, useScrollActiveOption } from './PickerShell';
import { Icon } from './Icon';
import { radioKeyboard } from './radioKeyboard';
import { useFixedPopover, type FixedPopoverOptions } from './useFixedPopover';
import './AgePicker.css';

export type AgeNum = 1 | 2 | 3 | 4;
export type AgePickerVariant = 'popover' | 'inline';
export type AgePickerInlineStyle = 'chips' | 'segmented' | 'grid';
export type AgePickerWidthMode = 'full' | 'auto';

export interface AgePickerOption {
  value: string;
  age?: AgeNum;
  label: ReactNode;
  ariaLabel?: string;
  disabled?: boolean;
  disabledNote?: string;
}

export interface AgePickerProps {
  variant: AgePickerVariant;
  id?: string;
  label: string;
  labelledBy?: string;
  value: string;
  options: readonly AgePickerOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  invalidText?: string;
  describedBy?: string;
  widthMode?: AgePickerWidthMode;
  inlineStyle?: AgePickerInlineStyle;
  compact?: boolean;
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

const cx = (...parts: readonly (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

export function buildAgeOptions(
  ages: readonly AgeNum[] = [1, 2, 3, 4],
  opts?: { short?: boolean; isDisabled?: (age: AgeNum) => boolean; disabledNote?: string },
): AgePickerOption[] {
  return ages.map((age) => {
    const label = opts?.short ? AGE_SHORT_ZH[age] : (AGE_ZH[age] ?? `${age}时代`);
    const isDis = opts?.isDisabled ? opts.isDisabled(age) : false;
    return { value: String(age), age, label, ...(isDis ? { disabled: true, ...(opts?.disabledNote ? { disabledNote: opts.disabledNote } : {}) } : {}) };
  });
}

function optionAccessibleText(opt: AgePickerOption): string {
  if (opt.ariaLabel) return opt.ariaLabel;
  if (typeof opt.label === 'string' || typeof opt.label === 'number') return String(opt.label);
  return opt.age !== undefined ? (AGE_ZH[opt.age] ?? opt.value) : opt.value;
}

function edgeEnabledIndex(options: readonly AgePickerOption[], fromStart: boolean): number {
  if (fromStart) return options.findIndex((opt) => !opt.disabled);
  for (let i = options.length - 1; i >= 0; i -= 1) if (!options[i]?.disabled) return i;
  return -1;
}

function nextEnabledIndex(options: readonly AgePickerOption[], current: number, step: 1 | -1): number {
  const len = options.length;
  if (!len) return -1;
  if (current < 0 || current >= len) return edgeEnabledIndex(options, step > 0);
  for (let i = current + step; i >= 0 && i < len; i += step) if (!options[i]?.disabled) return i;
  return current;
}

function AgeGlyph({ age, size }: { age: AgeNum; size: 'trigger' | 'option' | 'inline' | 'compact' }) {
  const [brokenAge, setBrokenAge] = useState<AgeNum | null>(null);
  if (brokenAge === age) return null;
  return (
    <img className={`agep-ico is-${size}`} src={img(`ages/${age}.webp`)} alt="" aria-hidden="true" draggable={false} decoding="async" onError={() => setBrokenAge(age)} />
  );
}

function AgePickerInline({ label, labelledBy, value, options, onChange, disabled = false, inlineStyle = 'segmented', compact = false, testId, className }: AgePickerProps) {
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
            onClick={() => !optDisabled && onChange(opt.value)}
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
  id, label, value, options, onChange, disabled = false, invalid = false, invalidText, describedBy, widthMode = 'full', testId, className,
}: AgePickerProps) {
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState(-1);
  useResetOnDisable(disabled, open, () => setOpen(false));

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
    if (isOpen) listRef.current?.focus({ preventScroll: true });
  }, [isOpen]);
  usePickerDismiss(isOpen, panelRef, btnRef, close);
  useScrollActiveOption(isOpen, listRef, activeIdx, options.length);

  const openMenu = () => {
    if (disabled) return;
    setAct(selectedOpt && !selectedOpt.disabled ? selectedIdx : firstEnabledIdx);
    setOpen(true);
  };
  const pick = (opt: AgePickerOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    close(true);
  };
  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) =>
    handlePickerKeyDown(event, {
      panel: panelRef.current,
      focusSelector: 'button:not([disabled]), [role="listbox"][tabindex="0"]',
      onEscape: () => close(true),
      canNavigate: (e) => !(e.target as HTMLElement | null)?.closest?.('button'),
      onArrow: (step) => setAct(nextEnabledIndex(options, activeIdx, step)),
      onEdge: (start) => setAct(edgeEnabledIndex(options, start)),
      onEnter: () => {
        const cur = activeIdx >= 0 ? options[activeIdx] : undefined;
        if (cur && !cur.disabled) pick(cur);
      },
      allowSpace: true,
    });

  const isInvalid = Boolean(invalid || !selectedOpt);
  const fallbackText = invalidText ?? (value ? `无效时代：${value}` : '无效时代');
  const currentDisplay: ReactNode = selectedOpt ? selectedOpt.label : fallbackText;
  const currentAccessibleText = selectedOpt ? optionAccessibleText(selectedOpt) : fallbackText;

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
        onClick={() => (isOpen ? close(true) : openMenu())}
        onKeyDown={(e) => {
          if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        {isInvalid && !selectedOpt ? (
          <span className="agep-warn-ico ds-center" aria-hidden="true"><Icon name="triangle-alert" /></span>
        ) : selectedOpt?.age !== undefined ? (
          <AgeGlyph age={selectedOpt.age} size="trigger" />
        ) : (
          <span className="cp-noico agep-noico" aria-hidden="true" />
        )}
        <span className="agep-trigger-text">{currentDisplay}</span>
        <Icon name="chevron-down" className="ic agep-chevron" />
      </button>
      <PickerPortalDialog
        isOpen={isOpen}
        label={label}
        panelRef={panelRef}
        panelClassName="cp-panel agep-panel"
        maskClassName="cp-mask agep-mask"
        showMask={popover.mobile}
        placement={popover.placement}
        style={popover.style}
        sheetPrefix="agep"
        onClose={() => close(true)}
        onKeyDown={onPanelKeyDown}
      >
        <div className="agep-head">
          <span className="agep-head-title">{`选择 ${label}`}</span>
          <button type="button" className="cp-x agep-desktop-close" aria-label="关闭" onClick={() => close(true)}><Icon name="x" /></button>
        </div>
        <div ref={listRef} id={listId} className="agep-list" role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined}>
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
                onMouseMove={() => !opt.disabled && act !== idx && setAct(idx)}
                onClick={() => pick(opt)}
              >
                {opt.age !== undefined ? <AgeGlyph age={opt.age} size="option" /> : <span className="cp-noico agep-noico is-option" aria-hidden="true" />}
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
        <div className="agep-foot"><span className="agep-foot-keys">方向键 · Enter 确认 · Esc 关闭</span></div>
      </PickerPortalDialog>
    </span>
  );
}

export function AgePicker(props: AgePickerProps) {
  return props.variant === 'inline' ? <AgePickerInline {...props} /> : <AgePickerPopover {...props} />;
}
