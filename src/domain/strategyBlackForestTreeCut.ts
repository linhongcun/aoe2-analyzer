/**
 * 黑森林专题二「薄林切林」纯领域引擎（issue 2645，懒加载隔离）。
 * 依据 DE 188329 .dat 结构化字段动态派生切林单位（bal=1、本体树木攻击类、331→42 展开态例外）。
 * 严禁解析说明文本、严禁硬编码 56 国名单、绝不包含 1121/1123 错误归因。
 */
import { civs, type Core } from '../data';
import { evaluateArmyCost, type ArmyCostResult } from './armyCost';
import { parseStrictIntParam, unitUsableInAge } from './strategyMatrixHelpers';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Cost, Trees, Unit } from './types';

export const BF_TREE_CUT_OWN_QUERY_KEYS = ['u'] as const;
const TREE_CUT_DISPLAY_ORDER = [550, 588, 1907, 1942, 331, 1120, 1122] as const;

export interface BfTreeCutState {
  readonly unitId: number | null;
}

export type TreeCutReasonKind = 'blast-level-1' | 'tree-attack-class' | 'trebuchet-unpacked';

export interface TreeCutRouteEntry {
  readonly unitId: number;
  readonly unitZh: string;
  readonly buildingId: number;
  readonly reasonKind: TreeCutReasonKind;
  readonly reasonLabel: string;
  readonly upgradeCost: Cost;
  readonly singleUnitCost: Cost;
  readonly blocked: readonly string[];
  readonly partial: boolean;
}

export interface BfTreeCutMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly routeCount: number;
  readonly hasBallistaElephant: boolean;
  readonly hasKnight: boolean;
}

export function classifyTreeCutUnit(u: Unit): TreeCutReasonKind | null {
  if (u.blastAttackLevel === 1) return 'blast-level-1';
  if (u.atks.some(([kind, n]) => kind === '树木' && n > 0)) return 'tree-attack-class';
  if (u.id === 331) return 'trebuchet-unpacked';
  return null;
}

const REASON_LABELS: Readonly<Record<TreeCutReasonKind, string>> = {
  'blast-level-1': '目录爆炸切树等级 1',
  'tree-attack-class': '本体对树木攻击类（DE 类别 18）',
  'trebuchet-unpacked': '展开作战态具备切树能力',
};

/** 可测试的纯派生函数：传入克隆单位数组移除 1120 树木攻击即可验证反例失败。 */
export function deriveTreeCutUnitEntries(units: readonly Unit[]): readonly { readonly unit: Unit; readonly reasonKind: TreeCutReasonKind }[] {
  const rank = new Map<number, number>(TREE_CUT_DISPLAY_ORDER.map((id, i) => [id, i]));
  return units
    .map((unit) => {
      const reasonKind = classifyTreeCutUnit(unit);
      return reasonKind ? { unit, reasonKind } : null;
    })
    .filter((x): x is { unit: Unit; reasonKind: TreeCutReasonKind } => x !== null)
    .sort((a, b) => (rank.get(a.unit.id) ?? 999) - (rank.get(b.unit.id) ?? 999) || a.unit.id - b.unit.id);
}

function sumCostFields(c: Partial<Record<'Food' | 'Wood' | 'Gold' | 'Stone', number>> | undefined): Cost {
  const out: Cost = {};
  if (!c) return out;
  for (const k of ['Food', 'Wood', 'Gold', 'Stone'] as const) {
    const v = c[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

export function listTreeCutRoutesForCivAge(
  core: Core,
  trees: Trees,
  civ: string,
  age: StrategyAge,
): readonly TreeCutRouteEntry[] {
  const all = deriveTreeCutUnitEntries(core.units);
  const ctx = { core, trees };
  const out: TreeCutRouteEntry[] = [];
  for (const { unit, reasonKind } of all) {
    if (!unitUsableInAge(core, trees, civ, unit.id, age)) continue;
    const res: ArmyCostResult = evaluateArmyCost(ctx, {
      civ,
      age: String(age),
      rows: [{ unit: unit.id, qty: '1' }],
      done: [],
      targets: [],
    });
    const buildingId = unit.id === 1120 || unit.id === 1122 || unit.id === 331 ? 82 : 49;
    out.push({
      unitId: unit.id,
      unitZh: unit.zh,
      buildingId,
      reasonKind,
      reasonLabel: REASON_LABELS[reasonKind],
      upgradeCost: sumCostFields(res.researchTotal),
      singleUnitCost: sumCostFields(res.training.lines[0]?.cost ?? res.trainingTotal),
      blocked: res.blocked,
      partial: res.partial,
    });
  }
  return out;
}

export function createDefaultBfTreeCutState(): BfTreeCutState {
  return { unitId: null };
}

export function parseBfTreeCutQuery(
  sp: URLSearchParams,
  core: Core | null,
  trees: Trees | null,
  civ: string,
  age: StrategyAge,
): { readonly state: BfTreeCutState; readonly invalidFields: readonly StrategyInvalidField[]; readonly droppedNotices: readonly string[] } {
  const invalid: StrategyInvalidField[] = [];
  if (!sp.has('u')) return { state: { unitId: null }, invalidFields: invalid, droppedNotices: [] };
  const unitId = parseStrictIntParam(sp, 'u', '切林单位', 1, 9999, 0, invalid, 'st-treecut-u');
  if (invalid.length > 0) return { state: { unitId: null }, invalidFields: invalid, droppedNotices: [] };
  if (core && trees) {
    const routes = listTreeCutRoutesForCivAge(core, trees, civ, age);
    if (!routes.some((r) => r.unitId === unitId)) {
      const u = core.unitById[unitId];
      invalid.push({
        param: 'u',
        fieldId: 'st-treecut-u',
        label: '切林单位',
        reason: u ? `当前文明或时代无法用「${u.zh}」切林。` : `单位 ${unitId} 不是已核实的切林路线。`,
      });
    }
  }
  return { state: { unitId }, invalidFields: invalid, droppedNotices: [] };
}

export function encodeBfTreeCutQuery(state: BfTreeCutState): Readonly<Record<string, string | undefined>> {
  return { u: state.unitId !== null ? String(state.unitId) : undefined };
}

export function computeTreeCutCoverageStats(core: Core, trees: Trees, age: StrategyAge): {
  readonly byUnitId: Readonly<Record<number, readonly string[]>>;
  readonly unionCivs: readonly string[];
} {
  const entries = deriveTreeCutUnitEntries(core.units);
  const byUnitId: Record<number, string[]> = {};
  const union = new Set<string>();
  for (const { unit } of entries) {
    const list = civs.filter((c) => unitUsableInAge(core, trees, c.en, unit.id, age)).map((c) => c.en);
    byUnitId[unit.id] = list;
    for (const en of list) union.add(en);
  }
  return { byUnitId, unionCivs: [...union] };
}

export function buildBfTreeCutMatrix56(core: Core, trees: Trees, age: StrategyAge): readonly BfTreeCutMatrixRow[] {
  return civs.map((c) => {
    const routes = listTreeCutRoutesForCivAge(core, trees, c.en, age);
    const hasBE = unitUsableInAge(core, trees, c.en, 1120, age) || unitUsableInAge(core, trees, c.en, 1122, age);
    const hasKnight = unitUsableInAge(core, trees, c.en, 38, age);
    const colA = routes.length > 0 ? `可用 ${routes.length} 条切林路线` : '当前时代无已核实切林路线';
    const colB = hasBE ? '重弩战象 · 可训练' : '重弩战象 · 不可训练';
    const colC = hasKnight ? '骑士 · 可训练' : '骑士 · 不可训练';
    return { civEn: c.en, civZh: c.zh, cols: [colA, colB, colC], routeCount: routes.length, hasBallistaElephant: hasBE, hasKnight };
  });
}
