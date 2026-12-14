import { useState } from 'react';
import { MARKET_DATA, MARKET_RESOURCES, STOCK_RESOURCES, type MarketPlan, type MarketResult } from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';
import { directionName, marketFailureView, marketNum, marketSigned } from './marketView';

const PAGE_SIZE = 25;

export function MarketPlanResult({ plan, result, name, onBackToEdit }: { plan: MarketPlan; result: MarketResult; name: string; onBackToEdit: () => void }) {
  const [page, setPage] = useState(0);
  const failure = marketFailureView(plan, result);
  const pageCount = Math.ceil(result.trades.length / PAGE_SIZE);
  const visibleTrades = result.trades.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const focusTitle = () => {
    requestAnimationFrame(() => document.getElementById('market-result-title')?.focus());
  };
  const changePage = (next: number) => {
    setPage(next);
    focusTitle();
  };

  return (
    <section className="market-panel market-detail" aria-labelledby="market-result-title" data-testid="market-result">
      <div className="market-section-head">
        <h2 id="market-result-title" tabIndex={-1}>
          方案 {name} 的预算明细
        </h2>
        <p>预算估算，游戏实际报价优先</p>
      </div>
      {result.errors.length ? (
        <div className="market-paused">
          <h3>本案暂停计算</h3>
          <p>请先修正方案 {name} 的输入；另一案不受影响。</p>
          <button type="button" className="btn" onClick={onBackToEdit}>
            修正方案 {name}
          </button>
        </div>
      ) : (
        <>
          {failure && (
            <div className="market-stop market-ledger-stop" data-testid="market-failure">
              <strong>
                第 <span className="num nw">{failure.order}</span> 单第 <span className="num nw">{failure.lot}</span> 组未成交，缺{' '}
                <span className="num nw">
                  {marketNum(failure.difference)} {RES_ZH[failure.missingResource]}
                </span>
                。本组及后续未入账。
              </strong>
            </div>
          )}
          <section className="market-detail-section" aria-labelledby="market-final-stock-title">
            <h3 id="market-final-stock-title">期末库存</h3>
            <dl className="market-stock">
              {STOCK_RESOURCES.map((resource) => (
                <div key={resource}>
                  <dt>{RES_ZH[resource]}</dt>
                  <dd>
                    <span className="num nw">{marketNum(result.stock[resource])}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="market-detail-section" aria-labelledby="market-next-quotes-title">
            <h3 id="market-next-quotes-title">下一组报价</h3>
            <div className="market-quotes">
              {MARKET_RESOURCES.map((resource) => (
                <div key={resource}>
                  <h4>{RES_ZH[resource]}</h4>
                  <p>
                    手续费前基价 <strong className="num nw">{marketNum(result.quotes[resource].base)}</strong>
                  </p>
                  <p>
                    买入 <strong className="num nw">{marketNum(result.quotes[resource].buy)} 金</strong> / 卖出{' '}
                    <strong className="num nw">{marketNum(result.quotes[resource].sell)} 金</strong>
                  </p>
                </div>
              ))}
            </div>
            <p className="market-note">
              每组 <span className="num nw">{MARKET_DATA.engine.lot} 资源</span>；报价含手续费。以下为预算模型成交价。
            </p>
          </section>
          <section className="market-detail-section" aria-labelledby="market-ledger-title">
            <h3 id="market-ledger-title">逐组成交明细</h3>
            {!result.trades.length ? (
              <p className="market-empty">暂无成交记录。</p>
            ) : (
              <>
                <table className="market-ledger">
                  <caption>逐组预计收支与库存</caption>
                  <thead>
                    <tr>
                      <th scope="col">单 / 组</th>
                      <th scope="col">交易</th>
                      <th scope="col">黄金变化</th>
                      <th scope="col">成交后库存</th>
                      <th scope="col">新基价与买卖价</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTrades.map((trade) => (
                      <tr key={`${trade.order}-${trade.lot}`} data-testid="market-trade">
                        <td data-label="单 / 组">
                          <span className="num nw">
                            {trade.order} / {trade.lot}
                          </span>
                        </td>
                        <td data-label="交易">
                          {directionName(trade.direction)}{' '}
                          <span className="num nw">
                            {MARKET_DATA.engine.lot} {RES_ZH[trade.resource]}
                          </span>
                        </td>
                        <td data-label="黄金变化">
                          <span className="num nw">{marketSigned(trade.gold)} 金</span>
                        </td>
                        <td data-label="成交后库存">
                          <span className="market-inventory">
                            {STOCK_RESOURCES.map((resource) => (
                              <span key={resource} className="num nw">
                                {RES_ZH[resource]} {marketNum(trade.stock[resource])}
                              </span>
                            ))}
                          </span>
                        </td>
                        <td data-label="新基价与买卖价">
                          <span className="num nw">基价 {marketNum(trade.next.base)}</span>
                          <small>
                            <span className="num nw">
                              买 {marketNum(trade.next.buy)} / 卖 {marketNum(trade.next.sell)}
                            </span>
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {pageCount > 1 && (
                  <nav className="market-pagination" aria-label="交易明细分页">
                    <button className="btn" type="button" disabled={page === 0} onClick={() => changePage(page - 1)}>
                      上一页
                    </button>
                    <span className="num nw">
                      {page + 1} / {pageCount} 页
                    </span>
                    <button className="btn" type="button" disabled={page >= pageCount - 1} onClick={() => changePage(page + 1)}>
                      下一页
                    </button>
                  </nav>
                )}
              </>
            )}
          </section>
          <button type="button" className="market-text-button" onClick={onBackToEdit}>
            返回编辑 {name}
          </button>
        </>
      )}
    </section>
  );
}
