/**
 * Economy counterfactual invariance, defense bdr/regen, non-attacking rng exclusion,
 * rubric metadata, naval dock defense copy alignment, and eco prototype-key safety tests.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { civEvaluationDestForSlice, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { effectParts } from '../../src/domain/affects';
import { treeBlocks } from '../../src/domain/availabilityAge';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { topLandAxes } from '../../src/domain/civEvaluation';
import { effectiveDefenseHp, evaluateDefenseAxis, garrisonArrowsFor } from '../../src/domain/civEvaluationDefense';
import { evaluateEconomyAxis, GENERIC_GATHER_NO_GOLD_7, isGsEcoRow, MINING_GATHER_TECH_IDS } from '../../src/domain/civEvaluationEco';
import {
  findVillagerPopReductionTech,
  scoreEcoNoGoldResilience,
  scoreLandCostDiscounts,
} from '../../src/domain/civEvaluationEcoResilience';
import { buildLandRubric, buildNavalRubric, buildSliceSummary, formatEvalDelta } from '../../src/domain/civEvaluationMeta';
import { evaluateNavalWaterEcoAxis } from '../../src/domain/civEvaluationNavalEco';
import { buildNonTradeGoldProfile } from '../../src/domain/civEvaluationNonTradeGold';
import { evaluateMonkAxis } from '../../src/domain/civEvaluationSystems';
import type { CivEvalContext, CivEvaluationRuntimeData, EconomyAxisEvidence } from '../../src/domain/civEvaluationTypes';
import { computeDominance, computeRangeBreakers, getCeilingsPool, projectDominanceView } from '../../src/domain/dashboardCeilings';
import { BUILDING_EFFECTS } from '../../src/domain/effects';
import { marketHasGuilds } from '../../src/domain/market';
import { allNumeric, baseStats, simTechs, simulate } from '../../src/domain/simulator';
import { buildUnitCivRank, supportsUnitCivRank, unitHasApplicableRange } from '../../src/domain/unitCivRank';
import { SIM_CTX } from './helpers/coreContext';

const ctx = loadCivEvalContext();
const a4FullRuntime = JSON.parse(
  readFileSync(civEvaluationDestForSlice({ age: 4, goldState: 'full' }), 'utf8'),
) as CivEvaluationRuntimeData;

const PROTO_KEYS = ['toString', 'constructor', '__proto__'] as const;
const UNKNOWN_CIV = 'UnknownCivProbe';

describe('Economy counterfactual invariance, defense bdr/regen, non-attacking rng exclusion & radar geometry', () => {
  it('enforces no-gold mining counterfactual invariance, Mahayana/Aznauri isolation & non-trade gold profiles', () => {
    expect(GENERIC_GATHER_NO_GOLD_7).toEqual([13, 14, 202, 203, 213, 221, 249]);
    expect([...MINING_GATHER_TECH_IDS].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);
    const proj = (e: EconomyAxisEvidence) => ({ score: e.score, gatherTotal: e.gatherTotal, factors: e.factors, gaps: e.gaps });
    const [beforeFull, beforeNone] = [evaluateEconomyAxis(ctx, 4, 'full'), evaluateEconomyAxis(ctx, 4, 'none')];
    const mut = structuredClone(ctx) as CivEvalContext;
    for (const id of MINING_GATHER_TECH_IDS) delete mut.core.techById[id];
    const ecoMut = mut.eco as unknown as {
      civEcoTechs?: Record<string, { effects?: { target?: string }[] }>;
      civEco: Record<string, { effects: readonly { kind: string; res?: number | string }[] }[]>;
    };
    if (ecoMut.civEcoTechs?.['506']?.effects) {
      ecoMut.civEcoTechs['506'].effects = ecoMut.civEcoTechs['506'].effects.filter((e) => e.target !== 'task:gold');
    }
    ecoMut.civEco.Malians = (ecoMut.civEco.Malians ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 276));
    ecoMut.civEco.Spanish = (ecoMut.civEco.Spanish ?? []).filter((r) => !r.effects.some((e) => e.kind === 'res' && e.res === 269));
    const [afterFull, afterNone] = [evaluateEconomyAxis(mut, 4, 'full'), evaluateEconomyAxis(mut, 4, 'none')];
    for (const en of ['Bohemians', 'Hindustanis', 'Malians', 'Spanish']) {
      expect(afterFull[en]!.score, en).not.toBe(beforeFull[en]!.score);
    }
    for (const c of ctx.civs) expect(proj(afterNone[c.en]!), c.en).toEqual(proj(beforeNone[c.en]!));

    const mutMah = structuredClone(ctx) as CivEvalContext;
    if (mutMah.core.techById[834]) mutMah.core.techById[834]!.age = 99;
    const mahEntry = mutMah.core.techs.find((t) => t.id === 834);
    if (mahEntry) mahEntry.age = 99;
    expect([
      beforeFull.Bengalis!.score,
      beforeNone.Bengalis!.score,
      evaluateEconomyAxis(mutMah, 4, 'full').Bengalis!.score,
      evaluateEconomyAxis(mutMah, 4, 'none').Bengalis!.score,
    ]).toEqual([8.5, 9.1, 7.0, 6.7]);
    expect(readFileSync('src/domain/civEvaluationEco.ts', 'utf8')).not.toContain("c.en === 'Bengalis'");
    expect(beforeFull.Georgians!.factors.join(' ')).not.toMatch(/阿兹瑙里|924/);

    const spRows = (ECO.civEco.Spanish ?? []).filter((r) => !isGsEcoRow(r) && r.source !== 'team' && r.age <= 4);
    expect(buildNonTradeGoldProfile(ctx, 'Spanish', 4, spRows).passiveGold).toContain('一次性上限');
    expect(beforeNone.Aztecs!.nonTradeGold?.relicIncome).toContain('39.9 金/分');
    expect(beforeNone.Hindustanis!.nonTradeGold?.relicIncome).toContain('33 金/分');
    expect([beforeFull.Khitans!.gatherTotal, beforeNone.Khitans!.gatherTotal]).toEqual([9, 5]);

    const mutT15 = structuredClone(ctx) as CivEvalContext;
    let flips = 0;
    for (const en of ['Bulgarians', 'Japanese', 'Malay']) {
      for (const b of treeBlocks(mutT15.trees, en) ?? []) {
        for (const cell of b[3]) {
          if (cell[2] === 't' && cell[3] === 15) {
            cell[4] = cell[4] === 1 ? 0 : 1;
            flips++;
          }
        }
      }
    }
    const afterT15 = evaluateEconomyAxis(mutT15, 4, 'full');
    expect(flips).toBe(3);
    for (const [en, guilds, score] of [
      ['Bulgarians', false, 3.0],
      ['Japanese', false, 2.4],
      ['Malay', true, 9.0],
    ] as const) {
      expect([marketHasGuilds(en), beforeFull[en]!.score, afterT15[en]!.score], en).toEqual([guilds, score, score]);
    }

    for (const [age, expScore] of [
      [4, 9.6],
      [3, 9.3],
    ] as const) {
      const monkRes = evaluateMonkAxis(ctx, SIM_CTX, age, new Map());
      const sum = monkRes.Spanish!.lines.find((l) => l.id === 775)?.summary ?? '';
      expect([monkRes.Spanish!.score, sum.includes('不可拾取圣物'), sum.includes('可拾取圣物')], `age ${age}`).toEqual([
        expScore,
        false,
        true,
      ]);
    }
  });

  it('models buildingSim bdr/regenPerMin, effectiveDefenseHp, and excludes exact 5 non-attacking non-caster units from rng', () => {
    const bCastle = CORE.buildingById[82]!;
    const fullBld = (b: typeof bCastle, civEn: string, age: number) =>
      simulateBuilding(
        SIM_CTX,
        b,
        civEn,
        age,
        new Set(buildingSimTechs(SIM_CTX, b, civEn).filter((x) => x.ef && x.t.age <= age).map((x) => x.t.id)),
      );
    const persCastle = fullBld(bCastle, 'Persians', 4);
    expect([persCastle.hp, persCastle.atk, persCastle.rng, persCastle.bdr, persCastle.regenPerMin]).toEqual([
      expect.closeTo(7027.68, 2),
      18,
      10,
      0.25,
      0,
    ]);
    expect(fullBld(CORE.buildingById[1665]!, 'Sicilians', 4)).toMatchObject({ atk: 12, rng: 11, bdr: 0, regenPerMin: 0 });
    for (const bid of [72, 79, 82, 109, 117, 155, 234, 235, 487, 792]) {
      expect(simulateBuilding(SIM_CTX, CORE.buildingById[bid]!, 'Jurchens', 3, new Set([996])).regenPerMin).toBe(500);
    }
    expect(simulateBuilding(SIM_CTX, CORE.buildingById[12]!, 'Jurchens', 4, new Set([996])).regenPerMin).toBe(0);
    expect(baseStats(CORE.unitById[1132]!).regenPerMin).toBe(0);
    expect(
      simulate(SIM_CTX, CORE.unitById[1132]!, 'Dravidians', 4, allNumeric(simTechs(SIM_CTX, CORE.unitById[1132]!, 'Dravidians')), new Set())
        .regenPerMin,
    ).toBe(0);
    expect(effectParts([{ s: 'regenPerMin', op: 'add', v: 500 }])[0]!.text).toBe('生命回复 +500 HP/游戏分钟');
    for (const [techEn, rules] of Object.entries(BUILDING_EFFECTS)) {
      for (const [pred, fx] of rules) {
        if (fx.some((e) => e.s === 'bdr' || e.s === 'regenPerMin')) {
          expect(CORE.buildings.filter(pred).length, techEn).toBeGreaterThan(0);
        }
      }
    }

    expect([effectiveDefenseHp(4800, 0, Number.NaN), effectiveDefenseHp(4800, 0, -50)]).toEqual([4800, 4800]);
    expect(effectiveDefenseHp(7027.68, 0.25, 0)).toBeCloseTo(7027.68 * 1.25, 6);
    expect(effectiveDefenseHp(7027.68, 0, 500)).toBeCloseTo(7027.68 * (3600 / 3100), 6);
    const castleRank = buildBuildingCivRank({ core: CORE, trees: ctx.trees }, bCastle, 4);
    expect([castleRank.rows.find((r) => r.civ === 'Persians')?.bdr, castleRank.rows.find((r) => r.civ === 'Jurchens')?.regenPerMin]).toEqual([
      0.25,
      500,
    ]);
    const def4 = evaluateDefenseAxis(ctx, SIM_CTX, 4, 'full');
    expect([def4.Persians!.score, def4.Jurchens!.score, def4.Persians!.unmodeled, def4.Jurchens!.unmodeled]).toEqual([
      5.4,
      8.3,
      [],
      [],
    ]);
    expect(topLandAxes(a4FullRuntime.civs.Turks!)[0]?.key).toBe('ranged');

    const excluded = CORE.units
      .filter((u) => !unitHasApplicableRange(u))
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(excluded).toEqual([13, 17, 128, 545, 1105]);
    expect([unitHasApplicableRange(CORE.unitById[125]!), unitHasApplicableRange(CORE.unitById[775]!)]).toEqual([true, true]);
    for (const u of CORE.units) {
      if (!supportsUnitCivRank(u, false, false)) continue;
      expect(buildUnitCivRank(SIM_CTX, u, 4).applicableCols.includes('rng'), String(u.id)).toBe(!excluded.includes(u.id));
    }
    const pool = getCeilingsPool(CORE, ctx.trees);
    const dom3 = computeDominance(pool, 3);
    expect(dom3.items.some((i) => i.key === 'u:1105:rng')).toBe(false);
    expect(projectDominanceView(dom3, { category: 'all', metricCol: 'all', selectedCiv: 'Jurchens', showLowerForms: false }).items).toHaveLength(
      7,
    );
    expect(computeRangeBreakers(pool, 4).folded.some((x) => x.id === 125 && x.leaders.includes('Saxons') && x.maxRng === 13)).toBe(true);
  });

  it('validates formatEvalDelta, dynamic radar symmetry/geometry/fallback & rubric metadata contracts', () => {
    expect(formatEvalDelta(3.1)).toEqual({ kind: 'pos', text: '+3.1', ariaLabel: '较同年代黄金充足态变化 +3.1' });
    expect(formatEvalDelta(-0.1)).toEqual({ kind: 'neg', text: '−0.1', ariaLabel: '较同年代黄金充足态变化 −0.1' });
    for (const v of [0, -0, -0.04, 0.04]) expect(formatEvalDelta(v).kind).toBe('zero');
    expect(buildSliceSummary('188329', 4, 'none')).toContain('分值与变化反映无金生态下的相对强弱');
    const rubric = buildLandRubric('188329', '2026-10-28', { age: 4, goldState: 'none', theater: 'land' });
    expect(rubric.cards).toHaveLength(4);
    expect(rubric.cards[2]!.body).toContain('额外伤害减免按分轴、时代与兵种护甲类别的额外伤害暴露占比分级折算');
    expect(rubric.cards[3]!.body).toContain('西班牙研究科技产金为一次性上限');
  });

  it('aligns ordinary dock b45 defensive-arrow copy across feudal, castle, and imperial ages with naval rubric card 4', () => {
    const bDock = CORE.buildingById[45]!;
    const expectedMaxByAge: readonly [2 | 3 | 4, number][] = [
      [2, 3],
      [3, 4],
      [4, 5],
    ];
    const computedMax: number[] = [];
    for (const [age, expMax] of expectedMaxByAge) {
      const dockArrows = garrisonArrowsFor(ctx, bDock, age).Franks!;
      expect([dockArrows.baseProjectiles, dockArrows.maxProjectiles], `garrison age ${age}`).toEqual([0, expMax]);
      computedMax.push(dockArrows.maxProjectiles);

      const dc = evaluateNavalWaterEcoAxis(ctx, SIM_CTX, age).Franks!.defenseCheck;
      expect(dc).toMatchObject({ buildingId: 45, canShoot: false });
      expect(dc.summary, `summary age ${age}`).toContain(`空驻 ${dockArrows.baseProjectiles} 箭`);
      expect(dc.summary, `summary age ${age}`).toContain(`驻扎渔船可防卫开火最多 ${dockArrows.maxProjectiles} 箭`);
      expect(dc.summary, `summary age ${age}`).not.toMatch(/目录伪攻击|无主动射击/);

      const card4 = buildNavalRubric('188329', '2026-10-28', age).cards[3]!.body;
      expect(card4, `rubric age ${age}`).toContain('普通码头空驻不开火');
      expect(card4, `rubric age ${age}`).not.toMatch(/目录伪攻击|无主动射击/);
    }
    for (const age of [2, 3, 4] as const) {
      expect(buildNavalRubric('188329', '2026-10-28', age).cards[3]!.body, `rubric arrows age ${age}`).toContain(
        `最多 ${computedMax.join('/')} 箭`,
      );
    }
  });

  it('guards prototype keys across eco, eco-resilience, and naval-eco lookups compared against unknown civ baseline', () => {
    const templateCiv = ctx.civs[0]!;
    const withCiv = (en: string): CivEvalContext => ({ ...ctx, civs: [...ctx.civs, { ...templateCiv, en, bon: [] }] });
    const ecoUnknownFull = evaluateEconomyAxis(withCiv(UNKNOWN_CIV), 4, 'full')[UNKNOWN_CIV]!;
    const ecoUnknownNone = evaluateEconomyAxis(withCiv(UNKNOWN_CIV), 4, 'none')[UNKNOWN_CIV]!;
    const navalUnknown = evaluateNavalWaterEcoAxis(withCiv(UNKNOWN_CIV), SIM_CTX, 4)[UNKNOWN_CIV]!;

    for (const key of PROTO_KEYS) {
      const probeCtx = withCiv(key);
      const ecoFull = evaluateEconomyAxis(probeCtx, 4, 'full');
      const ecoNone = evaluateEconomyAxis(probeCtx, 4, 'none');
      const navalEco = evaluateNavalWaterEcoAxis(probeCtx, SIM_CTX, 4);
      if (key === '__proto__') {
        expect(Object.hasOwn(ecoFull, key)).toBe(false);
        expect(Object.hasOwn(ecoNone, key)).toBe(false);
        expect(Object.hasOwn(navalEco, key)).toBe(false);
      } else {
        expect(ecoFull[key]!.score, `eco full ${key}`).toBe(ecoUnknownFull.score);
        expect(ecoFull[key]!.factors, `eco full factors ${key}`).not.toContain('市场特惠手续费（5%）');
        expect(ecoNone[key]!.score, `eco none ${key}`).toBe(ecoUnknownNone.score);
        expect(navalEco[key]!.score, `naval eco ${key}`).toBe(navalUnknown.score);
      }
      expect(scoreEcoNoGoldResilience(probeCtx, key, 4, []), `resilience ${key}`).toBe(
        scoreEcoNoGoldResilience(withCiv(UNKNOWN_CIV), UNKNOWN_CIV, 4, []),
      );
      const addF = (s: string) => s;
      expect(scoreLandCostDiscounts(probeCtx, { ...templateCiv, en: key, bon: [] }, 4, [], addF, 'full'), `discount ${key}`).toBe(0);
      const fakeTech = { ...CORE.techs[0]!, id: 999901, en: key, age: 1, civs: ['Franks'] };
      const techCtx = { ...ctx, core: { ...ctx.core, techs: [fakeTech] } };
      expect(findVillagerPopReductionTech(techCtx, 'Franks', 4, { t999901: 1 }), `popTech ${key}`).toBeNull();
    }

    const inheritedAutoMul = Object.create({ toString: 2, constructor: 2 }) as Record<string, number>;
    const genCtx: CivEvalContext = {
      ...ctx,
      civs: [...ctx.civs, { ...templateCiv, en: 'toString', bon: [] }, { ...templateCiv, en: UNKNOWN_CIV, bon: [] }],
      core: { ...ctx.core, unitById: { ...ctx.core.unitById, 999902: { ...ctx.core.unitById[448]!, id: 999902, age: 2, civs: ['toString', UNKNOWN_CIV] } } },
      generateResource: {
        resources: { '990': { base: 1, autoMul: inheritedAutoMul } },
        modifiers: [],
        units: { '999902': { resMul: 990, resOut: 3, value: 0.05 } },
      },
    };
    expect(scoreEcoNoGoldResilience(genCtx, 'toString', 4, [])).toBe(scoreEcoNoGoldResilience(genCtx, UNKNOWN_CIV, 4, []));
  });
});
