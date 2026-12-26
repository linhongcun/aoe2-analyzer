/** issue 2613：「计算方式」两层可复算明细（护甲类逐行拆解 + 动态保底 1 伤 + 1v1 口径 + 整队齐射与自愈复算）。 */
import type { ReactNode } from 'react';
import { formatBdrPercent, type DamageRow } from '../../domain/damageCore';
import type { SiegeBdrBreakdown, SiegeRegenInfo, SiegeResult } from '../../domain/siege';
import { Icon } from '../../shared/ui/Icon';
import {
  formatRegenAmount,
  formatSiegeDamage,
  formatSiegeExact,
  formatSiegeRealSeconds,
  formatSiegeSeconds,
} from './siegeDisplay';

export function SiegeBdrCallout({ bdr }: { bdr: SiegeBdrBreakdown }) {
  const keepMul = Number((1 - bdr.rate).toFixed(4));
  return (
    <p className="siege-callout siege-callout-bdr ds-row" data-testid="siege-bdr-note">
      <Icon name="shield-half" />
      <span>
        波斯堡垒生效：基础近战与穿刺伤害全额保留（<span className="num nw">{formatSiegeExact(bdr.baseDamage)}</span>），仅各类额外建筑伤害减免{' '}
        <span className="num nw">{formatBdrPercent(bdr.rate)}</span>（
        <span className="num nw">{formatSiegeExact(bdr.rawBonusDamage)} × {formatSiegeExact(keepMul)} = {formatSiegeExact(bdr.reducedBonusDamage)}</span>）。
      </span>
    </p>
  );
}

export function SiegeRegenCallout({
  regen,
  showWithoutRegen,
}: {
  regen: Pick<SiegeRegenInfo, 'regenPerMin'> & Partial<SiegeRegenInfo>;
  showWithoutRegen: boolean;
}) {
  return (
    <p className="siege-callout siege-callout-regen ds-row" data-testid="siege-regen-note">
      <Icon name="heart-pulse" />
      <span>
        自愈假设：按连续自愈 <span className="num nw">{regen.regenPerMin} HP/游戏分</span>（约{' '}
        <span className="num nw">{formatRegenAmount(regen.regenPerMin / 60)} HP/游戏秒</span>）估算轮间回复且不高于满血；游戏客户端具体回血节拍未实测。
        {showWithoutRegen && regen.withoutRegenHits !== undefined && regen.withoutRegenGameSeconds !== undefined && (
          <>
            （关闭强化堡垒为 <span className="num nw">{regen.withoutRegenHits} 轮</span> ·{' '}
            <span className="num nw">{formatSiegeSeconds(regen.withoutRegenGameSeconds)} 游戏秒</span>）
          </>
        )}
      </span>
    </p>
  );
}

/** 复用单击伤害拆解与动态保底说明（正常结果展开区与持续打不掉共用）。 */
export function SiegeDamageBreakdownLayer({
  damageBreakdown,
  minimumDamageFloor,
}: {
  damageBreakdown: readonly DamageRow[];
  minimumDamageFloor: boolean;
}) {
  const rawDamageSum = damageBreakdown.reduce((sum, row) => sum + row.damage, 0);
  return (
    <div className="siege-calc-layer" data-testid="siege-damage-layer">
      <h3 className="siege-calc-subhead">单击伤害</h3>
      <p className="siege-calc-rule">每类攻击先减同类护甲，低于 0 按 0 计。按 1v1 计算，计入双方各自的本方常驻团队加成，不含盟友加成。</p>
      {damageBreakdown.length > 0 && (
        <ul className="siege-dmg-list" data-testid="siege-damage-breakdown">
          {damageBreakdown.map((row) => {
            const reduced = row.bonusDamageReduction !== undefined && row.rawDamage !== undefined;
            const keepPct = reduced ? Math.round((1 - row.bonusDamageReduction!) * 100) : 100;
            return (
              <li key={row.category} className="siege-dmg-row">
                <span className="siege-dmg-cat">{row.category}</span>
                <span className="siege-dmg-expr num nw">攻 {formatSiegeExact(row.attack)} − 甲 {formatSiegeExact(row.armor)}</span>
                <span className="siege-dmg-out">
                  {reduced ? (
                    <>
                      <span className="siege-dmg-bdr num nw">折减前 {formatSiegeExact(row.rawDamage!)} · 保留 {keepPct}%</span>
                      {' '}
                      <strong className="num nw">贡献 {formatSiegeExact(row.damage)} 伤</strong>
                    </>
                  ) : (
                    <strong className="num nw">贡献 {formatSiegeExact(row.damage)} 伤</strong>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {minimumDamageFloor && (
        <p className="siege-floor-note" data-testid="siege-floor-note">
          合计 <span className="num nw">{formatSiegeExact(rawDamageSum)} 伤</span>，触发最低 <span className="num nw">1 伤</span>保底。
        </p>
      )}
    </div>
  );
}

export function SiegeCalcDetails({
  result,
  count,
  interval,
  realText,
  showGarrisonNote,
  boundaryNotes,
  hasSpeedTechNote = false,
  extraHowNotes,
}: {
  result: Extract<SiegeResult, { verified: true }>;
  count: number;
  interval: number;
  realText: string;
  showGarrisonNote: boolean;
  boundaryNotes: readonly string[];
  hasSpeedTechNote?: boolean;
  extraHowNotes?: ReactNode;
}) {
  const rg = result.ramGarrison;
  const volleyDamage = result.damage * count;
  const hasFractionalDamage = !Number.isInteger(result.damage) || !Number.isInteger(volleyDamage);
  const netPerVolley = result.regen ? volleyDamage - result.regen.regenPerInterval : null;
  const extraHits = Math.max(0, result.hits - 1);
  const remainAfterFirst = Math.max(0, result.targetHp - volleyDamage);

  return (
    <details className="siege-calc-details" data-testid="siege-calc-details">
      <summary className="siege-calc-summary">
        <span className="ds-row-sm"><Icon name="calculator" /><span>计算方式</span></span>
        <Icon name="chevron-down" className="ic siege-calc-chevron" />
      </summary>
      <div className="siege-calc-body ds-text2-sm">
        {rg && rg.infantryCount > 0 && (
          <div className="siege-calc-layer" data-testid="siege-ram-gar-calc">
            <p>
              驻步兵加成（所有建筑）<span aria-hidden="true">　</span>
              <span className="num nw">+10 × {rg.infantryCount} = +{rg.buildingAttackBonus}</span>
            </p>
            <p>
              <span className="num nw">{formatSiegeExact(rg.baseAllBuildingAttack)} + {rg.buildingAttackBonus} = {formatSiegeExact(rg.effectiveAllBuildingAttack)}</span>，驻兵加成不受攻击科技放大。
            </p>
          </div>
        )}
        <SiegeDamageBreakdownLayer
          damageBreakdown={result.damageBreakdown}
          minimumDamageFloor={result.minimumDamageFloor}
        />

        <div className="siege-calc-layer" data-testid="siege-volley-layer">
          <h3 className="siege-calc-subhead">整队齐射</h3>
          <p>
            整队每轮伤害 = <span className="num nw">{formatSiegeExact(result.damage)} × {count} = {formatSiegeExact(volleyDamage)}</span>
            {hasFractionalDamage && (
              <>（摘要近似显示 <span className="num nw">{formatSiegeDamage(result.damage)}</span> / <span className="num nw">{formatSiegeDamage(volleyDamage)}</span>，轮数按原精度计算）</>
            )}
            。
          </p>
          {result.regen && netPerVolley !== null ? (
            <p data-testid="siege-regen-formula">
              轮间自愈上限 = <span className="num nw">+{formatRegenAmount(result.regen.regenPerInterval)} HP</span>
              （<span className="num nw">{result.regen.regenPerMin} HP/游戏分</span> × <span className="num nw">{formatSiegeExact(interval)} 秒</span> ÷ <span className="num">60</span>）；
              {result.hits === 1 ? (
                <>首轮击毁，无需轮间回复（共 <span className="num nw">1 轮</span>）。</>
              ) : (
                <>
                  每轮净损 = <span className="num nw">{formatSiegeExact(volleyDamage)} − {formatRegenAmount(result.regen.regenPerInterval)} = {formatSiegeExact(netPerVolley)} HP</span>；
                  首轮后剩余 <span className="num nw">{formatSiegeExact(remainAfterFirst)} HP</span>，追加 <span className="num nw">{extraHits} 轮</span>（共 <span className="num nw">{result.hits} 轮</span>，关闭自愈为 <span className="num nw">{result.regen.withoutRegenHits} 轮</span> · <span className="num nw">{formatSiegeSeconds(result.regen.withoutRegenGameSeconds)} 游戏秒</span>）。
                </>
              )}
            </p>
          ) : (
            <p>
              轮数 = 向上取整（<span className="num nw">{result.targetHp}</span> ÷ <span className="num nw">{formatSiegeExact(volleyDamage)}</span>）= <span className="num nw">{result.hits} 轮</span>。
            </p>
          )}
          <p>
            {result.hits === 1 ? (
              <>首轮在 <span className="num nw">0 游戏秒</span> 即击毁目标，因此游戏用时与现实用时均为 <span className="num nw">0 秒</span>。</>
            ) : (
              <>
                首轮从 <span className="num">0</span> 起，游戏秒 = (<span className="num">{result.hits}</span> − <span className="num">1</span>) ×{' '}
                <span className="num nw">{formatSiegeExact(interval)}</span> = <span className="num nw">{formatSiegeSeconds(result.gameSeconds)} 游戏秒</span>；现实秒 ={' '}
                <span className="num nw">{formatSiegeSeconds(result.gameSeconds)}</span> ÷ <span className="num">1.7</span> = <span className="num nw">{realText || formatSiegeRealSeconds(result.realSeconds)} 秒</span>。
              </>
            )}
          </p>
          {result.bdr && <SiegeBdrCallout bdr={result.bdr} />}
          {result.bdr && rg && rg.infantryCount > 0 && (
            <p className="siege-note" data-testid="siege-bdr-ram-note">波斯堡垒对驻兵增加的建筑伤害也按额外伤害减免，尚未经游戏实测。</p>
          )}
          {rg && (
            <div className="siege-calc-layer" data-testid="siege-march-calc">
              <h3 className="siege-calc-subhead">接敌前行军参考</h3>
              <p>
                移速 = <span className="num nw">{rg.baseSpeed.toFixed(2)} + 0.05 × {rg.infantryCount} = {rg.effectiveSpeed.toFixed(2)} 格/秒</span>；
                <span className="num nw">10 格</span>参考用时约 <span className="num nw">{rg.march10TilesSeconds.toFixed(1)} 秒</span>。
              </p>
              {hasSpeedTechNote && rg.infantryCount > 0 && (
                <p className="siege-note" data-testid="siege-speed-theory-note">蒙古操练或蜀的移速加成先乘，驻步兵加速后加。叠加顺序为理论估算。</p>
              )}
              <p className="siege-note">不含步兵训练费、车毁后弹出、守方驻军、还击或维修。</p>
            </div>
          )}
          {result.regen && <SiegeRegenCallout regen={result.regen} showWithoutRegen={result.hits > 1} />}
          {boundaryNotes.map((note) => (
            <p key={note} className="siege-boundary-note" data-testid="siege-boundary-note">{note}</p>
          ))}
          {showGarrisonNote && <p data-testid="siege-garrison-calc">按未驻军计算，不计驻军额外火力、守方反击或村民维修。</p>}
          {extraHowNotes}
        </div>
      </div>
    </details>
  );
}
