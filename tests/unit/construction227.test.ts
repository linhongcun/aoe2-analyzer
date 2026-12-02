import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees } from '../../src/data';
import {
  calculateConstruction,
  constructionLink,
  constructionTechs,
  decodeConstruction,
  encodeConstruction,
  freeConstructionTechs,
  idealConstructionSeconds,
  toggleConstructionTech,
  CONSTRUCTION_DATA,
  DEFAULT_CONSTRUCTION,
  type ConstructionConfig,
  type ConstructionContext,
  type ConstructionTask,
} from '../../src/domain/construction';
import eco from '../../data/game/eco.json';
import { buildOrders } from '../../src/data/buildOrders';
import { simulateBuild, type EcoData } from '../../src/domain/buildSim';
import { GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';
import { gatherModel, hasGatherAttrEffect } from '../../src/domain/realCost';
let ctx: ConstructionContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});
const config = (extra: Partial<ConstructionConfig> = {}): ConstructionConfig => ({ ...DEFAULT_CONSTRUCTION, techs: [], ...extra });
const calc = (extra: Partial<ConstructionConfig> = {}) => calculateConstruction(ctx, config(extra));
describe('#227 construction', () => {
  it('uses nonlinear simultaneous construction and total occupied villager time', () => {
    const r = calc();
    expect(r.errors).toEqual([]);
    expect(r.single).toBe(25);
    expect(r.target).toMatchObject({ seconds: 12.5, saved: 12.5, villagerSeconds: 50, forgone: null });
    expect(r.target!.seconds).not.toBe(25 / 4);
    expect(r.target!.marginalSeconds).toBeCloseTo(12.5 - 75 / 7);
    expect(r.target!.marginalVillagerSeconds).toBeCloseTo(375 / 7 - 50);
  });
  it('distinguishes fewer builders, equal comparison and a changed baseline', () => {
    expect(calc({ builders: '1', baseline: '4' }).target!.saved).toBe(-12.5);
    expect(calc({ baseline: '4' }).target!.saved).toBe(0);
    expect(calc({ baseline: '10' }).target!.seconds).toBe(calc().target!.seconds);
  });
  it.each([1, 2, 3])('matches the historical opening engine generic baseline for %s simultaneous builders', (builders) => {
    const source = buildOrders[0]!;
    const bo = {
      ...source,
      id: 'construction-check',
      steps: [
        {
          vils: 3,
          actions: [
            { type: 'gather' as const, task: 'build' as const, count: builders },
            { type: 'build' as const, building: 70 },
          ],
        },
      ],
    };
    const timeline = simulateBuild(bo, 'Generic', eco as unknown as EcoData, {}, { autoHouses: false });
    const done = timeline.buildingsDone.find((b) => b.building === 70)!;
    expect(done).toBeDefined();
    expect(Math.abs(done.at - idealConstructionSeconds(25, builders)!)).toBeLessThanOrEqual(0.10000001);
  });
  it('increasing builders reduces time but increases total occupied work', () => {
    for (let n = 1; n < 200; n++) {
      const a = idealConstructionSeconds(200, n)!,
        b = idealConstructionSeconds(200, n + 1)!;
      expect(b).toBeLessThan(a);
      expect((n + 1) * b).toBeGreaterThan(n * a);
    }
    expect(calc({ builders: '200' }).target!.marginalSeconds).toBeNull();
  });
  it.each(['0', '-1', '1.5', '', 'NaN', 'Infinity', '201', '100000000000000000000', '1e2', '01'])('rejects invalid builders %s', (builders) => {
    const r = calc({ builders });
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.target).toBeNull();
  });
  it.each(['-1', 'Infinity', '10.001', '', '11'])('rejects invalid gather distance %s', (walk) => expect(calc({ walk }).target).toBeNull());
  it('exports a complete ordinary-villager support matrix', () => {
    const rows = Object.entries(CONSTRUCTION_DATA.buildings);
    expect(rows).toHaveLength(38);
    expect(rows.filter(([, b]) => b.supported)).toHaveLength(37);
    expect(calc({ buildingId: 199 }).errors.join()).toContain('渔船');
  });
  it('calculates every civilization-enabled ordinary construction shape once prerequisites are selected', () => {
    let checked = 0;
    for (const b of ctx.core.buildings) {
      if (b.id === 199) continue;
      for (const civ of b.civs) {
        const techs = b.id === 236 ? [64] : (GARRISON_TECH_DATA.unitUpgradeTechs?.[b.id] ?? []);
        const r = calc({ civ, age: 4, buildingId: b.id, techs: [...techs] });
        expect(r.errors, `${civ}/${b.id}`).toEqual([]);
        expect(r.target!.seconds).toBeGreaterThan(0);
        checked++;
      }
    }
    expect(checked).toBe(1421);
  }, 30000);
  it.each([
    ['Spanish', 82, 3, true, 200 / 1.3],
    ['Romans', 70, 3, true, 25 / 1.05],
    ['Sicilians', 82, 3, true, 200 * 0.6666669845581055],
    ['Sicilians', 82, 3, false, 200],
  ] as const)('applies audited %s construction modifiers', (civ, buildingId, age, hasTownCenter, single) => {
    const r = calc({ civ, buildingId, age, hasTownCenter });
    expect(r.errors).toEqual([]);
    expect(r.single).toBeCloseTo(single, 4);
  });
  it('keeps the Spanish wonder exception separate from builder speed', () => {
    const r = calc({ civ: 'Spanish', age: 4, buildingId: 276 });
    expect(r.errors).toEqual([]);
    expect(r.single).toBeCloseTo((3500 * 1.0833300352096558) / 1.2999999523162842, 5);
  });
  it('uses TC annex150 rather than completed TC100, with starting-TC gates', () => {
    expect(calc({ buildingId: 109 }).single).toBe(150);
    for (const civ of ['Spanish', 'Sicilians']) {
      const r = calc({ civ, buildingId: 109, age: 1, hasTownCenter: false });
      expect(r.errors).toEqual([]);
      expect(r.single).toBeCloseTo(150, 4);
    }
    expect(calc({ civ: 'Sicilians', buildingId: 109 }).single).toBe(75);
    expect(calc({ civ: 'Spanish', buildingId: 109 }).single).toBeCloseTo(150 / 1.3, 4);
  });
  it('separates Cuman Feudal additional TC and its Castle restoration', () => {
    expect(calc({ civ: 'Cumans', age: 2, buildingId: 109 }).single).toBeCloseTo(270, 4);
    expect(calc({ civ: 'Cumans', age: 3, buildingId: 109 }).single).toBeCloseTo(150 * 1.7999999523162842 * 0.5555599927902222, 5);
    expect(calc({ civ: 'Cumans', age: 1, buildingId: 109, hasTownCenter: false }).single).toBe(150);
    expect(calc({ civ: 'Franks', age: 2, buildingId: 109 }).target).toBeNull();
    expect(calc({ age: 3, buildingId: 109, hasTownCenter: false }).target).toBeNull();
  });
  it('supports Cuman Feudal workshop and respects civilization building roster', () => {
    expect(calc({ civ: 'Cumans', age: 2, buildingId: 49 }).errors).toEqual([]);
    expect(calc({ civ: 'Franks', buildingId: 1665 }).target).toBeNull();
  });
  it('applies Crane once and rejects unavailable or premature research', () => {
    expect(calc({ techs: [54] }).single).toBeCloseTo(25 / 1.2, 5);
    for (const civ of ['Spanish', 'Sicilians', 'Romans', 'Cumans']) expect(calc({ civ, techs: [54] }).target).toBeNull();
    expect(calc({ age: 2, techs: [54] }).target).toBeNull();
    expect(calc({ techs: [54, 54] }).target).toBeNull();
  });
  it('applies own Wu team house modifier only once', () => {
    const r = calc({ civ: 'Wu' });
    expect(r.errors).toEqual([]);
    expect(r.single).toBe(12.5);
  });
  it('does not activate unreachable Vedic Teachings conditional rules', () => {
    expect(calc({ civ: 'Romans', age: 4, techs: [50, 51, 47, 93] }).single).toBeCloseTo(25 / 1.05, 5);
  });
  it('requires shape unlocks and adds legal prerequisites', () => {
    expect(calc({ civ: 'Britons', buildingId: 235, age: 4 }).target).toBeNull();
    const ids = toggleConstructionTech(ctx, config({ civ: 'Britons', buildingId: 235, age: 4 }), 63);
    expect(ids).toContain(140);
    expect(calc({ civ: 'Britons', buildingId: 235, age: 4, techs: ids }).errors).toEqual([]);
    expect(calc({ civ: 'Franks', buildingId: 236, age: 4 }).target).toBeNull();
  });
  it('free Korean shape upgrades and Chemistry prerequisite apply exactly once', () => {
    const a = calc({ civ: 'Koreans', buildingId: 235, age: 4 });
    expect(a.errors).toEqual([]);
    expect(a.free.has(140)).toBe(true);
    expect(a.free.has(63)).toBe(true);
    const b = calc({ civ: 'Koreans', buildingId: 236, age: 4, techs: [47] });
    expect(b.errors).toEqual([]);
    expect(b.free.has(64)).toBe(true);
    expect(b.single).toBe(80);
  });
  it('treats selected gathering as total occupied loss and computes baseline incremental loss', () => {
    const r = calc({ task: 'wood' }),
      rate = gatherModel(3, 'Franks', { techIds: new Set(), walkTiles: 3, farmTiles: 0 }).rate.wood;
    expect(r.target!.forgone).toBeCloseTo(50 * rate, 8);
    expect(r.target!.extraForgone).toBeCloseTo(25 * rate, 8);
    const far = calc({ task: 'wood', walk: '10' });
    expect(far.target!.forgone).toBeLessThan(r.target!.forgone!);
    expect(far.target!.seconds).toBe(r.target!.seconds);
    const improved = calc({ task: 'wood', techs: [202] });
    expect(improved.target!.forgone).toBeGreaterThan(r.target!.forgone!);
  });
  it('preserves all explicit settings in a share round trip', () => {
    const c = config({
      buildingId: 109,
      civ: 'Cumans',
      age: 2,
      builders: '8',
      baseline: '3',
      task: 'gold',
      walk: '2.5',
      farm: '1',
      hasTownCenter: true,
      techs: [55],
    });
    expect(decodeConstruction('?' + encodeConstruction(c))).toEqual({ config: c, errors: [] });
  });
  it.each(['?cv=1', '?cv=2&building=70', '?cv=1&cv=1', '?mystery=x'])('marks malformed shares %s', (url) =>
    expect(decodeConstruction(url).errors.length).toBeGreaterThan(0),
  );
  it.each([{ builders: '-1' }, { baseline: '0' }, { builders: '1.5' }, { builders: '201' }, { walk: 'Infinity' }, { farm: '-1' }])(
    'locks malformed numeric shares %s',
    (fields) => expect(decodeConstruction(encodeConstruction(config(fields))).errors.length).toBeGreaterThan(0),
  );
  it.each(['%FF', '%ZZ', '%E0%A4%A'])('rejects malformed URI encoding %s', (value) =>
    expect(decodeConstruction(encodeConstruction(config()) + '&bad=' + value).errors.length).toBeGreaterThan(0),
  );
  it('locks unknown catalog or illegal technology context in an incoming share', () => {
    expect(decodeConstruction(encodeConstruction(config({ civ: 'Unknown' })), ctx).errors.length).toBeGreaterThan(0);
    expect(decodeConstruction(encodeConstruction(config({ civ: 'Spanish', techs: [54] })), ctx).errors.length).toBeGreaterThan(0);
  });
  it('rejects duplicate technology fields and lists', () => {
    const url = encodeConstruction(config());
    expect(decodeConstruction(url + '&techs=54').errors.length).toBeGreaterThan(0);
    expect(decodeConstruction(encodeConstruction(config({ techs: [54, 54] }))).errors.length).toBeGreaterThan(0);
  });
  it('makes a complete contextual building entry and preserves valid simulator selections', () => {
    const href = constructionLink(ctx, { buildingId: 82, civ: 'Spanish', age: 3, techs: [50, 54] });
    expect(href).toMatch(/^\/construction\?/);
    const parsed = decodeConstruction(href.split('?')[1]!);
    expect(parsed.errors).toEqual([]);
    expect(parsed.config.techs).toEqual([50]);
    expect(parsed.config.buildingId).toBe(82);
  });
  it('reports independent per-field errors without cross-marking paired valid inputs (issue 1460)', () => {
    const badBuilders = calc({ builders: '-2' });
    expect(badBuilders.fieldErrors).toEqual({ builders: '施工人数须为 1–200 的整数。' });
    expect(badBuilders.errors).toEqual(['施工人数须为 1–200 的整数。']);

    const badBaseline = calc({ baseline: '201' });
    expect(badBaseline.fieldErrors).toEqual({ baseline: '基准人数须为 1–200 的整数。' });
    expect(badBaseline.errors).toEqual(['基准人数须为 1–200 的整数。']);

    const badWalkNoTask = calc({ task: '', walk: '-1' });
    expect(badWalkNoTask.fieldErrors).toEqual({ walk: '木金石单程距离须为 0–10 格，最多三位小数。' });
    expect(badWalkNoTask.errors).toEqual(['木金石单程距离须为 0–10 格，最多三位小数。']);

    const badFarmNoTask = calc({ task: '', farm: '10.001' });
    expect(badFarmNoTask.fieldErrors).toEqual({ farm: '农田单程距离须为 0–10 格，最多三位小数。' });
    expect(badFarmNoTask.errors).toEqual(['农田单程距离须为 0–10 格，最多三位小数。']);

    const allBad = calc({ builders: '0', baseline: '1.5', walk: '-1', farm: '11' });
    expect(allBad.fieldErrors).toEqual({
      builders: '施工人数须为 1–200 的整数。',
      baseline: '基准人数须为 1–200 的整数。',
      walk: '木金石单程距离须为 0–10 格，最多三位小数。',
      farm: '农田单程距离须为 0–10 格，最多三位小数。',
    });
    expect(allBad.errors).toHaveLength(4);
  });
  it('keeps non-field errors out of fieldErrors (issue 1460)', () => {
    const fishTrap = calc({ buildingId: 199 });
    expect(fishTrap.errors.length).toBeGreaterThan(0);
    expect(fishTrap.fieldErrors).toEqual({});

    const missingShape = calc({ civ: 'Britons', buildingId: 235, age: 4 });
    expect(missingShape.errors.length).toBeGreaterThan(0);
    expect(missingShape.fieldErrors).toEqual({});

    const tcGate = calc({ buildingId: 109, age: 3, hasTownCenter: false });
    expect(tcGate.errors.length).toBeGreaterThan(0);
    expect(tcGate.fieldErrors).toEqual({});
  });
  it('reports Danes res:299 uncounted gather warning on forgone farm calculation (issue 1521)', () => {
    const r = calc({ buildingId: 82, civ: 'Danes', age: 4, builders: '1', baseline: '1', hasTownCenter: true, task: 'farm', walk: '3', farm: '1' });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      '理论同时施工：所有普通村民已到场，不计步行、阻挡、分批到达、战斗或维修。没有在游戏里实测。',
      '食物采集加成未计入：停采量采用已支持的采集模型。',
      '停采量为该方案全部施工者占用的估计损失；基准增量另列，不等于提前完工收益。不计盟友经济加成及特殊存放机制。',
    ]);
    const noTask = calc({ buildingId: 82, civ: 'Danes', age: 4, builders: '1', baseline: '1', hasTownCenter: true, task: '' });
    expect(noTask.errors).toEqual([]);
    expect(noTask.warnings.some((w) => w.includes('食物采集加成'))).toBe(false);
  });
  it('reports Khitans pasture uncounted gather warning on forgone farm calculation (Issue 1532)', () => {
    const r = calc({ buildingId: 82, civ: 'Khitans', age: 4, builders: '1', baseline: '1', hasTownCenter: true, task: 'farm', walk: '3', farm: '1' });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([
      '理论同时施工：所有普通村民已到场，不计步行、阻挡、分批到达、战斗或维修。没有在游戏里实测。',
      '牧场取代农田未计入：停采量采用已支持的采集模型。',
      '停采量为该方案全部施工者占用的估计损失；基准增量另列，不等于提前完工收益。不计盟友经济加成及特殊存放机制。',
    ]);
    const noTask = calc({ buildingId: 82, civ: 'Khitans', age: 4, builders: '1', baseline: '1', hasTownCenter: true, task: '' });
    expect(noTask.errors).toEqual([]);
    expect(noTask.warnings.some((w) => w.includes('牧场取代农田'))).toBe(false);
  });
  it('limits constructionTechs gathering pool to 11 gather ecoTechs across all 56 civs (Issue 1536)', () => {
    const expectedGatherIds = [13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279];
    const derivedGatherIds = Object.entries(eco.ecoTechs)
      .filter(([, tech]) => hasGatherAttrEffect(tech.effects))
      .map(([id]) => Number(id))
      .sort((a, b) => a - b);
    expect(derivedGatherIds).toEqual(expectedGatherIds);

    const forbidden = new Set([47, 373, 506, 8, 12, 15, 17, 22, 23, 34, 35, 48, 65, 101, 102, 103, 280, 906]);
    const tasks: ConstructionTask[] = ['', 'farm', 'wood', 'gold', 'stone'];
    expect(civs).toHaveLength(56);
    for (const civ of civs) {
      for (const age of [1, 2, 3, 4]) {
        for (const task of tasks) {
          for (const buildingId of [82, 235, 236]) {
            const shapeIds = new Set(buildingId === 236 ? [64] : (GARRISON_TECH_DATA.unitUpgradeTechs?.[buildingId] ?? []));
            const ids = constructionTechs(ctx, config({ buildingId, civ: civ.en, age, task, techs: [] })).map((t) => t.id);
            for (const id of ids) {
              expect(forbidden.has(id), `${civ.en}/age=${age}/b=${buildingId}/task=${task}/tech=${id}`).toBe(false);
              expect(
                id === 54 || shapeIds.has(id) || (task !== '' && derivedGatherIds.includes(id)),
                `${civ.en}/age=${age}/b=${buildingId}/task=${task}/tech=${id}`,
              ).toBe(true);
            }
          }
        }
      }
    }

    const turksWood = config({ buildingId: 82, civ: 'Turks', age: 4, task: 'wood', techs: [] });
    const turksIds = constructionTechs(ctx, turksWood)
      .map((t) => t.id)
      .sort((a, b) => a - b);
    expect(turksIds).toEqual([13, 14, 54, 55, 182, 202, 203, 213, 221, 249, 278]);
    expect(turksIds).toHaveLength(11);
    const turksRes = calculateConstruction(ctx, turksWood);
    expect(turksRes.errors).toEqual([]);
    expect(turksRes.target!.seconds).toBe(100);
    expect(turksRes.target!.forgone).toBeCloseTo(120.7, 1);

    const bohCastle = config({ buildingId: 82, civ: 'Bohemians', age: 3, task: 'wood', techs: [] });
    const bohIds = constructionTechs(ctx, bohCastle).map((t) => t.id);
    expect(bohIds).not.toContain(47);
    expect(bohIds).not.toContain(373);
    expect([...calculateConstruction(ctx, bohCastle).free].sort((a, b) => a - b)).toEqual([55, 182, 278, 279]);
  });
  it('clips freeConstructionTechs to intrinsic construction/gather pool across 56 civs x 4 ages x 38 buildings x 5 tasks (Issue 1536)', () => {
    const gatherSet = new Set([13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279]);
    const tasks: ConstructionTask[] = ['', 'farm', 'wood', 'gold', 'stone'];
    const buildingIds = Object.keys(CONSTRUCTION_DATA.buildings).map(Number);
    expect(buildingIds).toHaveLength(38);
    const shapeAllowed = (buildingId: number) => {
      const ids = new Set<number>([54]);
      const add = (id: number) => {
        if (ids.has(id)) return;
        ids.add(id);
        const pre = ctx.core.techById[id]?.pre;
        if (pre) add(pre);
      };
      for (const id of buildingId === 236 ? [64] : (GARRISON_TECH_DATA.unitUpgradeTechs?.[buildingId] ?? [])) add(id);
      return ids;
    };
    const shapeByBuilding = new Map(buildingIds.map((id) => [id, shapeAllowed(id)]));
    for (const civ of civs) {
      for (const age of [1, 2, 3, 4]) {
        for (const buildingId of buildingIds) {
          const baseAllowed = shapeByBuilding.get(buildingId)!;
          for (const task of tasks) {
            const free = freeConstructionTechs(ctx, config({ buildingId, civ: civ.en, age, task, techs: [] }));
            for (const id of free) {
              expect(baseAllowed.has(id) || (task !== '' && gatherSet.has(id)), `${civ.en}/age=${age}/b=${buildingId}/task=${task}/free=${id}`).toBe(true);
            }
          }
        }
      }
    }

    const noTaskCivs = ['Bohemians', 'Byzantines', 'Franks', 'Magyars', 'Malay', 'Slavs', 'Teutons', 'Turks', 'Vietnamese', 'Vikings'];
    for (const civ of noTaskCivs) {
      expect(freeConstructionTechs(ctx, config({ buildingId: 82, civ, age: 4, task: '' })).size, `${civ} task=''`).toBe(0);
    }
    for (const civ of ['Byzantines', 'Magyars', 'Malay', 'Slavs', 'Teutons', 'Turks', 'Vietnamese']) {
      expect(freeConstructionTechs(ctx, config({ buildingId: 82, civ, age: 4, task: 'wood' })).size, `${civ} task='wood'`).toBe(0);
    }
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Franks', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([13, 14]);
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Bohemians', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([
      55, 182, 278, 279,
    ]);
    expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ: 'Vikings', age: 4, task: 'wood' }))].sort((a, b) => a - b)).toEqual([213, 249]);
  });
  it('preserves tower shape prereqs and keeps URL-imported Chemistry unlockable on non-tower buildings (Issue 1536)', () => {
    const korKeepCfg = config({ buildingId: 235, civ: 'Koreans', age: 4, task: '' });
    expect(constructionTechs(ctx, korKeepCfg).map((t) => t.id)).toEqual([54, 63]);
    const korKeep = calculateConstruction(ctx, korKeepCfg);
    expect(korKeep.errors).toEqual([]);
    expect([...korKeep.free].sort((a, b) => a - b)).toEqual([63, 140]);
    expect(korKeep.target!.seconds).toBe(40);

    const korBbtInit = config({ buildingId: 236, civ: 'Koreans', age: 4, task: '' });
    expect(constructionTechs(ctx, korBbtInit).map((t) => t.id)).toEqual([54, 64]);
    const korBbtNext = toggleConstructionTech(ctx, korBbtInit, 64);
    expect(korBbtNext).toContain(47);
    expect(korBbtNext).toContain(64);
    const korBbt = calculateConstruction(ctx, { ...korBbtInit, techs: korBbtNext });
    expect(korBbt.errors).toEqual([]);
    expect(korBbt.free.has(64)).toBe(true);
    expect(korBbt.single).toBe(80);
    expect(korBbt.target!.seconds).toBe(40);

    const turksBbtInit = config({ buildingId: 236, civ: 'Turks', age: 4, task: '' });
    expect(constructionTechs(ctx, turksBbtInit).map((t) => t.id)).toEqual([54, 64]);
    const turksBbtNext = toggleConstructionTech(ctx, turksBbtInit, 64);
    expect(turksBbtNext).toContain(47);
    expect(turksBbtNext).toContain(64);
    const turksBbt = calculateConstruction(ctx, { ...turksBbtInit, techs: turksBbtNext });
    expect(turksBbt.errors).toEqual([]);
    expect(turksBbt.free.has(47)).toBe(true);
    expect(turksBbt.single).toBe(80);
    expect(turksBbt.target!.seconds).toBe(40);

    const turksCastleWithChem = config({ buildingId: 82, civ: 'Turks', age: 4, task: '', techs: [47] });
    expect(constructionTechs(ctx, turksCastleWithChem).map((t) => t.id)).toContain(47);
    const turksCastleRes = calculateConstruction(ctx, turksCastleWithChem);
    expect(turksCastleRes.errors).toEqual([]);
    expect(turksCastleRes.free.has(47)).toBe(false);
    expect(toggleConstructionTech(ctx, turksCastleWithChem, 47)).not.toContain(47);
    expect(calculateConstruction(ctx, { ...turksCastleWithChem, task: 'wood' }).free.has(47)).toBe(false);
  });
  it('applies free Burmese lumberjack upgrades and keeps 4 other auto-bonus civs zero-leak (Issue 1535)', () => {
    const burmeseCases = [
      { buildingId: 82, age: 4, free: [202, 203, 221], forgone: 168.8653, extraForgone: 84.4327 },
      { buildingId: 82, age: 3, free: [202, 203], forgone: 158.0636, extraForgone: 79.0318 },
      { buildingId: 70, age: 2, free: [202], forgone: 17.3205, extraForgone: 8.6603 },
    ] as const;
    for (const c of burmeseCases) {
      const res = calc({
        buildingId: c.buildingId,
        civ: 'Burmese',
        age: c.age,
        builders: '4',
        baseline: '1',
        hasTownCenter: true,
        task: 'wood',
        walk: '3',
        farm: '0',
      });
      expect(res.errors, `Burmese/${c.buildingId}/age${c.age}`).toEqual([]);
      expect([...res.free].sort((a, b) => a - b)).toEqual([...c.free]);
      expect(res.target!.forgone).toBeCloseTo(c.forgone, 3);
      expect(res.target!.extraForgone).toBeCloseTo(c.extraForgone, 3);
    }

    for (const civ of ['Tatars', 'Burmese', 'Koreans', 'Muisca', 'Wu'] as const) {
      expect([...freeConstructionTechs(ctx, config({ buildingId: 82, civ, age: 4, task: '' }))], `${civ} task=''`).toEqual([]);
      const woodFree = [...freeConstructionTechs(ctx, config({ buildingId: 82, civ, age: 4, task: 'wood' }))].sort((a, b) => a - b);
      expect(woodFree, `${civ} task='wood'`).toEqual(civ === 'Burmese' ? [202, 203, 221] : []);
    }
  });
});

describe('#273 第 4 组：多人施工按条件出现的提示', () => {
  it.each(['Spanish', 'Romans'])('%s：建造速度加成提示', (civ) => {
    const r = calc({ civ });
    expect(r.warnings).toContain('本工具计入了这个文明的建造速度加成，结果可能和开局模拟不同。');
    expect(r.warnings.join()).not.toMatch(/旧开局模型|原字段/);
  });
  it('城镇中心：150 秒提示', () => {
    const r = calc({ buildingId: 109 });
    expect(r.warnings).toContain('按游戏里实际建造城镇中心的 150 秒计算，和其他页面里的 100 秒不是同一个口径。');
    expect(r.warnings.join()).not.toMatch(/施工附属物|基数|旧详情|开局模型/);
  });
  it('其他文明、其他建筑不出现这两条', () => {
    expect(calc({ civ: 'Franks', buildingId: 70 }).warnings.join()).not.toMatch(/建造速度加成|150 秒/);
  });
});
