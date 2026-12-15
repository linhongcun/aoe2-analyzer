import type { RefObject } from 'react';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { useFormationsEnemyControls } from '../logic/useFormationsEnemyControls';
import type { FormationAge } from '../logic/useFormationsOrigin';
import type { useFormationsProjection } from '../logic/useFormationsProjection';
import { FormationAgeStepper } from './FormationAgeStepper';
import { FormationRoutePanel } from './FormationRoutePanel';
import { FormationCandidateSwitch, FormationRouteTabs } from './FormationRouteTabs';
import {
  CandidateOnlyState,
  EmptyFormationState,
  ErrorFormationState,
  InvalidPickState,
  InvalidAgeState,
  InvalidRouteState,
  LoadingFormationState,
  NoRoutesState,
  InvalidCivState,
} from './FormationStateCards';
import type { RememberEntityFn } from './FormationTakeawayCard';

const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;

type Projection = ReturnType<typeof useFormationsProjection>;
type EnemyControls = ReturnType<typeof useFormationsEnemyControls>;
type BatchControls = ReturnType<typeof useFormationsBatchControls>;

interface FormationsResultContentProps {
  readonly proj: Projection;
  readonly editorOpen: boolean;
  readonly adviceHeadingRef: RefObject<HTMLHeadingElement>;
  readonly pickAnnouncement: string;
  readonly adviceAnnouncement: string;
  readonly batchCostOpen: boolean;
  readonly costNotesOpen: boolean;
  readonly invalidPickGroupNames: readonly string[];
  readonly loadingRouteHint?: string;
  readonly onBatchCostOpenChange: (open: boolean) => void;
  readonly onCostNotesOpenChange: (open: boolean) => void;
  readonly onEntityClick: RememberEntityFn;
  readonly onSelectAge: (age: FormationAge) => void;
  readonly onRecoverAge: (age: FormationAge) => void;
  readonly onSelectTab: (routeId: string) => void;
  readonly onSelectRecoveryRoute: (routeId: string) => void;
  readonly onResetPick: () => void;
  readonly onSelectGroup: (groupIndex: number, unitIds: readonly number[], unitNames: string) => void;
  readonly enemyControls: EnemyControls;
  readonly batchControls: BatchControls;
}

export function FormationsResultContent({
  proj,
  editorOpen,
  adviceHeadingRef,
  pickAnnouncement,
  adviceAnnouncement,
  batchCostOpen,
  costNotesOpen,
  invalidPickGroupNames,
  loadingRouteHint,
  onBatchCostOpenChange,
  onCostNotesOpenChange,
  onEntityClick,
  onSelectAge,
  onRecoverAge,
  onSelectTab,
  onSelectRecoveryRoute,
  onResetPick,
  onSelectGroup,
  enemyControls,
  batchControls,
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

  if (queryState.kind === 'empty') return <EmptyFormationState age={effectiveAge} />;
  if (queryState.kind === 'invalid-civ') return <InvalidCivState />;
  if (ageInvalid) return <InvalidAgeState onSelectAge={onRecoverAge} />;
  if (!activeCiv || needsCanonicalize) {
    return activeCiv ? (
      <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={false} />
    ) : (
      <InvalidCivState />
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
  if (routeInvalid) return <InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />;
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
          onSelectGroup(index, group, invalidPickGroupNames[index] ?? group.join('＋'));
        }}
      />
    );
  }
  if ((anyResourceError && !anyResourcePending) || projectionError) {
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
  const formalAgeRoutes = ageRoutes.filter((route) => route.candidate !== true);
  const candidateActive = activeRoute.candidate === true;
  const multiFormalRoute = !candidateActive && formalAgeRoutes.length > 1;
  const formalTabs = formalAgeRoutes.map((route) => ({ id: route.id, title: route.title }));
  const candidateTabs = candidateRoutes.map((route) => ({ id: route.id, title: route.title }));

  return (
    <section className="formations-result-card ds-panel" data-testid="formations-result">
      {ageMismatch && (
        <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
          已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
        </p>
      )}

      {displayedBundle ? (
        <FormationRoutePanel
          key={`${activeCiv.en}:${activeRoute.id}`}
          view={displayedBundle.view}
          directed={displayedBundle.directed}
          batch={displayedBundle.batch}
          civ={activeCiv.en}
          catalog={catalog}
          multiRoute={multiFormalRoute}
          showRouteTitle={formalAgeRoutes.length === 1 || candidateActive}
          headerControls={
            <>
              <FormationAgeStepper allRoutes={allRoutes} effectiveAge={effectiveAge} catalog={catalog} onSelectAge={onSelectAge} />
              <FormationRouteTabs routes={formalTabs} activeId={activeRoute.id} onSelect={onSelectTab} />
              <FormationCandidateSwitch
                activeRouteId={activeRoute.id}
                formalRoutes={formalTabs}
                candidateRoutes={candidateTabs}
                singleFormal={formalTabs.length === 1}
                onSelect={onSelectTab}
              />
            </>
          }
          editorOpen={editorOpen}
          projectionPending={projectionPending}
          adviceHeadingRef={adviceHeadingRef}
          pickAnnouncement={pickAnnouncement}
          adviceAnnouncement={adviceAnnouncement}
          batchCostOpen={batchCostOpen}
          costNotesOpen={costNotesOpen}
          onBatchCostOpenChange={onBatchCostOpenChange}
          onCostNotesOpenChange={onCostNotesOpenChange}
          onEntityClick={onEntityClick}
          onSelectGroup={onSelectGroup}
          enemyControls={enemyControls}
          batchControls={batchControls}
        />
      ) : (
        <div className="formation-card formation-panel-loading" role="status">
          正在加载当前路线…
        </div>
      )}
    </section>
  );
}
