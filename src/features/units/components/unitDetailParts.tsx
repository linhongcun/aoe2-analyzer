import { Link } from 'react-router-dom';
import { civByEn } from '../../../data';
import { entityCivLink } from '../../../domain/civRoute';
import { formatProductionNumber } from '../../../domain/formatTime';
import { AGE_ZH, RES_ZH } from '../../../domain/ratings';
import { DEFAULT_AGE, fmtClock, gatherModel, realCost } from '../../../domain/realCost';
import type { UnitRelatedTech } from '../../../domain/relatedTechs';
import { baseStats } from '../../../domain/simulator';
import { perUnitCost, perUnitTime, unitTrainCount } from '../../../domain/trainBatch';
import type { Cost, Unit } from '../../../domain/types';
import type { UnitCorePreviewResult } from '../../../domain/unitCorePreview';
import { unitBasePopSpace } from '../../../domain/unitPopulation';
import type { discountView } from '../../../domain/unitDetailView';
import { buildUnitPortraitDps, buildUnitPortraitRadar, unitHasAttack } from '../../../domain/unitPortrait';
import type { DetailChapterItem } from '../../../shared/ui/DetailChapterNav';
import { BuildingIcon, CostView, TechLink } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { PairBadge } from '../../../shared/ui/PairTrainingHint';
import { Basis } from '../../../shared/ui/RealCost';
import { Loading } from '../../../shared/ui/widgets';
import { minus } from '../../../shared/utils/minus';
import { DisplayedReloadNote } from './DisplayedReloadNote';
import { UnitCoreOutputStack } from './UnitCoreOutputStack';
import { UnitCoreStatBars } from './UnitCoreStatBars';
import { UnitRadarChart } from './UnitRadarChart';

export function CatalogStats({ u, base, elite, meleeForm, preview, showRadar = false }: {
  u: Unit; base: Unit; elite: boolean; meleeForm?: boolean; preview?: UnitCorePreviewResult; showRadar?: boolean;
}) {
  const hasAttack = unitHasAttack(u);
  const baseStat = preview ? preview.baseStats : baseStats(u);
  const dps = preview ? preview.dps : buildUnitPortraitDps(u, baseStat, baseStat, undefined, false);
  const radar = preview ? preview.radar : buildUnitPortraitRadar(u, baseStat, baseStat, dps, false);

  return (
    <div className="ud-core-portrait-col ds-stack-md" data-t="unit-core-portrait-col">
      {showRadar ? (
        <div className="ud-radar-stage ds-subcard ds-grid-2" id="unit-core-radar" data-t="unit-core-radar-stage">
          <UnitRadarChart radar={radar} />
          <UnitCoreOutputStack u={u} base={base} elite={elite} hasAttack={hasAttack} dps={dps} preview={preview} />
        </div>
      ) : (
        <div className="ud-radar-stage is-no-radar ds-subcard ds-grid-2">
          <UnitCoreOutputStack u={u} base={base} elite={elite} hasAttack={hasAttack} dps={dps} preview={preview} showDps={false} />
        </div>
      )}
      <UnitCoreStatBars u={u} base={base} elite={elite} meleeForm={meleeForm} archetype={radar.archetype} preview={preview} />
      <DisplayedReloadNote unit={u} hasAttack={hasAttack} />
    </div>
  );
}

export interface CatalogTrainingRow {
  readonly buildingId: number;
  readonly buildingName: string;
  readonly seconds: number | null;
}

export function CatalogCostColumn({ u, discount, displayAge, buildingLabel, trainingRows, primaryTrainingLabel }: {
  u: Unit; discount: ReturnType<typeof discountView>; displayAge: number; buildingLabel: string;
  trainingRows?: readonly CatalogTrainingRow[]; primaryTrainingLabel?: string;
}) {
  const tc = unitTrainCount(u);
  const isPair = tc > 1;
  const basePop = unitBasePopSpace(u);
  const basePopText = String(Math.round(basePop * 1000) / 1000);
  const hasDualRows = Boolean(trainingRows && trainingRows.length >= 2);
  return (
    <div className="ud-cost-inner">
      <h2 className="ds-card-title">权威造价与训练</h2>
      <p className="ud-kicker">目录造价，未计文明折扣，不含交互配置与模拟器科技改价。</p>
      <div className="ud-cost" data-t="catalog-cost"><CostView c={u.cost} /></div>
      <p className="ud-kicker" data-t="catalog-base-population">基础人口：每只 <span className="num nw">{basePopText} 人口</span></p>
      {isPair && (
        <p className="ud-pair-note ds-wrap ds-muted-sm" data-t="ud-pair-note">
          <PairBadge dataT="ud-pair-badge">每次训练 <span className="num nw">{tc} 只</span></PairBadge>
          <span>上面是一对的价格。每批占 <span className="num nw">{String(Math.round(tc * basePop * 1000) / 1000)} 人口</span>，只能成对训练。</span>
        </p>
      )}
      {(u.id === 1759 || u.id === 1761) && (u.cost.Food ?? 0) === 0 && <p className="ud-kicker">训练不消耗食物。</p>}
      {discount.kind === 'price' && (
        <div className="ud-discount ds-inset ds-stack-md ds-muted-sm" data-t="discount-price">
          <span>折后训练价</span>
          <CostView c={discount.cost} />
          {discount.applied.map((a) => (
            <span key={`${a.idx ?? 'x'}-${a.techs.join('-')}-${a.label}`} className="ud-discount-line">
              {minus(`已计入：${a.label} -${a.pct}%${a.res ? `，仅${a.res.map((r) => RES_ZH[r] ?? r).join('、')}` : ''}`)}
            </span>
          ))}
          <p className="ud-discount-scope ds-muted-xs">仅含文明被动折扣，不含交互配置与模拟器科技改价。</p>
        </div>
      )}
      {discount.kind === 'unapplied' && <p className="ud-discount ds-inset ds-stack-md ds-muted-sm" data-t="discount-unapplied">折扣未计入</p>}
      {hasDualRows && trainingRows && (
        <div className="ud-train-sites" data-t="catalog-training-sites">
          <div className="ud-train-sites-head" aria-hidden="true">
            <span>训练建筑</span>
            <span>基础耗时</span>
          </div>
          <dl className="ud-train-sites-dl">
            {trainingRows.map((row) => (
              <div className="ud-train-site-row" key={row.buildingId}>
                <dt>{row.buildingName}</dt>
                <dd className="num nw">
                  <Icon name="clock" />
                  {row.seconds !== null ? `${formatProductionNumber(row.seconds)} 秒` : '资料待核'}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <dl className={`ud-train-summary ds-grid-sm${hasDualRows ? ' is-after-sites' : ''}`} data-t="catalog-training">
        {!hasDualRows && (
          <div>
            <dt>{primaryTrainingLabel ?? (isPair ? '训练时间（每对）' : '训练时间')}</dt>
            <dd className="num nw"><Icon name="clock" />{u.tt} 秒</dd>
          </div>
        )}
        {isPair && (
          <div data-t="ud-per-unit">
            <dt>折合每只（参考）</dt>
            <dd className="ud-per-unit-val num"><CostView c={perUnitCost(u.cost, tc)} /><span className="num nw"> · {perUnitTime(u.tt, tc)} 秒</span></dd>
          </div>
        )}
        {!hasDualRows && <div><dt>训练建筑</dt><dd>{buildingLabel}</dd></div>}
        <div><dt>最早时代</dt><dd>{AGE_ZH[displayAge] ?? displayAge}</dd></div>
      </dl>
    </div>
  );
}

export function BuildingTag({ id, zh, building, civ }: { id: number; zh: string; building?: { pic: number }; civ?: string }) {
  return building ? <Link className="ud-tag" to={entityCivLink('building', id, civ)}><BuildingIcon b={building} />{zh}</Link> : <span className="ud-tag">{zh}</span>;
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
        {isPair ? <>训练资源按本页已出示的每对造价（一次训练 <span className="num nw">{tc} 只</span>）；</> : '训练资源按本页已出示的造价；'}
        没有折后训练价时用目录造价。未选时代按城堡时代。食物按农田，不含播种。
      </p>
      <p className="ud-gather ds-row-wrap" data-t="rc-uline">
        <Icon name="clock" />
        {isPair && <PairBadge dataT="rc-uline-pair-badge">每对（<span className="num nw">{tc} 只</span>）</PairBadge>}
        <span className="num nw" data-t="rc-uline-time">≈ 1个村民 {fmtClock(rc.total)}</span>
        <span className="ud-kicker">{AGE_ZH[a]}{rc.hasFood ? ' · 按农田计 · 不含播种' : ''}</span>
      </p>
      <Basis age={a} food={rc.hasFood} compact />
    </section>
  );
}

export function UnitCoreFallback({ coreError, rawCore, corePending, retryCore }: {
  coreError: boolean; rawCore: unknown; corePending: boolean; retryCore: () => void;
}) {
  return (
    <section className="pane">
      {coreError ? (
        <p role="alert">
          {rawCore ? '单位资料结构无法解析，当前地址保留。' : '单位资料加载失败，当前地址保留。'}
          <button type="button" className="ud-btn" onClick={retryCore} disabled={corePending}>{corePending ? '正在重试…' : '重试资料'}</button>
        </p>
      ) : <Loading />}
    </section>
  );
}

export function UnitTreeWaiting({ treesError, rawTrees, treesPending, retryTrees }: {
  treesError: boolean; rawTrees: unknown; treesPending: boolean; retryTrees: () => void;
}) {
  if (treesError) {
    return (
      <p role="alert">
        {rawTrees ? '科技树结构无法解析，目录资料仍可查看。' : '科技树资料加载失败，目录资料仍可查看。'}
        <button type="button" className="ud-btn" onClick={retryTrees} disabled={treesPending}>{treesPending ? '正在重试…' : '重试科技树'}</button>
      </p>
    );
  }
  return treesPending ? <p className="ud-kicker">科技树资料加载中，目录资料仍可查看。</p> : <p role="alert">科技树资料尚不可用，目录资料仍可查看。</p>;
}

export function UnitUpgradeSwitch({ isE, baseTo, eliteTo }: { isE: boolean; baseTo: string; eliteTo: string }) {
  return (
    <div className="eseg" role="radiogroup" aria-label="普通或精锐">
      <Link role="radio" aria-checked={!isE} className={isE ? undefined : 'on'} to={baseTo} replace>普通</Link>
      <Link role="radio" aria-checked={isE} className={isE ? 'on' : undefined} to={eliteTo} replace>精锐</Link>
    </div>
  );
}

const UNIT_DETAIL_JUMPS = [
  ['unit-core', '属性'], ['unit-obtain', '如何获得'], ['unit-garrison', '驻军'], ['unit-reverse-counters', '克制'],
  ['unit-notes', '说明'], ['unit-related', '相关'], ['unit-peers', '同类对照'], ['unit-civ-rank', '各文明对照'],
  ['unit-history', '更新日志'],
] as const;

export function buildUnitChapterItems({ alternate, showCivRank, showPeers, onOpenHistory }: {
  alternate: boolean; showCivRank: boolean; showPeers: boolean; onOpenHistory: () => void;
}): DetailChapterItem[] {
  return UNIT_DETAIL_JUMPS.filter(
    ([id]) =>
      (!alternate || (id !== 'unit-obtain' && id !== 'unit-garrison')) &&
      (id !== 'unit-civ-rank' || showCivRank) &&
      (id !== 'unit-peers' || showPeers),
  ).map(([id, label]) => ({
    kind: 'button',
    id,
    label,
    onClick: () => (id === 'unit-history' ? onOpenHistory() : document.getElementById(id)?.scrollIntoView({ block: 'start' })),
  }));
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
      ) : <p className="ud-kicker">当前单位暂无已建模的数值科技</p>}
    </div>
  );
}
