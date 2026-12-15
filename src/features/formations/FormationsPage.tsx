import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { FORMATION_BATCH_DEFAULT_TOTAL } from '../../domain/formationBatchAlloc';
import type { EnemyIntel } from '../../domain/formationEnemyCatalog';
import { buildFormationsSearch, formationAnchor, type FormationsSearchParams } from '../../domain/formationRoute';
import { Icon } from '../../shared/ui/Icon';
import { ToolPageHeader } from '../../shared/ui/ToolPageHeader';
import { FormationCopyLink } from './components/FormationCopyLink';
import { FormationEnemyBar } from './components/FormationEnemyBar';
import { FormationEnemyEditor } from './components/FormationEnemyEditor';
import { FormationOriginBar } from './components/FormationOriginBar';
import { FormationsConditionBar } from './components/FormationsConditionBar';
import { FormationsResultContent } from './components/FormationsResultContent';
import { InvalidAdjustmentBanner, InvalidBatchLinkBanner, InvalidEnemyBanner } from './components/FormationStateCards';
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
import './formations-focus.css';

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
    if (queryState.kind !== 'civ' || !queryState.needsCanonicalize) return;
    navigate({ pathname: '/formations', search: queryState.canonicalSearch }, { replace: true, state: location.state });
  }, [location.state, navigate, queryState]);

  const [editorState, setEditorState] = useState<{ search: string; open: boolean }>({ search: '', open: false });
  const editorOpen = editorState.search === location.search && editorState.open;
  const setEditorOpen = useCallback((open: boolean) => setEditorState({ search: location.search, open }), [location.search]);
  const [helpOpen, setHelpOpen] = useState(false);
  const pendingAgeFocusRef = useRef<FormationAge | null>(null);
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
    displayedBundle,
    currentBaseParams,
    navigateRouteParams,
    navigateWithReturnSnapshot: entityReturn.navigateWithReturnSnapshot,
  });
  const { clearPreAdoptSnapshot } = batchControls;

  const scopeKey = `${baseRouteKey}|${actionSelection.hold?.join('.') ?? ''}`;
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
      const nextSearch = buildFormationsSearch({ ...(activeCivEn ? { civ: activeCivEn } : {}), age: nextAge });
      if (activeCivEn && !replace) {
        setSwitchNotice({
          search: nextSearch,
          text: `已切换到${AGE_FULL[nextAge]}。已重置路线、对手、调整、研究、人数和生产建筑。`,
        });
      }
      navigate(`/formations${nextSearch}`, { replace, state: location.state });
    },
    [activeCivEn, ageInvalid, clearPreAdoptSnapshot, effectiveAge, location.state, navigate, projectionError, routeInvalid, setEditorOpen],
  );

  const handleInvalidAgeRecovery = useCallback((nextAge: FormationAge) => selectAge(nextAge, true), [selectAge]);

  useEffect(() => {
    const pendingAge = pendingAgeFocusRef.current;
    if (pendingAge === null || pendingAge !== effectiveAge) return;
    pendingAgeFocusRef.current = null;
    document.querySelector<HTMLButtonElement>(`[data-testid="fm-tri-age-${pendingAge}"]`)?.focus({ preventScroll: true });
  }, [effectiveAge, location.search]);

  const handleSelectAge = useCallback(
    (nextAge: FormationAge) => {
      pendingAgeFocusRef.current = nextAge;
      selectAge(nextAge);
    },
    [selectAge],
  );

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
        setSwitchNotice({ search: nextSearch, text: '已更换我方文明。已重置路线、对手、调整、研究、人数和生产建筑。' });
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
      const validEnemy = displayedBundle?.directed && !displayedBundle.directed.enemyError ? enemyToSearchParams(displayedBundle.directed.enemy) : {};
      navigateRouteParams({ civ: activeCivEn, route: nextId, age: effectiveAge, ...validEnemy, ...keptTotalParam() }, true, { formationTabSwitch: true });
    },
    [activeCivEn, clearPreAdoptSnapshot, displayedBundle, effectiveAge, keptTotalParam, navigateRouteParams, setEditorOpen],
  );

  useEffect(() => {
    const pending = pendingTabRestoreRef.current;
    if (!pending || !displayedBundle || displayedBundle.view.route.id !== pending.id) return;
    pendingTabRestoreRef.current = null;
    const frame = requestAnimationFrame(() => {
      const tab = rootRef.current?.querySelector<HTMLButtonElement>(`#formation-tab-${pending.id}`);
      const strip = tab?.closest('.formation-route-tabs');
      if (strip) strip.scrollLeft = pending.scrollLeft;
      tab?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [displayedBundle]);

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
    [activeCivEn, activeRoute, clearPreAdoptSnapshot, displayedBundle, keptTotalParam, navigateRouteParams],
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

  const batchEval = displayedBundle?.batch?.evaluation;
  const batchProd = displayedBundle?.batch?.production;
  const hasConflict = Boolean(
    displayedBundle &&
    (displayedBundle.directed.enemyError ||
      displayedBundle.directed.adjustmentError ||
      batchEval?.linkError ||
      batchEval?.inPlaceError ||
      batchProd?.queueError),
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

  const canEditEnemy = Boolean(activeCiv && displayedBundle && catalog && !routeInvalid && !pickInvalid);
  const confirmedEnemyCiv =
    displayedBundle?.directed.enemy.mode === 'specific' && !displayedBundle.directed.enemyError ? displayedBundle.directed.enemy.civ : '';
  const [enemyCivDraftState, setEnemyCivDraftState] = useState<{ search: string; civ: string } | null>(null);
  const enemyDraftActive = Boolean(enemyCivDraftState && enemyCivDraftState.search === location.search);
  const enemyPickerValue = enemyDraftActive ? enemyCivDraftState!.civ : confirmedEnemyCiv;
  const enemyDraftCiv = enemyDraftActive ? enemyCivDraftState!.civ : '';

  const handlePickEnemyCiv = useCallback(
    (nextEn: string) => {
      if (!canEditEnemy) return;
      if (!nextEn) {
        setEnemyCivDraftState(null);
        enemyControls.handleClearEnemy();
        return;
      }
      setEnemyCivDraftState({ search: location.search, civ: nextEn });
      if (!editorOpen) enemyControls.handleOpenEnemyEditor();
    },
    [canEditEnemy, editorOpen, enemyControls, location.search],
  );

  const handleCancelEnemyEditor = useCallback(() => {
    setEnemyCivDraftState(null);
    enemyControls.handleCancelEnemyEditor();
  }, [enemyControls]);

  const handleOpenEnemyEditor = useCallback(() => {
    if (!canEditEnemy) return;
    if (!enemyPickerValue) {
      document.getElementById('fm-enemy-civ')?.click();
      return;
    }
    enemyControls.handleOpenEnemyEditor();
  }, [canEditEnemy, enemyControls, enemyPickerValue]);

  useEffect(() => {
    if (!editorOpen) return;
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('.cp-panel, .up-panel')) return;
      event.preventDefault();
      handleCancelEnemyEditor();
    };
    document.addEventListener('keydown', onDocumentKeyDown);
    return () => document.removeEventListener('keydown', onDocumentKeyDown);
  }, [editorOpen, handleCancelEnemyEditor]);

  const copyDisabled = Boolean(
    !activeCiv || !activeRoute || !displayedBundle || editorOpen || hasConflict || batchControls.hasLocalDraftError || projectionPending,
  );
  const copyDisabledHint = editorOpen
    ? '先提交或取消具体敌情'
    : projectionPending
      ? '正在核对兵种和训练费，完成后再复制链接'
      : !activeCiv || !activeRoute || !displayedBundle
        ? '请先选择有效路线'
        : '当前存在冲突或越界参数，请先更正后再复制链接';

  const resultContent = (
    <FormationsResultContent
      proj={proj}
      editorOpen={editorOpen}
      adviceHeadingRef={adviceHeadingRef}
      pickAnnouncement={pickAnnouncement}
      adviceAnnouncement={adviceAnnouncement}
      batchCostOpen={batchCostOpen}
      costNotesOpen={costNotesOpen}
      invalidPickGroupNames={invalidPickGroupNames}
      loadingRouteHint={loadingRouteHint}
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
            适用于一对一常规陆战。先选我方文明，在阵容卡顶部切换时代。切换时代只保留我方文明，更换我方文明只保留时代。只填看到的敌情，确认建议后再选用调整。黄金档位按相同兵量比较，金差以均衡档为准。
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

      {visibleSwitchNotice && (
        <div className="fm-switch-notice">
          <span role="status" data-testid="fm-switch-notice">
            {visibleSwitchNotice}
          </span>
          <button type="button" className="fm-btn fm-btn-sm" onClick={() => setSwitchNotice(null)}>
            知道了
          </button>
        </div>
      )}

      <FormationsConditionBar
        activeCivEn={activeCivEn}
        activeCiv={activeCiv}
        civInvalid={queryState.kind === 'invalid-civ'}
        enemyCivEn={enemyPickerValue}
        enemy={displayedBundle?.directed.enemy ?? NO_ENEMY}
        canEditEnemy={canEditEnemy}
        editorOpen={editorOpen}
        onPickCiv={handlePickCiv}
        onPickEnemyCiv={handlePickEnemyCiv}
      />

      {canEditEnemy && displayedBundle && catalog && (
        <div className="fm-enemy-workspace" data-testid="fm-enemy-workspace">
          <FormationEnemyBar
            enemy={displayedBundle.directed.enemy}
            catalog={catalog}
            holdActive={displayedBundle.directed.holdActive}
            editorOpen={editorOpen}
            headingRef={enemyHeadingRef}
            triggerRef={enemyTriggerRef}
            onOpenEditor={handleOpenEnemyEditor}
            onSubmitKind={enemyControls.handleSubmitKind}
            onClearEnemy={enemyControls.handleClearEnemy}
            onRestoreOriginal={enemyControls.handleRestoreOriginal}
          />

          {displayedBundle.directed.enemyError && !editorOpen && (
            <InvalidEnemyBanner reason={displayedBundle.directed.enemyError} onClear={enemyControls.handleClearInvalidEnemy} onEdit={handleOpenEnemyEditor} />
          )}

          {displayedBundle.directed.adjustmentError && !editorOpen && (
            <InvalidAdjustmentBanner reason={displayedBundle.directed.adjustmentError} onRestore={enemyControls.handleRestoreOriginal} />
          )}

          {displayedBundle.batch?.evaluation.linkError && !editorOpen && (
            <InvalidBatchLinkBanner reason={displayedBundle.batch.evaluation.linkError} onReset={batchControls.handleResetBadBatchLink} />
          )}

          {editorOpen && (
            <FormationEnemyEditor
              key={`${location.search}|${enemyDraftCiv || 'existing'}`}
              initialEnemy={displayedBundle.directed.enemy}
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
