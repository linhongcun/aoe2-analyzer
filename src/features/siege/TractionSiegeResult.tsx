import { civByEn } from '../../data';
import { formatBdrPercent } from '../../domain/damageCore';
import { SIEGE_AGE_LABELS, type DecodedSiegeConfig, type SiegeResult } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { SiegeBdrCallout, SiegeRegenCallout } from './SiegeResultCard';
import { formatRegenAmount, formatSiegeDamage, formatSiegeRealSeconds, formatSiegeSeconds, siegeUnbuildableReason } from './siegeDisplay';

function zhCiv(en: string): string {
  return en ? (civByEn(en)?.zh ?? en) : '不限文明';
}

function zhDefender(en: string): string {
  return en ? (civByEn(en)?.zh ?? en) : '通用';
}

function conditionItems(config: DecodedSiegeConfig, attackTechNames: readonly string[], armorTechNames: readonly string[]) {
  return [
    `攻方：${zhCiv(config.civ)}`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}`,
    `守方：${zhDefender(config.dciv)} · ${SIEGE_AGE_LABELS[config.bage]}时代`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];
}

function TractionHeader({ u, b, config, counter }: { u: Unit; b: Building; config: DecodedSiegeConfig; counter: '头' | '台' }) {
  return (
    <div className="siege-traction-head ds-row">
      <UnitIcon u={u} />
      <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>
        <span className="num nw">
          {config.n} {counter}
        </span>
        {u.zh}拆{b.zh}
      </h2>
    </div>
  );
}

/** 1942 牵引抛石机的专用结果与诚实停算/打不掉/自愈态卡片。 */
export function TractionSiegeResult({
  u,
  b,
  config,
  counter,
  result,
  attackTechNames,
  armorTechNames,
}: {
  u: Unit;
  b: Building;
  config: DecodedSiegeConfig;
  counter: '头' | '台';
  result: SiegeResult;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
}) {
  const items = conditionItems(config, attackTechNames, armorTechNames);
  if (!result.verified) {
    if (result.code === 'unbreakable' && result.unbreakable) {
      const ub = result.unbreakable;
      return (
        <section className="siege-unbreakable" data-testid="siege-unbreakable" role="status" aria-labelledby="siege-unverified-why">
          <p className="siege-overline ds-field-label">理想齐射</p>
          <div className="siege-traction-head ds-row">
            <UnitIcon u={u} />
            <div className="siege-traction-titleline">
              <span className="num nw">
                {config.n} {counter}
              </span>
              {u.zh}拆{b.zh}
            </div>
          </div>
          <div className="siege-conds ds-row-sm" data-testid="siege-conditions">
            {items.map((item) => (
              <span className="siege-cond" key={item}>
                {item}
              </span>
            ))}
          </div>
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

    const untrainable = result.code === 'untrainable';
    const unbuildable = result.code === 'unbuildable';
    const missingHp = result.code === 'missing-target-hp';
    const category = result.missingCategory ?? '所有建筑';
    const stateAttr = untrainable ? 'untrainable' : unbuildable ? 'unbuildable' : 'missing-data';
    return (
      <section className="siege-result siege-traction-state" data-testid="siege-unverified" data-state={stateAttr} aria-labelledby="siege-unverified-why">
        <p className="siege-overline ds-field-label">当前配置</p>
        <div className="siege-traction-head ds-row">
          <UnitIcon u={u} />
          <div className="siege-traction-titleline">
            <span className="num nw">
              {config.n} {counter}
            </span>
            {u.zh}拆{b.zh}
          </div>
        </div>
        <div className="siege-conds ds-row-sm" data-testid="siege-conditions">
          {items.map((item) => (
            <span className="siege-cond" key={item}>
              {item}
            </span>
          ))}
        </div>
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          {untrainable ? '该文明不可训练' : unbuildable ? '该守方文明无法建造此建筑' : '目标数据不全，暂不计算'}
        </h2>
        <p data-testid="siege-unverified-reason">
          {untrainable
            ? `${zhCiv(config.civ)}无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。`
            : unbuildable
              ? siegeUnbuildableReason(b, config.dciv)
              : missingHp
                ? `${b.zh}缺少目标生命数据，无法核对齐射轮数。可更换目标建筑。`
                : `${b.zh}缺少「${category}」类别的护甲数据，无法核对单发伤害。可更换目标建筑。`}
        </p>
        {!untrainable && !unbuildable && (
          <div className="siege-gap-feedback ds-row-wrap">
            <FeedbackLink kind="data" label="反馈数据缺口" />
          </div>
        )}
      </section>
    );
  }

  const volley = result.damage * config.n;
  return (
    <section className="siege-result siege-traction-result" data-testid="siege-result" aria-labelledby="siege-result-title">
      <p className="siege-overline ds-field-label">理想齐射</p>
      <TractionHeader u={u} b={b} config={config} counter={counter} />
      <div className="siege-conds ds-row-sm" data-testid="siege-conditions">
        {items.map((item) => (
          <span className="siege-cond" key={item}>
            {item}
          </span>
        ))}
        {result.bdr && (
          <span className="siege-cond siege-cond-bdr" data-testid="siege-cond-bdr">
            <Icon name="shield-half" />
            <span>
              额外伤减免 <span className="num nw">{formatBdrPercent(result.bdr.rate)}</span>（基础伤全额）
            </span>
          </span>
        )}
        {result.regen && (
          <span className="siege-cond siege-cond-regen" data-testid="siege-cond-regen">
            <Icon name="heart-pulse" />
            <span>
              自愈 <span className="num nw">{result.regen.regenPerMin} HP/分</span>
            </span>
          </span>
        )}
      </div>
      <dl className="siege-metrics ds-grid-2-sm">
        <div>
          <dt>齐射轮数</dt>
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
            {result.realSeconds === 0 ? '0' : formatSiegeRealSeconds(result.realSeconds)}
          </dd>
        </div>
      </dl>
      <dl className="siege-breakdown ds-grid-2-sm" data-testid="siege-breakdown">
        <div>
          <dt>单发主弹伤害</dt>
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
              {formatSiegeDamage(volley)}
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
      <div className="siege-how ds-text2-sm" data-testid="siege-how">
        <h3>怎么算的</h3>
        {config.civ === 'Wu' && <p className="siege-wu-note">仅算主弹，卧虎的额外弹丸未计入。</p>}
        <p>假设每台主弹都命中。目录准确度为 30%，不是对这座建筑的实战命中率，不用于折算耗时。</p>
        <p>
          首轮在 <span className="num">0</span> 游戏秒，随后每隔 <span className="num">{formatSiegeSeconds(u.rof)}</span> 游戏秒齐射。现实秒按标准速度（游戏秒 ÷{' '}
          <span className="num">1.7</span>）换算。
        </p>
        <p>不含走位、展开、前摇、弹道飞行、维修或反击。</p>
      </div>
      <div className="siege-result-foot">
        <span className="siege-data">
          <Icon name="database" />
          <span className="num">DE {__DATA_SOURCES__.patch.build}</span>
        </span>
      </div>
    </section>
  );
}
