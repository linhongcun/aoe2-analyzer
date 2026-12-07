/**
 * 2v2 / 3v3 / 4v4 角色空间距离检视面板（Issue 1952）。
 * 100% 消费 mapSpatialUi 派生的主/副双终点配对卡片与逐槽实测明细，与左侧 2D 拓扑图双向同步。
 */
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { extractModelReplayMatchId, getSpatialRoleCaveat, type SpatialRoutePairCard } from '../mapSpatialUi';
import { formatSeedLabel } from '../mapWorkbenchFormat';

export interface MapSpatialRoutesPanelProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly cards: readonly SpatialRoutePairCard[];
  readonly activeRouteId: MapSpatialRouteId | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

function formatTiles2(value: number): string {
  return value.toFixed(2);
}

export function MapSpatialRoutesPanel({ model, role, seed, cards, activeRouteId, onSelectRoute }: MapSpatialRoutesPanelProps) {
  const headId = `map-spatial-routes-head-${model.mapId}`;
  const matchId = extractModelReplayMatchId(model);
  const rolePillZh = model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const caveat = getSpatialRoleCaveat(model.matchSize, role);
  const activeCard = cards.find((c) => c.primaryRouteId === activeRouteId) ?? cards[0] ?? null;
  const seedLabel = formatSeedLabel(seed);

  return (
    <section className="map-wb-card map-spatial-card ds-card ds-stack-md" aria-labelledby={headId} data-testid="map-spatial-routes-panel">
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="move-horizontal" className="ic map-wb-head-ic" />
          角色空间距离检视
        </h5>
        <span className="map-wb-pill map-wb-pill-neutral nw">
          <span className="num nw">{model.matchSize}</span> {rolePillZh}
          {matchId ? (
            <>
              {' '}
              · 对局 <span className="num nw">{matchId}</span>
            </>
          ) : null}
        </span>
      </div>

      <p className="note map-spatial-intro">
        点击任意路段可在左侧拓扑图同步高亮。三档（偏近 / 典型 / 偏远）取本局同角色实测最小 / 中位 / 最大直线下界，非多种子分位、不含绕行。
      </p>

      {caveat && (
        <div className="map-wb-notice-bar is-info map-spatial-caveat ds-row" data-testid="map-spatial-role-caveat">
          <Icon name="info" className="ic map-wb-inline-ic" />
          <span>{caveat}</span>
        </div>
      )}

      <div className="map-spatial-route-list ds-stack-md" role="group" aria-label="角色空间路段列表">
        {cards.map((card) => {
          const active = activeCard?.primaryRouteId === card.primaryRouteId;
          const pRange = card.primaryRoute.metric.status === 'known' ? card.primaryRoute.metric.range : null;
          const sRange = card.secondaryRoute.metric.status === 'known' ? card.secondaryRoute.metric.range : null;
          const title = card.isRelic ? `中场圣物（${model.zones.center.relicCount} 件）` : card.shortLabelZh;
          return (
            <button
              key={card.primaryRouteId}
              type="button"
              className={`ds-subcard ds-stack-md map-spatial-route-btn${active ? ' is-active' : ''}`}
              aria-pressed={active}
              data-spatial-route={card.primaryRouteId}
              onClick={() => onSelectRoute(card.primaryRouteId)}
            >
              <span className="map-spatial-route-top ds-row-wrap-between">
                <span className="map-spatial-route-name">{title}</span>
                <span className={`map-wb-pill map-wb-pill-${card.relationTone} nw`}>{card.relationBadgeZh}</span>
              </span>
              {pRange && sRange && (
                <span className="map-spatial-route-metrics ds-grid-2">
                  <span className="map-spatial-metric-col ds-stack-md">
                    <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '最近圣物' : '至任意墙/门'}</span>
                    <span className="map-spatial-metric-val num nw">{formatTiles2(pRange[seed])} 格</span>
                    <span className="map-spatial-metric-range ds-muted-xs">
                      区间{' '}
                      <span className="num nw">
                        {formatTiles2(pRange.min)}–{formatTiles2(pRange.max)}
                      </span>
                    </span>
                  </span>
                  <span className="map-spatial-metric-col ds-stack-md">
                    <span className="map-spatial-metric-label ds-muted-xs">{card.isRelic ? '最远圣物' : '至城门'}</span>
                    <span className="map-spatial-metric-val num nw">{formatTiles2(sRange[seed])} 格</span>
                    <span className="map-spatial-metric-range ds-muted-xs">
                      区间{' '}
                      <span className="num nw">
                        {formatTiles2(sRange.min)}–{formatTiles2(sRange.max)}
                      </span>
                    </span>
                  </span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeCard && activeCard.samples.length > 0 && (
        <div className="map-spatial-samples ds-stack-md">
          <div className="map-spatial-samples-head ds-row-wrap-between">
            <span className="map-wb-label">
              当前路段逐槽实测（{activeCard.shortLabelZh} · {seedLabel}档高亮）
            </span>
            <span className="map-wb-pill map-wb-pill-neutral nw">
              <span className="num nw">{activeCard.samples.length} 组样本</span>
            </span>
          </div>
          <div className="map-wb-table-wrap" tabIndex={0} aria-label="当前路段逐槽实测表">
            <table className="map-wb-prov-table map-spatial-sample-table" data-testid="map-spatial-sample-table">
              <thead>
                <tr>
                  <th>
                    {activeCard.isRelic ? (
                      '起点槽位'
                    ) : (
                      <span className="map-spatial-th-route ds-inline-wrap">
                        起点
                        <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                        目标槽位
                      </span>
                    )}
                  </th>
                  <th>{activeCard.isRelic ? '最近圣物' : '至任意墙/门'}</th>
                  <th>{activeCard.isRelic ? '最远圣物' : '至城门'}</th>
                </tr>
              </thead>
              <tbody>
                {activeCard.samples.map((sample, idx) => (
                  <tr key={`${sample.fromSlot}-${sample.toSlot}-${idx}`}>
                    <td>
                      {activeCard.isRelic ? (
                        <span className="nw">
                          <span className="num">{sample.fromSlot}</span> {sample.fromRoleShort}
                        </span>
                      ) : (
                        <span className="map-spatial-slot-pair ds-inline-wrap">
                          <span className="nw">
                            <span className="num">{sample.fromSlot}</span> {sample.fromRoleShort}
                          </span>
                          <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                          <span className="nw">
                            <span className="num">{sample.toSlot}</span> {sample.toRoleShort ?? ''}
                            {sample.toSuffixZh}
                          </span>
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="num nw">{formatTiles2(sample.primaryTiles)} 格</span>
                    </td>
                    <td>
                      <span className="num nw">{formatTiles2(sample.secondaryTiles)} 格</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
