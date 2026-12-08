/**
 * 黑森林 1v1-4v4 树海与林间隘口 2D 拓扑图 SVG 渲染器、图外双 KPI 摘要条与 7 项图例（Issue 1997）。
 * 严守无图内图层切换铁律：默认聚焦当前选中路段，同屏绘制直线虚线、弯曲 BFS 实线、主隘口卡尺与极轻无字副道线。
 */
import type { KeyboardEvent } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import {
  formatDetourDelta,
  formatDetourRatio,
  formatMapInt,
  formatMapPercent,
  formatMapTiles1,
  getQuantileTierLabels,
  resolveDualDistance,
} from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { FOREST_CANOPY_DOTS, type ForestChokeTopologyLayout } from '../mapForestChokeTopologyLayout';
import type { ForestChokeRouteCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE } from '../mapTopologyShared';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, topoDiamondPath, TopoLabelLayer, TopoScaleBar } from './MapTopologySvgBase';

interface MapForestChokeTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly layout: ForestChokeTopologyLayout;
  readonly activeCard: ForestChokeRouteCard | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

const onActivateKey = (event: KeyboardEvent<SVGGElement>, action: () => void) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    action();
  }
};

export function MapForestChokeTopologySvg({
  model,
  role,
  seed,
  calibration,
  layout,
  activeCard,
  onSelectRoute,
}: MapForestChokeTopologySvgProps) {
  const roleZh = model.matchSize === '1v1' ? '1v1' : model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const selfRoleText = model.matchSize === '1v1' ? '基地' : role === 'pocket' ? '内家' : '边家';
  const tierLabels = getQuantileTierLabels(calibration.state);
  const cp = model.chokepointProfile;
  const activeDual = activeCard ? resolveDualDistance(activeCard.primaryRoute.metric) : null;

  const renderSecondarySummaryKpi = () => {
    if (!activeCard) return null;
    if (activeCard.isRelic) {
      return (
        <div className="map-multi-kpi-box map-dual-card is-walkable ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">全图最远圣物可走步距</span>
          <MapDualMetricReadout
            kind="walkable"
            metric={activeCard.companionRelicRoute?.metric}
            seed={seed}
            calibrationState={calibration.state}
            compact
          />
        </div>
      );
    }
    if (activeCard.isDirectFrontChoke && cp) {
      const band = resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state);
      return (
        <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">主隘口最窄格宽</span>
          <div className="map-dual-readout is-compact">
            <div className="map-dual-main-row">
              <strong className="map-dual-primary num nw">{formatMapTiles1(band.value)} 格</strong>
              <span className="map-dual-span">
                {tierLabels.spanPrefix}{' '}
                <span className="num nw">
                  {formatMapTiles1(band.lo)}–{formatMapTiles1(band.hi)} 格
                </span>
              </span>
            </div>
            <div className="map-dual-sub-row">
              额外侧道率 <strong className="num nw">{formatMapPercent(cp.extraChannelOccurrenceRatio.ratio)}</strong>（
              <span className="num nw">
                {cp.extraChannelOccurrenceRatio.count}/{cp.extraChannelOccurrenceRatio.total}
              </span>
              ）
            </div>
          </div>
        </div>
      );
    }
    if (activeCard.isAlly && cp?.allyFlankPocketConnectedRatio) {
      const conn = cp.allyFlankPocketConnectedRatio;
      return (
        <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">
            {model.matchSize === '2v2' ? '双边家开局自然连通率' : '边内开局自然连通率'}
          </span>
          <div className="map-dual-readout is-compact">
            <div className="map-dual-main-row">
              <strong className="map-dual-primary num nw">{formatMapPercent(conn.ratio)}</strong>
              <span className="map-dual-span num nw">
                {conn.count}/{conn.total} 对
              </span>
            </div>
            <div className="map-dual-sub-row">无需砍树开局天然连通己方空地</div>
          </div>
        </div>
      );
    }
    const pVal = activeDual?.primaryRange?.[seed];
    const sVal = activeDual?.straightRange?.[seed];
    const ratioStr = pVal !== undefined && sVal !== undefined ? formatDetourRatio(pVal, sVal) : null;
    const deltaStr = pVal !== undefined && sVal !== undefined ? formatDetourDelta(pVal, sVal) : null;
    const mainChokeBand = cp ? resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state) : null;
    return (
      <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
        <span className="map-multi-kpi-label ds-field-label">本路段绕行倍率与增量</span>
        <div className="map-dual-readout is-compact">
          <div className="map-dual-main-row">
            <strong className="map-dual-primary num nw">{ratioStr ?? '—'}</strong>
            {deltaStr && <span className="map-dual-span num nw">绕行 {deltaStr}</span>}
          </div>
          <div className="map-dual-sub-row">
            {mainChokeBand ? (
              <>
                前线主隘口参考 <span className="num nw">{formatMapTiles1(mainChokeBand.value)} 格</span>
              </>
            ) : (
              '8 邻接加权绕行对照直线下界'
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <TopoCardShell
      headId={`map-bf-topo-head-${model.mapId}`}
      title="2D 树海与林间隘口拓扑图"
      pill={
        <>
          <span className="num nw">{model.matchSize}</span> ·{' '}
          <span className="num nw">
            {model.topology.widthTiles}×{model.topology.heightTiles}
          </span>{' '}
          · {roleZh}
        </>
      }
      svgRole="group"
      titleId={`map-bf-topo-title-${model.mapId}-${model.matchSize}`}
      svgTitle={`${model.name} ${model.matchSize} 树海与林间隘口 2D 拓扑图`}
      mode="forest_choke"
      legendAriaLabel="黑森林拓扑图图例"
      legendItems={[
        { key: 'forest', swatchClass: 'map-bf-swatch-forest', label: '树海分隔（无预建石墙）' },
        { key: 'straight', swatchClass: 'map-bf-swatch-straight', label: '直线欧氏下界（虚线）' },
        { key: 'bfs', swatchClass: 'map-bf-swatch-bfs', label: 'BFS 实际绕行林道（实线）' },
        { key: 'caliper', swatchClass: 'map-bf-swatch-caliper', label: '主隘口最窄处卡尺' },
        { key: 'side', swatchClass: 'map-bf-swatch-side', label: '潜在额外侧道示意' },
        { key: 'nodes', swatchClass: 'map-multi-swatch-self', label: model.matchSize === '1v1' ? '我方 / 敌方空地' : '我方双环 · 队友蓝 · 敌方红（方=边 / 圆=内）' },
        {
          key: 'relic',
          swatchClass: 'map-topo-swatch-relic',
          label: (
            <>
              中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物
            </>
          ),
        },
      ]}
      afterFrame={
        activeCard ? (
          <div className="map-multi-summary ds-stack-md" data-testid="map-bf-summary">
            <div className="map-multi-summary-head ds-row-wrap-between">
              <span className="map-multi-summary-route ds-inline-wrap">
                当前聚焦：我方{selfRoleText}
                <Icon name="arrow-right" className="ic map-wb-inline-ic" />
                <strong>{activeCard.shortLabelZh}</strong>
              </span>
              {calibration.state === 'calibrated' ? (
                <span className="map-wb-pill map-wb-pill-link nw">
                  可通行路径 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>{' '}
                  <span className="num nw">{tierLabels.tierCode[seed]}</span>
                </span>
              ) : (
                <span className="map-wb-pill map-wb-pill-warn nw">
                  小样本实测 · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span>{' '}
                  <span className="num nw">{tierLabels.tierCode[seed]}</span>
                </span>
              )}
            </div>
            <div className="map-multi-kpi-grid ds-grid-2">
              <div className="map-multi-kpi-box map-dual-card is-walkable ds-surface ds-stack-md">
                <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物可走步距' : '实际林道步距'}</span>
                <MapDualMetricReadout
                  kind="walkable"
                  metric={activeCard.primaryRoute.metric}
                  seed={seed}
                  calibrationState={calibration.state}
                  compact
                />
              </div>
              {renderSecondarySummaryKpi()}
            </div>
          </div>
        ) : null
      }
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-bf-forest-bg" />
      {FOREST_CANOPY_DOTS.map((dot, idx) => (
        <circle key={`canopy-${idx}`} cx={dot.x} cy={dot.y} r={dot.r} className="map-bf-canopy-dot" />
      ))}
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={38} className="map-bf-clearing map-bf-clearing-center" />
      {layout.slots.map((node) => (
        <circle key={`clear-${node.slotIndex}`} cx={node.tc.x} cy={node.tc.y} r={node.clearingRadiusPx} className="map-bf-clearing" />
      ))}
      {layout.curvedPathD && <path d={layout.curvedPathD} className="map-bf-corridor-band" />}
      {layout.sideChannelPathD && <path d={layout.sideChannelPathD} className="map-bf-side-channel" data-testid="map-bf-side-channel" />}
      {layout.straightLine && (
        <line
          x1={layout.straightLine.from.x}
          y1={layout.straightLine.from.y}
          x2={layout.straightLine.to.x}
          y2={layout.straightLine.to.y}
          className="map-bf-straight-line"
          data-testid="map-bf-straight-line"
        />
      )}
      {layout.curvedPathD && (
        <path
          d={layout.curvedPathD}
          className={`map-bf-route-curve${layout.activeIsRelic ? ' is-relic' : layout.activeIsAlly ? ' is-ally' : ' is-enemy'}`}
          data-testid="map-bf-active-curve"
        />
      )}
      {layout.caliper && (
        <g className="map-bf-caliper" data-testid="map-bf-choke-caliper">
          <line x1={layout.caliper.p1.x} y1={layout.caliper.p1.y} x2={layout.caliper.p2.x} y2={layout.caliper.p2.y} />
          <line x1={layout.caliper.tick1a.x} y1={layout.caliper.tick1a.y} x2={layout.caliper.tick1b.x} y2={layout.caliper.tick1b.y} />
          <line x1={layout.caliper.tick2a.x} y1={layout.caliper.tick2a.y} x2={layout.caliper.tick2b.x} y2={layout.caliper.tick2b.y} />
        </g>
      )}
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
          <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r="36" fill="transparent" />
          {layout.relics.map((pt, i) => (
            <path
              key={`relic-${i}`}
              d={topoDiamondPath(pt, layout.activeIsRelic ? 6.2 : 5.4)}
              className={`map-topo-relic${layout.activeIsRelic ? ' is-selected' : ''}`}
            />
          ))}
        </g>
      ) : (
        <g data-topo-relics="center">
          {layout.relics.map((pt, i) => (
            <path key={`relic-${i}`} d={topoDiamondPath(pt, 5.4)} className="map-topo-relic" />
          ))}
        </g>
      )}
      {layout.slots.map((node) => {
        const isPocket = node.role === 'pocket';
        const isSoloSelf = node.role === 'solo' && node.isSelf;
        const suffix = node.isSelf ? 'self' : `${node.team === 'self' ? 'ally' : 'enemy'}${node.isSelectedTarget ? ' is-selected' : ''}`;
        const shapeCls = isSoloSelf ? 'map-bf-node-solo-self' : `map-multi-node-${suffix}`;
        const textCls = isSoloSelf ? 'map-bf-node-text-solo-self' : `map-multi-node-text-${suffix}`;
        const inner = (
          <>
            {node.boundRouteId && <circle cx={node.tc.x} cy={node.tc.y} r="24" fill="transparent" />}
            {node.isSelf &&
              (isPocket ? (
                <circle cx={node.tc.x} cy={node.tc.y} r="15.5" className="map-multi-self-ring" />
              ) : (
                <rect x={node.tc.x - 14.5} y={node.tc.y - 14.5} width="29" height="29" rx="6" className={isSoloSelf ? 'map-bf-solo-self-ring' : 'map-multi-self-ring'} />
              ))}
            {isPocket ? (
              <circle cx={node.tc.x} cy={node.tc.y} r="12" className={shapeCls} />
            ) : (
              <rect x={node.tc.x - 11} y={node.tc.y - 11} width="22" height="22" rx="4" className={shapeCls} />
            )}
            <text x={node.tc.x} y={node.tc.y + 4} textAnchor="middle" className={textCls}>
              {node.roleChar}
            </text>
          </>
        );
        return node.boundRouteId ? (
          <g
            key={`slot-${node.slotIndex}`}
            role="button"
            tabIndex={0}
            aria-pressed={node.isSelectedTarget}
            aria-label={`查看至${node.shortLabel}路段`}
            className="map-multi-interactive"
            data-topo-slot={node.slotIndex}
            data-topo-route={node.boundRouteId}
            onClick={() => onSelectRoute(node.boundRouteId!)}
            onKeyDown={(e) => onActivateKey(e, () => onSelectRoute(node.boundRouteId!))}
          >
            {inner}
          </g>
        ) : (
          <g key={`slot-${node.slotIndex}`} data-topo-slot={node.slotIndex}>
            {inner}
          </g>
        );
      })}
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（比例尺）`} />
      <TopoLabelLayer boxes={layout.labelBoxes} groupClassName="map-multi-label-group" />
    </TopoCardShell>
  );
}
