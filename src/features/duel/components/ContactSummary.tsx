import type { ReactNode } from 'react';
import type { ContactSummary as Contact, FightEnd } from '../../../domain/contactFight';
import type { Fighter } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import {
  estimateMixedTrampleExtraTargets,
  estimateTrampleExtraTargets,
  formatTrampleFixed,
  formatTramplePercent,
  formatTrampleRadius,
  type MeleeTrampleInfo,
} from '../../../domain/meleeTrample';
import {
  estimateMixedPassThroughExtraTargets,
  estimateMixedRangedSplashExtraTargets,
  estimatePassThroughExtraTargets,
  estimateRangedSplashExtraTargets,
  formatRangedAoeFixed,
  formatRangedAoePercent,
  formatRangedAoeRadius,
  type PassThroughInfo,
  type RangedSplashInfo,
} from '../../../domain/rangedAoe';
import { hasAnyKiteEnabled } from '../logic/duelKiteView';
import { KiteContactBoundary, KiteSummaryCard } from './KiteSummaryCard';
import '../contact-summary.css';

export const CONTACT_MODEL = '空间接触面与接敌先手模型（一维近似）';
export const CONTACT_BOUNDARY =
  '群战按一维近似模拟接敌与占位；已计入常规近战圆形践踏、单发主弹的远程溅射与直线穿透的一维分散扣血估算（不含真实客户端几何站位、散开与躲炮、距离衰减）。未计入绕路包抄、阵型几何、地形高地、拉扯、弹道飞行偏移、攻击地面、多弹丸与蓄力的溅射和穿透、近战定向穿透、落点燃烧、友军误伤、治疗和招降。可用于比较方案，不能据此判断实战胜率。';
export const STOP_LABELS = {
  timeout: '达到模拟时限，暂无胜者',
  limit: '达到计算上限，暂无胜者',
  disengaged: '双方脱离接战，暂无胜者',
} as const;

interface Line {
  fighter: Fighter;
  count: number;
  maxMelee: number;
  maxRanged: number;
  trample?: MeleeTrampleInfo;
  rangedSplash?: RangedSplashInfo;
  passThrough?: PassThroughInfo;
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="contact-card">
      <h4>{title}</h4>
      {children}
    </div>
  );
}

function Reach({ fighter, count }: { fighter: Fighter; count: number }) {
  const minRange = fighter.contact?.minRange ?? 0;
  return (
    <>
      射程 <span className="num nw">{formatHp(fighter.rng)} 格</span>
      {minRange > 0 &&
        (count > 1 ? (
          <>
            {' '}
            · 最小射程 <span className="num nw">{formatHp(minRange)} 格</span>（贴脸时仅前排 <span className="num nw">&lt; {formatHp(minRange)} 格</span>{' '}
            停火，后排纵深仍可开火） <span className="contact-depth-badge ds-pill ds-tone-link">已按纵深排数区分停火</span>
          </>
        ) : (
          <>
            {' '}
            · 最小射程 <span className="num nw">{formatHp(minRange)} 格</span>，低于最小射程时无法开火
          </>
        ))}
    </>
  );
}

function ContactTime({ value }: { value: Contact }) {
  if (value.meleeAt === null) return null;
  const kite = value.kite;
  const afterCap = Boolean(
    kite &&
    ((kite.a.capHit && kite.a.capHitAt !== null && value.meleeAt >= kite.a.capHitAt - 1e-9) ||
      (kite.b.capHit && kite.b.capHitAt !== null && value.meleeAt >= kite.b.capHitAt - 1e-9)),
  );
  return (
    <p>
      近战开始接敌于 <span className="num nw">{formatHp(value.meleeAt)} 秒</span>
      {afterCap && '（触底后）'}
    </p>
  );
}

function Opening({ value, standingDeltaVolleys = 0 }: { value: Contact; standingDeltaVolleys?: number }) {
  const opening = value.firstStrike;
  return (
    <>
      {opening ? (
        <p>
          <strong>{opening.side.toUpperCase()} 方射程先手窗口</strong> · <span className="num nw">{formatHp(opening.duration)} 秒</span> ·{' '}
          {opening.volleys > 0 ? (
            <>
              <span className="num nw">{opening.volleys} 轮齐射</span>
              {standingDeltaVolleys > 0 && (
                <span className="kite-delta" data-t="kite-opening-delta">
                  （较站桩 <span className="num nw">+{standingDeltaVolleys} 轮</span>）
                </span>
              )}
            </>
          ) : (
            '接敌前未开火'
          )}
        </p>
      ) : (
        <p>双方无射程先手窗口。</p>
      )}
      {value.firstFire && value.firstFire !== 'both' && <p>{value.firstFire.toUpperCase()} 方率先出手。</p>}
      <ContactTime value={value} />
    </>
  );
}

function MeleeCount({ line }: { line: Line }) {
  return (
    <span className="num nw">
      最多 {line.maxMelee} / {line.count} 人
    </span>
  );
}

export function GroupContact({
  value,
  status,
  a,
  b,
  standingDeltaVolleys = 0,
}: {
  value: Contact;
  status?: FightEnd;
  a: Line;
  b: Line;
  standingDeltaVolleys?: number;
}) {
  const ranged = a.fighter.ranged || b.fighter.ranged;
  const hasKite = hasAnyKiteEnabled(value.kite);
  return (
    <section className="contact-summary" data-t="duel-contact-boundary" aria-label={CONTACT_MODEL}>
      <h3>{CONTACT_MODEL}</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && value.kite && <KiteSummaryCard kite={value.kite} status={status} headingLevel={4} />}
        {ranged && value.firstStrike && (
          <Card title="接敌与远程先手">
            <Opening value={value} standingDeltaVolleys={standingDeltaVolleys} />
          </Card>
        )}
        {(
          [
            ['A', a, b],
            ['B', b, a],
          ] as const
        ).map(([side, line, foe]) => {
          const singleTarget = foe.count <= 1;
          const sideLower = side.toLowerCase();
          const trampleK =
            !line.fighter.ranged && line.trample
              ? estimateTrampleExtraTargets(line.trample.radius, foe.fighter.contact?.radiusX, foe.fighter.contact?.radiusY, foe.count)
              : 0;
          const splashK =
            line.fighter.ranged && line.rangedSplash
              ? estimateRangedSplashExtraTargets(line.rangedSplash.radius, foe.fighter.contact?.radiusX, foe.fighter.contact?.radiusY, foe.count)
              : 0;
          const passK = line.fighter.ranged && line.passThrough ? estimatePassThroughExtraTargets(foe.fighter.contact?.radiusX, foe.count) : 0;
          return (
            <Card key={side} title={`${side} · ${line.fighter.name}`}>
              <p>
                <strong>{line.fighter.ranged ? '射程内可出手' : '近战同时可出手'}</strong>
              </p>
              {line.fighter.ranged ? (
                <>
                  <p className="num nw">
                    最多 {line.maxRanged} / {line.count} 个
                  </p>
                  <p>
                    <Reach fighter={line.fighter} count={line.count} />
                  </p>
                  {line.rangedSplash && (
                    <div className="contact-trample" data-t={`contact-splash-${sideLower}`}>
                      <p className="contact-trample-head">
                        <strong>远程溅射（{line.rangedSplash.sourceShortLabel}）</strong>
                        <span className={`contact-trample-badge${singleTarget ? ' is-neutral num nw' : ' nw'}`}>{singleTarget ? '敌方仅 1 人' : '已计入'}</span>
                      </p>
                      <p className="contact-trample-detail">
                        半径 <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> ·{' '}
                        {line.rangedSplash.isFixedTrueDamage ? (
                          <>
                            副目标固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲
                          </>
                        ) : (
                          <>
                            副目标受 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例伤
                          </>
                        )}{' '}
                        ·{' '}
                        {singleTarget ? (
                          <>
                            本场副目标数为{' '}
                            <span className="nw">
                              <span className="num">0</span>，
                            </span>
                            不触发溅射副伤
                          </>
                        ) : (
                          <>
                            单发估计波及最多 <span className="num nw">{splashK} 名</span>副目标（分散扣血，与上方可出手数量分开估算）
                          </>
                        )}
                      </p>
                    </div>
                  )}
                  {line.passThrough && (
                    <div className="contact-trample" data-t={`contact-pass-${sideLower}`}>
                      <p className="contact-trample-head">
                        <strong>直线穿透（{line.passThrough.sourceShortLabel}）</strong>
                        <span className={`contact-trample-badge${singleTarget ? ' is-neutral num nw' : ' nw'}`}>{singleTarget ? '敌方仅 1 人' : '已计入'}</span>
                      </p>
                      <p className="contact-trample-detail">
                        副伤 <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}） ·{' '}
                        {singleTarget ? (
                          <>
                            本场副目标数为{' '}
                            <span className="nw">
                              <span className="num">0</span>，
                            </span>
                            不触发穿透副伤
                          </>
                        ) : (
                          <>
                            单发估计贯穿最多 <span className="num nw">{passK} 名</span>身后敌军（各自按护甲结算，与上方可出手数量分开估算）
                          </>
                        )}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>
                    <MeleeCount line={line} />
                  </p>
                  <p>
                    贴身占位，后排递补。
                    {line.fighter.rng > 0 && (
                      <>
                        短近战射程 <span className="num nw">{formatHp(line.fighter.rng)} 格</span>，可从更深处出手。
                      </>
                    )}
                  </p>
                  {line.trample && (
                    <div className="contact-trample" data-t={`contact-trample-${sideLower}`}>
                      <p className="contact-trample-head">
                        <strong>近战践踏（{line.trample.sourceShortLabel}）</strong>
                        <span className={`contact-trample-badge${singleTarget ? ' is-neutral num nw' : ' nw'}`}>{singleTarget ? '敌方仅 1 人' : '已计入'}</span>
                      </p>
                      <p className="contact-trample-detail">
                        半径 <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                        {line.trample.isFixedTrueDamage ? (
                          <>
                            副目标固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲
                          </>
                        ) : (
                          <>
                            副目标受 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例伤
                          </>
                        )}{' '}
                        · 单刀估计波及最多 <span className="num nw">{trampleK} 名</span>副目标（分散扣血，与上方可出手人数分开估算）
                      </p>
                    </div>
                  )}
                </>
              )}
            </Card>
          );
        })}
      </div>
      {(!ranged || !value.firstStrike) && <ContactTime value={value} />}
      <p className="note">{hasKite ? <KiteContactBoundary /> : CONTACT_BOUNDARY}</p>
    </section>
  );
}

export function MixedContact({
  value,
  status,
  a,
  b,
  standingDeltaVolleys = 0,
}: {
  value: Contact;
  status?: FightEnd;
  a: Line[];
  b: Line[];
  standingDeltaVolleys?: number;
}) {
  const lines = [...a, ...b];
  const hasKite = hasAnyKiteEnabled(value.kite);
  return (
    <section className="contact-summary" aria-label="本场接触面与接敌摘要">
      <h3>本场接触面与接敌摘要</h3>
      <div className="contact-cards ds-grid-2-sm">
        {hasKite && value.kite && <KiteSummaryCard kite={value.kite} mixed status={status} headingLevel={4} />}
        {lines.some((line) => line.fighter.ranged) && (
          <Card title="接敌与远程先手">
            <Opening value={value} standingDeltaVolleys={standingDeltaVolleys} />
            {(
              [
                ['a', a, b],
                ['b', b, a],
              ] as const
            ).flatMap(([sideLower, army, foeArmy]) => {
              const enemyTotal = foeArmy.reduce((sum, l) => sum + l.count, 0);
              const enemyRows = foeArmy.map((l) => ({ rx: l.fighter.contact?.radiusX, ry: l.fighter.contact?.radiusY, count: l.count }));
              const singleTarget = enemyTotal <= 1;
              return army.flatMap((line, rowIndex) => {
                if (!line.fighter.ranged) return [];
                return [
                  <div key={`${sideLower}-${rowIndex}`}>
                    <p>
                      {line.fighter.name} · <Reach fighter={line.fighter} count={line.count} />
                    </p>
                    {line.rangedSplash && (
                      <p className={`contact-trample-sub${singleTarget ? ' is-neutral' : ''}`} data-t={`contact-splash-${sideLower}-${rowIndex}`}>
                        <span className={`contact-trample-badge${singleTarget ? ' is-neutral' : ''} nw`}>远程溅射</span> 半径{' '}
                        <span className="num nw">{formatRangedAoeRadius(line.rangedSplash.radius)} 格</span> ·{' '}
                        {line.rangedSplash.isFixedTrueDamage ? (
                          <>
                            固定 <span className="num nw">{formatRangedAoeFixed(line.rangedSplash.damage)} 点</span>无视护甲
                          </>
                        ) : (
                          <>
                            按 <span className="num nw">{formatRangedAoePercent(line.rangedSplash.damage)}%</span> 比例（各排按自身护甲结算）
                          </>
                        )}{' '}
                        ·{' '}
                        {singleTarget ? (
                          <>
                            本场副目标数为{' '}
                            <span className="nw">
                              <span className="num">0</span>，
                            </span>
                            不触发溅射副伤
                          </>
                        ) : (
                          <>
                            单发估计波及最多{' '}
                            <span className="num nw">{estimateMixedRangedSplashExtraTargets(line.rangedSplash.radius, enemyRows, enemyTotal)} 名</span>
                            副目标（同排优先，半径内顺延后排）
                          </>
                        )}
                      </p>
                    )}
                    {line.passThrough && (
                      <p className={`contact-trample-sub${singleTarget ? ' is-neutral' : ''}`} data-t={`contact-pass-${sideLower}-${rowIndex}`}>
                        <span className={`contact-trample-badge${singleTarget ? ' is-neutral' : ''} nw`}>直线穿透</span> 副伤{' '}
                        <span className="num nw">{formatRangedAoePercent(line.passThrough.ratio)}%</span>（{line.passThrough.ratioOriginShort}） ·{' '}
                        {singleTarget ? (
                          <>
                            本场副目标数为{' '}
                            <span className="nw">
                              <span className="num">0</span>，
                            </span>
                            不触发穿透副伤
                          </>
                        ) : (
                          <>
                            单发估计贯穿最多 <span className="num nw">{estimateMixedPassThroughExtraTargets(enemyRows, enemyTotal)} 名</span>
                            副目标（可穿入紧邻后排，各排按自身护甲结算）
                          </>
                        )}
                      </p>
                    )}
                  </div>,
                ];
              });
            })}
          </Card>
        )}
        {lines.some((line) => !line.fighter.ranged) && (
          <Card title="前排近战接触人数">
            {(
              [
                ['A', a, b],
                ['B', b, a],
              ] as const
            ).map(([side, army, foeArmy]) => {
              const enemyTotal = foeArmy.reduce((sum, l) => sum + l.count, 0);
              const enemyRadii = foeArmy.map((l) => ({ rx: l.fighter.contact?.radiusX, ry: l.fighter.contact?.radiusY }));
              const singleTarget = enemyTotal <= 1;
              const sideLower = side.toLowerCase();
              const meleeRows = army.map((line, rowIndex) => ({ line, rowIndex })).filter(({ line }) => !line.fighter.ranged);
              return (
                <div key={side}>
                  {meleeRows.length === 0 ? (
                    <p>{side} 方无近战单位</p>
                  ) : (
                    meleeRows.map(({ line, rowIndex }) => (
                      <div key={rowIndex}>
                        <p>
                          {side} · {line.fighter.name} · <MeleeCount line={line} />
                        </p>
                        {line.trample && (
                          <p className={`contact-trample-sub${singleTarget ? ' is-neutral' : ''}`} data-t={`contact-trample-${sideLower}-${rowIndex}`}>
                            <span className={`contact-trample-badge${singleTarget ? ' is-neutral' : ''} nw`}>近战践踏</span> 半径{' '}
                            <span className="num nw">{formatTrampleRadius(line.trample.radius)} 格</span> ·{' '}
                            {line.trample.isFixedTrueDamage ? (
                              <>
                                固定 <span className="num nw">{formatTrampleFixed(line.trample.damage)} 点</span>无视护甲
                              </>
                            ) : (
                              <>
                                按 <span className="num nw">{formatTramplePercent(line.trample.damage)}%</span> 比例（各排按自身护甲结算）
                              </>
                            )}{' '}
                            · 单刀估计波及最多{' '}
                            <span className="num nw">{estimateMixedTrampleExtraTargets(line.trample.radius, enemyRadii, enemyTotal)} 名</span>
                            副目标（同排优先，半径内顺延后排）
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </Card>
        )}
        <Card title="受击顺序">
          <p>A · {a.map((line) => line.fighter.name).join(' / ')}</p>
          <p>B · {b.map((line) => line.fighter.name).join(' / ')}</p>
        </Card>
      </div>
      <p className="note">{hasKite ? <KiteContactBoundary /> : CONTACT_BOUNDARY}</p>
    </section>
  );
}
