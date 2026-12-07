/**
 * Consolidated garrison core: 30-config audit (#1062), legacy/general coverage (#905 / #1535),
 * candidate dedup & secondary/herdable suppression (#1547 / #1604), float32 precision (#1593)
 * & unit garrison summary search bounds (#1051).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import auditInput from '../../data/sources/garrison_audit.json';
import auditReport from '../../data/reports/garrison-audit.json';
import { buildAudit, parseAuditUrl, validateInput } from '../../scripts/garrison_audit';
import { civs, loadCore, loadTrees } from '../../src/data';
import { CUMAN_MERCENARY_KIPCHAK_ID, ELITE_KIPCHAK_ID, FEMALE_VILLAGER_ID, VILLAGER_UNIT_ID } from '../../src/domain/gameIds';
import { calculateGarrison, GARRISON_BUILDINGS, GARRISON_DATA, garrisonFreeTechs, garrisonTechs } from '../../src/domain/garrison';
import { isSuppressedGarrisonUnit, unitAvailable } from '../../src/domain/garrison/snapshot';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { SECONDARY_GARRISON_PRIMARY, suppressedHerdableIds } from '../../src/domain/garrison/variants';
import { GARRISON_COVERAGE, GARRISON_GENERAL_ONLY_MODES, GARRISON_MODE_COVERAGE } from '../../src/domain/garrisonCoverage';
import {
  calculateGeneralGarrison,
  explainGeneralGarrison,
  getFreeGarrisonTechs,
  getGarrisonBuildingAge,
  getGarrisonBuildings,
  getGarrisonCandidates,
  getGarrisonTechs,
  partitionGarrisonTechs,
  readGeneralGarrison,
  type GeneralGarrisonConfig,
  type GeneralGarrisonContext,
  type GeneralGarrisonRow,
} from '../../src/domain/garrisonGeneral';
import {
  availableHealingTechs,
  calculateGarrisonHealing,
  DEFAULT_HEALING_CONFIG,
  freeHealingTechs,
  getHealingCandidates,
  readHealingConfig,
} from '../../src/domain/garrisonHealing';
import { GARRISON_TECH_DATA, implicitShapeTechs } from '../../src/domain/garrisonTechs';
import { canonicalGarrisonUnitId, unitGarrisonSummary } from '../../src/features/units/garrisonSummary';

let ctx: GeneralGarrisonContext;
beforeAll(async () => {
  ctx = { core: await loadCore(), trees: await loadTrees() };
});

const mkCfg = (civ: string, age = 4, techs: number[] = [], rows: GeneralGarrisonRow[] = []): GeneralGarrisonConfig => ({ civ, age, techs, rows });

describe('Garrison model audit (#1062) & legacy/general coverage contract (#905 / #1535)', () => {
  it('reproduces all 30 PRD audit configs, totalProjectiles & rejects forged/drifted inputs or URLs', async () => {
    const audit = await buildAudit(auditInput);
    expect([audit.meta, audit.samples.length, new Set(auditReport.samples.map((s) => s.url)).size]).toEqual([auditReport.meta, 30, 30]);
    expect(audit.samples.map((s) => s.model.totalProjectiles)).toEqual([
      1, 2, 3, 4, 5, 5, 5, 4, 4, 1, 1, 5, 21, 0, 9, 10, 10, 8, 8, 8, 8, 14, 17, 18, 13, 17, 18, 0, 6, 5,
    ]);
    expect(audit.samples.find((s) => s.id === 'K-T-01')!.technology.free).toEqual([63, 140, 211, 212, 219]);
    expect(audit.samples.find((s) => s.id === 'M-ON-07')!.contributions[0]!.formula).toBe('-firepower');

    // Fail-closed validateInput & parseAuditUrl
    const badInput = structuredClone(auditInput) as Record<string, unknown>;
    badInput.patch = 1;
    expect(() => validateInput(badInput)).toThrow();
    const badCount = structuredClone(auditInput);
    badCount.samples[1]!.config.rows[0]!.count = '99';
    await expect(buildAudit(badCount)).rejects.toThrow('enum');

    const sample = auditReport.samples[1]!;
    const b = ctx.core.buildingById[sample.buildingId]!;
    const cfgSample = auditInput.samples[1]!.config as Parameters<typeof parseAuditUrl>[2];
    expect(parseAuditUrl(sample.url, b, cfgSample)).toEqual(cfgSample);
    expect(() => parseAuditUrl(sample.url.replace('tab=garrison', 'tab=other'), b, cfgSample)).toThrow();
  });

  it('aligns legacy villager garrison with general model & auto-applies free Thumb Ring 437 without leaking 436', () => {
    expect([GARRISON_BUILDINGS.length > 0, Object.keys(GARRISON_COVERAGE).length > 0, GARRISON_GENERAL_ONLY_MODES.length > 0, Object.keys(GARRISON_MODE_COVERAGE).length > 0]).toEqual([true, true, true, true]);
    expect([VILLAGER_UNIT_ID, FEMALE_VILLAGER_ID]).toEqual([83, 293]);
    const hosts = new Set(getGarrisonBuildings(ctx).map((b) => b.id));
    for (const id of GARRISON_BUILDINGS) {
      expect(hosts.has(id), String(id)).toBe(true);
      const b = ctx.core.buildingById[id]!;
      const leg = calculateGarrison({ core: ctx.core, trees: ctx.trees }, b, { civ: 'Franks', age: 4, techs: [], villagers: '5' });
      const gen = calculateGeneralGarrison(ctx, b, mkCfg('Franks', 4, [], [{ unitId: 83, count: '5', entry: 'enter' }]));
      expect([leg.capacity, leg.totalArrows], String(id)).toEqual([gen.capacity, gen.totalProjectiles]);
    }
    expect(garrisonFreeTechs({ core: ctx.core, trees: ctx.trees }, ctx.core.buildingById[109]!, { civ: 'Franks', age: 4, techs: [], villagers: '0' })).toEqual([]);
    expect(garrisonTechs({ core: ctx.core, trees: ctx.trees }, ctx.core.buildingById[79]!, 'Franks', 4).length).toBeGreaterThan(0);

    // Tatars auto-free 437 without exposing 436
    const tFree = getFreeGarrisonTechs(ctx, ctx.core.buildingById[109]!, mkCfg('Tatars', 3));
    const tAvail = getGarrisonTechs(ctx, ctx.core.buildingById[109]!, mkCfg('Tatars', 3));
    expect([tFree.includes(437), tAvail.some((t) => t.id === 436)]).toEqual([true, false]);
    expect(partitionGarrisonTechs(tAvail, tFree).automatic.some((t) => t.id === 437)).toBe(true);
    expect(Object.keys(GARRISON_DATA).length).toBeGreaterThan(0);
  });
});

describe('Candidate dedup, variant suppression, float32 precision & unitGarrisonSummary (#1051 / #1547 / #1593 / #1604)', () => {
  it('suppresses secondary/herdable/1260 variants, maps canonical IDs & preserves healing candidates', () => {
    expect([...SECONDARY_GARRISON_PRIMARY.entries()].sort((a, b) => a[0] - b[0])).toEqual([
      [759, 41], [761, 555], [886, 755], [887, 757], [1254, 1225], [1255, 1227],
      [1660, 1658], [1661, 1659], [1786, 93], [1787, 358], [1788, 359],
    ]);
    expect([...suppressedHerdableIds(GENERAL_GARRISON_DATA)].sort((a, b) => a - b)).toEqual([1596, 1598, 1600, 1963, 2085, 2087]);
    expect([canonicalGarrisonUnitId(ctx, 759, 'Goths', 4), canonicalGarrisonUnitId(ctx, 1661, 'Sicilians', 4), canonicalGarrisonUnitId(ctx, CUMAN_MERCENARY_KIPCHAK_ID, 'Cumans', 4)]).toEqual([41, 1659, ELITE_KIPCHAK_ID]);

    // Krepost 1227 valid vs secondary 1255 rejected; Kipchak 1260 suppressed
    const krep = ctx.core.buildingById[1251]!;
    const k1227 = calculateGeneralGarrison(ctx, krep, readGeneralGarrison(new URLSearchParams('gv=2&civ=Bulgarians&age=4&gtechs=&army=1227%3A20%3Ae'), krep).config);
    expect([k1227.errors.length, k1227.totalProjectiles, k1227.maxProjectiles]).toEqual([0, 5, 21]);
    expect(!unitAvailable(ctx, CUMAN_MERCENARY_KIPCHAK_ID, mkCfg('Cumans', 4), GENERAL_GARRISON_DATA) || isSuppressedGarrisonUnit(ctx, CUMAN_MERCENARY_KIPCHAK_ID, mkCfg('Cumans', 4), GENERAL_GARRISON_DATA)).toBe(true);

    // Representative candidate dedup & healing checks
    for (const [bid, civ] of [[12, 'Goths'], [82, 'Bulgarians'], [1665, 'Sicilians'], [1806, 'Armenians']] as const) {
      const cands = getGarrisonCandidates(ctx, ctx.core.buildingById[bid]!, mkCfg(civ, 4));
      expect(new Set(cands.map((c) => c.id)).size, `${civ}/${bid}`).toBe(cands.length);
      expect(cands.some((c) => c.id === CUMAN_MERCENARY_KIPCHAK_ID)).toBe(false);
    }
    expect(getGarrisonBuildingAge(ctx.core.buildingById[1665]!, 'Sicilians', ctx.trees)).toBe(1);
    expect(getHealingCandidates(ctx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Franks', age: 4 }).length).toBeGreaterThan(0);
    expect(availableHealingTechs(ctx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Franks', age: 4 }).some((t) => t.id === 441)).toBe(true);
    expect(freeHealingTechs(ctx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Teutons', age: 3 })).toContain(441);
    expect(freeHealingTechs(ctx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Franks', age: 3 })).toEqual([]);
    expect(readHealingConfig(new URLSearchParams('hv=1&b=82&civ=Franks&age=4&u=38&entry=enter&techs=441&current=20&target=100'), ctx).errors).toEqual([]);
    expect(calculateGarrisonHealing(ctx, { ...DEFAULT_HEALING_CONFIG, buildingId: 82, civ: 'Franks', age: 4, unitId: 38, currentHp: '20', targetHp: '100', techs: [441] }).status).toBe('valid');
  });

  it('eliminates cancelling reload multipliers in tech 437, enforces 1e-5 whole-slot tolerance & unitGarrisonSummary bounds', () => {
    const t437 = GENERAL_GARRISON_DATA.techs[437]!;
    const reloadUnits = new Set(t437.effects.filter((e) => e.stat === 'reload').map((e) => e.unit));
    for (const cancelled of [6, 7, 185, 1010, 1012, 1155, 2562, 2564]) expect(reloadUnits.has(cancelled), String(cancelled)).toBe(false);
    for (const kept of [39, 73, 474, 559, 827, 829, 2700, 2701]) {
      expect(t437.effects.filter((e) => e.unit === kept && e.stat === 'reload' && e.op === 'mul'), String(kept)).toHaveLength(2);
    }

    // Tatars Elite Skirmisher 6 & Dravidians Skirmisher 7 exact whole slots
    const tatTc = explainGeneralGarrison(ctx, ctx.core.buildingById[109]!, mkCfg('Tatars', 3, [], [{ unitId: 6, count: '15', entry: 'enter' }]));
    expect([tatTc.rows[0]!.powerEach, tatTc.totalProjectiles, tatTc.firingSteps?.wholeSlots]).toEqual([1, 6, 6]);
    const dravTc = explainGeneralGarrison(ctx, ctx.core.buildingById[109]!, mkCfg('Dravidians', 2, [], [{ unitId: 7, count: '15', entry: 'enter' }]));
    expect([dravTc.totalProjectiles, dravTc.firingSteps?.wholeSlots]).toEqual([5, 5]);

    // unitGarrisonSummary (#1051): Armenians Spearman 93 at TC age 1, Tatars 6, Dravidians 7, empty/unselected states
    const arm93 = unitGarrisonSummary(ctx, 93, 'Armenians');
    expect(arm93.kind).toBe('hosts');
    if (arm93.kind === 'hosts') expect(arm93.rows.find((r) => r.building.id === 109)?.age).toBe(1);
    const tatSum = unitGarrisonSummary(ctx, 6, 'Tatars');
    expect(tatSum.kind === 'hosts' && tatSum.rows.find((r) => r.building.id === 109)?.result?.totalProjectiles).toBe(6);
    expect(unitGarrisonSummary(ctx, 6, '').kind).toBe('select');
    expect(unitGarrisonSummary(ctx, 38, 'Aztecs').kind).toBe('unavailable');
    expect(implicitShapeTechs(ctx, ctx.core.buildingById[109]!, mkCfg('Britons', 4, [], [{ unitId: 492, count: '1', entry: 'enter' }]), GARRISON_TECH_DATA)).toEqual([237]);
    expect(implicitShapeTechs(ctx, ctx.core.buildingById[235]!, mkCfg('Britons', 4), GARRISON_TECH_DATA)).toEqual([63, 140]);
    expect(implicitShapeTechs(ctx, ctx.core.buildingById[109]!, mkCfg('Britons', 4, [], [{ unitId: 83, count: '1', entry: 'enter' }]), GARRISON_TECH_DATA)).toEqual([]);
    expect(civs).toHaveLength(56);
  });
});
