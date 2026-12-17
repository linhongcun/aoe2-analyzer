import { formatProductionNumber as num } from '../../domain/formatTime';
import { RES_ZH } from '../../domain/ratings';
import type { GatherRes } from '../../domain/realCost';
import type { ProductionSupplyConfig } from '../../domain/productionSupplyTypes';
import { RK, StatIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { FOOD_TASK_LABELS } from './productionSupplyCopy';

export interface InactiveRateItem {
  key: GatherRes;
  income: number;
  baseIncome?: number;
}

export interface InactiveRatesSupplyMeta {
  foodTask: ProductionSupplyConfig['foodTask'];
  khitanPasture: boolean;
  churchAura: readonly GatherRes[];
  churchMul: string;
}

export function ProductionInactiveRates({
  items,
  supplyMeta,
}: {
  items: readonly InactiveRateItem[];
  supplyMeta?: InactiveRatesSupplyMeta;
}) {
  if (!items.length) return null;

  const names = items.map((item) => RES_ZH[item.key]).join('、');

  return (
    <details className="production-rates" data-testid="production-rates">
      <summary className="production-rates-summary">
        <span className="production-rates-label">
          <span className="production-rates-title">无开销资源</span>
          <span className="production-rates-names">{names}</span>
        </span>
        <span className="production-rates-toggle">
          <span className="production-rates-toggle-open">查看单人速率</span>
          <span className="production-rates-toggle-close">收起单人速率</span>
          <Icon name="chevron-down" className="ic production-rates-chevron" />
        </span>
      </summary>
      <ul className="production-rates-list">
        {items.map((item) => {
          const iconKey = RK[item.key];
          const hasAura = Boolean(supplyMeta?.churchAura.includes(item.key));
          const foodTaskLabel =
            supplyMeta && item.key === 'Food' ? (supplyMeta.khitanPasture ? '农田估算' : FOOD_TASK_LABELS[supplyMeta.foodTask]) : null;
          const auraNote = supplyMeta
            ? hasAura
              ? (
                  <>
                    教堂光环 <span className="num nw">×{supplyMeta.churchMul}</span>（原{' '}
                    <span className="num nw">{num(item.baseIncome ?? item.income)} / 分钟</span>）
                  </>
                )
              : supplyMeta.churchAura.length > 0
                ? '未覆盖光环'
                : item.key === 'Food' && supplyMeta.khitanPasture
                  ? '牧场未定量替代'
                  : null
            : null;
          return (
            <li className="production-rate-row" key={item.key} data-testid={'production-rate-' + item.key}>
              <span className="production-rate-res">
                {iconKey && <StatIcon k={iconKey} t="" />}
                <span className="production-rate-name">{RES_ZH[item.key]}</span>
                {foodTaskLabel && <span className="production-rate-task">{foodTaskLabel}</span>}
              </span>
              <span className="production-rate-val">
                <span className="production-rate-income">
                  每村民 <b className="production-number num nw">{num(item.income)} / 分钟</b>
                </span>
                {auraNote && <small className="production-rate-meta">{auraNote}</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
