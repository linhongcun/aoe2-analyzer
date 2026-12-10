/**
 * issue 2016：混编对战结果区。
 * 消费配套快照 DuelResolvedOutcome；移除外层 replayKey（P1-1）；2D 回放上提至摘要之前；接入同源 ShareImage 并保留 mix-share。
 */
import { useMemo, type Ref, type RefObject } from 'react';
import { civByEn } from '../../../data';
import { FIGHT_CAP, FIGHT_TIME } from '../../../domain/contactFight';
import { fighterUsesAssumeHit } from '../../../domain/duel';
import { TEAM_BONUSES } from '../../../domain/effects';
import { formatHp } from '../../../domain/hpFormat';
import type { MixedDuelInput } from '../../../domain/mixedDuelParams';
import { MIXED_RULE_LABEL } from '../../../domain/mixedFight';
import { AGE_ZH } from '../../../domain/ratings';
import { parseRelicCount } from '../../../domain/relicParams';
import { SIM2D_MAX_PER_SIDE } from '../../../domain/sim2d/types';
import type { Unit } from '../../../domain/types';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import ShareImage from '../../../shared/ui/ShareImage';
import { NumWrappedText } from '../../../shared/ui/widgets';
import type { UseSim2dBatchController } from '../hooks/useSim2dEngine';
import { formatMixedDismountTag, formatMountedShort, formatShareMixedAlive } from '../logic/dismountFormat';
import { mixedSideCanKite, standingOpeningDelta } from '../logic/duelKiteView';
import { selectedTechsOf } from '../logic/duelSide';
import { mixedSideRelicMatchedUnits, type MixedSideView } from '../logic/mixedDuel';
import { computeSim2dEngagedSeconds, type DuelEngineKind, type DuelResolvedOutcome } from '../logic/sim2dAdapter';
import { BattleReplay } from './BattleReplay';
import { CONTACT_BOUNDARY, MixedContact, Sim2dMixedSummary, STOP_LABELS } from './ContactSummary';
import { buildShareNote } from './DuelResults';
import { DuelUnmodeledNotes } from './DuelUnmodeledNotes';
import { MixedMechNotes } from './IgnoreArmorNotes';
import { DisengagedNotice } from './KiteSummaryCard';
import '../mixed-rules.css';

interface ArmyTableData {
  readonly rows: readonly {
    readonly uid: number;
    readonly initial: number;
    readonly lost: number;
    readonly alive: number;
    readonly hp: number;
    readonly hasDismount?: boolean;
    readonly dismountedAlive?: number;
    readonly dismountedTotal?: number;
  }[];
  readonly total: {
    readonly initial: number;
    readonly lost: number;
    readonly alive: number;
    readonly hp: number;
    readonly dismountedAlive?: number;
    readonly dismountedTotal?: number;
  };
}

const ENGINE_PILL_LABEL: Record<DuelEngineKind, string> = {
  sim2d: '2D 逐单位仿真',
  'analytic-fallback': '快速解析引擎',
  'static-fallback': '静态对照回落',
};

export function MixedRules() {
  return (
    <aside className="mix-info mix-rules" aria-label="混编规则">
      <details>
        <summary className="mix-rules-summary">
          <span className="mix-rules-main">
            <Icon name="info" className="ic mix-rules-ic" />
            <strong className="mix-rules-title">{MIXED_RULE_LABEL}</strong>
            <span className="mix-rules-brief">
              单侧 {SIM2D_MAX_PER_SIDE} 人以内运行 2D 逐单位仿真，超限自动回落快速解析引擎
            </span>
          </span>
          <span className="mix-rules-toggle">
            <span className="mix-rules-more">查看完整规则</span>
            <span className="mix-rules-less">收起规则</span>
            <Icon name="chevron-down" className="ic mix-rules-chevron" />
          </span>
        </summary>
        <div className="mix-rules-body">
          <p>
            按行序配置双方阵型（每方 <span className="num nw">1–3 行</span>）。单侧合计不超过{' '}
            <span className="num nw">{SIM2D_MAX_PER_SIDE} 个单位</span>时运行确定性 2D 逐单位战场仿真（含碰撞挤压、攻击前摇、弹道飞行、目标分散与空间范围溅射/践踏/穿透）；超过上限（最多{' '}
            <span className="num nw">{FIGHT_CAP} 个单位</span>）时自动回落快速解析引擎。
          </p>
          <ul>
            <li>固定种子保证相同配置链接每次打开结果完全一致；可在回放区切换随机复试布阵或查看 10 局均值参照。</li>
            <li>沿用本站伤害类别、护甲、无视护甲、额外伤害减免、同型满额多弹丸、近战圆形践踏与远程溅射/直线穿透口径。</li>
            <li>达到 <span className="num nw">{FIGHT_TIME} 游戏秒</span>时限或双方拉扯脱离接战时停止，显示停止时的存活数量。</li>
            <li>{CONTACT_BOUNDARY}</li>
          </ul>
        </div>
      </details>
    </aside>
  );
}

export function MixedResult({
  outcome,
  input,
  a,
  b,
  showPendingOverlay,
  onRetrySeed,
  onResetSeed,
  batch,
  formatUnitLabel,
  resultElRef,
  headingRef,
  onEdit,
  onShare,
}: {
  outcome: DuelResolvedOutcome;
  input: MixedDuelInput;
  a: MixedSideView;
  b: MixedSideView;
  showPendingOverlay?: boolean;
  onRetrySeed?: () => void;
  onResetSeed?: () => void;
  batch?: UseSim2dBatchController;
  formatUnitLabel: (unit: Unit) => string;
  resultElRef?: Ref<HTMLElement>;
  headingRef: RefObject<HTMLHeadingElement>;
  onEdit: () => void;
  onShare: () => void;
}) {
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
                },
              ]
            : [],
        ),
      ),
    [a, b],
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
  const rangedInfo = (army: NonNullable<MixedSideView['army']>, armyData: ArmyTableData) => {
    const aliveRows = army.filter((_, i) => (armyData.rows[i]?.alive ?? 0) > 0);
    const r = aliveRows.find((row) => row.fighter.ranged) ?? aliveRows[0] ?? army.find((row) => row.fighter.ranged) ?? army[0]!;
    return { name: r.fighter.name, rng: r.fighter.rng };
  };
  const aInfo = rangedInfo(a.army!, aArmyData);
  const bInfo = rangedInfo(b.army!, bArmyData);
  const disengagedAt = sim ? (sim.kiteSummary.disengagedAt ?? duration) : (fb?.contact.kite?.disengagedAt ?? duration);
  const shareNote = buildShareNote(outcome.engineKind, outcome.isCustomSeed, outcome.seed);
  const shareTitle = `${civByEn(input.a.civ)?.zh ?? input.a.civ}混编 对 ${civByEn(input.b.civ)?.zh ?? input.b.civ}混编：${title}`;

  const aDisTotal = aArmyData.total.dismountedAlive ?? 0;
  const bDisTotal = bArmyData.total.dismountedAlive ?? 0;
  const winnerTotal = winner === 'a' ? aArmyData.total : winner === 'b' ? bArmyData.total : null;
  const winnerDis = winnerTotal?.dismountedAlive ?? 0;
  const showStopCounts = isDisengaged || (status === 'timeout' && (aDisTotal > 0 || bDisTotal > 0));

  return (
    <section className="mix-result" ref={resultElRef} data-testid="mixed-result" aria-labelledby="mix-result-title">
      <div className="mix-result-head">
        <div>
          <p className="mix-eyebrow">混编结果 · {MIXED_RULE_LABEL}</p>
          <h2 id="mix-result-title" ref={headingRef} tabIndex={-1}>
            {isDisengaged && <Icon name="info" />} {title}{' '}
            <span className={`duel-engine-pill ${outcome.engineKind === 'sim2d' ? 'is-sim2d' : 'is-fallback'}`} data-t="duel-engine-pill">
              {ENGINE_PILL_LABEL[outcome.engineKind]}
            </span>
            {status === 'win' && winnerTotal && winnerDis > 0 && (
              <small className="note">
                {' '}· 剩余 <span className="num nw">{winnerTotal.alive} / {winnerTotal.initial}</span>（
                <span className="num nw">{formatMixedDismountTag(winnerDis)}</span>）
              </small>
            )}
            {showStopCounts && (
              <small className="note">
                {' '}· A 剩余 <span className="num nw">{aArmyData.total.alive} / {aArmyData.total.initial}</span>
                {aDisTotal > 0 && <>（<span className="num nw">{formatMixedDismountTag(aDisTotal)}</span>）</>} · B 剩余{' '}
                <span className="num nw">{bArmyData.total.alive} / {bArmyData.total.initial}</span>
                {bDisTotal > 0 && <>（<span className="num nw">{formatMixedDismountTag(bDisTotal)}</span>）</>}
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
          {status === 'timeout' || status === 'limit'
            ? '下方显示停止时的存活数量。'
            : status === 'draw'
              ? '本次交锋双方同时全灭。'
              : '结果对应本次配置。'}
        </p>
      )}

      <MixedMechNotes a={a} b={b} aTotal={aArmyData.total.initial} bTotal={bArmyData.total.initial} />
      <DuelUnmodeledNotes
        mixed
        group
        entries={unmodeledEntries}
        vgSides={vgSides}
        engineKind={outcome.engineKind}
        activeSim2dMechs={sim?.activeSim2dMechs}
        specialTelemetry={sim?.summary.specialTelemetry}
        fallbackLimit={outcome.fallbackNotice?.limit}
      />

      {sim ? (
        <>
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
          <Sim2dMixedSummary summary={sim.summary} kiteSummary={sim.kiteSummary} opening={sim.opening} a={sim2dLines(a)} b={sim2dLines(b)} />
        </>
      ) : (
        <>
          {outcome.fallbackNotice && <BattleReplay fallback={outcome.fallbackNotice} />}
          {fb && <MixedContact value={fb.contact} status={fb.status} a={fbLines(a, 'a')} b={fbLines(b, 'b')} standingDeltaVolleys={standingDeltaVolleys} />}
        </>
      )}

      <ArmyResult side="a" value={aArmyData} view={a} input={input} formatUnitLabel={formatUnitLabel} />
      <ArmyResult side="b" value={bArmyData} view={b} input={input} formatUnitLabel={formatUnitLabel} />

      <ShareImage
        title={shareTitle}
        stats={[
          ['模拟用时', `${formatHp(duration)} 游戏秒`],
          ['A 存活', formatShareMixedAlive(aArmyData.total.alive, aArmyData.total.initial, aDisTotal)],
          ['B 存活', formatShareMixedAlive(bArmyData.total.alive, bArmyData.total.initial, bDisTotal)],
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

      <details className="mix-input-snapshot">
        <summary>本次输入与版本</summary>
        {(['a', 'b'] as const).map((key) => {
          const s = input[key], sideView = key === 'a' ? a : b;
          const showMode = mixedSideCanKite(sideView);
          const showRelics = mixedSideRelicMatchedUnits(s.civ, sideView.rows).length > 0;
          const ownTeamLabels = TEAM_BONUSES.filter(([teamCiv, , applies]) => teamCiv === s.civ && sideView.rows.some((r) => r.unit && applies(r.unit))).map(
            ([, label]) => `${label}（已自动计入）`,
          );
          return (
            <p key={key}>
              {key.toUpperCase()}：{civByEn(s.civ)?.zh ?? s.civ} / {AGE_ZH[+s.age]} / 科技：
              {s.techs.map((id) => sideView.techs.find((o) => String(o.t.id) === id)?.t.zh ?? id).join('、') || '无科技'}
              {ownTeamLabels.length > 0 && <> / 本方常驻团队加成：<NumWrappedText text={ownTeamLabels.join('、')} /></>}
              {showMode && <> / 作战模式：{s.kite === true ? '边走边射（拉扯）' : '站桩输出'}</>}
              {showRelics && <> / 驻守圣物：<span className="num nw">{parseRelicCount(s.relics)} 件</span></>}
              <br />
              单位与数量：
              {s.rows.map((r, i) => {
                const unit = sideView.rows[i]?.unit;
                return (
                  <span key={r.uid}>
                    {i > 0 && '；'}
                    {unit ? formatUnitLabel(unit) : ''} <span className="num nw">× {r.qty}</span>
                  </span>
                );
              })}
            </p>
          );
        })}
        <p>人数与顺序见上表；生命合计按每个存活个体实际生命相加。展示值四舍五入不影响逐击计算。</p>
        <p>规则：{MIXED_RULE_LABEL}（{input.rule}）。链接只保存配置，不回放历史战果；当前数据版本打开将自动计算。</p>
        <p className="mix-pin">固定数据标识：{input.data}</p>
      </details>
    </section>
  );
}

function ArmyResult({
  side,
  value,
  view,
  input,
  formatUnitLabel,
}: {
  side: 'a' | 'b';
  value: ArmyTableData;
  view: MixedSideView;
  input: MixedDuelInput;
  formatUnitLabel: (unit: Unit) => string;
}) {
  const totalDis = value.total.dismountedAlive ?? 0;
  const totalDisCount = value.total.dismountedTotal ?? 0;
  return (
    <section className="mix-army-result" aria-labelledby={`mix-${side}-result-title`}>
      <div className="mix-side-head">
        <h3 id={`mix-${side}-result-title`}>
          {side.toUpperCase()} 方 · {civByEn(input[side].civ)?.zh}
        </h3>
        <span className="mix-side-summary">
          <span className="num nw">剩余 {value.total.alive} / {value.total.initial}</span>
          {totalDis > 0 && (
            <>
              {' '}
              <span className="mix-dismount-pill" data-t={`mix-dismount-pill-${side}`}>
                {formatMixedDismountTag(totalDis)}
              </span>
            </>
          )}
        </span>
      </div>
      <table className="mix-results-table">
        <caption className="sr-only">{side.toUpperCase()} 方逐兵种损失及合计</caption>
        <thead>
          <tr>
            {['单位', '初始（个）', '阵亡（个）', '剩余（个）', '剩余总生命'].map((s) => (
              <th key={s} scope="col">{s}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {value.rows.map((r, i) => {
            const unit = view.rows[i]?.unit;
            const rDis = r.dismountedAlive ?? 0;
            const rDisTotal = r.dismountedTotal ?? 0;
            return (
              <tr key={r.uid}>
                <th scope="row">
                  <span className="mix-result-unit">
                    {unit && <UnitIcon u={unit} />}
                    <span>
                      {unit ? formatUnitLabel(unit) : ''}
                      {unit?.en && <small className="note">{unit.en}</small>}
                    </span>
                  </span>
                </th>
                <td data-label="初始（个）" className="num nw">{r.initial}</td>
                <td data-label="阵亡（个）">
                  <span className="num nw">{r.lost}</span>
                  {rDis > 0 && (
                    <>
                      {' '}
                      <span className="mix-cell-sub is-warn num nw">失马 {rDisTotal} 骑</span>
                    </>
                  )}
                </td>
                <td data-label="剩余（个）">
                  <span className="num nw">{r.alive}</span>
                  {rDis > 0 && (
                    <>
                      {' '}
                      <span className="mix-cell-sub is-good num nw">{formatMountedShort(r.alive, rDis)}</span>
                    </>
                  )}
                </td>
                <td data-label="剩余总生命" className="num nw">{formatHp(r.hp)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">本方合计</th>
            <td data-label="初始（个）" className="num nw">{value.total.initial}</td>
            <td data-label="阵亡（个）">
              <span className="num nw">{value.total.lost}</span>
              {totalDis > 0 && (
                <>
                  {' '}
                  <span className="mix-cell-sub is-warn num nw">失马 {totalDisCount} 骑</span>
                </>
              )}
            </td>
            <td data-label="剩余（个）">
              <span className="num nw">{value.total.alive}</span>
              {totalDis > 0 && (
                <>
                  {' '}
                  <span className="mix-cell-sub is-good num nw">{formatMixedDismountTag(totalDis)}</span>
                </>
              )}
            </td>
            <td data-label="剩余总生命" className="num nw">{formatHp(value.total.hp)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
