/**
 * issue 2016：单兵 1v1 与群战结果区（四处同源、2D 回放上提、O(1) oneWay 静态伤害表 P2-2、13 字段拉扯卡 P1-3、四态分享图底注）。
 */
import { useCallback, useMemo, useRef, type Ref, type RefObject } from 'react';
import type { DuelCapPatch } from '../../../domain/duelCapCompare';
import { formatHp } from '../../../domain/hpFormat';
import ShareImage from './DuelShareImage';
import type { SimContext } from '../../../domain/simulator';
import type { Mode } from '../../../domain/duelState';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatMountedShort, formatShareGroupAlive, mountedAliveOf } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { standingOpeningDelta } from '../logic/duelKiteView';
import type { Resolved } from '../logic/duelSide';
import { summarizeGroup } from '../logic/duelSummary';
import { buildSingleFriendlyFireResultView, singleDuelHasModeledSplash } from '../logic/friendlyFireView';
import { buildSim2dGroupTimelineMounted, computeSim2dEngagedSeconds, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { formatComputeMs, formatGameSeconds } from '../logic/duelTime';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { GroupContact, Sim2dGroupSummary } from './ContactSummary';
import { CounterSummary } from './CounterSummary';
import { DamageBreakdown } from './DamageBreakdown';
import { GroupTimeline } from './DuelTimeline';
import { BudgetSummary, TradeRow } from './DuelTradeAndBudget';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { FriendlyFireResultBox } from './FriendlyFireResultBox';
import { GroupFallbackOutcomeHeader } from './DuelFallbackOutcomeHeader';
import { DuelAnalysisLinks } from './DuelAnalysisLinks';
import { DuelFinalLosses } from './DuelFinalLosses';
import { DuelMechNotes } from './IgnoreArmorNotes';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';
import { DuelReplayMissing } from './DuelReplayMissing';
import { DisengagedNotice } from './KiteSummaryCard';
import '../duel-dismount.css';

import { buildShareNote, shareDurationLabel, unmodeledEntries, vgSidesOf } from '../logic/duelResultHelpers';
export { OneVOne } from './DuelOneVOneResult';
export { buildShareNote } from '../logic/duelResultHelpers';

export function Group({
  ctx,
  A,
  B,
  na,
  nb,
  mode,
  bud,
  budgetMode = 'r',
  vils = 0,
  mins = 0,
  outcome,
  envView,
  friendlyFireOnAllies = true,
  onRestoreFriendlyFire,
  showPendingOverlay,
  onRetrySeed,
  onResetSeed,
  onRetrySim2d,
  batch,
  resultElRef,
  headingRef,
  onBackToConfig,
  onApplyCapPatch,
}: {
  ctx: SimContext;
  A: Resolved;
  B: Resolved;
  na: number;
  nb: number;
  mode: Mode;
  bud: number;
  budgetMode?: 'r' | 'w' | 't';
  vils?: number;
  mins?: number;
  outcome: DuelResolvedOutcome;
  envView?: DuelBattleEnvView;
  friendlyFireOnAllies?: boolean;
  onRestoreFriendlyFire?: () => void;
  showPendingOverlay?: boolean;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController;
  resultElRef?: Ref<HTMLDivElement>;
  headingRef?: RefObject<HTMLHeadingElement>;
  onBackToConfig?: () => void;
  onApplyCapPatch?: (patch: DuelCapPatch) => void;
}) {
  const sim = outcome.sim2d;
  const g = outcome.groupFallback;
  const unitById = useMemo(() => ({ [A.u.id]: A.u, [B.u.id]: B.u }), [A.u, B.u]);
  const replaySeekRef = useRef<((t: number) => void) | undefined>(undefined);
  const handleReplaySeekReady = useCallback((seek: ((t: number) => void) | undefined) => {
    replaySeekRef.current = seek;
  }, []);
  const seekReplayTime = useCallback((t: number) => replaySeekRef.current?.(t), []);

  const sim2dTimeline = useMemo(
    () => (sim?.replay ? { duration: sim.summary.duration, series: buildSim2dGroupTimelineMounted(sim.replay) } : undefined),
    [sim],
  );
  const simVgSec = useMemo(
    () => (sim?.replay ? ([computeSim2dEngagedSeconds(sim.replay, 'a', 0), computeSim2dEngagedSeconds(sim.replay, 'b', 0)] as const) : null),
    [sim],
  );
  const standingDeltaVolleys = useMemo(
    () =>
      !sim && g && g.status !== 'error'
        ? standingOpeningDelta([{ uid: A.u.id, count: na, fighter: A.F }], [{ uid: B.u.id, count: nb, fighter: B.F }], g.contact)
        : 0,
    [sim, g, A, B, na, nb],
  );

  if (!sim && (!g || g.status === 'error')) {
    return (
      <div id="duel-res" className="posbox" role="alert" ref={resultElRef}>
        <h2 ref={headingRef} tabIndex={-1}>
          群战结果未生成
        </h2>
        <p>{g && g.status === 'error' ? g.reason : '运算异常，未生成有效结果。'}</p>
      </div>
    );
  }

  const summary = outcome.stickySummary ?? summarizeGroup(A, B, g!, { na, nb })!;
  const wn = summary.headline;
  const hasModeledSplash = singleDuelHasModeledSplash(A, B);
  const shareNote = buildShareNote(
    outcome.engineKind,
    outcome.isCustomSeed,
    outcome.seed,
    friendlyFireOnAllies,
    hasModeledSplash,
    envView,
    outcome.fallbackNotice?.reason,
    undefined,
    sim ? sim.summary.stochasticRolls > 0 : undefined,
  );

  if (sim) {
    const s = sim.summary;
    const isDisengaged = s.status === 'disengaged';
    const winnerTotals = s.winner === 'b' ? s.b.total : s.a.total;
    const hasAnyDis = s.a.total.dismountedAlive > 0 || s.b.total.dismountedAlive > 0;
    return (
      <div id="duel-res" className="posbox" ref={resultElRef}>
        <DuelOutcomeHeader
          title={duelOutcomeTitle(s.status, s.winner, (s.winner === 'a' ? A : B).u.zh)}
          model="2D 逐单位仿真"
          tone={summary.winner}
          neutral={s.status !== 'win'}
          headingRef={headingRef}
          onBackToConfig={onBackToConfig}
          durationText={
            <>
              含接近 <span className="num nw">{formatGameSeconds(s.duration)}</span> 游戏秒
            </>
          }
          primaryMetric={
            s.status === 'win' ? (
              <>
                <strong className="num nw">
                  终局存活 {winnerTotals.alive} / {winnerTotals.initial}
                </strong>
                <small>
                  终局生命 <span className="num nw">{formatHp(winnerTotals.hp)}</span>
                  {winnerTotals.dismountedAlive > 0
                    ? ` · ${mountedAliveOf(winnerTotals.alive, winnerTotals.dismountedAlive)} 骑乘 + ${winnerTotals.dismountedAlive} 下马`
                    : ''}
                </small>
              </>
            ) : (
              <>
                <strong className="num nw">
                  A 余 {s.a.total.alive} · B 余 {s.b.total.alive}
                </strong>
                <small>停止时存活读数</small>
              </>
            )
          }
          secondaryMetrics={
            <>
              {s.keyTimes.firstFireAt !== null && (
                <span>
                  首次开火 <span className="num nw">{formatGameSeconds(s.keyTimes.firstFireAt)}</span> 秒
                </span>
              )}
              {s.keyTimes.meleeContactAt !== null && (
                <span>
                  近战接敌 <span className="num nw">{formatGameSeconds(s.keyTimes.meleeContactAt)}</span> 秒
                </span>
              )}
            </>
          }
        />
        <DuelMechNotes a={A} b={B} group na={na} nb={nb} engineKind="sim2d" friendlyFireOnAllies={friendlyFireOnAllies} />
        {isDisengaged && (
          <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={sim.kiteSummary.disengagedAt ?? s.duration} />
        )}
        <DuelUnmodeledNotes
          group
          entries={unmodeledEntries(A, B, na, nb)}
          vgSides={vgSidesOf(A, B, simVgSec?.[0] ?? 0, simVgSec?.[1] ?? 0)}
          engineKind="sim2d"
          activeSim2dMechs={sim.activeSim2dMechs}
          specialTelemetry={s.specialTelemetry}
          simSummary={s}
        />
        <FriendlyFireResultBox
          engineKind="sim2d"
          friendlyFireOnAllies={friendlyFireOnAllies}
          hasModeledSplash={hasModeledSplash}
          result={buildSingleFriendlyFireResultView(s, A, B)}
          onRestore={onRestoreFriendlyFire}
        />
        {sim.viewModel ? (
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
            onSeekReady={handleReplaySeekReady}
          />
        ) : (
          <DuelReplayMissing onRetry={onRetrySim2d} />
        )}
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
        <div className="duel-result-lower">
          <div className="duel-result-analysis">
            <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
              <h3>伤害原因</h3>
              <CounterSummary a={A.F} b={B.F} />
              <table className={`stat duel-tab${hasAnyDis ? ' duel-tab-dismount' : ''}`}>
                <tbody>
                  <tr>
                    <td>数量</td>
                    <td className="duel-tab-val">
                      <span className="num nw">
                        A {na}，剩 {s.a.total.alive}
                      </span>
                      {s.a.total.dismountedAlive > 0 && (
                        <>
                          {' '}
                          <span className="duel-tab-sub is-good num nw">（{formatMountedShort(s.a.total.alive, s.a.total.dismountedAlive)}）</span>
                        </>
                      )}
                    </td>
                    <td className="duel-tab-val">
                      <span className="num nw">
                        B {nb}，剩 {s.b.total.alive}
                      </span>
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
              <TradeRow
                A={A}
                B={B}
                na={na}
                nb={nb}
                aAlive={s.a.total.alive}
                bAlive={s.b.total.alive}
                budgetMode={budgetMode}
                dismount={{ a: s.a.total, b: s.b.total }}
              />
              <GroupTimeline sim2d={sim2dTimeline} na={na} nb={nb} />
              <DamageBreakdown ctx={ctx} a={A} b={B} />
              <DuelAnalysisLinks />
            </section>
            <DuelFinalLosses summary={s} vm={sim.viewModel} onSeekTime={seekReplayTime} budgetMode={budgetMode} />
          </div>
          <div className="duel-result-context">
            <BattleEnvResultBanner envView={envView} engineKind="sim2d" />
            <ShareImage
              title={`${na} ${A.u.zh} 对 ${nb} ${B.u.zh}：${wn}`}
              mode="sim2d"
              stats={[
                [shareDurationLabel(s.status, 'sim2d'), `${formatGameSeconds(s.duration)} 游戏秒`],
                ['A 存活', formatShareGroupAlive(s.a.total.alive, s.a.total.dismountedAlive)],
                ['B 存活', formatShareGroupAlive(s.b.total.alive, s.b.total.dismountedAlive)],
              ]}
              note={shareNote}
            />
            <BudgetSummary A={A} B={B} na={na} nb={nb} bud={bud} budgetMode={budgetMode} vils={vils} mins={mins} />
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

  const fbGroup = g!;
  if (fbGroup.status === 'error') return null;
  const capLimit = outcome.fallbackNotice?.limit ?? 120;
  const aCapOver = na > capLimit;
  const bCapOver = nb > capLimit;
  const fallbackEditLabel =
    mode === 'n'
      ? aCapOver && bCapOver
        ? '修改双方数量'
        : bCapOver && !aCapOver
          ? '修改 B 方数量'
          : '修改 A 方数量'
      : mode === 'r'
        ? '修改资源预算'
        : mode === 'w'
          ? '修改加权预算'
          : mode === 't'
            ? '修改村民或时间'
            : '修改当前配置';
  const isDisengaged = fbGroup.status === 'disengaged';
  return (
    <div id="duel-res" className="posbox" ref={resultElRef}>
      <GroupFallbackOutcomeHeader
        g={fbGroup}
        A={A}
        B={B}
        na={na}
        nb={nb}
        model={outcome.engineKind === 'analytic-fallback' ? '快速解析' : '静态对照'}
        tone={summary.winner}
        headingRef={headingRef}
        onBackToConfig={onBackToConfig}
      />
      <DuelMechNotes a={A} b={B} group na={na} nb={nb} engineKind={outcome.engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />
      {isDisengaged && fbGroup.contact.kite && (
        <DisengagedNotice aName={A.u.zh} aRng={A.F.rng} bName={B.u.zh} bRng={B.F.rng} disengagedAt={fbGroup.contact.kite.disengagedAt ?? fbGroup.duration} />
      )}
      <DuelUnmodeledNotes
        group
        entries={unmodeledEntries(A, B, na, nb)}
        vgSides={vgSidesOf(A, B, fbGroup.contact.a[0]!.meleeUnitSeconds, fbGroup.contact.b[0]!.meleeUnitSeconds)}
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
          editLabel={outcome.fallbackNotice.kind === 'over-unit-cap' ? fallbackEditLabel : undefined}
          capCompare={outcome.capCompare}
          capResetKey={outcome.configSig}
          onApplyCapPatch={onApplyCapPatch}
        />
      )}
      <GroupContact
        value={fbGroup.contact}
        status={fbGroup.status}
        a={{ fighter: A.F, count: na, trample: A.trample, rangedSplash: A.rangedSplash, passThrough: A.passThrough, ...fbGroup.contact.a[0]! }}
        b={{ fighter: B.F, count: nb, trample: B.trample, rangedSplash: B.rangedSplash, passThrough: B.passThrough, ...fbGroup.contact.b[0]! }}
        standingDeltaVolleys={standingDeltaVolleys}
      />
      <div className="duel-result-lower">
        <div className="duel-result-analysis">
          <section className="duel-result-card" data-t="duel-damage-analysis" aria-label="伤害原因">
            <h3>伤害原因</h3>
            <CounterSummary a={A.F} b={B.F} />
            <table className="stat duel-tab">
              <tbody>
                <tr>
                  <td>数量</td>
                  <td className="num nw">
                    A {na}，剩 {fbGroup.aAlive}
                  </td>
                  <td className="num nw">
                    B {nb}，剩 {fbGroup.bAlive}
                  </td>
                </tr>
              </tbody>
            </table>
            <TradeRow A={A} B={B} na={na} nb={nb} aAlive={fbGroup.aAlive} bAlive={fbGroup.bAlive} budgetMode={budgetMode} />
            <GroupTimeline result={fbGroup} na={na} nb={nb} />
            <DamageBreakdown ctx={ctx} a={A} b={B} />
            <DuelAnalysisLinks />
          </section>
        </div>
        <div className="duel-result-context">
          <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />
          <ShareImage
            title={`${na} ${A.u.zh} 对 ${nb} ${B.u.zh}：${wn}`}
            mode={outcome.engineKind === 'analytic-fallback' ? 'analytic-fallback' : 'static-fallback'}
            stats={[
              [
                shareDurationLabel(fbGroup.status, outcome.engineKind === 'analytic-fallback' ? 'analytic-fallback' : 'static-fallback'),
                `${formatGameSeconds(fbGroup.duration)} 游戏秒`,
              ],
              ['A 存活', fbGroup.aAlive],
              ['B 存活', fbGroup.bAlive],
            ]}
            note={shareNote}
          />
          <BudgetSummary A={A} B={B} na={na} nb={nb} bud={bud} budgetMode={budgetMode} vils={vils} mins={mins} />
        </div>
      </div>
    </div>
  );
}
