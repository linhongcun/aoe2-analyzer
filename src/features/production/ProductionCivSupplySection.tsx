import { Icon } from '../../shared/ui/Icon';
import { BuildingIcon, RK, StatIcon, TechIcon } from '../../shared/ui/art';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { feitoriaRatesPerMin, isCivSupplyTechActive, paperMoneyTierState, readCivSupplyData } from '../../domain/productionCivSupply';
import { cleanCivSpecific } from '../../domain/productionCivSupplyCodec';
import { parseSupplyCount, validateProductionSupply } from '../../domain/productionSupply';
import {
  DEFAULT_PRODUCTION_SUPPLY,
  LEDGER_RESOURCE_ORDER,
  SUPPLY_FEITORIA_MAX,
  type ProductionCivSupplyConfig,
  type ProductionSupplyConfig,
  type ProductionSupplyLedger,
} from '../../domain/productionSupplyTypes';
import { RES_ZH } from '../../domain/ratings';
import { QtyStepper } from './QtyStepper';
import { SUPPLY_COUNT_ERRORS } from './productionSupplyCopy';
import { GeorgianChurchAuraCard, GurjaraMillCard, WeiTuntianCard } from './ProductionCivSupplyExtraCards';

const formatCoef = (value: number) => String(Number(value.toFixed(3)));

export function ProductionCivSupplySection({
  ctx,
  config,
  selected,
  ledger,
  onSupply,
  onToggleCivTech,
  netLedgerUnknown = false,
  mode,
  syncedTechs = new Set<number>(),
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  selected: ReadonlySet<number>;
  ledger?: ProductionSupplyLedger;
  onSupply: (next: ProductionSupplyConfig) => void;
  onToggleCivTech?: (id: number, checked: boolean) => void;
  netLedgerUnknown?: boolean;
  mode: 'legacy' | 'army';
  syncedTechs?: ReadonlySet<number>;
}) {
  const cs = readCivSupplyData();
  if (!cs) return null;
  const supply = config.supply ?? { ...DEFAULT_PRODUCTION_SUPPLY };
  const validation = validateProductionSupply(ctx, config, supply);
  const patchCiv = (part: Partial<ProductionCivSupplyConfig>) => {
    const merged: ProductionCivSupplyConfig = { ...supply.civSpecific, ...part };
    const cleaned = cleanCivSpecific(merged);
    const next: ProductionSupplyConfig = { ...supply, enabled: true };
    if (cleaned) next.civSpecific = cleaned;
    else delete next.civSpecific;
    onSupply(next);
  };

  if (config.civ === cs.feitoria.civ && config.age === cs.feitoria.age) {
    const rates = feitoriaRatesPerMin()!;
    const feitoriaBld = ctx.core.buildingById[cs.feitoria.building];
    const raw = supply.civSpecific?.feitoria ?? '0';
    const invalid = Boolean(validation.fieldErrors.feitoria);
    const count = parseSupplyCount(raw) ?? 0;
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {feitoriaBld ? <BuildingIcon b={feitoriaBld} /> : <Icon name="building-2" />}
            <span>葡萄牙专属 · 大商站供给</span>
          </h3>
          <span className={`supply-badge num nw${invalid ? ' is-warn' : count > 0 ? ' is-active' : ''}`} data-testid="supply-civ-badge">
            {invalid ? '待修正座数' : `每座 ${rates.population} 人口 · 四资源外供`}
          </span>
        </div>
        <div className="supply-grid-2 ds-grid-2">
          <div className="production-field">
            <label htmlFor="production-supply-feitoria">
              大商站座数（<span className="num nw">0–{SUPPLY_FEITORIA_MAX}</span>）
            </label>
            <QtyStepper
              id="production-supply-feitoria"
              value={raw}
              bounds={{ min: 0, max: SUPPLY_FEITORIA_MAX }}
              inputLabel="大商站座数"
              decrementLabel="大商站座数减 1"
              incrementLabel="大商站座数加 1"
              invalid={invalid}
              describedBy={invalid ? 'production-supply-feitoria-error' : undefined}
              onChange={(feitoria) => patchCiv({ feitoria })}
            />
            {invalid && (
              <p className="production-field-error supply-field-error ds-row" id="production-supply-feitoria-error">
                <Icon name="triangle-alert" />
                <span>{SUPPLY_COUNT_ERRORS.feitoria}</span>
              </p>
            )}
          </div>
          <div className="supply-civ-note-box ds-subcard">
            <strong>单座人口与条件</strong>
            <p className="note">
              仅帝王时代可用；每座占 <span className="num nw">{rates.population} 人口</span>，独立计入供给总人口，不并入所需村民数。
            </p>
          </div>
        </div>
        <div className="feitoria-rates-grid ds-grid-2">
          {LEDGER_RESOURCE_ORDER.map((res) => (
            <div key={res} className="supply-fact-card ds-subcard">
              <span className="supply-fact-label ds-inline-sm ds-muted-xs">
                <StatIcon k={RK[res] ?? ''} t="" />
                {RES_ZH[res]}
              </span>
              <strong className="num nw">+{num(rates[res])} / 分</strong>
            </div>
          ))}
        </div>
        {!invalid && count > 0 && (
          <p className="supply-civ-banner is-good" data-testid="supply-feitoria-summary">
            当前 <span className="num nw">{count} 座</span>大商站合计外供：
            <span className="num nw">+{num(rates.Food * count)} 食/分</span> · <span className="num nw">+{num(rates.Wood * count)} 木/分</span> ·{' '}
            <span className="num nw">+{num(rates.Gold * count)} 金/分</span> · <span className="num nw">+{num(rates.Stone * count)} 石/分</span>，占用{' '}
            <span className="num nw">{count * rates.population} 人口</span>。
          </p>
        )}
      </section>
    );
  }

  if (config.civ === cs.vineyards.civ && config.age >= cs.vineyards.age) {
    const techId = cs.vineyards.tech;
    const tech = ctx.core.techById[techId];
    const checked = isCivSupplyTechActive('vineyards', config.civ, config.age, selected, supply.civSpecific);
    const edge = ledger?.byproductItems.find((item) => item.kind === 'vineyards');
    const foodRow = ledger?.resources.find((item) => item.key === 'Food');
    const activeByproduct = Boolean(checked && edge && edge.amount > 0 && foodRow && foodRow.netGap > 0);
    const toggle = (nextChecked: boolean) => {
      if (mode === 'legacy' && onToggleCivTech) onToggleCivTech(techId, nextChecked);
      else patchCiv({ vineyards: nextChecked });
    };
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {tech ? <TechIcon t={tech} /> : <Icon name="info" />}
            <span>勃艮第专属 · 勃艮第葡萄园</span>
          </h3>
          <span className={`supply-badge${activeByproduct ? ' is-active' : ' num nw'}`} data-testid="supply-civ-badge">
            {!checked ? (
              '未研究'
            ) : netLedgerUnknown ? (
              '贡献待计算'
            ) : activeByproduct ? (
              <>
                已生效 · 食<Icon name="arrow-right" className="ic supply-inline-arrow" />金
              </>
            ) : (
              '当前贡献 0'
            )}
          </span>
        </div>
        <label className="production-checkbox supply-civ-tech">
          <input type="checkbox" checked={checked} onChange={(event) => toggle(event.target.checked)} />
          <span>
            已研究勃艮第葡萄园
            {mode === 'legacy' ? (
              <>
                （与「已研究科技
                <Icon name="arrow-right" className="ic supply-inline-arrow" />
                城堡」同步，不进经济科技全研究）
              </>
            ) : (
              '（不改写原阵容）'
            )}
            {mode === 'army' && checked && syncedTechs.has(techId) && <em className="supply-synced">同步自原账本</em>}
          </span>
        </label>
        {!netLedgerUnknown &&
          checked &&
          (activeByproduct && edge && foodRow ? (
            <p className="supply-civ-banner is-good" data-testid="supply-vineyards-banner">
              当前有效耕作副产：每名农夫 <span className="num nw">+{num(edge.perWorkerPerMin ?? 0)} 金/分</span>（每 <span className="num nw">100</span>{' '}
              农田食物净缺口副产 <span className="num nw">{num(edge.ratio * 100)} 金</span>）；已对 <span className="num nw">{num(foodRow.netGap)} / 分钟</span>
              农田净缺口抵扣 <span className="num nw">{num(edge.amount)} 金/分</span>。
            </p>
          ) : (
            <p className="supply-civ-banner is-info" data-testid="supply-vineyards-banner">
              当前农田净食物缺口为 0（或未使用农田），葡萄园暂不产生副产黄金。
            </p>
          ))}
        <p className="note">仅食物来源为农田且外供抵扣后仍有正向农田净缺口时生效；若外供覆盖全部食物或改非农田，贡献自动为 0。不含田内微走动与补田停顿。</p>
      </section>
    );
  }

  if (config.civ === cs.paperMoney.civ && config.age === cs.paperMoney.age) {
    const techId = cs.paperMoney.tech;
    const tech = ctx.core.techById[techId];
    const checked = isCivSupplyTechActive('paperMoney', config.civ, config.age, selected, supply.civSpecific);
    const tierState = paperMoneyTierState(selected)!;
    const edge = ledger?.byproductItems.find((item) => item.kind === 'paper-money');
    const woodRow = ledger?.resources.find((item) => item.key === 'Wood');
    const activeByproduct = Boolean(checked && edge && edge.amount > 0 && woodRow && woodRow.netGap > 0);
    const toggle = (nextChecked: boolean) => {
      if (mode === 'legacy' && onToggleCivTech) onToggleCivTech(techId, nextChecked);
      else patchCiv({ paperMoney: nextChecked });
    };
    const tierHeadLabel = tierState.tierIndex === 0 ? tierState.tierLabel : `${tierState.tierLabel}档位`;
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {tech ? <TechIcon t={tech} /> : <Icon name="info" />}
            <span>越南专属 · 纸币（伐木副产黄金）</span>
          </h3>
          <span className={`supply-badge num nw${checked ? ' is-active' : ''}`} data-testid="supply-civ-badge">
            {checked ? `${tierHeadLabel} · 系数 ${formatCoef(tierState.res266)}` : '未研究'}
          </span>
        </div>
        <label className="production-checkbox supply-civ-tech">
          <input type="checkbox" checked={checked} onChange={(event) => toggle(event.target.checked)} />
          <span>
            已研究纸币（帝王时代可用
            {mode === 'legacy' ? (
              <>
                ，与「已研究科技
                <Icon name="arrow-right" className="ic supply-inline-arrow" />
                城堡」同步，不进经济科技全研究
              </>
            ) : (
              '，不改写原阵容'
            )}
            ）{mode === 'army' && checked && syncedTechs.has(techId) && <em className="supply-synced">同步自原账本</em>}
          </span>
        </label>
        <div className="papermoney-tiers ds-grid-2" data-testid="supply-papermoney-tiers">
          {tierState.tiers.map((tier) => (
            <div key={tier.label} className={`ds-subcard supply-fact-card papermoney-tier${tier.active ? ' is-current' : ''}`}>
              <span className="supply-fact-label ds-inline-sm ds-muted-xs">
                {tier.label}
                {tier.active && <small> · 当前</small>}
              </span>
              <strong className="num nw">{formatCoef(tier.value)}</strong>
            </div>
          ))}
        </div>
        {!netLedgerUnknown &&
          checked &&
          (activeByproduct && edge && woodRow ? (
            <p className="supply-civ-banner is-good" data-testid="supply-papermoney-banner">
              当前有效伐木副产：每名伐木工 <span className="num nw">+{num(edge.perWorkerPerMin ?? 0)} 金/分</span>（每 <span className="num nw">100</span>{' '}
              木材净缺口副产 <span className="num nw">{num(edge.ratio * 100)} 金</span>）；已对 <span className="num nw">{num(woodRow.netGap)} / 分钟</span>
              净木缺口抵扣 <span className="num nw">{num(edge.amount)} 金/分</span>。
            </p>
          ) : (
            <p className="supply-civ-banner is-info" data-testid="supply-papermoney-banner">
              当前木材净缺口为 0，纸币暂不产生副产黄金。
            </p>
          ))}
        <p className="note">伐木升级同步提升采木工作率与纸币系数，按有效伐木耗时占比统一结算，不重复放大同一伐木科技。</p>
      </section>
    );
  }

  if (config.civ === cs.fortifiedChurch.civ && config.age >= cs.fortifiedChurch.age) {
    return <GeorgianChurchAuraCard ctx={ctx} config={config} supply={supply} mode={mode} patchCiv={patchCiv} />;
  }
  if (config.civ === cs.gurjaraMill.civ && config.age >= cs.gurjaraMill.age) {
    return <GurjaraMillCard ctx={ctx} config={config} supply={supply} fieldErrors={validation.fieldErrors} patchCiv={patchCiv} />;
  }
  if (config.civ === cs.tuntian.civ && config.age >= cs.tuntian.age) {
    return (
      <WeiTuntianCard
        ctx={ctx}
        config={config}
        supply={supply}
        selected={selected}
        fieldErrors={validation.fieldErrors}
        mode={mode}
        syncedTechs={syncedTechs}
        patchCiv={patchCiv}
        onToggleCivTech={onToggleCivTech}
      />
    );
  }
  if (config.civ === cs.khitanPasture.civ) {
    const p = cs.khitanPasture;
    const pastureBld = ctx.core.buildingById[p.building];
    const herder = p.herders.female;
    return (
      <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-civ-title">
            {pastureBld ? <BuildingIcon b={pastureBld} /> : <Icon name="info" />}
            <span>契丹牧场 · 口径说明与固定数据</span>
          </h3>
          <span className="supply-badge" data-testid="supply-civ-badge">
            按农田估算 · 暂不替代
          </span>
        </div>
        <p className="supply-civ-banner is-warn" data-testid="supply-pasture-notice">
          契丹以牧场取代农田。因双人共用周转、动物游走与任务切换损耗尚缺客户端稳态实测，当前食物所需人数维持基础农田模型估算，暂不自动定量替代，绝不输出双人线性翻倍实收。
        </p>
        <div className="pasture-facts-grid ds-grid-2" data-testid="supply-pasture-facts">
          <div className="supply-fact-card ds-subcard">
            <span className="supply-fact-label ds-inline-sm ds-muted-xs">建造费用</span>
            <strong className="num nw">{p.cost.Wood ?? 0} 木</strong>
          </div>
          <div className="supply-fact-card ds-subcard">
            <span className="supply-fact-label ds-inline-sm ds-muted-xs">同时工作</span>
            <strong className="num nw">最多 {p.maxWorkers} 人</strong>
          </div>
          <div className="supply-fact-card ds-subcard">
            <span className="supply-fact-label ds-inline-sm ds-muted-xs">牧工工作率</span>
            <strong className="num nw">{herder.workRate} / 秒</strong>
          </div>
          <div className="supply-fact-card ds-subcard">
            <span className="supply-fact-label ds-inline-sm ds-muted-xs">携带 / 移速</span>
            <strong className="num nw">
              {herder.carry} 食 · {herder.speed} 格/秒
            </strong>
          </div>
        </div>
        <p className="note">以上为固定游戏数据核实元数据；后续补齐客户端实测后再升级为牧场稳态采集模型。</p>
      </section>
    );
  }
  return null;
}
