/**
 * Issue 1563 (pinned): 7-axis land objective evaluation engine, build reproducibility,
 * anti-collapse invariant, bonus/gap taxonomy (#1627) & async loader retry/guard.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { auditMilitaryUnitPool, buildLandRubric, evaluateCivs, topLandAxes } from '../../src/domain/civEvaluation';
import { evaluateEconomyAxis, GENERIC_GATHER_11, isExtraVillagerEcoRow, isGsEcoRow, isPostTcEcoRow } from '../../src/domain/civEvaluationEco';
import {
  ALL_MIL_BRANCHES,
  computeEffectiveMissing,
  computeUnitPower,
  evaluateMilitaryAxes,
  EXCLUDED_MIL_UNIT_IDS,
  NON_COMBAT_BONUS_CLASSES,
} from '../../src/domain/civEvaluationMilitary';
import { buildMilitaryGaps } from '../../src/domain/civEvaluationMilitaryEvidence';
import { AXIS_BONUS_RE } from '../../src/domain/civEvaluationPool';
import {
  DEF_TECH_IDS,
  evaluateDefenseAxis,
  evaluateMonkAxis,
  MONK_DIFF_TECH_IDS,
  RELIGIOUS_UNIT_IDS,
  simulateUniqueDefBuilding,
  UNIQUE_DEF_BLDG_IDS,
  WARRIOR_PRIEST_ID,
} from '../../src/domain/civEvaluationSystems';
import {
  ALL_LAND_SLICES,
  DEFAULT_LAND_SLICE,
  evalClamp,
  evalQuantile,
  evalRankPercentile,
  evalRound1,
  LAND_AXES,
  landSliceKey,
  type CivEvaluationData,
  type LandEvalSliceKey,
} from '../../src/domain/civEvaluationTypes';
import { CUMAN_MERCENARY_KIPCHAK_ID } from '../../src/domain/gameIds';
import { makeSimContext } from '../../src/domain/simulator';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { buildCivEvaluation, civEvaluationDestForSlice, DEFAULT_CIV_EVALUATION_DEST, formatCivEvaluationJson, loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const evaluated = evaluateCivs(ctx, DEFAULT_LAND_SLICE);
const pinnedText = readFileSync(DEFAULT_CIV_EVALUATION_DEST, 'utf8');
const pinned = JSON.parse(pinnedText) as CivEvaluationData;

describe('Issue 1563: 陆战 7 维客观评估引擎、数据复现与正则/短板清洗', () => {
  it('197 陆战单位池审计、数学辅助、分模块直调、防御独建与僧侣/经济口径准确', () => {
    const audit = auditMilitaryUnitPool(CORE);
    expect(audit).toMatchObject({ duplicates: [], unassigned: [], missingInCore: [], assignedCount: 197, religiousCount: 3 });
    expect([RELIGIOUS_UNIT_IDS.has(WARRIOR_PRIEST_ID), EXCLUDED_MIL_UNIT_IDS.has(CUMAN_MERCENARY_KIPCHAK_ID)]).toEqual([true, true]);
    for (const branches of Object.values(ALL_MIL_BRANCHES)) for (const b of branches) expect(b.unitIds).not.toContain(CUMAN_MERCENARY_KIPCHAK_ID);

    expect([evalClamp(12, 0, 10), evalRound1(8.56), evalRankPercentile(5, [1, 3, 5, 7]), evalQuantile([10, 20, 30], 0.5), NON_COMBAT_BONUS_CLASSES.size]).toEqual([
      10, 8.6, expect.closeTo(2 / 3), 20, 11,
    ]);
    const simCtx = makeSimContext(CORE.techs, ctx.trees);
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
    for (const [en, entry] of Object.entries(monkDirect)) {
      expect(entry.ownedTechs.length + entry.missingTechs.length, en).toBe(10);
      expect('gaps' in entry).toBe(false);
    }
    expect(monkDirect.Aztecs!.score).toBeGreaterThanOrEqual(9.0);

    expect([isGsEcoRow({ name: 'C-Bonus, Cheap buildings' }), isGsEcoRow({ name: 'GS +2 villagers' }), isPostTcEcoRow({ name: 'Post-TC +50f' })]).toEqual([false, true, true]);
    for (const ex of ['Armenians', 'Georgians', 'Gurjaras', 'Huns']) expect((ECO.civEco[ex] ?? []).filter(isExtraVillagerEcoRow)).toHaveLength(0);
    for (const inc of ['Chinese', 'Mayans', 'Bengalis', 'Wei']) expect((ECO.civEco[inc] ?? []).filter(isExtraVillagerEcoRow).length).toBeGreaterThan(0);
    const ecoDirect = evaluateEconomyAxis(ctx, 4);
    expect([ecoDirect.Khmer!.score, ecoDirect.Persians!.score]).toEqual([7.2, 8.9]);
  });

  it('56 国 7 轴反塌缩、JSON 字节复现性、三部曲接口及 #1627 正则/官方短板名守恒', () => {
    expect(Object.keys(evaluated.civs)).toHaveLength(56);
    for (let i = 0; i < LAND_AXES.length; i++) {
      const vals = Object.values(evaluated.civs).map((c) => c.scores[i]!);
      let maxIn2 = 0;
      for (let lo = 0; lo <= 80; lo++) maxIn2 = Math.max(maxIn2, vals.filter((v) => v >= lo / 10 - 1e-9 && v <= (lo + 20) / 10 + 1e-9).length);
      expect(maxIn2 / vals.length, LAND_AXES[i]!.key).toBeLessThan(0.8);
    }
    expect(topLandAxes(evaluated.civs.Turks!)[0]?.key).toBe('ranged');
    for (const meso of ['Aztecs', 'Incas', 'Mayans', 'Muisca', 'Tupi']) expect(evaluated.civs[meso]!.axes.cavalry.status).toBe('none');
    expect(evaluated.civs.Mapuche!.axes.cavalry.score).toBeGreaterThan(0);

    expect(formatCivEvaluationJson(evaluated)).toBe(pinnedText);
    expect(buildCivEvaluation(ctx, { civList: ['Turks', 'Franks'] }).civs.Turks!.scores).toEqual(pinned.civs.Turks!.scores);
    expect(() => evaluateCivs(ctx, { age: 4, goldState: 'full', theater: 'naval' })).toThrow(/naval/i);
    expect(buildLandRubric('188329', '2026-10-28').cards).toHaveLength(4);

    // #1627 轴加成正则与短板官方译名校验
    const hits = { cavalry: 0, ranged: 0, infantry: 0, siege: 0 };
    for (const c of ctx.civs) for (const line of c.bon) {
      if (AXIS_BONUS_RE.cavalry.test(line)) hits.cavalry++;
      if (AXIS_BONUS_RE.ranged.test(line)) hits.ranged++;
      if (AXIS_BONUS_RE.infantry.test(line)) hits.infantry++;
      if (AXIS_BONUS_RE.siege.test(line)) hits.siege++;
    }
    expect(hits).toEqual({ cavalry: 23, ranged: 27, infantry: 25, siege: 12 });

    const allLand = Object.fromEntries(ALL_LAND_SLICES.map((s) => [landSliceKey(s.age, s.goldState), JSON.parse(readFileSync(civEvaluationDestForSlice(s), 'utf8')) as CivEvaluationData])) as Record<LandEvalSliceKey, CivEvaluationData>;
    const deprecated = new Set(['缺骑兵板甲', '缺步兵板甲', '缺弓兵环甲', '缺弓兵皮甲', '缺轻骑兵', '缺轻骑兵/翼骑兵']);
    const officialTechZh = new Set(CORE.techs.map((t) => t.zh));
    const officialUnitZh = new Set(CORE.units.map((u) => u.zh));
    const allowed = new Set(['缺轻型骑兵/翼骑兵', '缺重装骑士线', '缺重骑线', '缺长枪兵、长戟兵', '缺冲车/攻城象线', '缺投石车/火箭推车线', '本文明无可用骑兵支线', '本文明无可用本维支线', '轻型骑兵缺血统（未达常规满科技血统线）']);
    for (const [sk, slice] of Object.entries(allLand)) {
      expect(slice.civs.Romans!.axes.ranged.bonuses.join(' ')).not.toContain('蝎式弩');
      for (const [en, entry] of Object.entries(slice.civs)) {
        for (const ax of ['cavalry', 'ranged', 'infantry', 'siege'] as const) {
          expect(new Set(entry.axes[ax].gaps).size, `${sk} ${en}.${ax}`).toBe(entry.axes[ax].gaps.length);
          for (const g of entry.axes[ax].gaps) {
            expect(deprecated.has(g), g).toBe(false);
            if (!allowed.has(g)) expect(officialTechZh.has(g.slice(1)) || officialUnitZh.has(g.slice(1)), g).toBe(true);
          }
        }
      }
    }
    expect(buildMilitaryGaps('cavalry', 4, 'none', new Map(), {}, [], false, CORE)).toEqual([
      `缺${CORE.unitById[546]!.zh}/${CORE.unitById[441]!.zh}`, `缺${CORE.techById[435]!.zh}`, `缺${CORE.techById[80]!.zh}`, `缺${CORE.techById[75]!.zh}`,
    ]);
  }, 30_000);
});

describe('Issue 1563: 懒加载校验与并发防驱逐', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('旧失败 reload 不驱逐新 pending 请求，非法 schemaVersion 被守卫拒绝', async () => {
    let rejectOld!: (e: Error) => void;
    let resolveNew!: (r: Response) => void;
    const fetchMock = vi.fn().mockReturnValueOnce(new Promise<Response>((_, r) => { rejectOld = r; })).mockReturnValueOnce(new Promise<Response>((r) => { resolveNew = r; }));
    vi.stubGlobal('fetch', fetchMock);
    const { loadCivEvaluation } = await import('../../src/data/civEvaluation');
    const a = loadCivEvaluation(true);
    const caught = a.catch(() => undefined);
    const b = loadCivEvaluation(true);
    rejectOld(new Error('old failed'));
    await caught;
    expect(loadCivEvaluation()).toBe(b);
    resolveNew(new Response(pinnedText));
    await expect(b).resolves.toHaveProperty('meta.patch', pinned.meta.patch);

    const bad = { ...structuredClone(pinned), schemaVersion: 999 };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(bad)));
    await expect(loadCivEvaluation(true)).rejects.toThrow(/校验/);
  });
});
