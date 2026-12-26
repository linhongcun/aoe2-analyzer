/** Shared secondary sub-tab navigation and mutually exclusive tabpanel container (issue 2622). */
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { DashboardSubTabDef, DashboardViewKey } from '../../../domain/dashboardUrl';
import { ensureDashboardElementUnobscured } from './useDashboardFocus';

export function DashboardSubTabs({
  groupKey,
  ariaLabel,
  items,
  activeSub,
  onSelect,
  children,
}: {
  readonly groupKey: DashboardViewKey;
  readonly ariaLabel: string;
  readonly items: readonly DashboardSubTabDef[];
  readonly activeSub: string;
  readonly onSelect: (sub: string) => void;
  readonly children: ReactNode;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const safeActive = items.some((item) => item.key === activeSub) ? activeSub : items[0]!.key;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next =
      event.key === 'ArrowRight' ? (index + 1) % items.length
      : event.key === 'ArrowLeft' ? (index - 1 + items.length) % items.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = items[next];
    if (!target) return;
    onSelect(target.key);
    const btn = refs.current[target.key];
    if (btn) {
      btn.focus({ preventScroll: true });
      ensureDashboardElementUnobscured(btn);
    }
  };

  return (
    <div className="dash-sub-wrap" data-sub-group={groupKey}>
      <div
        className={`dash-sub-tabs is-count-${items.length}`}
        role="tablist"
        aria-label={ariaLabel}
        data-testid="dash-sub-tabs"
        data-sub-group={groupKey}
      >
        {items.map((item, idx) => {
          const active = item.key === safeActive;
          return (
            <button
              key={item.key}
              ref={(node) => { refs.current[item.key] = node; }}
              type="button"
              role="tab"
              id={`dash-sub-tab-${groupKey}-${item.key}`}
              data-sub-key={item.key}
              aria-selected={active}
              aria-controls={`dash-sub-panel-${groupKey}-${item.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onSelect(item.key)}
              onKeyDown={(e) => onKeyDown(e, idx)}
            >
              <span className="num nw">{item.index}</span>
              <span className="dash-sub-tab-title">{item.title}</span>
            </button>
          );
        })}
      </div>
      <div
        className="dash-sub-panel"
        role="tabpanel"
        id={`dash-sub-panel-${groupKey}-${safeActive}`}
        aria-labelledby={`dash-sub-tab-${groupKey}-${safeActive}`}
        data-dashboard-sub={safeActive}
      >
        {children}
      </div>
    </div>
  );
}
