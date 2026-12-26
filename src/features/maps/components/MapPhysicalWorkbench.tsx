/** 多规模纯物理地图建模工作台总控容器（按需懒加载，零 CORE / trees / relicIncome）。 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { getIndexedMapAvailableSizes } from '../../../data/mapModelsIndex';
import { resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { summarizeZoneResourcesPure } from '../../../domain/mapZoneSummary';
import type { DistanceMetric, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { getAvailableRolesForModel, getDefaultMatchSizeForMap, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { computeSwitchSizeTransition, parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeMultiTopologyLayout } from '../mapMultiTopologyLayout';
import { computeOpenTeamTopologyLayout } from '../mapOpenTeamTopologyLayout';
import { buildForestChokeRouteCards, buildSpatialRouteCards, defaultPrimaryRouteFor, normalizePrimaryRouteId, resolveRouteFamilyForModel } from '../mapSpatialUi';
import { computeTopologyLayout } from '../mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapPhysicalWorkbenchProps, MapWorkbenchActions } from '../mapWorkbenchContract';
import { buildWorkbenchHeaderCopy, formatSeedLabel } from '../mapWorkbenchFormat';
import { MapArena1v1SpatialPanel } from './MapArena1v1SpatialPanel';
import { MapArenaPhysicalSlot } from './MapArenaPhysicalSlot';
import { MapBaseStatsSection, type MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapCalibrationBadge } from './MapCalibrationBadge';
import { MapBaseOpeningGrid, MapResourceCoreSummary } from './MapDetailSummaryCards';
import { MapDistanceIntervalBar } from './MapDistanceIntervalBar';
import { MapForestChokeWorkbenchBody } from './MapForestChokeWorkbenchBody';
import { MapHerdChoice } from './MapHerdChoice';
import { MapMultiTopologySvg } from './MapMultiTopologySvg';
import { MapNomadWorkbenchBody } from './MapNomadWorkbenchBody';
import { MapOpenWorkbenchBody } from './MapOpenWorkbenchBody';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapSpatialRoutesPanel } from './MapSpatialRoutesPanel';
import { MapTopologySvg } from './MapTopologySvg';
import { MapWorkbenchControls } from './MapWorkbenchControls';
import type { MapSpatialRenderer, MapWorkbenchLayoutRenderer } from './MapWorkbenchLayout';
import { MapZoneLedger } from './MapZoneLedger';
import './map-workbench.css';
import './map-workbench-spatial.css';

const renderArenaSpecificSlot = (props: MapSpecificPhysicalSlotProps) => <MapArenaPhysicalSlot {...props} />;

export default function MapPhysicalWorkbench({
  mapId, model, availableSizes, requestedSize, params, onUpdateParams, statusNotice,
  provenanceOpen: controlledProvOpen, onProvenanceOpenChange, provenanceDetailsRef: externalProvRef, mobileAfterSpatial,
}: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getIndexedMapAvailableSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);
  const calibration = useMemo(() => resolveMapCalibrationSummary(model), [model]);

  const provenanceScopeKey = `${mapId}:${model.matchSize}`;
  const [internalProvState, setInternalProvState] = useState({ scopeKey: provenanceScopeKey, open: false });
  const [switchNoticeState, setSwitchNoticeState] = useState<{ readonly scopeKey: string; readonly text: string } | null>(null);
  const internalProvRef = useRef<HTMLDetailsElement>(null);
  const provenanceDetailsRef = externalProvRef ?? internalProvRef;
  const provenanceOpen = controlledProvOpen ?? (internalProvState.scopeKey === provenanceScopeKey ? internalProvState.open : false);

  const setProvOpen = useCallback(
    (nextOpen: boolean) => (onProvenanceOpenChange ? onProvenanceOpenChange(nextOpen) : setInternalProvState({ scopeKey: provenanceScopeKey, open: nextOpen })),
    [onProvenanceOpenChange, provenanceScopeKey],
  );

  const handleJumpToProvenance = useCallback(() => {
    setProvOpen(true);
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const el = provenanceDetailsRef.current;
      if (!el) return;
      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      el.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
    });
  }, [setProvOpen, provenanceDetailsRef]);

  const defaultSize = useMemo(() => getDefaultMatchSizeForMap(mapId, effectiveAvailableSizes), [mapId, effectiveAvailableSizes]);
  const enclosedKind = model.topology.enclosedKind;
  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);
  const analysisOpts = useMemo(
    () => ({ defaultSize, enclosedKind, isOpenMap: capabilities.isOpenMap, isScatteredNomad: capabilities.isScatteredNomad, hasHerdChoice: showHerdChoice }),
    [defaultSize, enclosedKind, capabilities.isOpenMap, capabilities.isScatteredNomad, showHerdChoice],
  );

  const parsed = useMemo(
    () => parseMapAnalysisParams(params, { ...analysisOpts, availableSizes: effectiveAvailableSizes, mapId, mapName: model.name }),
    [params, analysisOpts, effectiveAvailableSizes, mapId, model.name],
  );
  const activeState = parsed.state;
  const zoneSummary = useMemo(() => summarizeZoneResourcesPure(model, { herd: activeState.herd }), [model, activeState.herd]);
  const routeFamily = useMemo(() => resolveRouteFamilyForModel(model, capabilities.isOpenMap), [model, capabilities.isOpenMap]);

  const commitState = useCallback(
    (candidate: MapAnalysisState, nextNotice = '') => {
      setSwitchNoticeState(nextNotice ? { scopeKey: `${mapId}:${candidate.size}`, text: nextNotice } : null);
      onUpdateParams(serializeMapAnalysisParams(mapId, candidate, analysisOpts));
    },
    [mapId, onUpdateParams, analysisOpts],
  );

  const actions = useMemo<MapWorkbenchActions>(
    () => ({
      patchState: (patch) => commitState({ ...activeState, ...patch }),
      switchSize: (nextSize: MapMatchSize) => {
        if (!effectiveAvailableSizes.includes(nextSize)) return;
        const hasPendingSize = requestedSize !== undefined && requestedSize !== activeState.size;
        if (nextSize === activeState.size) {
          setSwitchNoticeState(null);
          // 慢请求在途时点回当前已显示档位，必须回写原档 URL 以撤销在途请求（issue 2624）。
          if (hasPendingSize) commitState(activeState, '');
          return;
        }
        if (hasPendingSize && nextSize === requestedSize) return;
        const transition = computeSwitchSizeTransition({ mapId, current: activeState, nextSize, isOpenMap: capabilities.isOpenMap, isScatteredNomad: capabilities.isScatteredNomad });
        commitState(transition.nextState, transition.notice);
      },
      switchRole: (nextRole: MapPlayerRole) => {
        if (!getAvailableRolesForModel(model).includes(nextRole)) return;
        if (nextRole === activeState.role) { setSwitchNoticeState(null); return; }
        commitState({ ...activeState, role: nextRole, route: defaultPrimaryRouteFor(activeState.size, nextRole, routeFamily) });
      },
      selectRoute: (routeId: MapSpatialRouteId) => {
        if (defaultPrimaryRouteFor(activeState.size, activeState.role, routeFamily) === null) return;
        const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId, routeFamily, model);
        if (!canonicalId) return;
        if (canonicalId === activeState.route) { setSwitchNoticeState(null); return; }
        commitState({ ...activeState, route: canonicalId });
      },
    }),
    [activeState, effectiveAvailableSizes, requestedSize, mapId, model, routeFamily, capabilities.isOpenMap, capabilities.isScatteredNomad, commitState],
  );

  const topoLayout = useMemo(() => (capabilities.viewMode === 'closed_1v1' ? computeTopologyLayout({ model, seed: activeState.seed }) : null), [capabilities.viewMode, model, activeState.seed]);
  const spatialCards = useMemo(() => (capabilities.viewMode === 'closed_team' || capabilities.viewMode === 'open_team' ? buildSpatialRouteCards(model, activeState.role) : []), [capabilities.viewMode, model, activeState.role]);
  const activeSpatialCard = useMemo(() => spatialCards.find((c) => c.primaryRouteId === activeState.route) ?? spatialCards[0] ?? null, [spatialCards, activeState.route]);
  const forestCards = useMemo(() => (capabilities.viewMode === 'forest_choke' && calibration.state !== 'rms_only' ? buildForestChokeRouteCards(model, activeState.role) : []), [capabilities.viewMode, calibration.state, model, activeState.role]);
  const activeForestCard = useMemo(() => forestCards.find((c) => c.primaryRouteId === activeState.route) ?? forestCards[0] ?? null, [forestCards, activeState.route]);
  const multiTopoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team') return null;
    const routeId = activeState.route ?? defaultPrimaryRouteFor(model.matchSize, activeState.role, 'closed_wall');
    return routeId ? computeMultiTopologyLayout({ model, role: activeState.role, activeRouteId: routeId, seed: activeState.seed }) : null;
  }, [capabilities.viewMode, model, activeState.role, activeState.route, activeState.seed]);
  const openTeamLayout = useMemo(() => {
    if (capabilities.viewMode !== 'open_team') return null;
    const routeId = activeState.route ?? defaultPrimaryRouteFor(model.matchSize, activeState.role, 'open_tc');
    return routeId ? computeOpenTeamTopologyLayout({ model, role: activeState.role, activeRouteId: routeId, seed: activeState.seed }) : null;
  }, [capabilities.viewMode, model, activeState.role, activeState.route, activeState.seed]);

  const liveNotice = (switchNoticeState?.scopeKey === provenanceScopeKey ? switchNoticeState.text : '') || statusNotice || parsed.notices.join('；');
  const workbenchTitle = useMemo(
    () => buildWorkbenchHeaderCopy(model, { isOpenMap: capabilities.isOpenMap, isForestChoke: capabilities.isForestChoke, isTeamSize: capabilities.isTeamSize, sizePresetZh: MAP_RANKED_SIZE_SPECS[model.matchSize].sizePresetZh, calibration }).title,
    [model, capabilities.isOpenMap, capabilities.isForestChoke, capabilities.isTeamSize, calibration],
  );

  let featuredRouteTitle = '', featuredFromZh: string | undefined, featuredToZh: string | undefined;
  let featuredMetric: DistanceMetric | undefined;
  let featuredChokeWidth: number | null = null;
  const setFeatured = (metric: DistanceMetric | undefined, title: string, fallbackFrom?: string, fallbackTo?: string) => {
    featuredMetric = metric;
    featuredRouteTitle = title;
    featuredFromZh = metric?.status === 'known' ? metric.fromZh : fallbackFrom;
    featuredToZh = metric?.status === 'known' ? metric.toZh : fallbackTo;
  };
  if (calibration.state !== 'rms_only') {
    if (capabilities.viewMode === 'closed_1v1') setFeatured(model.distances.ownGateToEnemyGateTiles, '己方城门至敌方最近石墙或城门', '己方城门', '敌方最近石墙或城门');
    else if (capabilities.viewMode === 'open_1v1') setFeatured(model.distances.ownTcToEnemyTcTiles, '己方城镇中心至敌方城镇中心', '己方城镇中心边缘', '敌方城镇中心边缘');
    else if ((capabilities.viewMode === 'closed_team' || capabilities.viewMode === 'open_team') && activeSpatialCard) setFeatured(activeSpatialCard.primaryRoute.metric, activeSpatialCard.primaryRoute.labelZh);
    else if (capabilities.viewMode === 'forest_choke' && activeForestCard) {
      setFeatured(activeForestCard.primaryRoute.metric, activeForestCard.primaryRoute.labelZh);
      if (activeForestCard.isDirectFrontChoke && model.chokepointProfile) {
        const qKey = activeState.seed === 'min' ? 'p10' : activeState.seed === 'max' ? 'p90' : 'p50';
        featuredChokeWidth = model.chokepointProfile.mainChokeWidthTiles[qKey];
      }
    } else if (capabilities.viewMode === 'nomad') {
      setFeatured(model.spatialRoutes?.find((r) => r.routeId === 'solo_to_nearest_enemy_tc_drop')?.metric, '落城后己方城镇中心至最近敌方城镇中心', '己方落城城镇中心边缘', '最近敌方城镇中心边缘');
    }
  }

  const controlsNode = <MapWorkbenchControls capabilities={capabilities} calibration={calibration} state={activeState} actions={actions} liveNotice={liveNotice} />;
  const herdChoiceNode = showHerdChoice ? <MapHerdChoice presets={herdPresets} state={activeState} actions={actions} /> : undefined;
  const renderSpatial: MapSpatialRenderer = (topology, panel, variant) => (
    <div className={`map-wb-spatial-grid${variant === 'open' ? ' map-open-spatial-grid' : ''}${variant === 'nomad' ? ' is-nomad' : ''}`} data-testid={variant === 'open' ? 'map-open-spatial-section' : undefined}>
      {topology}
      <div className="map-wb-spatial-side">
        {featuredMetric && (
          <div id="sec-distance" className="map-wb-anchor-sub">
            <MapDistanceIntervalBar routeTitle={featuredRouteTitle} fromZh={featuredFromZh} toZh={featuredToZh} metric={featuredMetric} seed={activeState.seed} calibrationState={calibration.state} sampleMatchCount={calibration.sampleMatchCount} chokeWidthTiles={featuredChokeWidth} />
          </div>
        )}
        {panel}
      </div>
    </div>
  );
  const renderWorkbenchLayout: MapWorkbenchLayoutRenderer = ({ spatial, rest }) => (
    <>
      <section id="sec-topology" className="map-wb-anchor-block" aria-labelledby="map-wb-topology-head">{controlsNode}{spatial}</section>
      {mobileAfterSpatial && <div className="map-wb-mobile-after-spatial">{mobileAfterSpatial}</div>}
      {rest}
    </>
  );
  const closedRest = (
    <>
      <MapBaseStatsSection model={model} role={activeState.role} seed={activeState.seed} calibration={calibration} renderSpecificSlot={renderArenaSpecificSlot} />
      <MapZoneLedger model={model} zoneSummary={zoneSummary} herdChoice={herdChoiceNode} />
    </>
  );

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      <header className="map-wb-header">
        <h2 id="map-wb-title" className="sr-only">{workbenchTitle}</h2>
        <div className="map-reading-meta" data-testid="map-wb-reading-meta">
          <MapCalibrationBadge summary={calibration} onJumpToProvenance={calibration.state === 'rms_only' ? undefined : handleJumpToProvenance} />
          <span className="map-script-meta" data-testid="map-wb-script-meta">
            <span>
              {calibration.state !== 'calibrated' && <>DE <span className="num nw">{calibration.dataBuild}</span> </>}
              <span className="nw">{calibration.scriptFile}</span> <span className="num nw">{model.rmsAnchor.scriptVersion}</span>
            </span>
          </span>
        </div>
        {capabilities.isForestChoke && model.matchSize === '1v1' && calibration.state !== 'rms_only' && (
          <p className="note map-wb-header-sub" data-testid="map-wb-header-sub">
            {calibration.canUseMultiSeedTiers
              ? '切换距离档位，对照林道步距和隘口宽度。各项分位独立统计，不代表同一张地图。'
              : calibration.isFlagOffWithEnoughSamples
                ? '样本尚未完成校准，暂不开放三档试算。'
                : calibration.evidenceIntegrity === 'unverified'
                  ? '样本来源或视野构成待核实，暂不提供三档试算。'
                  : '地图展示样本最小、中位和最大值。'}
          </p>
        )}
      </header>
      <div className="map-wb-body-flow">
        {capabilities.viewMode === 'nomad' ? (
          <MapNomadWorkbenchBody model={model} seed={activeState.seed} calibration={calibration} renderLayout={renderWorkbenchLayout} renderSpatial={renderSpatial} />
        ) : capabilities.viewMode === 'open_1v1' || capabilities.viewMode === 'open_team' ? (
          <MapOpenWorkbenchBody model={model} state={activeState} zoneSummary={zoneSummary} calibration={calibration} spatialCards={spatialCards} activeSpatialCard={activeSpatialCard} openTeamLayout={openTeamLayout} onSelectRoute={actions.selectRoute} renderLayout={renderWorkbenchLayout} renderSpatial={renderSpatial} herdChoice={herdChoiceNode} />
        ) : capabilities.viewMode === 'forest_choke' ? (
          <MapForestChokeWorkbenchBody model={model} state={activeState} actions={actions} calibration={calibration} zoneSummary={zoneSummary} renderLayout={renderWorkbenchLayout} renderSpatial={renderSpatial} herdChoice={herdChoiceNode} />
        ) : capabilities.viewMode === 'closed_team' && multiTopoLayout ? (
          renderWorkbenchLayout({
            spatial: renderSpatial(
              <MapMultiTopologySvg model={model} role={activeState.role} seed={activeState.seed} calibration={calibration} layout={multiTopoLayout} activeCard={activeSpatialCard} onSelectRoute={actions.selectRoute} />,
              <MapSpatialRoutesPanel model={model} role={activeState.role} seed={activeState.seed} calibration={calibration} cards={spatialCards} activeRouteId={activeState.route} onSelectRoute={actions.selectRoute} />,
              'closed',
            ),
            rest: closedRest,
          })
        ) : topoLayout ? (
          renderWorkbenchLayout({
            spatial: renderSpatial(
              <MapTopologySvg model={model} layout={topoLayout} seed={activeState.seed} seedLabel={formatSeedLabel(activeState.seed)} calibration={calibration} />,
              <MapArena1v1SpatialPanel model={model} seed={activeState.seed} calibration={calibration} />,
              'closed',
            ),
            rest: closedRest,
          })
        ) : null}
        <MapResourceCoreSummary model={model} zoneSummary={zoneSummary} />
      </div>
      <MapBaseOpeningGrid model={model} role={activeState.role} route={activeState.route} seed={activeState.seed} herd={activeState.herd} calibrationState={calibration.state} />
      <div id="sec-provenance" className="map-wb-anchor-block">
        <MapProvenanceDetails id="map-wb-provenance-details" detailsRef={provenanceDetailsRef} model={model} role={activeState.role} calibration={calibration} open={provenanceOpen} onToggle={(e) => setProvOpen(e.currentTarget.open)} />
      </div>
    </section>
  );
}
