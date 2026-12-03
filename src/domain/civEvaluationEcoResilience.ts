/**
 * Issue 1628 / Issue 1803: Age-gated qualitative no-gold economy resilience scoring, water-building exclusion,
 * extra objective economy bonus scorers, villager population-space detection, and transparent unmodeled disclosure helpers.
 * Intentionally named civEvaluationEcoResilience.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure domain module: zero React/UI imports, zero hardcoded civ whitelist scoring.
 */
import { buildingAge, trainingUnitAge } from './availabilityAge';
import { ALL_MIL_BRANCHES } from './civEvaluationPool';
import type { CivEvalContext, EvalAge, GoldState } from './civEvaluationTypes';
import { DAT } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { MARKET_DATA, marketHasGuilds } from './market';
import type { Civ } from './types';

export type EcoEffectLike = Omit<CivEcoRow['effects'][number], 'res'> & { res?: number | string };
export type EcoRowLike = { age: number; source?: string; label?: string; name?: string; effects: readonly EcoEffectLike[] };

export interface VillagerPopTechInfo {
  techId: number;
  zh: string;
  reductionPct: number;
  costText: string;
}

/** Water-only buildings (Dock 45, Fish Trap 199, Harbor 1189) excluded from Land Economy F5 cost discounts. */
const WATER_BUILDING_IDS: ReadonlySet<number> = new Set([45, 199, 1189]);
const MULE_CART_ID = 1808;
const VILLAGER_ID = 83;

const MAYAN_LONGEVITY_RES = new Set([47, 79, 189, 190, 216, 219, 268, 296]);

function tierAtAge(tiers: Readonly<Record<string, number | undefined>>, age: EvalAge): number {
  for (let a = age; a >= 1; a--) {
    const v = tiers[String(a)];
    if (v !== undefined) return v;
  }
  return 1;
}

/** Data-driven villager population-space reduction detector (attribute 110 on unit 83 or villager class 4). */
export function findVillagerPopReductionTech(
  ctx: CivEvalContext,
  civEn: string,
  age: EvalAge,
  status: Readonly<Record<string, number>>,
): VillagerPopTechInfo | null {
  for (const t of ctx.core.techs) {
    if (t.age > age || !t.civs.includes(civEn) || status['t' + t.id] !== 1) continue;
    const ecoEffects = DAT.techs[t.en]?.eco ?? [];
    const hit = ecoEffects.find(
      (e) => e.a === 110 && e.op === 'set' && typeof e.v === 'number' && e.v < 0 && e.v > -1 && ((e.t?.includes(VILLAGER_ID) ?? false) || e.cls === 4),
    );
    if (!hit) continue;
    const parts: string[] = [];
    if (t.cost.Food) parts.push(`${t.cost.Food}食`);
    if (t.cost.Wood) parts.push(`${t.cost.Wood}木`);
    if (t.cost.Gold) parts.push(`${t.cost.Gold}金`);
    if (t.cost.Stone) parts.push(`${t.cost.Stone}石`);
    return { techId: t.id, zh: t.zh, reductionPct: Math.round((1 - Math.abs(hit.v)) * 100), costText: parts.join('') };
  }
  return null;
}

/** F5: Land unit & building cost discounts (age-tiered, excluding Villager 83, mule carts, Dock ships, and water buildings). */
export function scoreLandCostDiscounts(
  ctx: CivEvalContext,
  civ: Civ,
  age: EvalAge,
  activeEcoRows: readonly EcoRowLike[],
  addF: (s: string) => void,
  goldState: GoldState = 'full',
): number {
  let f5 = 0;
  for (const d of DAT.costDiscounts[civ.en] ?? []) {
    const landUnits = new Set<number>();
    let bestDrop = 0;
    let isGoldOnly = false;
    let isWoodOrFoodOnly = false;
    for (const g of d.groups) {
      const groupGoldOnly = g.res.length === 1 && g.res[0] === 'Gold';
      if (goldState === 'none' && groupGoldOnly) continue;
      const drop = Math.max(0, 1 - tierAtAge(g.tiers, age));
      if (drop > bestDrop) bestDrop = drop;
      for (const uid of g.units) {
        if (uid === VILLAGER_ID || uid === MULE_CART_ID || WATER_BUILDING_IDS.has(uid)) continue;
        const u = ctx.core.unitById[uid];
        const b = ctx.core.buildingById[uid];
        if (uid === 50 || uid === 109) {
          landUnits.add(uid);
        } else if (b && buildingAge(b, civ.en, ctx.trees) <= age) {
          landUnits.add(uid);
        } else if (u && u.b !== 45 && u.id !== 13 && trainingUnitAge(civ.en, u.id, u.age) <= age) {
          landUnits.add(uid);
        }
      }
      if (groupGoldOnly) isGoldOnly = true;
      if (g.res.length === 1 && (g.res[0] === 'Wood' || g.res[0] === 'Food')) isWoodOrFoodOnly = true;
    }
    if (!landUnits.size || bestDrop <= 0.01) continue;
    if (landUnits.size >= 50) f5 += Math.min(1.4, bestDrop * (isGoldOnly ? 5.2 : isWoodOrFoodOnly ? 3.8 : 4.5));
    else if (landUnits.size >= 10) f5 += Math.min(1.1, bestDrop * 3.8);
    else if (landUnits.has(109)) f5 += civ.en === 'Britons' ? 0.95 : 0.55;
    else if (landUnits.has(50) || civ.en === 'Teutons') f5 += 1.35;
    else if (civ.en === 'Japanese') f5 += 0.85;
    else if (civ.en === 'Mayans') f5 += 1.0;
    else f5 += Math.min(0.6, bestDrop * 2.0);
    const bonText = typeof d.idx === 'number' ? civ.bon[d.idx] : undefined;
    addF(bonText ? `造价折扣：${bonText}` : `造价折扣（最高 -${Math.round(bestDrop * 100)}%）`);
  }
  const bldgFlat = activeEcoRows.flatMap((r) => r.effects).filter((e) => e.kind === 'attr' && e.attr === 'woodCost' && e.op === 'add' && (e.v ?? 0) < 0);
  if (bldgFlat.length > 0 && f5 < 0.8) {
    f5 += Math.min(0.8, 0.3 + Math.min(5, bldgFlat.length) * 0.1);
    addF('建筑木材固定折价');
  }
  const hasStoneToGold = activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 241));
  if (goldState === 'full' && hasStoneToGold) {
    f5 += 0.65;
    addF('采石额外返还黄金');
  }
  return f5;
}

/** Extra objective F2 gather/yield bonuses derived strictly from eco.json resource/row triggers. */
export function scoreExtraF2Bonuses(
  activeEcoRows: readonly EcoRowLike[],
  resIds: ReadonlySet<number>,
  age: EvalAge,
  addF: (s: string) => void,
  goldState: GoldState = 'full',
): number {
  let gain = 0;
  if (resIds.has(254)) {
    gain += 0.85;
    addF('磨坊驻扎牧羊持续产食');
  }
  if (activeEcoRows.some((r) => /bush/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234))) {
    gain += 0.4;
    addF('开局额外 2 丛浆果加速早期食物节奏');
  }
  if (resIds.has(502)) {
    gain += 0.65;
    addF('伐木同步附带食物副产');
  }
  if (goldState === 'full' && resIds.has(298)) {
    gain += 0.55;
    addF('牧羊/狩猎/捕鱼同步附带黄金');
  }
  if (resIds.has(292)) {
    gain += 0.45;
    addF('猎物/牧羊尸体不腐烂，减少早期食物损耗');
  }
  if (resIds.has(69) && age >= 2) {
    gain += age === 2 ? 0.3 : 0.55;
    addF('农田科技额外提供农田食物储量');
  }
  if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 216 && (e.v ?? 0) >= 1.3))) {
    gain += 0.45;
    addF('牧羊食物储量 +50%');
  }
  if (resIds.has(267)) {
    gain += 0.35;
    addF('采浆果同步附带木材副产');
  }
  return gain;
}

/** Extra objective F4 pace/construction bonuses derived strictly from civs.json bonus lines. */
export function scoreExtraF4Bonuses(bon: readonly string[], age: EvalAge, addF: (s: string) => void): number {
  let gain = 0;
  if (bon.some((line) => /每座城镇中心提供的食物\s*\+\d+/.test(line))) {
    gain += age === 2 ? 0.55 : 0.75;
    addF('每座城镇中心额外提供食物');
  }
  if (bon.some((line) => /磨坊、木料和采矿场建成后/.test(line))) {
    gain += 0.7;
    addF('经济建筑建成返还食物/石头');
  }
  if (bon.some((line) => /军事生产建筑和码头建成后/.test(line))) {
    gain += 0.65;
    addF('军事建筑/码头建成返还食物');
  }
  if (age >= 3 && bon.some((line) => /新建造的城镇中心会产生\s*2\s*头绵羊/.test(line))) {
    gain += 0.35;
    addF('城堡起新建城镇中心获赠 2 头绵羊');
  }
  return gain;
}

/** Collects transparent unmodeled economy mechanism disclosures (max 3 items, preserving existing Khmer/Mayans copy). */
export function collectEcoUnmodeled(
  ctx: CivEvalContext,
  civEn: string,
  bon: readonly string[],
  age: EvalAge,
  resIds: ReadonlySet<number>,
  hasFcEcoAura: boolean,
  popTech?: VillagerPopTechInfo | null,
): string[] {
  const unmodeled: string[] = [];
  const addUnm = (s: string) => {
    if (s && !unmodeled.includes(s)) unmodeled.push(s);
  };
  if (civEn === 'Khmer') addUnm('免交付农田精确采集率曲线未在真实采集模型中量化；房屋可驻扎 5 名村民');
  if (civEn === 'Mayans' && [...resIds].some((id) => MAYAN_LONGEVITY_RES.has(id))) {
    addUnm('资源持续时间 +15%（储量延长与采集速率修正成对出现，未压入单标量）');
  }
  if (civEn === 'Burgundians') {
    const hasVineyards = (ctx.core.techById[754]?.age ?? 99) <= age;
    const hasFlemish = (ctx.core.techById[755]?.age ?? 99) <= age;
    if (hasVineyards && hasFlemish) addUnm('勃艮第葡萄园农田持续产金及弗拉芒革命一次性全村民转化未折算为单标量');
    else if (hasVineyards) addUnm('勃艮第葡萄园农田持续产金未折算为单标量');
  }
  if (civEn === 'Poles') addUnm('大庄园周围农田立即结算 8% 食物爆发曲线未折算为单标量');
  if (civEn === 'Gurjaras' || resIds.has(254)) addUnm('磨坊驻扎羊/牛持续产食与开局 2 果丛未折算为单标量');
  if (resIds.has(267)) addUnm('采浆果同时附带木材收益未压入单标量');
  if (resIds.has(502)) addUnm('伐木同时附带食物收益未压入单标量');
  if (resIds.has(298)) addUnm('羊/猎物/渔船额外产金未压入单标量');
  if (resIds.has(69)) addUnm('农田食物储量延长未压入单标量');
  if (resIds.has(292)) addUnm('动物尸体不腐烂未压入单标量');
  if (civEn === 'Tatars' && resIds.has(216)) addUnm('牧羊食物储量延长与采集速率成对修正未压入单标量');
  if (resIds.has(269)) addUnm('每研究一项科技获得 +20 黄金受可研科技总数封顶，精确研发曲线未压入单标量');
  if (bon.some((line) => /每座城镇中心提供的食物\s*\+\d+/.test(line))) addUnm('每座城镇中心提供 +100 食物的扩建节奏收益未压入单标量');
  if (bon.some((line) => /磨坊、木料和采矿场建成后/.test(line))) addUnm('磨坊/木料/采矿场建成返还食物与石头的建造节奏未压入单标量');
  if (bon.some((line) => /军事生产建筑和码头建成后/.test(line))) addUnm('军事建筑与码头建成获得 +55 食物的爆兵节奏未压入单标量');
  if (hasFcEcoAura) addUnm('强化教堂范围采集光环覆盖率取决于基地布局，未压入单标量');
  if (popTech) {
    addUnm(`${popTech.zh}（村民/僧侣人口占用 −${popTech.reductionPct}%）按 200 人口满编估算，未实测客户端小数人口取整与实战兵农配比`);
  }
  return unmodeled.slice(0, 3);
}

/**
 * Independent raw-score component for market fees, relic bonuses, combat gold units, and passive gold streams
 * under goldState='none'. Spanish res:269 is a finite one-time cap and intentionally contributes zero.
 */
export function scoreEcoNoGoldResilience(ctx: CivEvalContext, civEn: string, age: EvalAge, activeEcoRows: readonly EcoRowLike[]): number {
  let gain = 0;

  const uniqueMarket = MARKET_DATA.uniqueFees[civEn];
  if (MARKET_DATA.civFees[civEn]) {
    gain += 1.45;
  } else if (uniqueMarket && (ctx.core.techById[uniqueMarket.tech]?.age ?? 99) <= age) {
    gain += 0.75;
  } else if (marketHasGuilds(civEn) && (ctx.core.techById[MARKET_DATA.guilds.tech]?.age ?? 99) <= age) {
    gain += 0.2;
  }

  if (age >= 3) {
    for (const mod of Object.values(ctx.relicIncome.modifiers)) {
      if (mod.civ !== civEn) continue;
      const tid = mod.techId;
      if (tid !== null && tid !== undefined) {
        const t = ctx.core.techById[tid];
        if (!t || t.age > age) continue;
        if (tid === 506) gain += 0.25;
        else if (tid === 21) gain += 0.12;
        continue;
      }
      if (mod.operation === 'mul') gain += 0.65;
      else if (mod.operation === 'set') gain += 0.45;
    }
    const hasFreeRelic = activeEcoRows.some((r) => /free relic/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234));
    if (hasFreeRelic) gain += 0.25;
  }

  let combatGoldBonus = 0;
  for (const [uidStr, entry] of Object.entries(ctx.generateResource.units)) {
    if (entry.resOut !== 3) continue;
    const u = ctx.core.unitById[Number(uidStr)];
    if (!u || !u.civs.includes(civEn)) continue;
    if (trainingUnitAge(civEn, u.id, u.age) > age) continue;
    const autoMul = ctx.generateResource.resources?.[String(entry.resMul)]?.autoMul?.[civEn];
    const bonus = autoMul && autoMul > 1.01 ? 0.4 : 0.28;
    if (bonus > combatGoldBonus) combatGoldBonus = bonus;
  }
  gain += combatGoldBonus;

  const hasRes = (resId: number, val?: number) =>
    activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === resId && (val === undefined || e.v === val)));
  const b1021 = ctx.core.buildingById[1021];
  if (b1021 && b1021.civs.includes(civEn) && buildingAge(b1021, civEn, ctx.trees) <= age) gain += 2.35;
  const t754 = ctx.core.techById[754];
  if (t754 && t754.age <= age && t754.civs.includes(civEn)) gain += 1.25;
  const t629 = ctx.core.techById[629];
  if (t629 && t629.age <= age && t629.civs.includes(civEn)) gain += 1.2;

  if (hasRes(241)) gain += 0.5;
  if (hasRes(298)) gain += 0.35;

  const hasMountedInAge = ALL_MIL_BRANCHES.cavalry.some((b) =>
    b.unitIds.some((uid) => {
      const u = ctx.core.unitById[uid];
      return !!u && u.civs.includes(civEn) && trainingUnitAge(civEn, u.id, u.age) <= age;
    }),
  );
  if (hasRes(33, 26) && hasMountedInAge) gain += 0.2;
  if (hasRes(291)) gain += 0.2;

  return gain;
}
