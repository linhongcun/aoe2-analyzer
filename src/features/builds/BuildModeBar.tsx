import type { KeyboardEvent, ReactNode } from 'react';
import { Icon } from '../../shared/ui/Icon';
import type { SandboxMode } from './custom/sandboxAbTypes';

export type BuildMode = SandboxMode;

/** 步骤 02 同级三模式切换栏：预置经典场景 / 自由推演 / A/B 对照实验台（issue 1953）。 */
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
  const tabs: { id: BuildMode; label: ReactNode; icon: 'list-ordered' | 'filter' | 'scale'; count?: number }[] = [
    {
      id: 'classic',
      label: (
        <span>
          <span className="bo-mode-long">预置</span>经典场景
        </span>
      ),
      icon: 'list-ordered',
      count: templateCount,
    },
    { id: 'custom', label: <span>自由推演</span>, icon: 'filter' },
    {
      id: 'ab',
      label: (
        <span>
          A/B 对照<span className="bo-mode-long">实验台</span>
        </span>
      ),
      icon: 'scale',
      count: savedCount > 0 ? savedCount : undefined,
    },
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
    <div className="bo-mode-bar" role="tablist" aria-label="沙盘推演模式" onKeyDown={roam}>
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
          {tab.label}
          {tab.count !== undefined && <span className="bo-mode-count num nw">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
