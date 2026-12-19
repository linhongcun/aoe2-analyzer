/** 四图共享坡地与相对高差实测子卡。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveRoleProfileSlice } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import { MapKvGrid, MapRatioBar } from './MapWorkbenchPrimitives';

export interface MapElevationContrastCardProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapElevationContrastCard({ model, role, seed, calibration }: MapElevationContrastCardProps) {
  const elevProfile = model.elevationProfile;
  if (!elevProfile) return null;
  const active = resolveRoleProfileSlice(elevProfile, role) ?? elevProfile;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const slope = resolveQuantileBand(active.base15TileSlopeRatio, seed, calibration.state);
  const tcDef = resolveQuantileBand(active.tcLocalMaxDeficitTiles, seed, calibration.state);
  const mid = resolveQuantileBand(elevProfile.midfieldMaxElevationRange, seed, calibration.state);
  const c = active.mainGoldElevationContrast;

  return (
    <article className="map-wb-card map-elev-card ds-card ds-stack-md" data-testid="map-elevation-contrast-card">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="trending-up" className="ic map-wb-head-ic" />基地坡地与相对高差实测</h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">{tierLabels.tierCode[seed]} 档 · 高程实测</span>
      </div>
      <MapKvGrid
        items={[
          { key: 'slope', label: '基地 15 格不可建坡地', value: formatMapPercent(slope.value), sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapPercent(slope.lo)}–{formatMapPercent(slope.hi)}</span></> },
          { key: 'tc', label: 'TC 15 格局地最大高差', value: `${formatMapTiles1(tcDef.value)} 级`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(tcDef.lo)}–{formatMapTiles1(tcDef.hi)} 级</span></> },
          { key: 'mid', label: '中场区域最大高差', value: `${formatMapTiles1(mid.value)} 级`, sub: <>{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(mid.lo)}–{formatMapTiles1(mid.hi)} 级</span></> },
        ]}
      />
      <div className="map-stat-bar-block ds-stack-md">
        <div className="map-stat-bar-head ds-row-wrap-between">
          <span className="map-wb-label">主金相对周边与朝敌 6 格带高差分布</span>
          <span className="map-stat-denom num nw">{c.totalSpawns} 个出生位</span>
        </div>
        <MapRatioBar
          ariaLabel={`主金高于周边 ${formatMapPercent(c.higherRatio)}、平地持平 ${formatMapPercent(c.flatRatio)}、低于周边 ${formatMapPercent(c.lowerRatio)}`}
          items={[
            { key: 'hi', segClass: 'is-good', label: '高于周边', ratio: c.higherRatio, count: c.higherCount, total: c.totalSpawns },
            { key: 'fl', segClass: 'is-neutral', label: '平地持平', ratio: c.flatRatio, count: c.flatCount, total: c.totalSpawns },
            { key: 'lo', segClass: 'is-bad', label: '低于周边', ratio: c.lowerRatio, count: c.lowerCount, total: c.totalSpawns },
          ]}
        />
      </div>
    </article>
  );
}
