/**
 * issue 2028：共享文明选择器模式 1 选中不可训练文明时的确定性五顺位自动换兵纯领域模块。
 * 零 React / UI / src/data/core.ts 依赖，完全基于 units.json 字段与真实 unitRoles 动态推导，零手写文明名单。
 */
import { collapse, type Families } from './family';
import { CUMAN_MERCENARY_KIPCHAK_ID, VILLAGER_UNIT_ID } from './gameIds';
import type { Unit } from './types';
import { sortUnitFamilies } from './unitOrder';
import { unitRoles } from './unitRoles';

/** 原单位 ID → 显式区域替代 ID（与 features/duel/logic/substitute.ts 单源共享） */
export const SUBSTITUTES: Readonly<Record<number, number>> = { 39: 2700, 474: 2701 };

/** 双向显式区域替代映射：骑射手(39) ↔ 骑马弩兵(2700)、重装骑射手(474) ↔ 重装骑马弩兵(2701) */
export const REGIONAL_SUBSTITUTE_BI: Readonly<Record<number, number>> = {
  39: 2700,
  2700: 39,
  474: 2701,
  2701: 474,
};

const CASTLE_BUILDING_ID = 82;
const NON_MILITARY_OR_CASTLE_BUILDINGS = new Set<number>([CASTLE_BUILDING_ID, 109, 84]);
const HERO_CLASS_ID = 36;
const EXCLUDED_TARGET_IDS = new Set<number>([
  VILLAGER_UNIT_ID, // 83 村民
  440, // 爆破兵
  331, // 组装巨型投石机
  42, // 拆装巨型投石机
  CUMAN_MERCENARY_KIPCHAK_ID, // 1260 库曼雇佣兵免费精锐钦察
]);

export type FallbackPriority = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface FallbackUnitResult {
  unit: Unit;
  /** 0=原单位已可用；1=同升级树；2=显式区域替代；3=独特单位对位；4=同建筑+同定位；5=目标常规城堡独特单位；6=极端裁剪池兜底 */
  priority: FallbackPriority;
}

export interface ResolveFallbackUnitOptions {
  /** 极端裁剪池缺失常规城堡独特单位时，用于按 sortUnitFamilies 稳定兜底 */
  fam?: Families;
}

const isHero = (u: Unit): boolean => u.cls.includes(HERO_CLASS_ID);
const isEliteUnit = (u: Unit): boolean => u.en.startsWith('Elite ');
const isCombatTarget = (u: Unit): boolean => u.atk > 0 && !EXCLUDED_TARGET_IDS.has(u.id) && !isHero(u);
const isRegularCastleUU = (u: Unit): boolean =>
  u.type === 'UniqueUnit' && u.b === CASTLE_BUILDING_ID && !isHero(u) && u.id !== CUMAN_MERCENARY_KIPCHAK_ID;
const specialTypeRank = (u: Unit): number => (u.type === 'UniqueUnit' ? 0 : u.type === 'RegionalUnit' ? 1 : 2);

interface UpgradeTreeHelper {
  depthOf: (id: number) => number;
  treeNodesOf: (id: number) => Unit[];
}

function buildUpgradeTreeHelper(unitById: Readonly<Record<number, Unit | undefined>>): UpgradeTreeHelper {
  const children = new Map<number, Unit[]>();
  for (const unit of Object.values(unitById)) {
    if (!unit || unit.from_ == null || !unitById[unit.from_]) continue;
    let list = children.get(unit.from_);
    if (!list) {
      list = [];
      children.set(unit.from_, list);
    }
    list.push(unit);
  }
  const depthCache = new Map<number, number>();
  const depthOf = (id: number): number => {
    const cached = depthCache.get(id);
    if (cached !== undefined) return cached;
    let depth = 0;
    let cur = unitById[id];
    const seen = new Set<number>();
    while (cur && cur.from_ != null && unitById[cur.from_] && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = unitById[cur.from_];
      depth += 1;
    }
    depthCache.set(id, depth);
    return depth;
  };
  const rootOf = (id: number): number => {
    let cur = unitById[id];
    const seen = new Set<number>();
    while (cur && cur.from_ != null && unitById[cur.from_] && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = unitById[cur.from_];
    }
    return cur?.id ?? id;
  };
  const treeNodesOf = (id: number): Unit[] => {
    const root = unitById[rootOf(id)];
    if (!root) return [];
    const out: Unit[] = [];
    const stack: Unit[] = [root];
    const seen = new Set<number>();
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
      const next = children.get(node.id);
      if (next) {
        for (const child of next) stack.push(child);
      }
    }
    return out;
  };
  return { depthOf, treeNodesOf };
}

function pickFromUpgradeTree(
  anchor: Unit,
  tree: UpgradeTreeHelper,
  availSet: ReadonlySet<number>,
): Unit | null {
  const avail = tree.treeNodesOf(anchor.id).filter((u) => availSet.has(u.id) && isCombatTarget(u));
  if (!avail.length) return null;
  const anchorDepth = tree.depthOf(anchor.id);
  const le = avail.filter((u) => tree.depthOf(u.id) <= anchorDepth);
  if (le.length > 0) {
    le.sort((a, b) => tree.depthOf(b.id) - tree.depthOf(a.id) || specialTypeRank(a) - specialTypeRank(b) || a.id - b.id);
    return le[0]!;
  }
  const gt = [...avail].sort(
    (a, b) => tree.depthOf(a.id) - tree.depthOf(b.id) || specialTypeRank(a) - specialTypeRank(b) || a.id - b.id,
  );
  return gt[0]!;
}

function pickRegularCastleUU(targetCiv: string, preferElite: boolean, availPool: readonly Unit[]): Unit | null {
  const uus = availPool.filter((u) => isRegularCastleUU(u) && u.civs.includes(targetCiv));
  if (!uus.length) return null;
  const elite = uus.filter(isEliteUnit).sort((a, b) => a.id - b.id);
  const base = uus.filter((u) => !isEliteUnit(u)).sort((a, b) => a.id - b.id);
  if (preferElite) return elite[0] ?? base[0] ?? null;
  return base[0] ?? elite[0] ?? null;
}

/**
 * 为无法训练 originOwner 的目标文明确定性选取候选池内合法战斗单位。
 * 若 originOwner 自身在目标文明可用且位于候选池内，返回 priority 0。
 */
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
  if (availSet.has(originOwner.id)) {
    return { unit: originOwner, priority: 0 };
  }

  const tree = buildUpgradeTreeHelper(unitById);

  // 顺位 1：同升级树（from_ 家族链，含多叉独特/区域分支）
  const p1 = pickFromUpgradeTree(originOwner, tree, availSet);
  if (p1) return { unit: p1, priority: 1 };

  // 顺位 2：显式区域替代（双向 39 ↔ 2700、474 ↔ 2701，含其升级链内可用节点）
  const subId = REGIONAL_SUBSTITUTE_BI[originOwner.id];
  if (subId !== undefined) {
    const subUnit = unitById[subId];
    if (subUnit) {
      if (availSet.has(subUnit.id) && isCombatTarget(subUnit)) {
        return { unit: subUnit, priority: 2 };
      }
      const p2 = pickFromUpgradeTree(subUnit, tree, availSet);
      if (p2) return { unit: p2, priority: 2 };
    }
  }

  // 顺位 3：独特单位对位（常规城堡独特单位，保持普通/精锐档位）
  if (originOwner.type === 'UniqueUnit') {
    const p3 = pickRegularCastleUU(targetCiv, isEliteUnit(originOwner), availPool);
    if (p3) return { unit: p3, priority: 3 };
  }

  // 顺位 4：同常规军事建筑 + 同兵种定位（四级确定性排序键）
  if (!NON_MILITARY_OR_CASTLE_BUILDINGS.has(originOwner.b)) {
    const origRoles = new Set(unitRoles(originOwner));
    const cands = availPool.filter(
      (u) => u.b === originOwner.b && isCombatTarget(u) && unitRoles(u).some((r) => origRoles.has(r)),
    );
    if (cands.length > 0) {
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

  // 顺位 5：兜底目标文明常规城堡独特单位
  const p5 = pickRegularCastleUU(targetCiv, originOwner.age >= 4 || isEliteUnit(originOwner), availPool);
  if (p5) return { unit: p5, priority: 5 };

  // 顺位 6：极端裁剪候选池兜底
  const combatPool = availPool.filter(isCombatTarget);
  if (combatPool.length > 0) {
    if (options?.fam) {
      const sorted = sortUnitFamilies(collapse(combatPool, options.fam), { civ: targetCiv });
      if (sorted[0]) return { unit: sorted[0].u, priority: 6 };
    }
    const byIdAsc = [...combatPool].sort((a, b) => a.id - b.id);
    return { unit: byIdAsc[0]!, priority: 6 };
  }
  return { unit: availPool[0]!, priority: 6 };
}
