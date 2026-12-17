import { civByEn } from '../../data';
import { STOCK_RESOURCES, type MarketPlan, type MarketResult } from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';
import {
  directionName,
  marketCompletionPreview,
  marketFailureView,
  marketFeeSource,
  marketNum,
  marketPlannedLots,
  marketProgressStatus,
  marketSigned,
  planLetter,
  shouldMergeMarketComparison,
} from './marketView';

export function MarketComparison({
  plans,
  results,
  active,
  order,
  onShowDetail,
  onFixPlan,
  onReturnOrder,
}: {
  plans: MarketPlan[];
  results: MarketResult[];
  active: 0 | 1;
  order: number[];
  onShowDetail: (index: 0 | 1) => void;
  onFixPlan: (index: 0 | 1) => void;
  onReturnOrder: (index: 0 | 1, order: number) => void;
}) {
  const merged = shouldMergeMarketComparison(plans, results);
  const visibleIndices = merged ? [active] : order;
  return (
    <section className="market-panel market-compare" aria-labelledby="market-compare-title">
      <div className="market-section-head">
        <h2 id="market-compare-title">方案对照</h2>
        <p>{merged ? '条件相同，改任一案即展开对照。报价含手续费' : '各案独立计算，报价含手续费'}</p>
      </div>
      <div className={`market-comparison${merged ? ' is-merged' : ''}`}>
        {visibleIndices.map((index) => {
          const plan = plans[index]!;
          const result = results[index]!;
          const letter = planLetter(index);
          const status = marketProgressStatus(plan, result);
          const failure = marketFailureView(plan, result);
          const completed = marketCompletionPreview(plan, result);
          const planned = marketPlannedLots(plan);
          const invalid = result.errors.length > 0;
          return (
            <article
              className={
                merged
                  ? 'market-summary is-merged'
                  : `market-summary is-plan-${letter.toLowerCase()}${invalid ? ' is-error' : ''}${active === index ? ' is-active' : ''}`
              }
              key={merged ? 'merged' : letter}
              data-testid={`market-summary-${index}`}
            >
              <div className="market-summary-head">
                <h3 id={`market-summary-${index}`} className="calc-dock-target" tabIndex={-1}>
                  {merged ? 'A、B 相同' : `方案 ${letter}`}
                </h3>
                <div className="market-pills">
                  {(merged || active === index) && <span className="market-editing-pill">{merged ? `正在编辑 ${letter}` : '编辑中'}</span>}
                  <span
                    className={`market-status-pill is-${status === '全部成交' ? 'good' : status === '待修正' ? 'bad' : status === '未添加交易' ? 'neutral' : 'warn'}`}
                    data-testid={`market-status-pill-${index}`}
                  >
                    {status}
                  </span>
                </div>
              </div>
              <p className="market-civ-line">
                {civByEn(plan.civ)?.zh ?? '文明无效'} · 有效费率 <strong className="num nw">{marketNum(Math.round(result.fee * 100))}%</strong> ·{' '}
                {marketFeeSource(plan)}
              </p>
              {invalid ? (
                <div data-market-critical={index}>
                  <p className="market-invalid">待修正，本案暂停计算。</p>
                  <button type="button" className="btn" onClick={() => onFixPlan(index as 0 | 1)}>
                    修正方案 {letter}
                  </button>
                </div>
              ) : (
                <>
                  {plan.orders.length > 0 && (
                    <p className="market-progress" data-testid={`market-progress-${index}`}>
                      已成交 <span className="num nw">{marketNum(result.trades.length)}</span> / <span className="num nw">{marketNum(planned)}</span> 组
                    </p>
                  )}
                  {status === '未添加交易' && (
                    <p className="market-empty" data-market-critical={index}>
                      未添加交易。添加一单一组即可试算。
                    </p>
                  )}
                  {failure && (
                    <div className="market-stop" data-market-critical={index}>
                      <p>
                        <strong>
                          第 <span className="num nw">{failure.order}</span> 单第 <span className="num nw">{failure.lot}</span> 组 ·{' '}
                          {directionName(failure.direction)}
                          {RES_ZH[failure.resource]}
                        </strong>
                      </p>
                      <p>
                        {RES_ZH[failure.missingResource]}需 <span className="num nw">{marketNum(failure.needed)}</span>，现有{' '}
                        <span className="num nw">{marketNum(failure.available)}</span>，缺 <span className="num nw">{marketNum(failure.difference)}</span>。
                      </p>
                      <p>本组及后续未执行。</p>
                      <p>
                        本组报价 <span className="num nw">{marketNum(failure.direction === 'buy' ? failure.quote.buy : failure.quote.sell)} 金</span> ·{' '}
                        {failure.reason}
                      </p>
                      <button type="button" className="market-text-button" onClick={() => onReturnOrder(index as 0 | 1, failure.order)}>
                        回第 {failure.order} 单
                      </button>
                    </div>
                  )}
                  {completed && (
                    <div className="market-next" data-market-critical={index}>
                      <p>
                        <strong>
                          再{directionName(completed.direction)}
                          {RES_ZH[completed.resource]}一组
                        </strong>
                      </p>
                      <p>
                        期末有{' '}
                        <span className="num nw">
                          {marketNum(completed.available)} {completed.direction === 'buy' ? '金' : RES_ZH[completed.resource]}
                        </span>
                      </p>
                      <p>
                        下一组报价 <span className="num nw">{marketNum(completed.direction === 'buy' ? completed.quote.buy : completed.quote.sell)} 金</span> ·{' '}
                        {completed.feasibility}
                      </p>
                    </div>
                  )}
                  <dl className="market-totals">
                    <div>
                      <dt>累计获金</dt>
                      <dd>
                        {' '}
                        <span className="num nw">{marketNum(result.received)}</span>
                      </dd>
                    </div>
                    <div>
                      <dt>累计花金</dt>
                      <dd>
                        {' '}
                        <span className="num nw">{marketNum(result.spent)}</span>
                      </dd>
                    </div>
                    {STOCK_RESOURCES.map((resource) => (
                      <div key={resource}>
                        <dt>{RES_ZH[resource]}净变动</dt>
                        <dd>
                          {' '}
                          <span className="num nw">{marketSigned(result.delta[resource])}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
              <button type="button" className="market-text-button market-detail-link" onClick={() => onShowDetail(index as 0 | 1)}>
                看 {letter} 明细
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
