/**
 * Issue 1871: Regression suite for all 4 model fixes, Rule 4 frozen contracts,
 * #1866 zero-regression invariants, UX .num.nw / SimPanelStats / CompareEvidence rendering,
 * and 6 land + 3 naval snapshot boundaries.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { civByEn, civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { effectParts } from '../../src/domain/affects';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { buildingBase, buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { effectiveDefenseHp, evaluateDefenseAxis } from '../../src/domain/civEvaluationDefense';
import { buildLandRubric } from '../../src/domain/civEvaluationMeta';
import { ALL_MIL_BRANCHES, bdrExposureShare, computeUnitPower, resolveUnitAoeProfile } from '../../src/domain/civEvaluationMilitary';
import { LAND_AXES, type CivEvaluationData, type EvalAge, type MilAxisKey } from '../../src/domain/civEvaluationTypes';
import { computeDominance, computeRangeBreakers, getCeilingsPool, projectDominanceView } from '../../src/domain/dashboardCeilings';
import { detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { BUILDING_EFFECTS } from '../../src/domain/effects';
import { allNumeric, baseStats, makeSimContext, simTechs, simulate } from '../../src/domain/simulator';
import { techEffectEntries } from '../../src/domain/techDetailView';
import { buildUnitCivRank, supportsUnitCivRank, unitHasApplicableRange } from '../../src/domain/unitCivRank';
import { CompareEvidence } from '../../src/features/compare/components/CompareEvidence';
import { StatRows, type StatRow } from '../../src/shared/ui/sim/SimPanelStats';
import { NumWrappedText } from '../../src/shared/ui/widgets';
import { loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(CORE.techs, ctx.trees);
const pool = getCeilingsPool(CORE, ctx.trees);
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const loadLand = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as CivEvaluationData;

const a4Full = loadLand('civ_evaluation.json');
const a4None = loadLand('civ_evaluation_a4_none.json');
const a3Full = loadLand('civ_evaluation_a3_full.json');
const a3None = loadLand('civ_evaluation_a3_none.json');
const a2Full = loadLand('civ_evaluation_a2_full.json');
const a2None = loadLand('civ_evaluation_a2_none.json');

function evalUnitPowerAt(axis: MilAxisKey, uid: number, civ: string, age: EvalAge, omitTechId?: number) {
  const u = CORE.unitById[uid]!;
  const rank = buildUnitCivRank(simCtx, u, age);
  const row = rank.rows.find((r) => r.civ === civ)!;
  const ids = omitTechId === undefined ? row.selTechIds : row.selTechIds.filter((id) => id !== omitTechId);
  const stats = simulate(simCtx, u, civ, age, new Set(ids), new Set(), undefined, 0);
  const selTechs = ids.map((id) => CORE.techById[id]!).filter(Boolean);
  const aoe = resolveUnitAoeProfile(u, civ, age, selTechs);
  return {
    row,
    stats,
    aoe,
    selTechs,
    power: computeUnitPower(axis, row, stats.bonus, stats.acc, stats.ca, aoe, age, u.armc),
  };
}

describe('Issue 1871 AC-1: non-attacking non-caster vehicle rng exclusion & dominance convergence', () => {
  it('excludes exact 5 non-attacking non-caster units across all 248 units and preserves casters 125/775', () => {
    const excluded = CORE.units
      .filter((u) => !unitHasApplicableRange(u))
      .map((u) => u.id)
      .sort((a, b) => a - b);
    expect(excluded).toEqual([13, 17, 128, 545, 1105]);
    expect(unitHasApplicableRange(CORE.unitById[125]!)).toBe(true);
    expect(unitHasApplicableRange(CORE.unitById[775]!)).toBe(true);

    for (const u of CORE.units) {
      if (!supportsUnitCivRank(u, false, false)) continue;
      const rank = buildUnitCivRank(simCtx, u, 4);
      const shouldExclude = excluded.includes(u.id);
      expect(rank.applicableCols.includes('rng'), `u=${u.id}`).toBe(!shouldExclude);
      if (shouldExclude) {
        expect(
          rank.rows.every((r) => r.rng === null),
          `u=${u.id} null rng`,
        ).toBe(true);
        expect(rank.bestValues.rng, `u=${u.id} bestValues.rng`).toBeUndefined();
        expect(
          rank.champions.some((c) => c.col === 'rng'),
          `u=${u.id} champ`,
        ).toBe(false);
      } else {
        expect(
          rank.rows.every((r) => typeof r.rng === 'number'),
          `u=${u.id} numeric rng`,
        ).toBe(true);
      }
    }
  });

  it('removes u:1105:rng from Castle dominance and keeps RangeBreakers + Saxons monk intact', () => {
    const castle1105 = buildUnitCivRank(simCtx, CORE.unitById[1105]!, 3);
    expect(castle1105.applicableCols).not.toContain('rng');
    expect(castle1105.rows.every((r) => r.rng === null)).toBe(true);
    expect(castle1105.champions.some((c) => c.col === 'rng')).toBe(false);

    const dom3 = computeDominance(pool, 3);
    expect(dom3.items.some((i) => i.key === 'u:1105:rng')).toBe(false);
    const jurView = projectDominanceView(dom3, { category: 'all', metricCol: 'all', selectedCiv: 'Jurchens', showLowerForms: false });
    expect(jurView.summaries.find((s) => s.civ === 'Jurchens')).toEqual({
      civ: 'Jurchens',
      civZh: '女真',
      lines: 4,
      solo: 5,
      tied: 2,
      total: 7,
    });
    expect(jurView.items).toHaveLength(7);
    expect(jurView.items[0]!.zh).toBe('草原枪兵');

    const rb3 = computeRangeBreakers(pool, 3);
    const rb4 = computeRangeBreakers(pool, 4);
    expect([rb3.folded.length, rb3.unfolded.length]).toEqual([9, 14]);
    expect([rb4.folded.length, rb4.unfolded.length]).toEqual([23, 38]);
    expect(rb3.folded.some((item) => item.id === 125 && item.leaders.includes('Saxons') && item.maxRng === 10)).toBe(true);
    expect(rb4.folded.some((item) => item.id === 125 && item.leaders.includes('Saxons') && item.maxRng === 13)).toBe(true);
    for (const item of [...rb3.unfolded, ...rb4.unfolded]) {
      if (item.entityKind === 'unit') expect([13, 17, 128, 545, 1105]).not.toContain(item.id);
    }
  });
});

describe('Issue 1871 AC-2: BDR exposure share calibration without hardcoding', () => {
  it('fixes Feudal Sicilians inversions while preserving Castle/Imperial cavalry & Bengalis elephant durability', () => {
    expect(bdrExposureShare('cavalry', 2, [['骑兵', 0]])).toBe(0.15);
    expect(bdrExposureShare('cavalry', 3, [['骑兵', 0]])).toBe(0.35);
    expect(
      bdrExposureShare('cavalry', 4, [
        ['战象', 0],
        ['骑兵', 0],
      ]),
    ).toBe(0.45);
    expect(bdrExposureShare('ranged', 2, [['弓手', 0]])).toBe(0.15);
    expect(
      bdrExposureShare('ranged', 3, [
        ['弓手', 0],
        ['骑射手', 0],
      ]),
    ).toBe(0.25);
    expect(bdrExposureShare('infantry', 2, [['步兵', 0]])).toBe(0.12);
    expect(bdrExposureShare('infantry', 3, [['步兵', 0]])).toBe(0.18);
    expect(bdrExposureShare('siege', 4, [['攻城武器', 0]])).toBe(0.35);

    const archerMay = evalUnitPowerAt('ranged', 4, 'Mayans', 2).power;
    const archerVie = evalUnitPowerAt('ranged', 4, 'Vietnamese', 2).power;
    const archerSic = evalUnitPowerAt('ranged', 4, 'Sicilians', 2).power;
    const archerGen = evalUnitPowerAt('ranged', 4, 'Franks', 2).power;
    expect(archerMay).toBeGreaterThan(archerVie);
    expect(archerVie).toBeGreaterThan(archerSic);
    expect(archerSic).toBeGreaterThan(archerGen);

    const scoutMag = evalUnitPowerAt('cavalry', 448, 'Magyars', 2).power;
    const scoutVar = evalUnitPowerAt('cavalry', 448, 'Varangians', 2).power;
    const scoutTur = evalUnitPowerAt('cavalry', 448, 'Turks', 2).power;
    const scoutCum = evalUnitPowerAt('cavalry', 448, 'Cumans', 2).power;
    const scoutSic = evalUnitPowerAt('cavalry', 448, 'Sicilians', 2).power;
    const scoutGen = evalUnitPowerAt('cavalry', 448, 'Britons', 2).power;
    expect(scoutMag).toBeGreaterThan(scoutVar);
    expect(scoutVar).toBeGreaterThan(scoutTur);
    expect(scoutTur).toBeGreaterThan(scoutCum);
    expect(scoutCum).toBeGreaterThan(scoutSic);
    expect(scoutSic).toBeGreaterThan(scoutGen);

    expect(a2Full.civs.Mayans!.axes.ranged.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.ranged.score);
    expect(a2Full.civs.Vietnamese!.axes.ranged.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.ranged.score);
    expect(a2Full.civs.Magyars!.axes.cavalry.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.cavalry.score);
    expect(a2Full.civs.Varangians!.axes.cavalry.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.cavalry.score);
    expect(a2Full.civs.Armenians!.axes.infantry.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.infantry.score);
    expect(a2Full.civs.Japanese!.axes.infantry.score).toBeGreaterThan(a2Full.civs.Sicilians!.axes.infantry.score);

    const knightSic = evalUnitPowerAt('cavalry', 38, 'Sicilians', 3).power;
    const knightGen = evalUnitPowerAt('cavalry', 38, 'Italians', 3).power;
    expect((knightSic / knightGen - 1) * 100).toBeCloseTo(5.26, 1);

    const cavSic = evalUnitPowerAt('cavalry', 283, 'Sicilians', 4).power;
    const cavGen = evalUnitPowerAt('cavalry', 283, 'Italians', 4).power;
    expect(cavSic).toBeCloseTo(19.8212, 3);
    expect(cavSic).toBeGreaterThan(cavGen);

    for (const file of ['src/domain/civEvaluationMilitaryMath.ts', 'src/domain/civEvaluationMilitary.ts']) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/Sicilians|Bengalis|Jurchens|\bWu\b|#\d{3,4}\b/u);
    }
    const mathSrc = readFileSync('src/domain/civEvaluationMilitaryMath.ts', 'utf8');
    const bdrFnMatch = mathSrc.match(/export function bdrExposureShare[\s\S]*?^}/m);
    expect(bdrFnMatch?.[0]).toBeDefined();
    expect(bdrFnMatch![0]).not.toMatch(/Sicilians|Bengalis|Persians|Jurchens|\bWu\b|(?<!\.)\b\d{2,4}\b/u);
  });
});

describe('Issue 1871 AC-3: buildingSim bdr/regenPerMin, #1866 zero regression, defense axis & UX rendering', () => {
  it('preserves 7-param simulateBuilding signature, #1866 Castle/Donjon stats, and exact bdr/regenPerMin targets', () => {
    const bCastle = CORE.buildingById[82]!;
    const bTC = CORE.buildingById[109]!;
    const bDonjon = CORE.buildingById[1665]!;

    // #1866 Castle & Sicilian Donjon zero regression
    const fullBld = (b: typeof bCastle, civ: string, age: number) => {
      const ids = buildingSimTechs(simCtx, b, civ)
        .filter((x) => x.ef && x.t.age <= age)
        .map((x) => x.t.id);
      return simulateBuilding(simCtx, b, civ, age, new Set(ids));
    };
    const persCastle4 = fullBld(bCastle, 'Persians', 4);
    expect(persCastle4.hp).toBeCloseTo(7027.68, 2);
    expect([persCastle4.atk, persCastle4.rng, persCastle4.bdr, persCastle4.regenPerMin]).toEqual([18, 10, 0.25, 0]);
    expect(simulateBuilding(simCtx, bCastle, 'Persians', 4, new Set()).bdr).toBe(0);
    expect(fullBld(bTC, 'Persians', 4).bdr).toBe(0);

    for (const [age, hp, atk, rng] of [
      [2, 1250, 6, 9],
      [3, 1650, 7, 10],
      [4, 3575, 12, 11],
    ] as const) {
      const d = fullBld(bDonjon, 'Sicilians', age);
      expect([Math.round(d.hp), d.atk, d.rng, d.bdr, d.regenPerMin]).toEqual([hp, atk, rng, 0, 0]);
    }

    // Jurchens Fortified Bastions (996): exact 10 buildable targets get regenPerMin=500, ordinary buildings excluded
    for (const bid of [72, 79, 82, 109, 117, 155, 234, 235, 487, 792]) {
      const b = CORE.buildingById[bid]!;
      expect(simulateBuilding(simCtx, b, 'Jurchens', 3, new Set([996])).regenPerMin, `Jurchens b=${bid}`).toBe(500);
      expect(simulateBuilding(simCtx, b, 'Jurchens', 3, new Set()).regenPerMin, `Jurchens b=${bid} off`).toBe(0);
    }
    for (const bid of [12, 101]) {
      const b = CORE.buildingById[bid]!;
      expect(
        buildingSimTechs(simCtx, b, 'Jurchens').some((x) => x.t.id === 996),
        `Jurchens b=${bid}`,
      ).toBe(false);
      expect(simulateBuilding(simCtx, b, 'Jurchens', 4, new Set([996])).regenPerMin, `Jurchens b=${bid}`).toBe(0);
    }

    // Unit simulator baseStats stays regenPerMin=0 (zero unit sim drift)
    expect(baseStats(CORE.unitById[1132]!).regenPerMin).toBe(0);
    expect(
      simulate(simCtx, CORE.unitById[1132]!, 'Dravidians', 4, allNumeric(simTechs(simCtx, CORE.unitById[1132]!, 'Dravidians')), new Set()).regenPerMin,
    ).toBe(0);

    // Every extracted building bdr/regenPerMin rule in BUILDING_EFFECTS only matches catalog buildings
    for (const [techEn, rules] of Object.entries(BUILDING_EFFECTS)) {
      for (const [pred, fx] of rules) {
        if (!fx.some((e) => e.s === 'bdr' || e.s === 'regenPerMin')) continue;
        const matched = CORE.buildings.filter((b) => pred(b));
        expect(matched.length, `${techEn} matched catalog buildings`).toBeGreaterThan(0);
      }
    }

    // affects.ts Chinese rendering without leaking internal field name
    const regenParts = effectParts([{ s: 'regenPerMin', op: 'add', v: 500 }]);
    expect(regenParts[0]!.text).toBe('生命回复 +500 HP/游戏分钟');
    expect(regenParts[0]!.text).not.toContain('regenPerMin');
  });

  it('guards effectiveDefenseHp non-finite inputs, elevates Persians/Jurchens defense, and cleans modeled unmodeled warnings', () => {
    expect(effectiveDefenseHp(4800, 0, Number.NaN)).toBe(4800);
    expect(effectiveDefenseHp(4800, 0, -50)).toBe(4800);
    expect(effectiveDefenseHp(7027.68, 0.25, 0)).toBeCloseTo(7027.68 * 1.25, 6);
    expect(effectiveDefenseHp(7027.68, 0, 500)).toBeCloseTo(7027.68 * (3600 / 3100), 6);

    const castleRank4 = buildBuildingCivRank({ core: CORE, trees: ctx.trees }, CORE.buildingById[82]!, 4);
    expect(castleRank4.rows.find((r) => r.civ === 'Persians')?.bdr).toBe(0.25);
    expect(castleRank4.rows.find((r) => r.civ === 'Jurchens')?.regenPerMin).toBe(500);

    const def4 = evaluateDefenseAxis(ctx, simCtx, 4, 'full');
    expect(def4.Persians!.score).toBe(5.4);
    expect(def4.Persians!.score).toBeGreaterThan(def4.Celts!.score);
    expect(def4.Jurchens!.score).toBe(8.3);
    expect(def4.Persians!.unmodeled).toEqual([]);
    expect(def4.Jurchens!.unmodeled).toEqual([]);
    expect(def4.Byzantines!.unmodeled).toContain('爆炸半径 +0.5 · 希腊之火');
    expect(def4.Celts!.unmodeled).toContain('攻速加快 · 堡垒');
    expect(def4.Berbers!.unmodeled).toContain('训练速度 ×1.25 · 土堡');
    expect(def4.Persians!.lines[0]!.summary).toContain(' / 额外伤 −25%');
    expect(def4.Jurchens!.lines[0]!.summary).toContain(' / 自愈 500 HP/分');
    expect(a3Full.civs.Jurchens!.axes.defense.score).toBe(9.2);
    expect(a3Full.civs.Jurchens!.axes.defense.unmodeled).toEqual([]);
  });

  it('renders paired SimPanelStats rows, CompareEvidence non-splitting phrases, and zero +N 攻|击 splits across all 199 techs', () => {
    const bCastle = CORE.buildingById[82]!;
    const base = buildingBase(bCastle);
    const jurCur = simulateBuilding(simCtx, bCastle, 'Jurchens', 4, new Set([996]));
    const persCur = simulateBuilding(simCtx, bCastle, 'Persians', 4, new Set([7]));
    const rows: StatRow[] = [
      ['hp', '生命值', 'hp'],
      ['atk', '攻击', 'patk'],
    ];
    const htmlBoth = renderToStaticMarkup(h('table', null, h('tbody', null, h(StatRows, { rows, B: base, S: jurCur, C: persCur }))));
    expect(htmlBoth).toContain('data-t="sim-bdr"');
    expect(htmlBoth).toContain('data-t="sim-regen"');
    expect(htmlBoth).toContain('0 HP/分');
    expect(htmlBoth).toContain('+500');
    expect(htmlBoth).toContain('500 HP/分');

    const htmlNone = renderToStaticMarkup(h('table', null, h('tbody', null, h(StatRows, { rows, B: base, S: base, C: null }))));
    expect(htmlNone).not.toContain('data-t="sim-bdr"');
    expect(htmlNone).not.toContain('data-t="sim-regen"');

    // NumWrappedText HP/分, HP/游戏分钟, HP/游戏秒 & P2-1 +N 攻击 across all 199 techs
    const wrapped = renderToStaticMarkup(h(NumWrappedText, { text: '生命回复 +500 HP/游戏分钟，稳态火力 60 HP/游戏秒，自愈 500 HP/分，+4 攻击' }));
    expect(wrapped).toContain('<span class="num nw">+500 HP/游戏分钟</span>');
    expect(wrapped).toContain('<span class="num nw">60 HP/游戏秒</span>');
    expect(wrapped).toContain('<span class="num nw">500 HP/分</span>');
    expect(wrapped).toContain('<span class="num nw">+4 攻击</span>');

    for (const tech of CORE.techs) {
      for (const entry of techEffectEntries(tech, CORE.units, CORE.buildings)) {
        const clause = entry.parts.map((p) => p.text).join('，');
        const html = renderToStaticMarkup(h(NumWrappedText, { text: clause }));
        expect(html, `tech ${tech.id} split 攻|击`).not.toMatch(/攻<\/span>击/);
      }
    }

    // CompareEvidence compact defense phrase wrapping
    const defAxis = LAND_AXES.find((a) => a.key === 'defense')!;
    const evHtml = renderToStaticMarkup(
      h(
        StaticRouter,
        { location: '/compare' },
        h(
          'table',
          null,
          h(
            'tbody',
            null,
            h(CompareEvidence, {
              panelId: 'ev-def-1871',
              axis: defAxis,
              axisIndex: 5,
              goldState: 'full',
              a: civByEn('Jurchens')!,
              b: civByEn('Persians')!,
              entryA: a4Full.civs.Jurchens!,
              entryB: a4Full.civs.Persians!,
            }),
          ),
        ),
      ),
    );
    expect(evHtml).toContain('<span class="num nw">自愈 500 HP/分</span>');
    expect(evHtml).toContain('<span class="num nw">额外伤 −25%</span>');
  });
});

describe('Issue 1871 AC-4 & AC-5: Wu Sitting Tiger siege anti-building projMult, rubric & byte-stable naval/monk+eco', () => {
  it('applies projMult to siege antiBldgO for Wu 1942 and Rocket Carts without shifting anti-unit multi-proj siege', () => {
    const wuOff = evalUnitPowerAt('siege', 1942, 'Wu', 4, 1081);
    const wuOn = evalUnitPowerAt('siege', 1942, 'Wu', 4);
    expect(wuOn.aoe.effProj).toBe(3);
    expect((wuOn.power / wuOff.power - 1) * 100).toBeCloseTo(9.83, 2);
    expect(a4Full.civs.Wu!.axes.siege.score).toBe(2.5);
    expect(a4Full.civs.Wu!.axes.siege.unmodeled).toEqual(['重型弩炮：直线穿透']);
    expect(detectUnitUnmodeled({ unit: CORE.unitById[1942]!, civ: 'Wu', age: 4, selectedTechs: wuOn.selTechs }).some((m) => m.pill.includes('卧虎'))).toBe(
      true,
    );

    // Rocket Carts with Shinkichon gain monotonically
    const korOff = evalUnitPowerAt('siege', 1907, 'Koreans', 4, 445);
    const korOn = evalUnitPowerAt('siege', 1907, 'Koreans', 4);
    expect(korOn.power).toBeGreaterThan(korOff.power);

    // Verify all 24 siege units finite
    const siegeIds = [...new Set(ALL_MIL_BRANCHES.siege.flatMap((b) => b.unitIds))];
    expect(siegeIds).toHaveLength(24);
    for (const uid of siegeIds) {
      const u = CORE.unitById[uid]!;
      const rank = buildUnitCivRank(simCtx, u, 4);
      for (const row of rank.rows) {
        expect(Number.isFinite(row.hp)).toBe(true);
      }
    }
  });

  it('locks byte-stable naval JSONs, monk+economy 6-slice hashes, and rubric 4-card contract', () => {
    const navalExpected: Record<string, string> = {
      'civ_evaluation_naval_a2.json': '7abae25e2ff001457ef53c60c7f89ae109fb8a5f72e19ab1790bea633976449d',
      'civ_evaluation_naval_a3.json': 'e0e758d72683bc5fb5c4d1ac34dec602db0f8b753729a1730dc21f6ab780d13f',
      // Updated after #1919 removed spurious linear pass-through unmodeled tag on Lou Chuan (id 1948).
      'civ_evaluation_naval_a4.json': 'e9137a175f544b01594e4dff4c7ea4917571bc9874a98e5f5ba712541e907377',
    };
    for (const [file, hash] of Object.entries(navalExpected)) {
      expect(sha256(readFileSync(`data/game/${file}`, 'utf8')), file).toBe(hash);
    }

    const monkEcoHashes: Record<string, [CivEvaluationData, string]> = {
      a4_full: [a4Full, '3d7ae0d379d5dc2395e866c834df0e87354e531181d1a5ad7870a8a40d12a45e'],
      a4_none: [a4None, 'dceab03c04202c49418c085539ab04a1e8a0192fdfe27fa7cd12ff18fb3b9d99'],
      a3_full: [a3Full, '4a96e64d8b9a7b2325c68ac0e9fabab96c26b0eec2b493b0f16ba3ab171ca979'],
      a3_none: [a3None, '0ef4bc73c017832d91ec37561dcf4387e07678e3e504aafd3036584f4ff16358'],
      a2_full: [a2Full, 'e8fccc90ccca962a421b022e784d99357ee07688aab8c98addc11dea7ebd3e81'],
      a2_none: [a2None, 'd741204adebfcf59e70c2bbd41dc6ce1ef9ab5d11119b5bcaff2f5c01864068c'],
    };
    for (const [key, [data, hash]] of Object.entries(monkEcoHashes)) {
      const proj = JSON.stringify(
        Object.fromEntries(
          civs.map((c) => {
            const entry = data.civs[c.en]!;
            return [
              c.en,
              {
                scores: [entry.scores[4], entry.scores[6]],
                deltas: [4, 6].map((i) => entry.deltas?.[i] ?? null),
                axes: { monk: entry.axes.monk, economy: entry.axes.economy },
              },
            ];
          }),
        ),
      );
      expect(sha256(proj), key).toBe(hash);
    }

    const rubric = buildLandRubric('188329', '2026-10-28', { age: 4, goldState: 'full', theater: 'land' });
    expect(rubric.cards.map((c) => c.title)).toEqual([
      '1. 数据来源与非胜率声明',
      '2. 陆海解耦与 3 档时代门控',
      '3. 军事聚合与后期缺金口径',
      '4. 空轴标注与非贸易金流边界',
    ]);
    expect(rubric.cards[2]!.body).toContain('额外伤害减免按分轴、时代与兵种护甲类别的额外伤害暴露占比分级折算');
    expect(rubric.cards[3]!.body).toContain('主流攻城器额外伤害占比（80%）与稳态攻城火力基准（60 HP/游戏秒）');
  });
});
