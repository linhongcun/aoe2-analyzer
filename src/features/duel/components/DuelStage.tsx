/** 单兵种对战调度舞台：2D Web Worker 引擎接入、回落计算、焦点恢复与结果分发。 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { KiteOptions } from '../../../domain/contactKite';
import { groupFight, oneVOneFight } from '../../../domain/duel';
import { formatDuelBudgetErrorText, type DuelBudgetPart } from '../../../domain/duelBudget';
import { buildDuelCapComparison, type DuelCapComparison, type DuelCapPatch } from '../../../domain/duelCapCompare';
import type { DuelElevation, DuelEnvState, DuelStaggered, DuelTerrain } from '../../../domain/duelParams';
import { extractRadarSideMetrics, type RadarTargetConfig } from '../../../domain/duelRadar';
import { fmtSide, type Mode } from '../../../domain/duelState';
import { SIM2D_MAX_PER_SIDE, type Sim2dInput, type Sim2dRowInput, type Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { useDuelRadar, type DuelRadarController, type RadarBaseline, type RadarCommittedBundle } from '../hooks/useDuelRadar';
import { useSim2dBatch, useSim2dRun, type Sim2dCommittedSnapshot } from '../hooks/useSim2dEngine';
import { buildDuelCapSideInput } from '../logic/duelCap';
import { buildDuelBattleEnvView, buildSim2dEnvOptions, type DuelBattleEnvView } from '../logic/duelEnvView';
import type { DuelNumericError } from '../logic/duelNumericDraft';
import { isUnavail, selectedTechsOf, type Resolved, type SideState } from '../logic/duelSide';
import { summarizeGroup, summarizeOneVOne, summarizeSim2dGroup, summarizeSim2dOneVOne } from '../logic/duelSummary';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import {
  buildSim2dKiteSummary, deriveSim2dOpeningSummary, formatSim2dFallback,
  formatSim2dWorkerErrorFallback, nextRandomSeed, type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BattleEnvBar } from './BattleEnvBar';
import { DuelHeroBudgetRecoveryCard, DuelInputInvalidCard } from './DuelNumericFeedback';
import type { DuelHeroBlock } from '../logic/duelHeroPolicy';
import type { DuelModelResultKind } from './DuelModelNote';
import { Group, OneVOne } from './DuelResults';
import { useDeterministicSeedFocus } from './DuelSharedParts';
import { DuelStickyResult } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';

interface SingleSimMeta {
  readonly mode: Mode; readonly A: Resolved; readonly B: Resolved;
  readonly na: number; readonly nb: number; readonly bud: number; readonly vils: number; readonly mins: number;
  readonly kite?: KiteOptions; readonly seed: number; readonly isCustomSeed: boolean; readonly friendlyFireOnAllies: boolean;
  readonly envView: DuelBattleEnvView; readonly aRows: readonly Sim2dRowInput[]; readonly bRows: readonly Sim2dRowInput[];
  readonly activeMechs: ReadonlySet<Sim2dSpecialMechId>;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function DuelStage({
  ctx, A, B, mode, cntA, cntB, bud, vils = 10, mins = 10, economyKey = '', kite, seed, isCustomSeed,
  friendlyFireOnAllies = true, onChangeFriendlyFire, env = { elevation: 'flat', terrain: 'open', staggered: 'none' },
  onChangeElevation, onChangeTerrain, onChangeStaggered, onApplyRadarEnv, onChangeSeed, onResetSeed, budgetErrorParts, inputErrors = [], onApplyCapPatch,
  onResultKindChange, onExpandConfigForFocus, onSwitchToMix, heroBlock = null, onApplyHeroBudgetPrimary, onApplyHeroBudgetSecondary, children,
}: {
  ctx: SimContext; A: SideState; B: SideState; mode: Mode; cntA: number | null; cntB: number | null;
  bud: number; vils?: number; mins?: number; economyKey?: string; kite?: KiteOptions; seed: number; isCustomSeed: boolean;
  friendlyFireOnAllies?: boolean; onChangeFriendlyFire?: (enabled: boolean) => void; env?: DuelEnvState;
  onChangeElevation?: (next: DuelElevation) => void; onChangeTerrain?: (next: DuelTerrain) => void; onChangeStaggered?: (next: DuelStaggered) => void;
  onApplyRadarEnv?: (nextEnv: DuelEnvState) => void;
  onChangeSeed: (nextSeed: number) => void; onResetSeed: () => void;
  budgetErrorParts?: readonly DuelBudgetPart[] | null; inputErrors?: readonly DuelNumericError[];
  onApplyCapPatch?: (patch: DuelCapPatch) => void; onResultKindChange?: (kind: DuelModelResultKind) => void;
  onExpandConfigForFocus?: (targetId: string) => void; onSwitchToMix?: () => void;
  heroBlock?: DuelHeroBlock | null; onApplyHeroBudgetPrimary?: () => void; onApplyHeroBudgetSecondary?: () => void; children: ReactNode;
}) {
  const [resEl, setResEl] = useState<HTMLDivElement | null>(null);
  const resHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingDetFocusRef = useRef<string | null>(null);
  const [preloadedSnap, setPreloadedSnap] = useState<Sim2dCommittedSnapshot<SingleSimMeta> | null>(null);
  const lastRadarEnvCommitRef = useRef<string | null>(null);
  const [autoPlayNonce, setAutoPlayNonce] = useState(0);
  const hasInputErrors = inputErrors.length > 0;
  const bothAvail = !isUnavail(A) && !isUnavail(B);
  const canSim = !hasInputErrors && bothAvail && !budgetErrorParts && !heroBlock;
  const na = mode === '1' ? 1 : (cntA ?? 0);
  const nb = mode === '1' ? 1 : (cntB ?? 0);
  const hasModeledSplash = bothAvail && singleDuelHasModeledSplash(A, B);
  const effectiveFf = mode === '1' || !hasModeledSplash ? true : friendlyFireOnAllies;
  const envView = useMemo(
    () => buildDuelBattleEnvView({
      env,
      isOneVOne: mode === '1',
      sideA: !isUnavail(A) ? { civ: A.civ, age: A.age, techs: selectedTechsOf(A) } : null,
      sideB: !isUnavail(B) ? { civ: B.civ, age: B.age, techs: selectedTechsOf(B) } : null,
    }),
    [env, mode, A, B],
  );

  const buildNonSeedSig = (sigNa: number, sigNb: number, sigEconomyKey: string, sigEnv: DuelEnvState = envView) =>
    [mode, fmtSide(A.spec), fmtSide(B.spec), sigNa, sigNb, sigEconomyKey, Number(Boolean(kite?.a)), Number(Boolean(kite?.b)),
      !isUnavail(A) ? A.relics : 0, !isUnavail(B) ? B.relics : 0, Number(effectiveFf), sigEnv.elevation,
      mode === '1' ? 'open' : sigEnv.terrain, mode === '1' ? 'none' : sigEnv.staggered].join('|');
  const envKey = `${envView.elevation}|${envView.effectiveTerrain}|${envView.effectiveStaggered}`;
  const baseNoEnvKey = bothAvail
    ? [mode, fmtSide(A.spec), fmtSide(B.spec), na, nb, economyKey, Number(Boolean(kite?.a)), Number(Boolean(kite?.b)),
        !isUnavail(A) ? A.relics : 0, !isUnavail(B) ? B.relics : 0, Number(effectiveFf), seed].join('|')
    : 'unavail';
  const nonSeedSig = bothAvail ? buildNonSeedSig(na, nb, economyKey) : 'unavail';
  const batchBaseSig = bothAvail ? `${nonSeedSig}|${seed}` : 'unavail';
  const configSig = `${batchBaseSig}|seed=${seed}`;

  const simSetup = useMemo<{ meta: SingleSimMeta; input: Sim2dInput } | null>(() => {
    if (!canSim || isUnavail(A) || isUnavail(B)) return null;
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: A, count: na }], [{ resolved: B, count: nb }]);
    return {
      meta: {
        mode, A, B, na, nb, bud: mode === 'r' || mode === 'w' ? bud : 0, vils: mode === 't' ? vils : 0, mins: mode === 't' ? mins : 0,
        kite, seed, isCustomSeed, friendlyFireOnAllies: effectiveFf, envView, aRows: bundle.a, bRows: bundle.b, activeMechs: bundle.activeMechs,
      },
      input: {
        a: bundle.a,
        b: bundle.b,
        options: {
          seed, recordReplay: true, friendlyFireOnAllies: effectiveFf,
          ...(kite ? { kite } : {}),
          ...(bundle.enabledHookIds.length ? { enabledHookIds: bundle.enabledHookIds } : {}),
          ...buildSim2dEnvOptions(envView),
        },
      },
    };
  }, [canSim, ctx, mode, A, B, na, nb, bud, vils, mins, kite, seed, isCustomSeed, effectiveFf, envView]);

  const runState = useSim2dRun<SingleSimMeta>({
    enabled: Boolean(simSetup),
    configSig,
    modeKey: mode === '1' ? '1' : 'group',
    meta: simSetup?.meta ?? null,
    simInput: simSetup?.input ?? null,
    preloadedSnap,
  });
  const batch = useSim2dBatch(batchBaseSig, simSetup?.input ?? null, Boolean(simSetup) && !runState.eligibilityFallback);

  const canSimRef = useRef(canSim);
  const simGenRef = useRef(0);
  const activeScanGenRef = useRef(-1);
  const focusRadarTarget = (rowId: string, focusMode: 'replay' | 'baseline', gen?: number) => {
    requestAnimationFrame(() => {
      if (!canSimRef.current || (gen !== undefined && gen !== simGenRef.current)) return;
      if (focusMode === 'baseline') {
        const el = document.querySelector<HTMLElement>(`[data-t="duel-radar-row-${rowId}"] button`);
        el?.focus();
      } else {
        const el = document.querySelector<HTMLElement>('[data-t="battle-replay"] .duel-replay-title');
        if (el) {
          el.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          el.focus({ preventScroll: true });
        }
      }
    });
  };

  const radar = useDuelRadar<SingleSimMeta>({
    onCommitRow: (bundle: RadarCommittedBundle<SingleSimMeta>, { focusMode }) => {
      if (!canSimRef.current || activeScanGenRef.current !== simGenRef.current) return;
      setPreloadedSnap(bundle.snapshot);
      lastRadarEnvCommitRef.current = `${bundle.targetConfig.env.elevation}|${bundle.targetConfig.env.terrain}|${bundle.targetConfig.env.staggered}`;
      onApplyRadarEnv?.(bundle.targetConfig.env);
      setAutoPlayNonce((n) => n + 1);
      focusRadarTarget(bundle.rowId, focusMode, activeScanGenRef.current);
    },
    onSameConfigReplay: (rowId, { focusMode }) => {
      if (!canSimRef.current || activeScanGenRef.current !== simGenRef.current) return;
      setAutoPlayNonce((n) => n + 1);
      focusRadarTarget(rowId, focusMode, activeScanGenRef.current);
    },
  });
  const radarRef = useRef(radar);
  useLayoutEffect(() => {
    canSimRef.current = canSim;
    radarRef.current = radar;
  });

  const prevRadarKeyRef = useRef({ canSim, base: baseNoEnvKey, envKey });
  useEffect(() => {
    const prev = prevRadarKeyRef.current;
    prevRadarKeyRef.current = { canSim, base: baseNoEnvKey, envKey };
    if (!canSim) {
      if (prev.canSim || prev.base !== baseNoEnvKey || prev.envKey !== envKey) {
        simGenRef.current += 1;
        lastRadarEnvCommitRef.current = null;
        queueMicrotask(() => setPreloadedSnap(null));
        radarRef.current.invalidate('clear');
      }
      return;
    }
    if (prev.base !== baseNoEnvKey) {
      simGenRef.current += 1;
      queueMicrotask(() => setPreloadedSnap(null));
      lastRadarEnvCommitRef.current = null;
      radarRef.current.invalidate('edit');
      return;
    }
    if (prev.envKey !== envKey) {
      if (lastRadarEnvCommitRef.current === envKey) {
        lastRadarEnvCommitRef.current = null;
        return;
      }
      simGenRef.current += 1;
      queueMicrotask(() => setPreloadedSnap(null));
      radarRef.current.invalidate('edit');
    }
  }, [canSim, baseNoEnvKey, envKey]);

  const handleRequestRadarScan = () => {
    if (!canSim || !simSetup || !runState.fresh || runState.eligibilityFallback || runState.workerError || mode === '1' || isUnavail(A) || isUnavail(B)) return;
    activeScanGenRef.current = simGenRef.current;
    const baseOutcome = runState.fresh.outcome;
    if (baseOutcome.summary.status !== 'win' && baseOutcome.summary.status !== 'draw') return;
    const baseEnv: DuelEnvState = { elevation: envView.elevation, terrain: envView.effectiveTerrain, staggered: envView.effectiveStaggered };
    const frozenTarget: RadarTargetConfig = { env: baseEnv, bldgPosA: [], bldgPosB: [] };
    const frozenA = A, frozenB = B, frozenNa = na, frozenNb = nb, frozenMode = mode, frozenBud = bud, frozenVils = vils, frozenMins = mins;
    const frozenKite = kite, frozenSeed = seed, frozenCustom = isCustomSeed, frozenFf = effectiveFf, frozenCtx = ctx, frozenEcon = economyKey;
    const bundleRows = buildSim2dSpecialBundle(frozenCtx, [{ resolved: frozenA, count: frozenNa }], [{ resolved: frozenB, count: frozenNb }]);
    const sideAM = extractRadarSideMetrics(baseOutcome.summary.a);
    const sideBM = extractRadarSideMetrics(baseOutcome.summary.b);
    const baseIndexPp = sideAM.hpPct !== null && sideBM.hpPct !== null ? sideAM.hpPct - sideBM.hpPct : null;
    const baseWinner = baseOutcome.summary.winner ?? (baseOutcome.summary.status === 'draw' ? 'draw' : undefined);

    const buildEnvViewFor = (target: RadarTargetConfig) =>
      buildDuelBattleEnvView({
        env: target.env,
        isOneVOne: false,
        sideA: { civ: frozenA.civ, age: frozenA.age, techs: selectedTechsOf(frozenA) },
        sideB: { civ: frozenB.civ, age: frozenB.age, techs: selectedTechsOf(frozenB) },
      });

    const baseline: RadarBaseline<SingleSimMeta> = {
      key: configSig,
      isMixed: false,
      targetConfig: frozenTarget,
      baselineRowId: 'std-flat',
      baseSummary: baseOutcome.summary,
      baseWinner,
      baseIndexPp,
      originUrlSearch: '',
      originSnapshot: runState.fresh,
      buildScenarioInput: (target, recordReplay) => {
        const scenEnvView = buildEnvViewFor(target);
        return {
          a: bundleRows.a,
          b: bundleRows.b,
          options: {
            seed: frozenSeed,
            recordReplay,
            friendlyFireOnAllies: frozenFf,
            ...(frozenKite ? { kite: frozenKite } : {}),
            ...(bundleRows.enabledHookIds.length ? { enabledHookIds: bundleRows.enabledHookIds } : {}),
            ...buildSim2dEnvOptions(scenEnvView),
          },
        };
      },
      buildScenarioUrl: () => '',
      buildScenarioSigAndMeta: (target) => {
        const scenEnvView = buildEnvViewFor(target);
        const scenSig = `${[frozenMode, fmtSide(frozenA.spec), fmtSide(frozenB.spec), frozenNa, frozenNb, frozenEcon, Number(Boolean(frozenKite?.a)), Number(Boolean(frozenKite?.b)), frozenA.relics, frozenB.relics, Number(frozenFf), scenEnvView.elevation, scenEnvView.effectiveTerrain, scenEnvView.effectiveStaggered].join('|')}|${frozenSeed}|seed=${frozenSeed}`;
        return {
          sig: scenSig,
          modeKey: 'group',
          meta: {
            mode: frozenMode, A: frozenA, B: frozenB, na: frozenNa, nb: frozenNb,
            bud: frozenMode === 'r' || frozenMode === 'w' ? frozenBud : 0, vils: frozenMode === 't' ? frozenVils : 0, mins: frozenMode === 't' ? frozenMins : 0,
            kite: frozenKite, seed: frozenSeed, isCustomSeed: frozenCustom, friendlyFireOnAllies: frozenFf,
            envView: scenEnvView, aRows: bundleRows.a, bRows: bundleRows.b, activeMechs: bundleRows.activeMechs,
          },
        };
      },
    };
    radar.startScan(baseline);
  };

  const sim2dBundle = useMemo<{ meta: SingleSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    const snap = runState.fresh;
    if (!snap || runState.eligibilityFallback || runState.workerError) return null;
    const { meta, outcome: raw } = snap;
    const vm = raw.replay
      ? buildSim2dReplayViewModel({
          kind: meta.mode === '1' ? 'one' : 'group', summary: raw.summary, replay: raw.replay, aRows: meta.aRows, bRows: meta.bRows,
          aCivZh: civByEn(meta.A.civ)?.zh ?? meta.A.civ, bCivZh: civByEn(meta.B.civ)?.zh ?? meta.B.civ, envView: meta.envView,
        })
      : undefined;
    return {
      meta,
      outcome: {
        engineKind: 'sim2d', configSig: snap.sig, seed: meta.seed, isCustomSeed: meta.isCustomSeed,
        sim2d: {
          summary: raw.summary, replay: raw.replay, viewModel: vm, kiteSummary: buildSim2dKiteSummary(raw.summary, meta.aRows, meta.bRows, raw.replay),
          opening: vm?.opening ?? deriveSim2dOpeningSummary(raw.summary), replayUnavailable: !raw.replay, activeSim2dMechs: meta.activeMechs,
          rowInputs: { a: meta.aRows, b: meta.bRows },
        },
        stickySummary: meta.mode === '1' ? summarizeSim2dOneVOne(meta.A, meta.B, raw.summary) : summarizeSim2dGroup(meta.A, meta.B, raw.summary),
      },
    };
  }, [runState.fresh, runState.eligibilityFallback, runState.workerError]);

  const fallbackBundle = useMemo<{ meta: SingleSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!simSetup || (!runState.eligibilityFallback && !runState.workerError)) return null;
    const { meta } = simSetup;
    const notice = runState.eligibilityFallback
      ? formatSim2dFallback(runState.eligibilityFallback, meta.na, meta.nb)
      : formatSim2dWorkerErrorFallback(runState.workerError ?? '', meta.na, meta.nb, runState.workerErrorKind === 'timeout');
    if (meta.mode === '1') {
      const oneFallback = oneVOneFight(meta.A.F, meta.B.F, meta.kite ? { kite: meta.kite } : {});
      const isAnalytic = notice.kind === 'worker-error' && oneFallback.mode === 'contact';
      return {
        meta,
        outcome: {
          engineKind: isAnalytic ? 'analytic-fallback' : 'static-fallback', configSig, seed: meta.seed, isCustomSeed: meta.isCustomSeed,
          fallbackNotice: notice, oneFallback, stickySummary: { ...summarizeOneVOne(meta.A, meta.B, oneFallback), modelLabel: isAnalytic ? '快速解析' : '静态对照' } as const,
        },
      };
    }
    const groupFallback = groupFight(meta.A.F, meta.na, meta.B.F, meta.nb, { recordReplay: false, ...(meta.kite ? { kite: meta.kite } : {}) });
    const engineKind = notice.kind === 'over-unit-cap' || notice.kind === 'worker-error' ? 'analytic-fallback' : 'static-fallback';
    const sticky = summarizeGroup(meta.A, meta.B, groupFallback, { na: meta.na, nb: meta.nb });
    let capCompare: DuelCapComparison | null = null;
    if (notice.kind === 'over-unit-cap' && engineKind === 'analytic-fallback' && groupFallback.status !== 'error') {
      const capA = buildDuelCapSideInput(meta.A, meta.na, meta.mode);
      const capB = buildDuelCapSideInput(meta.B, meta.nb, meta.mode);
      if (capA && capB) {
        capCompare = buildDuelCapComparison({
          mode: meta.mode, a: capA, b: capB, bud: meta.bud, vils: meta.vils, mins: meta.mins,
          formation: meta.envView.effectiveStaggered === 'ab' ? 'staggered' : 'standard',
          formationA: meta.envView.effectiveStaggered === 'a' || meta.envView.effectiveStaggered === 'ab' ? 'staggered' : 'standard',
          formationB: meta.envView.effectiveStaggered === 'b' || meta.envView.effectiveStaggered === 'ab' ? 'staggered' : 'standard',
          terrain: meta.envView.effectiveTerrain === 'chokepoint' ? 'chokepoint' : 'open',
          current: groupFallback, ...(meta.kite ? { kite: meta.kite } : {}),
        });
      }
    }
    return {
      meta,
      outcome: {
        engineKind, configSig, seed: meta.seed, isCustomSeed: meta.isCustomSeed, fallbackNotice: notice, groupFallback,
        stickySummary: sticky ? { ...sticky, modelLabel: engineKind === 'analytic-fallback' ? '快速解析' : '静态对照' } : null,
        capCompare,
      },
    };
  }, [simSetup, runState.eligibilityFallback, runState.workerError, runState.workerErrorKind, configSig]);

  const resolvedBundle = fallbackBundle ?? sim2dBundle;
  const effectiveResultKind: DuelModelResultKind = canSim && resolvedBundle ? resolvedBundle.outcome.engineKind : 'none';
  useEffect(() => {
    onResultKindChange?.(effectiveResultKind);
  }, [effectiveResultKind, onResultKindChange]);
  const stickySummary = canSim ? (resolvedBundle?.outcome.stickySummary ?? null) : null;
  const isReadyDeterministic = resolvedBundle?.outcome.engineKind === 'sim2d' && resolvedBundle.outcome.sim2d?.summary.stochasticRolls === 0;
  useDeterministicSeedFocus({ pendingRef: pendingDetFocusRef, expectedSig: nonSeedSig, outcome: resolvedBundle?.outcome, readySig: configSig });

  const capFocusTargetSigRef = useRef<string | null>(null);
  useEffect(() => {
    const targetSig = capFocusTargetSigRef.current;
    if (!targetSig) return;
    if (configSig !== targetSig) { capFocusTargetSigRef.current = null; return; }
    if (!resolvedBundle || resolvedBundle.outcome.configSig !== targetSig) return;
    capFocusTargetSigRef.current = null;
    const heading = resHeadingRef.current;
    if (!heading) return;
    heading.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  }, [resolvedBundle, configSig]);

  const focusConfigControls = () => {
    const capLimit = runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE;
    const countTarget = Math.max(0, nb - capLimit) > Math.max(0, na - capLimit) ? 'duel-nb' : 'duel-na';
    const targetId = mode === 'n' ? countTarget : mode === 'r' || mode === 'w' ? 'duel-bud' : mode === 't' ? 'duel-vil' : 'duel-a-unit';
    if (onExpandConfigForFocus && targetId === 'duel-a-unit') {
      onExpandConfigForFocus(targetId);
      return;
    }
    const el = document.getElementById(targetId) ?? document.getElementById('duel-a-unit');
    if (onExpandConfigForFocus && (!el || el.closest('[hidden]'))) {
      onExpandConfigForFocus(targetId);
      return;
    }
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    if (el instanceof HTMLElement) el.focus({ preventScroll: true });
  };
  const applyCapPatchFromResult = (patch: DuelCapPatch) => {
    const gear = resolvedBundle?.outcome.capCompare?.status === 'ok' ? resolvedBundle.outcome.capCompare.gear : null;
    const targetEconomyKey = mode === 'r' || mode === 'w' ? `bud=${patch.bud ?? bud}` : mode === 't' ? `vil=${patch.vil ?? vils}|min=${patch.min ?? mins}` : economyKey;
    capFocusTargetSigRef.current = bothAvail ? `${buildNonSeedSig(gear?.refA ?? na, gear?.refB ?? nb, targetEconomyKey)}|${seed}|seed=${seed}` : null;
    onApplyCapPatch?.(patch);
  };
  const envFallbackKind = runState.eligibilityFallback?.reason === 'over-unit-cap' ? 'over-unit-cap' : runState.eligibilityFallback || runState.workerError ? 'static-fallback' : null;
  const handleRetrySeed = () => { if (!isReadyDeterministic) onChangeSeed(nextRandomSeed(seed)); };
  const handleResetSeed = () => { if (isReadyDeterministic) pendingDetFocusRef.current = nonSeedSig; onResetSeed(); };

  return (
    <>
      <DuelStickyResult summary={stickySummary} targetEl={resEl} headingRef={resHeadingRef} />
      {children}
      {bothAvail && onChangeElevation && onChangeTerrain && onChangeStaggered && (
        <BattleEnvBar
          envView={envView}
          isOneVOne={mode === '1'}
          fallbackKind={canSim ? envFallbackKind : null}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChangeElevation={onChangeElevation}
          onChangeTerrain={onChangeTerrain}
          onChangeStaggered={onChangeStaggered}
        />
      )}
      {mode !== '1' && canSim && hasModeledSplash && onChangeFriendlyFire && !isUnavail(A) && !isUnavail(B) && (
        <FriendlyFireToggle enabled={effectiveFf} splashUnitNames={collectModeledSplashNames([A, B])} hasJurchenReduction={hasJurchenFriendlyFireReduction([A, B])} isOverCap={runState.eligibilityFallback?.reason === 'over-unit-cap'} capLimit={runState.eligibilityFallback?.limit} onChange={onChangeFriendlyFire} />
      )}
      {hasInputErrors ? (
        <DuelInputInvalidCard errors={inputErrors} />
      ) : !bothAvail ? (
        <div id="duel-pending" className="posbox duel-pending">
          <p data-t="pk-pending"><Icon name="info" className="ic" />先在上面选好能造的单位或文明，再出对战结果。</p>
        </div>
      ) : heroBlock?.kind === 'n' ? (
        <div id="duel-pending" className="posbox duel-pending">
          <p data-t="duel-hero-n-pending"><Icon name="info" className="ic" />请先调回超限的唯一英雄数量，再出对战结果。</p>
        </div>
      ) : budgetErrorParts ? (
        <div id="duel-res" className="posbox" role="alert" ref={setResEl}>
          <h2 ref={resHeadingRef} tabIndex={-1}>群战结果未生成</h2>
          <p>{budgetErrorParts.map((p, i) => (p.num ? <span key={i} className="num nw">{p.text}</span> : p.text))}</p>
          <span className="sr-only">{formatDuelBudgetErrorText(budgetErrorParts)}</span>
        </div>
      ) : heroBlock?.kind === 'budget' ? (
        <DuelHeroBudgetRecoveryCard
          block={heroBlock}
          onApplyPrimary={() => onApplyHeroBudgetPrimary?.()}
          onApplySecondary={() => onApplyHeroBudgetSecondary?.()}
          resultElRef={setResEl}
          headingRef={resHeadingRef}
        />
      ) : !resolvedBundle ? (
        <div className="posbox duel-sim2d-boot" data-t="duel-sim2d-boot" role="status">正在计算本次对局…</div>
      ) : resolvedBundle.meta.mode === '1' ? (
        <OneVOne
          ctx={ctx} A={resolvedBundle.meta.A} B={resolvedBundle.meta.B} outcome={resolvedBundle.outcome} envView={resolvedBundle.meta.envView}
          kite={resolvedBundle.meta.kite}
          showPendingOverlay={runState.showPendingOverlay} onRetrySeed={handleRetrySeed} onResetSeed={handleResetSeed}
          onRetrySim2d={runState.retry} batch={batch} resultElRef={setResEl} headingRef={resHeadingRef} onBackToConfig={focusConfigControls} onSwitchToMix={onSwitchToMix}
        />
      ) : (
        <Group
          ctx={ctx} A={resolvedBundle.meta.A} B={resolvedBundle.meta.B} na={resolvedBundle.meta.na} nb={resolvedBundle.meta.nb}
          mode={resolvedBundle.meta.mode} bud={resolvedBundle.meta.bud} budgetMode={resolvedBundle.meta.mode === 'w' ? 'w' : resolvedBundle.meta.mode === 't' ? 't' : 'r'}
          vils={resolvedBundle.meta.vils} mins={resolvedBundle.meta.mins} outcome={resolvedBundle.outcome} envView={resolvedBundle.meta.envView}
          kite={resolvedBundle.meta.kite}
          friendlyFireOnAllies={resolvedBundle.meta.friendlyFireOnAllies} onRestoreFriendlyFire={onChangeFriendlyFire ? () => onChangeFriendlyFire(true) : undefined}
          showPendingOverlay={runState.showPendingOverlay} autoPlayNonce={autoPlayNonce} onRetrySeed={handleRetrySeed} onResetSeed={handleResetSeed}
          onRetrySim2d={runState.retry} batch={batch} radar={radar as unknown as DuelRadarController<unknown>} onRequestRadarScan={handleRequestRadarScan}
          resultElRef={setResEl} headingRef={resHeadingRef}
          onBackToConfig={focusConfigControls} onApplyCapPatch={onApplyCapPatch ? applyCapPatchFromResult : undefined} onSwitchToMix={onSwitchToMix}
        />
      )}
    </>
  );
}
