/** 「经济曲线 / 沙盘动画 / 步骤清单 / 反事实对照」四主页签：WAI-ARIA tablist、roving tabindex 与 0ms 适用徽标（issue 2620）。 */
import { useRef, type KeyboardEvent } from 'react';
import type { SandboxReadingTab } from '../../../domain/sandboxTimelineContract';
import { Icon, type IconName } from '../../../shared/ui/Icon';

export const SANDBOX_READING_TABS: readonly { readonly id: SandboxReadingTab; readonly label: string; readonly icon: IconName }[] = [
  { id: 'chart', label: '经济曲线', icon: 'chart-scatter' },
  { id: 'animation', label: '沙盘动画', icon: 'play' },
  { id: 'steps', label: '步骤清单', icon: 'list-ordered' },
  { id: 'counterfactual', label: '反事实对照', icon: 'scale' },
];

export function SandboxReadingTabs({
  activeTab,
  onSelect,
  counterfactualCount = 0,
  isDirty = false,
  isSolving = false,
}: {
  readonly activeTab: SandboxReadingTab;
  readonly onSelect: (tab: SandboxReadingTab) => void;
  readonly counterfactualCount?: number;
  readonly isDirty?: boolean;
  readonly isSolving?: boolean;
}) {
  const refs = useRef<Partial<Record<SandboxReadingTab, HTMLButtonElement | null>>>({});
  const select = (tab: SandboxReadingTab) => {
    onSelect(tab);
    requestAnimationFrame(() => refs.current[tab]?.focus({ preventScroll: true }));
  };
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const pos = SANDBOX_READING_TABS.findIndex((t) => t.id === activeTab);
    if (pos < 0) return;
    e.preventDefault();
    let nextPos = pos;
    if (e.key === 'ArrowLeft') nextPos = (pos + SANDBOX_READING_TABS.length - 1) % SANDBOX_READING_TABS.length;
    if (e.key === 'ArrowRight') nextPos = (pos + 1) % SANDBOX_READING_TABS.length;
    if (e.key === 'Home') nextPos = 0;
    if (e.key === 'End') nextPos = SANDBOX_READING_TABS.length - 1;
    const next = SANDBOX_READING_TABS[nextPos];
    if (next && next.id !== activeTab) select(next.id);
    else if (next) refs.current[next.id]?.focus({ preventScroll: true });
  };

  const cfSrSuffix = isSolving
    ? '，正在重算'
    : isDirty
      ? '，旧结果已过期'
      : `，适用 ${counterfactualCount} 项，共 3 项`;
  const showCfBadge = !isDirty && !isSolving;

  return (
    <div className="sbx-reading-tabs" role="tablist" aria-label="结果阅读方式" data-testid="sbx-reading-tabs" onKeyDown={handleKeyDown}>
      {SANDBOX_READING_TABS.map((tab) => {
        const active = tab.id === activeTab;
        const isCf = tab.id === 'counterfactual';
        return (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`sbx-tab-${tab.id}`}
            aria-selected={active}
            aria-controls={`sbx-panel-${tab.id}`}
            tabIndex={active ? 0 : -1}
            className={`sbx-reading-tab${isCf ? ' is-cf' : ''}${active ? ' is-on' : ''}`}
            data-testid={`sbx-tab-${tab.id}`}
            onClick={() => onSelect(tab.id)}
          >
            <Icon name={tab.icon} />
            <span className="sbx-tab-label">{tab.label}</span>
            {isCf && <span className="sr-only">{cfSrSuffix}</span>}
            {isCf && showCfBadge && (
              <span
                className={`sbx-tab-badge num nw${counterfactualCount === 0 ? ' is-zero' : ''}`}
                aria-hidden="true"
                data-testid="sbx-cf-tab-badge"
              >
                {counterfactualCount}/3
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
