/** 同预算拆建筑横向对照与纯 .dat 等价折叠纯领域模块（目录全参注入；由 Siege.tsx 动态加载以维持 CORE_ISOLATED）。 */
import { civs } from '../data';
import { civStatus } from './civStatus';
import { discountedCost } from './costDiscount';
import { DAT, toEffects } from './datEffects';
import { civZhOf, RESOURCE_KEYS, round2 } from './shared/formatNumbers';
import {
  calculateSiege, isSiegeSpeedOnlyTech, SIEGE_IRRELEVANT_ATTACK_CLASSES, SIEGE_MANGONEL_IDS,
  SIEGE_MANGONEL_REASON, SIEGE_MAX_COUNT, siegeAttackerTechs, siegeUnitCounter, type SiegeTargetAge,
} from './siege';
import {
  SIEGE_BUDGET_CASTLE_UNITS, SIEGE_BUDGET_IMPERIAL_UNITS, type SiegeBudgetBreakableRow, type SiegeBudgetCatalog,
  type SiegeBudgetCompareInput, type SiegeBudgetCompareResult, type SiegeBudgetInsufficientRow, type SiegeBudgetRowBase,
  type SiegeBudgetTechPreset, type SiegeBudgetUnbreakableRow, type SiegeBudgetUntrainableRow, type SiegeBudgetUnverifiedRow,
} from './siegeBudgetTypes';
import { quoteSimTechPrice } from './simResearchCost';
import { requiredTrainingUnlockTech } from './trainingUnlocks';
import type { Cost, Tech, Unit } from './types';
import { unitCost } from './unitCost';

export * from './siegeBudgetTypes';

type CostTuple = readonly [number, number, number, number];
const canonicalCostTuple = (c: Cost): CostTuple => [c.Food ?? 0, c.Wood ?? 0, c.Gold ?? 0, c.Stone ?? 0];
const sameCostTuple = (a: CostTuple, b: CostTuple) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

function sumPosCost(cost: Cost): number {
  let total = 0;
  for (const key of RESOURCE_KEYS) { const v = cost[key]; if (typeof v === 'number' && Number.isFinite(v) && v > 0) total += v; }
  return round2(total);
}

function addCostInto(target: Cost, add: Cost | undefined): void {
  if (!add) return;
  for (const key of RESOURCE_KEYS) {
    const v = add[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) target[key] = round2((target[key] ?? 0) + v);
  }
}

const WHAT_TO_RES: Readonly<Record<string, readonly (typeof RESOURCE_KEYS)[number][]>> = {
  食物: ['Food'],
  木材: ['Wood'],
  黄金: ['Gold'],
  石料: ['Stone'],
  全部资源: ['Food', 'Wood', 'Gold', 'Stone'],
};

interface RowPrereqPricing {
  readonly castleStoneCost: number | null;
  readonly upgradeCost: Cost;
  readonly techCost: Cost;
  readonly requiresChemistryUnlock: boolean;
}

const samePrereqPricing = (a: RowPrereqPricing, b: RowPrereqPricing): boolean =>
  a.castleStoneCost === b.castleStoneCost &&
  a.requiresChemistryUnlock === b.requiresChemistryUnlock &&
  sameCostTuple(canonicalCostTuple(a.upgradeCost), canonicalCostTuple(b.upgradeCost)) &&
  sameCostTuple(canonicalCostTuple(a.techCost), canonicalCostTuple(b.techCost));

function upgradeGlobalMult(civ: string, attackerAge: SiegeTargetAge): number {
  if (!civ) return 1;
  const entries = (DAT.civs[civ]?.bonus ?? [])
    .filter((entry) => entry.age <= attackerAge && !entry.req.length)
    .sort((a, b) => a.age - b.age);
  let mult = 1;
  for (const entry of entries) {
    for (const e of entry.eco ?? []) {
      if (e.res !== 85 || !Number.isFinite(e.v)) continue;
      if (e.op === 'set') mult = e.v;
      else if (e.op === 'mul') mult *= e.v;
    }
  }
  return mult;
}

function applyUpgradeTechDiscounts(base: Cost, techEn: string, civ: string, attackerAge: SiegeTargetAge, globalMult: number): Cost {
  const out: Cost = {};
  for (const key of RESOURCE_KEYS) {
    const v = base[key];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[key] = v * globalMult;
  }
  if (civ) {
    const entries = (DAT.civs[civ]?.bonus ?? [])
      .filter((entry) => entry.age <= attackerAge && !entry.req.length)
      .sort((a, b) => a.age - b.age);
    for (const entry of entries) {
      for (const e of entry.eco ?? []) {
        if (e.tech !== techEn || !e.what || !Number.isFinite(e.v)) continue;
        const keys = WHAT_TO_RES[e.what];
        if (!keys) continue;
        for (const key of keys) {
          if (out[key] === undefined) continue;
          if (e.op === 'set') out[key] = e.v;
          else if (e.op === 'mul') out[key] = out[key]! * e.v;
          else if (e.op === 'add') out[key] = Math.max(0, out[key]! + e.v);
        }
      }
    }
  }
  const rounded: Cost = {};
  addCostInto(rounded, out);
  return rounded;
}

function computeUpgradeCost(u: Unit, unitById: Record<number, Unit>, civ: string, attackerAge: SiegeTargetAge): Cost {
  const total: Cost = {}, seen = new Set<number>();
  const globalMult = upgradeGlobalMult(civ, attackerAge);
  let cur: Unit | undefined = u;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.up?.[0]) addCostInto(total, applyUpgradeTechDiscounts(cur.up[0], cur.en, civ, attackerAge, globalMult));
    cur = cur.from_ !== null ? unitById[cur.from_] : undefined;
  }
  return total;
}

function computeTechCost(techIds: readonly number[], techById: Record<number, Tech>, civ: string, attackerAge: SiegeTargetAge): Cost {
  const total: Cost = {};
  for (const id of techIds) {
    const t = techById[id];
    if (!t) continue;
    if (!civ) { addCostInto(total, t.cost); continue; }
    const q = quoteSimTechPrice(t, civ, attackerAge);
    if (q.state === 'free') continue;
    addCostInto(total, q.cost ?? t.cost);
  }
  return total;
}

/** 提取攻城单位在某文明与攻方时代下的有效攻方战斗被动签名（共享过滤建筑无关加成类，保留 rof/atk/建筑加成）。 */
export function attackerPassiveCombatSignature(u: Unit, civ: string, attackerAge: SiegeTargetAge): string {
  if (!civ) return '[]';
  const sig: [string, string, string, number][] = [];
  for (const entry of DAT.civs[civ]?.bonus ?? []) {
    if (entry.age > attackerAge || entry.req.length) continue;
    for (const rule of entry.rules) {
      if (rule.b || !rule.t.includes(u.id)) continue;
      for (const eff of toEffects(rule.fx)) {
        if (eff.s === 'rof') sig.push(['rof', '', eff.m !== undefined ? `m:${eff.m}` : 'v', eff.v]);
        else if (eff.s === 'bonus' && !SIEGE_IRRELEVANT_ATTACK_CLASSES.has(eff.vs)) sig.push(['bonus', eff.vs, eff.op ?? 'add', eff.v]);
        else if (eff.s === 'atk') sig.push(['atk', '', eff.op ?? 'add', eff.v]);
      }
    }
  }
  return JSON.stringify(sig);
}

interface CandidateGroup {
  unit: Unit; attackerAge: SiegeTargetAge; costTuple: CostTuple; effectiveCost: Cost;
  passiveSig: string; techIds: readonly number[]; techObjs: readonly Tech[]; civs: string[];
}

function buildCandidateGroups(
  unitIds: readonly number[], attackerAge: SiegeTargetAge, techPreset: SiegeBudgetTechPreset,
  onlyCurrentCiv: boolean, currentCiv: string, catalog: SiegeBudgetCatalog,
): { groups: CandidateGroup[]; untrainable: SiegeBudgetUntrainableRow[] } {
  const { unitById, techs, trees } = catalog;
  const techCtx = { techs, trees }, untrainable: SiegeBudgetUntrainableRow[] = [], groups: CandidateGroup[] = [];
  const treeCache = new Map<string, Record<string, number>>();
  const getTree = (en: string) => treeCache.get(en) ?? (treeCache.set(en, civStatus(trees, en)), treeCache.get(en)!);
  const single = onlyCurrentCiv && Boolean(currentCiv);
  const civPool = single ? [currentCiv] : civs.map((c) => c.en);
  const groupMap = new Map<string, CandidateGroup>();

  for (const uid of unitIds) {
    const u = unitById[uid];
    if (!u) continue;
    for (const civEn of civPool) {
      if (!u.civs.includes(civEn) || !getTree(civEn)['u' + uid]) {
        if (single) {
          const civZh = civZhOf(civEn);
          untrainable.push({ kind: 'untrainable', key: `untrainable:${uid}:${civEn}`, unitId: uid, unitZh: u.zh, civ: civEn, civZh, reason: `${civZh}不可训练` });
        }
        continue;
      }
      // issue 2628：空车预算榜排除纯移速科技（如蒙古操练 T6），避免无拆建收益的移速科技拆行并虚增造价。
      const techObjs = techPreset === 'full' ? siegeAttackerTechs(u, civEn, techCtx, attackerAge).filter((t) => !isSiegeSpeedOnlyTech(u, t, civEn, attackerAge)) : [];
      const techIds = techObjs.map((t) => t.id).sort((x, y) => x - y);
      const effectiveCost = unitCost(u, civEn, attackerAge, techObjs).cost;
      const costTuple = canonicalCostTuple(effectiveCost);
      const passiveSig = attackerPassiveCombatSignature(u, civEn, attackerAge);
      if (single) {
        groups.push({ unit: u, attackerAge, costTuple, effectiveCost, passiveSig, techIds, techObjs, civs: [civEn] });
        continue;
      }
      const foldKey = JSON.stringify({ unitId: u.id, cost: costTuple, passiveSig, techIds });
      const existing = groupMap.get(foldKey);
      if (existing) existing.civs.push(civEn);
      else {
        const created: CandidateGroup = { unit: u, attackerAge, costTuple, effectiveCost, passiveSig, techIds, techObjs, civs: [civEn] };
        groupMap.set(foldKey, created);
        groups.push(created);
      }
    }
  }
  return { groups, untrainable };
}

export function computeSiegeBudgetCompare(input: SiegeBudgetCompareInput): SiegeBudgetCompareResult {
  const { targetBuilding: b, defenderCiv: dciv, targetAge: bage, armor, budget, eraView, techPreset, onlyCurrentCiv, currentCiv, castleFreeOnly, catalog } = input;
  const { unitById, techById, techs, trees } = catalog;
  if (dciv && !b.civs.includes(dciv)) return { status: 'target-unbuildable', reason: `${civZhOf(dciv)}无法建造${b.zh}，暂不进行同预算对照。` };
  if (!Number.isFinite(b.hp) || b.hp <= 0 || !Number.isFinite(b.ma) || !Number.isFinite(b.pa) || !Number.isFinite(b.barm)) {
    return { status: 'target-missing-data', reason: `${b.zh}缺少完整的目标生命或护甲数据，暂不进行同预算对照。` };
  }
  const unitIds = eraView === 'castle' ? SIEGE_BUDGET_CASTLE_UNITS : SIEGE_BUDGET_IMPERIAL_UNITS;
  const attackerAge: SiegeTargetAge = eraView === 'castle' ? 3 : 4;
  const castle82 = catalog.buildings.find((bldg) => bldg.id === 82);
  const baseCastleStone = castle82?.cost.Stone ?? 650;
  const techCtx = { techs, trees };
  const { groups, untrainable } = buildCandidateGroups(unitIds, attackerAge, techPreset, onlyCurrentCiv, currentCiv, catalog);
  const breakableRaw: Omit<SiegeBudgetBreakableRow, 'rank' | 'tied'>[] = [];
  const unbreakable: SiegeBudgetUnbreakableRow[] = [], insufficientBudget: SiegeBudgetInsufficientRow[] = [], unverified: SiegeBudgetUnverifiedRow[] = [];
  let targetHp: number | null = null, bdrRate = 0, regenPerMin = 0;

  for (const group of groups) {
    const sortedCivs = [...group.civs].sort((x, y) => x.localeCompare(y, 'en'));
    const u = group.unit;
    const hasUniqueTech = group.techObjs.some((t) => t.type === 'UniqueTech');
    let repCiv = sortedCivs[0]!, isGenericGroup = false, schemeLabel = civZhOf(repCiv);
    if (sortedCivs.length >= 2) {
      const genericCostTuple = canonicalCostTuple(unitCost(u, '', attackerAge, group.techObjs).cost);
      if (!hasUniqueTech && sameCostTuple(group.costTuple, genericCostTuple) && group.passiveSig === attackerPassiveCombatSignature(u, '', attackerAge)) {
        repCiv = ''; isGenericGroup = true; schemeLabel = `通用（${sortedCivs.length} 国）`;
      } else schemeLabel = sortedCivs.map(civZhOf).join(' / ');
    }
    const techNames = group.techObjs.map((t) => t.zh);
    const key = `${u.id}:${repCiv || 'generic'}:${group.techIds.join(',')}`;
    const pushUnverified = (reason: string) =>
      unverified.push({ kind: 'unverified', key, unitId: u.id, unitZh: u.zh, attackerAge, repCiv, civs: sortedCivs, isGenericGroup, schemeLabel, techIds: group.techIds, techNames, reason });

    if (SIEGE_MANGONEL_IDS.includes(u.id)) { pushUnverified(SIEGE_MANGONEL_REASON); continue; }

    const unitTotal = sumPosCost(group.effectiveCost);
    const rawCount = unitTotal > 0 ? Math.floor(budget / unitTotal) : 0;
    const count = Math.min(SIEGE_MAX_COUNT, rawCount);
    const spent = round2(count * unitTotal), remain = round2(budget - spent);
    const requiresCastle = u.b === 82 || group.techIds.some((id) => techById[id]?.b === 82);
    const res = calculateSiege(u, b, Math.max(1, count), repCiv, armor, group.techIds, techCtx, bage, attackerAge, dciv);
    if (!res.verified && res.code !== 'unbreakable') { pushUnverified(res.reason); continue; }
    if (castleFreeOnly && requiresCastle) continue;

    const needsChem = requiredTrainingUnlockTech(u.id, u.b) === 47;
    const chemTech = techById[47];
    const prereqForCiv = (civ: string): RowPrereqPricing => ({
      castleStoneCost: requiresCastle
        ? Math.round(civ && castle82 ? (discountedCost(castle82, civ, attackerAge).cost.Stone ?? baseCastleStone) : baseCastleStone)
        : null,
      upgradeCost: computeUpgradeCost(u, unitById, civ, attackerAge),
      techCost: computeTechCost(group.techIds, techById, civ, attackerAge),
      requiresChemistryUnlock: needsChem && !(civ && chemTech && quoteSimTechPrice(chemTech, civ, attackerAge).state === 'free'),
    });
    const firstPrereq = prereqForCiv(sortedCivs[0]!);
    const prereq =
      onlyCurrentCiv || sortedCivs.length === 1 || sortedCivs.slice(1).every((c) => samePrereqPricing(firstPrereq, prereqForCiv(c)))
        ? firstPrereq
        : prereqForCiv('');

    const rowBase: SiegeBudgetRowBase = {
      key, unitId: u.id, unitZh: u.zh, counter: siegeUnitCounter(u), attackerAge, repCiv, civs: sortedCivs, isGenericGroup,
      schemeLabel, techIds: group.techIds, techNames, unitCost: group.effectiveCost, unitTotal, rawCount, count,
      cappedByMaxCount: rawCount > SIEGE_MAX_COUNT, spent, remain, requiresCastle, ...prereq,
    };
    if (count === 0) { insufficientBudget.push({ kind: 'insufficient', ...rowBase }); continue; }
    if (res.verified) {
      if (targetHp === null) targetHp = res.targetHp;
      if (res.bdr && res.bdr.rate > bdrRate) bdrRate = res.bdr.rate;
      if (res.regen && res.regen.regenPerMin > regenPerMin) regenPerMin = res.regen.regenPerMin;
      breakableRaw.push({
        kind: 'breakable', ...rowBase, damage: res.damage, hits: res.hits, gameSeconds: res.gameSeconds, realSeconds: res.realSeconds,
        targetHp: res.targetHp, isFirstVolleyKill: res.hits === 1, ...(res.bdr ? { bdr: res.bdr } : {}), ...(res.regen ? { regen: res.regen } : {}),
      });
    } else if (res.code === 'unbreakable' && res.unbreakable) {
      if (targetHp === null) targetHp = res.unbreakable.targetHp;
      if (res.unbreakable.bdr && res.unbreakable.bdr.rate > bdrRate) bdrRate = res.unbreakable.bdr.rate;
      if (res.unbreakable.regenPerMin > regenPerMin) regenPerMin = res.unbreakable.regenPerMin;
      unbreakable.push({ kind: 'unbreakable', ...rowBase, unbreakable: res.unbreakable });
    }
  }

  breakableRaw.sort((a, bRow) =>
    Math.round(a.gameSeconds * 100) - Math.round(bRow.gameSeconds * 100) || a.hits - bRow.hits ||
    Math.round(a.spent * 100) - Math.round(bRow.spent * 100) || (a.requiresCastle ? 1 : 0) - (bRow.requiresCastle ? 1 : 0) ||
    a.unitId - bRow.unitId || a.repCiv.localeCompare(bRow.repCiv, 'en'),
  );
  const tieKeyOf = (r: { gameSeconds: number; hits: number }) => `${Math.round(r.gameSeconds * 100)}|${r.hits}`;
  const tieCounts = new Map<string, number>();
  for (const r of breakableRaw) tieCounts.set(tieKeyOf(r), (tieCounts.get(tieKeyOf(r)) ?? 0) + 1);
  const breakable: SiegeBudgetBreakableRow[] = [];
  for (let i = 0; i < breakableRaw.length; i++) {
    const r = breakableRaw[i]!, tk = tieKeyOf(r), prev = i > 0 ? breakable[i - 1] : undefined;
    breakable.push({ ...r, rank: prev && tieKeyOf(prev) === tk ? prev.rank : i + 1, tied: (tieCounts.get(tk) ?? 0) > 1 });
  }
  unbreakable.sort((a, bRow) => bRow.unbreakable.volleyDamage - a.unbreakable.volleyDamage || a.unitId - bRow.unitId || a.repCiv.localeCompare(bRow.repCiv, 'en'));
  insufficientBudget.sort((a, bRow) => Math.round(a.unitTotal * 100) - Math.round(bRow.unitTotal * 100) || a.unitId - bRow.unitId || a.repCiv.localeCompare(bRow.repCiv, 'en'));

  return {
    status: 'ok', targetHp, bdrRate, regenPerMin, breakable, unbreakable, insufficientBudget, untrainable, unverified,
    totalCandidateGroups: groups.length, emptyByFilter: breakable.length === 0 && unbreakable.length === 0 && insufficientBudget.length === 0,
  };
}
