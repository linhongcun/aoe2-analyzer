import { Link } from 'react-router-dom';
import { BUILD_MAP_TIER_LABELS, buildPureMapModelHref, MODELED_BUILD_MAPS, type ResolvedBuildMapEnv } from '../../domain/buildMapEnv';
import { WALK } from '../../domain/buildSim';
import type { DistanceTier } from '../../domain/mapModelTypes';
import { Icon } from '../../shared/ui/Icon';
import type { TimelineQuery } from './useTimelineSettings';

const TIERS: readonly DistanceTier[] = ['min', 'typical', 'max'];
const PRESETS = [
  ['近', WALK.presets.near],
  ['中', WALK.presets.mid],
  ['远', WALK.presets.far],
] as const;

export function TimelineMapControls({
  mapEnv,
  showTier,
  className = 'tl-map-ctl ds-row-wrap',
  onSelectMap,
  onSelectTier,
}: {
  mapEnv: ResolvedBuildMapEnv;
  showTier: boolean;
  className?: string;
  onSelectMap: (mapId: string | null) => void;
  onSelectTier: (tier: DistanceTier) => void;
}) {
  return (
    <div className={className}>
      <label className="tl-ctl">
        <span className="tl-ctl-label ds-muted-xs">地图环境</span>
        <select aria-label="地图环境" value={mapEnv.mapId ?? ''} onChange={(e) => onSelectMap(e.target.value || null)}>
          <option value="">通用标准陆图</option>
          {MODELED_BUILD_MAPS.map((m) => (
            <option key={m.mapId} value={m.mapId}>{m.name} 1v1</option>
          ))}
        </select>
      </label>
      {showTier && mapEnv.model && (
        <>
          <div className="tl-seg" role="radiogroup" aria-label="布局档位">
            {TIERS.map((tier) => (
              <button key={tier} type="button" role="radio" aria-checked={mapEnv.tier === tier} onClick={() => onSelectTier(tier)}>
                {BUILD_MAP_TIER_LABELS[tier]}
              </button>
            ))}
          </div>
          <Link className="tl-map-model-link nw" data-testid="timeline-map-model-link" to={buildPureMapModelHref(mapEnv.mapId, mapEnv.tier)}>
            <span>查看{mapEnv.model.name}物理模型</span>
            <Icon name="arrow-right" />
          </Link>
        </>
      )}
    </div>
  );
}

/** 时间线经济设置：走路距离与自动造房。文明是页面主流程控件，不进抽屉。 */
export function TimelineSettings({
  q, noHouses = false, noNeedZh = '', set, mapEnv, showMapControls = false, onSelectMap, onSelectTier,
}: {
  q: TimelineQuery;
  noHouses?: boolean;
  noNeedZh?: string;
  set: (key: string, value: string | null) => void;
  mapEnv?: ResolvedBuildMapEnv | null;
  showMapControls?: boolean;
  onSelectMap?: (mapId: string | null) => void;
  onSelectTier?: (tier: DistanceTier) => void;
}) {
  const dot = (on: boolean) => on && <span className="tl-dot" aria-label="非默认" />;
  const isModeled = Boolean(mapEnv?.mapId && mapEnv.model);
  return (
    <div className="tl-settings-economy">
      {showMapControls && mapEnv && onSelectMap && onSelectTier && (
        <TimelineMapControls mapEnv={mapEnv} showTier={isModeled} onSelectMap={onSelectMap} onSelectTier={onSelectTier} />
      )}
      <div className="tl-seg" role="radiogroup" aria-label="走路距离预设">
        {PRESETS.map(([zh, d]) => (
          <button key={d} type="button" role="radio" aria-checked={q.dist === d} aria-label={zh} onClick={() => set('dist', String(d))}>
            {zh} {d}
          </button>
        ))}
      </div>
      <label className="tl-ctl tl-ctl-dist">
        走路距离
        <input
          className="tl-range" type="range" min={WALK.min} max={WALK.max} step={1} value={q.dist}
          aria-label="走路距离" aria-valuemin={WALK.min} aria-valuemax={WALK.max} aria-valuenow={q.dist} aria-valuetext={`${q.dist} 格`}
          onChange={(e) => set('dist', e.target.value)}
        />
        <span className="tl-num">{q.dist} 格</span>
        {dot(q.dist !== WALK.default)}
      </label>
      <button
        type="button" role="switch" aria-checked={noHouses ? false : q.house} aria-disabled={noHouses || undefined} disabled={noHouses}
        className="tl-switch" data-t="auto-house" onClick={() => set('house', q.house ? '0' : null)}
      >
        自动造房 <span className="tl-knob" aria-hidden />
        {!noHouses && dot(!q.house)}
      </button>
      {noHouses && <span className="tl-no-need" data-t="no-need">{noNeedZh}</span>}
      <span className="note tl-setnote">
        同步调整资源回仓距离（TC 旁羊与农田按近距计）{!q.house && ' · 关闭后可查看卡人口位置'}
        {isModeled && ` · 已应用${mapEnv?.model?.name ?? '地图'}站距`}
      </span>
    </div>
  );
}

/** 设置按钮计数徽标：统计经济参数、非默认地图环境与已启骚扰预设项数（不含文明，兼容旧 2 参签名）。 */
export function settingsChangedCount(
  q: TimelineQuery,
  mapEnv?: Pick<ResolvedBuildMapEnv, 'mapId'> | null,
  harassmentCount = 0,
  noHouses = false,
): number {
  return (q.dist !== WALK.default ? 1 : 0) + (!noHouses && !q.house ? 1 : 0) + (mapEnv?.mapId ? 1 : 0) + Math.max(0, harassmentCount);
}
