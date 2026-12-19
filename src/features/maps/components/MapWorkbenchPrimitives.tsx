/** 地图物理工作台共享表驱动渲染原语：比例条+图例、KV 读数格、资源账本行、空间面板壳与分位取值助手。 */
import type { ReactNode } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatMapInt, formatMapPercent } from '../../../domain/mapMetricFormat';
import type { DistanceMetric, DistanceQuantileSummary, DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { MapDualMetricReadout, type MapDualReadoutKind } from './MapDualMetricReadout';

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

export interface Spatial1v1Item {
  readonly id: string;
  readonly label: readonly string[];
  readonly kind?: MapDualReadoutKind;
  readonly metric?: DistanceMetric;
  readonly note?: string;
  readonly unknownText?: string;
}

const SPATIAL_KIND_META: Record<MapDualReadoutKind, { cls: string; pillCls: string; icon: IconName; text: string }> = {
  walkable: { cls: 'is-walkable', pillCls: 'map-wb-pill-link', icon: 'footprints', text: '可通行路径' },
  wall_clearance: { cls: 'is-clearance', pillCls: 'map-wb-pill-neutral', icon: 'shield', text: '隔墙净距' },
  straight_only: { cls: 'is-clearance', pillCls: 'map-wb-pill-warn', icon: 'info', text: '直线下界' },
  unknown: { cls: 'is-unknown', pillCls: 'map-wb-pill-neutral', icon: 'info', text: '未采样' },
};

export function MapSpatial1v1PanelShell({
  headId, testId, title, pill, intro, groups, seed, calibrationState, wallThicknessTiles = 0,
}: {
  headId: string; testId: string; title: string; pill: ReactNode; intro: string;
  groups: readonly { readonly title: string; readonly items: readonly Spatial1v1Item[] }[];
  seed: DistanceTier; calibrationState: MapCalibrationSummary['state']; wallThicknessTiles?: number;
}) {
  return (
    <section className="map-wb-card map-spatial1v1-card ds-card ds-stack-md" aria-labelledby={headId} data-testid={testId}>
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="move-horizontal" className="ic map-wb-head-ic" />{title}</h5>
        <span className="map-wb-pill map-wb-pill-link nw">{pill}</span>
      </div>
      <p className="note map-spatial1v1-intro">{intro}</p>
      <div className="map-spatial1v1-groups ds-stack-md">
        {groups.map((group) => (
          <section key={group.title} className="map-spatial1v1-group ds-stack-md" aria-label={group.title}>
            <h6 className="map-spatial1v1-group-title">{group.title}<span className="num nw">（{group.items.length} 项）</span></h6>
            <ul className="map-spatial1v1-list ds-list-reset ds-stack-md">
              {group.items.map((item) => {
                const kind = item.kind ?? 'walkable';
                const km = SPATIAL_KIND_META[kind];
                return (
                  <li key={item.id} className={`map-spatial1v1-item map-dual-card ${km.cls}`} data-spatial-item={item.id}>
                    <div className="map-spatial1v1-item-head ds-row-wrap-between">
                      <span className="map-spatial1v1-label ds-inline-wrap">
                        {item.label.map((part, i) => (
                          <span key={`${part}-${i}`} className="ds-inline-wrap">{i > 0 && <Icon name="arrow-right" className="ic map-wb-inline-ic" />}<span>{part}</span></span>
                        ))}
                      </span>
                      <span className={`map-wb-pill ${km.pillCls} nw`}><Icon name={km.icon} className="ic map-wb-pill-ic" />{km.text}</span>
                    </div>
                    <MapDualMetricReadout
                      kind={kind} metric={item.metric} seed={seed} calibrationState={calibrationState}
                      wallThicknessTiles={kind === 'wall_clearance' ? wallThicknessTiles : 0} unknownText={item.unknownText}
                    />
                    {item.note && <p className="note map-spatial1v1-note">{item.note}</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

export interface RoutePanelCardBase {
  readonly primaryRouteId: MapSpatialRouteId;
  readonly isRelic: boolean;
  readonly shortLabelZh: string;
  readonly relationBadgeZh: string;
  readonly relationTone: string;
}

export function MapRoutesPanelShell<T extends RoutePanelCardBase>({
  headId, testId, icon, title, matchSize, rolePillZh, calibration, intro, beforeList, caveat,
  listAriaLabel, relicCount, cards, activeRouteId, onSelectRoute, renderMetrics,
}: {
  headId: string; testId: string; icon: IconName; title: string; matchSize: string; rolePillZh: string;
  calibration: MapCalibrationSummary; intro: ReactNode; beforeList?: ReactNode; caveat: string | null;
  listAriaLabel: string; relicCount: number; cards: readonly T[]; activeRouteId: MapSpatialRouteId | null;
  onSelectRoute: (routeId: MapSpatialRouteId) => void; renderMetrics: (card: T) => ReactNode;
}) {
  const activeCard = cards.find((c) => c.primaryRouteId === activeRouteId) ?? cards[0] ?? null;
  return (
    <section className="map-wb-card map-spatial-card ds-card ds-stack-md" aria-labelledby={headId} data-testid={testId}>
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name={icon} className="ic map-wb-head-ic" />{title}</h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">
          <span className="num nw">{matchSize}</span> {rolePillZh}
          {calibration.sampleMatchCount > 0 && <> · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>实测</>}
        </span>
      </div>
      <p className="note map-spatial-intro">{intro}</p>
      {beforeList}
      {caveat && (
        <div className="map-wb-notice-bar is-info map-spatial-caveat ds-row" data-testid="map-spatial-role-caveat">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{caveat}</span>
        </div>
      )}
      <div className="map-spatial-route-list ds-stack-md" role="group" aria-label={listAriaLabel}>
        {cards.map((card) => {
          const active = activeCard?.primaryRouteId === card.primaryRouteId;
          return (
            <button
              key={card.primaryRouteId} type="button"
              className={`ds-subcard ds-stack-md map-spatial-route-btn map-dual-card is-walkable${active ? ' is-active' : ''}`}
              aria-pressed={active} data-spatial-route={card.primaryRouteId}
              onClick={() => onSelectRoute(card.primaryRouteId)}
            >
              <span className="map-spatial-route-top ds-row-wrap-between">
                <span className="map-spatial-route-name">{card.isRelic ? `中场圣物（${relicCount} 件）` : card.shortLabelZh}</span>
                <span className={`map-wb-pill map-wb-pill-${card.relationTone} nw`}>{card.relationBadgeZh}</span>
              </span>
              {renderMetrics(card)}
            </button>
          );
        })}
      </div>
    </section>
  );
}
