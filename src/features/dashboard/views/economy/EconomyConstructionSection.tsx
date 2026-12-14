import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import { computeBuildingDurability, computeBuildingStoneDiscounts } from '../../../../domain/dashboardEconomyBuildings';
import { type ConstructionBenchmarkResult, type SicilianDonjonResult } from '../../../../domain/dashboardEconomyTypes';
import { DashboardSliceError, DashboardSliceSkeleton } from '../../components/DashboardPrimitives';
import { BuildingIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { AGE_ZH } from '../../../../domain/ratings';
import { useDashboardEntryState } from '../../components/useDashboardFocus';
import { EconomyCard, EconomyRankingList, EconomySection, Num, fmt2, fmtCompact } from './economyShared';

function constructionHrefWithTc(href: string, tc: '0' | '1'): string {
  const [path, query = ''] = href.split('?');
  const params = new URLSearchParams(query);
  params.set('tc', tc);
  return `${path}?${params.toString()}`;
}

function ConstructionBenchmarkCard({ ctx, result }: { ctx: EconomyContext; result: ConstructionBenchmarkResult }) {
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.construction.expanded', {});
  const benchmark = result.benchmark;
  const expanded = expandedMap[benchmark.key] === true;
  const building = ctx.core.buildingById[benchmark.buildingId];
  return (
    <EconomyCard
      icon={building ? <BuildingIcon b={building} /> : undefined}
      title={benchmark.label}
      note={
        <>
          固定 <Num>4 村民</Num>同建（已有首座城镇中心）；耗时精确到 <Num>0.01 秒</Num>合并并列，避免细微浮点误差造成假排名。
        </>
      }
    >
      <EconomyRankingList
        ranked={result.ranked}
        collapsed={result.collapsed}
        expanded={expanded}
        onToggle={() => setExpandedMap((current) => ({ ...current, [benchmark.key]: !expanded }))}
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
    </EconomyCard>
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
          {constructionResults.map((result) => (
            <ConstructionBenchmarkCard key={result.benchmark.key} ctx={ctx} result={result} />
          ))}
          {donjon?.row && (
            <EconomyCard title="西西里城楼对照" note="封建替代防御建筑单独展示，不混入常规城堡/箭塔/TC 榜。">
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
