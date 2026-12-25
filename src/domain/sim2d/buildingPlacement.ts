/**
 * Issue 2074：防御建筑初始间距三分支、3 档摆位（阵前/居中/阵后）、窄口纵深顺延与全静态可达性预演。
 * 严格保持零建筑快速路径零回归及 A↔B 严格镜像对称 (x_B = -x_A, y_B = +y_A)。
 */
import { clampChokeY, SIM2D_BATTLE_ENV_PHYSICS } from './battleEnv';
import { computeCombatRadius, effectiveCollisionRadius, effectiveOutlineRadius } from './eligibility';
import { costSum, createRuntimeUnit, orderFieldRowsForFormation, type FormationEnvOptions, type IndexedFormationRow } from './formation';
import { unitInitialSeed } from './rng';
import { combatEdgeDistance, edgeDistance, isAboveMinRange } from './targeting';
import {
  SIM2D_PHYSICS,
  type Sim2dBuildingPlacement,
  type Sim2dBuildingsBySide,
  type Sim2dBuildingSlotInput,
  type Sim2dRowInput,
  type Sim2dRuntimeUnit,
  type Sim2dSide,
  type Sim2dUnitMeta,
} from './types';

const EPS = 1e-9;
export const BLDG_GAP = 1.2;
export const CHOKEPOINT_MELEE_PASS_PAD = 0.02;

/**
 * issue 2580：窄口通道几何判据。
 * 建筑居中单列于 y = 0 且战斗半径为 buildingOutRadius；
 * 若任一同侧可移动近战行无法从建筑单侧净余宽 (H - rOut) 无重叠通过，则返回 true。
 */
export function isChokepointMeleeBlockingBuilding(
  buildingOutRadius: number,
  meleeRows: readonly Pick<Sim2dRowInput, 'count' | 'fighter'>[],
  chokeHalfWidth: number = SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH,
): boolean {
  const clearPerSide = chokeHalfWidth - buildingOutRadius;
  for (let i = 0; i < meleeRows.length; i++) {
    const row = meleeRows[i]!;
    if (row.count <= 0 || row.fighter.ranged || (row.fighter.contact?.speed ?? 0) <= EPS) continue;
    const rColl = effectiveCollisionRadius(row.fighter);
    const rOut = effectiveOutlineRadius(row.fighter);
    const rComb = computeCombatRadius(rColl, rOut);
    if (clearPerSide < rColl + rComb + CHOKEPOINT_MELEE_PASS_PAD) return true;
  }
  return false;
}

export function hasBuildingsInput(buildings?: Sim2dBuildingsBySide): boolean {
  return Boolean(buildings?.a?.length || buildings?.b?.length);
}

export function buildingSlotCanFire(slot: Sim2dBuildingSlotInput): boolean {
  return slot.primaryShots + (slot.secondary?.count ?? 0) > 0;
}

export function buildingCombatGarrisonCount(slot: Sim2dBuildingSlotInput): number {
  let sum = 0;
  for (const g of slot.garrison ?? []) sum += g.count;
  return sum;
}

function rowOpenRange(row: Sim2dRowInput): number {
  const opener = row.special?.rangedCharge?.mode === 'melee-opener' ? row.special.rangedCharge.range : 0;
  return Math.max(row.fighter.rng, opener);
}

interface IndexedBuilding {
  readonly slot: Sim2dBuildingSlotInput;
  readonly buildingIndex: number;
  readonly rColl: number;
  readonly rOut: number;
  readonly chokepointDeferred?: boolean;
}

interface PlacedBuilding {
  readonly item: IndexedBuilding;
  readonly depth: number;
  readonly y: number;
}

function layoutBuildingCluster(
  items: readonly IndexedBuilding[],
  frontDepth: number,
  chokeHalfWidth?: number,
): { placed: PlacedBuilding[]; depth: number } {
  if (!items.length) return { placed: [], depth: 0 };
  const k = items.length;
  let totalW = (k - 1) * BLDG_GAP;
  let maxOut = 0;
  for (let i = 0; i < k; i++) {
    totalW += 2 * items[i]!.rOut;
    if (items[i]!.rOut > maxOut) maxOut = items[i]!.rOut;
  }

  const ys: number[] = new Array<number>(k);
  ys[0] = -totalW / 2 + items[0]!.rOut;
  for (let i = 1; i < k; i++) {
    ys[i] = ys[i - 1]! + items[i - 1]!.rOut + BLDG_GAP + items[i]!.rOut;
  }

  let useSingleColumn = false;
  if (chokeHalfWidth !== undefined && k > 1) {
    if (totalW > 2 * chokeHalfWidth + 1e-6) {
      useSingleColumn = true;
    } else {
      for (let i = 0; i < k; i++) {
        if (Math.abs(ys[i]!) + items[i]!.rColl > chokeHalfWidth + 1e-6) {
          useSingleColumn = true;
          break;
        }
      }
    }
  }

  const placed: PlacedBuilding[] = [];
  if (useSingleColumn) {
    let d = frontDepth + items[0]!.rOut;
    placed.push({ item: items[0]!, depth: d, y: 0 });
    for (let i = 1; i < k; i++) {
      d += items[i - 1]!.rOut + BLDG_GAP + items[i]!.rOut;
      placed.push({ item: items[i]!, depth: d, y: 0 });
    }
    const last = items[k - 1]!;
    return { placed, depth: d + last.rOut - frontDepth };
  }

  for (let i = 0; i < k; i++) {
    const it = items[i]!;
    const y = chokeHalfWidth !== undefined ? clampChokeY(ys[i]!, it.rColl, chokeHalfWidth) : ys[i]!;
    placed.push({ item: it, depth: frontDepth + it.rOut, y });
  }
  return { placed, depth: 2 * maxOut };
}

function indexBuildings(slots: readonly Sim2dBuildingSlotInput[] | undefined): Record<Sim2dBuildingPlacement, IndexedBuilding[]> {
  const groups: Record<Sim2dBuildingPlacement, IndexedBuilding[]> = { front: [], middle: [], rear: [] };
  if (!slots) return groups;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    groups[slot.placement].push({
      slot,
      buildingIndex: i,
      rColl: effectiveCollisionRadius(slot.fighter),
      rOut: effectiveOutlineRadius(slot.fighter),
    });
  }
  return groups;
}

function frontmostBuildingCluster(groups: Record<Sim2dBuildingPlacement, IndexedBuilding[]>): IndexedBuilding[] {
  if (groups.front.length) return groups.front;
  if (groups.middle.length) return groups.middle;
  return groups.rear;
}

/** Issue 2074 §4.3：computeInitialGap 三分支公式（零建筑零回归 / 含移动实体 1+maxRng / 全静态前沿对齐 + Δy_min 补偿） */
export function computeBuildingInitialGap(
  a: readonly Sim2dRowInput[],
  b: readonly Sim2dRowInput[],
  buildings?: Sim2dBuildingsBySide,
  env?: FormationEnvOptions,
): number {
  let maxFieldRng = 0;
  let anyMobile = false;
  for (const row of a) {
    maxFieldRng = Math.max(maxFieldRng, rowOpenRange(row));
    if ((row.fighter.contact?.speed ?? 0) > EPS) anyMobile = true;
  }
  for (const row of b) {
    maxFieldRng = Math.max(maxFieldRng, rowOpenRange(row));
    if ((row.fighter.contact?.speed ?? 0) > EPS) anyMobile = true;
  }
  if (!hasBuildingsInput(buildings)) return 1 + maxFieldRng;

  const bldsA = buildings?.a ?? [];
  const bldsB = buildings?.b ?? [];
  let maxFiringBldRng = 0;
  let maxMinRange = 0;
  for (const slot of [...bldsA, ...bldsB]) {
    if ((slot.fighter.contact?.speed ?? 0) > EPS) anyMobile = true;
    maxMinRange = Math.max(maxMinRange, slot.fighter.contact?.minRange ?? 0);
    if (buildingSlotCanFire(slot)) maxFiringBldRng = Math.max(maxFiringBldRng, slot.fighter.rng);
  }
  for (const row of [...a, ...b]) {
    maxMinRange = Math.max(maxMinRange, row.fighter.contact?.minRange ?? 0);
  }

  // 分支 B：含建筑且存在至少一名可移动实体，保持 1 格接敌缓冲
  if (anyMobile) return 1 + Math.max(maxFieldRng, maxFiringBldRng);

  // 分支 C：双方全部初始实体均为静态（speed <= EPS）
  const maxFiringRng = Math.max(maxFieldRng, maxFiringBldRng);
  if (maxFiringRng <= EPS) return 1;

  const chokeHalfWidth = env?.terrain === 'chokepoint' ? SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH : undefined;
  const frontA = layoutBuildingCluster(frontmostBuildingCluster(indexBuildings(bldsA)), 0, chokeHalfWidth).placed;
  const frontB = layoutBuildingCluster(frontmostBuildingCluster(indexBuildings(bldsB)), 0, chokeHalfWidth).placed;
  const edgeA = frontA.filter((p) => Math.abs(p.depth - p.item.rOut) <= 1e-6);
  const edgeB = frontB.filter((p) => Math.abs(p.depth - p.item.rOut) <= 1e-6);
  if (!edgeA.length || !edgeB.length) return maxFiringRng;

  let minDy = Number.POSITIVE_INFINITY;
  let pairRA = 0;
  let pairRB = 0;
  for (const pa of edgeA) {
    for (const pb of edgeB) {
      const dy = Math.abs(pa.y - pb.y);
      if (dy < minDy - EPS) {
        minDy = dy;
        pairRA = pa.item.rOut;
        pairRB = pb.item.rOut;
      }
    }
  }
  if (minDy <= EPS) return maxFiringRng;
  const sumR = pairRA + pairRB;
  const targetCenterDist = maxFiringRng + sumR;
  const dxCenter = Math.sqrt(Math.max(0, targetCenterDist * targetCenterDist - minDy * minDy));
  return Math.max(maxMinRange + 0.5, dxCenter - sumR);
}

export function createBuildingRuntimeUnit(
  id: number,
  side: Sim2dSide,
  buildingIndex: number,
  slot: Sim2dBuildingSlotInput,
  x: number,
  y: number,
  battleSeed: number,
  chokepointDeferred?: boolean,
): Sim2dRuntimeUnit {
  const facing = side === 'a' ? 0 : Math.PI;
  const rColl = effectiveCollisionRadius(slot.fighter);
  const rOut = effectiveOutlineRadius(slot.fighter);
  const u = createRuntimeUnit({
    id,
    side,
    rowIndex: -1,
    formationRowIndex: -1,
    slotInRow: buildingIndex,
    uid: slot.bid,
    fighter: slot.fighter,
    pic: slot.pic,
    x,
    y,
    facing,
    battleSeed,
    isDynamicSpawn: false,
    entityKind: 'building',
    buildingIndex,
    canFire: buildingSlotCanFire(slot),
    ...(chokepointDeferred ? { chokepointDeferred: true } : {}),
    collisionRadius: rColl,
    outlineRadius: rOut,
    combatRadiusOverride: rOut,
  });
  u.rngState = unitInitialSeed(battleSeed, 100 + buildingIndex, 0, slot.fighter);
  return u;
}

export function toBuildingUnitMeta(u: Sim2dRuntimeUnit, slot: Sim2dBuildingSlotInput, buildingIndex: number): Sim2dUnitMeta {
  return {
    id: u.id,
    side: u.side,
    rowIndex: -1,
    uid: slot.bid,
    name: slot.fighter.name,
    ...(slot.pic !== undefined ? { pic: slot.pic } : {}),
    maxHp: u.maxHp,
    collisionRadius: u.collisionRadius,
    outlineRadius: u.outlineRadius,
    ranged: u.fighter.ranged,
    rng: u.fighter.rng,
    cost: slot.fighter.cost,
    costTotal: costSum(slot.fighter.cost),
    entityKind: 'building',
    bid: slot.bid,
    minRange: u.minRange,
    ...(u.canFire !== undefined ? { canFire: u.canFire } : {}),
    placement: slot.placement,
    garrisonCapacity: slot.capacity,
    initialGarrisonCount: buildingCombatGarrisonCount(slot),
    initialRelicCount: slot.relicCount ?? 0,
    sourceBuildingIndex: buildingIndex,
    ...(u.chokepointDeferred ? { chokepointDeferred: true } : {}),
  };
}

export function layoutSideBuildingsAndField(
  side: Sim2dSide,
  rows: readonly Sim2dRowInput[],
  slots: readonly Sim2dBuildingSlotInput[],
  frontEdgeDist: number,
  battleSeed: number,
  startId: number,
  layoutFieldSubset: (
    side: Sim2dSide,
    subset: readonly IndexedFormationRow[],
    cursorX: number,
    battleSeed: number,
    nextId: number,
    env?: FormationEnvOptions,
  ) => { units: Sim2dRuntimeUnit[]; cursorX: number; nextId: number; rowGap: number },
  env?: FormationEnvOptions,
): Sim2dRuntimeUnit[] {
  const sideSign: 1 | -1 = side === 'a' ? 1 : -1;
  const chokeHalfWidth = env?.terrain === 'chokepoint' ? SIM2D_BATTLE_ENV_PHYSICS.CHOKEPOINT_HALF_WIDTH : undefined;
  const groups = indexBuildings(slots);
  const { melee: meleeRows, ranged: rangedRows } = orderFieldRowsForFormation(rows);

  const units: Sim2dRuntimeUnit[] = [];
  let cursorX = frontEdgeDist;
  let nextId = startId;

  const placeCluster = (items: readonly IndexedBuilding[], padBefore: number): void => {
    if (!items.length) return;
    cursorX += padBefore;
    const { placed, depth } = layoutBuildingCluster(items, cursorX, chokeHalfWidth);
    for (const p of placed) {
      units.push(
        createBuildingRuntimeUnit(nextId++, side, p.item.buildingIndex, p.item.slot, -sideSign * p.depth, p.y, battleSeed, p.item.chokepointDeferred),
      );
    }
    cursorX += depth + BLDG_GAP;
  };

  let frontPassable = groups.front;
  let middleItems = groups.middle;
  if (chokeHalfWidth !== undefined && meleeRows.length > 0 && groups.front.length > 0) {
    const rawMeleeRows = meleeRows.map((x) => x.row);
    const hasMobileMelee = rawMeleeRows.some((r) => r.count > 0 && !r.fighter.ranged && (r.fighter.contact?.speed ?? 0) > EPS);
    if (hasMobileMelee) {
      const passable: IndexedBuilding[] = [];
      const deferred: IndexedBuilding[] = [];
      for (const it of groups.front) {
        if (isChokepointMeleeBlockingBuilding(it.rOut, rawMeleeRows, chokeHalfWidth)) {
          deferred.push({ ...it, chokepointDeferred: true });
        } else {
          passable.push(it);
        }
      }
      if (deferred.length > 0) {
        frontPassable = passable;
        middleItems = [...deferred, ...groups.middle];
      }
    }
  }

  let trailingRowGap = 0;
  placeCluster(frontPassable, 0);

  if (meleeRows.length) {
    const res = layoutFieldSubset(side, meleeRows, cursorX, battleSeed, nextId, env);
    for (const u of res.units) units.push(u);
    cursorX = res.cursorX;
    nextId = res.nextId;
    trailingRowGap = res.rowGap;
  }

  if (middleItems.length) {
    placeCluster(middleItems, meleeRows.length ? Math.max(0, BLDG_GAP - trailingRowGap) : 0);
    trailingRowGap = 0;
  }

  if (rangedRows.length) {
    const res = layoutFieldSubset(side, rangedRows, cursorX, battleSeed, nextId, env);
    for (const u of res.units) units.push(u);
    cursorX = res.cursorX;
    nextId = res.nextId;
    trailingRowGap = res.rowGap;
  }

  if (groups.rear.length) {
    placeCluster(groups.rear, meleeRows.length || rangedRows.length ? Math.max(0, BLDG_GAP - trailingRowGap) : 0);
  }

  return units;
}

/** 全静态（双方 speed <= EPS）可达性预演：检查是否至少存在一名/一座可开火实体能命中任一敌方实体 */
export function hasAnyReachableStaticAttack(units: readonly Sim2dRuntimeUnit[]): boolean {
  for (let i = 0; i < units.length; i++) {
    const u = units[i]!;
    if (u.entityKind === 'building' && !u.canFire) continue;
    for (let j = 0; j < units.length; j++) {
      const e = units[j]!;
      if (e.side === u.side) continue;
      if (u.entityKind === 'building' || u.fighter.ranged) {
        const d = edgeDistance(u, e);
        if (isAboveMinRange(u.minRange, d) && d <= u.fighter.rng + 1e-6) return true;
      } else {
        const d = combatEdgeDistance(u, e);
        if (d <= u.fighter.rng + SIM2D_PHYSICS.MELEE_TOUCH_EPS) return true;
      }
    }
  }
  return false;
}
