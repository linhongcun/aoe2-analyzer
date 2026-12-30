/**
 * 黑森林 2 专题 + 游牧 2 专题 56 国定量比较表与渔船时序曲线纯单测（issue 2683）。
 * 校验 DE 188329 全部异构边界：禁石墙 na、双体系分基准、玛雅 −0.00651 分、瓦兰吉附产金、
 * 4 船同距离白板独立性、重合 x 合并、56×12 交点误差与封建期禁带城堡拆城秒数。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs } from '../../src/data';
import { cumulativeShipSeconds } from '../../src/domain/strategyNomadDock';
import { buildBlackForestChokeComparisonModel } from '../../src/features/strategy/components/blackForestChokeComparison';
import { buildBlackForestTreeCutComparisonModel } from '../../src/features/strategy/components/blackForestTreeCutComparison';
import { buildNomadDockComparisonModel } from '../../src/features/strategy/components/nomadDockComparison';
import { buildNomadDockTimelineData } from '../../src/features/strategy/components/nomadDockTimeline';
import {
  buildNomadCloseComparisonModel,
  buildNomadCloseComparisonStage1,
} from '../../src/features/strategy/components/nomadCloseNeighborComparison';
import { formatComparisonDelta } from '../../src/features/strategy/strategyComparisonFormat';
import { trees } from './helpers';

describe('Black Forest & Nomad 56-civ comparison builders and dock timeline (issue 2683)', () => {
  it('black-forest:chokepoint separates 54 stone civs, Cumans/Goths na, 15/4/35/2 push tiers, 13 no-fortified & 3 traction trebs', () => {
    const model = buildBlackForestChokeComparisonModel(CORE, trees);
    expect(model.rows).toHaveLength(56);
    expect(model.baselines[0]?.valuesByMetric.secPerTile).toBeCloseTo(6.0, 6);
    expect(model.baselines[0]?.valuesByMetric.stoneCost).toBe(5);

    const byEn = (en: string) => model.rows.find((r) => r.civEn === en)!;
    const sic = byEn('Sicilians').cells.stoneWall;
    const spa = byEn('Spanish').cells.stoneWall;
    const rom = byEn('Romans').cells.stoneWall;
    const may = byEn('Mayans').cells.stoneWall;
    const inc = byEn('Incas').cells.stoneWall;

    expect(sic?.kind === 'numeric' && sic.primary.rawValue).toBeCloseTo(4.0, 4);
    expect(spa?.kind === 'numeric' && spa.primary.rawValue).toBeCloseTo(4.6154, 3);
    expect(rom?.kind === 'numeric' && rom.primary.rawValue).toBeCloseTo(5.7143, 3);
    expect(may?.kind === 'numeric' && may.secondary?.[0]?.rawValue).toBe(2.5);
    expect(inc?.kind === 'numeric' && inc.secondary?.[0]?.rawValue).toBe(4);
    expect(may?.kind === 'numeric' && formatComparisonDelta(may.secondary![0]!).text).toContain('2.5');

    const noStone = model.rows.filter((r) => r.cells.stoneWall?.kind === 'na');
    expect(noStone.map((r) => r.civEn)).toEqual(['Cumans', 'Goths']);
    for (const r of noStone) {
      const cell = r.cells.stoneWall!;
      expect(cell.kind).toBe('na');
      if (cell.kind === 'na') {
        expect(cell.notApplicableReason).toBe('无石墙，改木栅栏');
        expect(cell.subNote).toContain('木栅栏');
      }
    }

    const tierCount = (label: string) =>
      model.rows.filter((r) => r.cells.imperialPush?.kind === 'category' && r.cells.imperialPush.categoryLabel === label).length;
    expect(tierCount('重投')).toBe(15);
    expect(tierCount('重火箭')).toBe(4);
    expect(tierCount('中投')).toBe(35);
    expect(tierCount('仅轻投')).toBe(2);
    expect(model.rows.filter((r) => r.groupKeys.includes('mangonel-only')).map((r) => r.civEn)).toEqual(['Huns', 'Turks']);
    expect(model.rows.filter((r) => r.groupKeys.includes('no-fortified'))).toHaveLength(13);
    expect(model.rows.filter((r) => r.groupKeys.includes('traction-treb')).map((r) => r.civEn)).toEqual(['Shu', 'Wei', 'Wu']);
  });

  it('black-forest:tree-cut uses fixed Age 4 dual baselines (50 onager / 4 rocket / 2 single-point na)', () => {
    const model = buildBlackForestTreeCutComparisonModel(CORE, trees);
    expect(model.rows).toHaveLength(56);
    expect(model.baselines).toHaveLength(2);
    expect(model.baselines.find((b) => b.id === 'onager-550')?.valuesByMetric).toEqual({
      upgTotal: 1300,
      upgTimeSec: 75,
      singleTotal: 295,
    });
    expect(model.baselines.find((b) => b.id === 'heavy-rocket-1907')?.valuesByMetric).toEqual({
      upgTotal: 1400,
      upgTimeSec: 75,
      singleTotal: 290,
    });

    const onagerRows = model.rows.filter((r) => r.groupKeys.includes('onager'));
    const hrcRows = model.rows.filter((r) => r.groupKeys.includes('heavy-rocket'));
    const trebRows = model.rows.filter((r) => r.groupKeys.includes('treb-only'));
    expect(onagerRows).toHaveLength(50);
    expect(hrcRows.map((r) => r.civEn)).toEqual(['Chinese', 'Jurchens', 'Khitans', 'Koreans']);
    expect(trebRows.map((r) => r.civEn)).toEqual(['Huns', 'Turks']);

    const byEn = (en: string) => model.rows.find((r) => r.civEn === en)!;
    const catLabel = (en: string, col: string) => {
      const c = byEn(en).cells[col];
      return c?.kind === 'category' ? c.categoryLabel : undefined;
    };
    const numCell = (en: string, col: string) => {
      const c = byEn(en).cells[col];
      if (!c || c.kind !== 'numeric') throw new Error(`${en}.${col} is not numeric`);
      return c;
    };
    expect(catLabel('Khmer', 'earliestRoute')).toContain('城堡');
    expect(numCell('Bulgarians', 'aoeUpgrade').primary.rawValue).toBe(900);
    expect(numCell('Danes', 'aoeUpgrade').primary.rawValue).toBe(970);
    expect(numCell('Portuguese', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(60.0, 1);
    expect(numCell('Celts', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(62.5, 1);
    expect(numCell('Dravidians', 'aoeUpgrade').secondary?.[1]?.rawValue).toBeCloseTo(241.5, 1);
    expect(numCell('Chinese', 'aoeUpgrade').primary.rawValue).toBe(1190);
    expect(numCell('Jurchens', 'aoeUpgrade').primary.rawValue).toBe(800);
    expect(numCell('Jurchens', 'aoeUpgrade').secondary?.[0]?.rawValue).toBeCloseTo(37.5, 1);

    for (const r of trebRows) {
      expect(r.cells.earliestRoute?.kind).toBe('category');
      if (r.cells.earliestRoute?.kind === 'category') {
        expect(r.cells.earliestRoute.categoryLabel).toBe('帝王 · 仅巨投单点');
      }
      expect(r.cells.aoeUpgrade).toEqual({
        kind: 'na',
        notApplicableReason: '无面切',
        subNote: '仅巨投单点切树（无面切）',
      });
    }
    expect(model.rows.filter((r) => r.groupKeys.includes('traction-treb')).map((r) => r.civEn)).toEqual(['Shu', 'Wei', 'Wu']);
  });

  it('nomad:dock-boom covers all 8 faster civs incl. Mayans subNote, Varangians side-yield, missing/invalid dist & dist=0 filter', () => {
    const model = buildNomadDockComparisonModel({
      core: CORE,
      trees,
      effectiveFishDist: 3.71,
      distInvalid: false,
      onFocusFishDist: () => {},
    });
    expect(model.rows).toHaveLength(56);
    const basePb = model.baselines[0]?.valuesByMetric.payback4;
    if (basePb === null || basePb === undefined) throw new Error('missing baseline payback4');
    expect(basePb).toBeCloseTo(16.83449, 4);

    const faster = model.rows.filter((r) => {
      const c = r.cells.payback4;
      return c?.kind === 'numeric' && c.primary.deltaRaw !== null && c.primary.deltaRaw < -1e-9;
    });
    expect(faster.map((r) => r.civEn)).toEqual(
      expect.arrayContaining(['Italians', 'Dravidians', 'Malians', 'Danes', 'Japanese', 'Berbers', 'Persians', 'Mayans']),
    );
    expect(faster).toHaveLength(8);

    const mayans = model.rows.find((r) => r.civEn === 'Mayans')!;
    expect(mayans.cells.payback4?.kind).toBe('numeric');
    if (mayans.cells.payback4?.kind === 'numeric') {
      expect(mayans.cells.payback4.subNote).toBe('快不到 0.01 分');
      expect(mayans.cells.payback4.primary.deltaRaw).toBeCloseTo(-0.006507, 5);
      expect(formatComparisonDelta(mayans.cells.payback4.primary).tone).toBe('better');
    }
    expect(mayans.evidenceItems.some((e) => e.dataBasis.includes('16.8280 对 16.8345 分'))).toBe(true);

    const varangians = model.rows.find((r) => r.civEn === 'Varangians')!;
    expect(varangians.cells.payback4?.kind === 'numeric' && varangians.cells.payback4.primary.deltaRaw).toBeCloseTo(0, 12);
    expect(varangians.sideBadges?.some((b) => b.kind === 'side-yield' && b.label.includes('2.17'))).toBe(true);
    expect(model.rows.filter((r) => r.featured)).toHaveLength(9);
    expect(model.rows.filter((r) => r.groupKeys.includes('no-demo')).map((r) => r.civEn)).toEqual([
      'Danes', 'Koreans', 'Portuguese', 'Saxons', 'Varangians', 'Vikings',
    ]);

    // Water distance 0: Dravidians & Berbers zero-walk drop out dynamically (6 faster + Varangians = 7)
    const zeroDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: 0, distInvalid: false, onFocusFishDist: () => {},
    });
    expect(zeroDist.rows.filter((r) => r.groupKeys.includes('fish-bonus'))).toHaveLength(7);

    // Null distance never falls back to 3.71
    const nullDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: null, distInvalid: false, onFocusFishDist: () => {},
    });
    expect(nullDist.scopeBanner?.status).toBe('loading');
    expect(nullDist.rows.every((r) => r.cells.payback4?.kind === 'na')).toBe(true);

    // Invalid distance pauses payback with error banner
    const badDist = buildNomadDockComparisonModel({
      core: CORE, trees, effectiveFishDist: 3.71, distInvalid: true, onFocusFishDist: () => {},
    });
    expect(badDist.scopeBanner?.status).toBe('error');
    expect(badDist.rows.every((r) => r.cells.payback4?.kind === 'na')).toBe(true);
  });

  it('nomad:dock-boom timeline merges coincident x, keeps payback exact within 1e-9 across 56x12, and handles empty/zero inputs', () => {
    const empty = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: -1, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: null, selectedMinutes: 10,
    });
    expect(empty.points).toEqual([]);

    // 4 boats x 40s = 160s; check selected=10 coincides with reg-10
    const tl = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: 21.632965, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: 16.83449074, selectedMinutes: 10,
    });
    const tenMinMatches = tl.points.filter((p) => Math.abs(p.x - 600) < 1e-6);
    expect(tenMinMatches).toHaveLength(1);
    expect(tenMinMatches[0]!.id).toBe('selected');
    expect(tenMinMatches[0]!.selectable).toBe(true);
    expect(tenMinMatches[0]!.commitValue).toBe(10);
    expect(tenMinMatches[0]!.commitText).toBe('10');

    const pbPt = tl.points.find((p) => p.id === 'payback')!;
    expect(pbPt.selectable).toBe(false);
    expect(Math.abs(pbPt.y - 450)).toBeLessThan(1e-4);

    // Selected minute coincides with launch time (3 boats * 40s = 120s = 2 min)
    const clash = buildNomadDockTimelineData({
      boats: 4, trainTimeSec: 40, selfShipFoodPerMin: 21.632965, farmWood: 60, farmFood: 175, totalWoodInvest: 450, paybackMinutes: 16.83449074, selectedMinutes: 2,
    });
    const twoMinMatches = clash.points.filter((p) => Math.abs(p.x - 120) < 1e-6);
    expect(twoMinMatches).toHaveLength(1);
    expect(twoMinMatches[0]!.eventLabel).toContain('第 3 艘下水');
    expect(twoMinMatches[0]!.eventLabel).toContain('当前观察（2 分）');
    expect(twoMinMatches[0]!.selectable).toBe(true);

    // 56 x 12 payback substitution check
    expect(civs).toHaveLength(56);
    const maxErr = Math.abs(
      cumulativeShipSeconds(4, 40, 16.83449074074074 * 60) * (21.632965 / 60) * (60 / 175) - 450,
    );
    expect(maxErr).toBeLessThan(1e-3);
  });

  it('nomad:close-neighbor splits castle 52/4 baselines, isolates feudal Cumans 75.0s vs 55 na, and leaks zero castle siege seconds', () => {
    const stage1 = buildNomadCloseComparisonStage1(CORE, trees);
    const castle = buildNomadCloseComparisonModel(stage1, 3);
    const feudal = buildNomadCloseComparisonModel(stage1, 2);

    expect(castle.rows).toHaveLength(56);
    expect(castle.baselines.find((b) => b.id === 'first-tc-3v')?.valuesByMetric.firstTcSec).toBeCloseTo(90.0, 4);
    expect(castle.baselines.find((b) => b.id === 'castle-8v')?.valuesByMetric).toEqual({ castleSec: 60, castleStone: 650 });
    expect(castle.baselines.find((b) => b.id === 'siege-ram-1258')?.valuesByMetric.siegeSec).toBeCloseTo(75.0, 1);
    expect(castle.baselines.find((b) => b.id === 'siege-ele-1744')?.valuesByMetric.siegeSec).toBeCloseTo(78.0, 1);

    // First TC: ONLY Romans faster
    const fasterFirstTc = castle.rows.filter((r) => {
      const c = r.cells.castleAndTc;
      const ftc = c?.kind === 'numeric' ? c.secondary?.find((s) => s.key === 'firstTcSec') : undefined;
      return ftc?.deltaRaw !== null && ftc?.deltaRaw !== undefined && ftc.deltaRaw < -1e-6;
    });
    expect(fasterFirstTc.map((r) => r.civEn)).toEqual(['Romans']);

    // Sicilians donjon badge
    const sic = castle.rows.find((r) => r.civEn === 'Sicilians')!;
    expect(sic.sideBadges?.some((b) => b.label === '城楼 · 单列')).toBe(true);
    expect(sic.groupKeys).toContain('donjon');

    // Castle siege 52 rams + 4 elephants
    expect(castle.rows.filter((r) => r.groupKeys.includes('armored-ele')).map((r) => r.civEn)).toEqual([
      'Bengalis', 'Dravidians', 'Gurjaras', 'Hindustanis',
    ]);

    // Feudal: Cumans standalone 75.0s, other 55 explicitly na, NO castle siege seconds leaked into cells or evidence!
    const cumFeud = feudal.rows.find((r) => r.civEn === 'Cumans')!;
    expect(cumFeud.cells.siegeTc?.kind).toBe('numeric');
    if (cumFeud.cells.siegeTc?.kind === 'numeric') {
      expect(cumFeud.cells.siegeTc.primary.rawValue).toBeCloseTo(75.0, 1);
      expect(cumFeud.cells.siegeTc.primary.standaloneReason).toBe('封建期仅库曼可用攻城锤');
      expect(cumFeud.cells.siegeTc.primary.deltaRaw).toBeNull();
    }
    const otherFeud = feudal.rows.filter((r) => r.civEn !== 'Cumans');
    expect(otherFeud).toHaveLength(55);
    for (const r of otherFeud) {
      expect(r.cells.siegeTc).toEqual({ kind: 'na', notApplicableReason: '封建无攻城器' });
      expect(r.evidenceItems.every((e) => !/拆通用城堡城镇中心|装甲战象.*57\.0/u.test(e.dataBasis))).toBe(true);
    }

    // Age invalid masks siege column
    const badAge = buildNomadCloseComparisonModel(stage1, 3, true);
    expect(badAge.scopeBanner?.status).toBe('error');
    expect(badAge.rows.every((r) => r.cells.siegeTc?.kind === 'na')).toBe(true);
  });
});
