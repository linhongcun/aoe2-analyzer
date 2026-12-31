import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormationBatchEvaluation } from '../../../domain/civFormations';
import { FORMATION_AGE_DEFAULT_POP, FORMATION_BATCH_MAX_TOTAL } from '../../../domain/formationBatchAlloc';
import { parseQueueParam, type FormationTrialPopQuery } from '../../../domain/formationBatchRoute';
import { buildFormationsSearch, buildProductionTargetHref, formatQueueParam, type FormationQueueRowSpec, type FormationsSearchParams } from '../../../domain/formationRoute';
import { computeAutoClampedSplitOnFeitoriaIncrease } from '../../../domain/formationSplitBounds';
import { defaultFormationSteadyValues, type FormationSteadyQuery, type FormationSteadyQueryValues } from '../../../domain/formationSteadyRoute';
import { batchToSearchParams, fmtPopMilli, queueToSearchParams, steadyToSearchParams } from './formationQueryParams';
import {
  boundsFromSteady,
  buildNextSteadyValues,
  buildSplitClampSearch,
  evaluateSteadyDraftState,
  resolveFallbackQueueRows,
  type FormationSteadyControlPatch,
} from './formationSteadySplitActions';
export type { FormationSteadyControlPatch };
import type { ProjectedFormationBundle } from './formationsLoader';
import type { NavigateReturnOptions } from './useFormationsReturn';
import { useScopedAnnouncement } from './useScopedAnnouncement';
import { useSteadyFeedback } from './useSteadyFeedback';

export interface LocalDraftError {
  readonly message: string;
  readonly restoreTotal: number;
  readonly requiresCommit: boolean;
}

interface TotalDraftState {
  readonly fromSearch: string;
  readonly targetSearch: string | null;
  readonly value: string;
  readonly committed: boolean;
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
  readonly trialPopQuery?: FormationTrialPopQuery;
  readonly steadyMaxSplit?: number;
  readonly currentBaseParams: () => FormationsSearchParams;
  readonly navigateRouteParams: (params: FormationsSearchParams, replace?: boolean, state?: unknown) => void;
  readonly navigateRawSearch: (search: string, replace?: boolean, state?: unknown) => void;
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
    saxonTcCastles: ev.civ === 'Saxons' ? ev.saxonTcCastles : 0,
    explicitTotal: overrides.total !== undefined ? true : ev.hasExplicitTotal,
  });

const toggleId = (ids: readonly number[], id: number) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].sort((a, b) => a - b);

const sameUnitOrder = (a: readonly FormationQueueRowSpec[], b: readonly FormationQueueRowSpec[]) =>
  a.length === b.length && a.every((row, i) => row.unit === b[i]?.unit);

export function useFormationsBatchControls({
  search,
  locationKey,
  steadyQuery,
  trialPopQuery,
  steadyMaxSplit = 180,
  activeBundle,
  displayedBundle,
  projectionPending,
  announcementSuppressed,
  onAnnounce,
  onClearAnnouncement,
  currentBaseParams,
  navigateRouteParams,
  navigateRawSearch,
  navigateWithReturnSnapshot,
}: UseFormationsBatchControlsOptions) {
  const activeTrialTotal = trialPopQuery?.kind === 'valid' ? trialPopQuery.total : undefined;
  const { activePayload: activeBatchText, announce: announceBatchText, clear: clearBatchAnnouncement } = useScopedAnnouncement<string>(search);
  const steadyFeedback = useSteadyFeedback({
    search,
    activeBundle,
    projectionPending,
    paceMinutes: steadyQuery.kind === 'valid' ? steadyQuery.values.paceMinutes : 3,
  });
  const batchAnnouncement =
    !announcementSuppressed && activeBundle && !projectionPending
      ? (steadyFeedback.pendingAnnouncementText || activeBatchText || '')
      : '';
  const [modalState, setModalState] = useState({ key: '', open: false });
  const productionModalOpen = modalState.key === search && modalState.open;
  const setProductionModalOpen = useCallback((open: boolean) => setModalState({ key: search, open }), [search]);
  const [totalDraftState, setTotalDraftState] = useState<TotalDraftState | null>(null);
  const [liftNoticeState, setLiftNoticeState] = useState<{ search: string; text: string } | null>(null);
  const [resetFocusRequest, setResetFocusRequest] = useState<{ token: number; scope: string; total: number } | null>(null);
  const [steadySplitDraftState, setSteadySplitDraftState] = useState<{ scope: string; value: string } | null>(null);
  const [steadyCountDraftState, setSteadyCountDraftState] = useState<{ scope: string; drafts: Record<number, string> } | null>(null);
  const [pendingSteadyQueueState, setPendingSteadyQueueState] = useState<{ fromKey: string; fromSearch: string; entityKey: string; rows: readonly FormationQueueRowSpec[] } | null>(null);
  const [feitoriaAdjustState, setFeitoriaAdjustState] = useState<{ locationKey: string; search: string; text: string } | null>(null);
  const pendingSelfClampRef = useRef<{ expectedSearch: string; text: string } | null>(null);
  const evaluation = displayedBundle?.batch.evaluation ?? null;

  useEffect(() => {
    const onExternalNav = () => {
      setTotalDraftState(null);
      setSteadySplitDraftState(null);
      setSteadyCountDraftState(null);
      setFeitoriaAdjustState(null);
      pendingSelfClampRef.current = null;
    };
    window.addEventListener('popstate', onExternalNav);
    window.addEventListener('hashchange', onExternalNav);
    return () => {
      window.removeEventListener('popstate', onExternalNav);
      window.removeEventListener('hashchange', onExternalNav);
    };
  }, []);

  useEffect(() => {
    const pending = pendingSelfClampRef.current;
    if (pending && pending.expectedSearch === search) {
      pendingSelfClampRef.current = null;
      setFeitoriaAdjustState({ locationKey, search, text: pending.text });
    } else {
      pendingSelfClampRef.current = null;
      setFeitoriaAdjustState((prev) => (prev && prev.locationKey === locationKey && prev.search === search ? prev : null));
    }
  }, [locationKey, search]);

  const feitoriaAdjustNotice =
    feitoriaAdjustState && feitoriaAdjustState.locationKey === locationKey && feitoriaAdjustState.search === search
      ? feitoriaAdjustState.text
      : null;

  const { totalDraftError, hasActiveTotalDraft, totalDraft } = (() => {
    const matches = Boolean(totalDraftState && (totalDraftState.fromSearch === search || (totalDraftState.targetSearch !== null && totalDraftState.targetSearch === search)));
    const settled = Boolean(totalDraftState?.committed && !projectionPending && activeBundle && search === totalDraftState.targetSearch && String(activeBundle.batch.evaluation.total) === totalDraftState.value.trim());
    const active = matches && !settled;
    const draft = active && totalDraftState ? totalDraftState.value : String(evaluation?.total ?? FORMATION_AGE_DEFAULT_POP[4]);
    let err: LocalDraftError | null = null;
    if (active && totalDraftState && !totalDraftState.committed && evaluation) {
      const validTotal = Boolean(!evaluation.inPlaceError && evaluation.allocation.ok && evaluation.total >= evaluation.minTotal && evaluation.total <= FORMATION_BATCH_MAX_TOTAL);
      const trimmed = totalDraftState.value.trim();
      const parsed = POSITIVE_INT_RE.test(trimmed) ? Number(trimmed) : NaN;
      if (!Number.isSafeInteger(parsed) || parsed < evaluation.minTotal || parsed > FORMATION_BATCH_MAX_TOTAL) {
        err = validTotal
          ? { message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。仍按 ${evaluation.total} 人口计算。`, restoreTotal: evaluation.total, requiresCommit: false }
          : { message: `请输入 ${evaluation.minTotal} 至 ${FORMATION_BATCH_MAX_TOTAL} 的整数人口。`, restoreTotal: evaluation.inPlaceError?.suggestedTotal ?? evaluation.minTotal, requiresCommit: true };
      }
    }
    return { totalDraftError: err, hasActiveTotalDraft: active, totalDraft: draft };
  })();
  const minTotalLiftNotice = liftNoticeState && liftNoticeState.search === search ? liftNoticeState.text : null;

  const recordBudgetNotice = useCallback((nextSearch: string, text: string) => {
    setLiftNoticeState({ search: nextSearch, text });
  }, []);
  const recordMinTotalLift = useCallback((nextSearch: string, minTotal: number, nextN: number, fromTotal?: number) => {
    const text =
      fromTotal !== undefined
        ? `新搭配至少需要 ${minTotal} 人口，已将试算从 ${fromTotal} 调至 ${nextN} 人口。`
        : `新搭配至少需要 ${minTotal} 人口，已按 ${nextN} 人口显示。`;
    recordBudgetNotice(nextSearch, text);
  }, [recordBudgetNotice]);
  const clearMinTotalLift = useCallback(() => setLiftNoticeState(null), []);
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
      ? `${locationKey}|${search}|${steadyEntityKey}|${steadyValuesForScope.mode}|${steadyValuesForScope.splitVillagerPop}|${steadyValuesForScope.feitoria}|${steadyQueueUrlKey}`
      : '';
  const rawSplitDraftValue = steadySplitDraftState && steadySplitDraftState.scope === steadyScopeKey ? steadySplitDraftState.value : null;
  const steadySplitDraft = rawSplitDraftValue ?? String(steadyValuesForScope?.splitVillagerPop ?? 100);
  const steadyCountDrafts = steadyCountDraftState && steadyCountDraftState.scope === steadyScopeKey ? steadyCountDraftState.drafts : {};
  const displayedSteady = displayedBundle?.batch.production.steady?.ok ? displayedBundle.batch.production.steady : null;
  const steadyBounds = displayedSteady ? boundsFromSteady(displayedSteady) : null;
  const { steadySplitInvalid, steadyCountInvalid, steadyAllPausedDraft, steadyDraftError } = evaluateSteadyDraftState({
    isImperial: evaluation?.age === 4,
    mode: steadyValuesForScope?.mode,
    rawSplitDraftValue,
    steadyBounds,
    steadyMaxSplit,
    effectiveQueue: steadyEffectiveQueue,
    countDrafts: steadyCountDrafts,
  });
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

  const evalAge = evaluation?.age;
  const evalCiv = evaluation?.civ;
  const currentSteadyParams = useCallback((): Partial<FormationsSearchParams> => {
    if (evalAge !== 4 || steadyQuery.kind !== 'valid') return {};
    return steadyToSearchParams(steadyQuery, evalCiv);
  }, [evalAge, evalCiv, steadyQuery]);

  const commitTotal = useCallback(
    (nextTotal: number, rawDraft?: string) => {
      if (!evaluation || evaluation.linkError) return;
      steadyFeedback.clearFocus();
      steadyFeedback.clearAnnounce();
      clearBatchAnnouncement();
      onClearAnnouncement();
      const nextParams = { ...buildUpstreamParams(), ...currentBatchParams(evaluation, { total: nextTotal }), ...currentSteadyParams(), ...currentQueueParams() };
      const nextSearch = buildFormationsSearch(nextParams);
      setTotalDraftState(rawDraft !== undefined ? { fromSearch: search, targetSearch: nextSearch, value: rawDraft, committed: true } : null);
      setLiftNoticeState(null);
      setResetFocusRequest(null);
      navigateRouteParams(nextParams);
    },
    [buildUpstreamParams, clearBatchAnnouncement, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onClearAnnouncement, search, steadyFeedback],
  );

  const handleTotalInputChange = useCallback(
    (raw: string) => {
      if (!evaluation || evaluation.linkError) return;
      steadyFeedback.clearFocus();
      setResetFocusRequest(null);
      const trimmed = raw.trim();
      if (!POSITIVE_INT_RE.test(trimmed)) {
        setTotalDraftState({ fromSearch: search, targetSearch: null, value: raw, committed: false });
        return;
      }
      const parsed = Number(trimmed);
      if (Number.isSafeInteger(parsed) && parsed >= evaluation.minTotal && parsed <= FORMATION_BATCH_MAX_TOTAL) {
        commitTotal(parsed, raw);
      } else {
        setTotalDraftState({ fromSearch: search, targetSearch: null, value: raw, committed: false });
      }
    },
    [commitTotal, evaluation, search, steadyFeedback],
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
      const stc = evaluation.civ === 'Saxons' ? evaluation.saxonTcCastles : 0;
      const batchPart = evaluation.age === 4
        ? batchToSearchParams({ total: activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4], age: 4, explicitTotal: activeTrialTotal !== undefined, unlockTechIds: toggleId(evaluation.activePaidUnlockIds, techId), costTechIds: evaluation.activeCostTechIds, saxonTcCastles: stc })
        : currentBatchParams(evaluation, { unlockTechIds: toggleId(evaluation.activePaidUnlockIds, techId) });
      const nextParams = { ...buildUpstreamParams(), ...batchPart, ...currentSteadyParams(), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消假设研究${zh}` : `已假设研究${zh}`);
      onAnnounce();
      // issue 2584: 确认解锁科技不撤销刚从持续生产带回的回执
      navigateRouteParams(nextParams, true, 'preserve');
    },
    [activeTrialTotal, announceBatchText, buildUpstreamParams, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleToggleCostTech = useCallback(
    (techId: number, zh: string) => {
      if (!evaluation || evaluation.linkError) return;
      const has = evaluation.activeCostTechIds.includes(techId);
      const stc = evaluation.civ === 'Saxons' ? evaluation.saxonTcCastles : 0;
      const batchPart = evaluation.age === 4
        ? batchToSearchParams({ total: activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4], age: 4, explicitTotal: activeTrialTotal !== undefined, unlockTechIds: evaluation.activePaidUnlockIds, costTechIds: toggleId(evaluation.activeCostTechIds, techId), saxonTcCastles: stc })
        : currentBatchParams(evaluation, { costTechIds: toggleId(evaluation.activeCostTechIds, techId) });
      const nextParams = { ...buildUpstreamParams(), ...batchPart, ...currentSteadyParams(), ...currentQueueParams() };
      announceBatchText(buildFormationsSearch(nextParams), has ? `已取消${zh}` : `已计入${zh}`);
      onAnnounce();
      navigateRouteParams(nextParams);
    },
    [activeTrialTotal, announceBatchText, buildUpstreamParams, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams, onAnnounce],
  );

  const handleChangeSaxonControlled = useCallback((nextStc: number) => {
    if (!evaluation || evaluation.civ !== 'Saxons') return;
    const batchPart = evaluation.age === 4
      ? batchToSearchParams({ total: activeTrialTotal ?? FORMATION_AGE_DEFAULT_POP[4], age: 4, explicitTotal: activeTrialTotal !== undefined, unlockTechIds: evaluation.activePaidUnlockIds, costTechIds: evaluation.activeCostTechIds, saxonTcCastles: nextStc })
      : batchToSearchParams({ total: evaluation.total, age: evaluation.age, explicitTotal: evaluation.hasExplicitTotal, unlockTechIds: evaluation.activePaidUnlockIds, costTechIds: evaluation.activeCostTechIds, saxonTcCastles: nextStc });
    navigateRouteParams({ ...buildUpstreamParams(), ...batchPart, ...currentSteadyParams(), ...currentQueueParams() }, true);
  }, [activeTrialTotal, buildUpstreamParams, currentQueueParams, currentSteadyParams, evaluation, navigateRouteParams]);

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
    steadyFeedback.clearAnnounce();
    navigateRouteParams(nextParams);
    if (imperialAuto) steadyFeedback.scheduleFocus(nextSearch, 'pace-3');
  }, [announceBatchText, buildUpstreamParams, evaluation?.age, evaluation?.civ, navigateRouteParams, onAnnounce, search, steadyFeedback]);

  const currentSteadyValues = useCallback((): FormationSteadyQueryValues => {
    if (steadyQuery.kind === 'valid') return steadyQuery.values;
    return defaultFormationSteadyValues(displayedBundle?.batch.production.steady?.ok === true && displayedBundle.batch.production.steady.mode === 'bldg');
  }, [displayedBundle, steadyQuery]);

  const steadyNavigationParams = useCallback((values: FormationSteadyQueryValues, queueRows?: readonly FormationQueueRowSpec[]): FormationsSearchParams => {
    const query: FormationSteadyQuery = { kind: 'valid', values };
    const raw = steadyToSearchParams(query, evaluation?.civ);
    const params: { -readonly [K in keyof FormationsSearchParams]?: FormationsSearchParams[K] } = { ...raw };
    if (values.mode === 'bldg' && queueRows?.length) params.queue = formatQueueParam(queueRows);
    return params as FormationsSearchParams;
  }, [evaluation?.civ]);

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
    const clampRes =
      patch.feitoria !== undefined && displayedSteady
        ? computeAutoClampedSplitOnFeitoriaIncrease({
            mode: cur.mode,
            prevFeitoria: cur.feitoria,
            nextFeitoria: patch.feitoria,
            currentSplit: cur.splitVillagerPop,
            hasBadDraft: steadySplitInvalid,
            feitoriaUnitPopMilli: displayedSteady.feitoriaUnitPopMilli ?? null,
            popCapMilli: displayedSteady.popCapMilli,
            heroPopMilli: displayedSteady.heroPopMilli,
            fishingShipPopMilli: displayedSteady.fishingShipPopMilli,
            minExactMilli: displayedSteady.minExactMilli,
          })
        : ({ shouldClamp: false } as const);
    const values = buildNextSteadyValues(cur, patch, convertedSites, clampRes.shouldClamp ? clampRes.toSplit : undefined);
    const isModeOrPaceSwitch =
      (patch.mode !== undefined && patch.mode !== cur.mode) ||
      (patch.paceMinutes !== undefined && patch.paceMinutes !== cur.paceMinutes);
    const keepExplicitManual = !isModeOrPaceSwitch && activeTrialTotal !== undefined;
    const fallbackQueue =
      nextMode === 'bldg' && patch.queueRows === undefined && steadyEffectiveQueue.length === 0
        ? resolveFallbackQueueRows(prod.defaultQueue, prod.rowSites, cur.sites)
        : undefined;
    const queueRows = nextMode === 'bldg' ? (patch.queueRows ?? fallbackQueue ?? steadyEffectiveQueue) : undefined;
    const nextParams: FormationsSearchParams = {
      ...buildUpstreamParams(),
      ...batchToSearchParams({
        total: keepExplicitManual ? activeTrialTotal! : FORMATION_AGE_DEFAULT_POP[4],
        age: 4,
        explicitTotal: keepExplicitManual,
        unlockTechIds: evaluation?.activePaidUnlockIds ?? [],
        costTechIds: evaluation?.activeCostTechIds ?? [],
        saxonTcCastles: evaluation?.civ === 'Saxons' ? evaluation.saxonTcCastles : 0,
      }),
      ...steadyNavigationParams(values, queueRows),
    };
    const nextSearch = buildFormationsSearch(nextParams);
    if (nextMode === 'bldg' && queueRows?.length && steadyEntityKey) {
      setPendingSteadyQueueState({ fromKey: locationKey, fromSearch: search, entityKey: steadyEntityKey, rows: queueRows });
    } else {
      setPendingSteadyQueueState(null);
    }
    clearBatchAnnouncement();
    steadyFeedback.clearFocus();
    if (clampRes.shouldClamp) {
      pendingSelfClampRef.current = {
        expectedSearch: nextSearch,
        text: `增至 ${clampRes.nextFeitoria} 座，村民目标从 ${clampRes.fromSplit} 调至 ${clampRes.toSplit}。`,
      };
      steadyFeedback.clearAnnounce();
    } else {
      pendingSelfClampRef.current = null;
      setFeitoriaAdjustState(null);
      steadyFeedback.scheduleAnnounce(nextSearch);
    }
    onAnnounce();
    if (!keepExplicitManual) setTotalDraftState(null);
    clearSteadyDrafts();
    setLiftNoticeState(null);
    navigateRouteParams(nextParams);
  }, [activeTrialTotal, buildUpstreamParams, clearBatchAnnouncement, clearSteadyDrafts, currentSteadyValues, displayedBundle, displayedSteady, evaluation, locationKey, navigateRouteParams, onAnnounce, search, steadyEffectiveQueue, steadyEntityKey, steadyFeedback, steadyNavigationParams, steadySplitInvalid]);

  const handleApplySplitCapFix = useCallback((targetMax: number) => {
    const nextSearch = buildSplitClampSearch(search, targetMax);
    clearSteadyDrafts();
    pendingSelfClampRef.current = null;
    setFeitoriaAdjustState(null);
    steadyFeedback.clearAnnounce();
    announceBatchText(nextSearch, `村民目标已调至 ${targetMax}。`);
    onAnnounce();
    steadyFeedback.scheduleFocus(nextSearch, 'split-input');
    navigateRawSearch(nextSearch, true);
  }, [announceBatchText, clearSteadyDrafts, navigateRawSearch, onAnnounce, search, steadyFeedback]);

  const handleScheduleSupplyFocus = useCallback((hasFeitoria: boolean) => {
    steadyFeedback.scheduleFocus(search, hasFeitoria ? 'feit-input' : 'supply-toggle');
  }, [search, steadyFeedback]);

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
    steadyFeedback.clearAnnounce();
    announceBatchText(nextSearch, '已恢复默认帝王假设（常规 3 分）。');
    onAnnounce();
    steadyFeedback.scheduleFocus(nextSearch, 'pace-3');
    navigateRouteParams(nextParams, true, stripReceiptState);
  }, [announceBatchText, buildUpstreamParams, clearSteadyDrafts, evaluation, navigateRouteParams, onAnnounce, steadyFeedback]);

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
        saxonTcCastles: evaluation.civ === 'Saxons' ? evaluation.saxonTcCastles : 0,
      }),
      ...steadyNavigationParams(cur, cur.mode === 'bldg' ? prod?.activeQueue : undefined),
    };
    const nextSearch = buildFormationsSearch(nextParams);
    setTotalDraftState(null);
    steadyFeedback.clearAnnounce();
    if (steady?.ok && steady.status === 'ok') {
      announceBatchText(nextSearch, `已恢复自动，按稳态余军 ${fmtPopMilli(steady.heroPopMilli + steady.remainingPopMilli)} 人口编队与核费。`);
      onAnnounce();
    } else {
      clearBatchAnnouncement();
      onClearAnnouncement();
    }
    steadyFeedback.scheduleFocus(nextSearch, focusTarget, cur.mode);
    navigateRouteParams(nextParams);
  }, [announceBatchText, buildUpstreamParams, clearBatchAnnouncement, currentSteadyValues, displayedBundle, evaluation, navigateRouteParams, onAnnounce, onClearAnnouncement, steadyFeedback, steadyNavigationParams]);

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
    batchAnnouncement, clearBatchAnnouncement, productionModalOpen, setProductionModalOpen,
    hasActiveTotalDraft, totalDraft, totalDraftError, steadyScopeKey, steadyEffectiveQueue,
    rawSplitDraftValue, steadySplitDraft, steadyCountDrafts, steadySplitInvalid, steadyCountInvalid,
    steadyAllPausedDraft, steadyDraftError, feitoriaAdjustNotice, setSteadySplitDraft, setSteadyCountDraft,
    clearSteadyDrafts, hasLocalDraftError: Boolean(totalDraftError || steadyDraftError),
    hasTotalDraftError: Boolean(totalDraftError), minTotalLiftNotice, recordMinTotalLift, recordBudgetNotice,
    clearMinTotalLift, clearTotalDraft, handleTotalInputChange, handleStepTotal, handleRestoreValidTotal,
    handleToggleUnlockTech, handleToggleCostTech, handleChangeSaxonControlled, handleResetBadBatchLink,
    resetFocusRequest, consumeResetFocus, handleResetTotalTo: commitTotal, handleUpdateSteady,
    handleApplySplitCapFix, handleScheduleSupplyFocus, handleApplySteadyArmy, handleResetDefaultImperial,
    handleConfirmProduction,
  };
}
