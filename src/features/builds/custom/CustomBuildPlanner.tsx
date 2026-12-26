import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { resolveEffectiveForestTier } from '../../../domain/mapCalibrationSummary';
import type { GoalValidationError, StartOverrideField } from '../../../domain/customBuildPlanner';
import { resolveSandboxMapCapability, shouldAutoStripWaterGoals } from '../../../domain/sandboxMapCapability';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import type { SandboxReadingSnapshot } from '../../../domain/sandboxTimelineContract';
import { activeHarassmentPresetIds, toggleHarassmentPreset } from '../harassmentPresets';
import type { TimelineChartPrefs } from '../TimelineChart';
import '../sandboxPrimitives.css';
import './customBuilds.css';
import './sandboxStartEditor.css';
import './sandboxPlanHeader.css';
import './sandboxPlanBase.css';
import './sandboxAnimationBar.css';
import './sandboxTimelineView.css';
import './sandboxExtras.css';
import './sandboxInsights.css';
import '../strategy/sandboxMapStrategy.css';
import { createCustomBuildCatalog } from './customBuildCatalog';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildResult } from './CustomBuildResult';
import { NomadTrialResultCardSlot } from './NomadTrialResultCardSlot';
import { SandboxAutoPreviewShell } from './SandboxAutoPreviewShell';
import type { ConfigRevealSection } from './SandboxCounterfactualTab';
import { SandboxMapSelector } from './SandboxMapSelector';
import { SandboxMobileSetupBar } from './SandboxMobileSetupBar';
import { SandboxEditReturnBar, SandboxPlannerStatus } from './SandboxPlannerStatus';
import { SandboxStartSwitchModal } from './SandboxStartSwitchModal';
import { SandboxSummarySheet } from './SandboxSummarySheet';
import { SteadyStateCard } from './SteadyStateCard';
import { resolveSandboxStartState, sandboxContextLabel } from './sandboxStartState';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import { useSandboxMapFlow } from './useSandboxMapFlow';
import { useSandboxInputFocusVisibility } from './useSandboxInputFocusVisibility';
import { useSandboxStartFlow } from './useSandboxStartFlow';

function focusGoalAnchor(anchor: NonNullable<GoalValidationError['focusAnchor']>): boolean {
  const target = anchor.section === 'production' && anchor.rowIndex !== undefined
    ? document.getElementById(`cbo-prod-unit-${anchor.rowIndex}`) ?? document.getElementById('cbo-prod-title')
    : anchor.section === 'buildings' ? document.getElementById('cbo-buildings-title')
    : anchor.section === 'targetAge' ? document.getElementById('cbo-age-title')
    : anchor.section === 'techs' || anchor.section === 'market' ? document.querySelector<HTMLElement>('[data-testid="cbo-adv-toggle"]')
    : null;
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  target.focus({ preventScroll: true });
  return true;
}

/** 自由推演规划器编排：文明/四图/五档开局、起点到目标摘要与完整方案/黑森林林道试算/游牧首民三路结果分发。 */
export default function CustomBuildPlanner({ core, trees, datCivs, environment, initialAutoPreviewCancelled = false }: {
  core: Core; trees: Trees; datCivs?: Readonly<Record<string, DatCivLike>>; environment?: ReactNode; initialAutoPreviewCancelled?: boolean;
}) {
  const planner = useCustomBuildPlanner(core, trees, { initialAutoPreviewCancelled });
  const { draft, bundle } = planner;
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [harassmentRevealSignal, setHarassmentRevealSignal] = useState(0);
  const [revealRequest, setRevealRequest] = useState<{ readonly seq: number; readonly section: ConfigRevealSection } | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const inputFocused = useSandboxInputFocusVisibility();
  const [editingPlan, setEditingPlan] = useState(planner.initialEditingPlan);
  const [savedReading, setSavedReading] = useState<SandboxReadingSnapshot | null>(null);
  const [prevSyncSeq, setPrevSyncSeq] = useState(planner.externalSyncSeq);
  const [prevReadingSeq, setPrevReadingSeq] = useState(planner.restoredReadingSeq);
  if (prevSyncSeq !== planner.externalSyncSeq) {
    setPrevSyncSeq(planner.externalSyncSeq);
    setEditingPlan(planner.restoredEditingPlan);
    setSavedReading(null);
  }
  if (prevReadingSeq !== planner.restoredReadingSeq) {
    setPrevReadingSeq(planner.restoredReadingSeq);
    setSavedReading(null);
  }
  useEffect(() => {
    planner.setEditingPlanRefValue(editingPlan);
  }, [planner, editingPlan]);
  const [chartPrefs, setChartPrefs] = useState<TimelineChartPrefs>({
    dim: 'villagers', shape: 'step', showTotalVils: true, hiddenByDim: { villagers: [], stock: [], pop: [], gathered: [] },
  });

  const capability = useMemo(() => resolveSandboxMapCapability(draft.mapId, draft.mapId ? '1v1' : null), [draft.mapId]);
  const startState = useMemo(() => resolveSandboxStartState(draft.civ, planner.mapRequestError ? null : draft.mapId, core, trees, draft.opening, draft.tier), [draft.civ, draft.mapId, planner.mapRequestError, core, trees, draft.opening, draft.tier]);
  const opening = startState.resolved;
  const startFlow = useSandboxStartFlow({
    draft, opening, updateDraft: planner.updateDraft, syncMapInUrl: planner.syncMapInUrl,
    clearMapRequestError: planner.clearMapRequestError, clearOpeningDecodeError: planner.clearOpeningDecodeError, externalSyncSeq: planner.externalSyncSeq,
  });
  const mapFlow = useSandboxMapFlow({
    draft, opening, mapRequestError: planner.mapRequestError, hasCompatibleFullPlanBundle: bundle?.kind === 'plan' && bundle.trialKind === null,
    updateDraft: planner.updateDraft, clearMapRequestError: planner.clearMapRequestError, clearOpeningDecodeError: planner.clearOpeningDecodeError,
    cancelPendingMapSwitch: planner.cancelPendingMapSwitch, hasPendingOrFailedMapSwitch: planner.hasPendingOrFailedMapSwitch,
    requestSwitchConfirm: startFlow.requestSwitchConfirm,
  });

  useEffect(() => { planner.setOpeningDraftErrors(startFlow.hasDraftErrors); }, [planner, startFlow.hasDraftErrors]);

  const snapshotLookup = useMemo(() => buildSnapshotDataLookup(core, datCivs), [core, datCivs]);
  const catalog = useMemo(() => createCustomBuildCatalog({ core, trees }, draft.civ, draft.targetAge, { hasWater: !shouldAutoStripWaterGoals(capability) }), [core, trees, draft.civ, draft.targetAge, capability]);
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const ecoMapModel = useMemo(() => getSandboxEconomyMapModel(draft.mapId), [draft.mapId]);
  const effectiveTier = ecoMapModel?.topology.enclosedKind === 'forest_choke' ? resolveEffectiveForestTier(ecoMapModel, draft.tier) : draft.tier;
  const siteDistances = useMemo(() => extractMapSiteDistances(ecoMapModel, effectiveTier), [ecoMapModel, effectiveTier]);
  const mapGoldDefaults = useMemo(() => extractMapGoldRelocateDefaults(ecoMapModel, effectiveTier), [ecoMapModel, effectiveTier]);

  const isNomadTrial = planner.mapRequestError === null && capability.kind === 'nomad_first_vil_trial';
  const isBfTrial = planner.mapRequestError === null && capability.kind === 'forest_choke_trial';
  const effectiveInvalidHorizon = isNomadTrial ? false : hasInvalidHorizon;
  const bfValidationError = planner.preview.mode === 'plan' && !planner.preview.ok
    ? (planner.preview.structuredErrors.find((e) => e.code === 'black_forest_unverified_water' || e.code === 'black_forest_unreachable_resource') ?? null) : null;

  const handleSaveReading = (snap: SandboxReadingSnapshot) => {
    setSavedReading(snap);
    planner.saveReadingSnapshot(snap);
  };
  const effectiveRestoredReading: SandboxReadingSnapshot | null = savedReading ?? (
    planner.restoredReadingState && bundle?.kind === 'plan'
      ? {
          plan: {
            resultGeneration: bundle.resultGeneration,
            configKey: planner.restoredReadingState.configKey,
            hasOverrides: false,
            isFeasible: bundle.result.status === 'feasible',
            isStale: planner.isDirty,
            effectiveEndSec: 0,
            effectiveEndTenth: 0,
          },
          currentTenth: planner.restoredReadingState.currentTenth,
          currentSec: planner.restoredReadingState.currentTenth / 10,
          playback: 'paused',
          rate: planner.restoredReadingState.rate,
          activeTab: planner.restoredReadingState.activeTab,
          selectedStepIndex: planner.restoredReadingState.selectedStepIndex,
          filter: planner.restoredReadingState.filter,
        }
      : null
  );
  const focusFormSection = (sectionId: string, tryBfAnchor = false) => {
    setEditingPlan(true);
    planner.setEditingPlanRefValue(true);
    planner.persistHistory({ editingPlan: true });
    requestAnimationFrame(() => {
      if (startFlow.firstErrorField) { startFlow.focusField(startFlow.firstErrorField); return; }
      if (tryBfAnchor && bfValidationError?.focusAnchor && focusGoalAnchor(bfValidationError.focusAnchor)) return;
      document.getElementById('cbo-form-top')?.scrollIntoView({ block: 'start' });
      document.getElementById(sectionId)?.focus({ preventScroll: true });
    });
  };
  const editStart = () => focusFormSection('cbo-initial-title');
  const editGoal = () => focusFormSection('cbo-age-title', true);
  const handleRevealConfigSection = (section: ConfigRevealSection) => {
    setEditingPlan(true);
    planner.setEditingPlanRefValue(true);
    planner.persistHistory({ editingPlan: true });
    setRevealRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, section }));
    if (section === 'map' || section === 'buildings') {
      requestAnimationFrame(() => {
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const target = section === 'map'
          ? document.querySelector<HTMLElement>('[data-testid="sandbox-map-group"] button')
          : document.getElementById('cbo-buildings-title');
        target?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        target?.focus({ preventScroll: true });
      });
    }
  };
  const returnToPlan = () => {
    setEditingPlan(false);
    planner.setEditingPlanRefValue(false);
    planner.persistHistory({ editingPlan: false });
    setHarassmentRevealSignal(0);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="sbx-edit-config-btn"]')?.focus({ preventScroll: true }));
  };
  const handleAdjustStartField = (field: StartOverrideField) => {
    setEditingPlan(true);
    const id = field === 'townCenterCount' ? 'cbo-start-tc-1' : `cbo-start-input-${field}`;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = document.getElementById(id);
        if (el) {
          el.scrollIntoView({ block: 'center' });
          el.focus({ preventScroll: true });
        } else {
          startFlow.focusField(field);
        }
      });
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
      if (startFlow.firstErrorField) startFlow.focusField(startFlow.firstErrorField);
      else if (bfValidationError?.focusAnchor && focusGoalAnchor(bfValidationError.focusAnchor)) return;
      else if (effectiveInvalidHorizon) {
        document.getElementById('cbo-horizon-input')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        document.getElementById('cbo-horizon-input')?.focus({ preventScroll: true });
      } else editGoal();
    });
  };

  const handleRevealHarassment = () => { setEditingPlan(true); setHarassmentRevealSignal((v) => v + 1); };
  const handleAddGoldRelocate = () => {
    handleRevealHarassment();
    if (!draft.harassmentEvents.some((ev) => ev.type === 'gold_relocate'))
      planner.updateDraft((d) => ({ ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, 'gold-relocate-camp-1200') }), { intent: 'formEdit', autosolve: false });
  };
  const scrollAndFocusResultHeading = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const heading = document.getElementById('cbo-result-heading');
        if (!heading) return;
        const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        heading.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        heading.focus({ preventScroll: true });
      });
    });
  };
  const handleApplyGoldRelocateStrategy = (strategy: 'build_camp' | 'walk_tc') => {
    const targetPreset = strategy === 'walk_tc' ? 'gold-relocate-tc-1200' : 'gold-relocate-camp-1200';
    planner.updateDraft(
      (d) => {
        if (activeHarassmentPresetIds(d.harassmentEvents).includes(targetPreset)) return d;
        return { ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, targetPreset) };
      },
      { intent: 'counterfactualApply', autosolve: true },
    );
    scrollAndFocusResultHeading();
  };
  const handleApplyArenaBuyStone = () => {
    planner.updateDraft(
      (d) => ({ ...d, market: { strategy: 'buy-stone-castle', buyStoneLots: 2 } }),
      { intent: 'counterfactualApply', autosolve: true },
    );
    scrollAndFocusResultHeading();
  };

  const hasMapRequestError = planner.mapRequestError !== null;
  const hasOpeningDecodeError = planner.openingDecodeError !== null;
  const openingBlocked = hasMapRequestError || startFlow.hasDraftErrors || hasOpeningDecodeError || opening.playability.kind !== 'playable';
  const invalid = openingBlocked || effectiveInvalidHorizon || !planner.preview.ok;
  const handleGenerate = (opts?: { readonly closeSummaryOnProceed?: boolean }) => {
    if (invalid) { fixInvalid(); return; }
    if (opts?.closeSummaryOnProceed) setSummaryOpen(false);
    setEditingPlan(false);
    setSavedReading(null);
    setHarassmentRevealSignal(0);
    planner.generate();
    requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus({ preventScroll: true }));
  };

  const totalVillagers = planner.preview.mode === 'plan' && planner.preview.ok ? planner.preview.steady.requiredTotalVillagers : null;
  const isAutoPreviewPending = !bundle && (planner.autoPreviewPhase === 'loading' || planner.autoPreviewPhase === 'error') && !editingPlan;
  const isReadingPlan = bundle?.kind === 'plan' && !editingPlan && !hasMapRequestError && !hasOpeningDecodeError && !bfValidationError;
  const showSetupBar = (!bundle && !isAutoPreviewPending) || editingPlan;
  const hasResultFixedBar = isReadingPlan && bundle?.kind === 'plan' && (invalid || Boolean(planner.solveError) || planner.isDirty || bundle.result.status !== 'feasible');
  const invalidText = hasMapRequestError ? '待处理'
    : opening.playability.kind === 'restricted_nomad' ? '游牧暂不可算'
    : opening.playability.kind === 'missing_evidence' ? '缺少试算依据'
    : startFlow.hasDraftErrors || hasOpeningDecodeError || opening.playability.kind === 'map_conflict' ? '开局待修正'
    : effectiveInvalidHorizon ? '观察终点有误'
    : !planner.preview.ok ? '待修正' : null;
  const ctaLabelZh = isNomadTrial ? '算至首名新训村民' : isBfTrial ? '生成林道试算' : '生成开局方案';
  const hasHigherAlert = Boolean(planner.solveError) || effectiveInvalidHorizon;
  const hasMapAlert = planner.mapRequestError !== null && planner.mapRequestError.kind !== 'team_size_reference_only' && planner.mapRequestError.kind !== 'unmodeled_catalog';
  const hasStartAlert = hasMapAlert || startFlow.hasDraftErrors || (planner.openingDecodeError !== null && planner.openingDecodeError.code !== 'map_conflict') || opening.playability.kind === 'map_conflict';

  const steadyProps = {
    draft, preview: planner.preview, core, trees, dirty: planner.isDirty, solving: planner.isSolving,
    hasInvalidHorizon: effectiveInvalidHorizon, hasMapRequestError, hasOpeningDraftErrors: startFlow.hasDraftErrors, hasOpeningDecodeError,
    hasResult: !!bundle, result: bundle?.kind === 'plan' ? bundle.result : null, nomadResult: bundle?.kind === 'nomad_trial' ? bundle.nomadResult : null,
    solveFailed: Boolean(planner.solveError),
  };

  return (
    <div
      className={`cbo ds-grid${summaryOpen ? ' is-summary-open' : ''}${inputFocused ? ' is-input-focused' : ''}${showSetupBar ? ' has-setup-mobile-bar' : ''}${bundle?.kind === 'nomad_trial' ? ' has-nomad-mobile-bar' : ''}${hasResultFixedBar ? ' has-result-mobile-bar' : ''}`}
      data-civ={draft.civ}
      data-sandbox-replay-state={planner.replayState}
    >
      <SandboxPlannerStatus
        invalidHorizon={effectiveInvalidHorizon} notices={planner.notices} solveError={planner.solveError}
        isTrial={capability.kind === 'forest_choke_trial' || capability.kind === 'nomad_first_vil_trial'}
        isBfTierRetry={Boolean(isBfTrial && bundle?.kind === 'plan' && bundle.draft.tier !== draft.tier)}
        requestedTier={draft.tier}
        isSolving={planner.isSolving} statusMessage={planner.statusMessage} onRetry={planner.retrySolve} onEdit={editGoal}
      />
      {isAutoPreviewPending ? (
        <SandboxAutoPreviewShell
          mode={planner.autoPreviewPhase === 'error' ? 'error' : 'loading'}
          onCancelToManual={() => {
            setEditingPlan(true);
            planner.cancelAutoPreviewToManual();
          }}
          onRetry={planner.retryAutoPreview}
        />
      ) : isReadingPlan && bundle?.kind === 'plan' ? (
        <CustomBuildResult
          draft={bundle.draft} resultGeneration={bundle.resultGeneration} result={bundle.result} baseline={bundle.baseline}
          recommendations={bundle.recommendations} trialKind={bundle.trialKind} isDefaultPreview={bundle.isDefaultPreview} blackForestChoke={bundle.blackForestChoke}
          requestedTier={draft.tier} onSelectResultTier={planner.selectResultTier}
          shareQuery={planner.shareQuery} core={core} ctx={ctx} snapshotLookup={snapshotLookup}
          hasInvalidHorizon={effectiveInvalidHorizon} hasOpeningBlocked={openingBlocked} suppressAlert={hasHigherAlert || hasStartAlert}
          isDirty={planner.isDirty} isSolving={planner.isSolving} isMapSwitching={planner.isMapSwitching} solverError={Boolean(planner.solveError)} previewOk={planner.preview.ok}
          onGenerate={handleGenerate} onAdjustStartField={handleAdjustStartField} onRecoverStandard={(el) => startFlow.handleRecoverGenericStandard(true, el)}
          updateOverrides={planner.updateOverrides} resetOverrides={planner.resetOverrides} setStep={planner.setStep} onEdit={editGoal}
          onRevealConfigSection={handleRevealConfigSection}
          summaryTotalVillagers={totalVillagers} summaryTargetAge={draft.targetAge} onOpenSummary={() => setSummaryOpen(true)}
          onAddGoldRelocate={handleAddGoldRelocate} onRevealHarassment={handleRevealHarassment}
          onApplyGoldRelocateStrategy={handleApplyGoldRelocateStrategy} onApplyArenaBuyStone={handleApplyArenaBuyStone}
          restoredReading={effectiveRestoredReading} onSaveReading={handleSaveReading} chartPrefs={chartPrefs} onChartPrefsChange={setChartPrefs}
        />
      ) : (
        <>
          {bundle?.kind === 'plan' && editingPlan && (
            <SandboxEditReturnBar isStale={planner.isDirty} isSolving={planner.isSolving} invalid={invalid} onReturn={returnToPlan} onRegenerate={() => handleGenerate()} />
          )}
          <div className="cbo-layout">
            <div className="cbo-main ds-grid">
              <CustomBuildForm
                draft={draft} opening={opening} openingDecodeError={planner.openingDecodeError} startFlow={startFlow}
                suppressStartAlert={hasHigherAlert || hasMapAlert} catalog={catalog} core={core} preview={planner.preview}
                isNomadTrial={isNomadTrial} bfValidationError={bfValidationError} onFocusGoalAnchor={(anchor) => focusGoalAnchor(anchor)}
                onAdoptNomadStart={mapFlow.handleAdoptNomadStart} environment={environment}
                mapSelector={
                  <SandboxMapSelector
                    draft={draft} capability={capability} mapRequestError={planner.mapRequestError} suppressAlert={hasHigherAlert}
                    onSelectMap={mapFlow.handleSelectMap} onSelectTier={mapFlow.handleSelectTier} onSelectHerd={mapFlow.handleSelectHerd}
                    onConvertErrorTo1v1={mapFlow.handleConvertErrorTo1v1} onConvertErrorToGeneric={mapFlow.handleConvertErrorToGeneric}
                  />
                }
                onOpenSummary={() => setSummaryOpen(true)} siteDistances={siteDistances} mapGoldDefaults={mapGoldDefaults}
                harassmentRevealSignal={harassmentRevealSignal} revealRequest={revealRequest} updateDraft={planner.updateDraft} setTimelineSetting={planner.setTimelineSetting}
                onHorizonInvalidChange={setHasInvalidHorizon}
              />
              {bundle?.kind === 'nomad_trial' && (
                <NomadTrialResultCardSlot
                  draft={bundle.draft} result={bundle.nomadResult} shareQuery={planner.shareQuery} isDirty={planner.isDirty}
                  isSolving={planner.isSolving} solverError={Boolean(planner.solveError)} previewOk={planner.preview.ok && !openingBlocked}
                  suppressAlert={hasHigherAlert || hasStartAlert} onGenerate={handleGenerate} onEditStart={editStart}
                  onAdjustStartField={startFlow.focusField} onResetPreset={() => startFlow.handleResetPreset()}
                  onRecoverStandard={(el) => startFlow.handleRecoverGenericStandard(true, el)}
                />
              )}
            </div>
            <SteadyStateCard {...steadyProps} onGenerate={handleGenerate} />
          </div>
        </>
      )}
      {showSetupBar && (
        <SandboxMobileSetupBar
          draft={draft} totalVillagers={totalVillagers} solving={planner.isSolving} invalid={invalid} invalidText={invalidText}
          ctaLabelZh={ctaLabelZh} summarySubTextZh={isNomadTrial ? '标准游牧 1v1 · 算至首民' : undefined}
          solveFailed={Boolean(planner.solveError)} onOpenSummary={() => setSummaryOpen(true)} onGenerate={handleGenerate} onFix={fixInvalid}
        />
      )}
      <SandboxSummarySheet open={summaryOpen} onClose={() => setSummaryOpen(false)} contextLabel={sandboxContextLabel(draft)}>
        <SteadyStateCard {...steadyProps} onGenerate={() => handleGenerate({ closeSummaryOnProceed: true })} inSheet />
      </SandboxSummarySheet>
      <SandboxStartSwitchModal pending={startFlow.pendingSwitch} onConfirm={startFlow.confirmSwitch} onCancel={startFlow.cancelSwitch} />
    </div>
  );
}
