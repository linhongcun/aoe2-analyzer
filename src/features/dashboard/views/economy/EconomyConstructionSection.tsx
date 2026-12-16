import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { computeBuildingDurability, computeBuildingStoneDiscounts } from '../../../../domain/dashboardEconomyBuildings';
import { type ConstructionBenchmarkResult, type SicilianDonjonResult } from '../../../../domain/dashboardEconomyTypes';
import { DashboardSliceError, DashboardSliceSkeleton } from '../../components/DashboardPrimitives';
import { BuildingIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { AGE_ZH } from '../../../../domain/ratings';
import { dashboardOverviewFullSlots, type DashboardRankSwitchTarget } from '../../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../../components/useDashboardFocus';
import { EconomyCard, EconomyRankedCard, EconomyRankingList, EconomySection, Num, fmt2, fmtCompact } from './economyShared';

const PEER_LABEL: Readonly<Record<ConstructionBenchmarkResult['benchmark']['key'], string>> = Object.freeze({
  castle: '城堡',
  tower: '瞭望箭塔',
  tc: '额外城镇中心',
});

function constructionHrefWithTc(href: string, tc: '0' | '1'): string {
  const [path, query = ''] = href.split('?');
  const params = new URLSearchParams(query);
  params.set('tc', tc);
  return `${path}?${params.toString()}`;
}

function ConstructionBenchmarkCard({
  ctx,
  result,
  expanded,
  onToggle,
  switchTargets,
  className = '',
}: {
  ctx: EconomyContext;
  result: ConstructionBenchmarkResult;
  expanded: boolean;
  onToggle: (next: boolean, viaKeyboard: boolean, manageFocus?: boolean) => void;
  switchTargets: readonly DashboardRankSwitchTarget[];
  className?: string;
}) {
  const benchmark = result.benchmark;
  const building = ctx.core.buildingById[benchmark.buildingId];
  return (
    <EconomyRankedCard
      className={className}
      icon={building ? <BuildingIcon b={building} /> : undefined}
      title={benchmark.label}
      note={
        <>
          固定 <Num>4 村民</Num>同建（已有首座城镇中心）；耗时精确到 <Num>0.01 秒</Num>合并并列，避免细微浮点误差造成假排名。
        </>
      }
      expanded={expanded}
      onCollapse={() => onToggle(false, false, false)}
      rankTitle={benchmark.label}
      count={result.ranked.length}
      unit="文明"
      conditions={['4 村民同建', '已有首座城镇中心']}
      switchTargets={switchTargets}
      twoColumn
      boardId={`construction-${benchmark.key}`}
    >
      <EconomyRankingList
        ranked={result.ranked}
        collapsed={result.collapsed}
        expanded={expanded}
        manageFocus={false}
        onToggle={(viaKeyboard) => onToggle(!expanded, viaKeyboard, true)}
        renderRow={(rankedRow) => {
          const row = rankedRow.item;
          return (
            <div className="econ-construction-row">
              <strong>{row.civZh}</strong>
              <span className="econ-accent">
                <Num>{fmt2(row.displaySeconds)} 秒</Num>
              </span>
              <span>
                单人 <Num>{fmt2(row.singleSeconds)} 秒</Num> · 村民秒 <Num>{fmt2(row.villagerSeconds)}</Num>
              </span>
              <span className="econ-row-actions ds-inline-wrap">
                <Link to={row.href}>施工验算</Link>
                {benchmark.key === 'castle' && row.civ === 'Sicilians' && <Link to={constructionHrefWithTc(row.href, '0')}>首座起造对照</Link>}
              </span>
            </div>
          );
        }}
      />
    </EconomyRankedCard>
  );
}

export default function EconomyConstructionSection({
  ctx,
  constructionResults,
  donjon,
  constructionPending,
  constructionError,
  onRetryConstruction,
}: {
  ctx: EconomyContext;
  constructionResults: readonly ConstructionBenchmarkResult[] | null;
  donjon: SicilianDonjonResult | null;
  constructionPending: boolean;
  constructionError: boolean;
  onRetryConstruction: () => void;
}) {
  const stoneRows = useMemo(() => computeBuildingStoneDiscounts(ctx), [ctx]);
  const durabilityRows = useMemo(() => computeBuildingDurability(ctx), [ctx]);
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.construction.expanded', {});
  const expandFocus = useDashboardExpandFocus();
  const activeBenchmark = constructionResults?.find((result) => expandedMap[result.benchmark.key] === true)?.benchmark.key ?? null;
  const activeIndex = constructionResults?.findIndex((result) => result.benchmark.key === activeBenchmark) ?? -1;
  const constructionCardCount = (constructionResults?.length ?? 0) + (donjon?.row ? 1 : 0);
  const fullSlots = dashboardOverviewFullSlots(constructionCardCount, activeIndex >= 0 ? activeIndex : null);
  const activate = (benchmarkKey: ConstructionBenchmarkResult['benchmark']['key'], next: boolean, viaKeyboard: boolean, manageFocus = true) => {
    const switching = next && activeBenchmark !== null && activeBenchmark !== benchmarkKey;
    if (manageFocus) {
      expandFocus({
        resolveContainer: () => document.querySelector<HTMLElement>(`[data-econ-board="construction-${benchmarkKey}"]`),
        expanded: !next,
        viaKeyboard,
        focusMode: switching ? 'title' : 'row',
      });
    }
    setExpandedMap((current) => {
      const updated = { ...current };
      if (next) {
        for (const key of Object.keys(PEER_LABEL)) delete updated[key];
      }
      updated[benchmarkKey] = next;
      return updated;
    });
  };
  return (
    <EconomySection
      id="dash-econ-construction"
      kicker="C2 · CONSTRUCTION"
      title="建城速度、省石与建筑血量"
      desc="建造耗时、省石料和建筑生命值三项分开对比；就算施工工期数据未加载，省石与血量表仍可正常查看。"
    >
      <div className="econ-subhead">
        <h3>
          <Icon name="hammer" />
          <span className="econ-heading-text">4 村民同建耗时对比</span>
        </h3>
        <p>前提：已有首座城镇中心，统一 4 名村民一起造城堡、瞭望箭塔或额外城镇中心。</p>
      </div>
      {constructionError ? (
        <DashboardSliceError sliceLabel="多人施工工期" onRetry={onRetryConstruction} />
      ) : constructionPending || !constructionResults ? (
        <DashboardSliceSkeleton label="多人施工工期" />
      ) : (
        <div className="econ-construction-grid ds-grid-2">
          {constructionResults.map((result, index) => (
            <ConstructionBenchmarkCard
              key={result.benchmark.key}
              ctx={ctx}
              result={result}
              expanded={expandedMap[result.benchmark.key] === true}
              onToggle={(next, viaKeyboard, manage) => activate(result.benchmark.key, next, viaKeyboard, manage)}
              className={fullSlots[index] ? 'dash-overview-full' : ''}
              switchTargets={constructionResults
                .filter((peer) => peer.benchmark.key !== result.benchmark.key)
                .map((peer) => ({
                  key: peer.benchmark.key,
                  label: PEER_LABEL[peer.benchmark.key],
                  onSelect: (viaKeyboard) => activate(peer.benchmark.key, true, viaKeyboard),
                }))}
            />
          ))}
          {donjon?.row && (
            <EconomyCard
              className={fullSlots[constructionResults.length] ? 'dash-overview-full' : ''}
              title="西西里城楼对照"
              note="封建替代防御建筑单独展示，不混入常规城堡/箭塔/TC 榜。"
            >
              <p>
                <strong className="econ-accent">
                  <Num>{fmt2(donjon.row.displaySeconds)} 秒</Num>
                </strong>{' '}
                · 单人 <Num>{fmt2(donjon.row.singleSeconds)} 秒</Num>
              </p>
              <Link to={donjon.href}>施工验算</Link>
            </EconomyCard>
          )}
        </div>
      )}
      <div className="econ-building-grid ds-grid-2">
        <EconomyCard
          title="石料减免"
          note={
            <>
              建筑石料折扣独立展示并标明达峰时代；西西里初始石料 <Num>+100 石</Num> 属开局资源，不在本榜混排；模拟器链接均按 1v1 不含队友加成。
            </>
          }
        >
          <div className="econ-mini-list">
            {stoneRows.map((row) => (
              <Link key={`${row.civ}-${row.buildingId}-${row.age}`} to={row.simHref} className="econ-mini-row">
                <strong>
                  {row.civZh} · {row.buildingZh}
                </strong>
                <span>
                  <Num>{row.baseStone} 石</Num> 至 <Num>{fmtCompact(row.effectiveStone)} 石</Num>
                </span>
                <em>
                  {AGE_ZH[row.age]} · {row.nominalText}
                </em>
              </Link>
            ))}
          </div>
        </EconomyCard>
        <EconomyCard title="建筑血量排行" note="城堡期空科技，完整复用建筑模拟器生命值格式；拜占庭为名义 +30% 按时代累乘。">
          <div className="econ-mini-list">
            {durabilityRows.map((row) => (
              <Link key={`${row.civ}-${row.buildingId}`} to={row.simHref} className="econ-mini-row">
                <strong>
                  {row.civZh} · {row.buildingZh}
                </strong>
                <span>
                  <Num>{row.hpDisplay} HP</Num>（基准 <Num>{row.baseHp} HP</Num>）
                </span>
                <em>建筑模拟器复算</em>
              </Link>
            ))}
          </div>
        </EconomyCard>
      </div>
    </EconomySection>
  );
}
