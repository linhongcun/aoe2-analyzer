import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { civs, loadCore, loadTrees, type Core } from '../../src/data';
import { getMapPhysicalModel } from '../../src/data/mapModels';
import { RELIC_INCOME_RAW } from '../../src/data/relicIncome';
import { decodeConstruction } from '../../src/domain/construction';
import { createMapAnalysisContext, type MapAnalysisContext } from '../../src/domain/mapAnalysis';
import { buildMapArenaTacticsModel, type MapArenaTacticsModel } from '../../src/domain/mapArenaTactics';
import type { DistanceTier, MapPhysicalModel } from '../../src/domain/mapModel';
import { decodeRelicIncome, validRelicIncomeData, type RelicIncomeData } from '../../src/domain/relicIncome';
import { decodeSiegeWithTrim } from '../../src/domain/siege';
import type { Trees } from '../../src/domain/types';
import { MapArenaTacticsPanel } from '../../src/features/maps/components/MapArenaTacticsPanel';
import { defaultOverlayFor } from '../../src/features/maps/mapAnalysisParams';
import type { MapAnalysisAge, MapAnalysisState, MapWorkbenchSlotContext } from '../../src/features/maps/mapWorkbenchContract';
import { buildMapWorkbenchViewModel } from '../../src/features/maps/mapWorkbenchViewModel';

let core: Core;
let trees: Trees;
let analysisCtx: Required<MapAnalysisContext>;
let arena: MapPhysicalModel;
let relicData: RelicIncomeData;

beforeAll(async () => {
  const [loadedCore, loadedTrees] = await Promise.all([loadCore(), loadTrees()]);
  core = loadedCore;
  trees = loadedTrees;
  analysisCtx = createMapAnalysisContext(core, trees);
  arena = getMapPhysicalModel('arena')!;
  expect(arena).toBeDefined();
  expect(validRelicIncomeData(RELIC_INCOME_RAW)).toBe(true);
  relicData = RELIC_INCOME_RAW as RelicIncomeData;
});

function buildTacticsFor(opts: {
  civ: string;
  opp?: string;
  age?: MapAnalysisAge;
  seed?: DistanceTier;
  rtech?: readonly number[];
  builders?: number;
  relics?: number;
  rmin?: 10 | 20;
  overlay?: 'none' | '82' | '79' | '1665';
}): MapArenaTacticsModel {
  const age = opts.age ?? 3;
  const state: MapAnalysisState = {
    size: '1v1',
    role: 'solo',
    route: null,
    seed: opts.seed ?? 'typical',
    civ: opts.civ,
    opp: opts.opp ?? 'Franks',
    age,
    overlay: opts.overlay ?? defaultOverlayFor(opts.civ, age),
    pos: 'offense',
    rtech: opts.rtech ?? [],
    builders: opts.builders ?? 8,
    relics: opts.relics ?? 5,
    rmin: opts.rmin ?? 20,
    herd: 'sheep',
    goldpos: 'unknown',
  };
  const derived = buildMapWorkbenchViewModel({ model: arena, state, analysisCtx, relicData });
  return buildMapArenaTacticsModel({
    model: arena,
    analysisCtx,
    civ: state.civ,
    opp: state.opp,
    age: state.age,
    seed: state.seed,
    builders: state.builders,
    relics: state.relics,
    rmin: state.rmin,
    herd: state.herd,
    goldpos: state.goldpos,
    castleOffenseMainGoldCoverage: derived.castleOffenseMainGoldCoverage,
    forwardDrop: derived.forwardDrop,
    breachWall: derived.breachWall,
    breachGate: derived.breachGate,
    relicControl: derived.relicControl,
    relicEscortNearest: derived.relicEscortNearest,
    relicEscortFarthest: derived.relicEscortFarthest,
    zoneSummary: derived.zoneSummary,
    startingAssetsSelf: derived.startingAssetsSelf,
    relicStatus: 'ready',
  });
}

describe('issue 1868 竞技场 5 类实算战术推演引擎（全 56 文明 × 3 时代严格审计）', () => {
  it('AC6/AC7（R1 P1-1 / P2-3）：全 56 文明 × 3 时代 168 组 0 坏链、0 坏 ID、0 null 墙/门血量、56/56 切树全覆盖', () => {
    const blockedWallCivs: string[] = [];
    const badLinks: string[] = [];
    const badUnitIds: string[] = [];
    const illegalSiegeLinks: string[] = [];
    const nullHpCombos: string[] = [];
    const cutUncovered: string[] = [];

    for (const c of civs) {
      for (const age of [2, 3, 4] as const) {
        const model = buildTacticsFor({ civ: c.en, age });

        // R1 P1-1：wallHp / gateHp 直接由 simulateBuilding 实算，168 组零 null
        const expectedWall = age === 2 ? 1080 : 1800;
        const expectedGate = age === 2 ? 1650 : 2750;
        if (model.wallBreach.wallHp !== expectedWall || model.wallBreach.gateHp !== expectedGate) {
          nullHpCombos.push(`${c.en}@a${age}:${model.wallBreach.wallHp}/${model.wallBreach.gateHp}`);
        }

        // 卡 1：施工深链校验
        if (age < 3) {
          expect(model.castleDrop.ageLocked).toBe(true);
          expect(model.castleDrop.constructionLink).toBeNull();
        } else {
          expect(model.castleDrop.ageLocked).toBe(false);
          const link = model.castleDrop.constructionLink;
          if (!link || !link.startsWith('/construction?')) {
            badLinks.push(`cons:${c.en}@a${age}`);
          } else {
            const qs = link.slice('/construction?'.length);
            const sp = new URLSearchParams(qs);
            if (sp.has('map') || sp.has('seed')) badLinks.push(`cons-map:${c.en}@a${age}`);
            const dec = decodeConstruction(qs);
            if (!dec.config || dec.errors.length > 0) badLinks.push(`cons-decode:${c.en}@a${age}`);
          }
        }

        // 卡 2：已核实破墙深链合规 + 未核实项绝不输出 /siege 链且过滤不可训项
        for (const row of model.wallBreach.verifiedRows) {
          if (!core.unitById[row.unitId]) badUnitIds.push(`${c.en}:${row.unitId}`);
          for (const sl of [row.wallSiegeLink, row.gateSiegeLink]) {
            if (!sl) continue;
            if (/unit=(440|280|1904|1907)(?:&|$)/.test(sl)) illegalSiegeLinks.push(`${c.en}@a${age}:${sl}`);
            const dec = decodeSiegeWithTrim(sl.slice('/siege?'.length), {
              units: core.units,
              buildings: core.buildings,
              techs: core.techs,
              trees,
            });
            if (!dec.config || dec.config.unit !== row.unitId) badLinks.push(`siege:${c.en}@a${age}:${sl}`);
          }
        }
        for (const row of model.wallBreach.unverifiedRows) {
          if (row.wall.breachStatus === 'unavailable') badUnitIds.push(`unavail:${c.en}@a${age}:${row.unitId}`);
          if (row.wallSiegeLink !== null || row.gateSiegeLink !== null) illegalSiegeLinks.push(`unverified-siege:${c.en}@a${age}:${row.unitId}`);
        }

        // 卡 3：圣物收益 7 键深链
        const rLink = model.relicControl.relicToolLink;
        if (!rLink || !rLink.startsWith('/relic-income?')) {
          badLinks.push(`relic:${c.en}@a${age}`);
        } else {
          const qs = rLink.slice('/relic-income?'.length);
          const sp = new URLSearchParams(qs);
          if (sp.size !== 7 || sp.has('map') || sp.has('seed')) badLinks.push(`relic-map:${c.en}@a${age}`);
          const dec = decodeRelicIncome(qs);
          if (!dec.config || dec.errors.length > 0) badLinks.push(`relic-decode:${c.en}@a${age}`);
        }

        // 卡 4：双深链必须携 map=arena 且不以 /sandbox?bo= 开头
        expect(model.insideBoom.customPlannerLink).toContain('mode=custom');
        expect(model.insideBoom.customPlannerLink).toContain('map=arena');
        expect(model.insideBoom.fcTemplateLink.startsWith('/sandbox?map=arena&bo=fast-castle-boom')).toBe(true);
        expect(model.insideBoom.fcTemplateLink.startsWith('/sandbox?bo=')).toBe(false);

        // 卡 5：全 56 文明背林切树非空且仅 /unit/{id}
        if (model.backForestCut.options.length === 0) cutUncovered.push(`${c.en}@a${age}`);
        for (const opt of model.backForestCut.options) {
          if (!core.unitById[opt.unitId]) badUnitIds.push(`cut:${c.en}:${opt.unitId}`);
          expect(opt.unitLink).toBe(`/unit/${opt.unitId}`);
        }

        if (age === 3 && !model.relicControl.stoneWallEnclosure.allowed) blockedWallCivs.push(c.en);
      }
    }

    expect(nullHpCombos).toEqual([]);
    expect(badLinks).toEqual([]);
    expect(badUnitIds).toEqual([]);
    expect(illegalSiegeLinks).toEqual([]);
    expect(cutUncovered).toEqual([]);
    expect(blockedWallCivs.sort()).toEqual(['Cumans', 'Goths']);
  });

  it('代表文明精准断言：拍堡（西/西西里/法/波/柏）、破墙（库曼/孟加拉/中国）、圣物（哥/库/立/勃/阿/缅/亚/印/匈）与切树（高棉/孟加拉/中国/蜀/匈奴/土耳其）', () => {
    // 卡 1：西班牙建速、西西里建速+赠石、法兰克石费折扣、波兰副产金、箭塔叠加时仍专算城堡 82
    const esp = buildTacticsFor({ civ: 'Spanish', age: 3, overlay: '79', rtech: [199, 200] });
    expect(esp.castleDrop.forwardCastle?.buildingId).toBe(82);
    expect(esp.castleDrop.forwardCastle?.buildSeconds).toBeCloseTo(46.15, 2);
    expect(esp.castleDrop.civHighlights.some((h) => h.includes('46.15'))).toBe(true);
    expect(esp.castleDrop.coverage.effectiveRange).toBe(10);

    const sic = buildTacticsFor({ civ: 'Sicilians', age: 3 });
    expect(sic.castleDrop.forwardCastle?.buildSeconds).toBeCloseTo(40, 1);
    expect(sic.castleDrop.civHighlights.some((h) => h.includes('+100'))).toBe(true);

    const fra = buildTacticsFor({ civ: 'Franks', age: 3 });
    expect(fra.castleDrop.forwardCastle?.effectiveBuildingCost?.Stone).toBeCloseTo(552.5, 1);
    expect(fra.castleDrop.castleStoneShare).toBeCloseTo(552.5 / 1750, 3);

    const pol = buildTacticsFor({ civ: 'Poles', age: 3 });
    expect(pol.castleDrop.civHighlights.some((h) => h.includes('33.3%'))).toBe(true);

    // 卡 2：库曼封建 1258 放行、法兰克封建降级、孟加拉装甲战象 1744、中国过滤不可训 280 仅保留 440 + 1904
    const cumFeudal = buildTacticsFor({ civ: 'Cumans', age: 2 });
    expect(cumFeudal.wallBreach.feudalLocked).toBe(false);
    expect(cumFeudal.wallBreach.wallHp).toBe(1080);
    expect(cumFeudal.wallBreach.verifiedRows.some((r) => r.unitId === 1258)).toBe(true);

    const fraFeudal = buildTacticsFor({ civ: 'Franks', age: 2 });
    expect(fraFeudal.wallBreach.feudalLocked).toBe(true);

    const benCastle = buildTacticsFor({ civ: 'Bengalis', age: 3 });
    expect(benCastle.wallBreach.verifiedRows.some((r) => r.unitId === 1744)).toBe(true);

    const chiCastle = buildTacticsFor({ civ: 'Chinese', age: 3 });
    expect(chiCastle.wallBreach.unverifiedRows.some((r) => r.unitId === 280)).toBe(false);
    expect(chiCastle.wallBreach.unverifiedRows.some((r) => r.unitId === 1904)).toBe(true);
    expect(chiCastle.wallBreach.unverifiedRows.some((r) => r.unitId === 440)).toBe(true);

    // 卡 3：立陶宛 5 圣物 +4 封顶不含 1707；勃艮第金+食；对手匈奴提醒；哥特拦截围圣物
    const lit = buildTacticsFor({ civ: 'Lithuanians', opp: 'Huns', age: 4, relics: 5, rmin: 20 });
    expect(lit.relicControl.lithuanianRule?.maxAttackBonus).toBe(4);
    expect(lit.relicControl.lithuanianRule?.applicableUnitIds).not.toContain(1707);
    expect(lit.relicControl.civNotes.some((n) => n.includes('1707'))).toBe(true);
    expect(lit.relicControl.civNotes.some((n) => n.includes('无神论'))).toBe(true);

    const bur = buildTacticsFor({ civ: 'Burgundians', age: 3, relics: 5, rmin: 20 });
    expect(bur.relicControl.civNotes.some((n) => n.includes('食物'))).toBe(true);

    const got = buildTacticsFor({ civ: 'Goths', age: 3 });
    expect(got.relicControl.stoneWallEnclosure.allowed).toBe(false);

    // 卡 5：高棉城堡提前切树 1120、孟加拉 550+331、中国 1907+331、蜀 550+1942、匈奴/土耳其仅 331 保底
    const khmCastle = buildTacticsFor({ civ: 'Khmer', age: 3 });
    expect(khmCastle.backForestCut.earlyCastleCapable).toBe(true);
    expect(khmCastle.backForestCut.unlockedNow).toBe(true);
    expect(khmCastle.backForestCut.earliestAge).toBe(3);
    expect(khmCastle.backForestCut.options.some((o) => o.unitId === 1120 && o.unlockedAtCurrentAge)).toBe(true);

    expect(benCastle.backForestCut.options.map((o) => o.unitId)).toEqual([550, 331]);
    expect(chiCastle.backForestCut.options.map((o) => o.unitId)).toEqual([1907, 331]);
    expect(buildTacticsFor({ civ: 'Shu', age: 4 }).backForestCut.options.map((o) => o.unitId)).toEqual([550, 1942]);

    for (const civ of ['Huns', 'Turks']) {
      const m = buildTacticsFor({ civ, age: 4 });
      expect(m.backForestCut.fallbackOnly, civ).toBe(true);
      expect(m.backForestCut.options.map((o) => o.unitId)).toEqual([331]);
    }
  });

  it('MapArenaTacticsPanel SSR 零 <article>、零 map-tactics、零 issue 1867 冲突选择器与零坏链', () => {
    const noop = () => undefined;
    for (const [civ, opp, age] of [
      ['Spanish', 'Franks', 3],
      ['Cumans', 'Goths', 2],
      ['Lithuanians', 'Huns', 4],
      ['Khmer', 'Chinese', 3],
    ] as const) {
      const state: MapAnalysisState = {
        size: '1v1',
        role: 'solo',
        route: null,
        seed: 'typical',
        civ,
        opp,
        age,
        overlay: defaultOverlayFor(civ, age),
        pos: 'offense',
        rtech: [],
        builders: 8,
        relics: 5,
        rmin: 20,
        herd: 'sheep',
        goldpos: 'unknown',
      };
      const derived = buildMapWorkbenchViewModel({ model: arena, state, analysisCtx, relicData });
      const slotCtx: MapWorkbenchSlotContext = {
        mapId: 'arena',
        model: arena,
        state,
        analysisCtx,
        relicData,
        relicStatus: 'ready',
        derived,
        actions: { patchState: noop, switchSize: noop, switchRole: noop, selectRoute: noop, switchAge: noop, switchOverlay: noop, retryRelic: noop },
      };
      const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(MapArenaTacticsPanel, { ctx: slotCtx })));
      expect(html).not.toContain('<article');
      expect(html).not.toContain('map-tactics');
      expect(html).not.toContain('data-breach-unit');
      expect(html).not.toContain('data-target-id');
      expect(html).not.toContain('map-ledger-');
      expect(html).not.toMatch(/href="[^"]*\/sandbox\?bo=/);
      expect(html).not.toMatch(/href="[^"]*\/siege\?[^"]*unit=(440|280|1904|1907)(?:&amp;|&|")/);
      expect(html).toContain('data-tactics-card="castleDrop"');
      expect(html).toContain('data-tactics-card="wallBreach"');
      expect(html).toContain('data-tactics-card="relicControl"');
      expect(html).toContain('data-tactics-card="insideBoom"');
      expect(html).toContain('data-tactics-card="backForestCut"');
    }
  });
});
