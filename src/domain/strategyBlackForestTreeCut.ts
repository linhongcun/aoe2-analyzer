/**
 * 黑森林专题二「薄林切林」纯单方领域引擎（issue 2666，懒加载隔离）。
 * 依据 DE 188329 .dat 动态派生精确 7 个切林单位与真实升级时长；C 栏兼容全部 56 国突入主力。
 */
import { civs, type Core } from '../data';
import { ARMY_RESEARCH } from '../data/armyResearch';
import { evaluateArmyCost, type ArmyCostResult } from './armyCost';
import { DAT } from './datEffects';
import { fmtCostShort, parseStrictIntParam, rejectUnknownQueryParams, unitUsableInAge } from './strategyMatrixHelpers';
import type { ResolvedEvidenceDetail } from './strategyEvidence';
import type { StrategyAge, StrategyInvalidField } from './strategyRoute';
import type { Cost, Trees, Unit } from './types';

export const BF_TREE_CUT_OWN_QUERY_KEYS = ['u'] as const;
const BF_TREE_CUT_OWN_KEY_SET: ReadonlySet<string> = new Set(BF_TREE_CUT_OWN_QUERY_KEYS);
const TREE_CUT_DISPLAY_ORDER = [550, 588, 1907, 1942, 331, 1120, 1122] as const;
const BREAKTHROUGH_CANDIDATE_UNITS = [
  569, 1813, 283, 1946, 1944, // 游侠/萨瓦尔/重骑/重装黑光铠/黑光铠
  1707, 1372, 1370, 441, 752, 753, 2554, 1134, 38, 546, // 波兰翼骑/草原枪/翼骑/鹰勇/蔷琵/象兵/骑士/轻型骑兵兜底覆盖 Danes
] as const;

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
  readonly upgradeBaseTimeSec: number;
  readonly upgradeTimeSec: number;
  readonly singleUnitCost: Cost;
  readonly blocked: readonly string[];
  readonly partial: boolean;
}

export interface BfTreeCutMatrixRow {
  readonly civEn: string;
  readonly civZh: string;
  readonly cols: readonly [string, string, string];
  readonly routeCount: number;
  readonly routeLabels: readonly string[];
  readonly primaryUpgradeCost: Cost;
  readonly primaryUpgradeTimeSec: number;
  readonly primarySingleCost: Cost;
  readonly hasBallistaElephant: boolean;
  readonly breakthroughUnits: readonly string[];
}

export function classifyTreeCutUnit(u: Unit): TreeCutReasonKind | null {
  if (u.blastAttackLevel === 1) return 'blast-level-1';
  if (u.atks.some(([kind, n]) => kind === '树木' && n > 0)) return 'tree-attack-class';
  if (u.id === 331) return 'trebuchet-unpacked';
  return null;
}

const REASON_LABELS: Readonly<Record<TreeCutReasonKind, string>> = {
  'blast-level-1': '目录爆炸切树等级 1',
  'tree-attack-class': '本体对树木攻击类（DE 树木攻击）',
  'trebuchet-unpacked': '展开作战态具备切树能力',
};

function computeTechResearchSeconds(techId: number, civ: string, location: number): { readonly base: number; readonly eff: number } {
  const node = ARMY_RESEARCH.nodes[String(techId)];
  const base = node?.time ?? 0;
  if (base <= 0) return { base: 0, eff: 0 };
  let timeMul = 1;
  for (const b of DAT.civs[civ]?.bonus ?? []) {
    for (const e of b.eco ?? []) {
      if (e.tid === techId && e.what === '研究时间' && e.op === 'mul' && typeof e.v === 'number') {
        timeMul *= e.v;
      }
    }
  }
  let workRateMul = 1;
  for (const e of DAT.civs[civ]?.team?.eco ?? []) {
    if (e.a === 13 && e.op === 'mul' && typeof e.v === 'number' && Array.isArray(e.t) && e.t.includes(location)) {
      workRateMul *= e.v;
    }
    if (e.res === 86 && e.op === 'set' && typeof e.v === 'number') {
      timeMul *= e.v;
    }
  }
  return { base, eff: (base * timeMul) / workRateMul };
}

function computeUpgradeChainTimes(res: ArmyCostResult, civ: string): { readonly baseSec: number; readonly effSec: number } {
  let baseSec = 0;
  let effSec = 0;
  const nodes = (res as { readonly research?: { readonly lines?: readonly { readonly id: number }[] } }).research?.lines ?? [];
  for (const line of nodes) {
    const loc = ARMY_RESEARCH.nodes[String(line.id)]?.location ?? 49;
    const t = computeTechResearchSeconds(line.id, civ, loc);
    baseSec += t.base;
    effSec += t.eff;
  }
  return { baseSec, effSec };
}

function resolveUnitUpgradeTechIds(unitId: number, civ: string, age: StrategyAge): readonly number[] {
  if (unitId === 550) return [257];
  if (unitId === 588) return age >= 4 ? [257, 320] : [257];
  if (unitId === 1907) return [980];
  if (unitId === 1122) return [615];
  void civ;
  return [];
}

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
    const chainTimes = computeUpgradeChainTimes(res, civ);
    let upgradeBaseTimeSec = chainTimes.baseSec;
    let upgradeTimeSec = chainTimes.effSec;
    if (upgradeBaseTimeSec === 0) {
      for (const tid of resolveUnitUpgradeTechIds(unit.id, civ, age)) {
        const node = ARMY_RESEARCH.nodes[String(tid)];
        if (!node) continue;
        const loc = node.location >= 0 ? node.location : buildingId;
        const t = computeTechResearchSeconds(tid, civ, loc);
        upgradeBaseTimeSec += t.base;
        upgradeTimeSec += t.eff;
      }
    }
    const upgradeCost = sumCostFields(res.researchTotal);
    const hasUpgradeCost = Object.values(upgradeCost).some((v) => (v ?? 0) > 0);
    if (!hasUpgradeCost) {
      upgradeBaseTimeSec = 0;
      upgradeTimeSec = 0;
    }
    out.push({
      unitId: unit.id,
      unitZh: unit.zh,
      buildingId,
      reasonKind,
      reasonLabel: REASON_LABELS[reasonKind],
      upgradeCost,
      upgradeBaseTimeSec,
      upgradeTimeSec,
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
  rejectUnknownQueryParams(sp, BF_TREE_CUT_OWN_KEY_SET, invalid);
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

function listBreakthroughUnits(core: Core, trees: Trees, civ: string, age: StrategyAge): readonly string[] {
  const out: string[] = [];
  for (const uid of BREAKTHROUGH_CANDIDATE_UNITS) {
    if (!unitUsableInAge(core, trees, civ, uid, age)) continue;
    const zh = core.unitById[uid]?.zh;
    if (zh && !out.includes(zh)) out.push(zh);
    if (out.length >= 2) break;
  }
  return out;
}

export function buildBfTreeCutMatrix56(core: Core, trees: Trees, age: StrategyAge): readonly BfTreeCutMatrixRow[] {
  return civs.map((c) => {
    const routes = listTreeCutRoutesForCivAge(core, trees, c.en, age);
    const primary = routes[0] ?? null;
    const hasBE = unitUsableInAge(core, trees, c.en, 1120, age) || unitUsableInAge(core, trees, c.en, 1122, age);
    const breakthroughUnits = listBreakthroughUnits(core, trees, c.en, 4);
    const routeLabels = routes.map((r) => r.unitZh);
    const colA = routeLabels.length > 0 ? `${routeLabels.length} 条（${routeLabels.slice(0, 2).join('、')}）` : '当前时代无切林单位';
    const upgTxt = primary
      ? (Object.values(primary.upgradeCost).some((v) => (v ?? 0) > 0) ? fmtCostShort(primary.upgradeCost) : '无需升级')
      : '—';
    const colB = primary ? `${primary.unitZh} ${upgTxt} · 单台 ${fmtCostShort(primary.singleUnitCost)}` : '需升至帝王时代';
    const colC = breakthroughUnits.length > 0 ? breakthroughUnits.join(' · ') : '—';
    return {
      civEn: c.en, civZh: c.zh, cols: [colA, colB, colC],
      routeCount: routes.length, routeLabels,
      primaryUpgradeCost: primary?.upgradeCost ?? {},
      primaryUpgradeTimeSec: primary?.upgradeTimeSec ?? 0,
      primarySingleCost: primary?.singleUnitCost ?? {},
      hasBallistaElephant: hasBE, breakthroughUnits,
    };
  });
}

export function buildBfTreeCutRowEvidence(row: BfTreeCutMatrixRow): ResolvedEvidenceDetail {
  const routesTxt = row.routeLabels.length > 0 ? row.routeLabels.join('、') : '当前时代无已核实切林单位';
  const thresholdTxt = row.routeCount === 0
    ? '主力升级门槛：当前时代无可用切林路线（费用不适用）'
    : `主力升级门槛：${Object.values(row.primaryUpgradeCost).some((v) => (v ?? 0) > 0)
        ? `${fmtCostShort(row.primaryUpgradeCost)}（约 ${row.primaryUpgradeTimeSec.toFixed(1)} 秒）`
        : '无需升级'}，单台 ${fmtCostShort(row.primarySingleCost)}`;
  return {
    id: `row:${row.civEn}`,
    subject: `${row.civZh}切林路线与突入主力`,
    condition: '基于目录切林属性与帝王突入兵种准入核对（后林切深未知）',
    dataBasis: `切林路线：${routesTxt}；${thresholdTxt}；帝王突入主力：${row.breakthroughUnits.join('、') || '无'}。`,
    version: 'DE Update 188329',
    sourceLabel: '游戏数据攻城属性、升级链与科技树',
    participates: 'calculated',
  };
}
