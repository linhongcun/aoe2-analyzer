/** Relic & passive gold section prioritizing 3-relic sustainability answers (issue 2693). */
import { useMemo, useRef } from 'react';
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
import { ensureDashboardElementUnobscured } from '../../components/useDashboardFocus';
import { EconomySection, fmt2, fmtCompact, Num, NumText } from './economyShared';
import { JointThreeRelicCard, PURE_RELIC_ORDER, PureThreeRelicCard } from './EconomyThreeRelicCards';
import './economy-relic.css';

const SAMPLE_CARD_FALLBACK = {
  Aztecs: { building: '1 座兵营', buildingId: 12, unit: '鹰勇士', unitId: 753, note: <>团队加成 <Num>+33%</Num></> },
  Burgundians: { building: '1 座马厩', buildingId: 101, unit: '骑士', unitId: 38, note: '同时产金和食物' },
  Hindustanis: { building: '1 座马厩', buildingId: 101, unit: '骆驼兵', unitId: 329, note: '已研究大干道，计入圣物产金与村民采金。' },
} as const;

function resolveCatalogPair(ctx: EconomyContext | null, buildingId: number, unitId: number, fallbackBuilding: string, fallbackUnit: string): string {
  const bName = ctx?.core.buildingById[buildingId]?.zh;
  const uName = ctx?.core.unitById[unitId]?.zh;
  return `${bName ? `1 座${bName}` : fallbackBuilding} · ${uName ?? fallbackUnit}`;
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
  const threeHeadingRef = useRef<HTMLHeadingElement>(null);
  const civHeadingRef = useRef<HTMLHeadingElement>(null);

  const relicResult = useMemo(() => (data ? computeRelicLeverage(data) : null), [data]);
  const singleRelic = useMemo(() => (data ? computeSingleRelicBenchmark(data) : null), [data]);
  const passiveRows = useMemo(() => (ctx ? computePassiveGoldRanking(ctx) : null), [ctx]);
  const threeRelic = useMemo(() => (ctx && data ? computeThreeRelicProductionMap(ctx, data) : null), [ctx, data]);

  const orderedPureItems = useMemo(() => {
    if (!threeRelic) return [];
    const rank = (id: ThreeRelicLineItem['id']) => {
      const idx = PURE_RELIC_ORDER.indexOf(id);
      return idx >= 0 ? idx : PURE_RELIC_ORDER.length;
    };
    return [...threeRelic.pureRelicItems].sort((a, b) => rank(a.id) - rank(b.id));
  }, [threeRelic]);

  const aztecs = relicResult?.rows.find((r) => r.civ === 'Aztecs');
  const burgundians = relicResult?.rows.find((r) => r.civ === 'Burgundians');
  const relicReady = !error && !pending && Boolean(relicResult && singleRelic);

  const sampleRelicCards = relicResult
    ? [
        ...(aztecs
          ? [{
              key: 'Aztecs' as const, to: aztecs.href, name: '阿兹特克', note: SAMPLE_CARD_FALLBACK.Aztecs.note,
              rate: <Num>{fmtCompact(aztecs.goldPerMinute)} 金/分</Num>,
              total: <><Num>10 分钟</Num>共 <Num>{fmtCompact(aztecs.goldTotal)} 金</Num></>,
              entry: resolveCatalogPair(ctx, SAMPLE_CARD_FALLBACK.Aztecs.buildingId, SAMPLE_CARD_FALLBACK.Aztecs.unitId, SAMPLE_CARD_FALLBACK.Aztecs.building, SAMPLE_CARD_FALLBACK.Aztecs.unit),
            }]
          : []),
        ...(burgundians
          ? [{
              key: 'Burgundians' as const, to: burgundians.href, name: '勃艮第', note: SAMPLE_CARD_FALLBACK.Burgundians.note,
              rate: <><Num>{fmtCompact(burgundians.goldPerMinute)} 金/分</Num> + <Num>{fmtCompact(burgundians.foodPerMinute)} 食/分</Num></>,
              total: <><Num>10 分钟</Num>共 <Num>{fmtCompact(burgundians.goldTotal)} 金</Num> + <Num>{fmtCompact(burgundians.foodTotal)} 食</Num></>,
              entry: resolveCatalogPair(ctx, SAMPLE_CARD_FALLBACK.Burgundians.buildingId, SAMPLE_CARD_FALLBACK.Burgundians.unitId, SAMPLE_CARD_FALLBACK.Burgundians.building, SAMPLE_CARD_FALLBACK.Burgundians.unit),
            }]
          : []),
        {
          key: 'Hindustanis' as const, to: relicResult.hindustanisGtrHref, name: '印度斯坦', note: SAMPLE_CARD_FALLBACK.Hindustanis.note,
          rate: <Num>{fmtCompact(relicResult.hindustanisGtrGoldPerMinute)} 金/分</Num>,
          total: <><Num>10 分钟</Num>共 <Num>{fmtCompact(relicResult.hindustanisGtrGoldTotal)} 金</Num></>,
          entry: resolveCatalogPair(ctx, SAMPLE_CARD_FALLBACK.Hindustanis.buildingId, SAMPLE_CARD_FALLBACK.Hindustanis.unitId, SAMPLE_CARD_FALLBACK.Hindustanis.building, SAMPLE_CARD_FALLBACK.Hindustanis.unit),
        },
      ]
    : [];

  const lithCap = relicResult?.lithuanianTiers[0]?.cap ?? 4;
  const lithUnits = data?.lithuanians.units.map((u) => u.zh).join('、') ?? '骑士、重装骑士、游侠、烈堤司、精锐烈堤司';
  const lithUnitsText = lithUnits.replace(/、([^、]+)$/, '与$1');

  const handleJumpToCiv = () => {
    const target = civHeadingRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  const handleRetryRelic = () => {
    const heading = threeHeadingRef.current;
    if (heading) {
      heading.focus({ preventScroll: true });
      ensureDashboardElementUnobscured(heading);
    }
    onRetry();
  };

  const baselineGold = threeRelic?.baselineGoldPerMin ?? (singleRelic ? singleRelic.genericGold * 3 : 90);
  const twoRelicPerMin = singleRelic ? singleRelic.genericGold * 2 : 60;
  const knightEntry = resolveCatalogPair(ctx, 101, 38, '1 座马厩', '骑士');

  return (
    <EconomySection
      id="dash-econ-relic"
      kicker="PASSIVE GOLD & RELICS"
      title="非金矿产金与圣物杠杆"
      desc={<>看板只读。去持续生产页调 <Num>0–20 件</Num>圣物或切换敌方无神论。</>}
    >
      <div className="er-top-actions">
        {relicReady && (
          <button type="button" className="btn btn-secondary er-action-btn" onClick={handleJumpToCiv}>
            <span>文明收益与加攻</span>
            <Icon name="arrow-down" />
          </button>
        )}
        <Link
          className="btn btn-secondary er-action-btn"
          to="/production?sup=1&relics=3"
          data-dash-return-key="relic:custom"
          aria-label="去持续生产调件数（打开圣物供给，可调 0–20 件与敌方无神论）"
        >
          <span>去持续生产调件数</span>
          <Icon name="arrow-right" />
        </Link>
      </div>

      <div className="er-block" id="dash-econ-three-relics">
        <div className="er-block-head">
          <h3 id="dash-econ-three-relics-title" ref={threeHeadingRef} tabIndex={-1} className="er-h3">
            <Icon name="factory" />
            <span className="econ-heading-text"><Num>3 件</Num>普通圣物能让一座建筑不停产吗？</span>
          </h3>
          {relicReady && (
            <>
              <p className="er-direct-answer">
                帝王时代，<Num>3 件</Num>圣物供 <strong><Num>{fmtCompact(baselineGold)} 金/分</Num></strong>。罗马重型弩炮够用，勃艮第火枪手只在无征招时够用。
              </p>
              <p className="er-compare-rule">
                默认敌方无神论未生效。训练耗时和征招会影响金耗，按每分钟训练金耗比较 <Num>{fmtCompact(baselineGold)} 金/分</Num>，不拿单位单价直比 <Num>{fmtCompact(baselineGold)}</Num>。
              </p>
            </>
          )}
        </div>

        {error ? (
          <DashboardSliceError sliceLabel="圣物收益" onRetry={handleRetryRelic} />
        ) : pending || !relicReady ? (
          <div className="econ-loading compact ds-grid" role="status" aria-live="polite" aria-busy="true">正在加载「圣物收益」数据…</div>
        ) : treesError ? (
          <DashboardSliceError sliceLabel="3 圣物产线收支" onRetry={onRetryTrees ?? onRetry} />
        ) : treesPending || !threeRelic ? (
          <div className="econ-loading compact ds-grid" role="status" aria-live="polite" aria-busy="true">正在核算 3 圣物产线收支…</div>
        ) : (
          <div className="er-three-groups">
            <div className="er-group">
              <header className="er-group-head">
                <h4 className="er-h4">纯 <Num>3 件</Num>圣物 · 单座供兵</h4>
                <span className="er-group-count"><Num>{orderedPureItems.length} 项</Num></span>
              </header>
              <ol className="er-pure-grid">
                {orderedPureItems.map((item) => (
                  <PureThreeRelicCard key={item.id} item={item} baselineGoldPerMin={threeRelic.baselineGoldPerMin} ctx={ctx} relicData={data} />
                ))}
              </ol>
            </div>
            {threeRelic.jointSupplyItems.length > 0 && (
              <div className="er-group">
                <header className="er-group-head">
                  <h4 className="er-h4">联合供给 · <Num>3 件</Num>圣物另加渔船</h4>
                  <span className="er-group-count"><Num>{threeRelic.jointSupplyItems.length} 项</Num></span>
                </header>
                {threeRelic.jointSupplyItems.map((item) => (
                  <JointThreeRelicCard key={item.id} item={item} baselineGoldPerMin={threeRelic.baselineGoldPerMin} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {relicReady && relicResult && singleRelic && (
        <div className="econ-relic-grid er-civ-section" aria-labelledby="dash-econ-civ-relics-title">
          <h3 id="dash-econ-civ-relics-title" ref={civHeadingRef} tabIndex={-1} className="er-h3">文明圣物收益与立陶宛加攻</h3>

          <article className="er-civ-panel">
            <header className="er-panel-head">
              <h4 className="er-h4"><Num>1 件</Num>圣物 · 每分钟收益</h4>
              <span className="er-panel-meta">占 <Num>0 人口</Num></span>
            </header>
            <ul className="er-single-grid">
              {[
                { label: '常规', val: <Num>{fmtCompact(singleRelic.genericGold)} 金/分</Num> },
                { label: '阿兹特克', val: <Num>{fmtCompact(singleRelic.aztecsGold)} 金/分</Num> },
                { label: '印度斯坦（大干道）', val: <Num>{fmtCompact(singleRelic.hindustanisGtrGold)} 金/分</Num> },
                { label: '勃艮第', val: <><Num>{fmtCompact(singleRelic.burgundiansGold)} 金/分</Num> + <Num>{fmtCompact(singleRelic.burgundiansFood)} 食/分</Num></> },
              ].map((entry) => (
                <li key={entry.label} className="er-single-item">
                  <span className="er-single-label">{entry.label}</span>
                  <span className="er-single-val">{entry.val}</span>
                </li>
              ))}
            </ul>
            <div className="er-premise-notes">
              <p>
                <strong>敌方无神论</strong>　默认未生效。敌方匈奴研究后，圣物产金减半，常规每件从 <Num>{fmtCompact(singleRelic.genericGold)} 金/分</Num>降至 <Num>{fmtCompact(singleRelic.atheismGold)} 金/分</Num>。请按本局情况到持续生产页切换复算。
              </p>
              <p>
                <strong>亚美尼亚</strong>　已存放的免费圣物计入总数，持续生产页不会额外再加 <Num>1 件</Num>。
              </p>
            </div>
          </article>

          <article className="er-civ-panel">
            <header className="er-panel-head">
              <h4 className="er-h4"><Num>2 件</Num>圣物 · 城堡时代文明示例</h4>
            </header>
            <p className="er-panel-desc">
              <Num>{relicResult.baselineCount} 个</Num>文明按常规产金，每分钟产 <Num>{fmtCompact(twoRelicPerMin)} 金</Num>，<Num>10 分钟</Num>共 <Num>{fmtCompact(twoRelicPerMin * 10)} 金</Num>。选一个示例，去持续生产页查看村民抵扣。
            </p>
            <div className="er-sample-grid">
              {sampleRelicCards.map((card) => {
                const civ = civByEn(card.key);
                return (
                  <Link key={card.key} className="er-sample-card" to={card.to} data-dash-return-key={`relic:sample:${card.key}`}>
                    <span className="er-sample-head">{civ && <CivIcon c={civ} alt="" />}<span>{card.name}</span></span>
                    <span className="er-sample-cond">{card.note}</span>
                    <span className="er-sample-rates">
                      <strong className="er-sample-main-rate">{card.rate}</strong>
                      <span className="er-sample-total">{card.total}</span>
                    </span>
                    <span className="er-card-entry-meta">
                      <span>城堡时代 · <Num>2 件</Num>圣物</span>
                      <span>{card.entry}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </article>

          <article className="er-civ-panel">
            <header className="er-panel-head">
              <h4 className="er-h4 ds-row-sm"><Icon name="church" /><span>立陶宛 · <Num>1–4 件</Num>圣物加攻</span></h4>
            </header>
            <p className="er-panel-desc">
              每多存 <Num>1 件</Num>圣物加 <Num>1 攻</Num>，上限 <Num>+{lithCap} 攻</Num>。适用于{lithUnitsText}。按常规速度产金，每件 <Num>{fmtCompact(singleRelic.genericGold)} 金/分</Num>。
            </p>
            <div className="er-lith-grid">
              {relicResult.lithuanianTiers.map((tier) => (
                <Link key={tier.count} className="er-lith-card" to={tier.href} data-dash-return-key={`relic:tier:${tier.count}`}>
                  <span className="er-lith-count"><Num>{tier.count} 件</Num></span>
                  <strong className="er-lith-bonus"><Num>+{tier.bonus} 攻</Num></strong>
                  <span className="er-lith-gold"><Num>{fmtCompact(tier.goldPerMinute)} 金/分</Num></span>
                  <span className="er-card-entry-meta">
                    <span>城堡时代</span>
                    <span>{knightEntry}</span>
                  </span>
                </Link>
              ))}
            </div>
          </article>
        </div>
      )}

      <div className="econ-subblock ds-grid" id="dash-econ-passive-gold">
        <div className="econ-subhead er-passive-subhead">
          <div>
            <h3 className="er-h3">
              <Icon name="scale" />
              <span className="econ-heading-text">
                <span className="er-title-part">按经济人口持续产金榜</span>
                <span className="er-title-part">（非贸易可再生源）</span>
              </span>
            </h3>
            <p>按每个经济人口每分钟的产金量从高到低排列。{relicReady ? '圣物不占人口，单独列于上方。' : '圣物不占人口，不参加本榜。'}</p>
          </div>
          {passiveRows && (
            <div className="er-passive-meta">
              <span className="dash-count-pill num nw">{passiveRows.length} 项可再生源</span>
              <span className="er-passive-hint">帝王时代 · 去持续生产</span>
            </div>
          )}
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
                <li key={item.key} className="econ-passive-row ds-card" data-passive-gold-key={item.key} data-dash-return-scope={`relic:gold:${item.key}`}>
                  <div className="econ-passive-rank"><DashboardRankBadge rank={rank} tied={tied} /></div>
                  <div className="econ-passive-source">
                    <span className="econ-civ-inline ds-row-sm">{civ && <CivIcon c={civ} alt="" />}<strong>{item.civZh} · {item.sourceLabel}</strong></span>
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
                    <Link
                      className="btn btn-secondary econ-row-btn"
                      to={item.href}
                      data-dash-return-key={`relic:gold:${item.key}`}
                      aria-label={`去持续生产（${item.civZh} · ${item.sourceLabel}，帝王时代）`}
                    >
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
          本榜不含波兰采石换金等有限矿源、深海鱼和岸鱼等有限鱼源、战斗或拆建事件产金及一次性科技产金。团战商路另列 <Num>7 项</Num>固定机制，不估算动态贸易金率。
        </p>
      </div>
    </EconomySection>
  );
}
