import type { KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';

export type BuildMode = 'templates' | 'custom';

/** 步骤 02 顶层模式切换；布局上为后续第三个本地对照模式预留同级位置。 */
export function BuildModeBar({ mode, templateCount, onChange }: { mode: BuildMode; templateCount: number; onChange: (mode: BuildMode) => void }) {
  const tabs: { id: BuildMode; label: string; icon: 'list-ordered' | 'sparkles' }[] = [
    { id: 'templates', label: '社区经典模板', icon: 'list-ordered' },
    { id: 'custom', label: '自定义目标规划', icon: 'sparkles' },
  ];
  const roam = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.findIndex((tab) => tab.id === mode);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    const id = tabs[next]!.id;
    onChange(id);
    requestAnimationFrame(() => document.getElementById(`bo-tab-${id}`)?.focus());
  };
  return (
    <div className="bo-mode-bar" role="tablist" aria-label="开局战术模式" onKeyDown={roam}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          id={`bo-tab-${tab.id}`}
          type="button"
          role="tab"
          aria-selected={mode === tab.id}
          aria-controls={mode === tab.id ? `bo-panel-${tab.id}` : undefined}
          tabIndex={mode === tab.id ? 0 : -1}
          className={`bo-mode-tab${mode === tab.id ? ' is-active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          <Icon name={tab.icon} />
          <span>{tab.label}</span>
          {tab.id === 'templates' && <span className="bo-mode-count num nw">{templateCount}套</span>}
        </button>
      ))}
    </div>
  );
}
