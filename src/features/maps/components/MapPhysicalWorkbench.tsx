/**
 * 多规模（1v1–4v4）地图物理建模工作台总控容器（Issue 1867 / Issue 1952，按需懒加载）。
 * 严守：零 <article>、零挂载期 setParams、useEffect 写 shareSearchRef、
 * 1v1 完整保留五区（含时间账与 renderAfterLedgers 战术卡），2v2–4v4 严格仅渲染纯物理四区。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getMapAvailableMatchSizes } from '../../../data/mapModels';
import { createMapAnalysisContext } from '../../../domain/mapAnalysis';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import type { MapMatchSize, MapPlayerRole, MapSpatialRouteId, MapStartingAssetSummary } from '../../../domain/mapModelTypes';
import { defaultRoleForMatchSize, getAvailableRolesForMatchSize, MAP_RANKED_SIZE_SPECS } from '../../../domain/mapSpatial';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeMultiTopologyLayout } from '../mapMultiTopologyLayout';
import {
  buildSpatialRouteCards, defaultEnemyAxisRouteFor, defaultPrimaryRouteFor, getSpatialRouteShortLabel,
  isEnemySpatialRoute, normalizePrimaryRouteId, resolveEnemyAxisMeta, type TeamMatchSize,
} from '../mapSpatialUi';
import { computeTopologyLayout, type TopoTargetMarker } from '../mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapOverlayBuilding, MapPhysicalWorkbenchProps, MapWorkbenchActions, MapWorkbenchSlotContext } from '../mapWorkbenchContract';
import {
  buildCivSpecialNotes, buildMapWorkbenchViewModel, buildOpenMapBaseDerived, buildWorkbenchHeaderCopy,
  formatNumber, formatSeedLabel, getProvenanceBadgeMeta, hasPendingCalibration, legalRangeTechsFor, normalizeStateWithCore, toggleRangeTech,
} from '../mapWorkbenchViewModel';
import { useMapRelicData } from '../useMapRelicData';
import { MapMultiTopologySvg } from './MapMultiTopologySvg';
import { MapOpenWorkbenchBody } from './MapOpenWorkbenchBody';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapRangeOverlayPanel } from './MapRangeOverlayPanel';
import { MapSpatialRoutesPanel } from './MapSpatialRoutesPanel';
import { MapTimeLedgers } from './MapTimeLedgers';
import { MapTopologySvg } from './MapTopologySvg';
import { MapWorkbenchControls } from './MapWorkbenchControls';
import { MapZoneLedger } from './MapZoneLedger';
import './map-workbench.css';
import './map-workbench-spatial.css';
import './map-workbench-multisize.css';
import './map-workbench-open.css';

const formatCompactStart = (assets: MapStartingAssetSummary, scoutZh: string) =>
  `${assets.townCenterCount} TC · ${assets.startingVillagers} 农 · ${assets.noHousesRequired ? '免房' : `${assets.scoutCount} ${scoutZh}`}`;

export default function MapPhysicalWorkbench({
  mapId, model, availableSizes, params, onUpdateParams, shareSearchRef, reselectToken, renderAfterLedgers,
}: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getMapAvailableMatchSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);
  const { core, trees, retry: retryCoreTrees } = useCoreTrees();
  const relic = useMapRelicData(capabilities.supports1v1WallLedgers);
  const [interactionNotice, setInteractionNotice] = useState<{ search: string; text: string } | null>(null);
  const [lastEnemyAxis, setLastEnemyAxis] = useState<{ readonly size: MapMatchSize; readonly role: MapPlayerRole; readonly routeId: MapSpatialRouteId } | null>(null);
  const [prevReselectToken, setPrevReselectToken] = useState(reselectToken);
  if (reselectToken !== prevReselectToken) {
    setPrevReselectToken(reselectToken);
    if (interactionNotice !== null) setInteractionNotice(null);
  }

  const parsed = useMemo(
    () => parseMapAnalysisParams(params, { availableSizes: effectiveAvailableSizes, mapName: model.name, isOpenMap: capabilities.isOpenMap }),
    [params, effectiveAvailableSizes, model.name, capabilities.isOpenMap],
  );
  const ready = Boolean(core.data && trees.data);
  const analysisCtx = useMemo(() => (core.data && trees.data ? createMapAnalysisContext(core.data, trees.data) : null), [core.data, trees.data]);
  const normalized = useMemo(
    () => (analysisCtx ? normalizeStateWithCore(parsed.state, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx, { isOpenMap: capabilities.isOpenMap }) : null),
    [analysisCtx, parsed.state, capabilities.isOpenMap],
  );
  const activeState = normalized?.state ?? parsed.state;

  useEffect(() => {
    if (!shareSearchRef) return;
    if (!ready || !normalized) { shareSearchRef.current = null; return; }
    shareSearchRef.current = serializeMapAnalysisParams(mapId, normalized.state, params, { isOpenMap: capabilities.isOpenMap }).toString();
    return () => { shareSearchRef.current = null; };
  }, [shareSearchRef, ready, normalized, mapId, params, capabilities.isOpenMap]);

  const effectiveEnemyAxisRoute = useMemo<MapSpatialRouteId | null>(() => {
    if (activeState.size === '1v1') return null;
    if (isEnemySpatialRoute(activeState.route)) return activeState.route;
    if (lastEnemyAxis && lastEnemyAxis.size === activeState.size && lastEnemyAxis.role === activeState.role) return lastEnemyAxis.routeId;
    return defaultEnemyAxisRouteFor(activeState.size, activeState.role);
  }, [activeState.size, activeState.role, activeState.route, lastEnemyAxis]);

  const openBaseDerived = useMemo(
    () => (analysisCtx && capabilities.viewMode === 'open_1v1' ? buildOpenMapBaseDerived({ model, state: activeState, analysisCtx }) : null),
    [analysisCtx, capabilities.viewMode, model, activeState],
  );
  const derived = useMemo(
    () => (analysisCtx && capabilities.viewMode !== 'open_1v1' ? buildMapWorkbenchViewModel({ model, state: activeState, analysisCtx, relicData: capabilities.supports1v1WallLedgers ? relic.data : null }) : null),
    [analysisCtx, capabilities.viewMode, model, activeState, capabilities.supports1v1WallLedgers, relic.data],
  );
  const legalRangeTechs = useMemo(
    () => (analysisCtx && !capabilities.isOpenMap && activeState.overlay !== 'none' ? legalRangeTechsFor(analysisCtx, Number(activeState.overlay), activeState.civ, activeState.age) : []),
    [analysisCtx, capabilities.isOpenMap, activeState.overlay, activeState.civ, activeState.age],
  );

  const commitPatch = useCallback((patch: Partial<MapAnalysisState>, explicitNotice?: string) => {
    const candidate: MapAnalysisState = { ...activeState, ...patch };
    const openOpts = { isOpenMap: capabilities.isOpenMap };
    const nextNorm = analysisCtx ? normalizeStateWithCore(candidate, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx, openOpts) : null;
    const notice = [explicitNotice, nextNorm?.statusNotice].filter(Boolean).join('；');
    const nextParams = serializeMapAnalysisParams(mapId, nextNorm?.state ?? candidate, params, openOpts);
    setInteractionNotice(notice ? { search: nextParams.toString(), text: notice } : null);
    onUpdateParams(nextParams);
  }, [activeState, analysisCtx, capabilities.isOpenMap, mapId, onUpdateParams, params]);

  const switchSize = useCallback((nextSize: MapMatchSize) => {
    if (nextSize === activeState.size || !effectiveAvailableSizes.includes(nextSize)) return;
    const nextRole = defaultRoleForMatchSize(nextSize);
    const resetGold = activeState.goldpos !== 'unknown';
    setLastEnemyAxis(null);
    commitPatch({ size: nextSize, role: nextRole, route: defaultPrimaryRouteFor(nextSize, nextRole), ...(resetGold ? { goldpos: 'unknown' } : {}) }, resetGold ? `已切换至 ${nextSize}，敌方主金位置已重置为「未侦察」。` : undefined);
  }, [activeState.size, activeState.goldpos, effectiveAvailableSizes, commitPatch]);

  const switchRole = useCallback((nextRole: MapPlayerRole) => {
    if (nextRole === activeState.role || !getAvailableRolesForMatchSize(activeState.size).includes(nextRole)) return;
    const resetGold = activeState.goldpos !== 'unknown';
    setLastEnemyAxis(null);
    commitPatch({ role: nextRole, route: defaultPrimaryRouteFor(activeState.size, nextRole), ...(resetGold ? { goldpos: 'unknown' } : {}) }, resetGold ? `已切换至${nextRole === 'pocket' ? '内家' : '边家'}，敌方主金位置已重置为「未侦察」。` : undefined);
  }, [activeState.size, activeState.role, activeState.goldpos, commitPatch]);

  const selectRoute = useCallback((routeId: MapSpatialRouteId) => {
    if (activeState.size === '1v1') return;
    const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId);
    if (!canonicalId || canonicalId === activeState.route) return;
    if (isEnemySpatialRoute(canonicalId)) {
      const axisChanged = effectiveEnemyAxisRoute !== null && canonicalId !== effectiveEnemyAxisRoute;
      setLastEnemyAxis({ size: activeState.size, role: activeState.role, routeId: canonicalId });
      if (axisChanged && activeState.goldpos !== 'unknown') {
        commitPatch({ route: canonicalId, goldpos: 'unknown' }, `已切换敌方目标路段（${getSpatialRouteShortLabel(canonicalId)}），敌方主金位置已重置为「未侦察」。`);
        return;
      }
    } else if (effectiveEnemyAxisRoute !== null) {
      setLastEnemyAxis({ size: activeState.size, role: activeState.role, routeId: effectiveEnemyAxisRoute });
    }
    commitPatch({ route: canonicalId });
  }, [activeState.size, activeState.role, activeState.route, activeState.goldpos, effectiveEnemyAxisRoute, commitPatch]);

  const actions = useMemo<MapWorkbenchActions>(
    () => ({ patchState: commitPatch, switchSize, switchRole, selectRoute, switchAge: (age) => commitPatch({ age }), switchOverlay: (overlay: MapOverlayBuilding) => commitPatch({ overlay }), retryRelic: relic.retry }),
    [commitPatch, switchSize, switchRole, selectRoute, relic.retry],
  );
  const handleToggleTech = useCallback((techId: number) => {
    if (analysisCtx) commitPatch({ rtech: toggleRangeTech(techId, activeState.rtech, legalRangeTechs, analysisCtx.core.techById) });
  }, [analysisCtx, activeState.rtech, legalRangeTechs, commitPatch]);

  const pendingCalibration = useMemo(() => hasPendingCalibration(model), [model]);
  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);
  const [datBadge, rmsBadge, estBadge] = (['dat_fixed', 'rms_script_bound', 'modeled_estimate'] as const).map(getProvenanceBadgeMeta);
  const civNotices = useMemo(() => {
    const base = capabilities.viewMode === 'open_1v1' ? openBaseDerived : derived;
    return analysisCtx && base ? buildCivSpecialNotes(model, activeState, base, analysisCtx.core) : [];
  }, [analysisCtx, capabilities.viewMode, openBaseDerived, derived, model, activeState]);

  const topoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_1v1' || !analysisCtx || !derived) return null;
    const scoutZh = (id: number | null) => (id !== null ? (analysisCtx.core.unitById[id]?.zh.replace('骑兵', '') ?? '斥候') : '斥候');
    const overlayName = activeState.overlay !== 'none' ? (analysisCtx.core.buildingById[Number(activeState.overlay)]?.zh ?? '') : '';
    const statuses: Partial<Record<TopoTargetMarker['id'], (typeof derived.rangeTargets)[number]['result']['status']>> = {};
    for (const row of derived.rangeTargets) if (row.id !== 'backForest') statuses[row.id] = row.result.status;
    return computeTopologyLayout({
      model, seed: activeState.seed, overlay: activeState.overlay, pos: activeState.pos, goldpos: activeState.goldpos,
      activeRangeTiles: derived.activeOverlayRange,
      overlayLabel: activeState.overlay !== 'none' && derived.activeOverlayRange !== null ? `${overlayName} · 射程 ${formatNumber(derived.activeOverlayRange, 1)} 格` : null,
      selfStartSummary: formatCompactStart(derived.startingAssetsSelf, scoutZh(derived.startingAssetsSelf.startingScoutUnitId)),
      oppStartSummary: formatCompactStart(derived.startingAssetsOpp, scoutZh(derived.startingAssetsOpp.startingScoutUnitId)),
      targetStatuses: statuses,
    });
  }, [capabilities.viewMode, analysisCtx, derived, model, activeState]);

  const spatialCards = useMemo(() => (capabilities.viewMode === 'closed_team' ? buildSpatialRouteCards(model, activeState.role) : []), [capabilities.viewMode, model, activeState.role]);
  const activeSpatialCard = useMemo(() => spatialCards.find((c) => c.primaryRouteId === activeState.route) ?? spatialCards[0] ?? null, [spatialCards, activeState.route]);
  const multiTopoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team') return null;
    const routeId = activeState.route ?? defaultPrimaryRouteFor(model.matchSize, activeState.role);
    return routeId ? computeMultiTopologyLayout({ model, role: activeState.role, activeRouteId: routeId, seed: activeState.seed }) : null;
  }, [capabilities.viewMode, model, activeState.role, activeState.route, activeState.seed]);
  const teamReferenceAxis = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team' || model.matchSize === '1v1') return null;
    const meta = resolveEnemyAxisMeta(model.matchSize as TeamMatchSize, activeState.role, effectiveEnemyAxisRoute);
    return { fromLabel: meta.fromLabelZh, toAxisLabel: meta.targetAxisZh };
  }, [capabilities.viewMode, model.matchSize, activeState.role, effectiveEnemyAxisRoute]);
  const slotCtx = useMemo<MapWorkbenchSlotContext | null>(
    () => (analysisCtx && derived ? { mapId, model, state: activeState, analysisCtx, relicData: capabilities.supports1v1WallLedgers ? relic.data : null, relicStatus: relic.status, derived, actions } : null),
    [analysisCtx, derived, mapId, model, activeState, capabilities.supports1v1WallLedgers, relic.data, relic.status, actions],
  );

  const liveNotice = (interactionNotice?.search === params.toString() ? interactionNotice.text : '') || normalized?.statusNotice || parsed.notices.join('；');
  const headerCopy = useMemo(
    () => buildWorkbenchHeaderCopy(model, { isOpenMap: capabilities.isOpenMap, isTeamSize: capabilities.isTeamSize, sizePresetZh: MAP_RANKED_SIZE_SPECS[model.matchSize].sizePresetZh }),
    [model, capabilities.isOpenMap, capabilities.isTeamSize],
  );
  const scoutName = analysisCtx && derived?.startingAssetsSelf.startingScoutUnitId != null ? (analysisCtx.core.unitById[derived.startingAssetsSelf.startingScoutUnitId]?.zh ?? '斥候骑兵') : '斥候骑兵';
  const viewReady = Boolean(ready && analysisCtx && (capabilities.viewMode === 'open_1v1' ? openBaseDerived : derived && slotCtx && (capabilities.viewMode === 'closed_1v1' ? topoLayout : multiTopoLayout)));
  const rangePanelProps = analysisCtx && derived
    ? { model, core: analysisCtx.core, trees: analysisCtx.trees, state: activeState, activeOverlayRange: derived.activeOverlayRange, legalRangeTechs, rangeTargets: derived.rangeTargets, actions, onToggleTech: handleToggleTech }
    : null;
  const zoneLedgerNode = derived && (
    <MapZoneLedger model={model} zoneSummary={derived.zoneSummary} startingAssetsSelf={derived.startingAssetsSelf} startingAssetsOpp={derived.startingAssetsOpp} civNotices={civNotices} />
  );

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      <header className="map-wb-header ds-stack-md">
        <div className="map-wb-title-row ds-row-wrap-between">
          <h4 id="map-wb-title" className="map-wb-title ds-row"><span className="ds-diamond" aria-hidden="true" />{headerCopy.title}</h4>
          <span className="map-wb-pill map-wb-pill-neutral nw"><span className="num nw">{model.topology.widthTiles} × {model.topology.heightTiles} 格</span>{headerCopy.metaSuffix}</span>
        </div>
        <p className="note map-wb-intro">{headerCopy.intro}</p>
        <div className="map-wb-provenance-badges ds-wrap" data-testid="map-wb-provenance-badges">
          {([
            [datBadge!, `${datBadge!.label} · DE 188329`, undefined],
            [rmsBadge!, headerCopy.rmsPillText, undefined],
            ...(pendingCalibration ? ([[estBadge!, headerCopy.pendingPillText, 'map-wb-pending-badge']] as const) : []),
          ] as const).map(([badge, text, tid], i) => (
            <span key={i} className={`map-wb-pill map-wb-pill-${badge.tone} nw`} data-testid={tid}><Icon name={badge.icon} className="ic map-wb-pill-ic" />{text}</span>
          ))}
        </div>
      </header>

      <MapWorkbenchControls capabilities={capabilities} state={activeState} actions={actions} herdPresets={herdPresets} showHerdChoice={showHerdChoice} civNotices={civNotices} liveNotice={liveNotice} />

      {!ready && (core.error || trees.error) ? (
        <div className="map-wb-warn-box" role="alert">
          <p>游戏核心数据或科技树加载失败，暂无法计算物理空间与时间账。</p>
          <button type="button" className="map-wb-action-btn ds-surface" onClick={retryCoreTrees}>重试加载数据</button>
        </div>
      ) : !viewReady || !analysisCtx ? (
        <p className="note map-wb-loading" role="status">正在加载地图物理分析引擎数据…</p>
      ) : capabilities.viewMode === 'open_1v1' && openBaseDerived ? (
        <MapOpenWorkbenchBody model={model} analysisCtx={analysisCtx} state={activeState} openBaseDerived={openBaseDerived} civNotices={civNotices} />
      ) : capabilities.viewMode === 'closed_team' && multiTopoLayout && derived && rangePanelProps ? (
        <>
          <div className="map-wb-spatial-grid">
            <MapMultiTopologySvg model={model} role={activeState.role} seed={activeState.seed} layout={multiTopoLayout} activeCard={activeSpatialCard} spatialRouteTravel={derived.spatialRouteTravel} scoutName={scoutName} onSelectRoute={actions.selectRoute} />
            <MapSpatialRoutesPanel model={model} role={activeState.role} seed={activeState.seed} cards={spatialCards} activeRouteId={activeState.route} onSelectRoute={actions.selectRoute} />
          </div>
          <MapRangeOverlayPanel {...rangePanelProps} wide referenceAxis={teamReferenceAxis} />
          {zoneLedgerNode}
          <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-team-scope-note">
            <Icon name="info" className="ic map-wb-inline-ic" />
            <span>2v2–4v4 模式专注地图物理尺度、多人数拓扑、空间距离与资源分布检视；1v1 物理时间账、战术推演卡与开局规划联动请切回 1v1 模式或在独立沙盘模块查看。</span>
          </div>
          <MapProvenanceDetails model={model} role={activeState.role} />
        </>
      ) : derived && slotCtx && rangePanelProps ? (
        <>
          {topoLayout && (
            <div className="map-wb-spatial-grid">
              <MapTopologySvg model={model} layout={topoLayout} seedLabel={formatSeedLabel(activeState.seed)} posLabel={activeState.pos === 'offense' ? '敌墙外贴墙位' : '我方防守位'} pos={activeState.pos} />
              {capabilities.supportsWallRangeOverlay && <MapRangeOverlayPanel {...rangePanelProps} />}
            </div>
          )}
          {zoneLedgerNode}
          {capabilities.supports1v1WallLedgers && <MapTimeLedgers model={model} analysisCtx={analysisCtx} state={activeState} derived={derived} relicStatus={relic.status} actions={actions} />}
          {capabilities.supportsArenaTactics && renderAfterLedgers ? renderAfterLedgers(slotCtx) : null}
          <MapProvenanceDetails model={model} />
        </>
      ) : null}
    </section>
  );
}
