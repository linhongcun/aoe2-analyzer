/** 市场本单成交结果对照卡（issue 2626）：主卡显式展示期末 stock.Gold，追加区统一置后。 */
import { civByEn } from '../../data';
import { STOCK_RESOURCES, type MarketPlan, type MarketResult } from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';
import {
  directionName,
  marketCompletionPreview,
  marketFailureView,
  marketFeeSource,
  marketGuildsSavingSummary,
  marketNum,
  marketPlannedLots,
  marketProgressStatus,
  marketSigned,
  planLetter,
  shouldMergeMarketComparison,
} from './marketView';
import { MarketNextCompare } from './MarketNext';

const missingUnitLabel = (resource: keyof typeof RES_ZH) => (resource === 'Gold' ? '金' : RES_ZH[resource]);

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
  const savingSummary = merged ? null : marketGuildsSavingSummary(plans, results);

  const nextEntries = visibleIndices.flatMap((index) => {
    const preview = marketCompletionPreview(plans[index]!, results[index]!);
    return preview ? [{ index, preview, editing: active === index }] : [];
  });
  const nextHeading = merged || nextEntries.length === 2
    ? '全部成交后 · 追加下一组试算'
    : nextEntries.length === 1
      ? `方案 ${planLetter(nextEntries[0]!.index)} 已全部成交 · 追加下一组试算`
      : '';

  return (
    <section className="market-panel market-compare" aria-labelledby="market-compare-title">
      <div className="market-section-head">
        <h2 id="market-compare-title" className="calc-dock-target" tabIndex={-1}>本单成交结果</h2>
        <p>{merged ? '两案条件相同，只显示一份结果。修改任一案即可重新对照。' : '各案独立计算，报价含手续费'}</p>
      </div>
      {savingSummary && (
        <p className="market-saving-summary" data-testid="market-saving-summary">
          {savingSummary}
        </p>
      )}
      <div className={`market-comparison${merged ? ' is-merged' : ''}`}>
        {visibleIndices.map((index) => {
          const plan = plans[index]!;
          const result = results[index]!;
          const letter = planLetter(index);
          const status = marketProgressStatus(plan, result);
          const failure = marketFailureView(plan, result);
          const planned = marketPlannedLots(plan);
          const invalid = result.errors.length > 0;
          const isCompleted = status === '全部成交';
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
                <div className="market-summary-title-group">
                  <h3 id={`market-summary-${index}`} className="calc-dock-target" tabIndex={-1}>
                    {merged ? 'A、B 相同' : `方案 ${letter}`}
                  </h3>
                  <div className="market-pills">
                    {(merged || active === index) && (
                      <span className="market-editing-pill">{merged ? `正在编辑 ${letter}` : '编辑中'}</span>
                    )}
                    {status !== '全部成交' && (
                      <span
                        className={`market-status-pill is-${status === '待修正' ? 'bad' : status === '未添加交易' ? 'neutral' : 'warn'}`}
                        data-testid={`market-status-pill-${index}`}
                      >
                        {status}
                      </span>
                    )}
                  </div>
                </div>
                {!invalid && (
                  <p className="market-head-balance">
                    <span className="market-head-balance-label">期末余金</span>
                    <strong className="num nw" data-testid={`market-gold-balance-${index}`}>{marketNum(result.stock.Gold)} 金</strong>
                  </p>
                )}
              </div>
              <p className="market-civ-line">
                {civByEn(plan.civ)?.zh ?? '文明无效'} · 有效费率 <strong className="num nw">{marketNum(Math.round(result.fee * 100))}%</strong> ·{' '}
                {marketFeeSource(plan)}
              </p>
              {invalid ? (
                <div data-market-critical={index}>
                  <p className="market-invalid">待修正，本案暂停计算。</p>
                  <button type="button" className="btn btn-secondary" onClick={() => onFixPlan(index as 0 | 1)}>
                    修正方案 {letter}
                  </button>
                </div>
              ) : (
                <>
                  {plan.orders.length > 0 && (
                    <p
                      className="market-progress"
                      data-testid={`market-progress-${index}`}
                      data-market-critical={isCompleted ? index : undefined}
                    >
                      已成交 <span className="num nw">{marketNum(result.trades.length)}</span> / <span className="num nw">{marketNum(planned)}</span> 组
                      {isCompleted && (
                        <>
                          {' · '}
                          <span className="market-progress-status" data-testid={`market-status-pill-${index}`}>全部成交</span>
                        </>
                      )}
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
                          本单第 <span className="num nw">{failure.order}</span> 单第 <span className="num nw">{failure.lot}</span> 组中断 · 缺{' '}
                          <span className="num nw">{marketNum(failure.difference)} {missingUnitLabel(failure.missingResource)}</span>
                        </strong>
                      </p>
                      <p>
                        {directionName(failure.direction)}
                        {RES_ZH[failure.resource]}需 <span className="num nw">{marketNum(failure.needed)}</span>{' '}
                        {missingUnitLabel(failure.missingResource)}，现有{' '}
                        <span className="num nw">{marketNum(failure.available)}</span> {missingUnitLabel(failure.missingResource)}。
                        本组及后续未执行。
                      </p>
                      <button type="button" className="market-text-button" onClick={() => onReturnOrder(index as 0 | 1, failure.order)}>
                        回第 {failure.order} 单
                      </button>
                    </div>
                  )}
                  <dl className="market-totals">
                    <div><dt>累计获金</dt><dd><span className="num nw">{marketNum(result.received)}</span></dd></div>
                    <div><dt>累计花金</dt><dd><span className="num nw">{marketNum(result.spent)}</span></dd></div>
                    {STOCK_RESOURCES.map((resource) => (
                      <div key={resource}><dt>{RES_ZH[resource]}净变动</dt><dd><span className="num nw">{marketSigned(result.delta[resource])}</span></dd></div>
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
        {nextEntries.length > 0 && <MarketNextCompare entries={nextEntries} heading={nextHeading} />}
      </div>
    </section>
  );
}
