import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PAYOFF_TARGETS } from '../../../../domain/ecoPayoff';
import { computeEcoPayoffTarget, grandTrunkRoadHref, type EconomyContext } from '../../../../domain/dashboardEconomyPayoff';
import { UNSUPPORTED_PAYOFF_TARGETS } from '../../../../domain/dashboardEconomyTypes';
import { RES_ZH } from '../../../../domain/ratings';
import { DashboardSegmented } from '../../components/DashboardPrimitives';
import { TechIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { CivChipLink, EconomyCard, EconomyRankingList, EconomySection, Num } from './economyShared';

export default function EconomySectionB({ ctx }: { ctx: EconomyContext }) {
  const [target, setTarget] = useState<number>(202);
  const [direction, setDirection] = useState<'fast' | 'slow'>('fast');
  const [expanded, setExpanded] = useState(false);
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
      desc={<>统一假设科技解锁时代、对应资源恰好 <Num>10 人</Num>、单程 <Num>3 格</Num>、观察 <Num>10 分钟</Num>；四态互斥分桶覆盖全部 <Num>56 文明</Num>。</>}
    >
      <div className="econ-payoff-controls">
        <DashboardSegmented<number>
          label="目标科技"
          value={target}
          onChange={(v) => { setTarget(v); setExpanded(false); }}
          options={PAYOFF_TARGETS.map((id) => ({ value: id, label: ctx.core.techById[id]?.zh ?? String(id) }))}
          className="econ-tech-segmented"
        />
        <DashboardSegmented<'fast' | 'slow'> label="榜单方向" value={direction} onChange={(v) => { setDirection(v); setExpanded(false); }} options={[{ value: 'fast', label: '回本最快' }, { value: 'slow', label: '回本最慢' }]} />
      </div>
      <div className="econ-payoff-summary">
        <EconomyCard title={<><TechIcon t={tech} /> {result.techZh}</>} note={<>{RES_ZH[result.resource]}经济 · 前置 {result.prereqs.length ? result.prereqs.map((id) => ctx.core.techById[id]?.zh).join(' + ') : '无'}</>}>
          <div className="econ-bucket-counts">
            <span>免费已获 <Num>{result.freeRows.length}</Num></span>
            <span>有限值可比 <Num>{result.finiteRows.length}</Num></span>
            <span>未完整计入 <Num>{result.incompleteRows.length}</Num></span>
            <span>本文明不可用 <Num>{result.unavailableRows.length}</Num></span>
          </div>
        </EconomyCard>
      </div>
      <div className="econ-payoff-layout">
        <EconomyCard title={direction === 'fast' ? '回本最快' : '回本最慢'} note="大常规并列基线默认折叠为一条摘要行，展开后保留焦点并列出全部文明。">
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
                  <strong className="econ-accent"><Num>{row.clock}</Num></strong>
                  <span><Num>{row.balance.toFixed(2)} 秒</Num></span>
                  <Link to={row.href}>回本验算</Link>
                </div>
              );
            }}
          />
        </EconomyCard>
        <div className="econ-bucket-column">
          <EconomyCard className="econ-good-card" title="免费已获" note={result.freeRows.length ? '文明加成或科技树直接获得，不产生回本。' : '当前科技没有免费已获文明。'}>
            {result.freeRows.length > 0 && <div className="econ-chip-list">{result.freeRows.map((row) => <Link key={row.civ} className="econ-civ-chip" to={row.href}>{row.civZh}</Link>)}</div>}
          </EconomyCard>
          <EconomyCard className="econ-warning-card" title="未完整计入" note="保留原收益工具告警，绝不为了排序补齐缺失模型。">
            {result.incompleteRows.length ? result.incompleteRows.map((row) => (
              <div key={row.civ} className="econ-warning-item">
                <Link to={row.href}>{row.civZh}</Link>
                <p>{row.warnings.join('；')}</p>
              </div>
            )) : <p className="econ-empty">当前科技没有未完整计入文明。</p>}
          </EconomyCard>
          <EconomyCard title="本文明不可用" note="不可用文明只链科技树，绝不生成回本目标链接。">
            {result.unavailableRows.length ? <div className="econ-chip-list">{result.unavailableRows.map((row) => <Link key={row.civ} className="econ-civ-chip muted" to={row.treeHref}>{row.civZh}</Link>)}</div> : <p className="econ-empty">全部 <Num>56 文明</Num>均可研究本科技。</p>}
          </EconomyCard>
        </div>
      </div>
      <div className="econ-subhead"><h3><Icon name="info" /> 诚实边界：不做平行估算</h3></div>
      <div className="econ-boundary-grid">
        {UNSUPPORTED_PAYOFF_TARGETS.map((item) => {
          const boundaryTech = ctx.core.techById[item.id]!;
          return (
            <EconomyCard key={item.id} className="econ-warning-card" title={<><TechIcon t={boundaryTech} /> {boundaryTech.zh}</>}>
              <span className="econ-badge">{item.badge}</span>
              <p>{item.reason}</p>
            </EconomyCard>
          );
        })}
        {grandTrunk && (
          <EconomyCard title={<><TechIcon t={grandTrunk} /> {grandTrunk.zh}</>} note="单文明特殊科技，不进入 7 项通用榜。">
            <p>仅印度斯坦可用，影响村民采金与圣物等金流口径；按 <Num>10 名</Num>采金村民、单程 <Num>3 格</Num>单独测算，不用通用回本假设横比。</p>
            <Link to={grandTrunkRoadHref(grandTrunk)}>单独测算大干道</Link>
          </EconomyCard>
        )}
      </div>
    </EconomySection>
  );
}
