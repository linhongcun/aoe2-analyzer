/**
 * Issue 1563 / Issue 1564: Multi-factor deduplicated Economy objective evaluation engine (F1-F6 + Khmer X1).
 * Intentionally named civEvaluationEco.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure domain module: zero React/UI or direct core JSON imports.
 */
import { buildingAge, earlyEcoGatherTechAge, militaryTechAge, trainingUnitAge } from './availabilityAge';
import { buildNonTradeGoldProfile } from './civEvaluationNonTradeGold';
import { evalClamp, evalRound1, type CivEvalContext, type EconomyAxisEvidence, type EvalAge, type GoldState } from './civEvaluationTypes';
import { DAT } from './datEffects';
import type { CivEcoRow } from './ecoTypes';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { MARKET_DATA, marketHasGuilds } from './market';
import { defaultGatherEcoTechIds, gatherModel } from './realCost';
import { civStatus } from './simulator';

export const GENERIC_GATHER_11: readonly number[] = [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279];
const FARM_TECH_IDS = new Set([13, 14]);
const AUX_ECO_TECH_IDS = [12, 15, 17, 48] as const;
const MAYAN_LONGEVITY_RES = new Set([47, 79, 189, 190, 216, 219, 268, 296]);

type EcoEffectLike = Omit<CivEcoRow['effects'][number], 'res'> & { res?: number | string };
type EcoRowLike = { age: number; source?: string; label?: string; name?: string; effects: readonly EcoEffectLike[] };

/** Word-boundary regex preserves Bohemians/Malians "buildings" rows while filtering Game-Start rows. */
export function isGsEcoRow(r: Pick<EcoRowLike, 'label' | 'name'>): boolean {
  return /\bGS\b/i.test(r.label ?? r.name ?? '');
}

export function isPostTcEcoRow(r: Pick<EcoRowLike, 'label' | 'name'>): boolean {
  return /\bPost-TC\b/i.test(r.label ?? r.name ?? '');
}

/** Exact res=234 villager attribution: excludes Armenians relic, Georgians mule cart, Gurjaras bushes, Huns horse. */
export function isExtraVillagerEcoRow(r: EcoRowLike): boolean {
  if (isGsEcoRow(r) || r.source === 'team') return false;
  const label = r.label ?? r.name ?? '';
  return r.effects.some((e) => e.kind === 'res' && e.res === 234) && /villager|\bvill\b/i.test(label);
}

interface CivEcoScoreDetail {
  raw: number;
  gatherTotal: number;
  factors: string[];
  gaps: string[];
  unmodeled: string[];
  activeEcoRows: EcoRowLike[];
}

function tierAtAge(tiers: Readonly<Record<string, number | undefined>>, age: EvalAge): number {
  for (let a = age; a >= 1; a--) {
    const v = tiers[String(a)];
    if (v !== undefined) return v;
  }
  return 1;
}

export function evaluateEconomyAxis(ctx: CivEvalContext, age: EvalAge, goldState: GoldState = 'full'): Record<string, EconomyAxisEvidence> {
  const details = new Map<string, CivEcoScoreDetail>();
  const civEcoTechs = (ctx.eco as unknown as { civEcoTechs?: Record<string, { civ: string; age: number; en?: string }> }).civEcoTechs ?? {};
  const ageAuxTechs = AUX_ECO_TECH_IDS.filter((id) => (ctx.core.techById[id]?.age ?? 99) <= age);
  const ageUpThreshold = Math.min(2, age - 1);
  const ageUpTechIds = age === 2 ? [101] : age === 3 ? [101, 102] : [101, 102, 103];

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const ecoRows = ((ctx.eco.civEco[c.en] ?? []) as EcoRowLike[]).filter((r) => !isGsEcoRow(r));
    const activeEcoRows = ecoRows.filter((r) => r.source !== 'team' && r.age <= age);
    const factors: string[] = [];
    const addF = (s: string) => {
      if (s && !factors.includes(s)) factors.push(s);
    };

    // F1: Generic gather tech completeness (age-gated via earlyEcoGatherTechAge so Burgundians ownedCount <= gatherTotal)
    const bPasture = ctx.core.buildingById[1889];
    const hasPasture = !!bPasture && bPasture.civs.includes(c.en) && buildingAge(bPasture, c.en, ctx.trees) <= age;
    const owned11 = defaultGatherEcoTechIds(age, c.en);
    const applicableGather = GENERIC_GATHER_11.filter((id) => {
      if (hasPasture && FARM_TECH_IDS.has(id)) return false;
      const t = ctx.core.techById[id];
      return !!t && earlyEcoGatherTechAge(t, c.en, true) <= age;
    });
    const earlyExtraCount = applicableGather.filter((id) => {
      const t = ctx.core.techById[id];
      return !!t && t.age > age && earlyEcoGatherTechAge(t, c.en, true) <= age;
    }).length;
    const ownedCount = applicableGather.filter((id) => owned11.has(id)).length;
    const missingGatherIds = applicableGather.filter((id) => !owned11.has(id));
    const auxCount = ageAuxTechs.filter((id) => st['t' + id] === 1).length;
    const f1 = (ownedCount / Math.max(1, applicableGather.length)) * 1.25 + (ageAuxTechs.length > 0 ? (auxCount / ageAuxTechs.length) * 0.35 : 0);
    addF(
      hasPasture
        ? `通用采集科技持有 ${ownedCount}/${applicableGather.length}（牧场替代农田，不计重犁与马轭）`
        : earlyExtraCount > 0
          ? `通用采集科技持有 ${ownedCount}/${applicableGather.length}（含提前一时代解锁 +${earlyExtraCount} 项）`
          : `通用采集科技持有 ${ownedCount}/${applicableGather.length}`,
    );

    // F2: Gather rates, carry, speed, and civEcoTechs (currently exact match: Hindustanis 506 Grand Trunk Road)
    const gModel = gatherModel(age, c.en);
    const base = gatherModel(age, '', { techIds: owned11 });
    let f2 =
      Math.max(0, gModel.rate.farm / base.rate.farm - 1) * 9.5 +
      Math.max(0, gModel.rate.wood / base.rate.wood - 1) * 9.0 +
      Math.max(0, gModel.rate.gold / base.rate.gold - 1) * 5.2 +
      Math.max(0, gModel.rate.stone / base.rate.stone - 1) * 3.5;
    for (const item of gModel.applied) addF(`已核源采集加成：${item.label}`);
    for (const [tid, t] of Object.entries(civEcoTechs)) {
      if (t.civ === c.en && t.age <= age) {
        f2 += 1.25;
        addF(`文明采集独科「${ctx.core.techById[Number(tid)]?.zh ?? t.en ?? tid}」`);
      }
    }
    let addedCarry = false;
    let addedSpd = false;
    for (const r of activeEcoRows) {
      for (const e of r.effects) {
        if (e.kind === 'attr' && e.target === 'class:4' && e.attr === 'carry' && e.op === 'add' && (e.v ?? 0) > 0 && !addedCarry) {
          addedCarry = true;
          f2 += Math.min(1.5, (e.v ?? 0) * 0.48);
          addF(`村民资源携带量 +${e.v}`);
        }
        if (
          e.kind === 'attr' &&
          e.target === 'class:4' &&
          e.attr === 'speed' &&
          e.op === 'mul' &&
          (e.v ?? 1) > 1.05 &&
          !addedSpd &&
          !gModel.applied.some((a) => a.label.includes('移速'))
        ) {
          addedSpd = true;
          f2 += Math.min(0.95, ((e.v ?? 1) - 1) * 5.5);
          addF(`村民移速 +${Math.round(((e.v ?? 1) - 1) * 100)}%`);
        }
        if (e.kind === 'attr' && e.attr === 'workRate' && e.op === 'mul' && (e.v ?? 1) > 1.01) {
          if (e.target === 'task:hunt') {
            f2 += 0.95;
            addF('狩猎效率加成');
          } else if (e.target === 'task:berries') {
            f2 += 0.55;
            addF('采果效率加成');
          }
        }
      }
    }
    const resIds = new Set<number>(
      activeEcoRows
        .flatMap((r) => r.effects)
        .filter((e): e is EcoEffectLike & { res: number } => e.kind === 'res' && typeof e.res === 'number')
        .map((e) => e.res),
    );
    if (resIds.has(299)) {
      f2 += 0.55;
      addF('食物采集额外收益');
    }
    if (resIds.has(276)) {
      f2 += 0.65;
      const goldDropPct = activeEcoRows.flatMap((r) => r.effects).find((e) => e.kind === 'res' && e.res === 276 && typeof e.v === 'number')?.v ?? 10;
      addF(`村民存放黄金额外 +${Math.round(goldDropPct)}%`);
    }
    if (resIds.has(215)) {
      f2 += 0.5;
      addF('采果额外存放食物加成');
    }
    f2 = evalClamp(f2, 0, 2.6);

    // F3: Free, early, and discounted techs (deduplicates freeIds from techCost, strictly age-gated)
    let f3 = 0;
    const freeIds = new Set<number>(
      (GARRISON_TECH_DATA.civs[c.en]?.free ?? []).filter((id) => {
        const t = ctx.core.techById[id];
        return !!t && militaryTechAge(c.en, id, t.age) <= age;
      }),
    );
    const freeEco = [...freeIds].filter((id) => GENERIC_GATHER_11.includes(id) || [12, 15, 48].includes(id));
    const freeUtil = [...freeIds].filter((id) => [8, 280, 315].includes(id));
    const freeMil = [...freeIds].filter((id) => !freeEco.includes(id) && !freeUtil.includes(id));
    if (freeEco.length) {
      if (freeEco.includes(213) && freeEco.includes(249)) f3 += 2.45;
      else if (freeEco.includes(202) && freeEco.includes(203)) f3 += 1.55;
      else if (freeEco.includes(14) && freeEco.includes(13)) f3 += 1.35;
      else if (freeEco.includes(55) && freeEco.includes(182)) f3 += 1.25;
      else if (freeEco.includes(213)) f3 += 1.65;
      else if (freeEco.includes(202)) f3 += 1.05;
      else if (freeEco.includes(14)) f3 += 0.95;
      else if (freeEco.includes(55)) f3 += 0.85;
      else f3 += Math.min(0.85, freeEco.length * 0.35);
      addF(
        `免费经济科技：${freeEco
          .slice(0, 4)
          .map((id) => ctx.core.techById[id]?.zh ?? String(id))
          .join('、')}`,
      );
    }
    if (freeUtil.length) f3 += Math.min(0.45, freeUtil.length * 0.2);
    if (freeMil.length) f3 += Math.min(0.5, freeMil.length * 0.14);
    if (
      GENERIC_GATHER_11.some((id) => {
        const t = ctx.core.techById[id];
        return t && owned11.has(id) && earlyEcoGatherTechAge(t, c.en, true) < t.age;
      })
    ) {
      f3 += 1.85;
      addF('通用经济科技提前一时代解锁');
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 85 && (e.v ?? 1) < 1))) {
      f3 += 1.35;
      addF('全科技费用随时代折价');
    }
    const discEco = new Set<number>();
    const discOther = new Set<number>();
    for (const r of activeEcoRows) {
      for (const e of r.effects) {
        if (e.kind === 'techCost' && e.tech !== undefined && ![101, 102, 103].includes(e.tech) && !freeIds.has(e.tech)) {
          const tt = ctx.core.techById[e.tech];
          const isStdGather = GENERIC_GATHER_11.includes(e.tech);
          if (tt) {
            const effTechAge = isStdGather ? earlyEcoGatherTechAge(tt, c.en, true) : militaryTechAge(c.en, tt.id, tt.age);
            if (effTechAge > age) continue;
          }
          if ((e.op === 'set' && (e.v ?? 1) === 0) || (e.op === 'mul' && (e.v ?? 1) < 0.99)) {
            if (isStdGather || [12, 15, 48].includes(e.tech)) discEco.add(e.tech);
            else discOther.add(e.tech);
          }
        }
      }
    }
    if (discEco.size > 0) {
      f3 += Math.min(1.1, 0.35 + discEco.size * 0.08);
      addF(`经济科技费用折扣（${discEco.size} 项）`);
    }
    if (discOther.size >= 3) f3 += Math.min(0.45, discOther.size * 0.04);
    f3 = evalClamp(f3, 0, 2.6);

    // F4: Villagers, TC pace, age-up pace, and deduplicated starting/age-up resource boxes
    let f4 = 0;
    const villRows = activeEcoRows.filter((r) => isExtraVillagerEcoRow(r));
    if (villRows.length > 0) {
      const startRow = villRows.find((r) => r.age === 1 && /start w\/ (\d+) villager/i.test(r.label ?? r.name ?? ''));
      if (startRow) {
        const m = (startRow.label ?? startRow.name ?? '').match(/start w\/ (\d+) villager/i);
        const extra = Math.max(0, Number(m?.[1] ?? 3) - 3);
        f4 += extra >= 3 ? 1.95 : extra >= 1 ? 1.35 : 0;
        if (extra > 0) addF(`开局额外 +${extra} 名村民`);
      } else {
        const ageUpVill = villRows.filter((r) => r.age >= 2 && /villagers in age/i.test(r.label ?? r.name ?? ''));
        const techVill = villRows.filter((r) => /fre vill \+/i.test(r.label ?? r.name ?? ''));
        if (ageUpVill.length >= ageUpThreshold) {
          f4 += age === 2 ? 1.5 : 2.1;
          addF('每次升时代获得额外村民');
        } else if (techVill.length >= (age === 2 ? 2 : 3)) {
          f4 += age === 2 ? 1.2 : 2.0;
          addF('每研究一项经济科技获得 1 名免费村民');
        }
      }
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'attr' && e.target === 'villager' && e.attr === 'cost'))) {
      f4 += 1.85;
      addF('村民食物造价随时代折价');
    }
    if (activeEcoRows.flatMap((r) => r.effects).some((e) => e.kind === 'attr' && e.attr === 'workRate' && e.target === 'unit:142')) {
      f4 += 1.85;
      addF('城镇中心工作效率随时代提升');
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 218))) {
      f4 += 1.9;
      addF('封建时代可额外建造第二座城镇中心');
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'techTime' && ageUpTechIds.includes(e.tech ?? -1) && (e.v ?? 1) < 0.9))) {
      f4 += 1.85;
      addF('升时代速度显著加快');
    }
    const ageCostDisc = activeEcoRows.flatMap((r) => r.effects).filter((e) => e.kind === 'techCost' && ageUpTechIds.includes(e.tech ?? -1) && (e.v ?? 1) < 1);
    if (ageCostDisc.length) {
      const uniqueAges = new Set(ageCostDisc.map((e) => e.tech)).size;
      f4 += uniqueAges >= 3 ? (ageCostDisc.every((e) => e.res === 'Gold') ? 0.55 : 1.1) : 0.7;
      addF('升时代资源费用折价');
    }
    const ageResBox = activeEcoRows.filter(
      (r) =>
        r.age >= 2 &&
        !isPostTcEcoRow(r) &&
        r.effects.some((e) => e.kind === 'res' && typeof e.res === 'number' && [0, 1, 2, 3].includes(e.res) && (e.v ?? 0) > 0),
    );
    if (ageResBox.length >= ageUpThreshold) {
      f4 += age === 2 ? 0.95 : 1.25;
      addF('每次升时代获得额外资源箱');
    } else {
      const startBonus91 = activeEcoRows
        .filter((r) => r.age <= 1 && !isPostTcEcoRow(r))
        .flatMap((r) => r.effects)
        .filter((e) => e.kind === 'res' && typeof e.res === 'number' && [91, 92, 93, 94].includes(e.res) && (e.v ?? 0) > 0)
        .reduce((a, e) => a + (e.v ?? 0), 0);
      const startPostTc =
        startBonus91 > 0
          ? 0
          : activeEcoRows
              .filter((r) => r.age <= 1 && isPostTcEcoRow(r))
              .flatMap((r) => r.effects)
              .filter((e) => e.kind === 'res' && typeof e.res === 'number' && [0, 1, 2, 3].includes(e.res) && (e.v ?? 0) > 0)
              .reduce((a, e) => a + (e.v ?? 0), 0);
      const sp = startBonus91 + startPostTc;
      if (sp >= 50) {
        f4 += Math.min(0.6, sp / 180);
        addF(`开局额外起始资源（+${sp}）`);
      }
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 4 && (e.v ?? 0) >= 200))) {
      f4 += 1.05;
      addF('开局自带满人口上限，无需建造房屋');
    }
    if (activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'attr' && e.target === 'task:build' && (e.v ?? 1) > 1.1))) {
      f4 += 0.45;
      addF('建筑建造速度加成');
    }
    if (c.en === 'Bengalis') f4 += 0.3;
    if (c.en === 'Khmer') {
      f4 += 1.05;
      addF('升时代与解锁建筑免前置建筑要求');
    }
    f4 = evalClamp(f4, 0, 2.6);

    // F5: Land unit & building cost discounts (age-tiered, excluding Villager 83 and Dock ships b===45)
    let f5 = 0;
    for (const d of DAT.costDiscounts[c.en] ?? []) {
      const landUnits = new Set<number>();
      let bestDrop = 0;
      let isGoldOnly = false;
      let isWoodOrFoodOnly = false;
      for (const g of d.groups) {
        const drop = Math.max(0, 1 - tierAtAge(g.tiers, age));
        if (drop > bestDrop) bestDrop = drop;
        for (const uid of g.units) {
          if (uid === 83) continue;
          const u = ctx.core.unitById[uid];
          const b = ctx.core.buildingById[uid];
          if (uid === 50 || uid === 109) {
            landUnits.add(uid);
          } else if (b && buildingAge(b, c.en, ctx.trees) <= age) {
            landUnits.add(uid);
          } else if (u && u.b !== 45 && u.id !== 13 && trainingUnitAge(c.en, u.id, u.age) <= age) {
            landUnits.add(uid);
          }
        }
        if (g.res.length === 1 && g.res[0] === 'Gold') isGoldOnly = true;
        if (g.res.length === 1 && (g.res[0] === 'Wood' || g.res[0] === 'Food')) isWoodOrFoodOnly = true;
      }
      if (!landUnits.size || bestDrop <= 0.01) continue;
      if (landUnits.size >= 50) f5 += Math.min(1.4, bestDrop * (isGoldOnly ? 5.2 : isWoodOrFoodOnly ? 3.8 : 4.5));
      else if (landUnits.size >= 10) f5 += Math.min(1.1, bestDrop * 3.8);
      else if (landUnits.has(109)) f5 += c.en === 'Britons' ? 0.95 : 0.55;
      else if (landUnits.has(50) || c.en === 'Teutons') f5 += 1.35;
      else if (c.en === 'Japanese') f5 += 0.85;
      else if (c.en === 'Mayans') f5 += 1.0;
      else f5 += Math.min(0.6, bestDrop * 2.0);
      const bonText = typeof d.idx === 'number' ? c.bon[d.idx] : undefined;
      addF(bonText ? `造价折扣：${bonText}` : `造价折扣（最高 -${Math.round(bestDrop * 100)}%）`);
    }
    const bldgFlat = activeEcoRows.flatMap((r) => r.effects).filter((e) => e.kind === 'attr' && e.attr === 'woodCost' && e.op === 'add' && (e.v ?? 0) < 0);
    if (bldgFlat.length > 0 && f5 < 0.8) {
      f5 += Math.min(0.8, 0.3 + Math.min(5, bldgFlat.length) * 0.1);
      addF('建筑木材固定折价');
    }
    if (c.en === 'Poles') {
      f5 += 0.65;
      addF('采石额外返还黄金');
    }
    f5 = evalClamp(f5, 0, 1.8);

    // F6: Market fee, relics, unique eco infrastructure, Khmer X1 farm structure, resource-generating units
    let f6 = 0;
    const uniqueMarket = MARKET_DATA.uniqueFees[c.en];
    if (MARKET_DATA.civFees[c.en]) {
      f6 += 0.9;
      addF('市场特惠手续费（5%）');
    } else if (uniqueMarket && (ctx.core.techById[uniqueMarket.tech]?.age ?? 99) <= age) {
      f6 += 0.55;
      addF('独特科技降低市场手续费');
    } else if (marketHasGuilds(c.en) && (ctx.core.techById[MARKET_DATA.guilds.tech]?.age ?? 99) <= age) {
      f6 += 0.15;
    }
    if (age >= 3) {
      if (c.en === 'Aztecs' || c.en === 'Burgundians') {
        f6 += 0.5;
        addF('圣物额外金流/食物收益');
      } else if (c.en === 'Armenians') {
        f6 += 0.45;
        addF('首座强化教堂免费赠送圣物');
      } else if (c.en === 'Hindustanis' && (ctx.core.techById[506]?.age ?? 99) <= age) {
        f6 += 0.25;
      }
    }
    const hasEcoBuilding = (bid: number): boolean => {
      const b = ctx.core.buildingById[bid];
      return !!b && b.civs.includes(c.en) && buildingAge(b, c.en, ctx.trees) <= age;
    };
    if (hasEcoBuilding(1734)) {
      f6 += 1.45;
      addF('特色经济建筑「大庄园」');
    }
    if (hasPasture) {
      f6 += 1.45;
      addF('特色经济建筑「牧场」');
    }
    if (hasEcoBuilding(1021)) {
      f6 += 0.9;
      addF('特色经济建筑「大商站」');
    }
    if (hasEcoBuilding(1754)) {
      f6 += 0.3;
      addF('特色建筑「商队旅馆」');
    }
    if (hasEcoBuilding(1808)) {
      f6 += 0.5;
      addF('特色经济建筑「骡车」');
    }
    if (c.en === 'Khmer') {
      f6 += 1.4;
      addF('免交付农田结构设施（农民无需回磨坊/TC 交粮）');
    }
    if (
      Object.keys(ctx.generateResource.units).some((uid) => {
        const u = ctx.core.unitById[Number(uid)];
        return !!u && u.civs.includes(c.en) && trainingUnitAge(c.en, u.id, u.age) <= age;
      })
    ) {
      f6 += 0.25;
      addF('战斗/特色单位具备产资源机制');
    }
    f6 = evalClamp(f6, 0, 2.0);

    const gaps = missingGatherIds.length
      ? [
          `缺${missingGatherIds.map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}（${applicableGather.length} 项通用采集科技缺 ${missingGatherIds.length} 项）`,
        ]
      : [];

    const unmodeled: string[] = [];
    const addUnm = (s: string) => {
      if (s && !unmodeled.includes(s)) unmodeled.push(s);
    };
    if (c.en === 'Khmer') addUnm('免交付农田精确采集率曲线未在真实采集模型中量化；房屋可驻扎 5 名村民');
    if (c.en === 'Mayans' && [...resIds].some((id) => MAYAN_LONGEVITY_RES.has(id))) {
      addUnm('资源持续时间 +15%（储量延长与采集速率修正成对出现，未压入单标量）');
    }
    if (c.en === 'Burgundians') {
      const hasVineyards = (ctx.core.techById[754]?.age ?? 99) <= age;
      const hasFlemish = (ctx.core.techById[755]?.age ?? 99) <= age;
      if (hasVineyards && hasFlemish) addUnm('勃艮第葡萄园农田持续产金及弗拉芒革命一次性全村民转化未折算为单标量');
      else if (hasVineyards) addUnm('勃艮第葡萄园农田持续产金未折算为单标量');
    }
    if (c.en === 'Poles') addUnm('大庄园周围农田立即结算 8% 食物爆发曲线未折算为单标量');
    if (c.en === 'Gurjaras' || resIds.has(254)) addUnm('磨坊驻扎羊/牛持续产食与开局 2 果丛未折算为单标量');
    if (resIds.has(267)) addUnm('采浆果同时附带木材收益未压入单标量');
    if (resIds.has(502)) addUnm('伐木同时附带食物收益未压入单标量');
    if (resIds.has(298)) addUnm('羊/猎物/渔船额外产金未压入单标量');
    if (resIds.has(69)) addUnm('农田食物储量延长未压入单标量');
    if (resIds.has(292)) addUnm('动物尸体不腐烂未压入单标量');
    if (c.en === 'Tatars' && resIds.has(216)) addUnm('牧羊食物储量延长与采集速率成对修正未压入单标量');

    details.set(c.en, {
      raw: f1 + f2 + f3 + f4 + f5 + f6,
      gatherTotal: applicableGather.length,
      factors: factors.slice(0, 6),
      gaps,
      unmodeled: unmodeled.slice(0, 3),
      activeEcoRows,
    });
  }

  const raws = [...details.values()].map((x) => x.raw);
  const minR = Math.min(...raws);
  const maxR = Math.max(...raws);
  const out: Record<string, EconomyAxisEvidence> = {};
  for (const c of ctx.civs) {
    const d = details.get(c.en)!;
    const score = evalRound1(2.0 + ((d.raw - minR) / Math.max(0.1, maxR - minR)) * 7.6);
    out[c.en] = {
      score,
      status: 'ok',
      gatherTotal: d.gatherTotal,
      factors: d.factors,
      gaps: d.gaps,
      unmodeled: d.unmodeled,
      ...(goldState === 'none' ? { nonTradeGold: buildNonTradeGoldProfile(ctx, c.en, age, d.activeEcoRows) } : {}),
    };
  }
  return out;
}
