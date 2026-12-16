import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { computeProductionBenchmark, type EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { PRODUCTION_BENCHMARKS, type ProductionBenchmarkMeta } from '../../../../domain/dashboardEconomyTypes';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { dashboardOverviewFullSlots, type DashboardRankSwitchTarget } from '../../components/DashboardRankBar';
import { Icon } from '../../../../shared/ui/Icon';
import { EconomyRankedCard, EconomyRankingList, EconomySection, Num, fmt2 } from './economyShared';
import { useDashboardEntryState, useDashboardExpandFocus } from '../../components/useDashboardFocus';

const PEER_LABEL: Readonly<Record<ProductionBenchmarkMeta['key'], string>> = Object.freeze({
  knight: '骑士',
  xbow: '弩手',
  pike: '长枪兵',
  scout: '斥候骑兵',
});

function ProductionBenchmarkCard({
  ctx,
  benchmark,
  view,
  onViewChange,
  expanded,
  onToggle,
  switchTargets,
  className = '',
}: {
  ctx: EconomyContext;
  benchmark: ProductionBenchmarkMeta;
  view: 'speed' | 'villagers';
  onViewChange: (view: 'speed' | 'villagers') => void;
  expanded: boolean;
  onToggle: (next: boolean, viaKeyboard: boolean, manageFocus?: boolean) => void;
  switchTargets: readonly DashboardRankSwitchTarget[];
  className?: string;
}) {
  const result = useMemo(() => computeProductionBenchmark(ctx, benchmark), [ctx, benchmark]);
  const ranked = view === 'speed' ? result.speedRanked : result.villagerRanked;
  const collapsed = view === 'speed' ? result.speedCollapsed : result.villagerCollapsed;
  return (
    <EconomyRankedCard
      className={className}
      title={benchmark.label}
      note={
        <>
          <Num>{result.rows.length} 文明</Num> 可按固定 <Num>2 座</Num>生产建筑训练；出兵速度与不停产村民数分列。
        </>
      }
      expanded={expanded}
      onCollapse={() => onToggle(false, false, false)}
      rankTitle={benchmark.label}
      count={ranked.length}
      unit="文明"
      conditions={[view === 'speed' ? '出兵速度' : '不停产最少村民']}
      switchTargets={switchTargets}
      twoColumn
      boardId={`production-${benchmark.key}`}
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
        manageFocus={false}
        onToggle={(viaKeyboard) => onToggle(!expanded, viaKeyboard, true)}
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
    </EconomyRankedCard>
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
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.production.expanded', {});
  const expandFocus = useDashboardExpandFocus();
  const keyFor = (key: string, view: 'speed' | 'villagers') => `${key}|${view}`;
  const activeBenchmark = PRODUCTION_BENCHMARKS.find((benchmark) => expandedMap[keyFor(benchmark.key, modes[benchmark.key] ?? 'speed')] === true)?.key ?? null;
  const activeIndex = PRODUCTION_BENCHMARKS.findIndex((benchmark) => benchmark.key === activeBenchmark);
  const fullSlots = dashboardOverviewFullSlots(PRODUCTION_BENCHMARKS.length, activeIndex >= 0 ? activeIndex : null);
  const activate = (benchmarkKey: ProductionBenchmarkMeta['key'], next: boolean, viaKeyboard: boolean, manageFocus = true) => {
    const view = modes[benchmarkKey] ?? 'speed';
    const switching = next && activeBenchmark !== null && activeBenchmark !== benchmarkKey;
    if (manageFocus) {
      expandFocus({
        resolveContainer: () => document.querySelector<HTMLElement>(`[data-econ-board="production-${benchmarkKey}"]`),
        expanded: !next,
        viaKeyboard,
        focusMode: switching ? 'title' : 'row',
      });
    }
    setExpandedMap((current) => {
      const updated = { ...current };
      if (next) {
        for (const benchmark of PRODUCTION_BENCHMARKS) {
          if (benchmark.key !== benchmarkKey) {
            delete updated[keyFor(benchmark.key, 'speed')];
            delete updated[keyFor(benchmark.key, 'villagers')];
          }
        }
      }
      updated[keyFor(benchmarkKey, view)] = next;
      return updated;
    });
  };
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
        {PRODUCTION_BENCHMARKS.map((benchmark, index) => {
          const view = modes[benchmark.key] ?? 'speed';
          const expanded = expandedMap[keyFor(benchmark.key, view)] === true;
          return (
            <ProductionBenchmarkCard
              key={benchmark.key}
              ctx={ctx}
              benchmark={benchmark}
              view={view}
              onViewChange={(nextView) => onModeChange(benchmark.key, nextView)}
              expanded={expanded}
              onToggle={(next, viaKeyboard, manage) => activate(benchmark.key, next, viaKeyboard, manage)}
              className={fullSlots[index] ? 'dash-overview-full' : ''}
              switchTargets={PRODUCTION_BENCHMARKS.filter((peer) => peer.key !== benchmark.key).map((peer) => ({
                key: peer.key,
                label: PEER_LABEL[peer.key],
                onSelect: (viaKeyboard) => activate(peer.key, true, viaKeyboard),
              }))}
            />
          );
        })}
      </div>
    </EconomySection>
  );
}
