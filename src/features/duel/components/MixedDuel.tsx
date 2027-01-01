/** 混编对战主页面：接入 2D Web Worker 引擎、快照承接、父层敏感度雷达、高光预设与单侧待选。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { KiteOptions } from '../../../domain/contactKite';
import { isDuelExcludedUnit, sanitizeMixedDuelUnits } from '../../../domain/duelBudget';
import { DUEL_DEFAULT_SEED } from '../../../domain/duelParams';
import { extractRadarSideMetrics, type RadarTargetConfig } from '../../../domain/duelRadar';
import {
  decodeMixedDuel, emptyMixedDuelDecode, encodeMixedDuel, isPureMixedDuelEntry, mixedDataVersion,
  mixedRawBuildingsDirty, mixedRawEnvDirty, mixedRawFriendlyFireDirty, mixedRawRelicsDirty, mixedRawSeedDirty, mixedRawTeamDirty,
  type MixedDuelInput,
} from '../../../domain/mixedDuelParams';
import { MIXED_RULE_LABEL } from '../../../domain/mixedFight';
import { SIM2D_MAX_PER_SIDE, type Sim2dInput } from '../../../domain/sim2d/types';
import { makeSimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { unitOptionLabel } from '../../../domain/unitOptionLabel';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import type { CoreTreesResources } from '../../../shared/utils/useCoreTrees';
import { useDuelRadar, type RadarBaseline, type RadarCommittedBundle } from '../hooks/useDuelRadar';
import { useMixedAutoSanitize } from '../hooks/useMixedAutoSanitize';
import type { MixedExitMode } from '../hooks/useMixedDuelExit';
import { useSim2dBatch, useSim2dRun, type Sim2dCommittedSnapshot } from '../hooks/useSim2dEngine';
import { buildMixedBattleEnvView } from '../logic/duelEnvView';
import { mixedSideInvestment } from '../logic/duelInvestment';
import { buildDefaultMixedDuelParams, mixedSideCanKite } from '../logic/duelKiteView';
import { reconcileDuelModeMemory, type DuelModeMemory } from '../logic/duelModeMemory';
import { getMixedHeroTrainLimit } from '../logic/mixedHeroPolicy';
import { MIXED_READY_SUMMARY, MIXED_STALE_SUMMARY, summarizeSim2dMixed } from '../logic/duelSummary';
import { mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import { buildMixedFallbackOutcome, buildMixedSimSetup, type MixedSimMeta } from '../logic/mixedBuildingsSanitize';
import { resolveMixedSide, type MixedSideView } from '../logic/mixedDuel';
import { aggregateMixedTechFieldErrors, analyzeMixedTechIssues } from '../logic/mixedInvalidTechs';
import { buildMixedSideTechCountView } from '../logic/mixedTechCounts';
import type { MixedPresetUndoSnapshot } from '../logic/mixedPresets';
import { mixedTrainingTransfer } from '../logic/mixedTrainingTransfer';
import { buildSim2dKiteSummary, deriveSim2dOpeningSummary, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { buildSim2dReplayViewModel } from '../logic/sim2dViewModel';
import type { TopMode } from './DuelModeBar';
import type { MixedNotice } from './MixedBanners';
import { MixedDuelInteraction } from './MixedDuelInteraction';
import type { MixedReceiptPhase } from './MixedTechReceipt';
import '../mixed-duel.css';
import '../mixed-buildings.css';
import '../mixed-formation.css';

const DATA_VERSION = mixedDataVersion(DATA_SOURCES);
const EMPTY_MIXED_DECODE = emptyMixedDuelDecode(DATA_VERSION);

function applyRadarTargetToMixedInput(base: MixedDuelInput, target: RadarTargetConfig): MixedDuelInput {
  const next: MixedDuelInput = {
    ...base,
    a: {
      ...base.a,
      ...(base.a.buildings?.length
        ? { buildings: base.a.buildings.map((b, i) => ({ ...b, pos: target.bldgPosA[i] ?? b.pos })) }
        : {}),
    },
    b: {
      ...base.b,
      ...(base.b.buildings?.length
        ? { buildings: base.b.buildings.map((b, i) => ({ ...b, pos: target.bldgPosB[i] ?? b.pos })) }
        : {}),
    },
  };
  if (target.env.elevation === 'a' || target.env.elevation === 'b') next.elevation = target.env.elevation;
  else delete next.elevation;
  if (target.env.terrain === 'chokepoint') next.terrain = 'chokepoint';
  else delete next.terrain;
  if (target.env.staggered === 'a' || target.env.staggered === 'b' || target.env.staggered === 'ab') next.staggered = target.env.staggered;
  else delete next.staggered;
  return next;
}

export function MixedDuel({ resources, pendingModeFocusRef, modeMemory }: { resources: CoreTreesResources; pendingModeFocusRef?: MutableRefObject<TopMode | null>; modeMemory: DuelModeMemory }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  reconcileDuelModeMemory(modeMemory, params, navigationType, location.key, typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : null);
  const raw = params.toString();
  const pureEntry = isPureMixedDuelEntry(params);
  const { input: decodedInput, errors: protocolErrors, sharedErrors, sideErrors, legacy, bPending } = useMemo(() => (pureEntry ? EMPTY_MIXED_DECODE : decodeMixedDuel(params)), [params, pureEntry]);
  const dirty = useMemo(() => pureEntry
    ? { relics: false, team: false, buildings: false, seed: false, ff: false, env: false }
    : { relics: mixedRawRelicsDirty(params), team: mixedRawTeamDirty(params), buildings: mixedRawBuildingsDirty(params), seed: mixedRawSeedDirty(params), ff: mixedRawFriendlyFireDirty(params), env: mixedRawEnvDirty(params) },
  [params, pureEntry]);
  const sanitized = useMemo(() => (pureEntry || protocolErrors.length ? { input: decodedInput, positions: [] as string[] } : sanitizeMixedDuelUnits(decodedInput)), [decodedInput, protocolErrors.length, pureEntry]);
  const input = sanitized.input;
  const seed = input.seed ?? DUEL_DEFAULT_SEED;
  const isCustomSeed = input.seed !== undefined && input.seed !== DUEL_DEFAULT_SEED;
  const locState = location.state as { duelMixedUnitReplaced?: string[]; duelMixedBuildingsCleaned?: boolean } | null;
  const showBuildingsCleanedBanner = dirty.buildings || Boolean(locState?.duelMixedBuildingsCleaned);
  const replacedPositions = useMemo(() => (sanitized.positions.length ? sanitized.positions : (locState?.duelMixedUnitReplaced ?? [])), [sanitized.positions, locState?.duelMixedUnitReplaced]);
  const core = resources.core.data, trees = resources.trees.data;
  const getHeroLimit = useMemo(
    () => (core ? (uidRaw: string | number | null | undefined) => {
      const id = Number(uidRaw);
      return Number.isInteger(id) && id > 0 ? getMixedHeroTrainLimit(core.unitById[id]) : null;
    } : null),
    [core],
  );
  reconcileDuelModeMemory(modeMemory, params, navigationType, location.key, typeof window !== 'undefined' ? (window.history.state as { idx?: number } | null)?.idx : null, getHeroLimit);
  const dataMismatch = !pureEntry && input.data !== DATA_VERSION;
  const loadError = resources.core.error || resources.trees.error;
  const ctx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const lastSelfWrittenRawRef = useRef<string | null>(null);
  const [preloadedSnap, setPreloadedSnap] = useState<Sim2dCommittedSnapshot<MixedSimMeta> | null>(null);
  const [lastRadarRawCommit, setLastRadarRawCommit] = useState<string | null>(null);
  const [bldgDraftInvalid, setBldgDraftInvalid] = useState<Record<string, boolean>>({});
  const handleBldgDraftInvalidChange = useCallback((side: 'a' | 'b', slotIndex: number, invalid: boolean) => {
    const key = `${side}:${slotIndex}`;
    setBldgDraftInvalid((prev) => {
      if (Boolean(prev[key]) === invalid) return prev;
      const next = { ...prev };
      if (invalid) next[key] = true; else delete next[key];
      return next;
    });
  }, []);
  const hasGarrisonDraftError = Object.values(bldgDraftInvalid).some(Boolean);

  useEffect(() => {
    if (!pureEntry || !core || !ctx || loadError) return;
    const nextParams = buildDefaultMixedDuelParams(ctx, core.unitById);
    if (nextParams) { lastSelfWrittenRawRef.current = nextParams.toString(); setParams(nextParams, { replace: true }); }
  }, [pureEntry, core, ctx, loadError, setParams]);

  const rawView = useMemo(() => {
    if (!core || !ctx || pureEntry) return null;
    try { return { a: resolveMixedSide(ctx, core, input.a, 'a'), b: resolveMixedSide(ctx, core, input.b, 'b'), error: '' }; }
    catch { return { a: null, b: null, error: '资料或属性解析异常，未生成战果。请重试资料，或更换单位后再计算。' }; }
  }, [core, ctx, input, pureEntry]);
  const techAnalysis = useMemo(() => (core && rawView?.a && rawView.b ? { a: analyzeMixedTechIssues(core, input.a, rawView.a), b: analyzeMixedTechIssues(core, input.b, rawView.b) } : null), [core, rawView, input]);
  const techCounts = useMemo(() => {
    if (!core || !rawView?.a || !rawView.b) return null;
    const aUnits = rawView.a.rows.flatMap((r) => (r.unit ? [r.unit] : []));
    const bUnits = rawView.b.rows.flatMap((r) => (r.unit ? [r.unit] : []));
    return {
      a: buildMixedSideTechCountView({
        core, input: input.a, sideView: rawView.a, techAnalysis: techAnalysis?.a,
        ...(bPending ? {} : { opponents: bUnits, opponentHasBuildings: (input.b.buildings?.length ?? 0) > 0 }),
      }),
      b: buildMixedSideTechCountView({
        core, input: input.b, sideView: rawView.b, techAnalysis: techAnalysis?.b,
        opponents: aUnits, opponentHasBuildings: (input.a.buildings?.length ?? 0) > 0,
      }),
    };
  }, [core, rawView, input, techAnalysis, bPending]);
  const view = useMemo(() => {
    if (!rawView || !techAnalysis) return rawView;
    const anyRamGar = input.a.rows.some((r) => Boolean(r.garrison)) || input.b.rows.some((r) => Boolean(r.garrison));
    const capErr = (side: 'a' | 'b', sv: MixedSideView | null) => {
      const total = sv?.entityCounts?.entityTotal ?? 0;
      return anyRamGar && total > SIM2D_MAX_PER_SIDE
        ? [{ field: `mix-${side}-rows`, message: `${side.toUpperCase()} 方共 ${total} 个实体，超出上限 ${total - SIM2D_MAX_PER_SIDE} 个。请减少冲车或乘员。` }]
        : [];
    };
    return {
      ...rawView,
      a: rawView.a ? { ...rawView.a, errors: [...aggregateMixedTechFieldErrors('a', rawView.a.errors, techAnalysis.a), ...capErr('a', rawView.a)] } : rawView.a,
      b: rawView.b ? { ...rawView.b, errors: [...aggregateMixedTechFieldErrors('b', rawView.b.errors, techAnalysis.b), ...capErr('b', rawView.b)] } : rawView.b,
    };
  }, [rawView, techAnalysis, input]);
  const fields = [...(view?.a?.errors ?? []), ...(bPending ? [] : (view?.b?.errors ?? []))];
  const hasRamGarBlockingError = fields.some((e) => e.field.includes('-gar-') || (e.field.endsWith('-rows') && e.message.includes('超出上限')));
  const ready = !!core && !!ctx && !loadError && !pureEntry;
  const canCompute = ready && !bPending && !legacy && !protocolErrors.length && !dataMismatch && !view?.error && !hasRamGarBlockingError && !hasGarrisonDraftError && !!view?.a?.army && !!view.b?.army;
  const mixedHasModeledSplash = Boolean(view?.a && view.b && mixedDuelHasModeledSplash(view.a, view.b));
  const effectiveFf = mixedHasModeledSplash ? input.friendlyFire !== false : true;
  const envView = useMemo(() => buildMixedBattleEnvView(input, view), [input, view]);

  useMixedAutoSanitize({
    pureEntry, protocolErrorCount: protocolErrors.length, legacy, dataMismatch, bPending, raw, input, sanitizedPositions: sanitized.positions, replacedPositions,
    rawRelicsDirty: dirty.relics, rawBuildingsDirty: dirty.buildings, rawTeamDirty: dirty.team, rawSeedDirty: dirty.seed, rawFfDirty: dirty.ff, rawEnvDirty: dirty.env,
    canCompute, mixedHasModeledSplash, core, trees, loadError, lastSelfWrittenRawRef, setParams,
  });

  const training = useMemo(() => {
    if (!core || !trees || !view?.a || !view.b) return null;
    const from = (side: 'a' | 'b') => {
      const sideDraftInvalid = Object.keys(bldgDraftInvalid).some((k) => k.startsWith(`${side}:`));
      const msgs = !ready ? ['资料尚未就绪。'] : legacy ? ['请先载入新规则。'] : sharedErrors.length ? sharedErrors : dataMismatch ? ['请先确认使用当前固定数据重新校验。'] : sideDraftInvalid ? ['存在未完成的驻军数量草稿，请先修正。'] : sideErrors[side];
      return msgs.length ? { errors: msgs.map((message) => ({ field: '', message })) } : mixedTrainingTransfer({ core, trees }, input[side], side, view[side]!);
    };
    return { a: from('a'), b: from('b') };
  }, [core, trees, view, ready, legacy, sharedErrors, dataMismatch, sideErrors, input, bldgDraftInvalid]);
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
  const [autoPlayNonce, setAutoPlayNonce] = useState(0);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<MixedPresetUndoSnapshot | null>(null);
  const [resultEl, setResultEl] = useState<HTMLElement | null>(null);
  const [calcEl, setCalcEl] = useState<HTMLDivElement | null>(null);
  const [notice, setNotice] = useState<MixedNotice | null>(null);
  const [shareFallback, setShareFallback] = useState('');
  const [exitMode, setExitMode] = useState<MixedExitMode | null>(null);
  const [techObjectHints, setTechObjectHints] = useState<Partial<Record<'a' | 'b', string>>>({});
  const shareRequestRef = useRef(0), originFocusRef = useRef<HTMLElement | null>(null), pendingKeyboardExitRef = useRef(false);
  const shareFallbackRef = useRef<HTMLTextAreaElement>(null), lastEditRef = useRef<{ side: 'a' | 'b'; id?: string } | null>(null);
  const resultNodeRef = useRef<HTMLElement | null>(null), resultHeading = useRef<HTMLHeadingElement>(null), configError = useRef<HTMLElement>(null);
  const pendingResultFocusRef = useRef<{ signature: string; scroll: boolean } | null>(null), upgradeFocusRef = useRef<string | null>(null);
  const bindResultEl = useCallback((el: HTMLElement | null) => { resultNodeRef.current = el; setResultEl(el); }, []);

  const [scope, setScope] = useState({ raw, core, trees, loadError });
  if (scope.raw !== raw || scope.core !== core || scope.trees !== trees || scope.loadError !== loadError) {
    const rawChanged = scope.raw !== raw;
    const upgradeMatched = rawChanged && pendingUpgradeRaw !== null && pendingUpgradeRaw === raw;
    const seedMatched = rawChanged && pendingSeedRaw !== null && pendingSeedRaw === raw;
    const radarMatched = rawChanged && lastRadarRawCommit !== null && lastRadarRawCommit === raw;
    if (rawChanged && pendingUpgradeRaw !== null) setPendingUpgradeRaw(null);
    if (rawChanged && pendingSeedRaw !== null) setPendingSeedRaw(null);
    if (rawChanged && lastRadarRawCommit !== null) setLastRadarRawCommit(null);
    setScope({ raw, core, trees, loadError });
    if (!seedMatched && !radarMatched && computeSig !== raw) setComputeSig(null);
    setExitMode(null);
    setShareFallback('');
    setNotice(upgradeMatched ? { kind: 'status', text: `已按「${MIXED_RULE_LABEL}」重新计算。` } : null);
    if (loadError) setAutoEligible(false);
    else if (rawChanged && !seedMatched && !radarMatched) {
      setPendingUserEditRaw(null);
      if (pendingUserEditRaw !== raw) { setAutoEligible(true); setHasRun(false); }
    }
  }
  useLayoutEffect(() => () => { shareRequestRef.current++; }, [raw, core, trees, loadError]);
  useLayoutEffect(() => { if (raw !== lastSelfWrittenRawRef.current) setTechObjectHints({}); }, [raw]);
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
  const stale = !bPending && !shouldRun && hasRun;
  const batchBaseSig = useMemo(() => `${encodeMixedDuel({ ...input, seed: undefined }, { omitB: bPending }).toString()}|ff=${Number(effectiveFf)}|seed=${seed}`, [input, bPending, effectiveFf, seed]);
  const simSetup = useMemo<{ meta: MixedSimMeta; input: Sim2dInput } | null>(
    () => (!shouldRun || !ctx || !view?.a?.army || !view.b?.army ? null : buildMixedSimSetup({ ctx, input, aView: view.a, bView: view.b, kite, seed, isCustomSeed, friendlyFireOnAllies: effectiveFf, envView })),
    [shouldRun, ctx, view, input, kite, seed, isCustomSeed, effectiveFf, envView],
  );
  const runState = useSim2dRun<MixedSimMeta>({ enabled: Boolean(simSetup), configSig: raw, modeKey: 'mix', meta: simSetup?.meta ?? null, simInput: simSetup?.input ?? null, preloadedSnap });
  const batch = useSim2dBatch(batchBaseSig, simSetup?.input ?? null, Boolean(simSetup) && !runState.eligibilityFallback);

  const focusRadarTarget = (rowId: string, focusMode: 'replay' | 'baseline') => {
    requestAnimationFrame(() => {
      if (focusMode === 'baseline') {
        document.querySelector<HTMLElement>(`[data-t="duel-radar-row-${rowId}"] button`)?.focus();
      } else {
        const el = document.querySelector<HTMLElement>('[data-t="battle-replay"] .duel-replay-title');
        if (el) {
          const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
          el.focus({ preventScroll: true });
        }
      }
    });
  };

  const prevRawRef = useRef(raw);
  const allowedSteadyRawRef = useRef<string | null>(null);
  const pendingRadarCommitRawRef = useRef<string | null>(null);
  const radar = useDuelRadar<MixedSimMeta>({
    onCommitRow: (bundle: RadarCommittedBundle<MixedSimMeta>, { focusMode }) => {
      const nextParams = new URLSearchParams(bundle.urlSearch);
      const nextRaw = nextParams.toString();
      // 仅当当前局保有合法稳态来源时同步更新目标 raw；双方变化仍由子层 sigMismatch 清除
      if (allowedSteadyRawRef.current !== null && allowedSteadyRawRef.current === prevRawRef.current) {
        allowedSteadyRawRef.current = nextRaw;
      }
      pendingRadarCommitRawRef.current = nextRaw;
      setPreloadedSnap(bundle.snapshot);
      setLastRadarRawCommit(nextRaw);
      lastSelfWrittenRawRef.current = nextRaw;
      setHasRun(true);
      setComputeSig(nextRaw);
      setParams(nextParams, { replace: true });
      setAutoPlayNonce((n) => n + 1);
      focusRadarTarget(bundle.rowId, focusMode);
    },
    onSameConfigReplay: (rowId, { focusMode }) => {
      setAutoPlayNonce((n) => n + 1);
      focusRadarTarget(rowId, focusMode);
    },
  });

  useEffect(() => {
    if (prevRawRef.current === raw) return;
    prevRawRef.current = raw;
    if (pendingRadarCommitRawRef.current === raw) {
      pendingRadarCommitRawRef.current = null;
      return;
    }
    pendingRadarCommitRawRef.current = null;
    queueMicrotask(() => setPreloadedSnap(null));
    radar.invalidate('edit');
  }, [raw, radar]);

  const handleRequestRadarScan = useCallback(() => {
    if (!core || !ctx || !simSetup || !runState.fresh || runState.eligibilityFallback || runState.workerError) return;
    const baseOutcome = runState.fresh.outcome;
    if (baseOutcome.summary.status !== 'win' && baseOutcome.summary.status !== 'draw') return;
    const frozenInput = input;
    const frozenTarget: RadarTargetConfig = {
      env: { elevation: envView.elevation, terrain: envView.effectiveTerrain, staggered: envView.effectiveStaggered },
      bldgPosA: (frozenInput.a.buildings ?? []).map((b) => b.pos),
      bldgPosB: (frozenInput.b.buildings ?? []).map((b) => b.pos),
    };
    const frozenSeed = seed, frozenCustom = isCustomSeed, frozenFf = effectiveFf, frozenKite = kite;
    const sideAM = extractRadarSideMetrics(baseOutcome.summary.a);
    const sideBM = extractRadarSideMetrics(baseOutcome.summary.b);
    const baseIndexPp = sideAM.hpPct !== null && sideBM.hpPct !== null ? sideAM.hpPct - sideBM.hpPct : null;
    const baseWinner = baseOutcome.summary.winner ?? (baseOutcome.summary.status === 'draw' ? 'draw' : undefined);

    const buildForTarget = (target: RadarTargetConfig) => {
      const scenInput = applyRadarTargetToMixedInput(frozenInput, target);
      const aV = resolveMixedSide(ctx, core, scenInput.a, 'a');
      const bV = resolveMixedSide(ctx, core, scenInput.b, 'b');
      if (!aV.army || !bV.army) return null;
      const scenEnvView = buildMixedBattleEnvView(scenInput, { a: aV, b: bV });
      const setup = buildMixedSimSetup({ ctx, input: scenInput, aView: aV, bView: bV, kite: frozenKite, seed: frozenSeed, isCustomSeed: frozenCustom, friendlyFireOnAllies: frozenFf, envView: scenEnvView });
      return { scenInput, setup };
    };

    const baseline: RadarBaseline<MixedSimMeta> = {
      key: raw,
      isMixed: true,
      targetConfig: frozenTarget,
      baselineRowId: 'std-flat',
      baseSummary: baseOutcome.summary,
      baseWinner,
      baseIndexPp,
      originUrlSearch: raw,
      originSnapshot: runState.fresh,
      buildScenarioInput: (target, recordReplay) => {
        const built = buildForTarget(target);
        if (!built?.setup) return null;
        return { ...built.setup.input, options: { ...built.setup.input.options, recordReplay } };
      },
      buildScenarioUrl: (target) => encodeMixedDuel(applyRadarTargetToMixedInput(frozenInput, target)).toString(),
      buildScenarioSigAndMeta: (target) => {
        const built = buildForTarget(target);
        if (!built?.setup) return null;
        return { sig: encodeMixedDuel(built.scenInput).toString(), modeKey: 'mix', meta: built.setup.meta };
      },
    };
    radar.startScan(baseline);
  }, [core, ctx, simSetup, runState.fresh, runState.eligibilityFallback, runState.workerError, input, envView, seed, isCustomSeed, effectiveFf, kite, raw, radar]);

  const activeSnap = runState.fresh && runState.fresh.sig === raw ? runState.fresh : null;
  const sim2dBundle = useMemo<{ meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!shouldRun || !activeSnap || runState.eligibilityFallback || runState.workerError) return null;
    const { meta, outcome: res } = activeSnap;
    const vm = res.replay ? buildSim2dReplayViewModel({ kind: 'mixed', summary: res.summary, replay: res.replay, aRows: meta.aRows, bRows: meta.bRows, aCivZh: civByEn(meta.input.a.civ)?.zh ?? meta.input.a.civ, bCivZh: civByEn(meta.input.b.civ)?.zh ?? meta.input.b.civ, ...(meta.buildings ? { buildings: meta.buildings } : {}), envView: meta.envView }) : undefined;
    return {
      meta,
      outcome: {
        engineKind: 'sim2d', configSig: activeSnap.sig, seed: meta.seed, isCustomSeed: meta.isCustomSeed,
        sim2d: { summary: res.summary, replay: res.replay, viewModel: vm, kiteSummary: buildSim2dKiteSummary(res.summary, meta.aRows, meta.bRows, res.replay), opening: vm?.opening ?? deriveSim2dOpeningSummary(res.summary), replayUnavailable: !res.replay, activeSim2dMechs: meta.activeMechs },
        stickySummary: summarizeSim2dMixed(res.summary, meta.input),
      },
    };
  }, [shouldRun, activeSnap, runState.eligibilityFallback, runState.workerError]);

  const fallbackBundle = useMemo<{ meta: MixedSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!simSetup || (!runState.eligibilityFallback && !runState.workerError)) return null;
    const { meta } = simSetup;
    return {
      meta,
      outcome: buildMixedFallbackOutcome({ raw, input: meta.input, aView: meta.aView, bView: meta.bView, aRows: meta.aRows, bRows: meta.bRows, kite: meta.kite, seed: meta.seed, isCustomSeed: meta.isCustomSeed, eligibilityFallback: runState.eligibilityFallback, workerError: runState.workerError, workerErrorKind: runState.workerErrorKind }),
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

  useEffect(() => { if (shareFallback && shareFallbackRef.current) { shareFallbackRef.current.focus(); shareFallbackRef.current.select(); } }, [shareFallback]);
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
    if (upgradeFocusRef.current === raw) { upgradeFocusRef.current = null; configError.current?.focus(); }
  }, [raw, hasVisibleResult, focusTick]);

  const stickyState = useMemo(() => {
    if (!canCompute || fallbackError) return null;
    if (resolvedBundle?.outcome.stickySummary) return { summary: resolvedBundle.outcome.stickySummary, tone: 'result' as const, targetEl: resultEl, ariaLabel: '当前混编对战结果摘要' };
    if (shouldRun) return null;
    return stale
      ? { summary: MIXED_STALE_SUMMARY, tone: 'stale' as const, targetEl: calcEl, ariaLabel: '混编配置已变化提醒' }
      : { summary: MIXED_READY_SUMMARY, tone: 'ready' as const, targetEl: calcEl, ariaLabel: '混编配置已就绪提示' };
  }, [canCompute, fallbackError, resolvedBundle, shouldRun, stale, resultEl, calcEl]);

  return (
    <MixedDuelInteraction
      raw={raw} input={input} seed={seed} bPending={bPending} modeMemory={modeMemory} setParams={setParams} core={core} ctx={ctx} view={view} techAnalysis={techAnalysis} techCounts={techCounts}
      training={training} unitEntries={unitEntries} formatUnitLabel={formatUnitLabel} investments={investments} ready={ready} legacy={legacy} dataMismatch={dataMismatch}
      loadError={loadError} protocolErrors={protocolErrors} fields={fields} canCompute={canCompute} shouldRun={shouldRun} stale={stale}
      mixedHasModeledSplash={mixedHasModeledSplash} effectiveFf={effectiveFf} envView={envView} aEntityTotal={aEntityTotal} bEntityTotal={bEntityTotal}
      predictedOverCap={predictedOverCap} receiptPhase={receiptPhase} runState={runState} batch={batch} radar={radar} onRequestRadarScan={handleRequestRadarScan}
      autoPlayNonce={autoPlayNonce} presetsOpen={presetsOpen} setPresetsOpen={setPresetsOpen} presetError={presetError} setPresetError={setPresetError}
      undoSnapshot={undoSnapshot} setUndoSnapshot={setUndoSnapshot}
      matchedBundle={matchedBundle} fallbackError={fallbackError}
      resolvedBundle={resolvedBundle} hasVisibleResult={hasVisibleResult} stickyState={stickyState} retryResources={resources.retry} replacedPositions={replacedPositions}
      showBuildingsCleanedBanner={showBuildingsCleanedBanner} notice={notice} shareFallback={shareFallback} exitMode={exitMode} techObjectHints={techObjectHints}
      pendingModeFocusRef={pendingModeFocusRef} setComputeSig={setComputeSig} setAutoEligible={setAutoEligible} setHasRun={setHasRun}
      setPendingUserEditRaw={setPendingUserEditRaw} setPendingSeedRaw={setPendingSeedRaw} setPendingUpgradeRaw={setPendingUpgradeRaw} setFocusTick={setFocusTick}
      setCalcEl={setCalcEl} setNotice={setNotice} setShareFallback={setShareFallback} setExitMode={setExitMode} setTechObjectHints={setTechObjectHints}
      shareRequestRef={shareRequestRef} originFocusRef={originFocusRef} pendingKeyboardExitRef={pendingKeyboardExitRef} shareFallbackRef={shareFallbackRef}
      lastEditRef={lastEditRef} resultHeading={resultHeading} configError={configError} pendingResultFocusRef={pendingResultFocusRef}
      upgradeFocusRef={upgradeFocusRef} lastSelfWrittenRawRef={lastSelfWrittenRawRef} allowedSteadyRawRef={allowedSteadyRawRef} hasRun={hasRun} clearPreloadedSnap={() => setPreloadedSnap(null)} bindResultEl={bindResultEl} onBldgDraftInvalidChange={handleBldgDraftInvalidChange}
    />
  );
}
