/**
 * issue 2016：单兵种对战调度舞台。
 * 接入 useSim2dRun / useSim2dBatch，维护单兵配套输入快照（P1-1），移除外层参数 key 保零 CLS 与 resultElRef 连续，
 * 冷载占位使用 data-t="duel-sim2d-boot"（绝不挂 #duel-res，P2-1）。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { civByEn } from '../../../data';
import type { KiteOptions } from '../../../domain/contactKite';
import { groupFight, oneVOneFight } from '../../../domain/duel';
import { buildDuelCapComparison, type DuelCapComparison, type DuelCapPatch } from '../../../domain/duelCapCompare';
import { formatDuelBudgetErrorText, type DuelBudgetPart } from '../../../domain/duelBudget';
import type { DuelElevation, DuelEnvState, DuelTerrainFormation } from '../../../domain/duelParams';
import { fmtSide, type Mode } from '../../../domain/duelState';
import { SIM2D_MAX_PER_SIDE, type Sim2dInput, type Sim2dRowInput, type Sim2dSpecialMechId } from '../../../domain/sim2d/types';
import type { SimContext } from '../../../domain/simulator';
import { Icon } from '../../../shared/ui/Icon';
import { useSim2dBatch, useSim2dRun } from '../hooks/useSim2dEngine';
import { buildDuelCapSideInput } from '../logic/duelCap';
import { buildDuelBattleEnvView, buildSim2dEnvOptions, type DuelBattleEnvView } from '../logic/duelEnvView';
import type { DuelNumericError } from '../logic/duelNumericDraft';
import { isUnavail, selectedTechsOf, type Resolved, type SideState } from '../logic/duelSide';
import { summarizeGroup, summarizeOneVOne, summarizeSim2dGroup, summarizeSim2dOneVOne } from '../logic/duelSummary';
import { collectModeledSplashNames, hasJurchenFriendlyFireReduction, singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import {
  buildSim2dKiteSummary,
  deriveSim2dOpeningSummary,
  formatSim2dFallback,
  formatSim2dWorkerErrorFallback,
  nextRandomSeed,
  type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { buildSim2dSpecialBundle } from '../logic/sim2dSpecialAdapter';
import { buildSim2dReplayViewModel } from '../logic/sim2dViewModel';
import { BattleEnvBar } from './BattleEnvBar';
import { DuelInputInvalidCard } from './DuelNumericFeedback';
import { Group, OneVOne } from './DuelResults';
import { DuelStickyResult } from './DuelStickyResult';
import { FriendlyFireToggle } from './FriendlyFireToggle';

interface SingleSimMeta {
  readonly mode: Mode;
  readonly A: Resolved;
  readonly B: Resolved;
  readonly na: number;
  readonly nb: number;
  readonly bud: number;
  readonly vils: number;
  readonly mins: number;
  readonly kite?: KiteOptions;
  readonly seed: number;
  readonly isCustomSeed: boolean;
  readonly friendlyFireOnAllies: boolean;
  readonly envView: DuelBattleEnvView;
  readonly aRows: readonly Sim2dRowInput[];
  readonly bRows: readonly Sim2dRowInput[];
  readonly activeMechs: ReadonlySet<Sim2dSpecialMechId>;
}

export function DuelStage({
  ctx,
  A,
  B,
  mode,
  cntA,
  cntB,
  bud,
  vils = 10,
  mins = 10,
  economyKey = '',
  kite,
  seed,
  isCustomSeed,
  friendlyFireOnAllies = true,
  onChangeFriendlyFire,
  env = { elevation: 'flat', terrainFormation: 'open' },
  onChangeElevation,
  onChangeTerrainFormation,
  onChangeSeed,
  onResetSeed,
  budgetErrorParts,
  inputErrors = [],
  onApplyCapPatch,
  children,
}: {
  ctx: SimContext;
  A: SideState;
  B: SideState;
  mode: Mode;
  cntA: number | null;
  cntB: number | null;
  bud: number;
  vils?: number;
  mins?: number;
  economyKey?: string;
  kite?: KiteOptions;
  seed: number;
  isCustomSeed: boolean;
  friendlyFireOnAllies?: boolean;
  onChangeFriendlyFire?: (enabled: boolean) => void;
  env?: DuelEnvState;
  onChangeElevation?: (next: DuelElevation) => void;
  onChangeTerrainFormation?: (next: DuelTerrainFormation) => void;
  onChangeSeed: (nextSeed: number) => void;
  onResetSeed: () => void;
  budgetErrorParts?: readonly DuelBudgetPart[] | null;
  inputErrors?: readonly DuelNumericError[];
  onApplyCapPatch?: (patch: DuelCapPatch) => void;
  children: ReactNode;
}) {
  const [resEl, setResEl] = useState<HTMLDivElement | null>(null);
  const resHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingDetFocusRef = useRef<string | null>(null);
  const hasInputErrors = inputErrors.length > 0;
  const bothAvail = !isUnavail(A) && !isUnavail(B);
  const canSim = !hasInputErrors && bothAvail && !budgetErrorParts;
  const na = mode === '1' ? 1 : (cntA ?? 0);
  const nb = mode === '1' ? 1 : (cntB ?? 0);
  const kA = Number(Boolean(kite?.a));
  const kB = Number(Boolean(kite?.b));
  const modeKey = mode === '1' ? '1' : 'group';
  const hasModeledSplash = bothAvail && singleDuelHasModeledSplash(A, B);
  const effectiveFf = mode === '1' || !hasModeledSplash ? true : friendlyFireOnAllies;
  const showFfToggle = mode !== '1' && canSim && hasModeledSplash && Boolean(onChangeFriendlyFire);
  const envView = useMemo(
    () =>
      buildDuelBattleEnvView({
        env,
        isOneVOne: mode === '1',
        sideA: !isUnavail(A) ? { civ: A.civ, age: A.age, techs: selectedTechsOf(A) } : null,
        sideB: !isUnavail(B) ? { civ: B.civ, age: B.age, techs: selectedTechsOf(B) } : null,
      }),
    [env, mode, A, B],
  );

  const buildNonSeedSig = (sigNa: number, sigNb: number, sigEconomyKey: string) =>
    [
      mode,
      fmtSide(A.spec),
      fmtSide(B.spec),
      sigNa,
      sigNb,
      sigEconomyKey,
      kA,
      kB,
      !isUnavail(A) ? A.relics : 0,
      !isUnavail(B) ? B.relics : 0,
      Number(effectiveFf),
      envView.elevation,
      envView.effectiveTf,
    ].join('|');
  const nonSeedSig = bothAvail ? buildNonSeedSig(na, nb, economyKey) : 'unavail';
  const batchBaseSig = bothAvail ? `${nonSeedSig}|${seed}` : 'unavail';
  const configSig = `${batchBaseSig}|seed=${seed}`;

  const simSetup = useMemo<{ meta: SingleSimMeta; input: Sim2dInput } | null>(() => {
    if (!canSim || isUnavail(A) || isUnavail(B)) return null;
    const bundle = buildSim2dSpecialBundle(ctx, [{ resolved: A, count: na }], [{ resolved: B, count: nb }]);
    return {
      meta: {
        mode,
        A,
        B,
        na,
        nb,
        bud: mode === 'r' || mode === 'w' ? bud : 0,
        vils: mode === 't' ? vils : 0,
        mins: mode === 't' ? mins : 0,
        kite,
        seed,
        isCustomSeed,
        friendlyFireOnAllies: effectiveFf,
        envView,
        aRows: bundle.a,
        bRows: bundle.b,
        activeMechs: bundle.activeMechs,
      },
      input: {
        a: bundle.a,
        b: bundle.b,
        options: {
          seed,
          recordReplay: true,
          friendlyFireOnAllies: effectiveFf,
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
    modeKey,
    meta: simSetup?.meta ?? null,
    simInput: simSetup?.input ?? null,
  });

  const batch = useSim2dBatch(batchBaseSig, simSetup?.input ?? null, Boolean(simSetup) && !runState.eligibilityFallback);

  const activeSnap = runState.fresh;

  const sim2dBundle = useMemo<{ meta: SingleSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!activeSnap || runState.eligibilityFallback || runState.workerError) return null;
    const { meta, outcome: raw } = activeSnap;
    const replay = raw.replay;
    const vm = replay
      ? buildSim2dReplayViewModel({
          kind: meta.mode === '1' ? 'one' : 'group',
          summary: raw.summary,
          replay,
          aRows: meta.aRows,
          bRows: meta.bRows,
          aCivZh: civByEn(meta.A.civ)?.zh ?? meta.A.civ,
          bCivZh: civByEn(meta.B.civ)?.zh ?? meta.B.civ,
          envView: meta.envView,
        })
      : undefined;
    const kiteSummary = buildSim2dKiteSummary(raw.summary, meta.aRows, meta.bRows, replay);
    const stickySummary = meta.mode === '1' ? summarizeSim2dOneVOne(meta.A, meta.B, raw.summary) : summarizeSim2dGroup(meta.A, meta.B, raw.summary);
    return {
      meta,
      outcome: {
        engineKind: 'sim2d',
        configSig: activeSnap.sig,
        seed: meta.seed,
        isCustomSeed: meta.isCustomSeed,
        sim2d: {
          summary: raw.summary,
          replay,
          viewModel: vm,
          kiteSummary,
          opening: vm?.opening ?? deriveSim2dOpeningSummary(raw.summary),
          replayUnavailable: !replay,
          activeSim2dMechs: meta.activeMechs,
        },
        stickySummary,
      },
    };
  }, [activeSnap, runState.eligibilityFallback, runState.workerError]);

  const fallbackBundle = useMemo<{ meta: SingleSimMeta; outcome: DuelResolvedOutcome } | null>(() => {
    if (!simSetup) return null;
    if (!runState.eligibilityFallback && !runState.workerError) return null;
    const { meta } = simSetup;
    const notice = runState.eligibilityFallback
      ? formatSim2dFallback(runState.eligibilityFallback, meta.na, meta.nb)
      : formatSim2dWorkerErrorFallback(runState.workerError ?? '', meta.na, meta.nb, runState.workerErrorKind === 'timeout');

    if (meta.mode === '1') {
      const oneFallback = oneVOneFight(meta.A.F, meta.B.F, meta.kite ? { kite: meta.kite } : {});
      return {
        meta,
        outcome: {
          engineKind: notice.kind === 'worker-error' && oneFallback.mode === 'contact' ? 'analytic-fallback' : 'static-fallback',
          configSig,
          seed: meta.seed,
          isCustomSeed: meta.isCustomSeed,
          fallbackNotice: notice,
          oneFallback,
          stickySummary: (() => {
            const summary = summarizeOneVOne(meta.A, meta.B, oneFallback);
            return { ...summary, modelLabel: notice.kind === 'worker-error' && oneFallback.mode === 'contact' ? '快速解析' : '静态对照' } as const;
          })(),
        },
      };
    }

    const groupFallback = groupFight(meta.A.F, meta.na, meta.B.F, meta.nb, { recordReplay: false, ...(meta.kite ? { kite: meta.kite } : {}) });
    const engineKind = notice.kind === 'over-unit-cap' || notice.kind === 'worker-error' ? 'analytic-fallback' : 'static-fallback';
    const sticky = summarizeGroup(meta.A, meta.B, groupFallback, { na: meta.na, nb: meta.nb });
    let capCompare: DuelCapComparison | null = null;
    if (notice.kind === 'over-unit-cap' && engineKind === 'analytic-fallback' && groupFallback.status !== 'error') {
      const capMode = meta.mode;
      const capA = buildDuelCapSideInput(meta.A, meta.na, capMode);
      const capB = buildDuelCapSideInput(meta.B, meta.nb, capMode);
      if (capA && capB) {
        capCompare = buildDuelCapComparison({
          mode: capMode,
          a: capA,
          b: capB,
          bud: meta.bud,
          vils: meta.vils,
          mins: meta.mins,
          formation: meta.envView.effectiveTf === 'staggered' ? 'staggered' : 'standard',
          terrain: meta.envView.effectiveTf === 'chokepoint' ? 'chokepoint' : 'open',
          current: groupFallback,
          ...(meta.kite ? { kite: meta.kite } : {}),
        });
      }
    }
    return {
      meta,
      outcome: {
        engineKind,
        configSig,
        seed: meta.seed,
        isCustomSeed: meta.isCustomSeed,
        fallbackNotice: notice,
        groupFallback,
        stickySummary: sticky ? { ...sticky, modelLabel: engineKind === 'analytic-fallback' ? '快速解析' : '静态对照' } : null,
        capCompare,
      },
    };
  }, [simSetup, runState.eligibilityFallback, runState.workerError, runState.workerErrorKind, configSig]);

  const resolvedBundle = fallbackBundle ?? sim2dBundle;
  const stickySummary = !hasInputErrors && bothAvail && !budgetErrorParts ? (resolvedBundle?.outcome.stickySummary ?? null) : null;
  const resolvedStochasticRolls = resolvedBundle?.outcome.engineKind === 'sim2d' ? resolvedBundle.outcome.sim2d?.summary.stochasticRolls : undefined;
  const isReadyDeterministic = resolvedStochasticRolls === 0;
  const handleRetrySeed = () => {
    if (isReadyDeterministic) return;
    onChangeSeed(nextRandomSeed(seed));
  };
  const handleResetSeed = () => {
    if (isReadyDeterministic) pendingDetFocusRef.current = nonSeedSig;
    onResetSeed();
  };

  useEffect(() => {
    const pending = pendingDetFocusRef.current;
    if (pending === null) return;
    if (pending !== nonSeedSig) {
      pendingDetFocusRef.current = null;
      return;
    }
    if (!resolvedBundle) return;
    const outcome = resolvedBundle.outcome;
    if (outcome.engineKind !== 'sim2d' || !outcome.sim2d) {
      pendingDetFocusRef.current = null;
      return;
    }
    if (outcome.isCustomSeed || outcome.configSig !== configSig) return;
    pendingDetFocusRef.current = null;
    if (outcome.sim2d.summary.stochasticRolls !== 0) return;
    const detEl = document.querySelector<HTMLElement>('#duel [data-t="replay-deterministic"]');
    if (!detEl) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || active === document.documentElement || detEl.contains(active)) {
      detEl.focus({ preventScroll: true });
    }
  }, [resolvedBundle, nonSeedSig, configSig]);

  useEffect(
    () => () => {
      pendingDetFocusRef.current = null;
    },
    [],
  );
  const focusConfigControls = () => {
    const capLimit = runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE;
    const overA = Math.max(0, na - capLimit);
    const overB = Math.max(0, nb - capLimit);
    const countTarget = overB > overA ? 'duel-nb' : 'duel-na';
    const targetId = mode === 'n' ? countTarget : mode === 'r' || mode === 'w' ? 'duel-bud' : mode === 't' ? 'duel-vil' : 'duel-a-unit';
    const el = document.getElementById(targetId) ?? document.getElementById('duel-a-unit');
    if (!el) return;
    el.scrollIntoView({
      block: 'center',
      behavior: typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    if (el instanceof HTMLElement) el.focus({ preventScroll: true });
  };
  const envFallbackKind =
    runState.eligibilityFallback?.reason === 'over-unit-cap'
      ? 'over-unit-cap'
      : runState.eligibilityFallback || runState.workerError
        ? 'static-fallback'
        : null;
  const capFocusTargetSigRef = useRef<string | null>(null);
  useEffect(() => {
    const targetSig = capFocusTargetSigRef.current;
    if (!targetSig) return;
    if (configSig !== targetSig) {
      capFocusTargetSigRef.current = null;
      return;
    }
    if (!resolvedBundle || resolvedBundle.outcome.configSig !== targetSig) return;
    capFocusTargetSigRef.current = null;
    const heading = resHeadingRef.current;
    if (!heading) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    heading.focus({ preventScroll: true });
  }, [resolvedBundle, configSig]);
  const applyCapPatchFromResult = (patch: DuelCapPatch) => {
    const gear = resolvedBundle?.outcome.capCompare?.status === 'ok' ? resolvedBundle.outcome.capCompare.gear : null;
    const targetNa = gear?.refA ?? na;
    const targetNb = gear?.refB ?? nb;
    const targetEconomyKey =
      mode === 'r' || mode === 'w' ? `bud=${patch.bud ?? bud}` : mode === 't' ? `vil=${patch.vil ?? vils}|min=${patch.min ?? mins}` : economyKey;
    capFocusTargetSigRef.current = bothAvail ? `${buildNonSeedSig(targetNa, targetNb, targetEconomyKey)}|${seed}|seed=${seed}` : null;
    onApplyCapPatch?.(patch);
  };

  return (
    <>
      <DuelStickyResult summary={stickySummary} targetEl={resEl} headingRef={resHeadingRef} />
      {children}
      {bothAvail && onChangeElevation && onChangeTerrainFormation && (
        <BattleEnvBar
          envView={envView}
          isOneVOne={mode === '1'}
          fallbackKind={canSim ? envFallbackKind : null}
          capLimit={runState.eligibilityFallback?.limit ?? SIM2D_MAX_PER_SIDE}
          onChangeElevation={onChangeElevation}
          onChangeTerrainFormation={onChangeTerrainFormation}
        />
      )}
      {showFfToggle && !isUnavail(A) && !isUnavail(B) && (
        <FriendlyFireToggle
          enabled={effectiveFf}
          splashUnitNames={collectModeledSplashNames([A, B])}
          hasJurchenReduction={hasJurchenFriendlyFireReduction([A, B])}
          isOverCap={runState.eligibilityFallback?.reason === 'over-unit-cap'}
          capLimit={runState.eligibilityFallback?.limit}
          onChange={onChangeFriendlyFire!}
        />
      )}
      {hasInputErrors ? (
        <DuelInputInvalidCard errors={inputErrors} />
      ) : !bothAvail ? (
        <div id="duel-pending" className="posbox duel-pending">
          <p data-t="pk-pending">
            <Icon name="info" className="ic" />
            先在上面选好能造的单位或文明，再出对战结果。
          </p>
        </div>
      ) : budgetErrorParts ? (
        <div id="duel-res" className="posbox" role="alert" ref={setResEl}>
          <h2 ref={resHeadingRef} tabIndex={-1}>
            群战结果未生成
          </h2>
          <p>
            {budgetErrorParts.map((p, i) =>
              p.num ? (
                <span key={i} className="num nw">
                  {p.text}
                </span>
              ) : (
                p.text
              ),
            )}
          </p>
          <span className="sr-only">{formatDuelBudgetErrorText(budgetErrorParts)}</span>
        </div>
      ) : !resolvedBundle ? (
        <div className="posbox duel-sim2d-boot" data-t="duel-sim2d-boot" role="status">
          正在计算本次对局…
        </div>
      ) : resolvedBundle.meta.mode === '1' ? (
        <OneVOne
          ctx={ctx}
          A={resolvedBundle.meta.A}
          B={resolvedBundle.meta.B}
          outcome={resolvedBundle.outcome}
          envView={resolvedBundle.meta.envView}
          showPendingOverlay={runState.showPendingOverlay}
          onRetrySeed={handleRetrySeed}
          onResetSeed={handleResetSeed}
          onRetrySim2d={runState.retry}
          batch={batch}
          resultElRef={setResEl}
          headingRef={resHeadingRef}
          onBackToConfig={focusConfigControls}
        />
      ) : (
        <Group
          ctx={ctx}
          A={resolvedBundle.meta.A}
          B={resolvedBundle.meta.B}
          na={resolvedBundle.meta.na}
          nb={resolvedBundle.meta.nb}
          mode={resolvedBundle.meta.mode}
          bud={resolvedBundle.meta.bud}
          budgetMode={resolvedBundle.meta.mode === 'w' ? 'w' : resolvedBundle.meta.mode === 't' ? 't' : 'r'}
          vils={resolvedBundle.meta.vils}
          mins={resolvedBundle.meta.mins}
          outcome={resolvedBundle.outcome}
          envView={resolvedBundle.meta.envView}
          friendlyFireOnAllies={resolvedBundle.meta.friendlyFireOnAllies}
          onRestoreFriendlyFire={onChangeFriendlyFire ? () => onChangeFriendlyFire(true) : undefined}
          showPendingOverlay={runState.showPendingOverlay}
          onRetrySeed={handleRetrySeed}
          onResetSeed={handleResetSeed}
          onRetrySim2d={runState.retry}
          batch={batch}
          resultElRef={setResEl}
          headingRef={resHeadingRef}
          onBackToConfig={focusConfigControls}
          onApplyCapPatch={onApplyCapPatch ? applyCapPatchFromResult : undefined}
        />
      )}
    </>
  );
}
