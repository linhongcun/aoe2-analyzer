/**
 * 原语 2：四图共享双口径路径 vs 隔墙净距读数块（Issue 1995）。
 * 跨场步行路段以 8 邻接加权可通行路径为主读数并副注直线下界与绕行增量；隔墙净距诚实标纯直线净距。
 */
import type { MapCalibrationState } from '../../../domain/mapCalibrationSummary';
import {
  formatDetourDelta,
  formatDetourRatio,
  formatMapInt,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
} from '../../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceTier } from '../../../domain/mapModelTypes';

export type MapDualReadoutKind = 'walkable' | 'wall_clearance' | 'straight_only' | 'unknown';

export interface MapDualMetricReadoutProps {
  readonly kind: MapDualReadoutKind;
  readonly metric: DistanceMetric | undefined;
  readonly seed: DistanceTier;
  readonly calibrationState: MapCalibrationState;
  readonly wallThicknessTiles?: number;
  readonly compact?: boolean;
  readonly unknownText?: string;
}

export function MapDualMetricReadout({
  kind,
  metric,
  seed,
  calibrationState,
  wallThicknessTiles = 0,
  compact = false,
  unknownText,
}: MapDualMetricReadoutProps) {
  const dual = resolveDualDistance(metric);
  const tierLabels = getQuantileTierLabels(calibrationState);

  if (kind === 'unknown' || !dual.known || !dual.primaryRange) {
    return (
      <div className={`map-dual-readout is-unknown${compact ? ' is-compact' : ''}`}>
        <span className="map-dual-unknown">{unknownText ?? '未采样'}</span>
      </div>
    );
  }

  const p = dual.primaryRange;
  const pVal = p[seed];

  if (kind === 'wall_clearance') {
    const extVal = pVal + wallThicknessTiles;
    const extMin = p.min + wallThicknessTiles;
    const extMax = p.max + wallThicknessTiles;
    return (
      <div className={`map-dual-readout is-clearance${compact ? ' is-compact' : ''}`}>
        <div className="map-dual-main-row">
          <strong className="map-dual-primary num nw">{formatMapTiles1(pVal)} 格</strong>
          <span className="map-dual-span">
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapTiles1(p.min)}–{formatMapTiles1(p.max)} 格
            </span>
          </span>
        </div>
        {wallThicknessTiles > 0 && (
          <div className="map-dual-sub-row">
            隔 <span className="num nw">{formatMapInt(wallThicknessTiles)} 格</span>墙外缘{' '}
            <span className="num nw">{formatMapTiles1(extVal)} 格</span>（
            <span className="num nw">
              {formatMapTiles1(extMin)}–{formatMapTiles1(extMax)} 格
            </span>
            ） · 纯直线净距
          </div>
        )}
      </div>
    );
  }

  if (kind === 'walkable' && dual.mode === 'walkable' && dual.straightRange) {
    const s = dual.straightRange;
    const sVal = s[seed];
    const delta = formatDetourDelta(pVal, sVal);
    const ratio = formatDetourRatio(pVal, sVal);
    return (
      <div className={`map-dual-readout is-walkable${compact ? ' is-compact' : ''}`}>
        <div className="map-dual-main-row">
          <strong className="map-dual-primary num nw">{formatMapTiles1(pVal)} 格</strong>
          <span className="map-dual-span">
            {tierLabels.spanPrefix}{' '}
            <span className="num nw">
              {formatMapTiles1(p.min)}–{formatMapTiles1(p.max)} 格
            </span>
          </span>
        </div>
        <div className="map-dual-sub-row">
          {compact ? (
            <>
              直线 <span className="num nw">{formatMapTiles1(sVal)} 格</span> · <span className="num nw">{delta}</span>
              {ratio && (
                <>
                  {' '}
                  · <span className="num nw">{ratio}</span>
                </>
              )}
            </>
          ) : (
            <>
              直线下界 <span className="num nw">{formatMapTiles1(sVal)} 格</span>（<span className="num nw">{delta}</span>
              {ratio && (
                <>
                  {' '}
                  / <span className="num nw">{ratio}</span>
                </>
              )}
              ）
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`map-dual-readout is-straight${compact ? ' is-compact' : ''}`}>
      <div className="map-dual-main-row">
        <strong className="map-dual-primary num nw">{formatMapTiles1(pVal)} 格</strong>
        <span className="map-dual-span">
          {tierLabels.spanPrefix}{' '}
          <span className="num nw">
            {formatMapTiles1(p.min)}–{formatMapTiles1(p.max)} 格
          </span>
        </span>
      </div>
      <div className="map-dual-sub-row">直线下界（不含绕行）</div>
    </div>
  );
}
