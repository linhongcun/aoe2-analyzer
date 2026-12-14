/** 空间距离双口径（可通行路径 + 直线下界）共享横轴区间条，不依赖像素估距，兼顾全量分位、小样本与单项缺测。 */
import type { MapCalibrationState } from '../../../domain/mapCalibrationSummary';
import { formatMapTiles1, resolveDualDistance } from '../../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceQuantileSummary, DistanceTier } from '../../../domain/mapModelTypes';

export interface MapDistanceIntervalBarProps {
  readonly routeTitle: string;
  readonly fromZh?: string;
  readonly toZh?: string;
  readonly metric: DistanceMetric | undefined;
  readonly seed: DistanceTier;
  readonly calibrationState: MapCalibrationState;
  readonly sampleMatchCount: number;
  readonly chokeWidthTiles?: number | null;
}

interface BarRowSpec {
  readonly key: 'walkable' | 'straight';
  readonly label: string;
  readonly known: boolean;
  readonly currentVal: number | null;
  readonly quantiles: DistanceQuantileSummary | null;
}

function computeAxisMax(rows: readonly BarRowSpec[]): number {
  let maxVal = 0;
  for (const row of rows) {
    if (!row.known) continue;
    if (row.currentVal !== null && row.currentVal > maxVal) maxVal = row.currentVal;
    if (row.quantiles && row.quantiles.max > maxVal) maxVal = row.quantiles.max;
  }
  if (maxVal <= 0) return 100;
  return Math.max(10, Math.ceil(maxVal / 10) * 10);
}

function pct(val: number, axisMax: number): string {
  const clamped = Math.max(0, Math.min(axisMax, val));
  return `${((clamped / axisMax) * 100).toFixed(2)}%`;
}

export function MapDistanceIntervalBar({
  routeTitle,
  fromZh,
  toZh,
  metric,
  seed,
  calibrationState,
  sampleMatchCount,
  chokeWidthTiles,
}: MapDistanceIntervalBarProps) {
  const dual = resolveDualDistance(metric);
  const isSingleMatch = calibrationState === 'small_sample' && sampleMatchCount === 1;
  const showBand = calibrationState === 'calibrated';

  const hasWalkable = dual.known && dual.mode === 'walkable' && dual.primaryRange !== null;
  const hasStraight = dual.known && dual.straightRange !== null;

  const rows: readonly BarRowSpec[] = [
    {
      key: 'walkable',
      label: '可通行路径',
      known: hasWalkable,
      currentVal: hasWalkable && dual.primaryRange ? dual.primaryRange[seed] : null,
      quantiles: hasWalkable ? dual.primaryQuantiles : null,
    },
    {
      key: 'straight',
      label: '直线下界',
      known: hasStraight,
      currentVal: hasStraight && dual.straightRange ? dual.straightRange[seed] : null,
      quantiles: hasStraight ? dual.straightQuantiles : null,
    },
  ];

  const axisMax = computeAxisMax(rows);
  const endpointText = fromZh && toZh ? `从${fromZh}至${toZh}` : routeTitle;

  return (
    <div className="map-interval-card ds-card" data-testid="map-distance-interval-bar">
      <div className="map-interval-head">
        <div className="map-interval-titles">
          <span className="map-interval-eyebrow">{isSingleMatch ? '单局实测' : '当前路线实测距离'}</span>
          <h4 tabIndex={-1}>{endpointText}</h4>
        </div>
        {typeof chokeWidthTiles === 'number' && Number.isFinite(chokeWidthTiles) && (
          <span className="map-interval-choke" data-testid="map-interval-choke-width">
            主隘口最窄处 <span className="num nw">{formatMapTiles1(chokeWidthTiles)} 格</span> · 量的是通道宽度。
          </span>
        )}
      </div>

      <div className="map-interval-rows">
        {rows.map((row) => (
          <div key={row.key} className={`map-interval-row${row.key === 'walkable' ? ' is-primary' : ' is-secondary'}`}>
            <div className="map-interval-row-head">
              <span className="map-interval-label">{row.label}</span>
              {row.known && row.currentVal !== null ? (
                <span className="map-interval-val">
                  <strong className="num nw">{formatMapTiles1(row.currentVal)} 格</strong>
                  {row.quantiles && !isSingleMatch && (
                    <span className="map-interval-minmax">
                      极值{' '}
                      <span className="num nw">
                        {formatMapTiles1(row.quantiles.min)}–{formatMapTiles1(row.quantiles.max)} 格
                      </span>
                    </span>
                  )}
                </span>
              ) : (
                <span className="map-interval-missing">未核实 · 没有可核实的记录</span>
              )}
            </div>

            {row.known && row.currentVal !== null && (
              <div className="map-interval-track" aria-hidden="true">
                {row.quantiles && (
                  <span
                    className="map-interval-whisker"
                    style={{
                      left: pct(row.quantiles.min, axisMax),
                      width: pct(Math.max(0, row.quantiles.max - row.quantiles.min), axisMax),
                    }}
                  />
                )}
                {showBand && row.quantiles && (
                  <span
                    className="map-interval-band"
                    style={{
                      left: pct(row.quantiles.p10, axisMax),
                      width: pct(Math.max(0, row.quantiles.p90 - row.quantiles.p10), axisMax),
                    }}
                  />
                )}
                {row.quantiles && <span className="map-interval-median" style={{ left: pct(row.quantiles.p50, axisMax) }} />}
                <span className="map-interval-dot" style={{ left: pct(row.currentVal, axisMax) }} />
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="map-interval-legend">
        {showBand ? (
          <>
            横轴 <span className="num nw">0–{axisMax} 格</span>。细线为实测极值范围，色带为 P10–P90，竖线为中位，圆点为当前档。
          </>
        ) : (
          <>
            横轴 <span className="num nw">0–{axisMax} 格</span>。细线为实测最小至最大，竖线为中位，圆点为当前档。
          </>
        )}
      </p>
    </div>
  );
}
