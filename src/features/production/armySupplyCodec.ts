import { civByEn } from '../../data';
import { ARMY_COST_DATA, type ArmyCostConfig } from '../../domain/armyCostConfig';
import type { ArmySupplyRow, ArmySupplySettings } from '../../domain/armySupply';
import { DEFAULT_PRODUCTION } from '../../domain/production';
import { cleanCivSpecific } from '../../domain/productionCivSupplyCodec';
import type { ProductionCivSupplyConfig, ProductionSupplyConfig } from '../../domain/productionSupplyTypes';
import { DEFAULT_PRODUCTION_SUPPLY, LEDGER_RESOURCE_ORDER, SUPPLY_FISH_TECH_IDS, SUPPLY_FISH_WALKS } from '../../domain/productionSupplyTypes';
import type { GatherRes } from '../../domain/realCost';
import { decodeArmyCost, encodeArmyCost } from './armyCostCodec';

const SUPPLY_VERSION = '1';
const MAX_QUERY_LENGTH = 32_768;
const SUPPLY_KEYS = ['mode', 'asv', 'asSource', 'asPlan'];
export const SUPPLY_WALK_DISTANCES = [0, 1, 2, 3, 4, 5, 7, 10];
export const SUPPLY_FARM_DISTANCES = [0, 0.5, 1, 2, 3, 5, 10];
export const SUPPLY_COUNT_INPUT_LIMIT = 8;

function canonicalSupply(supply: ProductionSupplyConfig): ProductionSupplyConfig {
  const civSpecific = cleanCivSpecific(supply.civSpecific);
  return {
    enabled: true,
    relics: supply.relics,
    atheism: supply.atheism,
    ships: supply.ships,
    fishSource: supply.fishSource,
    fishWalk: supply.fishWalk,
    fishTechs: [...new Set(supply.fishTechs)].sort((a, b) => a - b),
    foodTask: supply.foodTask,
    mahayana: supply.mahayana,
    ...(supply.grandTrunkRoad === true ? { grandTrunkRoad: true } : {}),
    ...(civSpecific ? { civSpecific } : {}),
  };
}

function supplyQuery(sourceQuery: string, settings: ArmySupplySettings): string {
  const enabled = settings.supply?.enabled === true;
  const plan = enabled
    ? {
        stance: settings.stance,
        planned: settings.planned,
        walk: settings.walk,
        farm: settings.farm,
        rows: settings.rows,
        supply: canonicalSupply(settings.supply!),
      }
    : { stance: settings.stance, planned: settings.planned, walk: settings.walk, farm: settings.farm, rows: settings.rows };
  return new URLSearchParams({ mode: 'army-supply', asv: enabled ? '2' : SUPPLY_VERSION, asSource: sourceQuery, asPlan: JSON.stringify(plan) }).toString();
}

export function emptyArmySupply(source: ArmyCostConfig): ArmySupplySettings {
  return {
    stance: '',
    planned: [],
    walk: DEFAULT_PRODUCTION.walk,
    farm: DEFAULT_PRODUCTION.farm,
    rows: source.rows.map(() => ({ building: 0, count: '', confirmed: false })),
  };
}

export function armySupplyHref(source: ArmyCostConfig): string | null {
  if (!civByEn(source.civ) || !/^[1-4]$/.test(source.age) || !source.rows.length) return null;
  const query = supplyQuery(encodeArmyCost(source), emptyArmySupply(source));
  return query.length < MAX_QUERY_LENGTH - 2048 ? '/production?' + query : null;
}

export function encodeArmySupply(source: ArmyCostConfig, settings: ArmySupplySettings): string {
  return supplyQuery(encodeArmyCost(source), settings);
}

type SupplyRead =
  { kind: 'valid'; source: ArmyCostConfig; sourceQuery: string; settings: ArmySupplySettings } | { kind: 'invalid'; reason: string; returnTo?: string };

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validDistance(value: unknown, allowed: number[]): value is number {
  return typeof value === 'number' && allowed.includes(value);
}

const FOOD_TASKS = ['farm', 'berries', 'sheep', 'hunt', 'fish'];
const FISH_SOURCES = ['deep', 'trap', 'shore'];
const SUPPLY_PLAN_KEYS = new Set([
  'enabled',
  'relics',
  'atheism',
  'ships',
  'fishSource',
  'fishWalk',
  'fishTechs',
  'foodTask',
  'mahayana',
  'grandTrunkRoad',
  'civSpecific',
]);

const CIV_SPECIFIC_KEYS = new Set(['feitoria', 'churchAura', 'millSheep', 'millCows', 'tuntianSoldiers', 'vineyards', 'paperMoney', 'tuntian']);

function validCivSpecific(value: unknown): ProductionCivSupplyConfig | null {
  if (!object(value) || Object.keys(value).some((key) => !CIV_SPECIFIC_KEYS.has(key))) return null;
  const out: ProductionCivSupplyConfig = {};
  for (const key of ['feitoria', 'millSheep', 'millCows', 'tuntianSoldiers'] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'string' || value[key].length > SUPPLY_COUNT_INPUT_LIMIT) return null;
    out[key] = value[key];
  }
  if (value.churchAura !== undefined) {
    if (
      !Array.isArray(value.churchAura) ||
      value.churchAura.length > 4 ||
      value.churchAura.some((r) => typeof r !== 'string' || !(LEDGER_RESOURCE_ORDER as readonly string[]).includes(r)) ||
      new Set(value.churchAura).size !== value.churchAura.length
    )
      return null;
    out.churchAura = LEDGER_RESOURCE_ORDER.filter((r) => (value.churchAura as GatherRes[]).includes(r));
  }
  for (const key of ['vineyards', 'paperMoney', 'tuntian'] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'boolean') return null;
    out[key] = value[key];
  }
  return out;
}

function validPlanSupply(value: unknown): ProductionSupplyConfig | null {
  if (!object(value) || value.enabled !== true || Object.keys(value).some((key) => !SUPPLY_PLAN_KEYS.has(key))) return null;
  if (value.relics !== undefined && (typeof value.relics !== 'string' || value.relics.length > SUPPLY_COUNT_INPUT_LIMIT)) return null;
  if (value.ships !== undefined && (typeof value.ships !== 'string' || value.ships.length > SUPPLY_COUNT_INPUT_LIMIT)) return null;
  if (value.atheism !== undefined && typeof value.atheism !== 'boolean') return null;
  if (value.mahayana !== undefined && typeof value.mahayana !== 'boolean') return null;
  if (value.grandTrunkRoad !== undefined && typeof value.grandTrunkRoad !== 'boolean') return null;
  if (value.fishSource !== undefined && !FISH_SOURCES.includes(value.fishSource as string)) return null;
  if (value.foodTask !== undefined && !FOOD_TASKS.includes(value.foodTask as string)) return null;
  if (value.fishWalk !== undefined && !validDistance(value.fishWalk, [...SUPPLY_FISH_WALKS])) return null;
  if (
    value.fishTechs !== undefined &&
    (!Array.isArray(value.fishTechs) ||
      value.fishTechs.length > 2 ||
      value.fishTechs.some((id) => !Number.isSafeInteger(id) || !(SUPPLY_FISH_TECH_IDS as readonly number[]).includes(id)) ||
      new Set(value.fishTechs).size !== value.fishTechs.length)
  )
    return null;
  let parsedCivSpecific: ProductionCivSupplyConfig | undefined;
  if (value.civSpecific !== undefined) {
    const validated = validCivSpecific(value.civSpecific);
    if (!validated) return null;
    if (Object.keys(validated).length > 0) parsedCivSpecific = validated;
  }
  return {
    ...DEFAULT_PRODUCTION_SUPPLY,
    enabled: true,
    ...(typeof value.relics === 'string' ? { relics: value.relics } : {}),
    ...(typeof value.atheism === 'boolean' ? { atheism: value.atheism } : {}),
    ...(typeof value.ships === 'string' ? { ships: value.ships } : {}),
    ...(typeof value.fishSource === 'string' ? { fishSource: value.fishSource as ProductionSupplyConfig['fishSource'] } : {}),
    ...(typeof value.fishWalk === 'number' ? { fishWalk: value.fishWalk } : {}),
    ...(Array.isArray(value.fishTechs) ? { fishTechs: [...value.fishTechs].sort((a, b) => a - b) } : {}),
    ...(typeof value.foodTask === 'string' ? { foodTask: value.foodTask as ProductionSupplyConfig['foodTask'] } : {}),
    ...(typeof value.mahayana === 'boolean' ? { mahayana: value.mahayana } : {}),
    ...(typeof value.grandTrunkRoad === 'boolean' ? { grandTrunkRoad: value.grandTrunkRoad } : {}),
    ...(parsedCivSpecific ? { civSpecific: parsedCivSpecific } : {}),
  };
}

function validRow(value: unknown): value is ArmySupplyRow {
  return (
    object(value) &&
    Object.keys(value).length === 3 &&
    Number.isSafeInteger(value.building) &&
    Number(value.building) >= 0 &&
    typeof value.count === 'string' &&
    value.count.length <= SUPPLY_COUNT_INPUT_LIMIT &&
    typeof value.confirmed === 'boolean'
  );
}

export function decodeArmySupply(search: string): SupplyRead {
  const malformed: SupplyRead = { kind: 'invalid', reason: '无法打开这个供给方案。请从有效的阵容账本重新进入。' };
  if (search.length > MAX_QUERY_LENGTH) return malformed;
  try {
    decodeURIComponent(search);
    const params = new URLSearchParams(search);
    if (params.size !== SUPPLY_KEYS.length || SUPPLY_KEYS.some((key) => params.getAll(key).length !== 1)) return malformed;
    const version = params.get('asv');
    if (params.get('mode') !== 'army-supply' || (version !== SUPPLY_VERSION && version !== '2')) return malformed;
    const rawSource = params.get('asSource')!;
    const { config: source, dataChanged } = decodeArmyCost(rawSource);
    const dataVersion = new URLSearchParams(rawSource).get('acdata');
    if (!source || !dataVersion || !civByEn(source.civ) || !/^[1-4]$/.test(source.age) || !source.rows.length) return malformed;
    if (rawSource !== encodeArmyCost(source, dataVersion)) return malformed;
    const returnTo = '/production?' + rawSource;
    if (dataChanged || dataVersion !== ARMY_COST_DATA) return { kind: 'invalid', reason: '原账本数据版本已变化。请核对原账本后重新规划。', returnTo };
    let plan: unknown;
    try {
      plan = JSON.parse(params.get('asPlan')!);
    } catch {
      return { ...malformed, returnTo };
    }
    const expectedKeys = version === '2' ? 6 : 5;
    if (!object(plan) || Object.keys(plan).length !== expectedKeys) return { ...malformed, returnTo };
    const { stance, planned, walk, farm, rows, supply } = plan;
    if (stance !== '' && stance !== 'current' && stance !== 'plan') return { ...malformed, returnTo };
    if (!Array.isArray(planned) || planned.length > 200 || planned.some((id) => !Number.isSafeInteger(id) || id <= 0)) return { ...malformed, returnTo };
    if (new Set(planned).size !== planned.length || !validDistance(walk, SUPPLY_WALK_DISTANCES) || !validDistance(farm, SUPPLY_FARM_DISTANCES))
      return { ...malformed, returnTo };
    if (!Array.isArray(rows) || rows.length !== source.rows.length || !rows.every(validRow)) return { ...malformed, returnTo };
    const parsedSupply = version === '2' ? validPlanSupply(supply) : undefined;
    if (version === '2' && !parsedSupply) return { ...malformed, returnTo };
    return {
      kind: 'valid',
      source,
      sourceQuery: rawSource,
      settings: { stance, planned, walk, farm, rows, ...(parsedSupply ? { supply: parsedSupply } : {}) },
    };
  } catch {
    return malformed;
  }
}
