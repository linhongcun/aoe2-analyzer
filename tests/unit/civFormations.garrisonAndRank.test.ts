/**
 * Tower/donjon garrison thresholds, Sicilians Donjon Serjeant parity, and
 * rank source counterfactuals + price stages (consolidated from Issue 1707 / 1758 / 1857-1860).
 */
import { describe, expect, it } from 'vitest';
import treesJson from '../../data/game/trees.json';
import { civByEn } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { civFormationContent } from '../../src/data/civFormations';
import { CORE } from '../../src/data/core';
import { litTreeIds } from '../../src/domain/availabilityAge';
import { buildBuildingCivRank, buildBuildingCivRankBase, projectBuildingCivRank, quantizeBuildingRankMetric } from '../../src/domain/buildingCivRank';
import { MANUAL_BUILDING_CIV_BONUSES } from '../../src/domain/buildingEffects.manual';
import { simulateBuilding } from '../../src/domain/buildingSim';
import type { VisibleDiscount } from '../../src/domain/costDiscount';
import { damageBreakdown, damageSources } from '../../src/domain/damageBreakdown';
import { DAT, toEffects } from '../../src/domain/datEffects';
import { costSum, duel, fighterFrom } from '../../src/domain/duel';
import { isDuelExcludedUnit } from '../../src/domain/duelBudget';
import { applicableTrainingTechs, quoteTraining } from '../../src/domain/duelTrainingCost';
import { BONUS_SRC, GENERIC_FX, TEAM_BONUSES, TEAM_BUILDING_BONUSES, TECH_EFFECTS } from '../../src/domain/effects';
import { MANUAL_CIV_BONUSES, MANUAL_TEAM_BONUSES } from '../../src/domain/effects.manual';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrison/types';
import { SECONDARY_GARRISON_PRIMARY } from '../../src/domain/garrison/variants';
import { calculateGeneralGarrison, readGeneralGarrison } from '../../src/domain/garrisonGeneral';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { mixedFight } from '../../src/domain/mixedFight';
import { calculateProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { collectRankSources } from '../../src/domain/rankSource';
import { baseStats, makeSimContext, presetUpTo, simTechs, simulate, type SimStep } from '../../src/domain/simulator';
import type { Building, Effect, Tech, Trees, Unit } from '../../src/domain/types';
import { buildCivRankDuelHref, buildUnitCivRank, quantizeRankMetric, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import { projectRankTrainingQuote, unitAutoDifferences, unitRankTriggers } from '../../src/domain/unitCivRankSources';
import { deriveRowUniqueTechs } from '../../src/domain/unitCivRankUniqueTech';
import { finalizeUnitPrice, unitCost, type AppliedCostOp, type UnitCostTech } from '../../src/domain/unitCost';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { resolveMixedSide } from '../../src/features/duel/logic/mixedDuel';

const trees = treesJson as unknown as Trees;
const catalog = { core: CORE, trees };
const simCtx = makeSimContext(CORE.techs, trees);
const unit = (id: number) => CORE.unitById[id]!;
const building = (id: number) => CORE.buildingById[id]!;
const byCiv = new Map(civFormationContent.map((entry) => [entry.civ, entry] as const));
const pair = <C extends Parameters<typeof quantizeRankMetric>[0]>({ col, before, after }: { col: C; before: number; after: number }) => [
  col,
  quantizeRankMetric(col, before),
  quantizeRankMetric(col, after),
];

function trainingFixture(u: Unit, civ: string, age: number, ids: number[]) {
  const costs = applicableTrainingTechs(simCtx, u, civ, age);
  const avail = simTechs(simCtx, u, civ);
  const ok = new Set(avail.map(({ t }) => t.id));
  const sel = new Set(ids);
  const discounts: VisibleDiscount[] = [];
  const ops = new Map<number, AppliedCostOp[]>();
  const quote = quoteTraining(u, civ, age, sel, costs, ok, undefined, {
    discountProbe: { onVisible: (item) => discounts.push(item) },
    onAppliedOps: (id, item) => ops.set(id, item),
  });
  const totalCost = Object.values(quote.price.cost).reduce((sum, n) => sum + (n ?? 0), 0);
  const gold = quote.price.cost.Gold ?? 0;
  const estimatedCost = costs.some((e) => e.partial || !e.supported) || !!(quote.price.undecoded.length || quote.price.discount.unsupported.length);
  const rankQuote = projectRankTrainingQuote(u.id, civ, quote, estimatedCost, discounts, ops);
  const s = simulate(simCtx, u, civ, age, sel, new Set());
  const combatKind = s.rof > 0 ? 'normal' : 'non-attacking';
  const uniqueTechs = deriveRowUniqueTechs({
    ctx: simCtx,
    unit: u,
    civ,
    age,
    combatKind,
    avail,
    costs,
    sel,
    selTechIds: ids,
    validTechIds: ok,
    after: { ...s, dps: s.rof > 0 ? s.atk / s.rof : null, totalCost, gold, estimatedCost },
  });
  return { quote, rankQuote, uniqueTechs, totalCost, gold, estimatedCost };
}

describe('Tower garrison thresholds & Sicilians Donjon parity', () => {
  it('verifies tower/donjon garrison breakpoints, arrow-slot counterexample & cavalry exclusion', () => {
    const runGarrison = (bid: number, query: string) => {
      const b = building(bid);
      const parsed = readGeneralGarrison(new URLSearchParams(query), b);
      expect(parsed.errors).toEqual([]);
      return calculateGeneralGarrison(catalog, b, parsed.config);
    };
    const cases: [number, string, number, number, number][] = [
      [235, 'gv=2&civ=Japanese&age=4&gtechs=484,437,199,200,201,47,608&army=492:4:e', 6, 7, 3],
      [235, 'gv=2&civ=Japanese&age=4&gtechs=484,437,199,200,201,47,608&army=492:3:e', 5, 7, 3],
      [235, 'gv=2&civ=Saxons&age=4&gtechs=437,199,200,201,47,608&army=492:4:e', 5, 6, 2],
      [234, 'gv=2&civ=Shu&age=4&gtechs=1069,437,199,200,201,47,608&army=492:3:e', 5, 5, 1],
      [234, 'gv=2&civ=Shu&age=4&gtechs=437,199,200,201,47,608&army=492:3:e', 3, 5, 1],
      [235, 'gv=2&civ=Chinese&age=4&gtechs=437,199,200,201,47,608&army=559:4:e', 5, 5, 1],
      [235, 'gv=2&civ=Jurchens&age=4&gtechs=199,200,201,47,608&army=1903:5:e', 4, 5, 1],
      [235, 'gv=2&civ=Teutons&age=4&gtechs=11,199,200,47,608&army=5:10:e', 8, 9, 1],
      [235, 'gv=2&civ=Teutons&age=4&gtechs=11,199,200,47&army=5:10:e', 9, 9, 1],
      [1665, 'gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=492:6:e,83:4:e', 11, 12, 3],
      [1665, 'gv=2&civ=Sicilians&age=4&gtechs=199,200,201,47,608&army=1659:10:e', 3, 12, 3],
    ];
    for (const [bid, query, totalProjectiles, maxProjectiles, baseProjectiles] of cases) {
      const res = runGarrison(bid, query);
      expect(res.errors, query).toEqual([]);
      expect(res, query).toMatchObject({ totalProjectiles, maxProjectiles, baseProjectiles });
    }
    expect(GENERAL_GARRISON_DATA.units[1903]!.firepower).toBeCloseTo(-4.5, 8);
    expect(GENERAL_GARRISON_DATA.civs.Teutons!.automatic.find((r) => r.id === 353)?.effects).toEqual(
      expect.arrayContaining([
        { op: 'add', stat: 'capacity', unit: 235, value: 5 },
        { op: 'add', stat: 'max', unit: 235, value: 4 },
      ]),
    );
    for (const [bid, civ, uid] of [
      [235, 'Japanese', 546],
      [235, 'Teutons', 36],
      [1665, 'Sicilians', 546],
    ] as const) {
      const r = runGarrison(bid, `gv=2&civ=${civ}&age=4&gtechs=199,200,47&army=${uid}:1:e`);
      expect([r.rows[0]?.canEnter, r.errors.length > 0]).toEqual([false, true]);
    }
    const tUnits = litTreeIds(trees, 'Teutons', 'u');
    const tTechs = litTreeIds(trees, 'Teutons', 't');
    expect([tUnits.has(569), tUnits.has(546), tTechs.has(608), tTechs.has(39)]).toEqual([true, false, true, false]);
    expect(ARMY_RESEARCH.nodes['265']?.cost).toEqual([
      [0, 1300, 1],
      [3, 750, 1],
    ]);
  });

  it('locks Sicilians Donjon Serjeant 1661/1659 combat parity, production rates, auto train time & healing rate', () => {
    const duelUnits = CORE.units.filter((u) => u.civs.length && !isDuelExcludedUnit(u.id));
    expect(unitOptionLabel({ core: CORE }, unit(1661), duelUnits)).toBe('精锐萨金特卫兵（城楼）');
    expect(unitOptionLabel({ core: CORE }, unit(1659), duelUnits)).toBe('精锐萨金特卫兵（城堡）');
    expect(SECONDARY_GARRISON_PRIMARY.get(1661)).toBe(1659);
    expect(byCiv.get('Sicilians')!.routes[0]!.units.core).toEqual([1661, 546, 331]);

    const rows = [
      { unit: 1661, building: 1665, count: '1' },
      { unit: 546, building: 101, count: '1' },
      { unit: 331, building: 82, count: '1' },
    ];
    const noCon = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 4, techs: [], rows });
    const withCon = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 4, techs: [315], rows });
    const withEco = calculateProduction(catalog, {
      ...DEFAULT_PRODUCTION,
      civ: 'Sicilians',
      age: 4,
      techs: [13, 14, 55, 182, 202, 203, 213, 249, 278, 279, 315],
      rows,
    });
    expect([noCon.lines[0]!.seconds, withCon.lines[0]!.perMinute, withCon.total, withEco.total]).toEqual([
      expect.closeTo(12, 6),
      expect.closeTo(6.65, 4),
      67,
      51,
    ]);

    const feudal1660 = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 2, techs: [], rows: [{ unit: 1660, building: 1665, count: '1' }] });
    const castle1660 = calculateProduction(catalog, { ...DEFAULT_PRODUCTION, civ: 'Sicilians', age: 3, techs: [], rows: [{ unit: 1660, building: 1665, count: '1' }] });
    expect([feudal1660.lines[0]!.seconds, castle1660.lines[0]!.seconds]).toEqual([expect.closeTo(16, 6), expect.closeTo(12, 6)]);

    const fullSim = (id: number, civ: string) => simulate(simCtx, unit(id), civ, 4, presetUpTo(simTechs(simCtx, unit(id), civ), 4, civ), new Set());
    const [s1661, s1659, sChamp] = [fullSim(1661, 'Sicilians'), fullSim(1659, 'Sicilians'), fullSim(567, 'Japanese')];
    expect(s1661).toEqual(s1659);
    expect(duel(fighterFrom(unit(1661), s1661), fighterFrom(unit(567), sChamp))).toEqual(duel(fighterFrom(unit(1659), s1659), fighterFrom(unit(567), sChamp)));
    const mkSide = (uid: string) =>
      resolveMixedSide(
        simCtx,
        CORE,
        { civ: 'Sicilians', age: '4', techs: ['67', '74', '68', '76', '75', '77', '215'], rows: [{ uid, qty: '25' }, { uid: '546', qty: '25' }] },
        'a',
      ).army!;
    const enemy = resolveMixedSide(
      simCtx,
      CORE,
      { civ: 'Franks', age: '4', techs: ['67', '74', '68', '76', '75', '77', '215'], rows: [{ uid: '359', qty: '40' }] },
      'b',
    ).army!;
    const [m1, m2] = [mixedFight(mkSide('1661'), enemy), mixedFight(mkSide('1659'), enemy)];
    expect([m1.status, m2.status, m1.status !== 'error' && m2.status !== 'error' && m1.duration === m2.duration]).toEqual(['win', 'win', true]);

    const healCfg = { ...DEFAULT_HEALING_CONFIG, buildingId: 1665, civ: 'Sicilians', age: 4, unitId: 1659, entry: 'enter' as const, currentHp: '25', targetHp: '85' };
    expect(calculateGarrisonHealing(catalog, { ...healCfg, techs: [] }).hpPerMinute).toBeCloseTo(6, 5);
    expect(calculateGarrisonHealing(catalog, { ...healCfg, techs: [441] }).hpPerMinute).toBeCloseTo(36, 4);
  });
});

describe('Rank source counterfactuals, non-commuting replay, price stages & independent audit', () => {
  it('isolates autoSources, own-team, building HP base reuse & non-commuting same-era replay', () => {
    const rankRow = (id: number, civ: string, age = 4) => buildUnitCivRank(simCtx, unit(id), age, {}).rows.find((r) => r.civ === civ)!;
    const turk = rankRow(5, 'Turks');
    const hindu = rankRow(5, 'Hindustanis');
    expect(turk.autoSources?.map((a) => [a.key, a.diffs.map(pair)])).toEqual([
      ['civ:Turks:bonus:3', [['hp', 40, 50]]],
      ['own-team:Turks', [['bt', 34, 27.2]]],
    ]);
    expect(hindu.autoSources?.map((a) => [a.key, a.diffs.map(pair)])).toEqual([
      [
        'civ:Hindustanis:bonus:2',
        [
          ['ma', 4, 5],
          ['pa', 4, 5],
        ],
      ],
    ]);
    expect(hindu.uniqueTechs?.find((t) => t.techId === 507)?.metrics.map(pair)).toEqual([['rng', 7, 9]]);
    expect(simulate(simCtx, unit(5), 'Hindustanis', 4, new Set(hindu.selTechIds), new Set(), undefined, 0, { omit: hindu.autoSources![0]!.key })).toMatchObject({
      ma: 4,
      pa: 4,
      rng: 9,
    });
    expect(rankRow(5, 'Spanish').autoSources?.flatMap((a) => a.diffs.map(pair))).toContainEqual(['dps', 4.93, 5.8]);
    expect(buildCivRankDuelHref(5, hindu, turk, 4, 'normal')).toContain('a=5.Hindustanis.4.f&b=5.Turks.4.f&m=r&bud=3000');

    const events: string[][] = [];
    const base = buildBuildingCivRankBase(catalog, building(79), 4, { onEvent: (...x) => events.push(x as string[]) });
    const snapLen = events.length;
    const res = projectBuildingCivRank(base, { status: 'idle' });
    const byz = res.rows.find((r) => r.civ === 'Byzantines')!;
    expect([byz.autoSources?.[0]?.key, quantizeBuildingRankMetric('hp', byz.autoSources![0]!.diffs[0]!.after)]).toEqual(['civ:Byzantines:bonus:0', 1427.91]);
    projectBuildingCivRank(base, { status: 'ready', byCiv: { Byzantines: { baseProjectiles: 1, maxProjectiles: 5, garrisonTechIds: [47] } } });
    expect(events).toHaveLength(snapLen);
    expect(buildBuildingCivRank(catalog, building(72), 2, { status: 'idle' }, {}).rows.find((r) => r.civ === 'Cumans')?.autoSources?.[0]?.key).toBe('own-team:Cumans');
    expect(simulateBuilding(simCtx, building(72), 'Franks', 2, new Set(), new Set([TEAM_BUILDING_BONUSES.findIndex(([c]) => c === 'Cumans')])).hp).toBeCloseTo(
      333.33,
      2,
    );

    const u: Unit = { ...unit(5), id: -1707, atk: 10, hp: 10, atks: [['近战', 10]], armc: [], ma: 0, pa: 0, rof: 0.1, combatAbility: 0 };
    const hit = (x: { id: number }) => x.id === u.id;
    const entries = [
      { tech: -1707, name: 'fixture', age: 2, req: [], pred: hit, b: false, fx: [{ s: 'atk', v: 2 } as const] },
      {
        tech: -1707,
        name: 'fixture',
        age: 2,
        req: [],
        pred: hit,
        b: false,
        civs: ['Aztecs'],
        fx: [{ s: 'atk', op: 'mul', v: 2 }, { s: 'bonus', vs: '骑兵', v: 3 }, { s: 'hp', op: 'add', v: 5 }] as Effect[],
      },
      { tech: -1708, name: 'fixture', age: 2, req: [], pred: hit, b: false, civs: ['Aztecs'], fx: [{ s: 'hp', op: 'mul', v: 2 }] as Effect[] },
    ];
    GENERIC_FX.push(...entries);
    const tech: Tech = { ...CORE.techById[211]!, en: 'Rank fixture overwrite', type: 'Research', civs: ['Aztecs'] };
    const synth = makeSimContext([tech], trees);
    TECH_EFFECTS[tech.en] = [[hit, [{ s: 'hp', op: 'set', v: 25 }]]];
    try {
      const trace: SimStep[] = [];
      const col = collectRankSources((f) => f.s === 'hp');
      const full = simulate(simCtx, u, 'Aztecs', 2, new Set(), new Set(), (s) => trace.push(s), 0, { onApplied: col.onApplied });
      expect([full.atk, full.hp, col.candidates().map((c) => c.origin.key)]).toEqual([24, 30, ['regional:-1707', 'regional:-1708']]);
      expect(simulate(simCtx, u, 'Aztecs', 2, new Set(), new Set(), undefined, 0, { omit: 'regional:-1707' })).toMatchObject({ atk: 12, hp: 20 });
      expect(simulate(synth, u, 'Aztecs', 2, new Set([tech.id]), new Set(), undefined, 0, { omit: 'regional:-1707' }).hp).toBe(25);
      const dmg = damageSources(simCtx, u, 'Aztecs', 2, new Set(), new Set());
      const defU = { ...u, armc: [['骑兵', 0]] as Unit['armc'] };
      expect(damageBreakdown(dmg.fighter, fighterFrom(defU, baseStats(defU))).total).toBe(27);
    } finally {
      GENERIC_FX.splice(-entries.length);
      delete TECH_EFFECTS[tech.en];
    }

    expect(Boolean(buildUnitCivRank(simCtx, unit(751), 3, {}).rows.find((r) => r.civ === 'Aztecs')?.autoSources?.find((a) => a.key === 'regional:387'))).toBe(true);
    expect(Boolean(buildUnitCivRank(simCtx, unit(751), 3, {}).rows.find((r) => r.civ === 'Incas')?.autoSources?.find((a) => a.key === 'regional:387'))).toBe(false);
    const baseSt = { ...baseStats(unit(5)), atk: 10, rof: 0.1 };
    expect(unitAutoDifferences(baseSt, { ...baseSt, atk: 10.004 }, 'normal', [{ s: 'atk', v: 0.004 }]).map(pair)).toEqual([['dps', 100, 100.04]]);
    expect(unitAutoDifferences(baseSt, { ...baseSt, atk: 10.004 }, 'non-attacking', [{ s: 'atk', v: 0.004 }])).toEqual([]);
  });

  it('tracks multi-stage training quotes, partial 1380 Bolas Rider, price math & independent counterfactual audit', () => {
    const itFish = buildUnitCivRank(simCtx, unit(13), 4, {}).rows.find((r) => r.civ === 'Italians')!;
    expect(itFish.rankQuote?.stages.map((s) => s.cost)).toEqual([{ Wood: 75 }, { Wood: 64 }, { Wood: 51 }]);
    expect(unitRankTriggers(itFish).filter((t) => t.quoteKey).map((t) => t.key)).toEqual(['standing-training-price', 'research:373']);

    for (const [ids, total, owner] of [
      [[], 150, undefined],
      [[499], 75, 'research:499'],
      [[373], 130, 'research:373'],
      [[373, 499], 65, 'research:373'],
    ] as [number[], number, string | undefined][]) {
      const m = trainingFixture(unit(17), 'Italians', 4, ids);
      expect([m.totalCost, m.rankQuote?.ownerTriggerKey]).toEqual([total, owner]);
    }
    const bolas = unit(2569);
    expect(supportsUnitCivRank(bolas, false, false)).toBe(false);
    const pBolas = trainingFixture(bolas, 'Mapuche', 4, [1380]);
    expect([pBolas.quote.price.cost, pBolas.rankQuote?.stages.at(-1)?.total, pBolas.rankQuote?.stages.at(-1)?.estimated]).toEqual([
      { Wood: 42.5, Gold: 47 },
      89.5,
      true,
    ]);

    const fx = (op: string, v: number, a = 104, id = 13) => ({ a, op, v, t: [id] });
    const mkTech = (effects: UnitCostTech['effects']): UnitCostTech => ({ id: 9001, en: 'fx', zh: '试验', effects });
    expect([18.25, 18.5, 18.75].map((n) => finalizeUnitPrice(n))).toEqual([18, 18.5, 19]);
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkTech([fx('set', 10), fx('mul', 0.5), fx('add', -6), fx('add', 2)])]).cost.Wood).toBe(2);
    expect(unitCost({ id: 13, cost: { Wood: 15 } }, 'Franks', 4, [mkTech([fx('set', 6), fx('unknown', 20)])]).appliedTechs).toEqual([]);

    const attrs = ['hp', 'atk', 'rof', 'ma', 'pa', 'rng', 'spd', 'bt'] as const;
    const rawKeys = (entity: { unit: Unit } | { building: Building }, civ: string, age: number) => {
      const b = 'building' in entity ? entity.building : undefined;
      const u = 'unit' in entity ? entity.unit : undefined;
      const id = (b ?? u)!.id;
      const map = new Map<string, Effect[]>();
      const add = (k: string, e: Effect[]) => map.set(k, [...(map.get(k) ?? []), ...e]);
      const hit = (r: { b?: 1; t: number[] }) => Boolean(r.b) === Boolean(b) && r.t.includes(id);
      const datCiv = DAT.civs[civ];
      for (const [idx] of (civByEn(civ)?.bon ?? []).entries()) {
        const k = `civ:${civ}:bonus:${idx}`;
        if (BONUS_SRC[civ]?.[idx] === 'manual') {
          if (b) for (const [p, e, , i] of MANUAL_BUILDING_CIV_BONUSES[civ] ?? []) if (i === idx && p(b)) add(k, e(age));
          if (u) for (const [p, e, , i] of MANUAL_CIV_BONUSES[civ] ?? []) if (i === idx && p(u)) add(k, e(age));
        }
        for (const d of datCiv?.bonus ?? [])
          if (d.idx === idx && d.combat && !d.rulesUnowned && d.age >= 1 && d.age <= age && !d.req.length) {
            const m = d.rules.filter(hit).flatMap((r) => toEffects(r.fx));
            if (m.length) add(k, m);
          }
      }
      if (u)
        for (const g of DAT.generic)
          if (g.age >= 1 && g.age <= age && g.civs?.includes(civ) && !g.req.length && !g.reqMarkers?.length && g.rules.some(hit))
            add(`regional:${g.tech}`, g.rules.filter(hit).flatMap((r) => toEffects(r.fx)));
      if (datCiv?.team.combat) add(`own-team:${civ}`, datCiv.team.rules.filter(hit).flatMap((r) => toEffects(r.fx)));
      else if (u) for (const [tc, , p, e] of MANUAL_TEAM_BONUSES) if (tc === civ && p(u)) add(`own-team:${civ}`, e);
      return [...map.entries()]
        .filter(([, e]) => e.some((f) => (b ? f.s === 'hp' : attrs.some((a) => a === f.s))))
        .map(([k]) => k)
        .sort();
    };
    for (const uid of [5, 13, 38, 359, 492, 546, 751] as const) {
      const ev: string[] = [];
      const res = buildUnitCivRank(simCtx, unit(uid), 4, { onEvent: (e, c, k) => ev.push(`${e}:${c ?? ''}:${k ?? ''}`) });
      for (const row of res.rows) {
        const diag = ev
          .filter((e) => e.startsWith(`omit:${row.civ}:`))
          .map((e) => e.slice(`omit:${row.civ}:`.length))
          .sort();
        expect(diag, `u=${uid}/${row.civ}`).toEqual(rawKeys({ unit: unit(uid) }, row.civ, 4));
        if (row.rankQuote) expect(row.rankQuote.stages.at(-1)!.total).toBe(costSum(row.rankQuote.stages.at(-1)!.cost));
      }
    }
    for (const bid of [72, 79, 82, 109] as const) {
      const ev: string[] = [];
      const res = buildBuildingCivRank(catalog, building(bid), 4, { status: 'idle' }, { onEvent: (e, c, k) => ev.push(`${e}:${c ?? ''}:${k ?? ''}`) });
      for (const row of res.rows) {
        const diag = ev
          .filter((e) => e.startsWith(`omit:${row.civ}:`))
          .map((e) => e.slice(`omit:${row.civ}:`.length))
          .sort();
        expect(diag, `b=${bid}/${row.civ}`).toEqual(rawKeys({ building: building(bid) }, row.civ, 4));
      }
    }
    expect(TEAM_BONUSES.some(([c]) => c === 'Turks')).toBe(true);
  });
});
