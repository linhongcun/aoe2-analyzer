/**
 * issue 2016：混编对战主页面。
 * 接入 2D Web Worker 引擎 + 配套快照承接（P1-1）、update(next, { preserveSeed? }) 三路区分（P1-2）、冷载占位不挂 mixed-result（P2-1）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { KiteOptions } from '../../../domain/contactKite';
import { formatMixedUnitReplacedNote, isDuelExcludedUnit, sanitizeMixedDuelUnits } from '../../../domain/duelBudget';
import { DUEL_DEFAULT_SEED } from '../../../domain/duelParams';
import type { Mode } from '../../../domain/duelState';
import {
  decodeMixedDuel, emptyMixedDuel, emptyMixedDuelDecode, encodeMixedDuel, isPureMixedDuelEntry,
  mixedDataVersion, mixedRawBuildingsDirty, mixedRawEnvDirty, mixedRawFriendlyFireDirty, mixedRawRelicsDirty, mixedRawSeedDirty, mixedRawTeamDirty, type MixedDuelInput,
} from '../../../domain/mixedDuelParams';
import { MIXED_RULE, MIXED_RULE_LABEL } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE, type Sim2dInput } from '../../../domain/sim2d/types';
import { makeSimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { CivArtCredit } from '../../../shared/ui/CivArtCredit';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { useSim2dBatch, useSim2dRun } from '../hooks/useSim2dEngine';
import { buildMixedBattleEnvView, patchMixedEnvInput, resolveMixedEnvFallbackKind } from '../logic/duelEnvView';
import { buildDefaultMixedDuelParams, mixedSideCanKite } from '../logic/duelKiteView';
import { MIXED_READY_SUMMARY, MIXED_STALE_SUMMARY, summarizeSim2dMixed } from '../logic/duelSummary';
import {
  markDuelInternalNavigation,
  reconcileDuelModeMemory,
  recordMixedFirstRowsAsGroup,
  setMixedRowQtySource,
  swapDuelGroupMemory,
  swapMixedQtyMemory,
  type DuelModeMemory,
} from '../logic/duelModeMemory';
import { mixedSideInvestment } from '../logic/duelInvestment';
import { swapMixedDuelInput } from '../logic/duelSwap';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { buildExitSingleDuelParams, canRecoverSingleDuelSide, resolveMixedSide, stripIneligibleMixedRelics } from '../logic/mixedDuel';
import { aggregateMixedTechFieldErrors, analyzeMixedTechIssues, mixedObjectChangeHint } from '../logic/mixedInvalidTechs';
import {
  buildMixedFallbackOutcome,
  buildMixedSimSetup,
  sanitizeMixedDuelBuildings,
  type MixedSimMeta,
} from '../logic/mixedBuildingsSanitize';
import { mixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { buildSim2dKiteSummary, MIXED_ENGINE_MODEL_LABEL, nextRandomSeed, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { buildSim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BattleEnvBar } from './BattleEnvBar';
import { MixedDuelSummaryCard } from './DuelComparison';
import { DuelModeBar, type TopMode } from './DuelModeBar';
import { DuelPageHead } from './DuelPageHead';
import { DuelStickyResult } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';
import { MixedBanners, type MixedNotice } from './MixedBanners';
import { MixedExitConfirm } from './MixedExitConfirm';
import { MixedResult, MixedRules } from './MixedResult';
import { MixedSideEditor } from './MixedSideEditor';
import { MixedSubmitBar } from './MixedSubmitBar';
import type { MixedReceiptPhase } from './MixedTechReceipt';
import '../mixed-duel.css';
import '../mixed-buildings.css';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
const EMPTY_MIXED_DECODE = emptyMixedDuelDecode(DATA_VERSION);
type ExitMode = Exclude<Mode, 't' | 'w'>;

export function MixedDuel({
  resources,
  pendingModeFocusRef,
  modeMemory,
}: {
  resources: CoreTreesResources;
  pendingModeFocusRef?: MutableRefObject<TopMode | null>;
  modeMemory: DuelModeMemory;
}) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  reconcileDuelModeMemory(modeMemory, params, navigationType, location.key, typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : null);
  const raw = params.toString();
  const pureEntry = isPureMixedDuelEntry(params);
  const decoded = useMemo(() => (pureEntry ? EMPTY_MIXED_DECODE : decodeMixedDuel(params)), [params, pureEntry]);
  const { input: decodedInput, errors: protocolErrors, sharedErrors, sideErrors, legacy } = decoded;
  const rawRelicsDirty = useMemo(() => !pureEntry && mixedRawRelicsDirty(params), [params, pureEntry]);
  const rawTeamDirty = useMemo(() => !pureEntry && mixedRawTeamDirty(params), [params, pureEntry]);
  const rawBuildingsDirty = useMemo(() => !pureEntry && mixedRawBuildingsDirty(params), [params, pureEntry]);
  const rawSeedDirty = useMemo(() => !pureEntry && mixedRawSeedDirty(params), [params, pureEntry]);
  const rawFfDirty = useMemo(() => !pureEntry && mixedRawFriendlyFireDirty(params), [params, pureEntry]);
  const rawEnvDirty = useMemo(() => !pureEntry && mixedRawEnvDirty(params), [params, pureEntry]);
  const sanitized = useMemo(
    () => (pureEntry || protocolErrors.length ? { input: decodedInput, positions: [] as string[] } : sanitizeMixedDuelUnits(decodedInput)),
    [decodedInput, protocolErrors.length, pureEntry],
  );
  const input = sanitized.input;
  const seed = input.seed ?? DUEL_DEFAULT_SEED;
  const isCustomSeed = input.seed !== undefined && input.seed !== DUEL_DEFAULT_SEED;
  const locState = location.state as { duelMixedUnitReplaced?: string[]; duelMixedBuildingsCleaned?: boolean } | null;
  const linkStateReplaced = locState?.duelMixedUnitReplaced;
  const showBuildingsCleanedBanner = rawBuildingsDirty || Boolean(locState?.duelMixedBuildingsCleaned);
  const replacedPositions = useMemo(() => (sanitized.positions.length ? sanitized.positions : (linkStateReplaced ?? [])), [sanitized.positions, linkStateReplaced]);
  const core = resources.core.data, trees = resources.trees.data;
  const dataMismatch = !pureEntry && input.data !== DATA_VERSION;
  const loadError = resources.core.error || resources.trees.error;
  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const lastSelfWrittenRawRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pureEntry || !core || !ctx || loadError) return;
    const nextParams = buildDefaultMixedDuelParams(ctx, core.unitById);
    if (nextParams) {
      lastSelfWrittenRawRef.current = nextParams.toString();
      setParams(nextParams, { replace: true });
    }
  }, [pureEntry, core, ctx, loadError, setParams]);

  const rawView = useMemo(() => {
    if (!core || !ctx || pureEntry) return null;
    try { return { a: resolveMixedSide(ctx, core, input.a, 'a'), b: resolveMixedSide(ctx, core, input.b, 'b'), error: '' }; }
    catch { return { a: null, b: null, error: '资料或属性解析异常，未生成战果。请重试资料，或更换单位后再计算。' }; }
  }, [core, ctx, input, pureEntry]);
  const techAnalysis = useMemo(
    () =>
      core && rawView?.a && rawView.b
        ? { a: analyzeMixedTechIssues(core, input.a, rawView.a), b: analyzeMixedTechIssues(core, input.b, rawView.b) }
        : null,
    [core, rawView, input],
  );
  const view = useMemo(() => {
    if (!rawView || !techAnalysis) return rawView;
    return {
      ...rawView,
      a: rawView.a ? { ...rawView.a, errors: aggregateMixedTechFieldErrors('a', rawView.a.errors, techAnalysis.a) } : rawView.a,
      b: rawView.b ? { ...rawView.b, errors: aggregateMixedTechFieldErrors('b', rawView.b.errors, techAnalysis.b) } : rawView.b,
    };
  }, [rawView, techAnalysis]);
  const fields = [...(view?.a?.errors ?? []), ...(view?.b?.errors ?? [])];
  const ready = !!core && !!ctx && !loadError && !pureEntry;
  const canCompute = ready && !legacy && !protocolErrors.length && !dataMismatch && !view?.error && !!view?.a?.army && !!view.b?.army;
  const mixedHasModeledSplash = Boolean(view?.a && view.b && mixedDuelHasModeledSplash(view.a, view.b));
  const effectiveFf = mixedHasModeledSplash ? input.friendlyFire !== false : true;
  const envView = useMemo(() => buildMixedBattleEnvView(input, view), [input, view]);

  useEffect(() => {
    if (pureEntry || protocolErrors.length || legacy || dataMismatch) return;
    const needsCore =
      rawRelicsDirty || rawBuildingsDirty || Boolean(input.a.relics) || Boolean(input.b.relics) || Boolean(input.a.buildings?.length) || Boolean(input.b.buildings?.length) || input.friendlyFire === false;
    if (needsCore && (!core || !trees) && !loadError) return;
    const isExternalLoad = raw !== lastSelfWrittenRawRef.current;
    const bldgClean = isExternalLoad && core && trees ? sanitizeMixedDuelBuildings({ core, trees }, input) : { input, changed: false };
    const baseInput = bldgClean.input;
    const nextA = core ? stripIneligibleMixedRelics(core, baseInput.a) : baseInput.a;
    const nextB = core ? stripIneligibleMixedRelics(core, baseInput.b) : baseInput.b;
    const stripFf = baseInput.friendlyFire === false && canCompute && !mixedHasModeledSplash;
    const nextFf = stripFf ? undefined : baseInput.friendlyFire;
    const buildingsCleaned = rawBuildingsDirty || bldgClean.changed;
    if (
      !sanitized.positions.length && !rawRelicsDirty && !buildingsCleaned && !rawSeedDirty && !rawFfDirty && !rawEnvDirty && !stripFf &&
      nextA.relics === baseInput.a.relics && nextB.relics === baseInput.b.relics && !rawTeamDirty
    ) return;
    const encoded = encodeMixedDuel({ ...baseInput, a: nextA, b: nextB, ...(nextFf === false ? { friendlyFire: false as const } : { friendlyFire: undefined }) });
    lastSelfWrittenRawRef.current = encoded.toString();
    const stateObj: Record<string, unknown> = {};
    if (replacedPositions.length) stateObj.duelMixedUnitReplaced = replacedPositions;
    if (buildingsCleaned) stateObj.duelMixedBuildingsCleaned = true;
    setParams(encoded, { replace: true, ...(Object.keys(stateObj).length ? { state: stateObj } : {}) });
  }, [sanitized, input, raw, rawRelicsDirty, rawBuildingsDirty, rawTeamDirty, rawSeedDirty, rawFfDirty, rawEnvDirty, canCompute, mixedHasModeledSplash, core, trees, loadError, protocolErrors.length, legacy, dataMismatch, setParams, replacedPositions, pureEntry]);

  const training = useMemo(() => {
    if (!core || !trees || !view?.a || !view.b) return null;
    const from = (side: 'a' | 'b') => {
      const messages = !ready ? ['资料尚未就绪。'] : legacy ? ['请先载入新规则。'] : sharedErrors.length ? sharedErrors : dataMismatch ? ['请先确认使用当前固定数据重新校验。'] : sideErrors[side];
      return messages.length ? { errors: messages.map((message) => ({ field: '', message })) } : mixedTrainingTransfer({ core, trees }, input[side], side, view[side]!);
    };
    return { a: from('a'), b: from('b') };
  }, [core, trees, view, ready, legacy, sharedErrors, dataMismatch, sideErrors, input]);
  const fullUnits = useMemo(() => (core ? core.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id)) : []), [core]);
  const unitEntries = useMemo(() => fullUnits.map((u) => ({ u })), [fullUnits]);
  const formatUnitLabel = useMemo(() => (core ? (unit: Unit) => unitOptionLabel({ core }, unit, fullUnits) : (unit: Unit) => unit.zh), [core, fullUnits]);
  const investments = useMemo(() => (view?.a && view.b ? { a: mixedSideInvestment(view.a, input.a), b: mixedSideInvestment(view.b, input.b) } : null), [view, input]);

  const [computeSig, setComputeSig] = useState<string | null>(null);
  const [autoEligible, setAutoEligible] = useState(() => !loadError);
  const [hasRun, setHasRun] = useState(false);
  const [pendingUserEditRaw, setPendingUserEditRaw] = useState<string | null>(null);
  const [pendingSeedRaw, setPendingSeedRaw] = useState<string | null>(null);
  const [pendingUpgradeRaw, setPendingUpgradeRaw] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [resultEl, setResultEl] = useState<HTMLElement | null>(null);
  const [calcEl, setCalcEl] = useState<HTMLDivElement | null>(null);
  const [notice, setNotice] = useState<MixedNotice | null>(null);
  const [shareFallback, setShareFallback] = useState('');
  const [exitMode, setExitMode] = useState<ExitMode | null>(null);
  const [techObjectHints, setTechObjectHints] = useState<Partial<Record<'a' | 'b', string>>>({});
  const shareRequest = useRef(0), originFocus = useRef<HTMLElement | null>(null), pendingKeyboardExit = useRef(false);
  const shareFallbackRef = useRef<HTMLTextAreaElement>(null);
  const lastEditRef = useRef<{ side: 'a' | 'b'; id?: string } | null>(null);
  const resultNodeRef = useRef<HTMLElement | null>(null), resultHeading = useRef<HTMLHeadingElement>(null), configError = useRef<HTMLElement>(null);
  const pendingResultFocusRef = useRef<{ signature: string; scroll: boolean } | null>(null), upgradeFocus = useRef<string | null>(null);
  const bindResultEl = useCallback((el: HTMLElement | null) => { resultNodeRef.current = el; setResultEl(el); }, []);

  const [scope, setScope] = useState({ raw, core, trees, loadError });
  if (scope.raw !== raw || scope.core !== core || scope.trees !== trees || scope.loadError !== loadError) {
    const rawChanged = scope.raw !== raw;
    const upgradeMatched = rawChanged && pendingUpgradeRaw !== null && pendingUpgradeRaw === raw;
    const seedMatched = rawChanged && pendingSeedRaw !== null && pendingSeedRaw === raw;
    if (rawChanged && pendingUpgradeRaw !== null) setPendingUpgradeRaw(null);
    if (rawChanged && pendingSeedRaw !== null) setPendingSeedRaw(null);
    setScope({ raw, core, trees, loadError });
    if (!seedMatched && computeSig !== raw) setComputeSig(null);
    setExitMode(null); setShareFallback('');
    setNotice(upgradeMatched ? { kind: 'status', text: `已按「${MIXED_RULE_LABEL}」重新计算。` } : null);
    if (loadError) setAutoEligible(false);
    else if (rawChanged && !seedMatched) {
      setPendingUserEditRaw(null);
      if (pendingUserEditRaw !== raw) { setAutoEligible(true); setHasRun(false); }
    }
  }
  useLayoutEffect(() => () => { shareRequest.current++; }, [raw, core, trees, loadError]);
  useLayoutEffect(() => {
    if (raw !== lastSelfWrittenRawRef.current) setTechObjectHints({});
  }, [raw]);
  useLayoutEffect(() => {
    const target = pendingModeFocusRef?.current;
    if (!target) return;
    pendingModeFocusRef.current = null;
    document.querySelector<HTMLButtonElement>(`#duel [role="radiogroup"][aria-label="模式"] button[data-mode="${target}"]`)?.focus();
  }, [pendingModeFocusRef]);

  const kite = useMemo<KiteOptions | undefined>(() => {
    const aOn = input.a.kite === true && Boolean(view?.a && mixedSideCanKite(view.a));
    const bOn = input.b.kite === true && Boolean(view?.b && mixedSideCanKite(view.b));
    return aOn || bOn ? { a: aOn, b: bOn } : undefined;
  }, [input.a.kite, input.b.kite, view]);

  const shouldRun = canCompute && (autoEligible || computeSig === raw);
  const stale = !shouldRun && hasRun;

  const batchBaseSig = useMemo(() => `${encodeMixedDuel({ ...input, seed: undefined }).toString()}|ff=${Number(effectiveFf)}`, [input, effectiveFf]);

  const simSetup = useMemo<{ meta: MixedSimMeta; input: Sim2dInput } | null>(() => {
    if (!shouldRun || !ctx || !view?.a?.army || !view.b?.army) return null;
    return buildMixedSimSetup({ ctx, input, aView: view.a, bView: view.b, kite, seed, isCustomSeed, friendlyFireOnAllies: effectiveFf, envView });
  }, [shouldRun, ctx, view, input, kite, seed, isCustomSeed, effectiveFf, envView]);

  const runState = useSim2dRun<MixedSimMeta>({ enabled: Boolean(simSetup), configSig: raw, modeKey: 'mix', meta: simSetup?.meta ?? null, simInput: simSetup?.input ?? null });

  const batch = useSim2dBatch(batchBaseSig, simSetup?.input ?? null, Boolean(simSetup) && !runState.eligibilityFallback);
  const activeSnap = runState.fresh && runState.fresh.sig === raw ? runState.fresh : null;

  const sim2dBundle = useMemo<{ meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!shouldRun || !activeSnap || runState.eligibilityFallback || runState.workerError) return null;
    const { meta, outcome: res } = activeSnap;
    if (!res.replay) return null;
    const vm = buildSim2dReplayViewModel({
      kind: 'mixed', summary: res.summary, replay: res.replay, aRows: meta.aRows, bRows: meta.bRows,
      aCivZh: civByEn(meta.input.a.civ)?.zh ?? meta.input.a.civ, bCivZh: civByEn(meta.input.b.civ)?.zh ?? meta.input.b.civ, envView: meta.envView,
    });
    const kiteSummary = buildSim2dKiteSummary(res.summary, meta.aRows, meta.bRows, res.replay);
    return {
      meta,
      outcome: {
        engineKind: 'sim2d', configSig: activeSnap.sig, seed: meta.seed, isCustomSeed: meta.isCustomSeed,
        sim2d: { summary: res.summary, replay: res.replay, viewModel: vm, kiteSummary, opening: vm.opening, activeSim2dMechs: meta.activeMechs },
        stickySummary: summarizeSim2dMixed(res.summary, meta.input),
      },
    };
  }, [shouldRun, activeSnap, runState.eligibilityFallback, runState.workerError]);

  const fallbackBundle = useMemo<{ meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!simSetup || (!runState.eligibilityFallback && !runState.workerError)) return null;
    const { meta } = simSetup;
    return {
      meta,
      outcome: buildMixedFallbackOutcome({
        raw, input: meta.input, aView: meta.aView, bView: meta.bView, aRows: meta.aRows, bRows: meta.bRows, kite: meta.kite,
        seed: meta.seed, isCustomSeed: meta.isCustomSeed, eligibilityFallback: runState.eligibilityFallback,
        workerError: runState.workerError, workerErrorKind: runState.workerErrorKind,
      }),
    };
  }, [simSetup, runState.eligibilityFallback, runState.workerError, runState.workerErrorKind, raw]);

  const rawResolvedBundle = shouldRun ? (fallbackBundle ?? sim2dBundle) : null;
  const matchedBundle = canCompute && rawResolvedBundle && rawResolvedBundle.outcome.configSig === raw ? rawResolvedBundle : null;
  const fallbackError = matchedBundle?.outcome.mixedFallback?.status === 'error' ? matchedBundle.outcome.mixedFallback : null;
  const resolvedBundle = matchedBundle && !fallbackError ? matchedBundle : null;
  const hasVisibleResult = Boolean(resolvedBundle);
  const aEntityTotal = view?.a?.entityCounts?.entityTotal ?? view?.a?.total ?? 0;
  const bEntityTotal = view?.b?.entityCounts?.entityTotal ?? view?.b?.total ?? 0;
  const predictedOverCap = runState.eligibilityFallback?.reason === 'over-unit-cap' || aEntityTotal > SIM2D_MAX_PER_SIDE || bEntityTotal > SIM2D_MAX_PER_SIDE;
  const receiptPhase: MixedReceiptPhase = legacy ? 'legacy' : !canCompute ? 'invalid' : fallbackError ? 'error' : resolvedBundle ? 'result' : shouldRun ? 'running' : stale ? 'stale' : 'idle';

  const rememberEdit = (side?: 'a' | 'b') => {
    const active = document.activeElement as HTMLElement | null, sideHost = active?.closest('.mix-side');
    const detected = side ?? (sideHost ? (sideHost.classList.contains('side-b') ? 'b' : 'a') : undefined);
    if (!detected && !active?.closest('[data-testid="mixed-duel"]')) return;
    lastEditRef.current = { side: detected ?? lastEditRef.current?.side ?? 'a', ...(active?.id ? { id: active.id } : {}) };
  };
  const update = (next: MixedDuelInput, opts?: { preserveSeed?: boolean; editSide?: 'a' | 'b' }) => {
    rememberEdit(opts?.editSide);
    setNotice(null);
    let sanitizedNext: MixedDuelInput = opts?.preserveSeed ? next : { ...next, seed: undefined };
    if (sanitizedNext.friendlyFire === false && core && ctx) {
      try {
        const nextA = resolveMixedSide(ctx, core, sanitizedNext.a, 'a');
        const nextB = resolveMixedSide(ctx, core, sanitizedNext.b, 'b');
        if (!mixedDuelHasModeledSplash(nextA, nextB)) sanitizedNext = { ...sanitizedNext, friendlyFire: undefined };
      } catch { /* ignore */ }
    }
    const nextParams = encodeMixedDuel(sanitizedNext), nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    if (shouldRun) setHasRun(true);
    setAutoEligible(false); setComputeSig(null); setPendingUserEditRaw(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const updateSeed = (nextSeed: number | undefined) => {
    if (!canCompute) return;
    const nextParams = encodeMixedDuel({ ...input, seed: nextSeed }), nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    setHasRun(true); setPendingSeedRaw(nextRaw); setComputeSig(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const applyInstantToggle = (nextInput: MixedDuelInput) => {
    if (!shouldRun) return update(nextInput, { preserveSeed: true });
    const nextParams = encodeMixedDuel(nextInput), nextRaw = nextParams.toString();
    if (nextRaw === raw) return;
    setHasRun(true); setPendingSeedRaw(nextRaw); setComputeSig(nextRaw);
    lastSelfWrittenRawRef.current = nextRaw;
    setParams(nextParams, { replace: true });
  };
  const updateFriendlyFire = (nextOn: boolean) => applyInstantToggle(nextOn ? { ...input, friendlyFire: undefined } : { ...input, friendlyFire: false });
  const focusField = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const details = el.closest('details');
    if (details) details.open = true;
    el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const compute = (scrollToResult = false) => {
    if (!canCompute) return;
    setHasRun(true); setAutoEligible(false);
    setComputeSig(raw);
    pendingResultFocusRef.current = { signature: raw, scroll: scrollToResult };
    setFocusTick((t) => t + 1);
  };
  const upgrade = () => {
    if (!legacy || !ready) return;
    const nextParams = encodeMixedDuel({ ...input, rule: MIXED_RULE, data: DATA_VERSION }), signature = nextParams.toString();
    setNotice(null); setAutoEligible(false); setPendingUserEditRaw(signature);
    if (view?.a?.army && view.b?.army) {
      setHasRun(true); setComputeSig(signature);
      setPendingUpgradeRaw(signature);
      pendingResultFocusRef.current = { signature, scroll: false }; setFocusTick((t) => t + 1);
    } else { setPendingUpgradeRaw(null); setComputeSig(null); upgradeFocus.current = signature; }
    lastSelfWrittenRawRef.current = signature;
    setParams(nextParams, { replace: true });
  };
  const hasAnyBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const exit = (mode: ExitMode, viaKeyboard = false) => {
    const requireQty = mode === 'n';
    const invalidQtySide = requireQty
      ? (['a', 'b'] as const).find((side) => {
          const qty = input[side].rows[0]?.qty ?? '';
          return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
        })
      : undefined;
    if (invalidQtySide) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExit.current = false;
      focusField(`mix-${invalidQtySide}-qty-0`);
      return setNotice({ kind: 'error', text: `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。` });
    }
    if (!input.a.rows[0] || !input.b.rows[0] || !ready || !core || !ctx || protocolErrors.length || dataMismatch || !canRecoverSingleDuelSide(ctx, core, input.a, requireQty) || !canRecoverSingleDuelSide(ctx, core, input.b, requireQty)) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExit.current = false;
      return setNotice({ kind: 'error', text: '无法恢复单兵种：请先为双方配置有效的第一行与共享上下文，再切换模式。' });
    }
    if (pendingModeFocusRef) pendingModeFocusRef.current = viaKeyboard ? mode : null;
    pendingKeyboardExit.current = false;
    const hasInvalidQty = (['a', 'b'] as const).some((side) => {
      const qty = input[side].rows[0]?.qty ?? '';
      return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
    });
    const invalidQtyText = hasInvalidQty ? `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。` : null;
    recordMixedFirstRowsAsGroup(modeMemory, input);
    const nextParams = buildExitSingleDuelParams(core, input, view, mode);
    markDuelInternalNavigation(modeMemory, nextParams);
    setParams(nextParams, invalidQtyText ? { state: { duelMixedQtyNotice: invalidQtyText } } : undefined);
  };
  const requestExit = (mode: ExitMode, trigger: HTMLElement, viaKeyboard = false) => {
    originFocus.current = trigger;
    if (!input.a.rows[0] || !input.b.rows[0]) {
      if (pendingModeFocusRef) pendingModeFocusRef.current = null;
      pendingKeyboardExit.current = false;
      const missingSide = !input.a.rows[0] ? 'a' : 'b';
      focusField(`mix-${missingSide}-add`);
      const label = missingSide.toUpperCase();
      return setNotice({
        kind: 'error',
        text: hasAnyBuildings ? `${label} 方缺少野战单位，请先添加兵种。驻军不能代替首行。` : '无法恢复单兵种：空军队没有可保留的第一行，请先添加单位。',
      });
    }
    if (input.a.rows.length > 1 || input.b.rows.length > 1 || hasAnyBuildings) { pendingKeyboardExit.current = viaKeyboard; setExitMode(mode); }
    else exit(mode, viaKeyboard);
  };
  const closeConfirm = () => {
    if (pendingModeFocusRef) pendingModeFocusRef.current = null;
    pendingKeyboardExit.current = false; setExitMode(null);
    requestAnimationFrame(() => originFocus.current?.focus());
  };
  const share = async (kind: 'config' | 'result' = 'config') => {
    if (!canCompute) return;
    const url = window.location.href, request = ++shareRequest.current;
    const current = () => request === shareRequest.current && window.location.href === url;
    try {
      await navigator.clipboard.writeText(url);
      if (current()) {
        setNotice({
          kind: 'status',
          text: kind === 'config' ? '已复制当前配置链接。打开后按该配置重新计算。' : '已复制结果分享链接。打开后按本次提交的配置重新计算并核对战果。',
        });
        setShareFallback('');
      }
    } catch {
      if (current()) { setNotice({ kind: 'error', text: '复制失败。请选择完整的当前配置链接，手动复制。' }); setShareFallback(url); }
    }
  };
  useEffect(() => {
    if (!shareFallback) return;
    const el = shareFallbackRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [shareFallback]);

  useLayoutEffect(() => {
    const pending = pendingResultFocusRef.current;
    if (hasVisibleResult && pending && pending.signature === raw) {
      pendingResultFocusRef.current = null;
      if (pending.scroll && resultNodeRef.current) {
        const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        resultNodeRef.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        resultHeading.current?.focus({ preventScroll: true });
      } else resultHeading.current?.focus();
    } else if (pending && pending.signature !== raw) pendingResultFocusRef.current = null;
    if (upgradeFocus.current === raw) { upgradeFocus.current = null; configError.current?.focus(); }
  }, [raw, hasVisibleResult, focusTick]);

  const stickyState = useMemo(() => {
    if (!canCompute || fallbackError) return null;
    if (resolvedBundle?.outcome.stickySummary) {
      return { summary: resolvedBundle.outcome.stickySummary, tone: 'result' as const, targetEl: resultEl, ariaLabel: '当前混编对战结果摘要' };
    }
    if (shouldRun) return null;
    return stale
      ? { summary: MIXED_STALE_SUMMARY, tone: 'stale' as const, targetEl: calcEl, ariaLabel: '混编配置已变化提醒' }
      : { summary: MIXED_READY_SUMMARY, tone: 'ready' as const, targetEl: calcEl, ariaLabel: '混编配置已就绪提示' };
  }, [canCompute, fallbackError, resolvedBundle, shouldRun, stale, resultEl, calcEl]);

  const renderSide = (side: 'a' | 'b') => (
    <MixedSideEditor
      side={side} input={input[side]} view={view![side]!} core={core!} ctx={ctx!} units={unitEntries}
      formatUnitLabel={formatUnitLabel} transfer={training![side]} focusField={focusField}
      receiptCtx={{ phase: receiptPhase, predictedOverCap, outcome: resolvedBundle?.outcome ?? null }}
      techAnalysis={techAnalysis?.[side]}
      techObjectHint={techObjectHints[side] ?? null}
      modeMemory={modeMemory}
      onChange={(value, message) => {
        if (input[side].rows[0]?.qty !== value.rows[0]?.qty) setMixedRowQtySource(modeMemory, side, value.rows[0]?.qty ?? '');
        const objectHint = mixedObjectChangeHint(core!, input[side], value);
        if (objectHint) setTechObjectHints((current) => ({ ...current, [side]: objectHint }));
        update({ ...input, [side]: value }, { editSide: side });
        if (message) requestAnimationFrame(() => setNotice({ kind: 'status', text: message }));
      }}
    />
  );

  return (
    <section id="duel" className="pane mixed-duel" data-testid="mixed-duel">
      <DuelPageHead
        title="混编对战"
        lead="每方最多 3 行野战兵、3 座建筑。编辑后请重新计算。"
        modeBar={<DuelModeBar active="mix" tabTargetId="mix-a-civ" onSelect={(nextMode, trigger, viaKeyboard) => { if (nextMode !== 'mix') requestExit(nextMode, trigger, viaKeyboard); }} />}
      />
      {replacedPositions.length > 0 && <p className="note" role="status" data-t="duel-unit-replaced">{formatMixedUnitReplacedNote(replacedPositions)}</p>}
      {showBuildingsCleanedBanner && (
        <p className="mix-info" role="status" data-t="duel-buildings-cleaned">链接中部分不适用于当前文明/时代、超容量或超限的防御建筑配置已自动清理。</p>
      )}
      <MixedRules />
      <MixedBanners
        legacy={legacy} dataMismatch={dataMismatch} dataVersion={DATA_VERSION} input={input} ready={ready} loadError={loadError} notice={notice}
        protocolErrors={protocolErrors} viewError={view?.error ?? ''} fields={fields} configErrorRef={configError} onUpgrade={upgrade}
        onResetBroken={() => update(emptyMixedDuel(DATA_VERSION))} onConfirmDataVersion={() => update({ ...input, data: DATA_VERSION })} onRetry={resources.retry} onFocusField={focusField}
      />
      <DuelStickyResult
        summary={stickyState?.summary ?? null} targetEl={stickyState?.targetEl ?? null} headingRef={resultHeading} tone={stickyState?.tone} ariaLabel={stickyState?.ariaLabel}
        action={stickyState && stickyState.tone !== 'result' ? { label: stickyState.tone === 'stale' ? '重新计算' : '计算', icon: stickyState.tone === 'stale' ? 'rotate-ccw' : 'calculator', iconPosition: 'before', onClick: () => compute(true) } : undefined}
      />
      {core && view?.a && view.b && training && (
        <fieldset disabled={!ready || !!protocolErrors.length} className="mix-editor-fieldset">
          <legend className="sr-only">双方混编配置</legend>
          <div className="mix-sides">
            {investments && <MixedDuelSummaryCard side="a" input={input.a} view={view.a!} investment={investments.a} />}
            <button type="button" id="mix-swap" className="mix-swap" aria-label="互换 A、B 双方" onClick={() => { swapDuelGroupMemory(modeMemory); swapMixedQtyMemory(modeMemory); setTechObjectHints((current) => ({ a: current.b, b: current.a })); update(swapMixedDuelInput(input), { preserveSeed: true }); }}>
              <Icon name="arrow-left-right" />
              <span className="mix-swap-short" aria-hidden="true">互换</span>
              <span className="mix-swap-long" aria-hidden="true">互换 A / B 双方</span>
            </button>
            {investments && <MixedDuelSummaryCard side="b" input={input.b} view={view.b!} investment={investments.b} />}
            <div className="mix-form-slot mix-form-a">{renderSide('a')}</div>
            <div className="mix-form-slot mix-form-b">{renderSide('b')}</div>
          </div>
        </fieldset>
      )}
      {core && view?.a && view.b && !protocolErrors.length && !legacy && !dataMismatch && (
        <BattleEnvBar
          envView={envView}
          fallbackKind={resolveMixedEnvFallbackKind(canCompute, runState.eligibilityFallback, runState.workerError, aEntityTotal, bEntityTotal)}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChangeElevation={(nextEl) => applyInstantToggle(patchMixedEnvInput(input, { elevation: nextEl }))}
          onChangeTerrainFormation={(nextTf) => applyInstantToggle(patchMixedEnvInput(input, { terrainFormation: nextTf }))}
        />
      )}
      {canCompute && mixedHasModeledSplash && view?.a && view.b && (
        <FriendlyFireToggle
          enabled={effectiveFf}
          splashUnitNames={collectModeledSplashNames([...view.a.rows.map((r) => r.resolved), ...view.b.rows.map((r) => r.resolved)])}
          hasJurchenReduction={hasJurchenFriendlyFireReduction([...view.a.rows.map((r) => r.resolved), ...view.b.rows.map((r) => r.resolved)])}
          isOverCap={predictedOverCap}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChange={updateFriendlyFire}
        />
      )}
      <MixedSubmitBar canCompute={canCompute} legacy={legacy} running={shouldRun && !matchedBundle} shareFallback={shareFallback} calcRef={setCalcEl} shareFallbackRef={shareFallbackRef} onCompute={() => compute(false)} onShare={() => share('config')} />
      <div className="mix-result-anchor" aria-live="polite" aria-atomic="true">
        {!shouldRun && <p className="mix-info" role="status">{legacy ? '按新规则计算后，结果会显示在这里。' : stale ? '配置已变化，请重新计算。' : '尚未计算；修改配置后旧结果立即失效，请重新计算。'}</p>}
        {shouldRun && !matchedBundle && (
          <div className="posbox duel-sim2d-boot" data-t="duel-sim2d-boot" role="status">
            正在计算本次对局…
          </div>
        )}
        {fallbackError && <div role="alert" className="mix-error"><h2 ref={resultHeading} tabIndex={-1}>结果未生成</h2><p>{fallbackError.reason}</p></div>}
      </div>
      {resolvedBundle && (
        <MixedResult
          outcome={resolvedBundle.outcome}
          input={resolvedBundle.meta.input}
          a={resolvedBundle.meta.aView}
          b={resolvedBundle.meta.bView}
          envView={resolvedBundle.meta.envView}
          friendlyFireOnAllies={resolvedBundle.meta.friendlyFireOnAllies}
          onRestoreFriendlyFire={() => updateFriendlyFire(true)}
          showPendingOverlay={runState.showPendingOverlay}
          onRetrySeed={() => updateSeed(nextRandomSeed(seed))}
          onResetSeed={() => updateSeed(undefined)}
          onRetrySim2d={runState.retry}
          batch={batch}
          formatUnitLabel={formatUnitLabel}
          resultElRef={bindResultEl}
          headingRef={resultHeading}
          onEdit={() => {
            const edit = lastEditRef.current, target = edit?.id ? document.getElementById(edit.id) : null;
            if (target && edit?.id) focusField(edit.id);
            else if (edit?.id) focusField('duel-mode-mix');
            else focusField(`mix-${edit?.side ?? 'a'}-civ`);
          }}
          onShare={() => share('result')}
        />
      )}
      <p className="note mix-footer" data-t="mix-footer">
        固定数据 <span className="num nw">DE {DATA_SOURCES.patch?.build ?? '待确认'}</span> ·{' '}
        {hasVisibleResult ? MIXED_ENGINE_MODEL_LABEL[resolvedBundle!.outcome.engineKind] : <>单侧 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>以内运行 2D 逐单位仿真（超限回落快速解析）</>}{' '}
        · 拐点、盈亏平衡可在单兵种模式查看。
      </p>
      {core && view?.a && view.b && <CivArtCredit civs={[input.a.civ, input.b.civ]} />}
      {exitMode && core && (
        <MixedExitConfirm
          input={input}
          view={view}
          core={core}
          invalidQtyText={
            (['a', 'b'] as const).some((side) => {
              const qty = input[side].rows[0]?.qty ?? '';
              return !/^[1-9]\d*$/.test(qty) || Number(qty) > 200;
            })
              ? `首行数量无效，未带入该数量。群战沿用 ${modeMemory.group.na} 对 ${modeMemory.group.nb}。`
              : null
          }
          onCancel={closeConfirm}
          onConfirm={() => { const t = exitMode; setExitMode(null); exit(t, true); }}
        />
      )}
    </section>
  );
}
