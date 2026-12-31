import { Link } from 'react-router-dom';
import { Icon } from '../../../shared/ui/Icon';

interface FormationModeBarProps {
  readonly activeMode: 'standard' | 'fun';
  readonly activeCivEn?: string;
}

/** 阵容推荐顶部「常规版 / 趣味版」双轨切换与跨文明「趣味玩法合集（10 国）」轻入口（issue 2635，合集本页隐藏自链接见 issue 2744）。 */
export function FormationModeBar({ activeMode, activeCivEn }: FormationModeBarProps) {
  const standardHref = activeCivEn ? `/formations?civ=${encodeURIComponent(activeCivEn)}` : '/formations';
  const funHref = activeCivEn ? `/formations?civ=${encodeURIComponent(activeCivEn)}&mode=fun` : '/formations?mode=fun';
  const showCollectionEntry = !(activeMode === 'fun' && !activeCivEn);

  return (
    <nav className="fm-mode-bar" aria-label="阵容版本切换" data-testid="fm-mode-bar">
      <div className="fm-mode-links">
        <Link
          to={standardHref}
          className={`fm-mode-link${activeMode === 'standard' ? ' is-active' : ''}`}
          aria-current={activeMode === 'standard' ? 'page' : undefined}
          data-testid="fm-mode-standard"
        >
          <span>常规版</span>
        </Link>
        <Link
          to={funHref}
          className={`fm-mode-link${activeMode === 'fun' ? ' is-active' : ''}`}
          aria-current={activeMode === 'fun' ? 'page' : undefined}
          data-testid="fm-mode-fun"
        >
          <Icon name="sparkles" />
          <span>趣味版</span>
        </Link>
      </div>
      {showCollectionEntry && (
        <Link to="/formations?mode=fun" className="fm-fun-collection-entry" data-testid="fm-fun-collection-entry">
          <span>趣味玩法合集（<span className="num nw">10 国</span>）</span>
          <Icon name="chevron-right" />
        </Link>
      )}
    </nav>
  );
}
