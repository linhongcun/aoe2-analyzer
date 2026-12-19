import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../../shared/ui/Icon';
import { useDashboardRankCollapse } from './useDashboardFocus';

export interface DashboardRankSwitchTarget {
  readonly key: string;
  readonly label: string;
  readonly onSelect: (viaKeyboard: boolean) => void;
}

const CONDITION_NUM_UNIT_RE = /(\d+(?:\.\d+)?\s*(?:项均分|名村民|座|项|格|国|文明|条|组|倍|分|%|公里|小时|分钟|秒)?)/g;

const renderConditionText = (text: string) =>
  text.split(CONDITION_NUM_UNIT_RE).map((part, idx) => (idx % 2 === 1 ? <span key={idx} className="num nw">{part}</span> : part));

/** Sticky context bar shown only while one dashboard ranking is expanded. */
export function DashboardRankBar({
  title,
  count,
  unit,
  conditions,
  switchTargets = [],
  onCollapse,
}: {
  title: string;
  count: number;
  unit: string;
  conditions: readonly string[];
  switchTargets?: readonly DashboardRankSwitchTarget[];
  onCollapse: (viaKeyboard: boolean) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const collapseReturn = useDashboardRankCollapse();
  useLayoutEffect(() => {
    const bar = barRef.current;
    const scope = bar?.closest<HTMLElement>('[data-dash-rank-scope]');
    if (!bar || !scope) return undefined;
    const update = () => scope.style.setProperty('--dash-rank-h', `${bar.getBoundingClientRect().height}px`);
    update();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    observer?.observe(bar);
    window.addEventListener('resize', update);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      scope.style.removeProperty('--dash-rank-h');
    };
  }, []);

  return (
    <div ref={barRef} className="dash-rank-context" data-dash-rank-bar role="group" aria-label={`${title}，榜单操作`}>
      <div className="dash-rank-copy">
        <div className="dash-rank-title-row">
          <strong className="dash-rank-title" data-dash-rank-title tabIndex={-1}>{title}</strong>
          <span className="dash-rank-count num nw">{count} {unit}</span>
        </div>
        {conditions.length > 0 && (
          <div className="dash-rank-conditions">
            {conditions.map((c) => (
              <span key={c} className={c.startsWith('搜索「') ? 'dash-rank-condition-query' : undefined}>{renderConditionText(c)}</span>
            ))}
          </div>
        )}
      </div>
      {switchTargets.length > 0 && (
        <div className="dash-rank-switch" role="group" aria-label="切换同组榜单">
          <span className="dash-rank-switch-label">切换榜单</span>
          {switchTargets.map((target) => (
            <button key={target.key} type="button" className="dash-rank-peer" aria-label={`切换到${target.label}`} onClick={(e) => target.onSelect(e.detail === 0)}>
              {target.label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="dash-rank-close"
        aria-label={`收起${title}`}
        onClick={(e) => {
          collapseReturn(() => barRef.current?.closest<HTMLElement>('[data-dash-rank-scope]') ?? null);
          onCollapse(e.detail === 0);
        }}
      >
        <Icon name="chevron-up" />
        <span>收起</span>
      </button>
    </div>
  );
}

/** Returns whether each grid item must span its row while one item is expanded. */
export function dashboardOverviewFullSlots(count: number, activeIndex: number | null): readonly boolean[] {
  if (activeIndex === null || activeIndex < 0) return Array.from({ length: count }, () => false);
  return Array.from({ length: count }, (_, idx) => {
    if (idx === activeIndex) return true;
    const start = idx < activeIndex ? 0 : activeIndex + 1;
    const len = (idx < activeIndex ? activeIndex - 1 : count - 1) - start + 1;
    return len % 2 === 1 && idx - start === len - 1;
  });
}
