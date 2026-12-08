/** 多规模纯物理地图建模工作台总控容器（Issue 1988 / Issue 1995，按需懒加载，零 CORE / trees / relicIncome）。 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { getMapAvailableMatchSizes, getMapPhysicalModel } from '../../../data/mapModels';
import { resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { summarizeZoneResources } from '../../../domain/mapModel';
import type { MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import {
  defaultRoleForMatchSize,
  defaultRoleForModel,
  getAvailableRolesForModel,
  getDefaultMatchSizeForMap,
  MAP_RANKED_SIZE_SPECS,
} from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeMultiTopologyLayout } from '../mapMultiTopologyLayout';
import { computeOpenTeamTopologyLayout } from '../mapOpenTeamTopologyLayout';
import { buildSpatialRouteCards, defaultPrimaryRouteFor, normalizePrimaryRouteId, resolveRouteFamilyForModel } from '../mapSpatialUi';
import { computeTopologyLayout } from '../mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapPhysicalWorkbenchProps, MapWorkbenchActions } from '../mapWorkbenchContract';
import { buildWorkbenchHeaderCopy, formatSeedLabel, getProvenanceBadgeMeta } from '../mapWorkbenchFormat';
import { MapArena1v1SpatialPanel } from './MapArena1v1SpatialPanel';
import { MapArenaPhysicalSlot } from './MapArenaPhysicalSlot';
import { MapBaseStatsSection, type MapSpecificPhysicalSlotProps } from './MapBaseStatsSection';
import { MapCalibrationBadge } from './MapCalibrationBadge';
import { MapForestChokeWorkbenchBody } from './MapForestChokeWorkbenchBody';
import { MapMultiTopologySvg } from './MapMultiTopologySvg';
import { MapNomadWorkbenchBody } from './MapNomadWorkbenchBody';
import { MapOpenWorkbenchBody } from './MapOpenWorkbenchBody';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapSpatialRoutesPanel } from './MapSpatialRoutesPanel';
import { MapTopologySvg } from './MapTopologySvg';
import { MapWorkbenchControls } from './MapWorkbenchControls';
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

export default function MapPhysicalWorkbench({ mapId, model, availableSizes, params, onUpdateParams, statusNotice }: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getMapAvailableMatchSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);
  const calibration = useMemo(() => resolveMapCalibrationSummary(model), [model]);

  const provenanceScopeKey = `${mapId}:${model.matchSize}`;
  const [provenanceState, setProvenanceState] = useState<{ readonly scopeKey: string; readonly open: boolean }>({
    scopeKey: provenanceScopeKey,
    open: false,
  });
  const provenanceOpen = provenanceState.scopeKey === provenanceScopeKey ? provenanceState.open : false;
  const provenanceDetailsRef = useRef<HTMLDetailsElement>(null);

  const handleJumpToProvenance = useCallback(() => {
    setProvenanceState({ scopeKey: provenanceScopeKey, open: true });
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      const el = provenanceDetailsRef.current;
      if (!el) return;
      const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      const summary = el.querySelector<HTMLElement>('summary');
      summary?.focus({ preventScroll: true });
    });
  }, [provenanceScopeKey]);

  const defaultSize = useMemo(() => getDefaultMatchSizeForMap(mapId, effectiveAvailableSizes), [mapId, effectiveAvailableSizes]);
  const enclosedKind = model.topology.enclosedKind;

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
      }),
    [params, effectiveAvailableSizes, defaultSize, enclosedKind, mapId, model.name, capabilities.isOpenMap, capabilities.isScatteredNomad],
  );
  const activeState = parsed.state;
  const zoneSummary = useMemo(() => summarizeZoneResources(model, { herd: activeState.herd }), [model, activeState.herd]);

  const commitPatch = useCallback(
    (patch: Partial<MapAnalysisState>) => {
      const candidate: MapAnalysisState = { ...activeState, ...patch };
      const nextParams = serializeMapAnalysisParams(mapId, candidate, {
        defaultSize,
        enclosedKind,
        isOpenMap: capabilities.isOpenMap,
        isScatteredNomad: capabilities.isScatteredNomad,
      });
      onUpdateParams(nextParams);
    },
    [activeState, capabilities.isOpenMap, capabilities.isScatteredNomad, defaultSize, enclosedKind, mapId, onUpdateParams],
  );

  const routeFamily = useMemo(() => resolveRouteFamilyForModel(model, capabilities.isOpenMap), [model, capabilities.isOpenMap]);

  const switchSize = useCallback(
    (nextSize: MapMatchSize) => {
      if (nextSize === activeState.size || !effectiveAvailableSizes.includes(nextSize)) return;
      const nextModel = getMapPhysicalModel(mapId, nextSize);
      const nextRole = nextModel ? defaultRoleForModel(nextModel) : defaultRoleForMatchSize(nextSize);
      const nextFamily = resolveRouteFamilyForModel(nextModel ?? model, capabilities.isOpenMap);
      commitPatch({ size: nextSize, role: nextRole, route: defaultPrimaryRouteFor(nextSize, nextRole, nextFamily) });
    },
    [activeState.size, effectiveAvailableSizes, mapId, model, capabilities.isOpenMap, commitPatch],
  );
  const switchRole = useCallback(
    (nextRole: MapPlayerRole) => {
      if (nextRole === activeState.role || !getAvailableRolesForModel(model).includes(nextRole)) return;
      commitPatch({ role: nextRole, route: defaultPrimaryRouteFor(activeState.size, nextRole, routeFamily) });
    },
    [activeState.size, activeState.role, model, routeFamily, commitPatch],
  );
  const selectRoute = useCallback(
    (routeId: MapSpatialRouteId) => {
      if (defaultPrimaryRouteFor(activeState.size, activeState.role, routeFamily) === null) return;
      const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId, routeFamily, model);
      if (!canonicalId || canonicalId === activeState.route) return;
      commitPatch({ route: canonicalId });
    },
    [activeState.size, activeState.role, activeState.route, routeFamily, model, commitPatch],
  );
  const actions = useMemo<MapWorkbenchActions>(
    () => ({ patchState: commitPatch, switchSize, switchRole, selectRoute }),
    [commitPatch, switchSize, switchRole, selectRoute],
  );

  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);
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

  const liveNotice = statusNotice || parsed.notices.join('；');
  const headerCopy = useMemo(
    () =>
      buildWorkbenchHeaderCopy(model, {
        isOpenMap: capabilities.isOpenMap,
        isForestChoke: capabilities.isForestChoke,
        isTeamSize: capabilities.isTeamSize,
        sizePresetZh: MAP_RANKED_SIZE_SPECS[model.matchSize].sizePresetZh,
        calibration,
      }),
    [model, capabilities.isOpenMap, capabilities.isForestChoke, capabilities.isTeamSize, calibration],
  );
  const bfSmallSampleOverride =
    capabilities.isForestChoke && calibration.state === 'small_sample'
      ? `同版标准 2 人局 · ${calibration.sampleMatchCount} 局实测（未满 30 局校准门槛）`
      : undefined;
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      <header className="map-wb-header ds-stack-md">
        <div className="map-wb-title-row ds-row-wrap-between">
          <h4 id="map-wb-title" className="map-wb-title ds-row">
            <span className="ds-diamond" aria-hidden="true" />
            {headerCopy.title}
          </h4>
          <span className="map-wb-pill map-wb-pill-neutral nw">
            <span className="num nw">
              {model.topology.widthTiles} × {model.topology.heightTiles} 格
            </span>
            {headerCopy.metaSuffix}
          </span>
        </div>
        <p className="note map-wb-intro">{headerCopy.intro}</p>
        <div className="map-wb-provenance-badges ds-wrap" data-testid="map-wb-provenance-badges">
          <span className={`map-wb-pill map-wb-pill-${datBadge.tone} nw`}>
            <Icon name={datBadge.icon} className="ic map-wb-pill-ic" />
            {datBadge.label} · DE {calibration.dataBuild}
          </span>
          <span className={`map-wb-pill map-wb-pill-${rmsBadge.tone} nw`}>
            <Icon name={rmsBadge.icon} className="ic map-wb-pill-ic" />
            {headerCopy.rmsPillText}
          </span>
          <MapCalibrationBadge
            summary={calibration}
            onJumpToProvenance={calibration.state === 'rms_only' ? undefined : handleJumpToProvenance}
            smallSampleTextOverride={bfSmallSampleOverride}
          />
        </div>
      </header>

      <MapWorkbenchControls
        capabilities={capabilities}
        calibration={calibration}
        state={activeState}
        actions={actions}
        herdPresets={herdPresets}
        showHerdChoice={showHerdChoice}
        liveNotice={liveNotice}
      />

      {capabilities.viewMode === 'nomad' ? (
        <MapNomadWorkbenchBody model={model} seed={activeState.seed} calibration={calibration} onJumpToProvenance={handleJumpToProvenance} />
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
          onJumpToProvenance={handleJumpToProvenance}
        />
      ) : capabilities.viewMode === 'forest_choke' ? (
        <MapForestChokeWorkbenchBody
          model={model}
          state={activeState}
          actions={actions}
          calibration={calibration}
          zoneSummary={zoneSummary}
          onJumpToProvenance={handleJumpToProvenance}
        />
      ) : capabilities.viewMode === 'closed_team' && multiTopoLayout ? (
        <>
          <div className="map-wb-spatial-grid">
            <MapMultiTopologySvg
              model={model}
              role={activeState.role}
              seed={activeState.seed}
              calibration={calibration}
              layout={multiTopoLayout}
              activeCard={activeSpatialCard}
              onSelectRoute={actions.selectRoute}
            />
            <MapSpatialRoutesPanel
              model={model}
              role={activeState.role}
              seed={activeState.seed}
              calibration={calibration}
              cards={spatialCards}
              activeRouteId={activeState.route}
              onSelectRoute={actions.selectRoute}
              onJumpToProvenance={handleJumpToProvenance}
            />
          </div>
          <MapBaseStatsSection
            model={model}
            role={activeState.role}
            seed={activeState.seed}
            calibration={calibration}
            renderSpecificSlot={renderArenaSpecificSlot}
          />
          <MapZoneLedger model={model} zoneSummary={zoneSummary} />
          <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-team-scope-note">
            <Icon name="info" className="ic map-wb-inline-ic" />
            <span>
              2v2–4v4 模式专注地图物理尺度、多人数拓扑、纯格数空间距离与资源分布检视；需结合文明、开局流程或兵种攻防做策略推演，请通过页头「进入沙盘推演（1v1
              模型）」前往沙盘（沙盘当前基于 1v1 模型）。
            </span>
          </div>
        </>
      ) : topoLayout ? (
        <>
          <div className="map-wb-spatial-grid">
            <MapTopologySvg
              model={model}
              layout={topoLayout}
              seed={activeState.seed}
              seedLabel={formatSeedLabel(activeState.seed)}
              calibration={calibration}
            />
            <MapArena1v1SpatialPanel
              model={model}
              seed={activeState.seed}
              calibration={calibration}
              onJumpToProvenance={handleJumpToProvenance}
            />
          </div>
          <MapBaseStatsSection
            model={model}
            role={activeState.role}
            seed={activeState.seed}
            calibration={calibration}
            renderSpecificSlot={renderArenaSpecificSlot}
          />
          <MapZoneLedger model={model} zoneSummary={zoneSummary} />
        </>
      ) : null}

      <MapProvenanceDetails
        id="map-wb-provenance-details"
        detailsRef={provenanceDetailsRef}
        model={model}
        role={activeState.role}
        calibration={calibration}
        open={provenanceOpen}
        onToggle={(e) => setProvenanceState({ scopeKey: provenanceScopeKey, open: e.currentTarget.open })}
      />
    </section>
  );
}
