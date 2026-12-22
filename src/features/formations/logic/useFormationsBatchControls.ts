import { useCallback, useMemo, useState } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP, FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import { parseQueueParam } from '../../../domain/formationBatchRoute';
import { buildFormationsSearch, buildProductionTargetHref, formatQueueParam, type FormationQueueRowSpec, type FormationsSearchParams } from '../../../domain/formationRoute';
import { defaultFormationSteadyValues, type FormationSteadyMode, type FormationSteadyQuery, type FormationSteadyQueryValues, type FormationSteadySiteSpec, type FormationSteadyTechOverride } from '../../../domain/formationSteadyRoute';
import { batchToSearchParams, fmtPopMilli, queueToSearchParams, steadyToSearchParams } from './formationQueryParams';
import type { ProjectedFormationBundle } from './formationsLoader';
import type { NavigateReturnOptions } from './useFormationsReturn';
import { useScopedAnnouncement } from './useScopedAnnouncement';

export interface LocalDraftError {
  readonly message: string;
  readonly restoreTotal: number;
  readonly requiresCommit: boolean;
}

const POSITIVE_INT_RE = /^[1-9]\d*$/;

interface UseFormationsBatchControlsOptions {
  readonly search: string;
  readonly locationKey: string;
  readonly activeBundle: ProjectedFormationBundle | null;
  readonly displayedBundle: ProjectedFormationBundle | null;
  readonly projectionPending: boolean;
  readonly announcementSuppressed: boolean;
  readonly onAnnounce: () => void;
  readonly onClearAnnouncement: () => void;
  readonly steadyQuery: FormationSteadyQuery;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly navigateWithReturnSnapshot: (to: string, opts: NavigateReturnOptions) => void;
}

const currentBatchParams = (
  ev: FormationBatchEvaluation,
  overrides: Partial<{ total: number; unlockTechIds: readonly number[]; costTechIds: readonly number[] }> = {},
) =>
  batchToSearchParams({
    total: overrides.total ?? ev.total,
    age: ev.age,
    unlockTechIds: overrides.unlockTechIds ?? ev.activePaidUnlockIds,
    costTechIds: overrides.costTechIds ?? ev.activeCostTechIds,
    explicitTotal: overrides.total !== undefined ? true : ev.hasExplicitTotal,
  });

const toggleId = (ids: readonly number[], id: number) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].sort((a, b) => a - b);

export interface FormationSteadyControlPatch {
  readonly mode?: FormationSteadyMode;
  readonly paceMinutes?: 4.5 | 3 | 2;
  readonly splitVillagerPop?: number;
  readonly sites?: readonly FormationSteadySiteSpec[];
  readonly walk?: number;
  readonly farm?: number;
  readonly stech?: FormationSteadyTechOverride | 'default';
  readonly mahayana?: boolean;
  readonly queueRows?: readonly FormationQueueRowSpec[];
}

const sameUnitOrder = (a: readonly FormationQueueRowSpec[], b: readonly FormationQueueRowSpec[]) =>
  a.length === b.length && a.every((row, i) => row.unit === b[i]?.unit);

export function useFormationsBatchControls({
  search,
  locationKey,
  steadyQuery,
  activeBundle,
  displayedBundle,
  projectionPending,
  announcementSuppressed,
  onAnnounce,
  onClearAnnouncement,
  currentBaseParams,
  navigateRouteParams,
  navigateWithReturnSnapshot,
}: UseFormationsBatchControlsOptions) {
  const { activePayload: activeBatchText, announce: announceBatchText, clear: clearBatchAnnouncement } = useScopedAnnouncement<string>(search);
  const batchAnnouncement = !announcementSuppressed && activeBatchText && activeBundle && !projectionPending ? activeBatchText : '';
  const [modalState, setModalState] = useState({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);
  const [totalDraftState, setTotalDraftState] = useState<{ search: string; value: string } | null>(null);
  const [liftNoticeState, setLiftNoticeState] = useState<{ search: string; text: string } | null>(null);
  const [resetFocusRequest, setResetFocusRequest] = useState<{ token: number; scope: string; total: number } | null>(null);

  const evaluation = displayedBundle?.batch.evaluation ?? null;
  const totalDraft = totalDraftState && totalDraftState.search === search ? totalDraftState.value : String(evaluation?.total ?? FORMATION_AGE_DEFAULT_POP[4]);
  const minTotalLiftNotice = liftNoticeState && liftNoticeState.search === search ? liftNoticeState.text : null;

  const hasValidTotal = Boolean(
    evaluation &&
      !evaluation.inPlaceError &&
      evaluation.allocation.ok &&
      evaluation.total >= evaluation.minTotal &&
      evaluation.total <= FORMATION_BATCH_MAX_TOTAL,
  );

  let totalDraftError: LocalDraftError | null = null;
  if (totalDraftState && totalDraftState.search === search && evaluation) {
    const trimmed = totalDraftState.value.trim();
    const parsed = POSITIVE_INT_RE.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) {
      totalDraftError = hasValidTotal
        ? {
            message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。仍按 ${evaluation.total} 人口计算。`,
            restoreTotal: evaluation.total,
            requiresCommit: false,
          }
        : {
            message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。`,
            restoreTotal: evaluation.inPlaceError?.suggestedTotal ?? evaluation.minTotal,
            requiresCommit: true,
          };
    }
  }

  const recordBudgetNotice = useCallback((nextSearch: string, text: string) => {
    setLiftNoticeState({ search: nextSearch, text });
  }, []);
  const recordMinTotalLift = useCallback((nextSearch: string, minTotal: number, nextN: number) => {
    recordBudgetNotice(nextSearch, `新搭配至少需要 ${minTotal} 人口，已按 ${nextN} 人口显示。`);
  }, [recordBudgetNotice]);
  const clearMinTotalLift = useCallback(() => setLiftNoticeState(null), []);
  const [steadySplitDraftState, setSteadySplitDraftState] = useState<{ scope: string; value: string } | null>(null);
  const [steadyCountDraftState, setSteadyCountDraftState] = useState<{ scope: string; drafts: Record<number, string> } | null>(null);
  const [pendingSteadyQueueState, setPendingSteadyQueueState] = useState<{ fromKey: string; fromSearch: string; entityKey: string; rows: readonly FormationQueueRowSpec[] } | null>(null);
  const clearTotalDraft = useCallback(() => {
    setTotalDraftState(null);
    setPendingSteadyQueueState(null);
  }, []);
  const steadyValuesForScope = steadyQuery.kind === 'valid' ? steadyQuery.values : null;
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const steadyQueueUrlKey = searchParams.get('queue') ?? '';
  const steadyRouteKey = searchParams.get('route') ?? displayedBundle?.view.route.id ?? '';
  const steadyPickKey = searchParams.get('pick') ?? '';
  const steadyEntityKey =
    evaluation?.age === 4 && displayedBundle
      ? `${evaluation.civ}|${steadyRouteKey}|${steadyPickKey}`
      : '';
  const displayedQueueRows = useMemo(() => displayedBundle?.batch.production.activeQueue ?? [], [displayedBundle]);
  const parsedUrlQueue = useMemo(
    () => (steadyValuesForScope?.mode === 'bldg' ? parseQueueParam(searchParams) : null),
    [searchParams, steadyValuesForScope?.mode],
  );
  const effectivePendingQueue =
    pendingSteadyQueueState &&
    pendingSteadyQueueState.fromKey === locationKey &&
    pendingSteadyQueueState.fromSearch === search &&
    pendingSteadyQueueState.entityKey === steadyEntityKey &&
    sameUnitOrder(pendingSteadyQueueState.rows, displayedQueueRows)
      ? pendingSteadyQueueState.rows
      : null;
  const effectiveUrlQueue =
    parsedUrlQueue?.kind === 'explicit' && sameUnitOrder(parsedUrlQueue.rows, displayedQueueRows)
      ? parsedUrlQueue.rows
      : null;
  const steadyEffectiveQueue = effectivePendingQueue ?? effectiveUrlQueue ?? displayedQueueRows;
  const steadyScopeKey =
    steadyEntityKey && steadyValuesForScope
      ? `${steadyEntityKey}|${steadyValuesForScope.mode}|${steadyValuesForScope.splitVillagerPop}|${steadyQueueUrlKey}`
      : '';
  const steadySplitDraft = steadySplitDraftState && steadySplitDraftState.scope === steadyScopeKey ? steadySplitDraftState.value : String(steadyValuesForScope?.splitVillagerPop ?? 100);
  const steadyCountDrafts = steadyCountDraftState && steadyCountDraftState.scope === steadyScopeKey ? steadyCountDraftState.drafts : {};
  const steadySplitInvalid = Boolean(
    evaluation?.age === 4 &&
    steadyValuesForScope?.mode === 'split' &&
    (!/^\d+$/.test(steadySplitDraft.trim()) || Number(steadySplitDraft.trim()) < 20 || Number(steadySplitDraft.trim()) > 180),
  );
  const steadyDraftRows = steadyEffectiveQueue.map((row) => {
    const raw = steadyCountDrafts[row.unit];
    if (raw === undefined) return { unit: row.unit, value: row.count, valid: true };
    const trimmed = raw.trim();
    const ok = /^\d+$/.test(trimmed) && Number(trimmed) >= 0 && Number(trimmed) <= 100;
    return { unit: row.unit, value: ok ? Number(trimmed) : -1, valid: ok };
  });
  const steadyCountInvalid = evaluation?.age === 4 && steadyDraftRows.some((item) => !item.valid);
  const steadyAllPausedDraft = evaluation?.age === 4 && steadyDraftRows.length > 0 && steadyDraftRows.every((item) => item.valid && item.value === 0);
  const steadyDraftError = steadySplitInvalid
    ? '请输入 20 至 180 的整数农人口。草稿未生效，当前显示与下方测算仍为上次有效结果。'
    : steadyAllPausedDraft
      ? '请至少保留一路大于 0 座建筑。草稿未生效，当前显示与下方测算仍为上次有效结果。'
      : steadyCountInvalid
        ? '请输入 0 至 100 的整数建筑座数。草稿未生效，当前显示与下方测算仍为上次有效结果。'
        : null;
  const clearSteadyDrafts = useCallback(() => {
    setSteadySplitDraftState(null);
    setSteadyCountDraftState(null);
  }, []);
  const setSteadySplitDraft = useCallback((scope: string, value: string | null) => {
    setSteadySplitDraftState(value === null ? null : { scope, value });
  }, []);
  const setSteadyCountDraft = useCallback((scope: string, drafts: Record<number, string> | null) => {
    setSteadyCountDraftState(drafts === null ? null : { scope, drafts });
  }, []);

  const buildUpstreamParams = useCallback((): FormationsSearchParams => {
    const rawBase = currentBaseParams();
    const cur = new URLSearchParams(search);
    return !cur.has('age') && cur.has('route') ? { ...rawBase, age: undefined } : rawBase;
  }, [currentBaseParams, search]);

  const currentQueueParams = useCallback((): Partial<FormationsSearchParams> => {
    const prod = displayedBundle?.batch.production;
    if (!prod || prod.queueError) return {};
    const force = evaluation?.age === 4 && steadyQuery.kind === 'valid' && steadyQuery.values.mode === 'bldg';
    if (!force && !prod.isCustomQueue) return {};
    return queueToSearchParams(prod.activeQueue, prod.defaultQueue, { force });
  }, [displayedBundle, evaluation?.age, steadyQuery]);

  const currentSteadyParams = useCallback((): Partial<FormationsSearchParams> => {
    if (evaluation?.age !== 4 || steadyQuery.kind !== 'valid') return {};
    return steadyToSearchParams(steadyQuery);
  }, [evaluation?.age, steadyQuery]);

  const commitTotal = useCallback(
    (nextTotal: number) => {
      if (!evaluation || evaluation.linkError) return;
      clearBatchAnnouncement();
      onClearAnnouncement();
      setTotalDraftState(null);
      setLiftNoticeState(null);
      setResetFocusRequest(null);
      navigateRouteParams({ ...buildUpstreamParams(), ...currentBatchParams(evaluation, { total: nextTotal }), ...currentSteadyParams(), ...currentQueueParams() });
    },
    [buildUpstreamParams, clearBatchAnnouncement, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onClearAnnouncement],
  );

  const handleTotalInputChange = useCallback(
    (raw: string) => {
      if (!evaluation || evaluation.linkError) return;
      setResetFocusRequest(null);
      setTotalDraftState({ search, value: raw });
      const trimmed = raw.trim();
      if (!POSITIVE_INT_RE.test(trimmed)) return;
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed >= evaluation.minTotal && parsed <= FORMATION_BATCH_MAX_TOTAL) commitTotal(parsed);
    },
    [commitTotal, evaluation, search],
  );

  const handleStepTotal = useCallback(
    (delta: number) => {
      if (!evaluation || evaluation.linkError) return;
      const base = evaluation.age === 4 && !evaluation.hasExplicitTotal ? Math.round(evaluation.total) : evaluation.total;
      const next = Math.max(evaluation.minTotal, Math.min(FORMATION_BATCH_MAX_TOTAL, base + delta));
      if (next !== evaluation.total || totalDraftError) commitTotal(next);
    },
    [commitTotal, evaluation, totalDraftError],
  );

  const handleRestoreValidTotal = useCallback(() => {
    setTotalDraftState(null);
  }, []);

  const handleToggleUnlockTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation || evaluation.linkError) return;
      const has = evaluation.activePaidUnlockIds.includes(techId);
      const nextParams = { ...buildUpstreamParams(), ...currentBatchParams(evaluation, { unlockTechIds: toggleId(evaluation.activePaidUnlockIds, techId) }), ...currentSteadyParams(), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消假设研究${zh}` : `已假设研究${zh}`);
      onAnnounce();
      navigateRouteParams(nextParams);
    },
    [announceBatchText, buildUpstreamParams, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleToggleCostTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation || evaluation.linkError) return;
      const has = evaluation.activeCostTechIds.includes(techId);
      const nextParams = { ...buildUpstreamParams(), ...currentBatchParams(evaluation, { costTechIds: toggleId(evaluation.activeCostTechIds, techId) }), ...currentSteadyParams(), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消${zh}` : `已计入${zh}`);
      onAnnounce();
      navigateRouteParams(nextParams);
    },
    [announceBatchText, buildUpstreamParams, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleResetBadBatchLink = useCallback(() => {
    setTotalDraftState(null);
    setLiftNoticeState(null);
    const nextAge = evaluation?.age ?? 4;
    const nextTotal = FORMATION_AGE_DEFAULT_POP[nextAge];
    const rawHasExplicitN = new URLSearchParams(search).has('n');
    const keepExplicitN = nextAge === 4 && rawHasExplicitN;
    const imperialAuto = nextAge === 4 && !rawHasExplicitN;
    const nextParams: FormationsSearchParams = { ...buildUpstreamParams(), ...(keepExplicitN ? { n: nextTotal } : {}) };
    setResetFocusRequest((prev) => ({ token: (prev?.token ?? 0) + 1, scope: `${evaluation?.civ ?? ''}|${nextAge}`, total: nextTotal }));
    const nextSearch = buildFormationsSearch(nextParams);
    announceBatchText(nextSearch, imperialAuto ? '已重设为常规 3 分。' : nextAge === 4 ? '已切换为手动 70 人口核费。' : `已重设为 ${nextTotal} 人口。`);
    onAnnounce();
    navigateRouteParams(nextParams);
    if (imperialAuto) requestAnimationFrame(() => document.getElementById('fm-steady-pace-3')?.focus({ preventScroll: true }));
  }, [announceBatchText, buildUpstreamParams, evaluation?.age, evaluation?.civ, navigateRouteParams, onAnnounce, search]);

  const currentSteadyValues = useCallback((): FormationSteadyQueryValues => {
    if (steadyQuery.kind === 'valid') return steadyQuery.values;
    return defaultFormationSteadyValues(displayedBundle?.batch.production.steady?.ok === true && displayedBundle.batch.production.steady.mode === 'bldg');
  }, [displayedBundle, steadyQuery]);

  const steadyNavigationParams = useCallback((values: FormationSteadyQueryValues, queueRows?: readonly FormationQueueRowSpec[]): FormationsSearchParams => {
    const query: FormationSteadyQuery = { kind: 'valid', values };
    const raw = steadyToSearchParams(query);
    const params: { -readonly [K in keyof FormationsSearchParams]?: FormationsSearchParams[K] } = { ...raw };
    if (values.mode === 'bldg' && queueRows?.length) params.queue = formatQueueParam(queueRows);
    return params as FormationsSearchParams;
  }, []);

  const handleUpdateSteady = useCallback((patch: FormationSteadyControlPatch) => {
    if (!displayedBundle) return;
    const cur = currentSteadyValues();
    const nextMode = patch.mode ?? cur.mode;
    const prod = displayedBundle.batch.production;
    const convertedSites = patch.mode !== undefined && cur.mode === 'bldg' && patch.sites === undefined
      ? prod.activeQueue.flatMap((row) => {
          const site = prod.rowSites.find((item) => item.unitId === row.unit);
          return site && row.building !== site.defaultBuildingId ? [{ unit: row.unit, building: row.building }] : [];
        })
      : undefined;
    const values: FormationSteadyQueryValues = {
      mode: nextMode,
      paceMinutes: patch.paceMinutes ?? cur.paceMinutes,
      splitVillagerPop: patch.splitVillagerPop ?? cur.splitVillagerPop,
      sites: nextMode === 'bldg' ? [] : patch.sites ?? convertedSites ?? cur.sites,
      walk: patch.walk ?? cur.walk,
      farm: patch.farm ?? cur.farm,
      ...(patch.stech === 'default' ? {} : patch.stech !== undefined ? { stech: patch.stech } : cur.stech !== undefined ? { stech: cur.stech } : {}),
      ...(patch.mahayana !== undefined ? { mahayana: patch.mahayana } : cur.mahayana !== undefined ? { mahayana: cur.mahayana } : {}),
      requiresQueue: nextMode === 'bldg',
    };
    const queueRows = nextMode === 'bldg' ? (patch.queueRows ?? steadyEffectiveQueue) : undefined;
    const nextParams: FormationsSearchParams = {
      ...buildUpstreamParams(),
      ...batchToSearchParams({
        total: FORMATION_AGE_DEFAULT_POP[4],
        age: 4,
        explicitTotal: false,
        unlockTechIds: evaluation?.activePaidUnlockIds ?? [],
        costTechIds: evaluation?.activeCostTechIds ?? [],
      }),
      ...steadyNavigationParams(values, queueRows),
    };
    if (nextMode === 'bldg' && queueRows?.length && steadyEntityKey) {
      setPendingSteadyQueueState({ fromKey: locationKey, fromSearch: search, entityKey: steadyEntityKey, rows: queueRows });
    } else {
      setPendingSteadyQueueState(null);
    }
    clearBatchAnnouncement();
    onClearAnnouncement();
    setTotalDraftState(null);
    clearSteadyDrafts();
    setLiftNoticeState(null);
    navigateRouteParams(nextParams);
  }, [buildUpstreamParams, clearBatchAnnouncement, clearSteadyDrafts, currentSteadyValues, displayedBundle, evaluation, locationKey, navigateRouteParams, onClearAnnouncement, search, steadyEffectiveQueue, steadyEntityKey, steadyNavigationParams]);

  const handleResetDefaultImperial = useCallback((stripReceiptState?: unknown) => {
    if (!evaluation || evaluation.age !== 4) return;
    const nextParams: FormationsSearchParams = {
      ...buildUpstreamParams(),
      ...batchToSearchParams({
        total: FORMATION_AGE_DEFAULT_POP[4],
        age: 4,
        explicitTotal: false,
        unlockTechIds: evaluation.activePaidUnlockIds,
        costTechIds: evaluation.activeCostTechIds,
      }),
    };
    const nextSearch = buildFormationsSearch(nextParams);
    setTotalDraftState(null);
    setPendingSteadyQueueState(null);
    clearSteadyDrafts();
    setLiftNoticeState(null);
    announceBatchText(nextSearch, '已恢复默认帝王假设（常规 3 分）。');
    onAnnounce();
    navigateRouteParams(nextParams, true, stripReceiptState);
    requestAnimationFrame(() => document.getElementById('fm-steady-pace-3')?.focus({ preventScroll: true }));
  }, [announceBatchText, buildUpstreamParams, clearSteadyDrafts, evaluation, navigateRouteParams, onAnnounce]);

  const handleApplySteadyArmy = useCallback((focusTarget: 'auto' | 'mode' = 'auto') => {
    if (!evaluation) return;
    const cur = currentSteadyValues();
    const prod = displayedBundle?.batch.production;
    const steady = prod?.steady;
    const nextParams: FormationsSearchParams = {
      ...buildUpstreamParams(),
      ...batchToSearchParams({
        total: FORMATION_AGE_DEFAULT_POP[4],
        age: 4,
        explicitTotal: false,
        unlockTechIds: evaluation.activePaidUnlockIds,
        costTechIds: evaluation.activeCostTechIds,
      }),
      ...steadyNavigationParams(cur, cur.mode === 'bldg' ? prod?.activeQueue : undefined),
    };
    const nextSearch = buildFormationsSearch(nextParams);
    setTotalDraftState(null);
    if (steady?.ok && steady.status === 'ok') {
      announceBatchText(nextSearch, `已恢复自动，按稳态余军 ${fmtPopMilli(steady.heroPopMilli + steady.remainingPopMilli)} 人口编队与核费。`);
      onAnnounce();
    } else {
      clearBatchAnnouncement();
      onClearAnnouncement();
    }
    navigateRouteParams(nextParams);
    requestAnimationFrame(() => {
      const targetEl =
        focusTarget === 'mode'
          ? document.querySelector<HTMLElement>(`[data-testid="fm-steady-mode-${cur.mode}"]`)
          : document.getElementById('fm-pop-auto');
      if (!targetEl) return;
      targetEl.focus({ preventScroll: true });
      const topbarBottom = document.querySelector('header.topbar')?.getBoundingClientRect().bottom ?? 0;
      const rect = targetEl.getBoundingClientRect();
      if (rect.top < topbarBottom + 16 || rect.bottom > window.innerHeight - 16) {
        window.scrollBy(0, rect.top - (topbarBottom + 16));
      }
    });
  }, [announceBatchText, buildUpstreamParams, clearBatchAnnouncement, currentSteadyValues, displayedBundle, evaluation, navigateRouteParams, onAnnounce, onClearAnnouncement, steadyNavigationParams]);

  const consumeResetFocus = useCallback(() => setResetFocusRequest(null), []);

  const handleConfirmProduction = useCallback(
    (rows: readonly FormationQueueRowSpec[]) => {
      if (!displayedBundle || !evaluation) return;
      const prod = displayedBundle.batch.production;
      const nextQueue = queueToSearchParams(rows, prod.defaultQueue);
      const queueChanged = Boolean(prod.queueError) || nextQueue.queue !== currentQueueParams().queue;
      const replaceSearch = queueChanged ? buildFormationsSearch({ ...buildUpstreamParams(), ...currentBatchParams(evaluation), ...nextQueue }) : undefined;
      const targetHref = buildProductionTargetHref(evaluation.civ, evaluation.age, prod.techIds, rows);
      setProductionModalOpen(false);
      navigateWithReturnSnapshot(targetHref, { civ: evaluation.civ, routeId: displayedBundle.view.route.id, domId: 'fm-production-confirm', ...(replaceSearch ? { replaceSearch } : {}) });
    },
    [buildUpstreamParams, currentQueueParams, displayedBundle, evaluation, navigateWithReturnSnapshot, setProductionModalOpen],
  );

  return {
    batchAnnouncement,
    clearBatchAnnouncement,
    productionModalOpen,
    setProductionModalOpen,
    totalDraft,
    totalDraftError,
    steadyScopeKey,
    steadyEffectiveQueue,
    steadySplitDraft,
    steadyCountDrafts,
    steadySplitInvalid,
    steadyCountInvalid,
    steadyAllPausedDraft,
    steadyDraftError,
    setSteadySplitDraft,
    setSteadyCountDraft,
    clearSteadyDrafts,
    hasLocalDraftError: Boolean(totalDraftError || steadyDraftError),
    hasTotalDraftError: Boolean(totalDraftError),
    minTotalLiftNotice,
    recordMinTotalLift,
    recordBudgetNotice,
    clearMinTotalLift,
    clearTotalDraft,
    handleTotalInputChange,
    handleStepTotal,
    handleRestoreValidTotal,
    handleToggleUnlockTech,
    handleToggleCostTech,
    handleResetBadBatchLink,
    resetFocusRequest,
    consumeResetFocus,
    handleResetTotalTo: commitTotal,
    handleUpdateSteady,
    handleApplySteadyArmy,
    handleResetDefaultImperial,
    handleConfirmProduction,
  };
}
