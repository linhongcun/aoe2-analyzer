import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { CivFormationRoute, FormalLineupOption, FormationCatalog } from '../../../domain/civFormations';
import type { FormationBackfillReceipt } from '../../../domain/formationProductionOrigin';
import type { SameCivSteadyAlternative } from '../../../domain/formationSteadyAnalysis';
import type { FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import type { RelicIncomeLoadState } from '../../../shared/hooks/useRelicIncomeData';
import { useMediaQuery } from '../../../shared/utils/useMediaQuery';
import { describeBatchFormationActions } from '../logic/formationActions';
import { boundsFromSteady, resolveSplitDisplayState } from '../logic/formationSteadySplitActions';
import type { ProjectedFormationBundle } from '../logic/formationsLoader';
import { focusElementSafely } from '../logic/useSteadyFeedback';
import type { useFormationGoldSlider } from '../logic/useFormationGoldSlider';
import type { useFormationImperialTrial } from '../logic/useFormationImperialTrial';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import { FormationCostPanel } from './FormationCostPanel';
import { FormationDetailsDrawer } from './FormationDetailsDrawer';
import { FormationGoldSlider } from './FormationGoldSlider';
import { FormationImperialTrialPanel } from './FormationImperialTrialPanel';
import { FormationLineupCard, type RememberEntityFn } from './FormationLineupCard';
import { FormationLineupModal } from './FormationLineupModal';
import { FormationProductionModal } from './FormationProductionModal';
import { FormationSteadyConclusion } from './FormationSteadyConclusion';
import { FormationSteadyWorkspace } from './FormationSteadyWorkspace';
import { FormationDuelScalePreview } from './FormationDuelScalePreview';

interface FormationRoutePanelProps {
  readonly civ: string;
  readonly civZh: string;
  readonly route: CivFormationRoute;
  readonly bundle?: ProjectedFormationBundle | null;
  readonly candidateRoutes: readonly CivFormationRoute[];
  readonly funTopicRoute?: CivFormationRoute;
  readonly catalog: FormationCatalog;
  readonly stateContent?: ReactNode;
  readonly preserveMinHeight?: number;
  readonly projectionPending: boolean;
  readonly detailsOpen: boolean;
  readonly batchControls: ReturnType<typeof useFormationsBatchControls>;
  readonly imperialTrial: ReturnType<typeof useFormationImperialTrial>;
  readonly steadyQuery: FormationSteadyQuery;
  readonly backfillReceipt?: FormationBackfillReceipt | null;
  readonly onResetDefaultImperial: () => void;
  readonly onDismissBackfillReceipt: () => void;
  readonly relic: RelicIncomeLoadState;
  readonly relicBlocked: boolean;
  readonly supplyPanelOpen: boolean;
  readonly hasSupplyDraftError: boolean;
  readonly hasFrontlineError?: boolean;
  readonly hasBackfillRelicSource: boolean;
  readonly onToggleSupplyPanel: () => void;
  readonly onOpenSupplyPanel: () => void;
  readonly onSupplyDraftErrorChange: (hasError: boolean) => void;
  readonly onFrontlineErrorChange?: (hasError: boolean) => void;
  readonly onSwitchAlternative: (alt: SameCivSteadyAlternative) => void;
  readonly onOpenSteadyDetails: () => void;
  readonly goldSlider: ReturnType<typeof useFormationGoldSlider>;
  readonly onDetailsOpenChange: (open: boolean) => void;
  readonly onSelectLineupOption: (option: FormalLineupOption) => void;
  readonly onOpenCandidate: (routeId: string) => void;
  readonly onBackToFormal: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationRoutePanel({
  civ, civZh, route, bundle, candidateRoutes, funTopicRoute, catalog, stateContent, preserveMinHeight,
  projectionPending, detailsOpen, batchControls, imperialTrial, steadyQuery, backfillReceipt = null, onResetDefaultImperial, onDismissBackfillReceipt,
  relic, relicBlocked, supplyPanelOpen, hasSupplyDraftError, hasFrontlineError = false, hasBackfillRelicSource, onToggleSupplyPanel, onOpenSupplyPanel, onSupplyDraftErrorChange, onFrontlineErrorChange, onSwitchAlternative, onOpenSteadyDetails,
  goldSlider,
  onDetailsOpenChange, onSelectLineupOption, onOpenCandidate, onBackToFormal, onNavigateTool, onEntityClick,
}: FormationRoutePanelProps) {
  const altTriggerRef = useRef<HTMLButtonElement>(null);
  const [altModalOpen, setAltModalOpen] = useState(false);
  const isMobile = useMediaQuery('(max-width: 800px)', false);

  const visibleBundle = goldSlider.previewBundle ?? bundle ?? null;
  const actions = useMemo(() => (visibleBundle ? describeBatchFormationActions(visibleBundle.batch) : null), [visibleBundle]);
  const goldTiers = bundle?.batch.goldTiers ?? visibleBundle?.batch.goldTiers ?? null;
  const isImperial = route.age === 4 && goldTiers !== null;
  const isPreviewing = goldSlider.isDragging || Boolean(goldSlider.previewBundle);
  const hasGlobalLinkError = Boolean(visibleBundle?.batch.evaluation.linkError);
  const hasInPlaceError = Boolean(visibleBundle?.batch.evaluation.inPlaceError);
  const mainResultUsable = visibleBundle?.batch.mainResultUsable ?? false;
  const navSwitchDisabled = Boolean(projectionPending || isPreviewing || batchControls.hasTotalDraftError || hasSupplyDraftError);
  const modeSwitchDisabled = Boolean(navSwitchDisabled || hasGlobalLinkError || hasInPlaceError || relicBlocked);
  const frontlineBlocked = Boolean(hasFrontlineError || (steadyQuery.kind === 'valid' && steadyQuery.values.frontlineError));
  const steadyResult =
    visibleBundle?.batch.evaluation.age === 4 && visibleBundle.batch.production.steady?.ok
      ? visibleBundle.batch.production.steady
      : null;
  const steadyBounds = useMemo(() => (steadyResult ? boundsFromSteady(steadyResult) : null), [steadyResult]);
  const splitDisplayState = useMemo(
    () =>
      steadyResult && steadyBounds && steadyQuery.kind === 'valid'
        ? resolveSplitDisplayState({
            mode: steadyQuery.values.mode,
            steady: steadyResult,
            bounds: steadyBounds,
            rawSplitDraftValue: batchControls.rawSplitDraftValue,
          })
        : null,
    [batchControls.rawSplitDraftValue, steadyBounds, steadyQuery, steadyResult],
  );
  const isSplitDraftError = Boolean(splitDisplayState?.isDraftError);
  const projectionOutboundBlocked = Boolean(modeSwitchDisabled || batchControls.hasLocalDraftError || (isImperial && !mainResultUsable));
  const productionOutboundDisabled = Boolean(projectionOutboundBlocked || frontlineBlocked);
  const trialDisabled = Boolean(projectionPending || isPreviewing || hasGlobalLinkError || batchControls.hasTotalDraftError || hasSupplyDraftError);
  const wholeArmyBudgetMilli = steadyResult ? steadyResult.heroPopMilli + steadyResult.remainingPopMilli : 0;
  const priceNotice = splitDisplayState?.isBlocked
    ? { testId: 'fm-steady-cost-blocked-note', text: splitDisplayState.costBlockedText ?? '稳态余军不足，减少建筑座数后再核费。' }
    : null;
  const detailsBodyId = `formation-${visibleBundle?.view.route.id ?? route.id}-details-body`;
  const effectiveMainUsable = Boolean(mainResultUsable && !isSplitDraftError);
  const handleJumpToSteady = () => {
    if (splitDisplayState?.kind === 'facility-full' || splitDisplayState?.kind === 'pool-below-min-army') {
      const btn = document.querySelector<HTMLElement>('[data-testid="fm-steady-block-action"]');
      if (btn) { focusElementSafely(btn); return; }
    }
    const input = document.getElementById('fm-steady-split-input');
    if (input instanceof HTMLInputElement && !input.disabled) {
      focusElementSafely(input);
      input.select();
      return;
    }
    const actionBtn = document.querySelector<HTMLElement>('[data-testid="fm-steady-block-action"]');
    if (actionBtn) { focusElementSafely(actionBtn); return; }
    const countInput = document.querySelector<HTMLElement>('[data-testid^="fm-steady-count-"]:not([disabled])');
    if (countInput) { focusElementSafely(countInput); return; }
    const heading = document.getElementById('fm-steady-heading');
    if (heading) focusElementSafely(heading);
  };
  const handleAdjustFeitoria = (hasFeitoria: boolean) => {
    onOpenSupplyPanel();
    batchControls.handleScheduleSupplyFocus(hasFeitoria);
  };
  const showConclusion = Boolean(isImperial && !relicBlocked && steadyResult && steadyQuery.kind === 'valid' && !hasGlobalLinkError && !hasInPlaceError);
  const conclusionNode = showConclusion && steadyResult && steadyQuery.kind === 'valid' && splitDisplayState ? (
    <FormationSteadyConclusion steady={steadyResult} steadyValues={steadyQuery.values} displayState={splitDisplayState} variant={isMobile ? 'mobile' : 'desktop'} detailsOpen={detailsOpen} detailsBodyId={detailsBodyId} onOpenSteadyDetails={onOpenSteadyDetails} onJumpToSteady={handleJumpToSteady} />
  ) : null;

  return (
    <div
      className="formation-route-panel"
      data-testid="formation-route-panel"
      data-route-id={visibleBundle?.view.route.id ?? route.id}
      style={preserveMinHeight ? { minHeight: `${preserveMinHeight}px` } : undefined}
    >
      {stateContent ? (
        <div className="fm-route-main">{stateContent}</div>
      ) : visibleBundle && actions ? (
        <div className={`fm-main-card${isImperial ? '' : ' is-non-imperial'}`} data-testid="fm-main-card">
          <FormationLineupCard
            civ={civ}
            view={visibleBundle.view}
            batch={visibleBundle.batch}
            catalog={catalog}
            candidateRoutes={candidateRoutes}
            lineupOptions={visibleBundle.batch.lineupOptions}
            altTriggerRef={altTriggerRef}
            disabled={navSwitchDisabled}
            hideAllocation={Boolean(isImperial && (isSplitDraftError || splitDisplayState?.isBlocked))}
            steadyConclusion={!isMobile ? conclusionNode : null}
            funTopicHref={funTopicRoute ? `/formations?civ=${encodeURIComponent(civ)}&mode=fun&route=${encodeURIComponent(funTopicRoute.id)}` : undefined}
            funTopicRouteId={funTopicRoute?.id}
            funTopicTitle={funTopicRoute?.title}
            onOpenAltModal={() => setAltModalOpen(true)}
            onOpenCandidate={onOpenCandidate}
            onBackToFormal={onBackToFormal}
            onEntityClick={onEntityClick}
          />
          {isImperial && goldTiers && (
            <FormationGoldSlider
              goldTiers={goldTiers}
              disabled={navSwitchDisabled}
              isDragging={goldSlider.isDragging}
              dragVisualPct={goldSlider.dragVisualPct}
              previewTierId={goldSlider.previewTierId}
              sliderAnnouncement={goldSlider.sliderAnnouncement}
              trackRef={goldSlider.trackRef}
              sliderRef={goldSlider.sliderRef}
              onHitPointerDown={goldSlider.onHitPointerDown}
              onHitPointerMove={goldSlider.onHitPointerMove}
              onHitPointerUp={goldSlider.onHitPointerUp}
              onHitPointerCancel={goldSlider.onHitPointerCancel}
              onHitLostPointerCapture={goldSlider.onHitLostPointerCapture}
              onHitClick={goldSlider.onHitClick}
              onSliderKeyDown={goldSlider.onSliderKeyDown}
              onSelectTick={goldSlider.onSelectTick}
            />
          )}
          {isMobile && conclusionNode}
          <FormationSteadyWorkspace
            route={visibleBundle.view.route}
            batch={visibleBundle.batch}
            catalog={catalog}
            steadyQuery={steadyQuery}
            modeSwitchDisabled={modeSwitchDisabled}
            productionOutboundDisabled={productionOutboundDisabled}
            inputsDisabled={Boolean(isPreviewing || hasGlobalLinkError || hasInPlaceError || batchControls.hasTotalDraftError)}
            splitBounds={steadyBounds}
            splitDisplayState={splitDisplayState}
            splitDraft={batchControls.steadySplitDraft}
            rawSplitDraftValue={batchControls.rawSplitDraftValue}
            countDrafts={batchControls.steadyCountDrafts}
            effectiveQueueRows={batchControls.steadyEffectiveQueue}
            scopeKey={batchControls.steadyScopeKey}
            splitInvalid={batchControls.steadySplitInvalid}
            draftError={batchControls.steadyDraftError}
            feitoriaAdjustNotice={batchControls.feitoriaAdjustNotice}
            backfillReceipt={backfillReceipt}
            relic={relic}
            relicBlocked={relicBlocked}
            supplyPanelOpen={supplyPanelOpen}
            hasBackfillRelicSource={hasBackfillRelicSource}
            detailsOpen={detailsOpen}
            detailsBodyId={detailsBodyId}
            frontlineBlocked={frontlineBlocked}
            onToggleSupplyPanel={onToggleSupplyPanel}
            onSupplyDraftErrorChange={onSupplyDraftErrorChange}
            onFrontlineErrorChange={onFrontlineErrorChange}
            onOpenSteadyDetails={onOpenSteadyDetails}
            onNavigateTool={onNavigateTool}
            onSwitchAlternative={onSwitchAlternative}
            onSplitDraftChange={batchControls.setSteadySplitDraft}
            onCountDraftChange={batchControls.setSteadyCountDraft}
            onClearDrafts={batchControls.clearSteadyDrafts}
            onUpdateSteady={batchControls.handleUpdateSteady}
            onApplyCapFix={batchControls.handleApplySplitCapFix}
            onAdjustFeitoria={handleAdjustFeitoria}
            onResetDefaultImperial={onResetDefaultImperial}
            onDismissBackfillReceipt={onDismissBackfillReceipt}
          />
          <FormationCostPanel
            evaluation={visibleBundle.batch.evaluation}
            actions={actions}
            steadyBlockedText={priceNotice?.text ?? null}
            mainResultUsable={effectiveMainUsable}
            steady={steadyResult}
            steadyQuery={steadyQuery}
            isMobile={isMobile}
            totalDraft={
              isPreviewing
                ? String(visibleBundle.batch.evaluation.total)
                : batchControls.totalDraft
            }
            totalDraftError={isPreviewing ? null : batchControls.totalDraftError}
            minTotalLiftNotice={isPreviewing ? null : batchControls.minTotalLiftNotice}
            disabled={Boolean(projectionPending || isPreviewing || hasGlobalLinkError)}
            inputDisabled={Boolean(isPreviewing || hasGlobalLinkError)}
            presetsDisabled={Boolean(hasGlobalLinkError || hasInPlaceError)}
            resetFocusRequest={batchControls.resetFocusRequest}
            onConsumeResetFocus={batchControls.consumeResetFocus}
            onTotalInputChange={batchControls.handleTotalInputChange}
            onStepTotal={batchControls.handleStepTotal}
            onRestoreValidTotal={batchControls.handleRestoreValidTotal}
            onResetTotalTo={batchControls.handleResetTotalTo}
            onToggleUnlockTech={batchControls.handleToggleUnlockTech}
            onToggleCostTech={batchControls.handleToggleCostTech}
          />
          {isImperial && (
            <FormationImperialTrialPanel
              batch={visibleBundle.batch}
              catalog={catalog}
              trial={imperialTrial}
              wholeArmyBudgetMilli={wholeArmyBudgetMilli}
              wholeArmyRebuildMinutes={isSplitDraftError ? null : (steadyResult?.actualRebuildMinutes ?? null)}
              liftNotice={isPreviewing ? null : batchControls.minTotalLiftNotice}
              disabled={trialDisabled}
              onNavigateTool={onNavigateTool}
            />
          )}
          <FormationDuelScalePreview
            scope="main"
            duel={visibleBundle.batch.duel}
            evaluation={visibleBundle.batch.evaluation}
            catalog={catalog}
            resetKey={`${visibleBundle.view.route.id}|${visibleBundle.batch.activePick}|${visibleBundle.batch.evaluation.total}|${visibleBundle.batch.evaluation.totalQty}`}
            disabled={projectionOutboundBlocked}
            isManualBatch={false}
            onNavigateTool={onNavigateTool}
          />
          <FormationDetailsDrawer
            civ={civ}
            view={visibleBundle.view}
            batch={visibleBundle.batch}
            catalog={catalog}
            actions={actions}
            detailsOpen={detailsOpen}
            toolsDisabled={projectionOutboundBlocked}
            productionDisabled={productionOutboundDisabled}
            mainResultUsable={effectiveMainUsable}
            steadyBlockedText={priceNotice?.text ?? null}
            onDetailsOpenChange={onDetailsOpenChange}
            onOpenProductionModal={() => batchControls.setProductionModalOpen(true)}
            onNavigateTool={onNavigateTool}
            onEntityClick={onEntityClick}
          />
          <FormationLineupModal
            open={altModalOpen && !isPreviewing}
            civZh={civZh}
            age={visibleBundle.view.route.age}
            tierLabel={goldTiers?.activeTierId ? (goldTiers.availableSlots.find((s) => s.tierId === goldTiers.activeTierId)?.label ?? null) : null}
            options={visibleBundle.batch.lineupOptions}
            catalog={catalog}
            triggerRef={altTriggerRef}
            onClose={() => setAltModalOpen(false)}
            onSelect={(option) => { setAltModalOpen(false); onSelectLineupOption(option); }}
          />
          {bundle && route.age !== 4 && (
            <FormationProductionModal
              open={batchControls.productionModalOpen}
              evaluation={bundle.batch.evaluation}
              production={bundle.batch.production}
              catalog={catalog}
              onClose={() => {
                batchControls.setProductionModalOpen(false);
                requestAnimationFrame(() => document.getElementById('fm-production-confirm')?.focus({ preventScroll: true }));
              }}
              onConfirm={batchControls.handleConfirmProduction}
            />
          )}
          <p className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="fm-batch-announcement">{batchControls.batchAnnouncement}</p>
        </div>
      ) : null}
    </div>
  );
}
