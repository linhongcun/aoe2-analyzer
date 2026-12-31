/** 混编对战结果区。 */
import { useMemo, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { useCore } from '../../../data/hooks';
import { collectDuelUnmodeled } from '../../../domain/duelUnmodeled';
import { partitionDuelSpecialMechanisms } from '../../../domain/duelUnmodeledPartition';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { makeSimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import { useCoreTrees } from '../../../shared/utils/useCoreTrees';
import type { DuelRadarController } from '../hooks/useDuelRadar';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatMixedDismountTag, formatShareMixedAlive } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { standingOpeningDelta } from '../logic/duelKiteView';
import { duelOutcomeTitle } from '../logic/duelOutcomeCopy';
import { buildShareNote, shareDurationLabel } from '../logic/duelResultHelpers';
import { selectedTechsOf } from '../logic/duelSide';
import type { LedgerGarrisonEntry } from '../logic/duelMechLedgerView';
import { modeledBasePillLabel } from '../logic/duelModeledCopy';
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
import { MixedContact, Sim2dMixedSummary } from './ContactSummary';
import { DuelAuditHandoffGroup, type DuelAuditPickOption } from './DuelAuditHandoffGroup';
import { DuelFinalLosses } from './DuelFinalLosses';
import { computeDuelRiskAnchor, DuelMechanicsBox, jumpToDuelMechBox } from './DuelMechanicsBox';
import { DuelOutcomeHeader, FinalMetric } from './DuelOutcomeHeader';
import { DuelRadarPanel } from './DuelRadarPanel';
import { DuelKeyTimePills, DuelReplaySlot, DuelResultLower, useReplaySeek } from './DuelSharedParts';
import ShareImage from './DuelShareImage';
import { GroupTimeline } from './DuelTimeline';
import { hasMixedMechNotes, MixedMechNotes } from './IgnoreArmorNotes';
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
  autoPlayNonce?: number;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  onRetrySim2d?: () => void;
  batch?: UseSim2dBatchController;
  radar?: DuelRadarController<unknown>;
  onRequestRadarScan?: () => void;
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
        {...props}
        onEdit={() => props.onEdit()}
        hasModeledSplash={mixedDuelHasModeledSplash(props.a, props.b)}
        friendlyFireOnAllies={props.friendlyFireOnAllies ?? true}
      />
    );
  }
  return <MixedResultContent {...props} />;
}

function MixedResultContent({
  outcome, input, a, b, envView, friendlyFireOnAllies = true, onRestoreFriendlyFire,
  showPendingOverlay, autoPlayNonce, onRetrySeed, onResetSeed, onRetrySim2d, batch, radar, onRequestRadarScan,
  formatUnitLabel, resultElRef, headingRef, onEdit, onShare,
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
    () => sidePairs.flatMap(([side, sv]) => sv.rows.flatMap((row, i) => {
      const opponentHasBuildings = (input[side === 'a' ? 'b' : 'a'].buildings?.length ?? 0) > 0;
      return row.resolved ? [{ side, badge: `${side.toUpperCase()}${i + 1}`, unit: row.resolved.u, civ: row.resolved.civ, age: row.resolved.age, selectedTechs: selectedTechsOf(row.resolved), assumeHit: fighterUsesAssumeHit(row.resolved.F), fighter: row.resolved.F, rowIndex: i, count: sv.army?.[i]?.count ?? (Number(input[side].rows[i]?.qty) || 1), opponentHasBuildings }] : [];
    })),
    [sidePairs, input],
  );
  const vgSides = useMemo(
    () => sidePairs.flatMap(([side, sv]) => sv.rows.flatMap((row, i) =>
      row.resolved ? [{ rowKey: `${side}-${i}-${row.resolved.u.id}`, k: side, rowLabel: `${side.toUpperCase()}${i + 1} · ${row.resolved.u.zh}`, unitId: row.resolved.u.id, civ: row.resolved.civ, age: row.resolved.age, rof: row.resolved.S.rof, seconds: sim?.replay ? computeSim2dEngagedSeconds(sim.replay, side, i) : (fb?.contact[side][i]?.meleeUnitSeconds ?? 0) }] : [],
    )),
    [sidePairs, sim, fb],
  );
  const unitById = useMemo(
    () => Object.fromEntries([...a.rows, ...b.rows].flatMap((row) => (row.unit ? [[row.unit.id, row.unit]] : []))) as Record<number, Unit>,
    [a.rows, b.rows],
  );
  const standingDeltaVolleys = useMemo(() => (!sim && fb ? standingOpeningDelta(a.army!, b.army!, fb.contact) : 0), [sim, fb, a.army, b.army]);

  const toSimLines = (sv: MixedSideView) => sv.army!.map((row, i) => ({ fighter: row.fighter, count: row.count, trample: sv.rows[i]?.resolved?.trample, rangedSplash: sv.rows[i]?.resolved?.rangedSplash, passThrough: sv.rows[i]?.resolved?.passThrough }));
  const toContactLines = (sv: MixedSideView, side: 'a' | 'b') => toSimLines(sv).map((line, i) => ({ ...line, ...fb!.contact[side][i]! }));

  const title = duelOutcomeTitle(status, winner, winner === 'a' || winner === 'b' ? (civByEn(input[winner].civ)?.zh ?? input[winner].civ) : '', true);
  const capEditSide = outcome.fallbackNotice?.kind === 'over-unit-cap' ? (outcome.fallbackNotice.nb - outcome.fallbackNotice.limit > outcome.fallbackNotice.na - outcome.fallbackNotice.limit ? 'b' : 'a') : undefined;
  const aInfo = pickRangedInfo(a.army!, aArmyData, a), bInfo = pickRangedInfo(b.army!, bArmyData, b);
  const core = useCore();
  const { trees: treesRes } = useCoreTrees();
  const trees = treesRes.data;
  const auditCtx = useMemo(() => (core && trees ? makeSimContext(core.techs, trees) : null), [core, trees]);
  const aAuditOptions = useMemo<DuelAuditPickOption[]>(() => {
    const wholeSideTechIds = input.a.techs.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    return a.rows.flatMap((row, i) =>
      row.resolved ? [{ key: `a-${i}-${row.resolved.u.id}`, label: row.resolved.u.zh, qty: a.army?.[i]?.count, side: { uid: row.resolved.u.id, civ: row.resolved.civ, age: row.resolved.age, techIds: wholeSideTechIds, relics: row.resolved.relics } }] : [],
    );
  }, [a.rows, a.army, input.a.techs]);
  const bAuditOptions = useMemo<DuelAuditPickOption[]>(() => {
    const wholeSideTechIds = input.b.techs.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    return b.rows.flatMap((row, i) =>
      row.resolved ? [{ key: `b-${i}-${row.resolved.u.id}`, label: row.resolved.u.zh, qty: b.army?.[i]?.count, side: { uid: row.resolved.u.id, civ: row.resolved.civ, age: row.resolved.age, techIds: wholeSideTechIds, relics: row.resolved.relics } }] : [],
    );
  }, [b.rows, b.army, input.b.techs]);
  const hasModeledSplash = mixedDuelHasModeledSplash(a, b);
  const hasConfiguredBuildings = Boolean((input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0);
  const buildingTag = sim ? formatShareBuildingTag(sim.summary.a, sim.summary.b) : hasConfiguredBuildings ? '含阵地' : undefined;
  const shareNote = buildShareNote(outcome.engineKind, outcome.isCustomSeed, outcome.seed, friendlyFireOnAllies, hasModeledSplash, envView, outcome.fallbackNotice?.reason, buildingTag, sim ? sim.summary.stochasticRolls > 0 : undefined);
  const aDisTotal = aArmyData.total.dismountedAlive ?? 0, bDisTotal = bArmyData.total.dismountedAlive ?? 0;
  const winnerTotal = winner === 'a' ? aArmyData.total : winner === 'b' ? bArmyData.total : null;
  const bldgSideCount: 0 | 1 | 2 = (input.a.buildings?.length ?? 0) > 0 && (input.b.buildings?.length ?? 0) > 0 ? 2 : (input.a.buildings?.length ?? 0) > 0 || (input.b.buildings?.length ?? 0) > 0 ? 1 : 0;

  const garrisonEntries = useMemo<LedgerGarrisonEntry[]>(() => {
    const out: LedgerGarrisonEntry[] = [];
    const engineMode = outcome.engineKind === 'sim2d' ? 'sim2d' : outcome.engineKind === 'analytic-fallback' ? 'analytic' : 'static';
    for (const [side, sv] of sidePairs) {
      const bSums = sim?.summary[side].garrison ?? [];
      let simBIdx = 0;
      for (const bld of sv.buildings ?? []) {
        const buildingIndex = bld.slot ? simBIdx++ : bld.index;
        const posLabel = bld.input.pos === 'front' ? '阵前' : bld.input.pos === 'rear' ? '阵后' : '居中';
        for (const gr of bld.garrisonRows) {
          if (gr.isRelic || !gr.resolved || gr.count <= 0) continue;
          const u = gr.resolved.u;
          const garItems = collectDuelUnmodeled(
            [{ side, badge: side.toUpperCase(), unit: u, civ: gr.resolved.civ, age: gr.resolved.age, selectedTechs: selectedTechsOf(gr.resolved), count: gr.count, opponentHasBuildings: (input[side === 'a' ? 'b' : 'a'].buildings?.length ?? 0) > 0 }],
            { omitModeledMeleeTrample: true, omitModeledRangedSplash: true, omitModeledPassThrough: true },
          );
          const { modeled } = partitionDuelSpecialMechanisms(garItems, { engineMode, activeSim2dMechs: sim?.activeSim2dMechs });
          const mechs = modeled.flatMap((entry) =>
            entry.mechanisms.flatMap((m) =>
              m.sim2dMechId ? [{ mechId: m.sim2dMechId, label: modeledBasePillLabel(m, u), ...(m.techId !== undefined ? { techId: m.techId } : {}) }] : [],
            ),
          );
          if (mechs.length === 0) continue;
          const bg = bSums.find((x) => x.buildingIndex === buildingIndex && x.uid === u.id);
          out.push({
            side,
            name: u.zh,
            unit: u,
            count: gr.count,
            ejected: bg?.ejected ?? 0,
            buildingIndex,
            placementLabel: `${posLabel}${bld.building?.zh ?? '建筑'}`,
            mechs,
          });
        }
      }
    }
    return out;
  }, [sidePairs, sim, outcome.engineKind]);

  const riskAnchorLabel = useMemo(() => computeDuelRiskAnchor({ entries: unmodeledEntries, engineKind: outcome.engineKind, activeSim2dMechs: sim?.activeSim2dMechs, friendlyFireOnAllies, hasModeledSplash }), [unmodeledEntries, outcome.engineKind, sim?.activeSim2dMechs, friendlyFireOnAllies, hasModeledSplash]);
  const hasMixedStaticNotes = useMemo(() => hasMixedMechNotes(a, b), [a, b]);

  return (
    <section className="mix-result" ref={resultElRef} data-testid="mixed-result" aria-labelledby="mix-result-title">
      <DuelOutcomeHeader
        title={title} model={MIXED_ENGINE_MODEL_LABEL[outcome.engineKind]}
        tone={status === 'win' && (winner === 'a' || winner === 'b') ? winner : 'draw'} neutral={status !== 'win'}
        headingRef={headingRef} headingId="mix-result-title" onBackToConfig={() => onEdit()}
        riskAnchorLabel={riskAnchorLabel} onJumpToMechBox={jumpToDuelMechBox}
        durationText={<>{sim ? '含接近' : outcome.engineKind === 'analytic-fallback' ? '估算' : '静态对照'} <span className="num nw">{formatGameSeconds(duration)} 游戏秒</span></>}
        primaryMetric={
          status === 'win' && winnerTotal ? (
            <FinalMetric kind="group" {...winnerTotal} entities={hasConfiguredBuildings} />
          ) : (
            <><strong className="num nw">A 余 {aArmyData.total.alive} · B 余 {bArmyData.total.alive}</strong><small>{status === 'draw' ? '双方均无存活' : '停止时存活读数'}</small></>
          )
        }
        secondaryMetrics={sim ? (
          <DuelKeyTimePills
            firstFireAt={sim.summary.keyTimes.firstFireAt} meleeContactAt={sim.summary.keyTimes.meleeContactAt}
            extra={(aDisTotal > 0 || bDisTotal > 0) && <span>A {formatMixedDismountTag(aDisTotal)} · B {formatMixedDismountTag(bDisTotal)}</span>}
          />
        ) : undefined}
      />

      <DuelReplaySlot
        outcome={outcome} unitById={unitById} envView={envView} friendlyFireOnAllies={friendlyFireOnAllies}
        hasModeledSplash={hasModeledSplash} hasConfiguredBuildings={hasConfiguredBuildings} showPendingOverlay={showPendingOverlay}
        autoPlayNonce={autoPlayNonce} onRetrySeed={onRetrySeed} onResetSeed={onResetSeed} onRetrySim2d={onRetrySim2d} batch={batch} onSeekReady={onSeekReady}
        onEditConfig={() => onEdit(capEditSide)}
        editLabel={outcome.fallbackNotice?.kind === 'over-unit-cap' ? (hasConfiguredBuildings ? '修改建筑与驻军' : '修改混编配置') : undefined}
        mixed mixedEntityCounts={{ a: a.entityCounts, b: b.entityCounts }}
      />
      {status === 'disengaged' ? (
        <DisengagedNotice aName={aInfo.name} aRng={aInfo.rng} bName={bInfo.name} bRng={bInfo.rng} disengagedAt={sim ? (sim.kiteSummary.disengagedAt ?? duration) : (fb?.contact.kite?.disengagedAt ?? duration)} />
      ) : (status === 'timeout' || status === 'limit' || status === 'draw') ? (
        <p role="status">{status === 'draw' ? '本次交锋双方同时全灭。' : '下方显示停止时的存活数量。'}</p>
      ) : null}
      {sim ? (
        <Sim2dMixedSummary summary={sim.summary} kiteSummary={sim.kiteSummary} opening={sim.opening} a={toSimLines(a)} b={toSimLines(b)} />
      ) : (
        fb && <MixedContact value={fb.contact} status={fb.status} a={toContactLines(a, 'a')} b={toContactLines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />
      )}
      <DuelResultLower
        analysis={
          <>
            {(['a', 'b'] as const).map((side) => (
              <ArmyResult
                key={side} side={side} value={side === 'a' ? aArmyData : bArmyData} view={side === 'a' ? a : b} input={input}
                replay={sim?.replay} buildingsExcludedByFallback={outcome.engineKind !== 'sim2d' && hasConfiguredBuildings} formatUnitLabel={formatUnitLabel}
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
        between={
          <>
            <DuelMechanicsBox
              mixed
              group
              entries={unmodeledEntries}
              garrisonEntries={garrisonEntries}
              vgSides={vgSides}
              engineKind={outcome.engineKind}
              activeSim2dMechs={sim?.activeSim2dMechs}
              specialTelemetry={sim?.summary.specialTelemetry}
              simSummary={sim?.summary}
              fallbackLimit={outcome.fallbackNotice?.limit}
              fallbackReason={outcome.fallbackNotice?.reason}
              fallbackNotice={outcome.fallbackNotice}
              hasRamGarrison={Boolean(input.a.rows.some((r) => Boolean(r.garrison)) || input.b.rows.some((r) => Boolean(r.garrison)))}
              friendlyFireOnAllies={friendlyFireOnAllies}
              hasModeledSplash={hasModeledSplash}
              friendlyFireResult={sim ? buildMixedFriendlyFireResultView(sim.summary, a, b) : null}
              onRestoreFriendlyFire={onRestoreFriendlyFire}
              hasStaticNotes={hasMixedStaticNotes}
              staticNotes={<MixedMechNotes a={a} b={b} aTotal={aArmyData.total.initial} bTotal={bArmyData.total.initial} engineKind={outcome.engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />}
            />
            {radar && onRequestRadarScan && (
              <DuelRadarPanel
                mode="mix"
                engineKind={outcome.engineKind}
                summary={sim?.summary}
                bldgSideCount={bldgSideCount}
                radar={radar}
                onRequestScan={onRequestRadarScan}
              />
            )}
          </>
        }
        context={
          <>
            <BattleEnvResultBanner envView={envView} engineKind={outcome.engineKind} fallbackKind={outcome.fallbackNotice?.kind} />
            <div className="duel-context-actions-grid">
              <div className="duel-context-group">
                <h4 className="duel-context-subhead">图片与页面链接</h4>
                <ShareImage
                  title={`${sideRoleLabel(input.a)} 对 ${sideRoleLabel(input.b)}：${title}`} mode={outcome.engineKind}
                  stats={[
                    [shareDurationLabel(status, outcome.engineKind), `${formatGameSeconds(duration)} 游戏秒`],
                    ['A 存活', sim?.summary.a.buildings?.length ? formatShareSideWithBuildings(sim.summary.a) : formatShareMixedAlive(aArmyData.total.alive, aArmyData.total.initial, aDisTotal)],
                    ['B 存活', sim?.summary.b.buildings?.length ? formatShareSideWithBuildings(sim.summary.b) : formatShareMixedAlive(bArmyData.total.alive, bArmyData.total.initial, bDisTotal)],
                  ]}
                  note={shareNote}
                />
              </div>
              <div className="duel-context-group">
                <h4 className="duel-context-subhead">本次对局</h4>
                <div className="bar mix-result-actions">
                  <button type="button" onClick={() => onEdit()}><Icon name="arrow-left" />修改配置</button>
                  <button type="button" className="pri" onClick={onShare}><Icon name="copy" />复制结果分享链接</button>
                </div>
                <p className="note duel-context-note">结果分享链接按本次提交的配置重新计算，不保存历史战果。</p>
              </div>
            </div>
            {auditCtx && aAuditOptions.length > 0 && bAuditOptions.length > 0 && (
              <DuelAuditHandoffGroup
                ctx={auditCtx}
                configSig={outcome.configSig}
                aOptions={aAuditOptions}
                bOptions={bAuditOptions}
                env={{
                  mode: 'mix',
                  isMixed: true,
                  hasBuildings: hasConfiguredBuildings,
                  elevation: envView?.elevation ?? 'flat',
                  effectiveTerrain: envView?.effectiveTerrain ?? 'open',
                  effectiveStaggered: envView?.effectiveStaggered ?? 'none',
                  kiteA: Boolean(input.a.kite),
                  kiteB: Boolean(input.b.kite),
                  friendlyFireOff: hasModeledSplash && !friendlyFireOnAllies,
                }}
              />
            )}
            <MixedInputSnapshot outcome={outcome} input={input} a={a} b={b} envView={envView} hasModeledSplash={hasModeledSplash} friendlyFireOnAllies={friendlyFireOnAllies} formatUnitLabel={formatUnitLabel} />
          </>
        }
      />
    </section>
  );
}
