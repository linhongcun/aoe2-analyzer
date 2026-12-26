/** 自定义规划器状态机：URL 为分享真源，四图 16 档与两项试算同源调度，防迟到回调覆盖。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn, type Core } from '../../../data';
import { ECO } from '../../../data/eco';
import { getLoadedMapModel, getMapModelsVersion, loadMapModel, subscribeMapModels } from '../../../data/mapModelsLoader';
import { evaluateBlackForestChoke, type BlackForestChokeStatus } from '../../../domain/blackForestTrial';
import { getSandboxEconomyMapModel } from '../../../domain/buildMapEnv';
import { resolveOpeningState, type CustomBuildOverrides, type CustomBuildPlanResult } from '../../../domain/customBuildPlanner';
import { runNomadFirstVillagerTrial, type NomadFirstVillagerTrialResult } from '../../../domain/nomadTrial';
import { resolveSandboxMapCapability } from '../../../domain/sandboxMapCapability';
import type { Trees } from '../../../domain/types';
import { handleDynamicImportError } from '../../../shared/utils/chunkRecoveryBrowser';
import { hasPendingSandboxLegacyClean } from '../sandboxLegacyKeys';
import { reconcileDraftForCivAge, rulesForCustomBuild } from './customBuildCatalog';
import {
  cloneCustomBuildDraft,
  customBuildConfigKey,
  decodeCustomBuildQuery,
  encodeCustomBuildQuery,
  hasCustomOverrides,
  type CustomBuildDraft,
  type OpeningDecodeError,
  type SandboxMapRequestError,
} from './customBuildCodec';
import { planDraft, previewSteadyState, recommendationsFromResult, stripDraftOverrides, type BaselineRecommendations } from './plannerAdapter';
import { requiredForDraft } from './sandboxMapModelRequirement';

export type SandboxReplayState = 'idle' | 'solving' | 'ready' | 'error';
type PendingUrlWrite = { readonly query: string; readonly navigationType: 'PUSH' | 'REPLACE' };
type ExecuteSolveOptions = { focus?: boolean; message?: string; replace?: boolean; preserveLocationState?: unknown };
type UpdateDraftOptions = { readonly autosolve?: boolean; readonly message?: string; readonly debounceMs?: number; readonly syncUrl?: boolean; readonly manual?: boolean };
interface FailedMapSwitchIntent {
  readonly requiredModelId: string;
  readonly mutate: (draft: CustomBuildDraft) => CustomBuildDraft;
  readonly options: UpdateDraftOptions;
}
const SOLVE_FAILED_COPY = '方案生成失败。已保留配置，请重试或返回修改。';

export function computeSandboxReplayState(state: { hasError: boolean; isSolving: boolean; pendingInitialReplay: boolean; hasBundle: boolean }): SandboxReplayState {
  if (state.hasError) return 'error';
  if (state.isSolving || state.pendingInitialReplay) return 'solving';
  return state.hasBundle ? 'ready' : 'idle';
}

export type PlannerResultBundle =
  | {
      readonly kind: 'plan';
      readonly trialKind: 'bf_1v1' | null;
      readonly resultGeneration: number;
      readonly draft: CustomBuildDraft;
      readonly result: CustomBuildPlanResult;
      readonly baseline: CustomBuildPlanResult;
      readonly recommendations: BaselineRecommendations;
      readonly blackForestChoke: BlackForestChokeStatus | null;
    }
  | { readonly kind: 'nomad_trial'; readonly trialKind: 'nomad_1v1'; readonly draft: CustomBuildDraft; readonly nomadResult: NomadFirstVillagerTrialResult };

const copyDraft = (draft: CustomBuildDraft) => cloneCustomBuildDraft(draft);
const onlyCivDiffers = (a: string, b: string): boolean => {
  const pa = new URLSearchParams(a);
  const pb = new URLSearchParams(b);
  pa.delete('civ');
  pb.delete('civ');
  return pa.toString() === pb.toString();
};

export const hasPendingParentClean = (params: URLSearchParams): boolean => hasPendingSandboxLegacyClean(params);

export function useCustomBuildPlanner(core: Core, trees: Trees) {
  const mapModelsVersion = useSyncExternalStore(subscribeMapModels, getMapModelsVersion, getMapModelsVersion);
  const ctx = useMemo(() => ({ core, trees }), [core, trees]);
  const rulesFor = useMemo(() => rulesForCustomBuild(ctx), [ctx]);
  const [sp, setSp] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const parse = useCallback((text: string) => decodeCustomBuildQuery(new URLSearchParams(text), rulesFor), [rulesFor]);
  const [initial] = useState(() => {
    const decoded = parse(sp.toString());
    const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
    return { ...decoded, draft: reconciled.draft, notices: [...decoded.notices, ...reconciled.notices] };
  });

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
  const [externalSyncSeq, setExternalSyncSeq] = useState(0);
  const [initialSolveDone, setInitialSolveDone] = useState(false);

  const isMountedRef = useRef(true);
  const mapSwitchSeqRef = useRef(0);
  const pendingMapSwitchRef = useRef<{ readonly seq: number; readonly requiredModelId: string } | null>(null);
  const failedSwitchIntentRef = useRef<FailedMapSwitchIntent | null>(null);
  const draftRef = useRef(draft);
  const mapRequestErrorRef = useRef(mapRequestError);
  const openingDecodeErrorRef = useRef(openingDecodeError);
  const openingDraftErrorsRef = useRef(false);
  const unknownRef = useRef(unknown);
  const preservedFutureRef = useRef(preservedFuture);
  const bundleRef = useRef(bundle);
  const setSpRef = useRef(setSp);
  const spRef = useRef(sp);
  const navigationTypeRef = useRef(navigationType);
  const civUrlSyncGenRef = useRef(0);
  const locationStateRef = useRef(location.state);
  const didInitialSolve = useRef(false);
  const didCleanInitialHerd = useRef(false);
  const lastUrl = useRef(sp.toString());
  const pendingUrlWrites = useRef<PendingUrlWrite[]>([]);
  const solveToken = useRef(0);
  const resultGenRef = useRef(0);
  const lastSolveRef = useRef<{ input: CustomBuildDraft; options: ExecuteSolveOptions } | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baselineCache = useRef(new Map<string, CustomBuildPlanResult>());

  useEffect(() => { setSpRef.current = setSp; }, [setSp]);
  useLayoutEffect(() => {
    spRef.current = sp;
    navigationTypeRef.current = navigationType;
    locationStateRef.current = location.state;
  }, [sp, navigationType, location.state]);

  const clearMapRequestError = useCallback(() => { mapRequestErrorRef.current = null; setMapRequestError(null); }, []);
  const clearOpeningDecodeError = useCallback(() => { openingDecodeErrorRef.current = null; setOpeningDecodeError(null); }, []);
  const setOpeningDraftErrors = useCallback((hasErrors: boolean) => { openingDraftErrorsRef.current = hasErrors; }, []);

  const stripHerdFromUrl = useCallback((state: unknown) => {
    setSpRef.current(
      (prev) => {
        if (!prev.has('herd')) return prev;
        const next = new URLSearchParams(prev);
        next.delete('herd');
        lastUrl.current = next.toString();
        return next;
      },
      { replace: true, state },
    );
  }, []);

  const writeUrl = useCallback((nextDraft: CustomBuildDraft, generated: boolean, options: { replace?: boolean; preserveLocationState?: unknown } = {}) => {
    const query = encodeCustomBuildQuery(nextDraft, { generated, unknown: unknownRef.current, preservedFutureParams: preservedFutureRef.current });
    const replace = options.replace ?? true;
    const stateUnchanged = options.preserveLocationState === undefined || Object.is(options.preserveLocationState, locationStateRef.current);
    if (replace && query === spRef.current.toString() && stateUnchanged) {
      lastUrl.current = query;
      return;
    }
    pendingUrlWrites.current = [...pendingUrlWrites.current.filter((item) => item.query !== query), { query, navigationType: replace ? ('REPLACE' as const) : ('PUSH' as const) }].slice(-12);
    lastUrl.current = query;
    setSpRef.current(query, options.preserveLocationState !== undefined ? { replace, state: options.preserveLocationState } : { replace });
  }, []);

  const syncMapInUrl = useCallback((nextMapId: string | null) => {
    const cur = draftRef.current;
    writeUrl({ ...copyDraft(cur), mapId: nextMapId, tier: nextMapId === null || nextMapId === 'black-forest' ? 'typical' : cur.tier, herd: nextMapId === null || nextMapId === 'nomad' ? 'sheep' : cur.herd }, false, { replace: true });
  }, [writeUrl]);

  const markInitialSolveDone = useCallback(() => {
    didInitialSolve.current = true;
    if (initial.hasPlanKeys) setInitialSolveDone(true);
  }, [initial.hasPlanKeys]);

  const commitDraft = useCallback((next: CustomBuildDraft, options: { generated?: boolean; replace?: boolean; sync?: boolean } = {}) => {
    draftRef.current = next;
    setDraft(next);
    if (options.sync === true) writeUrl(next, options.generated ?? bundleRef.current !== null, { replace: options.replace ?? true });
  }, [writeUrl]);

  const isCurrentDirty = useCallback(() => !!bundleRef.current && customBuildConfigKey(bundleRef.current.draft) !== customBuildConfigKey(draftRef.current), []);

  const executeSolve = useCallback((input: CustomBuildDraft, options: ExecuteSolveOptions = {}) => {
    setIsSolving(true);
    setSolveError(null);
    try {
      const configChanged = !!bundleRef.current && customBuildConfigKey(bundleRef.current.draft) !== customBuildConfigKey(input);
      const solveInput = configChanged ? { ...copyDraft(input), step: null } : input;
      lastSolveRef.current = { input: copyDraft(solveInput), options: { ...options } };
      const cap = resolveSandboxMapCapability(solveInput.mapId, solveInput.mapId ? '1v1' : null);

      if (cap.kind === 'nomad_first_vil_trial') {
        const opening = resolveOpeningState({ config: solveInput.opening, civ: solveInput.civ, effectiveMapId: 'nomad', core, eco: ECO, tier: solveInput.tier });
        const nomadResult = runNomadFirstVillagerTrial({ civ: solveInput.civ, opening, tier: solveInput.tier, loom: solveInput.loom, targetAge: solveInput.targetAge, eco: ECO });
        const nextBundle: PlannerResultBundle = { kind: 'nomad_trial', trialKind: 'nomad_1v1', draft: copyDraft(solveInput), nomadResult };
        bundleRef.current = nextBundle;
        setBundle(nextBundle);
        setIsSolving(false);
        if (nomadResult.status !== 'blocked') writeUrl(solveInput, nomadResult.status === 'completed', { replace: options.replace ?? true, preserveLocationState: options.preserveLocationState });
        setStatusMessage(options.message ?? '');
        if (options.focus !== false) requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus());
        return;
      }

      const result = planDraft(ctx, solveInput);
      const baseDraft = stripDraftOverrides(solveInput);
      const baseKey = customBuildConfigKey(baseDraft);
      let baseline = baselineCache.current.get(baseKey);
      if (!baseline) {
        baseline = hasCustomOverrides(solveInput.overrides) ? planDraft(ctx, baseDraft) : result;
        if (baselineCache.current.size >= 8) baselineCache.current.delete(baselineCache.current.keys().next().value!);
        baselineCache.current.set(baseKey, baseline);
      }
      const isBfTrial = cap.kind === 'single_match_trial';
      const nextBundle: PlannerResultBundle = {
        kind: 'plan',
        trialKind: isBfTrial ? 'bf_1v1' : null,
        resultGeneration: ++resultGenRef.current,
        draft: copyDraft(solveInput),
        result,
        baseline,
        recommendations: recommendationsFromResult(baseline),
        blackForestChoke: isBfTrial ? evaluateBlackForestChoke(getSandboxEconomyMapModel('black-forest'), solveInput.civ, ECO) : null,
      };
      bundleRef.current = nextBundle;
      setBundle(nextBundle);
      if (draftRef.current.step !== solveInput.step) commitDraft({ ...copyDraft(draftRef.current), step: solveInput.step });
      setIsSolving(false);
      writeUrl(solveInput, true, { replace: options.replace ?? true, preserveLocationState: options.preserveLocationState });
      setStatusMessage(options.message ?? '');
      if (options.focus !== false) requestAnimationFrame(() => document.getElementById('cbo-result-heading')?.focus());
    } catch {
      setIsSolving(false);
      setStatusMessage('');
      setSolveError(SOLVE_FAILED_COPY);
      if (options.focus !== false) requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="cbo-solve-error"] button')?.focus());
    }
  }, [ctx, core, writeUrl, commitDraft]);

  const solve = useCallback((input: CustomBuildDraft, options: ExecuteSolveOptions & { debounceMs?: number } = {}) => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    const token = ++solveToken.current;
    const run = () => {
      if (token !== solveToken.current) return;
      if (customBuildConfigKey(input) !== customBuildConfigKey(draftRef.current)) {
        setIsSolving(false);
        return;
      }
      executeSolve(input, options);
    };
    setSolveError(null);
    setIsSolving(true);
    if (options.debounceMs && options.debounceMs > 0) {
      debounceTimer.current = setTimeout(() => { debounceTimer.current = null; requestAnimationFrame(run); }, options.debounceMs);
    } else {
      requestAnimationFrame(() => requestAnimationFrame(run));
    }
  }, [executeSolve]);

  const invalidatePendingMapSwitch = useCallback(() => {
    const seq = ++mapSwitchSeqRef.current;
    ++solveToken.current;
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    setIsSolving(false);
    pendingMapSwitchRef.current = null;
    setIsMapSwitching(false);
    failedSwitchIntentRef.current = null;
    setSolveError(null);
    return seq;
  }, []);

  const cancelPendingMapSwitch = useCallback(() => {
    invalidatePendingMapSwitch();
  }, [invalidatePendingMapSwitch]);

  const hasPendingOrFailedMapSwitch = useCallback(
    () => pendingMapSwitchRef.current !== null || failedSwitchIntentRef.current !== null,
    [],
  );

  const commitMergedDraft = useCallback(
    (reconciled: ReturnType<typeof reconcileDraftForCivAge>, prevHerd: CustomBuildDraft['herd'], options: UpdateDraftOptions) => {
      const herdChanged = reconciled.draft.herd !== prevHerd;
      commitDraft(reconciled.draft, { sync: bundleRef.current === null && (Boolean(options.syncUrl) || herdChanged), generated: false, replace: true });
      const message = [...reconciled.notices, ...(options.message ? [options.message] : [])].join(' ');
      if (message) setStatusMessage(message);
      if (bundleRef.current && ((herdChanged && bundleRef.current.kind === 'plan' && bundleRef.current.trialKind === null) || Boolean(options.autosolve))) {
        solve(reconciled.draft, { focus: false, message: message || undefined, debounceMs: options.debounceMs });
      }
    },
    [commitDraft, solve],
  );

  // 模型先于下一帧到达时同步消费尚未落入 draftRef 的纯文明 REPLACE，防同帧竞态丢失文明（issue 2624）。
  const syncPendingCivFromUrl = useCallback((): CustomBuildDraft => {
    const curUrl = spRef.current.toString();
    if (curUrl === lastUrl.current || navigationTypeRef.current !== 'REPLACE' || (initial.hasPlanKeys && !didInitialSolve.current)) {
      return draftRef.current;
    }
    if (!onlyCivDiffers(lastUrl.current, curUrl)) return draftRef.current;
    if (pendingUrlWrites.current.some((item) => item.query === curUrl && item.navigationType === 'REPLACE')) return draftRef.current;
    civUrlSyncGenRef.current += 1;
    lastUrl.current = curUrl;
    didCleanInitialHerd.current = true;
    const nextCiv = civByEn(spRef.current.get('civ') ?? '')?.en ?? 'Generic';
    if (nextCiv === draftRef.current.civ) return draftRef.current;
    const reconciled = reconcileDraftForCivAge(ctx, { ...copyDraft(draftRef.current), civ: nextCiv });
    draftRef.current = reconciled.draft;
    setDraft(reconciled.draft);
    if (reconciled.notices.length) setStatusMessage(reconciled.notices.join(' '));
    return reconciled.draft;
  }, [ctx, initial.hasPlanKeys]);

  const dispatchMapAwareIntent = useCallback(
    (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, options: UpdateDraftOptions = {}) => {
      const prevDraft = draftRef.current;
      const prevHerd = prevDraft.herd;
      const previewMerged = reconcileDraftForCivAge(ctx, mutate(copyDraft(prevDraft)));
      const requiredModelId = requiredForDraft(previewMerged.draft);
      const mapOrPresetChanged =
        previewMerged.draft.mapId !== prevDraft.mapId || previewMerged.draft.opening.preset !== prevDraft.opening.preset;
      // 等待期仅修改文明/目标/建筑（未改变 mapId 与 opening.preset）时保留在途地图加载，就绪后基于最新 draftRef 重合并（issue 2624）。
      if (pendingMapSwitchRef.current !== null && !options.manual && !mapOrPresetChanged) {
        commitMergedDraft(previewMerged, prevHerd, options);
        return;
      }
      // 任何切换意图在判缓存、判空图、判同图早退之前一律先作废在途请求（issue 2624）。
      const seq = invalidatePendingMapSwitch();
      if (requiredModelId === null || getLoadedMapModel(requiredModelId, '1v1')) {
        commitMergedDraft(previewMerged, prevHerd, options);
        return;
      }
      pendingMapSwitchRef.current = { seq, requiredModelId };
      setIsMapSwitching(true);
      const isCurrent = () => isMountedRef.current && mapSwitchSeqRef.current === seq;
      void loadMapModel(requiredModelId, '1v1')
        .then(() => {
          if (!isCurrent()) return;
          const latestDraft = syncPendingCivFromUrl();
          const latestPrevHerd = latestDraft.herd;
          const merged = reconcileDraftForCivAge(ctx, mutate(copyDraft(latestDraft)));
          if (requiredForDraft(merged.draft) !== requiredModelId) {
            pendingMapSwitchRef.current = null;
            setIsMapSwitching(false);
            return;
          }
          pendingMapSwitchRef.current = null;
          setIsMapSwitching(false);
          commitMergedDraft(merged, latestPrevHerd, options);
        })
        .catch((error: unknown) => {
          if (!isCurrent()) return;
          handleDynamicImportError(
            error,
            () => {
              if (!isCurrent()) return;
              pendingMapSwitchRef.current = null;
              setIsMapSwitching(false);
              failedSwitchIntentRef.current = { requiredModelId, mutate, options };
              setSolveError(SOLVE_FAILED_COPY);
            },
            { manual: Boolean(options.manual), shouldProceed: isCurrent },
          );
        });
    },
    [ctx, invalidatePendingMapSwitch, commitMergedDraft, syncPendingCivFromUrl],
  );

  const retrySolve = useCallback(() => {
    const failed = failedSwitchIntentRef.current;
    if (failed) {
      dispatchMapAwareIntent(failed.mutate, { ...failed.options, manual: true });
      return;
    }
    const last = lastSolveRef.current;
    if (!last) return;
    const input = customBuildConfigKey(last.input) === customBuildConfigKey(draftRef.current) ? copyDraft(last.input) : copyDraft(draftRef.current);
    solve(input, { ...last.options, focus: true, debounceMs: 0 });
  }, [dispatchMapAwareIntent, solve]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      mapSwitchSeqRef.current += 1;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  useEffect(() => {
    if (hasPendingParentClean(sp) || !initial.hasPlanKeys || didInitialSolve.current || sp.toString() !== lastUrl.current) return;
    const token = ++solveToken.current;
    const frame = requestAnimationFrame(() => {
      if (token !== solveToken.current || didInitialSolve.current) return;
      markInitialSolveDone();
      executeSolve(initial.draft, { focus: false, preserveLocationState: location.state });
    });
    return () => cancelAnimationFrame(frame);
  }, [sp, initial, executeSolve, location.state, markInitialSolveDone]);

  useEffect(() => {
    if (didCleanInitialHerd.current || hasPendingParentClean(sp) || !initial.shouldCleanHerd || initial.hasPlanKeys || sp.toString() !== lastUrl.current) return;
    didCleanInitialHerd.current = true;
    stripHerdFromUrl(location.state);
  }, [sp, initial.shouldCleanHerd, initial.hasPlanKeys, location.state, stripHerdFromUrl]);

  useEffect(() => {
    if (hasPendingParentClean(sp)) return;
    const current = sp.toString();
    if (current === lastUrl.current) {
      const idx = pendingUrlWrites.current.findIndex((item) => item.query === current);
      if (idx >= 0) pendingUrlWrites.current.splice(0, idx + 1);
      return;
    }
    const pendingIdx = pendingUrlWrites.current.findIndex((item) => item.query === current && item.navigationType === navigationType);
    if (pendingIdx >= 0) {
      pendingUrlWrites.current.splice(0, pendingIdx + 1);
      lastUrl.current = current;
      return;
    }
    const isCivOnlyReplace = navigationType === 'REPLACE' && !(initial.hasPlanKeys && !didInitialSolve.current) && onlyCivDiffers(lastUrl.current, current);
    if (isCivOnlyReplace && (civByEn(sp.get('civ') ?? '')?.en ?? 'Generic') === draftRef.current.civ) {
      lastUrl.current = current;
      didCleanInitialHerd.current = true;
      return;
    }
    // 仅改文明的 URL REPLACE 在途切图期间不得作废 mapSwitchSeqRef，避免吞掉正在加载的地图（issue 2624）。
    const preservePendingForCiv = isCivOnlyReplace && pendingMapSwitchRef.current !== null;
    const seq = preservePendingForCiv ? mapSwitchSeqRef.current : invalidatePendingMapSwitch();
    const token = solveToken.current;
    const civSyncGen = civUrlSyncGenRef.current;
    const isCurrent = () => isMountedRef.current && mapSwitchSeqRef.current === seq;
    const frame = requestAnimationFrame(() => {
      if (token !== solveToken.current || !isCurrent() || civSyncGen !== civUrlSyncGenRef.current) return;
      lastUrl.current = current;
      didCleanInitialHerd.current = true;
      if (isCivOnlyReplace) {
        const nextCiv = civByEn(sp.get('civ') ?? '')?.en ?? 'Generic';
        const reconciled = reconcileDraftForCivAge(ctx, { ...copyDraft(draftRef.current), civ: nextCiv });
        draftRef.current = reconciled.draft;
        setDraft(reconciled.draft);
        const civNotice = reconciled.notices.join(' ');
        setStatusMessage(civNotice);
        const resolvedNext = resolveOpeningState({ config: reconciled.draft.opening, civ: reconciled.draft.civ, effectiveMapId: reconciled.draft.mapId, core, tier: reconciled.draft.tier });
        if (bundleRef.current?.kind === 'plan' && bundleRef.current.trialKind === null && !mapRequestErrorRef.current && !openingDraftErrorsRef.current && !openingDecodeErrorRef.current && resolvedNext.playability.kind === 'playable') {
          markInitialSolveDone();
          executeSolve(reconciled.draft, { focus: false, message: civNotice || undefined, replace: true, preserveLocationState: location.state });
        }
        return;
      }
      const decoded = parse(current);
      const reconciled = reconcileDraftForCivAge(ctx, decoded.draft);
      const requiredModelId = requiredForDraft(reconciled.draft);
      const applyExternalDecoded = (merged: ReturnType<typeof reconcileDraftForCivAge>) => {
        markInitialSolveDone();
        setStatusMessage('');
        openingDraftErrorsRef.current = false;
        setExternalSyncSeq((v) => v + 1);
        unknownRef.current = decoded.unknown;
        setUnknown(decoded.unknown);
        preservedFutureRef.current = decoded.preservedFutureParams;
        setPreservedFuture(decoded.preservedFutureParams);
        mapRequestErrorRef.current = decoded.mapRequestError;
        setMapRequestError(decoded.mapRequestError);
        openingDecodeErrorRef.current = decoded.openingDecodeError;
        setOpeningDecodeError(decoded.openingDecodeError);
        setNotices([...decoded.notices, ...merged.notices]);
        draftRef.current = merged.draft;
        setDraft(merged.draft);
        if (decoded.hasPlanKeys) executeSolve(merged.draft, { focus: false, replace: true, preserveLocationState: location.state });
        else {
          bundleRef.current = null;
          setBundle(null);
          if (decoded.shouldCleanHerd) stripHerdFromUrl(location.state);
        }
      };
      if (requiredModelId === null || getLoadedMapModel(requiredModelId, '1v1')) {
        applyExternalDecoded(reconciled);
        return;
      }
      pendingMapSwitchRef.current = { seq, requiredModelId };
      setIsMapSwitching(true);
      void loadMapModel(requiredModelId, '1v1')
        .then(() => {
          if (!isCurrent()) return;
          pendingMapSwitchRef.current = null;
          setIsMapSwitching(false);
          if (requiredForDraft(reconciled.draft) !== requiredModelId) return;
          applyExternalDecoded(reconciled);
        })
        .catch((error: unknown) => {
          if (!isCurrent()) return;
          handleDynamicImportError(
            error,
            () => {
              if (!isCurrent()) return;
              pendingMapSwitchRef.current = null;
              setIsMapSwitching(false);
              setSolveError(SOLVE_FAILED_COPY);
            },
            { manual: false, shouldProceed: isCurrent },
          );
        });
    });
    return () => cancelAnimationFrame(frame);
  }, [sp, navigationType, initial.hasPlanKeys, parse, ctx, core, executeSolve, location.state, markInitialSolveDone, stripHerdFromUrl, invalidatePendingMapSwitch]);

  const updateDraft = useCallback(
    (mutate: (draft: CustomBuildDraft) => CustomBuildDraft, options: UpdateDraftOptions = {}) => {
      dispatchMapAwareIntent(mutate, options);
    },
    [dispatchMapAwareIntent],
  );

  const generate = useCallback(() => solve(draftRef.current), [solve]);
  const updateOverrides = useCallback((patch: Partial<CustomBuildOverrides>, message?: string) => {
    if (!isCurrentDirty()) updateDraft((d) => ({ ...d, overrides: { ...d.overrides, ...patch } }), { autosolve: true, message });
  }, [updateDraft, isCurrentDirty]);

  const resetOverrides = useCallback(() => {
    if (isCurrentDirty() || bundleRef.current?.kind !== 'plan') return;
    const next = stripDraftOverrides(copyDraft(draftRef.current));
    const cached = baselineCache.current.get(customBuildConfigKey(next));
    if (cached && bundleRef.current.kind === 'plan') {
      draftRef.current = next;
      setDraft(next);
      const restored: PlannerResultBundle = { ...bundleRef.current, resultGeneration: ++resultGenRef.current, draft: copyDraft(next), result: cached, baseline: cached, recommendations: recommendationsFromResult(cached) };
      bundleRef.current = restored;
      setBundle(restored);
      writeUrl(next, true, { replace: true });
      setStatusMessage('已恢复引擎推荐值。');
    } else {
      updateDraft((d) => ({ ...d, overrides: {} }), { autosolve: true, message: '已恢复引擎推荐值。' });
    }
    requestAnimationFrame(() => document.getElementById('cbo-overrides-heading')?.focus());
  }, [updateDraft, writeUrl, isCurrentDirty]);

  const setStep = useCallback((step: number | null) => {
    const cur = bundleRef.current;
    if (cur?.kind === 'plan') {
      const nextSnap = { ...copyDraft(cur.draft), step };
      const nextBundle: PlannerResultBundle = { ...cur, draft: nextSnap };
      bundleRef.current = nextBundle;
      setBundle(nextBundle);
      if (!isCurrentDirty()) commitDraft({ ...copyDraft(draftRef.current), step });
      writeUrl(nextSnap, true, { replace: true });
      return;
    }
    commitDraft({ ...copyDraft(draftRef.current), step });
  }, [commitDraft, writeUrl, isCurrentDirty]);

  const setTimelineSetting = useCallback((key: string, value: string | null) => {
    const fromRange = key === 'dist' && typeof document !== 'undefined' && !!document.activeElement?.matches('.tl-range');
    updateDraft(
      (d) => ({ ...d, dist: key === 'dist' && value !== null ? Math.max(1, Math.min(10, Number(value) || d.dist)) : d.dist, house: key === 'house' ? value !== '0' : d.house }),
      { autosolve: bundleRef.current?.kind === 'plan', debounceMs: fromRange ? 120 : 0 },
    );
  }, [updateDraft]);

  const preview = useMemo(() => {
    void mapModelsVersion;
    return previewSteadyState(ctx, draft, { hasMapRequestError: mapRequestError !== null });
  }, [ctx, draft, mapRequestError, mapModelsVersion]);
  const isDirty = !!bundle && customBuildConfigKey(bundle.draft) !== customBuildConfigKey(draft);
  const replayState = computeSandboxReplayState({ hasError: solveError !== null, isSolving: isSolving || isMapSwitching, pendingInitialReplay: initial.hasPlanKeys && !initialSolveDone && !bundle && !hasPendingParentClean(sp), hasBundle: bundle !== null });
  const shareQuery = useMemo(() => encodeCustomBuildQuery(bundle ? bundle.draft : draft, { generated: true, unknown, preservedFutureParams: preservedFuture }), [bundle, draft, unknown, preservedFuture]);

  return {
    draft, notices, mapRequestError, clearMapRequestError, openingDecodeError, clearOpeningDecodeError, setOpeningDraftErrors, externalSyncSeq, syncMapInUrl,
    cancelPendingMapSwitch, hasPendingOrFailedMapSwitch, isMapSwitching,
    statusMessage, isSolving, solveError, retrySolve, replayState, bundle, preview, isDirty, shareQuery, updateDraft, generate, updateOverrides, resetOverrides, setStep, setTimelineSetting,
  };
}
