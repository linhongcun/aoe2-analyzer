/**
 * Issue 1563 / Issue 1564 / Issue 1628 / Issue 1803: Multi-factor deduplicated Economy objective evaluation engine (F1-F6 + Khmer X1).
 * Intentionally named civEvaluationEco.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure domain module: zero React/UI or direct core JSON imports.
 */
import { earlyEcoGatherTechAge, militaryTechAge, trainingUnitAge } from './availabilityAge';
import {
  collectEcoUnmodeled, findVillagerPopReductionTech, hasBuildingAtAge, isGenerateResourceActiveForCiv, pushUnique, scoreEcoNoGoldResilience,
  scoreExtraF2Bonuses, scoreExtraF4Bonuses, scoreLandCostDiscounts,
  type EcoEffectLike, type EcoRowLike, type VillagerPopTechInfo,
} from './civEvaluationEcoResilience';
import { buildNonTradeGoldProfile } from './civEvaluationNonTradeGold';
import { evalClamp, evalQuantile, evalRankPercentile, evalRound1, type CivEvalContext, type EconomyAxisEvidence, type EvalAge, type GoldState } from './civEvaluationTypes';
import { DAT } from './datEffects';
import { isGsEcoRow } from './gameIds';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { MARKET_DATA, marketHasGuilds } from './market';
import { defaultGatherEcoTechIds, gatherModel } from './realCost';
import { civStatus } from './simulator';

export const GENERIC_GATHER_11: readonly number[] = [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279];
export const MINING_GATHER_TECH_IDS: ReadonlySet<number> = new Set([55, 182, 278, 279]);
export const GENERIC_GATHER_NO_GOLD_7: readonly number[] = [13, 14, 202, 203, 213, 221, 249];
const FARM_TECH_IDS = new Set([13, 14]);
const AUX_ECO_TECH_IDS = [12, 15, 17, 48] as const;
const AUX_ECO_TECH_IDS_NO_GOLD = [12] as const;
const MULE_CART_ID = 1808;

export { isGsEcoRow };
export const isPostTcEcoRow = (r: Pick<EcoRowLike, 'label' | 'name'>): boolean => /\bPost-TC\b/i.test(r.label ?? r.name ?? '');
/** Exact res=234 villager attribution: excludes Armenians relic, Georgians mule cart, Gurjaras bushes, Huns horse. */
export const isExtraVillagerEcoRow = (r: EcoRowLike): boolean =>
  !isGsEcoRow(r) && r.source !== 'team' && r.effects.some((e) => e.kind === 'res' && e.res === 234) && /villager|\bvill\b/i.test(r.label ?? r.name ?? '');

interface CivEcoScoreDetail {
  raw: number; gatherTotal: number; factors: string[]; gaps: string[]; unmodeled: string[]; activeEcoRows: EcoRowLike[];
}

export function evaluateEconomyAxis(ctx: CivEvalContext, age: EvalAge, goldState: GoldState = 'full'): Record<string, EconomyAxisEvidence> {
  const isNone = goldState === 'none';
  const gatherPool = isNone ? GENERIC_GATHER_NO_GOLD_7 : GENERIC_GATHER_11;
  const auxPool = isNone ? AUX_ECO_TECH_IDS_NO_GOLD : AUX_ECO_TECH_IDS;
  const genericBase = gatherModel(age, '');
  const activeTasks: readonly (readonly ['farm' | 'wood' | 'gold' | 'stone', string, number])[] = isNone
    ? [['farm', '农田', 9.5], ['wood', '伐木', 9.0]]
    : [['farm', '农田', 9.5], ['wood', '伐木', 9.0], ['gold', '采金', 5.2], ['stone', '采石', 3.5]];

  const details = new Map<string, CivEcoScoreDetail>();
  const civEcoTechs = (ctx.eco as unknown as { civEcoTechs?: Record<string, { civ: string; age: number; en?: string; effects?: readonly EcoEffectLike[] }> }).civEcoTechs ?? {};
  const ageAuxTechs = auxPool.filter((id) => (ctx.core.techById[id]?.age ?? 99) <= age);
  const ageUpThreshold = Math.min(2, age - 1);
  const ageUpTechIds = age === 2 ? [101] : age === 3 ? [101, 102] : [101, 102, 103];
  const sumResV = (rows: readonly EcoRowLike[], ids: readonly number[]) =>
    rows.flatMap((r) => r.effects).filter((e) => e.kind === 'res' && typeof e.res === 'number' && ids.includes(e.res) && (e.v ?? 0) > 0).reduce((a, e) => a + (e.v ?? 0), 0);

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const activeEcoRows = (((Object.hasOwn(ctx.eco.civEco, c.en) ? ctx.eco.civEco[c.en] : undefined) ?? []) as EcoRowLike[]).filter((r) => !isGsEcoRow(r) && r.source !== 'team' && r.age <= age);
    const activeEffects = activeEcoRows.flatMap((r) => r.effects);
    const factors: string[] = [];
    const addF = (s: string) => pushUnique(factors, s);

    // F1: Generic gather tech completeness
    const hasPasture = hasBuildingAtAge(ctx, 1889, c.en, age);
    const owned11 = defaultGatherEcoTechIds(age, c.en);
    const applicableGather = gatherPool.filter((id) => {
      if (hasPasture && FARM_TECH_IDS.has(id)) return false;
      const t = ctx.core.techById[id];
      return !!t && earlyEcoGatherTechAge(t, c.en, true) <= age;
    });
    const earlyExtraCount = applicableGather.filter((id) => { const t = ctx.core.techById[id]; return !!t && t.age > age && earlyEcoGatherTechAge(t, c.en, true) <= age; }).length;
    const ownedCount = applicableGather.filter((id) => owned11.has(id)).length;
    const missingGatherIds = applicableGather.filter((id) => !owned11.has(id));
    const auxCount = ageAuxTechs.filter((id) => (id === 15 ? marketHasGuilds(c.en) : id === 12 && hasPasture ? st['t1012'] === 1 : st['t' + id] === 1)).length;
    const f1 = (ownedCount / Math.max(1, applicableGather.length)) * 1.25 + (ageAuxTechs.length > 0 ? (auxCount / ageAuxTechs.length) * 0.35 : 0);
    addF(
      `通用采集科技持有 ${ownedCount}/${applicableGather.length}${
        hasPasture
          ? age >= 4
            ? '（牧场替代农田，不计重犁与马轭，辅助计畜牧季移）'
            : '（牧场替代农田，不计重犁与马轭）'
          : earlyExtraCount > 0
            ? `（含提前一时代解锁 +${earlyExtraCount} 项）`
            : ''
      }`,
    );

    // F2: Net rates, carry, speed, civEcoTechs
    const gModel = gatherModel(age, c.en);
    let f2 = 0;
    const netRateParts: string[] = [];
    for (const [task, zh, weight] of activeTasks) {
      const netRatio = gModel.rate[task] / genericBase.rate[task] - 1;
      if (netRatio > 0.0005) { f2 += netRatio * weight; netRateParts.push(`${zh} +${(netRatio * 100).toFixed(1)}%`); }
    }
    if (netRateParts.length > 0) addF(`同代满科技净采集速率：${netRateParts.join('、')}`);

    for (const [tid, t] of Object.entries(civEcoTechs)) {
      if (t.civ !== c.en || t.age > age) continue;
      let techRateGain = 0;
      for (const e of t.effects ?? []) {
        if (e.kind !== 'attr' || e.attr !== 'workRate' || e.op !== 'mul' || (e.v ?? 1) <= 1) continue;
        const pct = (e.v ?? 1) - 1;
        if (e.target === 'task:farm') techRateGain += pct * 9.5;
        else if (e.target === 'task:wood') techRateGain += pct * 9.0;
        else if (!isNone && e.target === 'task:gold') techRateGain += pct * 5.2;
        else if (!isNone && e.target === 'task:stone') techRateGain += pct * 3.5;
      }
      if (techRateGain > 0) { f2 += techRateGain; addF(`文明采集独科「${ctx.core.techById[Number(tid)]?.zh ?? t.en ?? tid}」`); }
    }
    let addedCarry = false, addedSpd = false;
    for (const e of activeEffects) {
      if (e.kind === 'attr' && e.target === 'class:4' && e.attr === 'carry' && e.op === 'add' && (e.v ?? 0) > 0 && !addedCarry && !gModel.applied.some((a) => a.label.includes('携带量'))) {
        addedCarry = true; f2 += Math.min(1.5, (e.v ?? 0) * 0.48); addF(`村民资源携带量 +${e.v}`);
      }
      if (e.kind === 'attr' && e.target === 'class:4' && e.attr === 'speed' && e.op === 'mul' && (e.v ?? 1) > 1.05 && !addedSpd && !gModel.applied.some((a) => a.label.includes('移速'))) {
        addedSpd = true; f2 += Math.min(0.95, ((e.v ?? 1) - 1) * 5.5); addF(`村民移速 +${Math.round(((e.v ?? 1) - 1) * 100)}%`);
      }
      if (e.kind === 'attr' && e.attr === 'workRate' && e.op === 'mul' && (e.v ?? 1) > 1.01) {
        if (e.target === 'task:hunt') { f2 += 0.95; addF('狩猎效率加成'); }
        else if (e.target === 'task:berries') { f2 += 0.55; addF('采果效率加成'); }
        else if (e.target === 'task:sheep') { f2 += Math.min(0.65, ((e.v ?? 1) - 1) * 2.2); addF(`牧羊采集速率 +${Math.round(((e.v ?? 1) - 1) * 100)}%`); }
      }
    }
    const resIds = new Set<number>(activeEffects.filter((e): e is EcoEffectLike & { res: number } => e.kind === 'res' && typeof e.res === 'number').map((e) => e.res));
    if (resIds.has(299) && !gModel.applied.some((a) => a.label.includes('食物交存'))) { f2 += 0.55; addF('食物采集额外收益'); }
    if (!isNone && resIds.has(276)) {
      if (!gModel.applied.some((a) => a.label.includes('采金交存'))) f2 += 0.65;
      addF(`村民存放黄金额外 +${Math.round(activeEffects.find((e) => e.kind === 'res' && e.res === 276 && typeof e.v === 'number')?.v ?? 10)}%`);
    }
    if (resIds.has(215)) { f2 += 0.5; addF('采果额外存放食物加成'); }
    f2 = evalClamp(f2 + scoreExtraF2Bonuses(activeEcoRows, resIds, age, addF, goldState), 0, 2.6);

    // F3: Free, early, and discounted techs
    let f3 = 0;
    const freeIds = new Set<number>(((Object.hasOwn(GARRISON_TECH_DATA.civs, c.en) ? GARRISON_TECH_DATA.civs[c.en]?.free : undefined) ?? []).filter((id) => { const t = ctx.core.techById[id]; return !!t && militaryTechAge(c.en, id, t.age) <= age; }));
    const freeEco = [...freeIds].filter((id) => gatherPool.includes(id) || (isNone ? id === 12 : [12, 15, 48].includes(id)));
    const freeUtil = [...freeIds].filter((id) => [8, 280, 315].includes(id));
    const freeMil = [...freeIds].filter((id) => !freeEco.includes(id) && !freeUtil.includes(id) && !(isNone && (MINING_GATHER_TECH_IDS.has(id) || [15, 17, 48].includes(id))));
    if (freeEco.length) {
      const hasAll = (...ids: number[]) => ids.every((id) => freeEco.includes(id));
      f3 += hasAll(213, 249) ? 2.45 : hasAll(202, 203) ? 1.55 : hasAll(14, 13) ? 1.35 : hasAll(55, 182) ? 1.25
        : freeEco.includes(213) ? 1.65 : freeEco.includes(202) ? 1.05 : freeEco.includes(14) ? 0.95 : freeEco.includes(55) ? 0.85
          : Math.min(0.85, freeEco.length * 0.35);
      addF(`免费经济科技：${freeEco.slice(0, 4).map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}`);
    }
    if (freeUtil.length) f3 += Math.min(0.45, freeUtil.length * 0.2);
    if (freeMil.length) f3 += Math.min(0.5, freeMil.length * 0.14);
    if (gatherPool.some((id) => { const t = ctx.core.techById[id]; return t && owned11.has(id) && earlyEcoGatherTechAge(t, c.en, true) < t.age; })) {
      f3 += 1.85; addF('通用经济科技提前一时代解锁');
    }
    if (activeEffects.some((e) => e.kind === 'res' && e.res === 85 && (e.v ?? 1) < 1)) { f3 += 1.35; addF('全科技费用随时代折价'); }
    const disabledTechs = DAT.treeDisabled && Object.hasOwn(DAT.treeDisabled, c.en) ? new Set(DAT.treeDisabled[c.en]) : null;
    const discEco = new Set<number>(), discOther = new Set<number>();
    for (const e of activeEffects) {
      if (e.kind !== 'techCost' || e.tech === undefined || [101, 102, 103].includes(e.tech) || freeIds.has(e.tech)) continue;
      if (disabledTechs?.has(e.tech)) continue;
      if (isNone && (MINING_GATHER_TECH_IDS.has(e.tech) || [15, 17, 48].includes(e.tech))) continue;
      const tt = ctx.core.techById[e.tech], isStdGather = gatherPool.includes(e.tech);
      if (tt && st['t' + tt.id] !== 1) continue;
      if (tt && (isStdGather ? earlyEcoGatherTechAge(tt, c.en, true) : militaryTechAge(c.en, tt.id, tt.age)) > age) continue;
      if ((e.op === 'set' && (e.v ?? 1) === 0) || (e.op === 'mul' && (e.v ?? 1) < 0.99)) {
        (isStdGather || (isNone ? e.tech === 12 : [12, 15, 48].includes(e.tech)) ? discEco : discOther).add(e.tech);
      }
    }
    if (discEco.size > 0) { f3 += Math.min(1.1, 0.35 + discEco.size * 0.08); addF(`经济科技费用折扣（${discEco.size} 项）`); }
    if (discOther.size >= 3) f3 += Math.min(0.45, discOther.size * 0.04);
    if (!isNone && resIds.has(269)) { f3 += age === 2 ? 0.3 : age === 3 ? 0.45 : 0.55; addF('研究科技返还一次性黄金'); }
    f3 = evalClamp(f3, 0, 2.6);

    // F4: Villagers, TC pace, age-up pace, starting/age-up resources
    let f4 = 0;
    const villRows = activeEcoRows.filter(isExtraVillagerEcoRow);
    if (villRows.length > 0) {
      const startRow = villRows.find((r) => r.age === 1 && /start w\/ (\d+) villager/i.test(r.label ?? r.name ?? ''));
      if (startRow) {
        const extra = Math.max(0, Number((startRow.label ?? startRow.name ?? '').match(/start w\/ (\d+) villager/i)?.[1] ?? 3) - 3);
        f4 += extra >= 3 ? 1.95 : extra >= 1 ? 1.35 : 0;
        if (extra > 0) addF(`开局额外 +${extra} 名村民`);
      } else if (villRows.filter((r) => r.age >= 2 && /villagers in age/i.test(r.label ?? r.name ?? '')).length >= ageUpThreshold) {
        f4 += age === 2 ? 1.5 : 2.1; addF('每次升时代获得额外村民');
      } else if (villRows.filter((r) => /fre vill \+/i.test(r.label ?? r.name ?? '')).length >= (age === 2 ? 2 : 3)) {
        f4 += age === 2 ? 1.2 : 2.0; addF('每研究一项经济科技获得 1 名免费村民');
      }
    }
    const f4Checks: readonly [boolean, number, string][] = [
      [activeEffects.some((e) => e.kind === 'attr' && e.target === 'villager' && e.attr === 'cost'), 1.85, '村民食物造价随时代折价'],
      [activeEffects.some((e) => e.kind === 'attr' && e.attr === 'workRate' && e.target === 'unit:142'), 1.85, '城镇中心工作效率随时代提升'],
      [resIds.has(218), 1.9, '封建时代可额外建造第二座城镇中心'],
      [activeEffects.some((e) => e.kind === 'techTime' && ageUpTechIds.includes(e.tech ?? -1) && (e.v ?? 1) < 0.9), 1.85, '升时代速度显著加快'],
    ];
    for (const [ok, pts, label] of f4Checks) if (ok) { f4 += pts; addF(label); }
    const ageCostDisc = activeEffects.filter((e) => {
      if (e.kind !== 'techCost' || e.tech === undefined || !ageUpTechIds.includes(e.tech) || (e.v ?? 1) >= 1) return false;
      const cost = ctx.eco.techs[e.tech]?.cost;
      if (!cost) return false;
      if (e.res === -1) return Object.values(cost).some((v) => (v ?? 0) > 0);
      return typeof e.res === 'string' && Object.hasOwn(cost, e.res) && (cost[e.res as keyof typeof cost] ?? 0) > 0;
    });
    if (ageCostDisc.length) {
      const discountedAges = new Set(ageCostDisc.map((e) => e.tech)).size;
      const goldOnly = ageCostDisc.every((e) => e.res === 'Gold');
      f4 += goldOnly ? (discountedAges >= 2 ? 0.55 : 0.25) : (discountedAges >= 3 ? 1.1 : 0.7);
      addF('升时代资源费用折价');
    }
    const ageResBox = activeEcoRows.filter((r) => r.age >= 2 && !isPostTcEcoRow(r) && r.effects.some((e) => e.kind === 'res' && typeof e.res === 'number' && [0, 1, 2, 3].includes(e.res) && (e.v ?? 0) > 0));
    if (ageResBox.length >= ageUpThreshold) { f4 += age === 2 ? 0.95 : 1.25; addF('每次升时代获得额外资源箱'); }
    else {
      const startBonus91 = sumResV(activeEcoRows.filter((r) => r.age <= 1 && !isPostTcEcoRow(r)), [91, 92, 93, 94]);
      const sp = startBonus91 > 0 ? startBonus91 : sumResV(activeEcoRows.filter((r) => r.age <= 1 && isPostTcEcoRow(r)), [0, 1, 2, 3]);
      if (sp >= 50) { f4 += Math.min(0.6, sp / 180); addF(`开局额外起始资源（+${sp}）`); }
    }
    if (activeEffects.some((e) => e.kind === 'res' && e.res === 4 && (e.v ?? 0) >= 200)) { f4 += 1.05; addF('开局自带满人口上限，无需建造房屋'); }
    if (activeEffects.some((e) => e.kind === 'attr' && e.target === 'task:build' && (e.v ?? 1) > 1.1)) { f4 += 0.45; addF('建筑建造速度加成'); }
    if (c.en === 'Khmer') { f4 += 1.05; addF('升时代与解锁建筑免前置建筑要求'); }
    f4 = evalClamp(f4 + scoreExtraF4Bonuses(c.bon, age, addF), 0, 2.6);

    const popTech: VillagerPopTechInfo | null = findVillagerPopReductionTech(ctx, c.en, age, st);
    const popSpaceBonus = popTech ? (isNone ? 1.25 : 0.6) : 0;
    if (popTech) addF(`${popTech.zh}：村民与僧侣人口占用 −${popTech.reductionPct}%（帝王已研前提 ${popTech.costText}，200 人口约释放 11–13 人口空间）`);

    const f5 = evalClamp(scoreLandCostDiscounts(ctx, c, age, activeEcoRows, addF, goldState), 0, 1.8);

    // F6: Market fee, relics, unique eco infrastructure, Khmer X1, resource-generating units
    let f6 = 0;
    const hasB = (bid: number) => hasBuildingAtAge(ctx, bid, c.en, age);
    if (!isNone) {
      const uniqueMarket = Object.hasOwn(MARKET_DATA.uniqueFees, c.en) ? MARKET_DATA.uniqueFees[c.en] : undefined;
      if (Object.hasOwn(MARKET_DATA.civFees, c.en) && MARKET_DATA.civFees[c.en]) { f6 += 0.9; addF('市场特惠手续费（5%）'); }
      else if (uniqueMarket && (ctx.core.techById[uniqueMarket.tech]?.age ?? 99) <= age) { f6 += 0.3; addF('独特科技降低市场手续费'); }
      else if (marketHasGuilds(c.en) && (ctx.core.techById[MARKET_DATA.guilds.tech]?.age ?? 99) <= age) f6 += 0.15;
      if (age >= 3) {
        const hasFreeRelic = activeEcoRows.some((r) => /free relic/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234));
        if (c.en === 'Aztecs' || c.en === 'Burgundians') { f6 += 0.5; addF('圣物额外金流/食物收益'); }
        else if (hasFreeRelic) { f6 += 0.25; addF('首座强化教堂免费赠送圣物'); }
        else if (c.en === 'Hindustanis' && (ctx.core.techById[506]?.age ?? 99) <= age) f6 += 0.12;
      }
      if (hasB(1021)) { f6 += 0.9; addF('特色经济建筑「大商站」'); }
      if (hasB(1754)) { f6 += 0.3; addF('特色建筑「商队旅馆」'); }
    }
    if (hasB(1734)) { f6 += 1.45; addF('特色经济建筑「大庄园」'); }
    if (hasPasture) { f6 += 1.45; addF('特色经济建筑「牧场」'); }
    if (hasB(MULE_CART_ID)) {
      const hasMuleDisc = (Object.hasOwn(DAT.costDiscounts, c.en) ? (DAT.costDiscounts[c.en] ?? []) : []).some((d) => d.groups.some((g) => g.units.includes(MULE_CART_ID)));
      const hasStartMule = activeEcoRows.some((r) => /mule cart/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234));
      f6 += isNone ? 0.3 : 0.35;
      addF(hasMuleDisc ? '特色经济建筑「骡车」（移动资源点，造价 −25%）' : hasStartMule ? '特色经济建筑「骡车」（移动资源点，开局获赠骡车）' : '特色经济建筑「骡车」');
    }
    const hasFcEcoAura = hasB(1806) && activeEffects.some((e) => e.kind === 'res' && e.res === 33 && e.v === 9);
    if (hasFcEcoAura) { f6 += 0.75; addF('强化教堂周围村民采集效率光环'); }
    if (c.en === 'Khmer') { f6 += isNone ? 1.65 : 1.4; addF('免交付农田结构设施（农民无需回磨坊/TC 交粮）'); }
    if (Object.entries(ctx.generateResource.units).some(([uid, entry]) => {
      if (isNone && entry.resOut === 3) return false;
      const u = ctx.core.unitById[Number(uid)];
      return !!u && u.civs.includes(c.en) && trainingUnitAge(c.en, u.id, u.age) <= age && isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, entry.resMul, c.en, age);
    })) { f6 += 0.25; addF('战斗/特色单位具备产资源机制'); }
    f6 = evalClamp(f6, 0, 2.0);

    const noGoldResilience = isNone ? scoreEcoNoGoldResilience(ctx, c.en, age, activeEcoRows) : 0;
    const gaps = missingGatherIds.length
      ? [`缺${missingGatherIds.map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}（${applicableGather.length} 项通用采集科技缺 ${missingGatherIds.length} 项）`]
      : [];
    details.set(c.en, {
      raw: f1 + f2 + f3 + f4 + popSpaceBonus + f5 + f6 + noGoldResilience, gatherTotal: applicableGather.length,
      factors: factors.slice(0, 6), gaps, unmodeled: collectEcoUnmodeled(ctx, c.en, c.bon, age, resIds, hasFcEcoAura, popTech), activeEcoRows,
    });
  }

  const raws = [...details.values()].map((x) => x.raw).sort((a, b) => a - b);
  const p05 = evalQuantile(raws, 0.05), p95 = evalQuantile(raws, 0.95);
  const out: Record<string, EconomyAxisEvidence> = {};
  for (const c of ctx.civs) {
    const d = details.get(c.en)!, pct = evalRankPercentile(d.raw, raws);
    let score: number;
    if (isNone) {
      const qLo = Math.max(p05, age === 4 ? 2.25 : age === 3 ? 1.95 : 1.75), qHi = Math.max(p95, qLo + 2.2);
      const rawNorm = (d.raw - qLo) / (qHi - qLo);
      const qRatio = rawNorm <= 0 ? 0 : rawNorm <= 1 ? rawNorm : 1 + Math.min(0.22, (rawNorm - 1) * 0.42);
      score = evalRound1(evalClamp((age === 4 ? 1.35 : age === 3 ? 1.5 : 1.75) + (0.35 * pct + 0.65 * qRatio) * 7.2, 1.0, 10.0));
    } else {
      const qRatio = p95 > p05 ? evalClamp((d.raw - p05) / (p95 - p05), 0, 1.08) : 0.5;
      score = evalRound1(2.2 + (0.4 * pct + 0.6 * qRatio) * 7.0);
    }
    out[c.en] = {
      score, status: 'ok', gatherTotal: d.gatherTotal, factors: d.factors, gaps: d.gaps, unmodeled: d.unmodeled,
      ...(isNone ? { nonTradeGold: buildNonTradeGoldProfile(ctx, c.en, age, d.activeEcoRows) } : {}),
    };
  }
  return out;
}
