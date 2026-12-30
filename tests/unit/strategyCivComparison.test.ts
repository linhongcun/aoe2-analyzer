/** 56 国定量比较表模型、formatComparisonDelta 真源与竞技场 4 专题动态条件零偏差单测（issue 2681）。 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import rawMapModels from '../../data/game/mapModels.json';
import rawRelicIncome from '../../data/game/relic_income.json';
import { CORE } from '../../src/data/core';
import type { MapPhysicalModel } from '../../src/domain/mapModelTypes';
import type { RelicIncomeData } from '../../src/domain/relicIncome';
import { createDefaultAntiFiState } from '../../src/domain/strategyArenaAntiFastImperial';
import { buildAntiFiComparisonModel } from '../../src/domain/strategyArenaAntiFastImperialComparison';
import { buildCastleDropStage1, buildCastleDropComparisonModel } from '../../src/domain/strategyArenaCastleDropMatrix';
import { createDefaultFastImperialState } from '../../src/domain/strategyArenaFastImperial';
import { buildFastImperialComparisonModel } from '../../src/domain/strategyArenaFastImperialComparison';
import { createDefaultArenaRelicsState } from '../../src/domain/strategyArenaRelics';
import { buildArenaRelicsComparisonModel } from '../../src/domain/strategyArenaRelicsComparison';
import {
  filterAndSortComparisonRows,
  formatComparisonDelta,
  matchesComparisonRow,
} from '../../src/features/strategy/strategyComparisonFormat';
import type { StrategyComparisonMetricItem } from '../../src/features/strategy/strategyWorkbenchContract';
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
});
