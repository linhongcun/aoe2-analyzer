/** 单兵种 1v1 结果区。 */
import { useMemo, type Ref, type RefObject } from 'react';
import { oneWay, unitIsNonAttackingCaster } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { SimContext } from '../../../domain/simulator';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { effectiveOneMaxHp } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { buildShareNote, shareDurationLabel, unmodeledEntries, vgSidesOf } from '../logic/duelResultHelpers';
import type { Resolved } from '../logic/duelSide';
import { summarizeOneVOne } from '../logic/duelSummary';
import { formatGameSeconds } from '../logic/duelTime';
import { computeSim2dEngagedSeconds, countSim2dOneHitDrops, sampleSim2dOneHitTimes, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { CounterSummary } from './CounterSummary';
import { DamageBreakdown } from './DamageBreakdown';
import { DuelAnalysisLinks } from './DuelAnalysisLinks';
import { OneFallbackOutcomeHeader } from './DuelFallbackOutcomeHeader';
import { DuelFinalLosses } from './DuelFinalLosses';
import { StaticOneWayTable } from './DuelOneWayTable';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';
import { DuelReplayMissing } from './DuelReplayMissing';
import { DuelComputeMsNote, DuelResultLower, useReplaySeek } from './DuelSharedParts';
import ShareImage from './DuelShareImage';
import { OneTimeline } from './DuelTimeline';
import { TradeRow } from './DuelTradeAndBudget';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { DuelMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice, KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';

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
  const { onSeekReady, seekTime } = useReplaySeek();

  const sim2dTimeline = useMemo(() => {
    if (!sim?.replay) return undefined;
    const { replay, summary: s } = sim;
    return {
      duration: s.duration,
      status: s.status,
      winner: s.winner,
      hitsA: sampleSim2dOneHitTimes(replay, 'a', 60),
      hitsB: sampleSim2dOneHitTimes(replay, 'b', 60),
      hitDropsA: countSim2dOneHitDrops(replay, 'a'),
      hitDropsB: countSim2dOneHitDrops(replay, 'b'),
      aDamagePerHit: ab.dmg,
      bDamagePerHit: ba.dmg,
      winnerHp: s.winner === 'a' ? s.a.total.hp : s.winner === 'b' ? s.b.total.hp : undefined,
      loserMaxHp: s.winner === 'a' ? s.b.total.maxHpTotal : s.winner === 'b' ? s.a.total.maxHpTotal : undefined,
    };
  }, [sim, ab.dmg, ba.dmg]);

  const vgSec = useMemo(() => {
    if (sim?.replay) return [computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const;
    if (fallback && fallback.mode === 'contact') return [fallback.contact.a[0]!.meleeUnitSeconds, fallback.contact.b[0]!.meleeUnitSeconds] as const;
    return [fallback?.duration ?? 0, fallback?.duration ?? 0] as const;
  }, [sim, fallback]);

  const aNoAttack = !ab.canAttack;
  const bNoAttack = !ba.canAttack;
  const summary = outcome.stickySummary ?? summarizeOneVOne(A, B, fallback!);
  if (!sim && ((fallback && 'outcome' in fallback && fallback.outcome === 'both-no-attack') || (aNoAttack && bNoAttack))) {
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

  const shareNote = buildShareNote(
    outcome.engineKind, outcome.isCustomSeed, outcome.seed, true, false, envView,
    outcome.fallbackNotice?.reason, undefined, sim ? sim.summary.stochasticRolls > 0 : undefined,
  );
  const s = sim?.summary;
  const r = fallback;
  const opening = sim?.opening;
  const hasOpening = Boolean(opening && opening.volleys > 0);
  const isDisengaged = Boolean(s && s.status === 'disengaged');
  const winnerTotals = s ? (s.winner === 'a' ? s.a.total : s.winner === 'b' ? s.b.total : null) : null;
  const winnerHp = winnerTotals?.hp ?? 0;
  const winnerDis = (winnerTotals?.dismountedAlive ?? 0) > 0;
  const winnerMaxHp = winnerTotals ? effectiveOneMaxHp(winnerTotals.aliveMaxHpTotal, winnerTotals.maxHpTotal, winnerTotals.dismountedAlive) : 0;
  const shareMode = s ? 'sim2d' : outcome.engineKind === 'analytic-fallback' ? 'analytic-fallback' : 'static-fallback';
  const shareStats: [string, string][] = s
    ? isDisengaged
      ? [
          [shareDurationLabel(s.status, 'sim2d'), `${formatGameSeconds(s.duration)} 游戏秒`],
          ['双方剩余', `A ${s.a.total.alive}/1 · B ${s.b.total.alive}/1`],
          ['累计后撤', `A ${sim!.kiteSummary.a.retreated.toFixed(1)} 格 · B ${sim!.kiteSummary.b.retreated.toFixed(1)} 格`],
        ]
      : [
          [shareDurationLabel(s.status, 'sim2d'), `${formatGameSeconds(s.duration)} 游戏秒`],
          [
            '剩余生命',
            s.status === 'timeout'
              ? `A ${formatHp(s.a.total.hp)}${s.a.total.dismountedAlive > 0 ? '（下马）' : ''} / B ${formatHp(s.b.total.hp)}${s.b.total.dismountedAlive > 0 ? '（下马）' : ''}`
              : winnerDis
                ? `${formatHp(winnerHp)} / ${formatHp(winnerMaxHp)}（下马）`
                : formatHp(winnerHp),
          ],
          ['双方数量', '1 / 1'],
        ]
    : r!.mode === 'static-fallback' && r!.outcome === 'no-kill'
      ? [
          ['模拟结果', summary.headline],
          ['双方数量', '1 / 1'],
        ]
      : [
          [shareDurationLabel(r!.mode === 'contact' ? r!.status : r!.outcome, shareMode), `${formatGameSeconds(r!.duration)} 游戏秒`],
          ['剩余生命', formatHp(r!.remaining)],
          ['双方数量', '1 / 1'],
        ];

  const aAlive = s ? s.a.total.alive : r!.mode === 'contact' ? (r!.aHp > 0 ? 1 : 0) : r!.outcome === 'win' ? (r!.winner === 'a' ? 1 : 0) : r!.outcome === 'draw' ? 0 : 1;
  const bAlive = s ? s.b.total.alive : r!.mode === 'contact' ? (r!.bHp > 0 ? 1 : 0) : r!.outcome === 'win' ? (r!.winner === 'b' ? 1 : 0) : r!.outcome === 'draw' ? 0 : 1;
  const noUnit = aNoAttack ? A.u : B.u;
  const foeUnit = aNoAttack ? B.u : A.u;

  return (
    <div id="duel-res" className="posbox" ref={resultElRef}>
      {s ? (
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
              {hasOpening && s.keyTimes.meleeContactAt !== null && (
                <span className="duel-duration-melee-mobile"> · <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span>近战接敌</span>
              )}
            </>
          }
          primaryMetric={
            s.status === 'win' && winnerTotals ? (
              <>
                <strong className="num nw">剩余生命 {formatHp(winnerHp)} / {formatHp(winnerMaxHp)}</strong>
                <small>
                  剩余约 <span className="num nw">{winnerMaxHp > 0 ? Math.round((winnerHp / winnerMaxHp) * 100) : 0}%</span>
                  {winnerDis && <> · <span className="duel-dismount-badge" data-t="duel-dismount-badge">下马形态存活</span></>}
                </small>
              </>
            ) : (
              <>
                <strong className="num nw">A 余 {s.a.total.alive} · B 余 {s.b.total.alive}</strong>
                <small>剩余生命 <span className="num nw">A {formatHp(s.a.total.hp)} · B {formatHp(s.b.total.hp)}</span></small>
              </>
            )
          }
          secondaryMetrics={
            <>
              {s.keyTimes.firstFireAt !== null && <span>首次开火 <span className="num nw">{formatGameSeconds(s.keyTimes.firstFireAt)} 秒</span></span>}
              {hasOpening && opening && <span data-t="duel-opening">{opening.side.toUpperCase()} 方先发 <span className="num nw">{opening.volleys} 轮</span></span>}
              {hasOpening && opening?.endReason === 'return-fire' && s.keyTimes.returnFireAt !== null && s.keyTimes.returnFireSide !== null && (
                <span className="duel-return-fire-pill" data-t="duel-return-fire">
                  {s.keyTimes.returnFireSide.toUpperCase()} 方于 <span className="num nw">{formatGameSeconds(s.keyTimes.returnFireAt)} 秒</span>远程还击
                </span>
              )}
              {s.keyTimes.meleeContactAt !== null && (
                <span className="duel-secondary-melee-desktop">近战接敌 <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span></span>
              )}
            </>
          }
        />
      ) : (
        <OneFallbackOutcomeHeader
          r={r!}
          A={A}
          B={B}
          model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'}
          tone={summary.winner}
          headingRef={headingRef}
          onBackToConfig={onBackToConfig}
        />
      )}
      <DuelMechNotes a={A} b={B} />
      {!s && (aNoAttack || bNoAttack) && (
        <aside className="pk-callout is-info ds-subcard" data-t="pk-no-attack" role="region" aria-label="无普通攻击说明">
          <p className="pk-callout-title ds-title-sm"><strong>{aNoAttack ? 'A' : 'B'} 方{noUnit.zh}没有普通攻击</strong></p>
          <p className="pk-callout-body ds-text2-sm">
            {foeUnit.zh}不会受{noUnit.zh}的普通攻击伤害。更换为有普通攻击的常规单位可重新尝试 2D。{unitIsNonAttackingCaster(noUnit) ? '招降与治疗未计入。' : ''}
          </p>
        </aside>
      )}
      {isDisengaged && s && (
        <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim!.kiteSummary.disengagedAt ?? s.duration} />
      )}
      <DuelUnmodeledNotes
        usesContact={s ? true : r!.mode === 'contact'}
        entries={unmodeledEntries(A, B)}
        vgSides={vgSidesOf(A, B, vgSec[0], vgSec[1])}
        engineKind={outcome.engineKind}
        activeSim2dMechs={sim?.activeSim2dMechs}
        specialTelemetry={s?.specialTelemetry}
        simSummary={s}
        fallbackLimit={outcome.fallbackNotice?.limit}
        fallbackReason={outcome.fallbackNotice?.reason}
      />
      {s && hasAnyKiteEnabled(sim!.kiteSummary) && (
        <section className="contact-summary kite-one-summary" data-t="duel-kite-summary" aria-label="拉扯与后撤摘要">
          <KiteSummaryCard kite={sim!.kiteSummary} status={s.status} headingLevel={3} />
          <p className="note"><KiteContactBoundary /></p>
        </section>
      )}
      {sim ? (
        sim.viewModel ? (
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
            onSeekReady={onSeekReady}
          />
        ) : (
          <DuelReplayMissing onRetry={onRetrySim2d} />
        )
      ) : (
        outcome.fallbackNotice && (
          <BattleReplay
            fallback={outcome.fallbackNotice}
            envView={envView}
            onRetry={onRetrySim2d}
            onEditConfig={onBackToConfig}
            editLabel={aNoAttack || bNoAttack ? `更换 ${aNoAttack ? 'A' : 'B'} 方单位` : undefined}
          />
        )
      )}
      <DuelResultLower
        analysis={
          <>
            <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
              <h3>伤害原因</h3>
              <CounterSummary a={A.F} b={B.F} />
              <TradeRow A={A} B={B} na={1} nb={1} aAlive={aAlive} bAlive={bAlive} />
              {s ? <OneTimeline A={A} B={B} sim2d={sim2dTimeline} onSeekTime={seekTime} /> : <OneTimeline A={A} B={B} result={r!} />}
              <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote elevationActive={Boolean(envView?.highSide)} />
              <DamageBreakdown ctx={ctx} a={A} b={B} />
              <DuelAnalysisLinks />
            </section>
            {s && <DuelFinalLosses summary={s} vm={sim!.viewModel} onSeekTime={seekTime} />}
          </>
        }
        context={
          <>
            {s && <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />}
            <ShareImage title={`${A.u.zh} 对 ${B.u.zh}：${summary.headline}`} mode={shareMode} stats={shareStats} note={shareNote} />
            <DuelComputeMsNote computeMs={s?.computeMs} />
          </>
        }
      />
    </div>
  );
}
