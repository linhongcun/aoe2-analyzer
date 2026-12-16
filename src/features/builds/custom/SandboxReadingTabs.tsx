/** 「沙盘动画 / 步骤清单 / 经济曲线」等权三页签：WAI-ARIA tablist、roving tabindex 与方向键循环。 */
import { useRef, type KeyboardEvent } from 'react';
import type { SandboxReadingTab } from '../../../domain/sandboxTimelineContract';
import { Icon, type IconName } from '../../../shared/ui/Icon';

export const SANDBOX_READING_TABS: readonly { readonly id: SandboxReadingTab; readonly label: string; readonly icon: IconName }[] = [
  { id: 'animation', label: '沙盘动画', icon: 'play' },
  { id: 'steps', label: '步骤清单', icon: 'list-ordered' },
  { id: 'chart', label: '经济曲线', icon: 'chart-scatter' },
];

export function SandboxReadingTabs({
  activeTab,
  onSelect,
}: {
  readonly activeTab: SandboxReadingTab;
  readonly onSelect: (tab: SandboxReadingTab) => void;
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

  return (
    <div className="sbx-reading-tabs" role="tablist" aria-label="结果阅读方式" data-testid="sbx-reading-tabs" onKeyDown={handleKeyDown}>
      {SANDBOX_READING_TABS.map((tab) => {
        const active = tab.id === activeTab;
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
            className={`sbx-reading-tab${active ? ' is-on' : ''}`}
            data-testid={`sbx-tab-${tab.id}`}
            onClick={() => onSelect(tab.id)}
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
