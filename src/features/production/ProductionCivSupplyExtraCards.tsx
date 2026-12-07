import { Icon } from '../../shared/ui/Icon';
import { BuildingIcon, RK, StatIcon, TechIcon } from '../../shared/ui/art';
import { formatProductionNumber as num } from '../../domain/formatTime';
import type { ProductionConfig, ProductionContext } from '../../domain/production';
import { activeChurchAura, gurjaraMillFoodRate, isCivSupplyTechActive, readCivSupplyData, tuntianFoodPerSoldierPerMin } from '../../domain/productionCivSupply';
import { parseSupplyCount } from '../../domain/productionSupply';
import {
  LEDGER_RESOURCE_ORDER,
  SUPPLY_LIVESTOCK_MAX,
  SUPPLY_TUNTIAN_MAX,
  type ProductionCivSupplyConfig,
  type ProductionSupplyConfig,
  type SupplyFieldErrors,
} from '../../domain/productionSupplyTypes';
import type { GatherRes } from '../../domain/realCost';
import { RES_ZH } from '../../domain/ratings';
import { QtyStepper } from './QtyStepper';
import { SUPPLY_COUNT_ERRORS } from './productionSupplyCopy';

interface ExtraCardProps {
  ctx: ProductionContext;
  config: ProductionConfig;
  supply: ProductionSupplyConfig;
  selected: ReadonlySet<number>;
  fieldErrors: SupplyFieldErrors;
  mode: 'legacy' | 'army';
  syncedTechs: ReadonlySet<number>;
  patchCiv: (part: Partial<ProductionCivSupplyConfig>) => void;
  onToggleCivTech?: (id: number, checked: boolean) => void;
}

function CivFieldError({ id, children }: { id: string; children: string }) {
  return (
    <p className="production-field-error supply-field-error ds-row" id={id}>
      <Icon name="triangle-alert" />
      <span>{children}</span>
    </p>
  );
}

export function GeorgianChurchAuraCard({ ctx, config, supply, mode, patchCiv }: Pick<ExtraCardProps, 'ctx' | 'config' | 'supply' | 'mode' | 'patchCiv'>) {
  const cs = readCivSupplyData();
  if (!cs || config.civ !== cs.fortifiedChurch.civ || config.age < cs.fortifiedChurch.age) return null;
  const churchBld = ctx.core.buildingById[cs.fortifiedChurch.building];
  const aura = activeChurchAura(config.civ, config.age, supply.civSpecific);
  const mulText = cs.fortifiedChurch.workRateMultiplier.toFixed(2);
  const toggleRes = (res: GatherRes) => {
    const next = aura.includes(res) ? aura.filter((item) => item !== res) : LEDGER_RESOURCE_ORDER.filter((item) => item === res || aura.includes(item));
    patchCiv({ churchAura: next });
  };
  return (
    <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
      <div className="supply-section-head ds-row-wrap-between">
        <h3 id="supply-civ-title">
          {churchBld ? <BuildingIcon b={churchBld} /> : <Icon name="church" />}
          <span>
            格鲁吉亚专属 · 强化教堂 <span className="num nw">{cs.fortifiedChurch.radiusTiles} 格</span>光环
          </span>
        </h3>
        <span className={`supply-badge num nw${aura.length > 0 ? ' is-active' : ''}`} data-testid="supply-civ-badge">
          {aura.length > 0 ? `已覆盖 ${aura.length} 项 · ×${mulText}` : '未覆盖'}
        </span>
      </div>
      <div className="supply-civ-actions ds-wrap">
        <button type="button" className="btn" onClick={() => patchCiv({ churchAura: [...LEDGER_RESOURCE_ORDER] })}>
          全选 4 项
        </button>
        <button type="button" className="btn" onClick={() => patchCiv({ churchAura: [] })}>
          清空覆盖
        </button>
      </div>
      <div className="church-aura-grid ds-grid-2" role="group" aria-label="强化教堂光环覆盖资源">
        {LEDGER_RESOURCE_ORDER.map((res) => {
          const checked = aura.includes(res);
          return (
            <label key={res} className={`ds-subcard ds-row church-aura-tile${checked ? ' is-checked' : ''}`}>
              <input type="checkbox" checked={checked} onChange={() => toggleRes(res)} />
              <StatIcon k={RK[res] ?? ''} t="" />
              <span className="church-aura-tile-body ds-stack-md">
                <strong>{RES_ZH[res]}村民</strong>
                <small>
                  {checked ? (
                    <>
                      已覆盖 · <span className="num nw">×{mulText}</span>
                    </>
                  ) : (
                    '未覆盖 · 基础速率'
                  )}
                </small>
              </span>
            </label>
          );
        })}
      </div>
      <p className="note">
        仅对已勾选资源区的陆上村民工作率 <span className="num nw">×{mulText}</span>（经往返折损重算）；多座教堂不叠加，不作用于渔船与圣物。
        {mode === 'army' ? '军团模式下不影响来源阵容。' : ''}
      </p>
    </section>
  );
}

export function GurjaraMillCard({
  ctx,
  config,
  supply,
  fieldErrors,
  patchCiv,
}: Pick<ExtraCardProps, 'ctx' | 'config' | 'supply' | 'fieldErrors' | 'patchCiv'>) {
  const cs = readCivSupplyData();
  if (!cs || config.civ !== cs.gurjaraMill.civ || config.age < cs.gurjaraMill.age) return null;
  const millBld = ctx.core.buildingById[cs.gurjaraMill.millUnits[0] ?? 68];
  const sheepRaw = supply.civSpecific?.millSheep ?? '0';
  const cowsRaw = supply.civSpecific?.millCows ?? '0';
  const sheepInvalid = Boolean(fieldErrors.millSheep);
  const cowsInvalid = Boolean(fieldErrors.millCows);
  const anyInvalid = sheepInvalid || cowsInvalid;
  const sheepCount = parseSupplyCount(sheepRaw) ?? 0;
  const cowsCount = parseSupplyCount(cowsRaw) ?? 0;
  const mill = gurjaraMillFoodRate(sheepCount, cowsCount);
  const sheepFood = cs.gurjaraMill.livestock.sheep.food;
  const cowFood = cs.gurjaraMill.livestock.cow.food;

  return (
    <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
      <div className="supply-section-head ds-row-wrap-between">
        <h3 id="supply-civ-title">
          {millBld ? <BuildingIcon b={millBld} /> : <Icon name="info" />}
          <span>瞿折罗专属 · 磨坊驻扎牲畜</span>
        </h3>
        <span className={`supply-badge num nw${anyInvalid ? ' is-warn' : mill.totalCount > 0 ? ' is-active' : ''}`} data-testid="supply-civ-badge">
          {anyInvalid ? '待修正数量' : mill.totalCount > 0 ? `外供 +${num(mill.foodPerMin)} 食/分` : '未驻扎 · +0 食/分'}
        </span>
      </div>
      <div className="supply-grid-2 ds-grid-2">
        <div className="production-field">
          <label htmlFor="production-supply-mill-sheep">
            绵羊类（<span className="num nw">{sheepFood} 食/只</span> · <span className="num nw">0–{SUPPLY_LIVESTOCK_MAX}</span>）
          </label>
          <QtyStepper
            id="production-supply-mill-sheep"
            value={sheepRaw}
            bounds={{ min: 0, max: SUPPLY_LIVESTOCK_MAX }}
            inputLabel="绵羊类数量"
            decrementLabel="绵羊类数量减 1"
            incrementLabel="绵羊类数量加 1"
            invalid={sheepInvalid}
            describedBy={sheepInvalid ? 'production-supply-mill-sheep-error' : undefined}
            onChange={(millSheep) => patchCiv({ millSheep })}
          />
          {sheepInvalid && <CivFieldError id="production-supply-mill-sheep-error">{SUPPLY_COUNT_ERRORS.millSheep}</CivFieldError>}
        </div>
        <div className="production-field">
          <label htmlFor="production-supply-mill-cows">
            牛类（<span className="num nw">{cowFood} 食/只</span> · <span className="num nw">0–{SUPPLY_LIVESTOCK_MAX}</span>）
          </label>
          <QtyStepper
            id="production-supply-mill-cows"
            value={cowsRaw}
            bounds={{ min: 0, max: SUPPLY_LIVESTOCK_MAX }}
            inputLabel="牛类数量"
            decrementLabel="牛类数量减 1"
            incrementLabel="牛类数量加 1"
            invalid={cowsInvalid}
            describedBy={cowsInvalid ? 'production-supply-mill-cows-error' : undefined}
            onChange={(millCows) => patchCiv({ millCows })}
          />
          {cowsInvalid && <CivFieldError id="production-supply-mill-cows-error">{SUPPLY_COUNT_ERRORS.millCows}</CivFieldError>}
        </div>
      </div>
      {!anyInvalid && mill.totalCount > mill.capacityPerMill && (
        <p className="supply-civ-banner is-warn" data-testid="supply-gurjara-cap-hint">
          已驻扎 <span className="num nw">{mill.totalCount} 只</span>（超单磨坊 <span className="num nw">{mill.capacityPerMill} 只</span>
          上限）：每座磨坊最多驻扎 <span className="num nw">{mill.capacityPerMill} 只</span>，当前需至少 <span className="num nw">{mill.minMills} 座</span>
          磨坊；递减按全磨坊合计结算，分放不额外增产。
        </p>
      )}
      <p className="note">黑暗时代起可用；按满额未消耗家畜与官方全局对数递减公式抵扣食物，不占供给人口。</p>
    </section>
  );
}

export function WeiTuntianCard({ ctx, config, supply, selected, fieldErrors, mode, syncedTechs, patchCiv, onToggleCivTech }: ExtraCardProps) {
  const cs = readCivSupplyData();
  if (!cs || config.civ !== cs.tuntian.civ || config.age < cs.tuntian.age) return null;
  const techId = cs.tuntian.tech;
  const tech = ctx.core.techById[techId];
  const checked = isCivSupplyTechActive('tuntian', config.civ, config.age, selected, supply.civSpecific);
  const soldiersRaw = supply.civSpecific?.tuntianSoldiers ?? '0';
  const soldiersInvalid = checked && Boolean(fieldErrors.tuntianSoldiers);
  const soldiersCount = parseSupplyCount(soldiersRaw) ?? 0;
  const perSoldier = tuntianFoodPerSoldierPerMin();

  const toggle = (nextChecked: boolean) => {
    if (mode === 'legacy' && onToggleCivTech) onToggleCivTech(techId, nextChecked);
    else patchCiv(nextChecked ? { tuntian: true } : { tuntian: false, tuntianSoldiers: undefined });
  };

  return (
    <section className="supply-section supply-civ-section ds-grid" aria-labelledby="supply-civ-title" data-testid="supply-civ-section">
      <div className="supply-section-head ds-row-wrap-between">
        <h3 id="supply-civ-title">
          {tech ? <TechIcon t={tech} /> : <Icon name="info" />}
          <span>魏专属 · 屯田（常规陆军产食）</span>
        </h3>
        <span
          className={`supply-badge num nw${soldiersInvalid ? ' is-warn' : checked && soldiersCount > 0 ? ' is-active' : ''}`}
          data-testid="supply-civ-badge"
        >
          {!checked ? '未研究' : soldiersInvalid ? '待修正存量' : soldiersCount > 0 ? `外供 +${num(soldiersCount * perSoldier)} 食/分` : '存量 0 · +0 食/分'}
        </span>
      </div>
      <label className="production-checkbox supply-civ-tech">
        <input type="checkbox" id="production-supply-tuntian-toggle" checked={checked} onChange={(event) => toggle(event.target.checked)} />
        <span>
          已研究屯田（每名合资格士兵 <span className="num nw">+{num(perSoldier)} 食/分</span>
          {mode === 'legacy' ? (
            <>
              ，与「已研究科技
              <Icon name="arrow-right" className="ic supply-inline-arrow" />
              城堡」同步
            </>
          ) : null}
          ）{mode === 'army' && checked && syncedTechs.has(techId) && <em className="supply-synced">同步自原账本</em>}
        </span>
      </label>
      {checked && (
        <div className="supply-grid-2 ds-grid-2">
          <div className="production-field">
            <label htmlFor="production-supply-tuntian-soldiers">
              场上合资格陆军存量（<span className="num nw">0–{SUPPLY_TUNTIAN_MAX}</span>）
            </label>
            <QtyStepper
              id="production-supply-tuntian-soldiers"
              value={soldiersRaw}
              bounds={{ min: 0, max: SUPPLY_TUNTIAN_MAX }}
              inputLabel="场上合资格陆军存量"
              decrementLabel="合资格陆军存量减 1"
              incrementLabel="合资格陆军存量加 1"
              invalid={soldiersInvalid}
              describedBy={soldiersInvalid ? 'production-supply-tuntian-soldiers-error' : undefined}
              onChange={(tuntianSoldiers) => patchCiv({ tuntianSoldiers })}
            />
            {soldiersInvalid && <CivFieldError id="production-supply-tuntian-soldiers-error">{SUPPLY_COUNT_ERRORS.tuntianSoldiers}</CivFieldError>}
          </div>
          <div className="supply-civ-note-box ds-subcard">
            <strong>合资格与人口口径</strong>
            <p className="note">仅限步兵、弓手、骑兵等常规陆军（不含攻城武器、战船、僧侣、英雄与村民）。</p>
          </div>
        </div>
      )}
      <p className="note">与训练行每分钟产兵数及军团原阵容数量独立，存量为 0 时贡献为 0；已有士兵不计入新增后勤供给人口。</p>
    </section>
  );
}
