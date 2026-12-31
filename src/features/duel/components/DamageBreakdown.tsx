import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { CostDiscount } from '../../../domain/costDiscount';
import { damageBreakdown, damageSources } from '../../../domain/damageBreakdown';
import { formatBdrMultiplier, formatBdrSigned, hasIgnoreArmor, type DamageRow } from '../../../domain/damageCore';
import { fighterUsesAssumeHit, NO_NORMAL_ATTACK_REASON, type Fighter } from '../../../domain/duel';
import { formatTrampleFixed, formatTramplePercent, formatTrampleRadius, type MeleeTrampleInfo } from '../../../domain/meleeTrample';
import { formatRangedAoeFixed, formatRangedAoePercent, formatRangedAoeRadius, type PassThroughInfo, type RangedSplashInfo, type TechAccBoostInfo } from '../../../domain/rangedAoe';
import { fighterHasMultiVolley } from '../../../domain/secondaryProjectileModel';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CostView } from '../../../shared/ui/art';
import { PkCost } from './PkCost';

interface Side {
  u: Unit; civ: string; age: number; sel: Set<number>; F: Fighter; disc: CostDiscount;
  training: { price: { cost: CostDiscount['cost'] } };
  trample?: MeleeTrampleInfo; rangedSplash?: RangedSplashInfo; passThrough?: PassThroughInfo; accBoosts?: readonly TechAccBoostInfo[]; relics?: number;
}
const n = (v: number) => Number(v.toFixed(3));
const fmtAcc = (v: number) => String(Number(v.toFixed(1)));
const round3 = (v: number) => Number(v.toFixed(3));
const SOURCE_LABEL_TOKEN_RE = /(\d+\s*件|[+-]?\d+(?:\.\d+)?%|\+\d+)([）)]+[，：；。、]*)?/g;

export function formatSourceLabel(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(SOURCE_LABEL_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) nodes.push(text.slice(lastIndex, index));
    nodes.push(
      match[2]
        ? <span className="nw" key={index}><span className="num">{match[1]!}</span>{match[2]}</span>
        : <span className="num nw" key={index}>{match[1]!}</span>,
    );
    lastIndex = index + match[0].length;
  }
  if (!nodes.length) return text;
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

const SecondaryAoeNote = ({
  dataT, title, source, radiusText, fixed, damageText, expectedSecondary,
}: {
  dataT: string; title: string; source: string; radiusText: string; fixed: boolean; damageText: string; expectedSecondary: number;
}) => (
  <p className="note" data-t={dataT}>
    {title}（来源：{source}，半径 <span className="nw"><span className="num">{radiusText}</span>）：</span>
    {fixed
      ? <>群战中对每个波及副目标固定造成 <span className="num nw">{damageText}</span>无视护甲伤害（不叠加到主目标；<span className="num nw">1v1</span> 无副目标不触发）。</>
      : <>群战中对每个波及副目标造成 <span className="num nw">{damageText}</span> 比例伤害（对当前对手约 <span className="nw"><span className="num">{expectedSecondary} 点</span>，</span>不叠加到主目标；<span className="num nw">1v1</span> 无副目标不触发）。</>}
  </p>
);

function DamageClassRows({ rows, dataPrefix }: { rows: DamageRow[]; dataPrefix: string }) {
  return (
    <>
      {rows.map((row) => (
        <li key={row.category} data-t={`${dataPrefix}-${row.category}`}>
          {row.category}：<span className="nw">攻击 <b className="num">{n(row.attack)}</b></span>，<span className="nw">目标护甲 <b className="num">{n(row.armor)}</b></span>
          {row.ignored && <span className="nw">（已无视）</span>}
          {row.bonusDamageReduction !== undefined && row.rawDamage !== undefined && (
            <>
              {Math.abs(row.rawDamage - row.attack) > 1e-9 && <>，<span className="nw">减免前 <b className="num">{n(row.rawDamage)}</b></span></>}
              ，<span className="nw">额外伤害 <span className="num">{formatBdrSigned(row.bonusDamageReduction)}</span></span>
            </>
          )}
          ，<span className="nw">伤害 <b className="num">{n(row.damage)}</b></span>
        </li>
      ))}
    </>
  );
}

function DamageClassTable({ rows, ariaLabel, dataT }: { rows: DamageRow[]; ariaLabel: string; dataT: string }) {
  return (
    <table className="stat damage-class-table" data-t={dataT} aria-label={ariaLabel}>
      <thead>
        <tr><th>类别</th><th>攻击</th><th>目标护甲</th><th>伤害</th></tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.category} data-t={`${dataT}-row-${row.category}`}>
            <th scope="row">{row.category}{row.ignored ? '（已无视）' : ''}</th>
            <td className="num nw">{n(row.attack)}</td>
            <td className="num nw">{n(row.armor)}</td>
            <td className="num nw">{n(row.damage)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VolleyDamageSections({ side, attacker, d }: { side: string; attacker: Side; d: Extract<ReturnType<typeof damageBreakdown>, { canAttack: true }> }) {
  const sec = d.secondary!;
  const showApprox =
    Math.abs(round3(d.primaryTotal) + round3(sec.total) - round3(d.total)) > 1e-9 ||
    Math.abs(round3(d.primaryExpected) + round3(sec.expected) - round3(d.expected)) > 1e-9;
  return (
    <div className="damage-volley" data-t={`damage-volley-${side}`}>
      <section className="damage-volley-section" aria-label={`${side} 主弹`}>
        <h4>
          主弹 <span className="nw"><span className="num">{d.projectiles}</span> 枚 · 命中 <span className="num">{fmtAcc(d.primaryAcc * 100)}%</span></span>
        </h4>
        <DamageClassTable rows={d.rows} ariaLabel={`${side} 主弹分类伤害`} dataT={`damage-main-rows-${side}`} />
        <p>分类小计 <b className="num nw">{n(d.subtotal)}</b></p>
        {d.minimum > 0 && <p>最低补足 <b className="num nw">+{n(d.minimum)}</b></p>}
        <p>单枚 <b className="num nw">{n(d.perProjectile)}</b> 点</p>
        <p>主弹合计 <b className="num nw">{n(d.primaryTotal)}</b> 点</p>
      </section>
      <section className="damage-volley-section" aria-label={`${side} 独立副弹丸`}>
        <h4>
          独立副弹丸 <span className="nw"><span className="num">{sec.count}</span> 枚 · 命中 <span className="num">{fmtAcc(sec.acc * 100)}%</span></span>
        </h4>
        <DamageClassTable rows={sec.rows} ariaLabel={`${side} 独立副弹丸分类伤害`} dataT={`damage-secondary-rows-${side}`} />
        <p>分类小计 <b className="num nw">{n(sec.subtotal)}</b></p>
        {sec.minimum > 0 && <p>最低补足 <b className="num nw">+{n(sec.minimum)}</b></p>}
        <p>单枚 <b className="num nw">{n(sec.single)}</b> 点</p>
        <p>副弹合计 <b className="num nw">{sec.count}</b> × <b className="num nw">{n(sec.single)}</b> = <b className="num nw">{n(sec.total)}</b> 点</p>
        <p>期望 <b className="num nw">{n(sec.expected)}</b> 点</p>
      </section>
      <div className="damage-volley-summary" data-t={`damage-volley-summary-${side}`}>
        <p>
          全中每轮：<span className="nw">主弹 <b className="num">{n(d.primaryTotal)}</b> 点</span>{' '}
          <span className="nw">+ 副弹 <b className="num">{n(sec.total)}</b> 点</span>{' '}
          <span className="nw">= {showApprox ? '约 ' : ''}<b className="num" data-t={`damage-total-${side}`}>{n(d.total)}</b> 点</span>
        </p>
        <p>
          期望每轮：<span className="nw">主弹 <b className="num">{n(d.primaryExpected)}</b> 点</span>{' '}
          <span className="nw">+ 副弹 <b className="num">{n(sec.expected)}</b> 点</span>{' '}
          <span className="nw">= {showApprox ? '约 ' : ''}<b className="num" data-t={`damage-expected-${side}`}>{n(d.expected)}</b> 点</span>
        </p>
        {showApprox && <p className="note">显示值已取整，合计按原值计算。</p>}
        {sec.isBurstSequential && (
          <p className="note" data-t={`damage-cycle-note-${side}`}>
            实效周期 <span className="num nw">{n(sec.effectiveCycleRof)}</span> 秒，含基础间隔 <span className="num nw">{n(attacker.F.rof)}</span> 秒和{' '}
            <span className="num nw">{sec.count}</span> 支副箭的连射耗时。
          </p>
        )}
      </div>
    </div>
  );
}

function AccuracyGainNotes({ side, attacker, d }: { side: string; attacker: Side; d: Extract<ReturnType<typeof damageBreakdown>, { canAttack: true }> }) {
  const sec = d.secondary;
  const boosts = attacker.accBoosts ?? [];
  if (!boosts.length && !(sec?.hasIndependentAcc && attacker.sel.has(1069) && !attacker.sel.has(437))) return null;
  return (
    <>
      {boosts.map((boost) => {
        if (!(boost.to > boost.from)) return null;
        const secAccAfter = sec?.acc ?? 0;
        const secAccBefore = sec ? (sec.hasIndependentAcc || boost.to <= 0 ? sec.acc : sec.acc * (boost.from / boost.to)) : 0;
        const beforeExp = d.primaryTotal * (boost.from / 100) + (sec ? sec.total * secAccBefore : 0);
        const afterExp = d.primaryTotal * (boost.to / 100) + (sec ? sec.total * secAccAfter : 0);
        const delta = afterExp - beforeExp;
        if (delta <= 1e-9) return null;
        return (
          <section className="damage-acc-gain" key={boost.techId} data-t={`damage-acc-boost-sec-${side}`} aria-label={`${boost.techZh}的命中收益`}>
            <h4>{boost.techZh}的命中收益</h4>
            <p>
              研究前：主弹 <span className="num nw">{fmtAcc(boost.from)}%</span>
              {sec ? <>，副弹 <span className="num nw">{fmtAcc(secAccBefore * 100)}%</span></> : null}
              ，每轮期望 <span className="num nw">{n(beforeExp)}</span> 点。
            </p>
            <p>
              研究后：主弹 <span className="num nw">{fmtAcc(boost.to)}%</span>
              {sec ? <>，副弹 <span className="num nw">{fmtAcc(secAccAfter * 100)}%</span></> : null}
              ，每轮期望 <span className="num nw">{n(afterExp)}</span> 点。
            </p>
            {sec && <p>{sec.hasIndependentAcc ? <>副弹命中率保持 <span className="num nw">{fmtAcc(sec.acc * 100)}%</span>。</> : '副弹沿用主弹命中率。'}</p>}
            <p>每轮期望增加 <span className="nw"><span className="num">{delta.toFixed(2)}</span> 点。</span></p>
          </section>
        );
      })}
      {sec?.hasIndependentAcc && attacker.sel.has(1069) && !attacker.sel.has(437) && (
        <p className="note" data-t={`damage-sec-thumb-note-${side}`}>弩箭匣的副弹独立判定命中，不受扳指影响。</p>
      )}
    </>
  );
}

export function DamageBreakdown({ ctx, a, b }: { ctx: SimContext; a: Side; b: Side }) {
  const multiVolley = fighterHasMultiVolley(a.F) || fighterHasMultiVolley(b.F);
  return (
    <details className="damage-breakdown" data-t="damage-breakdown">
      <summary>{multiVolley ? '查看每轮伤害与加成来源' : '查看逐击伤害与加成来源'}</summary>
      <p className="note">
        各类攻击扣除同类护甲后相加，负攻击可扣减伤害。主弹和独立副弹丸分开扣甲，每枚至少造成 <span className="nw"><span className="num">1</span> 点伤害。</span>期望伤害按各自命中率加总。同型满额弹丸先算单发，再乘发数。常规近战圆形践踏、远程溅射与直线穿透的副目标伤害只在群战与混编交战中结算，不叠加到主目标；独立副弹丸不乘高地倍率。
      </p>
      <div className="damage-breakdown-grid">
      {([['A', a, b], ['B', b, a]] as const).map(([side, attacker, defender]) => {
        const d = damageBreakdown(attacker.F, defender.F);
        const trace = damageSources(ctx, attacker.u, attacker.civ, attacker.age, attacker.sel, new Set(), attacker.relics ?? 0);
        const splashBoost = attacker.rangedSplash?.accBoost;
        const accBoost = splashBoost ?? attacker.passThrough?.accBoost;
        const civZh = civByEn(attacker.civ)?.zh ?? attacker.civ;
        return (
          <section key={side} aria-label={`${side} 伤害拆解`}>
            <h3 className="damage-heading">{side} · {attacker.u.zh} 攻击 {defender.u.zh}</h3>
            {d.canAttack ? (
              <>
                {d.secondary ? (
                  <VolleyDamageSections side={side} attacker={attacker} d={d} />
                ) : (
                  <>
                    <ul className="damage-classes" data-t={`damage-main-rows-${side}`}>
                      <DamageClassRows rows={d.rows} dataPrefix={`damage-main-row-${side}`} />
                    </ul>
                    {d.projectiles > 1 && <p className="note" data-t={`damage-proj-note-${side}`}>以上为单发伤害明细；每轮发出 <span className="num nw">{d.projectiles} 发</span>同型满额弹丸，单发保底 <span className="num nw">1</span> 伤害后再乘以发数。</p>}
                    {d.minimum > 0 && <p>{d.projectiles > 1 ? '单发最低伤害补足：' : '最低伤害补足：'}<b className="nw">+{n(d.minimum)}</b></p>}
                    <p>
                      每击伤害：
                      {d.projectiles > 1 ? (
                        <>
                          <span data-t={`damage-multi-proj-${side}`}><span className="nw">单发 <b className="num">{n(d.perProjectile)}</b></span> <span className="nw">× <b className="num">{d.projectiles}</b> 发</span> </span>
                          <span className="nw">= <b className="num" data-t={`damage-total-${side}`}>{n(d.total)}</b></span>
                        </>
                      ) : <b className="nw" data-t={`damage-total-${side}`}>{n(d.total)}</b>}
                      ；<span className="nw">期望每击：<b className="num">{n(d.expected)}</b></span>
                      {fighterUsesAssumeHit(attacker.F) && <>（按每击命中主目标估算，目录准确度 <span className="nw"><span className="num">0%</span>）</span></>}
                    </p>
                  </>
                )}
                {d.ignoreArmor.applied && <p className="note" data-t={`damage-ignore-armor-${side}`}>本击无视目标的{d.ignoreArmor.categories.join('、')}护甲；其他类别护甲照扣。</p>}
                {d.ignoreArmor.resisted && <p className="note" data-t={`damage-ignore-armor-${side}`}>目标抵抗无视护甲，本击照常扣{d.ignoreArmor.categories.join('、')}护甲。</p>}
                {d.bonusDamageReduction.active && (
                  <p className="note" data-t={`damage-bdr-${side}`}>
                    目标自带额外伤害减免 <span className="num nw">{formatBdrSigned(d.bonusDamageReduction.rate)}</span>：上述非基础类别均先按同类相减再乘以{' '}
                    <span className="num nw">{formatBdrMultiplier(d.bonusDamageReduction.rate)}</span>（近战、穿刺主攻击不折减{d.bonusDamageReduction.hasNegativeBonus ? '；正负额外伤害行同比例折减以保持抵消' : ''}）。
                  </p>
                )}
                {attacker.trample && (
                  <SecondaryAoeNote
                    dataT={`damage-trample-${side}`} title="近战践踏副伤" source={attacker.trample.sourceShortLabel}
                    radiusText={`${formatTrampleRadius(attacker.trample.radius)} 格`} fixed={attacker.trample.isFixedTrueDamage}
                    damageText={attacker.trample.isFixedTrueDamage ? `${formatTrampleFixed(attacker.trample.damage)} 点` : `${formatTramplePercent(attacker.trample.damage)}%`}
                    expectedSecondary={n(d.primaryExpected * attacker.trample.damage)}
                  />
                )}
                {attacker.rangedSplash && (
                  <SecondaryAoeNote
                    dataT={`damage-splash-${side}`} title="远程溅射副伤" source={attacker.rangedSplash.sourceShortLabel}
                    radiusText={`${formatRangedAoeRadius(attacker.rangedSplash.radius)} 格`} fixed={attacker.rangedSplash.isFixedTrueDamage}
                    damageText={attacker.rangedSplash.isFixedTrueDamage ? `${formatRangedAoeFixed(attacker.rangedSplash.damage)} 点` : `${formatRangedAoePercent(attacker.rangedSplash.damage)}%`}
                    expectedSecondary={n(d.primaryExpected * attacker.rangedSplash.damage)}
                  />
                )}
                {attacker.passThrough && (
                  <p className="note" data-t={`damage-pass-${side}`}>
                    直线穿透副伤（来源：{attacker.passThrough.sourceShortLabel}，倍率 <span className="nw"><span className="num">{formatRangedAoePercent(attacker.passThrough.ratio)}%</span>，</span>
                    {attacker.passThrough.ratioOriginShort}）：群战中每个被贯穿的副目标按自身护甲结算后再乘{' '}
                    <span className="num nw">{formatRangedAoePercent(attacker.passThrough.ratio)}%</span>（对当前对手约{' '}
                    <span className="nw"><span className="num">{n(d.primaryExpected * attacker.passThrough.ratio)} 点</span>，</span>
                    折算后不补足最低 <span className="num nw">1</span> 伤害，不叠加到主目标；<span className="num nw">1v1</span> 无副目标不触发）。
                  </p>
                )}
                {accBoost && (
                  <p className="note" data-t={`damage-acc-boost-${side}`}>
                    {accBoost.techZh}的两项收益分开看：命中率由 <span className="num nw">{fmtAcc(accBoost.from)}%</span> 升至 <span className="nw"><span className="num">{fmtAcc(accBoost.to)}%</span>，</span>
                    主目标期望每击由 <span className="num nw">{n(d.primaryTotal * (accBoost.from / 100))}</span> 升至 <span className="nw"><span className="num">{n(d.primaryExpected)}</span>；</span>
                    {splashBoost ? '远程溅射让落点半径内每个波及副目标另受约 ' : '直线穿透让身后每个被贯穿的敌军另受约 '}
                    <span className="num nw">
                      {splashBoost ? (attacker.rangedSplash!.isFixedTrueDamage ? Number(Math.abs(attacker.rangedSplash!.damage).toFixed(2)) : n(d.primaryExpected * attacker.rangedSplash!.damage)) : n(d.primaryExpected * attacker.passThrough!.ratio)} 点
                    </span>（未研究{accBoost.techZh}时为 <span className="nw"><span className="num">0</span>）。</span>
                  </p>
                )}
                <AccuracyGainNotes side={side} attacker={attacker} d={d} />
              </>
            ) : <p data-t={`damage-no-attack-${side}`}>{NO_NORMAL_ATTACK_REASON}（不造成普通攻击伤害）。</p>}
            <h4 className="damage-source-heading">{civZh} · 攻击与护甲来源</h4>
            <p>
              单位基础：攻击 <span className="nw">{attacker.u.atk}</span>，近战护甲 <span className="nw">{attacker.u.ma}</span>，穿刺护甲 <span className="nw">{attacker.u.pa}</span>
              {hasIgnoreArmor(attacker.u.combatAbility) && <>；<span className="nw">攻击无视护甲</span></>}
            </p>
            <ul>
              {Object.entries(trace.base.attack).filter(([key]) => key !== '近战' && key !== '穿刺').map(([key, value]) => (
                <li key={key}>单位基础对{key}加成：<span className="nw">{n(value)}</span></li>
              ))}
              {trace.sources.map((source, i) => (
                <li key={i}>
                  {source.techId ? <Link className="ulink" to={`/tech/${source.techId}`}>{source.source}</Link> : formatSourceLabel(source.source)}
                  {source.changes.map((change) => (
                    <span className="damage-change" key={change.stat}>
                      {change.stat}{' '}
                      {change.kind === 'boolean'
                        ? <span className="nw">{change.before ? '开启' : '未开启'} 至 {change.after ? '开启' : '未开启'}</span>
                        : change.kind === 'bdr'
                          ? <span className="num nw">{formatBdrSigned(change.before)} 至 {formatBdrSigned(change.after)}</span>
                          : <><span className="nw">{n(change.before)} 至 {n(change.after)}</span>（<span className="nw"><span className="num">{change.after >= change.before ? '+' : ''}{n(change.after - change.before)}</span>）</span></>}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <p>训练费用：<CostView c={attacker.disc.base} />；折后：<PkCost cost={attacker.training.price.cost} /></p>
            {attacker.disc.applied.map((line, i) => <p className="note" key={i}>已计入文明费用加成：{line.text}（来源：固定版本游戏数据与文明说明）</p>)}
            {attacker.disc.unsupported.map((line, i) => <p className="note" key={i}>费用加成未计入：{line.text}</p>)}
            {!attacker.disc.applied.length && <p className="note">无已计入的常驻文明费用折扣。</p>}
            <Link className="ulink" to={`/civ/${attacker.civ}`}>查看{civZh}文明加成</Link>
          </section>
        );
      })}
      </div>
    </details>
  );
}
