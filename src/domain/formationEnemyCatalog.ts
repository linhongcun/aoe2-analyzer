import { CUMAN_MERCENARY_KIPCHAK_ID } from './gameIds';
import type { Building, Trees, Unit } from './types';
import { unitAvailable } from './unitAvailability';
import { hasCls } from './unitClass';
import { unitOptionLabel } from './unitOptionLabel';

export const ENEMY_THREAT_KINDS = ['rush', 'archer', 'skirm', 'spear', 'infantry', 'siege'] as const;
export type EnemyThreatKind = (typeof ENEMY_THREAT_KINDS)[number];
export type EnemyPartnerMode = 'unknown' | 'none' | 'known';
export const TREBUCHET_UNIT_ID = 331;
export const BOMBARD_CANNON_UNIT_ID = 36;

export interface ThreatExampleSpec {
  readonly kind: EnemyThreatKind;
  readonly age: 2 | 3 | 4;
  readonly civ: string;
  readonly unitId: number;
  readonly limited?: true;
}

export type EnemyIntel =
  | { readonly mode: 'none' }
  | {
      readonly mode: 'kind';
      readonly kind: EnemyThreatKind;
      readonly wing?: EnemyThreatKind;
      readonly exampleActive: boolean;
    }
  | {
      readonly mode: 'specific';
      readonly civ: string;
      readonly age: 2 | 3 | 4;
      readonly mainUnitId: number;
      readonly partnerMode: EnemyPartnerMode;
      readonly partnerUnitId?: number;
      readonly testSeenOnly: boolean;
    };

export const ENEMY_THREAT_LABELS: Readonly<Record<EnemyThreatKind, string>> = {
  rush: '骑兵突进',
  archer: '步弓集火',
  skirm: '掷矛反弓',
  spear: '枪兵护卫',
  infantry: '近战步兵',
  siege: '攻城器压阵',
};

export const THREAT_EXAMPLES: Readonly<Record<EnemyThreatKind, Readonly<Record<2 | 3 | 4, ThreatExampleSpec>>>> = {
  rush: {
    2: { kind: 'rush', age: 2, civ: 'Franks', unitId: 448 },
    3: { kind: 'rush', age: 3, civ: 'Franks', unitId: 38 },
    4: { kind: 'rush', age: 4, civ: 'Franks', unitId: 569 },
  },
  archer: {
    2: { kind: 'archer', age: 2, civ: 'Britons', unitId: 4 },
    3: { kind: 'archer', age: 3, civ: 'Britons', unitId: 24 },
    4: { kind: 'archer', age: 4, civ: 'Britons', unitId: 492 },
  },
  skirm: {
    2: { kind: 'skirm', age: 2, civ: 'Byzantines', unitId: 7 },
    3: { kind: 'skirm', age: 3, civ: 'Byzantines', unitId: 6 },
    4: { kind: 'skirm', age: 4, civ: 'Byzantines', unitId: 6 },
  },
  spear: {
    2: { kind: 'spear', age: 2, civ: 'Japanese', unitId: 93 },
    3: { kind: 'spear', age: 3, civ: 'Japanese', unitId: 358 },
    4: { kind: 'spear', age: 4, civ: 'Japanese', unitId: 359 },
  },
  infantry: {
    2: { kind: 'infantry', age: 2, civ: 'Japanese', unitId: 75 },
    3: { kind: 'infantry', age: 3, civ: 'Japanese', unitId: 77 },
    4: { kind: 'infantry', age: 4, civ: 'Japanese', unitId: 567 },
  },
  siege: {
    2: { kind: 'siege', age: 2, civ: 'Cumans', unitId: 1258, limited: true },
    3: { kind: 'siege', age: 3, civ: 'Celts', unitId: 280 },
    4: { kind: 'siege', age: 4, civ: 'Celts', unitId: 588 },
  },
};

export function isEnemyThreatKind(value: string): value is EnemyThreatKind {
  return (ENEMY_THREAT_KINDS as readonly string[]).includes(value);
}

export function isEnemyPartnerMode(value: string): value is EnemyPartnerMode {
  return value === 'unknown' || value === 'none' || value === 'known';
}

export interface EnemyCatalogContext {
  readonly core: {
    readonly units: readonly Unit[];
    readonly unitById: Record<number, Unit>;
    readonly buildingById: Record<number, Building>;
  };
  readonly trees: Trees;
}

/** 仅允许该文明与该时代真实可造的常规陆战兵种，排除海军、经济/僧侣与库曼雇佣兵 1260。 */
export function isEligibleEnemyLandUnit(
  catalog: { readonly core: { readonly unitById: Record<number, Unit> }; readonly trees: Trees },
  civ: string,
  age: 2 | 3 | 4,
  unit: Unit,
): boolean {
  if (unit.id === CUMAN_MERCENARY_KIPCHAK_ID) return false;
  if (hasCls(unit, 16) || unit.b === 45) return false;
  if (unit.b === 109 || unit.b === 84 || unit.b === 104) return false;
  return unitAvailable(catalog, civ, unit.id, age);
}

export function listEnemyLandUnits(catalog: EnemyCatalogContext, civ: string, age: 2 | 3 | 4, excludeUnitId?: number): Unit[] {
  if (!civ) return [];
  return catalog.core.units.filter((unit) => unit.id !== excludeUnitId && isEligibleEnemyLandUnit(catalog, civ, age, unit));
}

export function formatEnemyUnitLabel(
  catalog: { readonly core: { readonly buildingById: Readonly<Record<number, Building | undefined>> } },
  unit: Unit,
  siblings: readonly Unit[],
): string {
  return unitOptionLabel(catalog.core.buildingById, unit, siblings);
}
