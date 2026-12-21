import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { CivFormationRoute, FormalLineupOption, FormationCatalog } from '../../../domain/civFormations';
import { describeBatchFormationActions } from '../logic/formationActions';
import type { ProjectedFormationBundle } from '../logic/formationsLoader';
import type { useFormationGoldSlider } from '../logic/useFormationGoldSlider';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import { FormationCostPanel } from './FormationCostPanel';
import { FormationDetailsDrawer } from './FormationDetailsDrawer';
import { FormationGoldSlider } from './FormationGoldSlider';
import { FormationLineupCard, type RememberEntityFn } from './FormationLineupCard';
import { FormationLineupModal } from './FormationLineupModal';
import { FormationProductionModal } from './FormationProductionModal';

interface FormationRoutePanelProps {
  readonly civ: string;
  readonly civZh: string;
  readonly route: CivFormationRoute;
  readonly bundle?: ProjectedFormationBundle | null;
  readonly candidateRoutes: readonly CivFormationRoute[];
  readonly catalog: FormationCatalog;
  readonly stateContent?: ReactNode;
  readonly preserveMinHeight?: number;
  readonly projectionPending: boolean;
  readonly detailsOpen: boolean;
  readonly batchControls: ReturnType<typeof useFormationsBatchControls>;
  readonly goldSlider: ReturnType<typeof useFormationGoldSlider>;
  readonly onDetailsOpenChange: (open: boolean) => void;
  readonly onSelectLineupOption: (option: FormalLineupOption) => void;
  readonly onOpenCandidate: (routeId: string) => void;
  readonly onBackToFormal: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
  readonly onEntityClick: RememberEntityFn;
}

export function FormationRoutePanel({
  civ, civZh, route, bundle, candidateRoutes, catalog, stateContent, preserveMinHeight,
  projectionPending, detailsOpen, batchControls, goldSlider,
  onDetailsOpenChange, onSelectLineupOption, onOpenCandidate, onBackToFormal, onNavigateTool, onEntityClick,
}: FormationRoutePanelProps) {
  const altTriggerRef = useRef<HTMLButtonElement>(null);
  const [altModalOpen, setAltModalOpen] = useState(false);

  const visibleBundle = goldSlider.previewBundle ?? bundle ?? null;
  const actions = useMemo(() => (visibleBundle ? describeBatchFormationActions(visibleBundle.batch) : null), [visibleBundle]);
  const goldTiers = bundle?.batch.goldTiers ?? visibleBundle?.batch.goldTiers ?? null;
  const isImperial = route.age === 4 && goldTiers !== null;
  const isPreviewing = goldSlider.isDragging || Boolean(goldSlider.previewBundle);
  const hasGlobalLinkError = Boolean(visibleBundle?.batch.evaluation.linkError);
  const hasInPlaceError = Boolean(visibleBundle?.batch.evaluation.inPlaceError);
  const controlsDisabled = Boolean(projectionPending || batchControls.hasLocalDraftError);
  const toolsDisabled = Boolean(controlsDisabled || isPreviewing || hasGlobalLinkError || hasInPlaceError);
  const activeTierLabel = goldTiers?.activeTierId ? (goldTiers.availableSlots.find((s) => s.tierId === goldTiers.activeTierId)?.label ?? null) : null;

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
            disabled={controlsDisabled || isPreviewing}
            onOpenAltModal={() => setAltModalOpen(true)}
            onOpenCandidate={onOpenCandidate}
            onBackToFormal={onBackToFormal}
            onEntityClick={onEntityClick}
          />
          {isImperial && goldTiers && (
            <FormationGoldSlider
              goldTiers={goldTiers}
              disabled={controlsDisabled}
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
          <FormationCostPanel
            evaluation={visibleBundle.batch.evaluation}
            actions={actions}
            totalDraft={isPreviewing ? String(visibleBundle.batch.evaluation.total) : batchControls.totalDraft}
            totalDraftError={isPreviewing ? null : batchControls.totalDraftError}
            minTotalLiftNotice={isPreviewing ? null : batchControls.minTotalLiftNotice}
            disabled={Boolean(projectionPending || isPreviewing || hasGlobalLinkError)}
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
          <FormationDetailsDrawer
            civ={civ}
            view={visibleBundle.view}
            batch={visibleBundle.batch}
            catalog={catalog}
            actions={actions}
            detailsOpen={detailsOpen}
            toolsDisabled={toolsDisabled}
            onDetailsOpenChange={onDetailsOpenChange}
            onOpenProductionModal={() => batchControls.setProductionModalOpen(true)}
            onNavigateTool={onNavigateTool}
            onEntityClick={onEntityClick}
          />
          <FormationLineupModal
            open={altModalOpen && !isPreviewing}
            civZh={civZh}
            age={visibleBundle.view.route.age}
            tierLabel={activeTierLabel}
            options={visibleBundle.batch.lineupOptions}
            catalog={catalog}
            triggerRef={altTriggerRef}
            onClose={() => setAltModalOpen(false)}
            onSelect={(option) => { setAltModalOpen(false); onSelectLineupOption(option); }}
          />
          {bundle && (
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
          <p className="sr-only" role="status" aria-live="polite" data-testid="fm-batch-announcement">{batchControls.batchAnnouncement}</p>
        </div>
      ) : null}
    </div>
  );
}
