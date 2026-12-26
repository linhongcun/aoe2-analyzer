import { useRef, type KeyboardEvent } from 'react';
import type { SimWorkbenchTab } from '../../../domain/simWorkbenchCodec';
import { Icon } from '../../../shared/ui/Icon';

export interface SimWorkbenchTabsProps {
  activeTab: SimWorkbenchTab;
  hasReadyOpponent: boolean;
  onSelectTab: (tab: SimWorkbenchTab) => void;
}

/** 科技模拟器顶层双页签（属性与费用 / 对手科技体检），支持左右循环与 Home/End 键盘导航。 */
export function SimWorkbenchTabs({ activeTab, hasReadyOpponent, onSelectTab }: SimWorkbenchTabsProps) {
  const statsRef = useRef<HTMLButtonElement>(null);
  const auditRef = useRef<HTMLButtonElement>(null);

  const activateAndFocus = (tab: SimWorkbenchTab) => {
    onSelectTab(tab);
    (tab === 'stats' ? statsRef.current : auditRef.current)?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: SimWorkbenchTab) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      activateAndFocus(current === 'stats' ? 'audit' : 'stats');
    } else if (e.key === 'Home') {
      e.preventDefault();
      activateAndFocus('stats');
    } else if (e.key === 'End') {
      e.preventDefault();
      activateAndFocus('audit');
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateAndFocus(current);
    }
  };

  return (
    <div className="simw-tabs" role="tablist" aria-label="模拟器视图" data-t="simw-tabs">
      <button
        ref={statsRef}
        id="simw-tab-stats"
        type="button"
        role="tab"
        aria-selected={activeTab === 'stats'}
        aria-controls="simw-panel-stats"
        tabIndex={activeTab === 'stats' ? 0 : -1}
        className={`simw-tab${activeTab === 'stats' ? ' is-active' : ''}`}
        data-t="simw-tab-stats"
        onClick={() => onSelectTab('stats')}
        onKeyDown={(e) => handleKeyDown(e, 'stats')}
      >
        <span>属性与费用</span>
      </button>
      <button
        ref={auditRef}
        id="simw-tab-audit"
        type="button"
        role="tab"
        aria-selected={activeTab === 'audit'}
        aria-controls="simw-panel-audit"
        tabIndex={activeTab === 'audit' ? 0 : -1}
        className={`simw-tab${activeTab === 'audit' ? ' is-active' : ''}`}
        data-t="simw-tab-audit"
        onClick={() => onSelectTab('audit')}
        onKeyDown={(e) => handleKeyDown(e, 'audit')}
      >
        <span>对手科技体检（0-HTK）</span>
        {hasReadyOpponent && (
          <span className="simw-tab-badge" data-t="simw-tab-opp-badge">
            <Icon name="check" />
            <span>已选</span>
            <span className="sr-only">对手</span>
          </span>
        )}
      </button>
    </div>
  );
}
