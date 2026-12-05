/**
 * Issue 1877: Regression suite covering .dat a=115 (BlastDamage) export & ecoText formatting,
 * signed resolveUnitAoeProfile contract (unitAoeProfile.ts), dual-age Varangians Vendel Legacy
 * calibration, subform compatibility, mixed training transfer guardrails, tech consumption invariance,
 * and post-#1871 snapshot/metadata assertions.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs } from '../../src/data';
import { computeUnitAoeMultipliers, resolveUnitAoeProfile as reExportedResolveUnitAoeProfile } from '../../src/domain/civEvaluationMilitaryAoe';
import { computeUnitPower, isStatModeledMissingTech } from '../../src/domain/civEvaluationMilitaryMath';
import type { CivEvaluationData, EvalAge } from '../../src/domain/civEvaluationTypes';
import { computeAgeWindows } from '../../src/domain/dashboardWindows';
import { DAT, ecoText, type DatEco, type DatFile } from '../../src/domain/datEffects';
import { makeSimContext, simulate } from '../../src/domain/simulator';
import { classifyTechDataConsumption } from '../../src/domain/techDataConsumption';
import { techEffectEntries } from '../../src/domain/techDetailView';
import { evaluateTrainTotal } from '../../src/domain/trainTotal';
import { resolveUnitAoeProfile } from '../../src/domain/unitAoeProfile';
import { buildUnitCivRank } from '../../src/domain/unitCivRank';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { isUnclassifiedTransferEcoEffect, mixedTrainingTransfer } from '../../src/features/duel/logic/mixedTrainingTransfer';
import { decodeTrainTotal } from '../../src/features/production/trainTotalCodec';
// @ts-expect-error 纯 JS 脚本，没有类型声明
import { coreStaticViolations, parseImports, sourceFiles } from '../../scripts/check-layers.mjs';
import { loadCivEvalContext } from '../../scripts/civ_evaluation_lib';

const ctx = loadCivEvalContext();
const simCtx = makeSimContext(CORE.techs, ctx.trees);
const loadLand = (file: string) => JSON.parse(readFileSync(`data/game/${file}`, 'utf8')) as CivEvaluationData;
const pageMeta = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, { stats?: [string, string][] }>;

const a2Full = loadLand('civ_evaluation_a2_full.json');
const a3Full = loadLand('civ_evaluation_a3_full.json');
const a3None = loadLand('civ_evaluation_a3_none.json');
const a4Full = loadLand('civ_evaluation.json');
const a4None = loadLand('civ_evaluation_a4_none.json');

function probeVarangianCavalry(unitId: 38 | 283, age: EvalAge) {
  const unit = CORE.unitById[unitId]!;
  const rank = buildUnitCivRank(simCtx, unit, age);
  const row = rank.rows.find((r) => r.civ === 'Varangians')!;
  const onIds = row.selTechIds;
  const offIds = onIds.filter((id) => id !== 1473);
  const stats = simulate(simCtx, unit, 'Varangians', age, new Set(onIds), new Set(), undefined, 0);
  const onTechs = onIds.map((id) => CORE.techById[id]!).filter(Boolean);
  const offTechs = offIds.map((id) => CORE.techById[id]!).filter(Boolean);
  const aoeOff = resolveUnitAoeProfile(unit, 'Varangians', age, offTechs);
  const aoeOn = resolveUnitAoeProfile(unit, 'Varangians', age, onTechs);
  const aoeLegacy = { ...aoeOn, blastDamage: unit.blastDamage ?? 0 };
  const rawDps = row.dps ?? 0;
  const atk = row.atk ?? 0;
  const rof = Math.max(0.5, row.rof ?? 2);
  const effDps = 0.5 * rawDps + (0.5 * Math.max(1, atk - 5)) / rof;
  return {
    unit,
    aoeOff,
    aoeLegacy,
    aoeOn,
    multOff: computeUnitAoeMultipliers('cavalry', effDps, rof, aoeOff),
    multLegacy: computeUnitAoeMultipliers('cavalry', effDps, rof, aoeLegacy),
    multOn: computeUnitAoeMultipliers('cavalry', effDps, rof, aoeOn),
    powerOff: computeUnitPower('cavalry', row, stats.bonus, stats.acc, stats.ca, aoeOff, age, unit.armc),
    powerLegacy: computeUnitPower('cavalry', row, stats.bonus, stats.acc, stats.ca, aoeLegacy, age, unit.armc),
    powerOn: computeUnitPower('cavalry', row, stats.bonus, stats.acc, stats.ca, aoeOn, age, unit.armc),
  };
}

describe('Issue 1877 AC-1: .dat a=115 export and ecoText Chinese mapping', () => {
  it('exports exact 4 a=115 set -5 entries on Vendel Legacy and formats readable Chinese via ecoText', () => {
    const vendel = DAT.techs['Vendel Legacy'];
    expect(vendel?.id).toBe(1473);
    expect(vendel?.rules).toEqual([]);
    const uids = [38, 283, 569, 1813];
    expect(vendel?.eco).toEqual([
      ...uids.map((uid) => ({ a: 22, op: 'add', v: 0.5, t: [uid], cls: null, unit: uid })),
      ...uids.map((uid) => ({ a: 115, op: 'set', v: -5, t: [uid], cls: null, unit: uid })),
    ]);

    const nameOf = (id: number) => CORE.unitById[id]?.zh ?? CORE.buildingById[id]?.zh;
    const text283 = ecoText({ a: 115, op: 'set', v: -5, t: [283], cls: null, unit: 283 }, nameOf);
    expect(text283).toBe('重装骑士 溅射伤害 = -5');
    expect(text283).not.toContain('属性 115');
    expect(ecoText({ a: 115, op: 'add', v: -2, t: [38], cls: null, unit: 38 }, nameOf)).toBe('骑士 溅射伤害 -2');
    expect(ecoText({ a: 115, op: 'mul', v: 1.5, t: [569], cls: null, unit: 569 }, nameOf)).toBe('游侠 溅射伤害 +50%');
  });
});

describe('Issue 1877 AC-2: signed resolveUnitAoeProfile contract, dual-age calibration & subform compatibility', () => {
  it('fixes Varangians Castle Knight (38) upward and Imperial Cavalier (283) downward via signed -5 true damage', () => {
    const castle38 = probeVarangianCavalry(38, 3);
    expect(castle38.aoeOff.effBlast).toBe(0);
    expect(castle38.aoeOff.blastDamage).toBe(1);
    expect(castle38.aoeOn.effBlast).toBe(0.5);
    expect(castle38.aoeOn.blastDamage).toBe(-5);
    expect(castle38.multOff.splashMult).toBeCloseTo(1, 6);
    expect(castle38.multLegacy.splashMult).toBeCloseTo(1.2, 6);
    expect(castle38.multOn.splashMult).toBeCloseTo(1.233918, 6);
    expect(castle38.powerOff).toBeCloseTo(14.678604, 5);
    expect(castle38.powerLegacy).toBeCloseTo(15.731627, 5);
    expect(castle38.powerOn).toBeCloseTo(15.899138, 5);
    expect(castle38.powerOn).toBeGreaterThan(castle38.powerLegacy);

    const imp283 = probeVarangianCavalry(283, 4);
    expect(imp283.aoeOff.effBlast).toBe(0);
    expect(imp283.aoeOff.blastDamage).toBe(1);
    expect(imp283.aoeOn.effBlast).toBe(0.5);
    expect(imp283.aoeOn.blastDamage).toBe(-5);
    expect(imp283.multOff.splashMult).toBeCloseTo(1, 6);
    expect(imp283.multLegacy.splashMult).toBeCloseTo(1.2, 6);
    expect(imp283.multOn.splashMult).toBeCloseTo(1.164609, 6);
    expect(imp283.powerOff).toBeCloseTo(18.580075, 5);
    expect(imp283.powerLegacy).toBeCloseTo(19.912983, 5);
    expect(imp283.powerOn).toBeCloseTo(19.687742, 5);
    expect(imp283.powerOn).toBeLessThan(imp283.powerLegacy);
    expect(imp283.powerOn).toBeGreaterThan(imp283.powerOff);
  });

  it('preserves negative controls, signed semantics, -0 normalization, non-finite guards & civ-bonus->tech fold order', () => {
    // Non-Varangian civs without 1473 keep baseline (0, 1)
    for (const civEn of ['Franks', 'Italians'] as const) {
      for (const [uid, age] of [
        [38, 3],
        [283, 4],
      ] as const) {
        const unit = CORE.unitById[uid]!;
        const row = buildUnitCivRank(simCtx, unit, age).rows.find((r) => r.civ === civEn)!;
        const selTechs = row.selTechIds.map((id) => CORE.techById[id]!).filter(Boolean);
        const aoe = resolveUnitAoeProfile(unit, civEn, age, selTechs);
        expect([aoe.effBlast, aoe.blastDamage], `${civEn}:${uid}`).toEqual([0, 1]);
      }
    }

    // Zero radius stays neutral even with negative blastDamage
    expect(
      computeUnitAoeMultipliers('cavalry', 7.5, 1.8, {
        effBlast: 0,
        blastDamage: -5,
        baseProj: 1,
        effProj: 1,
        hasSecondaryProjectile: false,
      }),
    ).toEqual({ splashMult: 1, projMult: 1 });

    // Synthetic pure-injection boundary tests (no global DAT mutation)
    const baseUnit = { id: 9001, blast: 0.2, blastDamage: 1, totalProjectiles: 1, hasSecondaryProjectile: false, chargeType: 0 };
    const mkDat = (bonusEco: DatEco[], techEco: DatEco[], req: string[] = []): Pick<DatFile, 'civs' | 'techs'> => ({
      civs: {
        TestCiv: {
          dat: true,
          bonus: [{ tech: -1, name: 'TestBonus', age: 3, req, combat: true, rules: [], eco: bonusEco, idx: 0, linked: 'auto' }],
          team: { combat: false, rules: [], eco: [] },
          fresh: {},
        },
      },
      techs: {
        TestTech: { id: 9901, combat: true, rules: [], eco: techEco },
      },
    });

    // Order: baseline (1) -> civ bonus set -5 -> tech add -3 -> tech mul 2 => -16 (signed preserved)
    const chained = resolveUnitAoeProfile(
      baseUnit,
      'TestCiv',
      3,
      [{ en: 'TestTech' }],
      mkDat(
        [
          { a: 22, op: 'add', v: 0.3, t: [9001] },
          { a: 115, op: 'set', v: -5, t: [9001] },
        ],
        [
          { a: 115, op: 'add', v: -3, t: [9001] },
          { a: 115, op: 'mul', v: 2, t: [9001] },
        ],
      ),
    );
    expect(chained.effBlast).toBeCloseTo(0.5, 9);
    expect(chained.blastDamage).toBe(-16);

    // Civ bonus gated by age=3 does not fire at age=2; req-gated bonus waits for required tech
    const ageGated = resolveUnitAoeProfile(baseUnit, 'TestCiv', 2, [], mkDat([{ a: 115, op: 'set', v: -5, t: [9001] }], []));
    expect(ageGated.blastDamage).toBe(1);
    const reqGated = resolveUnitAoeProfile(baseUnit, 'TestCiv', 4, [], mkDat([{ a: 115, op: 'set', v: -5, t: [9001] }], [], ['TestTech']));
    expect(reqGated.blastDamage).toBe(1);

    // Cancellation: set 0, mul 0 on negative (must normalize -0 to +0), negative add to 0, negative blast clamped to 0
    const mulZero = resolveUnitAoeProfile(
      { ...baseUnit, blastDamage: -5 },
      'TestCiv',
      4,
      [{ en: 'TestTech' }],
      mkDat([], [{ a: 115, op: 'mul', v: 0, t: [9001] }]),
    );
    expect(Object.is(mulZero.blastDamage, 0)).toBe(true);

    const setZero = resolveUnitAoeProfile(
      { ...baseUnit, blastDamage: -5 },
      'TestCiv',
      4,
      [{ en: 'TestTech' }],
      mkDat([], [{ a: 115, op: 'set', v: 0, t: [9001] }]),
    );
    expect(Object.is(setZero.blastDamage, 0)).toBe(true);

    const negAddCancel = resolveUnitAoeProfile(
      { ...baseUnit, blast: 0.5, blastDamage: 5 },
      'TestCiv',
      4,
      [{ en: 'TestTech' }],
      mkDat(
        [],
        [
          { a: 22, op: 'add', v: -0.8, t: [9001] },
          { a: 115, op: 'add', v: -5, t: [9001] },
        ],
      ),
    );
    expect(negAddCancel.effBlast).toBe(0);
    expect(Object.is(negAddCancel.blastDamage, 0)).toBe(true);

    // Non-finite baseline / non-finite command v / unknown op / overflow guard
    const guarded = resolveUnitAoeProfile(
      { ...baseUnit, blast: Number.NaN, blastDamage: Number.POSITIVE_INFINITY },
      'TestCiv',
      4,
      [{ en: 'TestTech' }],
      mkDat(
        [],
        [
          { a: 115, op: 'set', v: Number.NaN, t: [9001] },
          { a: 115, op: 'dep-add', v: 99, t: [9001] },
          { a: 115, op: 'add', v: -4, t: [9001] },
        ],
      ),
    );
    expect(guarded.effBlast).toBe(0);
    expect(guarded.blastDamage).toBe(-4);

    const overflow = resolveUnitAoeProfile(
      { ...baseUnit, blastDamage: 1e308 },
      'TestCiv',
      4,
      [{ en: 'TestTech' }],
      mkDat([], [{ a: 115, op: 'mul', v: 10, t: [9001] }]),
    );
    expect(overflow.blastDamage).toBe(0);
  });

  it('R1 P2-3: supports projectSubformUnit() Bengali Ratha melee subforms (1738 / 1740) for downstream #1879', () => {
    for (const [ownerId, subformId] of [
      [1759, 1738],
      [1761, 1740],
    ] as const) {
      const owner = CORE.unitById[ownerId]!;
      expect(owner.form?.id).toBe(subformId);
      const projected = projectSubformUnit(owner, owner.form!);
      const aoe = resolveUnitAoeProfile(projected, 'Bengalis', 4, []);
      expect(aoe.effBlast).toBeCloseTo(0.5, 6);
      expect(aoe.blastDamage).toBeCloseTo(0.2, 5);
      expect(aoe.baseProj).toBe(1);
      expect(aoe.effProj).toBe(1);
    }
  });
});

describe('Issue 1877 AC-3: mixed training transfer, tech consumption invariance & MODELED_ECO_ATTR_IDS', () => {
  const prodCtx = { core: CORE, trees: ctx.trees };

  it('keeps Varangians 1473 mixed training transfer working on Castle 38 and Imperial 283 while retaining conservative blocks', () => {
    const cases = [
      { civ: 'Varangians', age: '4', techs: ['1473'], rows: [{ uid: '283', qty: '20' }] },
      { civ: 'Varangians', age: '3', techs: ['1473'], rows: [{ uid: '38', qty: '10' }] },
    ];
    for (const input of cases) {
      const view = resolveMixedSide(simCtx, CORE, input, 'a');
      const res = mixedTrainingTransfer(prodCtx, input, 'a', view);
      expect('to' in res, JSON.stringify(res)).toBe(true);
      if (!('to' in res)) continue;
      expect(res.notice.omitted).toContain('文德尔传承（不改变本方训练单价或解锁）');
      const decoded = decodeTrainTotal(new URL(res.to, 'https://example.test').search);
      const transferred = evaluateTrainTotal(prodCtx, decoded.config);
      const manual = evaluateTrainTotal(prodCtx, {
        civ: input.civ,
        age: Number(input.age),
        ageRaw: null,
        techs: decoded.config.techs,
        rows: input.rows.map((r) => ({ unit: Number(r.uid), qty: r.qty })),
      });
      expect(transferred).toEqual(manual);
    }

    // Full-tech Imperial 20x283 transfer succeeds too
    const baseImp = { civ: 'Varangians', age: '4', techs: [] as string[], rows: [{ uid: '283', qty: '20' }] };
    const fullView = resolveMixedSide(simCtx, CORE, baseImp, 'a');
    const fullTechIds = fullView.techs.filter((o) => o.numeric || o.unmodeled || o.cost || o.partial).map((o) => String(o.t.id));
    expect(fullTechIds).toContain('1473');
    const fullInput = { ...baseImp, techs: fullTechIds };
    const fullPlan = mixedTrainingTransfer(prodCtx, fullInput, 'a', resolveMixedSide(simCtx, CORE, fullInput, 'a'));
    expect('to' in fullPlan).toBe(true);

    // Conservative blocking preserved
    const armySet = new Set([283]);
    expect(isUnclassifiedTransferEcoEffect({ a: 115, op: 'set', v: -5, t: [283] }, armySet, CORE.unitById)).toBe(false);
    expect(isUnclassifiedTransferEcoEffect({ a: 999, op: 'set', v: 1, t: [283] }, armySet, CORE.unitById)).toBe(true);
    expect(isUnclassifiedTransferEcoEffect({ res: 999, op: 'set', v: 1 }, armySet, CORE.unitById)).toBe(true);
    expect(isUnclassifiedTransferEcoEffect({ res: 33, op: 'set', v: 1 }, armySet, CORE.unitById)).toBe(true);

    for (const [civEn, techId, uid] of [
      ['Malay', '487', '567'],
      ['Sicilians', '690', '1658'],
      ['Burgundians', '755', '283'],
    ] as const) {
      const blockedInput = { civ: civEn, age: '4', techs: [techId], rows: [{ uid, qty: '5' }] };
      const blocked = mixedTrainingTransfer(prodCtx, blockedInput, 'a', resolveMixedSide(simCtx, CORE, blockedInput, 'a'));
      expect('errors' in blocked, `tech ${techId} must stay blocked`).toBe(true);
    }
  });

  it('preserves 199-tech four-bucket counts (110/10/63/16), Tech 1473 consumption & MODELED_ECO_ATTR_IDS', () => {
    const counts = { simulated: 0, cost: 0, consumed: 0, unencoded: 0 };
    for (const tech of CORE.techs) {
      const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
      const cls = classifyTechDataConsumption(tech, entries.length > 0, { unitById: CORE.unitById, buildingById: CORE.buildingById });
      counts[cls.kind]++;
      if (tech.id === 1473) {
        expect(entries).toHaveLength(0);
        expect(cls.kind).toBe('consumed');
        expect(cls.domains).toEqual(['duel-unmodeled', 'unit-civ-rank-notice']);
        expect(cls.hasUndecoded).toBe(false);
        expect(cls.sourceNote).toBe('本页不逐条模拟属性；单位 PK 与单位满科技对照已读取固定数据编码作机制提示，其余效果以游戏说明为准');
      }
    }
    expect(counts).toEqual({ simulated: 110, cost: 10, consumed: 63, unencoded: 16 });
    expect(isStatModeledMissingTech(1473, CORE.unitById[283]!, CORE.techById)).toBe(true);
  });
});

describe('Issue 1877 AC-4 / Rule 4: leaf module boundary, re-export identity & post-#1871 snapshots', () => {
  it('enforces unitAoeProfile.ts leaf isolation, re-export identity and zero hardcoding', () => {
    expect(reExportedResolveUnitAoeProfile).toBe(resolveUnitAoeProfile);

    const src = readFileSync('src/domain/unitAoeProfile.ts', 'utf8');
    expect(src).not.toMatch(/#\d{3,4}\b|Varangians|Vendel|1473|Sicilians|Bengalis|Jurchens|\bWu\b/u);

    const edges = (sourceFiles() as string[]).flatMap((f) => parseImports(f) as { from: string; to: string | null }[]);
    const directTargets = edges.filter((e) => e.from === 'src/domain/unitAoeProfile.ts' && e.to).map((e) => e.to!);
    expect(directTargets.sort()).toEqual(['src/domain/datEffects.ts', 'src/domain/duelUnmodeledEco.ts', 'src/domain/numericEffects.ts', 'src/domain/types.ts']);
    expect(directTargets.some((t) => /civEvaluation|duel\.ts|duelFighter|contactFight|mixedFight|duelUnmodeled\.ts|data\/core/.test(t))).toBe(false);
    expect(coreStaticViolations(edges, ['src/domain/unitAoeProfile.ts'])).toEqual([]);
  });

  it('locks post-#1871 Varangians dual-age scores, 5 changed page-metadata civs and Dashboard castlePeak rank 15', () => {
    expect(a3Full.civs.Varangians!.axes.cavalry.score).toBe(8.5);
    expect(a3None.civs.Varangians!.deltas![0]).toBe(-1.4);
    expect(a3Full.civs.Bulgarians!.axes.cavalry.score).toBe(8.5);
    expect(a3None.civs.Bulgarians!.deltas![0]).toBe(0.1);

    expect(a4Full.civs.Varangians!.axes.cavalry.score).toBe(7.2);
    expect(a4None.civs.Varangians!.deltas![0]).toBe(0.1);
    expect(a4Full.civs.Burgundians!.axes.cavalry.score).toBe(7.0);
    expect(a4Full.civs.Romans!.axes.cavalry.score).toBe(7.4);
    expect(a4Full.civs.Sicilians!.axes.cavalry.score).toBe(7.1);
    expect(a4Full.civs.Vietnamese!.axes.cavalry.score).toBe(6.4);
    expect(a4Full.civs.Wei!.axes.cavalry.score).toBe(7.4);

    expect(pageMeta['/civ/Varangians']?.stats).toContainEqual(['骑兵能力', '7.2 / 10']);
    expect(pageMeta['/civ/Romans']?.stats).toContainEqual(['骑兵能力', '7.4 / 10']);
    expect(pageMeta['/civ/Sicilians']?.stats).toContainEqual(['骑兵能力', '7.1 / 10']);
    expect(pageMeta['/civ/Vietnamese']?.stats).toContainEqual(['骑兵能力', '6.4 / 10']);
    expect(pageMeta['/civ/Wei']?.stats).toContainEqual(['骑兵能力', '7.4 / 10']);

    const windows = computeAgeWindows(a2Full, a3Full, a4Full, civs);
    const varangians = windows.castlePeak.find((r) => r.item.en === 'Varangians');
    expect(varangians).toMatchObject({ rank: 15, tied: false, item: { delta34Sum10: -14 } });
  });
});
