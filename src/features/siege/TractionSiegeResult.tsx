import type { ReactNode } from 'react';
import { civByEn } from '../../data';
import { SIEGE_AGE_LABELS, type DecodedSiegeConfig, type SiegeResult } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { SiegeDefenseBadges, SiegeResultFoot, SiegeUnbreakableSection, SiegeVerifiedBody } from './SiegeResultCard';
import { formatSiegeSeconds, siegeUnbuildableReason } from './siegeDisplay';

const zhCiv = (en: string) => (en ? (civByEn(en)?.zh ?? en) : '不限文明');
const zhDefender = (en: string) => (en ? (civByEn(en)?.zh ?? en) : '通用');

function TractionPreamble({
  overline,
  u,
  b,
  config,
  counter,
  items,
  asHeading = false,
  extraConds,
}: {
  overline: string;
  u: Unit;
  b: Building;
  config: DecodedSiegeConfig;
  counter: '头' | '台';
  items: readonly string[];
  asHeading?: boolean;
  extraConds?: ReactNode;
}) {
  const titleText = (
    <>
      <span className="num nw">
        {config.n} {counter}
      </span>
      {u.zh}拆{b.zh}
    </>
  );
  return (
    <>
      <p className="siege-overline ds-field-label">{overline}</p>
      <div className="siege-traction-head ds-row">
        <UnitIcon u={u} />
        {asHeading ? (
          <h2 id="siege-result-title" className="calc-dock-target" tabIndex={-1}>
            {titleText}
          </h2>
        ) : (
          <div className="siege-traction-titleline">{titleText}</div>
        )}
      </div>
      <div className="siege-conds ds-row-sm" data-testid="siege-conditions">
        {items.map((item) => (
          <span className="siege-cond" key={item}>
            {item}
          </span>
        ))}
        {extraConds}
      </div>
    </>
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
  const items = [
    `攻方：${zhCiv(config.civ)}`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}`,
    `守方：${zhDefender(config.dciv)} · ${SIEGE_AGE_LABELS[config.bage]}时代`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];

  if (!result.verified) {
    if (result.code === 'unbreakable' && result.unbreakable) {
      return (
        <SiegeUnbreakableSection
          ub={result.unbreakable}
          beforeBanner={<TractionPreamble overline="理想齐射" u={u} b={b} config={config} counter={counter} items={items} />}
        />
      );
    }
    const untrainable = result.code === 'untrainable';
    const unbuildable = result.code === 'unbuildable';
    const stateAttr = untrainable ? 'untrainable' : unbuildable ? 'unbuildable' : 'missing-data';
    return (
      <section className="siege-result siege-traction-state" data-testid="siege-unverified" data-state={stateAttr} aria-labelledby="siege-unverified-why">
        <TractionPreamble overline="当前配置" u={u} b={b} config={config} counter={counter} items={items} />
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          {untrainable ? '该文明不可训练' : unbuildable ? '该守方文明无法建造此建筑' : '目标数据不全，暂不计算'}
        </h2>
        <p data-testid="siege-unverified-reason">
          {untrainable
            ? `${zhCiv(config.civ)}无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。`
            : unbuildable
              ? siegeUnbuildableReason(b, config.dciv)
              : result.code === 'missing-target-hp'
                ? `${b.zh}缺少目标生命数据，无法核对齐射轮数。可更换目标建筑。`
                : `${b.zh}缺少「${result.missingCategory ?? '所有建筑'}」类别的护甲数据，无法核对单发伤害。可更换目标建筑。`}
        </p>
        {!untrainable && !unbuildable && (
          <div className="siege-gap-feedback ds-row-wrap">
            <FeedbackLink kind="data" label="反馈数据缺口" />
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="siege-result siege-traction-result" data-testid="siege-result" aria-labelledby="siege-result-title">
      <TractionPreamble
        overline="理想齐射"
        u={u}
        b={b}
        config={config}
        counter={counter}
        items={items}
        asHeading
        extraConds={<SiegeDefenseBadges bdr={result.bdr} regen={result.regen} />}
      />
      <SiegeVerifiedBody result={result} volleyDamage={result.damage * config.n} hitsLabel="齐射轮数" shotLabel="单发主弹伤害" zeroRealAsZero />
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
      <SiegeResultFoot />
    </section>
  );
}
