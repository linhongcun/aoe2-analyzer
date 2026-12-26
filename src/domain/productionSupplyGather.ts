import { civByEn } from '../data';
import { ECO as eco } from '../data/eco';
import { treeNodeEarliestAge } from './availabilityAge';
import { effectiveGatherRate } from './gatherRate';
import { AGE_BY_TECH, VILLAGER_CLASS, VILLAGER_UNIT_ID } from './gameIds';
import type { GatherRes } from './realCost';
import type { ProductionConfig, ProductionContext } from './production';
import { churchAuraMultiplier, civSupplyByproductEdges } from './productionCivSupply';
import { SUPPLY_FOOD_TASKS, type FoodGatherTask, type ProductionSupplyConfig, type SupplyByproductItem } from './productionSupplyTypes';

type VillagerTask = 'farm' | 'wood' | 'gold' | 'stone' | FoodGatherTask;
type Effect = (typeof eco.civEco)[string][number]['effects'][number];
type Mods = {
  work: Record<string, number>;
  carryMul: Record<string, number>;
  carryAdd: Record<string, number>;
  productivity: Record<string, number>;
  deposit: Partial<Record<'food' | 'berries' | 'gold', number>>;
  speed: number;
  shipWork: Record<string, number>;
  shipCarryMul: Record<string, number>;
  shipCarryAdd: Record<string, number>;
  shipSpeed: Record<string, number>;
  shipFoodDeposit: number;
  varangianGold: number;
};

const VILLAGER_TASKS = ['farm', 'wood', 'gold', 'stone', 'berries', 'sheep', 'hunt', 'fish'] as const;
const MAYAN_PRODUCTIVITY_RES: Record<number, string> = {
  47: 'gold',
  79: 'stone',
  189: 'wood',
  190: 'farm',
  216: 'sheep',
  268: 'hunt',
  219: 'fish',
  296: 'berries',
};
const PAIR_PRODUCTIVITY_RES: Record<number, string> = { 216: 'sheep', 268: 'hunt' };

function blankMods(): Mods {
  return {
    work: {},
    carryMul: {},
    carryAdd: {},
    productivity: {},
    deposit: {},
    speed: 1,
    shipWork: {},
    shipCarryMul: {},
    shipCarryAdd: {},
    shipSpeed: {},
    shipFoodDeposit: 0,
    varangianGold: 0,
  };
}

const isVillagerTarget = (target: string | undefined) => target === 'villager' || target === `class:${VILLAGER_CLASS}` || target === `unit:${VILLAGER_UNIT_ID}`;
const taskTarget = (target: string | undefined): string | null => {
  if (!target) return null;
  if (target.startsWith('task:')) {
    const task = target.slice(5);
    return (VILLAGER_TASKS as readonly string[]).includes(task) ? task : null;
  }
  return isVillagerTarget(target) ? 'villager' : null;
};

function multiply(record: Record<string, number>, key: string, value: number) {
  record[key] = (record[key] ?? 1) * value;
}

function applyVillagerEffect(mods: Mods, effect: Effect, civ: string, rowSource?: string) {
  if (effect.kind === 'res' && effect.res !== undefined && Number.isFinite(effect.v)) {
    const mayanTask = civ === 'Mayans' ? MAYAN_PRODUCTIVITY_RES[effect.res] : undefined;
    const pairTask = PAIR_PRODUCTIVITY_RES[effect.res];
    const task = mayanTask ?? pairTask;
    if (task && effect.op === 'mul' && effect.v! > 0) multiply(mods.productivity, task, effect.v!);
    else if (effect.res === 299 && effect.op === 'add') mods.deposit.food = (mods.deposit.food ?? 0) + effect.v! / 100;
    else if (effect.res === 276 && effect.op === 'add') mods.deposit.gold = (mods.deposit.gold ?? 0) + effect.v! / 100;
    else if (effect.res === 215 && effect.op === 'add' && civ === 'Mapuche') mods.deposit.berries = (mods.deposit.berries ?? 0) + effect.v! / 100;
    return;
  }
  if (effect.kind !== 'attr' || !effect.attr || !Number.isFinite(effect.v)) return;
  const key = taskTarget(effect.target);
  if (!key) return;
  if (civ === 'Mayans' && rowSource === 'tree' && effect.target === 'villager' && effect.attr === 'workRate') return;
  if (civ === 'Romans' && rowSource !== undefined && effect.target === 'task:farm' && effect.attr === 'workRate') return;
  if (civ === 'Slavs' && rowSource === 'tree' && effect.target === 'task:farm') return;
  if (effect.attr === 'workRate' && effect.op === 'mul' && effect.v! > 0) multiply(mods.work, key, effect.v!);
  else if (effect.attr === 'carry') {
    if (effect.op === 'mul' && effect.v! > 0) multiply(mods.carryMul, key, effect.v!);
    else if (effect.op === 'add') mods.carryAdd[key] = (mods.carryAdd[key] ?? 0) + effect.v!;
  } else if (effect.attr === 'speed' && effect.op === 'mul' && effect.v! > 0 && key === 'villager') mods.speed *= effect.v!;
}

function applyShipEffect(mods: Mods, effect: Effect, shipUnit: number, shipClass: number | undefined) {
  if (effect.kind === 'res' && Number.isFinite(effect.v)) {
    if (effect.res === 299 && effect.op === 'add') mods.shipFoodDeposit += effect.v! / 100;
    else if (effect.res === 298 && effect.op === 'set') mods.varangianGold = effect.v! / 100;
    else if (effect.res === 219 && effect.op === 'mul' && effect.v! > 0) multiply(mods.shipWork, 'mayan-fish', effect.v!);
    return;
  }
  if (effect.kind !== 'attr' || !Number.isFinite(effect.v)) return;
  const shipTarget = effect.target === `unit:${shipUnit}` || (shipClass !== undefined && effect.target === `class:${shipClass}`);
  if (!shipTarget) return;
  const key = effect.target!;
  if (effect.attr === 'workRate' && effect.op === 'mul' && effect.v! > 0) multiply(mods.shipWork, key, effect.v!);
  else if (effect.attr === 'carry') {
    if (effect.op === 'mul' && effect.v! > 0) multiply(mods.shipCarryMul, key, effect.v!);
    else if (effect.op === 'add') mods.shipCarryAdd[key] = (mods.shipCarryAdd[key] ?? 0) + effect.v!;
  } else if (effect.attr === 'speed' && effect.op === 'mul' && effect.v! > 0) multiply(mods.shipSpeed, key, effect.v!);
}

function requirementMet(id: number, age: number, selected: ReadonlySet<number>): boolean {
  const requiredAge = AGE_BY_TECH[id];
  if (requiredAge !== undefined) return age >= requiredAge;
  if (Object.hasOwn(eco.techs, String(id)) || Object.hasOwn(eco.ecoTechs, String(id)) || Object.hasOwn(eco.civEcoTechs ?? {}, String(id)))
    return selected.has(id);
  return true;
}

function rowActive(row: (typeof eco.civEco)[string][number], age: number, selected: ReadonlySet<number>): boolean {
  return row.source !== 'team' && row.age <= age && (row.requires ?? []).every((id) => requirementMet(id, age, selected));
}

function collectMods(config: ProductionConfig, selected: ReadonlySet<number>): Mods {
  const mods = blankMods();
  const applyGatherTech = (effects: readonly Effect[] | undefined) => {
    for (const effect of effects ?? []) applyVillagerEffect(mods, effect, config.civ);
  };
  for (const [id, tech] of Object.entries(eco.ecoTechs)) if (selected.has(Number(id))) applyGatherTech(tech.effects);
  if (eco.civEcoTechs) {
    for (const [id, tech] of Object.entries(eco.civEcoTechs))
      if (tech.civ === config.civ && tech.age <= config.age && selected.has(Number(id))) applyGatherTech(tech.effects);
  }
  for (const row of eco.civEco[config.civ] ?? []) {
    if (!rowActive(row, config.age, selected)) continue;
    for (const effect of row.effects) applyVillagerEffect(mods, effect, config.civ, row.source);
  }
  if (config.civ === 'Slavs') {
    const row = (eco.civEco.Slavs ?? []).find((item) => item.source === 'tree');
    const sourced = row?.effects.find(
      (effect) => effect.kind === 'attr' && effect.attr === 'workRate' && effect.target === 'unit:50' && effect.op === 'mul' && effect.v! > 0,
    );
    if (sourced) multiply(mods.work, 'farm', sourced.v!);
  }
  return mods;
}

function collectShipMods(civ: string, age: number, fishTechs: readonly number[]): Mods {
  const mods = blankMods();
  const fish = eco.fishingShip;
  if (!fish) return mods;
  const shipClass = eco.units[fish.unit]?.class;
  const applyTech = (effects: readonly Effect[] | undefined) => {
    for (const effect of effects ?? []) applyShipEffect(mods, effect, fish.unit, shipClass);
  };
  for (const id of new Set(fishTechs)) applyTech(eco.ecoTechs[String(id)]?.effects);
  for (const row of eco.civEco[civ] ?? []) {
    if (row.source === 'team' || row.age > age) continue;
    for (const effect of row.effects) applyShipEffect(mods, effect, fish.unit, shipClass);
  }
  return mods;
}

/** 按当前文明、时代与捕鱼规格计算单艘捕鱼船每分钟主食与副产黄金。 */
export function fishingShipUnitRates(
  civ: string,
  age: number,
  spec: Pick<ProductionSupplyConfig, 'fishSource' | 'fishWalk' | 'fishTechs'>,
): { foodPerShipPerMin: number; goldPerShipPerMin: number; ratioGold: number } {
  const fish = eco.fishingShip;
  if (!fish) return { foodPerShipPerMin: 0, goldPerShipPerMin: 0, ratioGold: 0 };
  const shipMods = collectShipMods(civ, age, spec.fishTechs);
  const sourceMul = spec.fishSource === 'deep' ? (fish.deepFishMultiplier ?? 1) : spec.fishSource === 'trap' ? (fish.fishTrapMultiplier ?? 1) : 1;
  const shipClass = eco.units[fish.unit]?.class;
  const unitKey = `unit:${fish.unit}`;
  const classKey = shipClass === undefined ? '' : `class:${shipClass}`;
  const workRate =
    fish.workRate *
    sourceMul *
    (shipMods.shipWork[unitKey] ?? 1) *
    (classKey ? (shipMods.shipWork[classKey] ?? 1) : 1) *
    (shipMods.shipWork['mayan-fish'] ?? 1);
  const carry =
    fish.carry * (shipMods.shipCarryMul[unitKey] ?? 1) * (classKey ? (shipMods.shipCarryMul[classKey] ?? 1) : 1) +
    (shipMods.shipCarryAdd[unitKey] ?? 0) +
    (classKey ? (shipMods.shipCarryAdd[classKey] ?? 0) : 0);
  const speed = fish.speed * (shipMods.shipSpeed[unitKey] ?? 1) * (classKey ? (shipMods.shipSpeed[classKey] ?? 1) : 1);
  const perSecond = effectiveGatherRate({ workRate, carry, speed, walkTiles: spec.fishWalk });
  const foodPerShipPerMin = perSecond * 60 * (1 + shipMods.shipFoodDeposit);
  const goldPerShipPerMin = foodPerShipPerMin * shipMods.varangianGold;
  return { foodPerShipPerMin, goldPerShipPerMin, ratioGold: shipMods.varangianGold };
}

function collectByproductEdges(config: ProductionConfig, supply: ProductionSupplyConfig): Omit<SupplyByproductItem, 'amount'>[] {
  const rows = eco.civEco[config.civ] ?? [];
  const findRes = (tech: number, res: number, op: string) => {
    const row = rows.find((item) => item.tech === tech && item.age <= config.age);
    const effect = row?.effects.find((item) => item.kind === 'res' && item.res === res && item.op === op && Number.isFinite(item.v) && item.v! >= 0);
    return effect ? effect.v! / 100 : 0;
  };
  const edges: Omit<SupplyByproductItem, 'amount'>[] = [];
  const polish = config.civ === 'Poles' ? findRes(805, 241, 'set') : 0;
  if (polish) edges.push({ source: 'Stone', target: 'Gold', ratio: polish, label: '波兰采石副产' });
  const shu = config.civ === 'Shu' ? findRes(1071, 502, 'set') : 0;
  if (shu) edges.push({ source: 'Wood', target: 'Food', ratio: shu, label: '蜀伐木副产' });
  const portuguese = config.civ === 'Portuguese' && supply.foodTask === 'berries' ? findRes(453, 267, 'add') : 0;
  if (portuguese) edges.push({ source: 'Food', target: 'Wood', ratio: portuguese, label: '葡萄牙采果副产' });
  const varangian = config.civ === 'Varangians' && ['sheep', 'hunt', 'fish'].includes(supply.foodTask) ? findRes(1475, 298, 'set') : 0;
  if (varangian) edges.push({ source: 'Food', target: 'Gold', ratio: varangian, label: '瓦兰吉采食副产' });
  return edges;
}

function rateForTask(mods: Mods, task: VillagerTask, config: ProductionConfig, extraWorkMul = 1): { ratePerSecond: number; workRate: number } {
  const base = eco.villager.tasks[task];
  if (!base) return { ratePerSecond: 0, workRate: 0 };
  const walkTiles = task === 'farm' || task === 'berries' || task === 'sheep' ? config.farm : config.walk;
  // issue 2627：高棉农田免回仓仅在 farmTiles > 0 时生效；0 格时保持通用 31.80/min 防 −5% 倒挂。
  const khmerFarmActive = config.civ === 'Khmer' && task === 'farm' && walkTiles > 0 && Boolean(eco.khmerFarm?.farms?.[0]?.workRate);
  const taskWorkMul = config.civ === 'Khmer' && task === 'farm' && !khmerFarmActive ? 1 : (mods.work[task] ?? 1);
  const workRate = base.workRate * taskWorkMul * (mods.work.villager ?? 1) * (mods.productivity[task] ?? 1) * extraWorkMul;
  const carry = base.carry * (mods.carryMul[task] ?? 1) * (mods.carryMul.villager ?? 1) + (mods.carryAdd[task] ?? 0) + (mods.carryAdd.villager ?? 0);
  const average = effectiveGatherRate({
    workRate,
    carry,
    speed: eco.villager.speed * mods.speed,
    walkTiles,
    noReturnWalk: khmerFarmActive,
  });
  const deposit =
    task === 'gold'
      ? (mods.deposit.gold ?? 0)
      : task === 'berries'
        ? (mods.deposit.food ?? 0) + (mods.deposit.berries ?? 0)
        : (SUPPLY_FOOD_TASKS as readonly string[]).includes(task)
          ? (mods.deposit.food ?? 0)
          : 0;
  return { ratePerSecond: average * (1 + deposit), workRate };
}

export function fishingTechEarliestAge(ctx: ProductionContext, civ: string, id: number): number {
  return treeNodeEarliestAge(ctx.trees, civ, 't', id);
}

export function normalizedFishTechs(ids: readonly number[]): number[] {
  const selected = new Set(ids.filter((id) => id === 906 || id === 65));
  if (selected.has(65)) selected.add(906);
  return [...selected].sort((a, b) => a - b);
}

export interface ProductionSupplyGatherModel {
  ratesPerSecond: Record<GatherRes, number>;
  ratesPerMinute: Record<GatherRes, number>;
  baseRatesPerMinute: Record<GatherRes, number>;
  workRates: Record<GatherRes, number>;
  fishing: {
    foodPerShipPerMin: number;
    goldPerShipPerMin: number;
    ratioGold: number;
  };
  byproductEdges: Omit<SupplyByproductItem, 'amount'>[];
  handledUnsupportedKeys: ReadonlySet<string>;
  handledBonusTexts: ReadonlySet<string>;
  appliedLabels: string[];
}

function bonusText(civ: string, index: number): string {
  return civByEn(civ)?.bon[index] ?? '';
}

export function productionSupplyGather(
  config: ProductionConfig & { supply: ProductionSupplyConfig },
  selected: ReadonlySet<number>,
): ProductionSupplyGatherModel {
  const supply = config.supply;
  const extraGtr = config.civ === 'Hindustanis' && config.age >= 3 && supply.grandTrunkRoad === true && !selected.has(506);
  const effectiveSelected = extraGtr ? new Set([...selected, 506]) : selected;
  const mods = collectMods(config, effectiveSelected);
  const foodTask = (SUPPLY_FOOD_TASKS as readonly string[]).includes(supply.foodTask) ? supply.foodTask : 'farm';
  const taskMap: Record<GatherRes, VillagerTask> = { Food: foodTask, Wood: 'wood', Gold: 'gold', Stone: 'stone' };
  const ratesPerSecond = {} as Record<GatherRes, number>;
  const baseRatesPerMinute = {} as Record<GatherRes, number>;
  const workRates = {} as Record<GatherRes, number>;
  for (const res of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const base = rateForTask(mods, taskMap[res], config, 1);
    const auraMul = churchAuraMultiplier(config.civ, config.age, res, supply.civSpecific);
    const actual = auraMul !== 1 ? rateForTask(mods, taskMap[res], config, auraMul) : base;
    ratesPerSecond[res] = actual.ratePerSecond;
    baseRatesPerMinute[res] = base.ratePerSecond * 60;
    workRates[res] = actual.workRate;
  }
  const fishing = fishingShipUnitRates(config.civ, config.age, supply);
  const handledUnsupportedKeys = new Set<string>();
  const handledBonusTexts = new Set<string>();
  const appliedLabels: string[] = [];
  const add = (civ: string, bonusIndex: number | null, keys: string[], label: string) => {
    for (const key of keys) handledUnsupportedKeys.add(key);
    if (bonusIndex !== null) {
      const text = bonusText(civ, bonusIndex);
      if (text) handledBonusTexts.add(text);
    }
    appliedLabels.push(label);
  };
  if (extraGtr) appliedLabels.push('大干道采金与圣物黄金加成已计入');
  if (config.civ === 'Aztecs') add(config.civ, 1, ['class:4:carry'], '阿兹特克村民携带量已计入');
  if (config.civ === 'Danes') add(config.civ, 0, ['res:299'], '丹麦村民与渔船食物交存加成已计入');
  if (config.civ === 'Khmer' && foodTask === 'farm' && config.farm > 0 && eco.khmerFarm) add(config.civ, 1, ['task:farm:workRate'], '高棉农田免回仓连续估算已计入');
  if (config.civ === 'Malians') add(config.civ, 1, ['res:276'], '马里采金交存加成已计入');
  if (config.civ === 'Mayans')
    add(
      config.civ,
      1,
      ['task:farm:workRate', 'task:gold:workRate', 'task:wood:workRate', 'task:stone:workRate'],
      '玛雅资源产量与工作率配对估算，储量与耗尽未模拟',
    );
  if (config.civ === 'Poles') add(config.civ, 2, ['res:241'], '波兰采石副产黄金已计入');
  if (config.civ === 'Portuguese')
    add(config.civ, 0, ['res:267'], supply.foodTask === 'berries' ? '葡萄牙采果副产木材已计入' : '葡萄牙采果副产木材仅在浆果任务计入');
  if (config.civ === 'Shu') add(config.civ, 0, ['res:502'], '蜀伐木副产食物已计入');
  if (config.civ === 'Dravidians') add(config.civ, 0, [], '达罗毗荼渔夫与捕鱼船携带量已计入');
  if (config.civ === 'Mapuche') add(config.civ, 0, [], '马普切采果交存加成已计入');
  if (config.civ === 'Goths') add(config.civ, 1, [], '哥特狩猎携带量与产量配对估算已计入，储量未模拟');
  if (config.civ === 'Tatars' && supply.foodTask === 'sheep') appliedLabels.push('鞑靼牧羊产量与工作率配对估算已计入，储量未模拟');
  if (config.civ === 'Varangians' && (['sheep', 'hunt', 'fish'].includes(supply.foodTask) || Number(supply.ships) > 0))
    appliedLabels.push('瓦兰吉牧羊、狩猎与捕鱼副产黄金已计入');
  const civEdges = civSupplyByproductEdges(config, supply, effectiveSelected, ratesPerSecond, workRates);
  appliedLabels.push(...civEdges.appliedLabels);
  return {
    ratesPerSecond,
    ratesPerMinute: {
      Food: ratesPerSecond.Food * 60,
      Wood: ratesPerSecond.Wood * 60,
      Gold: ratesPerSecond.Gold * 60,
      Stone: ratesPerSecond.Stone * 60,
    },
    baseRatesPerMinute,
    workRates,
    fishing,
    byproductEdges: [...collectByproductEdges(config, supply), ...civEdges.edges],
    handledUnsupportedKeys,
    handledBonusTexts,
    appliedLabels,
  };
}
