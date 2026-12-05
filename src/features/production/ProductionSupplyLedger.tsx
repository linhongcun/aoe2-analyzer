import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionResult } from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import type { ProductionSupplyConfig, SupplyExternalItem } from '../../domain/productionSupplyTypes';
import { FOOD_TASK_LABELS } from './productionSupplyCopy';

const popText = (value: number) => `${num(value)} 人口`;

function externalItemLabel(item: SupplyExternalItem, supply: ProductionSupplyConfig, ratioGold: number) {
  if (item.sourceKind === 'relic') {
    return (
      <>
        圣物抵扣（<span className="num nw">{item.count} 件</span>
        {supply.atheism ? (
          <>
            {' · '}
            <span className="num nw">×0.5</span>
          </>
        ) : null}
        ）
      </>
    );
  }
  if (item.sourceKind === 'fishing-ship' && item.resource === 'Gold') {
    return (
      <>
        渔船副产金（<span className="num nw">+{num(ratioGold * 100)}%</span>）
      </>
    );
  }
  if (item.sourceKind === 'fishing-ship') {
    return (
      <>
        渔船抵扣（<span className="num nw">{item.count} 艘</span>）
      </>
    );
  }
  return item.label;
}

export function ProductionSupplyLedger({ result, supply }: { result: NonNullable<ProductionResult['supply']>; supply: ProductionSupplyConfig }) {
  const entityParts = [
    `${result.entities.villagers} 名村民`,
    result.entities.fishingShips > 0 ? `${result.entities.fishingShips} 艘渔船` : '',
    result.entities.relics > 0 ? `${result.entities.relics} 件圣物` : '',
    ...result.entities.facilities.filter((f) => f.count > 0).map((f) => `${f.count} ${f.label ?? f.kind}`),
  ].filter(Boolean);

  const popParts = [
    result.population.villagerUnitPop !== 1
      ? `${num(result.entities.villagers)} 民 × ${num(result.population.villagerUnitPop)}`
      : `村民 ${num(result.entities.villagers)}`,
    result.population.fishingShips > 0
      ? result.population.villagerUnitPop !== 1
        ? `${num(result.population.fishingShips)} 船 × 1`
        : `渔船 ${num(result.population.fishingShips)}`
      : '',
    ...result.population.facilities.filter((f) => f.population > 0).map((f) => `${f.label ?? f.kind} ${num(f.population)}`),
  ].filter(Boolean);

  return (
    <div className="supply-ledger" data-testid="production-supply-ledger">
      <div className="supply-kpi-strip" data-testid="supply-kpi-strip">
        <section data-testid="supply-entities">
          <span>实体构成</span>
          <strong className="supply-entity-line">
            {entityParts.map((part, index) => (
              <span key={part}>
                {index > 0 && ' · '}
                <span className="num nw">{part}</span>
              </span>
            ))}
          </strong>
          <small>实体分列计数；圣物不占供给人口</small>
        </section>
        <section data-testid="supply-population">
          <span>供给总人口</span>
          <strong className="num nw">{popText(result.population.total)}</strong>
          <small>
            {popParts.length
              ? popParts.map((part, index) => (
                  <span key={part}>
                    {index > 0 && ' + '}
                    <span className="num nw">{part}</span>
                  </span>
                ))
              : '无供给实体'}
            {result.population.villagerUnitPop !== 1 ? '（大乘佛教）' : result.population.fishingShips > 0 ? '（各 1 人口）' : ''}
          </small>
        </section>
        <section data-testid="supply-saved" className={result.savedVillagers > 0 ? 'is-positive' : ''}>
          <span>较纯村民节省</span>
          <strong className="num nw">省 {num(result.savedVillagers)} 民</strong>
          <small>
            同口径纯村民基线 <span className="num nw">{num(result.sameRateBaselineVillagers)} 名</span>
          </small>
        </section>
      </div>
      <div className="production-resources is-ledger">
        {result.resources.map((resource) => {
          const external = result.externalItems.filter((item) => item.resource === resource.key && item.amount > 0);
          const byproduct = result.byproductItems.filter((item) => item.target === resource.key && item.amount > 0);
          const inactive = resource.spend <= 0 && external.length === 0 && byproduct.length === 0;
          const covered = !inactive && resource.rounded === 0 && (resource.spend > 0 || resource.surplus > 0);
          return (
            <article
              className={`production-resource supply-resource res-${resource.key.toLowerCase()}${inactive ? ' is-compact' : ''}`}
              key={resource.key}
              data-testid={'production-resource-' + resource.key}
            >
              <div className="supply-resource-head">
                <h3>
                  {RES_ZH[resource.key]}
                  {resource.key === 'Food' && <span className="supply-mini-badge">{FOOD_TASK_LABELS[supply.foodTask]}</span>}
                </h3>
                <div className="supply-resource-count">
                  {covered && <span className="supply-covered-badge">外部已覆盖</span>}
                  <strong className={`production-number${covered ? ' is-covered' : ''}`}>{resource.rounded} 人</strong>
                </div>
              </div>
              {inactive ? (
                <p className="note">无持续消耗与外部供给</p>
              ) : (
                <>
                  <dl className="supply-resource-lines">
                    <div>
                      <dt>毛需求</dt>
                      <dd className="num nw">{num(resource.spend)} / 分钟</dd>
                    </div>
                    {external.map((item) => (
                      <div key={`${item.sourceKind}-${item.resource}-${item.label}`}>
                        <dt>{externalItemLabel(item, supply, result.fishing.ratioGold)}</dt>
                        <dd className="num nw">−{num(item.amount)} / 分钟</dd>
                      </div>
                    ))}
                    {byproduct.map((item) => (
                      <div key={`${item.source}-${item.target}`}>
                        <dt>
                          {item.label}（<span className="num nw">+{num(item.ratio * 100)}%</span>）
                        </dt>
                        <dd className="num nw">−{num(item.amount)} / 分钟</dd>
                      </div>
                    ))}
                    {resource.surplus > 0 ? (
                      <div className="supply-net supply-surplus">
                        <dt>稳态盈余</dt>
                        <dd className="num nw">+{num(resource.surplus)} / 分钟</dd>
                      </div>
                    ) : (
                      <div className="supply-net">
                        <dt>净缺口</dt>
                        <dd className="num nw">{num(resource.netGap)} / 分钟</dd>
                      </div>
                    )}
                  </dl>
                  <small>
                    理论 <span className="production-number">{num(resource.villagers)} 人</span> · 每村民{' '}
                    <span className="production-number">{num(resource.income)} / 分钟</span>
                  </small>
                  {resource.key === 'Food' && result.pureShips && (
                    <small className="supply-pure-ships">
                      {result.pureShips.hasOtherFoodExternal ? '扣除圣物后纯船需 ' : '纯靠当前规格渔船需 '}
                      <span className="num nw">{result.pureShips.ships} 艘</span>
                    </small>
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
