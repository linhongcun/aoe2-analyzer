import type { KeyboardEvent } from 'react';
import type { SandboxReadingTab } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';

export function SandboxReadingTabs({
  activeTab,
  onSwitch,
}: {
  readonly activeTab: SandboxReadingTab;
  readonly onSwitch: (tab: SandboxReadingTab) => void;
}) {
  const switchTab = (next: SandboxReadingTab) => {
    onSwitch(next);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'animation' : event.key === 'End' ? 'steps' : activeTab === 'animation' ? 'steps' : 'animation';
    switchTab(next);
    document.getElementById(`sbx-tab-${next}`)?.focus();
  };
  return (
    <div className="sbx-view-tabs" role="tablist" aria-label="方案阅读视图" onKeyDown={handleKeyDown}>
      <button
        id="sbx-tab-animation"
        type="button"
        role="tab"
        className={`sbx-tab-btn${activeTab === 'animation' ? ' is-on' : ''}`}
        aria-selected={activeTab === 'animation'}
        aria-controls="sbx-panel-animation"
        tabIndex={activeTab === 'animation' ? 0 : -1}
        data-testid="sbx-tab-animation"
        onClick={() => switchTab('animation')}
      >
        <Icon name="eye" />
        <span>沙盘动画</span>
      </button>
      <button
        id="sbx-tab-steps"
        type="button"
        role="tab"
        className={`sbx-tab-btn${activeTab === 'steps' ? ' is-on' : ''}`}
        aria-selected={activeTab === 'steps'}
        aria-controls="sbx-panel-steps"
        tabIndex={activeTab === 'steps' ? 0 : -1}
        data-testid="sbx-tab-steps"
        onClick={() => switchTab('steps')}
      >
        <Icon name="list" />
        <span>步骤清单</span>
      </button>
    </div>
  );
}
