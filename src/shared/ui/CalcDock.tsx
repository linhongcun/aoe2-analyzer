import { useCallback, useState, useSyncExternalStore } from 'react';
import { Icon, type IconName } from './Icon';
import { isBelowViewport, useBelowViewport } from './useBelowViewport';
import { SHARE_STATUS_PROPS } from './useShareLink';
import './calcDock.css';

export type CalcDockAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  icon?: IconName;
};

const subscribeOnCommit = () => () => {};
/** 计算器页的复制、重置和结果跳转。窄屏固定在底部，宽屏留在页首。 */
export function CalcDock({ actions, resultId, note }: { actions: CalcDockAction[]; resultId?: string; note?: string }) {
  const [bottomBar, setBottomBar] = useState<HTMLElement | null>(null);
  // In a narrow ToolPageHeader the nav is display:contents; its parent paints the bar.
  const bindBar = useCallback((nav: HTMLElement | null) => setBottomBar(nav?.closest<HTMLElement>('.tool-head-actions') ?? nav), []);
  // React rechecks the snapshot after committing the page's result subtree.
  const targetEl = useSyncExternalStore(
    subscribeOnCommit,
    () => (resultId ? document.getElementById(resultId) : null),
    () => null,
  );

  const belowViewport = useBelowViewport(targetEl, Boolean(resultId), bottomBar);
  const showJump = Boolean(resultId && targetEl && belowViewport);

  const jump = () => {
    if (!resultId) return;
    const target = document.getElementById(resultId);
    if (!target || !isBelowViewport(target, bottomBar)) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  };
  return (
    <nav ref={bindBar} className="calc-dock" aria-label="方案操作" data-testid="calc-dock">
      {note && (
        <p className="calc-dock-note" {...SHARE_STATUS_PROPS}>
          {note}
        </p>
      )}
      <div className="calc-dock-actions">
        {showJump && (
          <button type="button" className="calc-dock-jump" onClick={jump}>
            <Icon name="arrow-down" />
            看结果
          </button>
        )}
        {actions.map((action) => (
          <button key={action.label} type="button" className="btn" disabled={action.disabled} onClick={action.onClick}>
            {action.icon && <Icon name={action.icon} />}
            {action.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
