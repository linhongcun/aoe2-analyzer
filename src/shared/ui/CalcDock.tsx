import { useCallback, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { measureCalcDockJumpNeeded } from './calcDockGeometry';
import { Icon, type IconName } from './Icon';
import { useCalcDockVisibility } from './useCalcDockVisibility';
import { SHARE_STATUS_PROPS } from './useShareLink';
import './calcDock.css';

export type CalcDockAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  icon?: IconName;
  primary?: boolean;
  actionId?: string;
};

function useElementById(id: string | undefined): HTMLElement | null {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!id || typeof document === 'undefined') return () => {};
      let current = document.getElementById(id);
      const check = () => {
        const next = document.getElementById(id);
        if (next !== current) {
          current = next;
          onStoreChange();
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['id'] });
      return () => observer.disconnect();
    },
    [id],
  );
  return useSyncExternalStore(
    subscribe,
    () => (id && typeof document !== 'undefined' ? document.getElementById(id) : null),
    () => null,
  );
}

function dockActionIdentity(target: EventTarget | null): string | null {
  return target instanceof Element ? (target.closest<HTMLElement>('[data-dock-action]')?.dataset.dockAction ?? null) : null;
}

/** 计算器页的复制、重置和结果跳转。窄屏固定在底部，宽屏留在页首。 */
export function CalcDock({
  actions,
  resultId,
  alignId,
  criticalSelector,
  returnAction,
  summary,
  note,
}: {
  actions: CalcDockAction[];
  resultId?: string;
  /** 跳转对齐的卡片容器；缺省时直接对齐 resultId 元素。 */
  alignId?: string;
  /** 当前状态必须完整露出的首项核心读数。 */
  criticalSelector?: string;
  /** 与「看结果」共用同一可见性口径的窄屏返回动作。 */
  returnAction?: CalcDockAction;
  /** 窄屏底栏独占顶行的简洁结果摘要（宽屏自动隐藏）。 */
  summary?: ReactNode;
  note?: string;
}) {
  const [bottomBar, setBottomBar] = useState<HTMLElement | null>(null);
  const pressRef = useRef<string | null>(null);
  // In a narrow ToolPageHeader the nav is display:contents; its parent paints the bar.
  const bindBar = useCallback((nav: HTMLElement | null) => setBottomBar(nav?.closest<HTMLElement>('.tool-head-actions') ?? nav), []);
  const targetEl = useElementById(resultId);
  const alignEl = useElementById(alignId);
  const scopeEl = alignEl ?? targetEl;
  const jumpNeeded = useCalcDockVisibility({
    targetEl,
    bottomBar,
    criticalSelector,
    scopeEl,
    enabled: Boolean(resultId),
  });
  const showJump = Boolean(resultId && targetEl && jumpNeeded);

  const jump = () => {
    if (!resultId) return;
    const target = document.getElementById(resultId);
    const align = (alignId ? document.getElementById(alignId) : null) ?? target;
    if (!target || !align || !measureCalcDockJumpNeeded(target, bottomBar, criticalSelector, align)) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const gapText = getComputedStyle(document.documentElement).getPropertyValue('--space-6');
    const gap = Number.parseFloat(gapText) || 24;
    const top = window.scrollY + align.getBoundingClientRect().top - topbarBottom - gap;
    window.scrollTo({ left: window.scrollX, top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };

  const onPointerDownCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      pressRef.current = null;
      return;
    }
    const identity = dockActionIdentity(event.target);
    pressRef.current = identity;
  };
  const onPointerCancelCapture = () => {
    pressRef.current = null;
  };
  const onClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    const press = pressRef.current;
    pressRef.current = null;
    if (!press || event.detail === 0) return;
    const current = dockActionIdentity(event.target);
    if (!current || current === press) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <nav
      ref={bindBar}
      className="calc-dock"
      aria-label="方案操作"
      data-testid="calc-dock"
      onPointerDownCapture={onPointerDownCapture}
      onPointerCancelCapture={onPointerCancelCapture}
      onClickCapture={onClickCapture}
    >
      {summary && (
        <div className="calc-dock-summary" data-testid="calc-dock-summary">
          {summary}
        </div>
      )}
      {note && (
        <p className="calc-dock-note" {...SHARE_STATUS_PROPS}>
          {note}
        </p>
      )}
      <div className="calc-dock-actions">
        {showJump && (
          <button type="button" className="calc-dock-jump" data-dock-action="jump" onClick={jump}>
            <Icon name="arrow-down" />
            看结果
          </button>
        )}
        {!showJump && returnAction && (
          <button
            type="button"
            className={`${returnAction.primary ? 'btn btn-primary' : 'btn btn-secondary'} calc-dock-return`}
            data-dock-action={returnAction.actionId ?? 'return'}
            disabled={returnAction.disabled}
            onClick={returnAction.onClick}
          >
            {returnAction.icon && <Icon name={returnAction.icon} />}
            {returnAction.label}
          </button>
        )}
        {actions.map((action, index) => (
          <button
            key={action.label}
            type="button"
            className={action.primary ? 'btn btn-primary' : 'btn btn-secondary'}
            data-dock-action={action.actionId ?? `action-${index}:${action.label}`}
            disabled={action.disabled}
            onClick={action.onClick}
          >
            {action.icon && <Icon name={action.icon} />}
            {action.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
