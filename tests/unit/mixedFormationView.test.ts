import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { TREBUCHET_UNIT_ID } from '../../src/domain/gameIds';
import { evaluateFormationBatch } from '../../src/domain/formationBatch';
import { coScaleFormationDuelPair } from '../../src/domain/formationDuelScale';
import { solveFormationImperialSteady } from '../../src/domain/formationImperialSteady';
import { defaultFormationSteadyValues } from '../../src/domain/formationSteadyRoute';
import { freeProductionTechs } from '../../src/domain/production';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { makeSimContext } from '../../src/domain/simulator';
import { loadTrees } from '../../src/data';
import { runSim2d } from '../../src/domain/sim2d/engine';
import { checkSim2dEligibility } from '../../src/domain/sim2d/eligibility';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { buildDuelBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import {
  buildSingleBASnapshot,
  computeMixedSingleBPreview,
  computeMixedSteadyPairPreview,
  listFormalAgeOptions,
  listFormalImperialOptions,
  loadMixedSteadyEngine,
  resolveDynamicReseedAvailability,
} from '../../src/features/duel/logic/mixedSteadyLoad';
import { isPresetSelectableMixedTech, resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { analyzeMixedTechIssues } from '../../src/features/duel/logic/mixedInvalidTechs';
import { militaryTechAge } from '../../src/domain/availabilityAge';
import { MIXED_RULE } from '../../src/domain/mixedFight';
import { mixedDataVersion } from '../../src/domain/mixedDuelParams';
import { DATA_SOURCES } from '../../src/data/sources';
import type { Sim2dBuildingSummary } from '../../src/domain/sim2d/types';
import { mixedSideHasMeleeFront } from '../../src/features/duel/logic/duelKiteView';
import type { Resolved } from '../../src/features/duel/logic/duelSide';
import type { MixedRowView, MixedSideView } from '../../src/features/duel/logic/mixedDuel';
import {
  buildMixedRowMoveFeedback,
  buildSim2dDeployItems,
  computeMixedRowRoleTags,
  isMixedAnalyticFallback,
  sideHasFieldRowIssue,
} from '../../src/features/duel/logic/mixedFormationView';
// @ts-expect-error scripts/ci-scope.mjs is a native Node ESM module without declaration.
import { duelCssOnly } from '../../scripts/ci-scope.mjs';

const row = (name: string, ranged: boolean): MixedRowView => ({
  resolved: {
    F: {
      name,
      ranged,
      hp: 100,
      rof: 2,
      acc: 1,
      rng: ranged ? 5 : 0,
      cost: {},
      attack: { 近战: 1 },
      armor: { 近战: 0, 穿刺: 0 },
      canAttack: true,
      contact: { radiusX: 0.25, radiusY: 0.25, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true },
    } as Resolved['F'],
  } as Resolved,
});
const blankRow = (): MixedRowView => ({});

function view(rows: MixedRowView[], fields: string[] = [], side: 'a' | 'b' = 'a'): MixedSideView {
  return {
    errors: fields.map((field) => ({ field: `mix-${side}-${field}`, message: 'err' })),
    rows,
    techs: [],
    army: null,
    total: null,
  };
}

const building = (buildingIndex: number, placement: 'front' | 'middle' | 'rear', name: string, garrisonInitial = 0, relicCount = 0): Sim2dBuildingSummary =>
  ({
    buildingIndex,
    bid: 79,
    name,
    placement,
    alive: true,
    hp: 1000,
    maxHp: 1000,
    garrisonInitial,
    relicCount,
  }) as Sim2dBuildingSummary;

describe('mixed formation view helpers', () => {
  it('detects analytic fallback from predicted overcap or fallback outcome', () => {
    expect(isMixedAnalyticFallback(undefined)).toBe(false);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: false, outcome: null })).toBe(false);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: true, outcome: null })).toBe(true);
    expect(isMixedAnalyticFallback({ phase: 'result', predictedOverCap: false, outcome: { engineKind: 'analytic-fallback' } as never })).toBe(true);
  });

  it('treats unresolved rows and row/civ/age field errors as invalid, without crossing sides', () => {
    expect(sideHasFieldRowIssue(view([row('弩手', true)]), 'a')).toBe(false);
    expect(sideHasFieldRowIssue(view([row('弩手', true), blankRow()]), 'a')).toBe(true);
    for (const field of ['civ', 'age', 'rows', 'unit-0', 'qty-2']) expect(sideHasFieldRowIssue(view([row('弩手', true)], [field]), 'a')).toBe(true);
    expect(sideHasFieldRowIssue(view([row('弩手', true)], ['techs']), 'a')).toBe(false);
    const bOnly = view([row('弩手', true)], ['unit-0'], 'b');
    expect(sideHasFieldRowIssue(bOnly, 'a')).toBe(false);
    expect(sideHasFieldRowIssue(bOnly, 'b')).toBe(true);
  });

  it('computes role tags from class counts and hides them in fallback or invalid states', () => {
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)]), 'a', false)).toEqual([
      { kind: 'unique-class', label: '远程在后' },
      { kind: 'unique-class', label: '近战在前' },
    ]);
    expect(computeMixedRowRoleTags(view([row('长枪兵', false), row('弩手', true), row('剑士', false)]), 'a', false)).toEqual([
      { kind: 'group', cls: '近战', groupIndex: 1 },
      { kind: 'unique-class', label: '远程在后' },
      { kind: 'group', cls: '近战', groupIndex: 2 },
    ]);
    expect(computeMixedRowRoleTags(view([row('长枪兵', false)]), 'a', false)).toEqual([{ kind: 'single', label: '近战' }]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)]), 'a', true)).toEqual([null, null]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), blankRow()]), 'a', false)).toEqual([null, null]);
    expect(computeMixedRowRoleTags(view([row('弩手', true), row('长枪兵', false)], ['qty-1']), 'a', false)).toEqual([null, null]);
  });

  it('builds exact move feedback and preserves seeds only for valid cross-class swaps', () => {
    const cross = view([row('弩手', true), row('长枪兵', false)]);
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: false })).toEqual({
      announcement: 'A 方弩手已移至第 2 行。2D 起始站位不变。',
      preserveSeed: true,
    });
    const same = view([row('长枪兵', false), row('剑士', false)]);
    expect(buildMixedRowMoveFeedback({ label: 'B 方', view: same, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: false })).toEqual({
      announcement: 'B 方长枪兵已移至第 2 行。两行近战已交换前后位置。',
      preserveSeed: false,
    });
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: true, sideFieldInvalid: false })).toEqual({
      announcement: 'A 方弩手已移至第 2 行。快速解析按填写顺序估算。',
      preserveSeed: false,
    });
    expect(
      buildMixedRowMoveFeedback({
        label: 'A 方',
        view: view([row('弩手', true), blankRow()]),
        index: 0,
        target: 1,
        analyticFallback: false,
        sideFieldInvalid: false,
      }),
    ).toEqual({
      announcement: 'A 方第 1 行已移至第 2 行。',
      preserveSeed: false,
    });
    expect(buildMixedRowMoveFeedback({ label: 'A 方', view: cross, index: 0, target: 1, analyticFallback: false, sideFieldInvalid: true }).preserveSeed).toBe(
      false,
    );
  });

  it('projects the five physical layers without mutating inputs and keeps original form-row annotations', () => {
    const lines = [{ fighter: { name: '弩手', ranged: true } }, { fighter: { name: '长枪兵', ranged: false } }, { fighter: { name: '火枪手', ranged: true } }];
    const buildings = [building(2, 'rear', '后方城堡', 0, 2), building(1, 'middle', '居中箭塔', 3), building(0, 'front', '前线箭塔')];
    const items = buildSim2dDeployItems(lines, buildings);
    expect(items.map((i) => [i.layer, i.name])).toEqual([
      ['阵前', '前线箭塔'],
      ['近战', '长枪兵'],
      ['居中', '居中箭塔'],
      ['远程', '弩手'],
      ['远程', '火枪手'],
      ['阵后', '后方城堡'],
    ]);
    expect(items.filter((i) => i.kind === 'field').map((i) => (i.kind === 'field' ? i.origRowIndex : -1))).toEqual([1, 0, 2]);
    expect(buildings.map((b) => b.buildingIndex)).toEqual([2, 1, 0]);

    const middle = [building(2, 'middle', '后槽'), building(0, 'middle', '前槽')];
    expect(buildSim2dDeployItems([], middle).map((i) => (i.kind === 'building' ? i.buildingIndex : -1))).toEqual([0, 2]);
    expect(buildSim2dDeployItems([], [])).toEqual([]);
  });

  it('recognizes a melee front only from valid mixed field rows', () => {
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('长枪兵', false)]))).toBe(true);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('长枪兵', false)], ['qty-1']))).toBe(false);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), blankRow(), row('长枪兵', false)]))).toBe(true);
    expect(mixedSideHasMeleeFront(view([row('弩手', true), row('火枪手', true)]))).toBe(false);
    expect(mixedSideHasMeleeFront(view([row('长枪兵', false), row('剑士', false)]))).toBe(false);
  });

  it('keeps the formation stylesheet scoped to the duel root with full-size move targets', () => {
    const css = readFileSync('src/features/duel/mixed-formation.css', 'utf8');
    expect(duelCssOnly(null, css)).toBe(true);
    expect(css).toContain('#duel .mix-row-move');
    expect(css).toContain('width: 44px');
    expect(css).toContain('height: 44px');
    expect(css).toContain('inset: -1px');
    expect(css).toContain('#duel .mix-deploy-list');
    const mixedCss = readFileSync('src/features/duel/mixed-duel.css', 'utf8');
    expect(duelCssOnly(null, mixedCss)).toBe(true);
    const presetsCss = readFileSync('src/features/duel/mixed-presets.css', 'utf8');
    expect(duelCssOnly(null, presetsCss)).toBe(true);
  });

  it('loads Tupi vs Britons co-scaled (120 vs 87) and Persians vs Wu unscaled (106 vs 66, 17 vs 8 techs)', async () => {
    const trees = await loadTrees();
    const engine = await loadMixedSteadyEngine();
    const ctx = makeSimContext(CORE.techs, trees);
    const tupiOpts = listFormalImperialOptions('Tupi', CORE, engine.civFormations);
    const britOpts = listFormalImperialOptions('Britons', CORE, engine.civFormations);
    const tupiOpt = tupiOpts.find((o) => o.routeId === 'tupi-blackwood-halberdier')!;
    const britOpt = britOpts.find((o) => o.routeId === 'britons-imperial-arbalester-halberdier')!;
    const tb = computeMixedSteadyPairPreview({
      engine, ctx, core: CORE, trees,
      aCiv: 'Tupi', aCivZh: '图皮', aOption: tupiOpt,
      bCiv: 'Britons', bCivZh: '不列颠', bOption: britOpt,
      paceMinutes: 3, closeFarmReseed: false,
    });
    expect(tb.ok).toBe(true);
    if (!tb.ok) return;
    expect(tb.scaled).toBe(true);
    expect([tb.aOrigTotal, tb.bOrigTotal]).toEqual([156, 113]);
    expect([tb.aScaledTotal, tb.bScaledTotal]).toEqual([120, 87]);
    expect(Number(tb.origRatio)).toBeCloseTo(1.3805, 3);
    expect(Number(tb.scaledRatio)).toBeCloseTo(1.3793, 3);

    const perOpt = listFormalImperialOptions('Persians', CORE, engine.civFormations).find((o) => o.routeId === 'persians-halberdier-crossbow-zero-gold')!;
    const wuOpt = listFormalImperialOptions('Wu', CORE, engine.civFormations).find((o) => o.routeId === 'wu-jian-heiguang-frontline' && o.pick === '1946')!;
    const pw = computeMixedSteadyPairPreview({
      engine, ctx, core: CORE, trees,
      aCiv: 'Persians', aCivZh: '波斯', aOption: perOpt,
      bCiv: 'Wu', bCivZh: '吴', bOption: wuOpt,
      paceMinutes: 2, closeFarmReseed: false,
    });
    expect(pw.ok).toBe(true);
    if (!pw.ok) return;
    expect(pw.scaled).toBe(false);
    expect([pw.aOrigTotal, pw.bOrigTotal]).toEqual([106, 66]);
    expect([pw.a.techCount, pw.b.techCount]).toEqual([17, 8]);
  });

  it('runs 2D steady simulation across all 287 formal imperial routes x 3 paces (861 matches) with 0 runtime errors', async () => {
    const trees = await loadTrees();
    const ctx = makeSimContext(CORE.techs, trees);
    const dataVersion = mixedDataVersion(DATA_SOURCES);
    const envView = buildDuelBattleEnvView({ env: { elevation: 'flat', terrain: 'open', staggered: 'none' }, isOneVOne: false });
    const catalog = { core: CORE, trees };
    const entries: Array<{ civ: string; routeId: string; rows: Array<{ unitId: number; qty: number; trainCount?: number; trainLimit?: number }>; techs: string[]; pace: 4.5 | 3 | 2 }> = [];
    for (const c of civFormationContent) {
      for (const route of c.routes) {
        if (route.age !== 4 || route.candidate === true || route.style === 'fun') continue;
        const count = Math.max(1, route.units.choices?.length ?? 0);
        for (let i = 0; i < count; i += 1) {
          const group = route.units.choices?.[i];
          const unitIds = [...new Set([...route.units.core, ...(group ?? [])])];
          const heroIds = unitIds.filter((id) => CORE.unitById[id]?.trainLimit !== undefined);
          const refillIds = unitIds.filter((id) => CORE.unitById[id]?.trainLimit === undefined);
          const freeSet = freeProductionTechs(catalog, { civ: c.civ, age: 4 });
          const unlockProbe = evaluateTrainTotal(catalog, { civ: c.civ, age: 4, ageRaw: null, techs: [], rows: refillIds.map((unit) => ({ unit, qty: '1' })) });
          const unlockIds = [...new Set(unlockProbe.lines.flatMap((line) => (line.status === 'unavail' && line.needUnlockId !== null && !freeSet.has(line.needUnlockId) ? [line.needUnlockId] : [])))].sort((a, b) => a - b);
          for (const pace of [4.5, 3, 2] as const) {
            const res = solveFormationImperialSteady({
              ctx: catalog, civ: c.civ, refillUnitIds: refillIds, heroUnitIds: heroIds,
              activePaidUnlockIds: unlockIds,
              activeCostTechIds: route.costTechGuidance ? [route.costTechGuidance.techId] : [],
              roleOverrides: route.batchRoleOverrides,
              steady: { ...defaultFormationSteadyValues(false), paceMinutes: pace },
            });
            expect(res.ok).toBe(true);
            if (!res.ok || !res.allocation?.ok) continue;
            const fieldRows = res.allocation.rows
              .filter((r) => r.unitId !== TREBUCHET_UNIT_ID && r.qty > 0)
              .map((r) => ({ unitId: r.unitId, qty: r.qty, ...(CORE.unitById[r.unitId]?.trainCount ? { trainCount: CORE.unitById[r.unitId]!.trainCount } : {}) }));
            expect(fieldRows.length).toBeGreaterThan(0);
            const total = fieldRows.reduce((s, r) => s + r.qty, 0);
            expect(total).toBeLessThanOrEqual(200);
            const probe = resolveMixedSide(ctx, CORE, { civ: c.civ, age: '4', techs: [], rows: fieldRows.map((r) => ({ uid: String(r.unitId), qty: String(r.qty) })) }, 'a');
            const techs = probe.techs.filter((t) => isPresetSelectableMixedTech(t) && militaryTechAge(c.civ, t.t.id, t.t.age) <= 4).map((t) => String(t.t.id));
            entries.push({ civ: c.civ, routeId: route.id, rows: fieldRows, techs, pace });
          }
        }
      }
    }
    expect(entries).toHaveLength(287 * 3);
    let matches = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const a = entries[i]!;
      const b = entries[(i + 1) % entries.length]!;
      const co = coScaleFormationDuelPair(a.rows, b.rows, 120);
      expect(co.ok).toBe(true);
      if (!co.ok) continue;
      const aInput = { civ: a.civ, age: '4', techs: a.techs, rows: co.a.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.scaledQty) })) };
      const bInput = { civ: b.civ, age: '4', techs: b.techs, rows: co.b.rows.map((r) => ({ uid: String(r.unitId), qty: String(r.scaledQty) })) };
      const sideA = resolveMixedSide(ctx, CORE, aInput, 'a');
      const sideB = resolveMixedSide(ctx, CORE, bInput, 'b');
      expect(sideA.errors).toEqual([]);
      expect(sideB.errors).toEqual([]);
      const setup = buildMixedSimSetup({
        ctx, input: { rule: MIXED_RULE, data: dataVersion, a: aInput, b: bInput },
        aView: sideA, bView: sideB, seed: 1, isCustomSeed: true, friendlyFireOnAllies: true, envView,
      });
      expect(checkSim2dEligibility(setup.input)).toBeNull();
      const out = runSim2d(setup.input);
      expect(out.status).toBe('ok');
      matches += 1;
    }
    expect(matches).toBe(861);
  }, 240_000);

  it('validates single-B formal age coverage (56/57/210) and 4-tier engine fallback matrix (issue 2615)', async () => {
    const trees = await loadTrees();
    const engine = await loadMixedSteadyEngine();
    const ctx = makeSimContext(CORE.techs, trees);
    const counts = { 2: 0, 3: 0, 4: 0 };
    for (const c of civFormationContent) {
      for (const age of [2, 3, 4] as const) {
        const opts = listFormalAgeOptions(c.civ, age, CORE, engine.civFormations);
        for (const o of opts) expect(o.route.candidate).not.toBe(true);
        const routeIds = new Set(opts.map((o) => o.routeId));
        counts[age] += routeIds.size;
      }
    }
    expect(counts).toEqual({ 2: 56, 3: 57, 4: 210 });

    const brit113 = listFormalImperialOptions('Britons', CORE, engine.civFormations).find((o) => o.routeId === 'britons-imperial-arbalester-halberdier')!;
    const byz130 = listFormalImperialOptions('Byzantines', CORE, engine.civFormations).find((o) => o.routeId === 'byzantines-halberdier-skirmisher-zero-gold')!;

    const makeSnap = (inputA: { civ: string; age: string; techs: string[]; rows: { uid: string; qty: string }[]; buildings?: { bid: string; pos: 'front' | 'middle' | 'rear'; garrison?: { uid: string; qty: string }[] }[] }) => {
      const vA = resolveMixedSide(ctx, CORE, inputA, 'a');
      return buildSingleBASnapshot(CORE, ctx, inputA, vA);
    };

    const pureBldgA = makeSnap({ civ: 'Franks', age: '4', techs: [], rows: [], buildings: [{ bid: '82', pos: 'front' }] });
    expect([pureBldgA.aIsPureBuilding, pureBldgA.aHasBuildings, pureBldgA.fieldPopMilli, pureBldgA.matchPopAllowed]).toEqual([true, true, 0, false]);

    const pure113 = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pureBldgA, bCiv: 'Britons', bCivZh: '不列颠', bAge: 4, bOption: brit113, scaleMode: 'steady', paceMinutes: 3, closeFarmReseed: false });
    expect(pure113).toMatchObject({ ok: true, bTotal: 113, fallbackTier: 'sim2d', staticFallbackBlocked: false, overHardCap: false });

    const pure130 = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pureBldgA, bCiv: 'Byzantines', bCivZh: '拜占庭', bAge: 4, bOption: byz130, scaleMode: 'steady', paceMinutes: 3, closeFarmReseed: false });
    expect(pure130).toMatchObject({ ok: true, bTotal: 130, fallbackTier: 'static-fallback', staticFallbackBlocked: true });
    if (pure130.ok) {
      expect(pure130.fallbackNotice).toContain('请更换不超过 120 名的搭配，或先为 A 方添加野战兵');
      expect(pure130.fallbackNotice).not.toContain('改用同人口');
    }

    const mixedA = makeSnap({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '5' }], buildings: [{ bid: '82', pos: 'front', garrison: [{ uid: '6', qty: '2' }] }] });
    const mixed113 = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: mixedA, bCiv: 'Britons', bCivZh: '不列颠', bAge: 4, bOption: brit113, scaleMode: 'steady', paceMinutes: 3, closeFarmReseed: false });
    expect(mixed113).toMatchObject({ ok: true, bTotal: 113, fallbackTier: 'sim2d', staticFallbackBlocked: false });

    const mixed130 = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: mixedA, bCiv: 'Byzantines', bCivZh: '拜占庭', bAge: 4, bOption: byz130, scaleMode: 'steady', paceMinutes: 3, closeFarmReseed: false });
    expect(mixed130).toMatchObject({ ok: true, bTotal: 130, fallbackTier: 'analytic-mixed', staticFallbackBlocked: false });
    if (mixed130.ok) expect(mixed130.fallbackNotice).toContain('快速解析仅计野战兵，不计防御建筑与驻军');

    // 黑暗时代 A 标记与纯建筑 A 封建/城堡默认 10/24 人口回落
    const darkA = makeSnap({ civ: 'Franks', age: '1', techs: [], rows: [{ uid: '74', qty: '5' }] });
    expect(darkA.isDarkAge).toBe(true);
    const frFeudal = listFormalAgeOptions('Franks', 2, CORE, engine.civFormations)[0]!;
    const pureBldgFeudal = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pureBldgA, bCiv: 'Franks', bCivZh: '法兰克', bAge: 2, bOption: frFeudal, scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: false });
    expect(pureBldgFeudal).toMatchObject({ ok: true, budgetPop: 10 });
    if (pureBldgFeudal.ok) expect(pureBldgFeudal.budgetNotice).toContain('默认 10 人口');

    // issue 2615 R1 P1-2: 全量 56 国 688 次正式搭配预览按 uid 查真实兵种中文名（含无分隔符标题与剔除巨投路线）
    const pop30A = makeSnap({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '30' }] });
    let previewCount = 0;
    let trebPreviewCount = 0;
    let byzFeudalNames: string[] = [];
    for (const c of civFormationContent) {
      for (const age of [2, 3, 4] as const) {
        const opts = listFormalAgeOptions(c.civ, age, CORE, engine.civFormations);
        const modes = age === 4 ? (['steady', 'match-pop'] as const) : (['match-pop'] as const);
        for (const opt of opts) {
          for (const scaleMode of modes) {
            const res = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pop30A, bCiv: c.civ, bCivZh: c.civ, bAge: age, bOption: opt, scaleMode, paceMinutes: 3, closeFarmReseed: false });
            expect(res.ok, `${c.civ}/${opt.key}/${scaleMode}`).toBe(true);
            if (!res.ok) continue;
            previewCount += 1;
            expect(res.bUnitRows.map((r) => [String(r.uid), String(r.qty)])).toEqual(res.bSide.rows.map((r) => [r.uid, r.qty]));
            for (const row of res.bUnitRows) {
              expect(row.unitZh, `${c.civ}/${opt.key}/${scaleMode} uid=${row.uid}`).toBe(CORE.unitById[row.uid]?.zh);
              expect(row.unitZh).not.toMatch(/^单位 \d+$/);
              expect(row.uid).not.toBe(331);
            }
            if (res.trebExcluded) trebPreviewCount += 1;
            if (c.civ === 'Byzantines' && age === 2) byzFeudalNames = res.bUnitRows.map((r) => r.unitZh);
          }
        }
      }
    }
    expect(previewCount).toBe(688);
    expect(trebPreviewCount).toBeGreaterThan(0);
    expect(byzFeudalNames).toEqual(['掷矛手', '长矛兵']);
  });

  it('issue 2621: 混编动态补种判定、哥特 210 + 玛雅双侧稳态与单侧 B 哥特 210', async () => {
    const trees = await loadTrees();
    const engine = await loadMixedSteadyEngine();
    const ctx = makeSimContext(CORE.techs, trees);
    expect(resolveDynamicReseedAvailability(engine, CORE, trees, 'Mayans')).toMatchObject({ applicable: true, mayanDatNote: true });
    expect(resolveDynamicReseedAvailability(engine, CORE, trees, 'Khitans')).toMatchObject({ applicable: true });

    const gOpt = listFormalImperialOptions('Goths', CORE, engine.civFormations).find((o) => o.routeId === 'goths-huskarl-halberdier')!;
    const mOpt = listFormalImperialOptions('Mayans', CORE, engine.civFormations).find((o) => o.routeId === 'mayans-plumed-archer-halberdier')!;
    const pairOpen = computeMixedSteadyPairPreview({
      engine, ctx, core: CORE, trees,
      aCiv: 'Goths', aCivZh: '哥特', aOption: gOpt,
      bCiv: 'Mayans', bCivZh: '玛雅', bOption: mOpt,
      paceMinutes: 3, closeFarmReseed: false,
    });
    const pairClosed = computeMixedSteadyPairPreview({
      engine, ctx, core: CORE, trees,
      aCiv: 'Goths', aCivZh: '哥特', aOption: gOpt,
      bCiv: 'Mayans', bCivZh: '玛雅', bOption: mOpt,
      paceMinutes: 3, closeFarmReseed: true,
    });
    expect(pairOpen.ok && [pairOpen.a.popCap, pairOpen.aOrigTotal, pairOpen.bOrigTotal]).toEqual([210, 118, 103]);
    expect(pairClosed.ok && [pairClosed.a.popCap, pairClosed.aOrigTotal, pairClosed.bOrigTotal]).toEqual([210, 112, 101]);
  });

  it('issue 2741: single-B A-side garrison/relic/ram snapshot, null-view fallback, and match-pop invariance', async () => {
    const trees = await loadTrees();
    const engine = await loadMixedSteadyEngine();
    const ctx = makeSimContext(CORE.techs, trees);
    const snap = (
      inputA: Parameters<typeof buildSingleBASnapshot>[2],
      withView = true,
    ) => buildSingleBASnapshot(CORE, ctx, inputA, withView ? resolveMixedSide(ctx, CORE, inputA, 'a') : null);

    // 高丽双塔满驻 vs 空塔：实体 37 vs 27，野战人口同为 25000，且同人口配兵均为 13 游侠 + 12 精锐掷矛手
    const koreanFullInput = {
      civ: 'Koreans',
      age: '4',
      techs: [] as string[],
      rows: [{ uid: '1903', qty: '25' }],
      buildings: [
        { bid: '235', pos: 'front' as const, garrison: [{ uid: '1903', qty: '5' }] },
        { bid: '235', pos: 'front' as const, garrison: [{ uid: '1903', qty: '5' }] },
      ],
    };
    const koreanEmptyInput = {
      civ: 'Koreans',
      age: '4',
      techs: [] as string[],
      rows: [{ uid: '1903', qty: '25' }],
      buildings: [
        { bid: '235', pos: 'front' as const },
        { bid: '235', pos: 'front' as const },
      ],
    };
    const kFull = snap(koreanFullInput);
    const kEmpty = snap(koreanEmptyInput);
    expect([kFull.buildingCount, kFull.combatGarrisonCount, kFull.buildingRelicCount, kFull.ramGarrisonTotal, kFull.aEntityTotal, kFull.fieldPopMilli]).toEqual([2, 10, 0, 0, 37, 25_000]);
    expect([kEmpty.buildingCount, kEmpty.combatGarrisonCount, kEmpty.buildingRelicCount, kEmpty.ramGarrisonTotal, kEmpty.aEntityTotal, kEmpty.fieldPopMilli]).toEqual([2, 0, 0, 0, 27, 25_000]);

    const frPalSkirm = listFormalImperialOptions('Franks', CORE, engine.civFormations).find((o) => o.routeId === 'franks-paladin-skirmisher')!;
    const pvFull = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: kFull, bCiv: 'Franks', bCivZh: '法兰克', bAge: 4, bOption: frPalSkirm, scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: false });
    const pvEmpty = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: kEmpty, bCiv: 'Franks', bCivZh: '法兰克', bAge: 4, bOption: frPalSkirm, scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: false });
    expect(pvFull.ok && pvFull.bUnitRows.map((r) => `${r.qty} ${r.unitZh}`)).toEqual(['13 游侠', '12 精锐掷矛手']);
    expect(pvEmpty.ok && pvEmpty.bUnitRows.map((r) => `${r.qty} ${r.unitZh}`)).toEqual(['13 游侠', '12 精锐掷矛手']);

    // 马里城镇中心 10 驻军 vs 空城
    const mFull = snap({ civ: 'Malians', age: '4', techs: [], rows: [{ uid: '330', qty: '16' }, { uid: '1015', qty: '20' }], buildings: [{ bid: '109', pos: 'front', garrison: [{ uid: '83', qty: '10' }] }] });
    const mEmpty = snap({ civ: 'Malians', age: '4', techs: [], rows: [{ uid: '330', qty: '16' }, { uid: '1015', qty: '20' }], buildings: [{ bid: '109', pos: 'front' }] });
    expect([mFull.buildingCount, mFull.combatGarrisonCount, mFull.aEntityTotal]).toEqual([1, 10, 47]);
    expect([mEmpty.buildingCount, mEmpty.combatGarrisonCount, mEmpty.aEntityTotal]).toEqual([1, 0, 37]);

    // 多建筑多组异种驻军累加
    const multi = snap({
      civ: 'Franks',
      age: '4',
      techs: [],
      rows: [{ uid: '569', qty: '10' }],
      buildings: [
        { bid: '82', pos: 'front', garrison: [{ uid: '6', qty: '3' }, { uid: '83', qty: '4' }] },
        { bid: '235', pos: 'rear', garrison: [{ uid: '6', qty: '2' }, { uid: '492', qty: '3' }] },
      ],
    });
    expect([multi.buildingCount, multi.combatGarrisonCount, multi.buildingRelicCount, multi.aEntityTotal]).toEqual([2, 12, 0, 24]);

    // 纯野战与纯防御双塔
    const pureField = snap({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '10' }] });
    expect([pureField.buildingCount, pureField.combatGarrisonCount, pureField.buildingRelicCount, pureField.ramGarrisonTotal, pureField.aEntityTotal]).toEqual([0, 0, 0, 0, 10]);
    const pureTowers = snap({ civ: 'Koreans', age: '4', techs: [], rows: [], buildings: [{ bid: '235', pos: 'front' }, { bid: '235', pos: 'front' }] });
    expect([pureTowers.buildingCount, pureTowers.combatGarrisonCount, pureTowers.fieldPopMilli, pureTowers.aIsPureBuilding, pureTowers.matchPopAllowed]).toEqual([2, 0, 0, true, false]);

    // 格鲁吉亚 5 圣物强化教堂（uid=285 与 entry=deposit 交叠仅计一次，不计入驻军与实体总数）
    const georgiaChurch = snap({
      civ: 'Georgians',
      age: '4',
      techs: [],
      rows: [{ uid: '1805', qty: '20' }],
      buildings: [
        { bid: '1806', pos: 'front', garrison: [{ uid: '285', qty: '5', entry: 'deposit' }] },
        { bid: '235', pos: 'front' },
      ],
    });
    expect([georgiaChurch.buildingCount, georgiaChurch.combatGarrisonCount, georgiaChurch.buildingRelicCount, georgiaChurch.aEntityTotal]).toEqual([2, 0, 5, 22]);

    // 兜底路径：viewA === null 时复算建筑驻军、圣物三路去重、有效/无效冲车乘员
    const overlapInput = {
      civ: 'Georgians',
      age: '4',
      techs: [] as string[],
      rows: [{ uid: '1805', qty: '1' }],
      buildings: [
        {
          bid: '1806',
          pos: 'front' as const,
          garrison: [
            { uid: '285', qty: '2', entry: 'deposit' as const },
            { uid: '285', qty: '2', entry: 'enter' as const },
            { uid: '999', qty: '1', entry: 'deposit' as const },
          ],
        },
        { bid: '235', pos: 'front' as const, garrison: [{ uid: '83', qty: '3' }] },
      ],
    };
    const overlapNull = snap(overlapInput, false);
    expect([overlapNull.valid, overlapNull.buildingCount, overlapNull.combatGarrisonCount, overlapNull.buildingRelicCount, overlapNull.aEntityTotal]).toEqual([false, 2, 3, 5, 6]);

    // 立陶宛文明圣物独立于建筑圣物
    const lith = snap({ civ: 'Lithuanians', age: '4', techs: [], relics: '4', rows: [{ uid: '1236', qty: '10' }] });
    expect([lith.relics, lith.buildingRelicCount, lith.buildingCount, lith.combatGarrisonCount]).toEqual([4, 0, 0, 0]);

    // 凯尔特 4 冲车 x 6 乘员与空冲车（含 viewA === null 有效与无效乘员兜底）
    const celtsFullInput = { civ: 'Celts', age: '4', techs: [] as string[], rows: [{ uid: '548', qty: '4', garrison: { uid: '359', qty: '6' } }] };
    const celtsEmptyInput = { civ: 'Celts', age: '4', techs: [] as string[], rows: [{ uid: '548', qty: '4' }] };
    const celtsFull = snap(celtsFullInput);
    const celtsFullNull = snap(celtsFullInput, false);
    const celtsEmpty = snap(celtsEmptyInput);
    const celtsInvalidNull = snap({ civ: 'Celts', age: '4', techs: [], rows: [{ uid: '548', qty: '4', garrison: { uid: '569', qty: '6' } }] }, false);
    expect([celtsFull.buildingCount, celtsFull.ramGarrisonTotal, celtsFull.aEntityTotal]).toEqual([0, 24, 28]);
    expect([celtsFullNull.valid, celtsFullNull.ramGarrisonTotal, celtsFullNull.aEntityTotal]).toEqual([false, 24, 28]);
    expect([celtsEmpty.buildingCount, celtsEmpty.ramGarrisonTotal, celtsEmpty.aEntityTotal]).toEqual([0, 0, 4]);
    expect([celtsInvalidNull.ramGarrisonTotal, celtsInvalidNull.aEntityTotal]).toEqual([0, 4]);
  });

  it('aligns cost and pop-space unique techs across 401 formal variants, solver inputs, and over-hard-cap probes', async () => {
    const trees = await loadTrees(), baseEngine = await loadMixedSteadyEngine(), ctx = makeSimContext(CORE.techs, trees), catalog = { core: CORE, trees };
    const recordedCalls: number[][] = [];
    const engine = { ...baseEngine, steady: { ...baseEngine.steady, solveFormationImperialSteady: ((arg: Parameters<typeof baseEngine.steady.solveFormationImperialSteady>[0]) => { recordedCalls.push([...(arg.activeCostTechIds ?? [])].sort((a, b) => a - b)); return baseEngine.steady.solveFormationImperialSteady(arg); }) as typeof baseEngine.steady.solveFormationImperialSteady } };
    const snap = (inputA: Parameters<typeof buildSingleBASnapshot>[2]) => buildSingleBASnapshot(CORE, ctx, inputA, resolveMixedSide(ctx, CORE, inputA, 'a'));
    const pop100 = snap({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '100' }] });
    const costPopOf = (civ: string, age: 2 | 3 | 4, techs: readonly string[], unitIds: readonly number[]) => {
      const probe = resolveMixedSide(ctx, CORE, { civ, age: String(age), techs: [], rows: unitIds.map((u) => ({ uid: String(u), qty: '1' })) }, 'a');
      const allowed = new Set(probe.techs.filter((t) => t.t.type === 'UniqueTech' && (t.cost || t.partial || t.popSpace)).map((t) => String(t.t.id)));
      return [...new Set(techs.filter((id) => allowed.has(id)))].map(Number).sort((a, b) => a - b);
    };
    const checkSide = (side: { civ: string; age: string; techs: string[]; rows: { uid: string; qty: string }[] }, label: string) => {
      const v = resolveMixedSide(ctx, CORE, side, 'a'), iss = analyzeMixedTechIssues(CORE, side, v);
      expect([v.errors, iss.inapplicable, iss.conditional], label).toEqual([[], [], []]);
    };
    const ageCounts = { 2: 0, 3: 0, 4: 0 };
    let matched = 0;
    for (const c of civFormationContent) {
      for (const age of [2, 3, 4] as const) {
        for (const opt of listFormalAgeOptions(c.civ, age, CORE, engine.civFormations)) {
          ageCounts[age] += 1;
          const expected = evaluateFormationBatch({ civ: c.civ, age, effectiveOurUnits: opt.unitIds, catalog }).costTechOptions.map((o) => o.techId).sort((a, b) => a - b);
          if (expected.length > 0) matched += 1;
          const tag = `${c.civ}/${opt.key}@${age}`;
          const mp = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pop100, bCiv: c.civ, bCivZh: c.civ, bAge: age, bOption: opt, scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: false });
          expect(mp.ok, `${tag}:mp`).toBe(true);
          if (!mp.ok) continue;
          expect(costPopOf(c.civ, age, mp.bSide.techs, opt.unitIds), `${tag}:mp-t`).toEqual(expected);
          if (age < 4) for (const tid of mp.bSide.techs) expect(CORE.techById[Number(tid)]?.type === 'UniqueTech' && militaryTechAge(c.civ, Number(tid), CORE.techById[Number(tid)]!.age) > age, tag).toBe(false);
          checkSide(mp.bSide, `${tag}:mp`);
          if (age !== 4) continue;
          recordedCalls.length = 0;
          const sb = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pop100, bCiv: c.civ, bCivZh: c.civ, bAge: 4, bOption: opt, scaleMode: 'steady', paceMinutes: 3, closeFarmReseed: false });
          expect([sb.ok, recordedCalls], `${tag}:sb`).toEqual([true, [expected]]);
          if (sb.ok) { expect(costPopOf(c.civ, 4, sb.bSide.techs, opt.unitIds), `${tag}:sb-t`).toEqual(expected); checkSide(sb.bSide, `${tag}:sb`); }
          recordedCalls.length = 0;
          const pair = computeMixedSteadyPairPreview({ engine, ctx, core: CORE, trees, aCiv: c.civ, aCivZh: c.civ, aOption: opt, bCiv: c.civ, bCivZh: c.civ, bOption: opt, paceMinutes: 3, closeFarmReseed: false });
          expect([pair.ok, recordedCalls], `${tag}:pair`).toEqual([true, [expected, expected]]);
          if (pair.ok) { expect([costPopOf(c.civ, 4, pair.unscaledSides.a.techs, opt.unitIds), costPopOf(c.civ, 4, pair.unscaledSides.b.techs, opt.unitIds)], `${tag}:pair-t`).toEqual([expected, expected]); checkSide(pair.unscaledSides.a, `${tag}:a`); checkSide(pair.unscaledSides.b, `${tag}:b`); }
        }
      }
    }
    expect([ageCounts, matched]).toEqual([{ 2: 56, 3: 58, 4: 287 }, 20]);
    const findOpt = (civ: string, key: string) => listFormalImperialOptions(civ, CORE, engine.civFormations).find((o) => o.key === key)!;
    const cases: readonly [string, string, number, number, string, boolean][] = [
      ['Georgians', 'monaspa-towers', 108, 125, '924', false], ['Georgians', 'georgians-monaspa-field', 108, 125, '924', false], ['Georgians', 'georgians-monaspa-field|441.474', 101, 125, '924', false], ['Georgians', 'georgians-cavalry-so-ranged', 88, 123, '924', false],
      ['Georgians', 'georgians-cavalry-so-ranged|1805.588.6', 86, 111, '924', false], ['Georgians', 'georgians-halberdier-hussar-zero-gold', 119, 112, '924', false], ['Malay', 'malay-two-handed-swordsman-sustain', 111, 100, '625', false], ['Malay', 'malay-two-handed-swordsman-sustain', 110, 100, '625', true],
      ['Mapuche', 'mapuche-imperial-bolas-hold', 104, 100, '1380', false], ['Mapuche', 'mapuche-imperial-bolas-hold|2568', 97, 100, '1380', false], ['Gurjaras', 'gurjaras-hussar-elephant-archer', 92, 100, '835', false], ['Gurjaras', 'gurjaras-camel-chakram', 88, 100, '835', false],
      ['Gurjaras', 'gurjaras-camel-elephant-archer', 72, 100, '835', false], ['Persians', 'persian-savar-crossbow-bombard', 80, 100, '488', false], ['Franks', 'franks-heavy-mounted-crossbow-light-cav', 102, 100, '1496', false], ['Magyars', 'magyars-huszar-hca', 76, 95, '514', false],
    ];
    for (const [civ, key, sQty, mpQty, tid, reseed] of cases) {
      const opt = findOpt(civ, key);
      const pair = computeMixedSteadyPairPreview({ engine, ctx, core: CORE, trees, aCiv: civ, aCivZh: civ, aOption: opt, bCiv: civ, bCivZh: civ, bOption: opt, paceMinutes: 3, closeFarmReseed: reseed });
      expect(pair.ok && [pair.aOrigTotal, pair.bOrigTotal, pair.a.techIds.includes(tid), pair.b.techIds.includes(tid)], `${civ}/${key}`).toEqual([sQty, sQty, true, true]);
      const mp = computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: pop100, bCiv: civ, bCivZh: civ, bAge: 4, bOption: opt, scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: reseed });
      expect(mp.ok && [mp.bTotal, mp.bSide.techs.includes(tid)], `${civ}/${key}:mp`).toEqual([mpQty, true]);
    }
    const geo160 = snap({ civ: 'Georgians', age: '4', techs: ['924'], rows: [{ uid: '1805', qty: '200' }] }), geo1608 = snap({ civ: 'Georgians', age: '4', techs: ['924'], rows: [{ uid: '1805', qty: '196' }, { uid: '359', qty: '4' }] }), pop200 = snap({ civ: 'Franks', age: '4', techs: [], rows: [{ uid: '569', qty: '200' }] });
    expect([geo160.fieldPopMilli, geo1608.fieldPopMilli]).toEqual([160_000, 160_800]);
    for (const [aSnap, bCiv, bKey, qty, over, tier] of [[geo160, 'Georgians', 'monaspa-towers', 200, false, 'analytic-field'], [geo1608, 'Georgians', 'monaspa-towers', 201, true, 'over-hard-cap'], [pop200, 'Georgians', 'monaspa-towers', 250, true, 'over-hard-cap'], [pop200, 'Tupi', 'tupi-blackwood-halberdier', 300, true, 'over-hard-cap']] as const) {
      expect(computeMixedSingleBPreview({ engine, ctx, core: CORE, trees, aSnapshot: aSnap, bCiv, bCivZh: bCiv, bAge: 4, bOption: findOpt(bCiv, bKey), scaleMode: 'match-pop', paceMinutes: 3, closeFarmReseed: false }), `${bCiv}/${bKey}/${qty}`).toMatchObject({ ok: true, bTotal: qty, overHardCap: over, fallbackTier: tier });
    }
  }, 240_000);
});
