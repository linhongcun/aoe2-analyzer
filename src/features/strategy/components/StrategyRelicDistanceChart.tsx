/** 竞技场圣物同尺度 P10–P90 区间带 + P50 竖标物理距离分布图（issue 2681 R1 P1-4）。 */
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import type { RelicDistSlot, RelicMetricMode } from '../../../domain/strategyArenaRelics';
import type { StrategyLoadStatus } from '../strategyWorkbenchContract';

export interface StrategyRelicDistanceChartProps {
  readonly model: MapPhysicalModel | null;
  readonly modelStatus: StrategyLoadStatus;
  readonly size: MapMatchSize;
  readonly metric: RelicMetricMode;
  readonly selectedDist: RelicDistSlot;
  readonly selectedTier: DistanceTier;
  readonly pool: number;
  readonly extraGift: number;
  readonly split32Pct: number | null;
  readonly split41Pct: number | null;
}

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ROW_DEFS: readonly { readonly slot: RelicDistSlot; readonly label: string }[] = [
  { slot: 'nearest', label: '己门至最近圣物' },
  { slot: 'median', label: '己门至中位圣物' },
  { slot: 'farthest', label: '己门至最远圣物' },
];

export function StrategyRelicDistanceChart({
  model,
  modelStatus,
  size,
  metric,
  selectedDist,
  selectedTier,
  pool,
  extraGift,
  split32Pct,
  split41Pct,
}: StrategyRelicDistanceChartProps) {
  const isLoading = !model && modelStatus !== 'error';

  const rows = ROW_DEFS.map(({ slot, label }) => {
    if (!model) return { slot, label, known: false as const, loading: isLoading, min: 0, typical: 0, max: 0, tag: metric === 'walk' ? '可通行' : '直线下界' };
    const raw = slot === 'nearest'
      ? model.distances.ownGateToRelicNearestTiles
      : slot === 'median'
        ? model.distances.ownGateToRelicMedianTiles
        : model.distances.ownGateToRelicFarthestTiles;
    if (raw.status !== 'known') {
      return { slot, label, known: false as const, loading: false, min: 0, typical: 0, max: 0, tag: metric === 'walk' ? '可通行' : '直线下界' };
    }
    const r = metric === 'walk' && raw.walkableCompanion?.range ? raw.walkableCompanion.range : raw.range;
    const tag = metric === 'walk' && raw.walkableCompanion?.range ? '可通行' : '直线下界';
    return { slot, label, known: true as const, loading: false, min: r.min, typical: r.typical, max: r.max, tag };
  });

  const knownMax = rows.reduce((m, r) => (r.known ? Math.max(m, r.max) : m), 0);
  const axisMax = knownMax > 0 ? Math.ceil((knownMax * 1.08) / 10) * 10 : 100;
  const axisMid = Math.round(axisMax / 2);

  return (
    <div className="st-relic-dist-chart" role="region" aria-label="圣物物理距离分布图">
      <div className="st-relic-dist-summary">
        <div className="st-relic-dist-stat">
          <span className="st-phys-label">{extraGift > 0 ? '圣物总池' : '墙外圣物'}</span>
          <strong className="st-phys-val num nw">{extraGift > 0 ? `${pool} + ${extraGift} 件` : `${pool} 件`}</strong>
        </div>
        <div className="st-relic-dist-stat">
          <span className="st-phys-label">规模与口径</span>
          <strong className="st-phys-val nw">{size === '1v1' ? '单挑' : size} · {metric === 'walk' ? '可通行' : '直线下界'}</strong>
        </div>
        {split32Pct !== null && split41Pct !== null && (
          <div className="st-relic-dist-stat">
            <span className="st-phys-label">归属分布参考</span>
            <span className="st-phys-sub num nw">3:2 {split32Pct}% · 4:1 {split41Pct}%</span>
          </div>
        )}
      </div>

      <div className="st-relic-dist-rows" aria-label="同尺度 P10 至 P90 分布带与 P50 竖标">
        {rows.map((row) => {
          const isActiveRow = row.slot === selectedDist;
          if (!row.known) {
            return (
              <div key={row.slot} className={`st-relic-dist-row${isActiveRow ? ' is-active' : ''}`}>
                <div className="st-relic-dist-row-head">
                  <span className="st-relic-dist-label">{row.label}</span>
                  <span className="st-phys-tag">{row.tag}</span>
                </div>
                <div className="st-relic-dist-track is-empty">
                  <span className="st-muted-xs">{row.loading ? '正在读取地图样本…' : '样本不足，暂无法估算。'}</span>
                </div>
                <div className="st-relic-dist-val">
                  <span className="st-muted-xs">{row.loading ? '读取中' : '样本不足'}</span>
                </div>
              </div>
            );
          }
          const leftPct = (row.min / axisMax) * 100;
          const widthPct = Math.max(1.5, ((row.max - row.min) / axisMax) * 100);
          const p50Pct = (row.typical / axisMax) * 100;
          const activeVal = row[selectedTier];
          const activeDotPct = (activeVal / axisMax) * 100;
          return (
            <div key={row.slot} className={`st-relic-dist-row${isActiveRow ? ' is-active' : ''}`}>
              <div className="st-relic-dist-row-head">
                <span className="st-relic-dist-label">{row.label}</span>
                {isActiveRow && <span className="st-phys-tag">当前</span>}
              </div>
              <div
                className="st-relic-dist-track"
                role="img"
                aria-label={`${row.label}：中位 ${fmt2(row.typical)} 格，P10 至 P90 为 ${fmt2(row.min)} 至 ${fmt2(row.max)} 格`}
              >
                <div
                  className="st-relic-dist-band"
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
                <div
                  className="st-relic-dist-p50"
                  style={{ left: `${p50Pct}%` }}
                  title={`P50 中位 ${fmt2(row.typical)} 格`}
                />
                {isActiveRow && (
                  <div
                    className="st-relic-dist-dot"
                    style={{ left: `${activeDotPct}%` }}
                    title={`当前档位 ${fmt2(activeVal)} 格`}
                  />
                )}
              </div>
              <div className="st-relic-dist-val">
                <strong className="num nw">{fmt2(row.typical)} 格</strong>
                <span className="st-muted-xs num nw">P10–P90：{fmt2(row.min)}–{fmt2(row.max)} 格</span>
              </div>
            </div>
          );
        })}

        {knownMax > 0 && (
          <div className="st-relic-dist-axis" aria-hidden="true">
            <span className="st-relic-dist-axis-spacer" />
            <div className="st-relic-dist-axis-scale">
              <span className="num nw">0 格</span>
              <span className="num nw">{axisMid} 格</span>
              <span className="num nw">{axisMax} 格</span>
            </div>
            <span className="st-relic-dist-axis-spacer-r" />
          </div>
        )}
      </div>
    </div>
  );
}
