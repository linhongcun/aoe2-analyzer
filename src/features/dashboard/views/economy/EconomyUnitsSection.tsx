import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../../data';
import { computeFoodFreeUnits, computeGoldFreeConversions, computeUnitCostDiscounts, type DiscountAgeFilter, type DiscountMetric, type EconomyContext } from '../../../../domain/dashboardEconomyUnits';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { CivIcon, TechIcon, UnitIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { AGE_ZH } from '../../../../domain/ratings';
import { EconomyCard, EconomyRankingList, EconomySection, CostParts, CivChipLink, Num, fmtPct, fmt2 } from './economyShared';

export default function EconomySectionA({ ctx }: { ctx: EconomyContext }) {
  const foodFree = useMemo(() => computeFoodFreeUnits(ctx), [ctx]);
  const conversions = useMemo(() => computeGoldFreeConversions(ctx), [ctx]);
  const [age, setAge] = useState<DiscountAgeFilter>('all');
  const [metric, setMetric] = useState<DiscountMetric>('total');
  const [expanded, setExpanded] = useState(false);
  const discounts = useMemo(() => computeUnitCostDiscounts(ctx, age, metric), [ctx, age, metric]);
  return (
    <EconomySection
      id="dash-econ-resources"
      kicker="A · RESOURCE COST"
      title="资源结构异类与造价折扣"
      desc={<>无粮兵、无金转化与高幅造价折扣均由 <Num>DE 188329</Num> 数据扫描得出；折扣排序采用未四舍五入精确价，展示价与游戏内一致。</>}
    >
      <div className="econ-subhead">
        <h3><Icon name="sword" /> A1 三条无粮兵线</h3>
        <p>食物为 <Num>0</Num> 且保留木材与黄金成本，排除舰船、攻城厂、贸易与攻城武器护甲。</p>
      </div>
      <div className="econ-a1-grid">
        {foodFree.map((line) => (
          <EconomyCard key={line.unit.id} className="econ-a1-card" title={<><UnitIcon u={line.unit} /> {line.unit.zh}{line.elite ? ` / ${line.elite.zh}` : ''}</>}>
            <div className="econ-meter-row"><span>造价</span><CostParts cost={line.cost} /></div>
            <div className="econ-meter-row"><span>训练建筑</span><strong>{line.buildingName}</strong></div>
            <div className="econ-meter-row"><span>覆盖</span><strong className="econ-accent"><Num>{line.civCount} 文明</Num></strong></div>
            <div className="econ-chip-list">{line.civEns.map((en) => <CivChipLink key={en} en={en} zh={civByEn(en)?.zh ?? en} />)}</div>
            {line.weaponFormIds.length > 0 && <p className="econ-inline-note">双形态兵种：默认远程形态，普通与精锐均可主动切换近战形态。</p>}
            <div className="econ-actions"><Link to={line.unitHref}>单位详情</Link><Link to={line.productionHref}>生产验算</Link><Link to={line.techTreeHref}>科技树</Link></div>
          </EconomyCard>
        ))}
      </div>

      <div className="econ-subhead">
        <h3><Icon name="sparkles" /> A2 四项无金转化科技</h3>
        <p>研究费与有效训练价严格分列；直达生产页复现持续训练村民门槛。</p>
      </div>
      <div className="econ-a2-grid">
        {conversions.map((entry) => (
          <EconomyCard key={`${entry.tech.id}-${entry.civ}`} className={entry.supportOnly ? 'econ-a2-card econ-warning-card' : 'econ-a2-card'} title={<><TechIcon t={entry.tech} /> {entry.tech.zh}</>}>
            <div className="econ-meter-row"><span>文明 / 研究</span><strong>{entry.civZh} · <CostParts cost={entry.researchCost} /> · <Num>{entry.researchTime} 秒</Num></strong></div>
            <div className="econ-meter-row"><span>转化单位</span><strong>{entry.convertedUnits.map((item) => item.unit.zh).join('、')}</strong></div>
            <div className="econ-meter-row"><span>原训练价</span><CostParts cost={entry.beforeCost} strike /></div>
            <div className="econ-meter-row"><span>研发后</span><strong className="econ-good"><CostParts cost={entry.afterCost} zeroKeys={['Gold']} /></strong></div>
            <div className="econ-meter-row"><span>持续训练门槛</span><strong><Num>{entry.beforeVillagers} 村民</Num> 至 <Num>{entry.afterVillagers} 村民</Num></strong></div>
            {entry.supportOnly && <p className="econ-warning-note">僧侣/支援类转化，不按正面爆兵口径解读。</p>}
            <div className="econ-actions"><Link to={entry.productionHref}>生产验算</Link><Link to={entry.techHref}>科技详情</Link></div>
          </EconomyCard>
        ))}
      </div>

      <div className="econ-subhead econ-subhead-controls">
        <div>
          <h3><Icon name="filter" /> A3 高幅单位造价折扣</h3>
          <p><Num>{discounts.totalGroups} 组</Num> 文明加成；研究费折扣单独提示，绝不混入单位造价榜。</p>
        </div>
        <div className="econ-controls">
          <DashboardSegmented<DiscountAgeFilter> label="时代" value={age} onChange={(v) => { setAge(v); setExpanded(false); }} options={[{ value: 'all', label: '全时代峰值' }, { value: 2, label: '封建' }, { value: 3, label: '城堡' }, { value: 4, label: '帝王' }]} />
          <DashboardSegmented<DiscountMetric> label="排序口径" value={metric} onChange={(v) => { setMetric(v); setExpanded(false); }} options={[{ value: 'total', label: '总资源等效' }, { value: 'single', label: '单资源最高' }]} />
        </div>
      </div>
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
              <span className="econ-civ-label"><CivIcon c={{ en: row.civ, zh: row.civZh } as never} />{row.civZh}</span>
              <span className="econ-unit-label"><UnitIcon u={row.representativeUnit} />{row.representativeUnit.zh}<em>{AGE_ZH[row.age]}峰值 · <Num>{row.unitCount} 单位</Num></em></span>
              <strong className="econ-accent"><Num>{fmtPct(metric === 'total' ? row.totalPct : row.singlePct)}</Num></strong>
              <span className="econ-cost-delta"><CostParts cost={row.baseCost} strike /> <span aria-hidden="true">至</span> <CostParts cost={row.effectiveCost} /></span>
              <span className="econ-nominal">名义 {row.appliedPcts.map((pct) => `-${pct}%`).join(' + ')}；{row.nominalText}</span>
              <span className="econ-row-actions"><Link to={row.productionHref}>生产验算</Link><Link to={row.unitHref}>单位详情</Link></span>
            </div>
          );
        }}
      />
      <p className="econ-footnote">科研费用减免单列说明：西班牙「铁匠铺升级不消耗黄金」、中国「科技费用按时代递减」、勃艮第「经济科技食物费用降低」等属于科研费用折扣而非单位训练造价折扣，不在本榜混排；经济科技科研折扣已于下方板块 B 劳动量回本计算中自动计入。精确折扣率基于 .dat 多时代原始累乘倍率排序，可能显示 <Num>{fmt2(29.96)}%</Num>、<Num>{fmt2(29.99)}%</Num>、<Num>{fmt2(30.43)}%</Num>、<Num>{fmt2(20.28)}%</Num> 等与名义整数略差的值；折后价按站内 roundHalfPrice 显示。</p>
    </EconomySection>
  );
}
