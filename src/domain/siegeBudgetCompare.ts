/** issue 1873：同预算拆建筑横向对照与纯 .dat 等价折叠纯领域模块（目录全参注入；由 Siege.tsx 动态加载以维持 CORE_ISOLATED）。 */
import { civByEn, civs } from '../data';
import { SIEGE_EVIDENCE } from '../data/siege';
import { civStatus } from './civStatus';
import { DAT, toEffects } from './datEffects';
import {
  calculateSiege,
  isEvidenceSiegeUnit,
  SIEGE_IRRELEVANT_ATTACK_CLASSES,
  SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON,
  SIEGE_MAX_COUNT,
  siegeAttackerTechs,
  siegeUnitCounter,
  type SiegeBdrBreakdown,
  type SiegeRegenInfo,
  type SiegeTargetAge,
  type SiegeUnbreakableInfo,
} from './siege';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import type { Building, Cost, Tech, Trees, Unit } from './types';
import { unitCost } from './unitCost';

export type SiegeBudgetEraView = 'imperial' | 'castle';
export type SiegeBudgetTechPreset = 'full' | 'none';

export const SIEGE_BUDGET_IMPERIAL_UNITS: readonly number[] = [548, 1746, 331, 1942, 36, 1709];
export const SIEGE_BUDGET_CASTLE_UNITS: readonly number[] = [1258, 1744, 280];

export interface SiegeBudgetCatalog {
  readonly units: readonly Unit[];
  readonly unitById: Record<number, Unit>;
  readonly buildings: readonly Building[];
  readonly techs: readonly Tech[];
  readonly techById: Record<number, Tech>;
  readonly trees: Trees;
}

export interface SiegeBudgetCompareInput {
  readonly targetBuilding: Building;
  readonly defenderCiv: string;
  readonly targetAge: SiegeTargetAge;
  readonly armor: readonly number[];
  readonly budget: number;
  readonly eraView: SiegeBudgetEraView;
  readonly techPreset: SiegeBudgetTechPreset;
  readonly onlyCurrentCiv: boolean;
  readonly currentCiv: string;
  readonly castleFreeOnly: boolean;
  readonly catalog: SiegeBudgetCatalog;
}

export interface SiegeBudgetRowBase {
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly counter: '头' | '台';
  readonly attackerAge: SiegeTargetAge;
  readonly repCiv: string;
  readonly civs: readonly string[];
  readonly isGenericGroup: boolean;
  readonly schemeLabel: string;
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly unitCost: Cost;
  readonly unitTotal: number;
  readonly rawCount: number;
  readonly count: number;
  readonly cappedByMaxCount: boolean;
  readonly spent: number;
  readonly remain: number;
  readonly requiresCastle: boolean;
  readonly upgradeCost: Cost;
  readonly techCost: Cost;
  readonly requiresChemistryUnlock: boolean;
}

export interface SiegeBudgetBreakableRow extends SiegeBudgetRowBase {
  readonly kind: 'breakable';
  readonly rank: number;
  readonly tied: boolean;
  readonly damage: number;
  readonly hits: number;
  readonly gameSeconds: number;
  readonly realSeconds: number;
  readonly targetHp: number;
  readonly isFirstVolleyKill: boolean;
  readonly bdr?: SiegeBdrBreakdown;
  readonly regen?: SiegeRegenInfo;
}

export interface SiegeBudgetUnbreakableRow extends SiegeBudgetRowBase {
  readonly kind: 'unbreakable';
  readonly unbreakable: SiegeUnbreakableInfo;
}

export interface SiegeBudgetInsufficientRow extends SiegeBudgetRowBase {
  readonly kind: 'insufficient';
}

export interface SiegeBudgetUntrainableRow {
  readonly kind: 'untrainable';
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly civ: string;
  readonly civZh: string;
  readonly reason: string;
}

export interface SiegeBudgetUnverifiedRow {
  readonly kind: 'unverified';
  readonly key: string;
  readonly unitId: number;
  readonly unitZh: string;
  readonly attackerAge: SiegeTargetAge;
  readonly repCiv: string;
  readonly civs: readonly string[];
  readonly isGenericGroup: boolean;
  readonly schemeLabel: string;
  readonly techIds: readonly number[];
  readonly techNames: readonly string[];
  readonly reason: string;
}

export type SiegeBudgetCompareResult =
  | { status: 'target-unbuildable'; reason: string }
  | { status: 'target-missing-data'; reason: string }
  | {
      status: 'ok';
      targetHp: number | null;
      bdrRate: number;
      regenPerMin: number;
      breakable: readonly SiegeBudgetBreakableRow[];
      unbreakable: readonly SiegeBudgetUnbreakableRow[];
      insufficientBudget: readonly SiegeBudgetInsufficientRow[];
      untrainable: readonly SiegeBudgetUntrainableRow[];
      unverified: readonly SiegeBudgetUnverifiedRow[];
      totalCandidateGroups: number;
      emptyByFilter: boolean;
    };

const RES_KEYS = ['Food', 'Wood', 'Gold', 'Stone'] as const;

function canonicalCostTuple(cost: Cost): readonly [number, number, number, number] {
  return [cost.Food ?? 0, cost.Wood ?? 0, cost.Gold ?? 0, cost.Stone ?? 0];
}

function sameCostTuple(a: readonly [number, number, number, number], b: readonly [number, number, number, number]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function sumCostTotal(cost: Cost): number {
  let total = 0;
  for (const key of RES_KEYS) {
    const v = cost[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) total += v;
  }
  return Number(total.toFixed(2));
}

function addCostInto(target: Cost, add: Cost | undefined): void {
  if (!add) return;
  for (const key of RES_KEYS) {
    const v = add[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      target[key] = Number(((target[key] ?? 0) + v).toFixed(2));
    }
  }
}

function computeUpgradeCost(u: Unit, unitById: Record<number, Unit>): Cost {
  const total: Cost = {};
  const seen = new Set<number>();
  let cur: Unit | undefined = u;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.up?.[0]) addCostInto(total, cur.up[0]);
    cur = cur.from_ !== null ? unitById[cur.from_] : undefined;
  }
  return total;
}

function computeTechCost(techIds: readonly number[], techById: Record<number, Tech>): Cost {
  const total: Cost = {};
  for (const id of techIds) addCostInto(total, techById[id]?.cost);
  return total;
}

/** 提取攻城单位在某文明与攻方时代下的有效攻方战斗被动签名（共享过滤建筑无关加成类，保留 rof/atk/建筑加成与火药证据修正）。 */
export function attackerPassiveCombatSignature(u: Unit, civ: string, attackerAge: SiegeTargetAge): string {
  if (!civ) return '[]';
  if (isEvidenceSiegeUnit(u.id)) {
    const mod = Object.hasOwn(SIEGE_EVIDENCE.civModifiers, civ) ? SIEGE_EVIDENCE.civModifiers[civ] : undefined;
    if (!mod) return '[]';
    return JSON.stringify({ attackMul: mod.attackMul, reloadMul: mod.reloadMul });
  }
  const sig: [string, string, string, number][] = [];
  for (const entry of DAT.civs[civ]?.bonus ?? []) {
    if (entry.age > attackerAge || entry.req.length) continue;
    for (const rule of entry.rules) {
      if (rule.b || !rule.t.includes(u.id)) continue;
      for (const eff of toEffects(rule.fx)) {
        if (eff.s === 'rof') {
          sig.push(['rof', '', eff.m !== undefined ? `m:${eff.m}` : 'v', eff.v]);
        } else if (eff.s === 'bonus') {
          if (SIEGE_IRRELEVANT_ATTACK_CLASSES.has(eff.vs)) continue;
          sig.push(['bonus', eff.vs, eff.op ?? 'add', eff.v]);
        } else if (eff.s === 'atk') {
          sig.push(['atk', '', eff.op ?? 'add', eff.v]);
        }
      }
    }
  }
  return JSON.stringify(sig);
}

interface CandidateGroup {
  unit: Unit;
  attackerAge: SiegeTargetAge;
  costTuple: readonly [number, number, number, number];
  effectiveCost: Cost;
  passiveSig: string;
  techIds: readonly number[];
  techObjs: readonly Tech[];
  civs: string[];
}

function buildCandidateGroups(
  unitIds: readonly number[],
  attackerAge: SiegeTargetAge,
  techPreset: SiegeBudgetTechPreset,
  onlyCurrentCiv: boolean,
  currentCiv: string,
  catalog: SiegeBudgetCatalog,
): { groups: CandidateGroup[]; untrainable: SiegeBudgetUntrainableRow[] } {
  const { unitById, techs, trees } = catalog;
  const techCtx = { techs, trees };
  const untrainable: SiegeBudgetUntrainableRow[] = [];
  const groups: CandidateGroup[] = [];

  if (onlyCurrentCiv && currentCiv) {
    const civZh = civByEn(currentCiv)?.zh ?? currentCiv;
    const tree = civStatus(trees, currentCiv);
    for (const uid of unitIds) {
      const u = unitById[uid];
      if (!u) continue;
      if (!u.civs.includes(currentCiv) || !tree['u' + uid]) {
        untrainable.push({
          kind: 'untrainable',
          key: `untrainable:${uid}:${currentCiv}`,
          unitId: uid,
          unitZh: u.zh,
          civ: currentCiv,
          civZh,
          reason: `${civZh}不可训练`,
        });
        continue;
      }
      const techObjs = techPreset === 'full' ? siegeAttackerTechs(u, currentCiv, techCtx, attackerAge) : [];
      const techIds = techObjs.map((t) => t.id).sort((x, y) => x - y);
      const costRes = unitCost(u, currentCiv, attackerAge, techObjs);
      groups.push({
        unit: u,
        attackerAge,
        costTuple: canonicalCostTuple(costRes.cost),
        effectiveCost: costRes.cost,
        passiveSig: attackerPassiveCombatSignature(u, currentCiv, attackerAge),
        techIds,
        techObjs,
        civs: [currentCiv],
      });
    }
    return { groups, untrainable };
  }

  const groupMap = new Map<string, CandidateGroup>();
  const treeCache = new Map<string, Record<string, number>>();
  const getTree = (civEn: string) => {
    let st = treeCache.get(civEn);
    if (!st) {
      st = civStatus(trees, civEn);
      treeCache.set(civEn, st);
    }
    return st;
  };
  for (const uid of unitIds) {
    const u = unitById[uid];
    if (!u) continue;
    for (const c of civs) {
      if (!u.civs.includes(c.en) || !getTree(c.en)['u' + uid]) continue;
      const techObjs = techPreset === 'full' ? siegeAttackerTechs(u, c.en, techCtx, attackerAge) : [];
      const techIds = techObjs.map((t) => t.id).sort((x, y) => x - y);
      const costRes = unitCost(u, c.en, attackerAge, techObjs);
      const costTuple = canonicalCostTuple(costRes.cost);
      const passiveSig = attackerPassiveCombatSignature(u, c.en, attackerAge);
      const foldKey = JSON.stringify({ unitId: u.id, cost: costTuple, passiveSig, techIds });
      const existing = groupMap.get(foldKey);
      if (existing) existing.civs.push(c.en);
      else {
        const created: CandidateGroup = { unit: u, attackerAge, costTuple, effectiveCost: costRes.cost, passiveSig, techIds, techObjs, civs: [c.en] };
        groupMap.set(foldKey, created);
        groups.push(created);
      }
    }
  }
  return { groups, untrainable };
}

export function computeSiegeBudgetCompare(input: SiegeBudgetCompareInput): SiegeBudgetCompareResult {
  const {
    targetBuilding: b,
    defenderCiv: dciv,
    targetAge: bage,
    armor,
    budget,
    eraView,
    techPreset,
    onlyCurrentCiv,
    currentCiv,
    castleFreeOnly,
    catalog,
  } = input;
  const { unitById, techById, techs, trees } = catalog;
  if (dciv && !b.civs.includes(dciv)) {
    const dcivZh = civByEn(dciv)?.zh ?? dciv;
    return { status: 'target-unbuildable', reason: `${dcivZh}无法建造${b.zh}，暂不进行同预算对照。` };
  }
  if (!Number.isFinite(b.hp) || b.hp <= 0 || !Number.isFinite(b.ma) || !Number.isFinite(b.pa) || !Number.isFinite(b.barm)) {
    return { status: 'target-missing-data', reason: `${b.zh}缺少完整的目标生命或护甲数据，暂不进行同预算对照。` };
  }
  const unitIds = eraView === 'castle' ? SIEGE_BUDGET_CASTLE_UNITS : SIEGE_BUDGET_IMPERIAL_UNITS;
  const attackerAge: SiegeTargetAge = eraView === 'castle' ? 3 : 4;
  const techCtx = { techs, trees };
  const { groups, untrainable } = buildCandidateGroups(unitIds, attackerAge, techPreset, onlyCurrentCiv, currentCiv, catalog);

  const totalCandidateGroups = groups.length;
  const breakableRaw: Omit<SiegeBudgetBreakableRow, 'rank' | 'tied'>[] = [];
  const unbreakable: SiegeBudgetUnbreakableRow[] = [];
  const insufficientBudget: SiegeBudgetInsufficientRow[] = [];
  const unverified: SiegeBudgetUnverifiedRow[] = [];

  let targetHp: number | null = null;
  let bdrRate = 0;
  let regenPerMin = 0;

  for (const group of groups) {
    const sortedCivs = [...group.civs].sort((x, y) => x.localeCompare(y, 'en'));
    const u = group.unit;
    const hasUniqueTech = group.techObjs.some((t) => t.type === 'UniqueTech');
    let repCiv = sortedCivs[0]!;
    let isGenericGroup = false;
    let schemeLabel = civByEn(repCiv)?.zh ?? repCiv;

    if (sortedCivs.length >= 2) {
      const genericCostTuple = canonicalCostTuple(unitCost(u, '', attackerAge, group.techObjs).cost);
      const genericSig = attackerPassiveCombatSignature(u, '', attackerAge);
      if (!hasUniqueTech && sameCostTuple(group.costTuple, genericCostTuple) && group.passiveSig === genericSig) {
        repCiv = '';
        isGenericGroup = true;
        schemeLabel = `通用（${sortedCivs.length} 国）`;
      } else {
        schemeLabel = sortedCivs.map((c) => civByEn(c)?.zh ?? c).join(' / ');
      }
    }

    const techNames = group.techObjs.map((t) => t.zh);
    const key = `${u.id}:${repCiv || 'generic'}:${group.techIds.join(',')}`;

    // 投石车系永远置底未核实区，不参与预算排名。
    if (SIEGE_MANGONEL_IDS.includes(u.id)) {
      unverified.push({
        kind: 'unverified',
        key,
        unitId: u.id,
        unitZh: u.zh,
        attackerAge,
        repCiv,
        civs: sortedCivs,
        isGenericGroup,
        schemeLabel,
        techIds: group.techIds,
        techNames,
        reason: SIEGE_MANGONEL_REASON,
      });
      continue;
    }

    const unitTotal = sumCostTotal(group.effectiveCost);
    const rawCount = unitTotal > 0 ? Math.floor(budget / unitTotal) : 0;
    const cappedByMaxCount = rawCount > SIEGE_MAX_COUNT;
    const count = Math.min(SIEGE_MAX_COUNT, rawCount);
    const spent = Number((count * unitTotal).toFixed(2));
    const remain = Number((budget - spent).toFixed(2));
    const requiresCastle = u.b === 82 || group.techIds.some((id) => techById[id]?.b === 82);
    const upgradeCost = computeUpgradeCost(u, unitById);
    const techCost = computeTechCost(group.techIds, techById);
    const requiresChemistryUnlock = requiredTrainingUnlockTech(u.id, u.b) === 47;

    const probeCount = Math.max(1, count);
    const res = calculateSiege(u, b, probeCount, repCiv, armor, group.techIds, techCtx, bage, attackerAge, dciv);

    if (!res.verified && res.code !== 'unbreakable') {
      unverified.push({
        kind: 'unverified',
        key,
        unitId: u.id,
        unitZh: u.zh,
        attackerAge,
        repCiv,
        civs: sortedCivs,
        isGenericGroup,
        schemeLabel,
        techIds: group.techIds,
        techNames,
        reason: res.reason,
      });
      continue;
    }

    const rowBase: SiegeBudgetRowBase = {
      key,
      unitId: u.id,
      unitZh: u.zh,
      counter: siegeUnitCounter(u.id),
      attackerAge,
      repCiv,
      civs: sortedCivs,
      isGenericGroup,
      schemeLabel,
      techIds: group.techIds,
      techNames,
      unitCost: group.effectiveCost,
      unitTotal,
      rawCount,
      count,
      cappedByMaxCount,
      spent,
      remain,
      requiresCastle,
      upgradeCost,
      techCost,
      requiresChemistryUnlock,
    };

    if (castleFreeOnly && requiresCastle) continue;

    if (count === 0) {
      insufficientBudget.push({ kind: 'insufficient', ...rowBase });
      continue;
    }

    if (res.verified) {
      if (targetHp === null) targetHp = res.targetHp;
      if (res.bdr && res.bdr.rate > bdrRate) bdrRate = res.bdr.rate;
      if (res.regen && res.regen.regenPerMin > regenPerMin) regenPerMin = res.regen.regenPerMin;
      breakableRaw.push({
        kind: 'breakable',
        ...rowBase,
        damage: res.damage,
        hits: res.hits,
        gameSeconds: res.gameSeconds,
        realSeconds: res.realSeconds,
        targetHp: res.targetHp,
        isFirstVolleyKill: res.hits === 1,
        ...(res.bdr ? { bdr: res.bdr } : {}),
        ...(res.regen ? { regen: res.regen } : {}),
      });
    } else if (res.code === 'unbreakable' && res.unbreakable) {
      if (targetHp === null) targetHp = res.unbreakable.targetHp;
      if (res.unbreakable.bdr && res.unbreakable.bdr.rate > bdrRate) bdrRate = res.unbreakable.bdr.rate;
      if (res.unbreakable.regenPerMin > regenPerMin) regenPerMin = res.unbreakable.regenPerMin;
      unbreakable.push({
        kind: 'unbreakable',
        ...rowBase,
        unbreakable: res.unbreakable,
      });
    }
  }

  // 主排序关键字与 tieKey 完全同源（厘秒量化整数），彻底杜绝浮点近似值导致的名次倒挂。
  breakableRaw.sort((a, bRow) => {
    const csDiff = Math.round(a.gameSeconds * 100) - Math.round(bRow.gameSeconds * 100);
    return (
      csDiff ||
      a.hits - bRow.hits ||
      Math.round(a.spent * 100) - Math.round(bRow.spent * 100) ||
      (a.requiresCastle ? 1 : 0) - (bRow.requiresCastle ? 1 : 0) ||
      a.unitId - bRow.unitId ||
      a.repCiv.localeCompare(bRow.repCiv, 'en')
    );
  });
  const tieKeyOf = (row: { gameSeconds: number; hits: number }) => `${Math.round(row.gameSeconds * 100)}|${row.hits}`;
  const tieCounts = new Map<string, number>();
  for (const row of breakableRaw) tieCounts.set(tieKeyOf(row), (tieCounts.get(tieKeyOf(row)) ?? 0) + 1);
  const breakable: SiegeBudgetBreakableRow[] = [];
  for (let i = 0; i < breakableRaw.length; i++) {
    const row = breakableRaw[i]!;
    const tk = tieKeyOf(row);
    const prev = i > 0 ? breakable[i - 1] : undefined;
    breakable.push({ ...row, rank: prev && tieKeyOf(prev) === tk ? prev.rank : i + 1, tied: (tieCounts.get(tk) ?? 0) > 1 });
  }
  unbreakable.sort(
    (a, bRow) => bRow.unbreakable.volleyDamage - a.unbreakable.volleyDamage || a.unitId - bRow.unitId || a.repCiv.localeCompare(bRow.repCiv, 'en'),
  );
  insufficientBudget.sort(
    (a, bRow) => Math.round(a.unitTotal * 100) - Math.round(bRow.unitTotal * 100) || a.unitId - bRow.unitId || a.repCiv.localeCompare(bRow.repCiv, 'en'),
  );
  const emptyByFilter = breakable.length === 0 && unbreakable.length === 0 && insufficientBudget.length === 0;
  return {
    status: 'ok',
    targetHp,
    bdrRate,
    regenPerMin,
    breakable,
    unbreakable,
    insufficientBudget,
    untrainable,
    unverified,
    totalCandidateGroups,
    emptyByFilter,
  };
}
