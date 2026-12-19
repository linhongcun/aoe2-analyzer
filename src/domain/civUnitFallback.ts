/**
 * 共享文明选择器模式 1 选中不可训练文明时的确定性五顺位自动换兵纯领域模块。
 * 零 React / UI / src/data/core.ts 依赖，完全基于 units.json 字段与真实 unitRoles 动态推导。
 */
import { collapse, type Families } from './family';
import { CUMAN_MERCENARY_KIPCHAK_ID, VILLAGER_UNIT_ID } from './gameIds';
import type { Unit } from './types';
import { sortUnitFamilies } from './unitOrder';
import { unitRoles } from './unitRoles';

export const SUBSTITUTES: Readonly<Record<number, number>> = { 39: 2700, 474: 2701 };
export const REGIONAL_SUBSTITUTE_BI: Readonly<Record<number, number>> = { 39: 2700, 2700: 39, 474: 2701, 2701: 474 };

const CASTLE_BUILDING_ID = 82;
const NON_MILITARY_OR_CASTLE_BUILDINGS = new Set<number>([CASTLE_BUILDING_ID, 109, 84]);
const HERO_CLASS_ID = 36;
const EXCLUDED_TARGET_IDS = new Set<number>([VILLAGER_UNIT_ID, 440, 331, 42, CUMAN_MERCENARY_KIPCHAK_ID]);

export type FallbackPriority = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface FallbackUnitResult {
  unit: Unit;
  priority: FallbackPriority;
}
export interface ResolveFallbackUnitOptions {
  fam?: Families;
}

const isHero = (u: Unit): boolean => u.cls.includes(HERO_CLASS_ID);
const isEliteUnit = (u: Unit): boolean => u.en.startsWith('Elite ');
const isCombatTarget = (u: Unit): boolean => u.atk > 0 && !EXCLUDED_TARGET_IDS.has(u.id) && !isHero(u);
const isRegularCastleUU = (u: Unit): boolean => u.type === 'UniqueUnit' && u.b === CASTLE_BUILDING_ID && !isHero(u) && u.id !== CUMAN_MERCENARY_KIPCHAK_ID;
const specialTypeRank = (u: Unit): number => (u.type === 'UniqueUnit' ? 0 : u.type === 'RegionalUnit' ? 1 : 2);

function buildUpgradeTreeHelper(unitById: Readonly<Record<number, Unit | undefined>>) {
  const children = new Map<number, Unit[]>();
  for (const u of Object.values(unitById)) {
    if (u && u.from_ != null && unitById[u.from_]) (children.get(u.from_) ?? (children.set(u.from_, []), children.get(u.from_)!)).push(u);
  }
  const walkToRoot = (id: number) => {
    let depth = 0,
      cur = unitById[id];
    const seen = new Set<number>();
    while (cur && cur.from_ != null && unitById[cur.from_] && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = unitById[cur.from_];
      depth += 1;
    }
    return { rootId: cur?.id ?? id, depth };
  };
  const depthCache = new Map<number, number>();
  const depthOf = (id: number): number => {
    const hit = depthCache.get(id);
    if (hit !== undefined) return hit;
    const d = walkToRoot(id).depth;
    depthCache.set(id, d);
    return d;
  };
  const treeNodesOf = (id: number): Unit[] => {
    const root = unitById[walkToRoot(id).rootId];
    if (!root) return [];
    const out: Unit[] = [],
      stack: Unit[] = [root],
      seen = new Set<number>();
    while (stack.length) {
      const node = stack.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
      for (const child of children.get(node.id) ?? []) stack.push(child);
    }
    return out;
  };
  return { depthOf, treeNodesOf };
}

function pickFromUpgradeTree(anchor: Unit, tree: ReturnType<typeof buildUpgradeTreeHelper>, availSet: ReadonlySet<number>): Unit | null {
  const avail = tree.treeNodesOf(anchor.id).filter((u) => availSet.has(u.id) && isCombatTarget(u));
  if (!avail.length) return null;
  const anchorDepth = tree.depthOf(anchor.id);
  const le = avail.filter((u) => tree.depthOf(u.id) <= anchorDepth);
  if (le.length) return le.sort((a, b) => tree.depthOf(b.id) - tree.depthOf(a.id) || specialTypeRank(a) - specialTypeRank(b) || a.id - b.id)[0]!;
  return [...avail].sort((a, b) => tree.depthOf(a.id) - tree.depthOf(b.id) || specialTypeRank(a) - specialTypeRank(b) || a.id - b.id)[0]!;
}

function pickRegularCastleUU(targetCiv: string, preferElite: boolean, availPool: readonly Unit[]): Unit | null {
  const uus = availPool.filter((u) => isRegularCastleUU(u) && u.civs.includes(targetCiv));
  if (!uus.length) return null;
  const elite = uus.filter(isEliteUnit).sort((a, b) => a.id - b.id);
  const base = uus.filter((u) => !isEliteUnit(u)).sort((a, b) => a.id - b.id);
  return preferElite ? (elite[0] ?? base[0] ?? null) : (base[0] ?? elite[0] ?? null);
}

export function resolveFallbackUnit(
  originOwner: Unit,
  targetCiv: string,
  candidatePool: readonly Unit[],
  unitById: Readonly<Record<number, Unit | undefined>>,
  options?: ResolveFallbackUnitOptions,
): FallbackUnitResult | null {
  const availPool = candidatePool.filter((u) => u.civs.includes(targetCiv));
  if (!availPool.length) return null;
  const availSet = new Set<number>(availPool.map((u) => u.id));
  if (availSet.has(originOwner.id)) return { unit: originOwner, priority: 0 };

  const tree = buildUpgradeTreeHelper(unitById);
  const p1 = pickFromUpgradeTree(originOwner, tree, availSet);
  if (p1) return { unit: p1, priority: 1 };

  const subId = REGIONAL_SUBSTITUTE_BI[originOwner.id];
  const subUnit = subId !== undefined ? unitById[subId] : undefined;
  if (subUnit) {
    if (availSet.has(subUnit.id) && isCombatTarget(subUnit)) return { unit: subUnit, priority: 2 };
    const p2 = pickFromUpgradeTree(subUnit, tree, availSet);
    if (p2) return { unit: p2, priority: 2 };
  }

  if (originOwner.type === 'UniqueUnit') {
    const p3 = pickRegularCastleUU(targetCiv, isEliteUnit(originOwner), availPool);
    if (p3) return { unit: p3, priority: 3 };
  }

  if (!NON_MILITARY_OR_CASTLE_BUILDINGS.has(originOwner.b)) {
    const origRoles = new Set(unitRoles(originOwner));
    const cands = availPool.filter((u) => u.b === originOwner.b && isCombatTarget(u) && unitRoles(u).some((r) => origRoles.has(r)));
    if (cands.length) {
      cands.sort(
        (a, b) =>
          Math.abs(a.age - originOwner.age) - Math.abs(b.age - originOwner.age) ||
          tree.depthOf(b.id) - tree.depthOf(a.id) ||
          specialTypeRank(a) - specialTypeRank(b) ||
          a.id - b.id,
      );
      return { unit: cands[0]!, priority: 4 };
    }
  }

  const p5 = pickRegularCastleUU(targetCiv, originOwner.age >= 4 || isEliteUnit(originOwner), availPool);
  if (p5) return { unit: p5, priority: 5 };

  const combatPool = availPool.filter(isCombatTarget);
  if (combatPool.length) {
    if (options?.fam) {
      const sorted = sortUnitFamilies(collapse(combatPool, options.fam), { civ: targetCiv });
      if (sorted[0]) return { unit: sorted[0].u, priority: 6 };
    }
    return { unit: [...combatPool].sort((a, b) => a.id - b.id)[0]!, priority: 6 };
  }
  return { unit: availPool[0]!, priority: 6 };
}
