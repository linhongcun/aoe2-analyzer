/**
 * issue 2047：2D 战场环境纯领域契约、高地加算倍率上下文与窄口通道夹紧原语。
 * 严格保持零 React、零 CORE、零 DAT 依赖，所有配置字段 100% 满足 structuredClone。
 */
import type { Sim2dSide } from './types';

export type Sim2dElevation = 'flat' | 'a' | 'b';
export type Sim2dFormation = 'standard' | 'staggered';
export type Sim2dTerrain = 'open' | 'chokepoint';

/**
 * 阵营级高地修饰（纯数据，由外部适配器从 DAT.civs[civ].bonus 的 res 211/212/272/273 动态解析）。
 * 严禁在 sim2d 内部硬编码文明名称或引入 datEffects.ts / effects.json。
 */
export interface Sim2dElevationModifiers {
  /** res 211：高打低额外伤害倍率加算（常规 0，鞑靼 +0.25） */
  readonly highAttackBonus?: number;
  /** res 212：低打高额外伤害倍率加算（常规 0） */
  readonly lowAttackBonus?: number;
  /** res 272：低地受高地攻击承伤倍率加算（常规 0） */
  readonly highDefenseMod?: number;
  /** res 273：高地受低地攻击承伤倍率加算（常规 0，格鲁吉亚 -0.15） */
  readonly lowDefenseMod?: number;
}

export interface Sim2dElevationModifiersBySide {
  readonly a?: Sim2dElevationModifiers;
  readonly b?: Sim2dElevationModifiers;
}

export const SIM2D_BATTLE_ENV_PHYSICS = {
  ELEVATION_BASE_HIGH: 1.25,
  ELEVATION_BASE_LOW: 0.75,
  STAGGERED_SPACING_MULT: 2.0,
  CHOKEPOINT_WIDTH: 4.0,
  CHOKEPOINT_HALF_WIDTH: 2.0,
  CHOKEPOINT_BOUNDS_PAD_Y: 1.0,
  CHOKEPOINT_FLANK_AXIAL_WEIGHT: 0.7,
  CHOKEPOINT_FLANK_TANGENT_WEIGHT: 0.3,
  CHOKEPOINT_WALL_BAND_MIN: 0.15,
  CHOKEPOINT_WALL_BAND_RADIUS_MULT: 0.75,
} as const;

export interface Sim2dElevationContext {
  readonly elevation: Sim2dElevation;
  readonly isFlat: boolean;
  /** A 攻击 B 的高地倍率 */
  readonly kAB: number;
  /** B 攻击 A 的高地倍率 */
  readonly kBA: number;
  mult(atkSide: Sim2dSide, defSide: Sim2dSide): number;
}

function cleanMod(v: number | undefined): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** 构造不可变高地倍率上下文；默认平地返回常量 1.0 零开销分支。 */
export function createElevationContext(opts?: {
  readonly elevation?: Sim2dElevation;
  readonly elevationModifiers?: Sim2dElevationModifiersBySide;
}): Sim2dElevationContext {
  const elevation: Sim2dElevation = opts?.elevation === 'a' || opts?.elevation === 'b' ? opts.elevation : 'flat';
  if (elevation === 'flat') {
    return {
      elevation: 'flat',
      isFlat: true,
      kAB: 1,
      kBA: 1,
      mult: () => 1,
    };
  }
  const modsA = opts?.elevationModifiers?.a;
  const modsB = opts?.elevationModifiers?.b;
  const { ELEVATION_BASE_HIGH, ELEVATION_BASE_LOW } = SIM2D_BATTLE_ENV_PHYSICS;
  const kAB =
    elevation === 'a'
      ? Math.max(0, ELEVATION_BASE_HIGH + cleanMod(modsA?.highAttackBonus) + cleanMod(modsB?.highDefenseMod))
      : Math.max(0, ELEVATION_BASE_LOW + cleanMod(modsA?.lowAttackBonus) + cleanMod(modsB?.lowDefenseMod));
  const kBA =
    elevation === 'b'
      ? Math.max(0, ELEVATION_BASE_HIGH + cleanMod(modsB?.highAttackBonus) + cleanMod(modsA?.highDefenseMod))
      : Math.max(0, ELEVATION_BASE_LOW + cleanMod(modsB?.lowAttackBonus) + cleanMod(modsA?.lowDefenseMod));
  return {
    elevation,
    isFlat: false,
    kAB,
    kBA,
    mult(atkSide: Sim2dSide, defSide: Sim2dSide): number {
      if (atkSide === defSide) return 1;
      return atkSide === 'a' ? kAB : kBA;
    },
  };
}

/** 窄口 Y 轴安全夹紧：确保 |y| <= max(0, chokeHalfWidth - rColl) 且永不返回 NaN。 */
export function clampChokeY(y: number, rColl: number, chokeHalfWidth: number): number {
  const safeR = Number.isFinite(rColl) && rColl > 0 ? rColl : 0;
  const maxY = Math.max(0, chokeHalfWidth - safeR);
  if (!Number.isFinite(y)) return 0;
  return Math.max(-maxY, Math.min(maxY, y));
}

/** issue 2586：解析 A/B 分侧阵型；formationA / formationB 显式优先，formation 兜底。 */
export function resolveSideFormations(opts?: {
  readonly formation?: Sim2dFormation;
  readonly formationA?: Sim2dFormation;
  readonly formationB?: Sim2dFormation;
}): { readonly a: Sim2dFormation; readonly b: Sim2dFormation } {
  const base: Sim2dFormation = opts?.formation === 'staggered' ? 'staggered' : 'standard';
  const a: Sim2dFormation = opts?.formationA === 'staggered' ? 'staggered' : opts?.formationA === 'standard' ? 'standard' : base;
  const b: Sim2dFormation = opts?.formationB === 'staggered' ? 'staggered' : opts?.formationB === 'standard' ? 'standard' : base;
  return { a, b };
}
