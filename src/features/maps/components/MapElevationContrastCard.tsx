/**
 * 四图共享坡地与相对高差实测子卡（Issue 1995，供竞技场 / 阿拉伯 / 黑森林扩展槽复用）。
 * midfieldMaxElevationRange 显式从父级 model.elevationProfile 读取，角色分层指标读 activeElevation。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveRoleProfileSlice } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { resolveQuantileBand } from '../mapWorkbenchFormat';

export interface MapElevationContrastCardProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
}

export function MapElevationContrastCard({ model, role, seed, calibration }: MapElevationContrastCardProps) {
  const elevProfile = model.elevationProfile;
  if (!elevProfile) return null;

  const activeElevation = resolveRoleProfileSlice(elevProfile, role) ?? elevProfile;
  const tierLabels = getQuantileTierLabels(calibration.state);
  const slopeBand = resolveQuantileBand(activeElevation.base15TileSlopeRatio, seed, calibration.state);
  const tcDeficitBand = resolveQuantileBand(activeElevation.tcLocalMaxDeficitTiles, seed, calibration.state);
  const midfieldBand = resolveQuantileBand(elevProfile.midfieldMaxElevationRange, seed, calibration.state);
  const contrast = activeElevation.mainGoldElevationContrast;

  return (
    <article className="map-wb-card map-elev-card ds-card ds-stack-md" data-testid="map-elevation-contrast-card">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="trending-up" className="ic map-wb-head-ic" />
          基地坡地与相对高差实测
        </h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">{tierLabels.tierCode[seed]} 档 · 高程实测</span>
      </div>

      <dl className="map-stat-kv-grid">
        <div className="map-stat-kv-box ds-subcard">
          <dt>基地 15 格不可建坡地</dt>
          <dd className="num nw">{formatMapPercent(slopeBand.value)}</dd>
          <dd className="map-stat-kv-sub">
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapPercent(slopeBand.lo)}–{formatMapPercent(slopeBand.hi)}
            </span>
          </dd>
        </div>
        <div className="map-stat-kv-box ds-subcard">
          <dt>TC 15 格局地最大高差</dt>
          <dd className="num nw">{formatMapTiles1(tcDeficitBand.value)} 级</dd>
          <dd className="map-stat-kv-sub">
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapTiles1(tcDeficitBand.lo)}–{formatMapTiles1(tcDeficitBand.hi)} 级
            </span>
          </dd>
        </div>
        <div className="map-stat-kv-box ds-subcard">
          <dt>中场区域最大高差</dt>
          <dd className="num nw">{formatMapTiles1(midfieldBand.value)} 级</dd>
          <dd className="map-stat-kv-sub">
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapTiles1(midfieldBand.lo)}–{formatMapTiles1(midfieldBand.hi)} 级
            </span>
          </dd>
        </div>
      </dl>

      <div className="map-stat-bar-block ds-stack-md">
        <div className="map-stat-bar-head ds-row-wrap-between">
          <span className="map-wb-label">主金相对周边与朝敌 6 格带高差分布</span>
          <span className="map-stat-denom num nw">{contrast.totalSpawns} 个出生位</span>
        </div>
        <div className="map-ratio-bar" role="img" aria-label={`主金高于周边 ${formatMapPercent(contrast.higherRatio)}、平地持平 ${formatMapPercent(contrast.flatRatio)}、低于周边 ${formatMapPercent(contrast.lowerRatio)}`}>
          <span className="map-ratio-seg is-good" style={{ width: `${(contrast.higherRatio * 100).toFixed(2)}%` }} />
          <span className="map-ratio-seg is-neutral" style={{ width: `${(contrast.flatRatio * 100).toFixed(2)}%` }} />
          <span className="map-ratio-seg is-bad" style={{ width: `${(contrast.lowerRatio * 100).toFixed(2)}%` }} />
        </div>
        <ul className="map-ratio-legend ds-list-reset">
          <li>
            <span className="map-ratio-dot is-good" aria-hidden="true" />
            <span>高于周边</span>
            <strong className="num nw">{formatMapPercent(contrast.higherRatio)}</strong>
            <span className="map-stat-count num nw">
              {contrast.higherCount}/{contrast.totalSpawns}
            </span>
          </li>
          <li>
            <span className="map-ratio-dot is-neutral" aria-hidden="true" />
            <span>平地持平</span>
            <strong className="num nw">{formatMapPercent(contrast.flatRatio)}</strong>
            <span className="map-stat-count num nw">
              {contrast.flatCount}/{contrast.totalSpawns}
            </span>
          </li>
          <li>
            <span className="map-ratio-dot is-bad" aria-hidden="true" />
            <span>低于周边</span>
            <strong className="num nw">{formatMapPercent(contrast.lowerRatio)}</strong>
            <span className="map-stat-count num nw">
              {contrast.lowerCount}/{contrast.totalSpawns}
            </span>
          </li>
        </ul>
      </div>
    </article>
  );
}
