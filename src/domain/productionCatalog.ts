/**
 * 持续生产轻量目录与文明供给元数据读取/校验（issue 2636）。
 * 归入 vite.config.ts production-core；严禁静态导入 production.ts / productionCivSupply.ts / frontlineBuildings.ts。
 */
import { ECO as eco } from '../data/eco';
import type { Core } from '../data';
import { DAT } from './datEffects';
import type { CivSupplyData } from './ecoTypes';
import { buildingAge, litTreeIds, trainingUnitAge, treeBlocks } from './availabilityAge';
import { productionTechAge } from './productionTechAge';
import { CUMAN_MERCENARY_KIPCHAK_ID, TC_BY_AGE, VILLAGER_UNIT_ID } from './gameIds';
import { toggleSelected } from './prereq';
import { hasGatherAttrEffect } from './realCost';
import { requiredTrainingUnlockTech, TRAINING_UNLOCK_TECH_ID_SET, TRAINING_UNLOCK_TECH_IDS } from './trainingUnlocks';
import type { Tech, Trees, Unit } from './types';
import { trainingAtBuilding } from './unitTrainingSites';
import { LEDGER_RESOURCE_ORDER, type ProductionSupplyConfig } from './productionSupplyTypes';
import type { FrontlineBuildingRow } from './frontlineRoute';

export const PRODUCTION_RES = ['Food', 'Wood', 'Gold', 'Stone'] as const;
export const PRODUCTION_LIMIT = 12;
export const BUILDING_LIMIT = 100;
export const DEFAULT_PRODUCTION_COUNT = '1';
/** 只决定能否训练的科技。统一派生自 trainingUnlocks 单一真源，保持对外导出兼容。 */
export const PRODUCTION_UNLOCK_TECH_IDS = TRAINING_UNLOCK_TECH_IDS;

export interface ProductionRow {
  unit: number;
  building: number;
  count: string;
}
export interface ProductionConfig {
  civ: string;
  age: number;
  techs: number[];
  walk: number;
  farm: number;
  rows: ProductionRow[];
  supply?: ProductionSupplyConfig;
  /** 撒克逊已控城镇中心与城堡数（0..4，缺省 0，issue 2636）。 */
  saxonTcCastles?: number;
  /** 前线拍防御建筑计划（0..3 行，issue 2636）。 */
  frontline?: readonly FrontlineBuildingRow[];
  /** 斯拉夫城堡时代起前线拍建筑是否计入罗斯堡垒 455（issue 2636）。 */
  frontlineDetinets?: boolean;
}
export interface ProductionContext {
  core: Core;
  trees: Trees;
}
export const DEFAULT_PRODUCTION: ProductionConfig = {
  civ: 'Franks',
  age: 3,
  techs: [],
  walk: 3,
  farm: 1,
  rows: [{ unit: VILLAGER_UNIT_ID, building: TC_BY_AGE[0]!, count: DEFAULT_PRODUCTION_COUNT }],
};

const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isPosInt = (v: unknown): v is number => isPos(v) && Number.isSafeInteger(v);
const isIntArrEq = (a: unknown, exp: readonly number[]): boolean =>
  Array.isArray(a) && a.length === exp.length && exp.every((v, i) => a[i] === v);

let cachedSource: unknown;
let cachedValidated: CivSupplyData | null = null;

function isValidKhitanPasture(kp: CivSupplyData['khitanPasture'] | undefined): boolean {
  if (!kp || kp.civ !== 'Khitans' || kp.building !== 1889 || kp.completedUnit !== 1897 || kp.annexBuilding !== 1890 || kp.footprintTiles !== 4 || kp.maxWorkers !== 2 || kp.steadyRateClosed !== false) return false;
  const { baseFood: bf, baseAnimals: ba, foodPerAnimal: fpa, ageFood: af, ageAnimals: aa, upgradeSteps: us, upgradeTechs: ut } = kp;
  if (!isPos(kp.cost?.Wood) || !isPosInt(kp.buildTime) || !isPosInt(bf) || !isPosInt(ba) || !isPosInt(fpa) || bf !== ba * fpa) return false;
  if (!isPos(kp.herders?.female?.workRate) || !isPos(kp.herders?.male?.workRate)) return false;
  if (!Array.isArray(af) || !Array.isArray(aa) || af.length !== 4 || aa.length !== 4 || af[0] !== bf || aa[0] !== ba) return false;
  if (!af.every((f, i) => isPosInt(f) && isPosInt(aa[i]) && f === aa[i]! * fpa)) return false;
  if (!Array.isArray(us) || !Array.isArray(ut) || us.length !== 3 || ut.length !== 3) return false;
  let accF = bf;
  let accA = ba;
  return us.every((s, i) => {
    const tech = [1014, 1013, 1012][i];
    if (ut[i] !== tech || !s || s.tech !== tech || s.age !== i + 2 || !isPosInt(s.addFood) || !isPosInt(s.addAnimals) || s.addFood !== s.addAnimals * fpa) return false;
    accF += s.addFood;
    accA += s.addAnimals;
    return af[i + 1] === accF && aa[i + 1] === accA;
  });
}

export function validateCivSupplyShape(cs: CivSupplyData | undefined): CivSupplyData | null {
  if (!cs) return null;
  const { feitoria, vineyards, paperMoney, fortifiedChurch, gurjaraMill, tuntian, khitanPasture, saxonsDropOff, saxonsFootDiscount } = cs;
  if (
    !feitoria ||
    feitoria.civ !== 'Portuguese' ||
    feitoria.building !== 1021 ||
    feitoria.age !== 4 ||
    !isPosInt(feitoria.population) ||
    !LEDGER_RESOURCE_ORDER.every((r) => isPos(feitoria.ratesPerSecond[r]))
  )
    return null;
  if (
    !vineyards ||
    vineyards.civ !== 'Burgundians' ||
    vineyards.tech !== 754 ||
    vineyards.age !== 3 ||
    !isPos(vineyards.res236) ||
    vineyards.effectFunction !== 14
  )
    return null;
  if (
    !paperMoney ||
    paperMoney.civ !== 'Vietnamese' ||
    paperMoney.tech !== 629 ||
    paperMoney.age !== 4 ||
    !isPos(paperMoney.baseRes266) ||
    paperMoney.effectFunction !== 15 ||
    paperMoney.lumberTiers.length !== 3 ||
    !paperMoney.lumberTiers.every((t) => isPosInt(t.requiresLumberTech) && isPos(t.mul))
  )
    return null;
  if (
    !fortifiedChurch ||
    fortifiedChurch.civ !== 'Georgians' ||
    fortifiedChurch.building !== 1806 ||
    fortifiedChurch.upgradeTech !== 930 ||
    fortifiedChurch.baseEnableTech !== 210 ||
    fortifiedChurch.age !== 3 ||
    fortifiedChurch.effectFunction !== 9 ||
    !isPos(fortifiedChurch.workRateMultiplier) ||
    fortifiedChurch.workRateMultiplier <= 1 ||
    fortifiedChurch.stacks !== false ||
    fortifiedChurch.appliesTo !== 'landVillagers'
  )
    return null;
  if (
    !gurjaraMill ||
    gurjaraMill.civ !== 'Gurjaras' ||
    gurjaraMill.tech !== 856 ||
    !isPosInt(gurjaraMill.capacityPerMill) ||
    !isPos(gurjaraMill.res254) ||
    !isPos(gurjaraMill.formulaDivisor) ||
    gurjaraMill.globalDiminishing !== true ||
    !isPos(gurjaraMill.livestock.sheep.food) ||
    !isPos(gurjaraMill.livestock.cow.food)
  )
    return null;
  if (!tuntian || tuntian.civ !== 'Wei' || tuntian.tech !== 1061 || tuntian.age !== 3 || !isPos(tuntian.res287) || !isPosInt(tuntian.periodSeconds))
    return null;
  if (!isValidKhitanPasture(khitanPasture)) return null;
  if (
    !saxonsDropOff ||
    saxonsDropOff.civ !== 'Saxons' ||
    saxonsDropOff.tech !== 1465 ||
    saxonsDropOff.effectId !== 1465 ||
    saxonsDropOff.age !== 1 ||
    !isIntArrEq(saxonsDropOff.buildings, [68, 562, 584]) ||
    saxonsDropOff.cost.Wood !== 100 ||
    saxonsDropOff.buildTime !== 35 ||
    saxonsDropOff.grant.Food !== 35 ||
    saxonsDropOff.grant.Stone !== 10 ||
    saxonsDropOff.storageFlag !== 8
  )
    return null;
  if (
    !saxonsFootDiscount ||
    saxonsFootDiscount.civ !== 'Saxons' ||
    saxonsFootDiscount.tech !== 1469 ||
    saxonsFootDiscount.effectId !== 1469 ||
    saxonsFootDiscount.builtTech !== 1498 ||
    saxonsFootDiscount.destroyedTech !== 1497 ||
    saxonsFootDiscount.counterRes !== 275 ||
    saxonsFootDiscount.builtEffectFunction !== 38 ||
    saxonsFootDiscount.destroyedEffectFunction !== 39 ||
    !isIntArrEq(saxonsFootDiscount.countBuildings, [82, 109, 71, 141, 142]) ||
    saxonsFootDiscount.age !== 1 ||
    saxonsFootDiscount.stepDiscount !== 0.05 ||
    saxonsFootDiscount.maxStacks !== 4 ||
    saxonsFootDiscount.stacking !== 'linear' ||
    !isIntArrEq(saxonsFootDiscount.targetClasses, [6, 0, 44])
  )
    return null;
  return cs;
}

export function readCivSupplyData(): CivSupplyData | null {
  const cs = eco.civSupply;
  if (cs === cachedSource) return cachedValidated;
  cachedSource = cs;
  cachedValidated = validateCivSupplyShape(cs);
  return cachedValidated;
}

/** 数据驱动判定某科技是否属于文明专属供给科技（754/629/1061），零硬编码 ID。 */
export function isCivSupplyTech(id: number, civ?: string): boolean {
  const cs = readCivSupplyData();
  if (!cs) return false;
  const entries = [cs.vineyards, cs.paperMoney, cs.tuntian] as const;
  return entries.some((entry) => entry.tech === id && (civ === undefined || entry.civ === civ));
}

/** 文明专属的采集科技（仅由持续生产主工具按需勾选，不并入通用 ecoTechs）。 */
export function isCivEcoTech(id: number): boolean {
  return !!eco.civEcoTechs && Object.hasOwn(eco.civEcoTechs, String(id));
}

export { productionTechAge };

export function isGatherTech(t: Tech, civ?: string) {
  if (hasGatherAttrEffect(eco.ecoTechs[t.id]?.effects)) return true;
  const civTech = civ ? eco.civEcoTechs?.[t.id] : undefined;
  return !!civTech && civTech.civ === civ && hasGatherAttrEffect(civTech.effects);
}

const costAttrs: Record<number, 'Food' | 'Wood' | 'Gold' | 'Stone' | 'all'> = { 100: 'all', 103: 'Food', 104: 'Wood', 105: 'Gold', 106: 'Stone' };
const prodTechsCache = new WeakMap<Core, WeakMap<Trees, Map<string, Tech[]>>>();
const freeProdTechsCache = new WeakMap<Core, WeakMap<Trees, Map<string, Set<number>>>>();

function getCacheMap<V>(root: WeakMap<Core, WeakMap<Trees, Map<string, V>>>, core: Core, trees: Trees): Map<string, V> {
  let byTrees = root.get(core);
  if (!byTrees) {
    byTrees = new WeakMap();
    root.set(core, byTrees);
  }
  let byKey = byTrees.get(trees);
  if (!byKey) {
    byKey = new Map();
    byTrees.set(trees, byKey);
  }
  return byKey;
}

export function productionTechs(ctx: ProductionContext, config: Pick<ProductionConfig, 'civ' | 'age'>): Tech[] {
  const cache = getCacheMap(prodTechsCache, ctx.core, ctx.trees);
  const key = `${config.civ}:${config.age}`;
  const cached = cache.get(key);
  if (cached) return [...cached];
  const litTechs = litTreeIds(ctx.trees, config.civ, 't');
  const result = ctx.core.techs.filter((t) => {
    if (!t.civs.includes(config.civ) || productionTechAge(t, config.civ) > config.age || !litTechs.has(t.id)) return false;
    const d = DAT.techs[t.en];
    return (
      isGatherTech(t, config.civ) ||
      isCivSupplyTech(t.id, config.civ) ||
      TRAINING_UNLOCK_TECH_ID_SET.has(t.id) ||
      (!!d &&
        (d.eco.some(
          (e) =>
            e.a !== undefined &&
            ((costAttrs[e.a] && e.t?.some((id) => !!ctx.core.unitById[id])) || (e.a === 13 && e.t?.some((id) => !!ctx.core.buildingById[id]))),
        ) ||
          d.rules.some((r) => !r.b && r.fx.some((f) => f.s === 'bt'))))
    );
  });
  cache.set(key, result);
  return [...result];
}

/** “免费”须原费用的每项资源和研究时间全部归零，不能采用 eco 的零单项费用推断。 */
export function freeProductionTechs(ctx: ProductionContext, config: Pick<ProductionConfig, 'civ' | 'age'>): Set<number> {
  const cache = getCacheMap(freeProdTechsCache, ctx.core, ctx.trees);
  const key = `${config.civ}:${config.age}`;
  const cached = cache.get(key);
  if (cached) return new Set(cached);
  const entries = (Object.hasOwn(DAT.civs, config.civ) ? (DAT.civs[config.civ]?.bonus ?? []) : []).filter((r) => r.age <= config.age);
  const zeroes = entries.flatMap((r) => r.eco).filter((e) => e.tid !== undefined && e.op === 'set' && e.v === 0);
  const resName: Record<string, string> = { Food: '食物', Wood: '木材', Gold: '黄金', Stone: '石料' };
  const result = new Set(
    productionTechs(ctx, config)
      .filter((t) => {
        const zeros = zeroes.filter((e) => e.tid === t.id);
        return (
          zeros.some((e) => e.what === '研究时间') &&
          Object.entries(t.cost)
            .filter(([, v]) => v > 0)
            .every(([r]) => zeros.some((e) => e.what === resName[r]))
        );
      })
      .map((t) => t.id),
  );
  cache.set(key, result);
  return new Set(result);
}

export function effectiveProductionTechs(ctx: ProductionContext, config: ProductionConfig): Set<number> {
  const available = new Set(productionTechs(ctx, config).map((t) => t.id));
  const selected = new Set([...config.techs.filter((id) => available.has(id)), ...freeProductionTechs(ctx, config)]);
  const add = (id: number) => {
    const pre = ctx.core.techById[id]?.pre;
    if (pre && available.has(pre) && !selected.has(pre)) {
      selected.add(pre);
      add(pre);
    }
  };
  [...selected].forEach(add);
  return selected;
}

export function toggleProductionTech(ctx: ProductionContext, config: ProductionConfig, id: number): number[] {
  const sel = effectiveProductionTechs(ctx, config);
  const next = toggleSelected(id, sel, ctx.core.techById, {
    available: new Set(productionTechs(ctx, config).map((t) => t.id)),
    free: freeProductionTechs(ctx, config),
    removeMissing: 'any',
  });
  return [...effectiveProductionTechs(ctx, { ...config, techs: [...next] })];
}

/** 独立生产地点由该文明树格确认；已按固定文明树登记的替换或条件地点共享 unitTrainingSites，其余地点沿用 .dat 训练记录。 */
export function productionBuildings(ctx: ProductionContext, config: ProductionConfig, u: Unit): number[] {
  if (u.id === CUMAN_MERCENARY_KIPCHAK_ID) return [];
  const data = eco.units[u.id];
  if (!data || !u.civs.includes(config.civ)) return [];
  const selected = effectiveProductionTechs(ctx, config);
  return (treeBlocks(ctx.trees, config.civ) ?? [])
    .filter((block) => {
      const b = ctx.core.buildingById[block[0]];
      if (!b || !b.civs.includes(config.civ)) return false;
      const site = trainingAtBuilding(u, b.id);
      if (site ? !site.civs.includes(config.civ) : !data.at.includes(b.id)) return false;
      if (buildingAge(b, config.civ, ctx.trees) > config.age) return false;
      const cell = block[3].find((c) => c[2] === 'u' && c[3] === u.id && c[4] === 1);
      if (!cell) return false;
      if (trainingUnitAge(config.civ, u.id, u.age) > config.age) return false;
      const requiredUnlock = site?.tech ?? requiredTrainingUnlockTech(u.id, b.id);
      if (requiredUnlock !== undefined && !selected.has(requiredUnlock)) return false;
      return true;
    })
    .map((b) => b[0]);
}

export function productionUnits(ctx: ProductionContext, config: ProductionConfig): Unit[] {
  return ctx.core.units.filter((u) => productionBuildings(ctx, config, u).length > 0);
}
