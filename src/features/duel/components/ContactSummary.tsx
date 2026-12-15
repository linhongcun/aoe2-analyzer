import type { ReactNode } from 'react';
import type { ContactSummary as Contact, FightEnd } from '../../../domain/contactFight';
import type { KiteSummary } from '../../../domain/contactKite';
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
import { SIM2D_MAX_PER_SIDE, type Sim2dSummary } from '../../../domain/sim2d/types';
import { Icon } from '../../../shared/ui/Icon';
import { DATA_SOURCES } from '../../../shared/utils/dataInfo';
import { formatMountedLong } from '../logic/dismountFormat';
import type { DuelBattleEnvView } from '../logic/duelEnvView';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import { buildSim2dDeployItems } from '../logic/mixedFormationView';
import type { Sim2dOpeningSummary } from '../logic/sim2dAdapter';
import { KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';
import '../contact-summary.css';

export const CONTACT_MODEL = '开阔平地快速解析模型';
export const CONTACT_BOUNDARY =
  '快速解析引擎按开阔平地共享接触面近似估算：依据固定数据碰撞半径与移速计算接敌周长与后排绕侧补位；常规近战践踏与单发主弹的远程溅射、直线穿透按半径内副目标分散扣血估算。未计入地形高地、窄口卡位、阵型微操、弹道偏移、攻击地面、多弹丸与蓄力副伤、近战定向穿透、落点燃烧、友军误伤、治疗和招降。适合大军团超限回落与盈亏平衡趋势对比。';
export const STOP_LABELS = { timeout: '达到模拟时限，暂无胜者', limit: '达到计算上限，暂无胜者', disengaged: '双方脱离接战，暂无胜者' } as const;

const GROUP_BRIEF =
  '快速解析引擎按开阔平地正面无微操近似估算：双方共用接敌周长，后排按目录移速绕侧补位；未计地形高地、窄口卡位、阵型微操与躲箭。';
const MIXED_BRIEF =
  '快速解析引擎按开阔平地共享接触面近似估算：前排优先承伤与占位，后排近战有侧翼空位时协同出手；未计高地、窄口与微操。';
const SIM2D_BRIEF =
  '2D 逐单位仿真（默认开阔平地，支持高地坡度、散阵与窄口环境；含碰撞挤压、攻击前摇、弹道飞行、目标分散与空间范围践踏/溅射/穿透；默认计入标准远程溅射友军误伤与女真军事单位 -50% 减免）；不含战中上下坡移位、建筑、僧侣/建筑治疗与招降及微操躲箭。';
const SIM2D_BRIEF_FF_OFF =
  '2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照）；不含战中上下坡移位、建筑、僧侣/建筑治疗与招降及微操躲箭。';
const SIM2D_MIXED_BRIEF =
  '混编 2D 逐单位仿真（支持 9 种陆战防御建筑与驻军协同含爆塔满血弹兵、高地坡度、散阵与窄口、碰撞挤压、攻击前摇、弹道飞行、空间范围践踏/溅射/穿透与标准远程溅射友军误伤）；仍不含战中上下坡移位、建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭。';
const SIM2D_MIXED_BRIEF_FF_OFF =
  '混编 2D 逐单位仿真（当前已手动关闭远程溅射友军误伤作为微操避伤参照；支持 9 种陆战防御建筑与驻军协同含爆塔满血弹兵）；仍不含战中上下坡移位、建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣治疗与招降及微操躲箭。';

function formatSim2dBrief(envView: DuelBattleEnvView | undefined, friendlyFireOnAllies: boolean, hasModeledSplash: boolean, mixed = false): string {
  const base = mixed
    ? !friendlyFireOnAllies && hasModeledSplash
      ? SIM2D_MIXED_BRIEF_FF_OFF
      : SIM2D_MIXED_BRIEF
    : !friendlyFireOnAllies && hasModeledSplash
      ? SIM2D_BRIEF_FF_OFF
      : SIM2D_BRIEF;
  if (!envView || envView.isDefault) return base;
  return `当前环境：${envView.envAndMultPhrase}。${base}`;
}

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

export interface Sim2dSummaryLine {
  readonly fighter: Fighter;
  readonly count: number;
  readonly trample?: MeleeTrampleInfo;
  readonly rangedSplash?: RangedSplashInfo;
  readonly passThrough?: PassThroughInfo;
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
        <> · 最小射程 <span className="num nw">{formatHp(minRange)} 格</span>（贴脸时仅前排 <span className="num nw">&lt; {formatHp(minRange)} 格</span> 停火）</>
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

function ContactDisclosure({ sim2d = false }: { sim2d?: boolean }) {
  const build = DATA_SOURCES.patch?.build ?? '待确认';
  return (
    <details className="contact-disclosure" data-t="contact-disclosure">
      <summary className="contact-disclosure-sum">
        <span>{sim2d ? '查看 2D 仿真口径、数据来源与适用边界' : '查看快速解析口径、数据来源与回落条件'}</span>
        <Icon name="chevron-down" className="ic contact-disclosure-arrow" />
      </summary>
      {sim2d ? (
        <ol className="contact-disclosure-list">
          <li>数据来源与战场环境：单位碰撞半径、轮廓半径、移速、攻击前摇与投射物速度取自固定数据 <span className="num nw">DE {build}</span>；默认开阔平地确定性固定种子推演，支持切换高地坡度（自动读取鞑靼高打低 <span className="num nw">+50%</span>、格鲁吉亚高地承伤 <span className="num nw">-40%</span> 文明被动）、散阵 <span className="num nw">2.0×</span> 错排与窄口 <span className="num nw">4.0 格</span>通道，相同链接复现一致。</li>
          <li>2D 物理结算：逐单位执行移动包抄、碰撞分离、攻击前摇、弹道飞行与弹道学提前量、命中散布与流弹、近战圆形践踏及远程圆形溅射/直线穿透；高地按固定阵营高程差结算（独立副弹丸与固定真伤践踏免高地，最外层保底 <span className="num nw">1 点</span>伤害）；标准远程溅射默认计入对同侧友军的真实友军误伤（含女真军事单位 <span className="num nw">-50%</span> 减免），可于页面切换关闭对照微操避伤；近战践踏与直线穿透不伤及友军。</li>
          <li>特色机制实算：2D 引擎实算下马二阶段、剥甲、投射物闪避盾、胡斯派战车后排减伤、蓄力重击、固有回血、独立副弹丸、击杀成长、百夫长与三国英雄外放光环、莫纳斯帕/盘蛇阵/撒克逊盾墙编队光环、女真铁浮屠近战格挡盾（不耗敌方蓄力槽）与契丹札甲近战反伤（不可递归）、命中流血/箭毒/减速/叠攻速、伤员与失血增伤、同伴阵亡回血、吴国剑士低血变身、陆战充能远程爆发与葡萄牙火绳枪追踪提速；超限回落快速解析时暂未计入并在结果区标明，其余未建模机制另在黄卡列明。</li>
          <li>规模与回落：单侧最多 <span className="num nw">{SIM2D_MAX_PER_SIDE} 个单位</span>直接运行 2D 引擎；超过上限或用于盈亏平衡批量反解时自动回落快速解析引擎（不计高地、散阵、窄口、远程溅射友军误伤与上述 2D 实算特色机制）。</li>
          <li>适用边界：高地不模拟战中上下坡移位；混编 2D 支持 9 种陆战防御建筑（箭塔系、城堡、城镇中心、炮塔、西西里城楼、保加利亚营垒、强化教堂）与驻军协同（含爆塔满血弹兵），单兵模式不含建筑攻防；均不含建筑战中维修、手动进出驻军、建筑内回血、持续产兵、僧侣招降与治疗、战中手动切形态与微操躲箭；其余未建模特殊能力（如火焰弓固有溅射、掷弹兵固有溅射、海战充能）另在结果区标明。</li>
        </ol>
      ) : (
        <ol className="contact-disclosure-list">
          <li>数据来源与平地条件：单位碰撞半径与移速取自固定数据 <span className="num nw">DE {build}</span>；单侧超过 <span className="num nw">{SIM2D_MAX_PER_SIDE} 人</span>时自动回落快速解析引擎以保持流畅。</li>
          <li>人数语义区分：「首轮实际攻击」为接敌初期首轮出手兵力；「全场峰值」为侧翼展开完成后的最高同时接敌人数。</li>
          <li>共享周长近似：采用确定性共享周长逐步展开估算，混编下普通主攻击优先命中敌方最前存活行。</li>
          <li>适用边界：不含地形高地、窄口卡位、复杂微操、远程溅射友军误伤、治疗与招降；将单侧人数调至 <span className="num nw">{SIM2D_MAX_PER_SIDE}</span> 以内可切入 2D 逐单位仿真。</li>
        </ol>
      )}
    </details>
  );
}

function Sim2dOpeningBlock({ summary, opening }: { summary: Sim2dSummary; opening: Sim2dOpeningSummary | null }) {
  const { firstFireSide, meleeContactAt } = summary.keyTimes;
  return (
    <>
      {opening ? (
        <p>
          <strong>{opening.side.toUpperCase()} 方射程先手窗口</strong> · <span className="num nw">{formatHp(opening.duration)} 秒</span> ·{' '}
          <span className="num nw">{opening.volleys} 轮齐射</span>
        </p>
      ) : <p>双方无单侧射程先手窗口。</p>}
      {firstFireSide && firstFireSide !== 'both' && <p>{firstFireSide.toUpperCase()} 方率先出手。</p>}
      {meleeContactAt !== null && <p>近战开始接敌于 <span className="num nw">{formatHp(meleeContactAt)} 秒</span>。</p>}
    </>
  );
}

export function Sim2dGroupSummary({
  summary,
  kiteSummary,
  opening,
  friendlyFireOnAllies = true,
  hasModeledSplash = false,
  envView,
  a,
  b,
}: {
  summary: Sim2dSummary;
  kiteSummary: KiteSummary;
  opening: Sim2dOpeningSummary | null;
  friendlyFireOnAllies?: boolean;
  hasModeledSplash?: boolean;
  envView?: DuelBattleEnvView;
  a: Sim2dSummaryLine;
  b: Sim2dSummaryLine;
}) {
  const hasKite = hasAnyKiteEnabled(kiteSummary);
  const ranged = a.fighter.ranged || b.fighter.ranged;
  const brief = formatSim2dBrief(envView, friendlyFireOnAllies, hasModeledSplash);
  return (
    <section className="contact-summary" data-t="duel-contact-boundary" aria-label="2D 仿真摘要">
      <h3>2D 仿真摘要</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && <KiteSummaryCard kite={kiteSummary} status={summary.status} headingLevel={4} />}
        {(ranged || summary.keyTimes.meleeContactAt !== null) && (
          <Card title="接敌与远程先手">
            <Sim2dOpeningBlock summary={summary} opening={opening} />
          </Card>
        )}
        {([['A', 'a', a, b], ['B', 'b', b, a]] as const).map(([label, side, line, foe]) => {
          const rowSum = summary[side].rows[0];
          const totalSum = summary[side].total;
          const single = foe.count <= 1;
          return (
            <Card key={side} title={`${label} · ${line.fighter.name}`}>
              <div className="contact-kpis">
                <div className="contact-kpi">
                  <span className="contact-kpi-label">终局存活</span>
                  <span className="contact-kpi-val num nw">{totalSum.alive} / {totalSum.initial} 人</span>
                  {totalSum.dismountedAlive > 0 && (
                    <span className="contact-kpi-sub is-good num nw" data-t={`contact-dismount-${side}`}>
                      {formatMountedLong(totalSum.alive, totalSum.dismountedAlive)}
                    </span>
                  )}
                </div>
                <div className="contact-kpi is-peak">
                  <span className="contact-kpi-label">{totalSum.friendlyFireDamage > 0 ? '对敌累计输出' : '累计输出'}</span>
                  <span className="contact-kpi-val num nw">{formatHp(totalSum.damageDealt)}</span>
                </div>
              </div>
              {line.fighter.ranged && rowSum && (
                <p className="contact-rhythm">
                  <Reach fighter={line.fighter} count={line.count} /> · 射出 <span className="num nw">{rowSum.shotsFired} 发</span>，命中{' '}
                  <span className="num nw">{rowSum.shotsHit} 发</span>
                  {rowSum.strayHits > 0 && <>（含流弹 <span className="num nw">{rowSum.strayHits} 发</span>）</>}
                </p>
              )}
              {!line.fighter.ranged && line.trample && (
                <GroupAoeBox dataT={`contact-trample-${side}`} heading={`近战践踏（${line.trample.sourceShortLabel}）`} singleTarget={single}>
                  半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                  {line.trample.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例伤</>}
                </GroupAoeBox>
              )}
              {line.fighter.ranged && line.rangedSplash && (
                <GroupAoeBox
                  dataT={`contact-splash-${side}`}
                  heading={`远程溅射（${line.rangedSplash.sourceShortLabel}）`}
                  singleTarget={foe.count <= 1 && (!friendlyFireOnAllies || line.count <= 1)}
                >
                  半径 <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> ·{' '}
                  {line.rangedSplash.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例伤</>} ·{' '}
                  {friendlyFireOnAllies ? '含友军误伤' : '已关闭友军误伤'}
                </GroupAoeBox>
              )}
              {line.fighter.ranged && line.passThrough && (
                <GroupAoeBox dataT={`contact-pass-${side}`} heading={`直线穿透（${line.passThrough.sourceShortLabel}）`} singleTarget={single}>
                  副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}）
                </GroupAoeBox>
              )}
            </Card>
          );
        })}
      </div>
      <p className="note">{hasKite ? <KiteContactBoundary /> : brief}</p>
      <ContactDisclosure sim2d />
    </section>
  );
}

export function Sim2dMixedSummary({
  summary,
  kiteSummary,
  opening,
  friendlyFireOnAllies = true,
  hasModeledSplash = false,
  envView,
  a,
  b,
}: {
  summary: Sim2dSummary;
  kiteSummary: KiteSummary;
  opening: Sim2dOpeningSummary | null;
  friendlyFireOnAllies?: boolean;
  hasModeledSplash?: boolean;
  envView?: DuelBattleEnvView;
  a: readonly Sim2dSummaryLine[];
  b: readonly Sim2dSummaryLine[];
}) {
  const hasKite = hasAnyKiteEnabled(kiteSummary);
  const brief = formatSim2dBrief(envView, friendlyFireOnAllies, hasModeledSplash, true);
  const deploySide = (side: 'a' | 'b', lines: readonly Sim2dSummaryLine[], bList: Sim2dSummary['a']['buildings']) => {
    const items = buildSim2dDeployItems(lines, bList);
    return (
      <div className={`mix-deploy-side${side === 'b' ? ' is-b' : ''}`} data-t={`mix-deploy-${side}`}>
        <span className="mix-deploy-side-label">{side.toUpperCase()} 方</span>
        <dl className="mix-deploy-list">
          {items.length ? (
            items.map((item) => (
              <div className="mix-deploy-row" key={`${item.layer}-${item.kind === 'field' ? `r${item.origRowIndex}` : `b${item.buildingIndex}`}`}>
                <dt>{item.layer}</dt>
                <dd>
                  <span>
                    {item.name}
                    {item.kind === 'building' && (
                      <>
                        {' '}
                        <span className="num nw">×1</span>
                        {(item.garrisonInitial > 0 || item.relicCount > 0) && (
                          <>
                            （
                            {item.garrisonInitial > 0 && (
                              <>
                                驻军 <span className="num nw">{item.garrisonInitial}</span>
                              </>
                            )}
                            {item.garrisonInitial > 0 && item.relicCount > 0 && ' · '}
                            {item.relicCount > 0 && (
                              <>
                                圣物 <span className="num nw">{item.relicCount}</span>
                              </>
                            )}
                            ）
                          </>
                        )}
                      </>
                    )}
                  </span>
                  {item.kind === 'field' && <span className="mix-deploy-meta num nw">第 {item.origRowIndex + 1} 行</span>}
                </dd>
              </div>
            ))
          ) : (
            <div className="mix-deploy-row">
              <dt>无</dt>
              <dd />
            </div>
          )}
        </dl>
      </div>
    );
  };
  return (
    <section className="contact-summary" data-t="duel-contact-boundary" aria-label="2D 混编仿真摘要">
      <h3>2D 混编仿真摘要</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && <KiteSummaryCard kite={kiteSummary} mixed status={summary.status} headingLevel={4} />}
        <Card title="接敌与远程先手">
          <Sim2dOpeningBlock summary={summary} opening={opening} />
        </Card>
        <Card title="2D 初始布阵（从前到后）">
          {deploySide('a', a, summary.a.buildings)}
          {deploySide('b', b, summary.b.buildings)}
          <p className="contact-order-note">近战在远程前，同类按行序布阵。行号便于核对战损，不决定受击顺序。</p>
        </Card>
      </div>
      <p className="note">{hasKite ? <KiteContactBoundary /> : brief}</p>
      <ContactDisclosure sim2d />
    </section>
  );
}

function GroupKpis({ first, peak, count }: { first: number; peak: number; count: number }) {
  return (
    <div className="contact-kpis">
      <div className="contact-kpi"><span className="contact-kpi-label">首轮实际攻击</span><span className="contact-kpi-val num nw">{first} / {count} 人</span></div>
      <div className="contact-kpi is-peak"><span className="contact-kpi-label">全场峰值</span><span className="contact-kpi-val num nw">{peak} / {count} 人</span></div>
    </div>
  );
}

function MeleeRhythm({ line }: { line: Line }) {
  const expanded = line.maxMelee > line.firstVolley && line.expandDuration > 1e-6;
  const shortReach = !line.fighter.ranged && line.fighter.rng > 0;
  const canStack = shortReach && canMeleeStackRanks(line.fighter.rng, line.fighter.contact?.radiusX ?? 0.25);
  return (
    <p className="contact-rhythm">
      {expanded ? <>初接敌正面交火，后排约 <span className="num nw">{fmtSec2(line.expandDuration)} 秒</span> 绕侧翼展开补位。</> : line.maxMelee > 0 ? '人数已全部进入正面接触，无需后排绕侧补位。' : '本场未进入近战接触。'}
      {shortReach && (canStack ? <> 短近战射程 <span className="num nw">{formatHp(line.fighter.rng)} 格</span>，可正面纵深叠射。</> : <> 短近战射程 <span className="num nw">{formatHp(line.fighter.rng)} 格</span>。</>)}
    </p>
  );
}

function FlankBadge({ line, dataT }: { line: Line; dataT: string }) {
  if (line.flankJoinedBeforeFrontCleared) return <span className="contact-flank-badge is-coop" data-t={dataT}>侧翼协同</span>;
  if (line.maxMelee > 0) return <span className="contact-flank-badge is-neutral" data-t={dataT}>前排清空后接敌</span>;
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
                      {line.rangedSplash.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例伤</>} · {single ? <ZeroSub verb="溅射" /> : <>单发估计波及最多 <span className="num nw">{splashK} 名</span>副目标</>}
                    </GroupAoeBox>
                  )}
                  {line.passThrough && (
                    <GroupAoeBox dataT={`contact-pass-${sl}`} heading={`直线穿透（${line.passThrough.sourceShortLabel}）`} singleTarget={single}>
                      副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}） · {single ? <ZeroSub verb="穿透" /> : <>单发估计贯穿最多 <span className="num nw">{passK} 名</span>身后敌军</>}
                    </GroupAoeBox>
                  )}
                </>
              ) : (
                <>
                  <MeleeRhythm line={line} />
                  {line.trample && (
                    <GroupAoeBox dataT={`contact-trample-${sl}`} heading={`近战践踏（${line.trample.sourceShortLabel}）`} singleTarget={single}>
                      半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                      {line.trample.isFixedTrueDamage ? <>副目标固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲</> : <>副目标受 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例伤</>} · 单刀估计波及最多 <span className="num nw">{trampleK} 名</span>副目标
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
    <section className="contact-summary" aria-label="本场快速解析接触面摘要">
      <h3>本场快速解析接触面摘要</h3>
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
                  <p><span className="num nw">{side}{i + 1}</span> · {line.fighter.name} · 首轮 <span className="num nw">{line.firstVolley}</span> / 峰值 <span className="num nw">{line.maxRanged} / {line.count} 人</span> · <Reach fighter={line.fighter} count={line.count} /></p>
                  {line.rangedSplash && (
                    <MixedAoeLine dataT={`contact-splash-${sl}-${i}`} badge="远程溅射" singleTarget={single}>
                      半径 <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> · {single ? <ZeroSub verb="溅射" /> : <>单发波及最多 <span className="num nw">{estimateMixedRangedSplashExtraTargets(line.rangedSplash.radius, enemyRows, enemyTotal)} 名</span>副目标</>}
                    </MixedAoeLine>
                  )}
                  {line.passThrough && (
                    <MixedAoeLine dataT={`contact-pass-${sl}-${i}`} badge="直线穿透" singleTarget={single}>
                      副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span> · {single ? <ZeroSub verb="穿透" /> : <>单发贯穿最多 <span className="num nw">{estimateMixedPassThroughExtraTargets(enemyRows, enemyTotal)} 名</span>副目标</>}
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
                        {line.flankJoinedBeforeFrontCleared && line.flankJoinAt !== null && <> · <span className="num nw">{fmtSec2(line.flankJoinAt)} 秒</span> 侧翼参战</>}
                      </p>
                      {line.trample && (
                        <MixedAoeLine dataT={`contact-trample-${sl}-${rowIndex}`} badge="近战践踏" singleTarget={single}>
                          半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> · 单刀波及最多 <span className="num nw">{estimateMixedTrampleExtraTargets(line.trample.radius, enemyRadii, enemyTotal)} 名</span>副目标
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
          <p className="contact-order-note">普通主攻击按行序优先命中敌方最前存活行。</p>
        </Card>
      </div>
      <p className="note">{hasKite ? <KiteContactBoundary /> : MIXED_BRIEF}</p>
      <ContactDisclosure />
    </section>
  );
}
