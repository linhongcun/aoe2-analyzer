/** 多规模纯物理地图建模工作台总控容器（按需懒加载，零 CORE / trees / relicIncome）。 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { getMapAvailableMatchSizes } from '../../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { summarizeZoneResources } from '../../../domain/mapModel';
import type { DistanceMetric, MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { getAvailableRolesForModel, getDefaultMatchSizeForMap, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { computeSwitchSizeTransition, parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeMultiTopologyLayout } from '../mapMultiTopologyLayout';
import { computeOpenTeamTopologyLayout } from '../mapOpenTeamTopologyLayout';
import {
  buildForestChokeRouteCards,
  buildSpatialRouteCards,
  defaultPrimaryRouteFor,
  normalizePrimaryRouteId,
  resolveRouteFamilyForModel,
} from '../mapSpatialUi';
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
import { MapMultiTopologySvg } from './MapMultiTopologySvg';
import { MapNomadWorkbenchBody } from './MapNomadWorkbenchBody';
import { MapOpenWorkbenchBody } from './MapOpenWorkbenchBody';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapSpatialRoutesPanel } from './MapSpatialRoutesPanel';
import { MapTopologySvg } from './MapTopologySvg';
import { MapHerdChoice } from './MapHerdChoice';
import { MapWorkbenchControls } from './MapWorkbenchControls';
import type { MapSpatialRenderer, MapWorkbenchLayoutRenderer } from './MapWorkbenchLayout';
import { MapZoneLedger } from './MapZoneLedger';
import './map-workbench.css';
import './map-workbench-spatial.css';
import './map-workbench-multisize.css';
import './map-workbench-stats.css';
import './map-workbench-provenance.css';
import './map-workbench-open.css';
import './map-workbench-forest.css';
import './map-workbench-nomad.css';

const renderArenaSpecificSlot = (props: MapSpecificPhysicalSlotProps) => <MapArenaPhysicalSlot {...props} />;

export default function MapPhysicalWorkbench({
  mapId,
  model,
  availableSizes,
  params,
  onUpdateParams,
  statusNotice,
  provenanceOpen: controlledProvOpen,
  onProvenanceOpenChange,
  provenanceDetailsRef: externalProvRef,
  mobileAfterSpatial,
}: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getMapAvailableMatchSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);
  const calibration = useMemo(() => resolveMapCalibrationSummary(model), [model]);

  const provenanceScopeKey = `${mapId}:${model.matchSize}`;
  const [internalProvState, setInternalProvState] = useState<{ readonly scopeKey: string; readonly open: boolean }>({
    scopeKey: provenanceScopeKey,
    open: false,
  });
  const [switchNoticeState, setSwitchNoticeState] = useState<{ readonly scopeKey: string; readonly text: string } | null>(null);
  const internalProvRef = useRef<HTMLDetailsElement>(null);
  const provenanceDetailsRef = externalProvRef ?? internalProvRef;

  const provenanceOpen =
    controlledProvOpen !== undefined ? controlledProvOpen : internalProvState.scopeKey === provenanceScopeKey ? internalProvState.open : false;

  const setProvOpen = useCallback(
    (nextOpen: boolean) => {
      if (onProvenanceOpenChange) onProvenanceOpenChange(nextOpen);
      else setInternalProvState({ scopeKey: provenanceScopeKey, open: nextOpen });
    },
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
      const summary = el.querySelector<HTMLElement>('summary');
      summary?.focus({ preventScroll: true });
    });
  }, [setProvOpen, provenanceDetailsRef]);

  const defaultSize = useMemo(() => getDefaultMatchSizeForMap(mapId, effectiveAvailableSizes), [mapId, effectiveAvailableSizes]);
  const enclosedKind = model.topology.enclosedKind;
  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);

  const parsed = useMemo(
    () =>
      parseMapAnalysisParams(params, {
        availableSizes: effectiveAvailableSizes,
        defaultSize,
        enclosedKind,
        mapId,
        mapName: model.name,
        isOpenMap: capabilities.isOpenMap,
        isScatteredNomad: capabilities.isScatteredNomad,
        hasHerdChoice: showHerdChoice,
      }),
    [params, effectiveAvailableSizes, defaultSize, enclosedKind, mapId, model.name, capabilities.isOpenMap, capabilities.isScatteredNomad, showHerdChoice],
  );
  const activeState = parsed.state;
  const zoneSummary = useMemo(() => summarizeZoneResources(model, { herd: activeState.herd }), [model, activeState.herd]);

  const commitState = useCallback(
    (candidate: MapAnalysisState, nextNotice = '') => {
      const nextScopeKey = `${mapId}:${candidate.size}`;
      setSwitchNoticeState(nextNotice ? { scopeKey: nextScopeKey, text: nextNotice } : null);
      const nextParams = serializeMapAnalysisParams(mapId, candidate, {
        defaultSize,
        enclosedKind,
        isOpenMap: capabilities.isOpenMap,
        isScatteredNomad: capabilities.isScatteredNomad,
        hasHerdChoice: showHerdChoice,
      });
      onUpdateParams(nextParams);
    },
    [capabilities.isOpenMap, capabilities.isScatteredNomad, defaultSize, enclosedKind, mapId, onUpdateParams, showHerdChoice],
  );

  const commitPatch = useCallback(
    (patch: Partial<MapAnalysisState>) => {
      commitState({ ...activeState, ...patch }, '');
    },
    [activeState, commitState],
  );

  const routeFamily = useMemo(() => resolveRouteFamilyForModel(model, capabilities.isOpenMap), [model, capabilities.isOpenMap]);

  const switchSize = useCallback(
    (nextSize: MapMatchSize) => {
      if (!effectiveAvailableSizes.includes(nextSize)) return;
      if (nextSize === activeState.size) {
        setSwitchNoticeState(null);
        return;
      }
      const transition = computeSwitchSizeTransition({
        mapId,
        current: activeState,
        nextSize,
        isOpenMap: capabilities.isOpenMap,
        isScatteredNomad: capabilities.isScatteredNomad,
      });
      commitState(transition.nextState, transition.notice);
    },
    [activeState, effectiveAvailableSizes, mapId, capabilities.isOpenMap, capabilities.isScatteredNomad, commitState],
  );

  const switchRole = useCallback(
    (nextRole: MapPlayerRole) => {
      if (!getAvailableRolesForModel(model).includes(nextRole)) return;
      if (nextRole === activeState.role) {
        setSwitchNoticeState(null);
        return;
      }
      commitState({ ...activeState, role: nextRole, route: defaultPrimaryRouteFor(activeState.size, nextRole, routeFamily) }, '');
    },
    [activeState, model, routeFamily, commitState],
  );

  const selectRoute = useCallback(
    (routeId: MapSpatialRouteId) => {
      if (defaultPrimaryRouteFor(activeState.size, activeState.role, routeFamily) === null) return;
      const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId, routeFamily, model);
      if (!canonicalId) return;
      if (canonicalId === activeState.route) {
        setSwitchNoticeState(null);
        return;
      }
      commitState({ ...activeState, route: canonicalId }, '');
    },
    [activeState, routeFamily, model, commitState],
  );

  const actions = useMemo<MapWorkbenchActions>(
    () => ({ patchState: commitPatch, switchSize, switchRole, selectRoute }),
    [commitPatch, switchSize, switchRole, selectRoute],
  );

  const topoLayout = useMemo(
    () => (capabilities.viewMode === 'closed_1v1' ? computeTopologyLayout({ model, seed: activeState.seed }) : null),
    [capabilities.viewMode, model, activeState.seed],
  );
  const spatialCards = useMemo(
    () => (capabilities.viewMode === 'closed_team' || capabilities.viewMode === 'open_team' ? buildSpatialRouteCards(model, activeState.role) : []),
    [capabilities.viewMode, model, activeState.role],
  );
  const activeSpatialCard = useMemo(
    () => spatialCards.find((c) => c.primaryRouteId === activeState.route) ?? spatialCards[0] ?? null,
    [spatialCards, activeState.route],
  );
  const forestCards = useMemo(
    () => (capabilities.viewMode === 'forest_choke' && calibration.state !== 'rms_only' ? buildForestChokeRouteCards(model, activeState.role) : []),
    [capabilities.viewMode, calibration.state, model, activeState.role],
  );
  const activeForestCard = useMemo(
    () => forestCards.find((c) => c.primaryRouteId === activeState.route) ?? forestCards[0] ?? null,
    [forestCards, activeState.route],
  );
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

  const activeSwitchNotice = switchNoticeState?.scopeKey === provenanceScopeKey ? switchNoticeState.text : '';
  const liveNotice = activeSwitchNotice || statusNotice || parsed.notices.join('；');

  const workbenchTitle = useMemo(
    () =>
      buildWorkbenchHeaderCopy(model, {
        isOpenMap: capabilities.isOpenMap,
        isForestChoke: capabilities.isForestChoke,
        isTeamSize: capabilities.isTeamSize,
        sizePresetZh: MAP_RANKED_SIZE_SPECS[model.matchSize].sizePresetZh,
        calibration,
      }).title,
    [model, capabilities.isOpenMap, capabilities.isForestChoke, capabilities.isTeamSize, calibration],
  );

  // 提炼当前激活主路用于顶部双口径区间条
  let featuredRouteTitle = '';
  let featuredMetric: DistanceMetric | undefined;
  let featuredFromZh: string | undefined;
  let featuredToZh: string | undefined;
  let featuredChokeWidth: number | null = null;

  if (calibration.state !== 'rms_only') {
    if (capabilities.viewMode === 'closed_1v1') {
      featuredMetric = model.distances.ownGateToEnemyGateTiles;
      featuredRouteTitle = '己方城门至敌方最近石墙或城门';
      featuredFromZh = featuredMetric.status === 'known' ? featuredMetric.fromZh : '己方城门';
      featuredToZh = featuredMetric.status === 'known' ? featuredMetric.toZh : '敌方最近石墙或城门';
    } else if (capabilities.viewMode === 'open_1v1') {
      featuredMetric = model.distances.ownTcToEnemyTcTiles;
      featuredRouteTitle = '己方城镇中心至敌方城镇中心';
      featuredFromZh = featuredMetric?.status === 'known' ? featuredMetric.fromZh : '己方城镇中心边缘';
      featuredToZh = featuredMetric?.status === 'known' ? featuredMetric.toZh : '敌方城镇中心边缘';
    } else if (capabilities.viewMode === 'closed_team' || capabilities.viewMode === 'open_team') {
      if (activeSpatialCard) {
        featuredMetric = activeSpatialCard.primaryRoute.metric;
        featuredRouteTitle = activeSpatialCard.primaryRoute.labelZh;
        featuredFromZh = featuredMetric.status === 'known' ? featuredMetric.fromZh : undefined;
        featuredToZh = featuredMetric.status === 'known' ? featuredMetric.toZh : undefined;
      }
    } else if (capabilities.viewMode === 'forest_choke') {
      if (activeForestCard) {
        featuredMetric = activeForestCard.primaryRoute.metric;
        featuredRouteTitle = activeForestCard.primaryRoute.labelZh;
        featuredFromZh = featuredMetric.status === 'known' ? featuredMetric.fromZh : undefined;
        featuredToZh = featuredMetric.status === 'known' ? featuredMetric.toZh : undefined;
        if (activeForestCard.isDirectFrontChoke && model.chokepointProfile) {
          featuredChokeWidth = model.chokepointProfile.mainChokeWidthTiles.p50;
        }
      }
    } else if (capabilities.viewMode === 'nomad') {
      const enemyRoute = model.spatialRoutes?.find((r) => r.routeId === 'solo_to_nearest_enemy_tc_drop');
      featuredMetric = enemyRoute?.metric;
      featuredRouteTitle = '落城后己方城镇中心至最近敌方城镇中心';
      featuredFromZh = featuredMetric?.status === 'known' ? featuredMetric.fromZh : '己方落城城镇中心边缘';
      featuredToZh = featuredMetric?.status === 'known' ? featuredMetric.toZh : '最近敌方城镇中心边缘';
    }
  }

  const controlsNode = (
    <MapWorkbenchControls capabilities={capabilities} calibration={calibration} state={activeState} actions={actions} liveNotice={liveNotice} />
  );
  const herdChoiceNode = showHerdChoice ? <MapHerdChoice presets={herdPresets} state={activeState} actions={actions} /> : undefined;

  const renderSpatial: MapSpatialRenderer = (topology, panel, variant) => (
    <div
      className={`map-wb-spatial-grid${variant === 'open' ? ' map-open-spatial-grid' : ''}${variant === 'nomad' ? ' is-nomad' : ''}`}
      data-testid={variant === 'open' ? 'map-open-spatial-section' : undefined}
    >
      {topology}
      <div className="map-wb-spatial-side">
        {featuredMetric && (
          <div id="sec-distance" className="map-wb-anchor-sub">
            <MapDistanceIntervalBar
              routeTitle={featuredRouteTitle}
              fromZh={featuredFromZh}
              toZh={featuredToZh}
              metric={featuredMetric}
              seed={activeState.seed}
              calibrationState={calibration.state}
              sampleMatchCount={calibration.sampleMatchCount}
              chokeWidthTiles={featuredChokeWidth}
            />
          </div>
        )}
        {panel}
      </div>
    </div>
  );

  const renderWorkbenchLayout: MapWorkbenchLayoutRenderer = ({ spatial, rest }) => (
    <>
      <section id="sec-topology" className="map-wb-anchor-block" aria-labelledby="map-wb-topology-head">
        {controlsNode}
        {spatial}
      </section>
      {mobileAfterSpatial && <div className="map-wb-mobile-after-spatial">{mobileAfterSpatial}</div>}
      {rest}
    </>
  );

  const renderClosedTeamSpatial = (): ReactNode => {
    if (!multiTopoLayout) return null;
    return renderSpatial(
      <MapMultiTopologySvg
        model={model}
        role={activeState.role}
        seed={activeState.seed}
        calibration={calibration}
        layout={multiTopoLayout}
        activeCard={activeSpatialCard}
        onSelectRoute={actions.selectRoute}
      />,
      <MapSpatialRoutesPanel
        model={model}
        role={activeState.role}
        seed={activeState.seed}
        calibration={calibration}
        cards={spatialCards}
        activeRouteId={activeState.route}
        onSelectRoute={actions.selectRoute}
      />,
      'closed',
    );
  };

  const renderClosed1v1Spatial = (): ReactNode => {
    if (!topoLayout) return null;
    return renderSpatial(
      <MapTopologySvg model={model} layout={topoLayout} seed={activeState.seed} seedLabel={formatSeedLabel(activeState.seed)} calibration={calibration} />,
      <MapArena1v1SpatialPanel model={model} seed={activeState.seed} calibration={calibration} />,
      'closed',
    );
  };

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      <header className="map-wb-header">
        <h2 id="map-wb-title" className="sr-only">
          {workbenchTitle}
        </h2>
        <div className="map-reading-meta" data-testid="map-wb-reading-meta">
          <MapCalibrationBadge summary={calibration} onJumpToProvenance={calibration.state === 'rms_only' ? undefined : handleJumpToProvenance} />
          <span className="map-script-meta nw" data-testid="map-wb-script-meta">
            <span>
              {calibration.state !== 'calibrated' && (
                <>
                  DE <span className="num nw">{calibration.dataBuild}</span>{' '}
                </>
              )}
              <span className="nw">{calibration.scriptFile}</span> <span className="num nw">{model.rmsAnchor.scriptVersion}</span>
            </span>
          </span>
        </div>
      </header>

      <div className="map-wb-body-flow">
        {capabilities.viewMode === 'nomad' ? (
          <MapNomadWorkbenchBody
            model={model}
            seed={activeState.seed}
            calibration={calibration}
            renderLayout={renderWorkbenchLayout}
            renderSpatial={renderSpatial}
          />
        ) : capabilities.viewMode === 'open_1v1' || capabilities.viewMode === 'open_team' ? (
          <MapOpenWorkbenchBody
            model={model}
            state={activeState}
            zoneSummary={zoneSummary}
            calibration={calibration}
            spatialCards={spatialCards}
            activeSpatialCard={activeSpatialCard}
            openTeamLayout={openTeamLayout}
            onSelectRoute={actions.selectRoute}
            renderLayout={renderWorkbenchLayout}
            renderSpatial={renderSpatial}
            herdChoice={herdChoiceNode}
          />
        ) : capabilities.viewMode === 'forest_choke' ? (
          <MapForestChokeWorkbenchBody
            model={model}
            state={activeState}
            actions={actions}
            calibration={calibration}
            zoneSummary={zoneSummary}
            renderLayout={renderWorkbenchLayout}
            renderSpatial={renderSpatial}
            herdChoice={herdChoiceNode}
          />
        ) : capabilities.viewMode === 'closed_team' && multiTopoLayout ? (
          renderWorkbenchLayout({
            spatial: renderClosedTeamSpatial(),
            rest: (
              <>
                <MapBaseStatsSection
                  model={model}
                  role={activeState.role}
                  seed={activeState.seed}
                  calibration={calibration}
                  renderSpecificSlot={renderArenaSpecificSlot}
                />
                <MapZoneLedger model={model} zoneSummary={zoneSummary} herdChoice={herdChoiceNode} />
              </>
            ),
          })
        ) : topoLayout ? (
          renderWorkbenchLayout({
            spatial: renderClosed1v1Spatial(),
            rest: (
              <>
                <MapBaseStatsSection
                  model={model}
                  role={activeState.role}
                  seed={activeState.seed}
                  calibration={calibration}
                  renderSpecificSlot={renderArenaSpecificSlot}
                />
                <MapZoneLedger model={model} zoneSummary={zoneSummary} herdChoice={herdChoiceNode} />
              </>
            ),
          })
        ) : null}

        <MapResourceCoreSummary model={model} zoneSummary={zoneSummary} />
      </div>

      <MapBaseOpeningGrid model={model} />

      <div id="sec-provenance" className="map-wb-anchor-block">
        <MapProvenanceDetails
          id="map-wb-provenance-details"
          detailsRef={provenanceDetailsRef}
          model={model}
          role={activeState.role}
          calibration={calibration}
          open={provenanceOpen}
          onToggle={(e) => setProvOpen(e.currentTarget.open)}
        />
      </div>
    </section>
  );
}
