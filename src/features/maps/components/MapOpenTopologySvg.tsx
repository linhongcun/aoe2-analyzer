/**
 * 开放图（1v1）上半双栏区：左卡 2D 开放空间比例拓扑示意 + 右卡开放空间几何速览（Issue 1958）。
 * 严守维护者硬边界：零预置石墙、零城门、零射程覆盖圈、SVG <title> 严禁含「地图预览」。
 */
import type { DistanceTier, MapPhysicalModel, OpenMapGoldPositionReferenceGroup } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { OpenTopologyLayout } from '../mapOpenTopologyLayout';
import { TOPO_VIEWBOX_SIZE, type TopoPoint } from '../mapTopologyLayout';

export interface MapOpenTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: OpenTopologyLayout;
  readonly seed: DistanceTier;
  readonly seedLabel: string;
}

function diamondPath(p: TopoPoint, r = 5.5): string {
  return `M ${p.x.toFixed(1)} ${(p.y - r).toFixed(1)} L ${(p.x + r).toFixed(1)} ${p.y.toFixed(1)} L ${p.x.toFixed(1)} ${(p.y + r).toFixed(1)} L ${(p.x - r).toFixed(1)} ${p.y.toFixed(1)} Z`;
}

function arrowHeadPoints(tip: TopoPoint, from: TopoPoint, size = 7): string {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const bx = tip.x - ux * size;
  const by = tip.y - uy * size;
  const px = -uy * (size * 0.55);
  const py = ux * (size * 0.55);
  return `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

function openGoldGroup(model: MapPhysicalModel): OpenMapGoldPositionReferenceGroup | null {
  const g = model.goldPositionSamples;
  return g && g.matchIds !== undefined ? g : null;
}

export function MapOpenTopologySvg({ model, layout, seed, seedLabel }: MapOpenTopologySvgProps) {
  const titleId = `map-open-topo-title-${model.mapId}`;
  const scaleRightX = TOPO_VIEWBOX_SIZE - 14;
  const scaleLeftX = scaleRightX - layout.scaleBarPx;
  const scaleY = TOPO_VIEWBOX_SIZE - 18;

  const tcMetric = model.distances.ownTcToEnemyTcTiles;
  const tcRange = tcMetric?.status === 'known' ? tcMetric.range : null;
  const relocMetric = model.distances.mainGoldToSecondaryGoldTiles;
  const relocRange = relocMetric?.status === 'known' ? relocMetric.range : null;
  const woodMetric = model.distances.siteWoodFromTcTiles;
  const woodCur = woodMetric.status === 'known' ? woodMetric.range[seed] : null;
  const goldSamplesGroup = openGoldGroup(model);
  const forwardCount = goldSamplesGroup ? goldSamplesGroup.samples.filter((s) => s.classification === 'forward').length : 0;
  const backCount = goldSamplesGroup ? goldSamplesGroup.samples.filter((s) => s.classification === 'back').length : 0;

  const relocatePath = `M ${layout.ownMainGold.x.toFixed(1)} ${layout.ownMainGold.y.toFixed(1)} Q ${layout.relocateArcControl.x.toFixed(1)} ${layout.relocateArcControl.y.toFixed(1)} ${layout.ownSecondaryGold.x.toFixed(1)} ${layout.ownSecondaryGold.y.toFixed(1)}`;

  return (
    <div className="map-wb-spatial-grid map-open-spatial-grid" data-testid="map-open-spatial-section">
      {/* 左卡：2D 开放空间比例拓扑示意 */}
      <section className="map-wb-card map-topo-card ds-card ds-stack-md" aria-labelledby={`map-topo-head-${model.mapId}`}>
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 id={`map-topo-head-${model.mapId}`} className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="compass" className="ic map-wb-head-ic" />
            2D 开放空间比例拓扑示意
          </h5>
          <span className="map-wb-pill map-wb-pill-link nw">
            {seedLabel}档 ·{' '}
            <span className="num nw">
              {model.topology.widthTiles}×{model.topology.heightTiles}
            </span>{' '}
            开放地形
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
            data-topo-mode="open"
          >
            <title id={titleId}>{`${model.name} ${model.matchSize} 开放空间比例拓扑图`}</title>

            {/* 1. 开放空地底图与 120×120 边界框 */}
            <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-open-terrain-bg" />
            <rect x="20" y="20" width={TOPO_VIEWBOX_SIZE - 40} height={TOPO_VIEWBOX_SIZE - 40} rx="6" className="map-open-bounds-frame" />

            {/* 2. 零散开放林团（无封闭背林、无预置石墙） */}
            {layout.forestPatches.map((patch) => (
              <ellipse
                key={patch.id}
                cx={patch.cx}
                cy={patch.cy}
                rx={patch.rx}
                ry={patch.ry}
                transform={`rotate(${patch.rotateDeg} ${patch.cx.toFixed(1)} ${patch.cy.toFixed(1)})`}
                className="map-open-forest-patch"
              />
            ))}

            {/* 3. 双 TC 边缘直线下界双向标尺 */}
            <line
              x1={layout.ownTcEdgeAnchor.x}
              y1={layout.ownTcEdgeAnchor.y}
              x2={layout.enemyTcEdgeAnchor.x}
              y2={layout.enemyTcEdgeAnchor.y}
              className="map-topo-ruler-line"
            />
            <polygon points={arrowHeadPoints(layout.enemyTcEdgeAnchor, layout.ownTcEdgeAnchor)} className="map-open-ruler-arrow" />
            <polygon points={arrowHeadPoints(layout.ownTcEdgeAnchor, layout.enemyTcEdgeAnchor)} className="map-open-ruler-arrow" />

            {/* 4. 主金至备用金虚线转矿弧 */}
            <path d={relocatePath} className="map-open-relocate-arc" data-topo-entity="reloc-arc" />

            {/* 5. 矿点、浆果/引猎与中场 5 圣物 */}
            {[layout.ownMainGold, layout.enemyMainGold].map((p, idx) => (
              <circle key={`mg-${idx}`} cx={p.x} cy={p.y} r="6.5" className="map-topo-res-gold" />
            ))}
            {[layout.ownSecondaryGold, layout.ownThirdGold, layout.enemySecondaryGold].map((p, idx) => (
              <circle key={`sg-${idx}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-gold" />
            ))}
            {[layout.ownMainStone, layout.ownSecondaryStone, layout.enemyMainStone].map((p, idx) => (
              <circle key={`st-${idx}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-stone" />
            ))}
            {[layout.ownBerries, ...layout.ownHuntPoints, ...layout.enemyFoodPoints].map((p, idx) => (
              <circle key={`fd-${idx}`} cx={p.x} cy={p.y} r="4" className="map-topo-res-food" />
            ))}
            {layout.relics.map((p, idx) => (
              <path key={`relic-${idx}`} d={diamondPath(p, 5.5)} className="map-topo-relic" />
            ))}

            {/* 6. 双方 4×4 城镇中心 */}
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

            {/* 7. 开放图 20 格标准比例尺 */}
            <g className="map-topo-scale" data-testid="map-topo-scale-bar">
              <line x1={scaleLeftX} y1={scaleY} x2={scaleRightX} y2={scaleY} className="map-topo-scale-line" />
              <line x1={scaleLeftX} y1={scaleY - 4} x2={scaleLeftX} y2={scaleY + 4} className="map-topo-scale-line" />
              <line x1={scaleRightX} y1={scaleY - 4} x2={scaleRightX} y2={scaleY + 4} className="map-topo-scale-line" />
              <text x={scaleLeftX - 6} y={scaleY + 4} textAnchor="end" className="map-topo-scale-text">
                {`${layout.scaleBarTiles} 格`}
              </text>
            </g>

            {/* 8. 顶层防重叠标牌 */}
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

        <ul className="map-topo-legend ds-wrap ds-list-reset ds-text2-xs" aria-label="开放图拓扑图图例">
          <li>
            <span className="map-topo-swatch map-topo-swatch-forest" aria-hidden="true" />
            零散林团（非封闭）
          </li>
          <li>
            <span className="map-topo-swatch map-topo-swatch-gold" aria-hidden="true" />
            主金 / 备金（<span className="num nw">7+4+4</span>）
          </li>
          <li>
            <span className="map-topo-swatch map-topo-swatch-stone" aria-hidden="true" />
            主石 / 副石（<span className="num nw">5+4</span>）
          </li>
          <li>
            <span className="map-topo-swatch map-topo-swatch-food" aria-hidden="true" />
            鹿群与野鸡引猎
          </li>
          <li>
            <span className="map-topo-swatch map-topo-swatch-relic" aria-hidden="true" />
            中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
          </li>
          <li>
            <span className="map-topo-swatch map-open-swatch-reloc" aria-hidden="true" />
            主金
            <Icon name="arrow-right" className="ic map-wb-inline-ic" />
            备金转场下界
          </li>
        </ul>
      </section>

      {/* 右卡：开放空间几何速览 */}
      <section className="map-wb-card map-open-geo-card ds-card ds-stack-md" aria-labelledby="map-open-geo-head" data-testid="map-open-geometry-card">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 id="map-open-geo-head" className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="map" className="ic map-wb-head-ic" />
            开放空间几何速览
          </h5>
          <span className="map-wb-pill map-wb-pill-warn nw">3 局 6 出生位 · 直线下界</span>
        </div>

        <p className="note map-open-geo-intro">
          {model.name}为经典开放地形，开局零预置石墙与城门，不含隔墙射程覆盖判定。下方关键距离随顶部样本档位（偏近 / 典型 / 偏远）同步刷新。
        </p>

        <div className="map-open-kpi-stack ds-stack-md">
          <div className="map-open-kpi-focus">
            <div className="map-open-kpi-label ds-field-label">双方 TC 占地边缘直线下界（{seedLabel}档）</div>
            <div className="map-open-kpi-focus-val num nw">{layout.tcEdgeTiles.toFixed(2)} 格</div>
            <div className="map-open-kpi-meta ds-muted-xs">
              三档区间 <span className="num nw">{tcRange ? `${tcRange.min.toFixed(2)}–${tcRange.max.toFixed(2)} 格` : '66.22–73.00 格'}</span> · 中心距{' '}
              <span className="num nw">71.84 / 72.78 / 77.10 格</span>
            </div>
          </div>

          <div className="map-open-kpi-pair ds-grid-2">
            <div className="map-open-kpi-box ds-subcard">
              <div className="map-open-kpi-label map-open-inline-label ds-field-label ds-inline-wrap">
                <span>主金</span>
                <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                <span>备用金转场</span>
              </div>
              <div className="map-open-kpi-val num nw">{layout.relocateTiles.toFixed(2)} 格</div>
              <div className="map-open-kpi-meta ds-muted-xs">
                区间 <span className="num nw">{relocRange ? `${relocRange.min.toFixed(2)}–${relocRange.max.toFixed(2)} 格` : '20.10–32.14 格'}</span>
              </div>
            </div>

            <div className="map-open-kpi-box ds-subcard">
              <div className="map-open-kpi-label map-open-inline-label ds-field-label ds-inline-wrap">
                <span>TC</span>
                <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                <span>主金 / 最近林缘</span>
              </div>
              <div className="map-open-kpi-val num nw">
                {layout.mainGoldTiles.toFixed(2)} / {woodCur !== null ? woodCur.toFixed(2) : '9.74'} 格
              </div>
              <div className="map-open-kpi-meta ds-muted-xs">
                林缘按 <span className="num nw">≥ 10 格</span>连通木测
              </div>
            </div>
          </div>
        </div>

        <ul className="map-open-facts ds-surface-2 ds-stack-md ds-list-reset ds-text2-xs">
          <li>
            <strong>零预置石墙与城门：</strong>开局无围墙封闭，须主动侦察高地与资源朝向并规划围家布防。
          </li>
          <li>
            <strong>脚本出生环参数：</strong>Arabia.rms {model.rmsAnchor.scriptVersion} 两人极小分支设定出生环半径 <span className="num nw">32–34%</span>。
          </li>
          <li>
            <strong>全图资源守恒核验：</strong>
            <span className="num nw">3 局</span>官方排位录像均核实全图 <span className="num nw">36 块金</span>、<span className="num nw">24 块石</span>与{' '}
            <span className="num nw">12 丛浆果</span>。
          </li>
        </ul>

        {goldSamplesGroup && (
          <div className="map-open-axis-box ds-surface ds-stack-md" data-testid="map-open-gold-axis">
            <div className="map-open-axis-head ds-row-wrap-between">
              <span className="map-open-axis-title">
                <span className="num nw">{goldSamplesGroup.samples.length}</span> 出生位主金前/背轴向参照
              </span>
              <span className="map-wb-pill map-wb-pill-warn nw">非概率 · 待校准</span>
            </div>
            <div className="map-open-axis-chips ds-wrap">
              {goldSamplesGroup.samples.map((s) => {
                const signed = s.axialProjectionTiles > 0 ? `+${s.axialProjectionTiles.toFixed(2)}` : s.axialProjectionTiles.toFixed(2);
                const isFwd = s.classification === 'forward';
                return (
                  <span key={`${s.matchId}:${s.slot}`} className={`ds-inline-sm map-open-axis-chip ${isFwd ? 'is-forward' : 'is-back'} nw`}>
                    <span className="num nw">
                      {s.slot} {signed} 格
                    </span>{' '}
                    {isFwd ? '前' : '背'}
                  </span>
                );
              })}
            </div>
            <p className="note map-open-axis-note">
              <span className="num nw">
                {goldSamplesGroup.sampleMatchCount} 局 {goldSamplesGroup.samples.length} 位
              </span>
              实测{' '}
              <span className="num nw">
                {forwardCount} 前 {backCount} 背
              </span>
              （以己 TC 指向敌 TC 为正向），仅作方向参照，不输出前金概率。
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
