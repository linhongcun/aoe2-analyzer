import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Core } from '../../../data';
import type { Trees } from '../../../domain/types';
import { extractMapGoldRelocateDefaults } from '../../../domain/buildHarassment';
import { extractMapSiteDistances, getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import type { GoalValidationError } from '../../../domain/customBuildPlanner';
import { resolveSandboxMapCapability, shouldAutoStripWaterGoals } from '../../../domain/sandboxMapCapability';
import { buildSnapshotDataLookup, type DatCivLike } from '../../../domain/sandboxSnapshotLookup';
import type { SandboxReadingSnapshot } from '../../../domain/sandboxTimelineContract';
import { Icon } from '../../../shared/ui/Icon';
import { toggleHarassmentPreset } from '../harassmentPresets';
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
import { createCustomBuildCatalog } from './customBuildCatalog';
import { CustomBuildForm } from './CustomBuildForm';
import { CustomBuildResult } from './CustomBuildResult';
import { NomadTrialResultCard } from './NomadTrialResultCard';
import { SandboxMapSelector } from './SandboxMapSelector';
import { SandboxMobileSetupBar } from './SandboxMobileSetupBar';
import { SandboxStartSwitchModal } from './SandboxStartSwitchModal';
import { SandboxSummarySheet } from './SandboxSummarySheet';
import { SteadyStateCard } from './SteadyStateCard';
import { resolveSandboxStartState, sandboxContextLabel } from './sandboxStartState';
import { useCustomBuildPlanner } from './useCustomBuildPlanner';
import { useSandboxMapFlow } from './useSandboxMapFlow';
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
}: {
  core: Core;
  trees: Trees;
  datCivs?: Readonly<Record<string, DatCivLike>>;
  environment?: ReactNode;
}) {
  const planner = useCustomBuildPlanner(core, trees);
  const { draft, bundle } = planner;
  const [hasInvalidHorizon, setHasInvalidHorizon] = useState(false);
  const [harassmentRevealSignal, setHarassmentRevealSignal] = useState(0);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [savedReading, setSavedReading] = useState<SandboxReadingSnapshot | null>(null);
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

  useEffect(() => {
    const editable = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select');
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select')) setInputFocused(true);
    };
    const onFocusOut = () => requestAnimationFrame(() => setInputFocused(editable()));
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    if (!inputFocused || !window.visualViewport) return;
    const keepFocusedControlVisible = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.scrollIntoView({ block: 'center' });
    };
    window.visualViewport.addEventListener('resize', keepFocusedControlVisible);
    return () => {
      window.visualViewport?.removeEventListener('resize', keepFocusedControlVisible);
    };
  }, [inputFocused]);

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
  });
  const mapFlow = useSandboxMapFlow({
    draft,
    opening,
    mapRequestError: planner.mapRequestError,
    hasCompatibleFullPlanBundle: bundle?.kind === 'plan' && bundle.trialKind === null,
    updateDraft: planner.updateDraft,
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
  const editGoal = () => {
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
    planner.updateDraft((d) => ({ ...d, harassmentEvents: toggleHarassmentPreset(d.harassmentEvents, 'gold-relocate-camp-1200') }), { autosolve: true });
  };

  const hasMapRequestError = planner.mapRequestError !== null;
  const hasOpeningDecodeError = planner.openingDecodeError !== null;
  const openingBlocked =
    hasMapRequestError || startFlow.hasDraftErrors || hasOpeningDecodeError || opening.playability.kind !== 'playable';
  const handleGenerate = () => {
    if (openingBlocked || effectiveInvalidHorizon || !planner.preview.ok) {
      fixInvalid();
      return;
    }
    setEditingPlan(false);
    setHarassmentRevealSignal(0);
    planner.generate();
    requestAnimationFrame(() => {
      document.getElementById('cbo-result-heading')?.focus({ preventScroll: true });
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

  return (
    <div
      className={`cbo ds-grid${summaryOpen ? ' is-summary-open' : ''}${inputFocused ? ' is-input-focused' : ''}`}
      data-civ={draft.civ}
      data-sandbox-replay-state={planner.replayState}
    >
      {effectiveInvalidHorizon && !planner.solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-horizon-alert">
          <Icon name="circle-alert" />
          <div>
            <strong>观察终点有误</strong>
            <p>请填写 12–30 分钟，帝王时代可至 35 分钟。仅可分享与当前配置一致的可行方案。</p>
          </div>
        </div>
      )}
      {planner.notices.length > 0 && (
        <div className="cbo-banner is-link ds-row" role="status" data-testid="cbo-decode-notices">
          <Icon name="info" />
          <span>分享链接已自动容错修正：{planner.notices.map((s) => s.replace(/[。；;]+$/u, '')).join('；')}。</span>
        </div>
      )}
      {planner.solveError && (
        <div className="cbo-banner is-alert ds-row" role="alert" data-testid="cbo-solve-error">
          <Icon name="triangle-alert" />
          <div>
            <strong>{capability.kind === 'single_match_trial' || capability.kind === 'nomad_first_vil_trial' ? '试算失败' : '方案生成失败'}</strong>
            <p className="note">{planner.solveError}</p>
            <div className="cbo-banner-actions ds-row-wrap">
              <button type="button" onClick={planner.retrySolve} disabled={planner.isSolving}>
                重试
              </button>
              <button type="button" id="cbo-solve-error-edit" onClick={editGoal}>
                返回修改
              </button>
            </div>
          </div>
        </div>
      )}
      {planner.statusMessage && (
        <p className="cbo-status-line ds-tone-link" role="status">
          {planner.statusMessage}
        </p>
      )}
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
          updateOverrides={planner.updateOverrides}
          resetOverrides={planner.resetOverrides}
          setStep={planner.setStep}
          onEdit={editGoal}
          summaryTotalVillagers={totalVillagers}
          summaryTargetAge={draft.targetAge}
          onOpenSummary={() => setSummaryOpen(true)}
          onAddGoldRelocate={handleAddGoldRelocate}
          onRevealHarassment={handleRevealHarassment}
          restoredReading={savedReading}
          onSaveReading={setSavedReading}
          chartPrefs={chartPrefs}
          onChartPrefsChange={setChartPrefs}
        />
      ) : (
        <>
          {bundle?.kind === 'plan' && editingPlan && (
            <div className={`sbx-edit-return-bar${planner.isDirty ? ' is-stale' : ''}`} data-testid="sbx-edit-return-bar">
              <div className="sbx-edit-return-copy">
                <Icon name={planner.isDirty ? 'clock' : 'check'} />
                <span>
                  {planner.isDirty
                    ? '条件已变更，旧结果已过期。刷新会还原链接中的方案。'
                    : '配置已保留，未改动可直接返回原方案阅读位置。'}
                </span>
              </div>
              <div className="sbx-edit-return-actions">
                <button type="button" data-testid="sbx-return-plan-btn" onClick={returnToPlan}>
                  {planner.isDirty ? '查看旧方案' : '返回方案'}
                </button>
                {planner.isDirty && (
                  <button
                    type="button"
                    className="is-primary"
                    data-testid="sbx-edit-regenerate-btn"
                    disabled={invalid || planner.isSolving}
                    onClick={handleGenerate}
                  >
                    <Icon name="refresh-cw" /> {planner.isSolving ? '正在实算…' : '重新生成方案'}
                  </button>
                )}
              </div>
            </div>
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
                updateDraft={(fn, opts) => planner.updateDraft(fn, opts)}
                setTimelineSetting={planner.setTimelineSetting}
                onHorizonInvalidChange={setHasInvalidHorizon}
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
          onGenerate={() => {
            setSummaryOpen(false);
            handleGenerate();
          }}
          hasResult={!!bundle}
          result={bundle?.kind === 'plan' ? bundle.result : null}
          nomadResult={bundle?.kind === 'nomad_trial' ? bundle.nomadResult : null}
          solveFailed={Boolean(planner.solveError)}
          inSheet
        />
      </SandboxSummarySheet>
      <SandboxStartSwitchModal pending={startFlow.pendingSwitch} onConfirm={startFlow.confirmSwitch} onCancel={startFlow.cancelSwitch} />
    </div>
  );
}
