/** 多规模纯物理地图建模工作台总控容器（Issue 1988，按需懒加载，零 CORE / trees / relicIncome）。 */
import { useCallback, useMemo, useState } from 'react';
import { getMapAvailableMatchSizes } from '../../../data/mapModels';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import { summarizeZoneResources } from '../../../domain/mapModel';
import type { MapMatchSize, MapPlayerRole, MapSpatialRouteId } from '../../../domain/mapModelTypes';
import { defaultRoleForMatchSize, getAvailableRolesForMatchSize, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeMultiTopologyLayout } from '../mapMultiTopologyLayout';
import { buildSpatialRouteCards, defaultPrimaryRouteFor, normalizePrimaryRouteId } from '../mapSpatialUi';
import { computeTopologyLayout } from '../mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapPhysicalWorkbenchProps, MapWorkbenchActions } from '../mapWorkbenchContract';
import { buildWorkbenchHeaderCopy, formatSeedLabel, getProvenanceBadgeMeta, hasPendingCalibration } from '../mapWorkbenchFormat';
import { MapArena1v1SpatialPanel } from './MapArena1v1SpatialPanel';
import { MapMultiTopologySvg } from './MapMultiTopologySvg';
import { MapOpenWorkbenchBody } from './MapOpenWorkbenchBody';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapSpatialRoutesPanel } from './MapSpatialRoutesPanel';
import { MapTopologySvg } from './MapTopologySvg';
import { MapWorkbenchControls } from './MapWorkbenchControls';
import { MapZoneLedger } from './MapZoneLedger';
import './map-workbench.css';
import './map-workbench-spatial.css';
import './map-workbench-multisize.css';
import './map-workbench-open.css';

export default function MapPhysicalWorkbench({ mapId, model, availableSizes, params, onUpdateParams, reselectToken, statusNotice }: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getMapAvailableMatchSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);
  const [interactionNotice, setInteractionNotice] = useState<{ search: string; text: string } | null>(null);
  const [prevReselectToken, setPrevReselectToken] = useState(reselectToken);
  if (reselectToken !== prevReselectToken) {
    setPrevReselectToken(reselectToken);
    if (interactionNotice !== null) setInteractionNotice(null);
  }

  const parsed = useMemo(
    () => parseMapAnalysisParams(params, { availableSizes: effectiveAvailableSizes, mapName: model.name, isOpenMap: capabilities.isOpenMap }),
    [params, effectiveAvailableSizes, model.name, capabilities.isOpenMap],
  );
  const activeState = parsed.state;
  const zoneSummary = useMemo(() => summarizeZoneResources(model, { herd: activeState.herd }), [model, activeState.herd]);

  const commitPatch = useCallback(
    (patch: Partial<MapAnalysisState>) => {
      const candidate: MapAnalysisState = { ...activeState, ...patch };
      const nextParams = serializeMapAnalysisParams(mapId, candidate, { isOpenMap: capabilities.isOpenMap });
      setInteractionNotice(null);
      onUpdateParams(nextParams);
    },
    [activeState, capabilities.isOpenMap, mapId, onUpdateParams],
  );

  const switchSize = useCallback(
    (nextSize: MapMatchSize) => {
      if (nextSize === activeState.size || !effectiveAvailableSizes.includes(nextSize)) return;
      const nextRole = defaultRoleForMatchSize(nextSize);
      commitPatch({ size: nextSize, role: nextRole, route: defaultPrimaryRouteFor(nextSize, nextRole) });
    },
    [activeState.size, effectiveAvailableSizes, commitPatch],
  );
  const switchRole = useCallback(
    (nextRole: MapPlayerRole) => {
      if (nextRole === activeState.role || !getAvailableRolesForMatchSize(activeState.size).includes(nextRole)) return;
      commitPatch({ role: nextRole, route: defaultPrimaryRouteFor(activeState.size, nextRole) });
    },
    [activeState.size, activeState.role, commitPatch],
  );
  const selectRoute = useCallback(
    (routeId: MapSpatialRouteId) => {
      if (activeState.size === '1v1') return;
      const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId);
      if (!canonicalId || canonicalId === activeState.route) return;
      commitPatch({ route: canonicalId });
    },
    [activeState.size, activeState.role, activeState.route, commitPatch],
  );
  const actions = useMemo<MapWorkbenchActions>(
    () => ({ patchState: commitPatch, switchSize, switchRole, selectRoute }),
    [commitPatch, switchSize, switchRole, selectRoute],
  );

  const pendingCalibration = useMemo(() => hasPendingCalibration(model), [model]);
  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);
  const topoLayout = useMemo(
    () => (capabilities.viewMode === 'closed_1v1' ? computeTopologyLayout({ model, seed: activeState.seed }) : null),
    [capabilities.viewMode, model, activeState.seed],
  );
  const spatialCards = useMemo(
    () => (capabilities.viewMode === 'closed_team' ? buildSpatialRouteCards(model, activeState.role) : []),
    [capabilities.viewMode, model, activeState.role],
  );
  const activeSpatialCard = useMemo(
    () => spatialCards.find((c) => c.primaryRouteId === activeState.route) ?? spatialCards[0] ?? null,
    [spatialCards, activeState.route],
  );
  const multiTopoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team') return null;
    const routeId = activeState.route ?? defaultPrimaryRouteFor(model.matchSize, activeState.role);
    return routeId ? computeMultiTopologyLayout({ model, role: activeState.role, activeRouteId: routeId, seed: activeState.seed }) : null;
  }, [capabilities.viewMode, model, activeState.role, activeState.route, activeState.seed]);

  const liveNotice = (interactionNotice?.search === params.toString() ? interactionNotice.text : '') || statusNotice || parsed.notices.join('；');
  const headerCopy = useMemo(
    () =>
      buildWorkbenchHeaderCopy(model, {
        isOpenMap: capabilities.isOpenMap,
        isTeamSize: capabilities.isTeamSize,
        sizePresetZh: MAP_RANKED_SIZE_SPECS[model.matchSize].sizePresetZh,
      }),
    [model, capabilities.isOpenMap, capabilities.isTeamSize],
  );
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');
  const estBadge = getProvenanceBadgeMeta('modeled_estimate');
  const badges = [
    { icon: datBadge.icon, tone: datBadge.tone, text: `${datBadge.label} · DE 188329` },
    { icon: rmsBadge.icon, tone: rmsBadge.tone, text: headerCopy.rmsPillText },
    ...(pendingCalibration ? [{ icon: estBadge.icon, tone: estBadge.tone, text: headerCopy.pendingPillText, testId: 'map-wb-pending-badge' }] : []),
  ];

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
          {badges.map((badge) => (
            <span key={badge.text} className={`map-wb-pill map-wb-pill-${badge.tone} nw`} data-testid={'testId' in badge ? badge.testId : undefined}>
              <Icon name={badge.icon} className="ic map-wb-pill-ic" />
              {badge.text}
            </span>
          ))}
        </div>
      </header>

      <MapWorkbenchControls
        capabilities={capabilities}
        state={activeState}
        actions={actions}
        herdPresets={herdPresets}
        showHerdChoice={showHerdChoice}
        liveNotice={liveNotice}
      />

      {capabilities.viewMode === 'open_1v1' ? (
        <MapOpenWorkbenchBody model={model} state={activeState} zoneSummary={zoneSummary} />
      ) : capabilities.viewMode === 'closed_team' && multiTopoLayout ? (
        <>
          <div className="map-wb-spatial-grid">
            <MapMultiTopologySvg
              model={model}
              role={activeState.role}
              seed={activeState.seed}
              layout={multiTopoLayout}
              activeCard={activeSpatialCard}
              onSelectRoute={actions.selectRoute}
            />
            <MapSpatialRoutesPanel
              model={model}
              role={activeState.role}
              seed={activeState.seed}
              cards={spatialCards}
              activeRouteId={activeState.route}
              onSelectRoute={actions.selectRoute}
            />
          </div>
          <MapZoneLedger model={model} zoneSummary={zoneSummary} />
          <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-team-scope-note">
            <Icon name="info" className="ic map-wb-inline-ic" />
            <span>
              2v2–4v4 模式专注地图物理尺度、多人数拓扑、纯格数空间距离与资源分布检视；需结合文明、开局流程或兵种攻防做策略推演，请通过页头「进入沙盘推演（1v1
              模型）」前往沙盘（沙盘当前基于 1v1 模型）。
            </span>
          </div>
          <MapProvenanceDetails model={model} role={activeState.role} />
        </>
      ) : topoLayout ? (
        <>
          <div className="map-wb-spatial-grid">
            <MapTopologySvg model={model} layout={topoLayout} seed={activeState.seed} seedLabel={formatSeedLabel(activeState.seed)} />
            <MapArena1v1SpatialPanel model={model} seed={activeState.seed} />
          </div>
          <MapZoneLedger model={model} zoneSummary={zoneSummary} />
          <MapProvenanceDetails model={model} />
        </>
      ) : null}
    </section>
  );
}
