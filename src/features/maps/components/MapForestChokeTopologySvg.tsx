/** 黑森林 1v1-4v4 树海与林间隘口 2D 拓扑图 SVG 渲染器与图外双 KPI 摘要条。 */
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatDetourDelta, formatDetourRatio, formatMapInt, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveDualDistance } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import { FOREST_CANOPY_DOTS, type ForestChokeTopologyLayout } from '../mapForestChokeTopologyLayout';
import type { ForestChokeRouteCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE } from '../mapTopologyShared';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';
import { TopoCardShell, TopoCenterRelics, TopoLabelLayer, TopoScaleBar, TopoSlotNodes } from './MapTopologySvgBase';

interface MapForestChokeTopologySvgProps {
  readonly model: MapPhysicalModel;
  readonly role: MapPlayerRole;
  readonly seed: DistanceTier;
  readonly calibration: MapCalibrationSummary;
  readonly layout: ForestChokeTopologyLayout;
  readonly activeCard: ForestChokeRouteCard | null;
  readonly onSelectRoute: (routeId: MapSpatialRouteId) => void;
}

const SOLO_SELF_CLS = { ring: 'map-bf-solo-self-ring', node: 'map-bf-node-solo-self', text: 'map-bf-node-text-solo-self' };

export function MapForestChokeTopologySvg({ model, role, seed, calibration, layout, activeCard, onSelectRoute }: MapForestChokeTopologySvgProps) {
  const roleZh = model.matchSize === '1v1' ? '1v1' : model.matchSize === '2v2' ? '双边家' : role === 'pocket' ? '内家' : '边家';
  const selfRoleText = model.matchSize === '1v1' ? '基地' : role === 'pocket' ? '内家' : '边家';
  const tierLabels = getQuantileTierLabels(calibration.state);
  const cp = model.chokepointProfile;
  const activeDual = activeCard ? resolveDualDistance(activeCard.primaryRoute.metric) : null;

  const renderSecondaryKpi = () => {
    if (!activeCard) return null;
    if (activeCard.isRelic) {
      return (
        <div className="map-multi-kpi-box map-dual-card is-walkable ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">全图最远圣物可走步距</span>
          <MapDualMetricReadout kind="walkable" metric={activeCard.companionRelicRoute?.metric} seed={seed} calibrationState={calibration.state} compact />
        </div>
      );
    }
    const band = cp ? resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state) : null;
    if (activeCard.isDirectFrontChoke && cp && band) {
      return (
        <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">主隘口最窄格宽</span>
          <div className="map-dual-readout is-compact">
            <div className="map-dual-main-row"><strong className="map-dual-primary num nw">{formatMapTiles1(band.value)} 格</strong><span className="map-dual-span">{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(band.lo)}–{formatMapTiles1(band.hi)} 格</span></span></div>
            <div className="map-dual-sub-row">额外侧道率 <strong className="num nw">{formatMapPercent(cp.extraChannelOccurrenceRatio.ratio)}</strong>（<span className="num nw">{cp.extraChannelOccurrenceRatio.count}/{cp.extraChannelOccurrenceRatio.total}</span>）</div>
          </div>
        </div>
      );
    }
    if (activeCard.isAlly && cp?.allyFlankPocketConnectedRatio) {
      const conn = cp.allyFlankPocketConnectedRatio;
      return (
        <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
          <span className="map-multi-kpi-label ds-field-label">{model.matchSize === '2v2' ? '双边家开局自然连通率' : '边内开局自然连通率'}</span>
          <div className="map-dual-readout is-compact">
            <div className="map-dual-main-row"><strong className="map-dual-primary num nw">{formatMapPercent(conn.ratio)}</strong><span className="map-dual-span num nw">{conn.count}/{conn.total} 对</span></div>
            <div className="map-dual-sub-row">无需砍树开局天然连通己方空地</div>
          </div>
        </div>
      );
    }
    const pVal = activeDual?.primaryRange?.[seed], sVal = activeDual?.straightRange?.[seed];
    const ratioStr = pVal !== undefined && sVal !== undefined ? formatDetourRatio(pVal, sVal) : null;
    const deltaStr = pVal !== undefined && sVal !== undefined ? formatDetourDelta(pVal, sVal) : null;
    return (
      <div className="map-multi-kpi-box map-dual-card is-clearance ds-surface ds-stack-md">
        <span className="map-multi-kpi-label ds-field-label">本路段绕行倍率与增量</span>
        <div className="map-dual-readout is-compact">
          <div className="map-dual-main-row"><strong className="map-dual-primary num nw">{ratioStr ?? '—'}</strong>{deltaStr && <span className="map-dual-span num nw">绕行 {deltaStr}</span>}</div>
          <div className="map-dual-sub-row">{band ? <>前线主隘口参考 <span className="num nw">{formatMapTiles1(band.value)} 格</span></> : '8 邻接加权绕行对照直线下界'}</div>
        </div>
      </div>
    );
  };

  return (
    <TopoCardShell
      headId={`map-bf-topo-head-${model.mapId}`} title="2D 树海与林间隘口拓扑图" pill={<>{roleZh}</>}
      svgRole="group" titleId={`map-bf-topo-title-${model.mapId}-${model.matchSize}`}
      svgTitle={`${model.name} ${model.matchSize} 树海与林间隘口 2D 拓扑图`} mode="forest_choke"
      legendAriaLabel="黑森林拓扑图图例"
      legendItems={[
        { key: 'forest', swatchClass: 'map-bf-swatch-forest', label: '树海分隔（无预建石墙）' },
        { key: 'straight', swatchClass: 'map-bf-swatch-straight', label: '直线欧氏下界（虚线）' },
        { key: 'bfs', swatchClass: 'map-bf-swatch-bfs', label: 'BFS 实际绕行林道（实线）' },
        { key: 'caliper', swatchClass: 'map-bf-swatch-caliper', label: '主隘口最窄处卡尺' },
        { key: 'side', swatchClass: 'map-bf-swatch-side', label: '潜在额外侧道示意' },
        { key: 'nodes', swatchClass: 'map-multi-swatch-self', label: model.matchSize === '1v1' ? '我方 / 敌方空地' : '我方双环 · 队友蓝 · 敌方红（方=边 / 圆=内）' },
        { key: 'relic', swatchClass: 'map-topo-swatch-relic', label: <>中场 <span className="num nw">{model.zones.center.relicCount}</span> 圣物</> },
      ]}
      afterFrame={activeCard ? (
        <div className="map-multi-summary ds-stack-md" data-testid="map-bf-summary">
          <div className="map-multi-summary-head ds-row-wrap-between">
            <span className="map-multi-summary-route ds-inline-wrap">当前聚焦：我方{selfRoleText}<Icon name="arrow-right" className="ic map-wb-inline-ic" /><strong>{activeCard.shortLabelZh}</strong></span>
            <span className={`map-wb-pill ${calibration.state === 'calibrated' ? 'map-wb-pill-link' : 'map-wb-pill-warn'} nw`}>
              {calibration.state === 'calibrated' ? '可通行路径' : '小样本实测'} · <span className="num nw">{formatMapInt(calibration.sampleMatchCount)} 局</span> <span className="num nw">{tierLabels.tierCode[seed]}</span>
            </span>
          </div>
          <div className="map-multi-kpi-grid ds-grid-2">
            <div className="map-multi-kpi-box map-dual-card is-walkable ds-surface ds-stack-md">
              <span className="map-multi-kpi-label ds-field-label">{activeCard.isRelic ? '最近圣物可走步距' : '实际林道步距'}</span>
              <MapDualMetricReadout kind="walkable" metric={activeCard.primaryRoute.metric} seed={seed} calibrationState={calibration.state} compact />
            </div>
            {renderSecondaryKpi()}
          </div>
        </div>
      ) : null}
    >
      <rect x="2" y="2" width={TOPO_VIEWBOX_SIZE - 4} height={TOPO_VIEWBOX_SIZE - 4} rx="10" className="map-bf-forest-bg" />
      {FOREST_CANOPY_DOTS.map((dot, i) => <circle key={`canopy-${i}`} cx={dot.x} cy={dot.y} r={dot.r} className="map-bf-canopy-dot" />)}
      <circle cx={TOPO_VIEWBOX_SIZE / 2} cy={TOPO_VIEWBOX_SIZE / 2} r={38} className="map-bf-clearing map-bf-clearing-center" />
      {layout.slots.map((n) => <circle key={`clear-${n.slotIndex}`} cx={n.tc.x} cy={n.tc.y} r={n.clearingRadiusPx} className="map-bf-clearing" />)}
      {layout.curvedPathD && <path d={layout.curvedPathD} className="map-bf-corridor-band" />}
      {layout.sideChannelPathD && <path d={layout.sideChannelPathD} className="map-bf-side-channel" data-testid="map-bf-side-channel" />}
      {layout.straightLine && <line x1={layout.straightLine.from.x} y1={layout.straightLine.from.y} x2={layout.straightLine.to.x} y2={layout.straightLine.to.y} className="map-bf-straight-line" data-testid="map-bf-straight-line" />}
      {layout.curvedPathD && <path d={layout.curvedPathD} className={`map-bf-route-curve${layout.activeIsRelic ? ' is-relic' : layout.activeIsAlly ? ' is-ally' : ' is-enemy'}`} data-testid="map-bf-active-curve" />}
      {layout.caliper && (
        <g className="map-bf-caliper" data-testid="map-bf-choke-caliper">
          <line x1={layout.caliper.p1.x} y1={layout.caliper.p1.y} x2={layout.caliper.p2.x} y2={layout.caliper.p2.y} />
          <line x1={layout.caliper.tick1a.x} y1={layout.caliper.tick1a.y} x2={layout.caliper.tick1b.x} y2={layout.caliper.tick1b.y} />
          <line x1={layout.caliper.tick2a.x} y1={layout.caliper.tick2a.y} x2={layout.caliper.tick2b.x} y2={layout.caliper.tick2b.y} />
        </g>
      )}
      <TopoCenterRelics relics={layout.relics} relicCount={model.zones.center.relicCount} routeId={layout.relicPrimaryRouteId} active={layout.activeIsRelic} onSelectRoute={onSelectRoute} />
      <TopoSlotNodes slots={layout.slots} soloSelfClass={SOLO_SELF_CLS} onSelectRoute={onSelectRoute} />
      <TopoScaleBar scaleBarPx={layout.scaleBarPx} label={`${layout.scaleBarTiles} 格（比例尺）`} />
      <TopoLabelLayer boxes={layout.labelBoxes} groupClassName="map-multi-label-group" />
    </TopoCardShell>
  );
}
