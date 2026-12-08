/** 开放图（1v1）纯左卡 2D 开放空间比例拓扑示意（Issue 1958 / Issue 1996）。 */
import type { MapPhysicalModel } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { OpenTopologyLayout } from '../mapOpenTopologyLayout';
import { TOPO_VIEWBOX_SIZE, type TopoPoint } from '../mapTopologyShared';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, TopoScaleBar, TopoTcPair } from './MapTopologySvgBase';

export interface MapOpenTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly layout: OpenTopologyLayout;
  readonly seedLabel: string;
}

function arrowHeadPoints(tip: TopoPoint, from: TopoPoint, size = 7): string {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const bx = tip.x - (dx / len) * size;
  const by = tip.y - (dy / len) * size;
  const px = -(dy / len) * (size * 0.55);
  const py = (dx / len) * (size * 0.55);
  return `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

export function MapOpenTopologySvg({ model, layout, seedLabel }: MapOpenTopologySvgProps) {
  const relocatePath = `M ${layout.ownMainGold.x.toFixed(1)} ${layout.ownMainGold.y.toFixed(1)} Q ${layout.relocateArcControl.x.toFixed(1)} ${layout.relocateArcControl.y.toFixed(1)} ${layout.ownSecondaryGold.x.toFixed(1)} ${layout.ownSecondaryGold.y.toFixed(1)}`;

  return (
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
        { key: 'elev', swatchClass: 'map-open-swatch-elev', label: '高地起伏等高晕圈示意' },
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
              备金可通行转矿
            </>
          ),
        },
      ]}
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-open-terrain-bg" />
      <rect x="20" y="20" width={TOPO_VIEWBOX_SIZE - 40} height={TOPO_VIEWBOX_SIZE - 40} rx="6" className="map-open-bounds-frame" />
      {layout.elevationHalos.map((h) => (
        <g key={h.id} transform={`rotate(${h.rotateDeg} ${h.cx.toFixed(1)} ${h.cy.toFixed(1)})`}>
          <ellipse cx={h.cx} cy={h.cy} rx={h.rx} ry={h.ry} className="map-open-elev-halo" />
          <ellipse cx={h.cx} cy={h.cy} rx={h.rx * 0.62} ry={h.ry * 0.62} className="map-open-elev-ring" />
        </g>
      ))}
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
  );
}
