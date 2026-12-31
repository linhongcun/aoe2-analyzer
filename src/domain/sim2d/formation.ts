/**
 * issue 2015：1–3 行混编自然列阵、严格 (x, y) ↔ (-x, y) 镜像坐标生成与单兵运行时初始化。
 */
import type { Cost, Unit } from '../types';
import type { Fighter } from '../duelFighter';
import { clampChokeY, resolveSideFormations, SIM2D_BATTLE_ENV_PHYSICS, type Sim2dFormation, type Sim2dTerrain } from './battleEnv';
import {
  computeBuildingInitialGap,
  hasBuildingsInput,
  layoutSideBuildingsAndField,
  toBuildingUnitMeta,
} from './buildingPlacement';
import { computeCombatRadius, computeInitialGap, effectiveCollisionRadius, effectiveOutlineRadius } from './eligibility';
import { unitInitialSeed } from './rng';
import {
  SIM2D_PHYSICS,
  SIM2D_UNIT_STATE,
  type Sim2dBuildingsBySide,
  type Sim2dEntityKind,
  type Sim2dGarrisonSourceType,
  type Sim2dRowInput,
  type Sim2dRowSpecialConfig,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dUnitMeta,
  type UnitSpecialState,
} from './types';

export function costSum(cost: Cost): number {
  let total = 0;
  for (const v of Object.values(cost)) {
    if (typeof v === 'number' && Number.isFinite(v)) total += v;
  }
  return total;
}

export function createEmptySpecialState(): UnitSpecialState {
  return {
    charge: 0,
    maxCharge: 0,
    shieldCharges: 0,
    kills: 0,
    killStacks: 0,
    bonusAttack: 0,
    bonusMaxHp: 0,
    armorStripMelee: 0,
    armorStripPierce: 0,
    auraSpeedMult: 1,
    auraReloadReduce: 0,
    auraRegenPerSec: 0,
    formationAttackBonus: 0,
    formationArmorBonus: 0,
    formationHpBonus: 0,
    formationHpPct: 0,
    meleeShieldMax: 0,
    meleeShieldCharge: 0,
    meleeShieldCharges: 0,
    dotInstances: [],
    slowSpeedMult: 1,
    slowUntil: -1,
    atkSpeedExpiries: [],
    attackSpeedReduce: 0,
    lowHpTransformed: false,
    lowHpAttackDelta: 0,
    lowHpMeleeArmorDelta: 0,
    lowHpPierceArmorDelta: 0,
    lowHpSpeedDelta: 0,
    lowHpRofDelta: 0,
    rangedCharge: 0,
    rangedChargeMax: 0,
  };
}

export interface CreateUnitParams {
  id: number;
  side: Sim2dSide;
  rowIndex: number;
  formationRowIndex?: number;
  slotInRow: number;
  uid: number;
  fighter: Fighter;
  pic?: Unit['pic'];
  datClass?: number;
  x: number;
  y: number;
  facing: number;
  battleSeed: number;
  isDynamicSpawn: boolean;
  spawnKind?: 'dismount' | 'extra' | 'garrison';
  entityKind?: Sim2dEntityKind;
  buildingIndex?: number;
  garrisonGroupIndex?: number;
  sourceGarrisonType?: Sim2dGarrisonSourceType;
  sourceRowIndex?: number;
  sourceCarrierUnitId?: number;
  canFire?: boolean;
  chokepointDeferred?: boolean;
  collisionRadius?: number;
  outlineRadius?: number;
  combatRadiusOverride?: number;
  nextAttackStartAt?: number;
}

export function createRuntimeUnit(p: CreateUnitParams): Sim2dRuntimeUnit {
  const formationRowIndex = p.formationRowIndex ?? p.rowIndex;
  const c = p.fighter.contact;
  const collisionRadius = p.collisionRadius ?? effectiveCollisionRadius(p.fighter);
  const outlineRadius = p.outlineRadius ?? effectiveOutlineRadius(p.fighter);
  const combatRadius = p.combatRadiusOverride ?? computeCombatRadius(collisionRadius, outlineRadius);
  const rawDelay = p.fighter.ranged ? (c?.attackDelaySeconds ?? c?.firstHitDelay ?? 0) : 0;
  const attackDelay = Math.max(0, Math.min(rawDelay, p.fighter.rof));
  const projectileSpeed = c?.projectileSpeed ?? SIM2D_PHYSICS.DEFAULT_PROJ_SPEED;
  return {
    id: p.id,
    side: p.side,
    sideSign: p.side === 'a' ? 1 : -1,
    rowIndex: p.rowIndex,
    formationRowIndex,
    slotInRow: p.slotInRow,
    uid: p.uid,
    fighter: p.fighter,
    pic: p.pic,
    ...(p.datClass !== undefined ? { datClass: p.datClass } : {}),
    collisionRadius,
    outlineRadius,
    combatRadius,
    speed: Math.max(0, c?.speed ?? 0),
    minRange: Math.max(0, c?.minRange ?? 0),
    attackDelay,
    projectileSpeed,
    accuracyDispersion: Math.max(0, c?.accuracyDispersion ?? 0),
    blastAttackLevel: c?.blastAttackLevel ?? 0,
    friendlyFireDamage: c?.friendlyFireDamage ?? 1,
    hasGuidance: Boolean(c?.ballistics || c?.projectileGuidance),
    entityKind: p.entityKind ?? 'field',
    ...(p.buildingIndex !== undefined ? { buildingIndex: p.buildingIndex } : {}),
    ...(p.garrisonGroupIndex !== undefined ? { garrisonGroupIndex: p.garrisonGroupIndex } : {}),
    ...(p.sourceGarrisonType !== undefined ? { sourceGarrisonType: p.sourceGarrisonType } : {}),
    ...(p.sourceRowIndex !== undefined ? { sourceRowIndex: p.sourceRowIndex } : {}),
    ...(p.sourceCarrierUnitId !== undefined ? { sourceCarrierUnitId: p.sourceCarrierUnitId } : {}),
    ...(p.canFire !== undefined ? { canFire: p.canFire } : {}),
    ...(p.chokepointDeferred ? { chokepointDeferred: true } : {}),
    isDynamicSpawn: p.isDynamicSpawn,
    spawnKind: p.spawnKind,
    maxHp: p.fighter.hp,
    hp: p.fighter.hp,
    alive: true,
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    facing: p.facing,
    state: SIM2D_UNIT_STATE.Idle,
    targetId: -1,
    nextAttackStartAt: p.nextAttackStartAt ?? 0,
    lastWindupStartAt: 0,
    windupStartAt: null,
    windupEndAt: null,
    lastWindupEndAt: 0,
    activeBurst: null,
    windupTargetId: -1,
    windupIsRangedCharge: false,
    attackFlashUntil: -1,
    hasAttackedBefore: false,
    lastAttackAt: Number.NEGATIVE_INFINITY,
    stuckTime: 0,
    lastProgressDist: Number.POSITIVE_INFINITY,
    rngState: unitInitialSeed(p.battleSeed, formationRowIndex, p.slotInRow, p.fighter),
    special: createEmptySpecialState(),
  };
}

export function toUnitMeta(u: Sim2dRuntimeUnit, rowSpecial?: Sim2dRowSpecialConfig): Sim2dUnitMeta {
  const isDismountSpawn = u.spawnKind === 'dismount';
  const allowSpecialMeta = !u.isDynamicSpawn || u.spawnKind === 'garrison';
  return {
    id: u.id,
    side: u.side,
    rowIndex: u.rowIndex,
    uid: u.uid,
    name: u.fighter.name,
    ...(u.pic !== undefined ? { pic: u.pic } : {}),
    maxHp: u.maxHp,
    speed: u.speed,
    collisionRadius: u.collisionRadius,
    outlineRadius: u.outlineRadius,
    ranged: u.fighter.ranged,
    rng: u.fighter.rng,
    cost: isDismountSpawn ? {} : u.fighter.cost,
    costTotal: isDismountSpawn ? 0 : costSum(u.fighter.cost),
    ...(u.isDynamicSpawn ? { isDynamicSpawn: true } : {}),
    ...(u.spawnKind ? { spawnKind: u.spawnKind } : {}),
    ...(u.entityKind === 'garrison'
      ? {
          entityKind: 'garrison' as const,
          sourceBuildingIndex: u.buildingIndex,
          ...(u.garrisonGroupIndex !== undefined ? { sourceGarrisonGroupIndex: u.garrisonGroupIndex } : {}),
          ...(u.sourceGarrisonType !== undefined ? { sourceGarrisonType: u.sourceGarrisonType } : {}),
          ...(u.sourceRowIndex !== undefined ? { sourceRowIndex: u.sourceRowIndex } : {}),
          ...(u.sourceCarrierUnitId !== undefined ? { sourceCarrierUnitId: u.sourceCarrierUnitId } : {}),
          ...(u.minRange > 0 ? { minRange: u.minRange } : {}),
        }
      : {}),
    ...(rowSpecial?.dodgeShield && allowSpecialMeta ? { shieldMax: rowSpecial.dodgeShield.maxCharges } : {}),
    ...(rowSpecial?.charge && allowSpecialMeta ? { hasCharge: true } : {}),
    ...(rowSpecial?.killScaling && allowSpecialMeta ? { killScaleMax: rowSpecial.killScaling.maxStacks } : {}),
    ...(rowSpecial?.hussiteCover && allowSpecialMeta ? { hasHussiteCover: true } : {}),
    ...(rowSpecial?.unitAura && allowSpecialMeta ? { auraRange: rowSpecial.unitAura.range } : {}),
    ...(rowSpecial?.meleeShield && allowSpecialMeta ? { hasMeleeShield: true } : {}),
  };
}

export interface IndexedFormationRow {
  readonly row: Sim2dRowInput;
  readonly rowIndex: number;
  readonly formationRowIndex: number;
}

export function orderFieldRowsForFormation(rows: readonly Sim2dRowInput[]): {
  melee: IndexedFormationRow[];
  ranged: IndexedFormationRow[];
  all: IndexedFormationRow[];
  rowMap: number[];
} {
  const meleeRaw: { row: Sim2dRowInput; rowIndex: number }[] = [];
  const rangedRaw: { row: Sim2dRowInput; rowIndex: number }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.fighter.ranged) rangedRaw.push({ row, rowIndex: i });
    else meleeRaw.push({ row, rowIndex: i });
  }
  const rowMap = new Array<number>(rows.length).fill(0);
  const melee: IndexedFormationRow[] = [];
  const ranged: IndexedFormationRow[] = [];
  let rank = 0;
  for (const item of meleeRaw) {
    rowMap[item.rowIndex] = rank;
    melee.push({ row: item.row, rowIndex: item.rowIndex, formationRowIndex: rank++ });
  }
  for (const item of rangedRaw) {
    rowMap[item.rowIndex] = rank;
    ranged.push({ row: item.row, rowIndex: item.rowIndex, formationRowIndex: rank++ });
  }
  return { melee, ranged, all: [...melee, ...ranged], rowMap };
}

export interface FormationResult {
  units: Sim2dRuntimeUnit[];
  metas: Sim2dUnitMeta[];
  initialGap: number;
  formationRowMap: { a: number[]; b: number[] };
}

export interface FormationEnvOptions {
  readonly formation?: Sim2dFormation;
  readonly formationA?: Sim2dFormation;
  readonly formationB?: Sim2dFormation;
  readonly terrain?: Sim2dTerrain;
}

function sideEnvOf(env: FormationEnvOptions | undefined, side: Sim2dSide): FormationEnvOptions {
  const forms = resolveSideFormations(env);
  return { formation: side === 'a' ? forms.a : forms.b, ...(env?.terrain ? { terrain: env.terrain } : {}) };
}

function layoutFieldSubset(
  side: Sim2dSide,
  indexed: readonly IndexedFormationRow[],
  frontEdgeDist: number,
  battleSeed: number,
  startId: number,
  env?: FormationEnvOptions,
): { units: Sim2dRuntimeUnit[]; cursorX: number; nextId: number; rowGap: number } {
  const sideSign: 1 | -1 = side === 'a' ? 1 : -1;
  const facing = side === 'a' ? 0 : Math.PI;
  const isStaggered = env?.formation === 'staggered';
  const chokeHalfWidth = env?.terrain === 'chokepoint' ? SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH : undefined;
  const spacing = isStaggered ? SIM2D_PHYSICS.FORMATION_SPACING * SIM2D_BATTLE_ENV_PHYSICS.STAGGERED_SPACING_MULT : SIM2D_PHYSICS.FORMATION_SPACING;
  const rowGap = isStaggered ? SIM2D_PHYSICS.ROW_GAP * SIM2D_BATTLE_ENV_PHYSICS.STAGGERED_SPACING_MULT : SIM2D_PHYSICS.ROW_GAP;

  const out: Sim2dRuntimeUnit[] = [];
  let cursorX = frontEdgeDist;
  let nextId = startId;

  for (const { row, rowIndex, formationRowIndex } of indexed) {
    const rColl = effectiveCollisionRadius(row.fighter);
    const rOut = effectiveOutlineRadius(row.fighter);
    const pitch = Math.max(2 * rOut, 2 * rColl, SIM2D_PHYSICS.FORMATION_MIN_UNIT_DIAMETER) * spacing;
    const naturalCols = Math.max(1, Math.round(Math.sqrt(row.count * SIM2D_PHYSICS.FORMATION_ASPECT)));
    let cols = naturalCols;
    if (chokeHalfWidth !== undefined) {
      const maxY = Math.max(0, chokeHalfWidth - rColl);
      const maxCols = Math.max(1, Math.floor((2 * maxY + 1e-9) / pitch) + 1);
      cols = Math.min(naturalCols, maxCols);
    }
    const isChokeStaggered = chokeHalfWidth !== undefined && isStaggered;
    const evenCols = cols;
    const oddCols = isChokeStaggered ? Math.max(1, cols - 1) : cols;

    let slot = 0;
    let rank = 0;
    while (slot < row.count) {
      const rankCap = rank % 2 === 0 ? evenCols : oddCols;
      const inRank = Math.min(rankCap, row.count - slot);
      const depth = cursorX + rOut + rank * pitch;
      const x = -sideSign * depth;
      const staggerY = isStaggered && !isChokeStaggered && rank % 2 === 1 ? 0.5 * pitch : 0;
      for (let col = 0; col < inRank; col++) {
        const rawY = (col - (inRank - 1) / 2) * pitch + staggerY;
        const y = chokeHalfWidth !== undefined ? clampChokeY(rawY, rColl, chokeHalfWidth) : rawY;
        out.push(
          createRuntimeUnit({
            id: nextId++,
            side,
            rowIndex,
            formationRowIndex,
            slotInRow: slot,
            uid: row.uid,
            fighter: row.fighter,
            pic: row.pic,
            ...(row.datClass !== undefined ? { datClass: row.datClass } : {}),
            x,
            y,
            facing,
            battleSeed,
            isDynamicSpawn: false,
          }),
        );
        slot++;
      }
      rank++;
    }
    cursorX += rOut + Math.max(0, rank - 1) * pitch + rOut + rowGap;
  }
  return { units: out, cursorX, nextId, rowGap };
}

function layoutSide(
  side: Sim2dSide,
  rows: readonly Sim2dRowInput[],
  frontEdgeDist: number,
  battleSeed: number,
  startId: number,
  env?: FormationEnvOptions,
): Sim2dRuntimeUnit[] {
  return layoutFieldSubset(side, orderFieldRowsForFormation(rows).all, frontEdgeDist, battleSeed, startId, env).units;
}

/** 生成 A/B 严格镜像对称的初始编队（(x_B, y_B) === (-x_A_mirror, +y_A_mirror)） */
export function buildFormations(
  a: readonly Sim2dRowInput[],
  b: readonly Sim2dRowInput[],
  battleSeed: number,
  env?: FormationEnvOptions,
  buildings?: Sim2dBuildingsBySide,
): FormationResult {
  const formationRowMap = { a: orderFieldRowsForFormation(a).rowMap, b: orderFieldRowsForFormation(b).rowMap };
  const envA = sideEnvOf(env, 'a');
  const envB = sideEnvOf(env, 'b');
  if (!hasBuildingsInput(buildings)) {
    const initialGap = computeInitialGap(a, b);
    const halfGap = initialGap / 2;
    const unitsA = layoutSide('a', a, halfGap, battleSeed, 0, envA);
    const unitsB = layoutSide('b', b, halfGap, battleSeed, unitsA.length, envB);
    const units = [...unitsA, ...unitsB];
    const metas = units.map((u) => toUnitMeta(u, (u.side === 'a' ? a : b)[u.rowIndex]?.special));
    return { units, metas, initialGap, formationRowMap };
  }
  const initialGap = computeBuildingInitialGap(a, b, buildings, env);
  const halfGap = initialGap / 2;
  const bldsA = buildings?.a ?? [];
  const bldsB = buildings?.b ?? [];
  const unitsA = layoutSideBuildingsAndField('a', a, bldsA, halfGap, battleSeed, 0, layoutFieldSubset, envA);
  const unitsB = layoutSideBuildingsAndField('b', b, bldsB, halfGap, battleSeed, unitsA.length, layoutFieldSubset, envB);
  const units = [...unitsA, ...unitsB];
  const metas = units.map((u) => {
    if (u.entityKind === 'building' && u.buildingIndex !== undefined) {
      const slot = (u.side === 'a' ? bldsA : bldsB)[u.buildingIndex]!;
      return toBuildingUnitMeta(u, slot, u.buildingIndex);
    }
    return toUnitMeta(u, (u.side === 'a' ? a : b)[u.rowIndex]?.special);
  });
  return { units, metas, initialGap, formationRowMap };
}
