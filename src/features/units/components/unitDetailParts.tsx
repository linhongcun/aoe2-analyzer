import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { formatAttackDelaySeconds } from '../../../domain/attackDelayFormat';
import { entityCivLink } from '../../../domain/civRoute';
import { DPS_UNAVAILABLE_REASON, mainAttackType } from '../../../domain/duel';
import { formatHp } from '../../../domain/hpFormat';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { DEFAULT_AGE, fmtClock, gatherModel, realCost } from '../../../domain/realCost';
import type { UnitRelatedTech } from '../../../domain/relatedTechs';
import { perUnitCost, perUnitTime, unitTrainCount } from '../../../domain/trainBatch';
import type { Cost, Unit } from '../../../domain/types';
import { fmtTrim2, type UnitCorePreviewResult, type UnitCoreStatDelta } from '../../../domain/unitCorePreview';
import type { discountView } from '../../../domain/unitDetailView';
import { BuildingIcon, CostView, TechLink } from '../../../shared/ui/art';
import { Icon, type IconName } from '../../../shared/ui/Icon';
import { PairBadge } from '../../../shared/ui/PairTrainingHint';
import { RangeB, rangeB } from '../../../shared/ui/RangeB';
import { RangeHelp } from '../../../shared/ui/RangeHelp';
import { Basis } from '../../../shared/ui/RealCost';
import { minus } from '../../../shared/utils/minus';
import { DisplayedReloadNote } from './DisplayedReloadNote';
import { CoreDeltaParts } from './unitCoreDeltaParts';

function CoreBaseRef({ delta }: { delta: UnitCoreStatDelta }) {
  return (
    <span className="ud-core-base-ref">
      基础 <span className="num nw">{delta.baseText}</span>
    </span>
  );
}
function previewSub(delta: UnitCoreStatDelta | null, extra?: ReactNode): ReactNode {
  if (!delta) return extra ?? null;
  return (
    <>
      {extra}
      {extra ? ' · ' : ''}
      <CoreBaseRef delta={delta} />
    </>
  );
}

export function StatTile({
  icon,
  label,
  value,
  deltas,
  sub,
  action,
  stat,
}: {
  icon: IconName;
  label: string;
  value: ReactNode;
  deltas?: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  stat: string;
}) {
  return (
    <div className={action ? 'ud-stat has-action' : 'ud-stat'} data-stat={stat}>
      <div className="ud-stat-lab">
        <Icon name={icon} />
        {label}
      </div>
      <div className="ud-stat-val">{value}</div>
      {deltas}
      {sub ? <div className="ud-stat-sub">{sub}</div> : null}
      {action}
    </div>
  );
}

export function EliteDelta({ n, hp, lower }: { n: number | undefined; hp?: boolean; lower?: boolean }) {
  if (n == null || n === 0) return null;
  const good = lower ? n < 0 : n > 0;
  const text = `${n > 0 ? '+' : ''}${hp ? formatHp(n) : Math.round(n * 100) / 100}`;
  return (
    <span className={good ? 'ud-up' : 'ud-down'}>
      相对普通 <span className="num nw">{text}</span>
    </span>
  );
}

function CatalogAttackTiming({
  u,
  base,
  elite,
  hasAttack,
  preview,
}: {
  u: Unit;
  base: Unit;
  elite: boolean;
  hasAttack: boolean;
  preview?: UnitCorePreviewResult;
}) {
  const packed = u.id === 331;
  const canShowInterval = packed || hasAttack;
  const delay = u.attackDelaySeconds;
  const hasDelay = typeof delay === 'number' && Number.isFinite(delay) && delay >= 0;
  const rof = preview?.rof;
  const repeats = preview ? rof?.applicable === true : canShowInterval && u.rof > 0;
  const rofValue = preview ? rof?.valueText : u.rof;
  return (
    <div className="ud-attack-timing" role="group" aria-label={preview ? preview.timingHeading : '目录基础攻击计时'}>
      {hasAttack && !packed && (
        <StatTile
          icon="sword"
          stat="attack-delay"
          label="出手前摇"
          value={hasDelay ? <span className="num nw">{formatAttackDelaySeconds(delay)} 秒</span> : <span className="ud-stat-reason">暂无数据</span>}
          sub={hasDelay ? '从攻击动作开始到出手，不含弹道飞行时间。' : '当前形态未收录前摇秒数。'}
        />
      )}
      <StatTile
        icon="clock"
        stat="rof"
        label={packed ? '攻击间隔（展开态）' : '攻击间隔'}
        value={
          repeats ? (
            <span className="num nw">
              {rofValue}
              {packed ? '秒' : ' 秒'}
            </span>
          ) : (
            <span className="ud-stat-reason" data-t={canShowInterval ? 'rof-reason' : undefined}>
              {canShowInterval ? DPS_UNAVAILABLE_REASON : '不适用：无普通攻击'}
            </span>
          )
        }
        deltas={repeats && rof?.delta ? <CoreDeltaParts parts={rof.delta.parts} /> : undefined}
        sub={
          repeats ? (
            preview ? (
              previewSub(rof?.delta ?? null)
            ) : (
              <>
                {!packed && <div>连续攻击时，两次出手的间隔。</div>}
                <EliteDelta n={elite && base.rof > 0 ? u.rof - base.rof : undefined} lower />
              </>
            )
          ) : undefined
        }
      />
    </div>
  );
}

export function CatalogStats({
  u,
  base,
  elite,
  meleeForm,
  preview,
}: {
  u: Unit;
  base: Unit;
  elite: boolean;
  meleeForm?: boolean;
  preview?: UnitCorePreviewResult;
}) {
  const hasAttack = u.atk > 0 || u.atks.some(([, amount]) => amount > 0);
  const hasRangeDelta = elite && u.rng !== base.rng;
  const rangeLike = preview ? { rng: preview.grid.rng.value, rngB: preview.rngB ?? undefined } : u;
  const minr = preview ? preview.minr : u.minr;
  const rangeParts: ReactNode[] = [];
  if (preview) {
    if (rangeB(rangeLike) !== null) rangeParts.push(<RangeB key="rngb" u={rangeLike} />);
    if (minr > 0) {
      rangeParts.push(
        <span key="minr">
          最小射程 <span className="num nw">{fmtTrim2(minr)}</span>
        </span>,
      );
    }
    if (preview.grid.rng.delta) rangeParts.push(<CoreBaseRef key="base" delta={preview.grid.rng.delta} />);
  }
  const hasRangeSub = preview ? rangeParts.length > 0 : hasRangeDelta || rangeB(u) !== null || !!u.minr;
  const rangeSub = hasRangeSub ? (
    preview ? (
      <>
        {rangeParts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? ' · ' : null}
            {part}
          </Fragment>
        ))}
      </>
    ) : (
      <>
        <EliteDelta n={elite ? u.rng - base.rng : undefined} />
        <RangeB u={u} />
        {u.minr ? (
          <span>
            最小射程 <span className="num nw">{u.minr}</span>
          </span>
        ) : null}
      </>
    )
  ) : undefined;
  const cell = (key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los', fallback: number) =>
    preview?.grid[key] ?? { value: fallback, valueText: String(fallback), delta: null };
  const valueOf = (key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los', fallback: number, hp = false) => {
    const row = cell(key, fallback);
    return <span className="num nw">{preview ? row.valueText : hp ? formatHp(fallback) : fallback}</span>;
  };
  const deltaOfKey = (key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los') => cell(key, 0).delta;
  const deltasOf = (key: 'hp' | 'atk' | 'ma' | 'pa' | 'spd' | 'rng' | 'los') => {
    const delta = deltaOfKey(key);
    return preview && delta ? <CoreDeltaParts parts={delta.parts} /> : undefined;
  };
  return (
    <div className="ud-stat-grid">
      <StatTile
        icon="heart"
        stat="hp"
        label="生命值"
        value={valueOf('hp', u.hp, true)}
        deltas={deltasOf('hp')}
        sub={preview ? previewSub(deltaOfKey('hp')) : <EliteDelta n={elite ? u.hp - base.hp : undefined} hp />}
      />
      <StatTile
        icon={mainAttackType(u) === '穿刺' ? 'bow-arrow' : 'sword'}
        stat="atk"
        label={u.id === 331 ? '攻击力（展开态）' : '攻击力'}
        value={valueOf('atk', u.atk)}
        deltas={deltasOf('atk')}
        sub={
          preview ? (
            previewSub(deltaOfKey('atk'), meleeForm ? '近战攻击' : undefined)
          ) : meleeForm ? (
            '近战攻击'
          ) : (
            <EliteDelta n={elite ? u.atk - base.atk : undefined} />
          )
        }
      />
      <StatTile
        icon="shield"
        stat="ma"
        label={u.id === 331 ? '近战护甲（打包态）' : '近战护甲'}
        value={valueOf('ma', u.ma)}
        deltas={deltasOf('ma')}
        sub={preview ? previewSub(deltaOfKey('ma')) : <EliteDelta n={elite ? u.ma - base.ma : undefined} />}
      />
      <StatTile
        icon="shield-half"
        stat="pa"
        label={u.id === 331 ? '穿刺护甲（打包态）' : '穿刺护甲'}
        value={valueOf('pa', u.pa)}
        deltas={deltasOf('pa')}
        sub={preview ? previewSub(deltaOfKey('pa')) : <EliteDelta n={elite ? u.pa - base.pa : undefined} />}
      />
      <StatTile
        icon="footprints"
        stat="spd"
        label={u.id === 331 ? '移动速度（打包态）' : '移动速度'}
        value={valueOf('spd', u.spd)}
        deltas={deltasOf('spd')}
        sub={preview ? previewSub(deltaOfKey('spd')) : <EliteDelta n={elite ? u.spd - base.spd : undefined} />}
      />
      <StatTile
        icon="crosshair"
        stat="rng"
        label={u.id === 331 ? '射程（展开态）' : '射程'}
        value={valueOf('rng', u.rng)}
        deltas={deltasOf('rng')}
        sub={rangeSub}
        action={<RangeHelp u={u} />}
      />
      <StatTile
        icon="eye"
        stat="los"
        label="视野"
        value={valueOf('los', u.los)}
        deltas={deltasOf('los')}
        sub={preview ? previewSub(deltaOfKey('los')) : <EliteDelta n={elite ? u.los - base.los : undefined} />}
      />
      <p className="ud-timing-head">{preview ? preview.timingHeading : '攻击节奏（目录基础值）'}</p>
      <CatalogAttackTiming u={u} base={base} elite={elite} hasAttack={hasAttack} preview={preview} />
      <DisplayedReloadNote unit={u} hasAttack={hasAttack} />
    </div>
  );
}

export function CatalogCostColumn({
  u,
  discount,
  displayAge,
  buildingLabel,
}: {
  u: Unit;
  discount: ReturnType<typeof discountView>;
  displayAge: number;
  buildingLabel: string;
}) {
  const tc = unitTrainCount(u);
  const isPair = tc > 1;
  return (
    <div className="ud-cost-inner">
      <h2 className="ds-card-title">权威造价与训练</h2>
      <p className="ud-kicker">目录造价，未计文明折扣。不含下方模拟器科技改价。</p>
      <div className="ud-cost" data-t="catalog-cost">
        <CostView c={u.cost} />
      </div>
      {isPair && (
        <p className="ud-pair-note" data-t="ud-pair-note">
          <PairBadge dataT="ud-pair-badge">
            每次训练 <span className="num nw">{tc} 只</span>
          </PairBadge>
          <span>
            上面是一对的价格。游戏里只能成对训练，不能单买 <span className="num nw">1 只</span>；每只占 <span className="num nw">0.5 人口</span>。
          </span>
        </p>
      )}
      {(u.id === 1759 || u.id === 1761) && (u.cost.Food ?? 0) === 0 && <p className="ud-kicker">训练不消耗食物。</p>}
      {discount.kind === 'price' && (
        <div className="ud-discount" data-t="discount-price">
          <span>折后训练价</span>
          <CostView c={discount.cost} />
          {discount.applied.map((a) => (
            <span key={`${a.idx ?? 'x'}-${a.techs.join('-')}-${a.label}`} className="ud-discount-line">
              {minus(`已计入：${a.label} -${a.pct}%${a.res ? `，仅${a.res.map((r) => RES_ZH[r] ?? r).join('、')}` : ''}`)}
            </span>
          ))}
          <p className="ud-discount-scope">仅含文明被动折扣，不含下方科技模拟器内的科技改价。</p>
        </div>
      )}
      {discount.kind === 'unapplied' && (
        <p className="ud-discount" data-t="discount-unapplied">
          折扣未计入
        </p>
      )}
      <dl className="ud-train-summary" data-t="catalog-training">
        <div>
          <dt>{isPair ? '训练时间（每对）' : '训练时间'}</dt>
          <dd className="num nw">
            <Icon name="clock" />
            {u.tt} 秒
          </dd>
        </div>
        {isPair && (
          <div data-t="ud-per-unit">
            <dt>折合每只（参考）</dt>
            <dd className="ud-per-unit-val num">
              <CostView c={perUnitCost(u.cost, tc)} />
              <span className="num nw"> · {perUnitTime(u.tt, tc)} 秒</span>
            </dd>
          </div>
        )}
        <div>
          <dt>训练建筑</dt>
          <dd>{buildingLabel}</dd>
        </div>
        <div>
          <dt>最早时代</dt>
          <dd>{AGE_ZH[displayAge] ?? displayAge}</dd>
        </div>
      </dl>
    </div>
  );
}

export function BuildingTag({ id, zh, building, civ }: { id: number; zh: string; building?: { pic: number }; civ?: string }) {
  if (!building) return <span className="ud-tag">{zh}</span>;
  return (
    <Link className="ud-tag" to={entityCivLink('building', id, civ)}>
      <BuildingIcon b={building} />
      {zh}
    </Link>
  );
}

export function GatherLine({ u, cost, age, civ }: { u: Unit; cost: Cost; age?: number; civ: string }) {
  const a = Math.max(u.age, age ?? DEFAULT_AGE);
  const rc = realCost(cost, gatherModel(a, civ));
  if (!(rc.total > 0)) return null;
  const tc = unitTrainCount(u);
  const isPair = tc > 1;
  return (
    <section className="ud-section" id="unit-gather" aria-label="采集时间估算">
      <h2>采集时间估算</h2>
      <p className="ud-kicker">
        采集时间估算，不是训练价。
        {isPair ? (
          <>
            训练资源按本页已出示的每对造价（一次训练 <span className="num nw">{tc} 只</span>）；
          </>
        ) : (
          '训练资源按本页已出示的造价；'
        )}
        没有折后训练价时用目录造价。未选时代按城堡时代。食物按农田，不含播种。
      </p>
      <p className="ud-gather" data-t="rc-uline">
        <Icon name="clock" />
        {isPair && (
          <PairBadge dataT="rc-uline-pair-badge">
            每对（<span className="num nw">{tc} 只</span>）
          </PairBadge>
        )}
        <span className="num nw" data-t="rc-uline-time">
          ≈ 1个村民 {fmtClock(rc.total)}
        </span>
        <span className="ud-kicker">
          {AGE_ZH[a]}
          {rc.hasFood ? ' · 按农田计' : ''}
          {rc.hasFood ? ' · 不含播种' : ''}
        </span>
      </p>
      <Basis age={a} food={rc.hasFood} compact />
    </section>
  );
}

export function RelatedTechs({ items, civ }: { items: UnitRelatedTech[]; civ?: string }) {
  return (
    <div data-t="unit-related-techs">
      <p className="ud-kicker">已建模的数值科技；{civ ? `按${civByEn(civ)?.zh ?? civ}科技树筛选` : '通用科技仍以各文明科技树为准'}。未建模的说明效果未列入。</p>
      {items.length ? (
        <div className="uchips">
          {items.map(({ t, civs: owners }) => (
            <span key={t.id} className="unit-related-tech">
              <TechLink t={t} />
              {!!owners.length && <small>{owners.map((c) => civByEn(c)?.zh ?? c).join('、')}限定</small>}
            </span>
          ))}
        </div>
      ) : (
        <p className="ud-kicker">当前单位暂无已建模的数值科技</p>
      )}
    </div>
  );
}
