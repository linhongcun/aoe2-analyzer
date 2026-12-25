/** 市场策略 3 选预设控件（不用市场 / 卖石抢升城 / 买石拍堡，issue 1846 / issue 2004）。 */
import { Icon } from '../../../shared/ui/Icon';
import { radioKeyboard } from '../../../shared/ui/radioKeyboard';
import { resolveSimMarketFee } from '../../../domain/buildSimMarket';
import type { CustomMarketGoal } from '../../../domain/customBuildPlanner';

type PresetMarketStrategy = 'none' | 'sell-stone-fast-castle' | 'buy-stone-castle';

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
  onChange,
  showArenaCastleHint = false,
  onPickBuyStone2,
}: {
  civ: string;
  targetAge: 2 | 3 | 4;
  ecoTechs: readonly number[];
  hasCastleGoal: boolean;
  market: CustomMarketGoal;
  onChange: (next: CustomMarketGoal) => void;
  showArenaCastleHint?: boolean;
  onPickBuyStone2?: () => void;
}) {
  const canBuyStone = hasCastleGoal;
  const canSellStone = targetAge >= 3 && !hasCastleGoal;
  const feeText = feePillText(civ, ecoTechs, targetAge);
  const activeStrategy: PresetMarketStrategy =
    market.strategy === 'buy-stone-castle' || market.strategy === 'sell-stone-fast-castle' ? market.strategy : 'none';

  const pickStrategy = (strategy: PresetMarketStrategy) => {
    if (strategy === 'none') {
      onChange({ strategy: 'none' });
      return;
    }
    if (strategy === 'buy-stone-castle') {
      onChange({ strategy: 'buy-stone-castle', buyStoneLots: market.buyStoneLots ?? 2 });
      return;
    }
    onChange({
      strategy: 'sell-stone-fast-castle',
      sellStoneLots: market.sellStoneLots ?? 2,
      buyFoodLots: market.buyFoodLots ?? 0,
    });
  };

  const strategyCards: { id: PresetMarketStrategy; title: string; desc: string; disabled: boolean; disabledHint?: string }[] = [
    { id: 'none', title: '不用市场', desc: '纯采集推进，不安排市场交易', disabled: false },
    {
      id: 'sell-stone-fast-castle',
      title: '卖石抢升城',
      desc: '封建卖 1–2 手石提速，不保留初始石拍堡',
      disabled: !canSellStone,
      disabledHint: '需目标城堡/帝王且无城堡目标',
    },
    {
      id: 'buy-stone-castle',
      title: '买石拍堡',
      desc: '按拍堡石料缺口买 1–3 手石并转采金',
      disabled: !canBuyStone,
      disabledHint: '目标含城堡或营垒时可用',
    },
  ];

  return (
    <section className="cbo-card cbo-mkt-card" aria-labelledby="cbo-mkt-title">
      <div className="cbo-card-head ds-row-wrap">
        <Icon name="store" />
        <h4 id="cbo-mkt-title">市场策略</h4>
        <span className="sbx-pill num nw">{feeText}</span>
      </div>

      <div className="cbo-mkt-grid" role="radiogroup" aria-label="市场策略" onKeyDown={radioKeyboard}>
        {strategyCards.map((opt) => {
          const checked = activeStrategy === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              disabled={opt.disabled}
              className={`ds-surface cbo-mkt-opt${checked ? ' is-on' : ''}`}
              onClick={() => pickStrategy(opt.id)}
            >
              <strong>{opt.title}</strong>
              <span>{opt.disabled && opt.disabledHint ? opt.disabledHint : opt.desc}</span>
            </button>
          );
        })}
      </div>

      {showArenaCastleHint && activeStrategy === 'none' && (
        <div className="sbx-mkt-arena-hint" data-testid="sbx-mkt-arena-hint">
          <span>竞技场拍堡，可按当前文明比较纯挖石与买石 <span className="num nw">2 手</span>的落堡时间。</span>
          <button
            type="button"
            className="sbx-compare-btn"
            data-testid="sbx-mkt-pick-buy2"
            onClick={() => (onPickBuyStone2 ? onPickBuyStone2() : onChange({ strategy: 'buy-stone-castle', buyStoneLots: 2 }))}
          >
            切至买石 <span className="num nw">2 手</span>
          </button>
        </div>
      )}

      {activeStrategy !== 'none' && (
        <div className="cbo-mkt-status ds-row" role="status">
          <Icon name="info" />
          <p>
            已自动安排补建市场（<span className="num nw">175 木</span>，萨拉森 <span className="num nw">75 木</span>），交易在市场完工后逐笔执行。
          </p>
        </div>
      )}

      {activeStrategy === 'buy-stone-castle' && (
        <div className="cbo-mkt-sub ds-row-wrap">
          <span className="cbo-label ds-muted-xs">买石手数</span>
          <span className="cbo-stepper ds-surface" data-label="买石手数">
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

      {activeStrategy === 'sell-stone-fast-castle' && (
        <div className="cbo-mkt-sub ds-row-wrap">
          <div className="cbo-mkt-sub-pair ds-row">
            <span className="cbo-label ds-muted-xs">卖出石料</span>
            <span className="cbo-stepper ds-surface" data-label="卖出石料手数">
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
          <div className="cbo-mkt-sub-pair ds-row">
            <span className="cbo-label ds-muted-xs">补买食物</span>
            <span className="cbo-stepper ds-surface" data-label="补买食物手数">
              <button
                type="button"
                aria-label="补买食物手数减少"
                disabled={(market.buyFoodLots ?? 0) <= 0}
                onClick={() => onChange({ ...market, buyFoodLots: 0 })}
              >
                <Icon name="minus" />
              </button>
              <span className="num nw">{market.buyFoodLots ?? 0} 手</span>
              <button
                type="button"
                aria-label="补买食物手数增加"
                disabled={(market.buyFoodLots ?? 0) >= 1}
                onClick={() => onChange({ ...market, buyFoodLots: 1 })}
              >
                <Icon name="plus" />
              </button>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
