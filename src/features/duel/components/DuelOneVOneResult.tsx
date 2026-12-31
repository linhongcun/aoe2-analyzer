/** 单兵种 1v1 结果区。 */
import { useCallback, useEffect, useMemo, useState, type Ref, type RefObject } from 'react';
import type { KiteOptions } from '../../../domain/contactKite';
import { oneWay, unitIsNonAttackingCaster } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { SimContext } from '../../../domain/simulator';
import { useDuelZoomFocusCorrection } from '../hooks/useDuelZoomFocusCorrection';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { effectiveOneMaxHp } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import { duelOutcomeTitle, keyClashSideLabels, resolveOneVOneKeyClash } from '../logic/duelOutcomeCopy';
import { buildShareNote, shareDurationLabel, unmodeledEntries, vgSidesOf } from '../logic/duelResultHelpers';
import type { Resolved } from '../logic/duelSide';
import { summarizeOneVOne } from '../logic/duelSummary';
import { formatGameSeconds } from '../logic/duelTime';
import { computeSim2dEngagedSeconds, countSim2dOneHitDrops, sampleSim2dOneHitTimes, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { CounterSummary } from './CounterSummary';
import { DamageBreakdown } from './DamageBreakdown';
import { DuelAnalysisLinks } from './DuelAnalysisLinks';
import { DuelAuditHandoffGroup } from './DuelAuditHandoffGroup';
import { OneFallbackOutcomeHeader } from './DuelFallbackOutcomeHeader';
import { DuelFinalLosses } from './DuelFinalLosses';
import { computeDuelRiskAnchor, DuelMechanicsBox, jumpToDuelMechBox } from './DuelMechanicsBox';
import { StaticOneWayTable } from './DuelOneWayTable';
import { DuelOutcomeHeader, FinalMetric } from './DuelOutcomeHeader';
import { DuelReplaySlot, DuelResultLower, useReplaySeek } from './DuelSharedParts';
import ShareImage from './DuelShareImage';
import { OneTimeline } from './DuelTimeline';
import { TradeRow } from './DuelTradeAndBudget';
import { DuelMechNotes, hasDuelMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice, KiteSummaryCard } from './KiteSummaryCard';

const NARROW_KEY_CLASH_QUERY = '(max-width: 720px)';

export function OneVOne({
  ctx, A, B, outcome, envView, kite, showPendingOverlay, onRetrySeed, onResetSeed, onRetrySim2d, batch, resultElRef, headingRef, onBackToConfig, onSwitchToMix,
}: {
  ctx: SimContext; A: Resolved; B: Resolved; outcome: DuelResolvedOutcome; envView?: DuelBattleEnvView; kite?: KiteOptions; showPendingOverlay?: boolean;
  onRetrySeed?: () => void; onResetSeed?: () => void; onRetrySim2d?: () => void; batch?: UseSim2dBatchController;
  resultElRef?: Ref<HTMLDivElement>; headingRef?: RefObject<HTMLHeadingElement>; onBackToConfig?: () => void; onSwitchToMix?: () => void;
}) {
  const sim = outcome.sim2d;
  const fallback = outcome.oneFallback;
  const ab = useMemo(() => (fallback ? fallback.ab : oneWay(A.F, B.F)), [fallback, A.F, B.F]);
  const ba = useMemo(() => (fallback ? fallback.ba : oneWay(B.F, A.F)), [fallback, B.F, A.F]);
  const unitById = useMemo(() => ({ [A.u.id]: A.u, [B.u.id]: B.u }), [A.u, B.u]);
  const { onSeekReady, seekTime } = useReplaySeek();
  const [isNarrowKeyClash, setIsNarrowKeyClash] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_KEY_CLASH_QUERY).matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(NARROW_KEY_CLASH_QUERY);
    const sync = () => setIsNarrowKeyClash(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const keyClash = useMemo(
    () =>
      resolveOneVOneKeyClash({
        mode: '1',
        engineKind: outcome.engineKind,
        summary: sim?.summary,
        replay: sim?.replay,
        aRow: sim?.rowInputs?.a.length === 1 ? sim.rowInputs.a[0] : undefined,
        bRow: sim?.rowInputs?.b.length === 1 ? sim.rowInputs.b[0] : undefined,
        activeSim2dMechs: sim?.activeSim2dMechs,
        aName: A.u.zh,
        bName: B.u.zh,
      }),
    [outcome.engineKind, sim, A.u.zh, B.u.zh],
  );
  const [resultNode, setResultNode] = useState<HTMLDivElement | null>(null);
  const setResultRef = useCallback(
    (node: HTMLDivElement | null) => {
      setResultNode(node);
      if (typeof resultElRef === 'function') resultElRef(node);
    },
    [resultElRef],
  );
  useDuelZoomFocusCorrection(resultNode, outcome.configSig);

  const sim2dTimeline = useMemo(() => {
    if (!sim?.replay) return undefined;
    const { replay, summary: s } = sim;
    return {
      duration: s.duration, status: s.status, winner: s.winner,
      hitsA: sampleSim2dOneHitTimes(replay, 'a', 60), hitsB: sampleSim2dOneHitTimes(replay, 'b', 60),
      hitDropsA: countSim2dOneHitDrops(replay, 'a'), hitDropsB: countSim2dOneHitDrops(replay, 'b'),
      aDamagePerHit: ab.dmg, bDamagePerHit: ba.dmg,
      winnerHp: s.winner === 'a' ? s.a.total.hp : s.winner === 'b' ? s.b.total.hp : undefined,
      loserMaxHp: s.winner === 'a' ? s.b.total.maxHpTotal : s.winner === 'b' ? s.a.total.maxHpTotal : undefined,
    };
  }, [sim, ab.dmg, ba.dmg]);

  const vgSec = useMemo(() => {
    if (sim?.replay) return [computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const;
    if (fallback && fallback.mode === 'contact') return [fallback.contact.a[0]!.meleeUnitSeconds, fallback.contact.b[0]!.meleeUnitSeconds] as const;
    return [fallback?.duration ?? 0, fallback?.duration ?? 0] as const;
  }, [sim, fallback]);

  const aNoAttack = !ab.canAttack, bNoAttack = !ba.canAttack;
  const summary = outcome.stickySummary ?? summarizeOneVOne(A, B, fallback!);
  if (!sim && ((fallback && 'outcome' in fallback && fallback.outcome === 'both-no-attack') || (aNoAttack && bNoAttack))) {
    return (
      <div id="duel-res" className="posbox" data-t="duel-both-no-attack" ref={resultElRef}>
        <OneFallbackOutcomeHeader r={fallback!} A={A} B={B} model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'} tone={summary.winner} headingRef={headingRef} onBackToConfig={onBackToConfig} />
        <p className="duel-no-atk-body">双方无法通过普通攻击分出胜负。{unitIsNonAttackingCaster(A.u) || unitIsNonAttackingCaster(B.u) ? '招降与治疗未计入。' : ''}</p>
      </div>
    );
  }

  const shareNote = buildShareNote(outcome.engineKind, outcome.isCustomSeed, outcome.seed, true, false, envView, outcome.fallbackNotice?.reason, undefined, sim ? sim.summary.stochasticRolls > 0 : undefined);
  const s = sim?.summary, r = fallback, opening = sim?.opening;
  const hasOpening = Boolean(opening && opening.volleys > 0);
  const isDisengaged = Boolean(s && s.status === 'disengaged');
  const winnerTotals = s ? (s.winner === 'a' ? s.a.total : s.winner === 'b' ? s.b.total : null) : null;
  const winnerHp = winnerTotals?.hp ?? 0, winnerDis = (winnerTotals?.dismountedAlive ?? 0) > 0;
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
              : winnerDis ? `${formatHp(winnerHp)} / ${formatHp(winnerMaxHp)}（下马）` : formatHp(winnerHp),
          ],
          ['双方数量', '1 / 1'],
        ]
    : r!.mode === 'static-fallback' && r!.outcome === 'no-kill'
      ? [['模拟结果', summary.headline], ['双方数量', '1 / 1']]
      : [[shareDurationLabel(r!.mode === 'contact' ? r!.status : r!.outcome, shareMode), `${formatGameSeconds(r!.duration)} 游戏秒`], ['剩余生命', formatHp(r!.remaining)], ['双方数量', '1 / 1']];

  const aAlive = s ? s.a.total.alive : r!.mode === 'contact' ? (r!.aHp > 0 ? 1 : 0) : r!.outcome === 'win' ? (r!.winner === 'a' ? 1 : 0) : r!.outcome === 'draw' ? 0 : 1;
  const bAlive = s ? s.b.total.alive : r!.mode === 'contact' ? (r!.bHp > 0 ? 1 : 0) : r!.outcome === 'win' ? (r!.winner === 'b' ? 1 : 0) : r!.outcome === 'draw' ? 0 : 1;
  const noUnit = aNoAttack ? A.u : B.u, foeUnit = aNoAttack ? B.u : A.u;
  const hasOnlyMeleeSecondary = Boolean(s && s.keyTimes.meleeContactAt !== null && s.keyTimes.firstFireAt === null && !(hasOpening && opening));
  const keyClashNote = keyClash ? (() => {
    const { winnerLabel, loserLabel } = keyClashSideLabels(keyClash, isNarrowKeyClash);
    return (
      <p className="duel-key-clash" data-t="duel-key-clash">
        <span className="duel-key-clash-prefix">终局 · </span>
        <span>{winnerLabel}</span>
        <span className={`duel-key-clash-stat is-${keyClash.winner} num nw`}>第 {keyClash.winnerHits} 击</span>
        <span>取胜，{loserLabel}命中 </span>
        <span className={`duel-key-clash-stat is-${keyClash.loser} num nw`}>{keyClash.loserHits} 次</span>
        <span>。</span>
      </p>
    );
  })() : undefined;

  const entries1v1 = unmodeledEntries(A, B);
  const riskAnchorLabel = computeDuelRiskAnchor({ entries: entries1v1, engineKind: outcome.engineKind, activeSim2dMechs: sim?.activeSim2dMechs });
  const hasOneStaticNotes = hasDuelMechNotes(A, B);

  return (
    <div id="duel-res" className="posbox" ref={setResultRef}>
      {s ? (
        <DuelOutcomeHeader
          title={duelOutcomeTitle(s.status, s.winner, (s.winner === 'a' ? A : B).u.zh)} model="2D 逐单位仿真" tone={summary.winner} neutral={s.status !== 'win'}
          headingRef={headingRef} onBackToConfig={onBackToConfig} showSecondaryOnMobile={hasOpening}
          riskAnchorLabel={riskAnchorLabel} onJumpToMechBox={jumpToDuelMechBox}
          durationText={
            <>
              含接近 <span className="num nw">{formatGameSeconds(s.duration)} 游戏秒</span>
              {hasOpening && s.keyTimes.meleeContactAt !== null && <span className="duel-duration-melee-mobile"> · <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span>近战接敌</span>}
            </>
          }
          inlineDurationExtra={
            keyClashNote && hasOnlyMeleeSecondary && s.keyTimes.meleeContactAt !== null ? (
              <span className="duel-duration-melee-desktop">近战接敌 <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span></span>
            ) : undefined
          }
          primaryMetric={
            s.status === 'win' && winnerTotals ? (
              <FinalMetric kind="one" {...winnerTotals} />
            ) : (
              <>
                <strong className="num nw">A 余 {s.a.total.alive} · B 余 {s.b.total.alive}</strong>
                <small>剩余生命 <span className="num nw">A {formatHp(s.a.total.hp)} · B {formatHp(s.b.total.hp)}</span></small>
              </>
            )
          }
          keyClashNote={keyClashNote}
          secondaryMetrics={
            keyClashNote && hasOnlyMeleeSecondary ? undefined : (
              <>
                {s.keyTimes.firstFireAt !== null && <span>首次开火 <span className="num nw">{formatGameSeconds(s.keyTimes.firstFireAt)} 秒</span></span>}
                {hasOpening && opening && <span data-t="duel-opening">{opening.side.toUpperCase()} 方先发 <span className="num nw">{opening.volleys} 轮</span></span>}
                {hasOpening && opening?.endReason === 'return-fire' && s.keyTimes.returnFireAt !== null && s.keyTimes.returnFireSide !== null && (
                  <span className="duel-return-fire-pill" data-t="duel-return-fire">{s.keyTimes.returnFireSide.toUpperCase()} 方于 <span className="num nw">{formatGameSeconds(s.keyTimes.returnFireAt)} 秒</span>远程还击</span>
                )}
                {s.keyTimes.meleeContactAt !== null && <span className="duel-secondary-melee-desktop">近战接敌 <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)} 秒</span></span>}
              </>
            )
          }
        />
      ) : (
        <OneFallbackOutcomeHeader r={r!} A={A} B={B} model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'} tone={summary.winner} headingRef={headingRef} onBackToConfig={onBackToConfig} riskAnchorLabel={riskAnchorLabel} onJumpToMechBox={jumpToDuelMechBox} />
      )}
      <DuelReplaySlot
        outcome={outcome} unitById={unitById} envView={envView} showPendingOverlay={showPendingOverlay}
        onRetrySeed={onRetrySeed} onResetSeed={onResetSeed} onRetrySim2d={onRetrySim2d} batch={batch}
        onSeekReady={onSeekReady} onEditConfig={onBackToConfig} editLabel={aNoAttack || bNoAttack ? `更换 ${aNoAttack ? 'A' : 'B'} 方单位` : undefined}
      />
      {!s && (aNoAttack || bNoAttack) && (
        <aside className="pk-callout is-info ds-subcard" data-t="pk-no-attack" role="region" aria-label="无普通攻击说明">
          <p className="pk-callout-title ds-title-sm"><strong>{aNoAttack ? 'A' : 'B'} 方{noUnit.zh}没有普通攻击</strong></p>
          <p className="pk-callout-body ds-text2-sm">{foeUnit.zh}不会受{noUnit.zh}的普通攻击伤害。更换为有普通攻击的常规单位可重新尝试 2D。{unitIsNonAttackingCaster(noUnit) ? '招降与治疗未计入。' : ''}</p>
        </aside>
      )}
      {isDisengaged && s && <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim!.kiteSummary.disengagedAt ?? s.duration} />}
      {s && hasAnyKiteEnabled(sim!.kiteSummary) && (
        <section className="contact-summary kite-one-summary" data-t="duel-kite-summary" aria-label="拉扯与后撤摘要">
          <KiteSummaryCard kite={sim!.kiteSummary} status={s.status} headingLevel={3} />
        </section>
      )}
      <DuelResultLower
        analysis={
          <>
            <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
              <h3>伤害原因</h3>
              <CounterSummary a={A.F} b={B.F} />
              <TradeRow A={A} B={B} na={1} nb={1} aAlive={aAlive} bAlive={bAlive} />
              {s ? <OneTimeline key={outcome.configSig} A={A} B={B} sim2d={sim2dTimeline} onSeekTime={seekTime} /> : <OneTimeline A={A} B={B} result={r!} />}
              <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote elevationActive={Boolean(envView?.highSide)} />
              <DamageBreakdown ctx={ctx} a={A} b={B} />
              <DuelAnalysisLinks />
            </section>
            {s && <DuelFinalLosses summary={s} vm={sim!.viewModel} onSeekTime={seekTime} />}
          </>
        }
        between={
          <DuelMechanicsBox
            usesContact={s ? true : r!.mode === 'contact'}
            entries={entries1v1}
            vgSides={vgSidesOf(A, B, vgSec[0], vgSec[1])}
            engineKind={outcome.engineKind}
            activeSim2dMechs={sim?.activeSim2dMechs}
            specialTelemetry={s?.specialTelemetry}
            simSummary={s}
            fallbackLimit={outcome.fallbackNotice?.limit}
            fallbackReason={outcome.fallbackNotice?.reason}
            fallbackNotice={outcome.fallbackNotice}
            hasStaticNotes={hasOneStaticNotes}
            staticNotes={<DuelMechNotes a={A} b={B} />}
            onSwitchToMix={onSwitchToMix}
          />
        }
        context={
          <>
            {s && <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />}
            <DuelAuditHandoffGroup
              ctx={ctx}
              configSig={outcome.configSig}
              aOptions={[{ key: 'a-0', label: A.u.zh, side: { uid: A.u.id, civ: A.civ, age: A.age, techIds: [...A.sel], relics: A.relics } }]}
              bOptions={[{ key: 'b-0', label: B.u.zh, side: { uid: B.u.id, civ: B.civ, age: B.age, techIds: [...B.sel], relics: B.relics } }]}
              env={{
                mode: '1',
                elevation: envView?.elevation ?? 'flat',
                effectiveTerrain: envView?.effectiveTerrain ?? 'open',
                effectiveStaggered: envView?.effectiveStaggered ?? 'none',
                kiteA: Boolean(kite?.a),
                kiteB: Boolean(kite?.b),
              }}
            />
            <ShareImage title={`${A.u.zh} 对 ${B.u.zh}：${summary.headline}`} mode={shareMode} stats={shareStats} note={shareNote} />
          </>
        }
      />
    </div>
  );
}
