/**
 * Issue 1565: Naval axis 6 — Water Economy & Dock Defense (water_eco) objective evaluation engine.
 * Intentionally named civEvaluationNavalEco.ts (NOT *Economy.ts) per data_update_coverage.py rule.
 * Pure data-driven, zero civ-name hardcoding.
 */
import { earlyEcoGatherTechAge, militaryTechAge, trainingUnitAge } from './availabilityAge';
import { buildingRankCategory } from './buildingCivRankMeta';
import { buildingSimTechs, simulateBuilding } from './buildingSim';
import { garrisonArrowsFor } from './civEvaluationDefense';
import { isGsEcoRow } from './gameIds';
import { hasBuildingAtAge, pushUnique, tierAtAge, type EcoEffectLike, type EcoRowLike } from './civEvaluationEcoResilience';
import { cachedUnitRank } from './civEvaluationMilitary';
import { techCostMultiplier } from './civEvaluationNavalCombat';
import { NAVAL_COMBAT_BRANCHES } from './civEvaluationNavalPool';
import {
  evalClamp, evalRankPercentile, evalRound1,
  type CivEvalContext, type EvalAge, type NavalDefenseCheck, type NavalWaterEcoAxisEvidence, type UnitRankCache,
} from './civEvaluationTypes';
import { DAT } from './datEffects';
import { fishingShipGatherBaseline } from './fishingGatherFacts';
import { fishTrapFoodAmount } from './foodAmountFacts';
import { GARRISON_TECH_DATA } from './garrisonTechs';
import { civStatus, type SimContext } from './simulator';

export const DOCK_FORM_TARGET_BY_AGE: Readonly<Record<EvalAge, string>> = Object.freeze({ 2: 'unit:133', 3: 'unit:47', 4: 'unit:51' });
export const NAVAL_ECO_TECH_IDS: Readonly<Record<EvalAge, readonly number[]>> = Object.freeze({
  2: [906, 199, 67],
  3: [906, 65, 34, 374, 908, 93, 200, 68, 380],
  4: [906, 65, 34, 35, 374, 375, 373, 908, 907, 93, 47, 201, 75, 377, 380],
});

const ALL_COMBAT_SHIP_IDS = new Set<number>(Object.values(NAVAL_COMBAT_BRANCHES).flat().flatMap((b) => b.unitIds));
const NAVAL_DISCOUNT_LINE_RE = /战船|船只|炮舰|楼船|渔船|捕鱼船|养鱼场|火药单位|所有单位/;
const fmtTrim = (v: number): string => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));

interface WaterEcoDetail { raw: number; factors: string[]; gaps: string[]; unmodeled: string[]; defenseCheck: NavalDefenseCheck }

/** Evaluates axis 6 (water_eco) across all 56 civilizations at age 2 | 3 | 4. */
export function evaluateNavalWaterEcoAxis(
  ctx: CivEvalContext, simCtx: SimContext, age: EvalAge, unitRankCache: UnitRankCache = new Map(),
): Record<string, NavalWaterEcoAxisEvidence> {
  const bDock = ctx.core.buildingById[45]!, bHarbor = ctx.core.buildingById[1189]!, t624 = ctx.core.techById[624]!, uFish13 = ctx.core.unitById[13]!;
  if (buildingRankCategory(bDock) !== 'A') throw new Error(`Expected Dock 45 to be buildingRankCategory A, got ${buildingRankCategory(bDock)}`);

  const fishBaseline = fishingShipGatherBaseline(ctx.eco);
  const baseFishTrapFood = fishTrapFoodAmount(ctx.eco).base;
  const fishRowByCiv = new Map(cachedUnitRank(unitRankCache, simCtx, uFish13, age).rows.map((r) => [r.civ, r]));
  const harborArrowsByCiv = garrisonArrowsFor(ctx, bHarbor, age);
  const dockArrowsByCiv = garrisonArrowsFor(ctx, bDock, age);
  const poolTechs = NAVAL_ECO_TECH_IDS[age], dockFormTarget = DOCK_FORM_TARGET_BY_AGE[age];
  const details = new Map<string, WaterEcoDetail>();

  for (const c of ctx.civs) {
    const st = civStatus(ctx.trees, c.en);
    const allEcoRows = (((Object.hasOwn(ctx.eco.civEco, c.en) ? ctx.eco.civEco[c.en] : undefined) ?? []) as EcoRowLike[]).filter((r) => !isGsEcoRow(r) && r.age <= age);
    const activeEffects = allEcoRows.filter((r) => r.source !== 'team').flatMap((r) => r.effects);
    const teamEffects = allEcoRows.filter((r) => r.source === 'team').flatMap((r) => r.effects);
    const resIds = new Set<number>(activeEffects.filter((e): e is EcoEffectLike & { res: number } => e.kind === 'res' && typeof e.res === 'number').map((e) => e.res));
    const factors: string[] = [], gaps: string[] = [], unmodeled: string[] = [];
    const addF = (s: string) => pushUnique(factors, s), addG = (s: string) => pushUnique(gaps, s), addU = (s: string) => pushUnique(unmodeled, s);
    const mulAttr = (target: string, attr: string) =>
      activeEffects.filter((e) => e.kind === 'attr' && e.target === target && e.attr === attr && e.op === 'mul' && typeof e.v === 'number').reduce((m, e) => m * (e.v as number), 1);

    // Pillar A: Water Fishing & Fish Traps (0..3.4)
    const t65 = ctx.core.techById[65];
    const has65 = st['t65'] === 1 && t65 != null && earlyEcoGatherTechAge(t65, c.en, true) <= age;
    let pA = (st['t906'] === 1 ? 0.35 : 0) + (has65 ? 0.35 : 0);
    const fishWorkMul = mulAttr('class:21', 'workRate'), fishSpeedMul = mulAttr('class:21', 'speed'), trapCostMul = mulAttr('unit:199', 'cost');
    const fishCarryAdd = activeEffects.filter((e) => e.kind === 'attr' && e.target === 'class:21' && e.attr === 'carry' && e.op === 'add' && typeof e.v === 'number').reduce((s, e) => s + (e.v as number), 0);
    const trapFoodSet = activeEffects.reduce<number | null>((acc, e) => (e.kind === 'res' && e.res === 88 && e.op === 'set' && typeof e.v === 'number' ? e.v : acc), null);

    if ((resIds.has(190) || resIds.has(296)) && fishWorkMul < 0.99) addU(`渔船采集速率 ×${fmtTrim(fishWorkMul)} 与水域食物储量 +15% 成对出现，不作单边扣分`);
    else if (fishWorkMul > 1.01) {
      pA += Math.min(1.15, (fishWorkMul - 1) * 5.8);
      const tierRate = has65 ? fishBaseline.afterGillnets.deepWorkRate : fishBaseline.afterFishingLines.deepWorkRate;
      addF(`渔船工作效率 +${Math.round((fishWorkMul - 1) * 100)}%${tierRate ? `（理论深海鱼 ${fmtTrim(tierRate * fishWorkMul)} 食物/秒）` : ''}`);
    }
    if (fishCarryAdd > 0) { pA += Math.min(0.85, fishCarryAdd * 0.055); addF(`渔船资源携带量 +${fishCarryAdd}`); }
    if (fishSpeedMul > 1.01) { pA += Math.min(0.45, (fishSpeedMul - 1) * 3.8); addF(`渔船移速 +${Math.round((fishSpeedMul - 1) * 100)}%`); }

    const fishRow = fishRowByCiv.get(c.en);
    if (fishRow) {
      const expectedFishWood = (age === 4 && st['t373'] === 1 ? 0.8 : 1) * (uFish13.cost.Wood ?? 75);
      if (fishRow.totalCost < expectedFishWood - 0.5) {
        const civDrop = 1 - fishRow.totalCost / expectedFishWood;
        pA += Math.min(0.75, civDrop * 4.5);
        addF(`渔船造价 -${Math.round(civDrop * 100)}%（${fmtTrim(fishRow.totalCost)} 木）`);
      }
      if (fishRow.hp > uFish13.hp * 1.05) { pA += Math.min(0.5, (fishRow.hp / uFish13.hp - 1) * 0.5); addF(`渔船生命值 ${Math.round(fishRow.hp)} HP（高于基础 ${uFish13.hp} HP）`); }
    }
    if (trapCostMul < 0.99 || (trapFoodSet !== null && trapFoodSet > baseFishTrapFood)) {
      const mult = trapFoodSet ? Math.round((trapFoodSet / baseFishTrapFood) * 10) / 10 : 1;
      if (trapCostMul < 0.99) pA += Math.min(0.85, (1 - trapCostMul) * 2.5);
      if (trapFoodSet !== null && trapFoodSet > baseFishTrapFood) pA += Math.min(1.15, (trapFoodSet / baseFishTrapFood - 1) * 0.58);
      const costPart = trapCostMul < 0.99 ? `养鱼场费用 -${Math.round((1 - trapCostMul) * 100)}%（${fmtTrim(100 * trapCostMul)} 木）` : '';
      const foodPart = trapFoodSet ? `储量 ${Math.round(trapFoodSet)} 食物（${fmtTrim(mult)} 倍）` : '';
      addF(costPart && foodPart ? `${costPart}且${foodPart}` : costPart || `养鱼场${foodPart}`);
    }
    const fishTechDiscounts = [906, ...(has65 ? [65] : [])].filter(
      (tid) => st['t' + tid] === 1 && techCostMultiplier(ctx.armyResearch, c.en, tid, age) < 0.99,
    );
    if (fishTechDiscounts.length > 0) {
      pA += Math.min(0.35, fishTechDiscounts.length * 0.18);
      addF(`渔业科技费用折价（${fishTechDiscounts.map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}）`);
    }
    pA = evalClamp(pA, 0, 3.4);

    // Pillar B: Ship Costs, Dock Production Pace & Naval Techs (0..4.2)
    const ownedPoolCount = poolTechs.filter((tid) => { const t = ctx.core.techById[tid]; return st['t' + tid] === 1 && !!t && militaryTechAge(c.en, tid, t.age) <= age; }).length;
    let pB = (ownedPoolCount / Math.max(1, poolTechs.length)) * 1.15;
    addF(`当前时代关键海战/船坞科技持有 ${ownedPoolCount}/${poolTechs.length}`);

    if (age === 4) {
      if (st['t373'] === 1) { pB += 0.72; addF('已拥有造船匠（战船木材 -20% / 建造提速）'); } else addG('缺造船匠（后期批量造船成本与产能偏弱）');
      if (st['t375'] !== 1) addG('缺干船坞');
      if (st['t907'] !== 1) addG('缺外板平接船体');
    } else if (age === 3) {
      if (st['t908'] !== 1) addG('缺鱼鳞式建造法');
      if (st['t380'] !== 1) addG('缺加热射击');
    }

    for (const d of Object.hasOwn(DAT.costDiscounts, c.en) ? (DAT.costDiscounts[c.en] ?? []) : []) {
      let bestDrop = 0, rawShipHits = 0, isGoldOnly = false;
      for (const g of d.groups) {
        const ships = g.units.filter((uid) => ALL_COMBAT_SHIP_IDS.has(uid));
        if (!ships.length) continue;
        const activeOwnedShips = ships.filter((uid) => {
          const u = ctx.core.unitById[uid];
          return Boolean(u && u.civs.includes(c.en) && trainingUnitAge(c.en, u.id, u.age) <= age);
        });
        if (!activeOwnedShips.length) continue;
        const drop = Math.max(0, 1 - tierAtAge(g.tiers, age));
        if (drop > bestDrop) { bestDrop = drop; isGoldOnly = g.res.length === 1 && g.res[0] === 'Gold'; }
        rawShipHits += ships.length;
      }
      if (!rawShipHits || bestDrop <= 0.01) continue;
      pB += rawShipHits >= 15 ? Math.min(1.15, bestDrop * (isGoldOnly ? 4.4 : 5.4)) : Math.min(0.45, bestDrop * 2.0);
      const indexedBon = typeof d.idx === 'number' ? c.bon[d.idx] : undefined;
      const line = indexedBon && NAVAL_DISCOUNT_LINE_RE.test(indexedBon) ? indexedBon : c.bon.find((b) => /战船|船只/.test(b));
      addF(line ? `造船费用折价：${line}` : `战船造价折价（最高 -${Math.round(bestDrop * 100)}%）`);
    }

    const dockWorkMul = mulAttr(dockFormTarget, 'workRate'), shipTrainMul = mulAttr('class:22', 'trainTime');
    if (dockWorkMul > 1.01) { pB += Math.min(0.85, (dockWorkMul - 1) * 4.2); addF(`码头工作效率 +${Math.round((dockWorkMul - 1) * 100)}%`); }
    if (shipTrainMul < 0.99) { pB += Math.min(0.55, (1 / shipTrainMul - 1) * 3.2); addF(`战船训练速度 +${Math.round((1 / shipTrainMul - 1) * 100)}%`); }
    const t1404 = ctx.core.techById[1404];
    if (st['t1404'] === 1 && t1404 && t1404.civs.includes(c.en) && militaryTechAge(c.en, 1404, t1404.age) <= age) { pB += 0.65; addF(`独特科技「${t1404.zh}」（全船坞单位建造提速 +33%）`); }
    const freeNavalIds = ((Object.hasOwn(GARRISON_TECH_DATA.civs, c.en) ? GARRISON_TECH_DATA.civs[c.en]?.free : undefined) ?? []).filter((tid) => { const t = ctx.core.techById[tid]; return poolTechs.includes(tid) && !!t && militaryTechAge(c.en, tid, t.age) <= age; });
    if (freeNavalIds.length > 0) { pB += Math.min(0.85, freeNavalIds.length * 0.42); addF(`免费海战科技：${freeNavalIds.map((id) => ctx.core.techById[id]?.zh ?? String(id)).join('、')}`); }
    // Tech 376 (Elite Cannon Galleon upgrade) lives on unit slot u691 in trees.json rather than t376.
    const isOwnedDiscountTech = (tid: number) => (tid === 376 ? st['u691'] === 1 : st['t' + tid] === 1);
    const arDiscounted = (age === 4 ? [...poolTechs, 376] : [...poolTechs]).filter(
      (tid) => isOwnedDiscountTech(tid) && !freeNavalIds.includes(tid) && !fishTechDiscounts.includes(tid) && techCostMultiplier(ctx.armyResearch, c.en, tid, age) < 0.99,
    );
    if (arDiscounted.length > 0) { pB += Math.min(1.05, 0.22 + arDiscounted.length * 0.08); addF(`海战/码头相关科技费用折价（${arDiscounted.length} 项）`); }
    const res85Vals = activeEffects.filter((e) => e.kind === 'res' && e.res === 85 && typeof e.v === 'number' && e.v < 0.99).map((e) => e.v as number);
    if (res85Vals.length > 0) { const minV = Math.min(...res85Vals); pB += Math.min(0.75, (1 - minV) * 4.5); addF(`全科技费用 -${Math.round((1 - minV) * 100)}%`); }

    let dockWoodMul = 1;
    for (const d of Object.hasOwn(DAT.costDiscounts, c.en) ? (DAT.costDiscounts[c.en] ?? []) : []) for (const g of d.groups) if (g.units.includes(45) && g.res.includes('Wood')) dockWoodMul *= tierAtAge(g.tiers, age);
    for (const e of teamEffects) if (e.kind === 'attr' && e.target === 'unit:45' && e.attr === 'cost' && e.op === 'mul' && typeof e.v === 'number' && e.v < 0.99) dockWoodMul *= e.v;
    if (dockWoodMul < 0.99) { pB += Math.min(0.65, (1 - dockWoodMul) * 4.0); addF(`码头木材费用 -${Math.round((1 - dockWoodMul) * 100)}%（${fmtTrim(150 * dockWoodMul)} 木）`); }
    pB = evalClamp(pB, 0, 4.2);

    // Pillar C: Dock Durability & Live Malay Harbor 1189 Defense (0..2.4)
    let pC: number;
    const hasHarbor = hasBuildingAtAge(ctx, 1189, c.en, age) && st['t624'] === 1 && militaryTechAge(c.en, 624, t624.age) <= age;
    let defenseCheck: NavalDefenseCheck;
    if (hasHarbor) {
      const availH = buildingSimTechs(simCtx, bHarbor, c.en).filter((x) => militaryTechAge(c.en, x.t.id, x.t.age) <= age);
      const sH = simulateBuilding(simCtx, bHarbor, c.en, age, new Set(availH.map((x) => x.t.id)));
      const harborArrows = Object.hasOwn(harborArrowsByCiv, c.en) ? harborArrowsByCiv[c.en] : undefined;
      const baseProj = harborArrows?.baseProjectiles ?? 1, maxProj = harborArrows?.maxProjectiles ?? baseProj;
      const antiShip = Math.max(0, sH.bonus['船只'] ?? 0);
      pC = evalClamp(evalClamp(0.3 + 0.035 * (sH.atk + antiShip) + 0.03 * sH.rng + 0.025 * maxProj, 0.8, 1.6) + (st['t380'] === 1 && age >= 3 ? 0.35 : 0) + evalClamp((sH.hp / 1800 - 1) * 0.45, 0, 0.45), 0, 2.4);
      defenseCheck = {
        buildingId: 1189, buildingZh: bHarbor.zh, canShoot: true, hp: Math.round(sH.hp), ma: Math.round(sH.ma), pa: Math.round(sH.pa), garrisonCap: bHarbor.gar,
        atk: Math.round(sH.atk * 10) / 10, antiShipBonus: Math.round(antiShip * 10) / 10, rng: Math.round(sH.rng * 10) / 10, baseProj, maxProj,
        summary: `${bHarbor.zh}实射火力：${Math.round(sH.hp)} HP / ${fmtTrim(sH.atk)} 攻（对船只 +${fmtTrim(antiShip)}）/ ${fmtTrim(sH.rng)} 射程 / ${Math.round(sH.ma)}/${Math.round(sH.pa)} 甲 / 空驻 ${baseProj} 箭，满驻 ${bHarbor.gar} 艘渔船 ${maxProj} 箭`,
      };
      addF(`特色防御建筑「${bHarbor.zh}」（实射 ${fmtTrim(sH.atk)} 攻 / 满驻 ${maxProj} 箭）`);
    } else {
      const availD = buildingSimTechs(simCtx, bDock, c.en).filter((x) => militaryTechAge(c.en, x.t.id, x.t.age) <= age);
      const sD = simulateBuilding(simCtx, bDock, c.en, age, new Set(availD.map((x) => x.t.id)));
      const heatedTerm = age >= 3 && st['t380'] === 1 ? 0.35 : 0;
      pC = evalClamp(0.2 + evalClamp(((sD.hp - 1800) / 1800) * 0.75, 0, 0.75) + evalClamp(((sD.ma + sD.pa) / 12) * 0.25, 0, 0.3) + heatedTerm, 0, 2.4);
      if (sD.hp >= 2400) addF(`码头高耐久（${Math.round(sD.hp)} HP）`);
      if (heatedTerm > 0) addF('已拥有加热射击（箭塔/城堡对船只伤害提升）');
      const dockArrows = Object.hasOwn(dockArrowsByCiv, c.en) ? dockArrowsByCiv[c.en] : undefined;
      const dockBaseProj = dockArrows?.baseProjectiles ?? 0, dockMaxProj = dockArrows?.maxProjectiles ?? 0;
      defenseCheck = {
        buildingId: 45, buildingZh: '普通码头', canShoot: false, hp: Math.round(sD.hp), ma: Math.round(sD.ma), pa: Math.round(sD.pa), garrisonCap: bDock.gar,
        summary: `普通码头空驻不开火（${Math.round(sD.hp)} HP，${Math.round(sD.ma)}/${Math.round(sD.pa)} 甲，容 ${bDock.gar}；空驻 ${dockBaseProj} 箭，驻扎渔船可防卫开火最多 ${dockMaxProj} 箭；仅计无驻军主动防御分值，弱于马来巨港）`,
      };
    }

    if (resIds.has(299)) addU('捕鱼船与村民存放食物额外 +5%（未折算入水域经济单标量）');
    if (resIds.has(298)) addU('捕鱼同时产出额外黄金（未折算入水域经济单标量）');
    const wuDockFoodBon = c.bon.find((line) => /码头建成.*食物/.test(line));
    if (wuDockFoodBon) addU(`${wuDockFoodBon}（未折算入水域经济单标量）`);
    if (/码头.*人口/.test(c.tb)) addU(`团队加成：${c.tb}（未折算入水域经济单标量）`);
    if (hasBuildingAtAge(ctx, 1021, c.en, age)) addU('大商站持续被动产资源（未折算入水域经济单标量）');
    details.set(c.en, { raw: pA + pB + pC, factors: factors.slice(0, 6), gaps: gaps.slice(0, 4), unmodeled: unmodeled.slice(0, 4), defenseCheck });
  }

  const raws = [...details.values()].map((d) => d.raw).sort((a, b) => a - b);
  const minR = raws[0] ?? 0, maxR = raws[raws.length - 1] ?? 1;
  const out: Record<string, NavalWaterEcoAxisEvidence> = {};
  for (const c of ctx.civs) {
    const d = details.get(c.en)!;
    const score = evalRound1(2.8 + (0.65 * ((d.raw - minR) / Math.max(0.1, maxR - minR)) + 0.35 * evalRankPercentile(d.raw, raws)) * 6.8);
    out[c.en] = { score, status: 'ok', factors: d.factors, gaps: d.gaps, unmodeled: d.unmodeled, defenseCheck: d.defenseCheck };
  }
  return out;
}
