import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../domain/formationBatchAlloc';
import type { EnemyIntel } from '../../domain/formationEnemyCatalog';
import { buildFormationsSearch, formationAnchor, type FormationsSearchParams } from '../../domain/formationRoute';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCivNotice } from './components/FormationCivNotice';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationEnemyBar } from './components/FormationEnemyBar';
import { FormationEnemyEditor } from './components/FormationEnemyEditor';
import { FormationOriginBar } from './components/FormationOriginBar';
import { FormationsConditionBar } from './components/FormationsConditionBar';
import { FormationsResultContent } from './components/FormationsResultContent';
import { InvalidAdjustmentBanner, InvalidBatchLinkBanner, InvalidEnemyBanner } from './components/FormationStateCards';
import { buildDisplayedFormationShareParams, enemyToSearchParams } from './logic/formationQueryParams';
import { useFormationsBatchControls } from './logic/useFormationsBatchControls';
import { useFormationsEnemyControls, type PendingFormationFocusRequest } from './logic/useFormationsEnemyControls';
import { useFormationGoldTierSwitch } from './logic/useFormationGoldTierSwitch';
import { useFormationsOrigin, type FormationAge } from './logic/useFormationsOrigin';
import { useFormationsProjection } from './logic/useFormationsProjection';
import { useFormationAgeViewport } from './logic/useFormationAgeViewport';
import { useFormationEnemyCivDraft } from './logic/useFormationEnemyCivDraft';
import { useFormationPendingFocus } from './logic/useFormationPendingFocus';
import { useFormationReplaceAnchor } from './logic/useFormationReplaceAnchor';
import { useFormationsReturn } from './logic/useFormationsReturn';
import './formations.css';
import './formations-enemy.css';
import './formations-path.css';
import './formations-batch.css';
import './formations-focus.css';
import './formations-gold-tiers.css';
import './formations-age.css';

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
  const pendingFocusRef = useRef<PendingFormationFocusRequest | null>(null);
  const editorSavedScrollYRef = useRef<number | null>(null);
  const pendingTabRestoreRef = useRef<{ id: string; scrollLeft: number } | null>(null);

  const proj = useFormationsProjection(location.search);
  const {
    queryState,
    ageInvalid,
    activeCivEn,
    activeCiv,
    needsCanonicalize,
    formationsData,
    catalog,
    allRoutes,
    explicitRouteId,
    routeInvalid,
    effectiveAge,
    activeRoute,
    pickInvalid,
    canonicalPick,
    enemyQuery,
    actionQuery,
    actionSelection,
    batchQuery,
    queueQuery,
    activeBundle,
    displayedBundle,
    projectionPending,
    projectionError,
    anyResourceError,
    handleRetry,
    clearRetryingCiv,
  } = proj;

  useEffect(() => {
    if (!queryState.needsCanonicalize || queryState.canonicalSearch === undefined) return;
    navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
  }, [location.state, navigate, queryState]);

  const [editorState, setEditorState] = useState<{ search: string; open: boolean }>({ search: '', open: false });
  const editorOpen = editorState.search === location.search && editorState.open;
  const setEditorOpen = useCallback((open: boolean) => setEditorState({ search: location.search, open }), [location.search]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [pickAnnouncement, setPickAnnouncement] = useState('');
  const [adviceAnnouncement, setAdviceAnnouncement] = useState('');
  const [originAnnouncement, setOriginAnnouncement] = useState('');
  const [switchNotice, setSwitchNotice] = useState<{ search: string; text: string; kind: 'age' | 'civ' } | null>(null);
  const visibleAgeSwitchNotice = switchNotice?.kind === 'age' && switchNotice.search === location.search ? switchNotice.text : null;
  const visibleCivSwitchNotice = switchNotice?.kind === 'civ' && switchNotice.search === location.search ? switchNotice.text : null;

  const baseRouteKey = activeCivEn && activeRoute ? `${activeCivEn}|${activeRoute.age}|${activeRoute.id}|${canonicalPick}` : '';
  const [costNotesState, setCostNotesState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const costNotesOpen = costNotesState.key === baseRouteKey && baseRouteKey ? costNotesState.open : false;
  const setCostNotesOpen = useCallback((open: boolean) => setCostNotesState({ key: baseRouteKey, open }), [baseRouteKey]);

  const [batchCostState, setBatchCostState] = useState<{ key: string; open: boolean }>({ key: '', open: false });
  const batchCostOpen = batchCostState.key === baseRouteKey && baseRouteKey ? batchCostState.open : false;
  const setBatchCostOpen = useCallback((open: boolean) => setBatchCostState({ key: baseRouteKey, open }), [baseRouteKey]);

  const entityReturn = useFormationsReturn({
    rootRef,
    civ: activeCivEn,
    age: effectiveAge,
    explicitRouteId,
    activeRouteId: activeBundle?.view.route.id ?? null,
    blocked: !activeBundle,
    costNotesOpen,
    onRestoreCostNotes: setCostNotesOpen,
    batchCostOpen,
    onRestoreBatchCost: setBatchCostOpen,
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

  const ageViewport = useFormationAgeViewport({
    rootRef,
    civ: activeCivEn,
    effectiveAge,
    ready: Boolean(activeBundle),
    failed: Boolean(anyResourceError || projectionError),
  });
  const {
    begin: beginAgeViewport,
    pending: pendingAgeTransition,
    resumeAfterError: resumeAgeViewportAfterError,
    shouldSkipScrollTop: shouldSkipAgeScrollTop,
  } = ageViewport;

  const effectiveDisplayedBundle = pendingAgeTransition ? activeBundle : displayedBundle;
  const effectiveProjectionPending = pendingAgeTransition ? false : projectionPending;
  const resultProj = pendingAgeTransition ? { ...proj, displayedBundle: effectiveDisplayedBundle, projectionPending: false } : proj;

  const { capture: captureReplaceAnchor, markEditorOpen: markReplaceEditorOpen } = useFormationReplaceAnchor({
    rootRef,
    ageNoticeVisible: Boolean(visibleAgeSwitchNotice),
    editorOpen,
    settled: Boolean(activeBundle || projectionError || anyResourceError),
  });

  const stateFocusRouteId = (location.state as { focusFormationRoute?: unknown } | null)?.focusFormationRoute;
  const lastScrollTopKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      navigationType !== 'PUSH' ||
      entityReturn.ownsRestore ||
      shouldSkipAgeScrollTop(location.search) ||
      (typeof stateFocusRouteId === 'string' && stateFocusRouteId)
    )
      return;
    if (lastScrollTopKeyRef.current === location.key) return;
    lastScrollTopKeyRef.current = location.key;
    window.scrollTo(0, 0);
  }, [entityReturn.ownsRestore, location.key, location.search, navigationType, shouldSkipAgeScrollTop, stateFocusRouteId]);

  useFormationPendingFocus({
    activeBundle,
    editorOpen,
    locationSearch: location.search,
    pendingFocusRef,
    editorSavedScrollYRef,
    enemyTriggerRef,
    adviceHeadingRef,
    enemyHeadingRef,
  });

  const consumedFocusKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      typeof stateFocusRouteId !== 'string' ||
      !stateFocusRouteId ||
      !effectiveDisplayedBundle ||
      effectiveDisplayedBundle.view.route.id !== stateFocusRouteId
    )
      return;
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
  }, [effectiveDisplayedBundle, entityReturn.ownsRestore, location.key, navigationType, stateFocusRouteId]);

  const navigateRouteParams = useCallback(
    (params: FormationsSearchParams, replace = true, state: unknown = location.state, options?: { skipReplaceAnchor?: boolean }) => {
      const nextSearch = buildFormationsSearch(params);
      if (replace && !options?.skipReplaceAnchor) captureReplaceAnchor(nextSearch);
      navigate(`/formations${nextSearch}`, { replace, state });
    },
    [captureReplaceAnchor, location.state, navigate],
  );

  const currentBaseParams = useCallback((): FormationsSearchParams => {
    if (!activeCivEn || !activeRoute) return {};
    return { civ: activeCivEn, age: activeRoute.age, route: activeRoute.id, ...(canonicalPick ? { pick: canonicalPick } : {}) };
  }, [activeCivEn, activeRoute, canonicalPick]);

  const batchControls = useFormationsBatchControls({
    search: location.search,
    displayedBundle: effectiveDisplayedBundle,
    currentBaseParams,
    navigateRouteParams,
    navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });
  const { clearPreAdoptSnapshot } = batchControls;

  const scopeKey = `${baseRouteKey}|${actionSelection.hold?.join('.') ?? ''}`;
  const enemyControls = useFormationsEnemyControls({
    displayedBundle: effectiveDisplayedBundle,
    actionSelection,
    preAdoptSnapshotRef: batchControls.preAdoptSnapshotRef,
    scopeKey,
    currentBaseParams,
    navigateRouteParams,
    pendingFocusRef,
    editorSavedScrollYRef,
    setEditorOpen,
    setAdviceAnnouncement,
  });

  const goldTierControls = useFormationGoldTierSwitch({
    search: location.search,
    locationState: location.state,
    navigationType,
    displayedBundle: effectiveDisplayedBundle,
    activeBundle,
    projectionPending: effectiveProjectionPending,
    editorOpen,
    hasTotalError: Boolean(
      batchControls.totalDraftError || effectiveDisplayedBundle?.batch?.evaluation.inPlaceError?.kind === 'total-out-of-range',
    ),
    clearPreAdoptSnapshot,
    clearTotalDraft: batchControls.clearTotalDraft,
    setBatchAnnouncement: batchControls.setBatchAnnouncement,
    navigateRouteParams,
  });

  const keptTotalParam = useCallback((): Partial<FormationsSearchParams> => {
    const ev = effectiveDisplayedBundle?.batch?.evaluation;
    return !ev || ev.linkError || ev.total === FORMATION_BATCH_DEFAULT_TOTAL ? {} : { n: ev.total };
  }, [effectiveDisplayedBundle]);

  const selectAge = useCallback(
    (nextAge: FormationAge, replace = false) => {
      if (!replace && nextAge === effectiveAge && !ageInvalid && !routeInvalid) return;
      clearPreAdoptSnapshot();
      setEditorOpen(false);
      const nextSearch = buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), age: nextAge });
      if (activeCivEn && !replace) {
        beginAgeViewport(nextAge, nextSearch);
        setSwitchNotice({
          kind: 'age',
          search: nextSearch,
          text: `已切换到${AGE_FULL[nextAge]}。已重置路线、对手、调整、研究、人数和生产建筑。`,
        });
      }
      const nextState = (() => {
        if (!location.state || typeof location.state !== 'object' || !('focusFormationRoute' in location.state)) return location.state;
        const rest = { ...(location.state as Record<string, unknown>) };
        delete rest.focusFormationRoute;
        return Object.keys(rest).length > 0 ? rest : null;
      })();
      navigate(`/formations${nextSearch}`, { replace, state: nextState });
    },
    [activeCivEn, ageInvalid, beginAgeViewport, clearPreAdoptSnapshot, effectiveAge, location.state, navigate, routeInvalid, setEditorOpen],
  );

  const handleInvalidAgeRecovery = useCallback((nextAge: FormationAge) => selectAge(nextAge, true), [selectAge]);

  const handleSelectAge = useCallback((nextAge: FormationAge) => selectAge(nextAge), [selectAge]);

  const handleDismissAgeNotice = useCallback(() => {
    setSwitchNotice((current) => (current?.kind === 'age' && current.search === location.search ? null : current));
    const ageButton = rootRef.current?.querySelector<HTMLButtonElement>(`[data-testid="fm-tri-age-${effectiveAge}"]`);
    if (ageButton) ageButton.focus({ preventScroll: true });
    else {
      const stateHeading = rootRef.current?.querySelector<HTMLElement>('.formation-state-card h2');
      if (stateHeading) {
        stateHeading.tabIndex = -1;
        stateHeading.focus({ preventScroll: true });
      }
    }
  }, [effectiveAge, location.search]);

  const handleAgeRetry = useCallback(() => {
    resumeAgeViewportAfterError();
    handleRetry();
  }, [handleRetry, resumeAgeViewportAfterError]);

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
      const nextSearch = buildFormationsSearch({ civ: nextEn, age: effectiveAge });
      if (activeCivEn) {
        setSwitchNotice({ kind: 'civ', search: nextSearch, text: '已更换我方文明。已重置路线、对手、调整、研究、人数和生产建筑。' });
      }
      navigate(`/formations${nextSearch}`);
    },
    [activeCivEn, anyResourceError, clearPreAdoptSnapshot, clearRetryingCiv, effectiveAge, handleRetry, navigate, projectionError, setEditorOpen],
  );

  const handleSelectTab = useCallback(
    (nextId: string) => {
      if (!activeCivEn) return;
      const nextTab = rootRef.current?.querySelector<HTMLButtonElement>(`#formation-tab-${nextId}`);
      const strip = nextTab?.closest('.formation-route-tabs');
      pendingTabRestoreRef.current = { id: nextId, scrollLeft: strip?.scrollLeft ?? 0 };
      clearPreAdoptSnapshot();
      setEditorOpen(false);
      const validEnemy =
        effectiveDisplayedBundle?.directed && !effectiveDisplayedBundle.directed.enemyError ? enemyToSearchParams(effectiveDisplayedBundle.directed.enemy) : {};
      navigateRouteParams({ civ: activeCivEn, route: nextId, age: effectiveAge, ...validEnemy, ...keptTotalParam() }, true, { formationTabSwitch: true });
    },
    [activeCivEn, clearPreAdoptSnapshot, effectiveDisplayedBundle, effectiveAge, keptTotalParam, navigateRouteParams, setEditorOpen],
  );

  useEffect(() => {
    const pending = pendingTabRestoreRef.current;
    if (!pending || !effectiveDisplayedBundle || effectiveDisplayedBundle.view.route.id !== pending.id) return;
    pendingTabRestoreRef.current = null;
    const frame = requestAnimationFrame(() => {
      const tab = rootRef.current?.querySelector<HTMLButtonElement>(`#formation-tab-${pending.id}`);
      const strip = tab?.closest('.formation-route-tabs');
      if (strip) strip.scrollLeft = pending.scrollLeft;
      const active = document.activeElement;
      if (!active || active === document.body || (active instanceof HTMLElement && active.closest('.formation-route-tabs'))) {
        tab?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [effectiveDisplayedBundle]);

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
      const validEnemy =
        effectiveDisplayedBundle?.directed && !effectiveDisplayedBundle.directed.enemyError ? enemyToSearchParams(effectiveDisplayedBundle.directed.enemy) : {};
      navigateRouteParams(
        {
          civ: activeCivEn,
          route: activeRoute.id,
          age: activeRoute.age,
          ...(groupIndex > 0 ? { pick: unitIds.join('.') } : {}),
          ...validEnemy,
          ...keptTotalParam(),
        },
        true,
      );
    },
    [activeCivEn, activeRoute, clearPreAdoptSnapshot, effectiveDisplayedBundle, keptTotalParam, navigateRouteParams],
  );

  const handleResetPick = useCallback(() => {
    if (!activeCivEn || !activeRoute) return;
    navigateRouteParams({ civ: activeCivEn, route: activeRoute.id, age: activeRoute.age }, true);
  }, [activeCivEn, activeRoute, navigateRouteParams]);

  const loadingRouteHint = useMemo(
    () => (explicitRouteId === undefined ? undefined : (allRoutes?.find((r) => r.id === explicitRouteId)?.title ?? explicitRouteId)),
    [explicitRouteId, allRoutes],
  );
  const invalidPickGroupNames = useMemo(
    () => (activeRoute?.units.choices ?? []).map((group) => group.map((id) => catalog?.core.unitById[id]?.zh ?? `单位 ${id}`).join('＋')),
    [activeRoute, catalog],
  );

  const batchEval = effectiveDisplayedBundle?.batch?.evaluation;
  const batchProd = effectiveDisplayedBundle?.batch?.production;
  const hasConflict = Boolean(
    effectiveDisplayedBundle &&
    (effectiveDisplayedBundle.directed.enemyError ||
      effectiveDisplayedBundle.directed.adjustmentError ||
      batchEval?.linkError ||
      batchEval?.inPlaceError ||
      batchProd?.queueError),
  );

  const shareParams: FormationsSearchParams = useMemo(
    () => buildDisplayedFormationShareParams({ activeCiv, activeRoute, canonicalPick, displayedBundle: effectiveDisplayedBundle, actionSelection }),
    [actionSelection, activeCiv, activeRoute, canonicalPick, effectiveDisplayedBundle],
  );

  const canEditEnemy = Boolean(activeCiv && effectiveDisplayedBundle && catalog && !routeInvalid && !pickInvalid);
  const canRenderEnemyWorkspace = Boolean(activeCiv && catalog && !routeInvalid && !pickInvalid && (effectiveDisplayedBundle || pendingAgeTransition));
  const enemyWorkspaceDisabled = Boolean(pendingAgeTransition);
  const confirmedEnemyCiv =
    effectiveDisplayedBundle?.directed.enemy.mode === 'specific' && !effectiveDisplayedBundle.directed.enemyError
      ? effectiveDisplayedBundle.directed.enemy.civ
      : '';
  const { enemyDraftCiv, enemyPickerValue, handleCancelEnemyEditor, handleOpenEnemyEditor, handlePickEnemyCiv } = useFormationEnemyCivDraft({
    canEditEnemy,
    confirmedEnemyCiv,
    editorOpen,
    enemyControls,
    locationSearch: location.search,
    markEditorOpen: markReplaceEditorOpen,
  });

  const copyDisabled = Boolean(
    !activeCiv || !activeRoute || !effectiveDisplayedBundle || editorOpen || hasConflict || batchControls.hasLocalDraftError || effectiveProjectionPending,
  );
  const copyDisabledHint = editorOpen
    ? '先提交或取消具体敌情'
    : effectiveProjectionPending
      ? '正在核对兵种和训练费，完成后再复制链接'
      : !activeCiv || !activeRoute || !effectiveDisplayedBundle
        ? '请先选择有效路线'
        : '当前存在冲突或越界参数，请先更正后再复制链接';

  const resultContent = (
    <FormationsResultContent
      proj={resultProj}
      editorOpen={editorOpen}
      adviceHeadingRef={adviceHeadingRef}
      pickAnnouncement={pickAnnouncement}
      adviceAnnouncement={adviceAnnouncement}
      batchCostOpen={batchCostOpen}
      costNotesOpen={costNotesOpen}
      invalidPickGroupNames={invalidPickGroupNames}
      loadingRouteHint={loadingRouteHint}
      ageNotice={visibleAgeSwitchNotice}
      ageTransitionActive={Boolean(pendingAgeTransition)}
      agePanelMinHeight={pendingAgeTransition?.panelHeight}
      onDismissAgeNotice={handleDismissAgeNotice}
      onAgeRetry={handleAgeRetry}
      onBatchCostOpenChange={setBatchCostOpen}
      onCostNotesOpenChange={setCostNotesOpen}
      onEntityClick={entityReturn.rememberEntityClick}
      onSelectAge={handleSelectAge}
      onRecoverAge={handleInvalidAgeRecovery}
      onSelectTab={handleSelectTab}
      onSelectRecoveryRoute={handleSelectRecoveryRoute}
      onResetPick={handleResetPick}
      onSelectGroup={handleSelectGroup}
      enemyControls={enemyControls}
      batchControls={batchControls}
      goldTierControls={goldTierControls}
    />
  );

  return (
    <section className="pane formations-page" data-testid="formations-page" ref={rootRef}>
      <ToolPageHeader
        flush
        title="阵容推荐"
        dock={
          <div className="fm-tool-dock-actions">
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
            <FormationCopyLink key={location.search} shareParams={shareParams} disabled={copyDisabled} disabledHint={copyDisabledHint} />
          </div>
        }
      />

      {helpOpen && (
        <section id="fm-help-panel" className="fm-help-panel ds-panel" data-testid="fm-help-panel" aria-label="使用说明">
          <p>
            适用于一对一常规陆战。先选我方文明，在阵容卡顶部切换时代。切换时代只保留我方文明，更换我方文明只保留时代。只填看到的敌情，确认建议后再选用调整。
            {effectiveAge === 4 ? '黄金档位切换整套阵容。金差按相同兵量与当前方案比较。' : '按节奏与对手反制选线，帝王时代提供黄金档位切换。'}
          </p>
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

      {visibleCivSwitchNotice && <FormationCivNotice text={visibleCivSwitchNotice} onDismiss={() => setSwitchNotice(null)} />}

      <FormationsConditionBar
        activeCivEn={activeCivEn}
        effectiveAge={effectiveAge}
        activeCiv={activeCiv}
        civInvalid={queryState.kind === 'invalid-civ'}
        enemyCivEn={enemyPickerValue}
        enemy={effectiveDisplayedBundle?.directed.enemy ?? NO_ENEMY}
        canEditEnemy={canEditEnemy}
        editorOpen={editorOpen}
        onPickCiv={handlePickCiv}
        onPickEnemyCiv={handlePickEnemyCiv}
      />

      {canRenderEnemyWorkspace && catalog && (
        <div className="fm-enemy-workspace" data-testid="fm-enemy-workspace">
          <FormationEnemyBar
            enemy={effectiveDisplayedBundle?.directed.enemy ?? NO_ENEMY}
            catalog={catalog}
            holdActive={effectiveDisplayedBundle?.directed.holdActive ?? false}
            editorOpen={editorOpen}
            headingRef={enemyHeadingRef}
            triggerRef={enemyTriggerRef}
            onOpenEditor={handleOpenEnemyEditor}
            onSubmitKind={enemyControls.handleSubmitKind}
            onClearEnemy={enemyControls.handleClearEnemy}
            onRestoreOriginal={enemyControls.handleRestoreOriginal}
            interactionDisabled={enemyWorkspaceDisabled}
          />

          {effectiveDisplayedBundle && effectiveDisplayedBundle.directed.enemyError && !editorOpen && (
            <InvalidEnemyBanner
              reason={effectiveDisplayedBundle.directed.enemyError}
              onClear={enemyControls.handleClearInvalidEnemy}
              onEdit={handleOpenEnemyEditor}
            />
          )}

          {effectiveDisplayedBundle && effectiveDisplayedBundle.directed.adjustmentError && !editorOpen && (
            <InvalidAdjustmentBanner reason={effectiveDisplayedBundle.directed.adjustmentError} onRestore={enemyControls.handleRestoreOriginal} />
          )}

          {effectiveDisplayedBundle?.batch?.evaluation.linkError && !editorOpen && (
            <InvalidBatchLinkBanner reason={effectiveDisplayedBundle.batch.evaluation.linkError} onReset={batchControls.handleResetBadBatchLink} />
          )}

          {effectiveDisplayedBundle && editorOpen && (
            <FormationEnemyEditor
              key={`${location.search}|${enemyDraftCiv || 'existing'}`}
              initialEnemy={effectiveDisplayedBundle.directed.enemy}
              draftCiv={enemyDraftCiv}
              catalog={catalog}
              onSubmitSpecific={enemyControls.handleSubmitSpecific}
              onCancel={handleCancelEnemyEditor}
            />
          )}
        </div>
      )}

      {resultContent}
    </section>
  );
}
