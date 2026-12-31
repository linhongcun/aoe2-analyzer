import type { FormalLineupOption } from '../../../domain/civFormations';
import type { FormationBackfillReceipt } from '../../../domain/formationProductionOrigin';
import type { SameCivSteadyAlternative } from '../../../domain/formationSteadyAnalysis';
import type { FormationSteadyQuery } from '../../../domain/formationSteadyRoute';
import type { useFormationGoldSlider } from '../logic/useFormationGoldSlider';
import type { useFormationImperialTrial } from '../logic/useFormationImperialTrial';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { FormationAge } from '../logic/useFormationsOrigin';
import type { useFormationsProjection } from '../logic/useFormationsProjection';
import type { RememberEntityFn } from './FormationLineupCard';
import { FormationRoutePanel } from './FormationRoutePanel';
import {
  CandidateOnlyState,
  ErrorFormationState,
  InvalidAgeState,
  InvalidCivState,
  InvalidPickState,
  InvalidRouteState,
  LoadingFormationState,
  NoRoutesState,
} from './FormationStateCards';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

interface FormationsResultContentProps {
  readonly proj: ReturnType<typeof useFormationsProjection>;
  readonly detailsOpen: boolean;
  readonly invalidPickGroupNames: readonly string[];
  readonly loadingRouteHint?: string;
  readonly ageTransitionActive: boolean;
  readonly agePanelMinHeight?: number;
  readonly batchControls: ReturnType<typeof useFormationsBatchControls>;
  readonly imperialTrial: ReturnType<typeof useFormationImperialTrial>;
  readonly steadyQuery: FormationSteadyQuery;
  readonly backfillReceipt?: FormationBackfillReceipt | null;
  readonly onResetDefaultImperial: () => void;
  readonly onDismissBackfillReceipt: () => void;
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
  readonly onPickCiv: (civEn: string) => void;
  readonly onAgeRetry: () => void;
  readonly onDetailsOpenChange: (open: boolean) => void;
  readonly onEntityClick: RememberEntityFn;
  readonly onRecoverAge: (age: FormationAge) => void;
  readonly onSelectRecoveryRoute: (routeId: string) => void;
  readonly onResetPick: () => void;
  readonly onSelectGroup: (groupIndex: number, unitIds: readonly number[]) => void;
  readonly onSelectLineupOption: (option: FormalLineupOption) => void;
  readonly onOpenCandidate: (routeId: string) => void;
  readonly onBackToFormal: () => void;
  readonly onNavigateTool: (href: string, domId: string) => void;
}

export function FormationsResultContent(props: FormationsResultContentProps) {
  const { proj, loadingRouteHint, ageTransitionActive, onPickCiv, onRecoverAge, onSelectRecoveryRoute, onResetPick, onSelectGroup } = props;
  const {
    queryState, ageInvalid, activeCiv, needsCanonicalize, formationsData, formationsPending, formationsError,
    catalog, allRoutes, routeInvalid, effectiveAge, ageRoutes, candidateRoutes, activeRoute,
    candidateOnly, pickInvalid, projectionPending, projectionError, anyResourcePending, anyResourceError,
    isRetrying, handleRetry, displayedBundle,
  } = proj;

  if (queryState.kind === 'invalid-civ') return <InvalidCivState onPickCiv={onPickCiv} />;
  if (ageInvalid) return <InvalidAgeState onSelectAge={onRecoverAge} />;
  if (!activeCiv) return <InvalidCivState onPickCiv={onPickCiv} />;

  const ageLabel = AGE_FULL[effectiveAge];
  if (needsCanonicalize) return <LoadingFormationState civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint} retrying={false} />;
  if (formationsError && !formationsPending) {
    return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint ?? activeRoute?.title} retrying={isRetrying} onRetry={handleRetry} />;
  }
  if (!formationsData) return <LoadingFormationState civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint} retrying={isRetrying} />;
  if (!allRoutes?.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />;
  if (routeInvalid) return <InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />;
  if (!ageRoutes.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />;
  if (candidateOnly) return <CandidateOnlyState civZh={activeCiv.zh} age={effectiveAge} candidates={candidateRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />;
  if (activeRoute && pickInvalid) {
    return <InvalidPickState route={activeRoute} groupNames={props.invalidPickGroupNames} onResetPick={onResetPick} onSelectGroup={(i) => onSelectGroup(i, activeRoute.units.choices?.[i] ?? [])} />;
  }

  const loadOrError = Boolean((anyResourceError && !anyResourcePending) || projectionError);
  const canUseAgeShell = Boolean(ageTransitionActive && catalog && activeRoute);
  if (loadOrError && !canUseAgeShell) {
    return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint ?? activeRoute?.title} retrying={isRetrying} onRetry={handleRetry} />;
  }
  if (!catalog || !activeRoute) return <LoadingFormationState civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint} retrying={isRetrying} />;

  const ageMismatch = queryState.kind === 'civ' && queryState.age.kind === 'explicit' && queryState.age.age !== activeRoute.age;
  const mismatchBanner = ageMismatch ? (
    <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
      已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
    </p>
  ) : null;

  if (!displayedBundle && !canUseAgeShell && !proj.relicBlocked) {
    return (
      <section className="formations-result-card ds-stack-md" data-testid="formations-result">
        {mismatchBanner}
        <div className="formation-state-card formation-loading-card ds-panel" role="status" data-testid="formations-loading">
          <p className="formation-state-lead">正在加载阵容…</p>
        </div>
      </section>
    );
  }

  const stateContent = loadOrError ? (
    <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={ageLabel} routeHint={loadingRouteHint ?? activeRoute?.title} retrying={isRetrying} onRetry={props.onAgeRetry} />
  ) : !displayedBundle ? (
    <div className="formation-state-card formation-loading-card fm-age-transition-loading ds-panel" role="status">
      <p className="formation-state-lead">正在加载阵容…</p>
    </div>
  ) : null;

  return (
    <section className="formations-result-card ds-stack-md" data-testid="formations-result">
      {mismatchBanner}
      <FormationRoutePanel
        civ={activeCiv.en}
        civZh={activeCiv.zh}
        route={activeRoute}
        bundle={displayedBundle}
        candidateRoutes={candidateRoutes}
        funTopicRoute={proj.funTopicRoute}
        catalog={catalog}
        stateContent={stateContent}
        preserveMinHeight={props.agePanelMinHeight}
        projectionPending={projectionPending}
        detailsOpen={props.detailsOpen}
        batchControls={props.batchControls}
        imperialTrial={props.imperialTrial}
        steadyQuery={props.steadyQuery}
        backfillReceipt={props.backfillReceipt}
        onResetDefaultImperial={props.onResetDefaultImperial}
        onDismissBackfillReceipt={props.onDismissBackfillReceipt}
        relic={proj.relic}
        relicBlocked={proj.relicBlocked}
        supplyPanelOpen={props.supplyPanelOpen}
        hasSupplyDraftError={props.hasSupplyDraftError}
        hasFrontlineError={props.hasFrontlineError}
        hasBackfillRelicSource={props.hasBackfillRelicSource}
        onToggleSupplyPanel={props.onToggleSupplyPanel}
        onOpenSupplyPanel={props.onOpenSupplyPanel}
        onSupplyDraftErrorChange={props.onSupplyDraftErrorChange}
        onFrontlineErrorChange={props.onFrontlineErrorChange}
        onSwitchAlternative={props.onSwitchAlternative}
        onOpenSteadyDetails={props.onOpenSteadyDetails}
        goldSlider={props.goldSlider}
        onDetailsOpenChange={props.onDetailsOpenChange}
        onSelectLineupOption={props.onSelectLineupOption}
        onOpenCandidate={props.onOpenCandidate}
        onBackToFormal={props.onBackToFormal}
        onNavigateTool={props.onNavigateTool}
        onEntityClick={props.onEntityClick}
      />
    </section>
  );
}
