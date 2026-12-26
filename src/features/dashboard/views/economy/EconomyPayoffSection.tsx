import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { computeEcoPayoffTarget, customPayoffHref, grandTrunkRoadHref, type EconomyContext } from '../../../../domain/dashboardEconomyPayoff';
import { UNSUPPORTED_PAYOFF_TARGETS } from '../../../../domain/dashboardEconomyTypes';
import { PAYOFF_CAMP_TARGETS } from '../../../../domain/ecoPayoff';
import { RES_ZH } from '../../../../domain/ratings';
import { TechIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { useDashboardEntryState } from '../../components/useDashboardFocus';
import { CivChipLink, EconomyCard, EconomyRankedCard, EconomyRankingList, EconomySection, Num } from './economyShared';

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
  const setExpanded = (next: boolean | ((cur: boolean) => boolean)) =>
    setExpandedMap((cur) => ({ ...cur, [filterKey]: typeof next === 'function' ? next(expanded) : next }));
  const result = useMemo(() => computeEcoPayoffTarget(ctx, target), [ctx, target]);
  const tech = ctx.core.techById[target]!;
  const grandTrunk = ctx.core.techById[506];
  const ranked = direction === 'fast' ? result.fastestRanked : result.slowestRanked;
  const collapsed = direction === 'fast' ? result.fastestCollapsed : result.slowestCollapsed;
  const rankTitle = direction === 'fast' ? '回本最快（精确排行）' : '回本最慢（精确排行）';
  const buckets = [
    ['可精确排行', result.finiteRows.length],
    ['估算参考', result.estimatedRows.length],
    ['暂不估算', result.blockedRows.length],
    ['自动免费', result.freeRows.length],
    ['不能研究', result.unavailableRows.length],
  ] as const;

  return (
    <EconomySection
      id="dash-econ-payoff"
      kicker="B · ECO PAYBACK"
      title="经济科技回本排行"
      desc={<>统一按科技解锁时代、<Num>10 名</Num>村民采集对应资源、木金石单程 <Num>3 格</Num>、农田单程 <Num>1 格</Num>、观察 <Num>10 分钟</Num>测算；全部 <Num>56 国</Num>按五类状态分开列清。</>}
    >
      <div className="econ-payoff-controls ds-wrap">
        <DashboardSegmented<number>
          label="目标科技"
          value={target}
          onChange={(v) => onFilterChange(v, direction)}
          options={PAYOFF_CAMP_TARGETS.map((id) => ({ value: id, label: ctx.core.techById[id]?.zh ?? String(id) }))}
          className="econ-tech-segmented"
        />
        <DashboardSegmented<'fast' | 'slow'>
          label="排序"
          value={direction}
          onChange={(v) => onFilterChange(target, v)}
          options={[{ value: 'fast', label: '回本最快' }, { value: 'slow', label: '回本最慢' }]}
        />
      </div>
      <div className="econ-payoff-summary">
        <EconomyCard
          icon={<TechIcon t={tech} />}
          title={result.techZh}
          note={<>{RES_ZH[result.resource]}经济 · 前置 {result.prereqs.length ? result.prereqs.map((id) => ctx.core.techById[id]?.zh).join(' + ') : '无'}</>}
        >
          <div className="econ-bucket-counts ds-wrap" data-testid="econ-payoff-bucket-counts">
            {buckets.map(([label, count]) => <span key={label}>{label} <Num>{count}</Num></span>)}
          </div>
        </EconomyCard>
      </div>
      <div className={`econ-payoff-layout ds-grid-2${expanded ? ' econ-rank-layout-expanded' : ''}`}>
        <EconomyRankedCard
          title={rankTitle}
          note="仅可精确计算的文明参与快慢排行；大量常规并列默认折叠为 1 行。"
          expanded={expanded}
          onCollapse={() => setExpanded(false)}
          rankTitle={rankTitle}
          count={ranked.length}
          unit="文明"
          conditions={[result.techZh, '10 名村民', '木金石 3 格', '农田 1 格']}
          twoColumn
          boardId="economy-payoff"
        >
          <EconomyRankingList
            ranked={ranked}
            collapsed={collapsed}
            expanded={expanded}
            onToggle={() => setExpanded((v) => !v)}
            renderRow={({ item: row }) => (
              <div className="econ-payoff-row">
                <CivChipLink en={row.civ} zh={row.civZh} />
                <strong className="econ-accent"><Num>{row.clock}</Num></strong>
                <span><Num>{row.balance.toFixed(2)} 秒</Num></span>
                <Link to={row.href}>回本验算</Link>
              </div>
            )}
          />
        </EconomyRankedCard>
        <div className="econ-bucket-column ds-grid">
          <EconomyCard
            className="econ-warning-card"
            title="估算参考（不入精确排行）"
            note="存在有界未计入机制，仅提供同条件估算时钟供对照，不占精确名次。"
          >
            <div data-testid="econ-payoff-estimated">
              {result.estimatedRows.length ? (
                result.estimatedRows.map((r) => (
                  <div key={r.civ} className="econ-est-item">
                    <div className="econ-est-head">
                      <span className="econ-est-civ">{r.civZh}</span>
                      <strong className="num nw">{r.clock}</strong>
                      <Link to={r.href}>回本验算</Link>
                    </div>
                    <p className="econ-est-tags">{r.omissions.map((o) => o.shortTag).join('；')}</p>
                  </div>
                ))
              ) : (
                <p className="econ-empty ds-text2-sm">当前科技没有估算参考文明。</p>
              )}
            </div>
          </EconomyCard>
          <EconomyCard className="econ-warning-card" title="暂不估算" note="模型假设不成立，保留可核实分项并说明具体阻断原因。">
            <div data-testid="econ-payoff-blocked">
              {result.blockedRows.length ? (
                result.blockedRows.map((r) => (
                  <div key={r.civ} className="econ-warning-item">
                    <div className="econ-est-head">
                      <span className="econ-est-civ">{r.civZh}</span>
                      <Link to={r.href}>查看分项</Link>
                    </div>
                    <p>{r.reasons.join('；')}</p>
                  </div>
                ))
              ) : (
                <p className="econ-empty ds-text2-sm">当前科技没有暂不估算文明。</p>
              )}
            </div>
          </EconomyCard>
          <EconomyCard className="econ-good-card" title="自动免费" note={result.freeRows.length ? '文明加成或科技树直接获得，不需要计算回本。' : '当前科技没有免费获得文明。'}>
            {result.freeRows.length > 0 && (
              <div className="econ-chip-list ds-wrap">
                {result.freeRows.map((r) => <Link key={r.civ} className="econ-civ-chip" to={r.href}>{r.civZh}</Link>)}
              </div>
            )}
          </EconomyCard>
          <EconomyCard title="不能研究" note="不能研究的文明只提供科技树链接，不生成回本链接。">
            {result.unavailableRows.length ? (
              <div className="econ-chip-list ds-wrap">
                {result.unavailableRows.map((r) => <Link key={r.civ} className="econ-civ-chip muted" to={r.treeHref}>{r.civZh}</Link>)}
              </div>
            ) : (
              <p className="econ-empty ds-text2-sm">全部 <Num>56 文明</Num>均可研究本科技。</p>
            )}
          </EconomyCard>
        </div>
      </div>
      <div className="econ-subhead">
        <h3><Icon name="info" /><span className="econ-heading-text">以下科技不参与通用回本排序</span></h3>
      </div>
      <div className="econ-boundary-grid ds-grid-2" data-testid="econ-payoff-boundary">
        {UNSUPPORTED_PAYOFF_TARGETS.map((item) => {
          const bTech = ctx.core.techById[item.id]!;
          return (
            <EconomyCard key={item.id} className="econ-warning-card" icon={<TechIcon t={bTech} />} title={bTech.zh}>
              <span className="econ-badge ds-tone-warn">{item.badge}</span>
              <p>{item.reason}</p>
            </EconomyCard>
          );
        })}
        <EconomyCard title="推车与农田系列自定义测算" note="已开放于经济科技收益工具（含城镇中心占用与稳态补种省木）。">
          <p>按你的实际农夫、伐木工人数与农田步距，在收益工具中测算独轮推车、手推车、马轭、重犁与轮作。</p>
          <Link to={customPayoffHref()}>自定义测算推车与农田科技</Link>
        </EconomyCard>
        {grandTrunk && (
          <EconomyCard icon={<TechIcon t={grandTrunk} />} title={grandTrunk.zh} note="单文明特殊科技，不进入 7 项通用榜。">
            <p>仅印度斯坦可用，影响村民采金与圣物等金流口径；按 <Num>10 名</Num>采金村民、木金石单程 <Num>3 格</Num>、农田 <Num>1 格</Num>单独测算。</p>
            <Link to={grandTrunkRoadHref(grandTrunk)}>单独测算大干道</Link>
          </EconomyCard>
        )}
      </div>
    </EconomySection>
  );
}
