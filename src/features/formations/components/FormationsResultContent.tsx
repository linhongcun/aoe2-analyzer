import type { FormalLineupOption } from '../../../domain/civFormations';
import type { useFormationGoldSlider } from '../logic/useFormationGoldSlider';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { FormationAge } from '../logic/useFormationsOrigin';
import type { useFormationsProjection } from '../logic/useFormationsProjection';
import type { RememberEntityFn } from './FormationLineupCard';
import { FormationRoutePanel } from './FormationRoutePanel';
import {
  CandidateOnlyState,
  EmptyFormationState,
  ErrorFormationState,
  InvalidAgeState,
  InvalidCivState,
  InvalidPickState,
  InvalidRouteState,
  LoadingFormationState,
  NoRoutesState,
} from './FormationStateCards';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

type Projection = ReturnType<typeof useFormationsProjection>;
type BatchControls = ReturnType<typeof useFormationsBatchControls>;
type GoldSliderControls = ReturnType<typeof useFormationGoldSlider>;

interface FormationsResultContentProps {
  readonly proj: Projection;
  readonly detailsOpen: boolean;
  readonly invalidPickGroupNames: readonly string[];
  readonly loadingRouteHint?: string;
  readonly ageTransitionActive: boolean;
  readonly agePanelMinHeight?: number;
  readonly batchControls: BatchControls;
  readonly goldSlider: GoldSliderControls;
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

export function FormationsResultContent({
  proj,
  detailsOpen,
  invalidPickGroupNames,
  loadingRouteHint,
  ageTransitionActive,
  agePanelMinHeight,
  batchControls,
  goldSlider,
  onPickCiv,
  onAgeRetry,
  onDetailsOpenChange,
  onEntityClick,
  onRecoverAge,
  onSelectRecoveryRoute,
  onResetPick,
  onSelectGroup,
  onSelectLineupOption,
  onOpenCandidate,
  onBackToFormal,
  onNavigateTool,
}: FormationsResultContentProps) {
  const {
    queryState,
    ageInvalid,
    activeCiv,
    needsCanonicalize,
    formationsData,
    formationsPending,
    formationsError,
    catalog,
    allRoutes,
    routeInvalid,
    effectiveAge,
    ageRoutes,
    candidateRoutes,
    activeRoute,
    candidateOnly,
    pickInvalid,
    projectionPending,
    projectionError,
    anyResourcePending,
    anyResourceError,
    isRetrying,
    handleRetry,
    displayedBundle,
  } = proj;

  if (queryState.kind === 'empty') return <EmptyFormationState onPickCiv={onPickCiv} />;
  if (queryState.kind === 'invalid-civ') return <InvalidCivState onPickCiv={onPickCiv} />;
  if (ageInvalid) return <InvalidAgeState onSelectAge={onRecoverAge} />;
  if (!activeCiv || needsCanonicalize) {
    return activeCiv ? (
      <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={false} />
    ) : (
      <InvalidCivState onPickCiv={onPickCiv} />
    );
  }
  if (formationsError && !formationsPending) {
    return (
      <ErrorFormationState
        civEn={activeCiv.en}
        civZh={activeCiv.zh}
        ageLabel={AGE_FULL[effectiveAge]}
        routeHint={loadingRouteHint ?? activeRoute?.title}
        retrying={isRetrying}
        onRetry={handleRetry}
      />
    );
  }
  if (!formationsData) {
    return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
  }
  if (!allRoutes?.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />;
  if (routeInvalid) {
    return <InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />;
  }
  if (!ageRoutes.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />;
  if (candidateOnly) {
    return (
      <CandidateOnlyState
        civZh={activeCiv.zh}
        age={effectiveAge}
        candidates={candidateRoutes}
        onSelectRoute={onSelectRecoveryRoute}
        onSelectAge={onRecoverAge}
      />
    );
  }
  if (activeRoute && pickInvalid) {
    return (
      <InvalidPickState
        route={activeRoute}
        groupNames={invalidPickGroupNames}
        onResetPick={onResetPick}
        onSelectGroup={(index) => {
          const group = activeRoute.units.choices?.[index] ?? [];
          onSelectGroup(index, group);
        }}
      />
    );
  }

  const loadOrError = Boolean((anyResourceError && !anyResourcePending) || projectionError);
  const canUseAgeShell = Boolean(ageTransitionActive && catalog && activeRoute);
  if (loadOrError && !canUseAgeShell) {
    return (
      <ErrorFormationState
        civEn={activeCiv.en}
        civZh={activeCiv.zh}
        ageLabel={AGE_FULL[effectiveAge]}
        routeHint={loadingRouteHint ?? activeRoute?.title}
        retrying={isRetrying}
        onRetry={handleRetry}
      />
    );
  }
  if (!catalog || !activeRoute) {
    return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
  }

  const ageMismatch = queryState.kind === 'civ' && queryState.age.kind === 'explicit' && queryState.age.age !== activeRoute.age;

  if (!displayedBundle && !canUseAgeShell) {
    return (
      <section className="formations-result-card" data-testid="formations-result">
        {ageMismatch && (
          <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
            已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
          </p>
        )}
        <div className="formation-state-card formation-loading-card ds-panel" role="status" data-testid="formations-loading">
          <p className="formation-state-lead">正在加载阵容…</p>
        </div>
      </section>
    );
  }

  const stateContent = loadOrError ? (
    <ErrorFormationState
      civEn={activeCiv.en}
      civZh={activeCiv.zh}
      ageLabel={AGE_FULL[effectiveAge]}
      routeHint={loadingRouteHint ?? activeRoute?.title}
      retrying={isRetrying}
      onRetry={onAgeRetry}
    />
  ) : !displayedBundle ? (
    <div className="formation-state-card formation-loading-card fm-age-transition-loading ds-panel" role="status">
      <p className="formation-state-lead">正在加载阵容…</p>
    </div>
  ) : null;

  return (
    <section className="formations-result-card" data-testid="formations-result">
      {ageMismatch && (
        <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
          已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
        </p>
      )}

      <FormationRoutePanel
        civ={activeCiv.en}
        civZh={activeCiv.zh}
        route={activeRoute}
        bundle={displayedBundle}
        candidateRoutes={candidateRoutes}
        catalog={catalog}
        stateContent={stateContent}
        preserveMinHeight={agePanelMinHeight}
        projectionPending={projectionPending}
        detailsOpen={detailsOpen}
        batchControls={batchControls}
        goldSlider={goldSlider}
        onDetailsOpenChange={onDetailsOpenChange}
        onSelectLineupOption={onSelectLineupOption}
        onOpenCandidate={onOpenCandidate}
        onBackToFormal={onBackToFormal}
        onNavigateTool={onNavigateTool}
        onEntityClick={onEntityClick}
      />
    </section>
  );
}
