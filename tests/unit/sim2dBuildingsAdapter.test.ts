import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts/check-layers.mjs is a native Node ESM module without declaration.
import { parseImports, ROOT } from '../../scripts/check-layers.mjs';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildingAge, militaryTechAge } from '../../src/domain/availabilityAge';
import { totalDamage } from '../../src/domain/damageCore';
import { damageByClass } from '../../src/domain/duelFighter';
import { GENERAL_GARRISON_DATA, type GeneralGarrisonData } from '../../src/domain/garrison/types';
import { emptyMixedDuel } from '../../src/domain/mixedDuelParams';
import { calculateSiege } from '../../src/domain/siege';
import { runSim2d, SIM2D_DEFENSE_BUILDING_IDS, type Sim2dInput } from '../../src/domain/sim2d';
import { compileSim2dBuildingSlot } from '../../src/domain/sim2dBuildingAdapter';
import { weightedCost } from '../../src/domain/weightedCost';
import { buildDuelBattleEnvView } from '../../src/features/duel/logic/duelEnvView';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';
import { buildMixedSimSetup } from '../../src/features/duel/logic/mixedBuildingsSanitize';
import { ctx } from './helpers';
import { gCtx, makeUnitFighter, mustOk, TREES } from './helpers/sim2dFixtures';

const DEFENSE_CASES = [
  { bid: 79, civ: 'Britons', age: 2, garUid: 4, garEntry: 'enter' as const, garCount: 5 },
  { bid: 234, civ: 'Britons', age: 3, garUid: 24, garEntry: 'enter' as const, garCount: 5 },
  { bid: 235, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter' as const, garCount: 5 },
  { bid: 82, civ: 'Britons', age: 4, garUid: 492, garEntry: 'enter' as const, garCount: 20 },
  { bid: 109, civ: 'Britons', age: 3, garUid: 83, garEntry: 'enter' as const, garCount: 15 },
  { bid: 236, civ: 'Turks', age: 4, garUid: 5, garEntry: 'enter' as const, garCount: 5 },
  { bid: 1665, civ: 'Sicilians', age: 4, garUid: 1659, garEntry: 'enter' as const, garCount: 10 },
  { bid: 1251, civ: 'Bulgarians', age: 4, garUid: 4, garEntry: 'enter' as const, garCount: 20 },
  { bid: 1806, civ: 'Georgians', age: 3, garUid: 285, garEntry: 'deposit' as const, garCount: 5 },
] as const;

const SIEGE_MATRIX = [
  { attUid: 1258, attCiv: 'Franks', attAge: 3 as const, attTechs: [] as number[], bid: 82, defCiv: 'Britons', defAge: 3 as const, defTechs: [] as number[] },
  { attUid: 1258, attCiv: 'Franks', attAge: 4 as const, attTechs: [] as number[], bid: 82, defCiv: 'Spanish', defAge: 4 as const, defTechs: [50, 51] },
  { attUid: 331, attCiv: 'Britons', attAge: 4 as const, attTechs: [] as number[], bid: 82, defCiv: 'Persians', defAge: 4 as const, defTechs: [7, 50, 51] },
  { attUid: 36, attCiv: 'Turks', attAge: 4 as const, attTechs: [] as number[], bid: 236, defCiv: 'Turks', defAge: 4 as const, defTechs: [50, 51] },
  { attUid: 1258, attCiv: 'Franks', attAge: 3 as const, attTechs: [] as number[], bid: 79, defCiv: 'Spanish', defAge: 3 as const, defTechs: [50] },
] as const;

describe('sim2dBuildingAdapter, 9 defense buildings, siege parity & zero-building regression', () => {
  it('covers all SIM2D_DEFENSE_BUILDING_IDS', () => {
    expect(DEFENSE_CASES.map((c) => c.bid)).toEqual([...SIM2D_DEFENSE_BUILDING_IDS]);
  });

  it.each(DEFENSE_CASES)('compiles defense building $bid ($civ age $age) empty & full garrison', (c) => {
    const emptyRes = compileSim2dBuildingSlot(gCtx, { civ: c.civ, age: c.age, buildingId: c.bid, placement: 'front', selectedTechIds: [] });
    expect(emptyRes.ok, `empty ${c.bid}: ${emptyRes.errors.join(';')}`).toBe(true);
    const b = CORE.buildingById[c.bid]!;
    expect([
      emptyRes.slot!.fighter.hp > 0, emptyRes.slot!.fighter.armor['所有建筑'], emptyRes.slot!.fighter.armor['标准建筑'],
      emptyRes.slot!.fighter.contact?.speed, emptyRes.slot!.fighter.contact?.radiusX, emptyRes.slot!.fighter.contact?.outlineRadiusX,
      emptyRes.slot!.capacity > 0,
    ]).toEqual([true, b.barm, 0, 0, b.collisionRadiusX, b.outlineRadiusX, true]);

    const fullRes = compileSim2dBuildingSlot(gCtx, {
      civ: c.civ, age: c.age, buildingId: c.bid, placement: 'middle', selectedTechIds: [],
      garrison: [{ unitId: c.garUid, count: c.garCount, entry: c.garEntry, ...(c.garEntry === 'enter' ? { fighter: makeUnitFighter(c.garUid, c.civ, c.age) } : {}) }],
    });
    expect([fullRes.ok, fullRes.preview!.usedSlots], `full ${c.bid}: ${fullRes.errors.join(';')}`).toEqual([true, c.garCount]);
    if (c.garEntry === 'deposit') {
      expect([fullRes.slot!.relicCount, fullRes.slot!.garrison, fullRes.preview!.secondaryShots > 0]).toEqual([c.garCount, undefined, true]);
    } else {
      expect([fullRes.preview!.combatGarrisonCount, fullRes.preview!.totalProjectiles >= emptyRes.preview!.totalProjectiles]).toEqual([c.garCount, true]);
    }
  });

  it('fails closed when explainGeneralGarrison returns totalProjectiles === null', () => {
    const brokenData: GeneralGarrisonData = {
      ...GENERAL_GARRISON_DATA,
      units: { ...GENERAL_GARRISON_DATA.units, '79': { ...GENERAL_GARRISON_DATA.units['79']!, max: Number.NaN } },
    };
    const res = compileSim2dBuildingSlot(gCtx, { civ: 'Britons', age: 2, buildingId: 79, placement: 'front', selectedTechIds: [] }, brokenData);
    expect([res.ok, res.slot, res.errors.length > 0]).toEqual([false, undefined, true]);
  });

  it.each(SIEGE_MATRIX)('matches calculateSiege per-hit damage: $attCiv($attUid) vs $defCiv($bid)', (m) => {
    const armorTechIds = m.defTechs.filter((id) => id === 50 || id === 51);
    const siegeRes = calculateSiege(CORE.unitById[m.attUid]!, CORE.buildingById[m.bid]!, 1, m.attCiv, armorTechIds, m.attTechs, { techs: CORE.techs, trees: TREES }, m.defAge, m.attAge, m.defCiv);
    if (!siegeRes.verified) throw new Error(`siege ${m.attUid} vs ${m.bid}: ${siegeRes.reason}`);

    const compiled = compileSim2dBuildingSlot(gCtx, { civ: m.defCiv, age: m.defAge, buildingId: m.bid, placement: 'front', selectedTechIds: m.defTechs });
    expect(compiled.ok).toBe(true);
    const attFighter = makeUnitFighter(m.attUid, m.attCiv, m.attAge, m.attTechs);
    const sim2dHit = totalDamage(damageByClass(attFighter, compiled.slot!.fighter));
    if (m.defCiv === 'Persians' && m.defTechs.includes(7)) {
      expect(compiled.slot!.fighter.bonusDamageResistance).toBeCloseTo(0.25, 6);
      const noCit = compileSim2dBuildingSlot(gCtx, { civ: m.defCiv, age: m.defAge, buildingId: m.bid, placement: 'front', selectedTechIds: armorTechIds });
      const noCitHit = totalDamage(damageByClass(attFighter, noCit.slot!.fighter));
      expect([noCitHit, sim2dHit < noCitHit]).toEqual([siegeRes.damage, true]);
    } else {
      expect(sim2dHit).toBe(siegeRes.damage);
    }
  });

  it('adds exact +2 Arson bonus damage, preserves zero-building parity & enforces domain purity', () => {
    const watchTower = compileSim2dBuildingSlot(gCtx, { civ: 'Spanish', age: 4, buildingId: 79, placement: 'front', selectedTechIds: [50] }).slot!;
    expect(totalDamage(damageByClass(makeUnitFighter(567, 'Franks', 4, [602]), watchTower.fighter)) - totalDamage(damageByClass(makeUnitFighter(567, 'Franks', 4, []), watchTower.fighter))).toBe(2);

    const baseInput: Sim2dInput = {
      a: [{ uid: 38, count: 10, fighter: makeUnitFighter(38, 'Franks', 3) }],
      b: [{ uid: 24, count: 15, fighter: makeUnitFighter(24, 'Britons', 3) }],
      options: { seed: 207401, elevation: 'a', formation: 'staggered', terrain: 'chokepoint' },
    };
    const [r1, r2] = [mustOk(runSim2d(baseInput)), mustOk(runSim2d({ ...baseInput, buildings: {} }))];
    expect([r1.summary.a.buildings, r1.summary.a.garrison, r1.summary.b.buildings, r1.summary.b.garrison]).toEqual([undefined, undefined, undefined, undefined]);
    expect({ ...r1.summary, computeMs: 0 }).toEqual({ ...r2.summary, computeMs: 0 });
    expect([r1.replay?.frameCount, Array.from(r1.replay!.unitFrames), Array.from(r1.replay!.rowHp)]).toEqual([
      r2.replay?.frameCount, Array.from(r2.replay!.unitFrames), Array.from(r2.replay!.rowHp),
    ]);

    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((entry) => {
        const full = join(dir, entry);
        return statSync(full).isDirectory() ? walk(full) : full.endsWith('.ts') ? [full] : [];
      });
    const forbidden = [/from\s+['"]react['"]/, /from\s+['"][^'"]*data\/core/, /from\s+['"][^'"]*datEffects/, /from\s+['"][^'"]*garrison\//, /from\s+['"][^'"]*data\/game\/.*\.json/];
    for (const file of walk(join(process.cwd(), 'src/domain/sim2d'))) {
      const content = readFileSync(file, 'utf8');
      for (const rx of forbidden) expect(rx.test(content), `Forbidden import ${rx} in ${file}`).toBe(false);
    }
    const adapterContent = readFileSync(join(process.cwd(), 'src/domain/sim2dBuildingAdapter.ts'), 'utf8');
    expect([/from\s+['"][^'"]*data\/core/.test(adapterContent), /from\s+['"]react['"]/.test(adapterContent)]).toEqual([false, false]);
  });

  it('locks Celts 482 seed=42 triplets in reduced & full tech configs (issue 2749)', () => {
    const runCeltVsFranks = (techs: number[]) => {
      const aIn = { civ: 'Celts', age: '4', techs: techs.map(String), rows: [], buildings: [{ bid: '82', pos: 'front' as const, garrison: [{ uid: '24', qty: '10', entry: 'enter' as const }] }] };
      const bIn = { civ: 'Franks', age: '4', techs: ['39', '67', '68', '75', '80', '81', '82'], rows: [{ uid: '569', qty: '25' }] };
      const aView = resolveMixedSide(ctx, CORE, aIn, 'a');
      const bView = resolveMixedSide(ctx, CORE, bIn, 'b');
      expect([aView.errors, bView.errors]).toEqual([[], []]);
      const envView = buildDuelBattleEnvView({ env: { elevation: 'flat', terrain: 'open', staggered: 'none' }, isOneVOne: false });
      const { input } = buildMixedSimSetup({ ctx, input: { ...emptyMixedDuel('fixed'), a: aIn, b: bIn }, aView, bView, seed: 42, isCustomSeed: true, friendlyFireOnAllies: true, envView });
      const res = mustOk(runSim2d(input));
      const bldg = res.summary.a.buildings![0]!;
      return {
        rof: aView.buildings![0]!.slot!.fighter.rof,
        shots: bldg.shotsFired,
        dmg: bldg.damageDealt,
        enemyAlive: res.summary.b.total.alive,
      };
    };
    const reduced = [47, 93, 199, 200, 322];
    expect(runCeltVsFranks(reduced)).toEqual({ rof: 2, shots: 300, dmg: 1868, enemyAlive: 16 });
    expect(runCeltVsFranks([...reduced, 482])).toEqual({ rof: 1.5, shots: 360, dmg: 1983, enemyAlive: 15 });
    const full = [47, 50, 93, 199, 200, 211, 212, 219, 322, 379];
    expect(runCeltVsFranks(full)).toEqual({ rof: 2, shots: 460, dmg: 2880, enemyAlive: 10 });
    expect(runCeltVsFranks([...full, 482])).toEqual({ rof: 1.5, shots: 576, dmg: 3135, enemyAlive: 9 });
  });

  it('passes Bohemians Age 3 Chemistry 47 across 4 buildings & checks 44,576-cell grid (issue 2749)', () => {
    const earlyHits: string[] = [];
    const buildingHits = new Map<string, number[]>();
    for (const c of civs) {
      for (let age = 1; age <= 4; age++) {
        for (const t of CORE.techs) {
          if (militaryTechAge(c.en, t.id, t.age) <= age && t.age > age) {
            const key = `${c.en}@${age}:${t.id}`;
            earlyHits.push(key);
            const hits: number[] = [];
            for (const bid of SIM2D_DEFENSE_BUILDING_IDS) {
              const b = CORE.buildingById[bid]!;
              if (!b.civs.includes(c.en) || buildingAge(b, c.en, TREES) > age) continue;
              const gar = bid === 109 ? [{ unitId: 83, count: 1, entry: 'enter' as const, fighter: makeUnitFighter(83, c.en, age) }] : undefined;
              const noT = compileSim2dBuildingSlot(gCtx, { civ: c.en, age, buildingId: bid, placement: 'front', selectedTechIds: [], garrison: gar });
              const withT = compileSim2dBuildingSlot(gCtx, { civ: c.en, age, buildingId: bid, placement: 'front', selectedTechIds: [t.id], garrison: gar });
              if (noT.ok && withT.ok && JSON.stringify(noT.slot!.fighter) !== JSON.stringify(withT.slot!.fighter)) hits.push(bid);
            }
            buildingHits.set(key, hits.sort((a, b) => a - b));
          }
        }
      }
    }
    expect(earlyHits.sort()).toEqual(['Bohemians@3:47', 'Jurchens@3:377', 'Persians@3:436']);
    expect(buildingHits.get('Bohemians@3:47')).toEqual([79, 82, 109, 234]);
    expect(buildingHits.get('Jurchens@3:377')).toEqual([]);
    expect(buildingHits.get('Persians@3:436')).toEqual([]);

    const checkBoh = (bid: number, garUid: number, garCount: number, baseTechs: number[], expAtk: number, expProj: number, expPower: number, expPrimary?: number) => {
      const aIn = { civ: 'Bohemians', age: '3', techs: [...baseTechs, 47].map(String), rows: [], buildings: [{ bid: String(bid), pos: 'front' as const, garrison: [{ uid: String(garUid), qty: String(garCount), entry: 'enter' as const }] }] };
      const view = resolveMixedSide(ctx, CORE, aIn, 'a');
      expect(view.errors, `Bohemians ${bid}`).toEqual([]);
      const bView = view.buildings![0]!;
      expect(bView.slot!.fighter.attack['穿刺']).toBe(expAtk);
      expect(bView.slot!.secondary?.attacks['穿刺']).toBe(expAtk);
      expect(bView.preview!.totalProjectiles).toBe(expProj);
      expect(bView.preview!.garrisonPower).toBe(expPower);
      if (expPrimary !== undefined) expect(bView.preview!.primaryShots).toBe(expPrimary);
    };
    const towerBase = [50, 93, 199, 200, 211, 212, 322];
    checkBoh(79, 24, 5, towerBase, 8, 5, 20);
    checkBoh(234, 24, 5, towerBase, 10, 5, 20);
    checkBoh(82, 24, 10, towerBase, 14, 10, 40);
    checkBoh(109, 83, 5, [50, 93, 199, 200, 322], 8, 5, 20, 0);

    // 非波希米亚 Age 3 传入 47 必须被拦截
    const frNo47 = compileSim2dBuildingSlot(gCtx, { civ: 'Franks', age: 3, buildingId: 234, placement: 'front', selectedTechIds: [50, 199, 200] });
    const frWith47 = compileSim2dBuildingSlot(gCtx, { civ: 'Franks', age: 3, buildingId: 234, placement: 'front', selectedTechIds: [47, 50, 199, 200] });
    expect(frWith47.slot!.fighter.attack['穿刺']).toBe(frNo47.slot!.fighter.attack['穿刺']);
  });

  it('settles Slavs 455 cost, destroyed/undamaged ledgers & enforces import boundaries (issue 2749)', () => {
    const costOf = (civ: string, age: number, bid: number, techs: number[]) => {
      const r = compileSim2dBuildingSlot(gCtx, { civ, age, buildingId: bid, placement: 'front', selectedTechIds: techs });
      expect(r.ok).toBe(true);
      return r.slot!.fighter.cost;
    };
    const castleOn = costOf('Slavs', 4, 82, [455]);
    const castleOff = costOf('Slavs', 4, 82, []);
    expect([castleOn, weightedCost(castleOn)]).toEqual([{ Wood: 260, Stone: 390 }, 624]);
    expect([castleOff, weightedCost(castleOff)]).toEqual([{ Wood: 0, Stone: 650 }, 650]);
    expect([costOf('Slavs', 3, 79, [455]), weightedCost(costOf('Slavs', 3, 79, [455]))]).toEqual([{ Wood: 85, Stone: 75 }, 151.5]);
    expect([costOf('Slavs', 4, 234, [455]), weightedCost(costOf('Slavs', 4, 234, [455]))]).toEqual([{ Wood: 85, Stone: 75 }, 151.5]);
    expect([costOf('Slavs', 4, 234, []), weightedCost(costOf('Slavs', 4, 234, []))]).toEqual([{ Wood: 35, Stone: 125 }, 156.5]);
    // 反例：Age 2 箭塔与 Age 4 城镇中心 109 强传 455 保持原价
    expect(costOf('Slavs', 2, 79, [455])).toEqual({ Wood: 35, Stone: 125 });
    expect(costOf('Slavs', 4, 109, [455])).toEqual({ Wood: 275, Stone: 100 });

    const castleSlot = compileSim2dBuildingSlot(gCtx, { civ: 'Slavs', age: 4, buildingId: 82, placement: 'front', selectedTechIds: [455] }).slot!;
    const destroyed = mustOk(runSim2d({
      a: [{ uid: 331, count: 10, fighter: makeUnitFighter(331, 'Britons', 4) }],
      b: [],
      buildings: { b: [castleSlot] },
      options: { seed: 42, maxTime: 300 },
    }));
    expect(destroyed.summary.b.buildings![0]!.alive).toBe(false);
    const lost = destroyed.summary.b.total.lostCost;
    expect(lost).toEqual({ Food: 0, Wood: 260, Gold: 0, Stone: 390, total: 650 });
    expect(weightedCost({ Food: lost.Food, Wood: lost.Wood, Gold: lost.Gold, Stone: lost.Stone })).toBe(624);

    const undamaged = mustOk(runSim2d({
      a: [{ uid: 74, count: 1, fighter: makeUnitFighter(74, 'Britons', 1) }],
      b: [],
      buildings: { b: [castleSlot] },
      options: { seed: 42, maxTime: 60 },
    }));
    expect(undamaged.summary.b.buildings![0]!.alive).toBe(true);
    expect(undamaged.summary.b.total.lostCost).toEqual({ Food: 0, Wood: 0, Gold: 0, Stone: 0, total: 0 });

    const adapterEdges = parseImports(resolvePath(ROOT, 'src/domain/sim2dBuildingAdapter.ts')) as { to: string | null; typeOnly: boolean; dynamic: boolean }[];
    const adapterDirect = adapterEdges.filter((e) => !e.typeOnly && !e.dynamic).map((e) => e.to);
    for (const banned of ['src/domain/frontlineBuildings.ts', 'src/domain/productionCatalog.ts', 'src/data/core.ts', 'react']) {
      expect(adapterDirect).not.toContain(banned);
    }
    const leafEdges = parseImports(resolvePath(ROOT, 'src/domain/defenseBuildingCost.ts')) as { to: string | null; typeOnly: boolean; dynamic: boolean }[];
    expect(leafEdges.filter((e) => !e.typeOnly && !e.dynamic).map((e) => e.to).sort()).toEqual([
      'src/domain/frontlineRoute.ts',
      'src/domain/unitCost.ts',
    ]);
  });
});
