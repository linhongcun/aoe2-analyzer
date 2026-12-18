/**
 * 沙盘单方案同刻阅读视图主容器：
 * 串联四格页头、三页签（沙盘动画 / 步骤清单 / 经济曲线）、同刻播放器、
 * 图标化基地、资源账本、延展终点快照与同刻单位 PK 导出。
 */
import { useEffect, useMemo, useState } from 'react';
import { civByEn } from '../../../data';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { findTimelineSeriesSampleAt } from '../../../domain/buildSim';
import { hasMapHerdChoice, resolveMapHerdPreset } from '../../../domain/mapHerdPresets';
import { AGE_SHORT_ZH } from '../../../domain/ratings';
import { evaluateUnitCombatEligibility, findFirstCombatUnitTime, formatSandboxClock, lastCombatBatchDoneAt } from '../../../domain/sandboxDuelExport';
import { isWithinEffectiveWindow, resolveMilestones, resolveSandboxVillagerPeak } from '../../../domain/sandboxReadingModel';
import { isTimelineCombatUnit } from '../../../domain/buildSimTimelineSeries';
import { resolveBaseStateAt } from '../../../domain/sandboxRollingLedger';
import { effectiveTimelineEndSec, extractSandboxSnapshotAt } from '../../../domain/sandboxSnapshot';
import { TimelineChart } from '../TimelineChart';
import { fallbackTimelineSeriesFromSteps, resolveDefaultCursor } from '../timelineChartModel';
import { buildView } from '../timelineModel';
import { countDraftOverrides, customBuildConfigKey, hasCustomOverrides } from './customBuildCodec';
import { previewSteadyState, targetAgeTiming } from './plannerAdapter';
import { SandboxBaseStage } from './SandboxBaseStage';
import { SandboxDuelExportModal } from './SandboxDuelExportModal';
import { buildSandboxReturnMapHref, formatOriginBannerZh } from './sandboxMapCodec';
import { SandboxMiniPlayer } from './SandboxMiniPlayer';
import { resolveSandboxMiniPlayerEligibility } from './sandboxMiniPlayerModel';
import { SandboxPlanHeader } from './SandboxPlanHeader';
import { SandboxResourceLedger } from './SandboxResourceLedger';
import { SandboxResultActions, sandboxExportBlocked } from './SandboxResultActions';
import { evaluateSandboxMineDepletion, SandboxMobileResultBar, SandboxResultBanners, summarizeDraftBuildingCost } from './SandboxResultFooter';
import { resolveSandboxStartState } from './sandboxStartState';
import { SandboxResultSecondaryPanels } from './SandboxResultSecondaryPanels';
import { SandboxResultTimePlayer } from './SandboxResultTimePlayer';
import { SandboxReadingTabs } from './SandboxReadingTabs';
import { SandboxStepList } from './SandboxStepList';
import type { CustomBuildResultProps } from './customBuildResultTypes';
import { useCurveCommitAnchor } from './useCurveCommitAnchor';
import { useSandboxDuelModal } from './useSandboxDuelModal';
import { useSandboxOpeningText } from './useSandboxOpeningText';
import { useSandboxReadingState } from './useSandboxReadingState';
import { useSandboxResultSharing } from './useSandboxResultSharing';

const AGE_SHORT: Record<2 | 3 | 4, string> = { 2: '封建', 3: '城堡', 4: '帝王' };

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
    blackForestChoke = null,
    hasInvalidHorizon = false,
    hasOpeningBlocked = false,
    suppressAlert = false,
    isDirty = false,
    isSolving = false,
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
    summaryTotalVillagers = null,
    summaryTargetAge,
    onOpenSummary,
    onAddGoldRelocate,
    onRevealHarassment,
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
  const blocked = sandboxExportBlocked({ isDirty, previewInvalid, solverError, resultStatus: result.status, isSolving });
  const hasFixedResultBar = previewInvalid || solverError || isDirty || result.status !== 'feasible';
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

  const duelOpen = duel.open;
  const duelClose = duel.close;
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

  const miniEligible = resolveSandboxMiniPlayerEligibility({
    blocked,
    isFeasible: result.status === 'feasible',
    effectiveEndTenth: reading.plan.effectiveEndTenth,
    activeTab: reading.activeTab,
  });

  const { stepsAnchorCompensation, beginCurveCommit, releaseCurveAnchorCompensation } = useCurveCommitAnchor(reading.activeTab, resultGeneration);

  const firstCombatUnitAt = useMemo(
    () => (timeline ? findFirstCombatUnitTime(timeline, { core, trees: ctx.trees, civ: goal.civ, lookup: snapshotLookup, maxSec: effectiveEndSec }) : null),
    [timeline, core, ctx.trees, goal.civ, snapshotLookup, effectiveEndSec],
  );
  const lastCombatUnitAt = useMemo(
    () => (timeline ? lastCombatBatchDoneAt(timeline, { core, trees: ctx.trees, civ: goal.civ, lookup: snapshotLookup, maxSec: effectiveEndSec }) : null),
    [timeline, core, ctx.trees, goal.civ, snapshotLookup, effectiveEndSec],
  );
  const hasMilitaryLine = Boolean(result.goal.steadyProduction?.some((line) => isTimelineCombatUnit(line.unitId)));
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
  const currentSample = useMemo(() => (series ? findTimelineSeriesSampleAt(series.samples, reading.displaySec) : null), [series, reading.displaySec]);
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

  const timing = targetAgeTiming(result);
  const targetReachedInWindow = timing.at !== null && isWithinEffectiveWindow(timing.at, effectiveEndSec);
  const targetSample = targetReachedInWindow && series ? findTimelineSeriesSampleAt(series.samples, timing.at!) : null;
  const targetPreview = useMemo(() => previewSteadyState(ctx, draft), [ctx, draft]);
  const targetSteady = targetPreview.mode === 'plan' && targetPreview.ok ? targetPreview.steady : null;
  const walkLabel = draft.dist === 2 ? '近 2 格' : draft.dist === 4 ? '中 4 格' : draft.dist === 7 ? '远 7 格' : `${draft.dist} 格`;
  const houseLabel = timeline?.noHouses || goal.civ === 'Huns' ? '匈奴无需造房' : draft.house ? '自动造房 开' : '自动造房 关';
  const overrideCount = countDraftOverrides(draft.overrides);
  const mapModel = getSandboxEconomyMapModel(draft.mapId);
  const herdPreset = mapModel && hasMapHerdChoice(mapModel) ? resolveMapHerdPreset(mapModel, draft.herd) : null;
  const originBanner = formatOriginBannerZh(draft.mapOrigin ?? null, draft.mapId);
  const originHref = draft.mapOrigin ? buildSandboxReturnMapHref({ origin: draft.mapOrigin, mapId: draft.mapId }) : null;

  const { mineReport, depletedSteps } = useMemo(() => evaluateSandboxMineDepletion(mapModel, timeline, result), [mapModel, timeline, result]);
  const buildingCostSummary = useMemo(() => summarizeDraftBuildingCost(draft.buildings, core), [draft.buildings, core]);

  const horizonEndSnap = useMemo(
    () =>
      timeline?.macroTrace ? extractSandboxSnapshotAt(timeline, effectiveEndSec, { lookup: snapshotLookup, civ: goal.civ, maxSec: effectiveEndSec }) : null,
    [timeline, effectiveEndSec, snapshotLookup, goal.civ],
  );
  const shareDescribed = blocked ? 'cbo-share-disabled-note' : undefined;
  const mobileStaleMessage = hasInvalidHorizon ? '观察终点有误，修正后可重算' : !previewOk ? '上方配置有冲突，修正后可重算' : '旧结果已过期';
  const firstCombatUnitZh = useMemo(() => {
    if (!timeline?.observationTrace || firstCombatUnitAt === null) return null;
    const ids = timeline.observationTrace.units
      .filter((row) => row.doneAt !== null && Math.abs(row.doneAt - firstCombatUnitAt) <= 0.05 && isTimelineCombatUnit(row.unitId))
      .map((row) => row.unitId);
    const names = [...new Set(ids.map((id) => core.unitById[id]?.zh).filter((x): x is string => Boolean(x)))];
    return names.length > 0 ? names.join('、') : null;
  }, [timeline, firstCombatUnitAt, core]);
  const openingText = useSandboxOpeningText({
    timeline,
    v,
    series,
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
  const {
    share,
    openingTextShare,
    copy,
    copyOpeningText,
    closeOpeningTextManual,
    headShareCopied,
    headShareStatus,
    headShareManualLink,
    tailShareCopied,
    tailShareStatus,
    tailShareManualLink,
  } = useSandboxResultSharing({ shareQuery, resultGeneration, isBfTrial, blocked, openingText });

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
  const handleCurveSeek = (sec: number) => {
    beginCurveCommit();
    reading.seekSec(sec, { announce: `已定位至 ${formatSandboxClock(sec)}` });
  };
  const handleCurveUnlock = () => {
    beginCurveCommit();
    reading.unlockCursor();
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
        shareCopied={headShareCopied}
        shareDescribed={shareDescribed}
        shareStatus={headShareStatus}
        shareStatusProps={share.statusProps}
        shareManualLink={headShareManualLink}
        textCopied={openingTextShare.copied}
        textStatus={openingTextShare.status}
        textStatusProps={openingTextShare.statusProps}
        textManual={openingTextShare.manualLink || null}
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
        onCopy={() => copy('head')}
        onCopyText={copyOpeningText}
        onCloseTextManual={closeOpeningTextManual}
        onOpenDuelCurrent={openDuelCurrent}
        onSeekMilestone={(item) =>
          item.atSec !== null && reading.seekSec(item.atSec, { announce: `已定位至${item.labelZh} ${formatSandboxClock(item.atSec)}` })
        }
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
        shareStatus=""
        shareStatusProps={share.statusProps}
        shareManualLink=""
        onGenerate={onGenerate}
        onEdit={handleEditClick}
        onResetOverrides={resetOverrides}
        onAdjustStartField={onAdjustStartField}
        onRecoverStandard={onRecoverStandard}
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
              onSelect={(next) => {
                releaseCurveAnchorCompensation();
                reading.setActiveTab(next);
              }}
            />

            <div className="sbx-read-main">
              <div
                id="sbx-panel-animation"
                role="tabpanel"
                aria-labelledby="sbx-tab-animation"
                className="sbx-card sbx-animation-card"
                data-current-clock={formatSandboxClock(reading.displaySec)}
                hidden={reading.activeTab !== 'animation'}
              >
                {reading.activeTab === 'animation' && (
                  <>
                    <SandboxResultTimePlayer
                      reading={reading}
                      canPlay={!isDirty && result.status === 'feasible' && reading.plan.effectiveEndTenth > 0}
                      timeline={timeline}
                      firstCombatUnitAt={firstCombatUnitAt}
                    />
                    <SandboxBaseStage
                      base={baseState}
                      observationTrace={timeline.observationTrace ?? null}
                      activeStep={reading.focusedStep}
                      orderedSteps={reading.orderedSteps}
                      villagerPeak={villagerPeak}
                      core={core}
                      goalCiv={goal.civ}
                      resultGeneration={resultGeneration}
                      isBfTrial={isBfTrial}
                      suppressGrowth={isDirty || result.status !== 'feasible'}
                      onInspectStep={(stepIdx) => jumpToStep(stepIdx)}
                      onSelectSameTickStep={(idx) => reading.selectStep(idx, { seekToStart: false, announce: '已切换同刻步骤，时钟不变。' })}
                    />
                    <SandboxResourceLedger
                      obs={timeline.observationTrace}
                      series={series}
                      currentSec={reading.displaySec}
                      core={core}
                      v={v}
                      activeStep={reading.focusedStep}
                      currentStock={currentStock}
                      onSeekSec={(sec, opts) => reading.seekSec(sec, opts)}
                      onJumpStep={jumpToStep}
                    />
                    <SandboxMiniPlayer
                      key={miniEligible ? 'on' : 'off'}
                      reading={reading}
                      canPlay={!isDirty && result.status === 'feasible' && reading.plan.effectiveEndTenth > 0}
                      eligible={miniEligible}
                    />
                  </>
                )}
              </div>

              <div
                id="sbx-panel-steps"
                role="tabpanel"
                aria-labelledby="sbx-tab-steps"
                data-current-clock={formatSandboxClock(reading.displaySec)}
                hidden={reading.activeTab !== 'steps'}
                style={{ paddingBottom: reading.activeTab === 'steps' && stepsAnchorCompensation > 0 ? stepsAnchorCompensation : undefined }}
              >
                {reading.activeTab === 'steps' && (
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
                    currentStock={currentStock}
                    openingLedger={result.openingLedger ?? timeline.openingLedger ?? null}
                    depletedSteps={depletedSteps}
                    onFilterChange={reading.setFilter}
                    onSelectStep={(idx) => reading.selectStep(idx, { seekToStart: true })}
                    onSeekKeepStep={(sec, announce) => reading.seekSec(sec, { keepSelectedStep: true, announce })}
                    onSeekFree={(sec, announce) => reading.seekSec(sec, { announce })}
                    onCurveAnchorRelease={releaseCurveAnchorCompensation}
                  />
                )}
              </div>

              <div
                id="sbx-panel-chart"
                role="tabpanel"
                aria-labelledby="sbx-tab-chart"
                data-current-clock={formatSandboxClock(reading.displaySec)}
                hidden={reading.activeTab !== 'chart'}
              >
                {reading.activeTab === 'chart' && (
                  <TimelineChart
                    v={v}
                    tl={timeline}
                    selectedStep={reading.selectedStepIndex}
                    showAssume={showAssume}
                    setShowAssume={setShowAssume}
                    chartMode="custom"
                    onSelectStep={jumpToStep}
                    controlledSec={reading.currentSec}
                    isControlledLocked={reading.isCursorLocked}
                    onSeekSec={handleCurveSeek}
                    onUnlockCursor={handleCurveUnlock}
                    onAnnounce={reading.announce}
                    prefs={chartPrefs}
                    onPrefsChange={onChartPrefsChange}
                  />
                )}
              </div>
            </div>

            <SandboxResultSecondaryPanels
              draft={draft}
              result={result}
              baseline={baseline}
              recommendations={recommendations}
              timeline={timeline}
              core={core}
              ctx={ctx}
              horizonEndSnap={horizonEndSnap}
              mapModel={mapModel}
              blackForestChoke={blackForestChoke}
              mineReport={mineReport}
              depletedSteps={depletedSteps}
              civZh={civ?.zh ?? '通用文明'}
              goalCiv={goal.civ}
              startScouts={startScouts}
              isBfTrial={isBfTrial}
              blocked={blocked}
              isDirty={isDirty}
              suppressAlert={suppressAlert}
              shareDescribed={shareDescribed}
              renderSnapshotActions={renderSnapshotActions}
              onOpenDuelEndpoint={openDuelEndpoint}
              updateOverrides={updateOverrides}
              resetOverrides={resetOverrides}
              onAddGoldRelocate={onAddGoldRelocate}
              onRevealHarassment={onRevealHarassment}
            />
          </>
        )}
        <SandboxResultActions
          isBfTrial={isBfTrial}
          blocked={blocked}
          hasTimeline={Boolean(v && timeline && order)}
          shareCopied={tailShareCopied}
          shareDescribed={shareDescribed}
          shareStatus={tailShareStatus}
          shareStatusProps={share.statusProps}
          shareManualLink={tailShareManualLink}
          onEdit={handleEditClick}
          onCopy={() => copy('tail')}
          onOpenDuelCurrent={openDuelCurrent}
        />
        <p className="cbo-provenance ds-muted-xs">
          目标导向求解引擎实时推算 · 数据版本 <span className="num nw">DE {__DATA_SOURCES__.patch.build}</span>
          。同一构建与同一数据版本下，分享链接可完整重现当前配置与实算时间线；跨补丁不承诺秒数一致。
        </p>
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
        resultStatus={result.status}
        mobileStaleMessage={mobileStaleMessage}
        summaryTargetZh={summaryTargetZh}
        summaryTotalVillagers={summaryTotalVillagers}
        onEdit={handleEditClick}
        onGenerate={onGenerate}
        onOpenSummary={onOpenSummary}
      />

      {!isBfTrial && !isDirty && duel.open && timeline && (
        <SandboxDuelExportModal
          {...duel.modalProps}
          core={core}
          trees={ctx.trees}
          lookup={snapshotLookup ?? {}}
          timelineA={timeline}
          civA={goal.civ}
          labelA={resultHeadingText}
        />
      )}
    </section>
  );
}
