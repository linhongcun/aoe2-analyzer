/** 1942 牵引抛石机专用结果卡，沿用统一主卡层次与主弹理想齐射限定。 */
import type { ReactNode } from 'react';
import { civByEn } from '../../data';
import type { DecodedSiegeConfig, SiegeResult } from '../../domain/siege';
import type { Building, Unit } from '../../domain/types';
import { UnitIcon } from '../../shared/ui/art';
import FeedbackLink from '../../shared/ui/FeedbackLink';
import { Icon } from '../../shared/ui/Icon';
import { SiegeResultFoot, SiegeTwoLineConditions, SiegeUnbreakableSection, SiegeVerifiedBody } from './SiegeResultCard';
import { formatSiegeSeconds, siegeShowsGarrisonNote, siegeUnbuildableReason } from './siegeDisplay';

const zhCiv = (en: string) => (en ? (civByEn(en)?.zh ?? en) : '不限文明');

export function TractionSiegeResult({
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
}: {
  u: Unit;
  b: Building;
  config: DecodedSiegeConfig;
  counter: '头' | '台';
  result: SiegeResult;
  interval: number | null;
  attackTechNames: readonly string[];
  armorTechNames: readonly string[];
  sourceNote?: string | null;
  actionsSlot?: ReactNode;
}) {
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

  const tractionBadge = <span className="siege-cond siege-cond-active nw">主弹理想齐射</span>;

  if (!result.verified) {
    if (result.code === 'unbreakable' && result.unbreakable) {
      return (
        <SiegeUnbreakableSection
          ub={result.unbreakable}
          beforeBanner={
            <>
              {identity(false)}
              <SiegeTwoLineConditions
                b={b}
                config={config}
                attackTechNames={attackTechNames}
                armorTechNames={armorTechNames}
                bdr={result.unbreakable.bdr}
                extraBadge={tractionBadge}
              />
            </>
          }
          actionsSlot={actionsSlot}
        />
      );
    }
    const untrainable = result.code === 'untrainable';
    const unbuildable = result.code === 'unbuildable';
    const stateAttr = untrainable ? 'untrainable' : unbuildable ? 'unbuildable' : 'missing-data';
    return (
      <section className="siege-result siege-traction-state" data-testid="siege-unverified" data-state={stateAttr} aria-labelledby="siege-unverified-why">
        {identity(false)}
        <SiegeTwoLineConditions b={b} config={config} attackTechNames={attackTechNames} armorTechNames={armorTechNames} extraBadge={tractionBadge} />
        <h2 id="siege-unverified-why" className="calc-dock-target siege-state-heading" tabIndex={-1}>
          <Icon name="triangle-alert" />
          <span>{untrainable ? '该文明不可训练' : unbuildable ? '该文明不可建造' : '目标数据不全，暂不计算'}</span>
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
        {actionsSlot}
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
      {identity(true)}
      <SiegeTwoLineConditions
        b={b}
        config={config}
        attackTechNames={attackTechNames}
        armorTechNames={armorTechNames}
        bdr={result.bdr}
        regen={result.regen}
        extraBadge={tractionBadge}
      />
      <SiegeVerifiedBody
        result={result}
        count={config.n}
        interval={interval ?? u.rof}
        hitsLabel="齐射轮数"
        shotLabel="单发主弹伤害"
        showGarrisonNote={siegeShowsGarrisonNote(b, config.dciv)}
        zeroRealAsZero
        extraHowNotes={
          <div className="siege-how" data-testid="siege-how">
            {config.civ === 'Wu' && <p className="siege-wu-note">仅算主弹，卧虎的额外弹丸未计入。</p>}
            <p>假设每台主弹都命中。目录准确度为 30%，不是对这座建筑的实战命中率，不用于折算耗时。</p>
            <p>
              首轮在 <span className="num">0</span> 游戏秒，随后每隔 <span className="num">{formatSiegeSeconds(interval ?? u.rof)}</span> 游戏秒齐射。不含走位、展开、前摇、弹道飞行、维修或反击。
            </p>
          </div>
        }
      />
      {actionsSlot}
      <SiegeResultFoot />
    </section>
  );
}
