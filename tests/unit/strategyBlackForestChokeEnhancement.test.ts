/** 黑森林窄口增强全 56 国 5 维炮火、6 处勘误、168/168 真实接收端与导入白名单守卫（issue 2781）。 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 脚本无类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import dataSources from '../../data/sources/data_sources.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { decodeMixedDuel } from '../../src/domain/mixedDuelParams';
import { checkSim2dEligibility } from '../../src/domain/sim2d/eligibility';
import { makeSimContext } from '../../src/domain/simulator';
import {
  canBfChokeUnitCutTrees,
  computeBfChokeFirepower,
} from '../../src/domain/strategyBlackForestChokeFirepower';
import { buildBfChokeCardRows } from '../../src/domain/strategyBlackForestChokeFirepowerText';
import { buildBfChokeMixPlan } from '../../src/domain/strategyBlackForestChokeMix';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { buildMixedSideTechCountView } from '../../src/features/duel/logic/mixedTechCounts';
import { trees } from './helpers';

const NON_COMBAT_TECH_BLOCKLIST = new Set([
  488, 499, 514, 625, 782, 785, 835, 1380, 1496, 834, 924, 689, 373,
]);

const EXPECTED_TIER_A_IMPERIAL = [
  'Bohemians',
  'Britons',
  'Danes',
  'Ethiopians',
  'Gurjaras',
  'Hindustanis',
  'Italians',
  'Jurchens',
  'Khitans',
  'Khmer',
  'Koreans',
  'Portuguese',
  'Shu',
  'Tatars',
  'Turks',
  'Wu',
];

const BF_PROD_FILES = [
  'src/domain/strategyBlackForestChoke.ts',
  'src/domain/strategyBlackForestChokeFirepower.ts',
  'src/domain/strategyBlackForestChokeFirepowerText.ts',
  'src/domain/strategyBlackForestChokeMix.ts',
  'src/features/strategy/components/StrategyBlackForestChokeFirepowerCard.tsx',
  'src/features/strategy/components/StrategyBlackForestChokePanel.tsx',
  'src/features/strategy/adapters/blackForestChokeAdapter.tsx',
  'src/features/strategy/components/blackForestChokeComparison.ts',
] as const;

const FORBIDDEN_DIRECT_RE = /(productionToDuel|unitBlast|unitAoeProfile|secondaryProjectileModel|civFormations|\/sim2d\/|features\/duel\/)/u;
const FORBIDDEN_CLOSURE_RE = /^(src\/domain\/(productionToDuel|unitBlast|secondaryProjectileModel|civFormations)\.ts|src\/domain\/sim2d\/(engine|workerClient|index|projectiles)\.ts|src\/domain\/sim2d\/specialMechs\/|src\/features\/duel\/)/u;

function unitBy(civ: string, age: 2 | 3 | 4, id: number) {
  return computeBfChokeFirepower(CORE, trees, civ, age).units.find((u) => u.unitId === id);
}

describe('Black Forest chokepoint 5D firepower & 6 fact corrections (issue 2781)', () => {
  it('matches exact 16 Tier A civs at Imperial Age with zero false positives or misses', () => {
    const hits = civs
      .filter((c) => computeBfChokeFirepower(CORE, trees, c.en, 4).isTierA)
      .map((c) => c.en)
      .sort();
    expect(hits).toEqual(EXPECTED_TIER_A_IMPERIAL);
  });

  it('verifies all 6 DE 188329 fact corrections and remaining Tier A metrics', () => {
    // 1. Danes T1483: 588 8 -> 10 (dual required), building bonus x1.40 not overwritten by T377 x1.20
    const dan588 = unitBy('Danes', 4, 588)!;
    expect(dan588.baseRange).toBe(8);
    expect(dan588.seRangeDelta).toBe(1);
    expect(dan588.uniqueRangeDelta).toBe(1);
    expect(dan588.effectiveRange).toBe(10);
    expect(dan588.uniqueBuildingBonusMul).toBeCloseTo(1.4, 6);
    expect(dan588.uniqueBuildingBonusTechId).toBe(1483);

    // 2. Koreans T445: 1907 8 -> 10, volley 10 -> 16 (no a=107 double add), rof 5.00s, no 588/550
    const korFp = computeBfChokeFirepower(CORE, trees, 'Koreans', 4);
    expect(korFp.units.some((u) => u.unitId === 550 || u.unitId === 588)).toBe(false);
    const kor1907 = korFp.units.find((u) => u.unitId === 1907)!;
    expect(kor1907.effectiveRange).toBe(10);
    expect(kor1907.baseVolley).toBe(10);
    expect(kor1907.effectiveVolley).toBe(16);
    expect(kor1907.effectiveRof).toBeCloseTo(5.0, 2);

    // 3. Shu T1069: 1962 5->7, nested form 1980 9->12, 492 1->3, 1942 14->15
    const shuFp = computeBfChokeFirepower(CORE, trees, 'Shu', 4);
    const shu1962 = shuFp.units.find((u) => u.unitId === 1962)!;
    const shu1980 = shuFp.units.find((u) => u.unitId === 1980)!;
    const shu492 = shuFp.units.find((u) => u.unitId === 492)!;
    const shu1942 = shuFp.units.find((u) => u.unitId === 1942)!;
    expect([shu1962.baseVolley, shu1962.effectiveVolley, shu1962.effectiveRange]).toEqual([5, 7, 7]);
    expect([shu1980.isSubform, shu1980.baseVolley, shu1980.effectiveVolley, shu1980.effectiveRange]).toEqual([true, 9, 12, 7]);
    expect([shu492.baseVolley, shu492.effectiveVolley]).toEqual([1, 3]);
    expect([shu1942.baseRange, shu1942.effectiveRange]).toEqual([14, 15]);
    expect(buildBfChokeCardRows(shuFp).length).toBeLessThanOrEqual(4);

    // 4. Wu T1081: 1942 14 tiles, 1->3 (ignores empty cls=54 target placeholder)
    const wu1942 = unitBy('Wu', 4, 1942)!;
    expect([wu1942.effectiveRange, wu1942.baseVolley, wu1942.effectiveVolley]).toEqual([14, 1, 3]);

    // 5. Khitans 1923: 10->11, blast 0.50, cannot cut trees; 1907 9/10/1.25/can cut
    const khi1923 = unitBy('Khitans', 4, 1923)!;
    const khi1907 = unitBy('Khitans', 4, 1907)!;
    expect([khi1923.effectiveRange, khi1923.effectiveBlast, khi1923.canCutTrees]).toEqual([11, 0.5, false]);
    expect([khi1907.effectiveRange, khi1907.effectiveVolley, khi1907.effectiveBlast, khi1907.canCutTrees]).toEqual([9, 10, 1.25, true]);

    // 6. Jurchens 1911: Castle age early T377 6->7, blast 0.65, friendly fire 25%; 1904 7->8; no T997 injection
    const jur1911c = unitBy('Jurchens', 3, 1911)!;
    const jur1904c = unitBy('Jurchens', 3, 1904)!;
    expect(jur1911c.seEarlyCastle).toBe(true);
    expect([jur1911c.effectiveRange, jur1911c.effectiveBlast, jur1911c.effectiveFriendlyFirePct]).toEqual([7, 0.65, 25]);
    expect(jur1904c.effectiveRange).toBe(8);
    expect(jur1911c.uniqueTechIds).not.toContain(997);

    // Remaining Tier A precision spot checks
    expect(unitBy('Turks', 4, 36)!.effectiveRange).toBe(14);
    expect(unitBy('Turks', 4, 280)!.effectiveBlast).toBe(1.0);
    expect(unitBy('Huns', 4, 280)!.effectiveBlast).toBe(1.0);
    expect([unitBy('Khmer', 4, 542)!.effectiveRange, unitBy('Khmer', 4, 542)!.effectiveVolley]).toEqual([9, 2]);
    expect([unitBy('Khmer', 4, 1122)!.effectiveRange, unitBy('Khmer', 4, 1122)!.effectiveVolley]).toEqual([6, 2]);
    expect(unitBy('Khmer', 3, 1120)!.canCutTrees).toBe(true);
    expect(unitBy('Bohemians', 4, 36)).toBeUndefined();
    expect(unitBy('Bohemians', 4, 1709)!.effectiveBlast).toBe(0.7);
    expect([unitBy('Bohemians', 4, 1706)!.effectiveRange, unitBy('Bohemians', 4, 1706)!.effectiveVolley]).toEqual([7, 6]);
    expect(unitBy('Ethiopians', 4, 548)).toBeUndefined();
    expect(unitBy('Ethiopians', 4, 588)!.effectiveBlast).toBeCloseTo(1.95, 6);
    expect(unitBy('Ethiopians', 4, 36)!.effectiveBlast).toBeCloseTo(0.95, 6);
    expect([unitBy('Britons', 4, 331)!.effectiveBlast, unitBy('Britons', 4, 331)!.effectiveAcc]).toEqual([0.5, 100]);
    expect(unitBy('Tatars', 4, 331)!.effectiveRange).toBe(19);
    expect(unitBy('Hindustanis', 4, 5)!.effectiveRange).toBe(9);
    expect([unitBy('Portuguese', 4, 1003)!.effectiveRange, unitBy('Portuguese', 4, 1003)!.effectiveVolley, unitBy('Portuguese', 4, 1003)!.guidance?.techId]).toEqual([8, 6, 573]);
    expect(unitBy('Portuguese', 4, 36)!.guidance?.techId).toBe(573);
    expect([unitBy('Italians', 4, 5)!.techPassThroughRatio, unitBy('Italians', 4, 5)!.effectiveAcc]).toEqual([0.15, 90]);
    expect(unitBy('Gurjaras', 3, 1741)!.inherentPassThroughRatio).toBe(1);
    expect(unitBy('Gurjaras', 4, 1743)!.inherentPassThroughRatio).toBe(1);
  });

  it('derives exact 7 tree-cut units, castle splash coverage, and u.from_ dedup for all 56 civs', () => {
    const cutIds = CORE.units.filter((u) => canBfChokeUnitCutTrees(u)).map((u) => u.id).sort((a, b) => a - b);
    expect(cutIds).toEqual([331, 550, 588, 1120, 1122, 1907, 1942]);

    let castle280 = 0;
    let castle1904 = 0;
    let impSO = 0;
    for (const c of civs) {
      const fp3 = computeBfChokeFirepower(CORE, trees, c.en, 3);
      if (fp3.units.some((u) => u.unitId === 280 && u.effectiveBlast === 1)) castle280 += 1;
      if (fp3.units.some((u) => u.unitId === 1904 && u.effectiveBlast === 1)) castle1904 += 1;
      const fp4 = computeBfChokeFirepower(CORE, trees, c.en, 4);
      if (fp4.units.some((u) => u.unitId === 588)) {
        impSO += 1;
        expect(fp4.units.some((u) => u.unitId === 550), `${c.en} deduped 550`).toBe(false);
      }
      expect(buildBfChokeCardRows(fp3).length, `${c.en}@3 rows`).toBeLessThanOrEqual(4);
      expect(buildBfChokeCardRows(fp4).length, `${c.en}@4 rows`).toBeLessThanOrEqual(4);
    }
    expect(castle280).toBe(52);
    expect(castle1904).toBe(4);
    expect(impSO).toBe(15);
  });

  it('passes all 168/168 real mixed duel receiver assertions with Portuguese 359x16/1003x6/36x3 & zero tech leaks', () => {
    const simCtx = makeSimContext(CORE.techs, trees);
    let maxPreviewLen = 0;
    let checked = 0;

    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        const plan = buildBfChokeMixPlan(CORE, trees, c.en, age, dataSources);
        expect(plan.ok, `${c.en}@${age}`).toBe(true);
        if (!plan.ok) continue;

        expect(plan.href, `${c.en}@${age} no opp`).not.toContain('opp=');
        const sp = new URLSearchParams(plan.href.split('?')[1]);
        expect(sp.get('tf'), `${c.en}@${age} tf=c`).toBe('c');
        expect(sp.has('mb'), `${c.en}@${age} no mb`).toBe(false);
        expect(plan.techIds.some((id) => NON_COMBAT_TECH_BLOCKLIST.has(id)), `${c.en}@${age} no blocked techs`).toBe(false);

        if (age === 2) {
          expect(plan.rows).toHaveLength(2);
          expect(plan.totalQty).toBe(20);
        } else if (age === 3) {
          expect(plan.rows).toHaveLength(3);
          expect(plan.totalQty).toBeGreaterThanOrEqual(20);
          expect(plan.totalQty).toBeLessThanOrEqual(24);
        } else {
          expect(plan.rows).toHaveLength(3);
          expect(plan.totalQty).toBeGreaterThanOrEqual(17);
          expect(plan.totalQty).toBeLessThanOrEqual(30);
        }

        const dec = decodeMixedDuel(sp);
        expect(dec.errors, `${c.en}@${age} decode`).toEqual([]);
        expect(dec.bPending, `${c.en}@${age} bPending`).toBe(true);
        expect(dec.input.a.relics, `${c.en}@${age} no relics`).toBeUndefined();
        expect(dec.input.friendlyFire, `${c.en}@${age} no ff=0`).toBeUndefined();
        expect(dec.input.a.kite, `${c.en}@${age} no kite`).toBeUndefined();

        const sideView = resolveMixedSide(simCtx, CORE, dec.input.a, 'a');
        expect(sideView.errors, `${c.en}@${age} sideView`).toEqual([]);
        const analysis = analyzeMixedTechIssues(CORE, dec.input.a, sideView);
        expect(analysis.inapplicable, `${c.en}@${age} inapplicable`).toEqual([]);
        expect(analysis.conditional, `${c.en}@${age} conditional`).toEqual([]);
        const countView = buildMixedSideTechCountView({
          core: CORE,
          input: dec.input.a,
          sideView,
          techAnalysis: analysis,
        });
        expect(countView.invalidCount, `${c.en}@${age} invalidCount`).toBe(0);
        expect(countView.costCount, `${c.en}@${age} costCount`).toBe(0);
        expect(sideView.army, `${c.en}@${age} army`).not.toBeNull();
        expect(
          checkSim2dEligibility({ a: sideView.army!, b: sideView.army!, options: { terrain: 'chokepoint' } }),
          `${c.en}@${age} sim2d`,
        ).toBeNull();

        maxPreviewLen = Math.max(maxPreviewLen, plan.previewText.length);
        checked += 1;
      }
    }

    expect(checked).toBe(168);
    expect(maxPreviewLen).toBeLessThanOrEqual(64);

    // Explicit Portuguese Imperial assertion (Review R1 P2-1: Arquebus guidance qualifies unit 36)
    const pt4 = buildBfChokeMixPlan(CORE, trees, 'Portuguese', 4, dataSources);
    expect(pt4.ok).toBe(true);
    if (pt4.ok) {
      expect(pt4.rows.map((r) => [r.unitId, r.qty])).toEqual([
        [359, 16],
        [1003, 6],
        [36, 3],
      ]);
      expect(pt4.techIds).toHaveLength(9);
    }

    // Explicit Shu Imperial verbatim preview assertion
    const shu4 = buildBfChokeMixPlan(CORE, trees, 'Shu', 4, dataSources);
    expect(shu4.ok).toBe(true);
    if (shu4.ok) {
      expect(shu4.rows.map((r) => [r.unitId, r.qty])).toEqual([
        [359, 16],
        [1962, 6],
        [550, 4],
      ]);
      expect(shu4.techIds).toHaveLength(15);
      expect(shu4.previewText).toBe('己方 长戟兵 ×16 战车 ×6 中型投石车 ×4 含帝王战斗科技 15 项 固定 4 格窄口，另选 B 方');
    }
  });

  it('enforces strict static import whitelist and acyclic split across all 8 black-forest production files', () => {
    for (const rel of BF_PROD_FILES) {
      const abs = resolve(rel);
      const src = readFileSync(abs, 'utf8');
      const edges = parseImports(abs, src) as { to: string | null; dynamic: boolean; typeOnly: boolean }[];
      for (const e of edges) {
        if (!e.to) continue;
        expect(FORBIDDEN_DIRECT_RE.test(e.to), `${rel} directly imported ${e.to}`).toBe(false);
      }
    }

    const coreEdges = parseImports(
      resolve('src/domain/strategyBlackForestChoke.ts'),
      readFileSync(resolve('src/domain/strategyBlackForestChoke.ts'), 'utf8'),
    ) as { to: string | null }[];
    expect(coreEdges.some((e) => e.to?.includes('strategyBlackForestChokeFirepowerText'))).toBe(false);
    expect(coreEdges.some((e) => e.to?.includes('strategyBlackForestChokeMix'))).toBe(false);

    // Recursive static closure guard (excluding type-only & dynamic imports)
    const seen = new Set<string>();
    const queue: string[] = [...BF_PROD_FILES];
    while (queue.length > 0) {
      const rel = queue.shift()!;
      if (seen.has(rel)) continue;
      seen.add(rel);
      if (!/\.(?:ts|tsx|js|jsx|mjs|cjs)$/u.test(rel)) continue;
      const abs = resolve(rel);
      const edges = parseImports(abs, readFileSync(abs, 'utf8')) as { to: string | null; dynamic: boolean; typeOnly: boolean }[];
      for (const e of edges) {
        if (e.to && !e.dynamic && !e.typeOnly && !seen.has(e.to)) queue.push(e.to);
      }
    }
    const leaked = [...seen].filter((f) => FORBIDDEN_CLOSURE_RE.test(f));
    expect(leaked, 'forbidden transitive static leaks').toEqual([]);
  });
});
