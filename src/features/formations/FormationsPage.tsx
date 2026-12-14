import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../domain/formationBatchAlloc';
import type { EnemyIntel } from '../../domain/formationEnemyCatalog';
import { buildFormationsSearch, formationAnchor, type FormationsSearchParams } from '../../domain/formationRoute';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationOriginBar } from './components/FormationOriginBar';
import { FormationRoutePanel } from './components/FormationRoutePanel';
import { FormationRouteTabs } from './components/FormationRouteTabs';
import { FormationsConditionBar } from './components/FormationsConditionBar';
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
} from './components/FormationStateCards';
import { FormationTriAgePath } from './components/FormationTriAgePath';
import { buildFormationShareParams, enemyToSearchParams } from './logic/formationQueryParams';
import { useFormationsBatchControls } from './logic/useFormationsBatchControls';
import { useFormationsEnemyControls } from './logic/useFormationsEnemyControls';
import { useFormationsOrigin, type FormationAge } from './logic/useFormationsOrigin';
import { useFormationsProjection } from './logic/useFormationsProjection';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-enemy.css';
import './formations-path.css';
import './formations-batch.css';

const AGE_SHORT = { 2: '封建', 3: '城堡', 4: '帝王' } as const;
const AGE_FULL = { 2: '封建时代', 3: '城堡时代', 4: '帝王时代' } as const;
const NO_ENEMY: EnemyIntel = { mode: 'none' };

export default function FormationsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const rootRef = useRef<HTMLElement>(null);
  const enemyHeadingRef = useRef<HTMLHeadingElement>(null);
  const enemyTriggerRef = useRef<HTMLButtonElement>(null);
  const adviceHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingFocusRef = useRef<'advice' | 'enemy' | 'trigger' | null>(null);
  const editorSavedScrollYRef = useRef<number | null>(null);

  const proj = useFormationsProjection(location.search);
  const {
    queryState, ageInvalid, queryAge, activeCivEn, activeCiv, needsCanonicalize,
    formationsData, formationsPending, formationsError, catalog, allRoutes,
    explicitRouteId, routeInvalid, effectiveAge, ageRoutes, candidateRoutes,
    activeRoute, candidateOnly, pickInvalid, canonicalPick, enemyQuery, actionQuery,
    actionSelection, batchQuery, queueQuery, enemyKey, activeBundle, displayedBundle,
    projectionPending, projectionError, anyResourcePending, anyResourceError,
    isRetrying, handleRetry, clearRetryingCiv,
  } = proj;

  useEffect(() => {
    if (queryState.kind !== 'civ' || !queryState.needsCanonicalize) return;
    navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
  }, [location.state, navigate, queryState]);

  const [editorState, setEditorState] = useState<{ search: string; open: boolean }>({ search: '', open: false });
  const editorOpen = editorState.search === location.search && editorState.open;
  const setEditorOpen = useCallback((open: boolean) => setEditorState({ search: location.search, open }), [location.search]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pickAnnouncement, setPickAnnouncement] = useState('');
  const [adviceAnnouncement, setAdviceAnnouncement] = useState('');
  const [originAnnouncement, setOriginAnnouncement] = useState('');
  const [switchNotice, setSwitchNotice] = useState<{ search: string; text: string } | null>(null);
  const visibleSwitchNotice = switchNotice && switchNotice.search === location.search ? switchNotice.text : null;

  const baseRouteKey = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|${canonicalPick}` : '';
  const [costNotesState, setCostNotesState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const costNotesOpen = costNotesState.key === baseRouteKey && baseRouteKey ? costNotesState.open : false;
  const setCostNotesOpen = useCallback((open: boolean) => setCostNotesState({ key: baseRouteKey, open }), [baseRouteKey]);

  const [batchCostState, setBatchCostState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const batchCostOpen = batchCostState.key === baseRouteKey && baseRouteKey ? batchCostState.open : false;
  const setBatchCostOpen = useCallback((open: boolean) => setBatchCostState({ key: baseRouteKey, open }), [baseRouteKey]);

  const civAgeKey = activeCivEn ? `${activeCivEn}|${effectiveAge}` : '';
  const [previewAgesState, setPreviewAgesState] = useState<{ key: string; ages: readonly FormationAge[] }>({ key: '', ages: [] });
  const previewAges = previewAgesState.key === civAgeKey && civAgeKey ? previewAgesState.ages : [];
  const setPreviewAges = useCallback((ages: readonly FormationAge[]) => setPreviewAgesState({ key: civAgeKey, ages }), [civAgeKey]);
  const togglePreviewAge = useCallback(
    (age: FormationAge) => {
      setPreviewAgesState((prev) => {
        const list = prev.key === civAgeKey ? prev.ages : [];
        return { key: civAgeKey, ages: list.includes(age) ? list.filter((a) => a !== age) : [...list, age] };
      });
    },
    [civAgeKey],
  );

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    age: effectiveAge,
    explicitRouteId,
    activeRouteId: displayedBundle?.view.route.id ?? null,
    blocked: !displayedBundle,
    costNotesOpen,
    onRestoreCostNotes: setCostNotesOpen,
    batchCostOpen,
    onRestoreBatchCost: setBatchCostOpen,
    previewAges,
    onRestorePreviewAges: setPreviewAges,
  });

  const originState = useFormationsOrigin({
    queryState,
    activeCivEn,
    effectiveAge,
    activeRouteId: activeRoute?.id,
    activeRouteTitle: activeRoute?.title,
    canonicalPick,
    enemyQuery,
    actionQuery,
    batchQuery,
    queueQuery,
    ready: Boolean(queryState.kind === 'empty' || (formationsData && !needsCanonicalize)),
    onRestored: setOriginAnnouncement,
  });

  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;
  const lastScrollTopKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (navigationType !== 'PUSH' || entityReturn.ownsRestore || (typeof stateFocusRouteId === 'string' && stateFocusRouteId)) return;
    if (lastScrollTopKeyRef.current === location.key) return;
    lastScrollTopKeyRef.current = location.key;
    window.scrollTo(0, 0);
  }, [entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  useEffect(() => {
    const targetKind = pendingFocusRef.current;
    if (!targetKind || editorOpen || !activeBundle) return;
    const frame = requestAnimationFrame(() => {
      pendingFocusRef.current = null;
      if (targetKind === 'trigger') {
        if (editorSavedScrollYRef.current !== null) {
          window.scrollTo(0, editorSavedScrollYRef.current);
          editorSavedScrollYRef.current = null;
        }
        enemyTriggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (targetKind === 'advice' && adviceHeadingRef.current) {
        adviceHeadingRef.current.focus({ preventScroll: true });
        return;
      }
      enemyHeadingRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeBundle, editorOpen, location.search]);

  const consumedFocusKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof stateFocusRouteId !== 'string' || !stateFocusRouteId || !displayedBundle || displayedBundle.view.route.id !== stateFocusRouteId) return;
    if (navigationType === 'POP' || entityReturn.ownsRestore || consumedFocusKeyRef.current === location.key) return;
    const frame = requestAnimationFrame(() => {
      consumedFocusKeyRef.current = location.key;
      const heading = document.getElementById(formationAnchor(stateFocusRouteId));
      if (!heading || !rootRef.current?.contains(heading)) return;
      heading.focus({ preventScroll: true });
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const rect = heading.getBoundingClientRect();
      if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
        window.scrollBy(0, rect.top - (topbarBottom + 16));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [displayedBundle, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  const navigateRouteParams = useCallback(
    (params: FormationsSearchParams, replace = true, state: unknown = location.state) => {
      navigate(`/formations${buildFormationsSearch(params)}`, { replace, state });
    },
    [location.state, navigate],
  );

  const currentBaseParams = useCallback((): FormationsSearchParams => {
    if (!activeCivEn || !activeRoute) return {};
    return { civ: activeCivEn, age: activeRoute.age, route: activeRoute.id, ...(canonicalPick ? { pick: canonicalPick } : {}) };
  }, [activeCivEn, activeRoute, canonicalPick]);

  const batchControls = useFormationsBatchControls({
    search: location.search,
    baseRouteKey,
    displayedBundle,
    currentBaseParams,
    navigateRouteParams,
    navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });
  const { clearPreAdoptSnapshot } = batchControls;

  const scopeKey = `${baseRouteKey}|${actionSelection.hold?.join('.') ?? ''}`;
  const noopExpandSetup = useCallback(() => {}, []);
  const enemyControls = useFormationsEnemyControls({
    displayedBundle,
    actionSelection,
    preAdoptSnapshotRef: batchControls.preAdoptSnapshotRef,
    scopeKey,
    currentBaseParams,
    navigateRouteParams,
    pendingFocusRef,
    editorSavedScrollYRef,
    setEditorOpen,
    setSetupExpanded: noopExpandSetup,
    setAdviceAnnouncement,
  });

  const keptTotalParam = useCallback((): Partial<FormationsSearchParams> => {
    const ev = displayedBundle?.batch?.evaluation;
    return !ev || ev.linkError || ev.total === FORMATION_BATCH_DEFAULT_TOTAL ? {} : { n: ev.total };
  }, [displayedBundle]);

  const selectAge = useCallback(
    (nextAge: FormationAge, replace = false) => {
      if (!replace && nextAge === effectiveAge && !ageInvalid && !routeInvalid && !projectionError) return;
      clearPreAdoptSnapshot();
      setEditorOpen(false);
      setPreviewAges([]);
      const nextSearch = buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), age: nextAge });
      if (activeCivEn && !replace) {
        setSwitchNotice({ search: nextSearch, text: `已切换到${AGE_FULL[nextAge]}。切换后将重置路线、对手、调整、研究、人数和生产建筑。` });
      }
      navigate(`/formations${nextSearch}`, { replace, state: location.state });
    },
    [activeCivEn, ageInvalid, clearPreAdoptSnapshot, effectiveAge, location.state, navigate, projectionError, routeInvalid, setEditorOpen, setPreviewAges],
  );

  const handleAgePickerChange = useCallback(
    (value: string) => {
      const nextAge = Number(value);
      if (nextAge === 2 || nextAge === 3 || nextAge === 4) selectAge(nextAge);
    },
    [selectAge],
  );

  const handleInvalidAgeRecovery = useCallback((nextAge: FormationAge) => selectAge(nextAge, true), [selectAge]);

  const handlePickCiv = useCallback(
    (nextEn: string) => {
      if (!nextEn) return;
      if (nextEn === activeCivEn) {
        if (anyResourceError || projectionError) handleRetry();
        return;
      }
      clearPreAdoptSnapshot();
      clearRetryingCiv();
      setEditorOpen(false);
      setPreviewAges([]);
      const nextSearch = buildFormationsSearch({ civ: nextEn, age: effectiveAge });
      if (activeCivEn) {
        setSwitchNotice({ search: nextSearch, text: '已更换我方文明。切换后将重置路线、对手、调整、研究、人数和生产建筑。' });
      }
      navigate(`/formations${nextSearch}`);
    },
    [activeCivEn, anyResourceError, clearPreAdoptSnapshot, clearRetryingCiv, effectiveAge, handleRetry, navigate, projectionError, setEditorOpen, setPreviewAges],
  );

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (!activeCivEn) return;
      clearPreAdoptSnapshot();
      setEditorOpen(false);
      const validEnemy = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
      navigateRouteParams({ civ: activeCivEn, route: nextId, age: effectiveAge, ...validEnemy, ...keptTotalParam() }, true, { formationTabSwitch: true });
    },
    [activeCivEn, clearPreAdoptSnapshot, displayedBundle, effectiveAge, keptTotalParam, navigateRouteParams, setEditorOpen],
  );

  const handleSelectRecoveryRoute = useCallback(
    (chosenId: string) => {
      if (!activeCivEn) return;
      clearPreAdoptSnapshot();
      setEditorOpen(false);
      navigateRouteParams({ civ: activeCivEn, route: chosenId }, true, { focusFormationRoute: chosenId });
    },
    [activeCivEn, clearPreAdoptSnapshot, navigateRouteParams, setEditorOpen],
  );

  const handleSelectGroup = useCallback(
    (groupIndex: number, unitIds: readonly number[], unitNames: string) => {
      if (!activeCivEn || !activeRoute) return;
      clearPreAdoptSnapshot();
      setPickAnnouncement(`已切换为方案 ${groupIndex + 1}：${unitNames}`);
      const validEnemy = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
      navigateRouteParams(
        { civ: activeCivEn, route: activeRoute.id, age: activeRoute.age, ...(groupIndex > 0 ? { pick: unitIds.join('.') } : {}), ...validEnemy, ...keptTotalParam() },
        true,
      );
    },
    [activeCivEn, activeRoute, clearPreAdoptSnapshot, displayedBundle, keptTotalParam, navigateRouteParams],
  );

  const handleResetPick = useCallback(() => {
    if (!activeCivEn || !activeRoute) return;
    navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true);
  }, [activeCivEn, activeRoute, navigateRouteParams]);

  const handleReturnToCurrent = useCallback(() => {
    if (!activeRoute) return;
    const heading = document.getElementById(formationAnchor(activeRoute.id));
    if (!heading) return;
    heading.focus({ preventScroll: true });
    const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
    const rect = heading.getBoundingClientRect();
    if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) window.scrollBy(0, rect.top - (topbarBottom + 16));
  }, [activeRoute]);

  const loadingRouteHint = useMemo(
    () => (explicitRouteId === undefined ? undefined : (allRoutes?.find((r) => r.id === explicitRouteId)?.title ?? explicitRouteId)),
    [explicitRouteId, allRoutes],
  );
  const invalidPickGroupNames = useMemo(
    () => (activeRoute?.units.choices ?? []).map((group) => group.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')),
    [activeRoute, catalog],
  );

  const hasValidEnemy = Boolean(displayedBundle && displayedBundle.directed.enemy.mode !== 'none' && !displayedBundle.directed.enemyError);
  const batchEval = displayedBundle?.batch?.evaluation;
  const batchProd = displayedBundle?.batch?.production;
  const hasConflict = Boolean(
    displayedBundle &&
      (displayedBundle.directed.enemyError || displayedBundle.directed.adjustmentError || batchEval?.linkError || batchEval?.inPlaceError || batchProd?.queueError),
  );

  const shareParams: FormationsSearchParams = useMemo(() => {
    if (!activeCiv || !activeRoute || !displayedBundle) return {};
    const dir = displayedBundle.directed;
    return buildFormationShareParams({
      civEn: activeCiv.en,
      age: activeRoute.age,
      routeId: activeRoute.id,
      canonicalPick,
      enemy: dir.enemy,
      selection: {
        tight: dir.tightActive,
        act: dir.adopted ? dir.match?.proposal?.proposedUnits : undefined,
        field: dir.fieldDropActive,
        hold: dir.holdActive ? actionSelection.hold : undefined,
        tech: dir.activeTechIds.length ? dir.activeTechIds : undefined,
      },
      evaluation: displayedBundle.batch?.evaluation,
      activeQueue: displayedBundle.batch?.production.isCustomQueue ? displayedBundle.batch.production.activeQueue : undefined,
      defaultQueue: displayedBundle.batch?.production.defaultQueue,
      queueInvalid: Boolean(displayedBundle.batch?.production.queueError),
    });
  }, [actionSelection.hold, activeCiv, activeRoute, canonicalPick, displayedBundle]);

  const mergedBatchControls = useMemo(
    () => ({ ...batchControls, batchCostOpen, setBatchCostOpen }),
    [batchControls, batchCostOpen, setBatchCostOpen],
  );

  const renderContent = () => {
    if (queryState.kind === 'empty') return <EmptyFormationState age={queryAge ?? 2} />;
    if (queryState.kind === 'invalid-civ') return <InvalidCivState />;
    if (ageInvalid) return <InvalidAgeState onSelectAge={handleInvalidAgeRecovery} />;
    if (!activeCiv || needsCanonicalize) {
      return activeCiv ? (
        <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={false} />
      ) : (
        <InvalidCivState />
      );
    }
    if (formationsError && !formationsPending) {
      return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} retrying={isRetrying} onRetry={handleRetry} />;
    }
    if (!formationsData) {
      return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }
    if (!allRoutes?.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={handleInvalidAgeRecovery} />;
    if (routeInvalid) return <InvalidRouteState civZh={activeCiv.zh} routes={allRoutes} onSelectRoute={handleSelectRecoveryRoute} onSelectAge={handleInvalidAgeRecovery} />;
    if (!ageRoutes.length) return <NoRoutesState civEn={activeCiv.en} civZh={activeCiv.zh} age={effectiveAge} onSelectAge={handleInvalidAgeRecovery} />;
    if (candidateOnly) {
      return <CandidateOnlyState civZh={activeCiv.zh} age={effectiveAge} candidates={candidateRoutes} onSelectRoute={handleSelectRecoveryRoute} onSelectAge={handleInvalidAgeRecovery} />;
    }
    if (activeRoute && pickInvalid) {
      return (
        <InvalidPickState
          route={activeRoute}
          groupNames={invalidPickGroupNames}
          onResetPick={handleResetPick}
          onSelectGroup={(index) => {
            const group = activeRoute.units.choices?.[index] ?? [];
            handleSelectGroup(index, group, invalidPickGroupNames[index] ?? group.join('＋'));
          }}
        />
      );
    }
    if ((anyResourceError && !anyResourcePending) || projectionError) {
      return <ErrorFormationState civEn={activeCiv.en} civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} retrying={isRetrying} onRetry={handleRetry} />;
    }
    if (!catalog || !activeRoute) {
      return <LoadingFormationState civZh={activeCiv.zh} ageLabel={AGE_FULL[effectiveAge]} routeHint={loadingRouteHint} retrying={isRetrying} />;
    }

    const ageMismatch = queryState.kind === 'civ' && queryState.age.kind === 'explicit' && queryState.age.age !== activeRoute.age;
    return (
      <>
        <section className="formations-result-card ds-panel" data-testid="formations-result">
          <div className="formations-result-head">
            <div className="formations-result-title-group">
              <h2>{activeCiv.zh}配兵建议</h2>
              <span className="formations-route-count num nw">{ageRoutes.length} 条路线</span>
            </div>
            {!editorOpen && (
              <FormationCopyLink
                key={location.search}
                shareParams={shareParams}
                disabled={hasConflict || batchControls.hasLocalDraftError || projectionPending}
                disabledHint={projectionPending ? '正在核对兵种和训练费，完成后再复制链接' : '当前存在冲突或越界参数，请先更正后再复制链接'}
              />
            )}
          </div>
          {ageMismatch && (
            <p className="formation-age-restore-note" role="status" data-testid="formation-age-restore-note">
              已按这条路线恢复到{AGE_SHORT[activeRoute.age]}时代。复制链接会保留这个时代。
            </p>
          )}
          <FormationRouteTabs
            routes={ageRoutes.map((route) => ({ id: route.id, title: route.title, ageLabel: AGE_FULL[route.age], candidate: route.candidate === true }))}
            activeId={activeRoute.id}
            onSelect={handleSelectTab}
          />
          {displayedBundle ? (
            <FormationRoutePanel
              key={`${activeCiv.en}:${activeRoute.id}`}
              view={displayedBundle.view}
              directed={displayedBundle.directed}
              batch={displayedBundle.batch}
              civ={activeCiv.en}
              catalog={catalog}
              multiRoute={ageRoutes.length > 1}
              editorOpen={editorOpen}
              projectionPending={projectionPending}
              enemyHeadingRef={enemyHeadingRef}
              enemyTriggerRef={enemyTriggerRef}
              adviceHeadingRef={adviceHeadingRef}
              pickAnnouncement={pickAnnouncement}
              adviceAnnouncement={adviceAnnouncement}
              costNotesOpen={costNotesOpen}
              onCostNotesOpenChange={setCostNotesOpen}
              onEntityClick={entityReturn.rememberEntityClick}
              onSelectGroup={handleSelectGroup}
              enemyControls={enemyControls}
              batchControls={mergedBatchControls}
            />
          ) : (
            <div className="formation-card formation-panel-loading" role="status">
              正在加载当前路线…
            </div>
          )}
        </section>

        {!editorOpen && displayedBundle && (
          <FormationTriAgePath
            civEn={activeCiv.en}
            civZh={activeCiv.zh}
            effectiveAge={effectiveAge}
            allRoutes={allRoutes}
            currentBundle={displayedBundle}
            catalog={catalog}
            formationsData={formationsData}
            enemy={displayedBundle.directed.enemy}
            enemyKey={enemyKey}
            tightActive={displayedBundle.directed.tightActive}
            expandedAges={previewAges}
            onTogglePreviewAge={togglePreviewAge}
            onReturnToCurrent={handleReturnToCurrent}
            onSwitchAge={(nextAge) => selectAge(nextAge)}
            onEntityClick={entityReturn.rememberEntityClick}
          />
        )}
      </>
    );
  };

  const agePickerValue = ageInvalid ? '' : String(effectiveAge);
  const canEditEnemy = Boolean(activeCiv && displayedBundle && !routeInvalid && !pickInvalid);

  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader
        flush
        kicker="策略参考"
        title="阵容推荐"
        description="先看我方能出什么，再根据侦察决定是否换兵。"
        dock={
          <button
            type="button"
            className="fm-help-toggle"
            data-testid="fm-help-toggle"
            aria-expanded={helpOpen}
            aria-controls="fm-help-panel"
            onClick={() => setHelpOpen((open) => !open)}
          >
            <Icon name="circle-help" />
            <span>怎么用</span>
          </button>
        }
      />

      {helpOpen && (
        <section id="fm-help-panel" className="fm-help-panel ds-panel" data-testid="fm-help-panel" aria-label="使用说明">
          <p>适用于一对一常规陆战。先选择文明和时代，查看当前路线。只报看到的敌情，读完换兵条件再点「选用调整」。预览其他时代不会改动本次测算。</p>
          <button type="button" className="fm-btn fm-btn-sm" onClick={() => setHelpOpen(false)}>
            收起说明
          </button>
        </section>
      )}

      <FormationOriginBar
        origin={originState.origin}
        activeCivEn={activeCivEn}
        activeCivZh={activeCiv?.zh}
        changedLabels={originState.changedLabels}
        restoreAnnouncement={originAnnouncement}
        onBackToCivDetail={originState.handleBackToCivDetail}
        onRestoreOrigin={originState.handleRestoreOrigin}
      />

      {visibleSwitchNotice && (
        <div className="fm-switch-notice" role="status" data-testid="fm-switch-notice">
          <span>{visibleSwitchNotice}</span>
          <button type="button" className="fm-btn fm-btn-sm" onClick={() => setSwitchNotice(null)}>
            知道了
          </button>
        </div>
      )}

      <FormationsConditionBar
        activeCivEn={activeCivEn}
        activeCivZh={activeCiv?.zh}
        effectiveAge={effectiveAge}
        agePickerValue={agePickerValue}
        civInvalid={queryState.kind === 'invalid-civ'}
        ageInvalid={ageInvalid}
        enemy={displayedBundle?.directed.enemy ?? NO_ENEMY}
        hasValidEnemy={hasValidEnemy}
        canEditEnemy={canEditEnemy}
        editorOpen={editorOpen}
        onPickCiv={handlePickCiv}
        onAgeChange={handleAgePickerChange}
        onOpenEnemyEditor={enemyControls.handleOpenEnemyEditor}
      />

      {renderContent()}
    </section>
  );
}
