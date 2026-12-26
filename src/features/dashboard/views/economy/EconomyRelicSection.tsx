/** Relic & passive gold section with trees-decoupled error fallback (issue 2643). */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { civByEn } from '../../../../data';
import {
  computePassiveGoldRanking,
  computeSingleRelicBenchmark,
  computeThreeRelicProductionMap,
  type ThreeRelicLineItem,
} from '../../../../domain/dashboardEconomyPassive';
import { computeRelicLeverage, type EconomyContext } from '../../../../domain/dashboardEconomyProduction';
import type { RelicIncomeData } from '../../../../domain/relicIncome';
import { CivIcon } from '../../../../shared/ui/art';
import { Icon } from '../../../../shared/ui/Icon';
import { DashboardRankBadge, DashboardSliceError } from '../../components/DashboardPrimitives';
import { EconomyCard, EconomySection, fmt2, fmtCompact, joinWarnings, Num, NumText } from './economyShared';

function ThreeRelicRow({ item }: { item: ThreeRelicLineItem }) {
  const civ = civByEn(item.civ);
  return (
    <li className="econ-three-row ds-subcard" data-three-relic-id={item.id}>
      <div className="econ-three-unit">
        <span className="econ-civ-inline ds-row-sm">{civ && <CivIcon c={civ} />}<strong>{item.title}</strong></span>
        <span className="econ-three-meta ds-muted-xs"><NumText text={item.unitCostMeta} /></span>
      </div>
      <div className="econ-three-ledger">
        <span className={`ds-pill econ-verdict-pill ${item.verdictTone}`}><NumText text={item.verdictLabel} /></span>
        <p className="econ-three-main ds-title-sm"><NumText text={item.goldLedgerSummary} /></p>
        <p className="econ-three-sub ds-text2-xs"><NumText text={item.goldComparisonSummary} /></p>
      </div>
      <p className="econ-three-premise ds-text2-xs"><NumText text={item.fullPremiseNote} /></p>
      <div className="econ-three-action">
        <Link className="btn btn-secondary econ-row-btn" to={item.href}>
          <span className="econ-btn-label"><NumText text={item.buttonLabel} /></span>
          <Icon name="arrow-right" />
        </Link>
      </div>
    </li>
  );
}

export default function EconomyRelicSection({
  ctx,
  treesPending = false,
  treesError = false,
  onRetryTrees,
  data,
  pending,
  error,
  onRetry,
}: {
  ctx: EconomyContext | null;
  treesPending?: boolean;
  treesError?: boolean;
  onRetryTrees?: () => void;
  data: RelicIncomeData | null;
  pending: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  const relicResult = useMemo(() => (data ? computeRelicLeverage(data) : null), [data]);
  const singleRelic = useMemo(() => (data ? computeSingleRelicBenchmark(data) : null), [data]);
  const passiveRows = useMemo(() => (ctx ? computePassiveGoldRanking(ctx) : null), [ctx]);
  const threeRelic = useMemo(() => (ctx && data ? computeThreeRelicProductionMap(ctx, data) : null), [ctx, data]);

  const aztecs = relicResult?.rows.find((r) => r.civ === 'Aztecs');
  const burgundians = relicResult?.rows.find((r) => r.civ === 'Burgundians');
  const armenians = relicResult?.rows.find((r) => r.civ === 'Armenians');

  const specialRelicRows = relicResult
    ? [
        ...(aztecs ? [{ key: 'Aztecs', to: aztecs.href, name: '阿兹特克', value: <><Num>{fmtCompact(aztecs.goldPerMinute)} 金/分</Num> · <Num>{fmtCompact(aztecs.goldTotal)} 金</Num></>, note: <>团队加成 <Num>+33%</Num></> }] : []),
        ...(burgundians ? [{ key: 'Burgundians', to: burgundians.href, name: '勃艮第', value: <><Num>{fmtCompact(burgundians.goldPerMinute)} 金/分</Num> + <Num>{fmtCompact(burgundians.foodPerMinute)} 食/分</Num></>, note: '同时产金和食物' }] : []),
        { key: 'Hindustanis', to: relicResult.hindustanisGtrHref, name: '印度斯坦', value: <><Num>{fmtCompact(relicResult.hindustanisGtrGoldPerMinute)} 金/分</Num> · <Num>{fmtCompact(relicResult.hindustanisGtrGoldTotal)} 金</Num></>, note: '已研究大干道，计入圣物产金与村民采金。' },
      ]
    : [];

  return (
    <EconomySection
      id="dash-econ-relic"
      kicker="PASSIVE GOLD & RELICS"
      title="非金矿产金与圣物杠杆"
      desc={<>将「零人口圣物」与「按经济人口持续产金」严格分栏，并按每分钟金耗核算 <Num>3 件</Num>普通圣物能否撑起单座建筑的持续生产及完整前提。</>}
    >
      {error ? (
        <DashboardSliceError sliceLabel="圣物收益" onRetry={onRetry} />
      ) : pending || !relicResult || !singleRelic ? (
        <div className="econ-loading compact ds-grid" role="status" aria-live="polite" aria-busy="true">正在加载「圣物收益」数据…</div>
      ) : (
        <div className="econ-relic-grid ds-grid-2">
          <EconomyCard
            title={<>常规圣物与特殊文明（占 <Num>0 人口</Num>）</>}
            note={<><Num>{relicResult.baselineCount} 个</Num>文明为 <Num>2 件</Num> · <Num>60 金/分</Num>、<Num>10 分钟 600 金</Num>常规基线。去持续生产看村民抵扣（城堡时代示例产线）。</>}
          >
            <div className="econ-relic-rows ds-grid-sm">
              {specialRelicRows.map((r) => (
                <Link key={r.key} className="econ-relic-row" to={r.to}>
                  <strong>{r.name}</strong>
                  <span>{r.value}</span>
                  <em>{r.note}</em>
                </Link>
              ))}
            </div>
            <p className="econ-inline-note ds-inset ds-text2-xs">
              单件每分钟基准：常规 <Num>{fmtCompact(singleRelic.genericGold)} 金/分</Num> · 阿兹特克 <Num>{fmtCompact(singleRelic.aztecsGold)} 金/分</Num> · 印度斯坦大干道 <Num>{fmtCompact(singleRelic.hindustanisGtrGold)} 金/分</Num> · 勃艮第 <Num>{fmtCompact(singleRelic.burgundiansGold)} 金</Num> + <Num>{fmtCompact(singleRelic.burgundiansFood)} 食/分</Num>（敌方无神论使圣物产金减半至 <Num>{fmtCompact(singleRelic.atheismGold)} 金/分</Num>）。
            </p>
            {armenians?.warnings.length ? <p className="econ-inline-note ds-inset ds-text2-xs">{joinWarnings(armenians.warnings)}</p> : null}
          </EconomyCard>

          <EconomyCard icon={<Icon name="church" />} title="立陶宛圣物加攻档位" note={<>每多存 <Num>1 件</Num>圣物为骑士系加 <Num>1 攻</Num>（上限 <Num>+4</Num>），产金仍按左侧常规速度计算。去持续生产看村民抵扣（城堡时代示例产线）。</>}>
            <div className="econ-lithuania-grid ds-grid-2-sm">
              {relicResult.lithuanianTiers.map((tier) => (
                <Link key={tier.count} className="econ-lithuania-tier" to={tier.href}>
                  <strong><Num>{tier.count} 件</Num></strong>
                  <span className="econ-accent"><Num>+{tier.bonus} 攻</Num></span>
                  <em><Num>{fmtCompact(tier.goldPerMinute)} 金/分</Num></em>
                </Link>
              ))}
            </div>
            <p className="econ-inline-note ds-inset ds-text2-xs">上限 <Num>+4 攻</Num>；适用于骑士、重装骑士、游侠、烈堤司与精锐烈堤司。</p>
          </EconomyCard>
        </div>
      )}

      <div className="econ-subblock ds-grid" id="dash-econ-passive-gold">
        <div className="econ-subhead">
          <div>
            <h3><Icon name="scale" /><span className="econ-heading-text">按经济人口持续产金榜（非贸易可再生源）</span></h3>
            <p>按每实际经济人口每分钟产金降序排列；零人口圣物无法作此分母，单独列于上方。</p>
          </div>
          {passiveRows && <span className="dash-count-pill num nw">{passiveRows.length} 项可再生源</span>}
        </div>
        {treesError ? (
          <DashboardSliceError sliceLabel="非贸易可再生金源" onRetry={onRetryTrees ?? onRetry} />
        ) : treesPending || !passiveRows ? (
          <div className="econ-loading compact ds-grid" role="status" aria-live="polite" aria-busy="true">正在加载科技树以核算按人口非贸易金源…</div>
        ) : (
          <ol className="econ-passive-list ds-grid-sm ds-list-reset">
            {passiveRows.map(({ rank, tied, item }) => {
              const civ = civByEn(item.civ);
              return (
                <li key={item.key} className="econ-passive-row ds-card" data-passive-gold-key={item.key}>
                  <div className="econ-passive-rank"><DashboardRankBadge rank={rank} tied={tied} /></div>
                  <div className="econ-passive-source">
                    <span className="econ-civ-inline ds-row-sm">{civ && <CivIcon c={civ} />}<strong>{item.civZh} · {item.sourceLabel}</strong></span>
                    <span className="econ-passive-cond ds-muted-xs"><NumText text={item.conditionLabel} /></span>
                  </div>
                  <div className="econ-passive-metric">
                    <strong className="econ-accent"><Num>{fmt2(item.goldPerPopPerMin)} {item.unitLabel}</Num></strong>
                    {item.subMetricText && <span className="econ-passive-sub ds-muted-xs"><NumText text={item.subMetricText} /></span>}
                    {item.conditionalEstimate && (
                      <span className="econ-est-pill ds-seg">含续建木工 <Num>约 {fmt2(item.conditionalEstimate.goldPerSupplyPopPerMin)} 金/人口/分</Num></span>
                    )}
                  </div>
                  <p className="econ-passive-note ds-text2-xs"><NumText text={item.detailNote} /></p>
                  <div className="econ-passive-action">
                    <Link className="btn btn-secondary econ-row-btn" to={item.href}>
                      <span className="econ-btn-label">去持续生产</span>
                      <Icon name="arrow-right" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <p className="econ-inline-note ds-inset ds-text2-xs">
          排除项：有限石矿（波兰采石换金）、有限鱼源（深海鱼/岸鱼）、战斗或拆建事件产金以及一次性科技产金，均不列入可持续被动产金榜。
        </p>
      </div>

      <div className="econ-subblock ds-grid" id="dash-econ-three-relics">
        <div className="econ-subhead">
          <div>
            <h3><Icon name="factory" /><span className="econ-heading-text"><Num>3 件</Num>圣物（<Num>{fmtCompact(threeRelic?.baselineGoldPerMin ?? 90)} 金/分</Num>）单建筑产线收支映射</span></h3>
            <p>
              按帝王时代、<Num>3 件</Num>普通圣物（<Num>{fmtCompact(threeRelic?.baselineGoldPerMin ?? 90)} 金/分</Num>）、无神论未生效比较每分钟训练金耗（不拿单位单价直比 <Num>{fmtCompact(threeRelic?.baselineGoldPerMin ?? 90)}</Num>）；左栏看黄金收支，右栏看完整持续生产前提。
            </p>
          </div>
        </div>
        {error ? (
          <p className="econ-inline-note ds-inset ds-text2-xs">圣物数据暂未加载，请点击上方「圣物收益」区域的重新加载按钮恢复 <Num>3 件</Num>圣物单建筑产线收支映射。</p>
        ) : treesError ? (
          <DashboardSliceError sliceLabel="3 圣物产线收支" onRetry={onRetryTrees ?? onRetry} />
        ) : pending || treesPending || !threeRelic ? (
          <div className="econ-loading compact ds-grid" role="status" aria-live="polite" aria-busy="true">正在核算 3 圣物产线收支…</div>
        ) : (
          <div className="econ-three-groups">
            {[
              { cls: '', title: <>纯 <Num>3 件</Num>圣物组</>, desc: <>仅凭 <Num>3 件</Num>圣物（<Num>{fmtCompact(threeRelic.baselineGoldPerMin)} 金/分</Num>）对照单座建筑金耗</>, items: threeRelic.pureRelicItems },
              { cls: ' joint', title: <><Num>3 件</Num>圣物 + 专属非金矿联合供给组</>, desc: '纯 3 件圣物无法覆盖，须叠加专属供给来源并计入供给人口', items: threeRelic.jointSupplyItems },
            ].map((group) => (
              <div key={group.cls || 'pure'} className={`econ-three-group${group.cls} ds-card`}>
                <header className="econ-three-group-head ds-wrap">
                  <h4>{group.title}</h4>
                  <span>{group.desc}</span>
                </header>
                <ol className="econ-three-list ds-grid-sm ds-list-reset">
                  {group.items.map((item) => <ThreeRelicRow key={item.id} item={item} />)}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </EconomySection>
  );
}
