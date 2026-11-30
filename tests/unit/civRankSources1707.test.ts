import { describe, expect, it } from 'vitest';
import { loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import { buildBuildingCivRank, buildBuildingCivRankBase, projectBuildingCivRank, quantizeBuildingRankMetric } from '../../src/domain/buildingCivRank';
import { simulateBuilding } from '../../src/domain/buildingSim';
import { damageBreakdown, damageSources } from '../../src/domain/damageBreakdown';
import { fighterFrom } from '../../src/domain/duel';
import { GENERIC_FX, TEAM_BUILDING_BONUSES, TEAM_BONUSES, TECH_EFFECTS } from '../../src/domain/effects';
import { collectRankSources } from '../../src/domain/rankSource';
import { baseStats, makeSimContext, simulate, type SimStep } from '../../src/domain/simulator';
import type { Effect, Tech, Unit } from '../../src/domain/types';
import { finalizeUnitPrice, unitCost, type UnitCostTech } from '../../src/domain/unitCost';
import { buildCivRankDuelHref, buildUnitCivRank, quantizeRankMetric, supportsUnitCivRank } from '../../src/domain/unitCivRank';
import { projectRankTrainingQuote, unitAutoDifferences, unitRankTriggers } from '../../src/domain/unitCivRankSources';
import { trainingFixture } from './rankTrainingFixture1707';

const trees = await loadTrees();
const ctx = makeSimContext(CORE.techs, trees);
const bctx = { core: CORE, trees };
const unit = (id: number) => CORE.unitById[id]!;
const building = (id: number) => CORE.buildingById[id]!;
const row = (id: number, civ: string, age = 4) => buildUnitCivRank(ctx, unit(id), age, {}).rows.find((r) => r.civ === civ)!;
const pair = <C extends Parameters<typeof quantizeRankMetric>[0]>({ col, before, after }: { col: C; before: number; after: number }) => [
  col,
  quantizeRankMetric(col, before),
  quantizeRankMetric(col, after),
];
const hpFx = (op: 'add' | 'mul' | 'set', v: number): Effect => ({ s: 'hp', op, v });

describe('#1707 source counterfactuals', () => {
  it('keeps research, standing armor, own-team training and attack interval independent', () => {
    const turk = row(5, 'Turks');
    expect(turk.autoSources?.map((a) => [a.key, a.title, a.diffs.map(pair)])).toEqual([
      ['civ:Turks:bonus:3', '火药单位生命 +25%', [['hp', 40, 50]]],
      ['own-team:Turks', '火药单位训练速度 +25%', [['bt', 34, 27.2]]],
    ]);
    const hindu = row(5, 'Hindustanis');
    expect(hindu.autoSources?.map((g) => [g.key, g.title, g.diffs.map(pair)])).toEqual([
      [
        'civ:Hindustanis:bonus:2',
        '火药单位近甲、远甲各 +1',
        [
          ['ma', 4, 5],
          ['pa', 4, 5],
        ],
      ],
    ]);
    expect(hindu.uniqueTechs?.find(({ techId }) => techId === 507)?.metrics.map(pair)).toEqual([['rng', 7, 9]]);
    const selected = new Set(hindu.selTechIds);
    expect(simulate(ctx, unit(5), 'Hindustanis', 4, selected, new Set(), undefined, 0, { omit: hindu.autoSources![0]!.key })).toMatchObject({
      ma: 4,
      pa: 4,
      rng: 9,
    });
    selected.delete(507);
    expect(simulate(ctx, unit(5), 'Hindustanis', 4, selected, new Set())).toMatchObject({ ma: 5, pa: 5, rng: 7 });
    expect(row(5, 'Spanish').autoSources?.flatMap(({ diffs }) => diffs.map(pair))).toContainEqual(['rof', 3.45, 2.93]);
    expect(row(5, 'Spanish').autoSources?.flatMap(({ diffs }) => diffs.map(pair))).toContainEqual(['dps', 4.93, 5.8]);
    const team = TEAM_BONUSES.findIndex(([c]) => c === 'Turks');
    const full = simulate(ctx, unit(5), 'Turks', 4, new Set(turk.selTechIds), new Set([team]));
    expect(full.bt).toBeCloseTo(27.2);
    expect(simulate(ctx, unit(5), 'Turks', 4, new Set(turk.selTechIds), new Set([team]), undefined, 0, { omit: 'own-team:Turks' }).bt).toBe(34);
    const extra: string[] = [];
    simulate(ctx, unit(5), 'Hindustanis', 4, selected, new Set([team]), undefined, 0, { onApplied: (origin) => extra.push(origin.key) });
    expect(extra).not.toContain('own-team:Turks');
    expect(buildCivRankDuelHref(5, hindu, turk, 4, 'normal')).toContain('a=5.Hindustanis.4.f.&b=5.Turks.4.f.&m=r&bud=3000');
  });

  it('omits all steps of one building life source, never projects attack/food/arrow effects, and reuses its base', () => {
    for (const [age, title, after] of [
      [3, '建筑生命 +30%', 1325.95],
      [4, '建筑生命 +40%', 1427.91],
    ] as const) {
      const events: string[][] = [];
      const base = buildBuildingCivRankBase(bctx, building(79), age, { onEvent: (...items) => events.push(items as string[]) });
      const snapshot = [...events];
      const result = projectBuildingCivRank(base, { status: 'idle' });
      const byz = result.rows.find((r) => r.civ === 'Byzantines')!;
      expect(byz.autoSources).toHaveLength(1);
      const group = byz.autoSources![0]!;
      expect(group).toMatchObject({ title, age, key: 'civ:Byzantines:bonus:0', diffs: [{ col: 'hp', before: 1020 }] });
      expect(quantizeBuildingRankMetric('hp', group.diffs[0]!.after)).toBe(after);
      if (age === 4) expect(result.rows.find((r) => r.civ === 'Georgians')).toMatchObject({ atk: 12, tags: ['斯万箭塔（已计入）'] });
      expect(result.rows.find((r) => r.civ === 'Georgians')?.autoSources).toBeUndefined();
      for (const status of ['loading', 'error', 'loading', 'ready'] as const) {
        projectBuildingCivRank(base, { status, byCiv: { Byzantines: { baseProjectiles: 1, maxProjectiles: 5, garrisonTechIds: [47] } } });
      }
      expect(events).toEqual(snapshot);
      expect(events.filter(([event, civ]) => event === 'omit' && civ === 'Byzantines')).toEqual([['omit', 'Byzantines', 'civ:Byzantines:bonus:0']]);
    }
    const palisade = building(72);
    const wall = buildBuildingCivRank(bctx, palisade, 2, { status: 'idle' }, {}).rows.find((r) => r.civ === 'Cumans')!;
    expect(wall.autoSources?.[0]).toMatchObject({ key: 'own-team:Cumans', diffs: [{ col: 'hp' }] });
    expect(quantizeBuildingRankMetric('hp', wall.autoSources![0]!.diffs[0]!.before)).toBe(250);
    expect(wall.hp).toBeCloseTo(333.33, 2);
    const extra = new Set([TEAM_BUILDING_BONUSES.findIndex(([c]) => c === 'Cumans')]);
    expect(simulateBuilding(ctx, palisade, 'Franks', 2, new Set(), extra).hp).toBeCloseTo(333.33, 2);
    expect(buildBuildingCivRank(bctx, palisade, 2, { status: 'idle' }, {}).rows.find((r) => r.civ === 'Franks')?.autoSources).toBeUndefined();
    expect(buildBuildingCivRank(bctx, building(49), 2, { status: 'idle' }, {}).rows.map((r) => r.civ)).toEqual(['Cumans']);
  });

  it('applies non-commuting same-era effects in one unchanged damage trace; replay removes the whole named rule', () => {
    const u: Unit = { ...unit(5), id: -1707, atk: 10, hp: 10, atks: [['近战', 10]], armc: [], ma: 0, pa: 0, rof: 0.1, combatAbility: 0 };
    const defender = { ...u, armc: [['骑兵', 0]] as Unit['armc'] };
    const hit = (x: { id: number }) => x.id === u.id;
    const generic = { tech: -1707, name: 'fixture', age: 2, req: [], pred: hit, b: false };
    const entries = [
      { ...generic, fx: [{ s: 'atk', v: 2 } as const] },
      { ...generic, civs: ['Aztecs'], fx: [{ s: 'atk', op: 'mul', v: 2 }, { s: 'bonus', vs: '骑兵', v: 3 }, hpFx('add', 5)] as Effect[] },
      { ...generic, tech: -1708, civs: ['Aztecs'], fx: [hpFx('mul', 2)] },
    ];
    GENERIC_FX.push(...entries);
    const tech: Tech = { ...CORE.techById[211]!, en: 'Rank fixture overwrite', type: 'Research', civs: ['Aztecs'] };
    const synthetic = makeSimContext([tech], trees);
    TECH_EFFECTS[tech.en] = [[hit, [hpFx('set', 25)]]];
    try {
      const trace: SimStep[] = [];
      const old: SimStep[] = [];
      const collect = collectRankSources((f) => f.s === 'hp');
      const full = simulate(ctx, u, 'Aztecs', 2, new Set(), new Set(), (s) => trace.push(s), 0, { onApplied: collect.onApplied });
      expect(full).toEqual(simulate(ctx, u, 'Aztecs', 2, new Set(), new Set(), (s) => old.push(s)));
      expect(trace).toEqual(old);
      expect(trace).toHaveLength(1);
      expect(trace[0]).toMatchObject({ before: { atk: 10 }, after: { atk: 24 }, effects: entries.flatMap(({ fx }) => fx) });
      expect(collect.candidates().map(({ origin }) => origin.key)).toEqual(['regional:-1707', 'regional:-1708']);
      expect(full.hp).toBe(30);
      expect(simulate(ctx, u, 'Aztecs', 2, new Set(), new Set(), undefined, 0, { omit: 'regional:-1707' })).toMatchObject({ atk: 12, hp: 20 });
      expect(simulate(ctx, u, 'Aztecs', 2, new Set(), new Set(), undefined, 0, { omit: 'regional:-1708' }).hp).toBe(15);
      // A later selected set can completely hide both automatic HP sources.
      const config = new Set([tech.id]);
      const overwritten = simulate(synthetic, u, 'Aztecs', 2, config, new Set());
      expect(overwritten.hp).toBe(25);
      expect(simulate(synthetic, u, 'Aztecs', 2, config, new Set(), undefined, 0, { omit: 'regional:-1707' }).hp).toBe(25);
      const damage = damageSources(ctx, u, 'Aztecs', 2, new Set(), new Set());
      expect(damage.sources).toEqual([
        {
          source: '时代与单位特殊规则',
          techId: undefined,
          changes: [
            { stat: '攻击', before: 10, after: 24 },
            { stat: '对骑兵加成', before: 0, after: 3 },
          ],
        },
      ]);
      expect(damageBreakdown(damage.fighter, fighterFrom(defender, baseStats(defender)))).toMatchObject({
        total: 27,
        rows: expect.arrayContaining([expect.objectContaining({ damage: 24 }), expect.objectContaining({ damage: 3 })]),
      });
    } finally {
      GENERIC_FX.splice(-entries.length);
      delete TECH_EFFECTS[tech.en];
    }
    for (const civ of ['Aztecs', 'Mayans', 'Incas']) {
      const origin = buildUnitCivRank(ctx, unit(751), 3, {})
        .rows.find((r) => r.civ === civ)
        ?.autoSources?.find((a) => a.key === 'regional:387');
      expect(!!origin).toBe(civ !== 'Incas');
      if (civ === 'Incas') {
        const applied = collectRankSources((f) => f.s === 'atk');
        simulate(ctx, unit(751), civ, 3, new Set(), new Set(), undefined, 0, { onApplied: applied.onApplied });
        expect(applied.candidates().map(({ origin }) => origin.key)).not.toContain('regional:387');
      }
      if (origin) expect(origin.diffs.map(pair)).toEqual([['atk', 6, 9], civ === 'Aztecs' ? ['bt', 40, 30.4] : ['bt', 46, 35], ['dps', 3, 4.5]]);
      for (const id of [752, 753]) {
        const keys: string[] = [];
        simulate(ctx, unit(id), civ, 3, new Set(), new Set(), undefined, 0, { onApplied: (origin) => keys.push(origin.key) });
        expect(keys).not.toContain('regional:387');
      }
    }
  });

  it('compares raw final DPS even if rounded attack is equal, and rejects unavailable or invisible effects', () => {
    const a = { ...baseStats(unit(5)), atk: 10, rof: 0.1 };
    const fx: Effect[] = [{ s: 'atk', v: 0.004 }];
    const b = { ...a, atk: 10.004 };
    expect(unitAutoDifferences(a, b, 'normal', fx).map(pair)).toEqual([['dps', 100, 100.04]]);
    expect(unitAutoDifferences(a, { ...a, atk: 10.00001 }, 'normal', fx)).toEqual([]);
    expect(unitAutoDifferences(a, b, 'non-attacking', fx)).toEqual([]);
    expect(unitAutoDifferences(a, b, 'suicide', fx)).toEqual([]);
    expect(unitAutoDifferences(a, { ...b, rof: 0 }, 'normal', fx)).toEqual([]);
    expect(unitAutoDifferences(a, { ...b, atk: Infinity }, 'normal', fx)).toEqual([]);
  });
});

describe('#1707 price stages', () => {
  it('shows Italy all resources, Portugal only gold, and Italy fishing ship settlement with one quote', () => {
    const italian = row(5, 'Italians');
    const portuguese = row(5, 'Portuguese');
    expect(italian.rankQuote?.stages.map((s) => [s.cost, s.total])).toEqual([
      [{ Food: 45, Gold: 50 }, 95],
      [{ Food: 36, Gold: 40 }, 76],
    ]);
    expect(portuguese.rankQuote?.stages.map((s) => [s.cost, s.total])).toEqual([
      [{ Food: 45, Gold: 50 }, 95],
      [{ Food: 45, Gold: 40 }, 85],
    ]);
    expect(italian.rankQuote?.appliedDiscounts[0]).toMatchObject({ line: { idx: 3, pct: 20 } });
    expect(portuguese.rankQuote?.appliedDiscounts[0]).toMatchObject({ resources: ['Gold'], line: { idx: 1, pct: 20 } });
    expect(italian.unmodeledPills).toContain('直线穿透 · 烟火之术');
    expect(portuguese.unmodeledPills).toContain('弹丸追踪与提速 · 火绳枪');
    const fish = row(13, 'Italians');
    expect(fish.rankQuote?.stages.map((s) => s.cost)).toEqual([{ Wood: 75 }, { Wood: 64 }, { Wood: 51 }]);
    expect(
      unitRankTriggers(fish)
        .filter((t) => t.quoteKey)
        .map((t) => [t.key, t.quoteKey]),
    ).toEqual([
      ['standing-training-price', '13:Italians:training-price'],
      ['research:373', '13:Italians:training-price'],
    ]);
    expect(row(4, 'Gurjaras').rankQuote).toBeUndefined();
    expect(
      row(74, 'Gurjaras')
        .uniqueTechs?.find((t) => t.techId === 835)
        ?.metrics.map(pair),
    ).toEqual([['totalCost', 70, 57.5]]);
  });

  it.each([
    { ids: [], cost: { Wood: 100, Gold: 50 }, total: 150, owner: undefined, deltas: [] },
    {
      ids: [499],
      cost: { Wood: 50, Gold: 25 },
      total: 75,
      owner: 'research:499',
      deltas: [
        [
          499,
          [
            { res: 'Wood', delta: -50 },
            { res: 'Gold', delta: -25 },
          ],
        ],
      ],
    },
    { ids: [373], cost: { Wood: 80, Gold: 50 }, total: 130, owner: 'research:373', deltas: [[373, [{ res: 'Wood', delta: -20 }]]] },
    {
      ids: [373, 499],
      cost: { Wood: 40, Gold: 25 },
      total: 65,
      owner: 'research:373',
      deltas: [
        [
          499,
          [
            { res: 'Wood', delta: -50 },
            { res: 'Gold', delta: -25 },
          ],
        ],
        [373, [{ res: 'Wood', delta: -10 }]],
      ],
    },
  ])('separates sequential and only-499-omitted costs: $ids', ({ ids, cost, total, owner, deltas }) => {
    const model = trainingFixture(ctx, unit(17), 'Italians', 4, ids);
    expect(model.quote.price.cost).toEqual(cost);
    expect(model.totalCost).toBe(total);
    expect(model.rankQuote?.ownerTriggerKey).toBe(owner);
    expect(model.rankQuote?.appliedResearch.map(({ id, changes }) => [id, changes]) ?? []).toEqual(deltas);
    if (model.rankQuote) {
      expect(model.rankQuote.appliedDiscounts).toEqual([]);
      expect(model.rankQuote.stages.map((s) => s.total)).toEqual([150, total]);
      expect(model.rankQuote.stages.at(-1)?.cost).toEqual(cost);
    }
    expect(model.uniqueTechs[0]?.metrics.map(pair) ?? []).toEqual(
      ids.some((id) => id === 499)
        ? [
            ['totalCost', ids.length === 2 ? 130 : 150, total],
            ['gold', 50, 25],
          ]
        : [],
    );
    expect(
      unitRankTriggers(model)
        .filter((t) => t.quoteKey)
        .map((t) => t.key),
    ).toEqual(owner ? [owner] : []);
  });

  it('retains partial 1380 for Bolas Rider, not Elite Kona nor an available shared-unit row', () => {
    const u = unit(2569);
    expect(u.en).toBe('Bolas Rider');
    expect(supportsUnitCivRank(u, false, false)).toBe(false);
    const { quote, rankQuote, uniqueTechs } = trainingFixture(ctx, u, 'Mapuche', 4, [1380]);
    expect(u.cost).toEqual({ Wood: 50, Gold: 55 });
    expect(quote.price.cost).toEqual({ Wood: 42.5, Gold: 47 });
    expect(quote.price.undecoded).toMatchObject([{ techId: 1380, res: 33 }]);
    expect(rankQuote?.appliedResearch).toMatchObject([{ id: 1380, partial: true }]);
    expect(rankQuote?.appliedDiscounts).toEqual([]);
    expect(rankQuote?.notCounted).toEqual([expect.stringContaining('含未解码的资源或条件效果')]);
    expect(rankQuote?.stages.at(-1)).toMatchObject({ total: 89.5, estimated: true });
    expect(uniqueTechs[0]).toMatchObject({ estimatedBefore: true, estimatedAfter: true });
    expect(trainingFixture(ctx, u, 'Mapuche', 4, [])).toMatchObject({ estimatedCost: true, rankQuote: undefined });
  });

  it('uses raw standing price, order, half-price tie handling and per-step zero clamp', () => {
    const effect = (op: string, v: number, a = 104, id = 13) => ({ a, op, v, t: [id] });
    const tech = (effects: UnitCostTech['effects']): UnitCostTech => ({ id: 9001, en: 'fixture', zh: '试验', effects });
    const raw = unitCost(unit(13), 'Italians', 4, [tech([effect('mul', 1.1)])]);
    expect(raw.discount.exact.Wood).toBe(63.75);
    expect(raw.discount.cost.Wood).toBe(64);
    expect(raw.exact.Wood).toBeCloseTo(70.125, 10);
    expect(raw.cost.Wood).toBe(70);
    expect([18.25, 18.5, 18.75].map((n) => finalizeUnitPrice(n))).toEqual([18, 18.5, 19]);
    const input = { id: 13, cost: { Wood: 15 } };
    expect(unitCost(input, 'Franks', 4, [tech([effect('set', 10), effect('mul', 0.5), effect('add', -6), effect('add', 2)])]).cost.Wood).toBe(2);
    expect(unitCost(input, 'Franks', 4, [tech([effect('mul', 0.5), effect('set', 10)])]).cost.Wood).toBe(10);
    expect(unitCost(input, 'Franks', 4, [tech([effect('set', 6), effect('unknown', 20)])])).toMatchObject({
      cost: { Wood: 15 },
      appliedTechs: [],
      undecoded: [{ reason: '费用效果操作未解码' }],
    });
    const stage = unitCost({ id: 13, cost: { Food: 10, Wood: 5 } }, 'Franks', 4, [tech([effect('set', 5, 103), effect('set', 10), effect('set', 0, 106)])]);
    const catalogTech = { ...CORE.techById[373]!, id: 9001, zh: '试验' };
    const projected = projectRankTrainingQuote(
      13,
      'Franks',
      {
        price: stage,
        before: { Food: 10, Wood: 5, Stone: 0 },
        costs: [{ tech: catalogTech, supported: true }],
        deltas: [
          {
            id: 9001,
            zh: '试验',
            changes: [
              { res: 'Food', delta: -5 },
              { res: 'Wood', delta: 5 },
            ],
          },
        ],
      },
      true,
      [],
      new Map(),
    );
    expect(projected?.resources).toEqual(['Food', 'Wood']);
    expect(projected?.stages.map(({ total, roles, estimated }) => [total, roles, estimated])).toEqual([
      [15, ['catalog', 'standing'], false],
      [15, ['final'], true],
    ]);
  });
});
