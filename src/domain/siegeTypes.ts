/** issue 308 / 1469 / 1629 / 1873：攻城拆建筑常量、解析器与类型契约（零循环依赖、无 core.ts 静态边）。 */
import { MOUNTED_REDUCTION_CLASS } from './affects';
import type { SiegeBdrBreakdown } from './siegeEvidence';
import type { Building, Tech, Trees, Unit } from './types';

export type { SiegeBdrBreakdown };

// 有界的小规模理想齐射工具；避免把任意大军数量误读成包含碰撞/寻路的模拟。
export const SIEGE_MAX_COUNT = 40;
export const SIEGE_SPEED = 1.7;
export const SIEGE_DEFAULT_UNIT_ID = 1258;
export const SIEGE_DEFAULT_N = 4;
export const SIEGE_DEFAULT_BUILDING_ID = 82;
export const SIEGE_DEFAULT_BUDGET = 1600;
export const SIEGE_BUDGET_MIN = 200;
export const SIEGE_BUDGET_MAX = 10000;
export const SIEGE_BUDGET_CHIPS: readonly number[] = [800, 1200, 1600, 2400, 3200];
export const SIEGE_UNIT_IDS: readonly number[] = [1258, 422, 548, 1744, 1746, 331, 1942, 280, 550, 588, 36, 1709];
export const SIEGE_MANGONEL_IDS: readonly number[] = [280, 550, 588];
export const SIEGE_EVIDENCE_UNIT_ID = 36;
export const SIEGE_EVIDENCE_UNIT_IDS: readonly number[] = [36, 1709];
/** 与建筑无关的攻方附加攻击类别；issue 2583 起常规分支解码完整 building.armours，此处继续排除非建筑类。 */
export const SIEGE_IRRELEVANT_ATTACK_CLASSES: ReadonlySet<string> = new Set(['攻城武器', '重型攻城武器', '船只', '僧侣', MOUNTED_REDUCTION_CLASS, '掷矛手']);
export const SIEGE_COMPARE_IDS: readonly number[] = [109, 82, 79, 117, 487];
export const SIEGE_MANGONEL_REASON = '主弹与副弹的伤害结算尚未对齐，不推算击数与用时。';
/** issue 2583：保留供结果卡片展示与 armours 缺失时的 fail-closed 回退文案。 */
export const SIEGE_STONE_DEFENSE_REASON = '建筑的「石质防御」护甲数据尚未对齐，不推算击数与用时。';

export type SiegeTargetAge = 1 | 2 | 3 | 4;
export const SIEGE_TARGET_AGES: readonly SiegeTargetAge[] = [1, 2, 3, 4];
export const SIEGE_AGE_LABELS: Readonly<Record<SiegeTargetAge, string>> = {
  1: '黑暗',
  2: '封建',
  3: '城堡',
  4: '帝王',
};
export const SIEGE_UNIT_DEFAULT_AGE: Readonly<Record<number, SiegeTargetAge>> = {
  1258: 3,
  422: 4,
  548: 4,
  1744: 3,
  1746: 4,
  331: 4,
  1942: 4,
  280: 3,
  550: 4,
  588: 4,
  36: 4,
  1709: 4,
};

export function defaultSiegeTargetAge(u: Pick<Unit, 'age'>): SiegeTargetAge {
  if (u.age === 1 || u.age === 2 || u.age === 3 || u.age === 4) return u.age;
  return 4;
}

export function defaultSiegeAttackerAge(u: Pick<Unit, 'age'>): SiegeTargetAge {
  return defaultSiegeTargetAge(u);
}

export function isEvidenceSiegeUnit(unitId: number): boolean {
  return SIEGE_EVIDENCE_UNIT_IDS.includes(unitId);
}

export function isRegularSiegeUnit(unitId: number): boolean {
  return SIEGE_UNIT_IDS.includes(unitId) && !isEvidenceSiegeUnit(unitId) && !SIEGE_MANGONEL_IDS.includes(unitId);
}

export function siegeUnitCounter(unitId: number): '头' | '台' {
  return unitId === 1744 || unitId === 1746 ? '头' : '台';
}

/** 仅接受严格十进制正整数且落在 [1, SIEGE_MAX_COUNT]（拒绝空串、前导零、正负号、空白、小数、科学计数法与非数字）。 */
export function parseSiegeCountInput(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 && n <= SIEGE_MAX_COUNT ? n : null;
}

/** 仅接受严格十进制正整数且落在 [SIEGE_BUDGET_MIN, SIEGE_BUDGET_MAX]。 */
export function parseSiegeBudgetInput(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= SIEGE_BUDGET_MIN && n <= SIEGE_BUDGET_MAX ? n : null;
}

export interface SiegeConfig {
  unit: number;
  n: number;
  bldg: number;
  civ: string;
  armor: number[];
  techs: number[];
  bage: SiegeTargetAge;
  /** 攻方时代（缺省取单位自然时代 u.age；可选字段零破坏保护 issue 1866–1868 SiegeConfig 字面量构造） */
  aage?: SiegeTargetAge;
  /** 守方文明英文键（缺省 '' 不限文明） */
  dciv?: string;
  /** 同预算横向对照预算（缺省 1600） */
  budget?: number;
}

/** 解码与规范化后的完整配置（页面内部零 undefined 判断）。 */
export interface DecodedSiegeConfig extends SiegeConfig {
  aage: SiegeTargetAge;
  dciv: string;
  budget: number;
}

export interface SiegeDecodeWithTrim {
  config: DecodedSiegeConfig;
  trimmedTechs: number[];
  trimmedArmor: number[];
}

export interface SiegeDefenderTech {
  id: number;
  en: string;
  unique: boolean;
}

export interface SiegeTechContext {
  techs: readonly Tech[];
  trees?: Trees;
}

export interface SiegeCatalog {
  units: readonly Unit[];
  buildings: readonly Building[];
  techs?: readonly Tech[];
  trees?: Trees;
}

export interface SiegeRegenInfo {
  readonly regenPerMin: number;
  readonly regenPerInterval: number;
  readonly interval: number;
  readonly withoutRegenHits: number;
  readonly withoutRegenGameSeconds: number;
}

export interface SiegeUnbreakableInfo {
  readonly damage: number;
  readonly volleyDamage: number;
  readonly regenPerMin: number;
  readonly regenPerInterval: number;
  readonly interval: number;
  readonly targetHp: number;
  readonly bdr?: SiegeBdrBreakdown;
}

export type SiegeFailureCode = 'untrainable' | 'unbuildable' | 'unbreakable' | 'missing-target-hp' | 'missing-target-armor';
export type SiegeResult =
  | {
      verified: true;
      damage: number;
      hits: number;
      gameSeconds: number;
      realSeconds: number;
      targetHp: number;
      bdr?: SiegeBdrBreakdown;
      regen?: SiegeRegenInfo;
    }
  | {
      verified: false;
      reason: string;
      code?: SiegeFailureCode;
      missingCategory?: string;
      unbreakable?: SiegeUnbreakableInfo;
    };

export type SiegeCanonical = { kind: 'ignore' } | { kind: 'keep' } | { kind: 'replace' };
