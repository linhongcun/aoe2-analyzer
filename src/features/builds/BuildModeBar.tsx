import type { KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';

export type BuildMode = 'templates' | 'custom' | 'compare';

/** 步骤 02 同级三模式切换栏：经典模板 / 自定义规划 / 收藏对照（issue 1846）。 */
export function BuildModeBar({
  mode,
  templateCount,
  savedCount,
  onChange,
}: {
  mode: BuildMode;
  templateCount: number;
  savedCount: number;
  onChange: (mode: BuildMode) => void;
}) {
  const tabs: { id: BuildMode; label: string; icon: 'list-ordered' | 'filter' | 'scale'; count?: number }[] = [
    { id: 'templates', label: '经典模板', icon: 'list-ordered', count: templateCount },
    { id: 'custom', label: '自定义规划', icon: 'filter' },
    { id: 'compare', label: '收藏对照', icon: 'scale', count: savedCount },
  ];
  const roam = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = tabs.findIndex((tab) => tab.id === mode);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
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
          <span className="bo-mode-icon" aria-hidden="true">
            <Icon name={tab.icon} />
          </span>
          <span>{tab.label}</span>
          {tab.count !== undefined && <span className="bo-mode-count num nw">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
