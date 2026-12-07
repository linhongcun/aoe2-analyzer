import { useState } from 'react';
import { MARKET_DATA, MARKET_RESOURCES, STOCK_RESOURCES, type MarketResult } from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';

const number = (value: number) => value.toLocaleString('zh-CN');
const signed = (value: number) => (value > 0 ? '+' : '') + number(value);
const PAGE_SIZE = 25;

export function MarketPlanResult({ result, name }: { result: MarketResult; name: string }) {
  const [page, setPage] = useState(0);
  if (result.errors.length) return null;
  const failure = result.failure,
    pageCount = Math.ceil(result.trades.length / PAGE_SIZE);
  return (
    <section className="market-panel ds-panel" aria-labelledby="market-result-title" data-testid="market-result">
      <h2 id="market-result-title">方案 {name} 的预算明细</h2>
      {failure && (
        <div role="alert" className="market-error" data-testid="market-failure">
          <strong>
            第 {failure.order} 项的第 {failure.lot} 笔无法成交
          </strong>
          <p>
            {RES_ZH[failure.resource]}需要 <span className="market-number">{number(failure.needed)}</span>，现有{' '}
            <span className="market-number">{number(failure.available)}</span>，缺少{' '}
            <span className="market-number">{number(failure.needed - failure.available)}</span>。本笔及后续操作已停止预算推演，以下仅显示此前可执行部分。
          </p>
        </div>
      )}
      <h3>预计库存</h3>
      <dl className="market-stock">
        {STOCK_RESOURCES.map((resource) => (
          <div key={resource}>
            <dt>{RES_ZH[resource]}</dt>
            <dd>{number(result.stock[resource])}</dd>
          </div>
        ))}
      </dl>
      <h3>下一笔报价（估算）</h3>
      <div className="market-quotes ds-grid-2">
        {MARKET_RESOURCES.map((resource) => (
          <div key={resource}>
            <h4>{RES_ZH[resource]}</h4>
            <p>
              手续费前基价 <strong className="market-number">{number(result.quotes[resource].base)}</strong>
            </p>
            <p>
              买入 <strong className="market-number">{number(result.quotes[resource].buy)} 金</strong> / 卖出{' '}
              <strong className="market-number">{number(result.quotes[resource].sell)} 金</strong>
            </p>
          </div>
        ))}
      </div>
      <p className="note">每笔 {MARKET_DATA.engine.lot} 资源；报价含手续费。以下为预算模型成交价。</p>
      {!result.trades.length ? (
        <p>暂无可执行交易。</p>
      ) : (
        <>
          <table className="market-ledger">
            <caption>逐笔预计收支与库存</caption>
            <thead>
              <tr>
                <th scope="col">操作 / 笔</th>
                <th scope="col">交易</th>
                <th scope="col">黄金变化</th>
                <th scope="col">预计库存</th>
                <th scope="col">该资源下一笔报价</th>
              </tr>
            </thead>
            <tbody>
              {result.trades.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((trade, i) => (
                <tr key={i}>
                  <td data-label="操作 / 笔">
                    {trade.order} / {trade.lot}
                  </td>
                  <td data-label="交易">
                    {trade.direction === 'buy' ? '买入' : '卖出'}
                    {MARKET_DATA.engine.lot}
                    {RES_ZH[trade.resource]}
                  </td>
                  <td data-label="黄金变化">{signed(trade.gold)}</td>
                  <td data-label="预计库存">
                    <span className="market-inventory ds-wrap">
                      {STOCK_RESOURCES.map((resource) => (
                        <span key={resource}>
                          {RES_ZH[resource]} {number(trade.stock[resource])}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td data-label="下一笔报价">
                    <span>
                      买 {number(trade.next.buy)} / 卖 {number(trade.next.sell)}
                    </span>
                    <small>基价 {number(trade.next.base)}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pageCount > 1 && (
            <nav className="market-pagination ds-row" aria-label="交易明细分页">
              <button className="btn" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                上一页
              </button>
              <span className="market-number">
                {page + 1} / {pageCount} 页
              </span>
              <button className="btn" type="button" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)}>
                下一页
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
