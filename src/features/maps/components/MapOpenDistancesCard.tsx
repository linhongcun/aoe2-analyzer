/** 阿拉伯半岛 1v1 本侧纯空间几何距离表（Issue 1988）。 */
import type { DistanceMetric, DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { formatSeedLabel } from '../mapWorkbenchFormat';

export interface MapOpenDistancesCardProps {
  readonly model: MapPhysicalModel;
  readonly seed: DistanceTier;
}

function fmt(value: number): string {
  return value.toFixed(2);
}

function triplet(metric: DistanceMetric | undefined, seed: DistanceTier): { current: string; range: string } | null {
  if (!metric || metric.status !== 'known') return null;
  return {
    current: `${fmt(metric.range[seed])} 格`,
    range: `${fmt(metric.range.min)} / ${fmt(metric.range.typical)} / ${fmt(metric.range.max)} 格`,
  };
}

export function MapOpenDistancesCard({ model, seed }: MapOpenDistancesCardProps) {
  const seedLabel = formatSeedLabel(seed);
  const d = model.distances;
  const inside = model.zones.inside;
  const outside = model.zones.outsideNear;
  const rows = [
    {
      id: 'main-gold',
      label: `主金（${inside.gold.clusters[0]?.tiles ?? 7} 块）`,
      metric: d.siteGoldFromTcTiles,
      script: `≥ ${inside.gold.clusters[0]?.requestedRadiusFromPlayer.min ?? 12} 格`,
    },
    {
      id: 'secondary-gold',
      label: `备用金（近 ${outside.gold.clusters.find((c) => c.id === 'secondary_gold')?.tiles ?? 4} 块）`,
      metric: d.secondaryGoldFromTcTiles,
      script: `≥ ${outside.gold.clusters.find((c) => c.id === 'secondary_gold')?.requestedRadiusFromPlayer.min ?? 22} 格（三金 ≥ ${outside.gold.clusters.find((c) => c.id === 'third_gold')?.requestedRadiusFromPlayer.min ?? 28}）`,
    },
    { id: 'relocate-gold', label: 'reloc', metric: d.mainGoldToSecondaryGoldTiles, script: '无固定脚本值' },
    {
      id: 'main-stone',
      label: `主石（${inside.stone.clusters[0]?.tiles ?? 5} 块）`,
      metric: d.siteStoneFromTcTiles,
      script: `≥ ${inside.stone.clusters[0]?.requestedRadiusFromPlayer.min ?? 16} 格（副石 ≥ ${outside.stone.clusters[0]?.requestedRadiusFromPlayer.min ?? 22}）`,
    },
    {
      id: 'berries',
      label: `主浆果（${inside.naturalFood.berries.count.typical} 丛）`,
      metric: d.siteBerriesFromTcTiles,
      script: '≥ 12 格',
    },
    { id: 'wood', label: '最近连通林缘（≥ 10 格木）', metric: d.siteWoodFromTcTiles, script: '无固定脚本值' },
    { id: 'boar', label: `大型引猎（${inside.naturalFood.boar.count.typical} 头）`, metric: d.siteBoarFromTcTiles, script: '≥ 18 格' },
  ] as const;

  return (
    <section className="map-wb-section" aria-labelledby="map-open-distances-head" data-testid="map-open-distances-card">
      <div className="map-wb-section-head ds-row-wrap-between">
        <h4 id="map-open-distances-head" className="map-wb-section-title ds-row">
          <span className="ds-diamond" aria-hidden="true" />
          本侧纯空间几何距离表（7 项）
        </h4>
        <span className="map-wb-pill map-wb-pill-warn nw">直线下界 · 3 局 6 出生位实测</span>
      </div>
      <div className="map-wb-card ds-card ds-stack-md">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="move-horizontal" className="ic map-wb-head-ic" />
            TC 边缘与矿/林/食物几何测距（单位：格）
          </h5>
          <span className="map-wb-pill map-wb-pill-neutral nw">实测下界 vs 脚本最小距</span>
        </div>
        <div className="map-wb-table-wrap" tabIndex={0} aria-label="本侧纯空间几何距离表（7 项）">
          <table className="map-wb-prov-table map-open-sticky-table" data-testid="map-open-distances-table">
            <thead>
              <tr>
                <th>测距对象</th>
                <th>当前档（{seedLabel}）</th>
                <th>三档区间（近 / 典 / 远）</th>
                <th>RMS 脚本最小距</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const value = triplet(row.metric, seed);
                return (
                  <tr key={row.id} data-distance-row={row.id}>
                    <td>
                      {row.id === 'relocate-gold' ? (
                        <span className="map-open-inline-label ds-inline-wrap">
                          <span>主金</span>
                          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                          <span>备用金</span>
                        </span>
                      ) : (
                        row.label
                      )}
                    </td>
                    <td>
                      <span className="num nw">{value?.current ?? '待校准'}</span>
                    </td>
                    <td>
                      <span className="num nw">{value?.range ?? '待校准'}</span>
                    </td>
                    <td>
                      <span className="num nw">{row.script}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
