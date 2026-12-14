/**
 * 沙盘单方案同刻阅读视图主容器：
 * 串联五定位结果头、双页签（沙盘动画 / 步骤清单）、右栏共用计划时间播放器、受控四维曲线、
 * 延展终点快照与同刻单位 PK 导出，并预留可选 practiceSlot 与只读桥接出口。
 */
import { lazy, Suspense, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { civByEn, type Core } from '../../../data';
import type { BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import { clampStrategyAge, getSandboxEconomyMapModel, isSandboxFullPlanMapModel } from '../../../domain/buildMapEnv';
import { findTimelineSeriesSampleAt } from '../../../domain/buildSim';
import type { CustomBuildOverrides as Overrides, CustomBuildPlanResult, StartOverrideField } from '../../../domain/customBuildPlanner';
import { hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import {
  evaluateUnitCombatEligibility,
  findFirstCombatUnitTime,
  formatSandboxClock,
  lastCombatBatchDoneAt,
} from '../../../domain/sandboxDuelExport';
import { describeDeltaNarrative, resolveMilestones } from '../../../domain/sandboxReadingModel';
import { resolveBaseStateAt } from '../../../domain/sandboxRollingLedger';
import {
  effectiveTimelineEndSec,
  extractSandboxSnapshotAt,
  type SandboxSnapshotLookup,
  type SandboxTimeSnapshot,
} from '../../../domain/sandboxSnapshot';
import type { SandboxReadingBridge, SandboxReadingSnapshot } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { BuildMineDepletionCard } from '../BuildMineDepletionCard';
import { HarassmentReceiptStrip } from '../HarassmentReceiptStrip';
import { TimelineChart, type TimelineChartPrefs } from '../TimelineChart';
import { fallbackTimelineSeriesFromSteps, resolveDefaultCursor } from '../timelineChartModel';
import { buildView } from '../timelineModel';
import { BlackForestTrialPanel } from './BlackForestTrialPanel';
import { countDraftOverrides, customBuildConfigKey, customBuildShareUrl, hasCustomOverrides, type CustomBuildDraft } from './customBuildCodec';
import { CustomBuildOverrides } from './CustomBuildOverrides';
import { previewSteadyState, targetAgeTiming, type BaselineRecommendations, type PlannerContext } from './plannerAdapter';
import { ResultAdvancedNodes } from './ResultAdvancedNodes';
import { SandboxBaseStage } from './SandboxBaseStage';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { SandboxPlanHeader } from './SandboxPlanHeader';
import { SandboxResourceLedger } from './SandboxResourceLedger';
import {
  evaluateSandboxMineDepletion,
  SandboxHorizonSnapCard,
  SandboxMobileResultBar,
  SandboxResultBanners,
  summarizeDraftBuildingCost,
} from './SandboxResultFooter';
import { resolveSandboxStartState } from './sandboxStartState';
import { SandboxStepList } from './SandboxStepList';
import { SandboxTimePlayer } from './SandboxTimePlayer';
import { useSandboxDuelModal } from './useSandboxDuelModal';
import { useSandboxReadingState } from './useSandboxReadingState';

const LazySandboxMapStrategySlot = lazy(() => import('../strategy/SandboxMapStrategySlot'));
const AGE_SHORT: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };

export interface CustomBuildResultProps {
  readonly draft: CustomBuildDraft;
  readonly resultGeneration: number;
  readonly result: CustomBuildPlanResult;
  readonly baseline: CustomBuildPlanResult;
  readonly recommendations: BaselineRecommendations;
  readonly trialKind?: 'bf_1v1' | null;
  readonly blackForestChoke?: BlackForestChokeStatus | null;
  readonly shareQuery: string;
  readonly core: Core;
  readonly ctx: PlannerContext;
  readonly snapshotLookup?: SandboxSnapshotLookup;
  readonly hasInvalidHorizon?: boolean;
  readonly hasOpeningBlocked?: boolean;
  readonly suppressAlert?: boolean;
  readonly isDirty?: boolean;
  readonly isSolving?: boolean;
  readonly solverError?: boolean;
  readonly previewOk?: boolean;
  readonly onGenerate?: () => void;
  readonly onAdjustStartField?: (field: StartOverrideField) => void;
  readonly onRecoverStandard?: (triggerEl: HTMLElement | null) => void;
  readonly renderSnapshotActions?: (ctx: { atSec: number; snapshot: SandboxTimeSnapshot }) => ReactNode;
  readonly updateOverrides: (patch: Partial<Overrides>, message?: string) => void;
  readonly resetOverrides: () => void;
  readonly setStep: (step: number | null) => void;
  readonly onEdit: () => void;
  readonly summaryTotalVillagers?: number | null;
  readonly summaryTargetAge?: 2 | 3 | 4;
  readonly onOpenSummary?: () => void;
  readonly onAddGoldRelocate?: () => void;
  readonly onRevealHarassment?: () => void;
  readonly restoredReading?: SandboxReadingSnapshot | null;
  readonly onSaveReading?: (snap: SandboxReadingSnapshot) => void;
  readonly onBridgeReady?: (bridge: SandboxReadingBridge) => void;
  readonly chartPrefs?: TimelineChartPrefs;
  readonly onChartPrefsChange?: (prefs: TimelineChartPrefs) => void;
  /** 供下游计时跟练挂载的可选轻量插槽（本视图不渲染任何跟练控件或练习状态） */
  readonly practiceSlot?: ReactNode;
}

export function CustomBuildResult(props: CustomBuildResultProps) {
  const {
    draft, resultGeneration, result, baseline, recommendations, shareQuery, core, ctx, snapshotLookup,
    trialKind = null, blackForestChoke = null, hasInvalidHorizon = false, hasOpeningBlocked = false,
    suppressAlert = false, isDirty = false, isSolving = false, solverError = false, previewOk = true,
    onGenerate, onAdjustStartField, onRecoverStandard, renderSnapshotActions, updateOverrides,
    resetOverrides, setStep, onEdit, summaryTotalVillagers = null, summaryTargetAge, onOpenSummary,
    onAddGoldRelocate, onRevealHarassment, restoredReading, onSaveReading, onBridgeReady,
    chartPrefs, onChartPrefsChange, practiceSlot,
  } = props;

  const timeline = result.timeline ?? null;
  const order = result.order ?? result.bestAttempt?.order ?? null;
  const unitNames = useMemo(() => Object.fromEntries(core.units.map((u) => [String(u.id), u.zh])), [core]);
  const v = useMemo(() => (timeline ? buildView(timeline, (id) => unitNames[id] ?? id) : null), [timeline, unitNames]);
  const [showAssume, setShowAssume] = useState(false);
  const duel = useSandboxDuelModal();

  const previewInvalid = hasInvalidHorizon || hasOpeningBlocked || !previewOk;
  const blocked = result.status !== 'feasible' || previewInvalid || isDirty || isSolving || solverError;
  const canRegenerate = !isSolving && !previewInvalid && Boolean(onGenerate);
  const wasInfeasible = result.status !== 'feasible';
  const isBfTrial = trialKind === 'bf_1v1';
  const goal = result.goal as { targetAge: 2 | 3 | 4; civ: string };
  const targetZh = AGE_SHORT_ZH[goal.targetAge]!;
  const summaryTargetZh = AGE_SHORT_ZH[summaryTargetAge ?? goal.targetAge]!;
  const civ = civByEn(goal.civ);

  const resultOpening = useMemo(
    () => resolveSandboxStartState(draft.civ, draft.mapId, core, ctx.trees, draft.opening).resolved,
    [draft.civ, draft.mapId, draft.opening, core, ctx.trees],
  );
  const startScouts = result.milestones?.startingMilitary ?? resultOpening.scouts;
  const resultHeadingText = `${civByEn(draft.civ)?.zh ?? '通用文明'} · ${AGE_SHORT[draft.targetAge]} · ${resultOpening.displayTitleZh}`;

  const share = useShareLink({
    stateKey: shareQuery,
    maxLength: 1000,
    successMessage: isBfTrial ? '已复制黑森林 1v1 单局样本试算。' : '已复制方案链接。',
    failureMessage: isBfTrial ? '未能自动复制。黑森林 1v1 单局样本试算。已选中完整链接，请手动复制。' : '未能自动复制。已选中完整链接，请手动复制。',
  });
  const shareReset = share.reset;
  const duelOpen = duel.open;
  const duelClose = duel.close;
  useEffect(() => {
    if (!blocked) return;
    shareReset();
    if (duelOpen) duelClose(false);
  }, [blocked, shareReset, duelOpen, duelClose]);
  useEffect(() => {
    if (!share.copied) return;
    const timer = setTimeout(share.reset, 2000);
    return () => clearTimeout(timer);
  }, [share.copied, share.reset]);
  const copy = () => {
    if (!blocked) void share.copy(customBuildShareUrl(shareQuery, document.baseURI));
  };

  const series = useMemo(
    () => (timeline && v ? (timeline.timelineSeries ?? fallbackTimelineSeriesFromSteps(timeline, v)) : null),
    [timeline, v],
  );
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

  useEffect(() => {
    onBridgeReady?.(reading.bridge);
  }, [onBridgeReady, reading.bridge]);

  const firstCombatUnitAt = useMemo(
    () =>
      timeline
        ? findFirstCombatUnitTime(timeline, { core, trees: ctx.trees, civ: goal.civ, lookup: snapshotLookup, maxSec: effectiveEndSec })
        : null,
    [timeline, core, ctx.trees, goal.civ, snapshotLookup, effectiveEndSec],
  );
  const lastCombatUnitAt = useMemo(
    () =>
      timeline
        ? lastCombatBatchDoneAt(timeline, { core, trees: ctx.trees, civ: goal.civ, lookup: snapshotLookup, maxSec: effectiveEndSec })
        : null,
    [timeline, core, ctx.trees, goal.civ, snapshotLookup, effectiveEndSec],
  );
  const hasMilitaryLine = Boolean(result.goal.steadyProduction?.some((line) => line.unitId !== 83));
  const milestones = useMemo(
    () =>
      timeline
        ? resolveMilestones({
            timeline,
            targetAge: goal.targetAge,
            effectiveEndSec,
            firstCombatUnitAt,
            lastCombatUnitAt,
            hasMilitaryLine,
          })
        : [],
    [timeline, goal.targetAge, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt, hasMilitaryLine],
  );

  const currentSnap = useMemo(
    () => (timeline ? extractSandboxSnapshotAt(timeline, reading.displaySec, { lookup: snapshotLookup, civ: goal.civ, maxSec: effectiveEndSec }) : null),
    [timeline, reading.displaySec, snapshotLookup, goal.civ, effectiveEndSec],
  );
  const currentSample = useMemo(
    () => (series ? findTimelineSeriesSampleAt(series.samples, reading.displaySec) : null),
    [series, reading.displaySec],
  );
  const currentStock = currentSample?.stock ?? currentSnap?.economy.stock ?? { food: 0, wood: 0, gold: 0, stone: 0 };

  const concreteCiv = goal.civ !== 'Generic' && civByEn(goal.civ) && ctx.trees.t[goal.civ] ? goal.civ : undefined;
  const baseState = useMemo(
    () =>
      resolveBaseStateAt(timeline?.observationTrace, series, currentSnap, reading.displaySec, {
        isFightableUnit: (uid) =>
          evaluateUnitCombatEligibility(core.unitById[uid], {
            core,
            trees: ctx.trees,
            civ: concreteCiv,
            reachedAge: currentSnap?.reachedAge ?? 1,
          }).eligible,
      }),
    [timeline?.observationTrace, series, currentSnap, reading.displaySec, core, ctx.trees, concreteCiv],
  );

  const narrative = useMemo(
    () =>
      timeline
        ? describeDeltaNarrative({
            orderedSteps: reading.orderedSteps,
            activeStep: reading.focusedStep,
            timeline,
            currentSec: reading.displaySec,
            effectiveEndSec,
            firstCombatUnitAt,
            lastCombatUnitAt,
          })
        : { phaseTagZh: null, currentHeadlineZh: '', currentDetailZh: '', nextEvent: null, atEnd: true },
    [timeline, reading.orderedSteps, reading.focusedStep, reading.displaySec, effectiveEndSec, firstCombatUnitAt, lastCombatUnitAt],
  );

  const sameTickSiblings = useMemo(() => {
    if (!reading.focusedStep || reading.focusedStep.sameTickTotal <= 1) return [];
    return reading.orderedSteps.filter((s) => s.sameTickGroupKey === reading.focusedStep!.sameTickGroupKey);
  }, [reading.orderedSteps, reading.focusedStep]);

  const timing = targetAgeTiming(result);
  const targetSample = timing.at !== null && series ? findTimelineSeriesSampleAt(series.samples, timing.at) : null;
  const targetPreview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const targetSteady = targetPreview.mode === 'plan' && targetPreview.ok ? targetPreview.steady : null;
  const walkLabel = draft.dist === 2 ? '近 2 格' : draft.dist === 4 ? '中 4 格' : draft.dist === 7 ? '远 7 格' : `${draft.dist} 格`;
  const houseLabel = timeline?.noHouses || goal.civ === 'Huns' ? '匈奴不需要' : draft.house ? '开' : '关';
  const overrideCount = countDraftOverrides(draft.overrides);
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const isFullPlanMap = isSandboxFullPlanMapModel(mapModel);
  const herdPreset = mapModel && hasMapHerdChoice(mapModel) ? resolveMapHerdPreset(mapModel, draft.herd) : null;
  const originBanner = formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId);
  const originHref = draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;

  const { mineReport, depletedSteps } = useMemo(
    () => evaluateSandboxMineDepletion(mapModel, timeline, result),
    [mapModel, timeline, result],
  );
  const buildingCostSummary = useMemo(() => summarizeDraftBuildingCost(draft.buildings, core), [draft.buildings, core]);

  const horizonEndSnap = useMemo(
    () => (timeline?.macroTrace ? extractSandboxSnapshotAt(timeline, effectiveEndSec, { lookup: snapshotLookup, civ: goal.civ, maxSec: effectiveEndSec }) : null),
    [timeline, effectiveEndSec, snapshotLookup, goal.civ],
  );
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;
  const mobileStaleMessage = hasInvalidHorizon ? '观察终点有误，修正后可重算' : !previewOk ? '上方配置有冲突，修正后可重算' : '旧结果已过期';

  const handleEditClick = () => {
    reading.notifyEnterEdit();
    onEdit();
  };
  const openDuelCurrent = (el: HTMLElement | null) => {
    reading.notifyOpenDuelModal();
    duel.openAt(el, reading.currentSec, 'current');
  };
  const openDuelEndpoint = (el: HTMLElement | null) => {
    reading.notifyOpenDuelModal();
    duel.openAt(el, horizonEndSnap?.atSec ?? effectiveEndSec, 'endpoint');
  };
  const jumpToStep = (stepIndex: number) => {
    reading.selectStep(stepIndex, { switchToSteps: true, seekToStart: true });
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-step="${stepIndex}"] .tl-step`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };
  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const next = e.key === 'Home' ? 'animation' : e.key === 'End' ? 'steps' : reading.activeTab === 'animation' ? 'steps' : 'animation';
      reading.setActiveTab(next);
      document.getElementById(`sbx-tab-${next}`)?.focus();
    }
  };

  const firstStep = reading.orderedSteps[0];
  const lastStep = reading.orderedSteps[reading.orderedSteps.length - 1];
  const canStepPrev = Boolean(firstStep && (reading.currentTenth > firstStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== firstStep.stepIndex)));
  const canStepNext = Boolean(lastStep && (reading.currentTenth < lastStep.startAtTenth || (reading.selectedStepIndex !== null && reading.selectedStepIndex !== lastStep.stepIndex)));

  return (
    <section className={`cbo-result sbx-reading-shell${isDirty ? ' is-stale' : ''}`} aria-labelledby="cbo-result-heading">
      <SandboxPlanHeader
        draft={draft}
        result={result}
        timeline={timeline}
        v={v}
        core={core}
        resultHeadingText={resultHeadingText}
        targetZh={targetZh}
        walkLabel={walkLabel}
        houseLabel={houseLabel}
        overrideCount={overrideCount}
        mapModel={mapModel}
        herdShortLabelZh={herdPreset?.shortLabelZh ?? null}
        isBfTrial={isBfTrial}
        solverError={solverError}
        isDirty={isDirty}
        wasInfeasible={wasInfeasible}
        blocked={blocked}
        shareCopied={share.copied}
        shareDescribed={shareDescribed}
        originBanner={originBanner}
        originHref={originHref}
        milestones={milestones}
        activeSec={reading.displaySec}
        timing={timing}
        startScouts={startScouts}
        targetSample={targetSample}
        targetSteady={targetSteady}
        buildingCostSummary={buildingCostSummary}
        onEdit={handleEditClick}
        onCopy={copy}
        onOpenDuelCurrent={openDuelCurrent}
        onSeekMilestone={(item) => item.atSec !== null && reading.seekSec(item.atSec, { announce: `已定位至${item.labelZh} ${formatSandboxClock(item.atSec)}` })}
        onJumpBottleneck={jumpToStep}
      />

      <SandboxResultBanners
        draft={draft}
        result={result}
        civZh={civ?.zh ?? goal.civ}
        isBfTrial={isBfTrial}
        isDirty={isDirty}
        isSolving={isSolving}
        solverError={solverError}
        hasInvalidHorizon={hasInvalidHorizon}
        previewOk={previewOk}
        blocked={blocked}
        canRegenerate={canRegenerate}
        suppressAlert={suppressAlert}
        outOfRangeNotice={reading.outOfRangeNotice}
        shareStatus={share.status}
        shareStatusProps={share.statusProps}
        shareManualLink={share.manualLink}
        onGenerate={onGenerate}
        onEdit={handleEditClick}
        onResetOverrides={resetOverrides}
        onAdjustStartField={onAdjustStartField}
        onRecoverStandard={onRecoverStandard}
      />

      <div className={`cbo-result-body${isDirty ? ' is-stale' : ''}`} data-testid="cbo-result-body">
        {isDirty && <p className="cbo-stale-body-note">旧方案快照 · 输入已变更，复制、送入 PK 和微调已暂停。</p>}

        {v && timeline && order && (
          <>
            {practiceSlot}

            <div className="sbx-view-tabs" role="tablist" aria-label="方案阅读视图" onKeyDown={handleTabKeyDown}>
              <button
                id="sbx-tab-animation"
                type="button"
                role="tab"
                className={`sbx-tab-btn${reading.activeTab === 'animation' ? ' is-on' : ''}`}
                aria-selected={reading.activeTab === 'animation'}
                aria-controls="sbx-panel-animation"
                tabIndex={reading.activeTab === 'animation' ? 0 : -1}
                data-testid="sbx-tab-animation"
                onClick={() => reading.setActiveTab('animation')}
              >
                <Icon name="eye" />
                <span>沙盘动画</span>
              </button>
              <button
                id="sbx-tab-steps"
                type="button"
                role="tab"
                className={`sbx-tab-btn${reading.activeTab === 'steps' ? ' is-on' : ''}`}
                aria-selected={reading.activeTab === 'steps'}
                aria-controls="sbx-panel-steps"
                tabIndex={reading.activeTab === 'steps' ? 0 : -1}
                data-testid="sbx-tab-steps"
                onClick={() => reading.setActiveTab('steps')}
              >
                <Icon name="list" />
                <span>步骤清单</span>
              </button>
            </div>

            <div className="sbx-read-grid">
              <div className="sbx-read-main">
                {reading.activeTab === 'animation' ? (
                  <div id="sbx-panel-animation" role="tabpanel" aria-labelledby="sbx-tab-animation" className="ds-grid">
                    <SandboxBaseStage
                      base={baseState}
                      activeStep={reading.focusedStep}
                      core={core}
                      onInspectStep={(stepIdx) => jumpToStep(stepIdx)}
                    />
                    <SandboxResourceLedger
                      obs={timeline.observationTrace}
                      series={series}
                      currentSec={reading.displaySec}
                      core={core}
                      onSeekSec={(sec, opts) => reading.seekSec(sec, opts)}
                    />
                  </div>
                ) : (
                  <div id="sbx-panel-steps" role="tabpanel" aria-labelledby="sbx-tab-steps">
                    <SandboxStepList
                      order={order}
                      timeline={timeline}
                      v={v}
                      core={core}
                      orderedSteps={reading.orderedSteps}
                      currentSec={reading.displaySec}
                      effectiveEndSec={effectiveEndSec}
                      selectedStepIndex={reading.selectedStepIndex}
                      focusedStep={reading.focusedStep}
                      filter={reading.filter}
                      autoFollow={reading.autoFollow}
                      currentStock={currentStock}
                      openingLedger={result.openingLedger ?? timeline.openingLedger ?? null}
                      depletedSteps={depletedSteps}
                      onFilterChange={reading.setFilter}
                      onAutoFollowChange={reading.setAutoFollow}
                      onSelectStep={(idx) => reading.selectStep(idx, { seekToStart: true })}
                      onSeekKeepStep={(sec, announce) => reading.seekSec(sec, { keepSelectedStep: true, announce })}
                    />
                  </div>
                )}
              </div>

              <SandboxTimePlayer
                currentTenth={reading.currentTenth}
                displayTenth={reading.displayTenth}
                effectiveEndTenth={reading.plan.effectiveEndTenth}
                isHoverPreview={reading.hoverTenth !== null && reading.playback !== 'playing' && !reading.isCursorLocked}
                playback={reading.playback}
                rate={reading.rate}
                canPlay={!isDirty && result.status === 'feasible' && reading.plan.effectiveEndTenth > 0}
                canStepPrev={canStepPrev}
                canStepNext={canStepNext}
                activeStep={reading.focusedStep}
                sameTickSiblings={sameTickSiblings}
                narrative={narrative}
                onSeekSec={(sec, opts) => reading.seekSec(sec, opts)}
                onPause={() => reading.pause(`已暂停在 ${formatSandboxClock(reading.currentSec)}`)}
                onTogglePlay={reading.togglePlay}
                onResetToStart={reading.resetToStart}
                onStepPrev={() => reading.stepBy('prev')}
                onStepNext={() => reading.stepBy('next')}
                onRateChange={reading.setRate}
                onSelectStep={(idx) => reading.selectStep(idx, { seekToStart: true })}
              />
            </div>

            <TimelineChart
              v={v}
              tl={timeline}
              selectedStep={reading.selectedStepIndex}
              showAssume={showAssume}
              setShowAssume={setShowAssume}
              chartMode="custom"
              onSelectStep={jumpToStep}
              controlledSec={reading.currentSec}
              controlledHoverSec={reading.hoverTenth !== null ? reading.hoverTenth / 10 : null}
              isControlledLocked={reading.isCursorLocked}
              onSeekSec={(sec) => reading.seekSec(sec, { announce: `已定位至 ${formatSandboxClock(sec)}` })}
              onHoverChange={reading.setHoverSec}
              onUnlockCursor={reading.unlockCursor}
              onAnnounce={reading.announce}
              prefs={chartPrefs}
              onPrefsChange={onChartPrefsChange}
            />

            {horizonEndSnap && timeline.macroTrace && (
              <SandboxHorizonSnapCard
                horizonEndSnap={horizonEndSnap}
                timeline={timeline}
                core={core}
                isBfTrial={isBfTrial}
                blocked={blocked}
                shareDescribed={shareDescribed}
                renderSnapshotActions={renderSnapshotActions}
                onOpenDuelEndpoint={openDuelEndpoint}
              />
            )}

            {isBfTrial && mapModel && blackForestChoke && (
              <BlackForestTrialPanel model={mapModel} choke={blackForestChoke} deerCount={draft.deer} civZh={civ?.zh ?? '通用文明'} />
            )}
            {mineReport && <BuildMineDepletionCard report={mineReport} tier={draft.tier} allowExtrapolation />}
            <ResultAdvancedNodes result={result} timeline={timeline} core={core} />
            {result.feasibilityNotes.length > 0 && <ol className="cbo-turning ds-grid-sm">{result.feasibilityNotes.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ol>}
            <CustomBuildOverrides draft={draft} result={result} baseline={baseline} recommendations={recommendations} disabled={isDirty} updateOverrides={updateOverrides} resetOverrides={resetOverrides} />
            {timeline.harassmentReport && <HarassmentReceiptStrip report={timeline.harassmentReport} replayedLockedBaseline={Boolean(result.replayedLockedBaseline)} />}
            {isFullPlanMap && mapModel && (
              <Suspense fallback={<div className="sbx-ms-skeleton" role="status" aria-label="正在加载地图策略摘要" />}>
                <LazySandboxMapStrategySlot
                  model={mapModel}
                  core={core}
                  trees={ctx.trees}
                  civ={goal.civ}
                  tier={draft.tier}
                  herd={draft.herd}
                  planTargetAge={clampStrategyAge(draft.targetAge)}
                  startingScoutCount={startScouts}
                  suppressAlert={suppressAlert || result.status !== 'feasible'}
                  hasInvalidHarassment={false}
                  harassmentEvents={draft.harassmentEvents}
                  onAddGoldRelocate={onAddGoldRelocate}
                  onRevealHarassment={onRevealHarassment}
                />
              </Suspense>
            )}
            <p className="cbo-provenance ds-muted-xs">
              目标导向求解引擎实时推算 · 数据版本 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。
            </p>
          </>
        )}
      </div>

      <div className="sr-only" aria-live="polite" data-testid="sbx-reading-live">
        {reading.liveAnnouncement}
      </div>

      <SandboxMobileResultBar
        isDirty={isDirty}
        previewInvalid={previewInvalid}
        hasInvalidHorizon={hasInvalidHorizon}
        solverError={solverError}
        isSolving={isSolving}
        canRegenerate={canRegenerate}
        blocked={blocked}
        shareCopied={share.copied}
        shareDescribed={shareDescribed}
        isBfTrial={isBfTrial}
        duelOpen={duel.open}
        hasTimeline={Boolean(timeline)}
        resultStatus={result.status}
        mobileStaleMessage={mobileStaleMessage}
        summaryTargetZh={summaryTargetZh}
        summaryTotalVillagers={summaryTotalVillagers}
        onEdit={handleEditClick}
        onGenerate={onGenerate}
        onOpenSummary={onOpenSummary}
        onCopy={copy}
        onOpenDuelCurrent={openDuelCurrent}
      />

      {!isBfTrial && !isDirty && duel.open && timeline && (
        <SandboxDuelExportModal {...duel.modalProps} core={core} trees={ctx.trees} lookup={snapshotLookup ?? {}} timelineA={timeline} civA={goal.civ} labelA={resultHeadingText} />
      )}
    </section>
  );
}
