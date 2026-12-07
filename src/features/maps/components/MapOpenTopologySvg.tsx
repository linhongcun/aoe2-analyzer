/** 开放图（1v1）上半双栏区：左卡 2D 开放空间比例拓扑示意 + 右卡开放空间几何速览（Issue 1958）。 */
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { OpenTopologyLayout } from '../mapOpenTopologyLayout';
import { TOPO_VIEWBOX_SIZE, type TopoPoint } from '../mapTopologyLayout';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, TopoScaleBar, TopoTcPair } from './MapTopologySvgBase';

export interface MapOpenTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: OpenTopologyLayout;
  readonly seed: DistanceTier;
  readonly seedLabel: string;
}

function arrowHeadPoints(tip: TopoPoint, from: TopoPoint, size = 7): string {
  const dx = tip.x - from.x,
    dy = tip.y - from.y,
    len = Math.hypot(dx, dy) || 1;
  const bx = tip.x - (dx / len) * size,
    by = tip.y - (dy / len) * size;
  const px = -(dy / len) * (size * 0.55),
    py = (dx / len) * (size * 0.55);
  return `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

export function MapOpenTopologySvg({ model, layout, seed, seedLabel }: MapOpenTopologySvgProps) {
  const tcRange = model.distances.ownTcToEnemyTcTiles?.status === 'known' ? model.distances.ownTcToEnemyTcTiles.range : null;
  const relocRange = model.distances.mainGoldToSecondaryGoldTiles?.status === 'known' ? model.distances.mainGoldToSecondaryGoldTiles.range : null;
  const woodCur = model.distances.siteWoodFromTcTiles.status === 'known' ? model.distances.siteWoodFromTcTiles.range[seed] : null;
  const goldSamplesGroup = model.goldPositionSamples?.matchIds !== undefined ? model.goldPositionSamples : null;
  const forwardCount = goldSamplesGroup ? goldSamplesGroup.samples.filter((s) => s.classification === 'forward').length : 0;
  const backCount = goldSamplesGroup ? goldSamplesGroup.samples.filter((s) => s.classification === 'back').length : 0;
  const relocatePath = `M ${layout.ownMainGold.x.toFixed(1)} ${layout.ownMainGold.y.toFixed(1)} Q ${layout.relocateArcControl.x.toFixed(1)} ${layout.relocateArcControl.y.toFixed(1)} ${layout.ownSecondaryGold.x.toFixed(1)} ${layout.ownSecondaryGold.y.toFixed(1)}`;

  return (
    <div className="map-wb-spatial-grid map-open-spatial-grid" data-testid="map-open-spatial-section">
      <TopoCardShell
        headId={`map-topo-head-${model.mapId}`}
        title="2D 开放空间比例拓扑示意"
        pill={
          <>
            {seedLabel}档 ·{' '}
            <span className="num nw">
              {model.topology.widthTiles}×{model.topology.heightTiles}
            </span>{' '}
            开放地形
          </>
        }
        svgRole="img"
        titleId={`map-open-topo-title-${model.mapId}`}
        svgTitle={`${model.name} ${model.matchSize} 开放空间比例拓扑图`}
        mode="open"
        legendAriaLabel="开放图拓扑图图例"
        legendItems={[
          { key: 'forest', swatchClass: 'map-topo-swatch-forest', label: '零散林团（非封闭）' },
          {
            key: 'gold',
            swatchClass: 'map-topo-swatch-gold',
            label: (
              <>
                主金 / 备金（<span className="num nw">7+4+4</span>）
              </>
            ),
          },
          {
            key: 'stone',
            swatchClass: 'map-topo-swatch-stone',
            label: (
              <>
                主石 / 副石（<span className="num nw">5+4</span>）
              </>
            ),
          },
          { key: 'food', swatchClass: 'map-topo-swatch-food', label: '鹿群与野鸡引猎' },
          {
            key: 'relic',
            swatchClass: 'map-topo-swatch-relic',
            label: (
              <>
                中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
              </>
            ),
          },
          {
            key: 'reloc',
            swatchClass: 'map-open-swatch-reloc',
            label: (
              <>
                主金
                <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                备金直线下界
              </>
            ),
          },
        ]}
      >
        <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-open-terrain-bg" />
        <rect x="20" y="20" width={TOPO_VIEWBOX_SIZE - 40} height={TOPO_VIEWBOX_SIZE - 40} rx="6" className="map-open-bounds-frame" />
        {layout.forestPatches.map((p) => (
          <ellipse
            key={p.id}
            cx={p.cx}
            cy={p.cy}
            rx={p.rx}
            ry={p.ry}
            transform={`rotate(${p.rotateDeg} ${p.cx.toFixed(1)} ${p.cy.toFixed(1)})`}
            className="map-open-forest-patch"
          />
        ))}
        <line
          x1={layout.ownTcEdgeAnchor.x}
          y1={layout.ownTcEdgeAnchor.y}
          x2={layout.enemyTcEdgeAnchor.x}
          y2={layout.enemyTcEdgeAnchor.y}
          className="map-topo-ruler-line"
        />
        <polygon points={arrowHeadPoints(layout.enemyTcEdgeAnchor, layout.ownTcEdgeAnchor)} className="map-open-ruler-arrow" />
        <polygon points={arrowHeadPoints(layout.ownTcEdgeAnchor, layout.enemyTcEdgeAnchor)} className="map-open-ruler-arrow" />
        <path d={relocatePath} className="map-open-relocate-arc" data-topo-entity="reloc-arc" />
        {[layout.ownMainGold, layout.enemyMainGold].map((p, i) => (
          <circle key={`mg-${i}`} cx={p.x} cy={p.y} r="6.5" className="map-topo-res-gold" />
        ))}
        {[layout.ownSecondaryGold, layout.ownThirdGold, layout.enemySecondaryGold].map((p, i) => (
          <circle key={`sg-${i}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-gold" />
        ))}
        {[layout.ownMainStone, layout.ownSecondaryStone, layout.enemyMainStone].map((p, i) => (
          <circle key={`st-${i}`} cx={p.x} cy={p.y} r="5" className="map-topo-res-stone" />
        ))}
        {[layout.ownBerries, ...layout.ownHuntPoints, ...layout.enemyFoodPoints].map((p, i) => (
          <circle key={`fd-${i}`} cx={p.x} cy={p.y} r="4" className="map-topo-res-food" />
        ))}
        {layout.relics.map((p, i) => (
          <path key={`relic-${i}`} d={topoDiamondPath(p, 5.5)} className="map-topo-relic" />
        ))}
        <TopoTcPair ownTc={layout.ownTc} enemyTc={layout.enemyTc} />
        <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格`} />
        <TopoLabelLayer boxes={layout.labelBoxes} />
      </TopoCardShell>

      <section className="map-wb-card map-open-geo-card ds-card ds-stack-md" aria-labelledby="map-open-geo-head" data-testid="map-open-geometry-card">
        <div className="map-wb-card-head ds-row-wrap-between">
          <h5 id="map-open-geo-head" className="map-wb-card-title ds-row-sm ds-title-sm">
            <Icon name="map" className="ic map-wb-head-ic" />
            开放空间几何速览
          </h5>
          <span className="map-wb-pill map-wb-pill-warn nw">3 局 6 出生位 · 直线下界</span>
        </div>
        <p className="note map-open-geo-intro">
          阿拉伯半岛为经典开放陆地地形，开局零预置石墙与城门，仅呈现客观空间几何尺度（单位：格）；下方数值随顶部样本档位（偏近 / 典型 / 偏远）同步刷新。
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
                <span>备用金间距</span>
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
            <strong>零预置石墙与城门：</strong>开局无预置围墙与城门，树林以零散林团分布，主/副矿点处于开放地形。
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
                const isFwd = s.classification === 'forward';
                return (
                  <span key={`${s.matchId}:${s.slot}`} className={`ds-inline-sm map-open-axis-chip ${isFwd ? 'is-forward' : 'is-back'} nw`}>
                    <span className="num nw">
                      {s.slot} {s.axialProjectionTiles > 0 ? `+${s.axialProjectionTiles.toFixed(2)}` : s.axialProjectionTiles.toFixed(2)} 格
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
