/** 单兵种 1v1 结果区。 */
import { useCallback, useMemo, useRef, type Ref, type RefObject } from 'react';
import { oneWay, unitIsNonAttackingCaster } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { SimContext } from '../../../domain/simulator';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { effectiveOneMaxHp } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import type { Resolved } from '../logic/duelSide';
import { summarizeOneVOne } from '../logic/duelSummary';
import {
  computeSim2dEngagedSeconds,
  countSim2dOneHitDrops,
  sampleSim2dOneHitTimes,
  type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { buildShareNote, shareDurationLabel, unmodeledEntries, vgSidesOf } from '../logic/duelResultHelpers';
import { formatComputeMs, formatGameSeconds } from '../logic/duelTime';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { CounterSummary } from './CounterSummary';
import { DamageBreakdown } from './DamageBreakdown';
import { StaticOneWayTable } from './DuelOneWayTable';
import { OneTimeline } from './DuelTimeline';
import { TradeRow } from './DuelTradeAndBudget';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { OneFallbackOutcomeHeader } from './DuelFallbackOutcomeHeader';
import { DuelAnalysisLinks } from './DuelAnalysisLinks';
import { DuelFinalLosses } from './DuelFinalLosses';
import { DuelMechNotes } from './IgnoreArmorNotes';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';
import { DuelReplayMissing } from './DuelReplayMissing';
import { DisengagedNotice, KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';
import ShareImage from './DuelShareImage';

export function OneVOne({
  ctx,
  A,
  B,
  outcome,
  envView,
  showPendingOverlay,
  onRetrySeed,
  onResetSeed,
  onRetrySim2d,
  batch,
  resultElRef,
  headingRef,
  onBackToConfig,
}: {
  ctx: SimContext;
  A: Resolved;
  B: Resolved;
  outcome: DuelResolvedOutcome;
  envView?: DuelBattleEnvView;
  showPendingOverlay?: boolean;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController;
  resultElRef?: Ref<HTMLDivElement>;
  headingRef?: RefObject<HTMLHeadingElement>;
  onBackToConfig?: () => void;
}) {
  const sim = outcome.sim2d;
  const fallback = outcome.oneFallback;
  const ab = useMemo(() => (fallback ? fallback.ab : oneWay(A.F, B.F)), [fallback, A.F, B.F]);
  const ba = useMemo(() => (fallback ? fallback.ba : oneWay(B.F, A.F)), [fallback, B.F, A.F]);
  const unitById = useMemo(() => ({ [A.u.id]: A.u, [B.u.id]: B.u }), [A.u, B.u]);
  const replaySeekRef = useRef<((t: number) => void) | undefined>(undefined);
  const handleReplaySeekReady = useCallback((seek: ((t: number) => void) | undefined) => {
    replaySeekRef.current = seek;
  }, []);
  const seekReplayTime = useCallback((t: number) => replaySeekRef.current?.(t), []);

  const sim2dTimeline = useMemo(() => {
    if (!sim?.replay) return undefined;
    const replay = sim.replay;
    return {
      duration: sim.summary.duration,
      status: sim.summary.status,
      winner: sim.summary.winner,
      hitsA: sampleSim2dOneHitTimes(replay, 'a', 60),
      hitsB: sampleSim2dOneHitTimes(replay, 'b', 60),
      hitDropsA: countSim2dOneHitDrops(replay, 'a'),
      hitDropsB: countSim2dOneHitDrops(replay, 'b'),
      aDamagePerHit: ab.dmg,
      bDamagePerHit: ba.dmg,
      winnerHp: sim.summary.winner === 'a' ? sim.summary.a.total.hp : sim.summary.winner === 'b' ? sim.summary.b.total.hp : undefined,
      loserMaxHp: sim.summary.winner === 'a' ? sim.summary.b.total.maxHpTotal : sim.summary.winner === 'b' ? sim.summary.a.total.maxHpTotal : undefined,
    };
  }, [sim, ab.dmg, ba.dmg]);

  const vgSec = useMemo(() => {
    if (sim?.replay) return [computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const;
    if (fallback && fallback.mode === 'contact') return [fallback.contact.a[0]!.meleeUnitSeconds, fallback.contact.b[0]!.meleeUnitSeconds] as const;
    return [fallback?.duration ?? 0, fallback?.duration ?? 0] as const;
  }, [sim, fallback]);

  const aNoAttack = !ab.canAttack;
  const bNoAttack = !ba.canAttack;
  const bothNoAttack = !sim && ((fallback && 'outcome' in fallback && fallback.outcome === 'both-no-attack') || (aNoAttack && bNoAttack));
  if (bothNoAttack) {
    const summary = outcome.stickySummary ?? summarizeOneVOne(A, B, fallback!);
    const hasCaster = unitIsNonAttackingCaster(A.u) || unitIsNonAttackingCaster(B.u);
    return (
      <div id="duel-res" className="posbox" data-t="duel-both-no-attack" ref={resultElRef}>
        <OneFallbackOutcomeHeader
          r={fallback!}
          A={A}
          B={B}
          model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'}
          tone={summary.winner}
          headingRef={headingRef}
          onBackToConfig={onBackToConfig}
        />
        <p className="duel-no-atk-body">双方无法通过普通攻击分出胜负。{hasCaster ? '招降与治疗未计入。' : ''}</p>
      </div>
    );
  }

  const summary = outcome.stickySummary ?? summarizeOneVOne(A, B, fallback!);
  const wn = summary.headline;
  const shareNote = buildShareNote(
    outcome.engineKind,
    outcome.isCustomSeed,
    outcome.seed,
    true,
    false,
    envView,
    outcome.fallbackNotice?.reason,
    undefined,
    sim ? sim.summary.stochasticRolls > 0 : undefined,
  );

  if (sim) {
    const s = sim.summary;
    const opening = sim.opening;
    const hasOpening = Boolean(opening && opening.volleys > 0);
    const hasKite = hasAnyKiteEnabled(sim.kiteSummary);
    const isDisengaged = s.status === 'disengaged';
    const winnerTotals = s.winner === 'a' ? s.a.total : s.winner === 'b' ? s.b.total : null;
    const winnerHp = winnerTotals?.hp ?? 0;
    const winnerDis = (winnerTotals?.dismountedAlive ?? 0) > 0;
    const winnerMaxHp = winnerTotals ? effectiveOneMaxHp(winnerTotals.aliveMaxHpTotal, winnerTotals.maxHpTotal, winnerTotals.dismountedAlive) : 0;
    const shareRemaining =
      s.status === 'timeout' || s.status === 'disengaged'
        ? `A ${formatHp(s.a.total.hp)}${s.a.total.dismountedAlive > 0 ? '（下马）' : ''} / B ${formatHp(s.b.total.hp)}${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}`
        : winnerDis
          ? `${formatHp(winnerHp)} / ${formatHp(winnerMaxHp)}（下马）`
          : formatHp(winnerHp);

    return (
      <div id="duel-res" className="posbox" ref={resultElRef}>
        <DuelOutcomeHeader
          title={duelOutcomeTitle(s.status, s.winner, (s.winner === 'a' ? A : B).u.zh)}
          model="2D 逐单位仿真"
          tone={summary.winner}
          neutral={s.status !== 'win'}
          headingRef={headingRef}
          onBackToConfig={onBackToConfig}
          showSecondaryOnMobile={hasOpening}
          durationText={
            <>
              含接近 <span className="num nw">{formatGameSeconds(s.duration)}</span> 游戏秒
              {hasOpening && opening && s.keyTimes.meleeContactAt !== null && (
                <span className="duel-duration-melee-mobile">
                  {' '}
                  · <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span>近战接敌
                </span>
              )}
            </>
          }
          primaryMetric={
            s.status === 'win' && winnerTotals ? (
              <>
                <strong className="num nw">
                  剩余生命 {formatHp(winnerHp)} / {formatHp(winnerMaxHp)}
                </strong>
                <small>
                  剩余约 <span className="num nw">{winnerMaxHp > 0 ? Math.round((winnerHp / winnerMaxHp) * 100) : 0}%</span>
                  {winnerDis && (
                    <>
                      {' '}
                      ·{' '}
                      <span className="duel-dismount-badge" data-t="duel-dismount-badge">
                        下马形态存活
                      </span>
                    </>
                  )}
                </small>
              </>
            ) : (
              <>
                <strong className="num nw">
                  A 余 {s.a.total.alive} · B 余 {s.b.total.alive}
                </strong>
                <small>
                  剩余生命{' '}
                  <span className="num nw">
                    A {formatHp(s.a.total.hp)} · B {formatHp(s.b.total.hp)}
                  </span>
                </small>
              </>
            )
          }
          secondaryMetrics={
            <>
              {s.keyTimes.firstFireAt !== null && (
                <span>
                  首次开火 <span className="num nw">{formatGameSeconds(s.keyTimes.firstFireAt)} 秒</span>
                </span>
              )}
              {hasOpening && opening && (
                <span data-t="duel-opening">
                  {opening.side.toUpperCase()} 方先发 <span className="num nw">{opening.volleys} 轮</span>
                </span>
              )}
              {hasOpening && opening && opening.endReason === 'return-fire' && s.keyTimes.returnFireAt !== null && s.keyTimes.returnFireSide !== null && (
                <span className="duel-return-fire-pill" data-t="duel-return-fire">
                  {s.keyTimes.returnFireSide.toUpperCase()} 方于 <span className="num nw">{formatGameSeconds(s.keyTimes.returnFireAt)} 秒</span>远程还击
                </span>
              )}
              {s.keyTimes.meleeContactAt !== null && (
                <span className="duel-secondary-melee-desktop">
                  近战接敌 <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span>
                </span>
              )}
            </>
          }
        />
        <DuelMechNotes a={A} b={B} />
        {isDisengaged && (
          <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim.kiteSummary.disengagedAt ?? s.duration} />
        )}
        <DuelUnmodeledNotes
          usesContact
          entries={unmodeledEntries(A, B)}
          vgSides={vgSidesOf(A, B, vgSec[0], vgSec[1])}
          engineKind="sim2d"
          activeSim2dMechs={sim.activeSim2dMechs}
          specialTelemetry={s.specialTelemetry}
          simSummary={s}
        />
        {hasKite && (
          <section className="contact-summary kite-one-summary" data-t="duel-kite-summary" aria-label="拉扯与后撤摘要">
            <KiteSummaryCard kite={sim.kiteSummary} status={s.status} headingLevel={3} />
            <p className="note">
              <KiteContactBoundary />
            </p>
          </section>
        )}
        {sim.viewModel ? (
          <BattleReplay
            vm={sim.viewModel}
            activeSig={outcome.configSig}
            unitById={unitById}
            seed={outcome.seed}
            isCustomSeed={outcome.isCustomSeed}
            showPendingOverlay={showPendingOverlay}
            onRetrySeed={onRetrySeed}
            onResetSeed={onResetSeed}
            batch={batch}
            onSeekReady={handleReplaySeekReady}
          />
        ) : (
          <DuelReplayMissing onRetry={onRetrySim2d} />
        )}
        <div className="duel-result-lower">
          <div className="duel-result-analysis">
            <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
              <h3>伤害原因</h3>
              <CounterSummary a={A.F} b={B.F} />
              <TradeRow A={A} B={B} na={1} nb={1} aAlive={s.a.total.alive} bAlive={s.b.total.alive} />
              <OneTimeline A={A} B={B} sim2d={sim2dTimeline} onSeekTime={seekReplayTime} />
              <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote elevationActive={Boolean(envView?.highSide)} />
              <DamageBreakdown ctx={ctx} a={A} b={B} />
              <DuelAnalysisLinks />
            </section>
            <DuelFinalLosses summary={s} vm={sim.viewModel} onSeekTime={seekReplayTime} />
          </div>
          <div className="duel-result-context">
            <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />
            <ShareImage
              title={`${A.u.zh} 对 ${B.u.zh}：${wn}`}
              mode="sim2d"
              stats={
                isDisengaged
                  ? [
                      [shareDurationLabel(s.status, 'sim2d'), `${formatGameSeconds(s.duration)} 游戏秒`],
                      ['双方剩余', `A ${s.a.total.alive}/1 · B ${s.b.total.alive}/1`],
                      ['累计后撤', `A ${sim.kiteSummary.a.retreated.toFixed(1)} 格 · B ${sim.kiteSummary.b.retreated.toFixed(1)} 格`],
                    ]
                  : [
                      [shareDurationLabel(s.status, 'sim2d'), `${formatGameSeconds(s.duration)} 游戏秒`],
                      ['剩余生命', shareRemaining],
                      ['双方数量', '1 / 1'],
                    ]
              }
              note={shareNote}
            />
            {Number.isFinite(s.computeMs) && (
              <p className="duel-compute-ms" data-t="duel-compute-ms">
                本机计算耗时（毫秒） <span className="num nw">{formatComputeMs(s.computeMs)}</span>；此项只用于诊断，不属于对局战报。
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const r = fallback!;
  const noUnit = aNoAttack ? A.u : B.u;
  const foeUnit = aNoAttack ? B.u : A.u;
  const fallbackAliveA = r.mode === 'contact' ? (r.aHp > 0 ? 1 : 0) : r.outcome === 'win' ? (r.winner === 'a' ? 1 : 0) : r.outcome === 'draw' ? 0 : 1;
  const fallbackAliveB = r.mode === 'contact' ? (r.bHp > 0 ? 1 : 0) : r.outcome === 'win' ? (r.winner === 'b' ? 1 : 0) : r.outcome === 'draw' ? 0 : 1;
  return (
    <div id="duel-res" className="posbox" ref={resultElRef}>
      <OneFallbackOutcomeHeader
        r={r}
        A={A}
        B={B}
        model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'}
        tone={summary.winner}
        headingRef={headingRef}
        onBackToConfig={onBackToConfig}
      />
      <DuelMechNotes a={A} b={B} />
      {(aNoAttack || bNoAttack) && (
        <aside className="pk-callout is-info ds-subcard" data-t="pk-no-attack" role="region" aria-label="无普通攻击说明">
          <p className="pk-callout-title ds-title-sm">
            <strong>
              {aNoAttack ? 'A' : 'B'} 方{noUnit.zh}没有普通攻击
            </strong>
          </p>
          <p className="pk-callout-body ds-text2-sm">
            {foeUnit.zh}不会受{noUnit.zh}的普通攻击伤害。更换为有普通攻击的常规单位可重新尝试 2D。{unitIsNonAttackingCaster(noUnit) ? '招降与治疗未计入。' : ''}
          </p>
        </aside>
      )}
      <DuelUnmodeledNotes
        usesContact={r.mode === 'contact'}
        entries={unmodeledEntries(A, B)}
        vgSides={vgSidesOf(A, B, vgSec[0], vgSec[1])}
        engineKind={outcome.engineKind}
        fallbackLimit={outcome.fallbackNotice?.limit}
        fallbackReason={outcome.fallbackNotice?.reason}
      />
      {outcome.fallbackNotice && (
        <BattleReplay
          fallback={outcome.fallbackNotice}
          envView={envView}
          onRetry={onRetrySim2d}
          onEditConfig={onBackToConfig}
          editLabel={aNoAttack || bNoAttack ? `更换 ${aNoAttack ? 'A' : 'B'} 方单位` : undefined}
        />
      )}
      <div className="duel-result-lower">
        <div className="duel-result-analysis">
          <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
            <h3>伤害原因</h3>
            <CounterSummary a={A.F} b={B.F} />
            <TradeRow A={A} B={B} na={1} nb={1} aAlive={fallbackAliveA} bAlive={fallbackAliveB} />
            <OneTimeline A={A} B={B} result={r} />
            <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote elevationActive={Boolean(envView?.highSide)} />
            <DamageBreakdown ctx={ctx} a={A} b={B} />
              <DuelAnalysisLinks />
          </section>
        </div>
        <div className="duel-result-context">
          <ShareImage
            title={`${A.u.zh} 对 ${B.u.zh}：${wn}`}
            mode={outcome.engineKind === 'analytic-fallback' ? 'analytic-fallback' : 'static-fallback'}
            stats={
              r.mode === 'static-fallback' && r.outcome === 'no-kill'
                ? [
                    ['模拟结果', wn],
                    ['双方数量', '1 / 1'],
                  ]
                : [
                    [
                      shareDurationLabel(
                        r.mode === 'contact' ? r.status : r.outcome,
                        outcome.engineKind === 'analytic-fallback' ? 'analytic-fallback' : 'static-fallback',
                      ),
                      `${formatGameSeconds(r.duration)} 游戏秒`,
                    ],
                    ['剩余生命', formatHp(r.remaining)],
                    ['双方数量', '1 / 1'],
                  ]
            }
            note={shareNote}
          />
        </div>
      </div>
    </div>
  );
}
