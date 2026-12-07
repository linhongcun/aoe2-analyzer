/** 轻量数据展示与选项组共享原语（零 CORE/features 依赖）：ChipGroup、MetricDl、StepperControl。 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

export interface ChipOption<T extends string = string> {
  value: T;
  label: ReactNode;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  dataAttr?: Record<string, string | number | undefined>;
}

export interface ChipGroupProps<T extends string = string> {
  options: readonly ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  buttonClass?: string;
  activeClass?: string;
  role?: 'group' | 'radiogroup' | 'tablist';
  itemRole?: 'radio' | 'tab';
  disabled?: boolean;
}

export function ChipGroup<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  buttonClass = 'btn',
  activeClass = 'is-on',
  role = 'group',
  itemRole,
  disabled = false,
}: ChipGroupProps<T>) {
  return (
    <div className={className} role={role} aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        const off = Boolean(disabled || opt.disabled);
        const cls = [buttonClass, opt.className, active && activeClass].filter(Boolean).join(' ');
        const ariaState = itemRole === 'radio' ? { 'aria-checked': active } : itemRole === 'tab' ? { 'aria-selected': active } : { 'aria-pressed': active };
        return (
          <button
            key={opt.value}
            type="button"
            role={itemRole}
            className={cls}
            disabled={off}
            title={opt.title}
            aria-label={opt.ariaLabel}
            {...ariaState}
            {...(opt.dataAttr ?? {})}
            onClick={() => !off && onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface MetricDlItem {
  key?: string;
  label: ReactNode;
  value: ReactNode;
  itemClass?: string;
  dtClass?: string;
  ddClass?: string;
  title?: string;
  testId?: string;
  extra?: ReactNode;
}

export interface MetricDlProps {
  items: readonly (MetricDlItem | false | null | undefined)[];
  className?: string;
  itemClass?: string;
  dtClass?: string;
  ddClass?: string;
}

export function MetricDl({ items, className, itemClass, dtClass, ddClass }: MetricDlProps) {
  return (
    <dl className={className}>
      {items.map((item, idx) => {
        if (!item) return null;
        return (
          <div key={item.key ?? idx} className={item.itemClass ?? itemClass} title={item.title} data-testid={item.testId}>
            <dt className={item.dtClass ?? dtClass}>{item.label}</dt>
            <dd className={item.ddClass ?? ddClass}>
              {item.value}
              {item.extra}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export interface StepperControlProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  decLabel: string;
  incLabel: string;
  display?: ReactNode;
  className?: string;
  btnClass?: string;
  valClass?: string;
  disabled?: boolean;
}

export function StepperControl({
  value,
  min,
  max,
  step = 1,
  onChange,
  decLabel,
  incLabel,
  display,
  className = 'ds-row-xs',
  btnClass = 'btn',
  valClass = 'num nw',
  disabled = false,
}: StepperControlProps) {
  return (
    <span className={className}>
      <button type="button" className={btnClass} aria-label={decLabel} disabled={disabled || value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        <Icon name="minus" />
      </button>
      <span className={valClass}>{display ?? value}</span>
      <button type="button" className={btnClass} aria-label={incLabel} disabled={disabled || value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        <Icon name="plus" />
      </button>
    </span>
  );
}

export function useDismissiblePopover<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const click = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', click);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('mousedown', click);
    };
  }, [open]);
  return { open, setOpen, ref, id };
}
