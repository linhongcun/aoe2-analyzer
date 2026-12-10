import { Fragment } from 'react';
import { clampBonusDamageResistance, evaluateBonusDamageReduction, evaluateIgnoreArmor, formatBdrSigned } from '../../../domain/damageCore';
import { damageByClass } from '../../../domain/duel';
import {
  estimateMixedTrampleExtraTargets,
  estimateTrampleExtraTargets,
  formatTrampleFixed,
  formatTramplePercent,
  formatTrampleRadius,
  type MeleeTrampleInfo,
} from '../../../domain/meleeTrample';
import type { Resolved } from '../logic/duelSide';
import type { MixedSideView } from '../logic/mixedDuel';
import type { DuelEngineKind } from '../logic/sim2dAdapter';
import { AoeDamagePhrase, AoeZeroTargetsSuffix, DuelRangedAoeNotes, hasMixedRangedAoe, MixedRangedAoeNotes } from './RangedAoeNotes';

const fmtNum = (value: number) => String(Number(value.toFixed(3)));

function ArmorList({ armors, suffix = '' }: { armors: readonly number[]; suffix?: string }) {
  if (!armors.length) return <>{suffix}</>;
  return (
    <>
      {armors.map((value, index) => (
        <span key={index}>
          {index > 0 && '、'}
          {index === armors.length - 1 && suffix ? (
            <span className="nw">
              <span className="num">{fmtNum(value)}</span>
              {suffix}
            </span>
          ) : (
            <span className="num nw">{fmtNum(value)}</span>
          )}
        </span>
      ))}
    </>
  );
}

const TramplePhrase = ({ trample }: { trample: MeleeTrampleInfo }) => (
  <AoeDamagePhrase fixed={trample.isFixedTrueDamage} damage={trample.damage} fmtFixed={formatTrampleFixed} fmtPct={formatTramplePercent} />
);

/** 单位 PK 结果区「无视护甲」「额外伤害减免」与「近战践踏」已计入说明行（1v1、N vs M、等资源、等采集时间共用）。 */
export function DuelMechNotes({
  a,
  b,
  group = false,
  na = 1,
  nb = 1,
  engineKind,
  friendlyFireOnAllies = true,
}: {
  a: Resolved;
  b: Resolved;
  group?: boolean;
  na?: number;
  nb?: number;
  engineKind?: DuelEngineKind;
  friendlyFireOnAllies?: boolean;
}) {
  const pairs = [
    ['A', a, b, nb],
    ['B', b, a, na],
  ] as const;
  const ignoreEntries = pairs.flatMap(([side, attacker, defender]) => {
    const evalRes = evaluateIgnoreArmor(attacker.F, defender.F);
    return evalRes.active ? [{ side, attacker, defender, evalRes, categories: evalRes.categories.join('、') }] : [];
  });
  const bdrEntries = pairs.flatMap(([side, defender, attacker]) => {
    const evalRes = evaluateBonusDamageReduction(damageByClass(attacker.F, defender.F));
    return evalRes.netPositive
      ? [{ side, defender, attacker, evalRes, categories: evalRes.reducedRows.map((row) => row.category).join('、') }]
      : [];
  });
  const trampleEntries = pairs.flatMap(([side, attacker, defender, enemyCount]) =>
    attacker.trample ? [{ side, attacker, defender, trample: attacker.trample, enemyCount }] : [],
  );
  if (!ignoreEntries.length && !bdrEntries.length && !trampleEntries.length && !a.rangedSplash && !b.rangedSplash && !a.passThrough && !b.passThrough)
    return null;
  return (
    <div className="duel-mech-notes">
      {ignoreEntries.map(({ side, attacker, defender, evalRes, categories }) => (
        <p className="note" key={`ia-${side}`} data-t={`ignore-armor-note-${side.toLowerCase()}`}>
          {side} · {attacker.u.zh}无视护甲
          {evalRes.resisted
            ? `，但${defender.u.zh}抵抗无视护甲：每击照常扣${categories}护甲（`
            : `${attacker.ignoreArmorTech ? `（来自${attacker.ignoreArmorTech}）` : ''}：每击不扣${defender.u.zh}的${categories}护甲（`}
          <ArmorList armors={evalRes.armors} suffix="）。" />
        </p>
      ))}
      {bdrEntries.map(({ side, defender, attacker, evalRes, categories }) => (
        <p className="note" key={`bdr-${side}`} data-t={`bdr-note-${side.toLowerCase()}`}>
          {side} · {defender.u.zh}额外伤害减免 <span className="num nw">{formatBdrSigned(evalRes.rate)}</span>：受{attacker.u.zh}的{categories}
          {evalRes.reducedRows.length > 1 ? '额外伤害合计由 ' : '额外伤害由 '}
          <span className="num nw">{fmtNum(evalRes.rawBonusSum)}</span> 降至 <span className="num nw">{fmtNum(evalRes.reducedBonusSum)}</span>。
        </p>
      ))}
      {trampleEntries.map(({ side, attacker, defender, trample, enemyCount }) => {
        const radiusStr = formatTrampleRadius(trample.radius);
        const dataT = `trample-note-${side.toLowerCase()}`;
        if (!group || enemyCount <= 1) {
          return (
            <p className="note" key={`trample-${side}`} data-t={dataT}>
              {side} · {attacker.u.zh}具备近战践踏（{trample.sourceLabel}，半径 <span className="num nw">{radiusStr} 格、</span>
              <TramplePhrase trample={trample} />
              ）：
              <AoeZeroTargetsSuffix isOneVOne={!group} noun="无相邻副目标" />
              {!group ? '近战践踏不触发；切至群战或混编可查看践踏效果。' : '本场不触发践踏副伤。'}
            </p>
          );
        }
        const k = estimateTrampleExtraTargets(trample.radius, defender.F.contact?.radiusX, defender.F.contact?.radiusY, enemyCount);
        return (
          <p className="note" key={`trample-${side}`} data-t={dataT}>
            {side} · {attacker.u.zh}近战践踏（{trample.sourceLabel}）：半径 <span className="num nw">{radiusStr} 格，</span>
            {trample.isFixedTrueDamage ? (
              <>
                对副目标固定造成 <span className="num nw">{formatTrampleFixed(trample.damage)} 点</span>无视护甲伤害
              </>
            ) : (
              <>
                按 <span className="num nw">{formatTramplePercent(trample.damage)}%</span> 比例伤及副目标
              </>
            )}
            ，单刀估计波及最多 <span className="num nw">{k} 名</span>相邻敌军（分散扣血，不叠砸排头，不叠加到主目标）。
          </p>
        );
      })}
      <DuelRangedAoeNotes a={a} b={b} group={group} na={na} nb={nb} engineKind={engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />
    </div>
  );
}

function labeledFighters(prefix: string, view: MixedSideView) {
  return view.rows.flatMap((row, i) => (row.resolved ? [{ label: `${prefix}${i + 1} ${row.resolved.u.zh}`, fighter: row.resolved.F }] : []));
}

function buildMixedIgnoreArmorNote(a: MixedSideView, b: MixedSideView): string | null {
  const clauses: string[] = [];
  for (const [atkPrefix, atkView, defPrefix, defView] of [
    ['A', a, 'B', b],
    ['B', b, 'A', a],
  ] as const) {
    const defRows = labeledFighters(defPrefix, defView);
    if (!defRows.length) continue;
    for (const [i, row] of atkView.rows.entries()) {
      const atkResolved = row.resolved;
      if (!atkResolved) continue;
      const atkLabel = `${atkPrefix}${i + 1} ${atkResolved.u.zh}`;
      const appliedTargets: string[] = [];
      const resistedTargets: string[] = [];
      const categorySet = new Set<'近战' | '穿刺'>();
      for (const target of defRows) {
        const evalRes = evaluateIgnoreArmor(atkResolved.F, target.fighter);
        if (!evalRes.active) continue;
        evalRes.categories.forEach((cat) => categorySet.add(cat));
        if (evalRes.applied) appliedTargets.push(target.label);
        else if (evalRes.resisted) resistedTargets.push(target.label);
      }
      if (!appliedTargets.length && !resistedTargets.length) continue;
      const categories = (['近战', '穿刺'] as const).filter((cat) => categorySet.has(cat)).join('、');
      if (appliedTargets.length) {
        const base = `${atkLabel} 打 ${appliedTargets.join('、')} 时不扣${categories}护甲`;
        clauses.push(resistedTargets.length ? `${base}；${resistedTargets.join('、')} 抵抗无视护甲，照常扣甲` : base);
      } else {
        clauses.push(`${atkLabel} 的无视护甲对本场目标无效（${resistedTargets.join('、')} 抵抗无视护甲），照常扣甲`);
      }
    }
  }
  return clauses.length ? `无视护甲：${clauses.join('；')}。` : null;
}

interface MixedBdrGroup {
  defenders: { label: string; rate: number }[];
  attackers: string[];
}

function buildMixedBdrGroups(a: MixedSideView, b: MixedSideView): MixedBdrGroup[] {
  const groups: MixedBdrGroup[] = [];
  for (const [defPrefix, defView, atkPrefix, atkView] of [
    ['A', a, 'B', b],
    ['B', b, 'A', a],
  ] as const) {
    const atkRows = labeledFighters(atkPrefix, atkView);
    if (!atkRows.length) continue;
    const byAtkKey = new Map<string, MixedBdrGroup>();
    for (const [i, row] of defView.rows.entries()) {
      const defResolved = row.resolved;
      if (!defResolved) continue;
      const rate = clampBonusDamageResistance(defResolved.F.bonusDamageResistance);
      if (rate <= 0) continue;
      const matchedAttackers = atkRows
        .filter((atk) => evaluateBonusDamageReduction(damageByClass(atk.fighter, defResolved.F)).netPositive)
        .map((atk) => atk.label);
      if (!matchedAttackers.length) continue;
      const atkKey = matchedAttackers.join('、');
      const defender = { label: `${defPrefix}${i + 1} ${defResolved.u.zh}`, rate };
      const existing = byAtkKey.get(atkKey);
      if (existing) existing.defenders.push(defender);
      else {
        const next: MixedBdrGroup = { defenders: [defender], attackers: matchedAttackers };
        byAtkKey.set(atkKey, next);
        groups.push(next);
      }
    }
  }
  return groups;
}

/** 混编结果区「无视护甲」「额外伤害减免」与「近战践踏」已计入说明行。 */
export function MixedMechNotes({
  a,
  b,
  aTotal,
  bTotal,
  engineKind,
  friendlyFireOnAllies = true,
}: {
  a: MixedSideView;
  b: MixedSideView;
  aTotal: number;
  bTotal: number;
  engineKind?: DuelEngineKind;
  friendlyFireOnAllies?: boolean;
}) {
  const ignoreArmorNote = buildMixedIgnoreArmorNote(a, b);
  const bdrGroups = buildMixedBdrGroups(a, b);
  const trampleRows = (
    [
      ['A', a, b, bTotal],
      ['B', b, a, aTotal],
    ] as const
  ).flatMap(([prefix, atkView, defView, enemyTotal]) => {
    const enemyRadii = defView.rows.flatMap((row) => (row.resolved ? [{ rx: row.resolved.F.contact?.radiusX, ry: row.resolved.F.contact?.radiusY }] : []));
    return atkView.rows.flatMap((row, rowIndex) =>
      row.resolved?.trample
        ? [
            {
              side: prefix.toLowerCase(),
              rowIndex,
              rowLabel: `${prefix}${rowIndex + 1} ${row.resolved.u.zh}`,
              trample: row.resolved.trample,
              enemyTotal,
              k: estimateMixedTrampleExtraTargets(row.resolved.trample.radius, enemyRadii, enemyTotal),
            },
          ]
        : [],
    );
  });

  if (!ignoreArmorNote && !bdrGroups.length && !trampleRows.length && !hasMixedRangedAoe(a, b)) return null;
  return (
    <div className="mix-mech-notes">
      {ignoreArmorNote && (
        <p className="note" data-t="mixed-ignore-armor-note">
          {ignoreArmorNote}
        </p>
      )}
      {bdrGroups.length > 0 && (
        <p className="note" data-t="mixed-bdr-note">
          额外伤害减免：
          {bdrGroups.map((group, gi) => (
            <Fragment key={gi}>
              {gi > 0 && '；'}
              {group.defenders.map((def, di) => (
                <Fragment key={def.label}>
                  {def.label}（
                  <span className="nw">
                    <span className="num">{formatBdrSigned(def.rate)}</span>
                    {di < group.defenders.length - 1 ? '）、' : '）'}
                  </span>
                </Fragment>
              ))}
              受 {group.attackers.join('、')} 克制时额外伤害已折减
            </Fragment>
          ))}
          。
        </p>
      )}
      {trampleRows.map(({ side, rowIndex, rowLabel, trample, enemyTotal, k }) => {
        const radiusStr = formatTrampleRadius(trample.radius);
        return (
          <p className="note" key={`mix-trample-${side}-${rowIndex}`} data-t="mixed-trample-note" data-side={side} data-row={rowIndex}>
            {enemyTotal <= 1 ? (
              <>
                近战践踏：{rowLabel}（{trample.sourceLabel}，半径 <span className="num nw">{radiusStr} 格、</span>
                <TramplePhrase trample={trample} />
                ）；
                <AoeZeroTargetsSuffix isOneVOne={false} noun="" />
                本场不触发践踏副伤。
              </>
            ) : (
              <>
                近战践踏：{rowLabel}（{trample.sourceLabel}），半径 <span className="num nw">{radiusStr} 格、</span>
                {trample.isFixedTrueDamage ? (
                  <>
                    对副目标固定造成 <span className="num nw">{formatTrampleFixed(trample.damage)} 点</span>无视护甲伤害
                  </>
                ) : (
                  <>
                    按 <span className="num nw">{formatTramplePercent(trample.damage)}%</span> 比例伤及副目标
                  </>
                )}
                ，单刀估计波及最多 <span className="num nw">{k} 名</span>
                敌军；同排优先分散扣血（不叠砸排头），前排不足时仅顺延至半径内后排
                {trample.isFixedTrueDamage ? '。' : '，各副目标按自身护甲独立结算。'}
              </>
            )}
          </p>
        );
      })}
      <MixedRangedAoeNotes a={a} b={b} aTotal={aTotal} bTotal={bTotal} engineKind={engineKind} friendlyFireOnAllies={friendlyFireOnAllies} />
    </div>
  );
}
