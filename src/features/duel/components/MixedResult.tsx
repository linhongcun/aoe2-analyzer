/** 混编对战结果区。 */
import { useMemo, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatMixedDismountTag, formatShareMixedAlive } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { standingOpeningDelta } from '../logic/duelKiteView';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { buildShareNote, shareDurationLabel } from '../logic/duelResultHelpers';
import { selectedTechsOf } from '../logic/duelSide';
import { formatGameSeconds } from '../logic/duelTime';
import { buildMixedFriendlyFireResultView, mixedDuelHasModeledSplash } from '../logic/friendlyFireView';
import type { MixedSideView } from '../logic/mixedDuel';
import {
  computeSim2dEngagedSeconds,
  formatShareBuildingTag,
  formatShareSideWithBuildings,
  MIXED_ENGINE_MODEL_LABEL,
  type DuelResolvedOutcome,
} from '../logic/sim2dAdapter';
import { getSim2dFrameMetrics } from '../logic/sim2dViewModel';
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { MixedContact, Sim2dMixedSummary } from './ContactSummary';
import { DuelFinalLosses } from './DuelFinalLosses';
import { DuelOutcomeHeader } from './DuelOutcomeHeader';
import { DuelReplayMissing } from './DuelReplayMissing';
import { DuelComputeMsNote, DuelResultLower, useReplaySeek } from './DuelSharedParts';
import ShareImage from './DuelShareImage';
import { GroupTimeline } from './DuelTimeline';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { FriendlyFireResultBox } from './FriendlyFireResultBox';
import { MixedMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice } from './KiteSummaryCard';
import { ArmyResult, type ArmyTableData } from './MixedArmyResult';
import { MixedInputSnapshot, MixedRules, MixedStaticBuildingFallback } from './MixedStaticBuildingFallback';
import '../duel-result.css';

export { MixedRules };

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

const sideRoleLabel = (s: MixedDuelInput['a']) => {
  const civZh = civByEn(s.civ)?.zh ?? s.civ;
  return (s.buildings?.length ?? 0) > 0 ? (s.rows.length === 0 ? `${civZh}阵地守波` : `${civZh}阵地混编`) : `${civZh}混编`;
};

const pickRangedInfo = (army: NonNullable<MixedSideView['army']>, armyData: ArmyTableData, sideView: MixedSideView) => {
  const aliveRows = army.filter((_, i) => (armyData.rows[i]?.alive ?? 0) > 0);
  const r = aliveRows.find((row) => row.fighter.ranged) ?? aliveRows[0] ?? army.find((row) => row.fighter.ranged) ?? army[0];
  if (r) return { name: r.fighter.name, rng: r.fighter.rng };
  const firstB = sideView.buildings?.[0];
  return { name: firstB?.building?.zh ?? '防御建筑', rng: firstB?.preview?.range ?? 0 };
};

export function MixedResult(props: MixedResultProps) {
  if (!props.outcome.sim2d && (!props.outcome.mixedFallback || props.outcome.mixedFallback.status === 'error')) {
    return (
      <MixedStaticBuildingFallback
        outcome={props.outcome}
        input={props.input}
        a={props.a}
        b={props.b}
        envView={props.envView}
        hasModeledSplash={mixedDuelHasModeledSplash(props.a, props.b)}
        friendlyFireOnAllies={props.friendlyFireOnAllies ?? true}
        formatUnitLabel={props.formatUnitLabel}
        resultElRef={props.resultElRef}
        headingRef={props.headingRef}
        onRetrySim2d={props.onRetrySim2d}
        onEdit={props.onEdit}
        onShare={props.onShare}
      />
    );
  }
  return <MixedResultContent {...props} />;
}

function MixedResultContent({
  outcome, input, a, b, envView, friendlyFireOnAllies = true, onRestoreFriendlyFire,
  showPendingOverlay, onRetrySeed, onResetSeed, onRetrySim2d, batch, formatUnitLabel, resultElRef, headingRef, onEdit, onShare,
}: MixedResultProps) {
  const sim = outcome.sim2d;
  const fb = outcome.mixedFallback && outcome.mixedFallback.status !== 'error' ? outcome.mixedFallback : null;
  const status = sim ? sim.summary.status : fb!.status;
  const winner = sim ? sim.summary.winner : fb!.status === 'win' ? fb!.winner : null;
  const duration = sim ? sim.summary.duration : fb!.duration;
  const aArmyData: ArmyTableData = sim ? sim.summary.a : fb!.a;
  const bArmyData: ArmyTableData = sim ? sim.summary.b : fb!.b;
  const { onSeekReady, seekTime } = useReplaySeek();

  const sim2dTimeline = useMemo(() => {
    const vm = sim?.viewModel;
    if (!vm) return undefined;
    const points: [number, number, number, number, number][] = [];
    let prev = [-1, -1, -1, -1];
    for (let f = 0; f < vm.replay.frameCount; f++) {
      const m = getSim2dFrameMetrics(vm, f);
      const cur = [m.a.alive, m.b.alive, m.a.mountedAlive, m.b.mountedAlive];
      if (f === 0 || f === vm.replay.frameCount - 1 || cur.some((v, i) => v !== prev[i])) {
        points.push([m.t, cur[0]!, cur[1]!, cur[2]!, cur[3]!]);
        prev = cur;
      }
    }
    return { duration: sim.summary.duration, series: { points, aHasDismount: (sim.summary.a.total.dismountedAlive ?? 0) > 0, bHasDismount: (sim.summary.b.total.dismountedAlive ?? 0) > 0 } };
  }, [sim]);

  const sidePairs = useMemo(() => ([['a', a], ['b', b]] as const), [a, b]);
  const unmodeledEntries = useMemo(
    () =>
      sidePairs.flatMap(([side, sv]) =>
        sv.rows.flatMap((row, i) =>
          row.resolved
            ? [{ side, badge: `${side.toUpperCase()}${i + 1}`, unit: row.resolved.u, civ: row.resolved.civ, age: row.resolved.age, selectedTechs: selectedTechsOf(row.resolved), assumeHit: fighterUsesAssumeHit(row.resolved.F), rowIndex: i, count: sv.army?.[i]?.count ?? (Number(input[side].rows[i]?.qty) || 1) }]
            : [],
        ),
      ),
    [sidePairs, input],
  );
  const vgSides = useMemo(
    () =>
      sidePairs.flatMap(([side, sv]) =>
        sv.rows.flatMap((row, i) =>
          row.resolved
            ? [{ rowKey: `${side}-${i}-${row.resolved.u.id}`, k: side, rowLabel: `${side.toUpperCase()}${i + 1} · ${row.resolved.u.zh}`, unitId: row.resolved.u.id, civ: row.resolved.civ, age: row.resolved.age, rof: row.resolved.S.rof, seconds: sim?.replay ? computeSim2dEngagedSeconds(sim.replay, side, i) : (fb?.contact[side][i]?.meleeUnitSeconds ?? 0) }]
            : [],
        ),
      ),
    [sidePairs, sim, fb],
  );
  const unitById = useMemo(
    () => Object.fromEntries([...a.rows, ...b.rows].flatMap((row) => (row.unit ? [[row.unit.id, row.unit]] : []))) as Record<number, Unit>,
    [a.rows, b.rows],
  );
  const standingDeltaVolleys = useMemo(() => (!sim && fb ? standingOpeningDelta(a.army!, b.army!, fb.contact) : 0), [sim, fb, a.army, b.army]);

  const toSimLines = (sv: MixedSideView) =>
    sv.army!.map((row, i) => {
      const r = sv.rows[i]?.resolved;
      return { fighter: row.fighter, count: row.count, trample: r?.trample, rangedSplash: r?.rangedSplash, passThrough: r?.passThrough };
    });
  const toContactLines = (sv: MixedSideView, side: 'a' | 'b') =>
    sv.army!.map((row, i) => {
      const r = sv.rows[i]?.resolved;
      return { fighter: row.fighter, count: row.count, trample: r?.trample, rangedSplash: r?.rangedSplash, passThrough: r?.passThrough, ...fb!.contact[side][i]! };
    });

  const title = duelOutcomeTitle(status, winner, winner === 'a' || winner === 'b' ? (civByEn(input[winner].civ)?.zh ?? input[winner].civ) : '', true);
  const capEditSide = outcome.fallbackNotice?.kind === 'over-unit-cap' ? (outcome.fallbackNotice.nb - outcome.fallbackNotice.limit > outcome.fallbackNotice.na - outcome.fallbackNotice.limit ? 'b' : 'a') : undefined;
  const aInfo = pickRangedInfo(a.army!, aArmyData, a);
  const bInfo = pickRangedInfo(b.army!, bArmyData, b);
  const hasModeledSplash = mixedDuelHasModeledSplash(a, b);
  const hasConfiguredBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const buildingTag = sim ? formatShareBuildingTag(sim.summary.a, sim.summary.b) : hasConfiguredBuildings ? '含阵地' : undefined;
  const shareNote = buildShareNote(
    outcome.engineKind, outcome.isCustomSeed, outcome.seed, friendlyFireOnAllies, hasModeledSplash,
    envView, outcome.fallbackNotice?.reason, buildingTag, sim ? sim.summary.stochasticRolls > 0 : undefined,
  );
  const eyebrowText = outcome.engineKind === 'sim2d' && envView && !envView.isDefault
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
        model={MIXED_ENGINE_MODEL_LABEL[outcome.engineKind]}
        tone={status === 'win' && (winner === 'a' || winner === 'b') ? winner : 'draw'}
        neutral={status !== 'win'}
        eyebrow={<span className="mix-eyebrow" data-t="mix-result-eyebrow">{eyebrowText}</span>}
        headingRef={headingRef}
        headingId="mix-result-title"
        onBackToConfig={onEdit}
        durationText={<>{sim ? '含接近' : outcome.engineKind === 'analytic-fallback' ? '估算' : '静态对照'} <span className="num nw">{formatGameSeconds(duration)}</span> 游戏秒</>}
        primaryMetric={
          status === 'win' && winnerTotal ? (
            <>
              <strong className="num nw">终局存活 {winnerTotal.alive} / {winnerTotal.initial}</strong>
              <small>终局生命 <span className="num nw">{formatHp(winnerTotal.hp)}</span>{winnerDis > 0 ? ` · ${formatMixedDismountTag(winnerDis)}` : ''}</small>
            </>
          ) : (
            <>
              <strong className="num nw">A 余 {aArmyData.total.alive} · B 余 {bArmyData.total.alive}</strong>
              <small>{status === 'draw' ? '双方均无存活' : '停止时存活读数'}</small>
            </>
          )
        }
        secondaryMetrics={
          sim ? (
            <>
              {sim.summary.keyTimes.firstFireAt !== null && <span>首次开火 <span className="num nw">{formatGameSeconds(sim.summary.keyTimes.firstFireAt)}</span> 秒</span>}
              {sim.summary.keyTimes.meleeContactAt !== null && <span>近战接敌 <span className="num nw">{formatGameSeconds(sim.summary.keyTimes.meleeContactAt)}</span> 秒</span>}
              {(aDisTotal > 0 || bDisTotal > 0) && <span>A {formatMixedDismountTag(aDisTotal)} · B {formatMixedDismountTag(bDisTotal)}</span>}
            </>
          ) : undefined
        }
      />

      {status === 'disengaged' ? (
        <DisengagedNotice aName={aInfo.name} aRng={aInfo.rng} bName={bInfo.name} bRng={bInfo.rng} disengagedAt={sim ? (sim.kiteSummary.disengagedAt ?? duration) : (fb?.contact.kite?.disengagedAt ?? duration)} />
      ) : (
        <p role="status">{status === 'timeout' || status === 'limit' ? '下方显示停止时的存活数量。' : status === 'draw' ? '本次交锋双方同时全灭。' : '结果对应当前配置。'}</p>
      )}

      <MixedMechNotes a={a} b={b} aTotal={aArmyData.total.initial} bTotal={bArmyData.total.initial} engineKind={outcome.engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />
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
        result={sim ? buildMixedFriendlyFireResultView(sim.summary, a, b) : null}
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
              onSeekReady={onSeekReady}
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
            a={toSimLines(a)}
            b={toSimLines(b)}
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
          {fb && <MixedContact value={fb.contact} status={fb.status} a={toContactLines(a, 'a')} b={toContactLines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />}
        </>
      )}

      <DuelResultLower
        analysis={
          <>
            {(['a', 'b'] as const).map((side) => (
              <ArmyResult
                key={side}
                side={side}
                value={side === 'a' ? aArmyData : bArmyData}
                view={side === 'a' ? a : b}
                input={input}
                replay={sim?.replay}
                buildingsExcludedByFallback={outcome.engineKind !== 'sim2d' && hasConfiguredBuildings}
                formatUnitLabel={formatUnitLabel}
              />
            ))}
            {sim && sim2dTimeline && (
              <section className="duel-result-card" data-t="mixed-survival-chart" aria-label="存活变化">
                <GroupTimeline sim2d={sim2dTimeline} na={aArmyData.total.initial} nb={bArmyData.total.initial} />
              </section>
            )}
            {sim && <DuelFinalLosses summary={sim.summary} vm={sim.viewModel} onSeekTime={seekTime} />}
          </>
        }
        context={
          <>
            <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />
            <ShareImage
              title={`${sideRoleLabel(input.a)} 对 ${sideRoleLabel(input.b)}：${title}`}
              mode={outcome.engineKind}
              stats={[
                [shareDurationLabel(status, outcome.engineKind), `${formatGameSeconds(duration)} 游戏秒`],
                ['A 存活', sim?.summary.a.buildings?.length ? formatShareSideWithBuildings(sim.summary.a) : formatShareMixedAlive(aArmyData.total.alive, aArmyData.total.initial, aDisTotal)],
                ['B 存活', sim?.summary.b.buildings?.length ? formatShareSideWithBuildings(sim.summary.b) : formatShareMixedAlive(bArmyData.total.alive, bArmyData.total.initial, bDisTotal)],
              ]}
              note={shareNote}
            />
            <DuelComputeMsNote computeMs={sim?.summary.computeMs} />
            <div className="bar mix-result-actions">
              <button type="button" onClick={() => onEdit()}><Icon name="arrow-left" />修改配置</button>
              <button type="button" className="pri" onClick={onShare}><Icon name="copy" />复制结果分享链接</button>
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
          </>
        }
      />
    </section>
  );
}
