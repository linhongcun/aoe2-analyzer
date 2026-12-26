// 冲车驻步兵共享领域底座（issue 2628）：纯叶子模块，零 CORE / datEffects / sim2d / React 依赖。
import type { Unit } from './types';

export const RAM_UNIT_IDS = [1258, 422, 548] as const;
export type RamUnitId = (typeof RAM_UNIT_IDS)[number];
export const RAM_UNIT_ID_SET: ReadonlySet<number> = new Set<number>(RAM_UNIT_IDS);
export const RAM_ELEPHANT_NO_GARRISON_IDS: ReadonlySet<number> = new Set([1744, 1746]);

export const RAM_GARRISON_CAPACITY = 6;
export const RAM_INFANTRY_BUILDING_ATK_PER_UNIT = 10;
export const RAM_INFANTRY_SPEED_PER_UNIT = 0.05;
export const RAM_MARCH_REFERENCE_TILES = 10;
export const RAM_GARRISON_ALLOWED_DAT_CLASSES = [6, 0, 44, 4] as const;
export const RAM_GARRISON_BOOST_DAT_CLASS = 6;

export type RamOccupantGroup = 'infantry' | 'archer' | 'gunpowder' | 'villager';

export interface RamGarrisonEffect {
  readonly ramId: RamUnitId;
  readonly capacity: number;
  readonly infantryCount: number;
  readonly buildingAttackBonus: number;
  readonly speedBonus: number;
  readonly baseAllBuildingAttack: number;
  readonly effectiveAllBuildingAttack: number;
  readonly baseSpeed: number;
  readonly effectiveSpeed: number;
  readonly march10TilesSeconds: number;
}

const STRICT_GAR_RE = /^(?:0|[1-6])$/;

export const isRamUnitId = (id: number): id is RamUnitId => RAM_UNIT_ID_SET.has(id);
export const isRamElephantNoGarrison = (id: number): boolean => RAM_ELEPHANT_NO_GARRISON_IDS.has(id);

export function classifyRamOccupant(u: Pick<Unit, 'datClass'>): RamOccupantGroup | null {
  switch (u.datClass) {
    case 6:
      return 'infantry';
    case 0:
      return 'archer';
    case 44:
      return 'gunpowder';
    case 4:
      return 'villager';
    default:
      return null;
  }
}

export const canGarrisonInRam = (u: Pick<Unit, 'datClass'>): boolean => classifyRamOccupant(u) !== null;
export const doesRamOccupantBoost = (u: Pick<Unit, 'datClass'>): boolean => u.datClass === RAM_GARRISON_BOOST_DAT_CLASS;

export function parseRamGarrisonCount(raw: string): number | null {
  return STRICT_GAR_RE.test(raw) ? Number(raw) : null;
}

export function computeRamGarrisonEffect(params: {
  readonly ramId: number;
  readonly infantryCount: number;
  readonly baseAllBuildingAttack: number;
  readonly baseSpeed: number;
}): RamGarrisonEffect | null {
  const { ramId, infantryCount, baseAllBuildingAttack, baseSpeed } = params;
  if (!isRamUnitId(ramId)) return null;
  if (!Number.isInteger(infantryCount) || infantryCount < 0 || infantryCount > RAM_GARRISON_CAPACITY) return null;
  if (!Number.isFinite(baseAllBuildingAttack) || baseAllBuildingAttack < 0) return null;
  if (!Number.isFinite(baseSpeed) || baseSpeed <= 0) return null;

  const buildingAttackBonus = RAM_INFANTRY_BUILDING_ATK_PER_UNIT * infantryCount;
  const speedBonus = Number((RAM_INFANTRY_SPEED_PER_UNIT * infantryCount).toFixed(4));
  const effectiveAllBuildingAttack = baseAllBuildingAttack + buildingAttackBonus;
  const effectiveSpeed = baseSpeed + speedBonus;
  if (!Number.isFinite(effectiveSpeed) || effectiveSpeed <= 0) return null;

  return {
    ramId,
    capacity: RAM_GARRISON_CAPACITY,
    infantryCount,
    buildingAttackBonus,
    speedBonus,
    baseAllBuildingAttack,
    effectiveAllBuildingAttack,
    baseSpeed,
    effectiveSpeed,
    march10TilesSeconds: RAM_MARCH_REFERENCE_TILES / effectiveSpeed,
  };
}
