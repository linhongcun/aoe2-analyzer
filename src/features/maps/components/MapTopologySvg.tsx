/**
 * 1v1 比例 2D 封闭拓扑图 SVG 渲染器与图例栏（issue 1867）。
 * 全部配色消费 tokens.css 语义变量，SVG 标题严格不含「地图预览」字样以守卫 maps34.spec.ts。
 */
import type { RangeCoverageStatus } from '../../../domain/mapAnalysis';
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { MapOverlayPosition } from '../mapWorkbenchContract';
import { TOPO_VIEWBOX_SIZE, type TopoPoint, type TopologyLayout } from '../mapTopologyLayout';

export interface MapTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: TopologyLayout;
  readonly seedLabel: string;
  readonly posLabel: string;
  readonly pos?: MapOverlayPosition;
}

function pointsAttr(points: readonly TopoPoint[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function diamondPath(p: TopoPoint, r = 5.5): string {
  return `M ${p.x.toFixed(1)} ${(p.y - r).toFixed(1)} L ${(p.x + r).toFixed(1)} ${p.y.toFixed(1)} L ${p.x.toFixed(1)} ${(p.y + r).toFixed(1)} L ${(p.x - r).toFixed(1)} ${p.y.toFixed(1)} Z`;
}

function statusStrokeVar(status: RangeCoverageStatus): string {
  if (status === 'covered') return 'var(--color-good)';
  if (status === 'seedDependent') return 'var(--color-warn)';
  if (status === 'outOfRange') return 'var(--color-bad)';
  return 'var(--color-muted)';
}

const FOREST_RING_POINTS: readonly (readonly [number, number, number])[] = [
  [38, 38, 30],
  [92, 26, 24],
  [26, 92, 24],
  [382, 382, 30],
  [328, 394, 24],
  [394, 328, 24],
  [38, 382, 28],
  [382, 38, 28],
];

export function MapTopologySvg({ model, layout, seedLabel, posLabel, pos }: MapTopologySvgProps) {
  const titleId = `map-topo-title-${model.mapId}`;
  const isOffense = (pos ?? (posLabel === '我方防守位' ? 'defense' : 'offense')) === 'offense';
  const conditionalRange = isOffense && layout.goldpos === 'unknown';
  const rangeBox = layout.labelBoxes.find((box) => box.id === 'range-badge');
  const scaleRightX = TOPO_VIEWBOX_SIZE - 14;
  const scaleLeftX = scaleRightX - layout.scaleBarPx;
  const scaleY = TOPO_VIEWBOX_SIZE - 22;

  return (
    <section className="map-wb-card map-topo-card ds-card ds-stack-md" aria-labelledby={`map-topo-head-${model.mapId}`}>
      <div className="map-wb-card-head ds-row-wrap-between">
        <h5 id={`map-topo-head-${model.mapId}`} className="map-wb-card-title ds-row-sm ds-title-sm">
          <Icon name="compass" className="ic map-wb-head-ic" />
          交互式 2D 比例拓扑图
        </h5>
        <span className="map-wb-pill map-wb-pill-link nw">
          {seedLabel}档位 · {posLabel}
        </span>
      </div>
      <div className="map-topo-frame">
        <svg
          role="img"
          aria-labelledby={titleId}
          viewBox={`0 0 ${TOPO_VIEWBOX_SIZE} ${TOPO_VIEWBOX_SIZE}`}
          preserveAspectRatio="xMidYMid meet"
          className="map-topo-svg"
          data-testid="map-topology-svg"
        >
          <title id={titleId}>{`${model.name} 1v1 比例 2D 拓扑图`}</title>

          {/* 1. 外围与背靠树林底图 */}
          <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-topo-forest-bg" />
          {FOREST_RING_POINTS.map(([cx, cy, r], idx) => (
            <circle key={idx} cx={cx} cy={cy} r={r} className="map-topo-canopy" />
          ))}

          {/* 2. 中场与双方城内空地（西南/东北背靠树林与石墙两翼闭合） */}
          <polygon points="54,282 146,366 366,146 282,54 206,54 54,206" className="map-topo-clearing" />

          {/* 3. 墙外近点矿、敌前线武器厂示意点与中场 5 圣物 */}
          {layout.outerGoldPoints.map((p, idx) => (
            <circle key={`og-${idx}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-gold" />
          ))}
          {layout.outerStonePoints.map((p, idx) => (
            <circle key={`os-${idx}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-stone" />
          ))}
          <rect x={layout.forwardWorkshop.x - 4.5} y={layout.forwardWorkshop.y - 4.5} width="9" height="9" rx="1.5" className="map-topo-workshop" />
          {layout.relics.map((p, idx) => (
            <path key={`relic-${idx}`} d={diamondPath(p, 5.5)} className="map-topo-relic" />
          ))}

          {/* 4. 双方预建石墙与石门 */}
          <polyline points={pointsAttr(layout.ownWallPoints)} className="map-topo-wall" />
          <polyline points={pointsAttr(layout.enemyWallPoints)} className="map-topo-wall" />
          <g transform={`translate(${layout.ownGate.x.toFixed(1)}, ${layout.ownGate.y.toFixed(1)}) rotate(45)`}>
            <rect x="-8" y="-3.5" width="16" height="7" rx="1.5" className="map-topo-gate" />
          </g>
          <g transform={`translate(${layout.enemyGate.x.toFixed(1)}, ${layout.enemyGate.y.toFixed(1)}) rotate(45)`}>
            <rect x="-8" y="-3.5" width="16" height="7" rx="1.5" className="map-topo-gate" />
          </g>

          {/* 5. 双方城镇中心、墙内矿与自然食物 */}
          {[layout.ownMainGold, layout.ownSecondaryGold, layout.enemySecondaryGold].map((p, idx) => (
            <circle key={`ig-${idx}`} cx={p.x} cy={p.y} r="6" className="map-topo-res-gold" />
          ))}
          {layout.goldpos === 'forward' && (
            <circle cx={layout.enemyMainGold.x} cy={layout.enemyMainGold.y} r="6" className="map-topo-res-gold" data-topo-gold="forward" />
          )}
          {layout.goldpos === 'unknown' && (
            <>
              <circle
                cx={layout.enemyMainGold.x}
                cy={layout.enemyMainGold.y}
                r="6"
                className="map-topo-res-gold is-ghost"
                data-topo-gold="unknown-front"
              />
              <circle
                cx={layout.enemyBackGold.x}
                cy={layout.enemyBackGold.y}
                r="6"
                className="map-topo-res-gold is-ghost"
                data-topo-gold="unknown-back"
              />
            </>
          )}
          {layout.goldpos === 'back' && (
            <circle
              cx={layout.enemyBackGold.x}
              cy={layout.enemyBackGold.y}
              r="6"
              className="map-topo-res-gold is-back-sample"
              data-topo-gold="back"
            />
          )}
          {[layout.ownMainStone, layout.enemyMainStone].map((p, idx) => (
            <circle key={`is-${idx}`} cx={p.x} cy={p.y} r="5.5" className="map-topo-res-stone" />
          ))}
          {[...layout.ownFoodPoints, ...layout.enemyFoodPoints].map((p, idx) => (
            <circle key={`fd-${idx}`} cx={p.x} cy={p.y} r="4" className="map-topo-res-food" />
          ))}

          <g data-topo-entity="own-tc">
            <rect x={layout.ownTc.x - 9} y={layout.ownTc.y - 9} width="18" height="18" rx="3" className="map-topo-tc-own" />
            <text x={layout.ownTc.x} y={layout.ownTc.y + 4} textAnchor="middle" className="map-topo-tc-own-text">
              TC
            </text>
          </g>
          <g data-topo-entity="enemy-tc">
            <rect x={layout.enemyTc.x - 9} y={layout.enemyTc.y - 9} width="18" height="18" rx="3" className="map-topo-tc-enemy" />
            <text x={layout.enemyTc.x} y={layout.enemyTc.y + 4} textAnchor="middle" className="map-topo-tc-enemy-text">
              TC
            </text>
          </g>

          {/* 6. 建筑射程覆盖圈与目标状态高亮环 */}
          {layout.activeAnchor && layout.rangeRadiusPx !== null && (
            <g data-testid="map-topo-range-overlay">
              <circle
                cx={layout.activeAnchor.x}
                cy={layout.activeAnchor.y}
                r={layout.rangeRadiusPx}
                className={conditionalRange ? 'map-topo-range-circle is-conditional' : 'map-topo-range-circle'}
              />
              {layout.targetMarkers.map((marker) => (
                <circle
                  key={marker.id}
                  cx={marker.point.x}
                  cy={marker.point.y}
                  r={marker.radiusPx}
                  fill="none"
                  stroke={marker.conditional ? 'var(--color-warn)' : statusStrokeVar(marker.status)}
                  strokeWidth="2.5"
                  strokeDasharray={marker.conditional ? '4 2' : undefined}
                  data-topo-target={marker.id}
                />
              ))}
              <circle cx={layout.activeAnchor.x} cy={layout.activeAnchor.y} r="4.5" className="map-topo-anchor-dot" />
            </g>
          )}

          {/* 7. 双基门距标尺线与右下角 20 格比例尺 */}
          <line x1={layout.ownGate.x} y1={layout.ownGate.y} x2={layout.enemyGate.x} y2={layout.enemyGate.y} className="map-topo-ruler-line" />
          <g className="map-topo-scale" data-testid="map-topo-scale-bar">
            <line x1={scaleLeftX} y1={scaleY} x2={scaleRightX} y2={scaleY} className="map-topo-scale-line" />
            <line x1={scaleLeftX} y1={scaleY - 4} x2={scaleLeftX} y2={scaleY + 4} className="map-topo-scale-line" />
            <line x1={scaleRightX} y1={scaleY - 4} x2={scaleRightX} y2={scaleY + 4} className="map-topo-scale-line" />
            <text x={scaleLeftX - 6} y={scaleY + 4} textAnchor="end" className="map-topo-scale-text">
              {`${layout.scaleBarTiles} 格（墙半径）`}
            </text>
          </g>

          {/* 8 & 9. 射程引线与顶层防重叠标牌 */}
          {layout.rangeLeaderTarget && rangeBox && (
            <line
              x1={layout.rangeLeaderTarget.x}
              y1={layout.rangeLeaderTarget.y}
              x2={rangeBox.x + rangeBox.width / 2}
              y2={rangeBox.y + rangeBox.height / 2}
              className="map-topo-leader"
            />
          )}
          {layout.labelBoxes.map((box) => (
            <g key={box.id} data-topo-label={box.id}>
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

      <ul className="map-topo-legend ds-wrap ds-list-reset ds-text2-xs" aria-label="拓扑图图例">
        <li>
          <span className="map-topo-swatch map-topo-swatch-forest" aria-hidden="true" />
          外围与背靠树林
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-wall" aria-hidden="true" />
          预建石墙与城门
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-gold" aria-hidden="true" />
          主金 / 外金
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-stone" aria-hidden="true" />
          主石 / 外石
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-food" aria-hidden="true" />
          自然食物
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-relic" aria-hidden="true" />
          中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
        </li>
        <li>
          <span className="map-topo-swatch map-topo-swatch-range" aria-hidden="true" />
          建筑射程圈
        </li>
        {layout.goldpos === 'unknown' && (
          <li>
            <span className="map-topo-swatch map-topo-swatch-gold-ghost" aria-hidden="true" />
            敌主金未侦察：前金或背金（虚线）
          </li>
        )}
        {layout.goldpos === 'back' && (
          <li>
            <span className="map-topo-swatch map-topo-swatch-gold-back" aria-hidden="true" />
            背金示意位置，距离待校准
          </li>
        )}
      </ul>
    </section>
  );
}
