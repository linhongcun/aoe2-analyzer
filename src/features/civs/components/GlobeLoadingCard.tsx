interface GlobeLoadingCardProps {
  onSwitchToList: () => void;
  embedded?: boolean;
}

export function GlobeLoadingCard({ onSwitchToList, embedded = false }: GlobeLoadingCardProps) {
  return (
    <div className={`civ-globe-skeleton${embedded ? ' is-embedded' : ''}`} data-testid="globe-loading-card" role="status" aria-live="polite">
      <div className="civ-globe-skeleton-orb" aria-hidden="true" />
      <strong className="civ-globe-skeleton-title">正在加载 3D 历史地球…</strong>
      <p className="civ-globe-skeleton-desc">加载期间可以搜索、调整筛选，或切回列表。</p>
      <button type="button" className="civ-globe-skeleton-btn" onClick={onSwitchToList}>
        切回列表视图
      </button>
    </div>
  );
}
