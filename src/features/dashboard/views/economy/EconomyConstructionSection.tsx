import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { computeBuildingDurability, computeBuildingStoneDiscounts } from '../../../../domain/dashboardEconomyBuildings';
import type { EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import type { ConstructionBenchmarkResult, SicilianDonjonResult } from '../../../../domain/dashboardEconomyTypes';
import { AGE_ZH } from '../../../../domain/ratings';
import { BuildingIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { DashboardSliceError, DashboardSliceSkeleton } from '../../components/DashboardPrimitives';
import { dashboardOverviewFullSlots } from '../../components/DashboardRankBar';
import { useDashboardEntryState, useDashboardExpandFocus } from '../../components/useDashboardFocus';
import { EconomyCard, EconomyRankedCard, EconomyRankingList, EconomySection, fmt2, fmtCompact, Num } from './economyShared';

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
  const activeKey = constructionResults?.find((r) => expandedMap[r.benchmark.key] === true)?.benchmark.key ?? null;
  const activeIdx = constructionResults?.findIndex((r) => r.benchmark.key === activeKey) ?? -1;
  const fullSlots = dashboardOverviewFullSlots((constructionResults?.length ?? 0) + (donjon?.row ? 1 : 0), activeIdx >= 0 ? activeIdx : null);

  const activate = (key: ConstructionBenchmarkResult['benchmark']['key'], next: boolean, viaKeyboard: boolean, manageFocus = true) => {
    if (manageFocus) {
      expandFocus({
        resolveContainer: () => document.querySelector<HTMLElement>(`[data-econ-board="construction-${key}"]`),
        expanded: !next,
        viaKeyboard,
        focusMode: next && activeKey !== null && activeKey !== key ? 'title' : 'row',
      });
    }
    setExpandedMap((cur) => {
      const updated = { ...cur };
      if (next) for (const k of Object.keys(PEER_LABEL)) delete updated[k];
      updated[key] = next;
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
        <h3><Icon name="hammer" /><span className="econ-heading-text">4 村民同建耗时对比</span></h3>
        <p>前提：已有首座城镇中心，统一 4 名村民一起造城堡、瞭望箭塔或额外城镇中心。</p>
      </div>
      {constructionError ? (
        <DashboardSliceError sliceLabel="多人施工工期" onRetry={onRetryConstruction} />
      ) : constructionPending || !constructionResults ? (
        <DashboardSliceSkeleton label="多人施工工期" />
      ) : (
        <div className="econ-construction-grid ds-grid-2">
          {constructionResults.map((result, idx) => {
            const bm = result.benchmark;
            const building = ctx.core.buildingById[bm.buildingId];
            const expanded = expandedMap[bm.key] === true;
            return (
              <EconomyRankedCard
                key={bm.key}
                className={fullSlots[idx] ? 'dash-overview-full' : ''}
                icon={building ? <BuildingIcon b={building} /> : undefined}
                title={bm.label}
                note={<>固定 <Num>4 村民</Num>同建（已有首座城镇中心）；耗时精确到 <Num>0.01 秒</Num>合并并列，避免细微浮点误差造成假排名。</>}
                expanded={expanded}
                onCollapse={() => activate(bm.key, false, false, false)}
                rankTitle={bm.label}
                count={result.ranked.length}
                unit="文明"
                conditions={['4 村民同建', '已有首座城镇中心']}
                switchTargets={constructionResults
                  .filter((p) => p.benchmark.key !== bm.key)
                  .map((p) => ({ key: p.benchmark.key, label: PEER_LABEL[p.benchmark.key], onSelect: (kb) => activate(p.benchmark.key, true, kb) }))}
                twoColumn
                boardId={`construction-${bm.key}`}
              >
                <EconomyRankingList
                  ranked={result.ranked}
                  collapsed={result.collapsed}
                  expanded={expanded}
                  manageFocus={false}
                  onToggle={(kb) => activate(bm.key, !expanded, kb, true)}
                  renderRow={({ item: row }) => (
                    <div className="econ-construction-row">
                      <strong>{row.civZh}</strong>
                      <span className="econ-accent"><Num>{fmt2(row.displaySeconds)} 秒</Num></span>
                      <span>单人 <Num>{fmt2(row.singleSeconds)} 秒</Num> · 村民秒 <Num>{fmt2(row.villagerSeconds)}</Num></span>
                      <span className="econ-row-actions ds-inline-wrap">
                        <Link to={row.href}>施工验算</Link>
                        {bm.key === 'castle' && row.civ === 'Sicilians' && <Link to={constructionHrefWithTc(row.href, '0')}>首座起造对照</Link>}
                      </span>
                    </div>
                  )}
                />
              </EconomyRankedCard>
            );
          })}
          {donjon?.row && (
            <EconomyCard className={fullSlots[constructionResults.length] ? 'dash-overview-full' : ''} title="西西里城楼对照" note="封建替代防御建筑单独展示，不混入常规城堡/箭塔/TC 榜。">
              <p><strong className="econ-accent"><Num>{fmt2(donjon.row.displaySeconds)} 秒</Num></strong> · 单人 <Num>{fmt2(donjon.row.singleSeconds)} 秒</Num></p>
              <Link to={donjon.href}>施工验算</Link>
            </EconomyCard>
          )}
        </div>
      )}
      <div className="econ-building-grid ds-grid-2">
        <EconomyCard title="石料减免" note={<>建筑石料折扣独立展示并标明达峰时代；西西里初始石料 <Num>+100 石</Num> 属开局资源，不在本榜混排；模拟器链接均按 1v1 不含队友加成。</>}>
          <div className="econ-mini-list">
            {stoneRows.map((r) => (
              <Link key={`${r.civ}-${r.buildingId}-${r.age}`} to={r.simHref} className="econ-mini-row">
                <strong>{r.civZh} · {r.buildingZh}</strong>
                <span><Num>{r.baseStone} 石</Num> 至 <Num>{fmtCompact(r.effectiveStone)} 石</Num></span>
                <em>{AGE_ZH[r.age]} · {r.nominalText}</em>
              </Link>
            ))}
          </div>
        </EconomyCard>
        <EconomyCard title="建筑血量排行" note="城堡期空科技，完整复用建筑模拟器生命值格式；拜占庭为名义 +30% 按时代累乘。">
          <div className="econ-mini-list">
            {durabilityRows.map((r) => (
              <Link key={`${r.civ}-${r.buildingId}`} to={r.simHref} className="econ-mini-row">
                <strong>{r.civZh} · {r.buildingZh}</strong>
                <span><Num>{r.hpDisplay} HP</Num>（基准 <Num>{r.baseHp} HP</Num>）</span>
                <em>建筑模拟器复算</em>
              </Link>
            ))}
          </div>
        </EconomyCard>
      </div>
    </EconomySection>
  );
}
