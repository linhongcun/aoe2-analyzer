import { civByEn } from '../../data';
import {
  MARKET_DATA,
  MARKET_LOT_LIMIT,
  MARKET_ORDER_LIMIT,
  MARKET_RESOURCES,
  MARKET_STOCK_LIMIT,
  STOCK_RESOURCES,
  defaultMarketConfig,
  marketErrors,
  marketHasGuilds,
  type MarketOrder,
  type MarketPlan,
} from '../../domain/market';
import { RES_ZH } from '../../domain/ratings';
import { CivPicker } from '../../shared/ui/CivPicker';
import { Icon } from '../../shared/ui/Icon';
import { makeFieldHint } from '../../shared/ui/ToolShell';
import { marketErrorTargetId, marketFeeSource, marketNum, marketTotalOverflowIndex, marketUiError, planKey, planLetter } from './marketView';

function errorHint(id: string, message: string | undefined) {
  return makeFieldHint(id, message ? marketUiError(message) : undefined);
}

export function MarketEditor({
  plan,
  index,
  baseOpen,
  onBaseOpenChange,
  updatePlan,
  onFieldEdit,
  onAddOrder,
  onMoveOrder,
  onDeleteOrder,
  onFirstError,
}: {
  plan: MarketPlan;
  index: 0 | 1;
  baseOpen: boolean;
  onBaseOpenChange: (open: boolean) => void;
  updatePlan: (plan: MarketPlan) => void;
  onFieldEdit: (id: string) => void;
  onAddOrder: () => void;
  onMoveOrder: (orderIndex: number, by: -1 | 1) => void;
  onDeleteOrder: (orderIndex: number) => void;
  onFirstError: () => void;
}) {
  const letter = planLetter(index);
  const key = planKey(index);
  const errors = marketErrors(plan);
  const unique = MARKET_DATA.uniqueFees[plan.civ];
  const overflowIndex = marketTotalOverflowIndex(plan);
  const totalError = errors.find((message) => message.startsWith('每个方案合计最多'));
  const editOrder = (orderIndex: number, patch: Partial<MarketOrder>, fieldId: string) => {
    onFieldEdit(fieldId);
    updatePlan({ ...plan, orders: plan.orders.map((order, i) => (i === orderIndex ? { ...order, ...patch } : order)) });
  };
  const selectedCiv = civByEn(plan.civ);
  const invalidDirection = (order: MarketOrder) => !['buy', 'sell'].includes(order.direction);
  const invalidResource = (order: MarketOrder) => !(MARKET_RESOURCES as readonly string[]).includes(order.resource);

  return (
    <div className="market-editor" data-testid={`market-editor-${letter}`}>
      <section className="market-input-group" aria-labelledby={`market-civ-fee-title-${key}`}>
        <h3 id={`market-civ-fee-title-${key}`}>文明与手续费</h3>
        <div className="market-civ-row">
          <div className="market-civ-field">
            <label htmlFor={`market-civ-${key}`}>文明</label>
            <CivPicker
              id={`market-civ-${key}`}
              label={`${selectedCiv ? `${selectedCiv.zh} ${selectedCiv.en} ` : ''}方案 ${letter} 文明`}
              value={plan.civ}
              emptyText={plan.civ && !civByEn(plan.civ) ? `无效文明：${plan.civ}` : undefined}
              invalid={Boolean(errors.find((message) => message.startsWith('请选择有效文明')))}
              onChange={(civ) => {
                onFieldEdit(`market-civ-${key}`);
                updatePlan({ ...plan, civ, guilds: false, unique: false });
              }}
            />
          </div>
          <p className="market-fee-note">
            有效费率 <strong className="num nw">{marketNum(Math.round(marketFeeForDisplay(plan) * 100))}%</strong> · {marketFeeSource(plan)}
          </p>
        </div>
        <div className="market-tech-row">
          <label className="market-check" htmlFor={`market-guilds-${key}`}>
            <input
              id={`market-guilds-${key}`}
              type="checkbox"
              checked={plan.guilds}
              disabled={!marketHasGuilds(plan.civ) && !plan.guilds}
              {...errorHint(
                `market-error-${key}-guilds`,
                errors.find((message) => message.includes('行会')),
              ).props}
              onChange={(event) => {
                onFieldEdit(`market-guilds-${key}`);
                updatePlan({ ...plan, guilds: event.target.checked });
              }}
            />
            <span>已研究行会{!marketHasGuilds(plan.civ) && '（该文明无此科技）'}</span>
          </label>
          {(unique || plan.unique) && (
            <label className="market-check" htmlFor={`market-unique-${key}`}>
              <input
                id={`market-unique-${key}`}
                type="checkbox"
                checked={plan.unique}
                {...errorHint(
                  `market-error-${key}-unique`,
                  errors.find((message) => message.includes('特色科技')),
                ).props}
                onChange={(event) => {
                  onFieldEdit(`market-unique-${key}`);
                  updatePlan({ ...plan, unique: event.target.checked });
                }}
              />
              <span>已研究{unique?.name ?? '大干道'}</span>
            </label>
          )}
        </div>
        {
          errorHint(
            `market-error-${key}-guilds`,
            errors.find((message) => message.includes('行会')),
          ).hint
        }
        {
          errorHint(
            `market-error-${key}-unique`,
            errors.find((message) => message.includes('特色科技')),
          ).hint
        }
      </section>

      <section className="market-input-group" aria-labelledby={`market-stock-title-${key}`}>
        <h3 id={`market-stock-title-${key}`}>初始库存</h3>
        <div className={`market-stock-fields${Object.values(plan.stock).some((value) => /^\d{7,}$/.test(value)) ? ' is-wide' : ''}`}>
          {STOCK_RESOURCES.map((resource) => {
            const id = `market-stock-${key}-${resource.toLowerCase()}`;
            const error = errorHint(
              `market-error-${key}-stock-${resource.toLowerCase()}`,
              errors.find((message) => message.startsWith(`${RES_ZH[resource]}初始库存须`)),
            );
            return (
              <label key={resource} htmlFor={id}>
                <span>{RES_ZH[resource]}库存</span>
                <input
                  id={id}
                  {...error.props}
                  aria-label={`${RES_ZH[resource]}库存`}
                  inputMode="numeric"
                  type="number"
                  min="0"
                  max={MARKET_STOCK_LIMIT}
                  step="1"
                  value={plan.stock[resource]}
                  onChange={(event) => {
                    onFieldEdit(id);
                    updatePlan({ ...plan, stock: { ...plan.stock, [resource]: event.target.value } });
                  }}
                />
                {error.hint}
              </label>
            );
          })}
        </div>
      </section>

      <details className="market-base" open={baseOpen} onToggle={(event) => onBaseOpenChange((event.currentTarget as HTMLDetailsElement).open)}>
        <summary>手续费前基价</summary>
        <p className="market-note">
          单位为「每 <span className="num nw">{MARKET_DATA.engine.lot} 资源</span>对应的黄金」。初始食物{' '}
          <span className="num nw">{MARKET_DATA.engine.initial.Food}</span>、木材 <span className="num nw">{MARKET_DATA.engine.initial.Wood}</span>、石料{' '}
          <span className="num nw">{MARKET_DATA.engine.initial.Stone}</span>。这里输入不含手续费的基价，不能填游戏面板里的买价或卖价。
        </p>
        <div className="market-base-fields">
          {MARKET_RESOURCES.map((resource) => {
            const id = `market-base-${key}-${resource.toLowerCase()}`;
            const error = errorHint(
              `market-error-${key}-base-${resource.toLowerCase()}`,
              errors.find((message) => message.startsWith(`${RES_ZH[resource]}手续费前基价须`)),
            );
            return (
              <label key={resource} htmlFor={id}>
                <span>{RES_ZH[resource]}基价</span>
                <input
                  id={id}
                  {...error.props}
                  aria-label={`${RES_ZH[resource]}手续费前基价`}
                  inputMode="numeric"
                  type="number"
                  min={MARKET_DATA.engine.minBase}
                  max={MARKET_DATA.engine.maxBase}
                  step="1"
                  value={plan.base[resource]}
                  onChange={(event) => {
                    onFieldEdit(id);
                    updatePlan({ ...plan, base: { ...plan.base, [resource]: event.target.value } });
                  }}
                />
                {error.hint}
              </label>
            );
          })}
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onFieldEdit(`market-base-${key}-food`);
            updatePlan({ ...plan, base: structuredClone(defaultMarketConfig().plans[0]!.base) });
          }}
        >
          恢复本案初始行情
        </button>
      </details>

      <section className="market-input-group" aria-labelledby={`market-orders-title-${key}`}>
        <div className="market-orders-head">
          <div>
            <h3 id={`market-orders-title-${key}`}>交易顺序</h3>
            <p className="market-note">
              每组 <span className="num nw">100 资源</span>，依次成交。每案最多 <span className="num nw">{MARKET_ORDER_LIMIT} 单</span>，共{' '}
              <span className="num nw">{marketNum(MARKET_LOT_LIMIT)} 组</span>。
            </p>
          </div>
          <button id={`market-add-${key}`} className="btn" type="button" disabled={plan.orders.length >= MARKET_ORDER_LIMIT} onClick={onAddOrder}>
            <Icon name="plus" />
            添加交易
          </button>
        </div>
        {!plan.orders.length && <p className="market-empty">未添加交易。添加一单一组即可试算。</p>}
        <ol className="market-orders">
          {plan.orders.map((order, orderIndex) => {
            const number = orderIndex + 1;
            const directionId = `market-order-${key}-${number}-direction`;
            const resourceId = `market-order-${key}-${number}-resource`;
            const lotsId = `market-order-${key}-${number}-lots`;
            const ownError = errors.find((message) => message.startsWith(`第 ${number} 项数量须`));
            const overflowError = overflowIndex === orderIndex && !ownError ? totalError : undefined;
            const lotsError = errorHint(`market-error-${key}-order-${number}-lots`, ownError ?? overflowError);
            const directionError = errors.find((message) => message.startsWith(`第 ${number} 项交易方向或资源无效`));
            const directionHint = errorHint(`market-error-${key}-order-${number}-direction`, directionError);
            return (
              <li key={orderIndex} data-testid="market-order">
                <h4>
                  第 <span className="num nw">{number}</span> 单
                </h4>
                <div className="market-order-fields">
                  <label htmlFor={directionId}>
                    <span>方向</span>
                    <select
                      id={directionId}
                      aria-label={`第 ${number} 单方向`}
                      value={order.direction}
                      {...directionHint.props}
                      onChange={(event) => editOrder(orderIndex, { direction: event.target.value as MarketOrder['direction'] }, directionId)}
                    >
                      {invalidDirection(order) && <option value={order.direction}>无效方向：{order.direction}</option>}
                      <option value="sell">卖出</option>
                      <option value="buy">买入</option>
                    </select>
                  </label>
                  <label htmlFor={resourceId}>
                    <span>资源</span>
                    <select
                      id={resourceId}
                      aria-label={`第 ${number} 单资源`}
                      value={order.resource}
                      onChange={(event) => editOrder(orderIndex, { resource: event.target.value as MarketOrder['resource'] }, resourceId)}
                    >
                      {invalidResource(order) && <option value={order.resource}>无效资源：{order.resource}</option>}
                      {MARKET_RESOURCES.map((resource) => (
                        <option key={resource} value={resource}>
                          {RES_ZH[resource]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label htmlFor={lotsId}>
                    <span>组数</span>
                    <input
                      id={lotsId}
                      {...lotsError.props}
                      aria-label={`第 ${number} 单组数`}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max={MARKET_LOT_LIMIT}
                      step="1"
                      value={order.lots}
                      onChange={(event) => editOrder(orderIndex, { lots: event.target.value }, lotsId)}
                    />
                    {lotsError.hint}
                  </label>
                </div>
                {directionHint.hint}
                <div className="market-order-actions">
                  <button
                    type="button"
                    className="btn"
                    id={`market-order-${key}-${number}-up`}
                    aria-label={`上移第 ${number} 单`}
                    disabled={orderIndex === 0}
                    onClick={() => onMoveOrder(orderIndex, -1)}
                  >
                    <Icon name="arrow-up" />
                    上移
                  </button>
                  <button
                    type="button"
                    className="btn"
                    id={`market-order-${key}-${number}-down`}
                    aria-label={`下移第 ${number} 单`}
                    disabled={orderIndex === plan.orders.length - 1}
                    onClick={() => onMoveOrder(orderIndex, 1)}
                  >
                    <Icon name="arrow-down" />
                    下移
                  </button>
                  <button
                    type="button"
                    className="btn"
                    id={`market-order-${key}-${number}-delete`}
                    aria-label={`删除第 ${number} 单`}
                    onClick={() => onDeleteOrder(orderIndex)}
                  >
                    <Icon name="x" />
                    删除
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {!!errors.length && (
        <div role="alert" className="market-error" data-testid={`market-errors-${index}`}>
          <strong>本案暂停计算</strong>
          <p>保留当前输入，修正后自动恢复；另一案不受影响。</p>
          <button type="button" className="btn" onClick={onFirstError}>
            去首个错误
          </button>
          <ul>
            {errors.map((message) => (
              <li key={message} data-target={marketErrorTargetId(message, index, plan)}>
                {marketUiError(message)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function marketFeeForDisplay(plan: MarketPlan): number {
  if (MARKET_DATA.civFees[plan.civ]) return MARKET_DATA.civFees[plan.civ]!.fee;
  if (plan.unique && MARKET_DATA.uniqueFees[plan.civ]) return MARKET_DATA.uniqueFees[plan.civ]!.fee;
  return plan.guilds && marketHasGuilds(plan.civ) ? MARKET_DATA.guilds.fee : MARKET_DATA.baseFee;
}
