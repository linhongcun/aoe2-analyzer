/** 轻量数据展示与选项组共享原语（零 CORE/features 依赖）：MetricDl、useDismissiblePopover。 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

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
