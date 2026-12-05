/** 市场策略配置小卡：4 档单选、实时费率胶囊、自动补建市场提示与最多 4 项/10 手自定义批次（issue 1846）。 */
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { resolveSimMarketFee } from '../../../domain/buildSimMarket';
import type {
  CustomMarketGoal,
  CustomMarketOrder,
  MarketStrategy,
  MarketTradeTiming,
} from '../../../domain/customBuildPlanner';
import type { MarketDraftLimitCheck } from './customBuildCodecAdvanced';

const TIMINGS: { id: MarketTradeTiming; zh: string }[] = [
  { id: 'feudal-market', zh: '封建市场建成后' },
  { id: 'castle-research', zh: '升城途中' },
  { id: 'castle-arrival', zh: '城堡到达后' },
];
const DIRECTIONS: { id: 'buy' | 'sell'; zh: string }[] = [
  { id: 'buy', zh: '买入' },
  { id: 'sell', zh: '卖出' },
];
const RESOURCES: { id: 'Stone' | 'Food' | 'Wood'; zh: string }[] = [
  { id: 'Stone', zh: '石料' },
  { id: 'Food', zh: '食物' },
  { id: 'Wood', zh: '木材' },
];

function feePillText(civ: string, ecoTechs: readonly number[], targetAge: 2 | 3 | 4): string {
  const done = new Set<number>();
  if (ecoTechs.includes(15) || (civ === 'Muisca' && targetAge >= 4)) done.add(15);
  if (ecoTechs.includes(506)) done.add(506);
  const fee = resolveSimMarketFee(civ, done);
  const pct = `${Math.round(fee * 100)}%`;
  if (civ === 'Saracens') return `萨拉森手续费 ${pct}`;
  if (civ === 'Hindustanis' && done.has(506)) return `大干道手续费 ${pct}`;
  if (done.has(15)) return `行会手续费 ${pct}`;
  return `通用手续费 ${pct}`;
}

export function MarketStrategyCard({
  civ,
  targetAge,
  ecoTechs,
  hasCastleGoal,
  market,
  limitCheck,
  onChange,
}: {
  civ: string;
  targetAge: 2 | 3 | 4;
  ecoTechs: readonly number[];
  hasCastleGoal: boolean;
  market: CustomMarketGoal;
  limitCheck: MarketDraftLimitCheck;
  onChange: (next: CustomMarketGoal) => void;
}) {
  const canBuyStone = hasCastleGoal;
  const canSellStone = targetAge >= 3 && !hasCastleGoal;
  const orders = market.orders ?? [];
  const feeText = feePillText(civ, ecoTechs, targetAge);

  const pickStrategy = (strategy: MarketStrategy) => {
    if (strategy === 'none') {
      onChange({ strategy: 'none' });
      return;
    }
    if (strategy === 'buy-stone-castle') {
      onChange({ strategy: 'buy-stone-castle', buyStoneLots: market.buyStoneLots ?? 2 });
      return;
    }
    if (strategy === 'sell-stone-fast-castle') {
      onChange({ strategy: 'sell-stone-fast-castle', sellStoneLots: market.sellStoneLots ?? 2, buyFoodLots: market.buyFoodLots ?? 0 });
      return;
    }
    const baseOrders: CustomMarketOrder[] = orders.length
      ? orders.map((o) => ({ ...o }))
      : [{ timing: 'feudal-market', resource: 'Stone', direction: 'sell', lots: 1 }];
    onChange({ strategy: 'custom', orders: baseOrders });
  };

  const updateOrder = (index: number, patch: Partial<CustomMarketOrder>) => {
    const next = orders.map((o, i) => (i === index ? { ...o, ...patch } : o));
    onChange({ strategy: 'custom', orders: next });
  };

  const addOrder = () => {
    if (orders.length >= 4 || limitCheck.totalLots >= 10) return;
    const timing: MarketTradeTiming = targetAge === 2 ? 'feudal-market' : orders.length === 0 ? 'feudal-market' : 'castle-research';
    onChange({
      strategy: 'custom',
      orders: [...orders, { timing, resource: 'Food', direction: 'buy', lots: 1 }],
    });
  };

  const removeOrder = (index: number) => {
    const next = orders.filter((_, i) => i !== index);
    onChange(next.length ? { strategy: 'custom', orders: next } : { strategy: 'none' });
  };

  const strategyCards: { id: MarketStrategy; title: string; desc: string; disabled: boolean; disabledHint?: string }[] = [
    { id: 'none', title: '不使用市场', desc: '纯采集推进，不安排市场交易', disabled: false },
    {
      id: 'buy-stone-castle',
      title: '用金买石拍堡',
      desc: '按拍堡石料缺口买 1–3 手石并转采金',
      disabled: !canBuyStone,
      disabledHint: '落地目标包含城堡或营垒时可用',
    },
    {
      id: 'sell-stone-fast-castle',
      title: '卖初始石抢升城',
      desc: '封建卖 1–2 手石提速，卖出后不可再用于拍堡',
      disabled: !canSellStone,
      disabledHint: '需目标城堡或帝王且不保留初始石拍堡',
    },
    { id: 'custom', title: '自定义买卖批次', desc: '最多 4 项，全方案合计 ≤ 10 手', disabled: false },
  ];

  const visibleTimings = targetAge === 2 ? TIMINGS.filter((t) => t.id === 'feudal-market') : TIMINGS;
  const errId = 'cbo-mkt-limit-err';

  return (
    <section className="cbo-card cbo-mkt-card" aria-labelledby="cbo-mkt-title">
      <div className="cbo-card-head">
        <Icon name="store" />
        <h3 id="cbo-mkt-title">市场策略</h3>
        <span className="cbo-pill num nw">{feeText}</span>
      </div>
      <p className="note">
        与市场预算页同源逐笔报价（食 <span className="num nw">115</span> / 木 <span className="num nw">100</span> / 石{' '}
        <span className="num nw">130</span>，每手 <span className="num nw">100</span>，买 <span className="num nw">+2</span> / 卖{' '}
        <span className="num nw">-2</span>）。
      </p>

      <div className="cbo-mkt-grid" role="radiogroup" aria-label="市场策略" onKeyDown={radioKeyboard}>
        {strategyCards.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={market.strategy === opt.id}
            disabled={opt.disabled}
            className={`cbo-mkt-opt${market.strategy === opt.id ? ' is-on' : ''}`}
            onClick={() => pickStrategy(opt.id)}
          >
            <strong>{opt.title}</strong>
            <span>{opt.disabled && opt.disabledHint ? opt.disabledHint : opt.desc}</span>
          </button>
        ))}
      </div>

      {market.strategy !== 'none' && (
        <div className="cbo-mkt-status" role="status">
          <Icon name="info" />
          <div>
            <strong>已自动补建市场并锁定成交前置</strong>
            <p>
              已自动安排建造市场（<span className="num nw">175 木</span>，萨拉森 <span className="num nw">75 木</span> /{' '}
              <span className="num nw">60 秒</span>，共用升城建筑前置）。交易须在市场完工后执行；遇市场在建自动等待前置，余额不足则当手即停。
            </p>
          </div>
        </div>
      )}

      {market.strategy === 'buy-stone-castle' && (
        <div className="cbo-mkt-sub">
          <span className="cbo-label">买石手数</span>
          <span className="cbo-stepper" data-label="买石手数">
            <button
              type="button"
              aria-label="买石手数减少"
              disabled={(market.buyStoneLots ?? 2) <= 1}
              onClick={() => onChange({ ...market, buyStoneLots: Math.max(1, (market.buyStoneLots ?? 2) - 1) as 1 | 2 | 3 })}
            >
              <Icon name="minus" />
            </button>
            <span className="num nw">{market.buyStoneLots ?? 2} 手</span>
            <button
              type="button"
              aria-label="买石手数增加"
              disabled={(market.buyStoneLots ?? 2) >= 3}
              onClick={() => onChange({ ...market, buyStoneLots: Math.min(3, (market.buyStoneLots ?? 2) + 1) as 1 | 2 | 3 })}
            >
              <Icon name="plus" />
            </button>
          </span>
        </div>
      )}

      {market.strategy === 'sell-stone-fast-castle' && (
        <div className="cbo-mkt-sub">
          <div className="cbo-mkt-sub-pair">
            <span className="cbo-label">卖出石料</span>
            <span className="cbo-stepper" data-label="卖出石料手数">
              <button
                type="button"
                aria-label="卖出石料手数减少"
                disabled={(market.sellStoneLots ?? 2) <= 1}
                onClick={() => onChange({ ...market, sellStoneLots: 1 })}
              >
                <Icon name="minus" />
              </button>
              <span className="num nw">{market.sellStoneLots ?? 2} 手</span>
              <button
                type="button"
                aria-label="卖出石料手数增加"
                disabled={(market.sellStoneLots ?? 2) >= 2}
                onClick={() => onChange({ ...market, sellStoneLots: 2 })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
          <div className="cbo-mkt-sub-pair">
            <span className="cbo-label">补买食物</span>
            <span className="cbo-stepper" data-label="补买食物手数">
              <button
                type="button"
                aria-label="补买食物手数减少"
                disabled={(market.buyFoodLots ?? 0) <= 0}
                onClick={() => onChange({ ...market, buyFoodLots: Math.max(0, (market.buyFoodLots ?? 0) - 1) as 0 | 1 | 2 })}
              >
                <Icon name="minus" />
              </button>
              <span className="num nw">{market.buyFoodLots ?? 0} 手</span>
              <button
                type="button"
                aria-label="补买食物手数增加"
                disabled={(market.buyFoodLots ?? 0) >= 2}
                onClick={() => onChange({ ...market, buyFoodLots: Math.min(2, (market.buyFoodLots ?? 0) + 1) as 0 | 1 | 2 })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
        </div>
      )}

      {market.strategy === 'custom' && (
        <div className="cbo-mkt-orders">
          {orders.map((order, idx) => (
            <div className={`cbo-mkt-row${limitCheck.invalid ? ' is-bad' : ''}`} key={idx}>
              <select
                className="cbo-mkt-timing"
                aria-label={`交易批次 ${idx + 1} 时机`}
                value={order.timing}
                aria-invalid={limitCheck.invalid ? true : undefined}
                aria-describedby={limitCheck.invalid ? errId : undefined}
                onChange={(e) => updateOrder(idx, { timing: e.target.value as MarketTradeTiming })}
              >
                {visibleTimings.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.zh}
                  </option>
                ))}
              </select>
              <select
                aria-label={`交易批次 ${idx + 1} 方向`}
                value={order.direction}
                onChange={(e) => updateOrder(idx, { direction: e.target.value as 'buy' | 'sell' })}
              >
                {DIRECTIONS.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.zh}
                  </option>
                ))}
              </select>
              <select
                aria-label={`交易批次 ${idx + 1} 资源`}
                value={order.resource}
                onChange={(e) => updateOrder(idx, { resource: e.target.value as 'Stone' | 'Food' | 'Wood' })}
              >
                {RESOURCES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.zh}
                  </option>
                ))}
              </select>
              <span className="cbo-stepper" data-label={`交易批次 ${idx + 1} 手数`}>
                <button
                  type="button"
                  aria-label={`交易批次 ${idx + 1} 手数减少`}
                  disabled={order.lots <= 1}
                  aria-invalid={limitCheck.invalid ? true : undefined}
                  aria-describedby={limitCheck.invalid ? errId : undefined}
                  onClick={() => updateOrder(idx, { lots: Math.max(1, order.lots - 1) })}
                >
                  <Icon name="minus" />
                </button>
                <span className="num nw">{order.lots} 手</span>
                <button
                  type="button"
                  aria-label={`交易批次 ${idx + 1} 手数增加`}
                  disabled={order.lots >= 5}
                  aria-invalid={limitCheck.invalid ? true : undefined}
                  aria-describedby={limitCheck.invalid ? errId : undefined}
                  onClick={() => updateOrder(idx, { lots: Math.min(5, order.lots + 1) })}
                >
                  <Icon name="plus" />
                </button>
              </span>
              <button
                type="button"
                className="cbo-icon-btn"
                aria-label={`删除交易批次 ${idx + 1}`}
                onClick={() => removeOrder(idx)}
              >
                <Icon name="x" />
              </button>
            </div>
          ))}
          {limitCheck.invalid && limitCheck.inlineError && (
            <p id={errId} className="cbo-inline-error">
              {limitCheck.inlineError}
            </p>
          )}
          <div className="cbo-mkt-foot">
            <span className="cbo-pill num nw">
              已配 {limitCheck.itemCount}/4 项 · 合计 {limitCheck.totalLots}/10 手
            </span>
            <button
              type="button"
              className="cbo-add"
              disabled={limitCheck.itemCount >= 4 || limitCheck.totalLots >= 10}
              onClick={addOrder}
            >
              <Icon name="plus" /> 添加交易批次
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
