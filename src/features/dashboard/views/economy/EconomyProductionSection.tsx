import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { computeProductionBenchmark, type EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { PRODUCTION_BENCHMARKS, type ProductionBenchmarkMeta } from '../../../../domain/dashboardEconomyTypes';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { Icon } from '../../../../shared/ui/Icon';
import { EconomyCard, EconomyRankingList, EconomySection, Num, fmt2 } from './economyShared';
import { useDashboardEntryState } from '../../components/useDashboardFocus';

function ProductionBenchmarkCard({
  ctx,
  benchmark,
  view,
  onViewChange,
}: {
  ctx: EconomyContext;
  benchmark: ProductionBenchmarkMeta;
  view: 'speed' | 'villagers';
  onViewChange: (view: 'speed' | 'villagers') => void;
}) {
  const filterKey = `${benchmark.key}|${view}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.production.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const setExpanded = (next: boolean | ((current: boolean) => boolean)) =>
    setExpandedMap((current) => ({ ...current, [filterKey]: typeof next === 'function' ? next(expanded) : next }));
  const result = useMemo(() => computeProductionBenchmark(ctx, benchmark), [ctx, benchmark]);
  const ranked = view === 'speed' ? result.speedRanked : result.villagerRanked;
  const collapsed = view === 'speed' ? result.speedCollapsed : result.villagerCollapsed;
  return (
    <EconomyCard
      title={benchmark.label}
      note={
        <>
          <Num>{result.rows.length} 文明</Num> 可按固定 <Num>2 座</Num>生产建筑训练；出兵速度与不停产村民数分列。
        </>
      }
    >
      <DashboardSegmented<'speed' | 'villagers'>
        label="视角"
        value={view}
        onChange={onViewChange}
        options={[
          { value: 'speed', label: '出兵速度' },
          { value: 'villagers', label: '不停产最少村民' },
        ]}
      />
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
              <span>
                <Num>{fmt2(row.seconds)} 秒</Num> · <Num>{fmt2(row.perMinute)}/分</Num>
              </span>
              <span>
                <Num>{row.villagers} 村民</Num>（精确 <Num>{fmt2(row.exactVillagers)}</Num>）
              </span>
              <Link to={row.href}>生产验算</Link>
            </div>
          );
        }}
      />
    </EconomyCard>
  );
}

export default function EconomyProductionSection({
  ctx,
  modes,
  onModeChange,
}: {
  ctx: EconomyContext;
  modes: Readonly<Record<string, 'speed' | 'villagers'>>;
  onModeChange: (key: string, mode: 'speed' | 'villagers') => void;
}) {
  return (
    <EconomySection
      id="dash-econ-production"
      kicker="C1 · PRODUCTION"
      title="双建筑不停产爆兵对比"
      desc="固定 2 座生产建筑，分别看谁出兵最快、谁用最少村民就能供得起不停产，点链接可去生产计算器复算。"
    >
      <div className="econ-subhead">
        <h3>
          <Icon name="factory" />
          <span className="econ-heading-text">4 组常见双建筑出兵对比</span>
        </h3>
        <p>点击每行可直接带入相同时代与科技条件复算。</p>
      </div>
      <div className="econ-production-grid ds-grid-2">
        {PRODUCTION_BENCHMARKS.map((benchmark) => (
          <ProductionBenchmarkCard
            key={benchmark.key}
            ctx={ctx}
            benchmark={benchmark}
            view={modes[benchmark.key] ?? 'speed'}
            onViewChange={(view) => onModeChange(benchmark.key, view)}
          />
        ))}
      </div>
    </EconomySection>
  );
}
