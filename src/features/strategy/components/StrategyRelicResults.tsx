/** 竞技场圣物专题右侧结果区（fail-closed、双侧镜像加成、1/2 人四资源对比与键盘可聚焦表区，issue 2644）。 */
import { civByEn } from '../../../data';
import type { DistanceTier, MapPhysicalModel } from '../../../domain/mapModelTypes';
import {
  readRelicDistanceTiles,
  type ArenaRelicsLedger,
  type ArenaRelicsState,
  type RelicDistSlot,
  type RelicMetricMode,
  type WarriorPriestBenchmarkRow,
} from '../../../domain/strategyArenaRelics';

export interface StrategyRelicResultsProps {
  readonly ledger: ArenaRelicsLedger | null;
  readonly state: ArenaRelicsState;
  readonly model: MapPhysicalModel | null;
  readonly metric: RelicMetricMode;
  readonly civ: string;
  readonly opp: string;
  readonly blocked: boolean;
  readonly wpBenchmarks: readonly WarriorPriestBenchmarkRow[];
  readonly onResetTopic: () => void;
}

const fmt0 = (n: number) => Math.round(n).toLocaleString('zh-CN');
const fmt1 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSigned0 = (n: number) => (n > 0 ? `+${fmt0(n)}` : n < 0 ? `−${fmt0(Math.abs(n))}` : '0');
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
  ledger, state, model, metric, civ, opp, blocked, wpBenchmarks, onResetTopic,
}: StrategyRelicResultsProps) {
  const selfZh = civByEn(civ)?.zh ?? civ;
  const oppZh = civByEn(opp)?.zh ?? opp;
  const distInfo = readRelicDistanceTiles(model, metric, state.dist, state.tier);

  if (blocked) {
    return (
      <section className="st-card st-hero-result" aria-label="黄金差">
        <h2>黄金差</h2>
        <div className="st-empty-box">
          <p>存在无效条件，已暂停计算黄金差、投入回本与相关链接，避免回落默认值误导。</p>
          <button type="button" className="st-btn st-btn-secondary" onClick={onResetTopic}>恢复默认条件</button>
        </div>
      </section>
    );
  }

  const netMin = ledger?.netGoldPerMin ?? null;
  const netTotal = ledger?.netGoldAtSelected ?? null;
  const mirrorPending = Boolean(ledger?.mirrorGiftPending);
  const paused = Boolean(mirrorPending || netTotal === null || netMin === null);

  return (
    <>
      <section className="st-card st-hero-result" aria-label="黄金差">
        <h2>黄金差</h2>
        {!ledger ? (
          <p className="st-muted">正在加载圣物数据…</p>
        ) : mirrorPending ? (
          <p className="st-note-warn">双方都有首座强化教堂。请选择赠送圣物归属后再计算黄金差、非金收益、投入与回本。</p>
        ) : paused ? (
          <p className="st-note-warn">无神论状态未知或期间变化，黄金与食物合计已暂停。</p>
        ) : (
          <>
            <div className="st-kpi-main">
              <span className="st-kpi-kicker">全部交存后 <span className="num nw">{state.minutes} 分</span></span>
              <strong className="st-kpi-val num nw">
                {netTotal === 0 ? '双方产金相同' : `己方比对手${netTotal! > 0 ? '多' : '少'} ${fmt0(Math.abs(netTotal!))} 金`}
              </strong>
              <span className="st-kpi-sub num nw">
                {netMin === 0 ? '每分钟 0 金' : `每分钟${netMin! > 0 ? '多' : '少'} ${fmt2(Math.abs(netMin!))} 金`}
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
            {ledger.unitCostEq && netTotal !== 0 && (
              <p className="st-muted-xs">
                {netTotal! > 0
                  ? `只看黄金，差额可付 ${fmt0(ledger.unitCostEq.count)} 名${ledger.unitCostEq.unitZh}的金费。食物、训练和人口另计。`
                  : `少出的黄金相当于 ${fmt0(ledger.unitCostEq.count)} 名${ledger.unitCostEq.unitZh}的金费。`}
                {' '}（基准：{selfZh}满科金农 <span className="num nw">{fmt2(ledger.goldMinerRatePerMin)} 金/分</span>，单程 3 格）
              </p>
            )}
          </>
        )}

        {ledger && !mirrorPending && (
          <div className="st-table-wrap" tabIndex={0} role="region" aria-label="双边零和产金时间表">
            <table className="st-table">
              <caption>双边零和产金时间表</caption>
              <thead>
                <tr>
                  <th scope="col">持有时间</th>
                  <th scope="col">己方产金</th>
                  <th scope="col">对手产金</th>
                  <th scope="col">净差（金）</th>
                </tr>
              </thead>
              <tbody>
                {ledger.milestoneRows.map((row) => (
                  <tr key={row.minutes} className={row.isSelected ? 'is-selected' : undefined}>
                    <th scope="row" className="num nw">{row.minutes} 分</th>
                    <td className="num nw">{row.selfGold !== null ? fmt0(row.selfGold) : '暂停'}</td>
                    <td className="num nw">{row.oppGold !== null ? fmt0(row.oppGold) : '暂停'}</td>
                    <td className="num nw">{row.netGold !== null ? fmtSigned0(row.netGold) : '暂停'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {ledger && !mirrorPending && (ledger.self.lithuanianBonus || ledger.opp.lithuanianBonus || ledger.self.burgundianBonus || ledger.opp.burgundianBonus || wpBenchmarks.length > 0) && (
        <section className="st-card" aria-label="黄金以外的收益">
          <h2>黄金以外的收益</h2>
          {ledger.self.lithuanianBonus && (
            <p className="st-muted-xs">
              己方（{selfZh}）立陶宛攻击加成：
              <strong className="num nw"> +{ledger.self.lithuanianBonus.bonus}</strong>
              {' / '}<span className="num nw">上限 +4</span>（持有 <span className="num nw">{ledger.self.totalRelics} 件</span>，骑士系与烈堤司生效，排除波兰翼骑兵）。
            </p>
          )}
          {ledger.opp.lithuanianBonus && (
            <p className="st-muted-xs">
              对手（{oppZh}）立陶宛攻击加成：
              <strong className="num nw"> +{ledger.opp.lithuanianBonus.bonus}</strong>
              {' / '}<span className="num nw">上限 +4</span>（持有 <span className="num nw">{ledger.opp.totalRelics} 件</span>，骑士系与烈堤司生效，排除波兰翼骑兵）。
            </p>
          )}
          {!paused && ledger.self.burgundianBonus && (
            <p className="st-muted-xs">
              己方（{selfZh}）勃艮第食物收益：<span className="num nw">{state.minutes} 分</span>另得{' '}
              <strong className="num nw">{fmt0(ledger.self.burgundianBonus.totalFood)} 食</strong>
              ，约相当于 <span className="num nw">{fmt2(ledger.self.burgundianBonus.farmersEq)} 名</span>满科农夫（<span className="num nw">{fmt2(ledger.self.burgundianBonus.farmRatePerMin)} 食/分</span>）。食物不并入黄金差。
            </p>
          )}
          {!paused && ledger.opp.burgundianBonus && (
            <p className="st-muted-xs">
              对手（{oppZh}）勃艮第食物收益：<span className="num nw">{state.minutes} 分</span>另得{' '}
              <strong className="num nw">{fmt0(ledger.opp.burgundianBonus.totalFood)} 食</strong>
              ，约相当于 <span className="num nw">{fmt2(ledger.opp.burgundianBonus.farmersEq)} 名</span>满科农夫（<span className="num nw">{fmt2(ledger.opp.burgundianBonus.farmRatePerMin)} 食/分</span>）。食物不并入黄金差。
            </p>
          )}
          {wpBenchmarks.length > 0 && (
            <div className="st-wp-box">
              <h3>牧师战士实战对照</h3>
              <p className="st-muted-xs">强化教堂可直接训练。空手可互相治疗，不能招降或自动回血。携带后不能攻击或治疗，移速不变。费雷特斯须到帝王时代。</p>
              <p className="st-muted-xs">空手，无额外科技，未模拟互疗。改变升级或站位后请重新对战。</p>
              <ul className="st-wp-list">
                {wpBenchmarks.map((b) => (
                  <li key={b.id}>
                    <span>{b.label}</span>
                    <strong className="num nw">{b.summary}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {ledger && (
        <section className="st-card" aria-label="分批交存与回本">
          <h2>分批交存与投入回本</h2>
          {mirrorPending ? (
            <p className="st-note-warn">请先选择赠送圣物归属后再计算投入、分批交存与回本。</p>
          ) : (
            <>
              <p className="st-muted-xs">
                从己门同时出发（{DIST_LABEL[state.dist]} {TIER_LABEL[state.tier]}：
                <span className="num nw">{distInfo.tiles !== null ? `${fmt2(distInfo.tiles)} 格` : '样本不足'}</span>）：
                去程 <span className="num nw">{ledger.self.outboundSec !== null ? `${fmt2(ledger.self.outboundSec)} 秒` : '—'}</span> ·
                回程 <span className="num nw">{ledger.self.returnSec !== null ? `${fmt2(ledger.self.returnSec)} 秒` : '—'}</span> ·
                每轮合计 <span className="num nw">{ledger.self.roundTripSec !== null ? `${fmt2(ledger.self.roundTripSec)} 秒` : '—'}</span>
              </p>

              {ledger.self.timeline.length > 0 && (
                <div className="st-table-wrap" tabIndex={0} role="region" aria-label="1 名 vs 2 名载体分批交存明细">
                  <table className="st-table">
                    <caption>1 名 vs 2 名载体分批交存明细</caption>
                    <thead>
                      <tr>
                        <th scope="col">出发后</th>
                        <th scope="col">1 人已存</th>
                        <th scope="col">2 人已存</th>
                        <th scope="col">多得金量</th>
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
                          <th scope="row" className="num nw">{state.minutes} 分累计</th>
                          <td className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.one)} 金</td>
                          <td className="num nw">{fmt2(ledger.self.endToEndAtSelectedGold.two)} 金</td>
                          <td className="num nw">{fmtSigned2(ledger.self.endToEndAtSelectedGold.delta)} 金</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="st-table-wrap" tabIndex={0} role="region" aria-label="黄金投入与双回本">
                <table className="st-table">
                  <caption>投入四资源与双回本（己方 1 人 / 2 人 / 对手）</caption>
                  <thead>
                    <tr>
                      <th scope="col">方案</th>
                      <th scope="col">四资源合计</th>
                      <th scope="col">全存后</th>
                      <th scope="col">从出发算</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.paybackComparison.map((row) => (
                      <tr key={row.key}>
                        <th scope="row" className="nw">{row.label}</th>
                        <td className="num">{formatFourRes(row.investment.total)}</td>
                        <td className="num nw">
                          {row.steadyPaybackMin !== null ? `${fmt2(row.steadyPaybackMin)} 分` : row.investment.total.Gold === 0 ? '无黄金投入' : '无法回本'}
                        </td>
                        <td className="num nw">{row.endToEndPaybackMin !== null ? `${fmt2(row.endToEndPaybackMin)} 分` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="st-muted-xs">
                己方投入构成：建筑 {formatFourRes(ledger.self.investment.buildingCost)} · 载体 {formatFourRes(ledger.self.investment.carrierCost)} ·
                科技 {formatFourRes(ledger.self.investment.techCost)} · 护送 {formatFourRes(ledger.self.investment.escortCost)}。
                全存后按稳定收入回推，从出发算按每一批实际入账累计，未计备战时间。
              </p>
            </>
          )}
        </section>
      )}
    </>
  );
}
