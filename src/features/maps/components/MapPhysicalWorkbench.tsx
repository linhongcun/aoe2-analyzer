/**
 * 1v1 地图物理空间与时间账工作台总控容器（issue 1867，按需懒加载）。
 * 严守：零 <article>、零挂载期 setParams、useEffect 写 shareSearchRef（闭环 R2 P2-1）、
 * 精确冻结 renderAfterLedgers 挂载槽（issue 1868，issue 1867 阶段零空壳 DOM）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createMapAnalysisContext } from '../../../domain/mapAnalysis';
import { getMapHerdPresets, hasMapHerdChoice } from '../../../domain/mapHerdPresets';
import type { DistanceTier, MapStartingAssetSummary } from '../../../domain/mapModelTypes';
import { CivPicker } from '../../../shared/ui/CivPicker';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import { parseMapAnalysisParams, serializeMapAnalysisParams } from '../mapAnalysisParams';
import { computeTopologyLayout, type TopoTargetMarker } from '../mapTopologyLayout';
import type {
  MapAnalysisAge,
  MapAnalysisState,
  MapOverlayBuilding,
  MapPhysicalWorkbenchProps,
  MapWorkbenchActions,
  MapWorkbenchSlotContext,
} from '../mapWorkbenchContract';
import { GOLDPOS_OPTIONS } from '../mapWorkbenchGoldpos';
import {
  buildCivSpecialNotes,
  buildMapWorkbenchViewModel,
  formatNumber,
  formatSeedLabel,
  getProvenanceBadgeMeta,
  hasPendingCalibration,
  legalRangeTechsFor,
  normalizeStateWithCore,
  toggleRangeTech,
} from '../mapWorkbenchViewModel';
import { useMapRelicData } from '../useMapRelicData';
import { MapProvenanceDetails } from './MapProvenanceDetails';
import { MapRangeOverlayPanel } from './MapRangeOverlayPanel';
import { MapTimeLedgers } from './MapTimeLedgers';
import { MapTopologySvg } from './MapTopologySvg';
import { MapZoneLedger } from './MapZoneLedger';
import './map-workbench.css';
import './map-workbench-spatial.css';

const AGE_OPTIONS: readonly (readonly [MapAnalysisAge, string])[] = [
  [2, '封建'],
  [3, '城堡'],
  [4, '帝王'],
];

const SEED_OPTIONS: readonly (readonly [DistanceTier, string])[] = [
  ['min', '偏近'],
  ['typical', '典型'],
  ['max', '偏远'],
];

function formatCompactStart(assets: MapStartingAssetSummary, scoutZh: string): string {
  const parts = [`${assets.townCenterCount} TC`, `${assets.startingVillagers} 农`];
  if (assets.noHousesRequired) parts.push('免房');
  else parts.push(`${assets.scoutCount} ${scoutZh}`);
  return parts.join(' · ');
}

export default function MapPhysicalWorkbench({
  mapId,
  model,
  params,
  onUpdateParams,
  shareSearchRef,
  reselectToken,
  renderAfterLedgers,
}: MapPhysicalWorkbenchProps) {
  const { core, trees, retry: retryCoreTrees } = useCoreTrees();
  const relic = useMapRelicData();
  const [interactionNotice, setInteractionNotice] = useState<{ search: string; text: string } | null>(null);
  const [prevReselectToken, setPrevReselectToken] = useState(reselectToken);
  if (reselectToken !== prevReselectToken) {
    setPrevReselectToken(reselectToken);
    if (interactionNotice !== null) setInteractionNotice(null);
  }

  const parsed = useMemo(() => parseMapAnalysisParams(params), [params]);
  const ready = Boolean(core.data && trees.data);

  const analysisCtx = useMemo(() => (core.data && trees.data ? createMapAnalysisContext(core.data, trees.data) : null), [core.data, trees.data]);

  const normalized = useMemo(() => {
    if (!analysisCtx) return null;
    return normalizeStateWithCore(parsed.state, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx);
  }, [analysisCtx, parsed.state]);

  const activeState = normalized?.state ?? parsed.state;

  // R2 P2-1：在 useEffect 内同步经 core/trees 完整合法化后的查询串至 shareSearchRef，满足 react-hooks/refs
  useEffect(() => {
    if (!shareSearchRef) return;
    if (!ready || !normalized) {
      shareSearchRef.current = null;
      return;
    }
    shareSearchRef.current = serializeMapAnalysisParams(mapId, normalized.state, params).toString();
    return () => {
      shareSearchRef.current = null;
    };
  }, [shareSearchRef, ready, normalized, mapId, params]);

  const derived = useMemo(() => {
    if (!analysisCtx) return null;
    return buildMapWorkbenchViewModel({ model, state: activeState, analysisCtx, relicData: relic.data });
  }, [analysisCtx, model, activeState, relic.data]);

  const legalRangeTechs = useMemo(() => {
    if (!analysisCtx || activeState.overlay === 'none') return [];
    return legalRangeTechsFor(analysisCtx, Number(activeState.overlay), activeState.civ, activeState.age);
  }, [analysisCtx, activeState.overlay, activeState.civ, activeState.age]);

  const commitPatch = useCallback(
    (patch: Partial<MapAnalysisState>, explicitNotice?: string) => {
      const candidate: MapAnalysisState = { ...activeState, ...patch };
      if (!analysisCtx) {
        const nextParams = serializeMapAnalysisParams(mapId, candidate, params);
        setInteractionNotice(explicitNotice ? { search: nextParams.toString(), text: explicitNotice } : null);
        onUpdateParams(nextParams);
        return;
      }
      const nextNorm = normalizeStateWithCore(candidate, analysisCtx.core, analysisCtx.trees, analysisCtx.simCtx);
      const notice = [explicitNotice, nextNorm.statusNotice].filter(Boolean).join('；');
      const nextParams = serializeMapAnalysisParams(mapId, nextNorm.state, params);
      setInteractionNotice(notice ? { search: nextParams.toString(), text: notice } : null);
      onUpdateParams(nextParams);
    },
    [activeState, analysisCtx, mapId, onUpdateParams, params],
  );

  const actions = useMemo<MapWorkbenchActions>(
    () => ({
      patchState: commitPatch,
      switchAge: (age) => commitPatch({ age }),
      switchOverlay: (overlay: MapOverlayBuilding) => commitPatch({ overlay }),
      retryRelic: relic.retry,
    }),
    [commitPatch, relic.retry],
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
    if (!analysisCtx || !derived) return [];
    return buildCivSpecialNotes(model, activeState, derived, analysisCtx.core);
  }, [analysisCtx, derived, model, activeState]);

  const topoLayout = useMemo(() => {
    if (!analysisCtx || !derived) return null;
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
  }, [analysisCtx, derived, model, activeState]);

  const slotCtx = useMemo<MapWorkbenchSlotContext | null>(() => {
    if (!analysisCtx || !derived) return null;
    return {
      mapId,
      model,
      state: activeState,
      analysisCtx,
      relicData: relic.data,
      relicStatus: relic.status,
      derived,
      actions,
    };
  }, [analysisCtx, derived, mapId, model, activeState, relic.data, relic.status, actions]);

  const activeInteractionNotice = interactionNotice && interactionNotice.search === params.toString() ? interactionNotice.text : '';
  const liveNotice = activeInteractionNotice || normalized?.statusNotice || parsed.notices.join('；');

  return (
    <section className="map-wb" aria-labelledby="map-wb-title" data-testid="map-physical-workbench">
      {/* 工作台头部与 3 枚口径微标 */}
      <header className="map-wb-header">
        <div className="map-wb-title-row">
          <h4 id="map-wb-title" className="map-wb-title">
            <span className="ds-diamond" aria-hidden="true" />
            1v1 物理空间与时间账工作台
          </h4>
          <span className="map-wb-pill map-wb-pill-neutral nw">
            <span className="num nw">
              {model.topology.widthTiles} × {model.topology.heightTiles} 格
            </span>
            {!model.topology.hasWater ? ' · 陆图无水体' : ''}
          </span>
        </div>
        <p className="note map-wb-intro">同源读取固定 .dat 与 RMS 区间模型，切换文明、时代或生成档位时同步刷新 2D 拓扑、射程覆盖判定与 4 组时间账。</p>
        <div className="map-wb-provenance-badges" data-testid="map-wb-provenance-badges">
          <span className={`map-wb-pill map-wb-pill-${datBadge.tone} nw`}>
            <Icon name={datBadge.icon} className="ic map-wb-pill-ic" />
            {datBadge.label} · DE 188329
          </span>
          <span className={`map-wb-pill map-wb-pill-${rmsBadge.tone} nw`}>
            <Icon name={rmsBadge.icon} className="ic map-wb-pill-ic" />
            {rmsBadge.label} · {model.en} {model.rmsAnchor.scriptVersion}
          </span>
          {pendingCalibration && (
            <span className={`map-wb-pill map-wb-pill-${estBadge.tone} nw`} data-testid="map-wb-pending-badge">
              <Icon name={estBadge.icon} className="ic map-wb-pill-ic" />
              含待客户端校准项（部分距离区间）
            </span>
          )}
        </div>
      </header>

      {/* 统一共享控制栏 */}
      <div className="map-wb-controls" data-testid="map-wb-controls">
        <div className="map-wb-control-grid">
          <div className="map-wb-field map-wb-field-civ">
            <label htmlFor="map-wb-civ" className="map-wb-label">
              我方文明
            </label>
            <CivPicker id="map-wb-civ" label="我方文明" value={activeState.civ} onChange={(en) => commitPatch({ civ: en })} />
          </div>
          <div className="map-wb-field map-wb-field-opp">
            <label htmlFor="map-wb-opp" className="map-wb-label">
              对手文明
            </label>
            <CivPicker id="map-wb-opp" label="对手文明" value={activeState.opp} onChange={(en) => commitPatch({ opp: en })} />
          </div>
          <div className="map-wb-field">
            <span className="map-wb-label">时代</span>
            <div className="map-wb-seg" role="group" aria-label="时代">
              {AGE_OPTIONS.map(([ageVal, label]) => (
                <button
                  key={ageVal}
                  type="button"
                  className={activeState.age === ageVal ? 'on' : undefined}
                  aria-pressed={activeState.age === ageVal}
                  onClick={() => actions.switchAge(ageVal)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="map-wb-field">
            <span className="map-wb-label">随机生成档位</span>
            <div className="map-wb-seg" role="group" aria-label="随机生成档位">
              {SEED_OPTIONS.map(([tier, label]) => (
                <button
                  key={tier}
                  type="button"
                  className={activeState.seed === tier ? 'on' : undefined}
                  aria-pressed={activeState.seed === tier}
                  onClick={() => actions.patchState({ seed: tier })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="map-wb-scout-row">
          <div className="map-wb-scout-grid">
            {showHerdChoice && (
              <div className="map-wb-field">
                <span className="map-wb-label">起始牲畜</span>
                <div className="map-wb-seg" role="group" aria-label="起始牲畜">
                  {herdPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={activeState.herd === preset.id ? 'on' : undefined}
                      aria-pressed={activeState.herd === preset.id}
                      onClick={() => actions.patchState({ herd: preset.id })}
                    >
                      <span className="num nw">{preset.shortLabelZh}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="map-wb-field">
              <span className="map-wb-label">敌方主金位置</span>
              <div className="map-wb-seg" role="group" aria-label="敌方主金位置">
                {GOLDPOS_OPTIONS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={activeState.goldpos === id ? 'on' : undefined}
                    aria-pressed={activeState.goldpos === id}
                    onClick={() => actions.patchState({ goldpos: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="note map-wb-scout-note">
              按这一局看到的选。前金：敌方主金刷在朝你一侧的墙内；背金：刷在背对你的一侧。没侦察到就留在「未侦察」，压金结论会带前提。
            </p>
          </div>
        </div>

        {civNotices.length > 0 && (
          <div className="map-wb-notices" data-testid="map-wb-civ-notices">
            {civNotices.map((item) => (
              <div key={item.id} className={`map-wb-notice-bar is-${item.tone}`}>
                <Icon name={item.tone === 'warn' ? 'triangle-alert' : 'info'} className="ic map-wb-inline-ic" />
                <span>{item.text}</span>
              </div>
            ))}
          </div>
        )}

        {liveNotice && (
          <div className="map-wb-notice-bar is-status" role="status" aria-live="polite" data-testid="map-wb-status-notice">
            <Icon name="info" className="ic map-wb-inline-ic" />
            <span>{liveNotice}</span>
          </div>
        )}
      </div>

      {/* core / trees 异步加载态 */}
      {!ready && (core.error || trees.error) ? (
        <div className="map-wb-warn-box" role="alert">
          <p>游戏核心数据或科技树加载失败，暂无法计算物理空间与时间账。</p>
          <button type="button" className="map-wb-action-btn" onClick={retryCoreTrees}>
            重试加载数据
          </button>
        </div>
      ) : !ready || !analysisCtx || !derived || !topoLayout || !slotCtx ? (
        <p className="note map-wb-loading" role="status">
          正在加载地图物理分析引擎数据…
        </p>
      ) : (
        <>
          {/* 板块一：交互式 2D 比例拓扑图 + 射程覆盖隔墙检视 */}
          <div className="map-wb-spatial-grid">
            <MapTopologySvg
              model={model}
              layout={topoLayout}
              seedLabel={formatSeedLabel(activeState.seed)}
              posLabel={activeState.pos === 'offense' ? '敌墙外贴墙位' : '我方防守位'}
              pos={activeState.pos}
            />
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
          </div>

          {/* 板块二：三分区资源账本与开局规则 */}
          <MapZoneLedger
            model={model}
            zoneSummary={derived.zoneSummary}
            startingAssetsSelf={derived.startingAssetsSelf}
            startingAssetsOpp={derived.startingAssetsOpp}
            civNotices={civNotices}
          />

          {/* 板块三：竞技场物理时间账（4 组） */}
          <MapTimeLedgers model={model} analysisCtx={analysisCtx} state={activeState} derived={derived} relicStatus={relic.status} actions={actions} />

          {/* issue 1868 专属冻结挂载槽（issue 1867 阶段不传入且零空壳渲染） */}
          {renderAfterLedgers ? renderAfterLedgers(slotCtx) : null}

          {/* 板块四：物理模型来源与口径说明（默认折叠） */}
          <MapProvenanceDetails model={model} />
        </>
      )}
    </section>
  );
}
