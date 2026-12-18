import { formatProductionNumber } from '../../domain/formatTime';
import type { ProductionResult } from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import { RK, StatIcon } from '../../shared/ui/art';
import { ProductionInactiveRates } from './ProductionInactiveRates';
import { partitionProductionResources } from './productionResourceGroups';

export { formatProductionNumber };

export function ProductionResources({ resources }: { resources: ProductionResult['resources'] }) {
  const { active, inactive } = partitionProductionResources(resources);

  return (
    <div className="production-resources-block">
      {active.length > 0 && (
        <div className="production-resources">
          {active.map(({ resource }) => {
            const iconKey = RK[resource.key];
            return (
              <div
                className={`production-resource res-${resource.key.toLowerCase()}`}
                key={resource.key}
                data-testid={'production-resource-' + resource.key}
              >
                <div className="production-resource-head">
                  <h3>
                    {iconKey && <StatIcon k={iconKey} t="" />}
                    <span>{RES_ZH[resource.key]}</span>
                  </h3>
                  <strong className="production-number num nw">{resource.rounded} 人</strong>
                </div>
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
              </div>
            );
          })}
        </div>
      )}
      <ProductionInactiveRates items={inactive} />
    </div>
  );
}
