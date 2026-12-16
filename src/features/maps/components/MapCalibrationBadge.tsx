/**
 * 原语 1：四图共享页头三态校准徽章（Issue 1995）。
 * 严禁整钮 nowrap（防止 360px 窄屏溢出），仅短数值原子挂 .num.nw。
 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt } from '../../../domain/mapMetricFormat';
import { Icon } from '../../../shared/ui/Icon';

export interface MapCalibrationBadgeProps {
  readonly summary: MapCalibrationSummary;
  readonly onJumpToProvenance?: () => void;
}

export function MapCalibrationBadge({ summary, onJumpToProvenance }: MapCalibrationBadgeProps) {
  if (summary.state === 'calibrated') {
    return (
      <button
        type="button"
        className="map-cal-badge is-good"
        data-testid="map-wb-calibration-badge"
        data-cal-state="calibrated"
        onClick={onJumpToProvenance}
      >
        <span className="map-cal-badge-main">
          <Icon name="check" className="ic map-wb-pill-ic" />
          <span>
            已由 <span className="num nw">{formatMapInt(summary.sampleMatchCount)} 局</span>{' '}
            <span className="nw">DE {summary.dataBuild}</span> 排位录像校准
          </span>
        </span>
        {onJumpToProvenance && (
          <>
            <span className="map-cal-badge-sep" aria-hidden="true" />
            <span className="map-cal-badge-cta nw">
              溯源
              <Icon name="chevron-down" className="ic map-wb-pill-ic" />
            </span>
          </>
        )}
      </button>
    );
  }

  if (summary.state === 'small_sample') {
    return (
      <button
        type="button"
        className="map-cal-badge is-warn"
        data-testid="map-wb-calibration-badge"
        data-cal-state="small_sample"
        onClick={onJumpToProvenance}
      >
        <span className="map-cal-badge-main">
          <Icon name="triangle-alert" className="ic map-wb-pill-ic" />
          <span>
            <span className="num nw">{formatMapInt(summary.sampleMatchCount)} 局</span> · 未满{' '}
            <span className="num nw">30 局</span>
          </span>
        </span>
        {onJumpToProvenance && (
          <>
            <span className="map-cal-badge-sep" aria-hidden="true" />
            <span className="map-cal-badge-cta nw">
              溯源
              <Icon name="chevron-down" className="ic map-wb-pill-ic" />
            </span>
          </>
        )}
      </button>
    );
  }

  return (
    <span className="map-cal-badge is-neutral" data-testid="map-wb-calibration-badge" data-cal-state="rms_only">
      <span className="map-cal-badge-main">
        <Icon name="info" className="ic map-wb-pill-ic" />
        <span>
          <span className="num nw">0 局</span>实测 · 仅脚本约束
        </span>
      </span>
    </span>
  );
}
