import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../../data';
import {
  computeFoodFreeUnits,
  computeGoldFreeConversions,
  computeUnitCostDiscounts,
  type DiscountAgeFilter,
  type DiscountMetric,
  type EconomyContext,
} from '../../../../domain/dashboardEconomyUnits';
import { buildAgeOptions } from '../../../../shared/ui/AgePicker';
import { DashboardAgeSegmented, DashboardSegmented } from '../../components/DashboardPrimitives';
import { CivIcon, TechIcon, UnitIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { AGE_ZH } from '../../../../domain/ratings';
import { EconomyCard, EconomyRankingList, EconomySection, CostParts, CivChipLink, Num, fmtPct } from './economyShared';
import { DashboardRankBar } from '../../components/DashboardRankBar';
import { useDashboardEntryState } from '../../components/useDashboardFocus';

export default function EconomySectionA({
  ctx,
  age,
  metric,
  onFilterChange,
}: {
  ctx: EconomyContext;
  age: DiscountAgeFilter;
  metric: DiscountMetric;
  onFilterChange: (age: DiscountAgeFilter, metric: DiscountMetric) => void;
}) {
  const foodFree = useMemo(() => computeFoodFreeUnits(ctx), [ctx]);
  const conversions = useMemo(() => computeGoldFreeConversions(ctx), [ctx]);
  const filterKey = `${String(age)}|${metric}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.discounts.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const setExpanded = (next: boolean | ((current: boolean) => boolean)) =>
    setExpandedMap((current) => ({ ...current, [filterKey]: typeof next === 'function' ? next(expanded) : next }));
  const discounts = useMemo(() => computeUnitCostDiscounts(ctx, age, metric), [ctx, age, metric]);
  return (
    <EconomySection
      id="dash-econ-resources"
      kicker="A · RESOURCE COST"
      title="无粮兵、免金科技与造价折扣"
      desc={<>汇总不花食物的兵种、能让金兵变免金的科技，以及省钱最多的单位折扣；折扣按精确折后价排序，展示价与游戏内取整一致。</>}
    >
      <div className="econ-subhead">
        <h3>
          <Icon name="sword" />
          <span className="econ-heading-text">A1 3 条不花食物的兵线</span>
        </h3>
        <p>
          造价为 <Num>0</Num> 食物，仍需木材与黄金（不含舰船、攻城武器与贸易单位）。
        </p>
      </div>
      <div className="econ-a1-grid ds-grid-2">
        {foodFree.map((line) => (
          <EconomyCard
            key={line.unit.id}
            className="econ-a1-card"
            icon={<UnitIcon u={line.unit} />}
            title={`${line.unit.zh}${line.elite ? ` / ${line.elite.zh}` : ''}`}
          >
            <div className="econ-meter-row">
              <span>造价</span>
              <CostParts cost={line.cost} />
            </div>
            <div className="econ-meter-row">
              <span>训练建筑</span>
              <strong>{line.buildingName}</strong>
            </div>
            <div className="econ-meter-row">
              <span>覆盖</span>
              <strong className="econ-accent">
                <Num>{line.civCount} 文明</Num>
              </strong>
            </div>
            <div className="econ-chip-list ds-wrap">
              {line.civEns.map((en) => (
                <CivChipLink key={en} en={en} zh={civByEn(en)?.zh ?? en} />
              ))}
            </div>
            {line.weaponFormIds.length > 0 && (
              <p className="econ-inline-note ds-inset ds-text2-xs">双形态兵种：默认远程形态，普通与精锐均可主动切换近战形态。</p>
            )}
            <div className="econ-actions ds-wrap">
              <Link to={line.unitHref}>单位详情</Link>
              <Link to={line.productionHref}>生产验算</Link>
              <Link to={line.techTreeHref}>科技树</Link>
            </div>
          </EconomyCard>
        ))}
      </div>

      <div id="dash-econ-a2" className="econ-subhead">
        <h3>
          <Icon name="sparkles" />
          <span className="econ-heading-text">A2 4 项免金转化科技</span>
        </h3>
        <p>研究费与转化后的训练价分开标明，点击可去生产计算器查持续出兵所需村民数。</p>
      </div>
      <div className="econ-a2-grid ds-grid-2">
        {conversions.map((entry) => (
          <EconomyCard
            key={`${entry.tech.id}-${entry.civ}`}
            className={entry.supportOnly ? 'econ-a2-card econ-warning-card' : 'econ-a2-card'}
            icon={<TechIcon t={entry.tech} />}
            title={entry.tech.zh}
          >
            <div className="econ-meter-row">
              <span>文明 / 研究</span>
              <strong>
                {entry.civZh} · <CostParts cost={entry.researchCost} /> · <Num>{entry.researchTime} 秒</Num>
              </strong>
            </div>
            <div className="econ-meter-row">
              <span>转化单位</span>
              <strong>{entry.convertedUnits.map((item) => item.unit.zh).join('、')}</strong>
            </div>
            <div className="econ-meter-row">
              <span>原训练价</span>
              <CostParts cost={entry.beforeCost} strike />
            </div>
            <div className="econ-meter-row">
              <span>研发后</span>
              <strong className="econ-good">
                <CostParts cost={entry.afterCost} zeroKeys={['Gold']} />
              </strong>
            </div>
            <div className="econ-meter-row">
              <span>持续训练门槛</span>
              <strong>
                <Num>{entry.beforeVillagers} 村民</Num> 至 <Num>{entry.afterVillagers} 村民</Num>
              </strong>
            </div>
            {entry.supportOnly && <p className="econ-warning-note ds-tone-warn">僧侣/支援类转化，不按正面爆兵口径解读。</p>}
            <div className="econ-actions ds-wrap">
              <Link to={entry.productionHref}>生产验算</Link>
              <Link to={entry.techHref}>科技详情</Link>
            </div>
          </EconomyCard>
        ))}
      </div>

      <div className="dash-rank-scope" data-dash-rank-scope data-rank-expanded={expanded ? 'true' : undefined}>
        <div className="econ-subhead econ-subhead-controls">
          <div>
            <h3>
              <Icon name="filter" />
              <span className="econ-heading-text">A3 造价省最多的单位</span>
            </h3>
            <p>
              <Num>{discounts.totalGroups} 组</Num> 文明加成；研究费折扣单独提示，不混入单位造价榜。
            </p>
          </div>
          <div className="econ-controls ds-wrap">
            <DashboardAgeSegmented
              label="时代"
              value={String(age)}
              onChange={(v) => {
                onFilterChange(v === 'all' ? 'all' : (Number(v) as 2 | 3 | 4), metric);
              }}
              options={[{ value: 'all', label: '全时代最高' }, ...buildAgeOptions([2, 3, 4], { short: true })]}
            />
            <DashboardSegmented<DiscountMetric>
              label="算法"
              value={metric}
              onChange={(v) => onFilterChange(age, v)}
              options={[
                { value: 'total', label: '总资源最省' },
                { value: 'single', label: '单项资源最省' },
              ]}
            />
          </div>
        </div>
        {expanded && (
          <DashboardRankBar
            title="造价省最多的单位"
            count={discounts.ranked.length}
            unit="组"
            conditions={[age === 'all' ? '全时代最高' : (AGE_ZH[Number(age)] ?? '全时代最高'), metric === 'total' ? '总资源最省' : '单项资源最省']}
            onCollapse={() => setExpanded(false)}
          />
        )}
        <EconomyRankingList
          ranked={discounts.ranked}
          collapsed={discounts.collapsed}
          expanded={expanded}
          onToggle={() => setExpanded((v) => !v)}
          totalUnitLabel="组"
          renderRow={(ranked) => {
            const row = ranked.item;
            return (
              <div className="econ-discount-row">
                <span className="econ-civ-label ds-row-sm">
                  <CivIcon c={{ en: row.civ, zh: row.civZh } as never} />
                  {row.civZh}
                </span>
                <span className="econ-unit-label ds-row-sm">
                  <UnitIcon u={row.representativeUnit} />
                  {row.representativeUnit.zh}
                  <em>
                    {AGE_ZH[row.age]}峰值 · <Num>{row.unitCount} 单位</Num>
                  </em>
                </span>
                <strong className="econ-accent">
                  <Num>{fmtPct(metric === 'total' ? row.totalPct : row.singlePct)}</Num>
                </strong>
                <span className="econ-cost-delta ds-row-wrap ds-text2-xs">
                  <CostParts cost={row.baseCost} strike /> <span aria-hidden="true">至</span> <CostParts cost={row.effectiveCost} />
                </span>
                <span className="econ-nominal ds-muted-xs">
                  名义 {row.appliedPcts.map((pct) => `-${pct}%`).join(' + ')}；{row.nominalText}
                </span>
                <span className="econ-row-actions ds-inline-wrap">
                  <Link to={row.productionHref}>生产验算</Link>
                  <Link to={row.unitHref}>单位详情</Link>
                </span>
              </div>
            );
          }}
        />
      </div>
      <p className="econ-footnote ds-inset ds-text2-xs">
        研究费减免不混入单位造价榜：例如西班牙铁匠铺升级免金、中国科技费用递减、勃艮第经济科技省食物，均属于研究费优惠；经济科技的研究优惠已在下方回本计算中计入。单位折扣按精确折后价排序，展示价与游戏内取整一致。
      </p>
    </EconomySection>
  );
}
