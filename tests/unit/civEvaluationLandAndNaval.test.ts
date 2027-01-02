import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildAllLandEvaluations, buildAllNavalEvaluations, buildCivEvaluation, buildNavalEvaluation,
  civEvaluationDestForSlice, civEvaluationNavalDestForAge, DEFAULT_CIV_EVALUATION_DEST,
  formatCivEvaluationJson, loadCivEvalContext, slimCivEvaluation, slimNavalEvaluation,
} from '../../scripts/civ_evaluation_lib';
import { clearCivEvaluationSlice, loadCivEvaluation } from '../../src/data/civEvaluation';
import { clearNavalEvaluationSlice, loadNavalEvaluation, peekNavalEvaluation } from '../../src/data/civEvaluationNaval';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { useNavalEvaluation, type NavalEvaluationState, type NavalLoaderMod } from '../../src/data/useNavalEvaluation';
import { auditMilitaryUnitPool, buildLandRubric, buildSliceSummary, evaluateCivs, topLandAxes } from '../../src/domain/civEvaluation';
import { garrisonArrowsFor } from '../../src/domain/civEvaluationDefense';
import { evaluateEconomyAxis, GENERIC_GATHER_11, isExtraVillagerEcoRow, isGsEcoRow, isPostTcEcoRow } from '../../src/domain/civEvaluationEco';
import { isGenerateResourceActiveForCiv, scoreEcoNoGoldResilience } from '../../src/domain/civEvaluationEcoResilience';
import { buildNavalRubric, buildNavalSliceSummary, EVAL_AGE_SHORT_ZH, EVAL_AGE_ZH, EVAL_GOLD_SHORT_ZH, EVAL_GOLD_ZH, EVAL_THEATER_SHORT_ZH, EVAL_THEATER_ZH } from '../../src/domain/civEvaluationMeta';
import { ALL_MIL_BRANCHES, computeEffectiveMissing, computeUnitPower, evaluateMilitaryAxes, EXCLUDED_MIL_UNIT_IDS, NON_COMBAT_BONUS_CLASSES } from '../../src/domain/civEvaluationMilitary';
import { buildFreeGoldTechPrereqs, buildMilitaryGaps, FREE_GOLD_CONVERSION_TECHS, isBonusActiveAtAge, militaryEmptyReason } from '../../src/domain/civEvaluationMilitaryEvidence';
import { evaluateNavalCivs, topNavalAxes } from '../../src/domain/civEvaluationNaval';
import { computeNavalMissingTechs, computeNavalUnitPower, techCostMultiplier } from '../../src/domain/civEvaluationNavalCombat';
import { DOCK_FORM_TARGET_BY_AGE, evaluateNavalWaterEcoAxis, NAVAL_ECO_TECH_IDS } from '../../src/domain/civEvaluationNavalEco';
import { auditNavalUnitPool, NAVAL_AXIS_BONUS_RULES, NAVAL_COMBAT_BRANCHES, NAVAL_ECO_SHIP_IDS, NAVAL_REGIONAL_UNIT_IDS, NAVAL_UNIQUE_UNIT_IDS, navalUnitDisplayName } from '../../src/domain/civEvaluationNavalPool';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import { matchesLandAxisBonus } from '../../src/domain/civEvaluationPool';
import { DEF_TECH_IDS, effectiveBuildingAge, evaluateDefenseAxis, evaluateMonkAxis, MONK_DIFF_TECH_IDS, RELIGIOUS_UNIT_IDS, simulateUniqueDefBuilding, UNIQUE_DEF_BLDG_IDS, WARRIOR_PRIEST_ID } from '../../src/domain/civEvaluationSystems';
import {
  ALL_LAND_SLICES,
  ALL_NAVAL_SLICES,
  DEFAULT_LAND_SLICE,
  DEFAULT_NAVAL_SLICE,
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  LAND_AXES,
  LAND_SLICE_KEYS,
  landSliceFilename,
  landSliceKey,
  NAVAL_AXES,
  NAVAL_SLICE_KEYS,
  navalSliceFilename,
  navalSliceKey,
  unitRankCacheKey,
  type CivEvaluationRuntimeData,
  type LandEvalSliceKey,
  type NavalEvalSliceKey,
  type NavalEvaluationRuntimeData,
  type UnitRankCache,
} from '../../src/domain/civEvaluationTypes';
import { modeledFullProjectiles } from '../../src/domain/duelFighter';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { civStatus, makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { NumWrappedText } from '../../src/shared/ui/widgets';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(ctx.core.techs, ctx.trees);
const pinnedText = readFileSync(DEFAULT_CIV_EVALUATION_DEST, 'utf8');
const pinned = JSON.parse(pinnedText) as CivEvaluationRuntimeData;
const sharedEvalCache: UnitRankCache = new Map();
const pinnedLand = buildAllLandEvaluations(ctx, sharedEvalCache), pinnedNaval = buildAllNavalEvaluations(ctx, sharedEvalCache);
const diskLand = Object.fromEntries(
  ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationRuntimeData]),
) as Record<LandEvalSliceKey, CivEvaluationRuntimeData>;
const diskNaval = Object.fromEntries(
  ALL_NAVAL_SLICES.map((s) => [navalSliceKey(s.age), JSON.parse(readFileSync(civEvaluationNavalDestForAge(s.age), 'utf8')) as NavalEvaluationRuntimeData]),
) as Record<NavalEvalSliceKey, NavalEvaluationRuntimeData>;

function max2PtWindow(vals: readonly number[]): number {
  let max = 0;
  for (let lo = 0; lo <= 80; lo++) max = Math.max(max, vals.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length);
  return max;
}

describe('陆战 7 维客观评估引擎、6 切面守恒与正则/短板清洗', () => {
  it('197 陆战池、分模块直调、56 国反塌缩、字节复现与短板官方译名', () => {
    const evaluated = evaluateCivs(ctx, DEFAULT_LAND_SLICE);
    expect(auditMilitaryUnitPool(CORE)).toMatchObject({ duplicates: [], unassigned: [], missingInCore: [], assignedCount: 197, religiousCount: 3 });
    expect([RELIGIOUS_UNIT_IDS.has(WARRIOR_PRIEST_ID), EXCLUDED_MIL_UNIT_IDS.has(CUMAN_MERCENARY_KIPCHAK_ID)]).toEqual([true, true]);
    for (const branches of Object.values(ALL_MIL_BRANCHES)) for (const b of branches) expect(b.unitIds).not.toContain(CUMAN_MERCENARY_KIPCHAK_ID);

    expect([evalClamp(12, 0, 10), evalRound1(8.56), evalRankPercentile(5, [1, 3, 5, 7]), evalQuantile([10, 20, 30], 0.5), NON_COMBAT_BONUS_CLASSES.size]).toEqual([
      10, 8.6, expect.closeTo(2 / 3), 20, 11,
    ]);
    const palRank = buildUnitCivRank(simCtx, CORE.unitById[569]!, 4);
    const frRow = palRank.rows.find((r) => r.civ === 'Franks')!;
    expect(computeEffectiveMissing(palRank, frRow)).toEqual({ count: 0, bloodlinesCompensated: true });
    expect(computeUnitPower('cavalry', frRow, { 所有建筑: 40, '城墙/城门': 30 }, 100)).toBeCloseTo(computeUnitPower('cavalry', frRow, {}, 100), 10);
    expect(evaluateMilitaryAxes(ctx, simCtx, 4, 'full', new Map()).cavalry.Franks!.score).toBe(evaluated.civs.Franks!.axes.cavalry.score);

    expect([DEF_TECH_IDS.length, UNIQUE_DEF_BLDG_IDS, MONK_DIFF_TECH_IDS.length, GENERIC_GATHER_11.length]).toEqual([16, [1251, 1665, 1806], 10, 11]);
    const donjon = simulateUniqueDefBuilding(ctx, simCtx, CORE.buildingById[1665]!, 'Sicilians', 4);
    const krepost = simulateUniqueDefBuilding(ctx, simCtx, CORE.buildingById[1251]!, 'Bulgarians', 4);
    expect([Math.round(donjon.hp), donjon.atk, donjon.rng, donjon.baseProj, donjon.maxProj]).toEqual([3575, 12, 11, 3, 12]);
    expect([Math.round(krepost.hp), krepost.atk, krepost.rng, krepost.baseProj, krepost.maxProj]).toEqual([3146, 14, 10, 5, 21]);
    expect(evaluateDefenseAxis(ctx, simCtx, 4).Sicilians!.lines.some((l) => l.id === 1665 && l.summary.includes('12 攻'))).toBe(true);

    const monkDirect = evaluateMonkAxis(ctx, simCtx, 4, new Map());
    for (const [en, e] of Object.entries(monkDirect)) expect([e.ownedTechs.length + e.missingTechs.length, 'gaps' in e], en).toEqual([10, false]);
    expect(monkDirect.Aztecs!.score).toBeGreaterThanOrEqual(9);

    expect([
      isGsEcoRow({ name: 'C-Bonus, Cheap buildings' }),
      isGsEcoRow({ name: 'C-Bonus, buildings cost -15% w' }),
      isGsEcoRow({ requires: [101], name: 'Feudal bonus' }),
      isGsEcoRow({ name: 'GS +2 villagers' }),
      isGsEcoRow({ label: 'GS +2 villagers' }),
      isGsEcoRow({ name: 'gs lowercase' }),
      isGsEcoRow({ requires: [298], name: 'C-Bonus, hidden wood' }),
      isGsEcoRow({ requires: [309], name: 'Castle start bonus' }),
      isGsEcoRow({ requires: [311], name: 'Imperial start bonus' }),
      isGsEcoRow({ requires: [636], name: 'Post-Imperial start bonus' }),
      isGsEcoRow({ requires: [606], name: 'Elite post-imp bonus' }),
      isPostTcEcoRow({ name: 'Post-TC +50f' }),
    ]).toEqual([false, false, false, true, true, true, true, true, true, true, true, true]);
    for (const ex of ['Armenians', 'Georgians', 'Gurjaras', 'Huns']) expect((ECO.civEco[ex] ?? []).filter(isExtraVillagerEcoRow)).toHaveLength(0);
    for (const inc of ['Chinese', 'Mayans', 'Bengalis', 'Wei']) expect((ECO.civEco[inc] ?? []).filter(isExtraVillagerEcoRow).length).toBeGreaterThan(0);
    expect([evaluateEconomyAxis(ctx, 4).Khmer!.score, evaluateEconomyAxis(ctx, 4).Persians!.score]).toEqual([7.2, 8.8]);

    expect(Object.keys(evaluated.civs)).toHaveLength(56);
    for (let i = 0; i < LAND_AXES.length; i++) {
      const vals = Object.values(evaluated.civs).map((c) => c.scores[i]!);
      expect(max2PtWindow(vals) / vals.length, LAND_AXES[i]!.key).toBeLessThan(0.8);
    }
    expect(topLandAxes(evaluated.civs.Turks!)[0]?.key).toBe('ranged');
    for (const meso of ['Aztecs', 'Incas', 'Mayans', 'Muisca', 'Tupi']) expect(evaluated.civs[meso]!.axes.cavalry.status).toBe('none');
    expect(evaluated.civs.Mapuche!.axes.cavalry.score).toBeGreaterThan(0);
    expect(formatCivEvaluationJson(slimCivEvaluation(evaluated))).toBe(pinnedText);
    expect(buildCivEvaluation(ctx, { civList: ['Turks', 'Franks'] }).civs.Turks!.scores).toEqual(pinned.civs.Turks!.scores);
    expect(() => evaluateCivs(ctx, { age: 4, goldState: 'full', theater: 'naval' })).toThrow(/naval/i);
    expect(buildLandRubric('188329', '2026-10-28').cards).toHaveLength(4);

    const hits = { cavalry: 0, ranged: 0, infantry: 0, siege: 0 };
    for (const c of ctx.civs) for (const line of c.bon) {
      if (matchesLandAxisBonus('cavalry', line)) hits.cavalry++;
      if (matchesLandAxisBonus('ranged', line)) hits.ranged++;
      if (matchesLandAxisBonus('infantry', line)) hits.infantry++;
      if (matchesLandAxisBonus('siege', line)) hits.siege++;
    }
    expect(hits).toEqual({ cavalry: 30, ranged: 32, infantry: 33, siege: 12 });

    const deprecated = new Set(['缺骑兵板甲', '缺步兵板甲', '缺弓兵环甲', '缺弓兵皮甲', '缺轻骑兵', '缺轻骑兵/翼骑兵']);
    const officialZh = new Set([...CORE.techs.map((t) => t.zh), ...CORE.units.map((u) => u.zh)]);
    const allowed = new Set(['缺轻型骑兵/翼骑兵', '缺重装骑士线', '缺重骑线', '缺长枪兵、长戟兵', '缺冲车/攻城象线', '缺投石车/火箭推车线', '本文明无可用骑兵支线', '本文明无可用本维支线', '轻型骑兵缺血统（未达常规满科技血统线）']);
    for (const [sk, slice] of Object.entries(pinnedLand)) {
      expect(slice.civs.Romans!.axes.ranged.bonuses.join(' ')).not.toContain('蝎式弩');
      for (const [en, entry] of Object.entries(slice.civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege'] as const) {
          expect(new Set(entry.axes[ax].gaps).size, `${sk} ${en}.${ax}`).toBe(entry.axes[ax].gaps.length);
          for (const g of entry.axes[ax].gaps) {
            expect(deprecated.has(g), g).toBe(false);
            if (!allowed.has(g)) expect(officialZh.has(g.slice(1)), g).toBe(true);
          }
        }
      }
    }
    expect(buildMilitaryGaps('cavalry', 4, 'none', new Map(), {}, [], false, CORE)).toEqual([
      `缺${CORE.unitById[546]!.zh}/${CORE.unitById[441]!.zh}`, `缺${CORE.techById[435]!.zh}`, `缺${CORE.techById[80]!.zh}`, `缺${CORE.techById[75]!.zh}`,
    ]);
  }, 30_000);

  it('6 切面守恒、4 项免金 UT、时代门控、非贸易金流与 age:id 缓存隔离', () => {
    expect([LAND_SLICE_KEYS.length, landSliceFilename(4, 'full'), landSliceFilename(3, 'none'), EVAL_AGE_ZH[2], EVAL_AGE_SHORT_ZH[3], EVAL_GOLD_ZH.none, EVAL_GOLD_SHORT_ZH.none]).toEqual([
      6, 'civ_evaluation.json', 'civ_evaluation_a3_none.json', '封建时代', '城堡', '后期缺金（无贸易线）', '后期缺金',
    ]);
    expect(evaluateMilitaryAxes(ctx, simCtx, 2, 'full').ranged.Franks!.score).toBe(pinnedLand.a2_full.civs.Franks!.axes.ranged.score);

    const skirmBonus = new Set(['Byzantines', 'Dravidians', 'Incas', 'Mapuche', 'Lithuanians']);
    const stdSkirms = Object.keys(pinnedLand.a2_full.civs).filter((c) => pinnedLand.a2_full.civs[c]!.axes.ranged.score === 4.4 && !skirmBonus.has(c));
    expect(stdSkirms).toHaveLength(43);
    for (const c of stdSkirms) expect(pinnedLand.a2_none.civs[c]!.deltas![1]).toBeLessThanOrEqual(0);
    const bbtCivs = new Set(ctx.core.buildingById[236]!.civs);
    const a4Def = Object.entries(pinnedLand.a4_none.civs);
    expect([
      a4Def.filter(([c, e]) => !bbtCivs.has(c) && e.deltas![5] === 0).length,
      a4Def.filter(([c, e]) => bbtCivs.has(c) && e.deltas![5]! >= -0.9 && e.deltas![5]! <= -0.4).length,
    ]).toEqual([38, 18]);

    const forbidden = new Set([1260, 83, 13, 545, 1786, 1787, 1788]);
    const seenUt = new Set<number>();
    for (const age of [4, 3, 2] as const) {
      for (const [civ, entry] of Object.entries(pinnedLand[landSliceKey(age, 'none')].civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'monk'] as const) {
          for (const l of entry.axes[ax].lines) expect(forbidden.has(l.id), `${age} ${civ} ${l.id}`).toBe(false);
          for (const ft of entry.axes[ax].freeGoldTechs ?? []) seenUt.add(ft.techId);
        }
        for (const ax of ['cavalry', 'ranged', 'infantry'] as const) expect(entry.axes[ax].gaps.join(' ')).not.toMatch(/游侠|劲弩手|冠军剑士|手推炮|重型投石车|重型冲车/);
      }
    }
    expect([[...seenUt].sort((a, b) => a - b), FREE_GOLD_CONVERSION_TECHS.map((t) => t.techId)]).toEqual([[488, 514, 625, 785], [488, 514, 625, 785]]);
    expect([
      pinnedLand.a3_none.civs.Persians!.axes.ranged.freeGoldTechs?.[0]?.researchCost,
      pinnedLand.a4_none.civs.Bohemians!.axes.monk.freeGoldTechs?.[0]?.orderNote,
      buildFreeGoldTechPrereqs(ctx, 'Bohemians', 4, 'monk', civStatus(ctx.trees, 'Bohemians')).length,
    ]).toEqual(['400 食物 / 300 黄金', expect.stringContaining('11 项科技'), 1]);

    expect([
      pinnedLand.a3_full.civs.Turks!.axes.siege.gaps, pinnedLand.a3_full.civs.Bohemians!.axes.ranged.score,
      pinnedLand.a2_full.civs.Cumans!.axes.siege.status, pinnedLand.a2_full.civs.Turks!.axes.siege.status, pinnedLand.a2_none.civs.Cumans!.axes.siege.status,
      effectiveBuildingAge(ctx.core.buildingById[1665]!, 'Sicilians', ctx.trees),
      effectiveBuildingAge(ctx.core.buildingById[1251]!, 'Bulgarians', ctx.trees),
      effectiveBuildingAge(ctx.core.buildingById[1806]!, 'Armenians', ctx.trees),
      militaryEmptyReason('siege', 2, 'locked'),
    ]).toEqual([[], 9.4, 'ok', 'locked', 'no-free-unit', 2, 3, 3, expect.stringContaining('封建时代未解锁攻城武器厂')]);

    expect([
      pinnedLand.a4_full.civs.Malians!.axes.economy.factors.join(' '),
      pinnedLand.a2_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold?.includes('葡萄园') ?? false,
      pinnedLand.a3_none.civs.Burgundians!.axes.economy.nonTradeGold?.passiveGold?.includes('勃艮第葡萄园') ?? false,
      buildNonTradeGoldProfile(ctx, 'Saracens', 4, []).marketFee,
      buildNonTradeGoldProfile(ctx, 'Hindustanis', 3, []).relicIncome,
      buildNonTradeGoldProfile(ctx, 'Tatars', 4, []).combatGold,
    ]).toEqual([expect.stringContaining('村民存放黄金额外 +10%'), false, true, expect.stringContaining('5%'), expect.stringContaining('×1.10'), expect.stringContaining('怯薛骑兵')]);

    expect([unitRankCacheKey(2, 448), unitRankCacheKey(4, 448)]).toEqual(['2:448', '4:448']);
    const sharedCache: UnitRankCache = new Map();
    expect([
      evaluateMonkAxis(ctx, simCtx, 2, sharedCache, 'full').Turks!.status,
      evaluateMonkAxis(ctx, simCtx, 3, sharedCache, 'full').Turks!.score,
      evaluateMonkAxis(ctx, simCtx, 4, sharedCache, 'full').Turks!.score,
      sharedCache.has('3:125'), sharedCache.has('4:125'),
      evaluateDefenseAxis(ctx, simCtx, 2, 'full').Sicilians!.score,
      evaluateEconomyAxis(ctx, 2, 'none').Vikings!.score,
    ]).toEqual(['locked', pinnedLand.a3_full.civs.Turks!.axes.monk.score, pinnedLand.a4_full.civs.Turks!.axes.monk.score, true, true, 8.7, 6.3]);
    const directA2None = evaluateCivs(ctx, { age: 2, goldState: 'none', theater: 'land' }, { civList: ['Turks', 'Cumans'] });
    expect([directA2None.civs.Turks!.scores, directA2None.civs.Turks!.deltas]).toEqual([pinnedLand.a2_none.civs.Turks!.scores, pinnedLand.a2_none.civs.Turks!.deltas]);
  });
});

describe('海战 6 维客观评估、28 船坞池、5 艘多弹丸战船与异步加载器', () => {
  let view: ReactTestRenderer | undefined;
  afterEach(() => {
    if (view) act(() => view!.unmount());
    view = undefined;
    vi.unstubAllGlobals();
    clearCivEvaluationSlice('a4_full');
    clearCivEvaluationSlice('a4_none');
    for (const k of NAVAL_SLICE_KEYS) clearNavalEvaluationSlice(k);
  });

  it('28 船坞审计、海战红线、5 艘满额多弹丸战船与 176 命中证据', () => {
    expect(auditNavalUnitPool(CORE)).toEqual({ dockTotal: 28, combatAssignedCount: 25, ecoShipCount: 3, duplicates: [], unassigned: [], missingInCore: [], nonDockInPool: [] });
    expect([NAVAL_ECO_SHIP_IDS.size, NAVAL_UNIQUE_UNIT_IDS.size, NAVAL_REGIONAL_UNIT_IDS.size, Object.keys(NAVAL_COMBAT_BRANCHES), Object.keys(NAVAL_AXIS_BONUS_RULES)]).toEqual([
      3, 6, 5, ['galley', 'fire', 'hulk', 'demo', 'siege_ship'], ['galley', 'fire', 'hulk', 'demo', 'siege_ship'],
    ]);
    expect([
      navalUnitDisplayName({ id: 1948, zh: '楼船' }), navalUnitDisplayName({ id: 1750, zh: '楼船' }),
      DEFAULT_NAVAL_SLICE, NAVAL_SLICE_KEYS, navalSliceFilename(4), EVAL_THEATER_ZH.naval, EVAL_THEATER_SHORT_ZH.naval, DOCK_FORM_TARGET_BY_AGE,
      NAVAL_ECO_TECH_IDS[4].includes(373), evaluateNavalWaterEcoAxis(ctx, simCtx, 2).Vikings!.score,
    ]).toEqual([
      '楼船（东亚攻城舰）', '楼船（达罗毗荼重型独特战船）',
      { age: 4, goldState: 'full', theater: 'naval' }, ['naval_a4', 'naval_a3', 'naval_a2'], 'civ_evaluation_naval_a4.json', '海战能力', '海战',
      { 2: 'unit:133', 3: 'unit:47', 4: 'unit:51' }, true, pinnedNaval.naval_a2.civs.Vikings!.axes.water_eco.score,
    ]);

    const { naval_a4: a4, naval_a3: a3, naval_a2: a2 } = pinnedNaval;
    const noDemo = new Set(['Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings']);
    for (const key of NAVAL_SLICE_KEYS) {
      expect(Object.keys(pinnedNaval[key].civs)).toHaveLength(56);
      expect(/[→←↑↓]|[\u{1F300}-\u{1FAFF}]|civ_evaluation|unit:\d|class:\d|res:\d/u.test(pinnedNaval[key].rubric.summary)).toBe(false);
      for (const [en, e] of Object.entries(pinnedNaval[key].civs)) {
        expect([e.scores.every(Number.isFinite), e.axes.demo.status, e.axes.siege_ship.status]).toEqual([true, noDemo.has(en) ? 'missing-line' : 'ok', pinnedNaval[key].meta.slice.age < 4 ? 'age-locked' : 'ok']);
      }
    }
    const siegeCounts = { cannon: 0, catapult: 0, dromon: 0, louchuan: 0 };
    for (const e of Object.values(a4.civs)) {
      const id = e.axes.siege_ship.lines[0]!.id;
      if (id === 420 || id === 691) siegeCounts.cannon++;
      else if (id === 2633) siegeCounts.catapult++;
      else if (id === 1795) siegeCounts.dromon++;
      else if (id === 1948) siegeCounts.louchuan++;
    }
    expect(siegeCounts).toEqual({ cannon: 35, catapult: 11, dromon: 5, louchuan: 5 });

    const u1302 = CORE.unitById[1302]!;
    const r1302 = buildUnitCivRank(simCtx, u1302, 4).rows[0]!;
    expect([
      computeNavalMissingTechs(ctx, simCtx, u1302, r1302, 'Chinese', 4, civStatus(ctx.trees, 'Chinese')).map((t) => t.id).includes(907),
      techCostMultiplier(ctx.armyResearch, 'Turks', 376), techCostMultiplier(ctx.armyResearch, 'Italians', 376), techCostMultiplier(ctx.armyResearch, 'Franks', 376),
      computeNavalUnitPower('fire', u1302, r1302, {}) > 0, topNavalAxes(a4.civs.Byzantines!)[0]?.key,
    ]).toEqual([true, 0.5, 0.75, 1, true, 'fire']);

    expect(a4.civs.Malay!.axes.water_eco.defenseCheck).toMatchObject({ buildingId: 1189, canShoot: true, atk: 8, antiShipBonus: 8, rng: 10, baseProj: 4, maxProj: 14 });
    expect([a3.civs.Malay!.axes.water_eco.defenseCheck.canShoot, a2.civs.Malay!.axes.water_eco.defenseCheck.canShoot, garrisonArrowsFor(ctx, CORE.buildingById[1189]!, 4).Malay?.maxProjectiles, a4.civs.Franks!.axes.water_eco.defenseCheck.canShoot, a2.civs.Mayans!.axes.water_eco.score]).toEqual([
      true, false, 14, false, a2.civs.Franks!.axes.water_eco.score,
    ]);
    expect([a4.civs.Koreans!.axes.water_eco.factors.join(' '), a4.civs.Wu!.axes.demo.unmodeled.join(' '), a4.civs.Wu!.axes.fire.unmodeled.join(' ').includes('赤壁战术')]).toEqual([
      expect.stringContaining('战船的木材费用 -20%'), expect.stringContaining('赤壁战术'), false,
    ]);

    const expectedHits = new Map([[250, 4], [533, 4], [2626, 3], [2627, 3], [2628, 3]]);
    let combatCount = 0;
    for (const branches of Object.values(NAVAL_COMBAT_BRANCHES)) {
      for (const b of branches) for (const uid of b.unitIds) { combatCount++; expect(modeledFullProjectiles(CORE.unitById[uid]!), String(uid)).toBe(expectedHits.get(uid) ?? 1); }
    }
    expect(combatCount).toBe(25);
    const u533 = CORE.unitById[533]!;
    const lowRow = { ...buildUnitCivRank(simCtx, u533, 4).rows.find((r) => r.civ === 'Vikings')!, atk: 4, rof: 2, dps: 2 };
    expect(computeNavalUnitPower('galley', u533, lowRow, {}) / computeNavalUnitPower('galley', { ...u533, totalProjectiles: 1 }, lowRow, {})).toBeCloseTo(Math.pow(4, 0.42), 10);
    for (const ax of ['fire', 'demo', 'siege_ship'] as const) expect(computeNavalUnitPower(ax, u533, lowRow, {})).toBe(computeNavalUnitPower(ax, { ...u533, totalProjectiles: 1 }, lowRow, {}));
    expect([a2.civs.Vikings!.scores[0], a3.civs.Vikings!.scores[0], a4.civs.Vikings!.scores[0], a4.civs.Portuguese!.scores[2]]).toEqual([6.9, 9.7, 9.8, 9.4]);
    for (let i = 0; i < NAVAL_AXES.length; i++) {
      const vals = Object.values(a4.civs).filter((e) => e.axes[NAVAL_AXES[i]!.key].status === 'ok').map((e) => e.scores[i]!);
      expect(max2PtWindow(vals) / vals.length, NAVAL_AXES[i]!.key).toBeLessThan(0.8);
    }
    let totalHits = 0;
    for (const key of NAVAL_SLICE_KEYS) {
      for (const e of Object.values(pinnedNaval[key].civs)) {
        for (const ax of ['galley', 'fire', 'hulk', 'demo', 'siege_ship'] as const) {
          for (const line of e.axes[ax].lines) {
            const p = expectedHits.get(line.id);
            if (p) { expect(line.summary).toContain(`每轮 ×${p}`); totalHits++; }
            else expect(line.summary).not.toContain('每轮 ×');
          }
        }
      }
    }
    expect(totalHits).toBe(176);
    const liveA2 = evaluateNavalCivs(ctx, 2, { civList: ['Vikings', 'Malay', 'Mayans'] });
    expect([liveA2.civs.Vikings, liveA2.civs.Malay, liveA2.civs.Mayans]).toEqual([a2.civs.Vikings, a2.civs.Malay, a2.civs.Mayans]);
    expect([
      formatCivEvaluationJson(buildNavalEvaluation(ctx, { age: 2, civList: ['Vikings'] })).includes('"theater":"naval"'),
      buildNavalSliceSummary('188329', 4).includes('海战能力 · 帝王时代'),
      buildNavalRubric('188329', '2026-10-28', 4).cards.length,
      buildSliceSummary('188329', 4, 'none').includes('后期缺金（无贸易线）'),
    ]).toEqual([true, true, 4, true]);
  });

  it('NumWrappedText 包裹、陆战切片缓存防驱逐与 useNavalEvaluation 状态机', async () => {
    for (const s of ['30 金/分', '×1.33', '127.5 木', '20.00 DPS', '15 HP/min', '14 箭', '2/9 甲', '0–10', '#1/20']) {
      expect(renderToStaticMarkup(h(NumWrappedText, { text: `前 ${s} 后` })), s).toContain(`<span class="num nw">${s}</span>`);
    }

    // 陆战防驱逐 + 切片定向清缓存
    let rejectOld!: (e: Error) => void;
    let resolveNew!: (r: Response) => void;
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>((_, r) => { rejectOld = r; }))
      .mockReturnValueOnce(new Promise<Response>((r) => { resolveNew = r; }))
      .mockResolvedValueOnce(new Response(JSON.stringify(diskLand.a4_none)))
      .mockResolvedValueOnce(new Response(JSON.stringify(diskLand.a4_none)))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...structuredClone(pinned), schemaVersion: 999 })));
    vi.stubGlobal('fetch', fetchMock);
    const a = loadCivEvaluation(true);
    const caught = a.catch(() => undefined);
    const b = loadCivEvaluation(true);
    rejectOld(new Error('old failed'));
    await caught;
    expect(loadCivEvaluation()).toBe(b);
    resolveNew(new Response(pinnedText));
    const full = await b;
    expect(full.meta.patch).toBe(pinned.meta.patch);
    const none = await loadCivEvaluation({ age: 4, goldState: 'none' }, false);
    expect(none.meta.slice.goldState).toBe('none');
    clearCivEvaluationSlice('a4_none');
    expect(await loadCivEvaluation({ age: 4, goldState: 'full' }, false)).toBe(full);
    await loadCivEvaluation({ age: 4, goldState: 'none' }, false);
    await expect(loadCivEvaluation(true)).rejects.toThrow(/校验/);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    // useNavalEvaluation idle -> fail -> retry -> cache
    const snaps: NavalEvaluationState[] = [];
    function Harness({ age, enabled, loader }: { age: 2 | 3 | 4; enabled: boolean; loader: () => Promise<NavalLoaderMod> }) {
      snaps.push(useNavalEvaluation(age, enabled, undefined, loader));
      return null;
    }
    const idleLoader = vi.fn<() => Promise<NavalLoaderMod>>();
    await act(async () => { view = create(h(Harness, { age: 4, enabled: false, loader: idleLoader })); });
    expect(idleLoader).not.toHaveBeenCalled();

    let attempts = 0;
    const cache = new Map<NavalEvalSliceKey, NavalEvaluationRuntimeData>();
    const fakeMod: NavalLoaderMod = {
      peekNavalEvaluation: (k) => cache.get(k) ?? null,
      clearNavalEvaluationSlice: (k) => void cache.delete(k),
      loadNavalEvaluation: vi.fn(async (age = 4) => { const d = diskNaval[navalSliceKey(age)]; cache.set(navalSliceKey(age), d); return d; }),
    };
    const flaky = vi.fn(async () => (++attempts === 1 ? Promise.reject(new Error('chunk fail')) : fakeMod));
    await act(async () => { view!.update(h(Harness, { age: 4, enabled: true, loader: flaky })); });
    expect(snaps.at(-1)?.error).toBe(true);
    await act(async () => { snaps.at(-1)!.retry(); });
    expect([flaky.mock.calls.length, snaps.at(-1)?.data]).toEqual([2, diskNaval.naval_a4]);

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => diskNaval.naval_a2 })));
    clearNavalEvaluationSlice('naval_a2');
    expect(peekNavalEvaluation('naval_a2')).toBeNull();
    const loaded = await loadNavalEvaluation(2);
    expect([loaded.meta.slice.age, peekNavalEvaluation('naval_a2')]).toEqual([2, loaded]);
  });

  it('issue 2759: 产资源 resMul 激活守卫与穆伊斯卡 4 陆战切片真值回归', () => {
    const genBase0Mul = {
      resources: { '900': { base: 0 } },
      modifiers: [{ res: 900, civ: 'Franks', tech: 47, op: 'mul' as const, v: 2, auto: true }],
      units: { '2562': { resMul: 900, resOut: 3, value: 0.01 } },
    };
    const genBase0Add = {
      resources: { '900': { base: 0 } },
      modifiers: [{ res: 900, civ: 'Muisca', tech: 47, op: 'add' as const, v: 2, auto: false }],
      units: { '2562': { resMul: 900, resOut: 3, value: 0.01 } },
    };
    const genBase0SetAuto = {
      resources: { '900': { base: 0 } },
      modifiers: [{ res: 900, civ: 'Muisca', tech: 99999, op: 'set' as const, v: 1.5, auto: true }],
      units: { '2562': { resMul: 900, resOut: 3, value: 0.01 } },
    };
    expect([
      isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, 213, 'Tatars', 3),
      isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, 287, 'Muisca', 4),
      isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, 287, 'Wei', 2),
      isGenerateResourceActiveForCiv(ctx.generateResource, ctx.core, 287, 'Wei', 3),
      isGenerateResourceActiveForCiv(genBase0Mul, ctx.core, 900, 'Franks', 4),
      isGenerateResourceActiveForCiv(genBase0Add, ctx.core, 900, 'Muisca', 3),
      isGenerateResourceActiveForCiv(genBase0Add, ctx.core, 900, 'Muisca', 4),
      isGenerateResourceActiveForCiv(genBase0SetAuto, ctx.core, 900, 'Muisca', 3),
    ]).toEqual([true, false, false, true, false, false, true, true]);

    const synthCtx = { ...ctx, generateResource: genBase0Mul };
    expect(scoreEcoNoGoldResilience(synthCtx, 'Muisca', 4, [])).toBe(scoreEcoNoGoldResilience({ ...ctx, generateResource: { resources: {}, modifiers: [], units: {} } }, 'Muisca', 4, []));
    expect(buildNonTradeGoldProfile(synthCtx, 'Muisca', 4, []).combatGold).toBe('无战斗产金单位');

    const rankOf = (data: typeof pinnedLand.a4_full, en: string) => {
      const target = data.civs[en]!.axes.economy.score;
      return 1 + Object.values(data.civs).filter((e) => e.axes.economy.score > target).length;
    };

    for (const [k, expScore, expRank] of [
      ['a4_full', 6.7, 19],
      ['a4_none', 3.9, 31],
      ['a3_full', 4.6, 30],
      ['a3_none', 2.4, 43],
    ] as const) {
      const m = pinnedLand[k].civs.Muisca!.axes.economy;
      expect([m.score, rankOf(pinnedLand[k], 'Muisca'), m.factors.some((f) => f.includes('产资源'))], k).toEqual([expScore, expRank, false]);
    }
    for (const k of ['a4_full', 'a3_full'] as const) {
      const keepers = Object.entries(pinnedLand[k].civs)
        .filter(([, e]) => e.axes.economy.factors.some((f) => f.includes('产资源')))
        .map(([en]) => en)
        .sort();
      expect(keepers, k).toEqual(['Byzantines', 'Danes', 'Saxons', 'Tatars', 'Varangians', 'Vikings']);
    }
  });

  it('issue 2786: 陆战跨时代加成门控边界、56 国零泄漏与女真 T997 双轴回归', () => {
    const bul = ctx.civs.find((c) => c.en === 'Bulgarians')?.bonEn?.find((s) => /Krepost/i.test(s));
    const sic = ctx.civs.find((c) => c.en === 'Sicilians')?.bonEn?.find((s) => /Donjon/i.test(s));
    expect([undefined, '', 'Villagers work faster', bul, sic, 'Units move faster in Imperial Age'].map((s) => [2, 3, 4].map((a) => isBonusActiveAtAge(s, a as 2 | 3 | 4)))).toEqual([
      [true, true, true], [true, true, true], [true, true, true],
      [false, true, true], [true, true, true], [false, false, true],
    ]);
    for (const [key, age] of [['a2_full', 2], ['a2_none', 2], ['a3_full', 3], ['a3_none', 3]] as const) {
      for (const civ of ctx.civs) {
        const inactive = new Set(civ.bon.filter((_, i) => !isBonusActiveAtAge(civ.bonEn?.[i], age)));
        const active = new Set(civ.bon.filter((_, i) => isBonusActiveAtAge(civ.bonEn?.[i], age)));
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege', 'defense'] as const) {
          for (const b of pinnedLand[key].civs[civ.en]!.axes[ax].bonuses) expect(inactive.has(b) && !active.has(b), `${key} ${civ.en}.${ax}: ${b}`).toBe(false);
        }
      }
    }
    const jur = pinnedLand.a4_full.civs.Jurchens!.axes;
    expect([jur.ranged.bonuses, jur.siege.bonuses].map((bs) => bs.includes('独特科技「霹雳炸弹」'))).toEqual([true, true]);
    expect([jur.ranged.unmodeled.some((u) => u.includes('掷弹兵')), jur.siege.unmodeled.some((u) => u.includes('重型火箭推车'))]).toEqual([true, true]);
    expect(JSON.stringify(pinnedLand.a4_none.civs.Jurchens)).not.toContain('霹雳炸弹');
  });

  it('陆战经济与僧侣真值回归：契丹牧场季移、升代实费单调、禁用科技过滤与僧侣文案', () => {
    const kh = (k: LandEvalSliceKey) => pinnedLand[k].civs.Khitans!.axes.economy;
    expect([kh('a4_full').score, kh('a4_none').score, kh('a4_full').factors[0], kh('a4_none').factors[0]]).toEqual([
      5.3, 4.8, '通用采集科技持有 8/9（牧场替代农田，不计重犁与马轭，辅助计畜牧季移）', '通用采集科技持有 5/5（牧场替代农田，不计重犁与马轭，辅助计畜牧季移）',
    ]);
    for (const k of ['a3_full', 'a3_none', 'a2_full', 'a2_none'] as const) expect(kh(k).factors[0], k).toMatch(/（牧场替代农田，不计重犁与马轭）$/);
    const hasAgeDisc = (k: LandEvalSliceKey, en: string) => pinnedLand[k].civs[en]!.axes.economy.factors.includes('升时代资源费用折价');
    expect([hasAgeDisc('a2_full', 'Muisca'), hasAgeDisc('a2_none', 'Muisca'), hasAgeDisc('a3_full', 'Muisca'), hasAgeDisc('a4_full', 'Muisca'),
      pinnedLand.a2_full.civs.Muisca!.axes.economy.score, pinnedLand.a2_none.civs.Muisca!.axes.economy.score]).toEqual([false, false, true, true, 3.0, 2.7]);
    expect([hasAgeDisc('a2_full', 'Italians'), hasAgeDisc('a3_full', 'Italians'), hasAgeDisc('a4_full', 'Italians'),
      hasAgeDisc('a2_full', 'Byzantines'), hasAgeDisc('a3_full', 'Byzantines'), hasAgeDisc('a4_full', 'Byzantines')]).toEqual([true, true, true, false, false, true]);
    const stripAge = (en: string) => ({ ...ctx, eco: { ...ctx.eco, civEco: { ...ctx.eco.civEco, [en]: (ctx.eco.civEco[en] ?? []).map((r) => ({ ...r, effects: r.effects.filter((e) => e.kind !== 'techCost' || ![101, 102, 103].includes(e.tech ?? -1)) })) } } });
    const dM = ([2, 3, 4] as const).map((a) => evaluateEconomyAxis(ctx, a, 'full').Muisca!.score - evaluateEconomyAxis(stripAge('Muisca'), a, 'full').Muisca!.score);
    const dI = ([2, 3, 4] as const).map((a) => evaluateEconomyAxis(ctx, a, 'full').Italians!.score - evaluateEconomyAxis(stripAge('Italians'), a, 'full').Italians!.score);
    expect([dM[0] === 0, dM[1]! > 0, dM[2]! > dM[1]!, dI.every((v) => v > 0)]).toEqual([true, true, true, true]);
    const v3 = pinnedLand.a3_full.civs.Vietnamese!.axes.economy, v4 = pinnedLand.a4_full.civs.Vietnamese!.axes.economy;
    expect([v3.score, v3.factors.includes('经济科技费用折扣（9 项）'), v3.gaps[0]?.includes('缺钻井采金法'), v4.score, v4.factors.includes('经济科技费用折扣（11 项）')]).toEqual([3.3, true, true, 4.9, true]);
    expect([pinnedLand.a3_full.civs.Burmese!.axes.economy.score, pinnedLand.a4_full.civs.Shu!.axes.economy.score, pinnedLand.a4_full.civs.Tupi!.axes.economy.score, pinnedLand.a4_full.civs.Dravidians!.axes.economy.score]).toEqual([6.0, 3.6, 2.7, 8.2]);
    expect([pinnedLand.a4_full.civs.Muisca!.axes.monk.unmodeled, pinnedLand.a3_full.civs.Muisca!.axes.monk.unmodeled]).toEqual([['僧侣信仰恢复加速与聚落治疗附近单位，未压入单标量'], ['僧侣信仰恢复加速与聚落治疗附近单位，未压入单标量']]);
    expect(slimNavalEvaluation(pinnedNaval.naval_a4)).toEqual(diskNaval.naval_a4);
    expect([pinnedLand.a3_none.civs.Portuguese!.axes.monk.emptyReason, pinnedLand.a4_none.civs.Portuguese!.axes.monk.emptyReason, pinnedLand.a3_none.civs.Aztecs!.axes.monk.emptyReason]).toEqual([
      '当前无持续训练零黄金的宗教单位；僧侣训练仍需 80 金，缺金态本轴不计分。', '当前无持续训练零黄金的宗教单位；僧侣训练仍需 80 金，缺金态本轴不计分。', '当前无持续训练零黄金的宗教单位；僧侣训练仍需 100 金，缺金态本轴不计分。',
    ]);
  });
});
