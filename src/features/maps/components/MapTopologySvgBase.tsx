/** 地图 2D 拓扑 SVG 渲染器共享图元：比例尺、防重叠标牌、TC 图标、圣物簇、交互式玩家槽位、图例、摘要壳与卡片容器。 */
import type { KeyboardEvent, ReactNode } from 'react';
import type { MapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { formatDetourDelta, formatDetourRatio, formatMapPercent, formatMapTiles1, getQuantileTierLabels, resolveDualDistance } from '../../../domain/mapMetricFormat';
import type { DistanceTier, MapPhysicalModel, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { Icon } from '../../../shared/ui/Icon';
import type { ForestChokeRouteCard } from '../mapSpatialUi';
import { TOPO_VIEWBOX_SIZE, type TopoLabelBox, type TopoPoint } from '../mapTopologyShared';
import { resolveQuantileBand } from '../mapWorkbenchFormat';
import { MapDualMetricReadout } from './MapDualMetricReadout';

export const topoPointsAttr = (points: readonly TopoPoint[]): string => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

export const topoDiamondPath = (p: TopoPoint, r = 5.5): string =>
  `M ${p.x.toFixed(1)} ${(p.y - r).toFixed(1)} L ${(p.x + r).toFixed(1)} ${p.y.toFixed(1)} L ${p.x.toFixed(1)} ${(p.y + r).toFixed(1)} L ${(p.x - r).toFixed(1)} ${p.y.toFixed(1)} Z`;

export function topoArrowHeadPoints(tip: TopoPoint, from: TopoPoint, size = 7.5, widthRatio = 0.52): string {
  const dx = tip.x - from.x, dy = tip.y - from.y, len = Math.hypot(dx, dy) || 1;
  const bx = tip.x - (dx / len) * size, by = tip.y - (dy / len) * size;
  const px = -(dy / len) * (size * widthRatio), py = (dx / len) * (size * widthRatio);
  return `${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(bx + px).toFixed(1)},${(by + py).toFixed(1)} ${(bx - px).toFixed(1)},${(by - py).toFixed(1)}`;
}

export function TopoTcPair({ ownTc, enemyTc }: { ownTc: TopoPoint; enemyTc: TopoPoint }) {
  return (
    <>
      {([['own-tc', ownTc, 'map-topo-tc-own', 'map-topo-tc-own-text'], ['enemy-tc', enemyTc, 'map-topo-tc-enemy', 'map-topo-tc-enemy-text']] as const).map(([entity, pt, boxCls, txtCls]) => (
        <g key={entity} data-topo-entity={entity}>
          <rect x={pt.x - 9} y={pt.y - 9} width="18" height="18" rx="3" className={boxCls} />
          <text x={pt.x} y={pt.y + 4} textAnchor="middle" className={txtCls}>TC</text>
        </g>
      ))}
    </>
  );
}

export function TopoScaleBar({ scaleBarPx, label, yOffset = 18 }: { scaleBarPx: number; label: string; yOffset?: number }) {
  const rightX = TOPO_VIEWBOX_SIZE - 14, leftX = rightX - scaleBarPx, y = TOPO_VIEWBOX_SIZE - yOffset;
  return (
    <g className="map-topo-scale" data-testid="map-topo-scale-bar">
      <line x1={leftX} y1={y} x2={rightX} y2={y} className="map-topo-scale-line" />
      <line x1={leftX} y1={y - 4} x2={leftX} y2={y + 4} className="map-topo-scale-line" />
      <line x1={rightX} y1={y - 4} x2={rightX} y2={y + 4} className="map-topo-scale-line" />
      <text x={leftX - 6} y={y + 4} textAnchor="end" className="map-topo-scale-text">{label}</text>
    </g>
  );
}

export function TopoLabelLayer({ boxes, groupClassName }: { boxes: readonly TopoLabelBox[]; groupClassName?: string }) {
  return (
    <>
      {boxes.map((box) => (
        <g key={box.id} data-topo-label={box.id} className={groupClassName}>
          <rect x={box.x} y={box.y} width={box.width} height={box.height} rx="4" className={`map-topo-pill map-topo-pill-${box.tone}`} />
          <text x={box.x + box.width / 2} y={box.y + box.height / 2 + 4} textAnchor="middle" className={`map-topo-pill-text map-topo-pill-text-${box.tone}`}>{box.text}</text>
        </g>
      ))}
    </>
  );
}

export interface TopoInteractiveSlotLike {
  readonly slotIndex: number;
  readonly role: 'flank' | 'pocket' | 'solo';
  readonly team: 'self' | 'enemy';
  readonly isSelf: boolean;
  readonly isSelectedTarget: boolean;
  readonly tc: TopoPoint;
  readonly roleChar: string;
  readonly shortLabel: string;
  readonly boundRouteId: MapSpatialRouteId | null;
}

const defaultActivateKey = (e: KeyboardEvent<SVGGElement>, fn: () => void) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export function TopoCenterRelics({
  relics, relicCount, routeId, active, interactiveClass = 'map-multi-interactive', onSelectRoute, onKeyDown,
}: {
  relics: readonly TopoPoint[];
  relicCount: number;
  routeId: MapSpatialRouteId | null;
  active: boolean;
  interactiveClass?: string;
  onSelectRoute: (routeId: MapSpatialRouteId) => void;
  onKeyDown?: (e: KeyboardEvent<SVGGElement>, routeId: MapSpatialRouteId) => void;
}) {
  const diamonds = relics.map((pt, i) => (
    <path key={`relic-${i}`} d={topoDiamondPath(pt, active ? 6.2 : 5.4)} className={`map-topo-relic${active ? ' is-selected' : ''}`} />
  ));
  if (!routeId) return <g data-topo-relics="center">{diamonds}</g>;
  return (
    <g
      role="button" tabIndex={0} aria-pressed={active} aria-label={`选择中场 ${relicCount} 件圣物路段`}
      className={interactiveClass} data-topo-relics="center" data-topo-route={routeId}
      onClick={() => onSelectRoute(routeId)}
      onKeyDown={(e) => (onKeyDown ? onKeyDown(e, routeId) : defaultActivateKey(e, () => onSelectRoute(routeId)))}
    >
      <rect x={TOPO_VIEWBOX_SIZE / 2 - 34} y={TOPO_VIEWBOX_SIZE / 2 - 34} width="68" height="68" fill="transparent" />
      {diamonds}
    </g>
  );
}

export function TopoSlotNodes({
  slots, interactiveClass = 'map-multi-interactive', soloSelfClass, ariaSuffix = '路段', onSelectRoute, onKeyDown,
}: {
  slots: readonly TopoInteractiveSlotLike[];
  interactiveClass?: string;
  soloSelfClass?: { ring: string; node: string; text: string };
  ariaSuffix?: string;
  onSelectRoute: (routeId: MapSpatialRouteId) => void;
  onKeyDown?: (e: KeyboardEvent<SVGGElement>, routeId: MapSpatialRouteId) => void;
}) {
  return (
    <>
      {slots.map((node) => {
        const isPocket = node.role === 'pocket';
        const isSoloSelf = Boolean(soloSelfClass && node.role === 'solo' && node.isSelf);
        const suffix = node.isSelf ? 'self' : `${node.team === 'self' ? 'ally' : 'enemy'}${node.isSelectedTarget ? ' is-selected' : ''}`;
        const shapeCls = isSoloSelf ? soloSelfClass!.node : `map-multi-node-${suffix}`;
        const textCls = isSoloSelf ? soloSelfClass!.text : `map-multi-node-text-${suffix}`;
        const inner = (
          <>
            {node.boundRouteId && <rect x={node.tc.x - 32} y={node.tc.y - 32} width="64" height="64" fill="transparent" />}
            {node.isSelf && (isPocket
              ? <circle cx={node.tc.x} cy={node.tc.y} r="15.5" className="map-multi-self-ring" />
              : <rect x={node.tc.x - 14.5} y={node.tc.y - 14.5} width="29" height="29" rx="6" className={isSoloSelf ? soloSelfClass!.ring : 'map-multi-self-ring'} />)}
            {isPocket
              ? <circle cx={node.tc.x} cy={node.tc.y} r="12" className={shapeCls} />
              : <rect x={node.tc.x - 11} y={node.tc.y - 11} width="22" height="22" rx="4" className={shapeCls} />}
            <text x={node.tc.x} y={node.tc.y + 4} textAnchor="middle" className={textCls}>{node.roleChar}</text>
          </>
        );
        return node.boundRouteId ? (
          <g
            key={`slot-${node.slotIndex}`} role="button" tabIndex={0} aria-pressed={node.isSelectedTarget}
            aria-label={`查看至${node.shortLabel}${ariaSuffix}`} className={interactiveClass}
            data-topo-slot={node.slotIndex} data-topo-route={node.boundRouteId}
            onClick={() => onSelectRoute(node.boundRouteId!)}
            onKeyDown={(e) => (onKeyDown ? onKeyDown(e, node.boundRouteId!) : defaultActivateKey(e, () => onSelectRoute(node.boundRouteId!)))}
          >
            {inner}
          </g>
        ) : <g key={`slot-${node.slotIndex}`} data-topo-slot={node.slotIndex}>{inner}</g>;
      })}
    </>
  );
}

export function TopoCardShell({
  headId, title, pill, svgRole, titleId, svgTitle, mode, legendAriaLabel, legendItems, afterFrame, children,
}: {
  headId: string; title: string; pill: ReactNode; svgRole: 'img' | 'group'; titleId: string; svgTitle: string;
  mode?: 'open' | 'multi' | 'open-team' | 'forest_choke' | 'nomad';
  legendAriaLabel: string; legendItems: readonly { key: string; swatchClass: string; label: ReactNode }[];
  afterFrame?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="map-wb-card map-topo-card ds-card ds-stack-md" aria-labelledby={headId}>
      <div className="map-wb-card-head ds-row-wrap-between">
        <h4 id={headId} className="map-wb-card-title ds-row-sm ds-title-sm"><Icon name="compass" className="ic map-wb-head-ic" />{title}</h4>
        <span className="map-wb-pill map-wb-pill-link nw">{pill}</span>
      </div>
      <div className="map-topo-frame">
        <svg role={svgRole} aria-labelledby={titleId} viewBox={`0 0 ${TOPO_VIEWBOX_SIZE} ${TOPO_VIEWBOX_SIZE}`} preserveAspectRatio="xMidYMid meet" className="map-topo-svg" data-testid="map-topology-svg" data-topo-mode={mode}>
          <title id={titleId}>{svgTitle}</title>
          {children}
        </svg>
      </div>
      <p className="note map-topo-figure-note">按模型绘制，位置仅作示意。距离请看实测读数。</p>
      {afterFrame}
      <ul className="map-topo-legend ds-wrap ds-list-reset ds-text2-xs" aria-label={legendAriaLabel}>
        {legendItems.map((item) => <li key={item.key}><span className={`map-topo-swatch ${item.swatchClass}`} aria-hidden="true" />{item.label}</li>)}
      </ul>
    </section>
  );
}

export function TopoRouteSummaryShell({
  testId, routePrefix, targetLabel, statusPill, children,
}: {
  testId: string; routePrefix: string; targetLabel: string; statusPill: ReactNode; children: ReactNode;
}) {
  return (
    <div className="map-multi-summary ds-stack-md" data-testid={testId}>
      <div className="map-multi-summary-head ds-row-wrap-between">
        <span className="map-multi-summary-route ds-inline-wrap">
          {routePrefix}<Icon name="arrow-right" className="ic map-wb-inline-ic" /><strong>{targetLabel}</strong>
        </span>
        {statusPill}
      </div>
      <div className="map-multi-kpi-grid ds-grid-2">{children}</div>
    </div>
  );
}

export function ForestChokeSecondaryKpi({
  model, card, seed, calibration, variant,
}: {
  model: MapPhysicalModel; card: ForestChokeRouteCard; seed: DistanceTier; calibration: MapCalibrationSummary; variant: 'summary' | 'panel';
}) {
  const tierLabels = getQuantileTierLabels(calibration.state);
  const cp = model.chokepointProfile;
  const isSummary = variant === 'summary';
  const wrap = (label: string, body: ReactNode, extraCls: string) =>
    isSummary ? (
      <div className={`map-multi-kpi-box map-dual-card ${extraCls} ds-surface ds-stack-md`}>
        <span className="map-multi-kpi-label ds-field-label">{label}</span>
        {body}
      </div>
    ) : (
      <span className={`map-spatial-metric-col${extraCls === 'is-clearance' ? ' map-bf-metric-secondary' : ''} ds-stack-md`}>
        <span className="map-spatial-metric-label ds-muted-xs">{label}</span>
        {body}
      </span>
    );
  const RowTag = isSummary ? 'div' : 'span';

  if (card.isRelic) {
    return wrap(
      isSummary ? '全图最远圣物可走步距' : '全图最远圣物步距',
      <MapDualMetricReadout kind="walkable" metric={card.companionRelicRoute?.metric} seed={seed} calibrationState={calibration.state} compact />,
      'is-walkable',
    );
  }
  const band = cp ? resolveQuantileBand(cp.mainChokeWidthTiles, seed, calibration.state) : null;
  if (card.isDirectFrontChoke && cp && band) {
    return wrap(
      isSummary ? '主隘口最窄格宽' : '前线主隘口最窄格宽',
      <RowTag className="map-dual-readout is-compact">
        <RowTag className="map-dual-main-row">
          <strong className="map-dual-primary num nw">{formatMapTiles1(band.value)} 格</strong>
          <span className="map-dual-span">{tierLabels.spanPrefix} <span className="num nw">{formatMapTiles1(band.lo)}–{formatMapTiles1(band.hi)} 格</span></span>
        </RowTag>
        <RowTag className="map-dual-sub-row">
          额外侧道率 {isSummary ? <><strong className="num nw">{formatMapPercent(cp.extraChannelOccurrenceRatio.ratio)}</strong>（<span className="num nw">{cp.extraChannelOccurrenceRatio.count}/{cp.extraChannelOccurrenceRatio.total}</span>）</> : <span className="num nw">{formatMapPercent(cp.extraChannelOccurrenceRatio.ratio)}</span>}
        </RowTag>
      </RowTag>,
      'is-clearance',
    );
  }
  if (card.isAlly && cp?.allyFlankPocketConnectedRatio) {
    const conn = cp.allyFlankPocketConnectedRatio;
    return wrap(
      model.matchSize === '2v2' ? (isSummary ? '双边家开局自然连通率' : '双边家自然连通率') : '边内开局自然连通率',
      <RowTag className="map-dual-readout is-compact">
        <RowTag className="map-dual-main-row"><strong className="map-dual-primary num nw">{formatMapPercent(conn.ratio)}</strong><span className="map-dual-span num nw">{conn.count}/{conn.total} 对</span></RowTag>
        <RowTag className="map-dual-sub-row">{isSummary ? '无需砍树开局天然连通己方空地' : '开局天然连通己方空地'}</RowTag>
      </RowTag>,
      'is-clearance',
    );
  }
  const dual = resolveDualDistance(card.primaryRoute.metric);
  const pVal = dual.primaryRange?.[seed];
  const sVal = dual.straightRange?.[seed];
  const ratioStr = pVal !== undefined && sVal !== undefined ? formatDetourRatio(pVal, sVal) : null;
  const deltaStr = pVal !== undefined && sVal !== undefined ? formatDetourDelta(pVal, sVal) : null;
  return wrap(
    '本路段绕行倍率与增量',
    <RowTag className="map-dual-readout is-compact">
      <RowTag className="map-dual-main-row">
        <strong className="map-dual-primary num nw">{ratioStr ?? '—'}</strong>
        {deltaStr && <span className="map-dual-span num nw">{isSummary ? `绕行 ${deltaStr}` : deltaStr}</span>}
      </RowTag>
      <RowTag className="map-dual-sub-row">
        {band ? <>前线主隘口参考 <span className="num nw">{formatMapTiles1(band.value)} 格</span></> : isSummary ? '8 邻接加权绕行对照直线下界' : '相对直线下界实际绕行'}
      </RowTag>
    </RowTag>,
    'is-clearance',
  );
}
