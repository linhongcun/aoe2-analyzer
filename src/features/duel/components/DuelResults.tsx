/**
 * issue 2016：单兵 1v1 与群战结果区（四处同源、2D 回放上提、O(1) oneWay 静态伤害表 P2-2、13 字段拉扯卡 P1-3、四态分享图底注）。
 */
import { useMemo, type Ref, type RefObject } from 'react';
import {
  fighterUsesAssumeHit,
  oneWay,
  unitIsNonAttackingCaster,
} from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { Icon } from '../../../shared/ui/Icon';
import ShareImage from '../../../shared/ui/ShareImage';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import {
  effectiveOneMaxHp,
  formatMountedShort,
  formatShareGroupAlive,
  mountedAliveOf,
} from '../logic/dismountFormat';
import { buildDuelEnvShareNote, type DuelBattleEnvView } from '../logic/duelEnvView';
import { hasAnyKiteEnabled, standingOpeningDelta } from '../logic/duelKiteView';
import { r1, selectedTechsOf, type Resolved } from '../logic/duelSide';
import { summarizeGroup, summarizeOneVOne } from '../logic/duelSummary';
import { buildSingleFriendlyFireResultView, singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import {
  buildSim2dGroupTimelineMounted,
  computeSim2dEngagedSeconds,
  sampleSim2dOneHitTimes,
  type DuelEngineKind,
  type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { GroupContact, Sim2dGroupSummary } from './ContactSummary';
import { CounterSummary } from './CounterSummary';
import { StaticOneWayTable } from './DuelOneWayTable';
import { GroupTimeline, OneTimeline } from './DuelTimeline';
import { BudgetSummary, TradeRow } from './DuelTradeAndBudget';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { FriendlyFireResultBox } from './FriendlyFireResultBox';
import { DuelMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice, KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';
import '../duel-dismount.css';

const ENGINE_PILL_LABEL: Record<DuelEngineKind, string> = {
  sim2d: '2D 逐单位仿真',
  'analytic-fallback': '快速解析引擎',
  'static-fallback': '静态对照回落',
};

function EnginePill({ kind }: { kind: DuelEngineKind }) {
  return (
    <span className={`duel-engine-pill ${kind === 'sim2d' ? 'is-sim2d' : 'is-fallback'}`} data-t="duel-engine-pill">
      {ENGINE_PILL_LABEL[kind]}
    </span>
  );
}

export const buildShareNote = buildDuelEnvShareNote;

const unmodeledEntries = (A: Resolved, B: Resolved, na = 1, nb = 1) => [
  { side: 'a' as const, badge: 'A', unit: A.u, civ: A.civ, age: A.age, selectedTechs: selectedTechsOf(A), assumeHit: fighterUsesAssumeHit(A.F), rowIndex: 0, count: na },
  { side: 'b' as const, badge: 'B', unit: B.u, civ: B.civ, age: B.age, selectedTechs: selectedTechsOf(B), assumeHit: fighterUsesAssumeHit(B.F), rowIndex: 0, count: nb },
];

const vgSidesOf = (A: Resolved, B: Resolved, secA: number, secB: number) => [
  { rowKey: 'a', k: 'a' as const, unitId: A.u.id, civ: A.civ, age: A.age, rof: A.S.rof, seconds: secA },
  { rowKey: 'b', k: 'b' as const, unitId: B.u.id, civ: B.civ, age: B.age, rof: B.S.rof, seconds: secB },
];

export function OneVOne({
  A, B, outcome, envView, showPendingOverlay, onRetrySeed, onResetSeed, onRetrySim2d, batch, resultElRef, headingRef,
}: {
  A: Resolved; B: Resolved; outcome: DuelResolvedOutcome; envView?: DuelBattleEnvView;
  showPendingOverlay?: boolean; onRetrySeed?: () => void; onResetSeed?: () => void; onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController; resultElRef?: Ref<HTMLDivElement>; headingRef?: RefObject<HTMLHeadingElement>;
}) {
  const sim = outcome.sim2d;
  const fallback = outcome.oneFallback;
  const ab = useMemo(() => (fallback ? fallback.ab : oneWay(A.F, B.F)), [fallback, A.F, B.F]);
  const ba = useMemo(() => (fallback ? fallback.ba : oneWay(B.F, A.F)), [fallback, B.F, A.F]);
  const unitById = useMemo(() => ({ [A.u.id]: A.u, [B.u.id]: B.u }), [A.u, B.u]);

  const sim2dTimeline = useMemo(() => {
    if (!sim) return undefined;
    return {
      duration: sim.summary.duration,
      status: sim.summary.status,
      winner: sim.summary.winner,
      hitsA: sampleSim2dOneHitTimes(sim.replay, 'a', 60),
      hitsB: sampleSim2dOneHitTimes(sim.replay, 'b', 60),
    };
  }, [sim]);

  const vgSec = useMemo(() => {
    if (sim) return [computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const;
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
        <h2 className="duel-win w-draw" ref={headingRef} tabIndex={-1}>
          <Icon name={summary.icon} /> {summary.headline}{' '}
          <EnginePill kind={outcome.engineKind} />
        </h2>
        <p className="duel-no-atk-body">双方无法通过普通攻击分出胜负。{hasCaster ? '招降与治疗未计入。' : ''}</p>
      </div>
    );
  }

  const summary = outcome.stickySummary ?? summarizeOneVOne(A, B, fallback!);
  const wn = summary.headline;
  const shareNote = buildShareNote(outcome.engineKind, outcome.isCustomSeed, outcome.seed, true, false, envView, outcome.fallbackNotice?.reason);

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
        <h2 className={'duel-win w-' + summary.winner} ref={headingRef} tabIndex={-1}>
          <Icon name={summary.icon} /> {wn}{' '}
          <EnginePill kind="sim2d" />
          {s.status === 'win' && (s.winner === 'a' || s.winner === 'b') ? (
            <small className="note">
              {' '}· {hasOpening ? '含接近与先手用时' : '含接近用时'} <span className="num nw">{r1(s.duration)} 秒</span>
              {winnerDis && (
                <>
                  {' '}· <span className="duel-dismount-badge" data-t="duel-dismount-badge">下马形态存活</span>
                </>
              )}
              {' '}· 剩余生命{' '}
              <span className="num nw">{formatHp(winnerHp)} / {formatHp(winnerMaxHp)}</span>
              {hasOpening && opening && (
                <>
                  （{opening.side === s.winner ? '先手齐射' : '先手受击'} <span className="num nw">{opening.volleys} 轮</span>
                  {s.keyTimes.meleeContactAt !== null && <>，<span className="num nw">{r1(s.keyTimes.meleeContactAt)} 秒</span>近战接敌</>}）
                </>
              )}
            </small>
          ) : isDisengaged ? (
            <small className="note">
              {' '}· 用时 <span className="num nw">{r1(s.duration)} 秒</span> · A 剩余 <span className="num nw">{s.a.total.alive} / 1</span>
              {s.a.total.dismountedAlive > 0 && '（下马）'} · B 剩余 <span className="num nw">{s.b.total.alive} / 1</span>
              {s.b.total.dismountedAlive > 0 && '（下马）'}
            </small>
          ) : s.status === 'timeout' ? (
            <small className="note">
              {' '}· 用时 <span className="num nw">{r1(s.duration)} 秒</span> · 剩余生命{' '}
              <span className="num nw">A {formatHp(s.a.total.hp)}{s.a.total.dismountedAlive > 0 ? '（下马）' : ''}</span> /{' '}
              <span className="num nw">B {formatHp(s.b.total.hp)}{s.b.total.dismountedAlive > 0 ? '（下马）' : ''}</span>
            </small>
          ) : (
            <small className="note"> · 用时 <span className="num nw">{r1(s.duration)} 秒</span></small>
          )}
        </h2>
        <DuelMechNotes a={A} b={B} />
        {isDisengaged && <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim.kiteSummary.disengagedAt ?? s.duration} />}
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
            <p className="note"><KiteContactBoundary /></p>
          </section>
        )}
        <BattleEnvResultBanner envView={envView} />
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
        />
        <ShareImage
          title={`${A.u.zh} 对 ${B.u.zh}：${wn}`}
          stats={
            isDisengaged
              ? [['模拟用时', `${r1(s.duration)} 秒`], ['双方剩余', `A ${s.a.total.alive}/1 · B ${s.b.total.alive}/1`], ['累计后撤', `A ${sim.kiteSummary.a.retreated.toFixed(1)} 格 · B ${sim.kiteSummary.b.retreated.toFixed(1)} 格`]]
              : [['模拟用时', `${r1(s.duration)} 秒`], ['剩余生命', shareRemaining], ['双方数量', '1 / 1']]
          }
          note={shareNote}
        />
        <CounterSummary a={A.F} b={B.F} />
        <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote elevationActive={Boolean(envView?.highSide)} />
        <OneTimeline A={A} B={B} sim2d={sim2dTimeline} />
      </div>
    );
  }

  const r = fallback!;
  const noUnit = aNoAttack ? A.u : B.u;
  const foeUnit = aNoAttack ? B.u : A.u;
  return (
    <div id="duel-res" className="posbox" ref={resultElRef}>
      <h2 className={'duel-win w-' + summary.winner} ref={headingRef} tabIndex={-1}>
        <Icon name={summary.icon} /> {wn}{' '}
        <EnginePill kind={outcome.engineKind} />
        {r.mode === 'static-fallback' && r.outcome === 'win' && r.winner !== 'draw' && (
          <small className="note">
            {' '}· 用时 <span className="num nw">{r1(r.duration)}s</span> · 剩余生命 <span className="num nw">{formatHp(r.remaining)} / {formatHp((r.winner === 'a' ? A : B).F.hp)}</span>
          </small>
        )}
      </h2>
      <DuelMechNotes a={A} b={B} />
      {(aNoAttack || bNoAttack) && (
        <aside className="pk-callout is-info ds-subcard" data-t="pk-no-attack" role="region" aria-label="无普通攻击说明">
          <p className="pk-callout-title ds-title-sm"><strong>{aNoAttack ? 'A' : 'B'} 方{noUnit.zh}没有普通攻击</strong></p>
          <p className="pk-callout-body ds-text2-sm">{foeUnit.zh}不会受{noUnit.zh}的普通攻击伤害。{unitIsNonAttackingCaster(noUnit) ? '招降与治疗未计入。' : ''}</p>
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
      {outcome.fallbackNotice && <BattleReplay fallback={outcome.fallbackNotice} envView={envView} onRetry={onRetrySim2d} />}
      <ShareImage
        title={`${A.u.zh} 对 ${B.u.zh}：${wn}`}
        stats={
          r.mode === 'static-fallback' && r.outcome === 'no-kill'
            ? [['模拟结果', wn], ['双方数量', '1 / 1']]
            : [['模拟用时', `${r1(r.duration)} 秒`], ['剩余生命', formatHp(r.remaining)], ['双方数量', '1 / 1']]
        }
        note={shareNote}
      />
      <CounterSummary a={A.F} b={B.F} />
      <StaticOneWayTable A={A} B={B} ab={ab} ba={ba} showNote={false} />
      <OneTimeline A={A} B={B} result={r} />
    </div>
  );
}

export function Group({
  A, B, na, nb, bud, budgetMode = 'r', outcome, envView, friendlyFireOnAllies = true, onRestoreFriendlyFire,
  showPendingOverlay, onRetrySeed, onResetSeed, onRetrySim2d, batch, resultElRef, headingRef,
}: {
  A: Resolved; B: Resolved; na: number; nb: number; bud: number; budgetMode?: 'r' | 'w'; outcome: DuelResolvedOutcome; envView?: DuelBattleEnvView;
  friendlyFireOnAllies?: boolean; onRestoreFriendlyFire?: () => void; showPendingOverlay?: boolean;
  onRetrySeed?: () => void; onResetSeed?: () => void; onRetrySim2d?: () => void; batch?: UseSim2dBatchController;
  resultElRef?: Ref<HTMLDivElement>; headingRef?: RefObject<HTMLHeadingElement>;
}) {
  const sim = outcome.sim2d;
  const g = outcome.groupFallback;
  const unitById = useMemo(() => ({ [A.u.id]: A.u, [B.u.id]: B.u }), [A.u, B.u]);

  const sim2dTimeline = useMemo(
    () => (sim ? { duration: sim.summary.duration, series: buildSim2dGroupTimelineMounted(sim.replay) } : undefined),
    [sim],
  );
  const simVgSec = useMemo(
    () => (sim ? ([computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const) : null),
    [sim],
  );
  const standingDeltaVolleys = useMemo(
    () => (!sim && g && g.status !== 'error' ? standingOpeningDelta([{ uid: A.u.id, count: na, fighter: A.F }], [{ uid: B.u.id, count: nb, fighter: B.F }], g.contact) : 0),
    [sim, g, A, B, na, nb],
  );

  if (!sim && (!g || g.status === 'error')) {
    return (
      <div id="duel-res" className="posbox" role="alert" ref={resultElRef}>
        <h2 ref={headingRef} tabIndex={-1}>群战结果未生成</h2>
        <p>{g && g.status === 'error' ? g.reason : '运算异常，未生成有效结果。'}</p>
      </div>
    );
  }

  const summary = outcome.stickySummary ?? summarizeGroup(A, B, g!, { na, nb })!;
  const wn = summary.headline;
  const hasModeledSplash = singleDuelHasModeledSplash(A, B);
  const shareNote = buildShareNote(outcome.engineKind, outcome.isCustomSeed, outcome.seed, friendlyFireOnAllies, hasModeledSplash, envView, outcome.fallbackNotice?.reason);

  if (sim) {
    const s = sim.summary;
    const isDisengaged = s.status === 'disengaged';
    const winnerTotals = s.winner === 'b' ? s.b.total : s.a.total;
    const hasAnyDis = s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0;
    return (
      <div id="duel-res" className="posbox" ref={resultElRef}>
        <h2 className={'duel-win w-' + summary.winner} ref={headingRef} tabIndex={-1}>
          <Icon name={summary.icon} /> {wn}{' '}
          <EnginePill kind="sim2d" />
          <small className="note">
            {' '}· 用时 <span className="num nw">{r1(s.duration)} 秒</span>
            {s.status === 'win' && (
              <>
                {' '}· 剩余 <span className="num nw">{winnerTotals.alive} 个单位</span>
                {winnerTotals.dismountedAlive > 0 && (
                  <>
                    （<span className="num nw">{mountedAliveOf(winnerTotals.alive, winnerTotals.dismountedAlive)} 骑乘</span> +{' '}
                    <span className="num nw">{winnerTotals.dismountedAlive} 下马</span>）
                  </>
                )}
                、总生命 <span className="num nw">{formatHp(winnerTotals.hp)}</span>
              </>
            )}
            {isDisengaged && (
              <>
                {' '}· A 剩余 <span className="num nw">{s.a.total.alive} / {na}</span>
                {s.a.total.dismountedAlive > 0 && <>（<span className="num nw">{formatMountedShort(s.a.total.alive, s.a.total.dismountedAlive)}</span>）</>}
                {' '}· B 剩余 <span className="num nw">{s.b.total.alive} / {nb}</span>
                {s.b.total.dismountedAlive > 0 && <>（<span className="num nw">{formatMountedShort(s.b.total.alive, s.b.total.dismountedAlive)}</span>）</>}
              </>
            )}
          </small>
        </h2>
        <DuelMechNotes a={A} b={B} group na={na} nb={nb} engineKind="sim2d" friendlyFireOnAllies={friendlyFireOnAllies} />
        {isDisengaged && <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim.kiteSummary.disengagedAt ?? s.duration} />}
        <DuelUnmodeledNotes
          group
          entries={unmodeledEntries(A, B, na, nb)}
          vgSides={vgSidesOf(A, B, simVgSec![0], simVgSec![1])}
          engineKind="sim2d"
          activeSim2dMechs={sim.activeSim2dMechs}
          specialTelemetry={s.specialTelemetry}
          simSummary={s}
        />
        <FriendlyFireResultBox engineKind="sim2d" friendlyFireOnAllies={friendlyFireOnAllies} hasModeledSplash={hasModeledSplash} result={buildSingleFriendlyFireResultView(s, A, B)} onRestore={onRestoreFriendlyFire} />
        <BattleEnvResultBanner envView={envView} />
        <BattleReplay
          vm={sim.viewModel}
          activeSig={outcome.configSig}
          unitById={unitById}
          seed={outcome.seed}
          isCustomSeed={outcome.isCustomSeed}
          friendlyFireOnAllies={friendlyFireOnAllies}
          hasModeledSplash={hasModeledSplash}
          budgetMode={budgetMode}
          showPendingOverlay={showPendingOverlay}
          onRetrySeed={onRetrySeed}
          onResetSeed={onResetSeed}
          batch={batch}
        />
        <Sim2dGroupSummary
          summary={s}
          kiteSummary={sim.kiteSummary}
          opening={sim.opening}
          friendlyFireOnAllies={friendlyFireOnAllies}
          hasModeledSplash={hasModeledSplash}
          envView={envView}
          a={{ fighter: A.F, count: na, trample: A.trample, rangedSplash: A.rangedSplash, passThrough: A.passThrough }}
          b={{ fighter: B.F, count: nb, trample: B.trample, rangedSplash: B.rangedSplash, passThrough: B.passThrough }}
        />
        <ShareImage
          title={`${na} ${A.u.zh} 对 ${nb} ${B.u.zh}：${wn}`}
          stats={[
            ['模拟用时', `${r1(s.duration)} 秒`],
            ['A 存活', formatShareGroupAlive(s.a.total.alive, s.a.total.dismountedAlive)],
            ['B 存活', formatShareGroupAlive(s.b.total.alive, s.b.total.dismountedAlive)],
          ]}
          note={shareNote}
        />
        <BudgetSummary A={A} B={B} na={na} nb={nb} bud={bud} budgetMode={budgetMode} />
        <CounterSummary a={A.F} b={B.F} />
        <table className={`stat duel-tab${hasAnyDis ? ' duel-tab-dismount' : ''}`}>
          <tbody>
            <tr>
              <td>数量</td>
              <td className="duel-tab-val">
                <span className="num nw">A {na}，剩 {s.a.total.alive}</span>
                {s.a.total.dismountedAlive > 0 && (
                  <>
                    {' '}
                    <span className="duel-tab-sub is-good num nw">（{formatMountedShort(s.a.total.alive, s.a.total.dismountedAlive)}）</span>
                  </>
                )}
              </td>
              <td className="duel-tab-val">
                <span className="num nw">B {nb}，剩 {s.b.total.alive}</span>
                {s.b.total.dismountedAlive > 0 && (
                  <>
                    {' '}
                    <span className="duel-tab-sub is-good num nw">（{formatMountedShort(s.b.total.alive, s.b.total.dismountedAlive)}）</span>
                  </>
                )}
              </td>
            </tr>
          </tbody>
        </table>
        <TradeRow A={A} B={B} na={na} nb={nb} aAlive={s.a.total.alive} bAlive={s.b.total.alive} budgetMode={budgetMode} dismount={{ a: s.a.total, b: s.b.total }} />
        <GroupTimeline sim2d={sim2dTimeline} na={na} nb={nb} />
      </div>
    );
  }

  const fbGroup = g!;
  if (fbGroup.status === 'error') return null;
  const isDisengaged = fbGroup.status === 'disengaged';
  return (
    <div id="duel-res" className="posbox" ref={resultElRef}>
      <h2 className={'duel-win w-' + summary.winner} ref={headingRef} tabIndex={-1}>
        <Icon name={summary.icon} /> {wn}{' '}
        <EnginePill kind={outcome.engineKind} />
        <small className="note">
          {' '}· 用时 <span className="num nw">{r1(fbGroup.duration)} 秒</span>
          {fbGroup.status === 'win' && <> · 剩余 <span className="num nw">{fbGroup.winner === 'b' ? fbGroup.bAlive : fbGroup.aAlive} 个单位</span>、总生命 <span className="num nw">{formatHp(fbGroup.hpLeft)}</span></>}
          {isDisengaged && <> · A 剩余 <span className="num nw">{fbGroup.aAlive} / {na}</span> · B 剩余 <span className="num nw">{fbGroup.bAlive} / {nb}</span></>}
        </small>
      </h2>
      <DuelMechNotes a={A} b={B} group na={na} nb={nb} engineKind={outcome.engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />
      {isDisengaged && fbGroup.contact.kite && <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={fbGroup.contact.kite.disengagedAt ?? fbGroup.duration} />}
      <DuelUnmodeledNotes
        group
        entries={unmodeledEntries(A, B, na, nb)}
        vgSides={vgSidesOf(A, B, fbGroup.contact.a[0]!.meleeUnitSeconds, fbGroup.contact.b[0]!.meleeUnitSeconds)}
        engineKind={outcome.engineKind}
        fallbackLimit={outcome.fallbackNotice?.limit}
        fallbackReason={outcome.fallbackNotice?.reason}
      />
      {outcome.fallbackNotice && <BattleReplay fallback={outcome.fallbackNotice} envView={envView} onRetry={onRetrySim2d} />}
      <GroupContact
        value={fbGroup.contact}
        status={fbGroup.status}
        a={{ fighter: A.F, count: na, trample: A.trample, rangedSplash: A.rangedSplash, passThrough: A.passThrough, ...fbGroup.contact.a[0]! }}
        b={{ fighter: B.F, count: nb, trample: B.trample, rangedSplash: B.rangedSplash, passThrough: B.passThrough, ...fbGroup.contact.b[0]! }}
        standingDeltaVolleys={standingDeltaVolleys}
      />
      <ShareImage title={`${na} ${A.u.zh} 对 ${nb} ${B.u.zh}：${wn}`} stats={[['模拟用时', `${r1(fbGroup.duration)} 秒`], ['A 存活', fbGroup.aAlive], ['B 存活', fbGroup.bAlive]]} note={shareNote} />
      <BudgetSummary A={A} B={B} na={na} nb={nb} bud={bud} budgetMode={budgetMode} />
      <CounterSummary a={A.F} b={B.F} />
      <table className="stat duel-tab">
        <tbody><tr><td>数量</td><td className="num nw">A {na}，剩 {fbGroup.aAlive}</td><td className="num nw">B {nb}，剩 {fbGroup.bAlive}</td></tr></tbody>
      </table>
      <TradeRow A={A} B={B} na={na} nb={nb} aAlive={fbGroup.aAlive} bAlive={fbGroup.bAlive} budgetMode={budgetMode} />
      <GroupTimeline result={fbGroup} na={na} nb={nb} />
    </div>
  );
}
