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
  buildSpatialRouteCards,
  defaultEnemyAxisRouteFor,
  defaultPrimaryRouteFor,
  getSpatialRouteShortLabel,
  isEnemySpatialRoute,
  normalizePrimaryRouteId,
  resolveEnemyAxisMeta,
  type TeamMatchSize,
} from '../mapSpatialUi';
import { computeTopologyLayout, type TopoTargetMarker } from '../mapTopologyLayout';
import { resolveMapWorkbenchCapabilities } from '../mapWorkbenchCapabilities';
import type { MapAnalysisState, MapOverlayBuilding, MapPhysicalWorkbenchProps, MapWorkbenchActions, MapWorkbenchSlotContext } from '../mapWorkbenchContract';
import {
  buildCivSpecialNotes,
  buildMapWorkbenchViewModel,
  buildOpenMapBaseDerived,
  buildWorkbenchHeaderCopy,
  formatNumber,
  formatSeedLabel,
  getProvenanceBadgeMeta,
  hasPendingCalibration,
  legalRangeTechsFor,
  normalizeStateWithCore,
  toggleRangeTech,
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

function formatCompactStart(assets: MapStartingAssetSummary, scoutZh: string): string {
  const parts = [`${assets.townCenterCount} TC`, `${assets.startingVillagers} 农`];
  if (assets.noHousesRequired) parts.push('免房');
  else parts.push(`${assets.scoutCount} ${scoutZh}`);
  return parts.join(' · ');
}

export default function MapPhysicalWorkbench({
  mapId,
  model,
  availableSizes,
  params,
  onUpdateParams,
  shareSearchRef,
  reselectToken,
  renderAfterLedgers,
}: MapPhysicalWorkbenchProps) {
  const effectiveAvailableSizes = useMemo(() => availableSizes ?? getMapAvailableMatchSizes(mapId), [availableSizes, mapId]);
  const capabilities = useMemo(() => resolveMapWorkbenchCapabilities(model, effectiveAvailableSizes), [model, effectiveAvailableSizes]);

  const { core, trees, retry: retryCoreTrees } = useCoreTrees();
  const relic = useMapRelicData(capabilities.supports1v1WallLedgers);
  const [interactionNotice, setInteractionNotice] = useState<{ search: string; text: string } | null>(null);
  const [lastEnemyAxis, setLastEnemyAxis] = useState<{
    readonly size: MapMatchSize;
    readonly role: MapPlayerRole;
    readonly routeId: MapSpatialRouteId;
  } | null>(null);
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

  const normalized = useMemo(() => {
    if (!analysisCtx) return null;
    return normalizeStateWithCore(parsed.state, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx, { isOpenMap: capabilities.isOpenMap });
  }, [analysisCtx, parsed.state, capabilities.isOpenMap]);

  const activeState = normalized?.state ?? parsed.state;

  // 在 useEffect 内同步经 core/trees 完整合法化后的查询串至 shareSearchRef，满足 react-hooks/refs
  useEffect(() => {
    if (!shareSearchRef) return;
    if (!ready || !normalized) {
      shareSearchRef.current = null;
      return;
    }
    shareSearchRef.current = serializeMapAnalysisParams(mapId, normalized.state, params, { isOpenMap: capabilities.isOpenMap }).toString();
    return () => {
      shareSearchRef.current = null;
    };
  }, [shareSearchRef, ready, normalized, mapId, params, capabilities.isOpenMap]);

  const effectiveEnemyAxisRoute = useMemo<MapSpatialRouteId | null>(() => {
    if (activeState.size === '1v1') return null;
    if (isEnemySpatialRoute(activeState.route)) return activeState.route;
    if (lastEnemyAxis && lastEnemyAxis.size === activeState.size && lastEnemyAxis.role === activeState.role) {
      return lastEnemyAxis.routeId;
    }
    return defaultEnemyAxisRouteFor(activeState.size, activeState.role);
  }, [activeState.size, activeState.role, activeState.route, lastEnemyAxis]);

  const openBaseDerived = useMemo(() => {
    if (!analysisCtx || capabilities.viewMode !== 'open_1v1') return null;
    return buildOpenMapBaseDerived({ model, state: activeState, analysisCtx });
  }, [analysisCtx, capabilities.viewMode, model, activeState]);

  const derived = useMemo(() => {
    if (!analysisCtx || capabilities.viewMode === 'open_1v1') return null;
    return buildMapWorkbenchViewModel({
      model,
      state: activeState,
      analysisCtx,
      relicData: capabilities.supports1v1WallLedgers ? relic.data : null,
    });
  }, [analysisCtx, capabilities.viewMode, model, activeState, capabilities.supports1v1WallLedgers, relic.data]);

  const legalRangeTechs = useMemo(() => {
    if (!analysisCtx || capabilities.isOpenMap || activeState.overlay === 'none') return [];
    return legalRangeTechsFor(analysisCtx, Number(activeState.overlay), activeState.civ, activeState.age);
  }, [analysisCtx, capabilities.isOpenMap, activeState.overlay, activeState.civ, activeState.age]);

  const commitPatch = useCallback(
    (patch: Partial<MapAnalysisState>, explicitNotice?: string) => {
      const candidate: MapAnalysisState = { ...activeState, ...patch };
      const openOpts = { isOpenMap: capabilities.isOpenMap };
      if (!analysisCtx) {
        const nextParams = serializeMapAnalysisParams(mapId, candidate, params, openOpts);
        setInteractionNotice(explicitNotice ? { search: nextParams.toString(), text: explicitNotice } : null);
        onUpdateParams(nextParams);
        return;
      }
      const nextNorm = normalizeStateWithCore(candidate, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx, openOpts);
      const notice = [explicitNotice, nextNorm.statusNotice].filter(Boolean).join('；');
      const nextParams = serializeMapAnalysisParams(mapId, nextNorm.state, params, openOpts);
      setInteractionNotice(notice ? { search: nextParams.toString(), text: notice } : null);
      onUpdateParams(nextParams);
    },
    [activeState, analysisCtx, capabilities.isOpenMap, mapId, onUpdateParams, params],
  );

  const switchSize = useCallback(
    (nextSize: MapMatchSize) => {
      if (nextSize === activeState.size || !effectiveAvailableSizes.includes(nextSize)) return;
      const nextRole = defaultRoleForMatchSize(nextSize);
      const nextRoute = defaultPrimaryRouteFor(nextSize, nextRole);
      const resetGoldpos = activeState.goldpos !== 'unknown';
      const notice = resetGoldpos ? `已切换至 ${nextSize}，敌方主金位置已重置为「未侦察」。` : undefined;
      setLastEnemyAxis(null);
      commitPatch({ size: nextSize, role: nextRole, route: nextRoute, ...(resetGoldpos ? { goldpos: 'unknown' } : {}) }, notice);
    },
    [activeState.size, activeState.goldpos, effectiveAvailableSizes, commitPatch],
  );

  const switchRole = useCallback(
    (nextRole: MapPlayerRole) => {
      if (nextRole === activeState.role || !getAvailableRolesForMatchSize(activeState.size).includes(nextRole)) return;
      const nextRoute = defaultPrimaryRouteFor(activeState.size, nextRole);
      const resetGoldpos = activeState.goldpos !== 'unknown';
      const roleZh = nextRole === 'pocket' ? '内家' : '边家';
      const notice = resetGoldpos ? `已切换至${roleZh}，敌方主金位置已重置为「未侦察」。` : undefined;
      setLastEnemyAxis(null);
      commitPatch({ role: nextRole, route: nextRoute, ...(resetGoldpos ? { goldpos: 'unknown' } : {}) }, notice);
    },
    [activeState.size, activeState.role, activeState.goldpos, commitPatch],
  );

  const selectRoute = useCallback(
    (routeId: MapSpatialRouteId) => {
      if (activeState.size === '1v1') return;
      const canonicalId = normalizePrimaryRouteId(activeState.size, activeState.role, routeId);
      if (!canonicalId || canonicalId === activeState.route) return;
      if (isEnemySpatialRoute(canonicalId)) {
        const axisChanged = effectiveEnemyAxisRoute !== null && canonicalId !== effectiveEnemyAxisRoute;
        setLastEnemyAxis({ size: activeState.size, role: activeState.role, routeId: canonicalId });
        if (axisChanged && activeState.goldpos !== 'unknown') {
          const shortLabel = getSpatialRouteShortLabel(canonicalId);
          commitPatch({ route: canonicalId, goldpos: 'unknown' }, `已切换敌方目标路段（${shortLabel}），敌方主金位置已重置为「未侦察」。`);
          return;
        }
      } else if (effectiveEnemyAxisRoute !== null) {
        setLastEnemyAxis({ size: activeState.size, role: activeState.role, routeId: effectiveEnemyAxisRoute });
      }
      commitPatch({ route: canonicalId });
    },
    [activeState.size, activeState.role, activeState.route, activeState.goldpos, effectiveEnemyAxisRoute, commitPatch],
  );

  const actions = useMemo<MapWorkbenchActions>(
    () => ({
      patchState: commitPatch,
      switchSize,
      switchRole,
      selectRoute,
      switchAge: (age) => commitPatch({ age }),
      switchOverlay: (overlay: MapOverlayBuilding) => commitPatch({ overlay }),
      retryRelic: relic.retry,
    }),
    [commitPatch, switchSize, switchRole, selectRoute, relic.retry],
  );

  const handleToggleTech = useCallback(
    (techId: number) => {
      if (!analysisCtx) return;
      const nextRtech = toggleRangeTech(techId, activeState.rtech, legalRangeTechs, analysisCtx.core.techById);
      commitPatch({ rtech: nextRtech });
    },
    [analysisCtx, activeState.rtech, legalRangeTechs, commitPatch],
  );

  const pendingCalibration = useMemo(() => hasPendingCalibration(model), [model]);
  const herdPresets = useMemo(() => getMapHerdPresets(model), [model]);
  const showHerdChoice = useMemo(() => hasMapHerdChoice(model), [model]);
  const datBadge = getProvenanceBadgeMeta('dat_fixed');
  const rmsBadge = getProvenanceBadgeMeta('rms_script_bound');
  const estBadge = getProvenanceBadgeMeta('modeled_estimate');

  const civNotices = useMemo(() => {
    const base = capabilities.viewMode === 'open_1v1' ? openBaseDerived : derived;
    if (!analysisCtx || !base) return [];
    return buildCivSpecialNotes(model, activeState, base, analysisCtx.core);
  }, [analysisCtx, capabilities.viewMode, openBaseDerived, derived, model, activeState]);

  const topoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_1v1' || !analysisCtx || !derived) return null;
    const selfScoutId = derived.startingAssetsSelf.startingScoutUnitId;
    const oppScoutId = derived.startingAssetsOpp.startingScoutUnitId;
    const selfScoutZh = selfScoutId !== null ? (analysisCtx.core.unitById[selfScoutId]?.zh.replace('骑兵', '') ?? '斥候') : '斥候';
    const oppScoutZh = oppScoutId !== null ? (analysisCtx.core.unitById[oppScoutId]?.zh.replace('骑兵', '') ?? '斥候') : '斥候';
    const overlayName = activeState.overlay !== 'none' ? (analysisCtx.core.buildingById[Number(activeState.overlay)]?.zh ?? '') : '';
    const overlayLabel =
      activeState.overlay !== 'none' && derived.activeOverlayRange !== null ? `${overlayName} · 射程 ${formatNumber(derived.activeOverlayRange, 1)} 格` : null;
    const statuses: Partial<Record<TopoTargetMarker['id'], (typeof derived.rangeTargets)[number]['result']['status']>> = {};
    for (const row of derived.rangeTargets) {
      if (row.id !== 'backForest') statuses[row.id] = row.result.status;
    }
    return computeTopologyLayout({
      model,
      seed: activeState.seed,
      overlay: activeState.overlay,
      pos: activeState.pos,
      goldpos: activeState.goldpos,
      activeRangeTiles: derived.activeOverlayRange,
      overlayLabel,
      selfStartSummary: formatCompactStart(derived.startingAssetsSelf, selfScoutZh),
      oppStartSummary: formatCompactStart(derived.startingAssetsOpp, oppScoutZh),
      targetStatuses: statuses,
    });
  }, [capabilities.viewMode, analysisCtx, derived, model, activeState]);

  const spatialCards = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team') return [];
    return buildSpatialRouteCards(model, activeState.role);
  }, [capabilities.viewMode, model, activeState.role]);

  const activeSpatialCard = useMemo(() => {
    if (spatialCards.length === 0) return null;
    return spatialCards.find((card) => card.primaryRouteId === activeState.route) ?? spatialCards[0] ?? null;
  }, [spatialCards, activeState.route]);

  const multiTopoLayout = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team') return null;
    const routeId = activeState.route ?? defaultPrimaryRouteFor(model.matchSize, activeState.role);
    if (!routeId) return null;
    return computeMultiTopologyLayout({ model, role: activeState.role, activeRouteId: routeId, seed: activeState.seed });
  }, [capabilities.viewMode, model, activeState.role, activeState.route, activeState.seed]);

  const teamReferenceAxis = useMemo(() => {
    if (capabilities.viewMode !== 'closed_team' || model.matchSize === '1v1') return null;
    const meta = resolveEnemyAxisMeta(model.matchSize as TeamMatchSize, activeState.role, effectiveEnemyAxisRoute);
    return { fromLabel: meta.fromLabelZh, toAxisLabel: meta.targetAxisZh };
  }, [capabilities.viewMode, model.matchSize, activeState.role, effectiveEnemyAxisRoute]);

  const slotCtx = useMemo<MapWorkbenchSlotContext | null>(() => {
    if (!analysisCtx || !derived) return null;
    const relicData = capabilities.supports1v1WallLedgers ? relic.data : null;
    return { mapId, model, state: activeState, analysisCtx, relicData, relicStatus: relic.status, derived, actions };
  }, [analysisCtx, derived, mapId, model, activeState, capabilities.supports1v1WallLedgers, relic.data, relic.status, actions]);

  const activeInteractionNotice = interactionNotice && interactionNotice.search === params.toString() ? interactionNotice.text : '';
  const liveNotice = activeInteractionNotice || normalized?.statusNotice || parsed.notices.join('；');
  const activeSpec = MAP_RANKED_SIZE_SPECS[model.matchSize];
  const headerCopy = useMemo(
    () => buildWorkbenchHeaderCopy(model, { isOpenMap: capabilities.isOpenMap, isTeamSize: capabilities.isTeamSize, sizePresetZh: activeSpec.sizePresetZh }),
    [model, capabilities.isOpenMap, capabilities.isTeamSize, activeSpec.sizePresetZh],
  );
  const scoutName =
    analysisCtx && derived && derived.startingAssetsSelf.startingScoutUnitId !== null
      ? (analysisCtx.core.unitById[derived.startingAssetsSelf.startingScoutUnitId]?.zh ?? '斥候骑兵')
      : '斥候骑兵';

  const viewReady = Boolean(
    ready &&
    analysisCtx &&
    (capabilities.viewMode === 'open_1v1' ? openBaseDerived : derived && slotCtx && (capabilities.viewMode === 'closed_1v1' ? topoLayout : multiTopoLayout)),
  );

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      {/* 工作台头部与 3 枚口径微标 */}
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
            {datBadge.label} · DE 188329
          </span>
          <span className={`map-wb-pill map-wb-pill-${rmsBadge.tone} nw`}>
            <Icon name={rmsBadge.icon} className="ic map-wb-pill-ic" />
            {headerCopy.rmsPillText}
          </span>
          {pendingCalibration && (
            <span className={`map-wb-pill map-wb-pill-${estBadge.tone} nw`} data-testid="map-wb-pending-badge">
              <Icon name={estBadge.icon} className="ic map-wb-pill-ic" />
              {headerCopy.pendingPillText}
            </span>
          )}
        </div>
      </header>

      {/* 统一共享控制栏 */}
      <MapWorkbenchControls
        capabilities={capabilities}
        state={activeState}
        actions={actions}
        herdPresets={herdPresets}
        showHerdChoice={showHerdChoice}
        civNotices={civNotices}
        liveNotice={liveNotice}
      />

      {/* core / trees 异步加载态 */}
      {!ready && (core.error || trees.error) ? (
        <div className="map-wb-warn-box" role="alert">
          <p>游戏核心数据或科技树加载失败，暂无法计算物理空间与时间账。</p>
          <button type="button" className="map-wb-action-btn ds-surface" onClick={retryCoreTrees}>
            重试加载数据
          </button>
        </div>
      ) : !viewReady || !analysisCtx ? (
        <p className="note map-wb-loading" role="status">
          正在加载地图物理分析引擎数据…
        </p>
      ) : capabilities.viewMode === 'open_1v1' && openBaseDerived ? (
        <MapOpenWorkbenchBody model={model} analysisCtx={analysisCtx} state={activeState} openBaseDerived={openBaseDerived} civNotices={civNotices} />
      ) : capabilities.viewMode === 'closed_team' && multiTopoLayout && derived ? (
        <>
          {/* 团战区 1：多人数交互式 2D 比例拓扑图 + 角色空间距离检视 + 宽版隔墙射程覆盖 */}
          <div className="map-wb-spatial-grid">
            <MapMultiTopologySvg
              model={model}
              role={activeState.role}
              seed={activeState.seed}
              layout={multiTopoLayout}
              activeCard={activeSpatialCard}
              spatialRouteTravel={derived.spatialRouteTravel}
              scoutName={scoutName}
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

          <MapRangeOverlayPanel
            model={model}
            core={analysisCtx.core}
            trees={analysisCtx.trees}
            state={activeState}
            activeOverlayRange={derived.activeOverlayRange}
            legalRangeTechs={legalRangeTechs}
            rangeTargets={derived.rangeTargets}
            actions={actions}
            onToggleTech={handleToggleTech}
            wide
            referenceAxis={teamReferenceAxis}
          />

          {/* 团战区 2：三分区资源账本与开局规则 */}
          <MapZoneLedger
            model={model}
            zoneSummary={derived.zoneSummary}
            startingAssetsSelf={derived.startingAssetsSelf}
            startingAssetsOpp={derived.startingAssetsOpp}
            civNotices={civNotices}
          />

          {/* 团战区 3：纯文本范围说明条（零链接、零时间账、零战术卡） */}
          <div className="map-wb-notice-bar is-status map-wb-scope-note ds-row" data-testid="map-wb-team-scope-note">
            <Icon name="info" className="ic map-wb-inline-ic" />
            <span>
              2v2–4v4 模式专注地图物理尺度、多人数拓扑、空间距离与资源分布检视；1v1 物理时间账、战术推演卡与开局规划联动请切回 1v1 模式或在独立沙盘模块查看。
            </span>
          </div>

          {/* 团战区 4：物理模型来源与口径说明（默认折叠，窄屏首列冻结） */}
          <MapProvenanceDetails model={model} role={activeState.role} />
        </>
      ) : derived && slotCtx ? (
        <>
          {/* 1v1 既有五区（零回归） */}
          {topoLayout && (
            <div className="map-wb-spatial-grid">
              <MapTopologySvg
                model={model}
                layout={topoLayout}
                seedLabel={formatSeedLabel(activeState.seed)}
                posLabel={activeState.pos === 'offense' ? '敌墙外贴墙位' : '我方防守位'}
                pos={activeState.pos}
              />
              {capabilities.supportsWallRangeOverlay && (
                <MapRangeOverlayPanel
                  model={model}
                  core={analysisCtx.core}
                  trees={analysisCtx.trees}
                  state={activeState}
                  activeOverlayRange={derived.activeOverlayRange}
                  legalRangeTechs={legalRangeTechs}
                  rangeTargets={derived.rangeTargets}
                  actions={actions}
                  onToggleTech={handleToggleTech}
                />
              )}
            </div>
          )}

          <MapZoneLedger
            model={model}
            zoneSummary={derived.zoneSummary}
            startingAssetsSelf={derived.startingAssetsSelf}
            startingAssetsOpp={derived.startingAssetsOpp}
            civNotices={civNotices}
          />

          {capabilities.supports1v1WallLedgers && (
            <MapTimeLedgers model={model} analysisCtx={analysisCtx} state={activeState} derived={derived} relicStatus={relic.status} actions={actions} />
          )}

          {capabilities.supportsArenaTactics && renderAfterLedgers ? renderAfterLedgers(slotCtx) : null}

          <MapProvenanceDetails model={model} />
        </>
      ) : null}
    </section>
  );
}
