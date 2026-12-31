/** issue 204 稳态连续训练。游戏数值只读固定 eco / effects；不修改旧真实费用默认口径。 */
import { ECO as eco } from '../data/eco';
import { civByEn } from '../data';
import { DAT, type DatEco } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { matchingGenericFx } from './effects';
import { AGE_ZH } from './ratings';
import { unitCost } from './unitCost';
import { gatherModel, gatherUnsupportedSources, type GatherRes } from './realCost';
import { isEconomicBonusText, mergeProductionEcoWarnings, resolveGatherBonusIdx } from './productionWarnings';
import { mapucheSettlementWarningLabel, resolveCivTrainingAppliedLabel } from './productionLabels';
export { mergeProductionEcoWarnings, resolveGatherBonusIdx };
import type { Cost, Tech, Unit } from './types';
import { litTreeIds, trainingUnitAge } from './availabilityAge';
import { productionTechAge } from './productionTechAge';
import { TC_BY_AGE, VILLAGER_CLASS, VILLAGER_UNIT_ID } from './gameIds';
import { trainingCycle, type TrainingCycleOp } from './trainingCycle';
import { formatProductionNumber, ratePerMinute } from './formatTime';
import { unitTrainCount } from './trainBatch';
import { MAPUCHE_CIV, MAPUCHE_SETTLEMENT_UNITS, SETTLEMENT } from './unitTrainingSites';
import { collectUnconditionalPassiveByproducts, productionSupplyGather } from './productionSupplyGather';
import { applyPassiveByproducts, applySupplyToResources, validateProductionSupply, zeroGatherRes } from './productionSupply';
import { decodeProductionBase, decodeProductionBaseWithDiagnostics, encodeProductionBase } from './productionSupplyCodec';
import type { ProductionCalculateOptions, ProductionSupplyLedger, SupplyByproductItem } from './productionSupplyTypes';
import { parseSaxonsDropOffRate } from './productionCivSupply';
import { clampSaxonControlled } from './frontlineRoute';
import {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION,
  DEFAULT_PRODUCTION_COUNT,
  PRODUCTION_LIMIT,
  PRODUCTION_RES,
  PRODUCTION_UNLOCK_TECH_IDS,
  effectiveProductionTechs,
  freeProductionTechs,
  isCivEcoTech,
  isCivSupplyTech,
  isGatherTech,
  productionBuildings,
  productionTechs,
  productionUnits,
  readCivSupplyData,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
  type ProductionRow,
} from './productionCatalog';

export {
  BUILDING_LIMIT,
  DEFAULT_PRODUCTION,
  DEFAULT_PRODUCTION_COUNT,
  PRODUCTION_LIMIT,
  PRODUCTION_RES,
  PRODUCTION_UNLOCK_TECH_IDS,
  effectiveProductionTechs,
  freeProductionTechs,
  isCivEcoTech,
  productionBuildings,
  productionTechAge,
  productionTechs,
  productionUnits,
  toggleProductionTech,
  type ProductionConfig,
  type ProductionContext,
  type ProductionRow,
};
const task = { Food: 'farm', Wood: 'wood', Gold: 'gold', Stone: 'stone' } as const;
const costAttrs: Record<number, GatherRes | 'all'> = { 100: 'all', 103: 'Food', 104: 'Wood', 105: 'Gold', 106: 'Stone' };
const unique = (s: string[]) => [...new Set(s)];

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
import { isAgeTech, NON_PRICING_RESOURCE_SET } from './gameIds';

const VALID_PRODUCTION_OPS = new Set(['set', 'mul', 'add']);

const isValidOpVal = (op: string, v: number, positiveSet: boolean) =>
  VALID_PRODUCTION_OPS.has(op) && Number.isFinite(v) && !(v <= 0 && (op === 'mul' || (positiveSet && op === 'set')));
const isValidProductionEcoEffect = (e: DatEco) => isValidOpVal(e.op, e.v, e.a === 13 || e.a === 101);
const isValidProductionTimeEffect = (f: { op?: string; v: number }) => isValidOpVal(f.op ?? 'add', f.v, true);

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
export interface ProductionResourceSummary {
  key: GatherRes;
  spend: number;
  income: number;
  villagers: number;
  rounded: number;
  netGap?: number;
  surplus?: number;
}
export interface ProductionResult {
  lines: ProductionLine[];
  errors: string[];
  warnings: string[];
  applied: string[];
  resources: ProductionResourceSummary[];
  total: number;
  techs: Set<number>;
  supply?: ProductionSupplyLedger;
  passiveByproducts?: readonly SupplyByproductItem[];
}
export function calculateProduction(ctx: ProductionContext, config: ProductionConfig, options?: ProductionCalculateOptions): ProductionResult {
  const errors: string[] = [],
    warnings: string[] = [],
    applied: string[] = [],
    lines: ProductionLine[] = [];
  const sel = effectiveProductionTechs(ctx, config);
  const civ = civByEn(config.civ);
  if (civ === undefined) errors.push('文明不存在，请重新选择。');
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
  const passive = !effectiveSupplyConfig && !options?.disablePassiveByproducts ? collectUnconditionalPassiveByproducts(config.civ, config.age) : null;
  const khmerNonFarmSupply = Boolean(supplyGather && effectiveSupplyConfig && config.civ === 'Khmer' && effectiveSupplyConfig.foodTask !== 'farm');
  const filteredGather = gather.applied.filter((x) => !(khmerNonFarmSupply && x.label.includes('农田免回仓')));
  for (const item of filteredGather) {
    if (!(supplyGather && item.source && supplyGather.handledBonusTexts.has(item.source))) applied.push(item.label);
  }
  applied.push(...(supplyGather?.appliedLabels ?? passive?.appliedLabels ?? []));
  // .dat 还有存放收益等资源指令，不能只扫描旧真实费用支持的属性号而静默漏掉；同源项按 DAT 归属合并为一条。
  const appliedSources = new Set(filteredGather.map((x) => x.source));
  for (const text of supplyGather?.handledBonusTexts ?? passive?.handledBonusTexts ?? []) appliedSources.add(text);
  const handledKeys = supplyGather?.handledUnsupportedKeys ?? (passive?.handledUnsupportedKeys.length ? new Set(passive.handledUnsupportedKeys) : null);
  const unsupportedGather = gatherUnsupportedSources(config.age, config.civ, gatherOpts).filter((source) => {
    if (handledKeys?.has(source.key)) return false;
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
    const priced = unitCost(
      { id: u.id, cost: data.cost, datClass: u.datClass },
      config.civ,
      config.age,
      costTechs,
      { saxonsControlled: clampSaxonControlled(config.saxonTcCastles) },
    );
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
  // 前线拍防御建筑报价校验：config.frontline 非空而缺有效报价或含 NaN/负值时显式报错（issue 2636）
  const hasFrontline = Boolean(config.frontline && config.frontline.length > 0);
  const frontlineSpend = zeroGatherRes();
  if (hasFrontline) {
    const fq = options?.frontline;
    if (!fq?.valid || !fq.spendTotals || fq.errors?.length) {
      errors.push(...(fq?.errors?.length ? fq.errors : ['前线拍建筑报价缺失或无效，无法合并计算。']));
    } else {
      for (const key of PRODUCTION_RES) {
        const val = fq.spendTotals[key];
        if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
          errors.push('前线拍建筑报价数值无效，无法合并计算。');
          break;
        }
        frontlineSpend[key] = val;
      }
    }
  }
  // 撒克逊 Tech 1465 建点木耗必须在生产账本行生成之前唯一叠加一次（issue 2636）
  let saxonsDropOffWood = 0;
  if (effectiveSupplyConfig && config.civ === 'Saxons') {
    const dropRate = parseSaxonsDropOffRate(effectiveSupplyConfig.civSpecific?.saxonsDropOffRate);
    const cs = readCivSupplyData();
    if (dropRate !== null && dropRate > 0 && cs) {
      saxonsDropOffWood = dropRate * (cs.saxonsDropOff.cost.Wood ?? 0);
    }
  }
  const spendTotals = Object.fromEntries(
    PRODUCTION_RES.map((key) => [
      key,
      errors.length ? 0 : lines.reduce((total, l) => total + l.spend[key], 0) + frontlineSpend[key] + (key === 'Wood' ? saxonsDropOffWood : 0),
    ]),
  ) as Record<GatherRes, number>;
  const resources: ProductionResourceSummary[] = PRODUCTION_RES.map((key) => {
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
  const passiveByproducts =
    !supplyLedger && passive?.edges.length && !errors.length
      ? applyPassiveByproducts(resources, spendTotals, passive.edges, errors)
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
    ...(passiveByproducts ? { passiveByproducts } : {}),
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
