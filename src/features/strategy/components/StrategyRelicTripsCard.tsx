/** 圣物分人时间带与逐趟明细卡片（issue 2681 自 StrategyRelicResults 拆出以守 500 行线）。 */
import {
  formatRelicDurationMmSs,
  type ArenaRelicsLedger,
  type RelicDistSlot,
} from '../../../domain/strategyArenaRelics';

const fmt2 = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIST_LABEL: Readonly<Record<RelicDistSlot, string>> = { nearest: '最近圣物', median: '中位圣物', farthest: '最远圣物' };

export function StrategyRelicTripsCard({
  ledger,
  dist,
  distTiles,
  carriers,
}: {
  readonly ledger: ArenaRelicsLedger;
  readonly dist: RelicDistSlot;
  readonly distTiles: number | null;
  readonly carriers: 1 | 2;
}) {
  const maxTripSec = ledger.self.trips.reduce((m, r) => Math.max(m, r.depositSec), 0);
  const carrierGroups = ([1, 2] as const)
    .filter((idx) => idx <= carriers)
    .map((idx) => ({
      carrierIndex: idx,
      trips: ledger.self.trips.filter((tr) => !tr.isGift && tr.carrierIndex === idx),
    }))
    .filter((g) => g.trips.length > 0);

  return (
    <section className="st-card" aria-label="每趟怎么走">
      <h2>每趟怎么走</h2>
      <p className="st-muted-xs">
        {DIST_LABEL[dist]}（<span className="num nw">{distTiles !== null ? `${fmt2(distTiles)} 格` : '—'}</span>）：
        去程 <span className="num nw">{ledger.self.outboundSec !== null ? `${fmt2(ledger.self.outboundSec)} 秒` : '—'}</span> ·
        带回 <span className="num nw">{ledger.self.returnSec !== null ? `${fmt2(ledger.self.returnSec)} 秒` : '—'}</span> ·
        往返 <span className="num nw">{ledger.self.roundTripSec !== null ? `${fmt2(ledger.self.roundTripSec)} 秒` : '—'}</span>
      </p>

      {carrierGroups.length > 0 && maxTripSec > 0 && (
        <div className="st-relic-bands" aria-label="分人时间带">
          {carrierGroups.map((g) => (
            <div key={g.carrierIndex} className="st-relic-band-row">
              <span className="st-relic-band-label">载体 <span className="num nw">{g.carrierIndex}</span></span>
              <div className="st-relic-band-track">
                {g.trips.map((tr) => {
                  const leftPct = (tr.departSec / maxTripSec) * 100;
                  const outPct = ((tr.pickupSec - tr.departSec) / maxTripSec) * 100;
                  const retPct = ((tr.depositSec - tr.pickupSec) / maxTripSec) * 100;
                  return (
                    <span key={tr.id} className="st-relic-band-trip">
                      <span className="st-relic-seg is-out" style={{ left: `${leftPct}%`, width: `${Math.max(outPct, 1)}%` }} title={`第 ${tr.relicOrder} 件去程`} />
                      <span className="st-relic-seg is-ret" style={{ left: `${leftPct + outPct}%`, width: `${Math.max(retPct, 1)}%` }} title={`第 ${tr.relicOrder} 件带回`}>
                        <span className="st-relic-seg-num num">{tr.relicOrder}</span>
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {ledger.self.trips.length > 0 && (
        <div className="st-table-wrap" tabIndex={0} role="region" aria-label="分人交存明细">
          <table className="st-table st-relic-batch-table">
            <caption>分人交存明细</caption>
            <thead>
              <tr>
                <th scope="col">人 / 件</th>
                <th scope="col">出发</th>
                <th scope="col">拾取</th>
                <th scope="col">交存</th>
              </tr>
            </thead>
            <tbody>
              {ledger.self.trips.map((tr) => (
                <tr key={tr.id}>
                  <th scope="row" className="nw">{tr.isGift ? `赠件 ${tr.relicOrder}` : `载体 ${tr.carrierIndex} · #${tr.relicOrder}`}</th>
                  <td className="num nw">{formatRelicDurationMmSs(tr.departSec)}</td>
                  <td className="num nw">{formatRelicDurationMmSs(tr.pickupSec)}</td>
                  <td className="num nw">{formatRelicDurationMmSs(tr.depositSec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
