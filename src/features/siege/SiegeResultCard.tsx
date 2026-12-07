/** issue 1873：常规/火药攻城主结果卡及与牵引抛石机共用的结果指标/自愈/打不掉原语。 */
import type { ReactNode } from 'react';
import { formatBdrPercent } from '../../domain/damageCore';
import {
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_STONE_DEFENSE_REASON,
  type DecodedSiegeConfig,
  type SiegeBdrBreakdown,
  type SiegeRegenInfo,
  type SiegeResult,
  type SiegeUnbreakableInfo,
} from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import {
  formatRegenAmount,
  formatSiegeDamage,
  formatSiegeRealSeconds,
  formatSiegeSeconds,
  siegeUnbuildableReason,
  siegeUntrainableReason,
  type SiegeConditionSummary,
} from './siegeDisplay';

const ONE_REASON = new Set([SIEGE_MANGONEL_REASON, SIEGE_STONE_DEFENSE_REASON]);
const unverifiedBody = (reason: string) => (ONE_REASON.has(reason) ? reason : `${reason} 核实前不显示击数与用时，避免给出错误数字。`);

export function SiegeBdrCallout({ bdr }: { bdr: SiegeBdrBreakdown }) {
  const keepMul = Number((1 - bdr.rate).toFixed(2));
  return (
    <p className="siege-callout siege-callout-bdr ds-row" data-testid="siege-bdr-note">
      <Icon name="shield-half" />
      <span>
        波斯堡垒生效：基础近战与穿刺伤害全额保留（<span className="num nw">{formatSiegeDamage(bdr.baseDamage)}</span>），仅各类额外建筑伤害减免{' '}
        <span className="num nw">{formatBdrPercent(bdr.rate)}</span>（
        <span className="num nw">
          {formatSiegeDamage(bdr.rawBonusDamage)} × {keepMul} = {formatSiegeDamage(bdr.reducedBonusDamage)}
        </span>
        ）。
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
            <span className="num nw">{formatSiegeSeconds(regen.withoutRegenGameSeconds)} 秒</span>）
          </>
        )}
      </span>
    </p>
  );
}

export function SiegeDefenseBadges({ bdr, regen }: { bdr?: SiegeBdrBreakdown; regen?: SiegeRegenInfo }) {
  return (
    <>
      {bdr && (
        <span className="siege-cond siege-cond-bdr" data-testid="siege-cond-bdr">
          <Icon name="shield-half" />
          <span>
            额外伤减免 <span className="num nw">{formatBdrPercent(bdr.rate)}</span>（基础伤全额）
          </span>
        </span>
      )}
      {regen && (
        <span className="siege-cond siege-cond-regen" data-testid="siege-cond-regen">
          <Icon name="heart-pulse" />
          <span>
            自愈 <span className="num nw">{regen.regenPerMin} HP/分</span>
          </span>
        </span>
      )}
    </>
  );
}

export function SiegeVerifiedBody({
  result,
  volleyDamage,
  hitsLabel,
  shotLabel,
  zeroRealAsZero = false,
}: {
  result: Extract<SiegeResult, { verified: true }>;
  volleyDamage: number;
  hitsLabel: string;
  shotLabel: string;
  zeroRealAsZero?: boolean;
}) {
  return (
    <>
      <dl className="siege-metrics ds-grid-2-sm">
        <div>
          <dt>{hitsLabel}</dt>
          <dd className="num" data-testid="siege-hits">
            {result.hits}
          </dd>
        </div>
        <div className="siege-primary">
          <dt>游戏秒</dt>
          <dd className="num" data-testid="siege-game-seconds">
            {formatSiegeSeconds(result.gameSeconds)}
          </dd>
          {result.hits === 1 && (
            <span className="siege-first-kill nw" data-testid="siege-first-kill">
              首轮击毁 · <span className="num nw">0 秒</span>
            </span>
          )}
        </div>
        <div>
          <dt>现实秒</dt>
          <dd className="num" data-testid="siege-real-seconds">
            {zeroRealAsZero && result.realSeconds === 0 ? '0' : formatSiegeRealSeconds(result.realSeconds)}
          </dd>
        </div>
      </dl>
      <dl className="siege-breakdown ds-grid-2-sm" data-testid="siege-breakdown">
        <div>
          <dt>{shotLabel}</dt>
          <dd className="num" data-testid="siege-shot-damage">
            {formatSiegeDamage(result.damage)}
          </dd>
        </div>
        {result.regen ? (
          <div>
            <dt>轮间自愈上限</dt>
            <dd className="num nw" data-testid="siege-regen-interval">
              +{formatRegenAmount(result.regen.regenPerInterval)} HP
            </dd>
          </div>
        ) : (
          <div>
            <dt>每轮总伤害</dt>
            <dd className="num" data-testid="siege-volley-damage">
              {formatSiegeDamage(volleyDamage)}
            </dd>
          </div>
        )}
        <div>
          <dt>目标生命</dt>
          <dd className="num nw" data-testid="siege-target-hp">
            {result.targetHp} HP
          </dd>
        </div>
      </dl>
      {result.bdr && <SiegeBdrCallout bdr={result.bdr} />}
      {result.regen && <SiegeRegenCallout regen={result.regen} showWithoutRegen={result.hits > 1} />}
    </>
  );
}

export function SiegeUnbreakableSection({ ub, beforeBanner }: { ub: SiegeUnbreakableInfo; beforeBanner?: ReactNode }) {
  return (
    <section className="siege-unbreakable" data-testid="siege-unbreakable" role="status" aria-labelledby="siege-unverified-why">
      {beforeBanner}
      <div className="siege-unbreakable-banner">
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>持续打不掉（净伤 ≤ 0）</span>
        </h2>
      </div>
      <p className="siege-unbreakable-lead">单轮齐射未击毁目标，且两轮间隔回复已完全抵消本轮伤害，不输出无限耗时。</p>
      <dl className="siege-breakdown ds-grid-2-sm" data-testid="siege-breakdown">
        <div>
          <dt>每轮总伤害</dt>
          <dd className="num">{formatSiegeDamage(ub.volleyDamage)}</dd>
        </div>
        <div>
          <dt>轮间自愈上限</dt>
          <dd className="num nw">+{formatRegenAmount(ub.regenPerInterval)} HP</dd>
        </div>
        <div>
          <dt>目标满血</dt>
          <dd className="num nw">{ub.targetHp} HP</dd>
        </div>
      </dl>
      {ub.bdr && <SiegeBdrCallout bdr={ub.bdr} />}
      <SiegeRegenCallout regen={{ regenPerMin: ub.regenPerMin }} showWithoutRegen={false} />
      <p className="siege-note siege-unbreakable-guide">可增加攻方数量、勾选攻方科技，或更换更高单轮爆发的攻城单位。</p>
    </section>
  );
}

export function SiegeResultFoot({ showSpeedFormula = false }: { showSpeedFormula?: boolean }) {
  return (
    <div className="siege-result-foot">
      {showSpeedFormula && (
        <span>
          现实秒 = 游戏秒 ÷ <span className="num">1.7</span>（标准速度）
        </span>
      )}
      <span className="siege-data">
        <Icon name="database" />
        <span className="num">DE {__DATA_SOURCES__.patch.build}</span>
      </span>
    </div>
  );
}

interface SiegeResultCardProps {
  u: Unit;
  b: Building;
  config: DecodedSiegeConfig;
  counter: '头' | '台';
  result: SiegeResult;
  conditions: SiegeConditionSummary;
}

export function SiegeResultCard({ u, b, config, counter, result, conditions }: SiegeResultCardProps) {
  if (result.verified) {
    return (
      <section className="siege-result" data-testid="siege-result" aria-labelledby="siege-result-title">
        <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>
          <span className="num nw">
            {config.n} {counter}
          </span>
          {u.zh} 拆 {b.zh}
        </h2>
        <div className="siege-conds ds-row-sm" data-testid="siege-conditions">
          <span className={conditions.attackerAgeCustom ? 'siege-cond siege-cond-active nw' : 'siege-cond nw'}>{conditions.civText}</span>
          <span className={conditions.techActive ? 'siege-cond siege-cond-active' : 'siege-cond siege-cond-muted'}>
            {conditions.techActive && <Icon name="flask-conical" />}
            <span>{conditions.techText}</span>
          </span>
          <span
            className={conditions.targetAgeCustom ? 'siege-cond siege-cond-active siege-cond-target' : 'siege-cond siege-cond-target'}
            data-testid="siege-cond-target"
          >
            <span className="nw">{conditions.targetAgeText}</span>
            <span aria-hidden="true"> · </span>
            <span className="num nw">{result.targetHp} HP</span>
          </span>
          {conditions.armorText && <span className="siege-cond">{conditions.armorText}</span>}
          <SiegeDefenseBadges bdr={result.bdr} regen={result.regen} />
        </div>
        <SiegeVerifiedBody result={result} volleyDamage={result.damage * config.n} hitsLabel="击数" shotLabel="单击伤害" />
        <SiegeResultFoot showSpeedFormula />
      </section>
    );
  }

  if (result.code === 'unbreakable' && result.unbreakable) return <SiegeUnbreakableSection ub={result.unbreakable} />;

  if (result.code === 'untrainable' || result.code === 'unbuildable') {
    const isUntrainable = result.code === 'untrainable';
    return (
      <section className="siege-result siege-state-warn" data-testid="siege-unverified" data-state={result.code} role="status" aria-labelledby="siege-unverified-why">
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>{isUntrainable ? '该文明不可训练' : '该守方文明无法建造此建筑'}</span>
        </h2>
        <p data-testid="siege-unverified-reason">{isUntrainable ? siegeUntrainableReason(u, config.civ) : siegeUnbuildableReason(b, config.dciv)}</p>
      </section>
    );
  }

  return (
    <section className="siege-unverified" data-testid="siege-unverified" role="status" aria-labelledby="siege-unverified-why">
      <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
        <Icon name="circle-alert" />
        {SIEGE_MANGONEL_IDS.includes(u.id) ? '规则未核实' : '数据未核实'}，暂不计算
      </h2>
      <p data-testid="siege-unverified-reason">{unverifiedBody(result.reason)}</p>
      <div className="siege-gap-feedback ds-row-wrap">
        <FeedbackLink kind="data" label="反馈数据缺口" />
      </div>
    </section>
  );
}
