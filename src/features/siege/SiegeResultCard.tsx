/** 攻城拆建筑主结果卡与牵引抛石机共用的结果指标、计算方式明细、自愈/减伤与异常态原语。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../data';
import { formatBdrPercent } from '../../domain/damageCore';
import {
  SIEGE_AGE_LABELS,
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
import { UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import {
  formatRegenAmount,
  formatSiegeDamage,
  formatSiegeExact,
  formatSiegeRealSeconds,
  formatSiegeSeconds,
  siegeShowsGarrisonNote,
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
            <span className="num nw">{formatSiegeSeconds(regen.withoutRegenGameSeconds)} 游戏秒</span>）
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

export function SiegeTwoLineConditions({
  b,
  config,
  attackTechNames,
  armorTechNames,
  bdr,
  regen,
  extraBadge,
}: {
  b: Building;
  config: DecodedSiegeConfig;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
  bdr?: SiegeBdrBreakdown;
  regen?: SiegeRegenInfo;
  extraBadge?: ReactNode;
}) {
  const atkCivZh = config.civ ? (civByEn(config.civ)?.zh ?? config.civ) : '不限文明';
  const defCivZh = config.dciv ? (civByEn(config.dciv)?.zh ?? config.dciv) : '通用';
  const showGarrisonNote = siegeShowsGarrisonNote(b, config.dciv);
  return (
    <div className="siege-cond-lines" data-testid="siege-conditions">
      <div className="siege-cond-row">
        <span className="siege-cond-k">攻方</span>
        <span className="siege-cond-v">
          <span className="nw">{atkCivZh}</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{SIEGE_AGE_LABELS[config.aage]}时代</span>
          <span aria-hidden="true"> · </span>
          <span>{attackTechNames.length ? attackTechNames.join('、') : '未选科技'}</span>
        </span>
      </div>
      <div className="siege-cond-row" data-testid="siege-cond-target">
        <span className="siege-cond-k">守方</span>
        <span className="siege-cond-v">
          <span className="nw">{defCivZh}</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{SIEGE_AGE_LABELS[config.bage]}时代</span>
          <span aria-hidden="true"> · </span>
          <span className="nw">{b.zh}</span>
          {armorTechNames.length > 0 && (
            <>
              <span aria-hidden="true"> · </span>
              <span>{armorTechNames.join('、')}</span>
            </>
          )}
          {showGarrisonNote && (
            <>
              {' '}
              <span className="nw" data-testid="siege-garrison-inline">
                <span aria-hidden="true">· </span>
                未计驻军
              </span>
            </>
          )}
        </span>
      </div>
      {(bdr || regen || extraBadge) && (
        <div className="siege-conds ds-row-sm">
          {extraBadge}
          <SiegeDefenseBadges bdr={bdr} regen={regen} />
        </div>
      )}
    </div>
  );
}

export function SiegeVerifiedBody({
  result,
  count,
  interval,
  hitsLabel,
  shotLabel,
  showGarrisonNote,
  zeroRealAsZero = false,
  extraHowNotes,
}: {
  result: Extract<SiegeResult, { verified: true }>;
  count: number;
  interval: number;
  hitsLabel: string;
  shotLabel: string;
  showGarrisonNote: boolean;
  zeroRealAsZero?: boolean;
  extraHowNotes?: ReactNode;
}) {
  const volleyDamage = result.damage * count;
  const realText = zeroRealAsZero && result.realSeconds === 0 ? '0' : formatSiegeRealSeconds(result.realSeconds);
  const hasFractionalDamage = !Number.isInteger(result.damage) || !Number.isInteger(volleyDamage);

  return (
    <>
      <div className="siege-hero-box">
        <div className="siege-hero-main">
          <span className="siege-hero-label">预计拆除用时</span>
          <div className="siege-hero-value">
            <span className="nw">
              <span className="siege-hero-num num" data-testid="siege-game-seconds">
                {formatSiegeSeconds(result.gameSeconds)}
              </span>
              <span className="siege-hero-unit"> 游戏秒</span>
            </span>
            {result.hits === 1 && (
              <span className="siege-first-kill nw" data-testid="siege-first-kill">
                首轮击毁
              </span>
            )}
          </div>
        </div>
        <div className="siege-hero-side">
          <div className="siege-hero-sub">
            <span className="siege-hero-sub-label">{hitsLabel}</span>
            <strong className="num nw">
              <span data-testid="siege-hits">{result.hits}</span> 轮
            </strong>
          </div>
          <div className="siege-hero-sub">
            <span className="siege-hero-sub-label">
              <span className="num nw">1.7</span> 倍速现实秒
            </span>
            <strong className="num nw">
              <span data-testid="siege-real-seconds">{realText}</span> 秒
            </strong>
          </div>
        </div>
      </div>

      <dl className="siege-breakdown" data-testid="siege-breakdown">
        <div>
          <dt>{shotLabel}</dt>
          <dd className="num nw" data-testid="siege-shot-damage">
            {formatSiegeDamage(result.damage)}
          </dd>
        </div>
        <div>
          <dt>整队每轮</dt>
          <dd className="num nw" data-testid="siege-volley-damage">
            {formatSiegeDamage(volleyDamage)}
          </dd>
        </div>
        <div>
          <dt>目标生命</dt>
          <dd className="num nw" data-testid="siege-target-hp">
            {result.targetHp} HP
          </dd>
        </div>
        <div>
          <dt>轮间隔</dt>
          <dd className="num nw" data-testid="siege-interval">
            {formatSiegeSeconds(interval)} 秒
          </dd>
        </div>
      </dl>

      <details className="siege-calc-details" data-testid="siege-calc-details">
        <summary className="siege-calc-summary">
          <span className="ds-row-sm">
            <Icon name="calculator" />
            <span>计算方式</span>
          </span>
          <Icon name="chevron-down" className="ic siege-calc-chevron" />
        </summary>
        <div className="siege-calc-body ds-text2-sm">
          <p>
            整队每轮伤害 ={' '}
            <span className="num nw">
              {formatSiegeExact(result.damage)} × {count} = {formatSiegeExact(volleyDamage)}
            </span>
            {hasFractionalDamage && (
              <>
                （摘要近似显示 <span className="num nw">{formatSiegeDamage(result.damage)}</span> /{' '}
                <span className="num nw">{formatSiegeDamage(volleyDamage)}</span>，轮数按原精度计算）
              </>
            )}
            。
          </p>
          {result.regen ? (
            <p>
              轮间自愈上限 ={' '}
              <span className="num nw">
                +{formatRegenAmount(result.regen.regenPerInterval)} HP
              </span>{' '}
              （<span className="num nw">{result.regen.regenPerMin} HP/游戏分</span> ×{' '}
              <span className="num nw">{formatSiegeExact(interval)} 秒</span> ÷ <span className="num">60</span>）；计入自愈后需{' '}
              <span className="num nw">{result.hits} 轮</span>
              {result.hits > 1 && (
                <>
                  （关闭自愈为 <span className="num nw">{result.regen.withoutRegenHits} 轮</span> ·{' '}
                  <span className="num nw">{formatSiegeSeconds(result.regen.withoutRegenGameSeconds)} 游戏秒</span>）
                </>
              )}
              。
            </p>
          ) : (
            <p>
              轮数 = 向上取整（<span className="num nw">{result.targetHp}</span> ÷ <span className="num nw">{formatSiegeExact(volleyDamage)}</span>）={' '}
              <span className="num nw">{result.hits} 轮</span>。
            </p>
          )}
          <p>
            {result.hits === 1 ? (
              <>
                首轮在 <span className="num nw">0 游戏秒</span> 即击毁目标，因此游戏用时与现实用时均为 <span className="num nw">0 秒</span>。
              </>
            ) : (
              <>
                首轮从 <span className="num">0</span> 起，游戏秒 = (<span className="num">{result.hits}</span> − <span className="num">1</span>) ×{' '}
                <span className="num nw">{formatSiegeExact(interval)}</span> ={' '}
                <span className="num nw">{formatSiegeSeconds(result.gameSeconds)} 游戏秒</span>；现实秒 ={' '}
                <span className="num nw">{formatSiegeSeconds(result.gameSeconds)}</span> ÷ <span className="num">1.7</span> ={' '}
                <span className="num nw">{realText} 秒</span>。
              </>
            )}
          </p>
          {result.bdr && <SiegeBdrCallout bdr={result.bdr} />}
          {result.regen && <SiegeRegenCallout regen={result.regen} showWithoutRegen={result.hits > 1} />}
          {showGarrisonNote && <p data-testid="siege-garrison-calc">按未驻军计算，不计驻军额外火力、守方反击或村民维修。</p>}
          {extraHowNotes}
        </div>
      </details>
    </>
  );
}

export function SiegeUnbreakableSection({
  ub,
  beforeBanner,
  actionsSlot,
}: {
  ub: SiegeUnbreakableInfo;
  beforeBanner?: ReactNode;
  actionsSlot?: ReactNode;
}) {
  return (
    <section className="siege-unbreakable" data-testid="siege-unbreakable" aria-labelledby="siege-unverified-why">
      {beforeBanner}
      <div className="siege-unbreakable-banner">
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>持续打不掉</span>
        </h2>
      </div>
      <p className="siege-unbreakable-lead">单轮齐射未击毁目标，且两轮间隔回复已完全抵消本轮伤害，不输出总时间或无穷大。</p>
      <dl className="siege-breakdown" data-testid="siege-breakdown">
        <div>
          <dt>整队每轮</dt>
          <dd className="num nw">{formatSiegeDamage(ub.volleyDamage)}</dd>
        </div>
        <div>
          <dt>轮间自愈上限</dt>
          <dd className="num nw">+{formatRegenAmount(ub.regenPerInterval)} HP</dd>
        </div>
        <div>
          <dt>目标生命</dt>
          <dd className="num nw">{ub.targetHp} HP</dd>
        </div>
        <div>
          <dt>轮间隔</dt>
          <dd className="num nw">{formatSiegeSeconds(ub.interval)} 秒</dd>
        </div>
      </dl>
      {ub.bdr && <SiegeBdrCallout bdr={ub.bdr} />}
      <SiegeRegenCallout regen={{ regenPerMin: ub.regenPerMin }} showWithoutRegen={false} />
      <p className="siege-note siege-unbreakable-guide">可增加攻方数量、勾选攻方科技，或更换更高单轮爆发的攻城单位。</p>
      {actionsSlot}
    </section>
  );
}

export function SiegeResultFoot({ showSpeedFormula = false }: { showSpeedFormula?: boolean }) {
  return (
    <div className="siege-result-foot">
      {showSpeedFormula && (
        <span>
          理想命中 · 首轮 <span className="num nw">t = 0</span> · <span className="num">1.7</span> 倍速换算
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
  interval: number | null;
  conditions: SiegeConditionSummary;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
  sourceNote?: string | null;
  actionsSlot?: ReactNode;
}

export function SiegeResultCard({
  u,
  b,
  config,
  counter,
  result,
  interval,
  attackTechNames,
  armorTechNames,
  sourceNote,
  actionsSlot,
}: SiegeResultCardProps) {
  const identity = (asHeading: boolean) => (
    <div className="siege-identity">
      <UnitIcon u={u} />
      <div className="siege-identity-copy">
        {sourceNote && (
          <p className="siege-source-note" data-testid="siege-source-note">
            {sourceNote}
          </p>
        )}
        {asHeading ? (
          <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>
            <span className="num nw">
              {config.n} {counter}
            </span>{' '}
            {u.zh} 拆 {b.zh}
          </h2>
        ) : (
          <div className="siege-identity-title">
            <span className="num nw">
              {config.n} {counter}
            </span>{' '}
            {u.zh} 拆 {b.zh}
          </div>
        )}
      </div>
    </div>
  );

  if (result.verified) {
    return (
      <section className="siege-result" data-testid="siege-result" aria-labelledby="siege-result-title">
        {identity(true)}
        <SiegeTwoLineConditions b={b} config={config} attackTechNames={attackTechNames} armorTechNames={armorTechNames} bdr={result.bdr} regen={result.regen} />
        <SiegeVerifiedBody result={result} count={config.n} interval={interval ?? u.rof} hitsLabel="轮数" shotLabel="单击伤害" showGarrisonNote={siegeShowsGarrisonNote(b, config.dciv)} />
        {actionsSlot}
        <SiegeResultFoot showSpeedFormula />
      </section>
    );
  }

  if (result.code === 'unbreakable' && result.unbreakable) {
    return (
      <SiegeUnbreakableSection
        ub={result.unbreakable}
        beforeBanner={
          <>
            {identity(false)}
            <SiegeTwoLineConditions b={b} config={config} attackTechNames={attackTechNames} armorTechNames={armorTechNames} bdr={result.unbreakable.bdr} />
          </>
        }
        actionsSlot={actionsSlot}
      />
    );
  }

  if (result.code === 'untrainable' || result.code === 'unbuildable') {
    const isUntrainable = result.code === 'untrainable';
    return (
      <section className="siege-result siege-state-warn" data-testid="siege-unverified" data-state={result.code} aria-labelledby="siege-unverified-why">
        {identity(false)}
        <SiegeTwoLineConditions b={b} config={config} attackTechNames={attackTechNames} armorTechNames={armorTechNames} />
        <h2 id="siege-unverified-why" className="calc-dock-target siege-state-heading" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>{isUntrainable ? '该文明不可训练' : '该文明不可建造'}</span>
        </h2>
        <p data-testid="siege-unverified-reason">{isUntrainable ? siegeUntrainableReason(u, config.civ) : siegeUnbuildableReason(b, config.dciv)}</p>
        {actionsSlot}
      </section>
    );
  }

  return (
    <section className="siege-unverified" data-testid="siege-unverified" aria-labelledby="siege-unverified-why">
      {identity(false)}
      <SiegeTwoLineConditions b={b} config={config} attackTechNames={attackTechNames} armorTechNames={armorTechNames} />
      <h2 id="siege-unverified-why" className="calc-dock-target siege-state-heading" tabIndex={-1}>
        <Icon name="circle-alert" />
        <span>{SIEGE_MANGONEL_IDS.includes(u.id) ? '规则未核实' : '数据未核实'}，暂不计算</span>
      </h2>
      <p data-testid="siege-unverified-reason">{unverifiedBody(result.reason)}</p>
      {actionsSlot}
      <div className="siege-gap-feedback ds-row-wrap">
        <FeedbackLink kind="data" label="反馈数据缺口" />
      </div>
    </section>
  );
}
