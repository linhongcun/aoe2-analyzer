/**
 * Consolidated data-driven garrison tech filter across all 56 civs x 20 hosts,
 * synthetic prereq/synergy/underflow/shape-change regressions & toggle logic (#1404).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import {
  calculateGeneralGarrison,
  GENERAL_GARRISON_DATA,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonCandidates,
  getGarrisonTechs,
  toggleGeneralGarrisonTech,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
  type GeneralGarrisonData,
  type GeneralGarrisonEffect,
  type GeneralGarrisonRule,
} from '../../src/domain/garrisonGeneral';
import { GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const cfg = (civ: string, age = 4, techs: number[] = [], rows: GeneralGarrisonConfig['rows'] = []): GeneralGarrisonConfig => ({ civ, age, techs, rows });
const techIds = (bid: number, civ: string, age = 4, data: GeneralGarrisonData = GENERAL_GARRISON_DATA) =>
  getGarrisonTechs(ctx, ctx.core.buildingById[bid]!, cfg(civ, age), data).map((t) => t.id).sort((a, b) => a - b);

describe('Garrison tech filter: 56 civs x 20 hosts catalog scan (#1404)', () => {
  it('clears banned/non-shooting tech leaks across all 20 hosts and locks exact civ/building ownership', () => {
    const hosts = getGarrisonBuildings(ctx);
    expect(hosts).toHaveLength(20);
    const globallyBanned = new Set([233, 52, 59, 685, 832, 445, 997, 623, 883, 454, 1080, 1081, 1474]);
    const nonShootingHosts = new Set([12, 49, 68, 70, 84, 87, 101, 104, 2556]);
    const shootingOnlyTechs = new Set([199, 200, 201, 437, 608, 64, 3, 7, 11, 49, 460, 482, 484, 485, 515, 516, 576, 833, 923, 1069, 1392]);

    const seenByTech = new Map<number, string[]>();
    for (const b of hosts) {
      for (const civ of b.civs) {
        if (getGarrisonBuildingAge(b, civ, ctx.trees) > 4) continue;
        const ids = techIds(b.id, civ, 4);
        for (const id of ids) {
          expect(globallyBanned.has(id), `${civ}/${b.id} leaked ${id}`).toBe(false);
          if (nonShootingHosts.has(b.id)) expect(shootingOnlyTechs.has(id), `${civ}/${b.id} shooting ${id}`).toBe(false);
          if (!seenByTech.has(id)) seenByTech.set(id, []);
          seenByTech.get(id)!.push(`${civ}/${b.id}`);
        }
        if (b.id === 1189 || b.id === 45) expect(ids, `${civ}/${b.id}`).not.toContain(437);
      }
    }

    expect(seenByTech.get(833)).toEqual(['Bengalis/82']);
    expect(seenByTech.get(515)).toEqual(['Magyars/82']);
    expect(seenByTech.get(16)).toEqual(['Goths/12']);
    expect(seenByTech.get(483)).toEqual(['Huns/101']);
    expect(seenByTech.get(755)).toBeUndefined();
    expect(seenByTech.get(7)).toEqual(['Persians/82']);
    expect(seenByTech.get(576)).toEqual(['Malians/109']);
    expect(techIds(1189, 'Malay', 4)).toEqual([47, 199, 200, 201]);
    expect([techIds(87, 'Franks', 4), techIds(49, 'Franks', 4), techIds(87, 'Britons', 4), techIds(87, 'Bohemians', 3)]).toEqual([[47], [47], [], [47]]);
  });

  it('keeps production-building candidates, Tupi 1392 Caciques, Teutons 11 & toggle prerequisites aligned', () => {
    const range = ctx.core.buildingById[87]!;
    const barracks = ctx.core.buildingById[12]!;
    expect(getGarrisonCandidates(ctx, range, cfg('Goths', 4)).some((c) => c.id === 41 || c.id === 759)).toBe(false);
    expect(calculateGeneralGarrison(ctx, barracks, cfg('Goths', 4, [16], [{ unitId: 41, count: '1', entry: 'created' }])).errors).toEqual([]);
    expect(calculateGeneralGarrison(ctx, barracks, cfg('Goths', 4, [16], [{ unitId: 759, count: '1', entry: 'created' }])).errors.length).toBeGreaterThan(0);
    expect(calculateGeneralGarrison(ctx, barracks, cfg('Burgundians', 2, [], [{ unitId: 1699, count: '1', entry: 'created' }])).errors).toEqual([]);
    expect(calculateGeneralGarrison(ctx, ctx.core.buildingById[1189]!, cfg('Malay', 4, [47], [{ unitId: 420, count: '1', entry: 'created' }])).errors).toEqual([]);

    // Tupi 1392 Caciques on shooting hosts only & Slinger 185 power lift (2 -> 2.5, 4 -> 5)
    for (const bid of [109, 79, 234, 235, 82]) expect(techIds(bid, 'Tupi', 4)).toContain(1392);
    for (const bid of [12, 45, 49, 84, 87, 101, 104, 2556]) expect(techIds(bid, 'Tupi', 4)).not.toContain(1392);
    const tc = ctx.core.buildingById[109]!;
    expect(calculateGeneralGarrison(ctx, tc, cfg('Tupi', 4, [], [{ unitId: 185, count: '10', entry: 'enter' }])).rows[0]!.powerEach).toBeCloseTo(2, 5);
    expect(calculateGeneralGarrison(ctx, tc, cfg('Tupi', 4, [1392], [{ unitId: 185, count: '10', entry: 'enter' }])).rows[0]!.powerEach).toBeCloseTo(2.5, 5);
    expect(calculateGeneralGarrison(ctx, tc, cfg('Tupi', 4, [199, 200, 201, 47, 1392], [{ unitId: 185, count: '10', entry: 'enter' }])).garrisonPower).toBeCloseTo(50, 5);

    // toggleGeneralGarrisonTech prereq cascade (201 Bracer pulls 199+200; removing 199 drops 200+201)
    const tower = ctx.core.buildingById[235]!;
    const added = toggleGeneralGarrisonTech(ctx, tower, cfg('Britons', 4, []), 201);
    expect(added).toEqual(expect.arrayContaining([199, 200, 201]));
    const removed = toggleGeneralGarrisonTech(ctx, tower, cfg('Britons', 4, added), 199);
    expect([removed.includes(199), removed.includes(200), removed.includes(201)]).toEqual([false, false, false]);
  });
});

describe('Garrison tech filter synthetic regressions: prereqs, synergy, shape-change & underflow recovery (#1404)', () => {
  it('retains techs that unlock firing via synergy, shape change or prerequisite chain, and filters true no-ops', () => {
    const cloneData = (): GeneralGarrisonData => structuredClone({ ...GENERAL_GARRISON_DATA, unitUpgradeTechs: GARRISON_TECH_DATA.unitUpgradeTechs });
    const mkRule = (id: number, effects: GeneralGarrisonEffect[], extra: Partial<GeneralGarrisonRule> = {}): GeneralGarrisonRule => ({
      id,
      requires: [],
      count: 0,
      effects,
      ...extra,
    });

    // 1. Chain trigger (233 -> intermediate marker -> TC capacity +2) & already-satisfied OR-rule exclusion
    const tc = ctx.core.buildingById[109]!;
    const chainData = cloneData();
    chainData.conditional.push(
      { id: 99001, requires: [233], count: 1, effects: [] },
      { id: 99002, requires: [99001], count: 1, effects: [{ unit: 109, stat: 'capacity', op: 'add', value: 2 }] },
    );
    expect(techIds(109, 'Franks', 4, chainData)).toContain(233);
    expect(calculateGeneralGarrison(ctx, tc, cfg('Franks', 4, [233]), chainData).capacity).toBe(
      calculateGeneralGarrison(ctx, tc, cfg('Franks', 4, []), chainData).capacity + 2,
    );
    const baseSat = cloneData();
    baseSat.conditional.push({ id: 99005, requires: [102, 233], count: 1, effects: [{ unit: 109, stat: 'capacity', op: 'add', value: 1 }] });
    expect(techIds(109, 'Franks', 4, baseSat)).not.toContain(233);

    // 2. Cross-tech firepower & multi-projectile synergy: unlocks firing -> both techs retained
    const fpData = cloneData();
    fpData.techs[11] = mkRule(11, [{ unit: 74, stat: 'firepower', op: 'set', value: 1 }]);
    fpData.techs[233] = mkRule(233, [{ unit: 74, stat: 'attack', op: 'add', value: 4 }]);
    expect(techIds(109, 'Teutons', 4, fpData)).toContain(233);
    expect(calculateGeneralGarrison(ctx, tc, cfg('Teutons', 4, [11, 233], [{ unitId: 74, count: '1', entry: 'enter' }]), fpData).rows[0]!.powerEach!).toBeGreaterThan(
      calculateGeneralGarrison(ctx, tc, cfg('Teutons', 4, [11], [{ unitId: 74, count: '1', entry: 'enter' }]), fpData).rows[0]!.powerEach!,
    );
    const multiData = cloneData();
    multiData.techs[233] = mkRule(233, [{ unit: 4, stat: 'secondaryProjectile', op: 'set', value: 54 }]);
    multiData.techs[608] = { ...multiData.techs[608]!, effects: [...multiData.techs[608]!.effects, { unit: 4, stat: 'total', op: 'add', value: 1 }] };
    expect(techIds(109, 'Franks', 4, multiData)).toContain(233);

    // 3. Underflow recovery: automatic rule zeros building attack; manual tech adds attack back -> retained & computes cleanly
    const d3 = cloneData();
    d3.civs.Franks = {
      ...d3.civs.Franks!,
      automatic: [...d3.civs.Franks!.automatic, mkRule(99001, [{ op: 'mul', stat: 'attack', unit: 79, value: 0 }])],
    };
    d3.techs[199] = mkRule(199, [{ op: 'add', stat: 'attack', unit: 79, value: 5 }]);
    expect(techIds(79, 'Franks', 4, d3)).toContain(199);
    const res3 = calculateGeneralGarrison(ctx, ctx.core.buildingById[79]!, cfg('Franks', 4, [199], [{ unitId: 4, count: '5', entry: 'enter' }]), d3);
    expect(res3.errors).toEqual([]);
    expect(res3.totalProjectiles).toBeGreaterThan(0);

    // 4. Non-commuting reload + attack synergy with sign-flip firepower
    const d4 = cloneData();
    d4.units[4] = { ...d4.units[4]!, attack: 4, reload: 2, firepower: -4 };
    d4.techs[199] = mkRule(199, [{ op: 'mul', stat: 'attack', unit: 4, value: 2 }]);
    d4.techs[200] = mkRule(200, [{ op: 'set', stat: 'firepower', unit: 4, value: 4 }]);
    expect(techIds(79, 'Franks', 4, d4)).toContain(200);
  });
});
