/** 地图物理工作台共享表驱动渲染原语：比例条+图例、KV 读数格、资源账本行与分位取值助手。 */
import type { ReactNode } from 'react';
import { formatMapPercent } from '../../../domain/mapMetricFormat';
import type { DistanceQuantileSummary, DistanceTier, MapPhysicalModel, MapPlayerRole } from '../../../domain/mapModelTypes';

export const pickQuantile = (q: DistanceQuantileSummary, seed: DistanceTier): number =>
  seed === 'min' ? q.p10 : seed === 'max' ? q.p90 : q.p50;

export function formatMapRoleZh(model: MapPhysicalModel, role: MapPlayerRole): string {
  if ((model.teamLayout.spawnLayoutKind ?? 'ring_team_positions') === 'scattered_nomad') return `${model.matchSize} 全岛散民`;
  if (model.matchSize === '1v1') return '1v1';
  if (model.matchSize === '2v2') return '2v2 双边家';
  return role === 'pocket' ? `${model.matchSize} 内家` : `${model.matchSize} 边家`;
}

export interface RatioSegmentItem {
  readonly key: string;
  readonly segClass: string;
  readonly dotClass?: string;
  readonly label: ReactNode;
  readonly ratio: number;
  readonly count?: number;
  readonly total?: number;
}

export function MapRatioBar({
  ariaLabel,
  items,
  legendClass = 'map-ratio-legend',
  legendTestId,
  showLegend = true,
  countUnit,
}: {
  readonly ariaLabel: string;
  readonly items: readonly RatioSegmentItem[];
  readonly legendClass?: string;
  readonly legendTestId?: string;
  readonly showLegend?: boolean;
  readonly countUnit?: string;
}) {
  return (
    <>
      <div className="map-ratio-bar" role="img" aria-label={ariaLabel}>
        {items.map((it) => (
          <span key={it.key} className={`map-ratio-seg ${it.segClass}`} style={{ width: `${(it.ratio * 100).toFixed(2)}%` }} />
        ))}
      </div>
      {showLegend && (
        <ul className={`${legendClass} ds-list-reset`} data-testid={legendTestId}>
          {items.map((it) => (
            <li key={it.key}>
              <span className={`map-ratio-dot ${it.dotClass ?? it.segClass}`} aria-hidden="true" />
              <span>{it.label}</span>
              <strong className="num nw">{formatMapPercent(it.ratio)}</strong>
              {it.count !== undefined && it.total !== undefined && (
                <span className="map-stat-count num nw">
                  {it.count}/{it.total}
                  {countUnit ? ` ${countUnit}` : ''}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export interface KvItem {
  readonly key: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly sub?: ReactNode;
}

export function MapKvGrid({
  items,
  className = 'map-stat-kv-grid',
  boxClass = 'ds-subcard',
}: {
  readonly items: readonly KvItem[];
  readonly className?: string;
  readonly boxClass?: string;
}) {
  return (
    <dl className={className}>
      {items.map((it) => (
        <div key={it.key} className={`map-stat-kv-box ${boxClass}`}>
          <dt>{it.label}</dt>
          <dd className="num nw">{it.value}</dd>
          {it.sub && <dd className="map-stat-kv-sub">{it.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface ZoneDlRow {
  readonly key: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
  readonly block?: boolean;
  readonly className?: string;
  readonly testId?: string;
  readonly dtClassName?: string;
}

export function MapZoneDl({ rows }: { readonly rows: readonly (ZoneDlRow | false | null | undefined)[] }) {
  return (
    <dl className="map-zone-dl ds-stack-md">
      {rows.map((row) =>
        row ? (
          <div key={row.key} className={row.className ?? (row.block ? 'map-zone-dl-block' : undefined)} data-testid={row.testId}>
            <dt className={row.dtClassName}>{row.label}</dt>
            <dd className={row.block ? 'map-zone-dl-note' : undefined}>{row.value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
