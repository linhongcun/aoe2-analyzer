import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionResult } from '../../domain/production';
import { RES_ZH } from '../../domain/ratings';
import type { ProductionSupplyConfig, SupplyByproductItem, SupplyExternalItem } from '../../domain/productionSupplyTypes';
import { Icon } from '../../shared/ui/Icon';
import { ProductionInactiveRates } from './ProductionInactiveRates';
import { partitionProductionResources } from './productionResourceGroups';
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

function byproductItemLabel(item: SupplyByproductItem) {
  if (item.kind === 'vineyards') {
    return (
      <>
        勃艮第葡萄园副产（食
        <Icon name="arrow-right" className="ic supply-inline-arrow" />
        金）
      </>
    );
  }
  if (item.kind === 'paper-money') {
    return (
      <>
        纸币副产（木
        <Icon name="arrow-right" className="ic supply-inline-arrow" />金{item.detail ? ` · ${item.detail}` : ''}）
      </>
    );
  }
  return (
    <>
      {item.label}（<span className="num nw">+{num(item.ratio * 100)}%</span>）
    </>
  );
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
    ...result.population.facilities
      .filter((f) => f.population > 0)
      .map((f) =>
        f.unitPop ? `${f.label ?? f.kind} ${num(f.population)}（${num(f.count)} 座 × ${num(f.unitPop)} 人口）` : `${f.label ?? f.kind} ${num(f.population)}`,
      ),
  ].filter(Boolean);

  const feitoriaEntity = result.entities.facilities.find((f) => f.kind === 'feitoria' && f.count > 0);
  const millEntity = result.entities.facilities.find((f) => f.kind === 'gurjara-mill' && f.count > 0);
  const tuntianEntity = result.entities.facilities.find((f) => f.kind === 'tuntian' && f.count > 0);
  const churchAura = result.civMeta?.churchAura ?? [];
  const churchMul = (result.civMeta?.churchMultiplier ?? 1.1).toFixed(2);
  const khitanPasture = Boolean(result.civMeta?.khitanPasture && supply.foodTask === 'farm');
  const savedPop = result.savedPopulation;
  const savedPopClass = savedPop > 0 ? 'is-positive' : savedPop < 0 ? 'is-warn' : '';
  const { active, inactive } = partitionProductionResources(result.resources, result.externalItems, result.byproductItems);

  return (
    <div className="supply-ledger" data-testid="production-supply-ledger">
      <details className="supply-ledger-details" open>
        <summary>供给明细与人口</summary>
        <div className="supply-kpi-strip ds-grid-2" data-testid="supply-kpi-strip">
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
          <small>
            {feitoriaEntity ? (
              '实体分列计数；大商站人口单列，不并入村民数'
            ) : millEntity?.minMills ? (
              <>
                磨坊牲畜不占供给人口；当前需至少 <span className="num nw">{millEntity.minMills} 座</span>磨坊
              </>
            ) : tuntianEntity ? (
              '已有陆军存量与训练行解耦，不重复计入新增后勤供给人口'
            ) : (
              '实体分列计数；圣物不占供给人口'
            )}
          </small>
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
            {result.population.villagerUnitPop !== 1 ? '（大乘佛教）' : result.population.fishingShips > 0 && !feitoriaEntity ? '（各 1 人口）' : ''}
          </small>
        </section>
        <section data-testid="supply-saved" className={savedPopClass}>
          <span>供给净人口变化</span>
          <strong className="num nw">
            {savedPop > 0 ? `净省 ${num(savedPop)} 人口` : savedPop < 0 ? `净增 +${num(Math.abs(savedPop))} 人口` : '人口持平'}
          </strong>
          <small className="supply-saved-meta">
            <span>
              {result.savedVillagers > 0 ? (
                <>
                  少派 <span className="num nw">{num(result.savedVillagers)} 名</span>村民
                </>
              ) : result.savedVillagers < 0 ? (
                <>
                  多派 <span className="num nw">{num(Math.abs(result.savedVillagers))} 名</span>村民
                </>
              ) : (
                '村民数不变'
              )}
            </span>
            <span>
              纯村民基线 <span className="num nw">{num(result.sameRateBaselineVillagers)} 人口</span>
            </span>
          </small>
        </section>
      </div>
      </details>
      <div className="production-resources-block">
        {active.length > 0 && (
          <div className="production-resources is-ledger">
            {active.map(({ resource, tier, external, byproduct }) => {
              const triggered = result.byproductItems.filter(
                (item) => item.source === resource.key && item.amount > 0 && (item.kind === 'vineyards' || item.kind === 'paper-money'),
              );
              const covered = tier !== 'villagers';
              const hasAura = churchAura.includes(resource.key);
              const zeroSpendSurplus = tier === 'zero-spend-supply';
              const rateContextSuffix = hasAura ? (
                <>
                  （原 <span className="num nw">{num(resource.baseIncome)}</span>）
                </>
              ) : churchAura.length > 0 ? (
                '（未覆盖光环）'
              ) : resource.key === 'Food' && khitanPasture ? (
                '（牧场未定量替代）'
              ) : null;
              return (
                <article
                  className={`ds-grid production-resource supply-resource res-${resource.key.toLowerCase()}`}
                  key={resource.key}
                  data-testid={'production-resource-' + resource.key}
                >
                  <div className="supply-resource-head">
                    <div className="supply-resource-title">
                      <h3>
                        <span>{RES_ZH[resource.key]}</span>
                        {resource.key === 'Food' && (
                          <span className="supply-mini-badge">{khitanPasture ? '农田估算' : FOOD_TASK_LABELS[supply.foodTask]}</span>
                        )}
                        {hasAura && <span className="supply-mini-badge is-aura num nw">教堂光环 ×{churchMul}</span>}
                      </h3>
                      {covered && <span className="supply-covered-badge">外部已覆盖</span>}
                    </div>
                    <strong className={`production-number num nw${covered ? ' is-covered' : ''}`}>{resource.rounded} 人</strong>
                  </div>
                  <dl className="supply-resource-lines ds-grid-sm">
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
                      <div key={`${item.source}-${item.target}-${item.label}`}>
                        <dt>{byproductItemLabel(item)}</dt>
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
                  {zeroSpendSurplus ? (
                    <div className="supply-resource-foot">
                      <small>
                        每村民 <span className="production-number num nw">{num(resource.income)} / 分钟</span>
                        {rateContextSuffix}
                      </small>
                      <small>盈余单列不折算为村民</small>
                    </div>
                  ) : (
                    <small>
                      理论 <span className="production-number num nw">{num(resource.villagers)} 人</span> · 每村民{' '}
                      <span className="production-number num nw">{num(resource.income)} / 分钟</span>
                      {rateContextSuffix}
                    </small>
                  )}
                  {triggered.map((item) => (
                    <small className="supply-pure-ships" key={item.kind}>
                      {item.kind === 'vineyards' ? '触发葡萄园副产金' : '触发纸币副产金'}
                    </small>
                  ))}
                  {resource.key === 'Food' && result.pureShips && (
                    <small className="supply-pure-ships">
                      {result.pureShips.hasOtherFoodExternal
                        ? external.some((item) => item.sourceKind === 'facility')
                          ? '扣除圣物等其他外供后纯船需 '
                          : '扣除圣物后纯船需 '
                        : '纯靠当前规格渔船需 '}
                      <span className="num nw">{result.pureShips.ships} 艘</span>
                    </small>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <ProductionInactiveRates items={inactive} supplyMeta={{ foodTask: supply.foodTask, khitanPasture, churchAura, churchMul }} />
      </div>
    </div>
  );
}
