/**
 * issue 1700：农田单块可采食物模型与养鱼场证据边界。
 * 农田数值来自固定 .dat 派生的 eco/effects/trees；模型值不是客户端实测。
 * 养鱼场普通满额待核；UGC 仅保留为既有海战评分兼容输入与对读链接，不进入详情主值。
 */
import { ECO } from '../data/eco';
import type { Core } from '../data';
import { treeBlocks, treeRowAge } from './availabilityAge';
import { DAT } from './datEffects';
import type { Trees } from './types';

export const FARM_BUILDING_ID = 50;
export { FISH_TRAP_BUILDING_ID } from './gameIds';
export const FARM_FOOD_RES = 36;
export const FARM_FOOD_DEPENDENCY_RES = 69;
export const FISH_TRAP_FOOD_RES = 88;
export const FARM_FOOD_TECH_IDS = ['14', '13', '12'] as const;
export const MALAY_FISH_TRAP_TECH = 637;
export const UGC_RESOURCES_HREF = 'https://ugc.aoe2.rocks/general/resources/resources/';
export const UGC_RESOURCES_CHECKED = '2026-11-05';
/** 旧海战评分仍使用的 UGC 710 兼容值；详情页不再把它作为普通满额。 */
export const UGC_FISH_TRAP_FOOD_DEFAULT = 710;

const CHINESE = 'Chinese';
const SICILIANS = 'Sicilians';
const MAYANS = 'Mayans';
const SICILIAN_FARM_BONUS_TECH = 772;
const FARM_PREREQ: Record<string, number | null> = { '14': null, '13': 14, '12': 13 };

export type FarmFoodStatus = 'known' | 'pending';
export type FarmFoodMissingReason = 'not-in-tree' | 'locked-by-age' | 'missing-prereq' | null;

export interface FarmFoodContribution {
  techId: 14 | 13 | 12;
  zh: string;
  add: number;
  unlockAge: number;
  active: boolean;
  missingReason: FarmFoodMissingReason;
}

export interface FarmFoodEvaluation {
  buildingId: typeof FARM_BUILDING_ID;
  civ: string;
  age: 1 | 2 | 3 | 4;
  status: FarmFoodStatus;
  value: number | null;
  formatted: string | null;
  unit: '食物/块';
  contributions: FarmFoodContribution[];
  modifiers: {
    chineseTeam: 'none' | 'self-once' | 'external-reference';
    chineseTeamMultiplier: number | null;
    sicilianUpgradeMultiplier: number | null;
    missingCropRotation: boolean;
  };
  teamAssumption: 'own-team-no-extra-ally';
  pendingReason: string | null;
  evidence: {
    baseResource36: number | null;
    techResource36Adds: Record<string, number>;
    dependencyResource69Rules: string[];
    clientRounding: 'pending';
    finalDropoff: 'pending';
    extraAllyStacking: 'pending';
  };
}

export interface FarmFoodModel {
  valid: boolean;
  problem: string | null;
  baseResource36: number | null;
  techAdds: Record<string, number>;
  chinese: { baseMultiplier: number; upgradeMultiplier: number } | null;
  sicilianUpgradeMultiplier: number | null;
}

export interface MalayFishTrapFood {
  tech: number;
  value: number;
  name: string | null;
  triple: boolean;
}

export interface FishTrapFoodAmount {
  /** 旧海战评分兼容输入；不是详情页普通满额结论。 */
  base: number;
  genericStatus: 'pending';
  ordinaryDatResource88: number | null;
  fishTrapStorage: { unitId: number; resourceType: number; amount: number; flag: number } | null;
  malay: MalayFishTrapFood | null;
  malayDatSetValue: number | null;
  patch: string | null;
}

/** 兼容旧测试/调用切片；新农田模型不接收手写切片。 */
export interface FoodEcoSlice {
  meta?: { patch?: unknown };
  ecoTechs?: Record<string, { effects?: unknown } | null | undefined>;
  civEco?: Record<string, unknown>;
  resourceBaseline?: unknown;
  resourceStorageEvidence?: unknown;
}

const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const close = (a: number, b: number, eps = 1e-5): boolean => Math.abs(a - b) <= eps;
const q6 = (value: number): number => Math.round(value * 1e6) / 1e6;

export function formatFoodAmount(value: number): string {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

type ResEffect = { kind?: string; res?: number; op?: string; v?: number; depRes?: number; resMode?: number };
const resEffects = (value: unknown): ResEffect[] => (Array.isArray(value) ? (value.filter((x) => x && typeof x === 'object') as ResEffect[]) : []);

function farmTechAdd(techId: string): number | null {
  const effects = resEffects(ECO.ecoTechs[techId]?.effects).filter((e) => e.res === FARM_FOOD_RES);
  const e = effects[0];
  if (effects.length !== 1 || !e) return null;
  if (e.kind !== 'res' || e.op !== 'dep-add' || e.depRes !== FARM_FOOD_DEPENDENCY_RES || e.resMode !== 1) return null;
  return finite(e.v);
}

function chineseTeamFacts(): FarmFoodModel['chinese'] {
  const rows = (DAT.civs[CHINESE]?.team.eco ?? []).filter((e) => e.res !== undefined);
  if (rows.length !== 4) return null;
  const [base, companion, upgrade, folwark] = rows;
  const shape =
    base?.res === 36 &&
    base.op === 'dep-set' &&
    base.depRes === 36 &&
    base.resMode === 0 &&
    companion?.res === 288 &&
    companion.op === 'dep-set' &&
    companion.depRes === 288 &&
    companion.resMode === 0 &&
    upgrade?.res === 69 &&
    upgrade.op === 'mul' &&
    folwark?.res === 237 &&
    folwark.op === 'dep-set' &&
    folwark.depRes === 36 &&
    folwark.resMode === 0;
  if (!shape) return null;
  const baseMultiplier = finite(base.v);
  const companionMultiplier = finite(companion.v);
  const upgradeMultiplier = finite(upgrade.v);
  const folwarkRatio = finite(folwark.v);
  if (baseMultiplier == null || companionMultiplier == null || upgradeMultiplier == null || folwarkRatio == null) return null;
  if (!close(baseMultiplier, companionMultiplier) || !close(baseMultiplier, upgradeMultiplier) || !close(folwarkRatio, 0.1)) return null;
  return { baseMultiplier, upgradeMultiplier };
}

function sicilianFarmMultiplier(): number | null {
  const entry = DAT.civs[SICILIANS]?.bonus.find((x) => x.tech === SICILIAN_FARM_BONUS_TECH);
  const hits = (entry?.eco ?? []).filter((e) => e.res === FARM_FOOD_DEPENDENCY_RES);
  const hit = hits[0];
  if (!entry || hits.length !== 1 || hit?.op !== 'mul') return null;
  return finite(hit.v);
}

function farmModelFacts(): FarmFoodModel {
  const baseline = ECO.resourceBaseline;
  const baseValid = baseline?.consistent?.['36'] === true && baseline.consistent['69'] === true && finite(baseline.farmFoodResource36) !== null;
  const techAdds: Record<string, number> = {};
  let techProblem: string | null = null;
  const expectedAdds: Record<string, number> = { '14': 75, '13': 125, '12': 175 };
  for (const id of FARM_FOOD_TECH_IDS) {
    const add = farmTechAdd(id);
    if (add == null || !close(add, expectedAdds[id]!)) techProblem = `科技 ${id} 的农田资源命令形状不符`;
    else techAdds[id] = add;
  }
  const chinese = chineseTeamFacts();
  const sicilian = sicilianFarmMultiplier();
  const problem = !baseValid ? '固定 DAT 农田基础资源缺失或不一致' : techProblem;
  return {
    valid: !problem,
    problem,
    baseResource36: baseValid ? finite(baseline?.farmFoodResource36) : null,
    techAdds,
    chinese,
    sicilianUpgradeMultiplier: sicilian,
  };
}

function techNode(trees: Trees, civ: string, techId: number) {
  for (const block of treeBlocks(trees, civ) ?? []) {
    for (const cell of block[3]) {
      if (cell[2] === 't' && cell[3] === techId) return cell;
    }
  }
  return null;
}

function hasUnknownResource69Effect(civ: string): boolean {
  const rec = Object.hasOwn(DAT.civs, civ) ? DAT.civs[civ] : undefined;
  if (!rec) return false;
  const bonusHit = rec.bonus.some((entry) => entry.tech !== SICILIAN_FARM_BONUS_TECH && entry.eco.some((e) => e.res === FARM_FOOD_DEPENDENCY_RES));
  const teamHit = civ !== CHINESE && rec.team.eco.some((e) => e.res === FARM_FOOD_DEPENDENCY_RES);
  return bonusHit || teamHit;
}

export function evaluateFarmFood(
  ctx: { core: Core; trees: Trees },
  civ: string,
  requestedAge: number,
  facts: FarmFoodModel = farmModelFacts(),
): FarmFoodEvaluation {
  const age = Math.max(1, Math.min(4, Math.floor(requestedAge))) as 1 | 2 | 3 | 4;
  const contributions: FarmFoodContribution[] = [];
  let value = facts.baseResource36;
  let pendingReason = facts.problem;
  let chainAvailable = true;
  let chainActive = true;
  let dependencyMultiplier = 1;
  let chineseTeam: FarmFoodEvaluation['modifiers']['chineseTeam'] = 'none';
  let sicilianMultiplier: number | null = null;

  if (civ === CHINESE) {
    if (!facts.chinese) pendingReason ??= '中国团队农田链数据形状不符';
    else {
      chineseTeam = 'self-once';
      dependencyMultiplier = facts.chinese.upgradeMultiplier;
      if (value != null) value = q6(value * facts.chinese.baseMultiplier);
    }
  } else if (civ === SICILIANS) {
    if (facts.sicilianUpgradeMultiplier == null) pendingReason ??= '西西里农田升级倍率缺失或形状不符';
    else {
      sicilianMultiplier = facts.sicilianUpgradeMultiplier;
      dependencyMultiplier = facts.sicilianUpgradeMultiplier;
    }
  } else if (civ && hasUnknownResource69Effect(civ)) {
    pendingReason ??= '存在未登记的农田依赖倍率效果';
  }

  for (const key of FARM_FOOD_TECH_IDS) {
    const techId = Number(key) as 14 | 13 | 12;
    const tech = ctx.core.techById[techId];
    const add = facts.techAdds[key] ?? 0;
    let unlockAge = tech?.age ?? 4;
    let available = true;
    let missingReason: FarmFoodMissingReason = null;
    if (civ) {
      const node = techNode(ctx.trees, civ, techId);
      available = Boolean(node && node[4] === 1 && tech?.civs.includes(civ));
      if (node) unlockAge = treeRowAge(node[0]);
      if (!available) missingReason = 'not-in-tree';
    }
    const prereq = FARM_PREREQ[key];
    if (available && prereq != null && !chainAvailable) missingReason = 'missing-prereq';
    if (!available) chainAvailable = false;
    const active = available && chainActive && unlockAge <= age && missingReason !== 'missing-prereq';
    if (!active && available && missingReason == null) missingReason = 'locked-by-age';
    if (!active) chainActive = false;
    if (active && value != null) value = q6(value + add * dependencyMultiplier);
    contributions.push({ techId, zh: tech?.zh ?? key, add, unlockAge, active, missingReason });
  }

  if (civ === MAYANS) pendingReason ??= '资源持续更久，耗尽前实收待核';
  if (!facts.valid || pendingReason) value = null;
  const formatted = value == null ? null : formatFoodAmount(value);
  return {
    buildingId: FARM_BUILDING_ID,
    civ,
    age,
    status: value == null ? 'pending' : 'known',
    value,
    formatted,
    unit: '食物/块',
    contributions,
    modifiers: {
      chineseTeam,
      chineseTeamMultiplier: chineseTeam === 'self-once' ? (facts.chinese?.upgradeMultiplier ?? null) : null,
      sicilianUpgradeMultiplier: sicilianMultiplier,
      missingCropRotation: ['not-in-tree', 'missing-prereq'].includes(contributions.find((x) => x.techId === 12)?.missingReason ?? ''),
    },
    teamAssumption: 'own-team-no-extra-ally',
    pendingReason,
    evidence: {
      baseResource36: facts.baseResource36,
      techResource36Adds: facts.techAdds,
      dependencyResource69Rules: [
        chineseTeam === 'self-once' ? '中国团队：基础与升级增量按固定 DAT 各计一次' : '无中国团队',
        sicilianMultiplier != null ? '西西里：仅升级增量乘资源 69 倍率' : '无西西里升级倍率',
      ],
      clientRounding: 'pending',
      finalDropoff: 'pending',
      extraAllyStacking: 'pending',
    },
  };
}

export function evaluateFarmFoodByAge(ctx: { core: Core; trees: Trees }, civ: string): FarmFoodEvaluation[] {
  return [1, 2, 3, 4].map((age) => evaluateFarmFood(ctx, civ, age));
}

export function evaluateGenericFarmFood(ctx: { core: Core; trees: Trees }, age: number): FarmFoodEvaluation {
  return evaluateFarmFood(ctx, '', age);
}

/**
 * issue 2614：按显式已研究科技集合计算单块农田可采食物量（复用单一真源 farmModelFacts）。
 * 不依赖时代门控推断科技是否已点，供经济科技收益稳态补种省木公式使用。
 */
export function evaluateFarmFoodForKnown(
  ctx: { core: Core; trees: Trees },
  civ: string,
  knownTechIds: ReadonlySet<number>,
  facts: FarmFoodModel = farmModelFacts(),
): { status: FarmFoodStatus; value: number | null; pendingReason: string | null } {
  let value = facts.baseResource36;
  let pendingReason = facts.problem;
  let dependencyMultiplier = 1;

  if (civ === CHINESE) {
    if (!facts.chinese) pendingReason ??= '中国团队农田链数据形状不符';
    else {
      dependencyMultiplier = facts.chinese.upgradeMultiplier;
      if (value != null) value = q6(value * facts.chinese.baseMultiplier);
    }
  } else if (civ === SICILIANS) {
    if (facts.sicilianUpgradeMultiplier == null) pendingReason ??= '西西里农田升级倍率缺失或形状不符';
    else dependencyMultiplier = facts.sicilianUpgradeMultiplier;
  } else if (civ && hasUnknownResource69Effect(civ)) {
    pendingReason ??= '存在未登记的农田依赖倍率效果';
  }

  for (const key of FARM_FOOD_TECH_IDS) {
    const techId = Number(key) as 14 | 13 | 12;
    const node = civ ? techNode(ctx.trees, civ, techId) : null;
    const tech = ctx.core.techById[techId];
    const available = civ ? Boolean(node && node[4] === 1 && tech?.civs.includes(civ)) : true;
    if (!available || !knownTechIds.has(techId)) continue;
    const add = facts.techAdds[key] ?? 0;
    if (value != null) value = q6(value + add * dependencyMultiplier);
  }

  if (civ === MAYANS) pendingReason ??= '资源持续更久，耗尽前实收待核';
  if (!facts.valid || pendingReason) value = null;
  return { status: value == null ? 'pending' : 'known', value, pendingReason };
}

function rowsOf(source: FoodEcoSlice, civ: string): { tech?: unknown; name?: unknown; effects?: unknown }[] {
  const rows = source.civEco?.[civ];
  return Array.isArray(rows) ? rows.filter((x) => x && typeof x === 'object') : [];
}

function finiteBaseline(value: unknown, key: string): number | null {
  if (!value || typeof value !== 'object') return null;
  const rec = value as Record<string, unknown>;
  const consistent = rec.consistent as Record<string, unknown> | undefined;
  return consistent?.[key] === true ? finite(rec[key === '36' ? 'farmFoodResource36' : key === '69' ? 'farmFoodDependencyResource69' : 'fishTrapFoodResource88']) : null;
}

export function fishTrapFoodAmount(source: FoodEcoSlice = ECO): FishTrapFoodAmount {
  const rows = rowsOf(source, 'Malay').filter((row) => row.tech === MALAY_FISH_TRAP_TECH);
  const hit = rows[0];
  const effects = resEffects(hit?.effects).filter((e) => e.res === FISH_TRAP_FOOD_RES);
  const effect = effects[0];
  const value = rows.length === 1 && effects.length === 1 && effect?.kind === 'res' && effect.op === 'set' ? finite(effect.v) : null;
  const storageRoot = source.resourceStorageEvidence;
  const storageRows = storageRoot && typeof storageRoot === 'object' ? (storageRoot as Record<string, unknown>).fishTrap : null;
  const storage = Array.isArray(storageRows)
    ? (storageRows.find((x) => x && typeof x === 'object' && (x as { resourceType?: unknown }).resourceType === 17) as
        | { unitId: number; resourceType: number; amount: number; flag: number }
        | undefined) ?? null
    : null;
  const patch = typeof source.meta?.patch === 'string' ? source.meta.patch : null;
  return {
    base: UGC_FISH_TRAP_FOOD_DEFAULT,
    genericStatus: 'pending',
    ordinaryDatResource88: finiteBaseline(source.resourceBaseline, '88'),
    fishTrapStorage: storage,
    malay: value == null ? null : { tech: MALAY_FISH_TRAP_TECH, value, name: typeof hit?.name === 'string' ? hit.name : null, triple: false },
    malayDatSetValue: value,
    patch,
  };
}
