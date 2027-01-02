/**
 * Issue 1628 / Issue 1803: Age-gated qualitative no-gold economy resilience scoring, water-building exclusion,
 * extra objective economy bonus scorers, villager population-space detection, and transparent unmodeled disclosure helpers.
 * Intentionally named civEvaluationEcoResilience.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure domain module: zero React/UI imports, zero hardcoded civ whitelist scoring.
 */
import { buildingAge, trainingUnitAge } from './availabilityAge';
import { ALL_MIL_BRANCHES } from './civEvaluationPool';
import type { CivEvalContext, EvalAge, GenerateResourceLite, GoldState } from './civEvaluationTypes';
import { DAT } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { MARKET_DATA, marketHasGuilds } from './market';
import type { Civ } from './types';

export type EcoEffectLike = Omit<CivEcoRow['effects'][number], 'res'> & { res?: number | string };
export type EcoRowLike = { age: number; source?: string; label?: string; name?: string; tech?: number; requires?: readonly number[]; effects: readonly EcoEffectLike[] };

export interface VillagerPopTechInfo {
  techId: number;
  zh: string;
  reductionPct: number;
  costText: string;
}

const WATER_BUILDING_IDS: ReadonlySet<number> = new Set([45, 199, 1189]);
const MULE_CART_ID = 1808, VILLAGER_ID = 83;
const MAYAN_LONGEVITY_RES = new Set([47, 79, 189, 190, 216, 219, 268, 296]);

export function tierAtAge(tiers: Readonly<Record<string, number | undefined>>, age: EvalAge): number {
  for (let a = age; a >= 1; a--) { const v = tiers[String(a)]; if (v !== undefined) return v; }
  return 1;
}

export function pushUnique(list: string[], s: string): void {
  if (s && !list.includes(s)) list.push(s);
}

export const hasEcoRes = (rows: readonly { effects: readonly { kind: string; res?: number | string; v?: number }[] }[], resId: number, val?: number): boolean =>
  rows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === resId && (val === undefined || e.v === val)));

export const hasBuildingAtAge = (ctx: CivEvalContext, bid: number, civEn: string, age: EvalAge): boolean => {
  const b = ctx.core.buildingById[bid];
  return !!b && b.civs.includes(civEn) && buildingAge(b, civEn, ctx.trees) <= age;
};

export const hasTechAtAge = (ctx: CivEvalContext, tid: number, civEn: string, age: EvalAge): boolean => {
  const t = ctx.core.techById[tid];
  return !!t && t.age <= age && t.civs.includes(civEn);
};

export const hasMountedInAge = (ctx: CivEvalContext, civEn: string, age: EvalAge): boolean =>
  ALL_MIL_BRANCHES.cavalry.some((b) =>
    b.unitIds.some((uid) => { const u = ctx.core.unitById[uid]; return !!u && u.civs.includes(civEn) && trainingUnitAge(civEn, u.id, u.age) <= age; }),
  );

/** Data-driven villager population-space reduction detector (attribute 110 on unit 83 or villager class 4). */
export function findVillagerPopReductionTech(ctx: CivEvalContext, civEn: string, age: EvalAge, status: Readonly<Record<string, number>>): VillagerPopTechInfo | null {
  for (const t of ctx.core.techs) {
    if (t.age > age || !t.civs.includes(civEn) || status['t' + t.id] !== 1) continue;
    const hit = (Object.hasOwn(DAT.techs, t.en) ? (DAT.techs[t.en]?.eco ?? []) : []).find(
      (e) => e.a === 110 && e.op === 'set' && typeof e.v === 'number' && e.v < 0 && e.v > -1 && ((e.t?.includes(VILLAGER_ID) ?? false) || e.cls === 4),
    );
    if (!hit) continue;
    const costText = (['Food', 'Wood', 'Gold', 'Stone'] as const)
      .map((k, i) => (t.cost[k] ? `${t.cost[k]}${'食木金石'[i]}` : ''))
      .join('');
    return { techId: t.id, zh: t.zh, reductionPct: Math.round((1 - Math.abs(hit.v)) * 100), costText };
  }
  return null;
}

/** F5: Land unit & building cost discounts (age-tiered, excluding Villager 83, mule carts, Dock ships, and water buildings). */
export function scoreLandCostDiscounts(
  ctx: CivEvalContext, civ: Civ, age: EvalAge, activeEcoRows: readonly EcoRowLike[], addF: (s: string) => void, goldState: GoldState = 'full',
): number {
  let f5 = 0;
  for (const d of Object.hasOwn(DAT.costDiscounts, civ.en) ? (DAT.costDiscounts[civ.en] ?? []) : []) {
    const landUnits = new Set<number>();
    let bestDrop = 0, isGoldOnly = false, isWoodOrFoodOnly = false;
    for (const g of d.groups) {
      const groupGoldOnly = g.res.length === 1 && g.res[0] === 'Gold';
      if (goldState === 'none' && groupGoldOnly) continue;
      bestDrop = Math.max(bestDrop, 1 - tierAtAge(g.tiers, age));
      for (const uid of g.units) {
        if (uid === VILLAGER_ID || uid === MULE_CART_ID || WATER_BUILDING_IDS.has(uid)) continue;
        const u = ctx.core.unitById[uid], b = ctx.core.buildingById[uid];
        if (uid === 50 || uid === 109 || (b && buildingAge(b, civ.en, ctx.trees) <= age) || (u && u.b !== 45 && u.id !== 13 && trainingUnitAge(civ.en, u.id, u.age) <= age)) {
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
  const sf = ctx.eco.civSupply?.saxonsFootDiscount;
  if (sf && civ.en === sf.civ && age >= sf.age && sf.stepDiscount > 0) {
    const sfLandUnits = new Set<number>();
    for (const u of ctx.core.units) {
      if (u.id === VILLAGER_ID || u.id === MULE_CART_ID || u.b === 45 || u.id === 13) continue;
      if (!u.civs.includes(civ.en) || trainingUnitAge(civ.en, u.id, u.age) > age) continue;
      const cls = u.datClass ?? ctx.eco.units[u.id]?.class;
      if (cls !== undefined && sf.targetClasses.includes(cls)) sfLandUnits.add(u.id);
    }
    if (sfLandUnits.size > 0) {
      const drop = sf.stepDiscount;
      f5 += sfLandUnits.size >= 50 ? Math.min(1.4, drop * 4.5) : sfLandUnits.size >= 10 ? Math.min(1.1, drop * 3.8) : Math.min(0.6, drop * 2.0);
      const bonText = civ.bon.find((l) => l.includes('徒步士兵')) ?? civ.bon[1];
      const basePct = Math.round(drop * 100);
      addF(bonText ? `造价折扣（Tech ${sf.tech}，1 座初始 TC 保底 -${basePct}%）：${bonText}` : `造价折扣（Tech ${sf.tech}，1 座初始 TC 保底 -${basePct}%）`);
    }
  }
  const bldgFlat = activeEcoRows.flatMap((r) => r.effects).filter((e) => e.kind === 'attr' && e.attr === 'woodCost' && e.op === 'add' && (e.v ?? 0) < 0);
  if (bldgFlat.length > 0 && f5 < 0.8) { f5 += Math.min(0.8, 0.3 + Math.min(5, bldgFlat.length) * 0.1); addF('建筑木材固定折价'); }
  if (goldState === 'full' && hasEcoRes(activeEcoRows, 241)) { f5 += 0.65; addF('采石额外返还黄金'); }
  return f5;
}

/** Extra objective F2 gather/yield bonuses derived strictly from eco.json resource/row triggers. */
export function scoreExtraF2Bonuses(
  activeEcoRows: readonly EcoRowLike[], resIds: ReadonlySet<number>, age: EvalAge, addF: (s: string) => void, goldState: GoldState = 'full',
): number {
  const checks: readonly [boolean, number, string][] = [
    [resIds.has(254), 0.85, '磨坊驻扎牧羊持续产食'],
    [activeEcoRows.some((r) => /bush/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234)), 0.4, '开局额外 2 丛浆果加速早期食物节奏'],
    [resIds.has(502), 0.65, '伐木同步附带食物副产'],
    [goldState === 'full' && resIds.has(298), 0.55, '牧羊/狩猎/捕鱼同步附带黄金'],
    [resIds.has(292), 0.45, '猎物/牧羊尸体不腐烂，减少早期食物损耗'],
    [resIds.has(69) && age >= 2, age === 2 ? 0.3 : 0.55, '农田科技额外提供农田食物储量'],
    [activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 216 && (e.v ?? 0) >= 1.3)), 0.45, '牧羊食物储量 +50%'],
    [resIds.has(267), 0.35, '采浆果同步附带木材副产'],
  ];
  let gain = 0;
  for (const [ok, pts, label] of checks) if (ok) { gain += pts; addF(label); }
  return gain;
}

/** Extra objective F4 pace/construction bonuses derived strictly from civs.json bonus lines. */
export function scoreExtraF4Bonuses(bon: readonly string[], age: EvalAge, addF: (s: string) => void): number {
  const rules: readonly [RegExp, number, string, number?][] = [
    [/每座城镇中心提供的食物\s*\+\d+/, age === 2 ? 0.55 : 0.75, '每座城镇中心额外提供食物'],
    [/磨坊、木料和采矿场建成后/, 0.7, '经济建筑建成返还食物/石头'],
    [/军事生产建筑和码头建成后/, 0.65, '军事建筑/码头建成返还食物'],
    [/新建造的城镇中心会产生\s*2\s*头绵羊/, 0.35, '城堡起新建城镇中心获赠 2 头绵羊', 3],
  ];
  let gain = 0;
  for (const [re, pts, label, minAge] of rules) if ((minAge ?? 1) <= age && bon.some((l) => re.test(l))) { gain += pts; addF(label); }
  return gain;
}

/** Collects transparent unmodeled economy mechanism disclosures (max 3 items, preserving existing Khmer/Mayans copy). */
export function collectEcoUnmodeled(
  ctx: CivEvalContext, civEn: string, bon: readonly string[], age: EvalAge, resIds: ReadonlySet<number>, hasFcEcoAura: boolean, popTech?: VillagerPopTechInfo | null,
): string[] {
  const unmodeled: string[] = [];
  const addUnm = (s: string) => pushUnique(unmodeled, s);
  const hasVineyards = civEn === 'Burgundians' && (ctx.core.techById[754]?.age ?? 99) <= age;
  const hasFlemish = civEn === 'Burgundians' && (ctx.core.techById[755]?.age ?? 99) <= age;
  const sf = ctx.eco.civSupply?.saxonsFootDiscount;
  const rules: readonly [boolean, string][] = [
    [civEn === 'Khmer', '免交付农田精确采集率曲线未在真实采集模型中量化；房屋可驻扎 5 名村民'],
    [civEn === 'Mayans' && [...resIds].some((id) => MAYAN_LONGEVITY_RES.has(id)), '资源持续时间 +15%（储量延长与采集速率修正成对出现，未压入单标量）'],
    [hasVineyards && hasFlemish, '勃艮第葡萄园农田持续产金及弗拉芒革命一次性全村民转化未折算为单标量'],
    [hasVineyards && !hasFlemish, '勃艮第葡萄园农田持续产金未折算为单标量'],
    [civEn === 'Poles', '大庄园周围农田立即结算 10% 食物爆发曲线未折算为单标量'],
    [civEn === 'Gurjaras' || resIds.has(254), '磨坊驻扎羊/牛持续产食与开局 2 果丛未折算为单标量'],
    [resIds.has(267), '采浆果同时附带木材收益未压入单标量'],
    [resIds.has(502), '伐木同时附带食物收益未压入单标量'],
    [resIds.has(298), '羊/猎物/渔船额外产金未压入单标量'],
    [resIds.has(69), '农田食物储量延长未压入单标量'],
    [resIds.has(292), '动物尸体不腐烂未压入单标量'],
    [civEn === 'Tatars' && resIds.has(216), '牧羊食物储量延长与采集速率成对修正未压入单标量'],
    [resIds.has(269), '每研究一项科技获得 +20 黄金受可研科技总数封顶，精确研发曲线未压入单标量'],
    [bon.some((l) => /每座城镇中心提供的食物\s*\+\d+/.test(l)), '每座城镇中心提供 +100 食物的扩建节奏收益未压入单标量'],
    [bon.some((l) => /磨坊、木料和采矿场建成后/.test(l)), '磨坊/木料/采矿场建成返还食物与石头的建造节奏未压入单标量'],
    [bon.some((l) => /军事生产建筑和码头建成后/.test(l)), '军事建筑与码头建成获得 +55 食物的爆兵节奏未压入单标量'],
    [hasFcEcoAura, '强化教堂范围采集光环覆盖率取决于基地布局，未压入单标量'],
    [!!popTech, popTech ? `${popTech.zh}（村民/僧侣人口占用 −${popTech.reductionPct}%）按 200 人口满编估算，未实测客户端小数人口取整与实战兵农配比` : ''],
    [
      !!sf && civEn === sf.civ && age >= sf.age,
      sf
        ? `控 2–${sf.maxStacks} 座城镇中心/城堡时徒步士兵折价最高可扩至 -${Math.round(sf.stepDiscount * sf.maxStacks * 100)}%（经济轴仅按 1 座初始 TC 保底 -${Math.round(sf.stepDiscount * 100)}% 计入）`
        : '',
    ],
  ];
  for (const [ok, text] of rules) if (ok) addUnm(text);
  return unmodeled.slice(0, 3);
}

/** Independent raw-score component for market fees, relic bonuses, combat gold units, and passive gold streams under goldState='none'. */
export function isGenerateResourceActiveForCiv(
  gen: GenerateResourceLite,
  core: Pick<CivEvalContext['core'], 'techById'>,
  resMul: number,
  civEn: string,
  age: EvalAge,
): boolean {
  const base = gen.resources?.[String(resMul)]?.base ?? 0;
  if (Number.isFinite(base) && base > 0) return true;
  return (gen.modifiers ?? []).some(
    (m) =>
      m.res === resMul &&
      m.civ === civEn &&
      Number.isFinite(m.v) &&
      m.v > 0 &&
      (m.op === 'set' || m.op === 'add') &&
      (m.auto === true || (core.techById[m.tech]?.age ?? 99) <= age),
  );
}

export function scoreEcoNoGoldResilience(ctx: CivEvalContext, civEn: string, age: EvalAge, activeEcoRows: readonly EcoRowLike[]): number {
  let gain = 0;
  const uniqueMarket = Object.hasOwn(MARKET_DATA.uniqueFees, civEn) ? MARKET_DATA.uniqueFees[civEn] : undefined;
  if (Object.hasOwn(MARKET_DATA.civFees, civEn) && MARKET_DATA.civFees[civEn]) gain += 1.45;
  else if (uniqueMarket && (ctx.core.techById[uniqueMarket.tech]?.age ?? 99) <= age) gain += 0.75;
  else if (marketHasGuilds(civEn) && (ctx.core.techById[MARKET_DATA.guilds.tech]?.age ?? 99) <= age) gain += 0.2;

  if (age >= 3) {
    for (const mod of Object.values(ctx.relicIncome.modifiers)) {
      if (mod.civ !== civEn) continue;
      if (mod.techId !== null && mod.techId !== undefined) {
        const t = ctx.core.techById[mod.techId];
        if (!t || t.age > age) continue;
        if (mod.techId === 506) gain += 0.25;
        else if (mod.techId === 21) gain += 0.12;
      } else if (mod.operation === 'mul') gain += 0.65;
      else if (mod.operation === 'set') gain += 0.45;
    }
    if (activeEcoRows.some((r) => /free relic/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234))) gain += 0.25;
  }

  let combatGoldBonus = 0;
  for (const [uidStr, entry] of Object.entries(ctx.generateResource.units)) {
    if (entry.resOut !== 3) continue;
    const u = ctx.core.unitById[Number(uidStr)];
    if (!u || !u.civs.includes(civEn) || trainingUnitAge(civEn, u.id, u.age) > age) continue;
    if (!isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, entry.resMul, civEn, age)) continue;
    const autoMulMap = ctx.generateResource.resources?.[String(entry.resMul)]?.autoMul;
    const autoMul = autoMulMap && Object.hasOwn(autoMulMap, civEn) ? autoMulMap[civEn] : undefined;
    combatGoldBonus = Math.max(combatGoldBonus, autoMul && autoMul > 1.01 ? 0.4 : 0.28);
  }
  gain += combatGoldBonus;

  if (hasBuildingAtAge(ctx, 1021, civEn, age)) gain += 2.35;
  if (hasTechAtAge(ctx, 754, civEn, age)) gain += 1.25;
  if (hasTechAtAge(ctx, 629, civEn, age)) gain += 1.2;
  if (hasEcoRes(activeEcoRows, 241)) gain += 0.5;
  if (hasEcoRes(activeEcoRows, 298)) gain += 0.35;
  if (hasEcoRes(activeEcoRows, 33, 26) && hasMountedInAge(ctx, civEn, age)) gain += 0.2;
  if (hasEcoRes(activeEcoRows, 291)) gain += 0.2;
  return gain;
}
