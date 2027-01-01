/** 沙盘单方案同刻阅读视图主容器：串联四格页头、四主页签（懒载反事实）、播放器、持续生产与单位 PK 导出。 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { civByEn } from '../../../data';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { findTimelineSeriesSampleAt } from '../../../domain/buildSim';
import { isTimelineCombatUnit } from '../../../domain/buildSimTimelineSeries';
import { hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { formatBfTierLabelZh, resolveMapCalibrationSummary } from '../../../domain/mapCalibrationSummary';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { evaluateCounterfactualApplicability, type CounterfactualKind } from '../../../domain/sandboxCounterfactualMeta';
import { formatSandboxClock } from '../../../domain/sandboxClock';
import { evaluateUnitCombatEligibility, findFirstCombatUnitTime, lastCombatBatchDoneAt } from '../../../domain/sandboxCombatEligibility';
import { isWithinEffectiveWindow, resolveMilestones, resolveSandboxVillagerPeak } from '../../../domain/sandboxReadingModel';
import { resolveBaseStateAt } from '../../../domain/sandboxRollingLedger';
import { effectiveTimelineEndSec, extractSandboxSnapshotAt } from '../../../domain/sandboxSnapshot';
import { LazyBoundary } from '../../../shared/ui/LazyBoundary';
import { TimelineChart } from '../TimelineChart';
import { fallbackTimelineSeriesFromSteps, resolveDefaultCursor } from '../timelineChartModel';
import { buildView } from '../timelineModel';
import { countDraftOverrides, customBuildConfigKey, hasCustomOverrides } from './customBuildCodec';
import type { CustomBuildResultProps } from './customBuildResultTypes';
import { previewSteadyState, targetAgeTiming } from './plannerAdapter';
import { SandboxBaseStage } from './SandboxBaseStage';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { SandboxMiniPlayer } from './SandboxMiniPlayer';
import { resolveSandboxMiniPlayerEligibility } from './sandboxMiniPlayerModel';
import { SandboxPlanHeader } from './SandboxPlanHeader';
import { SandboxProductionHandoff } from './SandboxProductionHandoffCard';
import { SandboxReadingTabs } from './SandboxReadingTabs';
import { SandboxResourceLedger } from './SandboxResourceLedger';
import { SandboxResultActions, sandboxExportBlocked } from './SandboxResultActions';
import { evaluateSandboxMineDepletion, SandboxMobileResultBar, SandboxResultBanners, summarizeDraftBuildingCost } from './SandboxResultFooter';
import { SandboxResultSecondaryPanels } from './SandboxResultSecondaryPanels';
import { SandboxResultTimePlayer } from './SandboxResultTimePlayer';
import { resolveSandboxStartState } from './sandboxStartState';
import { SandboxStepList } from './SandboxStepList';
import { counterfactualTitleId, useCounterfactualTasks } from './useCounterfactualTask';
import { useCurveCommitAnchor } from './useCurveCommitAnchor';
import { useRetryableModule } from './useRetryableModule';
import { useSandboxDuelModal } from './useSandboxDuelModal';
import { useSandboxOpeningText } from './useSandboxOpeningText';
import { useSandboxReadingState } from './useSandboxReadingState';
import { useSandboxResultSharing } from './useSandboxResultSharing';

const CF_CHUNK_RE = /^\/(?:assets\/SandboxCounterfactualTab-[^/]+\.js|src\/features\/builds\/custom\/SandboxCounterfactualTab\.tsx)$/;
const DUEL_MODAL_CHUNK_RE = /^\/(?:assets\/SandboxDuelExportModal-[^/]+\.js|src\/features\/builds\/custom\/SandboxDuelExportModal\.tsx)$/;
const loadCounterfactualTab = () => import('./SandboxCounterfactualTab');
const loadDuelExportModal = () => import('./SandboxDuelExportModal');

function SandboxDuelLoadDialog({
  failed,
  onRetry,
  onClose,
}: {
  readonly failed: boolean;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}) {
  const focusBtnRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    focusBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <div className="sbx-duel-load-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="sbx-duel-load-dialog"
        role={failed ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label="送入单位 PK"
        data-testid={failed ? 'sbx-duel-load-error' : 'sbx-duel-load-pending'}
      >
        <p className="sbx-duel-load-msg" role="status" aria-live="polite">
          {failed ? '单位 PK 导出窗口加载失败，当前方案已保留。' : '正在加载单位 PK 导出窗口…'}
        </p>
        <div className="sbx-compare-actions">
          {failed && (
            <button ref={focusBtnRef} type="button" className="sbx-compare-btn is-primary" data-testid="sbx-duel-retry-btn" onClick={onRetry}>
              重试
            </button>
          )}
          <button ref={failed ? undefined : focusBtnRef} type="button" className="sbx-compare-btn" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

const AGE_SHORT: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };
const WALK_LABEL: Record<number, string> = { 2: '近 2 格', 4: '中 4 格', 7: '远 7 格' };

export function CustomBuildResult(props: CustomBuildResultProps) {
  const {
    draft,
    resultGeneration,
    result,
    baseline,
    recommendations,
    shareQuery,
    core,
    ctx,
    snapshotLookup,
    trialKind = null,
    isDefaultPreview = false,
    blackForestChoke = null,
    requestedTier,
    onSelectResultTier,
    hasInvalidHorizon = false,
    hasOpeningBlocked = false,
    suppressAlert = false,
    isDirty = false,
    isSolving = false,
    isMapSwitching = false,
    solverError = false,
    previewOk = true,
    onGenerate,
    onAdjustStartField,
    onRecoverStandard,
    renderSnapshotActions,
    updateOverrides,
    resetOverrides,
    setStep,
    onEdit,
    onRevealConfigSection,
    summaryTotalVillagers = null,
    summaryTargetAge,
    onOpenSummary,
    onAddGoldRelocate,
    onRevealHarassment,
    onApplyGoldRelocateStrategy,
    onApplyArenaBuyStone,
    restoredReading,
    onSaveReading,
    chartPrefs,
    onChartPrefsChange,
  } = props;

  const timeline = result.timeline ?? null;
  const order = result.order ?? result.bestAttempt?.order ?? null;
  const unitNames = useMemo(() => Object.fromEntries(core.units.map((u) => [String(u.id), u.zh])), [core]);
  const v = useMemo(() => (timeline ? buildView(timeline, (id) => unitNames[id] ?? id) : null), [timeline, unitNames]);
  const [showAssume, setShowAssume] = useState(false);
  const duel = useSandboxDuelModal();

  const previewInvalid = hasInvalidHorizon || hasOpeningBlocked || !previewOk;
  const blocked = sandboxExportBlocked({ isDirty, previewInvalid, solverError, resultStatus: result.status, isSolving }) || isMapSwitching;
  const hasFixedResultBar = previewInvalid || solverError || isDirty || result.status !== 'feasible';
  const canRegenerate = !isSolving && !previewInvalid && Boolean(onGenerate);
  const wasInfeasible = result.status !== 'feasible';
  const isBfTrial = trialKind === 'bf_1v1';
  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const targetZh = AGE_SHORT_ZH[goal.targetAge]!;
  const summaryTargetZh = AGE_SHORT_ZH[summaryTargetAge ?? goal.targetAge]!;
  const civ = civByEn(goal.civ);

  const resultOpening = useMemo(() => resolveSandboxStartState(draft.civ, draft.mapId, core, ctx.trees, draft.opening).resolved, [draft.civ, draft.mapId, draft.opening, core, ctx.trees]);
  const startScouts = result.milestones?.startingMilitary ?? resultOpening.scouts;
  const resultHeadingText = `${civByEn(draft.civ)?.zh ?? '通用文明'} · ${AGE_SHORT[draft.targetAge]} · ${resultOpening.displayTitleZh}`;

  const { open: duelOpen, close: duelClose } = duel;
  useEffect(() => {
    if (blocked && duelOpen) duelClose(false);
  }, [blocked, duelOpen, duelClose]);

  const series = useMemo(() => (timeline && v ? (timeline.timelineSeries ?? fallbackTimelineSeriesFromSteps(timeline, v)) : null), [timeline, v]);
  const villagerPeak = useMemo(() => resolveSandboxVillagerPeak(series), [series]);
  const effectiveEndSec = useMemo(() => (timeline ? effectiveTimelineEndSec(timeline) : 0), [timeline]);
  const defaultAnchorSec = useMemo(() => (v && series ? resolveDefaultCursor(v, series).sec : effectiveEndSec), [v, series, effectiveEndSec]);
  const configKey = useMemo(() => customBuildConfigKey(draft), [draft]);

  const reading = useSandboxReadingState({
    timeline,
    order,
    resultGeneration,
    configKey,
    hasOverrides: hasCustomOverrides(draft.overrides),
    isFeasible: result.status === 'feasible',
    isStale: isDirty,
    defaultAnchorSec,
    urlStep: draft.step,
    setUrlStep: setStep,
    restoredSnapshot: restoredReading,
    onSaveSnapshot: onSaveReading,
  });

  const cfApplicability = useMemo(
    () =>
      evaluateCounterfactualApplicability({
        mapId: draft.mapId,
        buildings: draft.buildings,
        marketStrategy: draft.market.strategy,
        timeline,
        hasOrder: Boolean(result.order),
        hasSimOptions: Boolean(result.simOptions),
        isFeasible: result.status === 'feasible',
      }),
    [draft.mapId, draft.buildings, draft.market.strategy, timeline, result.order, result.simOptions, result.status],
  );
  const counterfactual = useCounterfactualTasks({
    resultGeneration,
    configKey,
    blocked,
    isCounterfactualTabActive: reading.activeTab === 'counterfactual',
    onAnnounce: reading.announce,
  });
  const miniEligible = resolveSandboxMiniPlayerEligibility({
    blocked,
    isFeasible: result.status === 'feasible',
    effectiveEndTenth: reading.plan.effectiveEndTenth,
    activeTab: reading.activeTab,
  });
  const { stepsAnchorCompensation, beginCurveCommit, releaseCurveAnchorCompensation } = useCurveCommitAnchor(reading.activeTab, resultGeneration);

  const jumpToCounterfactualCard = useCallback(
    (kind: CounterfactualKind) => {
      releaseCurveAnchorCompensation();
      reading.setActiveTab('counterfactual');
      const focusTarget = (retries = 8) => {
        const el = document.getElementById(counterfactualTitleId(kind));
        if (el) {
          el.scrollIntoView({ block: 'start' });
          el.focus({ preventScroll: true });
          return;
        }
        if (retries > 0) requestAnimationFrame(() => focusTarget(retries - 1));
      };
      requestAnimationFrame(() => focusTarget());
    },
    [reading, releaseCurveAnchorCompensation],
  );

  const combatCtx = useMemo(() => ({ core, trees: ctx.trees, civ: goal.civ, lookup: snapshotLookup, maxSec: effectiveEndSec }), [core, ctx.trees, goal.civ, snapshotLookup, effectiveEndSec]);
  const firstCombatUnitAt = useMemo(() => (timeline ? findFirstCombatUnitTime(timeline, combatCtx) : null), [timeline, combatCtx]);
  const lastCombatUnitAt = useMemo(() => (timeline ? lastCombatBatchDoneAt(timeline, combatCtx) : null), [timeline, combatCtx]);
  const hasMilitaryLine = Boolean(result.goal.steadyProduction?.some((line) => isTimelineCombatUnit(line.unitId)));
  const milestones = useMemo(
    () => (timeline ? resolveMilestones({ timeline, targetAge: goal.targetAge, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt, hasMilitaryLine }) : []),
    [timeline, goal.targetAge, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt, hasMilitaryLine],
  );

  const currentSnap = useMemo(
    () => (timeline ? extractSandboxSnapshotAt(timeline, reading.displaySec, { lookup: snapshotLookup, civ: goal.civ, maxSec: effectiveEndSec }) : null),
    [timeline, reading.displaySec, snapshotLookup, goal.civ, effectiveEndSec],
  );
  const currentSample = useMemo(() => (series ? findTimelineSeriesSampleAt(series.samples, reading.displaySec) : null), [series, reading.displaySec]);
  const currentStock = currentSample?.stock ?? currentSnap?.economy.stock ?? { food: 0, wood: 0, gold: 0, stone: 0 };
  const concreteCiv = goal.civ !== 'Generic' && civByEn(goal.civ) && ctx.trees.t[goal.civ] ? goal.civ : undefined;
  const baseState = useMemo(
    () =>
      resolveBaseStateAt(timeline?.observationTrace, series, currentSnap, reading.displaySec, {
        isFightableUnit: (uid) => evaluateUnitCombatEligibility(core.unitById[uid], { core, trees: ctx.trees, civ: concreteCiv, reachedAge: currentSnap?.reachedAge ?? 1 }).eligible,
      }),
    [timeline?.observationTrace, series, currentSnap, reading.displaySec, core, ctx.trees, concreteCiv],
  );

  const timing = targetAgeTiming(result);
  const targetReachedInWindow = timing.at !== null && isWithinEffectiveWindow(timing.at, effectiveEndSec);
  const targetSample = targetReachedInWindow && series ? findTimelineSeriesSampleAt(series.samples, timing.at!) : null;
  const targetPreview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const targetSteady = targetPreview.mode === 'plan' && targetPreview.ok ? targetPreview.steady : null;
  const walkLabel = WALK_LABEL[draft.dist] ?? `${draft.dist} 格`;
  const houseLabel = timeline?.noHouses || goal.civ === 'Huns' ? '匈奴无需造房' : draft.house ? '自动造房 开' : '自动造房 关';
  const overrideCount = countDraftOverrides(draft.overrides);
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const bfTierLabelZh = isBfTrial && mapModel
    ? formatBfTierLabelZh(draft.tier, resolveMapCalibrationSummary(mapModel).canUseMultiSeedTiers)
    : undefined;
  const herdPreset = mapModel && hasMapHerdChoice(mapModel) ? resolveMapHerdPreset(mapModel, draft.herd) : null;
  const originBanner = formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId);
  const originHref = draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;
  const { mineReport, depletedSteps } = useMemo(() => evaluateSandboxMineDepletion(mapModel, timeline, result), [mapModel, timeline, result]);
  const buildingCostSummary = useMemo(() => summarizeDraftBuildingCost(draft.buildings, core), [draft.buildings, core]);
  const horizonEndSnap = useMemo(
    () => (timeline?.macroTrace ? extractSandboxSnapshotAt(timeline, effectiveEndSec, { lookup: snapshotLookup, civ: goal.civ, maxSec: effectiveEndSec }) : null),
    [timeline, effectiveEndSec, snapshotLookup, goal.civ],
  );
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;
  const mobileStaleMessage = hasInvalidHorizon ? '观察终点有误，修正后可重算' : !previewOk ? '上方配置有冲突，修正后可重算' : '旧结果已过期';
  const firstCombatUnitZh = useMemo(() => {
    if (!timeline?.observationTrace || firstCombatUnitAt === null) return null;
    const names = [
      ...new Set(
        timeline.observationTrace.units
          .filter((row) => row.doneAt !== null && Math.abs(row.doneAt - firstCombatUnitAt) <= 0.05 && isTimelineCombatUnit(row.unitId))
          .map((row) => core.unitById[row.unitId]?.zh)
          .filter((x): x is string => Boolean(x)),
      ),
    ];
    return names.length > 0 ? names.join('、') : null;
  }, [timeline, firstCombatUnitAt, core]);

  const openingText = useSandboxOpeningText({
    timeline,
    v,
    series,
    resultStatus: result.status,
    effectiveEndSec,
    clickAt: timing.click,
    reachAt: timing.at,
    draft,
    targetZh,
    openingTitle: resultOpening.displayTitleZh,
    isBfTrial,
    mapModel,
    firstCombatUnitAt,
    firstCombatUnitZh,
    hasMilitaryLine,
    lastCombatUnitAt,
    goalCiv: goal.civ,
    orderedSteps: reading.orderedSteps,
  });
  const sharing = useSandboxResultSharing({ shareQuery, resultGeneration, isBfTrial, bfTierLabelZh, blocked, openingText });
  const cfMod = useRetryableModule({
    enabled: Boolean(v && timeline && order && reading.activeTab === 'counterfactual'),
    loader: loadCounterfactualTab,
    chunkPattern: CF_CHUNK_RE,
  });
  const duelModalWanted = !isBfTrial && !isDirty && duel.open && Boolean(timeline);
  const duelMod = useRetryableModule({
    enabled: duelModalWanted,
    loader: loadDuelExportModal,
    chunkPattern: DUEL_MODAL_CHUNK_RE,
  });
  const closeDuelSafely = useCallback((restoreFocus: boolean) => {
    duelMod.resetIfError();
    duel.close(restoreFocus);
  }, [duelMod, duel]);
  const canPlay = !isDirty && result.status === 'feasible' && reading.plan.effectiveEndTenth > 0;
  const displayClock = formatSandboxClock(reading.displaySec);

  const handleEditClick = () => {
    reading.notifyEnterEdit();
    onEdit();
  };
  const openDuelAt = (el: HTMLElement | null, sec: number, src: 'current' | 'endpoint') => {
    reading.notifyOpenDuelModal();
    duel.openAt(el, sec, src);
  };
  const jumpToStep = (stepIndex: number) => {
    releaseCurveAnchorCompensation();
    const target = reading.orderedSteps.find((item) => item.stepIndex === stepIndex);
    if (reading.filter === 'key' && target && !target.isKeyNode) reading.setFilter('all');
    reading.selectStep(stepIndex, { switchToSteps: true, seekToStart: true });
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-step="${stepIndex}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };

  return (
    <section
      className={`cbo-result sbx-reading-shell${isDirty ? ' is-stale' : ''}${hasFixedResultBar ? ' sbx-has-result-bar' : ''}`}
      aria-labelledby="cbo-result-heading"
    >
      <SandboxPlanHeader
        resultGeneration={resultGeneration}
        targetReachedInWindow={targetReachedInWindow}
        draft={draft}
        result={result}
        timeline={timeline}
        v={v}
        core={core}
        resultHeadingText={resultHeadingText} targetZh={targetZh} walkLabel={walkLabel} houseLabel={houseLabel} overrideCount={overrideCount}
        mapModel={mapModel} herdShortLabelZh={herdPreset?.shortLabelZh ?? null}
        isBfTrial={isBfTrial} isDefaultPreview={isDefaultPreview}
        requestedTier={requestedTier} onSelectResultTier={onSelectResultTier} isSolving={isSolving}
        solverError={solverError} isDirty={isDirty} wasInfeasible={wasInfeasible} blocked={blocked}
        shareCopied={sharing.headShareCopied} shareDescribed={shareDescribed} shareStatus={sharing.headShareStatus}
        shareStatusProps={sharing.share.statusProps} shareManualLink={sharing.headShareManualLink}
        textCopied={sharing.openingTextShare.copied} textStatus={sharing.openingTextShare.status}
        textStatusProps={sharing.openingTextShare.statusProps} textManual={sharing.openingTextShare.manualLink || null}
        originBanner={originBanner} originHref={originHref} milestones={milestones} activeSec={reading.displaySec}
        timing={timing} startScouts={startScouts} targetSample={targetSample} targetSteady={targetSteady} buildingCostSummary={buildingCostSummary}
        onEdit={handleEditClick} onCopy={() => sharing.copy('head')} onCopyText={sharing.copyOpeningText} onCloseTextManual={sharing.closeOpeningTextManual}
        onOpenDuelCurrent={(el) => openDuelAt(el, reading.currentSec, 'current')}
        onSeekMilestone={(item) => item.atSec !== null && reading.seekSec(item.atSec, { announce: `已定位至${item.labelZh} ${formatSandboxClock(item.atSec)}` })}
        onJumpBottleneck={jumpToStep}
      />

      <SandboxResultBanners
        draft={draft} result={result} civZh={civ?.zh ?? goal.civ} isBfTrial={isBfTrial} isDirty={isDirty} isSolving={isSolving}
        solverError={solverError} hasInvalidHorizon={hasInvalidHorizon} previewOk={previewOk} blocked={blocked} canRegenerate={canRegenerate}
        suppressAlert={suppressAlert} outOfRangeNotice={reading.outOfRangeNotice}
        shareStatus="" shareStatusProps={sharing.share.statusProps} shareManualLink=""
        onGenerate={onGenerate} onEdit={handleEditClick} onResetOverrides={resetOverrides} onAdjustStartField={onAdjustStartField} onRecoverStandard={onRecoverStandard}
      />

      <div className={`cbo-result-body${isDirty ? ' is-stale' : ''}`} data-testid="cbo-result-body">
        {isDirty && (
          <p className="cbo-stale-body-note">
            {isBfTrial ? '旧方案快照 · 输入已变更，复制和微调已暂停。' : '旧方案快照 · 输入已变更，复制、送入 PK 和微调已暂停。'}
          </p>
        )}

        {v && timeline && order && (
          <>
            <SandboxReadingTabs
              activeTab={reading.activeTab}
              counterfactualCount={cfApplicability.applicableCount}
              isDirty={isDirty}
              isSolving={isSolving}
              onSelect={(next) => { releaseCurveAnchorCompensation(); reading.setActiveTab(next); }}
            />

            <div className="sbx-read-main">
              <div id="sbx-panel-chart" role="tabpanel" tabIndex={0} aria-labelledby="sbx-tab-chart" data-current-clock={displayClock} hidden={reading.activeTab !== 'chart'}>
                {reading.activeTab === 'chart' && (
                  <TimelineChart
                    v={v} tl={timeline} selectedStep={reading.selectedStepIndex} showAssume={showAssume} setShowAssume={setShowAssume}
                    chartMode="custom" orderedSteps={reading.orderedSteps} onSelectStep={jumpToStep} controlledSec={reading.currentSec} isControlledLocked={reading.isCursorLocked}
                    onSeekSec={(sec) => { beginCurveCommit(); reading.seekSec(sec, { announce: `已定位至 ${formatSandboxClock(sec)}` }); }}
                    onUnlockCursor={() => { beginCurveCommit(); reading.unlockCursor(); }}
                    onAnnounce={reading.announce} prefs={chartPrefs} onPrefsChange={onChartPrefsChange}
                  />
                )}
              </div>

              <div id="sbx-panel-animation" role="tabpanel" tabIndex={0} aria-labelledby="sbx-tab-animation" className="sbx-card sbx-animation-card" data-current-clock={displayClock} hidden={reading.activeTab !== 'animation'}>
                {reading.activeTab === 'animation' && (
                  <>
                    <SandboxResultTimePlayer reading={reading} canPlay={canPlay} timeline={timeline} firstCombatUnitAt={firstCombatUnitAt} />
                    <SandboxBaseStage
                      base={baseState} observationTrace={timeline.observationTrace ?? null} activeStep={reading.focusedStep}
                      orderedSteps={reading.orderedSteps} villagerPeak={villagerPeak} core={core} goalCiv={goal.civ}
                      resultGeneration={resultGeneration} isBfTrial={isBfTrial} suppressGrowth={isDirty || result.status !== 'feasible'}
                      onInspectStep={jumpToStep}
                      onSelectSameTickStep={(idx) => reading.selectStep(idx, { seekToStart: false, announce: '已切换同刻步骤，时钟不变。' })}
                    />
                    <SandboxResourceLedger
                      obs={timeline.observationTrace} series={series} currentSec={reading.displaySec} core={core} v={v}
                      activeStep={reading.focusedStep} currentStock={currentStock}
                      onSeekSec={(sec, opts) => reading.seekSec(sec, opts)} onJumpStep={jumpToStep}
                    />
                    <SandboxMiniPlayer key={miniEligible ? 'on' : 'off'} reading={reading} canPlay={canPlay} eligible={miniEligible} />
                  </>
                )}
              </div>

              <div
                id="sbx-panel-steps" role="tabpanel" tabIndex={0} aria-labelledby="sbx-tab-steps" data-current-clock={displayClock}
                hidden={reading.activeTab !== 'steps'}
                style={{ paddingBottom: reading.activeTab === 'steps' && stepsAnchorCompensation > 0 ? stepsAnchorCompensation : undefined }}
              >
                {reading.activeTab === 'steps' && (
                  <SandboxStepList
                    order={order} timeline={timeline} v={v} core={core} orderedSteps={reading.orderedSteps}
                    currentSec={reading.displaySec} effectiveEndSec={effectiveEndSec} selectedStepIndex={reading.selectedStepIndex}
                    focusedStep={reading.focusedStep} filter={reading.filter} currentStock={currentStock}
                    openingLedger={result.openingLedger ?? timeline.openingLedger ?? null} depletedSteps={depletedSteps}
                    onFilterChange={reading.setFilter}
                    onSelectStep={(idx) => reading.selectStep(idx, { seekToStart: true })}
                    onSeekKeepStep={(sec, announce) => reading.seekSec(sec, { keepSelectedStep: true, announce })}
                    onSeekFree={(sec, announce) => reading.seekSec(sec, { announce })}
                    onCurveAnchorRelease={releaseCurveAnchorCompensation}
                  />
                )}
              </div>

              <div id="sbx-panel-counterfactual" role="tabpanel" tabIndex={0} aria-labelledby="sbx-tab-counterfactual" hidden={reading.activeTab !== 'counterfactual'}>
                {reading.activeTab === 'counterfactual' && (() => {
                  if (cfMod.status === 'error') {
                    return (
                      <div className="sbx-cf-load-error" role="alert" data-testid="sbx-cf-load-error">
                        <span>反事实对照面板加载失败，请重试。</span>
                        <button type="button" className="sbx-compare-btn" data-testid="sbx-cf-retry-btn" onClick={cfMod.retry}>
                          重试
                        </button>
                      </div>
                    );
                  }
                  if (!cfMod.mod) return <p className="sbx-inline-status" role="status">正在加载反事实对照…</p>;
                  const CounterfactualTab = cfMod.mod.default;
                  return (
                    <LazyBoundary key={cfMod.attempt} onError={cfMod.markError}>
                      <CounterfactualTab
                        draft={draft}
                        result={result}
                        timeline={timeline}
                        ctx={ctx}
                        applicability={cfApplicability}
                        slots={counterfactual.slots}
                        blocked={blocked}
                        isDirty={isDirty}
                        isSolving={isSolving}
                        onRunTask={counterfactual.runTask}
                        onApplyArenaBuyStone={onApplyArenaBuyStone}
                        onApplyGoldRelocateStrategy={onApplyGoldRelocateStrategy}
                        onRevealConfigSection={onRevealConfigSection}
                        onRegenerate={onGenerate}
                        onEdit={handleEditClick}
                      />
                    </LazyBoundary>
                  );
                })()}
              </div>
            </div>

            <SandboxResultSecondaryPanels
              draft={draft} result={result} baseline={baseline} recommendations={recommendations} timeline={timeline}
              core={core} ctx={ctx} horizonEndSnap={horizonEndSnap} mapModel={mapModel} blackForestChoke={blackForestChoke}
              mineReport={mineReport} depletedSteps={depletedSteps} civZh={civ?.zh ?? '通用文明'} goalCiv={goal.civ}
              startScouts={startScouts} isBfTrial={isBfTrial} blocked={blocked} isDirty={isDirty}
              resultGeneration={resultGeneration} configKey={configKey} suppressAlert={suppressAlert}
              shareDescribed={shareDescribed} renderSnapshotActions={renderSnapshotActions}
              onOpenDuelEndpoint={(el) => openDuelAt(el, horizonEndSnap?.atSec ?? effectiveEndSec, 'endpoint')}
              updateOverrides={updateOverrides} resetOverrides={resetOverrides}
              onAddGoldRelocate={onAddGoldRelocate} onRevealHarassment={onRevealHarassment}
              onJumpToWoodlineCf={() => jumpToCounterfactualCard('woodline')}
              onJumpToHarassCf={() => jumpToCounterfactualCard('harassment_gold')}
            />
          </>
        )}

        <SandboxProductionHandoff
          ctx={ctx}
          draft={draft}
          blocked={blocked}
          isDirty={isDirty}
          isSolving={isSolving}
          isMapSwitching={isMapSwitching}
          previewInvalid={previewInvalid}
          solverError={solverError}
          resultStatus={result.status}
        />

        <SandboxResultActions
          isBfTrial={isBfTrial} blocked={blocked} hasTimeline={Boolean(v && timeline && order)}
          shareCopied={sharing.tailShareCopied} shareDescribed={shareDescribed} shareStatus={sharing.tailShareStatus}
          shareStatusProps={sharing.share.statusProps} shareManualLink={sharing.tailShareManualLink}
          onEdit={handleEditClick} onCopy={() => sharing.copy('tail')}
          onOpenDuelCurrent={(el) => openDuelAt(el, reading.currentSec, 'current')}
        />
        <p className="cbo-provenance ds-muted-xs">
          目标导向求解引擎实时推算 · 数据版本 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>
          。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。
        </p>
      </div>

      <div className="sr-only" aria-live="polite" data-testid="sbx-reading-live">{reading.liveAnnouncement}</div>

      <SandboxMobileResultBar
        isDirty={isDirty} previewInvalid={previewInvalid} hasInvalidHorizon={hasInvalidHorizon} solverError={solverError}
        isSolving={isSolving} canRegenerate={canRegenerate} resultStatus={result.status} mobileStaleMessage={mobileStaleMessage}
        summaryTargetZh={summaryTargetZh} summaryTotalVillagers={summaryTotalVillagers}
        onEdit={handleEditClick} onGenerate={onGenerate} onOpenSummary={onOpenSummary}
      />

      {duelModalWanted && timeline && (() => {
        if (duelMod.status === 'error') {
          return <SandboxDuelLoadDialog failed onRetry={duelMod.retry} onClose={() => closeDuelSafely(true)} />;
        }
        if (!duelMod.mod) {
          return <SandboxDuelLoadDialog failed={false} onRetry={duelMod.retry} onClose={() => closeDuelSafely(true)} />;
        }
        const DuelExportModal = duelMod.mod.SandboxDuelExportModal;
        return (
          <LazyBoundary key={duelMod.attempt} onError={duelMod.markError}>
            <DuelExportModal {...duel.modalProps} onClose={closeDuelSafely} core={core} trees={ctx.trees} lookup={snapshotLookup ?? {}} timelineA={timeline} civA={goal.civ} labelA={resultHeadingText} />
          </LazyBoundary>
        );
      })()}
    </section>
  );
}
