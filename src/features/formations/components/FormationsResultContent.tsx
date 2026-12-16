import type { ReactNode, RefObject } from 'react';
import type { useFormationsBatchControls } from '../logic/useFormationsBatchControls';
import type { useFormationsEnemyControls } from '../logic/useFormationsEnemyControls';
import type { useFormationGoldTierSwitch } from '../logic/useFormationGoldTierSwitch';
import type { FormationAge } from '../logic/useFormationsOrigin';
import type { useFormationsProjection } from '../logic/useFormationsProjection';
import { FormationAgeNotice } from './FormationAgeNotice';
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
type GoldTierControls = ReturnType<typeof useFormationGoldTierSwitch>;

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
  readonly ageNotice: string | null;
  readonly ageTransitionActive: boolean;
  readonly agePanelMinHeight?: number;
  readonly onDismissAgeNotice: () => void;
  readonly onAgeRetry: () => void;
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
  readonly goldTierControls: GoldTierControls;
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
  ageNotice,
  ageTransitionActive,
  agePanelMinHeight,
  onDismissAgeNotice,
  onAgeRetry,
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
  goldTierControls,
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

  const withFallbackNotice = (content: ReactNode) =>
    ageNotice ? (
      <>
        <FormationAgeNotice text={ageNotice} onDismiss={onDismissAgeNotice} />
        {content}
      </>
    ) : (
      content
    );

  if (queryState.kind === 'empty') return withFallbackNotice(<EmptyFormationState age={effectiveAge} />);
  if (queryState.kind === 'invalid-civ') return withFallbackNotice(<InvalidCivState />);
  if (ageInvalid) return withFallbackNotice(<InvalidAgeState onSelectAge={onRecoverAge} />);
  if (!activeCiv || needsCanonicalize) {
    return withFallbackNotice(
      activeCiv ? (
        <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={false} />
      ) : (
        <InvalidCivState />
      ),
    );
  }
  if (formationsError && !formationsPending) {
    return withFallbackNotice(
      <ErrorFormationState
        civEn={activeCiv.en}
        civZh={activeCiv.zh}
        ageLabel={AGE_FULL[effectiveAge]}
        routeHint={loadingRouteHint ?? activeRoute?.title}
        retrying={isRetrying}
        onRetry={handleRetry}
      />,
    );
  }
  if (!formationsData) {
    return withFallbackNotice(
      <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />,
    );
  }
  if (!allRoutes?.length) return withFallbackNotice(<NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />);
  if (routeInvalid) {
    return withFallbackNotice(<InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={onSelectRecoveryRoute} onSelectAge={onRecoverAge} />);
  }
  if (!ageRoutes.length) return withFallbackNotice(<NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={onRecoverAge} />);
  if (candidateOnly) {
    return withFallbackNotice(
      <CandidateOnlyState
        civZh={activeCiv.zh}
        age={effectiveAge}
        candidates={candidateRoutes}
        onSelectRoute={onSelectRecoveryRoute}
        onSelectAge={onRecoverAge}
      />,
    );
  }
  if (activeRoute && pickInvalid) {
    return withFallbackNotice(
      <InvalidPickState
        route={activeRoute}
        groupNames={invalidPickGroupNames}
        onResetPick={onResetPick}
        onSelectGroup={(index) => {
          const group = activeRoute.units.choices?.[index] ?? [];
          onSelectGroup(index, group, invalidPickGroupNames[index] ?? group.join('＋'));
        }}
      />,
    );
  }

  const loadOrError = Boolean((anyResourceError && !anyResourcePending) || projectionError);
  const canUseAgeShell = Boolean(ageTransitionActive && catalog && activeRoute);
  if (loadOrError && !canUseAgeShell) {
    return withFallbackNotice(
      <ErrorFormationState
        civEn={activeCiv.en}
        civZh={activeCiv.zh}
        ageLabel={AGE_FULL[effectiveAge]}
        routeHint={loadingRouteHint ?? activeRoute?.title}
        retrying={isRetrying}
        onRetry={handleRetry}
      />,
    );
  }
  if (!catalog || !activeRoute) {
    return withFallbackNotice(
      <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />,
    );
  }

  const ageMismatch = queryState.kind === 'civ' && queryState.age.kind === 'explicit' && queryState.age.age !== activeRoute.age;
  const formalAgeRoutes = ageRoutes.filter((route) => route.candidate !== true);
  const candidateActive = activeRoute.candidate === true;
  const multiFormalRoute = !candidateActive && formalAgeRoutes.length > 1;
  const formalTabs = formalAgeRoutes.map((route) => ({ id: route.id, title: route.title }));
  const candidateTabs = candidateRoutes.map((route) => ({ id: route.id, title: route.title }));

  if (!displayedBundle && !canUseAgeShell) {
    return (
      <section className="formations-result-card ds-panel" data-testid="formations-result">
        {ageMismatch && (
          <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
            已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
          </p>
        )}
        <div className="formation-card formation-panel-loading" role="status">
          正在加载当前路线…
        </div>
      </section>
    );
  }

  const stateContent = loadOrError ? (
    <ErrorFormationState
      civEn={activeCiv.en}
      civZh={activeCiv.zh}
      ageLabel={AGE_FULL[effectiveAge]}
      routeHint={loadingRouteHint ?? activeRoute.title}
      retrying={isRetrying}
      onRetry={onAgeRetry}
    />
  ) : !displayedBundle ? (
    <div className="formation-card formation-panel-loading fm-age-transition-loading" role="status">
      正在加载当前路线…
    </div>
  ) : null;

  return (
    <section className="formations-result-card ds-panel" data-testid="formations-result">
      {ageMismatch && (
        <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
          已按这条路线恢复到{AGE_FULL[activeRoute.age]}。复制链接会保留这个时代。
        </p>
      )}

      <FormationRoutePanel
        route={activeRoute}
        view={displayedBundle?.view}
        directed={displayedBundle?.directed}
        batch={displayedBundle?.batch}
        stateContent={stateContent}
        preserveMinHeight={agePanelMinHeight}
        civ={activeCiv.en}
        catalog={catalog}
        multiRoute={multiFormalRoute}
        showRouteTitle={formalAgeRoutes.length === 1 || candidateActive}
        headerControls={
          <>
            <FormationAgeStepper key={activeCiv.en} allRoutes={allRoutes} effectiveAge={effectiveAge} catalog={catalog} onSelectAge={onSelectAge} />
            {ageNotice && <FormationAgeNotice text={ageNotice} onDismiss={onDismissAgeNotice} />}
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
        goldTierControls={goldTierControls}
      />
    </section>
  );
}
