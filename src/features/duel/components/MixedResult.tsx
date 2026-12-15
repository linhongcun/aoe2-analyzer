/**
 * issue 2016：混编对战结果区。
 * 消费配套快照 DuelResolvedOutcome；移除外层 replayKey（P1-1）；2D 回放上提至摘要之前；接入同源 ShareImage 并保留 mix-share。
 */
import { useCallback, useMemo, useRef, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import ShareImage from './DuelShareImage';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatMixedDismountTag, formatShareMixedAlive } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { standingOpeningDelta } from '../logic/duelKiteView';
import { selectedTechsOf } from '../logic/duelSide';
import { buildMixedFriendlyFireResultView, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import type { MixedSideView } from '../logic/mixedDuel';
import {
  computeSim2dEngagedSeconds,
  formatShareBuildingTag,
  formatShareSideWithBuildings,
  MIXED_ENGINE_MODEL_LABEL,
  type DuelEngineKind,
  type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { formatComputeMs, formatGameSeconds } from '../logic/duelTime';
import { getSim2dFrameMetrics } from '../logic/sim2dViewModel';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { MixedContact, Sim2dMixedSummary } from './ContactSummary';
import { buildShareNote, shareDurationLabel } from '../logic/duelResultHelpers';
import { DuelFinalLosses } from './DuelFinalLosses';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';
import { DuelReplayMissing } from './DuelReplayMissing';
import { GroupTimeline } from './DuelTimeline';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { FriendlyFireResultBox } from './FriendlyFireResultBox';
import { MixedMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice } from './KiteSummaryCard';
import { ArmyResult, type ArmyTableData } from './MixedArmyResult';
import { MixedInputSnapshot, MixedRules, MixedStaticBuildingFallback } from './MixedStaticBuildingFallback';
import '../mixed-rules.css';

export { MixedRules };

const ENGINE_PILL_LABEL: Record<DuelEngineKind, string> = {
  sim2d: '2D 逐单位仿真',
  'analytic-fallback': '快速解析',
  'static-fallback': '静态对照',
};

export interface MixedResultProps {
  outcome: DuelResolvedOutcome;
  input: MixedDuelInput;
  a: MixedSideView;
  b: MixedSideView;
  envView?: DuelBattleEnvView;
  friendlyFireOnAllies?: boolean;
  onRestoreFriendlyFire?: () => void;
  showPendingOverlay?: boolean;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController;
  formatUnitLabel: (unit: Unit) => string;
  resultElRef?: Ref<HTMLElement>;
  headingRef: RefObject<HTMLHeadingElement>;
  onEdit: (capSide?: 'a' | 'b') => void;
  onShare: () => void;
}

export function MixedResult(props: MixedResultProps) {
  const { outcome, resultElRef, headingRef, onRetrySim2d, onEdit, onShare } = props;
  if (!outcome.sim2d && (!outcome.mixedFallback || outcome.mixedFallback.status === 'error')) {
    return (
      <MixedStaticBuildingFallback
        outcome={outcome}
        input={props.input}
        a={props.a}
        b={props.b}
        envView={props.envView}
        hasModeledSplash={mixedDuelHasModeledSplash(props.a, props.b)}
        friendlyFireOnAllies={props.friendlyFireOnAllies ?? true}
        formatUnitLabel={props.formatUnitLabel}
        resultElRef={resultElRef}
        headingRef={headingRef}
        onRetrySim2d={onRetrySim2d}
        onEdit={onEdit}
        onShare={onShare}
      />
    );
  }
  return <MixedResultContent {...props} />;
}

function MixedResultContent({
  outcome,
  input,
  a,
  b,
  envView,
  friendlyFireOnAllies = true,
  onRestoreFriendlyFire,
  showPendingOverlay,
  onRetrySeed,
  onResetSeed,
  onRetrySim2d,
  batch,
  formatUnitLabel,
  resultElRef,
  headingRef,
  onEdit,
  onShare,
}: MixedResultProps) {
  const sim = outcome.sim2d;
  const fb = outcome.mixedFallback && outcome.mixedFallback.status !== 'error' ? outcome.mixedFallback : null;
  const status = sim ? sim.summary.status : fb!.status;
  const winner = sim ? sim.summary.winner : fb!.status === 'win' ? fb!.winner : null;
  const duration = sim ? sim.summary.duration : fb!.duration;
  const aArmyData: ArmyTableData = sim ? sim.summary.a : fb!.a;
  const bArmyData: ArmyTableData = sim ? sim.summary.b : fb!.b;
  const replaySeekRef = useRef<((t: number) => void) | undefined>(undefined);
  const handleReplaySeekReady = useCallback((seek: ((t: number) => void) | undefined) => {
    replaySeekRef.current = seek;
  }, []);
  const seekReplayTime = useCallback((t: number) => replaySeekRef.current?.(t), []);
  const sim2dTimeline = useMemo(() => {
    const vm = sim?.viewModel;
    if (!vm) return undefined;
    const points: [number, number, number, number, number][] = [];
    let prevA = -1,
      prevB = -1,
      prevAM = -1,
      prevBM = -1;
    for (let frame = 0; frame < vm.replay.frameCount; frame++) {
      const metrics = getSim2dFrameMetrics(vm, frame);
      const aAlive = metrics.a.alive,
        bAlive = metrics.b.alive,
        aMounted = metrics.a.mountedAlive,
        bMounted = metrics.b.mountedAlive;
      if (frame === 0 || frame === vm.replay.frameCount - 1 || aAlive !== prevA || bAlive !== prevB || aMounted !== prevAM || bMounted !== prevBM) {
        points.push([metrics.t, aAlive, bAlive, aMounted, bMounted]);
        prevA = aAlive;
        prevB = bAlive;
        prevAM = aMounted;
        prevBM = bMounted;
      }
    }
    return {
      duration: sim.summary.duration,
      series: {
        points,
        aHasDismount: (sim.summary.a.total.dismountedAlive ?? 0) > 0,
        bHasDismount: (sim.summary.b.total.dismountedAlive ?? 0) > 0,
      },
    };
  }, [sim]);

  const winnerCivZh = winner === 'a' || winner === 'b' ? (civByEn(input[winner].civ)?.zh ?? input[winner].civ) : '';
  const title = duelOutcomeTitle(status, winner, winnerCivZh, true);

  const unmodeledEntries = useMemo(
    () =>
      (
        [
          ['a', a],
          ['b', b],
        ] as const
      ).flatMap(([side, sideView]) =>
        sideView.rows.flatMap((row, i) =>
          row.resolved
            ? [
                {
                  side,
                  badge: `${side.toUpperCase()}${i + 1}`,
                  unit: row.resolved.u,
                  civ: row.resolved.civ,
                  age: row.resolved.age,
                  selectedTechs: selectedTechsOf(row.resolved),
                  assumeHit: fighterUsesAssumeHit(row.resolved.F),
                  rowIndex: i,
                  count: sideView.army?.[i]?.count ?? (Number(input[side].rows[i]?.qty) || 1),
                },
              ]
            : [],
        ),
      ),
    [a, b, input],
  );

  const vgSides = useMemo(
    () =>
      (
        [
          ['a', a],
          ['b', b],
        ] as const
      ).flatMap(([side, sideView]) =>
        sideView.rows.flatMap((row, i) =>
          row.resolved
            ? [
                {
                  rowKey: `${side}-${i}-${row.resolved.u.id}`,
                  k: side,
                  rowLabel: `${side.toUpperCase()}${i + 1} · ${row.resolved.u.zh}`,
                  unitId: row.resolved.u.id,
                  civ: row.resolved.civ,
                  age: row.resolved.age,
                  rof: row.resolved.S.rof,
                  seconds: sim?.replay ? computeSim2dEngagedSeconds(sim.replay, side, i) : (fb?.contact[side][i]?.meleeUnitSeconds ?? 0),
                },
              ]
            : [],
        ),
      ),
    [a, b, sim, fb],
  );

  const unitById = useMemo(() => {
    const map: Record<number, Unit> = {};
    for (const row of [...a.rows, ...b.rows]) {
      if (row.unit) map[row.unit.id] = row.unit;
    }
    return map;
  }, [a.rows, b.rows]);

  const standingDeltaVolleys = useMemo(() => (!sim && fb ? standingOpeningDelta(a.army!, b.army!, fb.contact) : 0), [sim, fb, a.army, b.army]);

  const fbLines = (sideView: MixedSideView, side: 'a' | 'b') =>
    sideView.army!.map((row, i) => ({
      ...row,
      trample: sideView.rows[i]?.resolved?.trample,
      rangedSplash: sideView.rows[i]?.resolved?.rangedSplash,
      passThrough: sideView.rows[i]?.resolved?.passThrough,
      ...fb!.contact[side][i]!,
    }));

  const sim2dLines = (sideView: MixedSideView) =>
    sideView.army!.map((row, i) => ({
      fighter: row.fighter,
      count: row.count,
      trample: sideView.rows[i]?.resolved?.trample,
      rangedSplash: sideView.rows[i]?.resolved?.rangedSplash,
      passThrough: sideView.rows[i]?.resolved?.passThrough,
    }));

  const capEditSide =
    outcome.fallbackNotice?.kind === 'over-unit-cap'
      ? outcome.fallbackNotice.nb - outcome.fallbackNotice.limit > outcome.fallbackNotice.na - outcome.fallbackNotice.limit
        ? 'b'
        : 'a'
      : undefined;
  const isDisengaged = status === 'disengaged';
  const rangedInfo = (army: NonNullable<MixedSideView['army']>, armyData: ArmyTableData, sideView: MixedSideView) => {
    const aliveRows = army.filter((_, i) => (armyData.rows[i]?.alive ?? 0) > 0);
    const r = aliveRows.find((row) => row.fighter.ranged) ?? aliveRows[0] ?? army.find((row) => row.fighter.ranged) ?? army[0];
    if (r) return { name: r.fighter.name, rng: r.fighter.rng };
    const firstB = sideView.buildings?.[0];
    return { name: firstB?.building?.zh ?? '防御建筑', rng: firstB?.preview?.range ?? 0 };
  };
  const aInfo = rangedInfo(a.army!, aArmyData, a);
  const bInfo = rangedInfo(b.army!, bArmyData, b);
  const disengagedAt = sim ? (sim.kiteSummary.disengagedAt ?? duration) : (fb?.contact.kite?.disengagedAt ?? duration);
  const hasModeledSplash = mixedDuelHasModeledSplash(a, b);
  const ffView = sim ? buildMixedFriendlyFireResultView(sim.summary, a, b) : null;
  const hasConfiguredBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const buildingTag = sim ? formatShareBuildingTag(sim.summary.a, sim.summary.b) : hasConfiguredBuildings ? '含阵地' : undefined;
  const shareNote = buildShareNote(
    outcome.engineKind,
    outcome.isCustomSeed,
    outcome.seed,
    friendlyFireOnAllies,
    hasModeledSplash,
    envView,
    outcome.fallbackNotice?.reason,
    buildingTag,
    sim ? sim.summary.stochasticRolls > 0 : undefined,
  );
  const sideRoleLabel = (s: MixedDuelInput['a']) => {
    const civZh = civByEn(s.civ)?.zh ?? s.civ;
    if ((s.buildings?.length ?? 0) > 0) return s.rows.length === 0 ? `${civZh}阵地守波` : `${civZh}阵地混编`;
    return `${civZh}混编`;
  };
  const shareTitle = `${sideRoleLabel(input.a)} 对 ${sideRoleLabel(input.b)}：${title}`;
  const eyebrowText =
    outcome.engineKind === 'sim2d' && envView && !envView.isDefault
      ? `混编结果 · 2D 逐单位仿真（${envView.shortLabel}）`
      : `混编结果 · ${MIXED_ENGINE_MODEL_LABEL[outcome.engineKind]}`;

  const aDisTotal = aArmyData.total.dismountedAlive ?? 0;
  const bDisTotal = bArmyData.total.dismountedAlive ?? 0;
  const winnerTotal = winner === 'a' ? aArmyData.total : winner === 'b' ? bArmyData.total : null;
  const winnerDis = winnerTotal?.dismountedAlive ?? 0;

  return (
    <section className="mix-result" ref={resultElRef} data-testid="mixed-result" aria-labelledby="mix-result-title">
      <DuelOutcomeHeader
        title={title}
        model={ENGINE_PILL_LABEL[outcome.engineKind]}
        tone={status === 'win' && (winner === 'a' || winner === 'b') ? winner : 'draw'}
        neutral={status !== 'win'}
        eyebrow={
          <span className="mix-eyebrow" data-t="mix-result-eyebrow">
            {eyebrowText}
          </span>
        }
        headingRef={headingRef}
        headingId="mix-result-title"
        onBackToConfig={onEdit}
        durationText={
          <>
            {sim ? '含接近' : outcome.engineKind === 'analytic-fallback' ? '估算' : '静态对照'}{' '}
            <span className="num nw">{formatGameSeconds(duration)}</span> 游戏秒
          </>
        }
        primaryMetric={
          status === 'win' && winnerTotal ? (
            <>
              <strong className="num nw">
                终局存活 {winnerTotal.alive} / {winnerTotal.initial}
              </strong>
              <small>
                终局生命 <span className="num nw">{formatHp(winnerTotal.hp)}</span>
                {winnerDis > 0 ? ` · ${formatMixedDismountTag(winnerDis)}` : ''}
              </small>
            </>
          ) : (
            <>
              <strong className="num nw">
                A 余 {aArmyData.total.alive} · B 余 {bArmyData.total.alive}
              </strong>
              <small>{status === 'draw' ? '双方均无存活' : '停止时存活读数'}</small>
            </>
          )
        }
        secondaryMetrics={
          sim ? (
            <>
              {sim.summary.keyTimes.firstFireAt !== null && (
                <span>
                  首次开火 <span className="num nw">{formatGameSeconds(sim.summary.keyTimes.firstFireAt)}</span> 秒
                </span>
              )}
              {sim.summary.keyTimes.meleeContactAt !== null && (
                <span>
                  近战接敌 <span className="num nw">{formatGameSeconds(sim.summary.keyTimes.meleeContactAt)}</span> 秒
                </span>
              )}
              {(aDisTotal > 0 || bDisTotal > 0) && (
                <span>
                  A {formatMixedDismountTag(aDisTotal)} · B {formatMixedDismountTag(bDisTotal)}
                </span>
              )}
            </>
          ) : undefined
        }
      />

      {isDisengaged ? (
        <DisengagedNotice aName={aInfo.name} aRng={aInfo.rng} bName={bInfo.name} bRng={bInfo.rng} disengagedAt={disengagedAt} />
      ) : (
        <p role="status">
          {status === 'timeout' || status === 'limit' ? '下方显示停止时的存活数量。' : status === 'draw' ? '本次交锋双方同时全灭。' : '结果对应当前配置。'}
        </p>
      )}

      <MixedMechNotes
        a={a}
        b={b}
        aTotal={aArmyData.total.initial}
        bTotal={bArmyData.total.initial}
        engineKind={outcome.engineKind}
        friendlyFireOnAllies={friendlyFireOnAllies}
      />
      <DuelUnmodeledNotes
        mixed
        group
        entries={unmodeledEntries}
        vgSides={vgSides}
        engineKind={outcome.engineKind}
        activeSim2dMechs={sim?.activeSim2dMechs}
        specialTelemetry={sim?.summary.specialTelemetry}
        simSummary={sim?.summary}
        fallbackLimit={outcome.fallbackNotice?.limit}
        fallbackReason={outcome.fallbackNotice?.reason}
      />
      <FriendlyFireResultBox
        engineKind={outcome.engineKind}
        friendlyFireOnAllies={friendlyFireOnAllies}
        hasModeledSplash={hasModeledSplash}
        result={ffView}
        onRestore={onRestoreFriendlyFire}
      />

      {sim ? (
        <>
          {sim.viewModel ? (
            <BattleReplay
              vm={sim.viewModel}
              activeSig={outcome.configSig}
              unitById={unitById}
              seed={outcome.seed}
              isCustomSeed={outcome.isCustomSeed}
              friendlyFireOnAllies={friendlyFireOnAllies}
              hasModeledSplash={hasModeledSplash}
              showPendingOverlay={showPendingOverlay}
              onRetrySeed={onRetrySeed}
              onResetSeed={onResetSeed}
              batch={batch}
              onSeekReady={handleReplaySeekReady}
            />
          ) : (
            <DuelReplayMissing onRetry={onRetrySim2d} />
          )}
          <Sim2dMixedSummary
            summary={sim.summary}
            kiteSummary={sim.kiteSummary}
            opening={sim.opening}
            friendlyFireOnAllies={friendlyFireOnAllies}
            hasModeledSplash={hasModeledSplash}
            envView={envView}
            a={sim2dLines(a)}
            b={sim2dLines(b)}
          />
        </>
      ) : (
        <>
          {outcome.fallbackNotice && (
            <BattleReplay
              fallback={outcome.fallbackNotice}
              envView={envView}
              hasConfiguredBuildings={hasConfiguredBuildings}
              onRetry={onRetrySim2d}
              onEditConfig={() => onEdit(capEditSide)}
              editLabel={outcome.fallbackNotice.kind === 'over-unit-cap' ? (hasConfiguredBuildings ? '修改建筑与驻军' : '修改混编配置') : undefined}
              mixed
              mixedEntityCounts={{ a: a.entityCounts, b: b.entityCounts }}
            />
          )}
          {fb && <MixedContact value={fb.contact} status={fb.status} a={fbLines(a, 'a')} b={fbLines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />}
        </>
      )}

      <div className="duel-result-lower">
        <div className="duel-result-analysis">
          <ArmyResult
            side="a"
            value={aArmyData}
            view={a}
            input={input}
            replay={sim?.replay}
            buildingsExcludedByFallback={outcome.engineKind !== 'sim2d' && hasConfiguredBuildings}
            formatUnitLabel={formatUnitLabel}
          />
          <ArmyResult
            side="b"
            value={bArmyData}
            view={b}
            input={input}
            replay={sim?.replay}
            buildingsExcludedByFallback={outcome.engineKind !== 'sim2d' && hasConfiguredBuildings}
            formatUnitLabel={formatUnitLabel}
          />
          {sim && sim2dTimeline && (
            <section className="duel-result-card" data-t="mixed-survival-chart" aria-label="存活变化">
              <GroupTimeline sim2d={sim2dTimeline} na={aArmyData.total.initial} nb={bArmyData.total.initial} />
            </section>
          )}
          {sim && <DuelFinalLosses summary={sim.summary} vm={sim.viewModel} onSeekTime={seekReplayTime} />}
        </div>

        <div className="duel-result-context">
          <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />
          <ShareImage
            title={shareTitle}
            mode={outcome.engineKind}
            stats={[
              [shareDurationLabel(status, outcome.engineKind), `${formatGameSeconds(duration)} 游戏秒`],
              [
                'A 存活',
                sim?.summary.a.buildings?.length
                  ? formatShareSideWithBuildings(sim.summary.a)
                  : formatShareMixedAlive(aArmyData.total.alive, aArmyData.total.initial, aDisTotal),
              ],
              [
                'B 存活',
                sim?.summary.b.buildings?.length
                  ? formatShareSideWithBuildings(sim.summary.b)
                  : formatShareMixedAlive(bArmyData.total.alive, bArmyData.total.initial, bDisTotal),
              ],
            ]}
            note={shareNote}
          />
          {sim && Number.isFinite(sim.summary.computeMs) && (
            <p className="duel-compute-ms" data-t="duel-compute-ms">
              本机计算耗时（毫秒） <span className="num nw">{formatComputeMs(sim.summary.computeMs)}</span>；此项只用于诊断，不属于对局战报。
            </p>
          )}

          <div className="bar mix-result-actions">
            <button type="button" onClick={() => onEdit()}>
              <Icon name="arrow-left" />
              修改配置
            </button>
            <button type="button" className="pri" onClick={onShare}>
              <Icon name="copy" />
              复制结果分享链接
            </button>
          </div>

          <MixedInputSnapshot
            outcome={outcome}
            input={input}
            a={a}
            b={b}
            envView={envView}
            hasModeledSplash={hasModeledSplash}
            friendlyFireOnAllies={friendlyFireOnAllies}
            formatUnitLabel={formatUnitLabel}
          />
        </div>
      </div>
    </section>
  );
}
