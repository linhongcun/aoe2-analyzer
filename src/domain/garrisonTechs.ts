/** Technology eligibility shared by construction and garrison previews. */
import raw from '../../data/game/garrison_techs.json';
import type { Core } from '../data';
import type { Building, Trees } from './types';
import { civStatus } from './civStatus';
import { productionTechAge } from './productionTechAge';
import { disabledTechSet, isCivTechEnabled } from './availabilityAge';

export interface GarrisonTechData {
  techs: Record<string, unknown>;
  numericEffectTechs?: readonly number[];
  unitUpgradeTechs?: Record<string, number[]>;
  civs: Record<string, { free: number[]; disabled: number[] }>;
}
interface Context {
  core: Core;
  trees: Trees;
}
interface Config {
  civ: string;
  age: number;
  techs: number[];
  rows: { unitId: number }[];
}
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export const GARRISON_TECH_DATA: GarrisonTechData = deepFreeze(raw as GarrisonTechData);
export const GARRISON_NUMERIC_EFFECT_TECH_IDS: ReadonlySet<number> = new Set(GARRISON_TECH_DATA.numericEffectTechs ?? []);
const DEFAULT_SHAPE_UPGRADES: ReadonlySet<number> = new Set(Object.values(GARRISON_TECH_DATA.unitUpgradeTechs ?? {}).flat());
const shapeUpgradeSet = (data: GarrisonTechData): ReadonlySet<number> =>
  data === GARRISON_TECH_DATA ? DEFAULT_SHAPE_UPGRADES : new Set(Object.values(data.unitUpgradeTechs ?? {}).flat());

export function implicitShapeTechs(
  ctx: Context,
  b: Building,
  config: Config,
  data: GarrisonTechData,
  shapeUpgrades: ReadonlySet<number> = shapeUpgradeSet(data),
): number[] {
  const found = new Set<number>();
  const add = (id: number) => {
    if (found.has(id)) return;
    found.add(id);
    const pre = ctx.core.techById[id]?.pre;
    if (pre && shapeUpgrades.has(pre)) add(pre);
  };
  for (const id of [b.id, ...config.rows.map((r) => r.unitId)]) for (const tid of data.unitUpgradeTechs?.[id] ?? []) add(tid);
  return [...found];
}

const EMPTY_DISABLED_KEY: object = {};
const freeEligibilityCache = new WeakMap<
  Core,
  WeakMap<Trees, WeakMap<GarrisonTechData['techs'], WeakMap<object, Map<string, Map<number, boolean>>>>>
>();

function getFreeEligibilityMap(
  ctx: Context,
  config: Pick<Config, 'civ' | 'age'>,
  data: GarrisonTechData,
): Map<number, boolean> | null {
  const disabledArr = data.civs[config.civ]?.disabled;
  if (!Object.isFrozen(ctx.core) || !Object.isFrozen(data.techs) || (disabledArr && !Object.isFrozen(disabledArr))) return null;
  let byTrees = freeEligibilityCache.get(ctx.core);
  if (!byTrees) {
    byTrees = new WeakMap();
    freeEligibilityCache.set(ctx.core, byTrees);
  }
  let byTechs = byTrees.get(ctx.trees);
  if (!byTechs) {
    byTechs = new WeakMap();
    byTrees.set(ctx.trees, byTechs);
  }
  let byDis = byTechs.get(data.techs);
  if (!byDis) {
    byDis = new WeakMap();
    byTechs.set(data.techs, byDis);
  }
  const dk: object = disabledArr ?? EMPTY_DISABLED_KEY;
  let byKey = byDis.get(dk);
  if (!byKey) {
    byKey = new Map();
    byDis.set(dk, byKey);
  }
  const key = `${config.civ}:${config.age}`;
  let cached = byKey.get(key);
  if (!cached) {
    cached = new Map();
    byKey.set(key, cached);
  }
  return cached;
}

export function freeGarrisonTechs(
  ctx: Context,
  b: Building,
  config: Config,
  data = GARRISON_TECH_DATA,
  status: Record<string, number> = civStatus(ctx.trees, config.civ),
  shapeUpgrades: ReadonlySet<number> = shapeUpgradeSet(data),
): number[] {
  const freeList = data.civs[config.civ]?.free ?? [];
  if (!freeList.length) return [];
  const disabled = disabledTechSet(data.civs, config.civ);
  const availCache = getFreeEligibilityMap(ctx, config, data) ?? new Map<number, boolean>();
  const isEligible = (tid: number): boolean => {
    const cached = availCache.get(tid);
    if (cached !== undefined) return cached;
    const t = ctx.core.techById[tid];
    const ok = !!t && isCivTechEnabled(t, config.civ, status, disabled) && productionTechAge(t, config.civ) <= config.age && !!data.techs[t.id];
    availCache.set(tid, ok);
    return ok;
  };
  const known = new Set(config.techs);
  for (const tid of implicitShapeTechs(ctx, b, config, data, shapeUpgrades)) known.add(tid);
  for (const tid of [...known]) {
    let pre = ctx.core.techById[tid]?.pre;
    while (pre && shapeUpgrades.has(pre) && !known.has(pre)) {
      known.add(pre);
      pre = ctx.core.techById[pre]?.pre;
    }
  }
  const accepted = new Set<number>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of freeList) {
      const pre = ctx.core.techById[id]?.pre;
      if (accepted.has(id) || !isEligible(id) || (shapeUpgrades.has(id) && !known.has(id)) || (pre && isEligible(pre) && !known.has(pre))) continue;
      accepted.add(id);
      known.add(id);
      changed = true;
    }
  }
  return [...accepted].sort((a, b) => a - b);
}
