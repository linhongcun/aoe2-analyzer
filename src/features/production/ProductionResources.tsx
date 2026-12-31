import { Fragment, type ReactNode } from 'react';
import { formatProductionNumber } from '../../domain/formatTime';
import { PRODUCTION_RES, type ProductionLine, type ProductionResult } from '../../domain/production';
import type { ProductionSupplyConfig, SupplyByproductItem } from '../../domain/productionSupplyTypes';
import { RES_ZH } from '../../domain/ratings';
import type { GatherRes } from '../../domain/realCost';
import { CostView, RK, StatIcon } from '../../shared/ui/art';
import { Icon } from '../../shared/ui/Icon';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { renderNumText } from '../../shared/ui/ToolShell';
import { partitionProductionResources } from './productionResourceGroups';
import { FOOD_TASK_LABELS } from './productionSupplyCopy';

export { formatProductionNumber };

const APPLIED_NUM_RE = /(×\d+(?:\.\d+)?|[+\u2212-]\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)*%)/g;
const COMPARE_NUM_RE = /(\d+(?:[.,–-]\d+)*(?:\s*(?:%|秒|个|座|食物|黄金|木材|石料))?)/g;

export function AppliedText({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((item, idx) => (
        <Fragment key={`${idx}-${item}`}>
          {idx > 0 && '；'}
          {renderNumText(item, APPLIED_NUM_RE)}
        </Fragment>
      ))}
    </>
  );
}

export function CompareNumberText({ text }: { text: string }) {
  return <ProductionWarningText text={text} renderPlain={(seg) => renderNumText(seg, COMPARE_NUM_RE)} />;
}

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

export function ProductionInactiveRates({ items, supplyMeta }: { items: readonly InactiveRateItem[]; supplyMeta?: InactiveRatesSupplyMeta }) {
  if (!items.length) return null;
  return (
    <details className="production-rates" data-testid="production-rates">
      <summary className="production-rates-summary">
        <span className="production-rates-label">
          <span className="production-rates-title">无开销资源</span>
          <span className="production-rates-names">{items.map((item) => RES_ZH[item.key]).join('、')}</span>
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
          const auraNote = !supplyMeta
            ? null
            : hasAura
              ? <>教堂光环 <span className="num nw">×{supplyMeta.churchMul}</span>（原 <span className="num nw">{formatProductionNumber(item.baseIncome ?? item.income)} / 分钟</span>）</>
              : supplyMeta.churchAura.length > 0
                ? '未覆盖光环'
                : item.key === 'Food' && supplyMeta.khitanPasture
                  ? '牧场未定量替代'
                  : null;
          return (
            <li className="production-rate-row" key={item.key} data-testid={'production-rate-' + item.key}>
              <span className="production-rate-res">
                {iconKey && <StatIcon k={iconKey} t="" />}
                <span className="production-rate-name">{RES_ZH[item.key]}</span>
                {foodTaskLabel && <span className="production-rate-task">{foodTaskLabel}</span>}
              </span>
              <span className="production-rate-val">
                <span className="production-rate-income">每村民 <b className="production-number num nw">{formatProductionNumber(item.income)} / 分钟</b></span>
                {auraNote && <small className="production-rate-meta">{auraNote}</small>}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function ProductionFieldError({ id, className = 'production-field-error ds-row', children }: { id: string; className?: string; children: ReactNode }) {
  return (
    <p className={className} id={id}>
      <Icon name="triangle-alert" />
      <span>{children}</span>
    </p>
  );
}

export function ProductionLineMetrics({
  line,
  className = 'production-line-metrics',
  outputUnit = '个',
  outputTestId,
  outputAsStrong = false,
}: {
  line: ProductionLine;
  className?: string;
  outputUnit?: string;
  outputTestId?: string;
  outputAsStrong?: boolean;
}) {
  const spendEntries = PRODUCTION_RES.map((key) => ({ key, value: line.spend[key] })).filter((item) => item.value > 0);
  const OutputTag = outputAsStrong ? 'strong' : 'b';
  return (
    <div className={className}>
      <div className="production-metric-cell">
        <span className="production-metric-label">{line.trainCount > 1 ? '每对造价' : '单个造价'}</span>
        <span className="production-metric-val">
          <CostView c={line.cost} />
        </span>
      </div>
      <div className="production-metric-cell">
        <span className="production-metric-label">实际训练</span>
        <b className="production-metric-val production-number num nw">
          {formatProductionNumber(line.seconds)} 秒 / {line.trainCount > 1 ? '对' : '个'}
        </b>
      </div>
      <div className={`production-metric-cell${line.count > 0 ? ' is-output' : ''}`}>
        <span className="production-metric-label">产量</span>
        <OutputTag className="production-metric-val production-number num nw" data-testid={outputTestId}>
          {formatProductionNumber(line.perMinute)} {outputUnit} / 分钟
        </OutputTag>
      </div>
      <div className="production-metric-cell">
        <span className="production-metric-label">每分钟开销</span>
        <span className="production-metric-val production-spend-list">
          {spendEntries.length > 0 ? (
            spendEntries.map(({ key, value }) => {
              const iconKey = RK[key];
              return (
                <span key={key} className="production-spend-item num nw">
                  {iconKey && <StatIcon k={iconKey} t={RES_ZH[key]} />}
                  <span>
                    {formatProductionNumber(value)} {RES_ZH[key]}
                  </span>
                </span>
              );
            })
          ) : (
            <span className="num nw">0</span>
          )}
        </span>
      </div>
    </div>
  );
}

export function ProductionResources({
  resources,
  passiveByproducts,
}: {
  resources: ProductionResult['resources'];
  passiveByproducts?: readonly SupplyByproductItem[];
}) {
  const activePassive = (passiveByproducts ?? []).filter((item) => item.amount > 0);
  const isPassiveSingle = activePassive.length > 0;
  const { active, inactive } = partitionProductionResources(resources, [], activePassive);

  return (
    <div className="production-resources-block">
      {active.length > 0 && (
        <div className={`production-resources${isPassiveSingle ? ' is-passive-single' : ''}`}>
          {active.map(({ resource, byproduct }) => {
            const iconKey = RK[resource.key];
            const hasPassive = byproduct.length > 0;
            return (
              <div
                className={`production-resource res-${resource.key.toLowerCase()}${hasPassive ? ' is-passive-beneficiary' : ''}`}
                key={resource.key}
                data-testid={'production-resource-' + resource.key}
              >
                <div className="production-resource-head">
                  <h3>
                    {iconKey && <StatIcon k={iconKey} t="" />}
                    <span>{RES_ZH[resource.key]}</span>
                  </h3>
                  <strong className="production-number num nw">{hasPassive ? `净需 ${resource.rounded} 人` : `${resource.rounded} 人`}</strong>
                </div>
                {hasPassive ? (
                  <>
                    <dl className="production-passive-lines">
                      <div className="production-passive-line">
                        <dt>毛需求</dt>
                        <dd className="production-number num nw">{formatProductionNumber(resource.spend)} / 分钟</dd>
                      </div>
                      {byproduct.map((item, idx) => (
                        <div className="production-passive-line is-deduct" key={`${item.source}-${item.target}-${idx}`}>
                          <dt>{item.source === 'Wood' && item.target === 'Food' ? '伐木附食抵扣' : item.source === 'Stone' && item.target === 'Gold' ? '采石附金抵扣' : `${item.label}抵扣`}</dt>
                          <dd className="production-number num nw">−{formatProductionNumber(item.amount)} / 分钟</dd>
                        </div>
                      ))}
                      {(resource.surplus ?? 0) > 0 && (
                        <div className="production-passive-line">
                          <dt>盈余</dt>
                          <dd className="production-number num nw">{formatProductionNumber(resource.surplus!)} / 分钟</dd>
                        </div>
                      )}
                    </dl>
                    <div className="production-resource-meta production-passive-meta">
                      <span>
                        理论 <b className="production-number num nw">{formatProductionNumber(resource.villagers)} 人</b>
                      </span>
                      <small>
                        每村民 <span className="production-number num nw">{formatProductionNumber(resource.income)} / 分钟</span>
                      </small>
                    </div>
                  </>
                ) : (
                  <div className="production-resource-meta">
                    <span>
                      理论 <b className="production-number num nw">{formatProductionNumber(resource.villagers)} 人</b>
                    </span>
                    <span>
                      开销 <b className="production-number num nw">{formatProductionNumber(resource.spend)} / 分钟</b>
                    </span>
                    <small>
                      每村民 <span className="production-number num nw">{formatProductionNumber(resource.income)} / 分钟</span>
                    </small>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <ProductionInactiveRates items={inactive} />
    </div>
  );
}
