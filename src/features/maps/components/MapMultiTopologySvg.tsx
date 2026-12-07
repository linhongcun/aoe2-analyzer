/**
 * 多人数（2v2 / 3v3 / 4v4）交互式 2D 比例拓扑图 SVG 渲染器、图外双终点摘要条与 6 项图例（Issue 1952）。
 * 根 <svg> 采用 role="group"（非 role="img"）以合法承载内部 role="button" 交互节点（通过 Axe WCAG 2AA）；
 * <title> 严禁含「地图预览」字样。
 */
import type { KeyboardEvent } from 'react';
import type { SpatialRouteTravelTimeResult } from '../../../domain/mapAnalysis';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MultiTopologyLayout } from '../mapMultiTopologyLayout';
import type { SpatialRoutePairCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE, type TopoPoint } from '../mapTopologyLayout';
import { formatNumber, formatSeedLabel } from '../mapWorkbenchFormat';

export interface MapMultiTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly layout: MultiTopologyLayout;
  readonly activeCard: SpatialRoutePairCard | null;
  readonly spatialRouteTravel: SpatialRouteTravelTimeResult | null;
  readonly scoutName: string;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

function pointsAttr(points: readonly TopoPoint[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function diamondPath(p: TopoPoint, r = 5.5): string {
  return `M ${p.x.toFixed(1)} ${(p.y - r).toFixed(1)} L ${(p.x + r).toFixed(1)} ${p.y.toFixed(1)} L ${p.x.toFixed(1)} ${(p.y + r).toFixed(1)} L ${(p.x - r).toFixed(1)} ${p.y.toFixed(1)} Z`;
}

function formatTiles2(value: number): string {
  return value.toFixed(2);
}

function onActivateKey(event: KeyboardEvent<SVGGElement>, action: () => void): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
}

export function MapMultiTopologySvg({ model, role, seed, layout, activeCard, spatialRouteTravel, scoutName, onSelectRoute }: MapMultiTopologySvgProps) {
  const titleId = `map-multi-topo-title-${model.mapId}-${model.matchSize}`;
  const headId = `map-multi-topo-head-${model.mapId}`;
  const roleZh = role === 'pocket' ? '内家' : '边家';
  const seedLabel = formatSeedLabel(seed);
  const scaleRightX = TOPO_VIEWBOX_SIZE - 14;
  const scaleLeftX = scaleRightX - layout.scaleBarPx;
  const scaleY = TOPO_VIEWBOX_SIZE - 18;

  const primaryRange = activeCard?.primaryRoute.metric.status === 'known' ? activeCard.primaryRoute.metric.range : null;
  const secondaryRange = activeCard?.secondaryRoute.metric.status === 'known' ? activeCard.secondaryRoute.metric.range : null;

  const travelOk =
    spatialRouteTravel?.status === 'known' &&
    spatialRouteTravel.travel !== null &&
    spatialRouteTravel.travel.outbound.effectiveSpeed !== null &&
    spatialRouteTravel.travel.gameSeconds !== null &&
    spatialRouteTravel.travel.realSeconds !== null;

  return (
    <section className="map-wb-card map-topo-card ds-card ds-stack-md" aria-labelledby={headId}>
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="compass" className="ic map-wb-head-ic" />
          交互式 2D 比例拓扑图
        </h5>
        <span className="map-wb-pill map-wb-pill-link nw">
          <span className="num nw">{model.matchSize}</span> ·{' '}
          <span className="num nw">
            {model.topology.widthTiles}×{model.topology.heightTiles}
          </span>{' '}
          · {roleZh}
        </span>
      </div>

      <div className="map-topo-frame">
        <svg
          role="group"
          aria-labelledby={titleId}
          viewBox={`0 0 ${TOPO_VIEWBOX_SIZE} ${TOPO_VIEWBOX_SIZE}`}
          preserveAspectRatio="xMidYMid meet"
          className="map-topo-svg"
          data-testid="map-topology-svg"
          data-topo-mode="multi"
        >
          <title id={titleId}>{`${model.name} ${model.matchSize} 比例 2D 拓扑图`}</title>

          {/* 1. 外围林地底图与内圈空地 */}
          <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
          <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={192} className="map-topo-clearing" />
          <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={layout.ringRadiusPx} className="map-multi-ring" />
          <line x1="24" y1={TOPO_VIEWBOX_SIZE / 2} x2={TOPO_VIEWBOX_SIZE - 24} y2={TOPO_VIEWBOX_SIZE / 2} className="map-multi-midline" />

          {/* 2. 各家 5 点石墙弧段与朝向中场城门 */}
          {layout.slots.map((node) => (
            <g key={`wall-${node.slotIndex}`}>
              <polyline points={pointsAttr(node.wallPoints)} className="map-multi-wall" />
              <circle cx={node.gate.x} cy={node.gate.y} r="3.6" className="map-multi-gate" />
            </g>
          ))}

          {/* 3. 当前选中路段连线（圣物路段附加最远圣物虚线） */}
          {layout.farthestRelicLine && (
            <line
              x1={layout.farthestRelicLine.from.x}
              y1={layout.farthestRelicLine.from.y}
              x2={layout.farthestRelicLine.to.x}
              y2={layout.farthestRelicLine.to.y}
              className="map-multi-route-far"
            />
          )}
          {layout.routeLine && (
            <line
              x1={layout.routeLine.from.x}
              y1={layout.routeLine.from.y}
              x2={layout.routeLine.to.x}
              y2={layout.routeLine.to.y}
              className={`map-multi-route-line${layout.activeIsRelic ? ' is-relic' : layout.activeIsAlly ? ' is-ally' : ' is-enemy'}`}
              data-testid="map-multi-active-line"
            />
          )}

          {/* 4. 中场 7 / 8 / 9 件圣物（可点击与键盘选择） */}
          {layout.relicPrimaryRouteId ? (
            <g
              role="button"
              tabIndex={0}
              aria-pressed={layout.activeIsRelic}
              aria-label={`选择中场 ${model.zones.center.relicCount} 件圣物路段`}
              className="map-multi-interactive"
              data-topo-relics="center"
              data-topo-route={layout.relicPrimaryRouteId}
              onClick={() => onSelectRoute(layout.relicPrimaryRouteId!)}
              onKeyDown={(e) => onActivateKey(e, () => onSelectRoute(layout.relicPrimaryRouteId!))}
            >
              <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r="34" fill="transparent" />
              {layout.relics.map((pt, idx) => (
                <path
                  key={`relic-${idx}`}
                  d={diamondPath(pt, layout.activeIsRelic ? 6.2 : 5.4)}
                  className={`map-topo-relic${layout.activeIsRelic ? ' is-selected' : ''}`}
                />
              ))}
            </g>
          ) : (
            <g data-topo-relics="center">
              {layout.relics.map((pt, idx) => (
                <path key={`relic-${idx}`} d={diamondPath(pt, 5.4)} className="map-topo-relic" />
              ))}
            </g>
          )}

          {/* 5. 4 / 6 / 8 家基地节点（四重非纯色编码：形状 + 线型 + 角色字 + 双环） */}
          {layout.slots.map((node) => {
            const isPocket = node.role === 'pocket';
            const nodeCls = node.isSelf
              ? 'map-multi-node-self'
              : node.team === 'self'
                ? `map-multi-node-ally${node.isSelectedTarget ? ' is-selected' : ''}`
                : `map-multi-node-enemy${node.isSelectedTarget ? ' is-selected' : ''}`;
            const textCls = node.isSelf
              ? 'map-multi-node-text-self'
              : node.team === 'self'
                ? `map-multi-node-text-ally${node.isSelectedTarget ? ' is-selected' : ''}`
                : `map-multi-node-text-enemy${node.isSelectedTarget ? ' is-selected' : ''}`;

            const inner = (
              <>
                {node.boundRouteId && <circle cx={node.tc.x} cy={node.tc.y} r="24" fill="transparent" />}
                {node.isSelf &&
                  (isPocket ? (
                    <circle cx={node.tc.x} cy={node.tc.y} r="15.5" className="map-multi-self-ring" />
                  ) : (
                    <rect x={node.tc.x - 14.5} y={node.tc.y - 14.5} width="29" height="29" rx="6" className="map-multi-self-ring" />
                  ))}
                {isPocket ? (
                  <circle cx={node.tc.x} cy={node.tc.y} r="12" className={nodeCls} />
                ) : (
                  <rect x={node.tc.x - 11} y={node.tc.y - 11} width="22" height="22" rx="4" className={nodeCls} />
                )}
                <text x={node.tc.x} y={node.tc.y + 4} textAnchor="middle" className={textCls}>
                  {node.roleChar}
                </text>
              </>
            );

            if (node.boundRouteId) {
              const targetRouteId = node.boundRouteId;
              return (
                <g
                  key={`slot-${node.slotIndex}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={node.isSelectedTarget}
                  aria-label={`查看至${node.shortLabel}路段`}
                  className="map-multi-interactive"
                  data-topo-slot={node.slotIndex}
                  data-topo-route={targetRouteId}
                  onClick={() => onSelectRoute(targetRouteId)}
                  onKeyDown={(e) => onActivateKey(e, () => onSelectRoute(targetRouteId))}
                >
                  {inner}
                </g>
              );
            }
            return (
              <g key={`slot-${node.slotIndex}`} data-topo-slot={node.slotIndex}>
                {inner}
              </g>
            );
          })}

          {/* 6. 右下角 20 格比例标尺 */}
          <g className="map-topo-scale" data-testid="map-topo-scale-bar">
            <line x1={scaleLeftX} y1={scaleY} x2={scaleRightX} y2={scaleY} className="map-topo-scale-line" />
            <line x1={scaleLeftX} y1={scaleY - 4} x2={scaleLeftX} y2={scaleY + 4} className="map-topo-scale-line" />
            <line x1={scaleRightX} y1={scaleY - 4} x2={scaleRightX} y2={scaleY + 4} className="map-topo-scale-line" />
            <text x={scaleLeftX - 6} y={scaleY + 4} textAnchor="end" className="map-topo-scale-text">
              {`${layout.scaleBarTiles} 格（墙半径）`}
            </text>
          </g>

          {/* 7. 顶层防碰撞标牌（不拦截点击事件） */}
          {layout.labelBoxes.map((box) => (
            <g key={box.id} data-topo-label={box.id} className="map-multi-label-group">
              <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="4" className={`map-topo-pill map-topo-pill-${box.tone}`} />
              <text
                x={box.x + box.width / 2}
                y={box.y + box.height / 2 + 4}
                textAnchor="middle"
                className={`map-topo-pill-text map-topo-pill-text-${box.tone}`}
              >
                {box.text}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* 图外相邻双终点摘要条 */}
      {activeCard && primaryRange && secondaryRange && (
        <div className="map-multi-summary ds-stack-md" data-testid="map-multi-summary">
          <div className="map-multi-summary-head ds-row-wrap-between">
            <span className="map-multi-summary-route ds-inline-wrap">
              当前路段：我方{roleZh}
              <Icon name="arrow-right" className="ic map-wb-inline-ic" />
              <strong>{activeCard.shortLabelZh}</strong>
            </span>
            <span className="map-wb-pill map-wb-pill-warn nw">直线下界 · 1 局样本</span>
          </div>

          <div className="map-multi-kpi-grid ds-grid-2">
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物下界' : '至任意墙/门'}</span>
              <span className="map-multi-kpi-val num nw">{formatTiles2(primaryRange[seed])} 格</span>
              <span className="map-multi-kpi-meta ds-muted-xs">
                {seedLabel} · 区间{' '}
                <span className="num nw">
                  {formatTiles2(primaryRange.min)}–{formatTiles2(primaryRange.max)} 格
                </span>
              </span>
            </div>
            <div className="map-multi-kpi-box ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '全图最远圣物下界' : '至城门（门对门）'}</span>
              <span className="map-multi-kpi-val num nw">{formatTiles2(secondaryRange[seed])} 格</span>
              <span className="map-multi-kpi-meta ds-muted-xs">
                {seedLabel} · 区间{' '}
                <span className="num nw">
                  {formatTiles2(secondaryRange.min)}–{formatTiles2(secondaryRange.max)} 格
                </span>
              </span>
            </div>
          </div>

          {travelOk && spatialRouteTravel?.travel && (
            <p className="map-multi-travel-note ds-row-sm" data-testid="map-multi-travel-note">
              <Icon name="footprints" className="ic map-wb-inline-ic" />
              <span>
                理论最快直线参考（{scoutName} <span className="num nw">{formatNumber(spatialRouteTravel.travel.outbound.effectiveSpeed!, 2)} 格/秒</span>
                ，按{activeCard.isRelic ? '最近圣物' : '至任意墙/门'}
                {seedLabel}档）：
                <span className="num nw">{formatNumber(spatialRouteTravel.travel.gameSeconds![seed], 1)} 游戏秒</span> /{' '}
                <span className="num nw">{formatNumber(spatialRouteTravel.travel.realSeconds![seed], 1)} 实时秒</span>
                （理论直线下界，不含绕行）。
              </span>
            </p>
          )}
        </div>
      )}

      {/* 底部 6 项图例 */}
      <ul className="map-topo-legend ds-wrap ds-list-reset ds-text2-xs" aria-label="拓扑图图例">
        <li>
          <span className="map-topo-swatch map-multi-swatch-self" aria-hidden="true" />
          我方基地（双环）
        </li>
        <li>
          <span className="map-topo-swatch map-multi-swatch-ally" aria-hidden="true" />
          己方队友（方=边家 / 圆=内家）
        </li>
        <li>
          <span className="map-topo-swatch map-multi-swatch-enemy" aria-hidden="true" />
          敌方基地（虚框 / 高亮为当前目标）
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-relic" aria-hidden="true" />
          中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
        </li>
        <li>
          <span className="map-topo-swatch map-multi-swatch-route" aria-hidden="true" />
          选中路段（点击图上基地或右侧列表切换）
        </li>
        <li>
          <span className="map-topo-swatch map-multi-swatch-ring" aria-hidden="true" />
          名义出生环半径 <span className="num nw">{formatNumber(layout.ringRadiusTiles, 2)} 格</span>
        </li>
      </ul>
    </section>
  );
}
