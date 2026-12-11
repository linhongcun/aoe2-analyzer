import { describe, expect, it } from 'vitest';
import { civs } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { CORE } from '../../src/data/core';
import { techAffects } from '../../src/domain/affects';
import { BALLISTICS_CHARGE_ONLY_NOTE, ballisticsAffectsBuilding, ballisticsScope, formatMixedBallisticsScope } from '../../src/domain/ballistics';
import { buildGroupReplay, buildMixedReplay, buildOneVOneReplay, computeStageBounds, deriveReplayPhase, MAX_TIMELINE_HITS, replayAt, sampleContactHitTimes } from '../../src/domain/battleReplay';
import { breakEven } from '../../src/domain/breakEven';
import { buildBuildingCivRank } from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { contactFight, contactFighterError, type ArmyRow } from '../../src/domain/contactFight';
import { isKiteEligible, RETREAT_CAP } from '../../src/domain/contactKite';
import type { ContactReplayEvent, ContactReplayTrace } from '../../src/domain/contactReplayTrace';
import { applyVolleyAttacks } from '../../src/domain/contactValidate';
import { DAT } from '../../src/domain/datEffects';
import { expectedHit, groupFight, oneVOneFight, type Fighter } from '../../src/domain/duel';
import { resolveSideBudgetCount } from '../../src/domain/duelBudget';
import { applicableTrainingTechs, selectTrainingIds } from '../../src/domain/duelTrainingCost';
import { applicableUnmodeledTechIds, detectUnitUnmodeled } from '../../src/domain/duelUnmodeled';
import { getProjectileGuidanceScope, projectileGuidanceBuildingScopeNote, projectileGuidanceDuelDetail, projectileGuidanceLabel, projectileGuidanceUnitScopeNote } from '../../src/domain/duelUnmodeledEco';
import { emptyMixedSide } from '../../src/domain/mixedDuelParams';
import { DEFAULT_PASS_THROUGH_RATIO, estimateMixedPassThroughExtraTargets, estimatePassThroughExtraTargets, estimateRangedSplashExtraTargets, passThroughExtraTargetCap, rangedSplashExtraTargetCap, resolvePassThrough, resolveRangedSplash } from '../../src/domain/rangedAoe';
import { gatherModel, realCost } from '../../src/domain/realCost';
import { allNumeric, presetUpTo, simTechs } from '../../src/domain/simulator';
import { classifyTechDataConsumption } from '../../src/domain/techDataConsumption';
import { unitTrainCount } from '../../src/domain/trainBatch';
import { projectSubformUnit } from '../../src/domain/unitForm';
import { isUnavail, resolve, type Resolved } from '../../src/features/duel/logic/duelSide';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { ctx, tech, techById, trees, units } from './helpers';

const byId = CORE.unitById;
const prodCtx = { core: CORE, trees };
const getRes = (uid: number, civ: string, techs: 'f' | number[] = 'f', age = 4): Resolved => {
  const r = resolve(ctx, byId, { uid, civ, age, ageSet: true, techs }, uid);
  if (isUnavail(r)) throw new Error(`Unit ${uid} unavailable for ${civ}`);
  return r;
};
const withoutTech = (r: Resolved, dropId: number): Resolved => getRes(r.u.id, r.civ, [...r.sel].filter((id) => id !== dropId), r.age);
const row = (uid: number, count: number, fighter: Fighter): ArmyRow => ({ uid, count, fighter });

function singleShotHps(attacker: Resolved, defender: Resolved, count: number): number[] {
  const [fA, fB] = [attacker.F, defender.F];
  const mk = (f: Fighter, n: number) => ({ alive: n, headHp: f.hp, unitHps: new Array<number>(n).fill(f.hp), splashCursor: 0, radiusX: f.contact!.radiusX!, radiusY: f.contact!.radiusY!, minRange: f.contact!.minRange, fighter: f });
  const dst = mk(fB, count);
  applyVolleyAttacks([[{ count: 1, distance: fA.rng, minDist: fA.rng }]], [mk(fA, 1)], [dst], [0], [[expectedHit(fA, fB)]]);
  return dst.unitHps.map((hp) => Number(hp.toFixed(3)));
}

describe('ballisticsScope (#1328), projectileGuidance (#1509) & tech targeting audit', () => {
  it('syncs ballistics (93) across effects.json, army_research.json, 248 units, 38 buildings & mixed chargeOnlyRows', () => {
    const fxUnits = DAT.ballistics?.units ?? [];
    const ar93 = ARMY_RESEARCH.nodes['93']!;
    expect(fxUnits).toHaveLength(67);
    expect(DAT.ballistics?.chargeOnly).toEqual([2705, 2706]);
    expect(fxUnits.filter((id) => id in byId)).toEqual(ar93.combatUnits);

    let [normal, chargeOnly, removedRanged, melee] = [0, 0, 0, 0];
    for (const u of CORE.units) {
      const b = simTechs(ctx, u, u.civs[0]!).find((x) => x.t.id === 93);
      const scope = ballisticsScope(u.id);
      expect(Boolean(b)).toBe(ar93.combatUnits.includes(u.id));
      expect(scope !== null).toBe(ar93.combatUnits.includes(u.id));
      if (scope === 'charge-only') {
        chargeOnly++;
        expect(b).toMatchObject({ ef: null, chargeOnly: true, scopeNote: BALLISTICS_CHARGE_ONLY_NOTE });
      } else if (scope === 'normal') normal++;
      else if (u.rng > 1) removedRanged++;
      else melee++;
    }
    expect([normal, chargeOnly, removedRanged, melee]).toEqual([64, 2, 41, 141]);
    expect(DAT.ballistics?.buildings).toEqual([45, 79, 82, 109, 234, 235, 236, 1189, 1251, 1665, 1806]);
    expect([ballisticsAffectsBuilding(109), ballisticsAffectsBuilding(598)]).toEqual([true, false]);

    // Never auto-selected in presets; mixed side tracks chargeOnlyRows
    const saxAvail = simTechs(ctx, byId[2705]!, 'Saxons');
    expect([allNumeric(saxAvail).has(93), presetUpTo(saxAvail, 4, 'Saxons').has(93), selectTrainingIds('f', saxAvail, 4, applicableTrainingTechs(ctx, byId[2705]!, 'Saxons', 4), 'Saxons').has(93)]).toEqual([false, false, false]);
    const mixB = resolveMixedSide(ctx, CORE, { ...emptyMixedSide(), civ: 'Saxons', age: '4', rows: [{ uid: '2705', qty: '5' }, { uid: '4', qty: '5' }, { uid: '2706', qty: '5' }] }, 'a').techs.find((o) => o.t.id === 93)!;
    expect(formatMixedBallisticsScope(mixB.rows, mixB.chargeOnlyRows ?? [])?.text).toBe('第 1、3 行仅蓄力远程攻击适用。');
  });

  it('tracks Arquebus (573) projectileGuidance across 6 Portuguese gunpowder units, Bombard Tower 236 & consumption classifier', () => {
    const ARQ_UNITS = [5, 36, 420, 691, 1001, 1003] as const;
    expect(DAT.projectileGuidance).toEqual({
      Arquebus: {
        units: [...ARQ_UNITS],
        buildings: [236],
        tracking: true,
        speed: true,
        unitSpeedDeltas: { '5': 0.5, '36': 0.2, '420': 0.5, '691': 0.5, '1001': 0.5, '1003': 0.5 },
        buildingSpeedDeltas: { '236': 0.2 },
      },
    });
    expect(classifyTechDataConsumption(techById[573]!, false, { unitById: byId, buildingById: CORE.buildingById })).toMatchObject({
      kind: 'consumed',
      domains: ['unit-sim-notice', 'duel-unmodeled', 'unit-civ-rank-notice', 'building-sim-notice', 'building-combat-notice'],
    });
    expect([projectileGuidanceLabel({ tracking: true, speed: true }), projectileGuidanceLabel({ tracking: true, speed: false }), projectileGuidanceLabel({ tracking: false, speed: false })]).toEqual(['弹丸追踪与提速', '弹丸追踪', null]);
    expect(projectileGuidanceUnitScopeNote({ tracking: true, speed: false })).toContain('移动目标追踪');
    expect(projectileGuidanceBuildingScopeNote({ tracking: false, speed: true })).toContain('飞行速度提升');
    expect(projectileGuidanceDuelDetail({ tracking: true, speed: false }, '火绳枪')).toContain('火绳枪');
    expect(getProjectileGuidanceScope('__Fake__', { ...DAT, projectileGuidance: { __Fake__: { units: [5], buildings: [], tracking: false, speed: false } } })).toBeUndefined();

    // Building 236 vs non-236, 6 Portuguese gunpowder vs 42 non-gunpowder
    expect(buildingSimTechs(ctx, CORE.buildingById[236]!, 'Portuguese').find((x) => x.t.id === 573)?.scopeNote).toContain('移动目标追踪');
    expect(simulateBuilding(ctx, CORE.buildingById[236]!, 'Portuguese', 4, new Set([573]))).toEqual(simulateBuilding(ctx, CORE.buildingById[236]!, 'Portuguese', 4, new Set()));
    expect(buildBuildingCivRank(prodCtx, CORE.buildingById[236]!, 4).rows.find((r) => r.civ === 'Portuguese')?.tags).toContain('未计入：弹丸追踪与提速 · 火绳枪');
    expect(buildingSimTechs(ctx, CORE.buildingById[79]!, 'Portuguese').some((x) => x.t.id === 573)).toBe(false);

    const portUnits = units.filter((u) => u.civs.includes('Portuguese'));
    expect(portUnits.filter((u) => simTechs(ctx, u, 'Portuguese').some((x) => x.t.id === 573)).map((u) => u.id).sort((a, b) => a - b)).toEqual([...ARQ_UNITS]);
    expect(applicableUnmodeledTechIds(simTechs(ctx, byId[5]!, 'Portuguese'), 5, byId[5]!.combatAbility ?? 0, byId[5]!.chargeType ?? 0).has(573)).toBe(true);
    expect(detectUnitUnmodeled({ unit: byId[5]!, civ: 'Italians', age: 4, selectedTechs: [techById[573]!] }).some((m) => m.techId === 573)).toBe(false);
  });

  it.each([
    ['Fletching', ['Archer', 'Elite Skirmisher', 'Galley', 'Castle', 'Town Center'], ['Hand Cannoneer', 'Fire Ship', 'Paladin']],
    ['Chemistry', ['Arbalester', 'Mangonel', 'Scorpion', 'Galleon', 'Bombard Tower'], ['Hand Cannoneer', 'Bombard Cannon', 'Paladin']],
    ['Bloodlines', ['Paladin', 'Hussar', 'Cavalry Archer', 'Missionary'], ['Champion', 'Arbalester']],
    ['Forging', ['Champion', 'Paladin', 'Hulk'], ['Ballista Elephant', 'Arbalester']],
    ['Gambesons', ['Champion', 'Fire Lancer'], ['Halberdier', 'Eagle Warrior']],
    ['Parthian Tactics', ['Cavalry Archer', 'Mangudai', 'Arambai'], ['Genitour', 'Arbalester']],
    ['Masonry', ['Castle', 'House', 'Town Center'], ['Stone Wall']],
    ['Arrowslits', ['Watch Tower', 'Keep', 'Donjon'], ['Castle']],
  ] as const)('tech targeting wiki audit: %s', (techEn, yes, no) => {
    const rows = techAffects(tech(techEn), units, CORE.buildings).flatMap((g) => g.rows);
    const names = new Set([...rows.flatMap((r) => r.units.map((u) => u.en)), ...rows.flatMap((r) => r.buildings.map((b) => b.en))]);
    for (const n of yes) expect(names, `${techEn}+${n}`).toContain(n);
    for (const n of no) expect(names, `${techEn}-${n}`).not.toContain(n);
  });
});

describe('rangedSplash & passThrough (#1902)', () => {
  it('locks .dat admission across 56 civs x 255 units/subforms, cap monotonicity, single-shot HP lines & benchmark group fights', () => {
    const allUnits = CORE.units.flatMap((u) => (u.form ? [u, projectSubformUnit(u, u.form)] : [u]));
    const [splashIds, splashTechs, intPt, overlap] = [new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()];
    const techPt = new Map<number, Set<number>>();
    for (const c of civs) {
      for (const u of allUnits) {
        const owner = u.formOrigin ? (byId[u.formOrigin.ownerId] ?? u) : u;
        if (!owner.civs.includes(c.en)) continue;
        const avail = simTechs(ctx, u, c.en).map((x) => x.t);
        const sp = resolveRangedSplash(u, c.en, 4, avail);
        const pt = resolvePassThrough(u, c.en, avail);
        if (sp) {
          splashIds.add(u.id);
          if (sp.sourceTechId !== undefined) splashTechs.add(sp.sourceTechId);
        }
        if (pt) {
          if (pt.sourceKind === 'intrinsic') {
            intPt.add(u.id);
            expect(pt.ratio).toBe(u.id === 1741 || u.id === 1743 ? 1 : DEFAULT_PASS_THROUGH_RATIO);
          } else if (pt.sourceTechId !== undefined) {
            techPt.set(pt.sourceTechId, (techPt.get(pt.sourceTechId) ?? new Set()).add(u.id));
          }
        }
        if (sp && pt) overlap.add(u.id);
      }
    }
    expect([...splashIds].sort((a, b) => a - b)).toEqual([36, 280, 331, 420, 550, 588, 691, 1709, 1923, 2633]);
    expect([...splashTechs].sort((a, b) => a - b)).toEqual([461, 575]);
    expect([...intPt].sort((a, b) => a - b)).toEqual([279, 542, 1004, 1006, 1120, 1122, 1741, 1743]);
    expect([...(techPt.get(902) ?? [])]).toEqual([5]);
    expect([...(techPt.get(1379) ?? [])].sort((a, b) => a - b)).toEqual([6, 7, 185, 2569, 2571]);
    expect([...overlap]).toEqual([]);

    // Fail-closed guards & cap tables
    for (const bad of [0, -0.5, Number.NaN]) expect(resolvePassThrough({ ...byId[1743]!, projectilePassThroughRatio: bad }, 'Gurjaras', [])).toBeNull();
    expect(contactFighterError({ ...getRes(542, 'Romans').F, rangedSplash: { radius: -1, damage: 1 } })).toBe('战斗属性无效');
    expect([0.25, 0.5, 1.0, 1.5, 1.95].map((r) => rangedSplashExtraTargetCap(r, 0.2, 0.2))).toEqual([1, 2, 9, 22, 37]);
    expect([0.15, 0.2, 0.25, 0.4, 0.5].map((c) => passThroughExtraTargetCap(c))).toEqual([6, 5, 4, 2, 2]);
    expect([estimateRangedSplashExtraTargets(1.95, 0.2, 0.2, 1), estimatePassThroughExtraTargets(0.2, 1), estimateMixedPassThroughExtraTargets([{ rx: 0.2, count: 1 }], 1)]).toEqual([0, 0, 0]);

    // Single-shot HP lines & no min-1 floor on pass-through
    const [hcOn, halb, arb] = [getRes(5, 'Italians'), getRes(359, 'Japanese'), getRes(492, 'Britons')];
    expect(singleShotHps(withoutTech(hcOn, 902), halb, 3)).toEqual([42, 60, 60]);
    expect(singleShotHps(hcOn, halb, 3)).toEqual([38.4, 56.76, 60]);
    expect(singleShotHps({ ...hcOn, F: { ...hcOn.F, acc: 1 } }, { ...halb, F: { ...halb.F, hp: 60, armor: { 近战: 50, 穿刺: 50 } } }, 3)).toEqual([59, 59.85, 60]);
    expect(singleShotHps(getRes(542, 'Romans'), arb, 3)).toEqual([29, 34.5, 40]);
    expect(singleShotHps(getRes(1743, 'Gurjaras'), halb, 3)).toEqual([56, 56, 60]);
    expect(singleShotHps(getRes(588, 'Celts'), arb, 3)).toEqual([]);

    // Benchmark fights & budget modes
    expect(groupFight(getRes(588, 'Celts').F, 5, arb.F, 30)).toMatchObject({ status: 'win', winner: 'a', aAlive: 4 });
    const [bbcOn, bbcOff] = [getRes(36, 'Ethiopians'), withoutTech(getRes(36, 'Ethiopians'), 575)];
    expect([breakEven(bbcOn.F, arb.F, 30, 40, groupFight).n, breakEven(bbcOff.F, arb.F, 30, 40, groupFight).n]).toEqual([5, 8]);
    const scorp = getRes(542, 'Romans');
    expect(groupFight(scorp.F, 15, arb.F, 30)).toMatchObject({ status: 'win', winner: 'a', aAlive: 11 });
    expect(breakEven(getRes(1743, 'Gurjaras').F, halb.F, 30, 40, groupFight).n).toBe(10);
    const [scorpSec, arbSec] = [realCost(scorp.training.price.cost, gatherModel(4, 'Romans')).total, realCost(arb.training.price.cost, gatherModel(4, 'Britons')).total];
    const nA = resolveSideBudgetCount('r', scorp.training.price.cost, scorpSec, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(scorp.u)).count!;
    const nB = resolveSideBudgetCount('r', arb.training.price.cost, arbSec, { bud: 3000, vils: 10, mins: 10 }, unitTrainCount(arb.u)).count!;
    const gPt = groupFight(scorp.F, nA, arb.F, nB);
    const gNoPt = groupFight({ ...scorp.F, passThrough: undefined }, nA, arb.F, nB);
    expect(gPt.status === 'win' && gNoPt.status === 'win' && gPt.duration < gNoPt.duration).toBe(true);
  });
});

describe('rangedKite (#1295) & battleReplay (#1294)', () => {
  it('reverses fast mobile ranged vs infantry, enforces 40-tile cap, dual-kite disengagement & minRange escape', () => {
    const [hmc, halb, hca, etk, arb] = [getRes(2701, 'Franks').F, getRes(359, 'Franks').F, getRes(474, 'Magyars').F, getRes(554, 'Teutons').F, getRes(492, 'Britons').F];
    // Bit-for-bit standing equivalence when kite omitted vs false
    const rOmit = contactFight([row(2701, 37, hmc)], [row(359, 50, halb)], { recordReplay: true });
    expect(contactFight([row(2701, 37, hmc)], [row(359, 50, halb)], { recordReplay: true, kite: { a: false, b: false } })).toEqual(rOmit);

    const gStand = groupFight(hmc, 37, halb, 50);
    const gKite = groupFight(hmc, 37, halb, 50, { recordReplay: true, kite: { a: true } });
    expect(gStand.status === 'win' && gStand.winner).toBe('b');
    expect(gKite.status === 'win' && gKite.winner === 'a' && gKite.aAlive > 25 && !gKite.contact.kite?.a.capHit).toBe(true);

    const capRes = groupFight(hca, 15, etk, 30, { recordReplay: true, kite: { a: true } });
    expect(capRes.status !== 'error' && capRes.contact.kite?.a.capHit && capRes.contact.kite?.a.retreated === RETREAT_CAP).toBe(true);

    const dualDis = groupFight(hca, 30, arb, 42, { recordReplay: true, kite: { a: true, b: true } });
    expect(dualDis.status === 'disengaged' && dualDis.winner === null && dualDis.contact.kite?.disengagedAt === dualDis.duration).toBe(true);
    if (dualDis.status === 'disengaged') {
      const m = buildGroupReplay(dualDis, { uid: 474, fighter: hca, count: 30, civZh: '马扎尔' }, { uid: 492, fighter: arb, count: 42, civZh: '不列颠' });
      expect(deriveReplayPhase(m, replayAt(m, m.duration)).phase).toBe('disengaged');
    }

    // Min-range escape reversal (Militia + Skirm vs Briton Arb) & melee front clearing + isKiteEligible
    const milSkm = [row(74, 1, getRes(74, 'Magyars').F), row(6, 1, getRes(6, 'Byzantines').F)];
    const noKite = contactFight(milSkm, [row(492, 1, arb)]);
    const withKite = contactFight(milSkm, [row(492, 1, arb)], { kite: { a: true } });
    expect([noKite.status === 'win' && noKite.winner, withKite.status === 'win' && withKite.winner]).toEqual(['b', 'a']);
    expect([isKiteEligible(hca), isKiteEligible(halb), isKiteEligible(getRes(125, 'Franks').F)]).toEqual([true, false, false]);
  });

  it('preserves replay bit-parity, min-range-enter event, multi-row setback, clamping & 60-hit sampling', () => {
    const [lc, bbc] = [getRes(546, 'Chinese'), getRes(36, 'Teutons')];
    const one = oneVOneFight(lc.F, bbc.F);
    expect(one.mode === 'contact' && one.status === 'win' && one.winner === 'a').toBe(true);
    if (one.mode === 'contact') {
      expect(one.replay!.events.find((e) => e.kind === 'min-range-enter')?.t).toBeCloseTo(5.274, 2);
      const m = buildOneVOneReplay(one, { uid: lc.u.id, fighter: lc.F, civZh: '中国' }, { uid: bbc.u.id, fighter: bbc.F, civZh: '条顿' });
      expect(replayAt(m, 6.0)).toMatchObject({ phase: 'approach', bRows: [expect.objectContaining({ active: 0, silencedByMinRange: true })] });
      expect(sampleContactHitTimes(one.replay, 'a', MAX_TIMELINE_HITS).at(-1)!).toBeCloseTo(one.duration, 5);
    }

    // 1v1 Japanese Samurai vs Spanish Paladin exact parity & dual ranged-exchange
    const samVsPal = oneVOneFight(getRes(560, 'Japanese').F, getRes(569, 'Spanish').F);
    expect(samVsPal.mode === 'contact' && [samVsPal.winner, samVsPal.remaining]).toEqual(['b', 103]);
    const lbVsArb = oneVOneFight(getRes(530, 'Britons').F, getRes(492, 'Britons').F);
    expect(lbVsArb.mode === 'contact' && lbVsArb.contact.meleeAt === null && lbVsArb.replay!.contactX === null).toBe(true);

    // Multi-row simultaneous clear setback, NaN/overflow clamping, maxTime=0 & 60-hit sampling + stage bounds
    const cBase = { radiusX: 0.4, radiusY: 0.4, speed: 1, minRange: 0, firstHitDelay: 0, repeatableAttack: true };
    const glass: Fighter = { name: 'A', hp: 5, attack: { 近战: 1 }, armor: { 近战: 0, 穿刺: 0 }, rof: 2, acc: 1, ranged: false, rng: 0, cost: {}, contact: cBase };
    const nuke: Fighter = { ...glass, name: 'B', hp: 200, attack: { 穿刺: 50 }, rof: 1, ranged: true, rng: 6, contact: { ...cBase, radiusX: 0.3, radiusY: 0.3, firstHitDelay: 1.5 } };
    const aRows = [row(1, 1, glass), row(2, 1, glass), row(3, 1, { ...glass, hp: 500 })];
    const bRows = [row(10, 4, nuke)];
    const multi = contactFight(aRows, bRows, { recordReplay: true });
    if (multi.status !== 'error') {
      const cleared = multi.replay!.events.filter((e): e is Extract<ContactReplayEvent, { kind: 'row-cleared' }> => e.kind === 'row-cleared' && e.side === 'a');
      expect(cleared[0]!.x - cleared[1]!.x).toBeCloseTo(0.8, 5);
      const model = buildMixedReplay(multi, { civZh: 'A', rows: aRows }, { civZh: 'B', rows: bRows });
      expect([replayAt(model, Number.NaN).t, replayAt(model, -5).t, replayAt(model, 9999).t]).toEqual([0, 0, model.duration]);
    }
    const zero = contactFight([row(1, 1, glass)], [row(2, 1, nuke)], { maxTime: 0, recordReplay: true });
    expect(zero.status === 'timeout' && zero.replay!.frames.length).toBe(1);

    const f0 = { t: 0, aPos: 0, bPos: 5, gap: 5, vxA: 0, vxB: 0, aFired: 1, bFired: 0, openingSide: null, openingVolley: 0, aFrontRow: 0, bFrontRow: 0, aRows: [], bRows: [] };
    const synthTrace: ContactReplayTrace = { initialGap: 5, contactX: 2, events: [], frames: Array.from({ length: 240 }, (_, i) => ({ ...f0, t: i * 0.25 })) };
    const sampled = sampleContactHitTimes(synthTrace, 'a', MAX_TIMELINE_HITS);
    expect([sampled.length, sampled[0], sampled.at(-1)]).toEqual([60, 0, 239 * 0.25]);
    expect(computeStageBounds({ initialGap: 10, contactX: null, events: [], frames: [{ ...f0, aPos: -18, bPos: 26 }] })).toMatchObject({ minX: -18, maxX: 26, span: 44 });
  });
});
