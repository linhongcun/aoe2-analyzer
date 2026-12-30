/** 56 国定量比较表模型、formatComparisonDelta 真源与竞技场 4 专题动态条件零偏差单测（issue 2681）。 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import { civs } from '../../src/data';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import {
  computeBreachLedger,
  computeRaidLedger,
  createDefaultAntiFiState,
  getAntiFiRouteSnapshot,
  parseAntiFiQuery,
} from '../../src/domain/strategyArenaAntiFastImperial';
import { buildAntiFiComparisonModel } from '../../src/domain/strategyArenaAntiFastImperialComparison';
import { buildCastleDropStage1, buildCastleDropComparisonModel } from '../../src/domain/strategyArenaCastleDropMatrix';
import {
  computeAgeUpLedger,
  computeChemAndGoldLedger,
  computeTimelineAndProduction,
  createDefaultFastImperialState,
  getArenaGoldSources,
  getArenaRouteSnapshot,
  getFastImperialAccess,
} from '../../src/domain/strategyArenaFastImperial';
import { buildFastImperialComparisonModel } from '../../src/domain/strategyArenaFastImperialComparison';
import { computeWallGoldLedger } from '../../src/domain/strategyArenaFastImperialEco';
import {
  computeArenaRelicsLedger,
  createDefaultArenaRelicsState,
  parseArenaRelicsQuery,
  patchArenaRelicsCiv,
} from '../../src/domain/strategyArenaRelics';
import { buildArenaRelicsComparisonModel, computeVanillaRelicBaseline } from '../../src/domain/strategyArenaRelicsComparison';
import {
  filterAndSortComparisonRows,
  formatComparisonDelta,
  matchesComparisonRow,
} from '../../src/features/strategy/strategyComparisonFormat';
import type { StrategyComparisonMetricItem } from '../../src/features/strategy/strategyWorkbenchContract';
import { StrategyAntiFastImperialResults } from '../../src/features/strategy/components/StrategyAntiFastImperialResults';
import { StrategyCivComparisonTable } from '../../src/features/strategy/components/StrategyCivComparisonTable';
import { trees } from './helpers';

const relicData = rawRelicIncome as unknown as RelicIncomeData;
const mapModels = (rawMapModels as unknown as { maps: readonly MapPhysicalModel[] }).maps;
const arenaModel = (size: '1v1' | '2v2' | '3v3' | '4v4') => mapModels.find((m) => m.mapId === 'arena' && m.matchSize === size)!;

describe('formatComparisonDelta & filtering (issue 2681)', () => {
  it('enforces neutral guard, standalone, exact equality, critical micro deltas, and zero ±0', () => {
    const base: StrategyComparisonMetricItem = {
      key: 'k', rawValue: 100, formattedValue: '100', unit: '金', decimals: 0, direction: 'higher-better', baselineId: 'b', deltaRaw: 0,
    };
    expect(formatComparisonDelta(base)).toEqual({ text: '持平', tone: 'equal' });
    expect(formatComparisonDelta({ ...base, deltaRaw: -0 })).toEqual({ text: '持平', tone: 'equal' });
    expect(formatComparisonDelta({ ...base, deltaRaw: 0.039 })).toMatchObject({ text: '+0.04 金', tone: 'better' });
    expect(formatComparisonDelta({ ...base, deltaRaw: -0.00001 })).toMatchObject({ text: '−小于最小显示单位', tone: 'worse' });
    expect(formatComparisonDelta({ ...base, direction: 'lower-better', deltaRaw: -1.2, decimals: 1 })).toEqual({ text: '−1.2 金', tone: 'better' });
    expect(formatComparisonDelta({ ...base, neutral: true, neutralReason: '早出多花', deltaRaw: 600 })).toMatchObject({ text: '+600 金', tone: 'neutral', title: '早出多花' });
    expect(formatComparisonDelta({ ...base, deltaRaw: 50 }, true)).toEqual({ text: '+50 金', tone: 'neutral' });
    expect(formatComparisonDelta({ ...base, baselineId: null, deltaRaw: null, standaloneReason: '城楼体系' })).toMatchObject({ text: '单列（城楼体系）', tone: 'standalone', title: '城楼体系' });
  });

  it('matches zh, en, pinyin, and initials case-insensitively and pins selfCiv first', () => {
    const model = buildArenaRelicsComparisonModel({
      state: createDefaultArenaRelicsState('1v1', arenaModel('1v1'), 'Spanish'),
      sharedCiv: 'Spanish', size: '1v1', age: 3, model: arenaModel('1v1'), core: CORE, trees, relicData, evidenceByCiv: new Map(),
    });
    expect(model.rows).toHaveLength(56);
    const aztRow = model.rows.find((r) => r.civEn === 'Aztecs')!;
    expect(matchesComparisonRow(aztRow, '阿兹')).toBe(true);
    expect(matchesComparisonRow(aztRow, 'aztecs')).toBe(true);
    if (aztRow.py) expect(matchesComparisonRow(aztRow, aztRow.py.slice(0, 4))).toBe(true);
    if (aztRow.pyi) expect(matchesComparisonRow(aztRow, aztRow.pyi)).toBe(true);

    const pinned = filterAndSortComparisonRows(model.rows, 'all', '', 'Chinese', null);
    expect(pinned[0]!.civEn).toBe('Chinese');
  });
});

describe('arena 4-topic 56-civ comparison models (issue 2681)', () => {
  it('syncs arena:relics comparison dynamically with cu, t, gtr, and e', () => {
    const m1 = arenaModel('1v1');
    const spBase = createDefaultArenaRelicsState('1v1', m1, 'Spanish');
    const spMonk = buildArenaRelicsComparisonModel({
      state: { ...spBase, cu: 125 }, sharedCiv: 'Spanish', size: '1v1', age: 3, model: m1, core: CORE, trees, relicData, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Spanish')!;
    const spFervor = buildArenaRelicsComparisonModel({
      state: { ...spBase, cu: 775, t: [252] }, sharedCiv: 'Spanish', size: '1v1', age: 3, model: m1, core: CORE, trees, relicData, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Spanish')!;
    expect(spMonk.cells.goldAtObs?.kind === 'numeric' ? spMonk.cells.goldAtObs.primary.rawValue : -1).toBeCloseTo(2566.8, 1);
    expect(spFervor.cells.goldAtObs?.kind === 'numeric' ? spFervor.cells.goldAtObs.primary.rawValue : -1).toBeCloseTo(2618.1, 1);

    const hinGtr = buildArenaRelicsComparisonModel({
      state: { ...createDefaultArenaRelicsState('1v1', m1, 'Hindustanis'), gtr: true },
      sharedCiv: 'Hindustanis', size: '1v1', age: 3, model: m1, core: CORE, trees, relicData, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Hindustanis')!;
    expect(hinGtr.cells.goldAtObs?.kind === 'numeric' ? hinGtr.cells.goldAtObs.primary.rawValue : -1).toBeCloseTo(2823.48, 1);

    const spEsc = buildArenaRelicsComparisonModel({
      state: { ...spBase, e: { unitId: 38, qty: 2 } }, sharedCiv: 'Spanish', size: '1v1', age: 3, model: m1, core: CORE, trees, relicData, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Spanish')!;
    expect(spEsc.cells.payback?.kind === 'numeric' ? spEsc.cells.payback.subNote : '').toContain('250');
  });

  it('handles Bohemians pre toggle without remount and Khmer 375W in fast-imperial comparison', () => {
    const m1 = arenaModel('1v1');
    const fi = createDefaultFastImperialState();
    const run = (pre: boolean, selfCiv: string) =>
      buildFastImperialComparisonModel({
        state: fi, core: CORE, trees, model: m1, size: '1v1',
        effectiveBohemiansPre: selfCiv === 'Bohemians' ? pre : true, evidenceByCiv: new Map(),
      });
    const on = run(true, 'Bohemians');
    const off = run(false, 'Bohemians');
    const onAgain = run(true, 'Bohemians');
    const fromOther = run(false, 'Turks');
    const spent = (m: typeof on, civ: string) => {
      const c = m.rows.find((r) => r.civEn === civ)!.cells.econ;
      return c?.kind === 'numeric' ? c.secondary?.find((s) => s.key === 'spent5Min') : undefined;
    };
    expect(spent(on, 'Bohemians')?.rawValue).toBe(3725);
    expect(spent(on, 'Bohemians')?.neutral).toBe(true);
    expect(spent(off, 'Bohemians')?.rawValue).toBe(3125);
    expect(spent(onAgain, 'Bohemians')?.rawValue).toBe(3725);
    expect(spent(fromOther, 'Bohemians')?.rawValue).toBe(3725);

    const khmerCost = on.rows.find((r) => r.civEn === 'Khmer')!.cells.econ;
    expect(khmerCost?.kind === 'numeric' ? khmerCost.secondary?.find((s) => s.key === 'prereqWood')?.rawValue : -1).toBe(375);
    expect(on.rows.filter((r) => r.cells.arriveDelta?.kind === 'na')).toHaveLength(31);
    expect(on.rows.filter((r) => r.sideBadges?.some((b) => b.label.includes('无火枪手')))).toHaveLength(33);
  });

  it('handles anti-fast-imperial trush Donjon, raid ru=755/38, and breach bn=1/10/11/20 & omitted', () => {
    const tr = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Koreans'), plan: 'trush' },
      currentCiv: 'Koreans', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    });
    const sic = tr.rows.find((r) => r.civEn === 'Sicilians')!;
    expect(sic.cells.build?.kind === 'numeric' ? sic.cells.build.primary.standaloneReason : '').toContain('城楼');

    const r755 = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'raid', ru: 755 },
      currentCiv: 'Huns', core: CORE, trees, ruExplicit: true, bnExplicit: false, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Huns')!;
    const r38 = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'raid', ru: 38 },
      currentCiv: 'Huns', core: CORE, trees, ruExplicit: true, bnExplicit: false, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Huns')!;
    expect(r755.cells.wall?.kind === 'numeric' ? r755.cells.wall.primary.rawValue : -1).toBeCloseTo(24.7, 1);
    expect(r38.cells.wall?.kind === 'numeric' ? r38.cells.wall.primary.rawValue : -1).toBeCloseTo(133.2, 1);

    for (const [bn, expW, expG] of [[1, 51, 81], [10, 3, 6], [11, 3, 6], [20, 0, 3]] as const) {
      const gur = buildAntiFiComparisonModel({
        state: { ...createDefaultAntiFiState(CORE, trees, 'Spanish'), plan: 'breach', btool: 'ram', bn, bg: 4 },
        currentCiv: 'Spanish', core: CORE, trees, ruExplicit: false, bnExplicit: true, evidenceByCiv: new Map(),
      }).rows.find((r) => r.civEn === 'Gurjaras')!;
      expect(gur.cells.wall?.kind === 'numeric' ? gur.cells.wall.primary.rawValue : -1).toBeCloseTo(expW, 1);
      expect(gur.cells.gate?.kind === 'numeric' ? gur.cells.gate.primary.rawValue : -1).toBeCloseTo(expG, 1);
    }
    const gurOmit = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Spanish'), plan: 'breach', btool: 'ram', bn: 1, bg: 0 },
      currentCiv: 'Spanish', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    }).rows.find((r) => r.civEn === 'Gurjaras')!;
    expect(gurOmit.cells.wall?.kind === 'numeric' ? gurOmit.cells.wall.primary.rawValue : -1).toBeCloseTo(15, 1);
    expect(gurOmit.cells.gate?.kind === 'numeric' ? gurOmit.cells.gate.primary.rawValue : -1).toBeCloseTo(27, 1);
  });

  it('keeps initial 7 rows, expands to 56, stops propagation on evidence button, and guards castle-drop stage1/2', async () => {
    const st1 = buildCastleDropStage1(CORE, trees, 3);
    const model = buildCastleDropComparisonModel({
      stage1: st1, core: CORE, trees, size: '1v1', age: 3, from: 'tc', tier: 'typical', builders: 8, ct: [], task: 'wood', travelDistTiles: 57.42, evidenceByCiv: new Map(),
    });
    let assigned = '';
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        createElement(StrategyCivComparisonTable, {
          model,
          selfCiv: 'Spanish',
          onAssignCiv: (c) => { assigned = c; },
          onBackToWorkbench: () => {},
        }),
      );
    });
    expect(renderer.root.findAllByType('tbody')[0]!.findAllByType('tr')).toHaveLength(7);

    // Click evidence button -> stops propagation, does NOT assign civ
    const evBtn = renderer.root.findAllByProps({ 'data-civ-ev': 'Spanish' }).find((n) => n.type === 'button')!;
    let stopped = false;
    await act(async () => {
      evBtn.props.onClick({ stopPropagation: () => { stopped = true; } });
    });
    expect(stopped).toBe(true);
    expect(assigned).toBe('');

    // Expand all 56
    const expandBtn = renderer.root.findAllByType('button').find((b) =>
      b.children.some((c) => typeof c === 'string' && c.includes('查看全部'))
      || b.findAllByType('span').some((s) => s.children.join('').includes('查看全部')),
    )!;
    await act(async () => { expandBtn.props.onClick(); });
    expect(renderer.root.findAllByType('tbody')[0]!.findAllByType('tr').length).toBeGreaterThanOrEqual(56);
    await act(async () => { renderer.unmount(); });
  });

  it('guarantees 56/56 exact parity between relics comparison rows and real click patch+parse (issue 2681 R1 P1-1)', () => {
    const m1 = arenaModel('1v1');
    const cases = [
      { qs: 'map=arena&topic=relics&civ=Britons', fromCiv: 'Britons', cuExplicit: false },
      { qs: 'map=arena&topic=relics&civ=Spanish&t=252', fromCiv: 'Spanish', cuExplicit: false },
      { qs: 'map=arena&topic=relics&civ=Hindustanis&gtr=1', fromCiv: 'Hindustanis', cuExplicit: false },
      { qs: 'map=arena&topic=relics&civ=Spanish&cu=125&t=252', fromCiv: 'Spanish', cuExplicit: true },
      { qs: 'map=arena&topic=relics&civ=Spanish&cu=125&e=771:10', fromCiv: 'Spanish', cuExplicit: true },
    ] as const;

    for (const tc of cases) {
      const sp = new URLSearchParams(tc.qs);
      const parsed = parseArenaRelicsQuery(sp, '1v1', m1, tc.fromCiv, { core: CORE, trees, age: 3 });
      expect(parsed.invalidFields, tc.qs).toEqual([]);
      const cmp = buildArenaRelicsComparisonModel({
        state: parsed.state, sharedCiv: tc.fromCiv, cuExplicit: tc.cuExplicit,
        size: '1v1', age: 3, model: m1, modelStatus: 'ready', core: CORE, trees, relicData, evidenceByCiv: new Map(),
      });
      expect(cmp.rows).toHaveLength(56);

      for (const c of civs) {
        const patched = patchArenaRelicsCiv(sp, c.en, 3, CORE, trees, tc.fromCiv);
        const reparsed = parseArenaRelicsQuery(patched.nextSp, '1v1', m1, c.en, { core: CORE, trees, age: 3 });
        const ledger = computeArenaRelicsLedger(reparsed.state, '1v1', c.en, 3, m1, CORE, trees, relicData);
        const row = cmp.rows.find((r) => r.civEn === c.en)!;
        const rowGold = row.cells.goldAtObs?.kind === 'numeric' ? row.cells.goldAtObs.primary.rawValue : null;
        const rowPayback = row.cells.payback?.kind === 'numeric' ? row.cells.payback.primary.rawValue : null;
        expect(rowGold, `${tc.qs} -> ${c.en} gold`).toBeCloseTo(ledger.totalGoldAtSelected!, 6);
        if (ledger.self.payback.paybackMin !== null) {
          expect(rowPayback, `${tc.qs} -> ${c.en} payback`).toBeCloseTo(ledger.self.payback.paybackMin, 6);
        } else {
          expect(rowPayback, `${tc.qs} -> ${c.en} payback null`).toBeNull();
        }
      }
    }
    // Aztecs under Spanish&t=252 keeps Fervor (252) -> 3,436.95 G
    const spFervorSp = new URLSearchParams('map=arena&topic=relics&civ=Spanish&t=252');
    const spFervorParsed = parseArenaRelicsQuery(spFervorSp, '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    const spFervorCmp = buildArenaRelicsComparisonModel({
      state: spFervorParsed.state, sharedCiv: 'Spanish', cuExplicit: false,
      size: '1v1', age: 3, model: m1, modelStatus: 'ready', core: CORE, trees, relicData, evidenceByCiv: new Map(),
    });
    const azRow = spFervorCmp.rows.find((r) => r.civEn === 'Aztecs')!;
    expect(azRow.cells.goldAtObs?.kind === 'numeric' ? azRow.cells.goldAtObs.primary.rawValue : -1).toBeCloseTo(3436.95, 1);
  });

  it('computes pure vanilla relics baseline without Chinese tech discount and includes escort raw gold (issue 2681 R1 P1-2)', () => {
    const m1 = arenaModel('1v1');
    const sp1 = parseArenaRelicsQuery(new URLSearchParams('civ=Spanish&cu=125&t=252'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    const base1 = computeVanillaRelicBaseline(sp1.state, '1v1', m1, CORE, relicData);
    expect(base1.investGold).toBe(240);
    expect(base1.payback.paybackMin!).toBeCloseTo(3.95, 2);
    const cmp1 = buildArenaRelicsComparisonModel({
      state: sp1.state, sharedCiv: 'Spanish', cuExplicit: true,
      size: '1v1', age: 3, model: m1, modelStatus: 'ready', core: CORE, trees, relicData, evidenceByCiv: new Map(),
    });
    const spRow1 = cmp1.rows.find((r) => r.civEn === 'Spanish')!;
    expect(spRow1.cells.payback?.kind === 'numeric' ? spRow1.cells.payback.primary.deltaRaw : 99).toBeCloseTo(0, 6);

    const sp2 = parseArenaRelicsQuery(new URLSearchParams('civ=Spanish&cu=125&e=771:10'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    const base2 = computeVanillaRelicBaseline(sp2.state, '1v1', m1, CORE, relicData);
    expect(base2.escortGold).toBe(600);
    expect(base2.investGold).toBe(700);
    expect(base2.escortIsUnique).toBe(true);
    const cmp2 = buildArenaRelicsComparisonModel({
      state: sp2.state, sharedCiv: 'Spanish', cuExplicit: true,
      size: '1v1', age: 3, model: m1, modelStatus: 'ready', core: CORE, trees, relicData, evidenceByCiv: new Map(),
    });
    const spRow2 = cmp2.rows.find((r) => r.civEn === 'Spanish')!;
    const britRow2 = cmp2.rows.find((r) => r.civEn === 'Britons')!;
    expect(spRow2.cells.payback?.kind === 'numeric' ? spRow2.cells.payback.primary.deltaRaw : 99).toBeCloseTo(0, 6);
    expect(britRow2.cells.payback?.kind === 'numeric' ? britRow2.cells.payback.primary.baselineId : 'x').toBeNull();
    expect(britRow2.cells.payback?.kind === 'numeric' ? britRow2.cells.payback.primary.standaloneReason : '').toContain('护送');
  });

  it('shields affected comparison columns on invalidFields across all 4 arena topics (issue 2681 R1 P1-3)', () => {
    const m1 = arenaModel('1v1');
    // Relics min=25&dur=25
    const rBad = parseArenaRelicsQuery(new URLSearchParams('min=25&dur=25'), '1v1', m1, 'Spanish', { core: CORE, trees, age: 3 });
    expect(rBad.state.durationText).toBe('25');
    const rCmp = buildArenaRelicsComparisonModel({
      state: rBad.state, sharedCiv: 'Spanish', size: '1v1', age: 3, model: m1, modelStatus: 'ready',
      core: CORE, trees, relicData, invalidFields: rBad.invalidFields, evidenceByCiv: new Map(),
    });
    const rSp = rCmp.rows.find((r) => r.civEn === 'Spanish')!;
    expect(rSp.cells.goldAtObs?.kind).toBe('na');
    expect(rSp.cells.payback?.kind).toBe('numeric');
    expect(rCmp.baselines[0]!.conditionSummary).not.toContain('2,605.82');

    // Castle-drop b=999
    const cdCmp = buildCastleDropComparisonModel({
      stage1: buildCastleDropStage1(CORE, trees, 3), core: CORE, trees, size: '1v1', age: 3,
      from: 'tc', tier: 'typical', builders: 8, ct: [], task: 'wood', travelDistTiles: 57.42,
      invalidFields: [{ param: 'b', label: '施工村民', reason: '超界' }], evidenceByCiv: new Map(),
    });
    const cdSp = cdCmp.rows.find((r) => r.civEn === 'Spanish')!;
    expect(cdSp.cells.buildTotal?.kind).toBe('na');
    expect(cdSp.cells.breach?.kind).toBe('numeric');
    expect(cdCmp.baselines[0]!.conditionSummary).not.toContain('128.18');

    // Fast-imperial ar=45
    const fiCmp = buildFastImperialComparisonModel({
      state: createDefaultFastImperialState(), core: CORE, trees, model: m1, size: '1v1',
      effectiveBohemiansPre: true, invalidFields: [{ param: 'ar', label: '靶场', reason: '超界' }], evidenceByCiv: new Map(),
    });
    const fiBoh = fiCmp.rows.find((r) => r.civEn === 'Bohemians')!;
    expect(fiBoh.cells.arriveDelta?.kind).toBe('numeric');
    expect(fiBoh.cells.econ?.kind === 'numeric' ? fiBoh.cells.econ.secondary?.some((s) => s.key === 'spent5Min') : true).toBe(false);
    expect(fiBoh.cells.econ?.subNote).toContain('靶场数待修正');

    // Anti-fi breach bn=21
    const afiCmp = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Spanish'), plan: 'breach', btool: 'ram', bn: 21, bg: 0 },
      currentCiv: 'Spanish', core: CORE, trees, ruExplicit: false, bnExplicit: true,
      invalidFields: [{ param: 'bn', label: '出动数量', reason: '超界' }], evidenceByCiv: new Map(),
    });
    expect(afiCmp.rows.find((r) => r.civEn === 'Spanish')!.cells.wall?.kind).toBe('na');
    expect(afiCmp.rows.find((r) => r.civEn === 'Spanish')!.cells.gate?.kind).toBe('na');
  });

  it('resets stale group filter on plan switch and labels bg=4 vs empty ram + HP groups (issue 2681 R1 P2-2/P2-3)', async () => {
    const raid = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'raid' },
      currentCiv: 'Huns', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    });
    const breachEmpty = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'breach', btool: 'ram', bg: 0 },
      currentCiv: 'Huns', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    });
    const breachG4 = buildAntiFiComparisonModel({
      state: { ...createDefaultAntiFiState(CORE, trees, 'Huns'), plan: 'breach', btool: 'ram', bg: 4 },
      currentCiv: 'Huns', core: CORE, trees, ruExplicit: false, bnExplicit: false, evidenceByCiv: new Map(),
    });
    expect(breachEmpty.baselines[0]!.conditionSummary).toContain('空载');
    expect(breachG4.baselines[0]!.conditionSummary).toContain('装载 4 步兵');
    expect(breachG4.baselines[0]!.conditionSummary).not.toContain('空载');
    expect(breachG4.axisOrScopeLine).toContain('1,080 HP');
    expect(breachG4.axisOrScopeLine).toContain('1,650 HP');
    expect(breachG4.axisOrScopeLine).toContain('1,800 HP');
    expect(breachG4.axisOrScopeLine).toContain('2,750 HP');

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(createElement(StrategyCivComparisonTable, {
        model: raid, selfCiv: 'Huns', onAssignCiv: () => {}, onBackToWorkbench: () => {},
      }));
    });
    const knightBtn = renderer.root.findAllByType('button').find((b) => b.children.join('') === '骑士系')!;
    await act(async () => { knightBtn.props.onClick(); });
    expect(renderer.root.findByProps({ className: 'st-matrix-status' }).findByType('span').children.join('')).toContain('40 / 56');
    await act(async () => {
      renderer.update(createElement(StrategyCivComparisonTable, {
        model: breachEmpty, selfCiv: 'Huns', onAssignCiv: () => {}, onBackToWorkbench: () => {},
      }));
    });
    expect(renderer.root.findByProps({ className: 'st-matrix-status' }).findByType('span').children.join('')).toContain('56 / 56');
    await act(async () => { renderer.unmount(); });
  });

  it('shields anti-FI btool/bage/ru fallback readouts and FI partial full-load rate (issue 2681 R2 P1-3)', () => {
    const m1 = arenaModel('1v1');
    const antiCases = [
      { civ: 'Spanish', qs: 'plan=breach&civ=Spanish&btool=elephant', forbid: ['16:52.3', '160 木 75 金', '65.0 秒'] },
      { civ: 'Cumans', qs: 'plan=breach&civ=Cumans&bage=1', forbid: ['16:52.3', '160 木 75 金', '65.0 秒'] },
      { civ: 'Britons', qs: 'plan=raid&civ=Britons&ru=755', forbid: ['15:01.2', '133.2 秒', 'st-fi-tag', '360 食', '450 金'] },
    ] as const;
    for (const tc of antiCases) {
      const parsed = parseAntiFiQuery(new URLSearchParams(tc.qs), '1v1', CORE, trees, tc.civ);
      expect(parsed.invalidFields.length, tc.qs).toBeGreaterThan(0);
      const invalidParams = new Set(parsed.invalidFields.map((f) => f.param));
      const route = getAntiFiRouteSnapshot(m1, '1v1', parsed.state.drole, parsed.state.dtier, false);
      const raid = parsed.state.plan === 'raid' ? computeRaidLedger(CORE, trees, parsed.state, tc.civ, route.selectedTiles) : null;
      const breach = parsed.state.plan === 'breach' ? computeBreachLedger(CORE, trees, parsed.state, tc.civ, route.selectedTiles) : null;
      const html = renderToStaticMarkup(createElement(StrategyAntiFastImperialResults, {
        state: parsed.state, route, trush: null, raid, breach, invalidParams,
      }));
      for (const bad of tc.forbid) expect(html, `${tc.qs} should hide ${bad}`).not.toContain(bad);
      const cmp = buildAntiFiComparisonModel({
        state: parsed.state, currentCiv: tc.civ, core: CORE, trees, ruExplicit: tc.qs.includes('ru='), bnExplicit: false,
        invalidFields: parsed.invalidFields, evidenceByCiv: new Map(),
      });
      const row = cmp.rows.find((r) => r.civEn === tc.civ)!;
      for (const cell of Object.values(row.cells)) expect(cell?.kind, `${tc.qs} cmp`).toBe('na');
    }

    // Bohemians ar=45 must return fullLoadGoldPerMin=null (not 241.1), while ar=1/2 return 329.3/417.5
    const acc = getFastImperialAccess(CORE, trees, 'Bohemians');
    const ageUp = computeAgeUpLedger('Bohemians');
    const chem = computeChemAndGoldLedger('Bohemians', CORE, trees, ageUp);
    const fiRoute = getArenaRouteSnapshot(m1, '1v1', 'flank', 'p50', CORE.unitById[36]!.spd ?? 0.7, false);
    const gs = getArenaGoldSources(m1);
    const evalLoad = (ar: number, arValid: boolean) => {
      const st = { ...createDefaultFastImperialState(), ar, sw: 1 };
      const tl = computeTimelineAndProduction(st, 'Bohemians', CORE, trees, ageUp, chem, fiRoute, acc, { timeValid: true, arValid, swValid: true, postValid: true, preValid: true });
      return computeWallGoldLedger('Bohemians', CORE, st, ageUp, chem, tl, acc, gs, { armyValid: arValid, arValid, swValid: true });
    };
    expect(evalLoad(1, false).fullLoadGoldPerMin).toBeNull();
    expect(evalLoad(1, false).sustainMin).toBeNull();
    expect(evalLoad(1, true).fullLoadGoldPerMin!).toBeCloseTo(329.3, 1);
    expect(evalLoad(2, true).fullLoadGoldPerMin!).toBeCloseTo(417.5, 1);
  });
});
