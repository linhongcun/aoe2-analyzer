import type { ReactNode } from 'react';
import type { ContactSummary as Contact, FightEnd } from '../../../domain/contactFight';
import { canMeleeStackRanks } from '../../../domain/contactPerimeter';
import type { Fighter } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import {
  estimateMixedTrampleExtraTargets, estimateTrampleExtraTargets,
  formatTrampleFixed, formatTramplePercent, formatTrampleRadius, type MeleeTrampleInfo,
} from '../../../domain/meleeTrample';
import {
  estimateMixedPassThroughExtraTargets, estimateMixedRangedSplashExtraTargets,
  estimatePassThroughExtraTargets, estimateRangedSplashExtraTargets,
  formatRangedAoeFixed, formatRangedAoePercent, formatRangedAoeRadius,
  type PassThroughInfo, type RangedSplashInfo,
} from '../../../domain/rangedAoe';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import { KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';
import '../contact-summary.css';

export const CONTACT_MODEL = '开阔平地接敌与侧翼展开模型';
export const CONTACT_BOUNDARY =
  '群战默认按开阔平地正面无微操估算：依据固定数据碰撞半径与移速计算共享接敌周长与后排绕侧补位（尚未完成同版客户端录像标定）；常规近战践踏与单发主弹的远程溅射、直线穿透按一维分散扣血估算。未计入地形高地、窄口卡位、阵型微操、弹道偏移、攻击地面、多弹丸与蓄力副伤、近战定向穿透、落点燃烧、友军误伤、治疗和招降。适合比较方案趋势，不能据此断言实战胜率。';
export const STOP_LABELS = { timeout: '达到模拟时限，暂无胜者', limit: '达到计算上限，暂无胜者', disengaged: '双方脱离接战，暂无胜者' } as const;

const GROUP_BRIEF =
  '默认按开阔平地正面无微操估算：双方共用接敌周长，后排按目录移速逐步绕侧补位（当刻可出手人数见下方回放）；未计地形高地、窄口卡位、阵型微操与躲箭。';
const MIXED_BRIEF =
  '默认按开阔平地正面无微操估算：各行共享接敌周长，前排优先承伤与占位，后排近战有侧翼空位且完成移位后可协同出手（当刻可出手人数见下方回放）；未计高地、窄口与微操。';

interface Line {
  fighter: Fighter;
  count: number;
  firstVolley: number;
  maxMelee: number;
  maxRanged: number;
  expandDuration: number;
  flankJoinAt: number | null;
  flankJoinedBeforeFrontCleared: boolean;
  trample?: MeleeTrampleInfo;
  rangedSplash?: RangedSplashInfo;
  passThrough?: PassThroughInfo;
}

const fmtSec2 = (v: number) => v.toFixed(2);
const Card = ({ title, children }: { title: string; children: ReactNode }) => <div className="contact-card"><h4>{title}</h4>{children}</div>;
const ZeroSub = ({ verb }: { verb: string }) => <>本场副目标数为 <span className="nw"><span className="num">0</span>，</span>不触发{verb}副伤</>;

function Reach({ fighter, count }: { fighter: Fighter; count: number }) {
  const minRange = fighter.contact?.minRange ?? 0;
  return (
    <>
      射程 <span className="num nw">{formatHp(fighter.rng)} 格</span>
      {minRange > 0 && (count > 1 ? (
        <> · 最小射程 <span className="num nw">{formatHp(minRange)} 格</span>（贴脸时仅前排 <span className="num nw">&lt; {formatHp(minRange)} 格</span> 停火，后排纵深仍可开火） <span className="contact-depth-badge ds-pill ds-tone-link">已按纵深排数区分停火</span></>
      ) : (
        <> · 最小射程 <span className="num nw">{formatHp(minRange)} 格</span>，低于最小射程时无法开火</>
      ))}
    </>
  );
}

function ContactTime({ value }: { value: Contact }) {
  if (value.meleeAt === null) return null;
  const kite = value.kite;
  const afterCap = Boolean(kite && ((kite.a.capHit && kite.a.capHitAt !== null && value.meleeAt >= kite.a.capHitAt - 1e-9) || (kite.b.capHit && kite.b.capHitAt !== null && value.meleeAt >= kite.b.capHitAt - 1e-9)));
  return <p>近战开始接敌于 <span className="num nw">{formatHp(value.meleeAt)} 秒</span>{afterCap && '（触底后）'}</p>;
}

function Opening({ value, standingDeltaVolleys = 0 }: { value: Contact; standingDeltaVolleys?: number }) {
  const opening = value.firstStrike;
  return (
    <>
      {opening ? (
        <p>
          <strong>{opening.side.toUpperCase()} 方射程先手窗口</strong> · <span className="num nw">{formatHp(opening.duration)} 秒</span> ·{' '}
          {opening.volleys > 0 ? (
            <><span className="num nw">{opening.volleys} 轮齐射</span>{standingDeltaVolleys > 0 && <span className="kite-delta" data-t="kite-opening-delta">（较站桩 <span className="num nw">+{standingDeltaVolleys} 轮</span>）</span>}</>
          ) : '接敌前未开火'}
        </p>
      ) : <p>双方无射程先手窗口。</p>}
      {value.firstFire && value.firstFire !== 'both' && <p>{value.firstFire.toUpperCase()} 方率先出手。</p>}
      <ContactTime value={value} />
    </>
  );
}

const GroupAoeBox = ({ dataT, heading, singleTarget, children }: { dataT: string; heading: string; singleTarget: boolean; children: ReactNode }) => (
  <div className="contact-trample" data-t={dataT}>
    <p className="contact-trample-head">
      <strong>{heading}</strong>
      <span className={`contact-trample-badge${singleTarget ? ' is-neutral num' : ''}`}>{singleTarget ? '敌方仅 1 人' : '已计入'}</span>
    </p>
    <p className="contact-trample-detail">{children}</p>
  </div>
);

const MixedAoeLine = ({ dataT, badge, singleTarget, children }: { dataT: string; badge: string; singleTarget: boolean; children: ReactNode }) => (
  <p className={`contact-trample-sub${singleTarget ? ' is-neutral' : ''}`} data-t={dataT}>
    <span className={`contact-trample-badge${singleTarget ? ' is-neutral' : ''}`}>{badge}</span> {children}
  </p>
);

function ContactDisclosure() {
  const build = DATA_SOURCES.patch?.build ?? '待确认';
  return (
    <details className="contact-disclosure" data-t="contact-disclosure">
      <summary className="contact-disclosure-sum">
        <span>查看平地口径、数据来源与估算边界</span>
        <Icon name="chevron-down" className="ic contact-disclosure-arrow" />
      </summary>
      <ol className="contact-disclosure-list">
        <li>
          数据来源与平地条件：单位碰撞半径与移速取自固定数据 <span className="num nw">DE {build}</span>；默认开阔平地正面交战、全程不手动拉扯（启用「边走边射」时按其独立后撤假设结算）。
        </li>
        <li>
          三项人数语义区分：「首轮实际攻击」为刚接敌初期首轮实际出手的兵力；「全场峰值」为侧翼展开完成后同时接敌的最高人数；下方回放中的「当刻可出手」随伤亡与展开进度实时变化，不等同于峰值。
        </li>
        <li>
          共享周长与补位估算：采用确定性共享周长逐步展开几何估算，大阵型沿小阵型外周绕侧补位；混编下普通主攻击仍优先命中敌方最前存活行，后排近战侧翼出手不会越排点杀敌后排。
        </li>
        <li>
          校验与未覆盖边界：展开效率、叠射深度、用时与残兵为模型估算，尚未完成同版游戏客户端同条件录像标定；常规近战践踏与单发远程溅射/穿透按一维分散扣血估算；未计入地形高地、窄口卡位、阵型微操、弹道偏移、攻击地面、多弹丸/蓄力副伤、落点燃烧、友军误伤、治疗与招降。
        </li>
      </ol>
    </details>
  );
}

function GroupKpis({ first, peak, count }: { first: number; peak: number; count: number }) {
  return (
    <div className="contact-kpis">
      <div className="contact-kpi">
        <span className="contact-kpi-label">首轮实际攻击</span>
        <span className="contact-kpi-val num nw">{first} / {count} 人</span>
      </div>
      <div className="contact-kpi is-peak">
        <span className="contact-kpi-label">全场峰值</span>
        <span className="contact-kpi-val num nw">{peak} / {count} 人</span>
      </div>
    </div>
  );
}

function MeleeRhythm({ line }: { line: Line }) {
  const expanded = line.maxMelee > line.firstVolley && line.expandDuration > 1e-6;
  const shortReach = !line.fighter.ranged && line.fighter.rng > 0;
  const canStack = shortReach && canMeleeStackRanks(line.fighter.rng, line.fighter.contact?.radiusX ?? 0.25);
  return (
    <p className="contact-rhythm">
      {expanded ? (
        <>初接敌正面交火，后排约 <span className="num nw">{fmtSec2(line.expandDuration)} 秒</span> 绕侧翼展开补位。</>
      ) : line.maxMelee > 0 ? (
        '人数已全部进入正面接触，无需后排绕侧补位。'
      ) : (
        '本场未进入近战接触。'
      )}
      {shortReach && (
        canStack ? (
          <> 短近战射程 <span className="num nw">{formatHp(line.fighter.rng)} 格</span>，可正面纵深叠射；替补到位后走正常冷却。</>
        ) : (
          <> 短近战射程 <span className="num nw">{formatHp(line.fighter.rng)} 格</span>。</>
        )
      )}
    </p>
  );
}

function FlankBadge({ line, dataT }: { line: Line; dataT: string }) {
  if (line.flankJoinedBeforeFrontCleared) {
    return <span className="contact-flank-badge is-coop" data-t={dataT}>侧翼协同</span>;
  }
  if (line.maxMelee > 0) {
    return <span className="contact-flank-badge is-neutral" data-t={dataT}>前排清空后接敌</span>;
  }
  return <span className="contact-flank-badge is-neutral" data-t={dataT}>侧翼无空位 · 候补</span>;
}

export function GroupContact({ value, status, a, b, standingDeltaVolleys = 0 }: { value: Contact; status?: FightEnd; a: Line; b: Line; standingDeltaVolleys?: number }) {
  const ranged = a.fighter.ranged || b.fighter.ranged;
  const hasKite = hasAnyKiteEnabled(value.kite);
  return (
    <section className="contact-summary" data-t="duel-contact-boundary" aria-label={CONTACT_MODEL}>
      <h3>{CONTACT_MODEL}</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && value.kite && <KiteSummaryCard kite={value.kite} status={status} headingLevel={4} />}
        {ranged && value.firstStrike && <Card title="接敌与远程先手"><Opening value={value} standingDeltaVolleys={standingDeltaVolleys} /></Card>}
        {([['A', a, b], ['B', b, a]] as const).map(([side, line, foe]) => {
          const single = foe.count <= 1, sl = side.toLowerCase();
          const peak = line.fighter.ranged ? line.maxRanged : line.maxMelee;
          const trampleK = !line.fighter.ranged && line.trample ? estimateTrampleExtraTargets(line.trample.radius, foe.fighter.contact?.radiusX, foe.fighter.contact?.radiusY, foe.count) : 0;
          const splashK = line.fighter.ranged && line.rangedSplash ? estimateRangedSplashExtraTargets(line.rangedSplash.radius, foe.fighter.contact?.radiusX, foe.fighter.contact?.radiusY, foe.count) : 0;
          const passK = line.fighter.ranged && line.passThrough ? estimatePassThroughExtraTargets(foe.fighter.contact?.radiusX, foe.count) : 0;
          return (
            <Card key={side} title={`${side} · ${line.fighter.name}`}>
              <GroupKpis first={line.firstVolley} peak={peak} count={line.count} />
              {line.fighter.ranged ? (
                <>
                  <p className="contact-rhythm"><Reach fighter={line.fighter} count={line.count} /></p>
                  {line.rangedSplash && (
                    <GroupAoeBox dataT={`contact-splash-${sl}`} heading={`远程溅射（${line.rangedSplash.sourceShortLabel}）`} singleTarget={single}>
                      半径 <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> ·{' '}
                      {line.rangedSplash.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例伤</>}{' '}
                      · {single ? <ZeroSub verb="溅射" /> : <>单发估计波及最多 <span className="num nw">{splashK} 名</span>副目标（分散扣血，与上方可出手数量分开估算）</>}
                    </GroupAoeBox>
                  )}
                  {line.passThrough && (
                    <GroupAoeBox dataT={`contact-pass-${sl}`} heading={`直线穿透（${line.passThrough.sourceShortLabel}）`} singleTarget={single}>
                      副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}） ·{' '}
                      {single ? <ZeroSub verb="穿透" /> : <>单发估计贯穿最多 <span className="num nw">{passK} 名</span>身后敌军（各自按护甲结算，与上方可出手数量分开估算）</>}
                    </GroupAoeBox>
                  )}
                </>
              ) : (
                <>
                  <MeleeRhythm line={line} />
                  {line.trample && (
                    <GroupAoeBox dataT={`contact-trample-${sl}`} heading={`近战践踏（${line.trample.sourceShortLabel}）`} singleTarget={single}>
                      半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                      {line.trample.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例伤</>}{' '}
                      · 单刀估计波及最多 <span className="num nw">{trampleK} 名</span>副目标（分散扣血，与上方可出手人数分开估算）
                    </GroupAoeBox>
                  )}
                </>
              )}
            </Card>
          );
        })}
      </div>
      {(!ranged || !value.firstStrike) && <ContactTime value={value} />}
      <p className="note">{hasKite ? <KiteContactBoundary /> : GROUP_BRIEF}</p>
      <ContactDisclosure />
    </section>
  );
}

export function MixedContact({ value, status, a, b, standingDeltaVolleys = 0 }: { value: Contact; status?: FightEnd; a: Line[]; b: Line[]; standingDeltaVolleys?: number }) {
  const lines = [...a, ...b];
  const hasKite = hasAnyKiteEnabled(value.kite);
  return (
    <section className="contact-summary" aria-label="本场接触面与接敌摘要">
      <h3>本场接触面与接敌摘要</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && value.kite && <KiteSummaryCard kite={value.kite} mixed status={status} headingLevel={4} />}
        {lines.some((l) => l.fighter.ranged) && (
          <Card title="接敌与远程先手">
            <Opening value={value} standingDeltaVolleys={standingDeltaVolleys} />
            {([['A', a, b], ['B', b, a]] as const).flatMap(([side, army, foeArmy]) => {
              const sl = side.toLowerCase();
              const enemyTotal = foeArmy.reduce((s, l) => s + l.count, 0), single = enemyTotal <= 1;
              const enemyRows = foeArmy.map((l) => ({ rx: l.fighter.contact?.radiusX, ry: l.fighter.contact?.radiusY, count: l.count }));
              return army.flatMap((line, i) => !line.fighter.ranged ? [] : [(
                <div key={`${sl}-${i}`}>
                  <p>
                    <span className="num nw">{side}{i + 1}</span> · {line.fighter.name} · 首轮 <span className="num nw">{line.firstVolley}</span> / 峰值{' '}
                    <span className="num nw">{line.maxRanged} / {line.count} 人</span> · <Reach fighter={line.fighter} count={line.count} />
                  </p>
                  {line.rangedSplash && (
                    <MixedAoeLine dataT={`contact-splash-${sl}-${i}`} badge="远程溅射" singleTarget={single}>
                      半径 <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> ·{' '}
                      {line.rangedSplash.isFixedTrueDamage ? <>固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲</> : <>按 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例（各排按自身护甲结算）</>}{' '}
                      · {single ? <ZeroSub verb="溅射" /> : <>单发估计波及最多 <span className="num nw">{estimateMixedRangedSplashExtraTargets(line.rangedSplash.radius, enemyRows, enemyTotal)} 名</span>副目标（同排优先，半径内顺延后排）</>}
                    </MixedAoeLine>
                  )}
                  {line.passThrough && (
                    <MixedAoeLine dataT={`contact-pass-${sl}-${i}`} badge="直线穿透" singleTarget={single}>
                      副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}） ·{' '}
                      {single ? <ZeroSub verb="穿透" /> : <>单发估计贯穿最多 <span className="num nw">{estimateMixedPassThroughExtraTargets(enemyRows, enemyTotal)} 名</span>副目标（可穿入紧邻后排，各排按自身护甲结算）</>}
                    </MixedAoeLine>
                  )}
                </div>
              )]);
            })}
          </Card>
        )}
        {lines.some((l) => !l.fighter.ranged) && (
          <Card title="近战接敌与侧翼协同">
            {([['A', a, b], ['B', b, a]] as const).map(([side, army, foeArmy]) => {
              const enemyTotal = foeArmy.reduce((s, l) => s + l.count, 0), single = enemyTotal <= 1, sl = side.toLowerCase();
              const enemyRadii = foeArmy.map((l) => ({ rx: l.fighter.contact?.radiusX, ry: l.fighter.contact?.radiusY }));
              const meleeRows = army.map((line, rowIndex) => ({ line, rowIndex })).filter(({ line }) => !line.fighter.ranged);
              return (
                <div key={side} className="contact-mixed-side">
                  {!meleeRows.length ? <p>{side} 方无近战单位</p> : meleeRows.map(({ line, rowIndex }) => (
                    <div key={rowIndex} className="contact-mixed-row">
                      <p className="contact-mixed-head">
                        <strong><span className="num nw">{side}{rowIndex + 1}</span> · {line.fighter.name}</strong>
                        {rowIndex > 0 && <FlankBadge line={line} dataT={`contact-flank-${sl}-${rowIndex}`} />}
                      </p>
                      <p className="contact-mixed-metrics">
                        首轮实际攻击 <span className="num nw">{line.firstVolley} / {line.count} 人</span> · 全场峰值 <span className="num nw">{line.maxMelee} / {line.count} 人</span>
                        {line.flankJoinedBeforeFrontCleared && line.flankJoinAt !== null && (
                          <> · <span className="num nw">{fmtSec2(line.flankJoinAt)} 秒</span> 侧翼参战</>
                        )}
                      </p>
                      {line.trample && (
                        <MixedAoeLine dataT={`contact-trample-${sl}-${rowIndex}`} badge="近战践踏" singleTarget={single}>
                          半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                          {line.trample.isFixedTrueDamage ? <>固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲</> : <>按 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例（各排按自身护甲结算）</>}{' '}
                          · 单刀估计波及最多 <span className="num nw">{estimateMixedTrampleExtraTargets(line.trample.radius, enemyRadii, enemyTotal)} 名</span>副目标（同排优先，半径内顺延后排）
                        </MixedAoeLine>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}
          </Card>
        )}
        <Card title="受击顺序">
          <p>A · {a.map((l) => l.fighter.name).join(' / ')}</p>
          <p>B · {b.map((l) => l.fighter.name).join(' / ')}</p>
          <p className="contact-order-note">普通主攻击按行序优先命中敌方最前存活行；后排近战侧翼协同同样优先攻击敌方前排。</p>
        </Card>
      </div>
      <p className="note">{hasKite ? <KiteContactBoundary /> : MIXED_BRIEF}</p>
      <ContactDisclosure />
    </section>
  );
}
