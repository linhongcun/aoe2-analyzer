import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PAYOFF_TARGETS } from '../../../../domain/ecoPayoff';
import { computeEcoPayoffTarget, grandTrunkRoadHref, type EconomyContext } from '../../../../domain/dashboardEconomyPayoff';
import { UNSUPPORTED_PAYOFF_TARGETS } from '../../../../domain/dashboardEconomyTypes';
import { RES_ZH } from '../../../../domain/ratings';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { TechIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { CivChipLink, EconomyCard, EconomyRankedCard, EconomyRankingList, EconomySection, Num, joinWarnings } from './economyShared';
import { useDashboardEntryState } from '../../components/useDashboardFocus';

export default function EconomySectionB({
  ctx,
  target,
  direction,
  onFilterChange,
}: {
  ctx: EconomyContext;
  target: number;
  direction: 'fast' | 'slow';
  onFilterChange: (target: number, direction: 'fast' | 'slow') => void;
}) {
  const filterKey = `${target}|${direction}`;
  const [expandedMap, setExpandedMap] = useDashboardEntryState<Record<string, boolean>>('economy.payoff.expanded', {});
  const expanded = expandedMap[filterKey] === true;
  const setExpanded = (next: boolean | ((current: boolean) => boolean)) =>
    setExpandedMap((current) => ({ ...current, [filterKey]: typeof next === 'function' ? next(expanded) : next }));
  const result = useMemo(() => computeEcoPayoffTarget(ctx, target), [ctx, target]);
  const tech = ctx.core.techById[target]!;
  const grandTrunk = ctx.core.techById[506];
  const ranked = direction === 'fast' ? result.fastestRanked : result.slowestRanked;
  const collapsed = direction === 'fast' ? result.fastestCollapsed : result.slowestCollapsed;
  return (
    <EconomySection
      id="dash-econ-payoff"
      kicker="B · ECO PAYBACK"
      title="经济科技回本排行"
      desc={
        <>
          统一按科技解锁时代、<Num>10 名</Num>村民采集对应资源、单程 <Num>3 格</Num>、观察 <Num>10 分钟</Num>测算；全部 <Num>56 国</Num>按四类状态分开列清。
        </>
      }
    >
      <div className="econ-payoff-controls ds-wrap">
        <DashboardSegmented<number>
          label="目标科技"
          value={target}
          onChange={(v) => onFilterChange(v, direction)}
          options={PAYOFF_TARGETS.map((id) => ({ value: id, label: ctx.core.techById[id]?.zh ?? String(id) }))}
          className="econ-tech-segmented"
        />
        <DashboardSegmented<'fast' | 'slow'>
          label="排序"
          value={direction}
          onChange={(v) => onFilterChange(target, v)}
          options={[
            { value: 'fast', label: '回本最快' },
            { value: 'slow', label: '回本最慢' },
          ]}
        />
      </div>
      <div className="econ-payoff-summary">
        <EconomyCard
          icon={<TechIcon t={tech} />}
          title={result.techZh}
          note={
            <>
              {RES_ZH[result.resource]}经济 · 前置 {result.prereqs.length ? result.prereqs.map((id) => ctx.core.techById[id]?.zh).join(' + ') : '无'}
            </>
          }
        >
          <div className="econ-bucket-counts ds-wrap">
            <span>
              免费获得 <Num>{result.freeRows.length}</Num>
            </span>
            <span>
              可算回本 <Num>{result.finiteRows.length}</Num>
            </span>
            <span>
              收益未算全 <Num>{result.incompleteRows.length}</Num>
            </span>
            <span>
              不能研究 <Num>{result.unavailableRows.length}</Num>
            </span>
          </div>
        </EconomyCard>
      </div>
      <div className={`econ-payoff-layout ds-grid-2${expanded ? ' econ-rank-layout-expanded' : ''}`}>
        <EconomyRankedCard
          title={direction === 'fast' ? '回本最快' : '回本最慢'}
          note="大量常规并列文明默认折叠为 1 行，展开可查看全部。"
          expanded={expanded}
          onCollapse={() => setExpanded(false)}
          rankTitle={direction === 'fast' ? '回本最快' : '回本最慢'}
          count={ranked.length}
          unit="文明"
          conditions={[result.techZh, '10 名村民', '单程 3 格']}
          twoColumn
          boardId="economy-payoff"
        >
          <EconomyRankingList
            ranked={ranked}
            collapsed={collapsed}
            expanded={expanded}
            onToggle={() => setExpanded((v) => !v)}
            renderRow={(rankedRow) => {
              const row = rankedRow.item;
              return (
                <div className="econ-payoff-row">
                  <CivChipLink en={row.civ} zh={row.civZh} />
                  <strong className="econ-accent">
                    <Num>{row.clock}</Num>
                  </strong>
                  <span>
                    <Num>{row.balance.toFixed(2)} 秒</Num>
                  </span>
                  <Link to={row.href}>回本验算</Link>
                </div>
              );
            }}
          />
        </EconomyRankedCard>
        <div className="econ-bucket-column ds-grid">
          <EconomyCard
            className="econ-good-card"
            title="免费获得"
            note={result.freeRows.length ? '文明加成或科技树直接获得，不需要计算回本。' : '当前科技没有免费获得文明。'}
          >
            {result.freeRows.length > 0 && (
              <div className="econ-chip-list ds-wrap">
                {result.freeRows.map((row) => (
                  <Link key={row.civ} className="econ-civ-chip" to={row.href}>
                    {row.civZh}
                  </Link>
                ))}
              </div>
            )}
          </EconomyCard>
          <EconomyCard className="econ-warning-card" title="收益未算全" note="保留收益工具的原始提醒，不为了排序补造缺失数据。">
            {result.incompleteRows.length ? (
              result.incompleteRows.map((row) => (
                <div key={row.civ} className="econ-warning-item">
                  <Link to={row.href}>{row.civZh}</Link>
                  <p>{joinWarnings(row.warnings)}</p>
                </div>
              ))
            ) : (
              <p className="econ-empty ds-text2-sm">当前科技没有收益未算全文明。</p>
            )}
          </EconomyCard>
          <EconomyCard title="不能研究" note="不能研究的文明只提供科技树链接，不生成回本链接。">
            {result.unavailableRows.length ? (
              <div className="econ-chip-list ds-wrap">
                {result.unavailableRows.map((row) => (
                  <Link key={row.civ} className="econ-civ-chip muted" to={row.treeHref}>
                    {row.civZh}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="econ-empty ds-text2-sm">
                全部 <Num>56 文明</Num>均可研究本科技。
              </p>
            )}
          </EconomyCard>
        </div>
      </div>
      <div className="econ-subhead">
        <h3>
          <Icon name="info" />
          <span className="econ-heading-text">以下科技不参与通用回本排序</span>
        </h3>
      </div>
      <div className="econ-boundary-grid ds-grid-2">
        {UNSUPPORTED_PAYOFF_TARGETS.map((item) => {
          const boundaryTech = ctx.core.techById[item.id]!;
          return (
            <EconomyCard key={item.id} className="econ-warning-card" icon={<TechIcon t={boundaryTech} />} title={boundaryTech.zh}>
              <span className="econ-badge ds-tone-warn">{item.badge}</span>
              <p>{item.reason}</p>
            </EconomyCard>
          );
        })}
        {grandTrunk && (
          <EconomyCard icon={<TechIcon t={grandTrunk} />} title={grandTrunk.zh} note="单文明特殊科技，不进入 7 项通用榜。">
            <p>
              仅印度斯坦可用，影响村民采金与圣物等金流口径；按 <Num>10 名</Num>采金村民、单程 <Num>3 格</Num>单独测算，不用通用回本假设横比。
            </p>
            <Link to={grandTrunkRoadHref(grandTrunk)}>单独测算大干道</Link>
          </EconomyCard>
        )}
      </div>
    </EconomySection>
  );
}
