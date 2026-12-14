/** 地图速览与详情共用的沙盘去向卡片：12 个多人档仅查资料，跨档须显式点击「改用 1v1」。 */
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import type { MapCalibrationState } from '../../../domain/mapCalibrationSummary';
import type { DistanceTier, MapHerdPresetId, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { resolveMapSandboxGuidance } from '../mapSandboxMeta';

export interface MapSandboxCardProps {
  readonly mapId: string;
  readonly mapName: string;
  readonly size: MapMatchSize;
  readonly role?: MapPlayerRole;
  readonly route?: MapSpatialRouteId | null;
  readonly seed?: DistanceTier;
  readonly herd?: MapHerdPresetId;
  readonly calibrationState: MapCalibrationState;
  readonly title?: string;
  readonly onBeforeNavigate?: (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => void;
  readonly testIdPrefix?: string;
}

export function MapSandboxCard({
  mapId,
  mapName,
  size,
  role,
  route,
  seed,
  herd,
  calibrationState,
  title = '用沙盘继续研究',
  onBeforeNavigate,
  testIdPrefix = 'map',
}: MapSandboxCardProps) {
  const guidance = resolveMapSandboxGuidance({ mapId, mapName, size, role, route, seed, herd, calibrationState });

  return (
    <section className="map-sandbox-card" aria-label={title} data-testid={`${testIdPrefix}-sandbox-card`}>
      <div className="map-sandbox-card-head">
        <span className="map-sandbox-kicker">
          <Icon name="compass" className="ic" />
          <span>{title}</span>
        </span>
        <span className={`map-sandbox-badge${guidance.actionLabel ? (guidance.isCrossSizeSwitch ? ' is-warn' : ' is-accent') : ''}`}>{guidance.heading}</span>
      </div>
      <p className="map-sandbox-desc">{guidance.description}</p>
      {guidance.href && guidance.actionLabel && (
        <Link
          className={`map-sandbox-cta${guidance.isCrossSizeSwitch ? ' is-secondary' : ''}`}
          to={guidance.href}
          data-testid="map-sandbox-link"
          data-sandbox-kind={guidance.capabilityKind}
          onClick={(event) => onBeforeNavigate?.(event, guidance.href!)}
        >
          <Icon name="compass" className="ic" />
          <span>{guidance.actionLabel}</span>
          <Icon name="arrow-right" className="ic" />
        </Link>
      )}
    </section>
  );
}
