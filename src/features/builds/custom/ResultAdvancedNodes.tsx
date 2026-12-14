/** 结果区 3 期扩展节点：封建转城四节点、直帝双栏四节点与时间线市场交易流水/当手即停诊断（issue 1846）。 */
import type { Core } from '../../../data';
import type { BuildMarketFailureEvent, BuildMarketTradeEvent, BuildTimeline } from '../../../domain/buildSim';
import type { CustomBuildPlanResult, NormalizedCustomBuildGoal } from '../../../domain/customBuildPlanner';
import { UnitIcon } from '../../../shared/ui/art';
import { Icon } from '../../../shared/ui/Icon';
import { mmss } from '../timelineModel';

const RES_ZH = { Food: '食物', Wood: '木材', Stone: '石料' } as const;
const SHORT_RES = { food: '食', wood: '木', gold: '金', stone: '石' } as const;
const fmt = (t: number | null | undefined) => (t === null || t === undefined ? '不适用' : `约 ${mmss(t)}`);

function marketTradeGroups(trades: readonly BuildMarketTradeEvent[]) {
  const map = new Map<string, BuildMarketTradeEvent[]>();
  for (const t of trades) {
    const k = `${t.step}:${t.direction}:${t.resource}`;
    const arr = map.get(k);
    if (arr) arr.push(t);
    else map.set(k, [t]);
  }
  return [...map.values()];
}

function stockDeltaBadge(first: BuildMarketTradeEvent, last: BuildMarketTradeEvent): string[] {
  const resKey = first.resource.toLowerCase() as 'food' | 'wood' | 'stone';
  return [
    `${Math.round(first.stockBefore.gold)} 至 ${Math.round(last.stockAfter.gold)} 金`,
    `${Math.round(first.stockBefore[resKey])} 至 ${Math.round(last.stockAfter[resKey])} ${SHORT_RES[resKey]}`,
  ];
}

function FailureDiagnostic({ fail }: { fail: BuildMarketFailureEvent }) {
  if (fail.reason === 'missing_market') {
    return (
      <div className="cbo-mkt-diag is-bad ds-row">
        <Icon name="circle-alert" />
        <div>
          <strong>未成交：流程中尚未建造市场</strong>
          <p>{fail.reasonZh}</p>
        </div>
      </div>
    );
  }
  const needRes = fail.shortfallResource ? SHORT_RES[fail.shortfallResource] : '金';
  const remainStock = `${Math.round(fail.stockAfter.gold)} 金 · ${Math.round(fail.stockAfter.stone)} 石 · ${Math.round(fail.stockAfter.food)} 食`;
  return (
    <div className="cbo-mkt-diag is-warn ds-row">
      <Icon name="triangle-alert" />
      <div>
        <div className="cbo-mkt-diag-head ds-row-wrap">
          <strong>余额不足停手</strong>
          <span className="cbo-pill is-warn num nw">
            差 {Math.round(fail.shortfall)} {needRes} 停手
          </span>
        </div>
        <p>
          第 <span className="num nw">{fail.failedLot} 手</span>需 <span className="num nw">{Math.round(fail.needed)} {needRes}</span>，当前仅余{' '}
          <span className="num nw">{Math.round(fail.available)} {needRes}</span>（差 <span className="num nw">{Math.round(fail.shortfall)} {needRes}</span>）。本手不扣款、不入账、不推高基价；最终结余{' '}
          <span className="num nw">{remainStock}</span>。
        </p>
      </div>
    </div>
  );
}

export function ResultAdvancedNodes({
  result,
  timeline,
  core,
}: {
  result: CustomBuildPlanResult;
  timeline: BuildTimeline;
  core: Core;
}) {
  const goal = result.goal as NormalizedCustomBuildGoal;
  const ft = result.milestones?.feudalTransition ?? null;
  const startScouts = result.milestones?.startingMilitary ?? timeline.combatTrace?.startScouts ?? 1;
  const fi = result.milestones?.fastImperial ?? null;
  const mktSummary = result.milestones?.marketSummary ?? null;
  const trades = timeline.marketTrades ?? [];
  const failures = timeline.marketFailures ?? [];
  const firstMilLine = goal.steadyProduction.find((x) => x.unitId !== 83);
  const firstMilUnit = firstMilLine ? core.unitById[firstMilLine.unitId] : undefined;

  if (!ft && !fi && !mktSummary && trades.length === 0 && failures.length === 0) return null;

  return (
    <div className="cbo-adv-nodes ds-grid">
      {fi && (
        <section className="cbo-adv-panel ds-card ds-grid-sm" aria-labelledby="cbo-fi-title">
          <div className="cbo-section-head ds-row-wrap">
            <Icon name="crown" />
            <h4 id="cbo-fi-title">第 4 时代直帝总览</h4>
            {fi.chemistryFree && <span className="cbo-pill is-good">化学（土耳其到帝免费）</span>}
            {fi.chemistryRequired && !fi.chemistryFree && (
              <span className="cbo-pill">需研究化学（{fmt(fi.chemistryReadyAt)} 完成）</span>
            )}
          </div>
          <p className="note">
            {goal.civ === 'Turks'
              ? '默认 1v1 不计团队火药加速 -20%；前置建筑按数据规则自动满足（大学 + 攻城武器厂 / 修道院、单城堡或高棉免前置；双同类大学不满足）。'
              : '升帝前置按固定数据校验（大学 + 攻城武器厂 / 修道院、单城堡、适用文明营垒或高棉免前置；双同类大学不满足）。'}
          </p>
          <div className="cbo-fi-dual ds-grid-2">
            <div className="cbo-fi-hero ds-subcard">
              <span className="cbo-fi-label ds-field-label">到达帝王时代</span>
              <strong className="num nw">{fmt(fi.imperialReach?.at)}</strong>
              <span className="note">
                点帝 <span className="num nw">{fmt(fi.imperialClick?.at)}</span> ·{' '}
                <span className="num nw">
                  {fi.imperialClick?.pop.villagers ?? '?'} 民 / {fi.imperialClick?.pop.totalPop ?? '?'} 人口
                </span>
              </span>
            </div>
            <div className="cbo-fi-hero ds-subcard">
              <span className="cbo-fi-label ds-field-label">首批主力出营</span>
              <strong className="num nw">
                {firstMilLine ? fmt(fi.firstUnitDoneAt) : fmt(result.milestones?.milestonesCompletedAt)}
              </strong>
              <span className="note cbo-fi-unit">
                {firstMilUnit ? (
                  <>
                    <UnitIcon u={firstMilUnit} /> {firstMilUnit.zh}
                  </>
                ) : (
                  '无军事产兵目标（显示目标建筑完工）'
                )}
              </span>
            </div>
          </div>
          <ol className="cbo-ladder ds-grid-2-sm ds-list-reset">
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 1 · 点帝王</span>
              <strong className="num nw">{fmt(fi.imperialClick?.at)}</strong>
              <span className="note num nw">
                {fi.imperialClick?.pop.villagers ?? '?'} 民 / {fi.imperialClick?.pop.totalPop ?? '?'} 人口
              </span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 2 · 到达帝王</span>
              <strong className="num nw">{fmt(fi.imperialReach?.at)}</strong>
              <span className="note">帝王升级 1000 食 800 金 / 190 秒</span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 3 · 具备训练条件</span>
              <strong className="num nw">{fmt(fi.trainingReadyAt)}</strong>
              <span className="note">
                {fi.chemistryRequired ? (fi.chemistryFree ? '化学到帝免费 + 产兵建筑就绪' : '化学完工 + 产兵建筑就绪') : '产兵建筑就绪'}
              </span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 4 · 首兵出营</span>
              <strong className="num nw">{fmt(fi.firstUnitDoneAt)}</strong>
              <span className="note">{firstMilUnit ? firstMilUnit.zh : '不适用'}</span>
            </li>
          </ol>
          {goal.techs.effectiveEcoTechs.some((t) => [221, 15, 12].includes(t)) && (
            <div className="cbo-imp-techs ds-row-wrap">
              {goal.techs.effectiveEcoTechs.includes(221) && <span className="cbo-pill">双人锯（伐木生效）</span>}
              {goal.techs.effectiveEcoTechs.includes(15) && <span className="cbo-pill">行会（市场手续费 15%）</span>}
              {goal.techs.effectiveEcoTechs.includes(12) && <span className="cbo-pill">轮作（不计农田耗尽，无额外提速）</span>}
            </div>
          )}
        </section>
      )}

      {ft && (
        <section className="cbo-adv-panel ds-card ds-grid-sm" aria-labelledby="cbo-ft-res-title">
          <div className="cbo-section-head ds-row-wrap">
            <Icon name="swords" />
            <h4 id="cbo-ft-res-title">封建军事过渡四节点</h4>
            <span className="cbo-pill num nw">
              {core.unitById[ft.unitId]?.zh ?? `单位 ${ft.unitId}`} {ft.completedCount}/{ft.plannedCount} 新
              {startScouts > 0 ? ` + ${startScouts} 开局侦察` : ''}
            </span>
          </div>
          <ol className="cbo-ladder ds-grid-2-sm ds-list-reset">
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 1 · 末兵入队</span>
              <strong className="num nw">{fmt(ft.lastUnitQueuedAt)}</strong>
              <span className="note">第 {ft.plannedCount} 名新训过渡兵入队</span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 2 · 点城堡</span>
              <strong className="num nw">{fmt(ft.castleClickAt)}</strong>
              <span className="note">
                <span className="num nw">
                  {ft.castleClickPop?.villagers ?? '?'} 民 / {ft.castleClickPop?.totalPop ?? '?'} 人口
                </span>
                {ft.overlapClick ? ' · 队列重叠' : ''}
              </span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 3 · 末兵出营</span>
              <strong className="num nw">{fmt(ft.lastUnitDoneAt)}</strong>
              <span className="note num nw">
                {ft.completedCount} 新{startScouts > 0 ? ` + ${startScouts} 开局侦察` : ''}
              </span>
            </li>
            <li>
              <span className="cbo-ladder-k ds-field-label">节点 4 · 到达城堡</span>
              <strong className="num nw">{fmt(ft.castleReachAt)}</strong>
              <span className="note">衔接城堡目标与稳态产兵</span>
            </li>
          </ol>
        </section>
      )}

      {(mktSummary || trades.length > 0 || failures.length > 0) && (
        <section className="cbo-adv-panel ds-card ds-grid-sm" aria-labelledby="cbo-mkt-ledger-title">
          <div className="cbo-section-head ds-row-wrap">
            <Icon name="store" />
            <h4 id="cbo-mkt-ledger-title">时间线市场交易流水</h4>
            {mktSummary && (
              <span className="cbo-pill num nw">
                已成交 {mktSummary.executedLots}/{mktSummary.plannedLots} 手
                {mktSummary.fee !== null ? ` · 费率 ${Math.round(mktSummary.fee * 100)}%` : ''}
              </span>
            )}
          </div>
          <div className="cbo-mkt-ledger ds-grid-sm">
            {marketTradeGroups(trades).map((grp, i) => {
              const first = grp[0]!;
              const last = grp[grp.length - 1]!;
              const dirZh = first.direction === 'buy' ? '买入' : '卖出';
              const resZh = RES_ZH[first.resource];
              const details = grp.map((x) => `${Math.abs(x.goldDelta)}`).join(' + ');
              const badges = stockDeltaBadge(first, last);
              return (
                <div className="cbo-mkt-tx ds-surface-2" key={i}>
                  <div className="cbo-mkt-tx-main ds-row-wrap">
                    <span className="cbo-pill is-good">已成交</span>
                    <span className="num nw">{mmss(first.at)}</span>
                    <strong>
                      市场交易：{dirZh} <span className="num nw">{grp.length} 手</span> {resZh}
                    </strong>
                    <span className="cbo-pill num nw">费率 {Math.round(first.fee * 100)}%</span>
                  </div>
                  <p className="note">
                    前置校验：市场已于 <span className="num nw">{fmt(mktSummary?.marketCompletedAt)}</span> 完工
                    {mktSummary && mktSummary.marketWaitSec > 0 && (
                      <>
                        （含等待前置 <span className="num nw">{mmss(mktSummary.marketWaitSec)}</span>）
                      </>
                    )}
                    {' · '}逐笔 <span className="num nw">{details} 金</span> · 下笔{resZh}基价{' '}
                    <span className="num nw">{last.nextQuote.base}</span>
                  </p>
                  <div className="cbo-mkt-badges ds-row-wrap">
                    {badges.map((b) => (
                      <span className="cbo-pill num nw" key={b}>
                        {b}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
            {failures.map((f, i) => (
              <FailureDiagnostic fail={f} key={i} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
