/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」三层经济产能与研究投入引擎（issue 2725）。
 * 严禁导入 sim2d-runtime 或 React；第一层走 calculateProduction，第二层走 gatherModel（显式传 techIds），第三层走 researchResolver。
 */
import type { Core } from '../data';
import { ARMY_RESEARCH } from '../data/armyResearch';
import { ECO } from '../data/eco';
import { hasLitTreeNode } from './availabilityAge';
import { researchPrice, researchResolver } from './armyCost';
import { armyResearchIndex } from './armyResearchRules';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { calculateProduction, DEFAULT_PRODUCTION, type ProductionConfig, type ProductionResult } from './production';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import { gatherModel } from './realCost';
import { makeSimContext } from './simulator';
import {
  resolveCivAntiRamRole,
  resolveFullCombatTechIds,
  type AntiRamCivRoleSpec,
} from './strategyArenaFlankAntiRam';
import type { Trees } from './types';
import { unitCost } from './unitCost';
import { resolveUnitOrFormFromMap } from './unitForm';

export interface FlankAntiRamStoneTier {
  readonly label: string;
  readonly techIds: readonly number[];
  readonly seconds: number;
}

export interface FlankAntiRamStoneLedger {
  readonly needsCastle: boolean;
  readonly startStone: number;
  readonly castleStoneCost: number;
  readonly needStone: number;
  readonly hasShaftMining279: boolean;
  readonly freeEcoTechIds: readonly number[];
  readonly noneSec: number;
  readonly stoneMiningSec: number;
  readonly wheelbarrowStoneSec: number;
  readonly fullCastleNoShaftSec: number;
  readonly fullCastleWithShaftSec: number | null;
  readonly tiers: readonly FlankAntiRamStoneTier[];
}

export interface FlankAntiRamResearchLedger {
  readonly techIds: readonly number[];
  readonly total: number;
  readonly note: string | null;
  /** 波希米亚附注：含攻城技师 377 时的总额（3,100 资）。 */
  readonly bohemiansWithSeTotal?: number;
  /** 孟加拉拆分：仅远程总额、近战三攻追加额、双形态总额、精锐升级零金说明。 */
  readonly bengalisRangedTotal?: number;
  readonly bengalisMeleeAddon?: number;
  readonly bengalisDualTotal?: number;
  readonly bengalisEliteCost?: number;
  /** 蜀拆分：不含兵线升级（100/237）总额。 */
  readonly shuWithoutLineUpgradesTotal?: number;
}

export interface FlankAntiRamProductionLedger {
  readonly available: boolean;
  readonly unavailableReason?: string;
  readonly techIds: readonly number[];
  readonly buildingId: 82 | 87;
  readonly buildingZh: string;
  readonly count: 1 | 2 | 3;
  readonly perMinSingle: number;
  readonly perMinTotal: number;
  readonly trainSecSingle: number;
  readonly foodPerMin: number;
  readonly woodPerMin: number;
  readonly goldPerMin: number;
  readonly totalVillagers: number;
  readonly noFoodCost: boolean;
  readonly foodCost: number;
  readonly woodCost: number;
  readonly goldCost: number;
  readonly rawResult: ProductionResult;
}

const ARMY_RES_INDEX = armyResearchIndex(ARMY_RESEARCH);

function sumCostObj(cost: Readonly<Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>>> | null | undefined): number {
  if (!cost) return 0;
  return (cost.Food ?? 0) + (cost.Wood ?? 0) + (cost.Gold ?? 0) + (cost.Stone ?? 0);
}

/** 计算一组科技 ID（经 researchResolver 闭合与前置去重）在指定文明帝王时代的总研费。 */
export function sumResearchSetTotal(civ: string, age: 3 | 4, requestedIds: Iterable<number>): { readonly ids: number[]; readonly total: number } {
  const resolver = researchResolver(ARMY_RESEARCH, civ, age);
  const all = new Set<number>();
  for (const tid of requestedIds) {
    const c = resolver.resolve(tid);
    if (c.state === 'ready' && !c.error) {
      for (const id of c.ids) all.add(id);
    }
  }
  const sorted = [...all].sort((a, b) => a - b);
  let total = 0;
  const pricedIds: number[] = [];
  for (const id of sorted) {
    const c = resolver.resolve(id);
    const before = new Set(c.ids);
    before.delete(id);
    const price = researchPrice(ARMY_RESEARCH, civ, age, id, all, before);
    if (!price.cost || price.free || price.zero) continue;
    const s = sumCostObj(price.cost);
    if (s > 0) {
      total += s;
      pricedIds.push(id);
    }
  }
  return { ids: pricedIds, total };
}

function collectUnitUpgradeTechIds(core: Core, civ: string, age: 3 | 4, unitId: number): number[] {
  const resolver = researchResolver(ARMY_RESEARCH, civ, age);
  const out: number[] = [];
  let cur = core.unitById[unitId];
  const seen = new Set<number>();
  while (cur && cur.from_ && !seen.has(cur.id)) {
    seen.add(cur.id);
    const cands = (ARMY_RES_INDEX.upgradesByUnit.get(cur.id) ?? []).filter(
      (tid) => resolver.available(tid) && resolver.resolve(tid).state !== 'unavailable',
    );
    if (cands.length === 1) out.push(cands[0]!);
    cur = core.unitById[cur.from_];
  }
  return out;
}

/** 第三层：帝王全套战斗研究一次性投入（单列，不计入训练价）。 */
export function computeImperialResearchLedger(
  core: Core,
  trees: Trees,
  civ: string,
  role?: AntiRamCivRoleSpec,
): FlankAntiRamResearchLedger {
  const ctx = makeSimContext(core.techs, trees);
  const impRole = role ?? resolveCivAntiRamRole(core, trees, civ, 4);

  // 孟加拉特殊拆示：仅远程 + 近战三攻 [67, 68, 75] = 双形态总额，精锐 828 为 1,600 资零黄金
  if (civ === 'Bengalis') {
    const rangedRes = resolveUnitOrFormFromMap(core.unitById, 1761)!;
    const rangedCombat = resolveFullCombatTechIds(ctx, civ, 4, rangedRes.unit, rangedRes.owner);
    const upg = collectUnitUpgradeTechIds(core, civ, 4, 1761);
    const rangedReq = new Set([...rangedCombat, ...upg]);
    const rangedSum = sumResearchSetTotal(civ, 4, rangedReq);
    const dualReq = new Set([...rangedReq, 67, 68, 75]);
    const dualSum = sumResearchSetTotal(civ, 4, dualReq);
    const meleeAddon = Math.round((dualSum.total - rangedSum.total) * 100) / 100;
    const elitePrice = researchPrice(ARMY_RESEARCH, civ, 4, 828, rangedReq, new Set());
    const eliteCost = sumCostObj(elitePrice.cost);
    return {
      techIds: dualSum.ids,
      total: rangedSum.total,
      bengalisRangedTotal: rangedSum.total,
      bengalisMeleeAddon: meleeAddon,
      bengalisDualTotal: dualSum.total,
      bengalisEliteCost: eliteCost,
      note: `只升远程 ${rangedSum.total.toLocaleString('zh-CN')} 资，加近战三攻 ${meleeAddon.toLocaleString('zh-CN')} 资，双形态共 ${dualSum.total.toLocaleString('zh-CN')} 资。精锐升级 ${eliteCost.toLocaleString('zh-CN')} 资，不耗黄金。`,
    };
  }

  const resolved = resolveUnitOrFormFromMap(core.unitById, impRole.combatUnitId)!;
  const combatTechs = resolveFullCombatTechIds(ctx, civ, 4, resolved.unit, resolved.owner);
  const upgTechs = collectUnitUpgradeTechIds(core, civ, 4, impRole.trainUnitId);

  // 波希米亚精锐胡斯派 1706 明确排除攻城技师 377（[781, 784] = 2,000 资），附注含 377 为 3,100 资
  if (civ === 'Bohemians') {
    const reqNoSe = new Set([...combatTechs, ...upgTechs]);
    reqNoSe.delete(377);
    const sumNoSe = sumResearchSetTotal(civ, 4, reqNoSe);
    const reqWithSe = new Set([...reqNoSe, 377]);
    const sumWithSe = sumResearchSetTotal(civ, 4, reqWithSe);
    return {
      techIds: sumNoSe.ids,
      total: sumNoSe.total,
      bohemiansWithSeTotal: sumWithSe.total,
      note: `精锐与大车阵共 ${sumNoSe.total.toLocaleString('zh-CN')} 资（不含攻城技师；含攻城技师为 ${sumWithSe.total.toLocaleString('zh-CN')} 资）。`,
    };
  }

  // 蜀劲弩 + 弩箭匣 492+1069：同时提供含兵线升级（4,981.25）与不含兵线升级（4,175）
  if (civ === 'Shu') {
    const reqAll = new Set([...combatTechs, ...upgTechs]);
    const sumAll = sumResearchSetTotal(civ, 4, reqAll);
    const reqNoLine = new Set(combatTechs);
    const sumNoLine = sumResearchSetTotal(civ, 4, reqNoLine);
    return {
      techIds: sumAll.ids,
      total: sumAll.total,
      shuWithoutLineUpgradesTotal: sumNoLine.total,
      note: `含弩手与劲弩兵线升级共 ${sumAll.total.toLocaleString('zh-CN')} 资（不含兵线升级为 ${sumNoLine.total.toLocaleString('zh-CN')} 资），靶场出兵无需先建城堡。`,
    };
  }

  const req = new Set([...combatTechs, ...upgTechs]);
  // 排除非战斗产速科技 689（库曼草原畜牧）与对诸葛弩无效的火箭术 52
  if (civ === 'Cumans') req.delete(689);
  if (civ === 'Chinese') req.delete(52);
  const res = sumResearchSetTotal(civ, 4, req);
  const note = civ === 'Chinese'
    ? '已计入中国帝王时代研究减费（−15%），不含无效火箭术。'
    : civ === 'Gurjaras'
      ? '已计入刹帝利（降低部队食物造价）。'
      : null;
  return { techIds: res.ids, total: res.total, note };
}

function readStartStone(civ: string): number {
  let stone = 200;
  for (const row of ECO.civEco[civ] ?? []) {
    if (row.source === 'team' || row.age !== 1) continue;
    for (const e of row.effects) {
      if (e.kind === 'res' && e.res === 2 && e.op === 'add' && typeof e.v === 'number') {
        stone += e.v;
      }
    }
  }
  return stone;
}

/** 第二层：首堡补采 450 石启动账（显式传 techIds，walkTiles = 3，6 农，严禁乘 60）。 */
export function computeFirstCastleStoneLedger(
  core: Core,
  trees: Trees,
  civ: string,
  buildingId: 82 | 87,
): FlankAntiRamStoneLedger {
  const castle = core.buildingById[82]!;
  const castleStoneCost = Math.round(unitCost(castle, civ, 3, []).cost.Stone ?? 650);
  const startStone = readStartStone(civ);
  const needStone = Math.max(0, castleStoneCost - startStone);
  const hasShaftMining279 = hasLitTreeNode(trees, civ, 't', 279);
  const entry = Object.hasOwn(GARRISON_TECH_DATA.civs, civ) ? GARRISON_TECH_DATA.civs[civ] : undefined;
  const disabled = new Set(entry?.disabled ?? []);
  const freeEcoTechIds = [...new Set((entry?.free ?? []).filter((id) => {
    if (disabled.has(id) || !hasLitTreeNode(trees, civ, 't', id)) return false;
    const t = ECO.ecoTechs[id] as { age?: number; effects?: readonly { kind?: string; attr?: string; target?: string }[] } | undefined;
    if (!t || (t.age ?? 99) > 3) return false;
    return (t.effects ?? []).some((e) => e.target === 'task:stone' || (e.kind === 'attr' && e.attr === 'speed' && e.target === 'class:4'));
  }))].sort((a, b) => a - b);

  const calc = (ids: readonly number[]) => {
    if (needStone <= 0) return 0;
    const merged = [...new Set([...ids, ...freeEcoTechIds])];
    const ratePerSec = gatherModel(3, civ, { techIds: new Set(merged), walkTiles: 3 }).rate.stone;
    return ratePerSec > 0 ? needStone / (6 * ratePerSec) : 0;
  };

  const noneSec = calc([]);
  const stoneMiningSec = calc([278]);
  const wheelbarrowStoneSec = calc([213, 278]);
  const fullCastleNoShaftSec = calc([213, 249, 278]);
  const fullCastleWithShaftSec = hasShaftMining279 ? calc([213, 249, 278, 279]) : null;

  const tiers: FlankAntiRamStoneTier[] = [
    { label: '无经济科技', techIds: [], seconds: noneSec },
    { label: '仅采石术', techIds: [278], seconds: stoneMiningSec },
    { label: '独轮推车 + 采石术', techIds: [213, 278], seconds: wheelbarrowStoneSec },
    fullCastleWithShaftSec !== null
      ? { label: '满城堡经济（含竖井采石术）', techIds: [213, 249, 278, 279], seconds: fullCastleWithShaftSec }
      : { label: '满城堡经济（缺竖井采石术）', techIds: [213, 249, 278], seconds: fullCastleNoShaftSec },
  ];

  return {
    needsCastle: buildingId === 82,
    startStone,
    castleStoneCost,
    needStone,
    hasShaftMining279,
    freeEcoTechIds,
    noneSec,
    stoneMiningSec,
    wheelbarrowStoneSec,
    fullCastleNoShaftSec,
    fullCastleWithShaftSec,
    tiers,
  };
}

/** 产能账与「生产与费用」深链共用的生产科技派生（含火枪手化学 47 等前置解锁科技、征招 315、刹帝利 835）。 */
export function resolveAntiRamProductionTechs(
  core: Core,
  trees: Trees,
  civ: string,
  age: 3 | 4,
  trainUnitId: number,
  buildingId: 82 | 87,
): number[] {
  const out = new Set<number>();
  const unlock = requiredTrainingUnlockTech(trainUnitId, buildingId);
  if (unlock !== undefined && hasLitTreeNode(trees, civ, 't', unlock)) {
    const t = core.techById[unlock];
    if (!t || t.age <= age) out.add(unlock);
  }
  if (age === 4 && hasLitTreeNode(trees, civ, 't', 315)) out.add(315); // 征招 Conscription
  if (civ === 'Gurjaras' && hasLitTreeNode(trees, civ, 't', 835)) out.add(835); // 刹帝利
  if (civ === 'Cumans' && age === 4 && hasLitTreeNode(trees, civ, 't', 689)) out.add(689);
  return [...out].sort((a, b) => a - b);
}

/** 第一层：持续产兵供给（走 calculateProduction 开环同源口径，表内恒传 count = 1；缺行或报错显式标不可用，绝不静默伪零）。 */
export function computeAntiRamProductionLedger(
  core: Core,
  trees: Trees,
  civ: string,
  age: 3 | 4,
  trainUnitId: number,
  buildingId: 82 | 87,
  count: 1 | 2 | 3,
): FlankAntiRamProductionLedger {
  const techs = resolveAntiRamProductionTechs(core, trees, civ, age, trainUnitId, buildingId);
  const cfg: ProductionConfig = {
    civ,
    age,
    techs,
    walk: DEFAULT_PRODUCTION.walk,
    farm: DEFAULT_PRODUCTION.farm,
    rows: [{ unit: trainUnitId, building: buildingId, count: String(count) }],
    ...(civ === 'Saxons' ? { saxonTcCastles: 1 } : {}),
  };
  const res = calculateProduction({ core, trees }, cfg);
  const line = res.lines[0];
  const buildingZh = core.buildingById[buildingId]?.zh ?? (buildingId === 82 ? '城堡' : '靶场');
  if (res.errors.length > 0 || !line) {
    return {
      available: false,
      unavailableReason: res.errors[0] ?? '当前条件下该单位产线暂不可用。',
      techIds: techs,
      buildingId,
      buildingZh,
      count,
      perMinSingle: 0,
      perMinTotal: 0,
      trainSecSingle: 0,
      foodPerMin: 0,
      woodPerMin: 0,
      goldPerMin: 0,
      totalVillagers: 0,
      noFoodCost: false,
      foodCost: 0,
      woodCost: 0,
      goldCost: 0,
      rawResult: res,
    };
  }
  const perMinTotal = line.perMinute;
  const perMinSingle = count > 0 ? perMinTotal / count : 0;
  const trainSecSingle = line.seconds;
  const foodPerMin = line.spend.Food;
  const woodPerMin = line.spend.Wood;
  const goldPerMin = line.spend.Gold;
  const foodCost = line.cost.Food ?? 0;
  const woodCost = line.cost.Wood ?? 0;
  const goldCost = line.cost.Gold ?? 0;
  return {
    available: true,
    techIds: techs,
    buildingId,
    buildingZh,
    count,
    perMinSingle,
    perMinTotal,
    trainSecSingle,
    foodPerMin,
    woodPerMin,
    goldPerMin,
    totalVillagers: res.total,
    noFoodCost: foodPerMin === 0,
    foodCost,
    woodCost,
    goldCost,
    rawResult: res,
  };
}
