/**
 * Issue 1563 / Issue 1564 / Issue 1628 / Issue 1803: Multi-factor deduplicated Economy objective evaluation engine (F1-F6 + Khmer X1).
 * Intentionally named civEvaluationEco.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure domain module: zero React/UI or direct core JSON imports.
 */
import { buildingAge, earlyEcoGatherTechAge, militaryTechAge, trainingUnitAge } from './availabilityAge';
import {
  collectEcoUnmodeled,
  findVillagerPopReductionTech,
  scoreEcoNoGoldResilience,
  scoreExtraF2Bonuses,
  scoreExtraF4Bonuses,
  scoreLandCostDiscounts,
  type EcoEffectLike,
  type EcoRowLike,
  type VillagerPopTechInfo,
} from './civEvaluationEcoResilience';
import { buildNonTradeGoldProfile } from './civEvaluationNonTradeGold';
import {
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  type CivEvalContext,
  type EconomyAxisEvidence,
  type EvalAge,
  type GoldState,
} from './civEvaluationTypes';
import { DAT } from './datEffects';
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

export function evaluateEconomyAxis(ctx: CivEvalContext, age: EvalAge, goldState: GoldState = 'full'): Record<string, EconomyAxisEvidence> {
  const isNone = goldState === 'none';
  const gatherPool: readonly number[] = isNone ? GENERIC_GATHER_NO_GOLD_7 : GENERIC_GATHER_11;
  const auxPool: readonly number[] = isNone ? AUX_ECO_TECH_IDS_NO_GOLD : AUX_ECO_TECH_IDS;
  const genericBase = gatherModel(age, '');
  const activeTasks: readonly (readonly ['farm' | 'wood' | 'gold' | 'stone', string, number])[] = isNone
    ? ([['farm', '农田', 9.5], ['wood', '伐木', 9.0]] as const)
    : ([['farm', '农田', 9.5], ['wood', '伐木', 9.0], ['gold', '采金', 5.2], ['stone', '采石', 3.5]] as const);

  const details = new Map<string, CivEcoScoreDetail>();
  const civEcoTechs =
    (ctx.eco as unknown as { civEcoTechs?: Record<string, { civ: string; age: number; en?: string; effects?: readonly EcoEffectLike[] }> }).civEcoTechs ?? {};
  const ageAuxTechs = auxPool.filter((id) => (ctx.core.techById[id]?.age ?? 99) <= age);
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
    const applicableGather = gatherPool.filter((id) => {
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

    // F2: Net rates against the same-age generic full-tech model, plus carry, speed, and data-weighted civEcoTechs
    const gModel = gatherModel(age, c.en);
    let f2 = 0;
    const netRateParts: string[] = [];
    for (const [task, zh, weight] of activeTasks) {
      const netRatio = gModel.rate[task] / genericBase.rate[task] - 1;
      if (netRatio > 0.0005) {
        f2 += netRatio * weight;
        netRateParts.push(`${zh} +${(netRatio * 100).toFixed(1)}%`);
      }
    }
    if (netRateParts.length > 0) addF(`同代满科技净采集速率：${netRateParts.join('、')}`);

    for (const [tid, t] of Object.entries(civEcoTechs)) {
      if (t.civ === c.en && t.age <= age) {
        let techRateGain = 0;
        for (const e of t.effects ?? []) {
          if (e.kind !== 'attr' || e.attr !== 'workRate' || e.op !== 'mul' || (e.v ?? 1) <= 1) continue;
          const pctGain = (e.v ?? 1) - 1;
          if (e.target === 'task:farm') techRateGain += pctGain * 9.5;
          else if (e.target === 'task:wood') techRateGain += pctGain * 9.0;
          else if (!isNone && e.target === 'task:gold') techRateGain += pctGain * 5.2;
          else if (!isNone && e.target === 'task:stone') techRateGain += pctGain * 3.5;
        }
        if (techRateGain > 0) {
          f2 += techRateGain;
          addF(`文明采集独科「${ctx.core.techById[Number(tid)]?.zh ?? t.en ?? tid}」`);
        }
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
          } else if (e.target === 'task:sheep') {
            f2 += Math.min(0.65, ((e.v ?? 1) - 1) * 2.2);
            addF(`牧羊采集速率 +${Math.round(((e.v ?? 1) - 1) * 100)}%`);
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
    if (!isNone && resIds.has(276)) {
      f2 += 0.65;
      const goldDropPct = activeEcoRows.flatMap((r) => r.effects).find((e) => e.kind === 'res' && e.res === 276 && typeof e.v === 'number')?.v ?? 10;
      addF(`村民存放黄金额外 +${Math.round(goldDropPct)}%`);
    }
    if (resIds.has(215)) {
      f2 += 0.5;
      addF('采果额外存放食物加成');
    }
    f2 += scoreExtraF2Bonuses(activeEcoRows, resIds, age, addF, goldState);
    f2 = evalClamp(f2, 0, 2.6);

    // F3: Free, early, and discounted techs (deduplicates freeIds from techCost, strictly age-gated)
    let f3 = 0;
    const freeIds = new Set<number>((GARRISON_TECH_DATA.civs[c.en]?.free ?? []).filter((id) => {
      const t = ctx.core.techById[id];
      return !!t && militaryTechAge(c.en, id, t.age) <= age;
    }));
    const freeEco = [...freeIds].filter((id) => gatherPool.includes(id) || (isNone ? id === 12 : [12, 15, 48].includes(id)));
    const freeUtil = [...freeIds].filter((id) => [8, 280, 315].includes(id));
    const freeMil = [...freeIds].filter(
      (id) => !freeEco.includes(id) && !freeUtil.includes(id) && !(isNone && (MINING_GATHER_TECH_IDS.has(id) || id === 15 || id === 17 || id === 48)),
    );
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
      gatherPool.some((id) => {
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
          if (isNone && (MINING_GATHER_TECH_IDS.has(e.tech) || e.tech === 15 || e.tech === 17 || e.tech === 48)) continue;
          const tt = ctx.core.techById[e.tech];
          const isStdGather = gatherPool.includes(e.tech);
          if (tt) {
            const effTechAge = isStdGather ? earlyEcoGatherTechAge(tt, c.en, true) : militaryTechAge(c.en, tt.id, tt.age);
            if (effTechAge > age) continue;
          }
          if ((e.op === 'set' && (e.v ?? 1) === 0) || (e.op === 'mul' && (e.v ?? 1) < 0.99)) {
            if (isStdGather || (isNone ? e.tech === 12 : [12, 15, 48].includes(e.tech))) discEco.add(e.tech);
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
    if (!isNone && resIds.has(269)) {
      f3 += age === 2 ? 0.3 : age === 3 ? 0.45 : 0.55;
      addF('研究科技返还一次性黄金');
    }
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
    if (c.en === 'Khmer') {
      f4 += 1.05;
      addF('升时代与解锁建筑免前置建筑要求');
    }
    f4 += scoreExtraF4Bonuses(c.bon, age, addF);
    f4 = evalClamp(f4, 0, 2.6);

    const popTech: VillagerPopTechInfo | null = findVillagerPopReductionTech(ctx, c.en, age, st);
    let popSpaceBonus = 0;
    if (popTech) {
      popSpaceBonus = isNone ? 1.25 : 0.6;
      addF(`${popTech.zh}：村民与僧侣人口占用 −${popTech.reductionPct}%（帝王已研前提 ${popTech.costText}，200 人口约释放 11–13 人口空间）`);
    }

    // F5: Land unit & building cost discounts (age-tiered, excluding Villager 83, mule carts, Dock ships, and water buildings)
    const f5 = evalClamp(scoreLandCostDiscounts(ctx, c, age, activeEcoRows, addF, goldState), 0, 1.8);

    // F6: Market fee, relics, unique eco infrastructure, Khmer X1 farm structure, resource-generating units
    let f6 = 0;
    const hasEcoBuilding = (bid: number): boolean => {
      const b = ctx.core.buildingById[bid];
      return !!b && b.civs.includes(c.en) && buildingAge(b, c.en, ctx.trees) <= age;
    };
    if (!isNone) {
      const uniqueMarket = MARKET_DATA.uniqueFees[c.en];
      if (MARKET_DATA.civFees[c.en]) {
        f6 += 0.9;
        addF('市场特惠手续费（5%）');
      } else if (uniqueMarket && (ctx.core.techById[uniqueMarket.tech]?.age ?? 99) <= age) {
        f6 += 0.3;
        addF('独特科技降低市场手续费');
      } else if (marketHasGuilds(c.en) && (ctx.core.techById[MARKET_DATA.guilds.tech]?.age ?? 99) <= age) {
        f6 += 0.15;
      }
      if (age >= 3) {
        const hasFreeRelic = activeEcoRows.some((r) => /free relic/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234));
        if (c.en === 'Aztecs' || c.en === 'Burgundians') {
          f6 += 0.5;
          addF('圣物额外金流/食物收益');
        } else if (hasFreeRelic) {
          f6 += 0.25;
          addF('首座强化教堂免费赠送圣物');
        } else if (c.en === 'Hindustanis' && (ctx.core.techById[506]?.age ?? 99) <= age) {
          f6 += 0.12;
        }
      }
      if (hasEcoBuilding(1021)) {
        f6 += 0.9;
        addF('特色经济建筑「大商站」');
      }
      if (hasEcoBuilding(1754)) {
        f6 += 0.3;
        addF('特色建筑「商队旅馆」');
      }
    }
    if (hasEcoBuilding(1734)) {
      f6 += 1.45;
      addF('特色经济建筑「大庄园」');
    }
    if (hasPasture) {
      f6 += 1.45;
      addF('特色经济建筑「牧场」');
    }
    if (hasEcoBuilding(MULE_CART_ID)) {
      const hasMuleDisc = (DAT.costDiscounts[c.en] ?? []).some((d) => d.groups.some((g) => g.units.includes(MULE_CART_ID)));
      const hasStartMule = activeEcoRows.some((r) => /mule cart/i.test(r.label ?? r.name ?? '') && r.effects.some((e) => e.kind === 'res' && e.res === 234));
      f6 += isNone ? 0.3 : 0.35;
      addF(
        hasMuleDisc
          ? '特色经济建筑「骡车」（移动资源点，造价 −25%）'
          : hasStartMule
            ? '特色经济建筑「骡车」（移动资源点，开局获赠骡车）'
            : '特色经济建筑「骡车」',
      );
    }
    const hasFcEcoAura = hasEcoBuilding(1806) && activeEcoRows.some((r) => r.effects.some((e) => e.kind === 'res' && e.res === 33 && e.v === 9));
    if (hasFcEcoAura) {
      f6 += 0.75;
      addF('强化教堂周围村民采集效率光环');
    }
    if (c.en === 'Khmer') {
      f6 += isNone ? 1.65 : 1.4;
      addF('免交付农田结构设施（农民无需回磨坊/TC 交粮）');
    }
    const hasGenUnit = Object.entries(ctx.generateResource.units).some(([uid, entry]) => {
      if (isNone && entry.resOut === 3) return false;
      const u = ctx.core.unitById[Number(uid)];
      return !!u && u.civs.includes(c.en) && trainingUnitAge(c.en, u.id, u.age) <= age;
    });
    if (hasGenUnit) {
      f6 += 0.25;
      addF('战斗/特色单位具备产资源机制');
    }
    f6 = evalClamp(f6, 0, 2.0);

    const noGoldResilience = isNone ? scoreEcoNoGoldResilience(ctx, c.en, age, activeEcoRows) : 0;
    const gaps = missingGatherIds.length
      ? [`缺${missingGatherIds.map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}（${applicableGather.length} 项通用采集科技缺 ${missingGatherIds.length} 项）`]
      : [];

    details.set(c.en, {
      raw: f1 + f2 + f3 + f4 + popSpaceBonus + f5 + f6 + noGoldResilience,
      gatherTotal: applicableGather.length,
      factors: factors.slice(0, 6),
      gaps,
      unmodeled: collectEcoUnmodeled(ctx, c.en, c.bon, age, resIds, hasFcEcoAura, popTech),
      activeEcoRows,
    });
  }

  const raws = [...details.values()].map((x) => x.raw).sort((a, b) => a - b);
  const p05 = evalQuantile(raws, 0.05);
  const p95 = evalQuantile(raws, 0.95);
  const out: Record<string, EconomyAxisEvidence> = {};
  for (const c of ctx.civs) {
    const d = details.get(c.en)!;
    const pct = evalRankPercentile(d.raw, raws);
    const score = isNone
      ? (() => {
          const baseFloor = age === 4 ? 1.35 : age === 3 ? 1.5 : 1.75;
          const qLo = Math.max(p05, age === 4 ? 2.25 : age === 3 ? 1.95 : 1.75);
          const qHi = Math.max(p95, qLo + 2.2);
          const rawNorm = (d.raw - qLo) / (qHi - qLo);
          const qRatio = rawNorm <= 0 ? 0 : rawNorm <= 1 ? rawNorm : 1 + Math.min(0.22, (rawNorm - 1) * 0.42);
          return evalRound1(evalClamp(baseFloor + (0.35 * pct + 0.65 * qRatio) * 7.2, 1.0, 10.0));
        })()
      : (() => {
          const qRatio = p95 > p05 ? evalClamp((d.raw - p05) / (p95 - p05), 0, 1.08) : 0.5;
          return evalRound1(2.2 + (0.4 * pct + 0.6 * qRatio) * 7.0);
        })();
    out[c.en] = {
      score,
      status: 'ok',
      gatherTotal: d.gatherTotal,
      factors: d.factors,
      gaps: d.gaps,
      unmodeled: d.unmodeled,
      ...(isNone ? { nonTradeGold: buildNonTradeGoldProfile(ctx, c.en, age, d.activeEcoRows) } : {}),
    };
  }
  return out;
}
