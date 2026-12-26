/** 自定义规划器状态机：默认基准预演、URL 为分享真源、四图 16 档与两项试算同源调度，防迟到回调覆盖。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { getLoadedMapModel, getMapModelsVersion, loadMapModel, subscribeMapModels } from '../../../data/mapModelsLoader';
import { resolveOpeningState, type CustomBuildOverrides, type CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { resolveSandboxMapCapability } from '../../../domain/sandboxMapCapability';
import type { SandboxReadingSnapshot } from '../../../domain/sandboxTimelineContract';
import type { Trees } from '../../../domain/types';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { hasPendingSandboxLegacyClean, isStrictEmptySandboxSearch } from '../sandboxLegacyKeys';
import { reconcileDraftForCivAge, rulesForCustomBuild } from './customBuildCatalog';
import {
  cloneCustomBuildDraft, customBuildConfigKey, decodeCustomBuildQuery, DEFAULT_CUSTOM_BUILD_DRAFT,
  encodeCustomBuildQuery, type CustomBuildDraft, type OpeningDecodeError, type SandboxMapRequestError,
} from './customBuildCodec';
import { previewSteadyState, recommendationsFromResult, stripDraftOverrides } from './plannerAdapter';
import { DEFAULT_SANDBOX_CONFIG_KEY, readDefaultPreviewCache } from './sandboxDefaultPreviewCache';
import {
  consumeSandboxAutoPreviewCancelled, markSandboxAutoPreviewCancelled, migrateSandboxHistoryKey,
  readSandboxHistoryEntry, writeSandboxHistoryEntry, type SandboxHistoryEntrySnapshot, type SandboxHistoryReadingState,
} from './sandboxHistoryStore';
import { requiredForDraft } from './sandboxMapModelRequirement';
import {
  AUTO_PREVIEW_FAILED_COPY, computeSandboxReplayState, onlyCivDiffers, overridesSignature, SOLVE_FAILED_COPY,
  type AutoPreviewPhase, type ExecuteSolveOptions, type FailedMapSwitchIntent, type PendingUrlWrite,
  type PlannerResultBundle, type SandboxCommitIntent, type SandboxReplayState, type UpdateDraftOptions,
} from './sandboxPlannerHelpers';
import {
  bundleRefFromBundle, computeInitialPlannerState, computeNextSolveBundle, loadMissingModelsForHistory, resolveSolveInput,
} from './sandboxSolveExecutor';

export type { AutoPreviewPhase, PlannerResultBundle, SandboxCommitIntent, SandboxReplayState, UpdateDraftOptions };
export { computeSandboxReplayState };
export const hasPendingParentClean = (params: URLSearchParams): boolean => hasPendingSandboxLegacyClean(params);
const copyDraft = (draft: CustomBuildDraft) => cloneCustomBuildDraft(draft);

export function useCustomBuildPlanner(core: Core, trees: Trees, options?: { readonly initialAutoPreviewCancelled?: boolean }) {
  const mapModelsVersion = useSyncExternalStore(subscribeMapModels, getMapModelsVersion, getMapModelsVersion);
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const parse = useCallback((text: string) => decodeCustomBuildQuery(new URLSearchParams(text), rulesFor), [rulesFor]);

  const [initial] = useState(() =>
    computeInitialPlannerState({ ctx, rulesFor, query: sp.toString(), locationKey: location.key, initialAutoPreviewCancelled: options?.initialAutoPreviewCancelled }),
  );
  const [draft, setDraft] = useState(initial.draft);
  const [notices, setNotices] = useState(initial.notices);
  const [mapRequestError, setMapRequestError] = useState<SandboxMapRequestError | null>(initial.mapRequestError);
  const [openingDecodeError, setOpeningDecodeError] = useState<OpeningDecodeError | null>(initial.openingDecodeError);
  const [unknown, setUnknown] = useState(initial.unknown);
  const [preservedFuture, setPreservedFuture] = useState(initial.preservedFutureParams);
  const [bundle, setBundle] = useState<PlannerResultBundle | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [isSolving, setIsSolving] = useState(false);
  const [isMapSwitching, setIsMapSwitching] = useState(false);
  const [solveError, setSolveError] = useState<string | null>(null);
  const [autoPreviewPhase, setAutoPreviewPhase] = useState<AutoPreviewPhase>(initial.initialAutoPreviewPhase);
  const [autoPreviewError, setAutoPreviewError] = useState<string | null>(null);
  const [externalSyncSeq, setExternalSyncSeq] = useState(0);
  const [initialSolveDone, setInitialSolveDone] = useState(false);
  const [initialEditingPlan] = useState(initial.initialEditingPlan);
  const [restoredEditingPlan, setRestoredEditingPlan] = useState(initial.initialEditingPlan);
  const [restoredReadingState, setRestoredReadingState] = useState<SandboxHistoryReadingState | null>(initial.historySnap?.reading ?? null);
  const [restoredReadingSeq, setRestoredReadingSeq] = useState(0);

  const isMountedRef = useRef(true);
  const mapSwitchSeqRef = useRef(0);
  const pendingMapSwitchRef = useRef<{ readonly seq: number; readonly requiredModelId: string } | null>(null);
  const failedSwitchIntentRef = useRef<FailedMapSwitchIntent | null>(null);
  const draftRef = useRef(draft), bundleRef = useRef(bundle);
  const mapRequestErrorRef = useRef(mapRequestError), openingDecodeErrorRef = useRef(openingDecodeError), openingDraftErrorsRef = useRef(false);
  const unknownRef = useRef(unknown), preservedFutureRef = useRef(preservedFuture);
  const editingPlanRef = useRef(initialEditingPlan), cancelledAutoPreviewRef = useRef(initial.cancelledOnMount);
  const autoPreviewPhaseRef = useRef<AutoPreviewPhase>(autoPreviewPhase);
  const readingStateRef = useRef<SandboxHistoryReadingState | null>(initial.historySnap?.reading ?? null);
  const setSpRef = useRef(setSp), spRef = useRef(sp), locationKeyRef = useRef(location.key);
  const navigationTypeRef = useRef(navigationType), locationStateRef = useRef(location.state);
  const civUrlSyncGenRef = useRef(0), didInitialSolve = useRef(false), didCleanInitialHerd = useRef(false);
  const lastUrl = useRef(sp.toString()), lastLocationKey = useRef(location.key);
  const pendingUrlWrites = useRef<PendingUrlWrite[]>([]);
  const solveToken = useRef(0), resultGenRef = useRef(0);
  const lastSolveRef = useRef<{ input: CustomBuildDraft; options: ExecuteSolveOptions } | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baselineCache = useRef(new Map<string, CustomBuildPlanResult>());

  useEffect(() => { setSpRef.current = setSp; }, [setSp]);
  useEffect(() => { autoPreviewPhaseRef.current = autoPreviewPhase; }, [autoPreviewPhase]);
  useLayoutEffect(() => {
    spRef.current = sp; locationKeyRef.current = location.key;
    navigationTypeRef.current = navigationType; locationStateRef.current = location.state;
  }, [sp, location.key, navigationType, location.state]);

  const setEditingPlanRefValue = useCallback((val: boolean) => { editingPlanRef.current = val; }, []);
  const clearMapRequestError = useCallback(() => { mapRequestErrorRef.current = null; setMapRequestError(null); }, []);
  const clearOpeningDecodeError = useCallback(() => { openingDecodeErrorRef.current = null; setOpeningDecodeError(null); }, []);
  const setOpeningDraftErrors = useCallback((hasErrors: boolean) => { openingDraftErrorsRef.current = hasErrors; }, []);
  const clearRestoredReading = useCallback(() => {
    readingStateRef.current = null;
    setRestoredReadingState(null);
    setRestoredReadingSeq((v) => v + 1);
  }, []);
  const syncDecodedEntryMeta = useCallback((decoded: ReturnType<typeof decodeCustomBuildQuery>, nextNotices: readonly string[]) => {
    unknownRef.current = decoded.unknown; setUnknown(decoded.unknown);
    preservedFutureRef.current = decoded.preservedFutureParams; setPreservedFuture(decoded.preservedFutureParams);
    mapRequestErrorRef.current = decoded.mapRequestError; setMapRequestError(decoded.mapRequestError);
    openingDecodeErrorRef.current = decoded.openingDecodeError; setOpeningDecodeError(decoded.openingDecodeError);
    openingDraftErrorsRef.current = false;
    setNotices([...nextNotices]); setStatusMessage(''); setSolveError(null);
  }, []);
  const clearDecodedEntryState = useCallback(() => {
    unknownRef.current = []; setUnknown([]);
    preservedFutureRef.current = []; setPreservedFuture([]);
    mapRequestErrorRef.current = null; setMapRequestError(null);
    openingDecodeErrorRef.current = null; setOpeningDecodeError(null);
    openingDraftErrorsRef.current = false;
    setNotices([]); setStatusMessage(''); setSolveError(null);
    lastSolveRef.current = null;
  }, []);

  const persistHistory = useCallback((ov?: { editingPlan?: boolean; cancelled?: boolean; bundleOverride?: PlannerResultBundle | null; draftOverride?: CustomBuildDraft; key?: string; search?: string }) => {
    const key = ov?.key ?? locationKeyRef.current;
    const search = ov?.search ?? spRef.current.toString();
    // 外部导航尚在 rAF 待处理窗口内时禁止用旧 draft/bundle 污染新 URL 的历史槽位（issue 2620）。
    if (ov?.search === undefined && (search !== lastUrl.current || key !== lastLocationKey.current)) return;
    if (hasPendingParentClean(new URLSearchParams(search))) return;
    writeSandboxHistoryEntry({
      key, search, draft: ov?.draftOverride ?? draftRef.current,
      editingPlan: ov?.editingPlan ?? editingPlanRef.current,
      cancelledAutoPreview: ov?.cancelled ?? cancelledAutoPreviewRef.current,
      resolvedBundleRef: bundleRefFromBundle(ov?.bundleOverride !== undefined ? ov.bundleOverride : bundleRef.current),
      reading: readingStateRef.current,
    });
  }, []);

  const saveReadingSnapshot = useCallback((snap: SandboxReadingSnapshot) => {
    readingStateRef.current = {
      configKey: snap.plan.configKey, currentTenth: snap.currentTenth, rate: snap.rate,
      activeTab: snap.activeTab, selectedStepIndex: snap.selectedStepIndex, filter: snap.filter,
    };
    persistHistory();
  }, [persistHistory]);

  const stripHerdFromUrl = useCallback((state: unknown) => {
    setSpRef.current((prev) => {
      if (!prev.has('herd')) return prev;
      const next = new URLSearchParams(prev);
      next.delete('herd');
      lastUrl.current = next.toString();
      return next;
    }, { replace: true, state });
  }, []);

  const writeUrl = useCallback((nextDraft: CustomBuildDraft, generated: boolean, opts: { replace?: boolean; preserveLocationState?: unknown } = {}) => {
    const query = encodeCustomBuildQuery(nextDraft, { generated, unknown: unknownRef.current, preservedFutureParams: preservedFutureRef.current });
    const replace = opts.replace ?? true;
    const stateUnchanged = opts.preserveLocationState === undefined || Object.is(opts.preserveLocationState, locationStateRef.current);
    if (replace && query === spRef.current.toString() && stateUnchanged) { lastUrl.current = query; return; }
    pendingUrlWrites.current = [...pendingUrlWrites.current.filter((item) => item.query !== query), { key: locationKeyRef.current, query, navigationType: replace ? ('REPLACE' as const) : ('PUSH' as const) }].slice(-12);
    lastUrl.current = query;
    setSpRef.current(query, opts.preserveLocationState !== undefined ? { replace, state: opts.preserveLocationState } : { replace });
  }, []);

  const syncMapInUrl = useCallback((nextMapId: string | null) => {
    const cur = draftRef.current;
    writeUrl({ ...copyDraft(cur), mapId: nextMapId, tier: nextMapId === null || nextMapId === 'black-forest' ? 'typical' : cur.tier, herd: nextMapId === null || nextMapId === 'nomad' ? 'sheep' : cur.herd }, false, { replace: true });
  }, [writeUrl]);

  const markInitialSolveDone = useCallback(() => { didInitialSolve.current = true; setInitialSolveDone(true); }, []);
  const commitDraft = useCallback((next: CustomBuildDraft, opts: { generated?: boolean; replace?: boolean; sync?: boolean } = {}) => {
    draftRef.current = next; setDraft(next);
    if (opts.sync === true) writeUrl(next, opts.generated ?? bundleRef.current !== null, { replace: opts.replace ?? true });
  }, [writeUrl]);
  const isCurrentDirty = useCallback(() => !!bundleRef.current && customBuildConfigKey(bundleRef.current.draft) !== customBuildConfigKey(draftRef.current), []);

  const restoreDefaultFromCache = useCallback((preserve?: { draft: CustomBuildDraft; editingPlan: boolean }): boolean => {
    const cached = readDefaultPreviewCache();
    if (!cached) return false;
    // 暖缓存同步填入当前挂载的 baselineCache，确保首次 25->26 微调底层 planDraft 仅执行 1 次（issue 2620）。
    if (baselineCache.current.size >= 8) baselineCache.current.delete(baselineCache.current.keys().next().value!);
    baselineCache.current.set(cached.configKey, cached.baseline);
    const nextBundle: PlannerResultBundle = {
      kind: 'plan', trialKind: null, isDefaultPreview: true, resultGeneration: ++resultGenRef.current,
      draft: copyDraft(cached.draft), result: cached.result, baseline: cached.baseline,
      recommendations: cached.recommendations, blackForestChoke: null,
    };
    const nextDraft = preserve ? copyDraft(preserve.draft) : copyDraft(cached.draft);
    const nextEditing = preserve ? preserve.editingPlan : false;
    draftRef.current = nextDraft; setDraft(nextDraft);
    editingPlanRef.current = nextEditing;
    setRestoredEditingPlan(nextEditing);
    bundleRef.current = nextBundle; setBundle(nextBundle);
    setSolveError(null); setAutoPreviewError(null); setAutoPreviewPhase('ready'); setIsSolving(false);
    markInitialSolveDone();
    persistHistory({ bundleOverride: nextBundle, draftOverride: nextDraft, editingPlan: nextEditing, cancelled: false });
    return true;
  }, [markInitialSolveDone, persistHistory]);

  const executeSolve = useCallback((input: CustomBuildDraft, opts: ExecuteSolveOptions = {}) => {
    setIsSolving(true); setSolveError(null);
    try {
      const solveInput = resolveSolveInput(bundleRef.current, input, opts);
      if (!opts.dontUpdateLastSolve && !opts.isDefaultPreview) {
        lastSolveRef.current = { input: copyDraft(solveInput), options: { ...opts, skipUrlWrite: false } };
      }
      const { bundle: nextBundle, nomadWriteGenerated } = computeNextSolveBundle({
        ctx, solveInput, opts, baselineCache: baselineCache.current, nextGen: () => ++resultGenRef.current, curSearch: spRef.current.toString(),
      });
      bundleRef.current = nextBundle; setBundle(nextBundle);
      if (opts.isDefaultPreview) { setAutoPreviewError(null); setAutoPreviewPhase('ready'); }
      if (!opts.dontUpdateLastSolve && nextBundle.kind === 'plan' && draftRef.current.step !== solveInput.step) {
        commitDraft({ ...copyDraft(draftRef.current), step: solveInput.step });
      }
      setIsSolving(false);
      if (!opts.skipUrlWrite) {
        if (nextBundle.kind === 'nomad_trial') {
          if (nomadWriteGenerated !== null) writeUrl(solveInput, nomadWriteGenerated, { replace: opts.replace ?? true, preserveLocationState: opts.preserveLocationState });
        } else {
          writeUrl(solveInput, true, { replace: opts.replace ?? true, preserveLocationState: opts.preserveLocationState });
        }
      }
      setStatusMessage(opts.message ?? '');
      persistHistory({ bundleOverride: nextBundle, draftOverride: opts.dontUpdateLastSolve ? draftRef.current : solveInput, editingPlan: opts.dontUpdateLastSolve ? editingPlanRef.current : false });
      if (opts.focus !== false) requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus());
    } catch {
      setIsSolving(false); setStatusMessage('');
      if (opts.isDefaultPreview) { setAutoPreviewError(AUTO_PREVIEW_FAILED_COPY); setAutoPreviewPhase('error'); }
      else {
        setSolveError(SOLVE_FAILED_COPY);
        if (opts.focus !== false) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="cbo-solve-error"] button')?.focus());
      }
    }
  }, [ctx, writeUrl, commitDraft, persistHistory]);

  const solve = useCallback((input: CustomBuildDraft, opts: ExecuteSolveOptions & { debounceMs?: number } = {}) => {
    if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
    const token = ++solveToken.current;
    const run = () => {
      if (token !== solveToken.current) return;
      if (customBuildConfigKey(input) !== customBuildConfigKey(draftRef.current)) { setIsSolving(false); return; }
      executeSolve(input, opts);
    };
    setSolveError(null); setIsSolving(true);
    if (opts.debounceMs && opts.debounceMs > 0) debounceTimer.current = setTimeout(() => { debounceTimer.current = null; requestAnimationFrame(run); }, opts.debounceMs);
    else requestAnimationFrame(() => requestAnimationFrame(run));
  }, [executeSolve]);

  const invalidatePendingMapSwitch = useCallback(() => {
    const seq = ++mapSwitchSeqRef.current;
    ++solveToken.current;
    if (debounceTimer.current) { clearTimeout(debounceTimer.current); debounceTimer.current = null; }
    setIsSolving(false); pendingMapSwitchRef.current = null; setIsMapSwitching(false);
    failedSwitchIntentRef.current = null; setSolveError(null);
    return seq;
  }, []);
  const cancelPendingMapSwitch = useCallback(() => { invalidatePendingMapSwitch(); }, [invalidatePendingMapSwitch]);
  const hasPendingOrFailedMapSwitch = useCallback(() => pendingMapSwitchRef.current !== null || failedSwitchIntentRef.current !== null, []);

  const cancelAutoPreviewToManual = useCallback(() => {
    ++solveToken.current;
    cancelledAutoPreviewRef.current = true;
    markSandboxAutoPreviewCancelled(locationKeyRef.current, hasPendingParentClean(spRef.current));
    editingPlanRef.current = true;
    setAutoPreviewError(null); setAutoPreviewPhase('cancelled'); setIsSolving(false);
    persistHistory({ editingPlan: true, cancelled: true, bundleOverride: null });
    requestAnimationFrame(() => document.getElementById('bociv')?.focus({ preventScroll: true }));
  }, [persistHistory]);

  const retryAutoPreview = useCallback(() => {
    if (cancelledAutoPreviewRef.current || !isStrictEmptySandboxSearch(spRef.current)) return;
    setAutoPreviewError(null); setAutoPreviewPhase('loading');
    const token = ++solveToken.current;
    requestAnimationFrame(() => {
      if (token !== solveToken.current || cancelledAutoPreviewRef.current) return;
      if (!isStrictEmptySandboxSearch(spRef.current) || pendingMapSwitchRef.current !== null) return;
      markInitialSolveDone();
      executeSolve(copyDraft(DEFAULT_CUSTOM_BUILD_DRAFT), { isDefaultPreview: true, skipUrlWrite: true, focus: false, dontUpdateLastSolve: true });
    });
  }, [executeSolve, markInitialSolveDone]);

  const commitMergedDraft = useCallback(
    (reconciled: ReturnType<typeof reconcileDraftForCivAge>, prevHerd: CustomBuildDraft['herd'], opts: UpdateDraftOptions) => {
      const intent: SandboxCommitIntent = opts.intent ?? 'formEdit';
      const herdChanged = reconciled.draft.herd !== prevHerd;
      const shouldSync = bundleRef.current === null && (Boolean(opts.syncUrl) || (intent !== 'formEdit' && herdChanged));
      commitDraft(reconciled.draft, { sync: shouldSync, generated: false, replace: true });
      const message = [...reconciled.notices, ...(opts.message ? [opts.message] : [])].join(' ');
      if (message) setStatusMessage(message);
      persistHistory({ draftOverride: reconciled.draft });
      // 显式结果变更（resultTweak / counterfactualApply）放行单次重算（含默认基准方案，issue 2620）。
      const curBundle = bundleRef.current;
      const isDefaultCur = curBundle?.kind === 'plan' && curBundle.isDefaultPreview;
      const isExplicitResultMutation =
        (intent === 'resultTweak' || intent === 'counterfactualApply') && !editingPlanRef.current && !isCurrentDirty() && curBundle?.kind === 'plan';
      const allowImplicitSolve = intent !== 'formEdit' && !editingPlanRef.current && !isDefaultCur;
      const shouldSolve =
        isExplicitResultMutation ||
        (allowImplicitSolve && Boolean(curBundle) && ((herdChanged && curBundle!.kind === 'plan' && curBundle!.trialKind === null) || Boolean(opts.autosolve)));
      if (shouldSolve) solve(reconciled.draft, { focus: false, message: message || undefined, debounceMs: opts.debounceMs, isDefaultPreview: false, skipUrlWrite: false });
    },
    [commitDraft, solve, isCurrentDirty, persistHistory],
  );

  // 模型先于下一帧到达时同步消费尚未落入 draftRef 的纯文明 REPLACE，防同帧竞态丢失文明（issue 2624）。
  const syncPendingCivFromUrl = useCallback((): CustomBuildDraft => {
    const curUrl = spRef.current.toString();
    if (curUrl === lastUrl.current || navigationTypeRef.current !== 'REPLACE' || (initial.hasPlanKeys && !didInitialSolve.current)) return draftRef.current;
    if (!onlyCivDiffers(lastUrl.current, curUrl)) return draftRef.current;
    if (pendingUrlWrites.current.some((item) => item.query === curUrl && item.navigationType === 'REPLACE')) return draftRef.current;
    civUrlSyncGenRef.current += 1; lastUrl.current = curUrl; didCleanInitialHerd.current = true;
    const nextCiv = civByEn(spRef.current.get('civ') ?? '')?.en ?? 'Generic';
    if (nextCiv === draftRef.current.civ) return draftRef.current;
    const reconciled = reconcileDraftForCivAge(ctx, { ...copyDraft(draftRef.current), civ: nextCiv });
    draftRef.current = reconciled.draft; setDraft(reconciled.draft);
    if (reconciled.notices.length) setStatusMessage(reconciled.notices.join(' '));
    return reconciled.draft;
  }, [ctx, initial.hasPlanKeys]);

  const dispatchMapAwareIntent = useCallback((mutate: (draft: CustomBuildDraft) => CustomBuildDraft, opts: UpdateDraftOptions = {}) => {
    if (autoPreviewPhaseRef.current === 'loading') { ++solveToken.current; setAutoPreviewPhase('cancelled'); }
    const prevDraft = draftRef.current, prevHerd = prevDraft.herd;
    const previewMerged = reconcileDraftForCivAge(ctx, mutate(copyDraft(prevDraft)));
    const requiredModelId = requiredForDraft(previewMerged.draft);
    const mapOrPresetChanged = previewMerged.draft.mapId !== prevDraft.mapId || previewMerged.draft.opening.preset !== prevDraft.opening.preset;
    // 等待期仅修改文明/目标/建筑时保留在途地图加载，就绪后基于最新 draftRef 重合并（issue 2624）。
    if (pendingMapSwitchRef.current !== null && !opts.manual && !mapOrPresetChanged) { commitMergedDraft(previewMerged, prevHerd, opts); return; }
    const seq = invalidatePendingMapSwitch();
    if (requiredModelId === null || getLoadedMapModel(requiredModelId, '1v1')) { commitMergedDraft(previewMerged, prevHerd, opts); return; }
    pendingMapSwitchRef.current = { seq, requiredModelId }; setIsMapSwitching(true);
    const isCurrent = () => isMountedRef.current && mapSwitchSeqRef.current === seq;
    void loadMapModel(requiredModelId, '1v1')
      .then(() => {
        if (!isCurrent()) return;
        const latestDraft = syncPendingCivFromUrl();
        const merged = reconcileDraftForCivAge(ctx, mutate(copyDraft(latestDraft)));
        pendingMapSwitchRef.current = null; setIsMapSwitching(false);
        if (requiredForDraft(merged.draft) !== requiredModelId) return;
        commitMergedDraft(merged, latestDraft.herd, opts);
      })
      .catch((error: unknown) => {
        if (!isCurrent()) return;
        handleDynamicImportError(error, () => {
          if (!isCurrent()) return;
          pendingMapSwitchRef.current = null; setIsMapSwitching(false);
          failedSwitchIntentRef.current = { requiredModelId, mutate, options: opts };
          setSolveError(SOLVE_FAILED_COPY);
        }, { manual: Boolean(opts.manual), shouldProceed: isCurrent });
      });
  }, [ctx, invalidatePendingMapSwitch, commitMergedDraft, syncPendingCivFromUrl]);

  const retrySolve = useCallback(() => {
    const failed = failedSwitchIntentRef.current;
    if (failed) { dispatchMapAwareIntent(failed.mutate, { ...failed.options, manual: true }); return; }
    const last = lastSolveRef.current;
    if (!last) return;
    const input = customBuildConfigKey(last.input) === customBuildConfigKey(draftRef.current) ? copyDraft(last.input) : copyDraft(draftRef.current);
    solve(input, { ...last.options, focus: true, debounceMs: 0 });
  }, [dispatchMapAwareIntent, solve]);

  const restoreHistoryEntry = useCallback((snap: SandboxHistoryEntrySnapshot, seq: number) => {
    const isCurrent = () => isMountedRef.current && mapSwitchSeqRef.current === seq;
    const apply = () => {
      markInitialSolveDone();
      cancelledAutoPreviewRef.current = snap.cancelledAutoPreview;
      editingPlanRef.current = snap.editingPlan;
      setRestoredEditingPlan(snap.editingPlan);
      readingStateRef.current = snap.reading ? { ...snap.reading } : null;
      setRestoredReadingState(snap.reading ? { ...snap.reading } : null);
      setRestoredReadingSeq((v) => v + 1);
      const decoded = parse(snap.search);
      syncDecodedEntryMeta(decoded, decoded.notices);
      draftRef.current = copyDraft(snap.draft); setDraft(draftRef.current); setExternalSyncSeq((v) => v + 1);
      const refBundle = snap.resolvedBundleRef;
      if (!refBundle) { bundleRef.current = null; setBundle(null); lastSolveRef.current = null; setAutoPreviewPhase(snap.cancelledAutoPreview ? 'cancelled' : 'idle'); return; }
      if (refBundle.kind === 'plan' && refBundle.isDefaultPreview && restoreDefaultFromCache({ draft: snap.draft, editingPlan: snap.editingPlan })) return;
      executeSolve(refBundle.bundleDraft, { focus: false, skipUrlWrite: true, isDefaultPreview: refBundle.kind === 'plan' && refBundle.isDefaultPreview, preserveExplicitStep: true, dontUpdateLastSolve: true });
      draftRef.current = copyDraft(snap.draft); setDraft(draftRef.current); editingPlanRef.current = snap.editingPlan;
      setRestoredEditingPlan(snap.editingPlan);
      persistHistory({ draftOverride: draftRef.current, editingPlan: snap.editingPlan });
    };
    const loading = loadMissingModelsForHistory(snap);
    if (!loading) { apply(); return; }
    setIsMapSwitching(true);
    void loading.then(() => { if (!isCurrent()) return; setIsMapSwitching(false); apply(); }).catch((error: unknown) => {
      if (!isCurrent()) return;
      handleDynamicImportError(error, () => { if (!isCurrent()) return; setIsMapSwitching(false); setSolveError(SOLVE_FAILED_COPY); }, { manual: false, shouldProceed: isCurrent });
    });
  }, [executeSolve, markInitialSolveDone, parse, persistHistory, restoreDefaultFromCache, syncDecodedEntryMeta]);

  const didFocusColdCancelRef = useRef(false);
  useEffect(() => {
    // 冷载分包期间点击/按 Enter「改为手动配置」，表单就绪后将焦点交给文明按钮（issue 2620）。
    if (didFocusColdCancelRef.current || !options?.initialAutoPreviewCancelled || autoPreviewPhase !== 'cancelled') return;
    didFocusColdCancelRef.current = true;
    const f1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => document.getElementById('bociv')?.focus({ preventScroll: true }));
    });
    return () => cancelAnimationFrame(f1);
  }, [options?.initialAutoPreviewCancelled, autoPreviewPhase]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; mapSwitchSeqRef.current += 1; if (debounceTimer.current) clearTimeout(debounceTimer.current); };
  }, []);

  useEffect(() => {
    if (hasPendingParentClean(sp) || didInitialSolve.current || sp.toString() !== lastUrl.current) return;
    if (initial.historySnap) {
      consumeSandboxAutoPreviewCancelled(initial.initialKey);
      const seq = mapSwitchSeqRef.current;
      const frame = requestAnimationFrame(() => restoreHistoryEntry(initial.historySnap!, seq));
      return () => cancelAnimationFrame(frame);
    }
    if (initial.hasPlanKeys) {
      const token = ++solveToken.current;
      const frame = requestAnimationFrame(() => {
        if (token !== solveToken.current || didInitialSolve.current) return;
        markInitialSolveDone(); executeSolve(initial.draft, { focus: false, preserveLocationState: location.state, preserveExplicitStep: true });
      });
      return () => cancelAnimationFrame(frame);
    }
    if (initial.isStrictEmpty) {
      if (consumeSandboxAutoPreviewCancelled(location.key) || cancelledAutoPreviewRef.current) {
        cancelledAutoPreviewRef.current = true; editingPlanRef.current = true; markInitialSolveDone(); setAutoPreviewPhase('cancelled');
        persistHistory({ editingPlan: true, cancelled: true, bundleOverride: null }); return;
      }
      if (restoreDefaultFromCache()) return;
      const token = ++solveToken.current;
      const frame = requestAnimationFrame(() => {
        if (token !== solveToken.current || didInitialSolve.current || cancelledAutoPreviewRef.current) return;
        if (!isStrictEmptySandboxSearch(spRef.current) || pendingMapSwitchRef.current !== null || customBuildConfigKey(draftRef.current) !== DEFAULT_SANDBOX_CONFIG_KEY) return;
        markInitialSolveDone();
        executeSolve(copyDraft(DEFAULT_CUSTOM_BUILD_DRAFT), { isDefaultPreview: true, skipUrlWrite: true, focus: false, dontUpdateLastSolve: true });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [sp, initial, executeSolve, location.state, location.key, markInitialSolveDone, restoreHistoryEntry, restoreDefaultFromCache, persistHistory]);

  useEffect(() => {
    if (didCleanInitialHerd.current || hasPendingParentClean(sp) || !initial.shouldCleanHerd || initial.hasPlanKeys || sp.toString() !== lastUrl.current) return;
    didCleanInitialHerd.current = true; stripHerdFromUrl(location.state);
  }, [sp, initial.shouldCleanHerd, initial.hasPlanKeys, location.state, stripHerdFromUrl]);

  useEffect(() => {
    if (hasPendingParentClean(sp)) return;
    const current = sp.toString(), curKey = location.key;
    // 同 search 新 location.key 绝不短路（issue 2620）。
    if (current === lastUrl.current && curKey === lastLocationKey.current) {
      const idx = pendingUrlWrites.current.findIndex((item) => item.query === current);
      if (idx >= 0) pendingUrlWrites.current.splice(0, idx + 1);
      return;
    }
    const pendingIdx = pendingUrlWrites.current.findIndex((item) => item.query === current && item.navigationType === navigationType);
    if (pendingIdx >= 0) {
      const consumed = pendingUrlWrites.current[pendingIdx];
      pendingUrlWrites.current.splice(0, pendingIdx + 1);
      if (consumed?.key) migrateSandboxHistoryKey(consumed.key, curKey, current);
      lastUrl.current = current; lastLocationKey.current = curKey;
      return;
    }
    const isCivOnlyReplace = navigationType === 'REPLACE' && !(initial.hasPlanKeys && !didInitialSolve.current) && onlyCivDiffers(lastUrl.current, current);
    if (isCivOnlyReplace && (civByEn(sp.get('civ') ?? '')?.en ?? 'Generic') === draftRef.current.civ) {
      lastUrl.current = current; lastLocationKey.current = curKey; didCleanInitialHerd.current = true; return;
    }
    // 仅改文明的 URL REPLACE 在途切图期间不得作废 mapSwitchSeqRef，避免吞掉正在加载的地图（issue 2624）。
    const preservePendingForCiv = isCivOnlyReplace && pendingMapSwitchRef.current !== null;
    const seq = preservePendingForCiv ? mapSwitchSeqRef.current : invalidatePendingMapSwitch();
    const token = solveToken.current, civSyncGen = civUrlSyncGenRef.current;
    const isCurrent = () => isMountedRef.current && mapSwitchSeqRef.current === seq;
    const frame = requestAnimationFrame(() => {
      if (token !== solveToken.current || !isCurrent() || civSyncGen !== civUrlSyncGenRef.current) return;
      lastUrl.current = current; lastLocationKey.current = curKey; didCleanInitialHerd.current = true;
      if (isCivOnlyReplace) {
        const nextCiv = civByEn(sp.get('civ') ?? '')?.en ?? 'Generic';
        const reconciled = reconcileDraftForCivAge(ctx, { ...copyDraft(draftRef.current), civ: nextCiv });
        draftRef.current = reconciled.draft; setDraft(reconciled.draft);
        const civNotice = reconciled.notices.join(' ');
        setStatusMessage(civNotice); persistHistory({ draftOverride: reconciled.draft });
        const resolvedNext = resolveOpeningState({ config: reconciled.draft.opening, civ: reconciled.draft.civ, effectiveMapId: reconciled.draft.mapId, core, tier: reconciled.draft.tier });
        const allowCivAutoSolve = !editingPlanRef.current && bundleRef.current?.kind === 'plan' && !bundleRef.current.isDefaultPreview && bundleRef.current.trialKind === null && !mapRequestErrorRef.current && !openingDraftErrorsRef.current && !openingDecodeErrorRef.current && resolvedNext.playability.kind === 'playable';
        if (allowCivAutoSolve) { markInitialSolveDone(); executeSolve(reconciled.draft, { focus: false, message: civNotice || undefined, replace: true, preserveLocationState: location.state }); }
        return;
      }
      const snap = readSandboxHistoryEntry(curKey, current);
      if (snap) { restoreHistoryEntry(snap, seq); return; }
      editingPlanRef.current = false; setRestoredEditingPlan(false); cancelledAutoPreviewRef.current = false;
      readingStateRef.current = null; setRestoredReadingState(null); setRestoredReadingSeq((v) => v + 1); setAutoPreviewError(null);
      if (isStrictEmptySandboxSearch(new URLSearchParams(current))) {
        // 跨条目切到裸 #/sandbox 时按目标条目重置 draft、错误与提示（issue 2620）。
        const defaultDraft = copyDraft(DEFAULT_CUSTOM_BUILD_DRAFT);
        clearDecodedEntryState();
        markInitialSolveDone();
        draftRef.current = defaultDraft; setDraft(defaultDraft);
        if (consumeSandboxAutoPreviewCancelled(curKey)) {
          cancelledAutoPreviewRef.current = true; editingPlanRef.current = true; setRestoredEditingPlan(true);
          bundleRef.current = null; setBundle(null); setAutoPreviewPhase('cancelled'); setExternalSyncSeq((v) => v + 1);
          persistHistory({ editingPlan: true, cancelled: true, bundleOverride: null, draftOverride: defaultDraft, key: curKey, search: current }); return;
        }
        if (restoreDefaultFromCache()) { setExternalSyncSeq((v) => v + 1); return; }
        setExternalSyncSeq((v) => v + 1); setAutoPreviewPhase('loading');
        executeSolve(defaultDraft, { isDefaultPreview: true, skipUrlWrite: true, focus: false, dontUpdateLastSolve: true }); return;
      }
      const decoded = parse(current);
      const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
      const requiredModelId = requiredForDraft(reconciled.draft);
      const applyExternalDecoded = (merged: ReturnType<typeof reconcileDraftForCivAge>) => {
        markInitialSolveDone(); setAutoPreviewPhase('idle'); setExternalSyncSeq((v) => v + 1);
        syncDecodedEntryMeta(decoded, [...decoded.notices, ...merged.notices]);
        draftRef.current = merged.draft; setDraft(merged.draft);
        if (decoded.hasPlanKeys) executeSolve(merged.draft, { focus: false, replace: true, preserveLocationState: location.state, preserveExplicitStep: true });
        else { lastSolveRef.current = null; bundleRef.current = null; setBundle(null); persistHistory({ bundleOverride: null, draftOverride: merged.draft, editingPlan: false, key: curKey, search: current }); if (decoded.shouldCleanHerd) stripHerdFromUrl(location.state); }
      };
      if (requiredModelId === null || getLoadedMapModel(requiredModelId, '1v1')) { applyExternalDecoded(reconciled); return; }
      pendingMapSwitchRef.current = { seq, requiredModelId }; setIsMapSwitching(true);
      void loadMapModel(requiredModelId, '1v1').then(() => {
        if (!isCurrent()) return;
        pendingMapSwitchRef.current = null; setIsMapSwitching(false);
        if (requiredForDraft(reconciled.draft) !== requiredModelId) return;
        applyExternalDecoded(reconciled);
      }).catch((error: unknown) => {
        if (!isCurrent()) return;
        handleDynamicImportError(error, () => { if (!isCurrent()) return; pendingMapSwitchRef.current = null; setIsMapSwitching(false); setSolveError(SOLVE_FAILED_COPY); }, { manual: false, shouldProceed: isCurrent });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [sp, location.key, navigationType, initial.hasPlanKeys, parse, ctx, core, executeSolve, location.state, markInitialSolveDone, stripHerdFromUrl, invalidatePendingMapSwitch, restoreHistoryEntry, restoreDefaultFromCache, persistHistory, clearDecodedEntryState, syncDecodedEntryMeta]);

  const updateDraft = useCallback((mutate: (draft: CustomBuildDraft) => CustomBuildDraft, opts: UpdateDraftOptions = {}) => { dispatchMapAwareIntent(mutate, opts); }, [dispatchMapAwareIntent]);
  const generate = useCallback(() => { editingPlanRef.current = false; clearRestoredReading(); solve(draftRef.current, { isDefaultPreview: false, skipUrlWrite: false }); }, [solve, clearRestoredReading]);
  const selectResultTier = useCallback((tier: CustomBuildDraft['tier']) => {
    if (draftRef.current.mapId !== 'black-forest' || draftRef.current.tier === tier) return;
    if (!resolveSandboxMapCapability('black-forest', '1v1').supportsTierChoice) return;
    updateDraft((d) => ({ ...d, tier }), { intent: 'resultTweak', autosolve: true });
  }, [updateDraft]);
  const updateOverrides = useCallback((patch: Partial<CustomBuildOverrides>, message?: string) => {
    if (isCurrentDirty()) return;
    updateDraft((d) => {
      const nextOv = { ...d.overrides, ...patch };
      return { ...d, overrides: nextOv, step: overridesSignature(d.overrides) !== overridesSignature(nextOv) ? null : d.step };
    }, { intent: 'resultTweak', autosolve: true, message });
  }, [updateDraft, isCurrentDirty]);
  const resetOverrides = useCallback(() => {
    if (isCurrentDirty() || bundleRef.current?.kind !== 'plan') return;
    const next = { ...stripDraftOverrides(copyDraft(draftRef.current)), step: null };
    const cached = baselineCache.current.get(customBuildConfigKey(next));
    if (cached && bundleRef.current.kind === 'plan') {
      draftRef.current = next; setDraft(next);
      const restored: PlannerResultBundle = { ...bundleRef.current, isDefaultPreview: false, resultGeneration: ++resultGenRef.current, draft: copyDraft(next), result: cached, baseline: cached, recommendations: recommendationsFromResult(cached) };
      bundleRef.current = restored; setBundle(restored);
      writeUrl(next, true, { replace: true }); setStatusMessage('已恢复引擎推荐值。');
      persistHistory({ bundleOverride: restored, draftOverride: next, editingPlan: false });
    } else updateDraft((d) => ({ ...d, overrides: {}, step: null }), { intent: 'resultTweak', autosolve: true, message: '已恢复引擎推荐值。' });
    requestAnimationFrame(() => document.getElementById('cbo-overrides-heading')?.focus());
  }, [updateDraft, writeUrl, isCurrentDirty, persistHistory]);
  const setStep = useCallback((step: number | null) => {
    const cur = bundleRef.current;
    if (cur?.kind === 'plan') {
      const nextSnap = { ...copyDraft(cur.draft), step };
      const nextBundle: PlannerResultBundle = { ...cur, draft: nextSnap };
      bundleRef.current = nextBundle; setBundle(nextBundle);
      if (!isCurrentDirty()) commitDraft({ ...copyDraft(draftRef.current), step });
      // 默认基准态点步骤/主卡点仅更新内存与 shareQuery，不污染干净 #/sandbox 地址栏（issue 2620）。
      if (!cur.isDefaultPreview) writeUrl(nextSnap, true, { replace: true });
      persistHistory({ bundleOverride: nextBundle });
      return;
    }
    commitDraft({ ...copyDraft(draftRef.current), step });
  }, [commitDraft, writeUrl, isCurrentDirty, persistHistory]);
  const setTimelineSetting = useCallback((key: string, value: string | null) => {
    const fromRange = key === 'dist' && typeof document !== 'undefined' && !!document.activeElement?.matches('.tl-range');
    updateDraft((d) => ({ ...d, dist: key === 'dist' && value !== null ? Math.max(1, Math.min(10, Number(value) || d.dist)) : d.dist, house: key === 'house' ? value !== '0' : d.house }), { intent: 'formEdit', autosolve: false, debounceMs: fromRange ? 120 : 0 });
  }, [updateDraft]);

  const preview = useMemo(() => { void mapModelsVersion; return previewSteadyState(ctx, draft, { hasMapRequestError: mapRequestError !== null }); }, [ctx, draft, mapRequestError, mapModelsVersion]);
  const isDirty = !!bundle && customBuildConfigKey(bundle.draft) !== customBuildConfigKey(draft);
  const replayState = computeSandboxReplayState({ hasError: solveError !== null || autoPreviewPhase === 'error', isSolving: isSolving || isMapSwitching || autoPreviewPhase === 'loading', pendingInitialReplay: initial.hasPlanKeys && !initialSolveDone && !bundle && !hasPendingParentClean(sp), hasBundle: bundle !== null });
  const shareQuery = useMemo(() => encodeCustomBuildQuery(bundle ? bundle.draft : draft, { generated: true, unknown, preservedFutureParams: preservedFuture }), [bundle, draft, unknown, preservedFuture]);

  return {
    draft, notices, mapRequestError, clearMapRequestError, openingDecodeError, clearOpeningDecodeError, setOpeningDraftErrors, externalSyncSeq, syncMapInUrl,
    cancelPendingMapSwitch, hasPendingOrFailedMapSwitch, isMapSwitching, autoPreviewPhase, autoPreviewError, cancelAutoPreviewToManual, retryAutoPreview,
    initialEditingPlan, restoredEditingPlan, setEditingPlanRefValue, restoredReadingState, restoredReadingSeq, saveReadingSnapshot, persistHistory, statusMessage, isSolving, solveError, retrySolve,
    replayState, bundle, preview, isDirty, shareQuery, updateDraft, generate, selectResultTier, updateOverrides, resetOverrides, setStep, setTimelineSetting,
  };
}
