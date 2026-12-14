import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import type { GoalValidationError } from '../../../domain/customBuildPlanner';
import { resolveSandboxMapCapability, shouldAutoStripWaterGoals } from '../../../domain/sandboxMapCapability';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import type { SandboxReadingBridge, SandboxReadingSnapshot } from '../../../domain/sandboxTimelineContract';
import { toggleHarassmentPreset } from '../harassmentPresets';
import type { SandboxEnvChangeGuard } from './CustomBuildLoader';
import type { TimelineChartPrefs } from '../TimelineChart';
import '../sandboxPrimitives.css';
import './customBuilds.css';
import './customBuildsAdvanced.css';
import './macroHorizon.css';
import './sandboxConfigLayout.css';
import './sandboxGoalSummary.css';
import './sandboxMaps.css';
import './sandboxStartEditor.css';
import './sandboxTimelineView.css';
import './sandboxPractice.css';
import './sandboxPracticeStepsMobile.css';
import './sandboxPracticeKeynodesDialog.css';
import './sandboxPracticePreviewBar.css';
import { createCustomBuildCatalog } from './customBuildCatalog';
import { customBuildConfigKey } from './customBuildCodec';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildResult } from './CustomBuildResult';
import { NomadTrialResultCard } from './NomadTrialResultCard';
import { SandboxMapSelector } from './SandboxMapSelector';
import { SandboxMobileSetupBar } from './SandboxMobileSetupBar';
import { SandboxPracticeClearDialog } from './SandboxPracticeClearDialog';
import { SandboxEditReturnBar, SandboxPlannerStatus } from './SandboxPlannerStatus';
import { SandboxStartSwitchModal } from './SandboxStartSwitchModal';
import { SandboxSummarySheet } from './SandboxSummarySheet';
import { SteadyStateCard } from './SteadyStateCard';
import { resolveSandboxStartState, sandboxContextLabel } from './sandboxStartState';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import { useSandboxMapFlow } from './useSandboxMapFlow';
import { useSandboxPracticeHost, type PracticeClearRequestKind } from './useSandboxPracticeHost';
import { useSandboxInputFocusVisibility } from './useSandboxInputFocusVisibility';
import { useSandboxPracticeNodes } from './useSandboxPracticeNodes';
import { useSandboxStartFlow } from './useSandboxStartFlow';

function focusGoalAnchor(anchor: NonNullable<GoalValidationError['focusAnchor']>): boolean {
  let target: HTMLElement | null = null;
  if (anchor.section === 'production' && anchor.rowIndex !== undefined) {
    target = document.getElementById(`cbo-prod-unit-${anchor.rowIndex}`) ?? document.getElementById('cbo-prod-title');
  } else if (anchor.section === 'buildings') {
    target = document.getElementById('cbo-buildings-title');
  } else if (anchor.section === 'targetAge') {
    target = document.getElementById('cbo-age-title');
  } else if (anchor.section === 'techs' || anchor.section === 'market') {
    target = document.querySelector<HTMLElement>('[data-testid="cbo-adv-toggle"]');
  }
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.focus({ preventScroll: true });
  return true;
}

/** 自由推演规划器编排：文明/四图/五档开局、起点到目标摘要与完整方案/黑森林单局/游牧首民三路结果分发。 */
export default function CustomBuildPlanner({
  core,
  trees,
  datCivs,
  environment,
  registerEnvChangeGuard,
}: {
  core: Core;
  trees: Trees;
  datCivs?: Readonly<Record<string, DatCivLike>>;
  environment?: ReactNode;
  registerEnvChangeGuard?: (guard: SandboxEnvChangeGuard | null) => void;
}) {
  const planner = useCustomBuildPlanner(core, trees);
  const { draft, bundle } = planner;
  const practiceRef = useRef<ReturnType<typeof useSandboxPracticeHost> | null>(null);
  const guardPracticeAction = (kind: PracticeClearRequestKind, apply: () => void) => {
    const host = practiceRef.current;
    if (!host) {
      apply();
      return false;
    }
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return host.guardDestructiveAction(kind, trigger, apply);
  };
  const guardedUpdateDraft: typeof planner.updateDraft = (fn, opts) => {
    const nextDraft = fn(draft);
    if (nextDraft === draft || customBuildConfigKey(nextDraft) === customBuildConfigKey(draft)) planner.updateDraft(fn, opts);
    else guardPracticeAction('edit_param', () => planner.updateDraft(fn, opts));
  };
  const guardedSetTimelineSetting = (key: string, value: string | null) => {
    guardPracticeAction('edit_param', () => planner.setTimelineSetting(key, value));
  };
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [harassmentRevealSignal, setHarassmentRevealSignal] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const inputFocused = useSandboxInputFocusVisibility();
  const [editingPlan, setEditingPlan] = useState(false);
  const [savedReading, setSavedReading] = useState<SandboxReadingSnapshot | null>(null);
  const [practiceBridge, setPracticeBridge] = useState<SandboxReadingBridge | null>(null);
  const [practiceDuelOpen, setPracticeDuelOpen] = useState(false);
  const [prevSyncSeq, setPrevSyncSeq] = useState(planner.externalSyncSeq);
  if (prevSyncSeq !== planner.externalSyncSeq) {
    setPrevSyncSeq(planner.externalSyncSeq);
    setEditingPlan(false);
  }
  const [chartPrefs, setChartPrefs] = useState<TimelineChartPrefs>({
    dim: 'villagers',
    shape: 'step',
    showTotalVils: true,
    hiddenByDim: { villagers: [], stock: [], pop: [], gathered: [] },
  });

  const capability = useMemo(
    () => resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null),
    [draft.mapId],
  );
  const startState = useMemo(
    () => resolveSandboxStartState(draft.civ, planner.mapRequestError ? null : draft.mapId, core, trees, draft.opening, draft.tier),
    [draft.civ, draft.mapId, planner.mapRequestError, core, trees, draft.opening, draft.tier],
  );
  const opening = startState.resolved;
  const startFlow = useSandboxStartFlow({
    draft,
    opening,
    updateDraft: planner.updateDraft,
    syncMapInUrl: planner.syncMapInUrl,
    clearMapRequestError: planner.clearMapRequestError,
    clearOpeningDecodeError: planner.clearOpeningDecodeError,
    externalSyncSeq: planner.externalSyncSeq,
    guardIntent: (apply) => guardPracticeAction('edit_param', apply),
  });
  const mapFlow = useSandboxMapFlow({
    draft,
    opening,
    mapRequestError: planner.mapRequestError,
    hasCompatibleFullPlanBundle: bundle?.kind === 'plan' && bundle.trialKind === null,
    updateDraft: guardedUpdateDraft,
    clearMapRequestError: planner.clearMapRequestError,
    clearOpeningDecodeError: planner.clearOpeningDecodeError,
    requestSwitchConfirm: startFlow.requestSwitchConfirm,
  });

  useEffect(() => {
    planner.setOpeningDraftErrors(startFlow.hasDraftErrors);
  }, [planner, startFlow.hasDraftErrors]);

  const snapshotLookup = useMemo(() => buildSnapshotDataLookup(core, datCivs), [core, datCivs]);
  const catalog = useMemo(
    () => createCustomBuildCatalog({ core, trees }, draft.civ, draft.targetAge, { hasWater: !shouldAutoStripWaterGoals(capability) }),
    [core, trees, draft.civ, draft.targetAge, capability],
  );
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const ecoMapModel = useMemo(() => getSandboxEconomyMapModel(draft.mapId), [draft.mapId]);
  const effectiveTier = ecoMapModel?.topology.enclosedKind === 'forest_choke' ? 'typical' : draft.tier;
  const siteDistances = useMemo(() => extractMapSiteDistances(ecoMapModel, effectiveTier), [ecoMapModel, effectiveTier]);
  const mapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(ecoMapModel, effectiveTier), [ecoMapModel, effectiveTier]);

  const isNomadTrial = planner.mapRequestError === null && capability.kind === 'nomad_first_vil_trial';
  const isBfTrial = planner.mapRequestError === null && capability.kind === 'single_match_trial';
  const effectiveInvalidHorizon = isNomadTrial ? false : hasInvalidHorizon;
  const bfValidationError =
    planner.preview.mode === 'plan' && !planner.preview.ok
      ? (planner.preview.structuredErrors.find(
          (e) => e.code === 'black_forest_unverified_water' || e.code === 'black_forest_unreachable_resource',
        ) ?? null)
      : null;

  const editStart = () => {
    setEditingPlan(true);
    requestAnimationFrame(() => {
      if (startFlow.firstErrorField) {
        startFlow.focusField(startFlow.firstErrorField);
        return;
      }
      document.getElementById('cbo-form-top')?.scrollIntoView({ block: 'start' });
      document.getElementById('cbo-initial-title')?.focus({ preventScroll: true });
    });
  };
  const performEditGoal = () => {
    setEditingPlan(true);
    requestAnimationFrame(() => {
      if (startFlow.firstErrorField) {
        startFlow.focusField(startFlow.firstErrorField);
        return;
      }
      if (bfValidationError?.focusAnchor && focusGoalAnchor(bfValidationError.focusAnchor)) return;
      document.getElementById('cbo-form-top')?.scrollIntoView({ block: 'start' });
      document.getElementById('cbo-age-title')?.focus({ preventScroll: true });
    });
  };
  const editGoal = () => {
    performEditGoal();
  };
  const returnToPlan = () => {
    setEditingPlan(false);
    setHarassmentRevealSignal(0);
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-testid="sbx-edit-config-btn"]')?.focus({ preventScroll: true });
    });
  };
  const fixInvalid = () => {
    setEditingPlan(true);
    requestAnimationFrame(() => {
      if (planner.mapRequestError) {
        document.querySelector<HTMLElement>('[data-testid="build-map-env-status"] button')?.focus();
        document.querySelector<HTMLElement>('[data-testid="build-map-env-bar"]')?.scrollIntoView({ block: 'start' });
        return;
      }
      if (startFlow.firstErrorField) {
        startFlow.focusField(startFlow.firstErrorField);
      } else if (bfValidationError?.focusAnchor && focusGoalAnchor(bfValidationError.focusAnchor)) {
        return;
      } else if (effectiveInvalidHorizon) {
        document.getElementById('cbo-horizon-input')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        document.getElementById('cbo-horizon-input')?.focus({ preventScroll: true });
      } else editGoal();
    });
  };

  const handleRevealHarassment = () => {
    setEditingPlan(true);
    setHarassmentRevealSignal((v) => v + 1);
  };
  const handleAddGoldRelocate = () => {
    setEditingPlan(true);
    setHarassmentRevealSignal((v) => v + 1);
    if (draft.harassmentEvents.some((ev) => ev.type === 'gold_relocate')) return;
    guardedUpdateDraft((d) => ({ ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, 'gold-relocate-camp-1200') }), { autosolve: true });
  };

  const hasMapRequestError = planner.mapRequestError !== null;
  const hasOpeningDecodeError = planner.openingDecodeError !== null;
  const openingBlocked =
    hasMapRequestError || startFlow.hasDraftErrors || hasOpeningDecodeError || opening.playability.kind !== 'playable';
  const handleGenerate = (opts?: { readonly closeSummaryOnProceed?: boolean }) => {
    if (openingBlocked || effectiveInvalidHorizon || !planner.preview.ok) {
      fixInvalid();
      return;
    }
    guardPracticeAction('recompute', () => {
      if (opts?.closeSummaryOnProceed) setSummaryOpen(false);
      setEditingPlan(false);
      setHarassmentRevealSignal(0);
      planner.generate();
      requestAnimationFrame(() => {
        document.getElementById('cbo-result-heading')?.focus({ preventScroll: true });
      });
    });
  };
  const invalid = openingBlocked || effectiveInvalidHorizon || !planner.preview.ok;
  const totalVillagers = planner.preview.mode === 'plan' && planner.preview.ok ? planner.preview.steady.requiredTotalVillagers : null;
  const isReadingPlan =
    bundle?.kind === 'plan' && !editingPlan && !hasMapRequestError && !hasOpeningDecodeError && !bfValidationError;
  const showSetupBar = !bundle || editingPlan;
  const invalidText = hasMapRequestError
    ? '待处理'
    : opening.playability.kind === 'restricted_nomad'
      ? '游牧暂不可算'
      : opening.playability.kind === 'missing_evidence'
        ? '缺少试算依据'
        : startFlow.hasDraftErrors || hasOpeningDecodeError || opening.playability.kind === 'map_conflict'
          ? '开局待修正'
          : effectiveInvalidHorizon
            ? '观察终点有误'
            : !planner.preview.ok
              ? '待修正'
              : null;
  const ctaLabelZh = isNomadTrial ? '算至首名新训村民' : isBfTrial ? '生成单局样本试算' : '生成开局方案';
  const hasHigherAlert = Boolean(planner.solveError) || effectiveInvalidHorizon;
  const hasMapAlert =
    planner.mapRequestError !== null &&
    planner.mapRequestError.kind !== 'team_size_reference_only' &&
    planner.mapRequestError.kind !== 'unmodeled_catalog';
  const hasStartAlert =
    hasMapAlert ||
    startFlow.hasDraftErrors ||
    (planner.openingDecodeError !== null && planner.openingDecodeError.code !== 'map_conflict') ||
    opening.playability.kind === 'map_conflict';
  const hasPlanSurface = bundle?.kind === 'plan';
  const practiceBlockedReason = !hasPlanSurface
    ? null
    : planner.isSolving
      ? 'solving'
      : effectiveInvalidHorizon
        ? 'invalid_horizon'
        : openingBlocked || !planner.preview.ok
          ? 'invalid_config'
          : planner.isDirty
            ? 'stale'
            : planner.solveError
              ? 'solve_error'
              : bundle?.kind === 'plan' && bundle.result.status !== 'feasible'
                ? 'infeasible'
                : null;
  const practice = useSandboxPracticeHost({
    bridge: practiceBridge,
    hasPlanSurface,
    blockedReason: practiceBlockedReason,
    editingPlan,
    duelOpen: practiceDuelOpen,
  });
  useEffect(() => {
    practiceRef.current = practice;
  }, [practice]);
  useEffect(() => {
    if (!registerEnvChangeGuard) return undefined;
    registerEnvChangeGuard((apply, triggerEl) => {
      const host = practiceRef.current;
      if (!host) apply();
      else host.guardDestructiveAction('edit_param', triggerEl ?? null, apply);
    });
    return () => registerEnvChangeGuard(null);
  }, [registerEnvChangeGuard]);
  const practiceNodes = useSandboxPracticeNodes({ host: practice, core, onModifyGoal: editGoal, onRegenerate: handleGenerate });

  return (
    <div
      className={`cbo ds-grid${summaryOpen ? ' is-summary-open' : ''}${inputFocused ? ' is-input-focused' : ''}`}
      data-civ={draft.civ}
      data-sandbox-replay-state={planner.replayState}
    >
      <SandboxPlannerStatus
        invalidHorizon={effectiveInvalidHorizon}
        notices={planner.notices}
        solveError={planner.solveError}
        isTrial={capability.kind === 'single_match_trial' || capability.kind === 'nomad_first_vil_trial'}
        isSolving={planner.isSolving}
        statusMessage={planner.statusMessage}
        onRetry={() => guardPracticeAction('recompute', planner.retrySolve)}
        onEdit={editGoal}
      />
      {isReadingPlan && bundle?.kind === 'plan' ? (
        <CustomBuildResult
          draft={bundle.draft}
          resultGeneration={bundle.resultGeneration}
          result={bundle.result}
          baseline={bundle.baseline}
          recommendations={bundle.recommendations}
          trialKind={bundle.trialKind}
          blackForestChoke={bundle.blackForestChoke}
          shareQuery={planner.shareQuery}
          core={core}
          ctx={ctx}
          snapshotLookup={snapshotLookup}
          hasInvalidHorizon={effectiveInvalidHorizon}
          hasOpeningBlocked={openingBlocked}
          suppressAlert={hasHigherAlert || hasStartAlert}
          isDirty={planner.isDirty}
          isSolving={planner.isSolving}
          solverError={Boolean(planner.solveError)}
          previewOk={planner.preview.ok}
          onGenerate={handleGenerate}
          onAdjustStartField={startFlow.focusField}
          onRecoverStandard={(el) => startFlow.handleRecoverGenericStandard(true, el)}
          updateOverrides={(patch, message) => guardPracticeAction('recompute', () => planner.updateOverrides(patch, message))}
          resetOverrides={() => guardPracticeAction('recompute', planner.resetOverrides)}
          setStep={planner.setStep}
          onEdit={editGoal}
          summaryTotalVillagers={totalVillagers}
          summaryTargetAge={draft.targetAge}
          onOpenSummary={() => setSummaryOpen(true)}
          onAddGoldRelocate={handleAddGoldRelocate}
          onRevealHarassment={handleRevealHarassment}
          restoredReading={savedReading}
          onSaveReading={setSavedReading}
          onBridgeReady={setPracticeBridge}
          onDuelOpenChange={setPracticeDuelOpen}
          practiceSlot={practiceNodes.entrySlot}
          practicePanel={practiceNodes.panel}
          practiceMobileBar={practiceNodes.mobileBar}
          practiceDecoration={practiceNodes.decoration}
          chartPrefs={chartPrefs}
          onChartPrefsChange={setChartPrefs}
        />
      ) : (
        <>
          {bundle?.kind === 'plan' && editingPlan && (
            <SandboxEditReturnBar
              isStale={planner.isDirty}
              isSolving={planner.isSolving}
              invalid={invalid}
              onReturn={returnToPlan}
              onRegenerate={() => handleGenerate()}
            />
          )}
          <div className="cbo-layout">
            <div className="cbo-main ds-grid">
              <CustomBuildForm
                draft={draft}
                opening={opening}
                openingDecodeError={planner.openingDecodeError}
                startFlow={startFlow}
                suppressStartAlert={hasHigherAlert || hasMapAlert}
                catalog={catalog}
                core={core}
                preview={planner.preview}
                isNomadTrial={isNomadTrial}
                bfValidationError={bfValidationError}
                onFocusGoalAnchor={(anchor) => focusGoalAnchor(anchor)}
                onAdoptNomadStart={mapFlow.handleAdoptNomadStart}
                environment={environment}
                mapSelector={
                  <SandboxMapSelector
                    draft={draft}
                    capability={capability}
                    mapRequestError={planner.mapRequestError}
                    suppressAlert={hasHigherAlert}
                    onSelectMap={mapFlow.handleSelectMap}
                    onSelectTier={mapFlow.handleSelectTier}
                    onSelectHerd={mapFlow.handleSelectHerd}
                    onConvertErrorTo1v1={mapFlow.handleConvertErrorTo1v1}
                    onConvertErrorToGeneric={mapFlow.handleConvertErrorToGeneric}
                  />
                }
                onOpenSummary={() => setSummaryOpen(true)}
                siteDistances={siteDistances}
                mapGoldDefaults={mapGoldDefaults}
                harassmentRevealSignal={harassmentRevealSignal}
                updateDraft={guardedUpdateDraft}
                setTimelineSetting={guardedSetTimelineSetting}
                onHorizonInvalidChange={setHasInvalidHorizon}
                guardHorizonIntent={(apply) => guardPracticeAction('edit_param', apply)}
              />
              {bundle?.kind === 'nomad_trial' && (
                <NomadTrialResultCard
                  draft={bundle.draft}
                  result={bundle.nomadResult}
                  shareQuery={planner.shareQuery}
                  isDirty={planner.isDirty}
                  isSolving={planner.isSolving}
                  solverError={Boolean(planner.solveError)}
                  previewOk={planner.preview.ok && !openingBlocked}
                  suppressAlert={hasHigherAlert || hasStartAlert}
                  onGenerate={handleGenerate}
                  onEditStart={editStart}
                  onAdjustStartField={startFlow.focusField}
                  onResetPreset={() => startFlow.handleResetPreset()}
                  onRecoverStandard={(el) => startFlow.handleRecoverGenericStandard(true, el)}
                />
              )}
            </div>
            <SteadyStateCard
              draft={draft}
              preview={planner.preview}
              core={core}
              trees={trees}
              dirty={planner.isDirty}
              solving={planner.isSolving}
              hasInvalidHorizon={effectiveInvalidHorizon}
              hasMapRequestError={hasMapRequestError}
              hasOpeningDraftErrors={startFlow.hasDraftErrors}
              hasOpeningDecodeError={hasOpeningDecodeError}
              onGenerate={handleGenerate}
              hasResult={!!bundle}
              result={bundle?.kind === 'plan' ? bundle.result : null}
              nomadResult={bundle?.kind === 'nomad_trial' ? bundle.nomadResult : null}
              solveFailed={Boolean(planner.solveError)}
            />
          </div>
        </>
      )}
      {showSetupBar && (
        <SandboxMobileSetupBar
          draft={draft}
          totalVillagers={totalVillagers}
          solving={planner.isSolving}
          invalid={invalid}
          invalidText={invalidText}
          ctaLabelZh={ctaLabelZh}
          summarySubTextZh={isNomadTrial ? '标准游牧 1v1 · 算至首民' : undefined}
          solveFailed={Boolean(planner.solveError)}
          onOpenSummary={() => setSummaryOpen(true)}
          onGenerate={handleGenerate}
          onFix={fixInvalid}
        />
      )}
      <SandboxSummarySheet open={summaryOpen} onClose={() => setSummaryOpen(false)} contextLabel={sandboxContextLabel(draft)}>
        <SteadyStateCard
          draft={draft}
          preview={planner.preview}
          core={core}
          trees={trees}
          dirty={planner.isDirty}
          solving={planner.isSolving}
          hasInvalidHorizon={effectiveInvalidHorizon}
          hasMapRequestError={hasMapRequestError}
          hasOpeningDraftErrors={startFlow.hasDraftErrors}
          hasOpeningDecodeError={hasOpeningDecodeError}
          onGenerate={() => handleGenerate({ closeSummaryOnProceed: true })}
          hasResult={!!bundle}
          result={bundle?.kind === 'plan' ? bundle.result : null}
          nomadResult={bundle?.kind === 'nomad_trial' ? bundle.nomadResult : null}
          solveFailed={Boolean(planner.solveError)}
          inSheet
        />
      </SandboxSummarySheet>
      {practice.clearRequest && (
        <SandboxPracticeClearDialog
          kind={practice.clearRequest.kind}
          elapsedTenth={practice.liveElapsedTenth}
          confirmed={practice.state.derived.confirmedCount}
          total={practice.state.derived.totalConfirmable}
          onCancel={practice.cancelClearRequest}
          onConfirm={practice.confirmClearRequest}
        />
      )}
      <SandboxStartSwitchModal pending={startFlow.pendingSwitch} onConfirm={startFlow.confirmSwitch} onCancel={startFlow.cancelSwitch} />
    </div>
  );
}
