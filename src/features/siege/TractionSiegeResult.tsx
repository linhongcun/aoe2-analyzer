import { civByEn } from '../../data';
import type { SiegeConfig, SiegeResult } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { formatSiegeRealSeconds, formatSiegeSeconds } from './siegeDisplay';

function zhCiv(en: string): string {
  return en ? (civByEn(en)?.zh ?? en) : '不限文明';
}

function conditionItems(config: SiegeConfig, attackTechNames: readonly string[], armorTechNames: readonly string[]) {
  return [
    `攻方：${zhCiv(config.civ)}`,
    `攻方科技：${attackTechNames.length ? attackTechNames.join('、') : '无'}`,
    `目标：${config.bage === 1 ? '黑暗' : config.bage === 2 ? '封建' : config.bage === 3 ? '城堡' : '帝王'}时代`,
    `守方科技：${armorTechNames.length ? armorTechNames.join('、') : '无'}`,
  ];
}

function TractionHeader({ u, b, config, counter }: { u: Unit; b: Building; config: SiegeConfig; counter: '头' | '台' }) {
  return (
    <div className="siege-traction-head">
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

function TractionConditions({ items }: { items: readonly string[] }) {
  return (
    <div className="siege-conds" data-testid="siege-conditions">
      {items.map((item) => (
        <span className="siege-cond" key={item}>
          {item}
        </span>
      ))}
    </div>
  );
}

/** 1942 牵引抛石机的专用结果与两种诚实停算卡；旧攻城单位仍走原通用结果卡。 */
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
  config: SiegeConfig;
  counter: '头' | '台';
  result: SiegeResult;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
}) {
  const items = conditionItems(config, attackTechNames, armorTechNames);
  if (!result.verified) {
    const untrainable = result.code === 'untrainable';
    const missingHp = result.code === 'missing-target-hp';
    const category = result.missingCategory ?? '所有建筑';
    return (
      <section
        className="siege-result siege-traction-state"
        data-testid="siege-unverified"
        data-state={untrainable ? 'untrainable' : 'missing-data'}
        aria-labelledby="siege-unverified-why"
      >
        <p className="siege-overline">当前配置</p>
        <div className="siege-traction-head">
          <UnitIcon u={u} />
          <div className="siege-traction-titleline">
            <span className="num nw">
              {config.n} {counter}
            </span>
            {u.zh}拆{b.zh}
          </div>
        </div>
        <TractionConditions items={items} />
        <h2 id="siege-unverified-why" className="calc-dock-target" tabIndex={-1}>
          {untrainable ? '该文明不可训练' : '目标数据不全，暂不计算'}
        </h2>
        <p data-testid="siege-unverified-reason">
          {untrainable
            ? `${zhCiv(config.civ)}无法训练牵引抛石机。可换为魏、蜀或吴，也可更换攻城单位。`
            : missingHp
              ? `${b.zh}缺少目标生命数据，无法核对齐射轮数。可更换目标建筑。`
              : `${b.zh}缺少「${category}」类别的护甲数据，无法核对单发伤害。可更换目标建筑。`}
        </p>
        {!untrainable && (
          <div className="siege-gap-feedback">
            <FeedbackLink kind="data" label="反馈数据缺口" />
          </div>
        )}
      </section>
    );
  }

  const volley = result.damage * config.n;
  return (
    <section className="siege-result siege-traction-result" data-testid="siege-result" aria-labelledby="siege-result-title">
      <p className="siege-overline">理想齐射</p>
      <TractionHeader u={u} b={b} config={config} counter={counter} />
      <TractionConditions items={items} />
      <dl className="siege-metrics">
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
        </div>
        <div>
          <dt>现实秒</dt>
          <dd className="num" data-testid="siege-real-seconds">
            {result.realSeconds === 0 ? '0' : formatSiegeRealSeconds(result.realSeconds)}
          </dd>
        </div>
      </dl>
      <dl className="siege-breakdown" data-testid="siege-breakdown">
        <div>
          <dt>单发主弹伤害</dt>
          <dd className="num" data-testid="siege-shot-damage">
            {result.damage}
          </dd>
        </div>
        <div>
          <dt>每轮总伤害</dt>
          <dd className="num" data-testid="siege-volley-damage">
            {volley}
          </dd>
        </div>
        <div>
          <dt>目标生命</dt>
          <dd className="num nw" data-testid="siege-target-hp">
            {result.targetHp} HP
          </dd>
        </div>
      </dl>
      <div className="siege-how" data-testid="siege-how">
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
