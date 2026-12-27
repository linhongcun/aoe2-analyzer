/** 竞技场圣物专题纯单方右侧结果区（issue 2665，零对手侧账本、1v1 单行余池参考、固定 4 格里程碑）。 */
import { civByEn, type Core } from '../../../data';
import type { DistanceTier, MapMatchSize, MapPhysicalModel } from '../../../domain/mapModelTypes';
import { buildStrategyDuelLink } from '../../../domain/strategyDeepLinks';
import {
  formatPlainDecimal,
  NEUTRAL_TARGET_NOTE,
  readRelicDistanceTiles,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type RelicDistSlot,
  type WarriorPriestBenchmarkRow,
} from '../../../domain/strategyArenaRelics';
import type { StrategyAge } from '../../../domain/strategyRoute';
import type { Trees } from '../../../domain/types';
import '../strategy-arena-single.css';

export interface StrategyRelicResultsProps {
  readonly core: Core;
  readonly trees: Trees;
  readonly ledger: ArenaRelicsLedger | null;
  readonly state: ArenaRelicsState;
  readonly size: MapMatchSize;
  readonly model: MapPhysicalModel | null;
  readonly metric: 'straight' | 'walk';
  readonly civ: string;
  readonly age: StrategyAge;
  readonly blocked: boolean;
  readonly wpBenchmarks: readonly WarriorPriestBenchmarkRow[];
  readonly onResetTopic: () => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtGoldAmount = (n: number) => {
  if (n > 0 && n < 1) return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return fmt0(n);
};
const fmtSignedGold = (n: number) => {
  if (Math.abs(n) < 0.0000005) return '0 金';
  return n > 0 ? `+${fmt0(n)} 金` : `−${fmt0(Math.abs(n))} 金`;
};
const fmtSigned2 = (n: number) => (n > 0 ? `+${fmt2(n)}` : n < 0 ? `−${fmt2(Math.abs(n))}` : '0.00');
const fmtCostNum = (n: number) => (Number.isInteger(n) ? fmt0(n) : fmt2(n));

const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };
const TIER_LABEL: Readonly<Record<DistanceTier, string>> = { min: 'P10', typical: 'P50', max: 'P90' };

function formatFourRes(cost: { Food: number; Wood: number; Gold: number; Stone: number }): string {
  const parts: string[] = [];
  if (cost.Food > 0) parts.push(`${fmtCostNum(cost.Food)} 食`);
  if (cost.Wood > 0) parts.push(`${fmtCostNum(cost.Wood)} 木`);
  if (cost.Gold > 0) parts.push(`${fmtCostNum(cost.Gold)} 金`);
  if (cost.Stone > 0) parts.push(`${fmtCostNum(cost.Stone)} 石`);
  return parts.length ? parts.join(' / ') : '0';
}

export function StrategyRelicResults({
  core, trees, ledger, state, size, model, metric, civ, age, blocked, wpBenchmarks, onResetTopic,
}: StrategyRelicResultsProps) {
  const selfZh = civByEn(civ)?.zh ?? civ;
  const distInfo = readRelicDistanceTiles(model, metric, state.dist, state.tier);

  if (blocked) {
    return (
      <section className="st-card st-hero-result" aria-label="己方圣物产金">
        <h2>己方圣物产金</h2>
        <div className="st-empty-box">
          <p>存在无效条件，已暂停计算产金、投入回本与相关链接，避免回落默认值误导。</p>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  const litLink = ledger && civ === 'Lithuanians' && age >= 3
    ? buildStrategyDuelLink(core, trees, {
        a: { uid: 38, civ: 'Lithuanians', age, techs: [] },
        b: { uid: 38, civ: 'Chinese', age, techs: [] },
        ...(ledger.self.totalRelics > 0 ? { ra: Math.min(4, ledger.self.totalRelics) } : {}),
      })
    : null;

  const hasBonusCard = Boolean(
    ledger && (ledger.self.lithuanianBonus || ledger.self.burgundianBonus || ledger.atheismRef || wpBenchmarks.length > 0),
  );

  return (
    <>
      <section className="st-card st-hero-result" aria-label="己方圣物产金">
        <h2>己方圣物产金</h2>
        {!ledger ? (
          <p className="st-muted">正在加载圣物数据…</p>
        ) : (
          <>
            <div className="st-kpi-main">
              <span className="st-kpi-kicker">
                全部交存后 <span className="num nw">{formatPlainDecimal(state.minutes)} 分</span>（共 <span className="num nw">{ledger.self.totalRelics} 件</span>）
              </span>
              <strong className="st-kpi-val num nw">
                {ledger.totalGoldAtSelected !== null ? `${fmtGoldAmount(ledger.totalGoldAtSelected)} 金` : '—'}
              </strong>
              <span className="st-kpi-sub num nw">
                {ledger.self.goldPerMin !== null ? `${fmt2(ledger.self.goldPerMin)} 金/分` : '—'}
              </span>
            </div>

            <div className="st-eq-grid">
              <div className="st-eq-cell">
                <span className="st-muted-xs">占墙内总金（8,800）</span>
                <strong className="num nw">{ledger.insideGoldSharePct !== null ? `${fmt1(ledger.insideGoldSharePct)}%` : '—'}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">折合标准金矿（800）</span>
                <strong className="num nw">{ledger.mineBlocksEq !== null ? `${fmt2(ledger.mineBlocksEq)} 块` : '—'}</strong>
              </div>
              <div className="st-eq-cell">
                <span className="st-muted-xs">等效满科金农（0 人口）</span>
                <strong className="num nw">{ledger.goldMinersEq !== null ? `${fmt2(ledger.goldMinersEq)} 人` : '—'}</strong>
              </div>
            </div>

            {ledger.unitCostEqs.length > 0 && (
              <p className="st-muted-xs">
                只看黄金可付：{ledger.unitCostEqs.map((eq, idx) => (
                  <span key={eq.unitId}>
                    {idx > 0 ? ' 或 ' : ''}
                    <span className="num nw">{fmt0(eq.count)} 名</span>{eq.unitZh}
                  </span>
                ))}
                （基准：{selfZh}满科金农 <span className="num nw">{fmt2(ledger.goldMinerRatePerMin)} 金/分</span>，单程 <span className="num nw">3 格</span>）。
              </p>
            )}

            <div className="st-relic-milestones" role="list" aria-label="固定 10 到 40 分钟产金里程碑">
              {ledger.milestoneRows.map((row) => (
                <div key={row.minutes} role="listitem" className={`st-relic-ms-card${row.isSelected ? ' is-selected' : ''}`}>
                  <span className="st-relic-ms-time num nw">{row.minutes} 分</span>
                  <strong className="st-relic-ms-val num nw">{row.selfGold !== null ? `${fmt0(row.selfGold)} 金` : '—'}</strong>
                </div>
              ))}
            </div>

            {size === '1v1' && ledger.soloControlRef && (
              <p className="st-relic-solo-note">
                1v1 控图参考：余池 <span className="num nw">{ledger.soloControlRef.remainingRelics} 件</span>
                （按标准 <span className="num nw">30 金/分</span>估算，赠件不占余池），当前时长相对余池差{' '}
                <strong className="num nw">{fmtSignedGold(ledger.soloControlRef.netGoldDelta)}</strong>。
              </p>
            )}
          </>
        )}
      </section>

      {hasBonusCard && ledger && (
        <section className="st-card" aria-label="黄金以外的收益与独科">
          <h2>黄金以外的收益与独科</h2>
          <div className="st-relic-bonus-list">
            {ledger.self.lithuanianBonus && (
              <div className="st-relic-bonus-card">
                <p className="st-muted-xs">
                  立陶宛骑士与烈堤司攻击加成：<strong className="num nw">+{ledger.self.lithuanianBonus.bonus}</strong>
                  {' / '}<span className="num nw">上限 +4</span>（持有 <span className="num nw">{ledger.self.totalRelics} 件</span>，排除波兰翼骑兵）。
                </p>
                {litLink?.href && (
                  <a className="st-fi-duel-link" href={`#${litLink.href}`}>
                    单位 PK：立陶宛骑士对通用标靶
                  </a>
                )}
                <p className="st-muted-xs">{NEUTRAL_TARGET_NOTE}</p>
              </div>
            )}

            {ledger.self.burgundianBonus && (
              <div className="st-relic-bonus-card">
                <p className="st-muted-xs">
                  勃艮第食物收益：<span className="num nw">{formatPlainDecimal(state.minutes)} 分</span>另得{' '}
                  <strong className="num nw">{fmtGoldAmount(ledger.self.burgundianBonus.totalFood)} 食</strong>
                  （<span className="num nw">{fmt2(ledger.self.burgundianBonus.foodPerMin)} 食/分</span>），约相当于{' '}
                  <span className="num nw">{fmt2(ledger.self.burgundianBonus.farmersEq)} 名</span>满科农夫
                  （<span className="num nw">{fmt2(ledger.self.burgundianBonus.farmRatePerMin)} 食/分</span>）。食物不并入黄金主账。
                </p>
              </div>
            )}

            {ledger.atheismRef && (
              <div className="st-relic-bonus-card">
                <h3>无神论（帝王独科 · 只读参考）</h3>
                <p className="st-muted-xs">
                  造价 <span className="num nw">{ledger.atheismRef.foodCost} 食 / {ledger.atheismRef.woodCost} 木</span>。
                  研究后可令敌方与中立圣物标准产金由 <span className="num nw">{ledger.atheismRef.standardBeforePerMin} 金/分</span>降至{' '}
                  <span className="num nw">{ledger.atheismRef.standardAfterPerMin} 金/分</span>；不改动己方圣物主账。
                </p>
              </div>
            )}

            {wpBenchmarks.length > 0 && (
              <div className="st-relic-bonus-card">
                <h3>牧师战士 2D 标靶对照（空手无额外科技）</h3>
                <p className="st-muted-xs">{NEUTRAL_TARGET_NOTE}</p>
                <p className="st-muted-xs">强化教堂直接训练；携带时不能攻击或治疗，未模拟互疗。费雷特斯须到帝王时代。</p>
                <ul className="st-wp-list">
                  {wpBenchmarks.map((b) => (
                    <li key={b.id}>
                      <span>{b.label}</span>
                      <span className="st-seg-row">
                        <strong className="num nw">{b.summary}</strong>
                        {b.href && (
                          <a className="st-link-btn" href={`#${b.href}`}>去 PK 复算</a>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {ledger && (
        <section className="st-card" aria-label="分批交存与投入回本">
          <h2>分批交存与投入回本</h2>
          <p className="st-muted-xs">
            从己门出发（{DIST_LABEL[state.dist]} {TIER_LABEL[state.tier]}：
            <span className="num nw">{distInfo.tiles !== null ? `${fmt2(distInfo.tiles)} 格` : '样本不足'}</span>）：
            去程 <span className="num nw">{ledger.self.outboundSec !== null ? `${fmt2(ledger.self.outboundSec)} 秒` : '—'}</span> ·
            回程 <span className="num nw">{ledger.self.returnSec !== null ? `${fmt2(ledger.self.returnSec)} 秒` : '—'}</span> ·
            每轮 <span className="num nw">{ledger.self.roundTripSec !== null ? `${fmt2(ledger.self.roundTripSec)} 秒` : '—'}</span>
          </p>

          <div className="st-relic-payback-costs" aria-label="己方投入构成">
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

          <div className="st-relic-payback-times" aria-label="1 名 vs 2 名载体回本对照">
            {ledger.paybackComparison.map((row) => {
              const active = (row.key === 'self-1' && state.c === 1) || (row.key === 'self-2' && state.c === 2);
              return (
                <div key={row.key} className={`st-relic-pb-card${active ? ' is-active' : ''}`}>
                  <strong>{row.label}</strong>
                  <span className="st-muted-xs">合计：<span className="num">{formatFourRes(row.investment.total)}</span></span>
                  <span className="st-muted-xs">
                    稳态回本：<strong className="num nw">
                      {row.steadyPaybackMin !== null ? `${fmt2(row.steadyPaybackMin)} 分` : row.investment.total.Gold === 0 ? '无金费' : '无法回本'}
                    </strong>
                  </span>
                  <span className="st-muted-xs">
                    从出发算：<strong className="num nw">
                      {row.endToEndPaybackMin !== null ? `${fmt2(row.endToEndPaybackMin)} 分` : '—'}
                    </strong>
                  </span>
                </div>
              );
            })}
          </div>

          {ledger.self.timeline.length > 0 && (
            <div className="st-table-wrap" tabIndex={0} role="region" aria-label="1 名 vs 2 名载体分批交存明细">
              <table className="st-table st-relic-batch-table">
                <caption>1 名 vs 2 名载体分批交存明细</caption>
                <thead>
                  <tr>
                    <th scope="col">出发后</th>
                    <th scope="col">1 人</th>
                    <th scope="col">2 人</th>
                    <th scope="col">多得</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.self.timeline.map((r) => (
                    <tr key={r.seconds}>
                      <th scope="row" className="num nw">{fmt2(r.seconds)} 秒</th>
                      <td className="num nw">{r.oneDeposited} 件</td>
                      <td className="num nw">{r.twoDeposited} 件</td>
                      <td className="num nw">{fmtSigned2(r.deltaGold)} 金</td>
                    </tr>
                  ))}
                  {ledger.self.endToEndAtSelectedGold && (
                    <tr className="is-selected">
                      <th scope="row" className="num nw">{formatPlainDecimal(state.minutes)} 分累计</th>
                      <td className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.one)} 金</td>
                      <td className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.two)} 金</td>
                      <td className="num nw">{fmtSigned2(ledger.self.endToEndAtSelectedGold.delta)} 金</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
