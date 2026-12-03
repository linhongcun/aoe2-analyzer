import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { computeProductionBenchmark, type EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { PRODUCTION_BENCHMARKS, type ProductionBenchmarkMeta } from '../../../../domain/dashboardEconomyTypes';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { Icon } from '../../../../shared/ui/Icon';
import { EconomyCard, EconomyRankingList, EconomySection, Num, fmt2 } from './economyShared';

function ProductionBenchmarkCard({ ctx, benchmark }: { ctx: EconomyContext; benchmark: ProductionBenchmarkMeta }) {
  const [view, setView] = useState<'speed' | 'villagers'>('speed');
  const [expanded, setExpanded] = useState(false);
  const result = useMemo(() => computeProductionBenchmark(ctx, benchmark), [ctx, benchmark]);
  const ranked = view === 'speed' ? result.speedRanked : result.villagerRanked;
  const collapsed = view === 'speed' ? result.speedCollapsed : result.villagerCollapsed;
  return (
    <EconomyCard title={benchmark.label} note={<><Num>{result.rows.length} 文明</Num> 可按固定 <Num>2 座</Num>生产建筑训练；训练速度与最低村民门槛分列。</>}>
      <DashboardSegmented<'speed' | 'villagers'> label="观察口径" value={view} onChange={(v) => { setView(v); setExpanded(false); }} options={[{ value: 'speed', label: '训练提速' }, { value: 'villagers', label: '最低村民门槛' }]} />
      <EconomyRankingList
        ranked={ranked}
        collapsed={collapsed}
        expanded={expanded}
        onToggle={() => setExpanded((v) => !v)}
        renderRow={(rankedRow) => {
          const row = rankedRow.item;
          return (
            <div className="econ-production-row">
              <strong>{row.civZh}</strong>
              <span><Num>{fmt2(row.seconds)} 秒</Num> · <Num>{fmt2(row.perMinute)}/分</Num></span>
              <span><Num>{row.villagers} 村民</Num>（精确 <Num>{fmt2(row.exactVillagers)}</Num>）</span>
              <Link to={row.href}>生产验算</Link>
            </div>
          );
        }}
      />
    </EconomyCard>
  );
}

export default function EconomyProductionSection({ ctx }: { ctx: EconomyContext }) {
  return (
    <EconomySection
      id="dash-econ-production"
      kicker="C1 · PRODUCTION"
      title="固定双建筑爆兵标杆"
      desc="以固定 2 座生产建筑分离训练提速与最低村民门槛，直达持续生产工具复现。"
    >
      <div className="econ-subhead"><h3><Icon name="factory" /> 4 组训练容量标杆</h3><p>所有深链固定精确 6 键生产参数。</p></div>
      <div className="econ-production-grid">
        {PRODUCTION_BENCHMARKS.map((benchmark) => <ProductionBenchmarkCard key={benchmark.key} ctx={ctx} benchmark={benchmark} />)}
      </div>
    </EconomySection>
  );
}
