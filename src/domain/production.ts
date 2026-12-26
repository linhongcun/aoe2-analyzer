/** issue 204 稳态连续训练。游戏数值只读固定 eco / effects；不修改旧真实费用默认口径。 */
import { ECO as eco } from '../data/eco';
import { civByEn, type Core } from '../data';
import { DAT, type DatEco } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { matchingGenericFx } from './effects';
import { AGE_ZH } from './ratings';
import { unitCost } from './unitCost';
import { gatherModel, gatherUnsupportedSources, hasGatherAttrEffect, type GatherRes } from './realCost';
import { isEconomicBonusText, mergeProductionEcoWarnings, resolveGatherBonusIdx } from './productionWarnings';
import { mapucheSettlementWarningLabel, resolveCivTrainingAppliedLabel } from './productionLabels';
export { mergeProductionEcoWarnings, resolveGatherBonusIdx };
import type { Cost, Tech, Trees, Unit } from './types';
import { buildingAge, litTreeIds, trainingUnitAge } from './availabilityAge';
import { productionTechAge } from './productionTechAge';
import { CUMAN_MERCENARY_KIPCHAK_ID, isAgeTech, NON_PRICING_RESOURCE_SET, TC_BY_AGE, VILLAGER_CLASS, VILLAGER_UNIT_ID } from './gameIds';
import { trainingCycle, type TrainingCycleOp } from './trainingCycle';
import { formatProductionNumber, ratePerMinute } from './formatTime';
import { toggleSelected } from './prereq';
import { unitTrainCount } from './trainBatch';
import { MAPUCHE_CIV, MAPUCHE_SETTLEMENT_UNITS, SETTLEMENT, trainingAtBuilding } from './unitTrainingSites';
import { requiredTrainingUnlockTech, TRAINING_UNLOCK_TECH_ID_SET, TRAINING_UNLOCK_TECH_IDS } from './trainingUnlocks';
import { productionSupplyGather } from './productionSupplyGather';
import { isCivSupplyTech } from './productionCivSupply';
import { applySupplyToResources, validateProductionSupply } from './productionSupply';
import { decodeProductionBase, decodeProductionBaseWithDiagnostics, encodeProductionBase } from './productionSupplyCodec';
import type { ProductionCalculateOptions, ProductionSupplyConfig, ProductionSupplyLedger } from './productionSupplyTypes';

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
const task = { Food: 'farm', Wood: 'wood', Gold: 'gold', Stone: 'stone' } as const;
const costAttrs: Record<number, GatherRes | 'all'> = { 100: 'all', 103: 'Food', 104: 'Wood', 105: 'Gold', 106: 'Stone' };
const unique = (s: string[]) => [...new Set(s)];

/** 文明专属的采集科技（仅由持续生产主工具按需勾选，不并入通用 ecoTechs）。 */
export function isCivEcoTech(id: number): boolean {
  return !!eco.civEcoTechs && Object.hasOwn(eco.civEcoTechs, String(id));
}

export { productionTechAge };
function isGatherTech(t: Tech, civ?: string) {
  if (hasGatherAttrEffect(eco.ecoTechs[t.id]?.effects)) return true;
  const civTech = civ ? eco.civEcoTechs?.[t.id] : undefined;
  return !!civTech && civTech.civ === civ && hasGatherAttrEffect(civTech.effects);
}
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
  const entries = (DAT.civs[config.civ]?.bonus ?? []).filter((r) => r.age <= config.age);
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
  return (ctx.trees.t[config.civ] ?? [])
    .filter((block) => {
      const b = ctx.core.buildingById[block[0]];
      if (!b || !b.civs.includes(config.civ)) return false;
      const site = trainingAtBuilding(u, b.id);
      if (site ? !site.civs.includes(config.civ) : !data.at.includes(b.id)) return false;
      if (buildingAge(b, config.civ, ctx.trees) > config.age) return false;
      const cell = block[3].find((c) => c[2] === 'u' && c[3] === u.id && c[4] === 1);
      if (!cell) return false;
      // 训练时代包含文明提前解锁与长矛兵下限。
      if (trainingUnitAge(config.civ, u.id, u.age) > config.age) return false;
      // 统一按 trainingUnlocks 核验训练解锁门槛（含条件建筑与化学等全局解锁）。
      const requiredUnlock = site?.tech ?? requiredTrainingUnlockTech(u.id, b.id);
      if (requiredUnlock !== undefined && !selected.has(requiredUnlock)) return false;
      return true;
    })
    .map((b) => b[0]);
}
export function productionUnits(ctx: ProductionContext, config: ProductionConfig): Unit[] {
  return ctx.core.units.filter((u) => productionBuildings(ctx, config, u).length > 0);
}

type EcoEffect = CivEcoRow['effects'][number];
function matches(e: EcoEffect, u: Unit) {
  return (
    e.target === `unit:${u.id}` ||
    e.target === `class:${eco.units[u.id]?.class}` ||
    (u.id === VILLAGER_UNIT_ID && ['villager', `class:${VILLAGER_CLASS}`].includes(e.target ?? ''))
  );
}
function buildingTarget(building: number, age: number) {
  if (building === TC_BY_AGE[0]!) return TC_BY_AGE[age - 1] ?? building;
  if (building === 45) return [45, 133, 47, 51][age - 1] ?? building;
  return building;
}
function selectedTechEffects(ctx: ProductionContext, sel: Set<number>, civ: string) {
  return [...sel].map((id) => ctx.core.techById[id]).filter((t): t is Tech => !!t && !isGatherTech(t, civ) && !isCivSupplyTech(t.id, civ));
}
const VALID_PRODUCTION_OPS = new Set(['set', 'mul', 'add']);

function isValidProductionEcoEffect(e: DatEco): boolean {
  if (!VALID_PRODUCTION_OPS.has(e.op) || !Number.isFinite(e.v)) return false;
  if (e.op === 'mul' && e.v <= 0) return false;
  if ((e.a === 13 || e.a === 101) && e.op === 'set' && e.v <= 0) return false;
  return true;
}

function isValidProductionTimeEffect(f: { op?: string; v: number }): boolean {
  const op = f.op ?? 'add';
  if (!VALID_PRODUCTION_OPS.has(op) || !Number.isFinite(f.v)) return false;
  if ((op === 'mul' || op === 'set') && f.v <= 0) return false;
  return true;
}

function relevantTechEffects(t: Tech): DatEco[] {
  return (DAT.techs[t.en]?.eco ?? []).filter((e) => e.a !== undefined && (costAttrs[e.a] || e.a === 101 || e.a === 13));
}

const MAPUCHE_SETTLEMENT_TECH_IDS: readonly number[] = [1405, 1406, 1407];
const CONSCRIPTION_TECH_ID = 315;

function mapucheSettlementMultipliers(
  unitId: number,
  age: number,
  rows = eco.civEco[MAPUCHE_CIV] ?? [],
): { ops: TrainingCycleOp[]; cumulative: number; applied: boolean; invalidLabels: string[] } {
  const ops: TrainingCycleOp[] = [];
  const invalidLabels: string[] = [];
  let cumulative = 1;
  let applied = false;
  const settlementRows = rows
    .filter((r) => r.tech !== undefined && MAPUCHE_SETTLEMENT_TECH_IDS.includes(r.tech) && r.age <= age)
    .sort((a, b) => a.age - b.age || (a.tech ?? 0) - (b.tech ?? 0));
  for (const r of settlementRows) {
    const relevant = r.effects.filter((e) => e.kind === 'attr' && e.attr === 'trainTime' && e.target === `unit:${unitId}`);
    if (!relevant.length) continue;
    if (relevant.some((e) => e.op !== 'mul' || !Number.isFinite(e.v) || (e.v ?? 0) <= 0)) {
      invalidLabels.push(mapucheSettlementWarningLabel(r.age));
      continue;
    }
    for (const e of relevant) {
      ops.push({ kind: 'train', op: 'mul', v: e.v! });
      cumulative *= e.v!;
    }
    applied = true;
  }
  return { ops, cumulative, applied, invalidLabels };
}

/** 马普切聚落三时代累计倍率汇总；对全部 5 个聚落单位核验完整一致，缺失、非法或不一致时 fail-closed 返回 null。 */
export function mapucheSettlementFooterSummary(
  rows = eco.civEco[MAPUCHE_CIV] ?? [],
): { feudal: number; castle: number; imperial: number; imperialApproxOne: boolean } | null {
  let ref: [number, number, number] | null = null;
  for (const { id } of MAPUCHE_SETTLEMENT_UNITS) {
    const vals: number[] = [];
    for (const age of [2, 3, 4] as const) {
      const res = mapucheSettlementMultipliers(id, age, rows);
      if (res.invalidLabels.length > 0 || !res.applied || res.ops.length !== age - 1 || !Number.isFinite(res.cumulative) || res.cumulative <= 0) {
        return null;
      }
      vals.push(res.cumulative);
    }
    const tuple = vals as [number, number, number];
    if (!ref) ref = tuple;
    else if (tuple.some((v, i) => Math.abs(v - ref![i]!) > 1e-12)) return null;
  }
  if (!ref) return null;
  const [feudal, castle, imperial] = ref;
  return { feudal, castle, imperial, imperialApproxOne: Math.abs(imperial - 1) > 1e-9 && Math.abs(imperial - 1) < 0.005 };
}

/** 马普切聚落各可用时代（不含科技）的实际训练秒数，与持续生产同源同浮点顺序。 */
export function mapucheSettlementUnitTimes(unit: Pick<Unit, 'id' | 'age'>): { age: number; seconds: number }[] {
  const data = eco.units[unit.id];
  if (!data) return [];
  const base = data.timeAt?.[SETTLEMENT] ?? data.trainTime;
  const minAge = trainingUnitAge(MAPUCHE_CIV, unit.id, unit.age);
  const out: { age: number; seconds: number }[] = [];
  for (let age = minAge; age <= 4; age++) {
    const { ops, invalidLabels } = mapucheSettlementMultipliers(unit.id, age);
    if (invalidLabels.length > 0) continue;
    const seconds = trainingCycle(base, ops).seconds;
    if (Number.isFinite(seconds) && seconds > 0) out.push({ age, seconds });
  }
  return out;
}

export interface ProductionLine {
  unit: Unit;
  building: number;
  count: number;
  /** 每批训练产出数（默认 1，成对训练单位为 2） */
  trainCount: number;
  cost: Cost;
  seconds: number;
  /** 每分钟训练批数（对数）；常规单位等于 perMinute */
  batchesPerMinute: number;
  /** 每分钟实际产出只数（batchesPerMinute × trainCount） */
  perMinute: number;
  spend: Record<GatherRes, number>;
  applied: string[];
  rowWarnings: string[];
}
export interface ProductionResult {
  lines: ProductionLine[];
  errors: string[];
  warnings: string[];
  applied: string[];
  resources: { key: GatherRes; spend: number; income: number; villagers: number; rounded: number }[];
  total: number;
  techs: Set<number>;
  supply?: ProductionSupplyLedger;
}
export function calculateProduction(ctx: ProductionContext, config: ProductionConfig, options?: ProductionCalculateOptions): ProductionResult {
  const errors: string[] = [],
    warnings: string[] = [],
    applied: string[] = [],
    lines: ProductionLine[] = [];
  const sel = effectiveProductionTechs(ctx, config);
  if (civByEn(config.civ) === undefined) errors.push('文明不存在，请重新选择。');
  if (![1, 2, 3, 4].includes(config.age)) errors.push('时代无效。');
  if (![config.walk, config.farm].every((n) => Number.isFinite(n) && n >= 0 && n <= 10)) errors.push('采集距离须在 0–10 格之间。');
  if (config.rows.length > PRODUCTION_LIMIT) errors.push(`最多添加 ${PRODUCTION_LIMIT} 条需求。`);
  const availableTechs = new Set(productionTechs(ctx, config).map((t) => t.id));
  if (config.techs.some((id) => !availableTechs.has(id))) errors.push('方案含当前文明或时代不可用的科技，请清除不可用科技。');
  const supplyConfig = config.supply?.enabled === true ? config.supply : undefined;
  if (supplyConfig) errors.push(...validateProductionSupply(ctx, config, supplyConfig).errors);
  const gatherOpts = { techIds: sel, availableTechIds: litTreeIds(ctx.trees, config.civ, 't'), farmTiles: config.farm };
  const gather = gatherModel(config.age, config.civ, { ...gatherOpts, walkTiles: config.walk, includeCivEcoTechs: true });
  const effectiveSupplyConfig =
    supplyConfig && config.civ === 'Hindustanis' && config.age >= 3 && sel.has(506) && supplyConfig.grandTrunkRoad !== true
      ? { ...supplyConfig, grandTrunkRoad: true as const }
      : supplyConfig;
  const supplyGather = effectiveSupplyConfig ? productionSupplyGather({ ...config, supply: effectiveSupplyConfig }, sel) : null;
  const khmerNonFarmSupply = Boolean(supplyGather && effectiveSupplyConfig && config.civ === 'Khmer' && effectiveSupplyConfig.foodTask !== 'farm');
  if (supplyGather) {
    for (const item of gather.applied) {
      if (item.source && supplyGather.handledBonusTexts.has(item.source)) continue;
      if (khmerNonFarmSupply && item.label.includes('农田免回仓')) continue;
      applied.push(item.label);
    }
    applied.push(...supplyGather.appliedLabels);
  } else {
    applied.push(...gather.applied.map((x) => x.label));
  }
  // .dat 还有存放收益等资源指令，不能只扫描旧真实费用支持的属性号而静默漏掉；同源项按 DAT 归属合并为一条。
  const civ = civByEn(config.civ);
  const appliedSources = new Set(
    supplyGather
      ? gather.applied
          .filter((x) => !(khmerNonFarmSupply && x.label.includes('农田免回仓')))
          .map((x) => x.source)
      : gather.applied.map((x) => x.source),
  );
  for (const text of supplyGather?.handledBonusTexts ?? []) appliedSources.add(text);
  const unsupportedGather = gatherUnsupportedSources(config.age, config.civ, gatherOpts).filter((source) => {
    if (supplyGather?.handledUnsupportedKeys.has(source.key)) return false;
    if (khmerNonFarmSupply && source.key === 'task:farm:workRate') return false;
    return true;
  });
  const khmerFarmBonusText = khmerNonFarmSupply ? civ?.bon[1] : undefined;
  const warningsCivBon = khmerFarmBonusText ? (civ?.bon ?? []).filter((t) => t !== khmerFarmBonusText) : (civ?.bon ?? []);
  warnings.push(...mergeProductionEcoWarnings(unsupportedGather, warningsCivBon, appliedSources, DAT.civs[config.civ]?.bonus ?? []));
  if (civ && isEconomicBonusText(civ.tb)) warnings.push(`${civ.tb}：本文明团队经济机制未计入。`);
  const selectedTechs = selectedTechEffects(ctx, sel, config.civ);
  const selectedTechNames = new Set([...sel].map((id) => ctx.core.techById[id]?.en).filter((en): en is string => !!en));
  const conscriptionTargetsSettlement = DAT.techs.Conscription?.eco.some((e) => e.a === 13 && e.t?.includes(SETTLEMENT)) ?? false;
  config.rows.forEach((row, index) => {
    const label = `需求 ${index + 1}`;
    const u = ctx.core.unitById[row.unit];
    if (!/^\d+$/.test(row.count) || +row.count > BUILDING_LIMIT) {
      errors.push(`${label}：建筑数量须为 0–${BUILDING_LIMIT} 的整数。`);
      return;
    }
    if (!u || !productionBuildings(ctx, config, u).includes(row.building)) {
      errors.push(`${label}：单位或生产建筑在当前文明、时代和科技方案下不可用，请重新选择。`);
      return;
    }
    const data = eco.units[u.id]!;
    const notes: string[] = [];
    const rowWarnings: string[] = [];
    const base = data.timeAt?.[row.building] ?? data.trainTime;
    const cycleOps: TrainingCycleOp[] = [];
    const targetBuilding = buildingTarget(row.building, config.age);
    for (const r of eco.civEco[config.civ] ?? []) {
      if (r.age > config.age) continue;
      if (config.civ === MAPUCHE_CIV && r.tech !== undefined && MAPUCHE_SETTLEMENT_TECH_IDS.includes(r.tech)) continue;
      const relevant = r.effects.filter(
        (e) => e.kind === 'attr' && ((e.attr === 'trainTime' && matches(e, u)) || (e.attr === 'workRate' && e.target === `unit:${targetBuilding}`)),
      );
      if (!relevant.length) continue;
      const needed = (r.requires ?? []).filter((id) => !!ctx.core.techById[id] && !isAgeTech(id));
      if (needed.some((id) => !sel.has(id))) continue;
      const appliedLabel = resolveCivTrainingAppliedLabel(config.civ, config.age, ctx.core.buildingById[row.building]?.zh, r, relevant);
      if (relevant.some((e) => e.op !== 'mul' || !Number.isFinite(e.v) || (e.v ?? 0) <= 0)) {
        warnings.push(`${appliedLabel}：训练效果未核实，未计入。`);
        continue;
      }
      for (const e of relevant) cycleOps.push({ kind: e.attr === 'trainTime' ? 'train' : 'work', op: 'mul', v: e.v! });
      notes.push(appliedLabel);
    }
    if (config.civ === MAPUCHE_CIV && row.building === SETTLEMENT) {
      const settlement = mapucheSettlementMultipliers(u.id, config.age);
      for (const invalidLabel of settlement.invalidLabels) warnings.push(`${invalidLabel}：训练效果未核实，未计入。`);
      cycleOps.push(...settlement.ops);
      if (settlement.applied) notes.push(`聚落训练时间 ×${formatProductionNumber(settlement.cumulative)}（马普切，至${AGE_ZH[config.age]}累计）`);
    }
    const costTechs: { id: number; en: string; zh: string }[] = [];
    for (const t of selectedTechs) {
      const d = DAT.techs[t.en];
      const effects = relevantTechEffects(t).filter((e) => e.t?.includes(u.id) || (e.a === 13 && e.t?.includes(row.building)));
      const time =
        d?.rules
          .filter((r) => !r.b && r.t.includes(u.id))
          .flatMap((r) => r.fx)
          .filter((f) => f.s === 'bt') ?? [];
      if (!effects.length && !time.length) continue;
      // 按单条效果过滤：非法 op 或非正/非有限倍率仍整项跳过；
      // 仅含白名单非生产/非计价资源标记（如 res:203 地图探索）静默放行；
      // 含白名单外未解码资源标记（如 res:33）但至少一条合法生产/费用效果生效时放行并给出估算告警。
      const hasInvalid = effects.some((e) => !isValidProductionEcoEffect(e)) || time.some((f) => !isValidProductionTimeEffect(f));
      if (hasInvalid) {
        warnings.push(`${t.zh}：含未解码的资源或条件效果，生产效果整项未计入。`);
        continue;
      }
      const hasUnknownRes = d?.eco.some((e) => e.res !== undefined && !NON_PRICING_RESOURCE_SET.has(e.res)) ?? false;
      for (const e of effects) {
        if (e.a === 13 && e.t?.includes(row.building)) cycleOps.push({ kind: 'work', op: e.op, v: e.v });
        else if (e.a === 101 && e.t?.includes(u.id)) cycleOps.push({ kind: 'train', op: e.op, v: e.v });
      }
      for (const f of time) cycleOps.push({ kind: 'train', op: f.op, v: f.v });
      costTechs.push({ id: t.id, en: t.en, zh: t.zh });
      notes.push(t.zh);
      if (hasUnknownRes) {
        warnings.push(`${t.zh}：已按可解码生产或费用效果计入；另含未解码资源或条件效果，结果仅为估算。`);
      }
    }
    for (const g of matchingGenericFx(u, false, config.age, (name) => selectedTechNames.has(name), config.civ)) {
      let appliedGenericBt = false;
      for (const f of g.fx) {
        if (f.s !== 'bt') continue;
        const op = f.op ?? 'add';
        if (!['set', 'mul', 'add'].includes(op) || !Number.isFinite(f.v) || ((op === 'mul' || op === 'set') && f.v <= 0)) {
          warnings.push(`${AGE_ZH[g.age] ?? `时代 ${g.age}`}自动训练时间修正：训练效果未核实，未计入。`);
          continue;
        }
        cycleOps.push({ kind: 'train', op, v: f.v });
        appliedGenericBt = true;
      }
      if (appliedGenericBt) notes.push(`${AGE_ZH[g.age] ?? `时代 ${g.age}`}自动训练时间修正`);
    }
    if (row.building === SETTLEMENT && sel.has(CONSCRIPTION_TECH_ID) && !conscriptionTargetsSettlement) {
      rowWarnings.push('征招不作用于聚落，本行训练时间未加快。');
    }
    const priced = unitCost({ id: u.id, cost: data.cost }, config.civ, config.age, costTechs);
    notes.unshift(...priced.discount.applied.map((x) => x.text));
    warnings.push(...priced.discount.unsupported.map((x) => `${x.text || '文明训练费用折扣'}：折扣未计入。`));
    const cost = priced.cost;
    const seconds = trainingCycle(base, cycleOps).seconds;
    if (!Number.isFinite(seconds) || seconds <= 0) {
      errors.push(`${label}：无法核实有效训练时间，未计算。`);
      return;
    }
    const count = +row.count,
      trainCount = unitTrainCount(u),
      batchesPerMinute = ratePerMinute(count, seconds),
      perMinute = batchesPerMinute * trainCount;
    const spend = Object.fromEntries(PRODUCTION_RES.map((r) => [r, (cost[r] ?? 0) * batchesPerMinute])) as Record<GatherRes, number>;
    lines.push({
      unit: u,
      building: row.building,
      count,
      trainCount,
      cost,
      seconds,
      batchesPerMinute,
      perMinute,
      spend,
      applied: unique(notes),
      rowWarnings: unique(rowWarnings),
    });
  });
  const spendTotals = Object.fromEntries(PRODUCTION_RES.map((key) => [key, errors.length ? 0 : lines.reduce((total, l) => total + l.spend[key], 0)])) as Record<
    GatherRes,
    number
  >;
  const resources = PRODUCTION_RES.map((key) => {
    const spend = spendTotals[key];
    const income = ratePerMinute(gather.rate[task[key]], 1);
    const villagers = income > 0 && Number.isFinite(income) ? spend / income : 0;
    const rounded = villagers > 0 ? Math.max(0, Math.ceil(villagers - 1e-9)) : 0;
    return { key, spend, income, villagers, rounded };
  });
  const supplyLedger =
    effectiveSupplyConfig && supplyGather
      ? applySupplyToResources(resources, spendTotals, supplyGather, config, effectiveSupplyConfig, errors, options, sel, applied)
      : undefined;
  if (sel.has(14) || sel.has(13) || sel.has(12)) warnings.push('磨坊科技的农田食物容量收益未计入；本模型不计农田补种，重犁携带量效果仍按数据计入。');
  if (effectiveSupplyConfig && errors.length === 0 && supplyLedger && supplyLedger.entities.fishingShips > 0 && effectiveSupplyConfig.fishSource === 'trap') {
    warnings.push(
      config.civ === 'Malay'
        ? '养鱼场的建造与续建木材消耗未计入（马来享有约三分之一造价减免与 2130 食物容量加成，实际扣木取整待客户端核实；本模型不计补建伐木工）。'
        : '养鱼场的建造与续建木材消耗未计入（通用单座基础造价 100 木，本模型不计补建伐木工，实际需额外预留木材）。',
    );
  }
  return {
    lines,
    errors,
    warnings: unique(warnings),
    applied: unique(applied),
    resources,
    total: resources.reduce((n, r) => n + r.rounded, 0),
    techs: sel,
    ...(supplyLedger ? { supply: supplyLedger } : {}),
  };
}

export function encodeProduction(config: ProductionConfig): string {
  return encodeProductionBase(config);
}
export function decodeProduction(search: string): { config: ProductionConfig; errors: string[] } {
  return decodeProductionBase(search, DEFAULT_PRODUCTION, PRODUCTION_LIMIT, (civ) => civByEn(civ) !== undefined);
}

export function decodeProductionWithDiagnostics(search: string): { config: ProductionConfig; errors: string[]; rawInvalid: import('./productionSupplyCodec').RawInvalidFields } {
  return decodeProductionBaseWithDiagnostics(search, DEFAULT_PRODUCTION, PRODUCTION_LIMIT, (civ) => civByEn(civ) !== undefined);
}
