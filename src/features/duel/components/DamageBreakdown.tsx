import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import type { CostDiscount } from '../../../domain/costDiscount';
import { damageBreakdown, damageSources } from '../../../domain/damageBreakdown';
import { formatBdrMultiplier, formatBdrSigned, hasIgnoreArmor } from '../../../domain/damageCore';
import { fighterUsesAssumeHit, NO_NORMAL_ATTACK_REASON, type Fighter } from '../../../domain/duel';
import { formatTrampleFixed, formatTramplePercent, formatTrampleRadius, type MeleeTrampleInfo } from '../../../domain/meleeTrample';
import { formatRangedAoeFixed, formatRangedAoePercent, formatRangedAoeRadius, type PassThroughInfo, type RangedSplashInfo } from '../../../domain/rangedAoe';
import type { SimContext } from '../../../domain/simulator';
import type { Unit } from '../../../domain/types';
import { CostView } from '../../../shared/ui/art';
import { PkCost } from './PkCost';

interface Side {
  u: Unit;
  civ: string;
  age: number;
  sel: Set<number>;
  F: Fighter;
  disc: CostDiscount;
  training: { price: { cost: CostDiscount['cost'] } };
  trample?: MeleeTrampleInfo;
  rangedSplash?: RangedSplashInfo;
  passThrough?: PassThroughInfo;
  relics?: number;
}
const n = (v: number) => Number(v.toFixed(3));
const fmtAcc = (v: number) => String(Number(v.toFixed(1)));
const SOURCE_LABEL_TOKEN_RE = /(\d+\s*件|[+-]?\d+(?:\.\d+)?%|\+\d+)([）)]+[，：；。、]*)?/g;

export function formatSourceLabel(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(SOURCE_LABEL_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) nodes.push(text.slice(lastIndex, index));
    const numPart = match[1]!;
    const trailingClose = match[2];
    nodes.push(
      trailingClose ? (
        <span className="nw" key={index}>
          <span className="num">{numPart}</span>
          {trailingClose}
        </span>
      ) : (
        <span className="num nw" key={index}>
          {numPart}
        </span>
      ),
    );
    lastIndex = index + match[0].length;
  }
  if (nodes.length === 0) return text;
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

export function DamageBreakdown({ ctx, a, b }: { ctx: SimContext; a: Side; b: Side }) {
  return (
    <details className="damage-breakdown" data-t="damage-breakdown">
      <summary>查看逐击伤害与加成来源</summary>
      <p className="note">
        每类攻击只与同类护甲相减，再合计；负攻击可能扣减伤害，有普通攻击时总伤害最低为 <span className="num nw">1</span>
        。常规远程期望伤害另计命中率；目录准确度为 <span className="num nw">0%</span>{' '}
        的特殊远程攻击按每击命中主目标估算。攻击方「无视护甲」时，目标的近战、穿刺护甲不扣；目标「抵抗无视护甲」时照扣。目标带「额外伤害减免」时，近战、穿刺之外的每类伤害按减免比例折减后再合计。同型满额多弹丸单位按单发合计并执行最低{' '}
        <span className="num nw">1</span>{' '}
        伤害保底后，再乘以每轮发数计为每击伤害。常规近战圆形践踏的副目标伤害在群战与混编交战中按副目标各自护甲（比例践踏）或无视护甲固定真伤结算，不叠加到主目标的单次主伤中。单发主弹的远程溅射与直线穿透副伤同样只在群战与混编交战中结算：副目标各按自身护甲计算，直线穿透再乘副伤倍率，都不叠加到主目标的单次主伤中。
      </p>
      {(
        [
          ['A', a, b],
          ['B', b, a],
        ] as const
      ).map(([side, attacker, defender]) => {
        const d = damageBreakdown(attacker.F, defender.F);
        const trace = damageSources(ctx, attacker.u, attacker.civ, attacker.age, attacker.sel, new Set(), attacker.relics ?? 0);
        return (
          <section key={side} aria-label={`${side} 伤害拆解`}>
            <h3 className="damage-heading">
              {side} · {attacker.u.zh} 攻击 {defender.u.zh}
            </h3>
            {d.canAttack ? (
              <>
                <ul className="damage-classes">
                  {d.rows.map((row) => (
                    <li key={row.category}>
                      {row.category}：
                      <span className="nw">
                        攻击 <b className="num">{n(row.attack)}</b>
                      </span>
                      ，
                      <span className="nw">
                        目标护甲 <b className="num">{n(row.armor)}</b>
                      </span>
                      {row.ignored && <span className="nw">（已无视）</span>}
                      {row.bonusDamageReduction !== undefined && row.rawDamage !== undefined && (
                        <>
                          {Math.abs(row.rawDamage - row.attack) > 1e-9 && (
                            <>
                              ，
                              <span className="nw">
                                减免前 <b className="num">{n(row.rawDamage)}</b>
                              </span>
                            </>
                          )}
                          ，
                          <span className="nw">
                            额外伤害 <span className="num">{formatBdrSigned(row.bonusDamageReduction)}</span>
                          </span>
                        </>
                      )}
                      ，
                      <span className="nw">
                        伤害 <b className="num">{n(row.damage)}</b>
                      </span>
                    </li>
                  ))}
                </ul>
                {d.ignoreArmor.applied && (
                  <p className="note" data-t={`damage-ignore-armor-${side}`}>
                    本击无视目标的{d.ignoreArmor.categories.join('、')}护甲；其他类别护甲照扣。
                  </p>
                )}
                {d.ignoreArmor.resisted && (
                  <p className="note" data-t={`damage-ignore-armor-${side}`}>
                    目标抵抗无视护甲，本击照常扣{d.ignoreArmor.categories.join('、')}护甲。
                  </p>
                )}
                {d.bonusDamageReduction.active && (
                  <p className="note" data-t={`damage-bdr-${side}`}>
                    目标自带额外伤害减免 <span className="num nw">{formatBdrSigned(d.bonusDamageReduction.rate)}</span>：上述非基础类别均先按同类相减再乘以{' '}
                    <span className="num nw">{formatBdrMultiplier(d.bonusDamageReduction.rate)}</span>（近战、穿刺主攻击不折减
                    {d.bonusDamageReduction.hasNegativeBonus ? '；正负额外伤害行同比例折减以保持抵消' : ''}）。
                  </p>
                )}
                {d.projectiles > 1 && (
                  <p className="note" data-t={`damage-proj-note-${side}`}>
                    以上为单发伤害明细；每轮发出 <span className="num nw">{d.projectiles} 发</span>同型满额弹丸，单发保底 <span className="num nw">1</span>{' '}
                    伤害后再乘以发数。
                  </p>
                )}
                {d.minimum > 0 && (
                  <p>
                    {d.projectiles > 1 ? '单发最低伤害补足：' : '最低伤害补足：'}
                    <b className="nw">+{n(d.minimum)}</b>
                  </p>
                )}
                <p>
                  每击伤害：
                  {d.projectiles > 1 && (
                    <span data-t={`damage-multi-proj-${side}`}>
                      <span className="nw">
                        单发 <b className="num">{n(d.perProjectile)}</b>
                      </span>{' '}
                      <span className="nw">
                        × <b className="num">{d.projectiles}</b> 发
                      </span>{' '}
                    </span>
                  )}
                  {d.projectiles > 1 ? (
                    <span className="nw">
                      ={' '}
                      <b className="num" data-t={`damage-total-${side}`}>
                        {n(d.total)}
                      </b>
                    </span>
                  ) : (
                    <b className="nw" data-t={`damage-total-${side}`}>
                      {n(d.total)}
                    </b>
                  )}
                  ；
                  <span className="nw">
                    期望每击：<b className="num">{n(d.expected)}</b>
                  </span>
                  {fighterUsesAssumeHit(attacker.F) && (
                    <>
                      （按每击命中主目标估算，目录准确度{' '}
                      <span className="nw">
                        <span className="num">0%</span>）
                      </span>
                    </>
                  )}
                </p>
                {attacker.trample && (
                  <p className="note" data-t={`damage-trample-${side}`}>
                    近战践踏副伤（来源：{attacker.trample.sourceShortLabel}，半径{' '}
                    <span className="nw">
                      <span className="num">{formatTrampleRadius(attacker.trample.radius)} 格</span>）：
                    </span>
                    {attacker.trample.isFixedTrueDamage ? (
                      <>
                        群战中对每个波及副目标固定造成 <span className="num nw">{formatTrampleFixed(attacker.trample.damage)} 点</span>
                        无视护甲伤害（不叠加到主目标；
                        <span className="num nw">1v1</span> 无副目标不触发）。
                      </>
                    ) : (
                      <>
                        群战中对每个波及副目标造成 <span className="num nw">{formatTramplePercent(attacker.trample.damage)}%</span> 比例伤害（对当前对手约{' '}
                        <span className="num nw">{n(d.expected * attacker.trample.damage)} 点，</span>不叠加到主目标；
                        <span className="num nw">1v1</span> 无副目标不触发）。
                      </>
                    )}
                  </p>
                )}
                {attacker.rangedSplash && (
                  <p className="note" data-t={`damage-splash-${side}`}>
                    远程溅射副伤（来源：{attacker.rangedSplash.sourceShortLabel}，半径{' '}
                    <span className="nw">
                      <span className="num">{formatRangedAoeRadius(attacker.rangedSplash.radius)} 格</span>）：
                    </span>
                    {attacker.rangedSplash.isFixedTrueDamage ? (
                      <>
                        群战中对每个波及副目标固定造成 <span className="num nw">{formatRangedAoeFixed(attacker.rangedSplash.damage)} 点</span>
                        无视护甲伤害（不叠加到主目标；
                        <span className="num nw">1v1</span> 无副目标不触发）。
                      </>
                    ) : (
                      <>
                        群战中对每个波及副目标造成 <span className="num nw">{formatRangedAoePercent(attacker.rangedSplash.damage)}%</span>{' '}
                        比例伤害（对当前对手约{' '}
                        <span className="nw">
                          <span className="num">{n(d.expected * attacker.rangedSplash.damage)} 点</span>，
                        </span>
                        不叠加到主目标；
                        <span className="num nw">1v1</span> 无副目标不触发）。
                      </>
                    )}
                  </p>
                )}
                {attacker.passThrough && (
                  <p className="note" data-t={`damage-pass-${side}`}>
                    直线穿透副伤（来源：{attacker.passThrough.sourceShortLabel}，倍率{' '}
                    <span className="nw">
                      <span className="num">{formatRangedAoePercent(attacker.passThrough.ratio)}%</span>，
                    </span>
                    {attacker.passThrough.ratioOriginShort}）：群战中每个被贯穿的副目标按自身护甲结算后再乘{' '}
                    <span className="num nw">{formatRangedAoePercent(attacker.passThrough.ratio)}%</span>（对当前对手约{' '}
                    <span className="nw">
                      <span className="num">{n(d.expected * attacker.passThrough.ratio)} 点</span>，
                    </span>
                    折算后不补足最低 <span className="num nw">1</span> 伤害，不叠加到主目标；
                    <span className="num nw">1v1</span> 无副目标不触发）。
                  </p>
                )}
                {(() => {
                  const splashBoost = attacker.rangedSplash?.accBoost;
                  const passBoost = attacker.passThrough?.accBoost;
                  const boost = splashBoost ?? passBoost;
                  if (!boost) return null;
                  const isSplash = Boolean(splashBoost);
                  const e0 = n(d.total * (boost.from / 100));
                  const e1 = n(d.expected);
                  const secE = isSplash
                    ? attacker.rangedSplash!.isFixedTrueDamage
                      ? Number(Math.abs(attacker.rangedSplash!.damage).toFixed(2))
                      : n(d.expected * attacker.rangedSplash!.damage)
                    : n(d.expected * attacker.passThrough!.ratio);
                  return (
                    <p className="note" data-t={`damage-acc-boost-${side}`}>
                      {boost.techZh}的两项收益分开看：命中率由 <span className="num nw">{fmtAcc(boost.from)}%</span> 升至{' '}
                      <span className="nw">
                        <span className="num">{fmtAcc(boost.to)}%</span>，
                      </span>
                      主目标期望每击由 <span className="num nw">{e0}</span> 升至{' '}
                      <span className="nw">
                        <span className="num">{e1}</span>；
                      </span>
                      {isSplash ? '远程溅射让落点半径内每个波及副目标另受约 ' : '直线穿透让身后每个被贯穿的敌军另受约 '}
                      <span className="num nw">{secE} 点</span>（未研究{boost.techZh}时为{' '}
                      <span className="nw">
                        <span className="num">0</span>）。
                      </span>
                    </p>
                  );
                })()}
              </>
            ) : (
              <p data-t={`damage-no-attack-${side}`}>{NO_NORMAL_ATTACK_REASON}（不造成普通攻击伤害）。</p>
            )}
            <h4 className="damage-source-heading">{civByEn(attacker.civ)?.zh ?? attacker.civ} · 攻击与护甲来源</h4>
            <p>
              单位基础：攻击 <span className="nw">{attacker.u.atk}</span>，近战护甲 <span className="nw">{attacker.u.ma}</span>，穿刺护甲{' '}
              <span className="nw">{attacker.u.pa}</span>
              {hasIgnoreArmor(attacker.u.combatAbility) && (
                <>
                  ；<span className="nw">攻击无视护甲</span>
                </>
              )}
            </p>
            <ul>
              {Object.entries(trace.base.attack)
                .filter(([key]) => key !== '近战' && key !== '穿刺')
                .map(([key, value]) => (
                  <li key={key}>
                    单位基础对{key}加成：<span className="nw">{n(value)}</span>
                  </li>
                ))}
              {trace.sources.map((source, i) => (
                <li key={i}>
                  {source.techId ? (
                    <Link className="ulink" to={`/tech/${source.techId}`}>
                      {source.source}
                    </Link>
                  ) : (
                    formatSourceLabel(source.source)
                  )}
                  {source.changes.map((change) => (
                    <span className="damage-change" key={change.stat}>
                      {change.stat}{' '}
                      {change.kind === 'boolean' ? (
                        <span className="nw">
                          {change.before ? '开启' : '未开启'} 至 {change.after ? '开启' : '未开启'}
                        </span>
                      ) : change.kind === 'bdr' ? (
                        <span className="num nw">
                          {formatBdrSigned(change.before)} 至 {formatBdrSigned(change.after)}
                        </span>
                      ) : (
                        <>
                          <span className="nw">
                            {n(change.before)} 至 {n(change.after)}
                          </span>
                          （
                          <span className="nw">
                            <span className="num">
                              {change.after >= change.before ? '+' : ''}
                              {n(change.after - change.before)}
                            </span>
                            ）
                          </span>
                        </>
                      )}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            <p>
              训练费用：
              <CostView c={attacker.disc.base} />
              ；折后：
              <PkCost cost={attacker.training.price.cost} />
            </p>
            {attacker.disc.applied.map((line, i) => (
              <p className="note" key={i}>
                已计入文明费用加成：{line.text}（来源：固定版本游戏数据与文明说明）
              </p>
            ))}
            {attacker.disc.unsupported.map((line, i) => (
              <p className="note" key={i}>
                费用加成未计入：{line.text}
              </p>
            ))}
            {!attacker.disc.applied.length && <p className="note">无已计入的常驻文明费用折扣。</p>}
            <Link className="ulink" to={`/civ/${attacker.civ}`}>
              查看{civByEn(attacker.civ)?.zh ?? attacker.civ}文明加成
            </Link>
          </section>
        );
      })}
    </details>
  );
}
