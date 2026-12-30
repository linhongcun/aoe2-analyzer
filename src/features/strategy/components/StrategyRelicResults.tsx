/** 竞技场圣物专题结论先行结果区（统一出发轴、旧链提示条、纯 SVG 曲线、分人时间带，issue 2681）。 */
import { useMemo } from 'react';
import { civByEn, type Core } from '../../../data';
import type { MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { buildStrategyDuelLink } from '../../../domain/strategyDeepLinks';
import {
  buildRelicTimelinePoints,
  formatRelicDurationMmSs,
  NEUTRAL_TARGET_NOTE,
  readRelicDistanceTiles,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type WarriorPriestBenchmarkRow,
} from '../../../domain/strategyArenaRelics';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import { StrategyTimelineChart } from './StrategyTimelineChart';
import { StrategyRelicTripsCard } from './StrategyRelicTripsCard';
import type { StrategyLoadStatus } from '../strategyWorkbenchContract';
import '../strategy-arena-single.css';

export interface StrategyRelicResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly ledger: ArenaRelicsLedger | null;
  readonly state: ArenaRelicsState;
  readonly size: MapMatchSize;
  readonly model: MapPhysicalModel | null;
  readonly modelStatus?: StrategyLoadStatus;
  readonly metric: 'straight' | 'walk';
  readonly civ: string;
  readonly age: StrategyAge;
  readonly blocked: boolean;
  readonly wpBenchmarks: readonly WarriorPriestBenchmarkRow[];
  readonly onResetTopic: () => void;
  readonly onUpgradeLegacyDuration: (canonicalText: string) => void;
  readonly onFocusDistanceField: () => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSignedGold2 = (n: number) => {
  if (Math.abs(n) < 0.005) return '0.00 金';
  return n > 0 ? `+${fmt2(n)} 金` : `−${fmt2(Math.abs(n))} 金`;
};
const fmtCostNum = (n: number) => (Number.isInteger(n) ? fmt0(n) : fmt2(n));

function formatFourRes(cost: { Food: number; Wood: number; Gold: number; Stone: number }): string {
  const parts: string[] = [];
  if (cost.Food > 0) parts.push(`${fmtCostNum(cost.Food)} 食`);
  if (cost.Wood > 0) parts.push(`${fmtCostNum(cost.Wood)} 木`);
  if (cost.Gold > 0) parts.push(`${fmtCostNum(cost.Gold)} 金`);
  if (cost.Stone > 0) parts.push(`${fmtCostNum(cost.Stone)} 石`);
  return parts.length ? parts.join(' / ') : '0';
}

export function StrategyRelicResults({
  core, trees, ledger, state, size, model, modelStatus, metric, civ, age, blocked, wpBenchmarks,
  onResetTopic, onUpgradeLegacyDuration, onFocusDistanceField,
}: StrategyRelicResultsProps) {
  const selfZh = civByEn(civ)?.zh ?? civ;
  const distInfo = readRelicDistanceTiles(model, metric, state.dist, state.tier);
  const isModelLoading = !model && modelStatus !== 'error';
  const isMissingSample = Boolean(ledger && ledger.noDistanceDegraded && !isModelLoading);

  const timelinePoints = useMemo(() => {
    if (!ledger || ledger.noDistanceDegraded || isModelLoading) return [];
    return buildRelicTimelinePoints({
      obsMin: state.minutes,
      durationText: state.durationText,
      wallRelics: ledger.self.wallRelics,
      giftRelics: ledger.self.giftRelics,
      carriers: state.c,
      roundTripSec: ledger.self.roundTripSec,
      perRelicGoldPerMin: ledger.self.perRelicGoldPerMin,
      payback: ledger.self.payback,
      trips: ledger.self.trips,
    });
  }, [ledger, isModelLoading, state.minutes, state.durationText, state.c]);

  if (blocked) {
    return (
      <section className="st-answer-hero" aria-label="圣物推演结论">
        <p className="st-answer-kicker">墙外圣物争夺</p>
        <p className="st-answer-headline">存在无效条件，已暂停计算</p>
        <p className="st-answer-sub">已保留其他条件。请修正错误后再复制方案或打开相关工具。</p>
        <div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  if (!ledger) {
    return (
      <section className="st-answer-hero" aria-label="圣物推演结论" aria-busy="true">
        <p className="st-answer-kicker">墙外圣物争夺</p>
        <p className="st-answer-headline">正在读取圣物数据…</p>
      </section>
    );
  }

  const pb = ledger.self.payback;
  const isLegacyMin = state.durationSource === 'legacy-min';
  const legacyHintSuffix = state.durationText === '30' ? '（省略默认时长）' : `（改为 dur=${state.durationText}）`;
  const noRelics = ledger.self.totalRelics <= 0;
  const giftOnly = ledger.self.wallRelics === 0 && ledger.self.giftRelics > 0;
  const allDeposited = ledger.self.depositedCountAtSelected >= ledger.self.totalRelics;
  const totalGold = ledger.totalGoldAtSelected;

  const litLink = civ === 'Lithuanians' && age >= 3
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: 38, civ: 'Lithuanians', age, techs: [] },
        b: { uid: 38, civ: 'Chinese', age, techs: [] },
        ...(ledger.self.totalRelics > 0 ? { ra: Math.min(4, ledger.self.totalRelics) } : {}),
      })
    : null;

  const hasBonusCard = Boolean(
    ledger.self.lithuanianBonus || ledger.self.burgundianBonus || ledger.atheismRef || wpBenchmarks.length > 0,
  );

  return (
    <>
      {isLegacyMin && (
        <div className="st-relic-legacy-banner" role="region" aria-label="旧链接的计时起点已改变">
          <strong>旧链接的计时起点已改变</strong>
          <p className="st-muted-xs">
            旧版 <span className="nw">min={state.durationText}</span> 指全部交存后持有{' '}
            <span className="num nw">{state.durationText} 分</span>，稳态约{' '}
            <span className="num nw">{ledger.legacySteadyGoldEstimate !== null ? `${fmt0(ledger.legacySteadyGoldEstimate)} 金` : '—'}</span>
            ，不含路途。本页从己门出发计 <span className="num nw">{state.durationText} 分</span>，分批累计。
          </p>
          <div className="st-relic-legacy-actions">
            <button
              type="button"
              className="st-btn st-btn-secondary"
              data-relic-dur-suppress="true"
              aria-label={`升级为新版链接${legacyHintSuffix}`}
              onClick={() => onUpgradeLegacyDuration(state.durationText)}
            >
              <span className="st-label-wide">升级为新版链接{legacyHintSuffix}</span>
              <span className="st-label-narrow">升级为新版链接</span>
            </button>
            {state.durationText !== '30' && (
              <button
                type="button"
                className="st-btn st-btn-ghost"
                data-relic-dur-suppress="true"
                aria-label="恢复默认（30 分）"
                onClick={() => onUpgradeLegacyDuration('30')}
              >
                <span className="st-label-wide">恢复默认（30 分）</span>
                <span className="st-label-narrow">恢复 30 分</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 结论先行 Hero */}
      <section className="st-answer-hero" aria-label="圣物推演结论">
        <p className="st-answer-kicker">
          {selfZh} · {size} · <span className="num nw">{state.c} 人</span> · 墙外 <span className="num nw">{ledger.self.wallRelics} 件</span>
          {ledger.self.giftRelics > 0 && <> + 赠 <span className="num nw">{ledger.self.giftRelics} 件</span></>}
        </p>

        {noRelics ? (
          <>
            <p className="st-answer-headline">无圣物收益，无法回本。</p>
            <p className="st-answer-sub">
              未带回圣物，也没有赠件。
              {pb.investGold > 0 && <> 当前仍计黄金投入 <span className="num nw">{fmt2(pb.investGold)} 金</span>，净黄金 <span className="num nw">−{fmt2(pb.investGold)} 金</span>。</>}
            </p>
          </>
        ) : isModelLoading && ledger.noDistanceDegraded ? (
          <>
            <p className="st-answer-headline">正在读取地图样本…</p>
            <p className="st-answer-sub">
              地图距离加载完成后自动计算累计产金与回本时间。稳态产速{' '}
              <span className="num nw">{ledger.self.goldPerMin !== null ? `${fmt2(ledger.self.goldPerMin)} 金/分` : '—'}</span>。
            </p>
          </>
        ) : isMissingSample ? (
          <>
            <p className="st-answer-headline">缺少路程样本，仅显示全归仓后的稳态速率。</p>
            <p className="st-answer-sub">
              缺少交存时刻，累计产金与回本时间暂时无法比较。稳态产速{' '}
              <span className="num nw">{ledger.self.goldPerMin !== null ? `${fmt2(ledger.self.goldPerMin)} 金/分` : '—'}</span>。
            </p>
            <div>
              <button type="button" className="st-btn st-btn-secondary" onClick={onFocusDistanceField}>更改路程</button>
            </div>
          </>
        ) : (
          <>
            <p className="st-answer-headline">
              出发 <span className="num nw">{state.durationText} 分钟</span>，
              <span className="num nw">{ledger.self.totalRelics} 件</span>圣物
              {allDeposited ? '累计产金约 ' : '已产金约 '}
              <span className="st-answer-em num nw">{totalGold !== null ? `${fmt0(totalGold)} 金` : '—'}</span>
            </p>
            <p className="st-answer-sub">
              {pb.status === 'zero-gold-cost' ? (
                <>无黄金投入，直接净产金（自出发起 <span className="num nw">{ledger.self.goldPerMin !== null ? `${fmt2(ledger.self.goldPerMin)} 金/分` : '—'}</span>）。</>
              ) : pb.status === 'pending' && pb.paybackSec !== null ? (
                <>
                  预计 <strong className="num nw">{formatRelicDurationMmSs(pb.paybackSec)}</strong> 回本，已回收{' '}
                  <span className="num nw">{pb.recoveredAtObs !== null ? fmt2(pb.recoveredAtObs) : '0.00'} / {fmt0(pb.investGold)} 金</span>，还差{' '}
                  <span className="num nw">{pb.gapGold !== null ? fmt2(pb.gapGold) : '—'} 金</span>。
                </>
              ) : pb.status === 'reached' && pb.paybackSec !== null ? (
                <>
                  出发后 <strong className="num nw">{formatRelicDurationMmSs(pb.paybackSec)}</strong> 收回{' '}
                  <span className="num nw">{fmt0(pb.investGold)} 金</span>，净得{' '}
                  <strong className="num nw">{pb.netGoldAtObs !== null ? `${fmt2(pb.netGoldAtObs)} 金` : '—'}</strong>。
                </>
              ) : null}
              {!allDeposited && ledger.self.lastDepositSec !== null && (
                <>
                  {' '}已归仓 <span className="num nw">{ledger.self.depositedCountAtSelected}/{ledger.self.totalRelics} 件</span>，
                  <span className="num nw">{formatRelicDurationMmSs(ledger.self.lastDepositSec)}</span> 全归仓后稳态{' '}
                  <span className="num nw">{ledger.self.goldPerMin !== null ? `${fmt2(ledger.self.goldPerMin)} 金/分` : '—'}</span>。
                </>
              )}
              {giftOnly && <> 强化教堂赠 1 件，出发即计收益。</>}
            </p>
          </>
        )}

        <div className="st-answer-kpis">
          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">{allDeposited ? `已全归仓 ${ledger.self.totalRelics}/${ledger.self.totalRelics} 件` : '当前每分钟'}</span>
            <strong className="st-answer-kpi-val num nw">
              {(ledger.noDistanceDegraded ? ledger.self.goldPerMin : ledger.self.instantGoldPerMinAtSelected) !== null
                ? `${fmt2((ledger.noDistanceDegraded ? ledger.self.goldPerMin : ledger.self.instantGoldPerMinAtSelected)!)} 金/分`
                : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              {totalGold !== null ? <>精确累计 <span className="num nw">{fmt2(totalGold)} 金</span></> : '稳态参考'}
            </span>
          </div>

          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">相当于矿工</span>
            <strong className="st-answer-kpi-val num nw">
              {ledger.goldMinersEq !== null ? `${fmt2(ledger.goldMinersEq)} 人` : '—'}
            </strong>
            <span className="st-answer-kpi-sub">
              {ledger.mineBlocksEq !== null ? <>约 <span className="num nw">{fmt2(ledger.mineBlocksEq)} 块</span>标准金矿</> : `金速 ${fmt2(ledger.goldMinerRatePerMin)} 金/分`}
            </span>
          </div>

          <div className="st-answer-kpi">
            <span className="st-answer-kpi-label">{size === '1v1' ? '墙外余池' : '占墙内总金'}</span>
            {size === '1v1' && ledger.soloControlRef ? (
              <>
                <strong className="st-answer-kpi-val num nw">{fmtSignedGold2(ledger.soloControlRef.netGoldDelta)}</strong>
                <span className="st-answer-kpi-sub">
                  余 <span className="num nw">{ledger.soloControlRef.remainingRelics} 件</span>（白板僧侣同人同距）
                </span>
              </>
            ) : (
              <>
                <strong className="st-answer-kpi-val num nw">{ledger.insideGoldSharePct !== null ? `${fmt1(ledger.insideGoldSharePct)}%` : '—'}</strong>
                <span className="st-answer-kpi-sub">墙内基准 <span className="num nw">8,800 金</span></span>
              </>
            )}
          </div>
        </div>

        {ledger.unitCostEqs.length > 0 && !ledger.noDistanceDegraded && (
          <p className="st-muted-xs">
            只看黄金可付：
            {ledger.unitCostEqs.map((eq, idx) => (
              <span key={eq.unitId}>
                {idx > 0 ? ' 或 ' : ''}
                <span className="num nw">{fmt0(eq.count)} 名</span>{eq.unitZh}
              </span>
            ))}
          </p>
        )}
      </section>

      {/* 纯 SVG 时序曲线 */}
      <StrategyTimelineChart
        id="relic-timeline-chart"
        title="累计产金"
        subtitle="从己门出发起算，按每件交存时刻计入。"
        yUnitLabel="金"
        xOriginLabel="己门出发"
        interpolation="piecewise-linear"
        points={timelinePoints}
        selectedX={state.minutes * 60}
        selectedPointId="selected"
        emptyState={
          isModelLoading && ledger.noDistanceDegraded
            ? { reason: '正在读取地图样本…' }
            : isMissingSample
              ? { reason: '缺少路程样本，暂无法绘制交存曲线。', actionLabel: '更改路程', onAction: onFocusDistanceField }
              : null
        }
        markers={
          pb.paybackSec !== null && (pb.status === 'reached' || pb.status === 'pending') && !ledger.noDistanceDegraded
            ? [{ id: 'pb-mark', x: pb.paybackSec, y: pb.investGold, label: `回本 ${formatRelicDurationMmSs(pb.paybackSec)}`, tone: 'good' }]
            : []
        }
        sliderDataAttrs={{ 'data-relic-dur-suppress': 'true' }}
        onSelectPoint={(pt) => {
          if (!pt.selectable) return;
          const exactText = pt.id === 'selected' ? state.durationText : pt.commitText;
          if (exactText !== undefined) onUpgradeLegacyDuration(exactText);
        }}
      />

      {/* 每趟怎么走 + 分人时间带 */}
      {!ledger.noDistanceDegraded && (ledger.self.trips.length > 0 || giftOnly) && (
        <StrategyRelicTripsCard ledger={ledger} dist={state.dist} distTiles={distInfo.tiles} carriers={state.c} />
      )}

      {/* 需要投入与单/双人对照 */}
      <section className="st-card" aria-label="需要投入">
        <h2>需要投入</h2>
        <div className="st-relic-payback-costs" aria-label="产出、净额与投入明细">
          <div className="st-eq-cell">
            <span className="st-muted-xs">建筑</span>
            <strong className="num">{formatFourRes(ledger.self.investment.buildingCost)}</strong>
          </div>
          <div className="st-eq-cell">
            <span className="st-muted-xs">载体</span>
            <strong className="num">{formatFourRes(ledger.self.investment.carrierCost)}</strong>
          </div>
          <div className="st-eq-cell">
            <span className="st-muted-xs">科技</span>
            <strong className="num">{formatFourRes(ledger.self.investment.techCost)}</strong>
          </div>
          <div className="st-eq-cell">
            <span className="st-muted-xs">护送</span>
            <strong className="num">{formatFourRes(ledger.self.investment.escortCost)}</strong>
          </div>
        </div>

        <div className="st-relic-payback-times" aria-label="对照 · 单人 / 双人">
          {ledger.paybackComparison.map((row) => {
            const active = (row.key === 'self-1' && state.c === 1) || (row.key === 'self-2' && state.c === 2);
            const rpb = row.payback;
            return (
              <div key={row.key} className={`st-relic-pb-card${active ? ' is-active' : ''}`}>
                <strong>{row.label}</strong>
                <span className="st-muted-xs">合计：<span className="num">{formatFourRes(row.investment.total)}</span></span>
                <span className="st-muted-xs">
                  回本：<strong className="num nw">
                    {rpb.status === 'no-relics'
                      ? '无法回本'
                      : rpb.status === 'no-distance'
                        ? '缺路程样本'
                        : rpb.status === 'zero-gold-cost'
                          ? '无金费'
                          : rpb.paybackSec !== null
                            ? formatRelicDurationMmSs(rpb.paybackSec)
                            : '—'}
                  </strong>
                </span>
                <span className="st-muted-xs">
                  净黄金：<strong className="num nw">{rpb.netGoldAtObs !== null ? `${fmt2(rpb.netGoldAtObs)} 金` : '—'}</strong>
                </span>
              </div>
            );
          })}
        </div>

        {ledger.self.endToEndAtSelectedGold && !ledger.noDistanceDegraded && (
          <p className="st-muted-xs st-fi-mt">
            出发 <span className="num nw">{state.durationText} 分</span>对照：1 人累计{' '}
            <span className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.one)} 金</span>，2 人累计{' '}
            <span className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.two)} 金</span>（差{' '}
            <strong className="num nw">{fmtSignedGold2(ledger.self.endToEndAtSelectedGold.delta)}</strong>）。
          </p>
        )}
      </section>

      {/* 黄金以外的收益与独科 */}
      {hasBonusCard && (
        <section className="st-card" aria-label="同一时段附产与衍生">
          <h2>同一时段附产</h2>
          <div className="st-relic-bonus-list">
            {ledger.self.burgundianBonus && (
              <div className="st-relic-bonus-card">
                <p className="st-muted-xs">
                  勃艮第食物附产（同轴分批累计，不折金）：
                  <strong className="num nw">
                    {ledger.self.burgundianBonus.totalFood !== null ? `${fmt2(ledger.self.burgundianBonus.totalFood)} 食` : '缺路程样本'}
                  </strong>
                  （稳态 <span className="num nw">{fmt2(ledger.self.burgundianBonus.foodPerMin)} 食/分</span>，约相当于{' '}
                  <span className="num nw">{fmt2(ledger.self.burgundianBonus.farmersEq)} 名</span>农夫）。
                </p>
              </div>
            )}

            {ledger.self.lithuanianBonus && (
              <div className="st-relic-bonus-card">
                <p className="st-muted-xs">
                  立陶宛骑士与烈堤司攻击加成：<strong className="num nw">+{ledger.self.lithuanianBonus.bonus}</strong> /{' '}
                  <span className="num nw">上限 +4</span>（持有 <span className="num nw">{ledger.self.totalRelics} 件</span>）。
                </p>
                {litLink?.href && (
                  <a className="st-fi-duel-link" href={`#${litLink.href}`}>单位 PK：立陶宛骑士对通用标靶</a>
                )}
              </div>
            )}

            {ledger.atheismRef && (
              <div className="st-relic-bonus-card">
                <h3>无神论（帝王独科 · 只读参考）</h3>
                <p className="st-muted-xs">
                  造价 <span className="num nw">{ledger.atheismRef.foodCost} 食 / {ledger.atheismRef.woodCost} 木</span>。
                  敌方与中立圣物标准产金由 <span className="num nw">{ledger.atheismRef.standardBeforePerMin} 金/分</span>降至{' '}
                  <span className="num nw">{ledger.atheismRef.standardAfterPerMin} 金/分</span>。
                </p>
              </div>
            )}

            {wpBenchmarks.length > 0 && (
              <div className="st-relic-bonus-card">
                <h3>牧师战士 2D 标靶对照</h3>
                <p className="st-muted-xs">{NEUTRAL_TARGET_NOTE}</p>
                <ul className="st-wp-list">
                  {wpBenchmarks.map((b) => (
                    <li key={b.id}>
                      <span>{b.label}</span>
                      <span className="st-seg-row">
                        <strong className="num nw">{b.summary}</strong>
                        {b.href && <a className="st-link-btn" href={`#${b.href}`}>去 PK 复算</a>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
