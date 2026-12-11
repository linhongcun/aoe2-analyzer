/**
 * issue 2016：混编对战结果区。
 * 消费配套快照 DuelResolvedOutcome；移除外层 replayKey（P1-1）；2D 回放上提至摘要之前；接入同源 ShareImage 并保留 mix-share。
 */
import { useMemo, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import type { Unit } from '../../../domain/types';
import { Icon } from '../../../shared/ui/Icon';
import ShareImage from '../../../shared/ui/ShareImage';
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
import { BattleEnvResultBanner } from './BattleEnvResultBanner';
import { BattleReplay } from './BattleReplay';
import { MixedContact, Sim2dMixedSummary, STOP_LABELS } from './ContactSummary';
import { buildShareNote } from './DuelResults';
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
  'analytic-fallback': '快速解析引擎',
  'static-fallback': '静态对照回落',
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
  onEdit: () => void;
  onShare: () => void;
}

export function MixedResult(props: MixedResultProps) {
  const { outcome, resultElRef, headingRef, onRetrySim2d, onEdit, onShare } = props;
  if (!outcome.sim2d && (!outcome.mixedFallback || outcome.mixedFallback.status === 'error')) {
    return (
      <MixedStaticBuildingFallback
        outcome={outcome}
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

  const title =
    status === 'win' && (winner === 'a' || winner === 'b')
      ? `${winner.toUpperCase()} 方在此规则下获胜`
      : status === 'draw'
        ? '双方同刻全部阵亡'
        : STOP_LABELS[status as keyof typeof STOP_LABELS];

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
                  seconds: sim ? computeSim2dEngagedSeconds(sim.replay, side, i) : (fb?.contact[side][i]?.meleeUnitSeconds ?? 0),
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
  const showStopCounts = isDisengaged || (status === 'timeout' && (aDisTotal > 0 || bDisTotal > 0));

  return (
    <section className="mix-result" ref={resultElRef} data-testid="mixed-result" aria-labelledby="mix-result-title">
      <div className="mix-result-head">
        <div>
          <p className={`mix-eyebrow${outcome.engineKind !== 'sim2d' ? ' is-fallback' : ''}`} data-t="mix-result-eyebrow">
            {eyebrowText}
          </p>
          <h2 id="mix-result-title" ref={headingRef} tabIndex={-1}>
            {isDisengaged && <Icon name="info" />} {title}{' '}
            <span className={`duel-engine-pill ${outcome.engineKind === 'sim2d' ? 'is-sim2d' : 'is-fallback'}`} data-t="duel-engine-pill">
              {ENGINE_PILL_LABEL[outcome.engineKind]}
            </span>
            {status === 'win' && winnerTotal && winnerDis > 0 && (
              <small className="note">
                {' '}
                · 剩余{' '}
                <span className="num nw">
                  {winnerTotal.alive} / {winnerTotal.initial}
                </span>
                （<span className="num nw">{formatMixedDismountTag(winnerDis)}</span>）
              </small>
            )}
            {showStopCounts && (
              <small className="note">
                {' '}
                · A 剩余{' '}
                <span className="num nw">
                  {aArmyData.total.alive} / {aArmyData.total.initial}
                </span>
                {aDisTotal > 0 && (
                  <>
                    （<span className="num nw">{formatMixedDismountTag(aDisTotal)}</span>）
                  </>
                )}{' '}
                · B 剩余{' '}
                <span className="num nw">
                  {bArmyData.total.alive} / {bArmyData.total.initial}
                </span>
                {bDisTotal > 0 && (
                  <>
                    （<span className="num nw">{formatMixedDismountTag(bDisTotal)}</span>）
                  </>
                )}
              </small>
            )}
          </h2>
        </div>
        <span className="tag num nw">用时 {formatHp(duration)} 游戏秒</span>
      </div>

      {isDisengaged ? (
        <DisengagedNotice aName={aInfo.name} aRng={aInfo.rng} bName={bInfo.name} bRng={bInfo.rng} disengagedAt={disengagedAt} />
      ) : (
        <p role="status">
          {status === 'timeout' || status === 'limit' ? '下方显示停止时的存活数量。' : status === 'draw' ? '本次交锋双方同时全灭。' : '结果对应本次配置。'}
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
          <BattleEnvResultBanner envView={envView} />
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
          />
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
            <BattleReplay fallback={outcome.fallbackNotice} envView={envView} hasConfiguredBuildings={hasConfiguredBuildings} onRetry={onRetrySim2d} />
          )}
          {fb && <MixedContact value={fb.contact} status={fb.status} a={fbLines(a, 'a')} b={fbLines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />}
        </>
      )}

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

      <ShareImage
        title={shareTitle}
        stats={[
          ['模拟用时', `${formatHp(duration)} 游戏秒`],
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

      <div className="bar mix-result-actions">
        <button type="button" onClick={onEdit}>
          <Icon name="arrow-left" />
          修改配置
        </button>
        <button type="button" className="pri" onClick={onShare}>
          <Icon name="copy" />
          复制混编链接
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
    </section>
  );
}
