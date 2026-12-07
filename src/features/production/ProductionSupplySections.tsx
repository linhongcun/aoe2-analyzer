import { useEffect, useRef } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { ProductionWarningText } from '../../shared/ui/ProductionWarningText';
import { TechIcon, UnitIcon } from '../../shared/ui/art';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { parseSupplyCount, validateProductionSupply } from '../../domain/productionSupply';
import { fishingShipUnitRates, fishingTechEarliestAge, normalizedFishTechs } from '../../domain/productionSupplyGather';
import {
  SUPPLY_FISH_WALKS,
  SUPPLY_RELIC_MAX,
  SUPPLY_SHIP_MAX,
  type FishingSource,
  type FoodGatherTask,
  type ProductionSupplyConfig,
  type ProductionSupplyLedger,
} from '../../domain/productionSupplyTypes';
import { QtyStepper } from './QtyStepper';
import type { RelicIncomeLoadState } from './useRelicIncomeData';
import {
  ARMY_SUPPLY_TECH_NOTE,
  FISH_SOURCE_LABELS,
  FOOD_TASK_LABELS,
  SUPPLY_COUNT_ERRORS,
  fishingBadgeText,
  fishingCivHints,
  foodTaskOptionText,
  relicBadgeText,
  relicCivHints,
  villagerCivNotes,
} from './productionSupplyCopy';

function SupplyFieldError({ id, children }: { id: string; children: string }) {
  return (
    <p className="production-field-error supply-field-error ds-row" id={id}>
      <Icon name="triangle-alert" />
      <span>{children}</span>
    </p>
  );
}

export function ProductionSupplySections({
  ctx,
  config,
  supply,
  ledger,
  onSupply,
  relic,
  mode,
  syncedTechs = new Set<number>(),
}: {
  ctx: ProductionContext;
  config: ProductionConfig;
  supply: ProductionSupplyConfig;
  ledger?: ProductionSupplyLedger;
  onSupply: (next: ProductionSupplyConfig) => void;
  relic: RelicIncomeLoadState;
  mode: 'legacy' | 'army';
  syncedTechs?: ReadonlySet<number>;
}) {
  const validation = validateProductionSupply(ctx, config, supply);
  const patch = (part: Partial<ProductionSupplyConfig>) => onSupply({ ...supply, ...part, enabled: true });
  const relicInvalid = Boolean(validation.fieldErrors.relics);
  const shipsInvalid = Boolean(validation.fieldErrors.ships);
  const relicFailed = useRef(false);
  const retryingRef = useRef(false);
  const retryBtnRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (relic.error) {
      relicFailed.current = true;
      if (retryingRef.current) {
        retryingRef.current = false;
        retryBtnRef.current?.focus();
      }
    } else if (relicFailed.current && relic.data) {
      relicFailed.current = false;
      retryingRef.current = false;
      document.getElementById('production-supply-relics')?.focus();
    }
  }, [relic.data, relic.error]);

  const shipRates = fishingShipUnitRates(config.civ, config.age, supply);
  const fishShipUnit = ctx.core.unitById[13];
  const villagerUnit = ctx.core.unitById[83];
  const mahayanaTech = ctx.core.techById[834];
  const gtrTech = ctx.core.techById[506];
  const relicHints = relic.data && !relic.error ? relicCivHints(config, supply, relic.data) : [];
  const fishHints = fishingCivHints(config, shipRates.ratioGold);
  const vilNotes = villagerCivNotes(config, supply);
  const hasExtraFoodControl = (config.civ === 'Bengalis' && config.age >= 4) || (mode === 'army' && config.civ === 'Hindustanis' && config.age >= 3);
  const shipCount = parseSupplyCount(supply.ships) ?? 0;
  const foodRow = ledger?.resources.find((item) => item.key === 'Food');

  const fishTechButton = (id: 906 | 65) => {
    const checked = supply.fishTechs.includes(id);
    const earliest = fishingTechEarliestAge(ctx, config.civ, id);
    const usable = earliest <= config.age;
    const label = id === 906 ? '钓线' : '刺网';
    const tech = ctx.core.techById[id];
    return (
      <label className={`production-checkbox supply-tech${usable ? '' : ' is-disabled'}`} key={id}>
        <input
          type="checkbox"
          checked={checked}
          disabled={!usable}
          onChange={() => {
            const next = checked
              ? supply.fishTechs.filter((item) => item !== id && (id !== 906 || item !== 65))
              : normalizedFishTechs([...supply.fishTechs, id]);
            patch({ fishTechs: next });
          }}
        />
        {tech && <TechIcon t={tech} />}
        <span>
          {label}
          {checked && syncedTechs.has(id) && <em className="supply-synced">同步自原账本</em>}
          {!usable && <small>{earliest <= 4 ? `${['', '黑暗', '封建', '城堡', '帝王'][earliest]}时代解锁` : '当前文明不可研究'}</small>}
        </span>
      </label>
    );
  };

  return (
    <>
      <section className="supply-section ds-grid" aria-labelledby="supply-relic-title">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-relic-title">
            <Icon name="church" />
            圣物供给
          </h3>
          <span className={`supply-badge num nw${supply.atheism || relic.error ? ' is-warn' : ''}`}>
            {relicBadgeText(config, supply, relic.data, relic.error)}
          </span>
        </div>
        {relic.error ? (
          <div className="supply-load-error ds-grid" data-testid="supply-relic-error">
            <p>圣物收益数据加载失败，暂未计入圣物抵扣；其余渔船与村民采集计算不受影响。</p>
            <button
              ref={retryBtnRef}
              type="button"
              className="btn"
              onClick={() => {
                retryingRef.current = true;
                relic.retry();
              }}
            >
              <Icon name="refresh-cw" />
              重新加载圣物数据
            </button>
          </div>
        ) : (
          <div className="supply-grid-2 ds-grid-2">
            <div className="production-field">
              <label htmlFor="production-supply-relics">
                圣物数量（<span className="num nw">0–{SUPPLY_RELIC_MAX}</span>）
              </label>
              <QtyStepper
                id="production-supply-relics"
                value={supply.relics}
                bounds={{ min: 0, max: SUPPLY_RELIC_MAX }}
                inputLabel="圣物数量"
                decrementLabel="圣物数量减 1"
                incrementLabel="圣物数量加 1"
                invalid={relicInvalid}
                describedBy={relicInvalid ? 'production-supply-relics-error' : undefined}
                onChange={(relics) => patch({ relics })}
              />
              {relicInvalid && <SupplyFieldError id="production-supply-relics-error">{SUPPLY_COUNT_ERRORS.relics}</SupplyFieldError>}
            </div>
            <label className="production-field">
              敌方匈奴无神论
              <select
                aria-label="敌方匈奴无神论"
                value={supply.atheism ? 'one' : 'none'}
                onChange={(event) => patch({ atheism: event.target.value === 'one' })}
              >
                <option value="none">未生效（默认）</option>
                <option value="one">敌方匈奴已研究（圣物产出 ×0.5）</option>
              </select>
            </label>
          </div>
        )}
        {relic.loading && (
          <p className="note" role="status" data-testid="supply-relic-loading">
            正在加载圣物数据…
          </p>
        )}
        {relicHints.map((hint) => (
          <p className="note" key={hint}>
            {hint}
          </p>
        ))}
      </section>

      <section className="supply-section ds-grid" aria-labelledby="supply-fish-title">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-fish-title">
            {fishShipUnit ? <UnitIcon u={fishShipUnit} /> : <Icon name="filter" />}
            捕鱼船供给
          </h3>
          <span className={`supply-badge num nw${shipsInvalid ? ' is-warn' : ''}`} data-testid="supply-fish-badge">
            {fishingBadgeText(shipsInvalid, shipRates.foodPerShipPerMin, shipRates.goldPerShipPerMin)}
          </span>
        </div>
        <div className="supply-grid-2 ds-grid-2">
          <div className="production-field">
            <label htmlFor="production-supply-ships">
              捕鱼船数量（<span className="num nw">0–{SUPPLY_SHIP_MAX}</span>）
            </label>
            <QtyStepper
              id="production-supply-ships"
              value={supply.ships}
              bounds={{ min: 0, max: SUPPLY_SHIP_MAX }}
              inputLabel="捕鱼船数量"
              decrementLabel="捕鱼船数量减 1"
              incrementLabel="捕鱼船数量加 1"
              invalid={shipsInvalid}
              describedBy={shipsInvalid ? 'production-supply-ships-error' : undefined}
              onChange={(ships) => patch({ ships })}
            />
            {shipsInvalid && <SupplyFieldError id="production-supply-ships-error">{SUPPLY_COUNT_ERRORS.ships}</SupplyFieldError>}
          </div>
          <label className="production-field">
            鱼源类型
            <select aria-label="鱼源类型" value={supply.fishSource} onChange={(event) => patch({ fishSource: event.target.value as FishingSource })}>
              {Object.entries(FISH_SOURCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="production-field">
            渔船单程距离
            <select aria-label="渔船单程距离" value={supply.fishWalk} onChange={(event) => patch({ fishWalk: Number(event.target.value) })}>
              {SUPPLY_FISH_WALKS.map((distance) => (
                <option key={distance} value={distance}>
                  {distance} 格
                </option>
              ))}
            </select>
          </label>
          <div className="production-field supply-techs">
            <span>码头渔船科技</span>
            <div>
              {fishTechButton(906)}
              {fishTechButton(65)}
            </div>
          </div>
        </div>
        {fishHints.map((hint) => (
          <p className="note" key={hint}>
            {hint}
          </p>
        ))}
        {supply.enabled && !shipsInvalid && ledger?.pureShips && (
          <p className="supply-pure-banner ds-text2-sm" data-testid="supply-pure-banner">
            {foodRow && foodRow.netGap <= 0 && shipCount > 0 ? (
              <>
                当前 <span className="num nw">{shipCount} 艘</span>渔船已完全覆盖{' '}
                <span className="num nw">{num(ledger.pureShips.foodGapAfterOtherExternal)} 食/分</span> 需求（纯船至少需{' '}
                <span className="num nw">{ledger.pureShips.ships} 艘</span>）。
              </>
            ) : ledger.pureShips.hasOtherFoodExternal ? (
              <>
                扣除圣物等其他外供后余 <span className="num nw">{num(ledger.pureShips.foodGapAfterOtherExternal)} 食/分</span>，纯靠当前规格渔船需{' '}
                <span className="num nw">{ledger.pureShips.ships} 艘</span>即可覆盖全部食物需求。
              </>
            ) : (
              <>
                纯靠当前规格渔船需 <span className="num nw">{ledger.pureShips.ships} 艘</span>即可覆盖{' '}
                <span className="num nw">{num(ledger.pureShips.foodGapAfterOtherExternal)} 食/分</span> 全部食物需求。
              </>
            )}
          </p>
        )}
      </section>

      <section className="supply-section ds-grid" aria-labelledby="supply-food-title">
        <div className="supply-section-head ds-row-wrap-between">
          <h3 id="supply-food-title">
            {villagerUnit ? <UnitIcon u={villagerUnit} /> : <Icon name="info" />}
            村民食物来源与采集修正
          </h3>
        </div>
        <div className={`ds-grid-2 supply-grid-2${hasExtraFoodControl ? '' : ' is-single'}`}>
          <label className="production-field">
            村民食物采集方式
            <select aria-label="村民食物采集方式" value={supply.foodTask} onChange={(event) => patch({ foodTask: event.target.value as FoodGatherTask })}>
              {(Object.keys(FOOD_TASK_LABELS) as FoodGatherTask[]).map((task) => (
                <option key={task} value={task}>
                  {foodTaskOptionText(config, task, hasExtraFoodControl)}
                </option>
              ))}
            </select>
          </label>
          {config.civ === 'Bengalis' && config.age >= 4 && (
            <label className="production-checkbox supply-mahayana">
              <input type="checkbox" checked={supply.mahayana} onChange={(event) => patch({ mahayana: event.target.checked })} />
              {mahayanaTech && <TechIcon t={mahayanaTech} />}
              <span>
                大乘佛教（村民占 <span className="num nw">0.9 人口</span>）
                {supply.mahayana && syncedTechs.has(834) && <em className="supply-synced">同步自原账本</em>}
              </span>
            </label>
          )}
          {mode === 'army' && config.civ === 'Hindustanis' && config.age >= 3 && (
            <label className="production-checkbox supply-grand-trunk">
              <input type="checkbox" checked={supply.grandTrunkRoad === true} onChange={(event) => patch({ grandTrunkRoad: event.target.checked })} />
              {gtrTech && <TechIcon t={gtrTech} />}
              <span>
                大干道（采金效率提升 · 圣物金 <span className="num nw">×1.10</span>）
                {supply.grandTrunkRoad === true && syncedTechs.has(506) && <em className="supply-synced">同步自原账本</em>}
              </span>
            </label>
          )}
        </div>
        {mode === 'army' && <p className="note">{ARMY_SUPPLY_TECH_NOTE}</p>}
        {vilNotes.length > 0 && (
          <ul className="supply-note-list">
            {vilNotes.map((note) => (
              <li key={note}>
                <ProductionWarningText text={note} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
