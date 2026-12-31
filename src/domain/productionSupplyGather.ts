import { civByEn } from '../data';
import { ECO as eco } from '../data/eco';
import { treeNodeEarliestAge } from './availabilityAge';
import { effectiveGatherRate } from './gatherRate';
import { AGE_BY_TECH, VILLAGER_CLASS, VILLAGER_UNIT_ID } from './gameIds';
import type { GatherRes } from './realCost';
import type { ProductionConfig, ProductionContext } from './production';
import { churchAuraMultiplier, civSupplyByproductEdges } from './productionCivSupply';
import { LEDGER_RESOURCE_ORDER, SUPPLY_FOOD_TASKS, type FoodGatherTask, type ProductionSupplyConfig, type SupplyByproductItem } from './productionSupplyTypes';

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

function applyAttrMod(
  work: Record<string, number>,
  carryMul: Record<string, number>,
  carryAdd: Record<string, number>,
  speed: Record<string, number> | null,
  key: string,
  effect: Effect,
): number | void {
  if (effect.attr === 'workRate' && effect.op === 'mul' && effect.v! > 0) multiply(work, key, effect.v!);
  else if (effect.attr === 'carry') {
    if (effect.op === 'mul' && effect.v! > 0) multiply(carryMul, key, effect.v!);
    else if (effect.op === 'add') carryAdd[key] = (carryAdd[key] ?? 0) + effect.v!;
  } else if (effect.attr === 'speed' && effect.op === 'mul' && effect.v! > 0) {
    if (speed) multiply(speed, key, effect.v!);
    else if (key === 'villager') return effect.v!;
  }
}

function applyVillagerEffect(mods: Mods, effect: Effect, civ: string, rowSource?: string) {
  if (effect.kind === 'res' && effect.res !== undefined && Number.isFinite(effect.v)) {
    const task = (civ === 'Mayans' ? MAYAN_PRODUCTIVITY_RES[effect.res] : undefined) ?? PAIR_PRODUCTIVITY_RES[effect.res];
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
  const mul = applyAttrMod(mods.work, mods.carryMul, mods.carryAdd, null, key, effect);
  if (mul) mods.speed *= mul;
}

function applyShipEffect(mods: Mods, effect: Effect, shipUnit: number, shipClass: number | undefined) {
  if (effect.kind === 'res' && Number.isFinite(effect.v)) {
    if (effect.res === 299 && effect.op === 'add') mods.shipFoodDeposit += effect.v! / 100;
    else if (effect.res === 298 && effect.op === 'set') mods.varangianGold = effect.v! / 100;
    else if (effect.res === 219 && effect.op === 'mul' && effect.v! > 0) multiply(mods.shipWork, 'mayan-fish', effect.v!);
    return;
  }
  if (effect.kind !== 'attr' || !Number.isFinite(effect.v)) return;
  if (effect.target !== `unit:${shipUnit}` && (shipClass === undefined || effect.target !== `class:${shipClass}`)) return;
  applyAttrMod(mods.shipWork, mods.shipCarryMul, mods.shipCarryAdd, mods.shipSpeed, effect.target!, effect);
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
  const mul2 = (r: Record<string, number>) => (r[unitKey] ?? 1) * (classKey ? (r[classKey] ?? 1) : 1);
  const add2 = (r: Record<string, number>) => (r[unitKey] ?? 0) + (classKey ? (r[classKey] ?? 0) : 0);
  const workRate = fish.workRate * sourceMul * mul2(shipMods.shipWork) * (shipMods.shipWork['mayan-fish'] ?? 1);
  const carry = fish.carry * mul2(shipMods.shipCarryMul) + add2(shipMods.shipCarryAdd);
  const speed = fish.speed * mul2(shipMods.shipSpeed);
  const perSecond = effectiveGatherRate({ workRate, carry, speed, walkTiles: spec.fishWalk });
  const foodPerShipPerMin = perSecond * 60 * (1 + shipMods.shipFoodDeposit);
  const goldPerShipPerMin = foodPerShipPerMin * shipMods.varangianGold;
  return { foodPerShipPerMin, goldPerShipPerMin, ratioGold: shipMods.varangianGold };
}

function findEcoRes(rows: readonly (typeof eco.civEco)[string][number][], age: number, tech: number, res: number, op: string): number {
  const row = rows.find((item) => item.tech === tech && item.age <= age);
  const effect = row?.effects.find((item) => item.kind === 'res' && item.res === res && item.op === op && Number.isFinite(item.v) && item.v! >= 0);
  return effect ? effect.v! / 100 : 0;
}

export interface UnconditionalPassiveByproducts {
  readonly edges: Omit<SupplyByproductItem, 'amount'>[];
  readonly handledUnsupportedKeys: readonly string[];
  readonly handledBonusTexts: readonly string[];
  readonly appliedLabels: readonly string[];
}

const EMPTY_PASSIVE: UnconditionalPassiveByproducts = {
  edges: [],
  handledUnsupportedKeys: [],
  handledBonusTexts: [],
  appliedLabels: [],
};

const PASSIVE_SPECS: Readonly<Record<string, readonly [number, number, GatherRes, GatherRes, number, string, string]>> = {
  Poles: [805, 241, 'Stone', 'Gold', 2, '波兰采石副产', '黄金'],
  Shu: [1071, 502, 'Wood', 'Food', 0, '蜀伐木副产', '食物'],
};

/** 黑暗时代起无条件生效的常驻被动副产（蜀伐木附食 / 波兰采石附金），数据驱动读 eco.civEco。 */
export function collectUnconditionalPassiveByproducts(civ: string, age: number): UnconditionalPassiveByproducts {
  const spec = PASSIVE_SPECS[civ];
  if (!spec) return EMPTY_PASSIVE;
  const ratio = findEcoRes(eco.civEco[civ] ?? [], age, spec[0], spec[1], 'set');
  if (!(ratio > 0)) return EMPTY_PASSIVE;
  const text = bonusText(civ, spec[4]);
  return {
    edges: [{ source: spec[2], target: spec[3], ratio, label: spec[5] }],
    handledUnsupportedKeys: [`res:${spec[1]}`],
    handledBonusTexts: text ? [text] : [],
    appliedLabels: [`${spec[5]}${spec[6]}已计入`],
  };
}

function collectByproductEdges(config: ProductionConfig, supply: ProductionSupplyConfig): Omit<SupplyByproductItem, 'amount'>[] {
  const rows = eco.civEco[config.civ] ?? [];
  const edges: Omit<SupplyByproductItem, 'amount'>[] = [...collectUnconditionalPassiveByproducts(config.civ, config.age).edges];
  const portuguese = config.civ === 'Portuguese' && supply.foodTask === 'berries' ? findEcoRes(rows, config.age, 453, 267, 'add') : 0;
  if (portuguese) edges.push({ source: 'Food', target: 'Wood', ratio: portuguese, label: '葡萄牙采果副产' });
  const varangian = config.civ === 'Varangians' && ['sheep', 'hunt', 'fish'].includes(supply.foodTask) ? findEcoRes(rows, config.age, 1475, 298, 'set') : 0;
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

const UNCONDITIONAL_GATHER_ROWS: Readonly<Record<string, readonly [number, readonly string[], string]>> = {
  Aztecs: [1, ['class:4:carry'], '阿兹特克村民携带量已计入'],
  Danes: [0, ['res:299'], '丹麦村民与渔船食物交存加成已计入'],
  Malians: [1, ['res:276'], '马里采金交存加成已计入'],
  Mayans: [1, ['task:farm:workRate', 'task:gold:workRate', 'task:wood:workRate', 'task:stone:workRate'], '玛雅资源产量与工作率配对估算，储量与耗尽未模拟'],
  Dravidians: [0, [], '达罗毗荼渔夫与捕鱼船携带量已计入'],
  Mapuche: [0, [], '马普切采果交存加成已计入'],
  Goths: [1, [], '哥特狩猎携带量与产量配对估算已计入，储量未模拟'],
};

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
  for (const res of LEDGER_RESOURCE_ORDER) {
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
  const passive = collectUnconditionalPassiveByproducts(config.civ, config.age);
  for (const key of passive.handledUnsupportedKeys) handledUnsupportedKeys.add(key);
  for (const text of passive.handledBonusTexts) handledBonusTexts.add(text);
  appliedLabels.push(...passive.appliedLabels);
  const simple = UNCONDITIONAL_GATHER_ROWS[config.civ];
  if (simple) add(config.civ, simple[0], [...simple[1]], simple[2]);
  if (config.civ === 'Khmer' && foodTask === 'farm' && config.farm > 0 && eco.khmerFarm) add(config.civ, 1, ['task:farm:workRate'], '高棉农田免回仓连续估算已计入');
  if (config.civ === 'Portuguese')
    add(config.civ, 0, ['res:267'], supply.foodTask === 'berries' ? '葡萄牙采果副产木材已计入' : '葡萄牙采果副产木材仅在浆果任务计入');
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
