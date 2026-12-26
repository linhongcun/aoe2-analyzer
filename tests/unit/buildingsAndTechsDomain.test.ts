/**
 * Consolidated buildings, building civ rank, town center build times, gather/special income,
 * tech availability (#869 / #1527 / #277), detail/text/effects/prereq & generic age-auto markers domain tests
 * (#38 / #277 / #358 / #798 / #800 / #816 / #852 / #869 / #902 / #904 / #910 / #922 / #1293 / #1329 / #1393 / #1408 / #1448 / #1527 / #1583).
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { auditSources, checkRepo, contractErrors, displayForbiddenArea, questionFileErrors } from '../../scripts/check-tech-availability.mjs';
import { civs, loadTrees } from '../../src/data';
import { ARMY_RESEARCH } from '../../src/data/armyResearch';
import { buildOrders } from '../../src/data/buildOrders';
import { CORE } from '../../src/data/core';
import { ECO } from '../../src/data/eco';
import { GARRISON_HOST_IDS } from '../../src/data/garrisonHosts';
import { effectParts, techAffects } from '../../src/domain/affects';
import { armyResearchChoices, emptyArmyCost } from '../../src/domain/armyCost';
import {
  buildingAge,
  disabledTechSet,
  earlyEcoGatherTechAge,
  hasLitTreeNode,
  isCivTechEnabled,
  litTreeIds,
  treeNodeEarliestAge,
} from '../../src/domain/availabilityAge';
import { bonusTechs, bonusUsage } from '../../src/domain/bonusUsage';
import { simulateBuild, type EcoData, type UpgradeData } from '../../src/domain/buildSim';
import { RESOURCE_HANDLERS } from '../../src/domain/buildSimCoverage';
import { RESOURCE_APPLICATIONS } from '../../src/domain/buildSimEffects';
import { APPLICATION_RULES } from '../../src/domain/buildSimMechanisms';
import {
  constructionTownCenterBuildTime,
  openingTownCenterBuildTime,
  townCenterBuildTimeNote,
  townCenterBuildTimes,
} from '../../src/domain/buildTimeFacts';
import {
  buildBuildingCivRank,
  buildBuildingRankConstructionHref,
  buildBuildingRankGarrisonHref,
  buildBuildingRankSimHref,
  BUILDING_RANK_COL_META_BY_KEY,
  buildingRankCategory,
  filterBuildingCivRankRows,
  formatBuildingRankMetric,
  isBuildingRankBestCell,
  quantizeBuildingRankMetric,
  sortBuildingCivRankRows,
  supportsBuildingCivRank,
} from '../../src/domain/buildingCivRank';
import { buildingSimTechs, simulateBuilding } from '../../src/domain/buildingSim';
import { civBonuses } from '../../src/domain/civBonus';
import { civStatus } from '../../src/domain/civStatus';
import { calculateConstruction, constructionBuildingAge, constructionBuildings, DEFAULT_CONSTRUCTION } from '../../src/domain/construction';
import { DAT } from '../../src/domain/datEffects';
import { ageAutoGenericFx, BONUS_SRC, CIV_BONUSES, conditionalGenericFx, GENERIC_FX, matchingGenericFx } from '../../src/domain/effects';
import { buildFamilies } from '../../src/domain/family';
import { GARRISON_TECH_DATA } from '../../src/domain/garrisonTechs';
import { effectiveGatherRate, tripTime } from '../../src/domain/gatherRate';
import { SIM_NOTE_LIST, SIM_NOTES } from '../../src/domain/mechanismNotes';
import { applyEffectValue, applyMod, pushMod } from '../../src/domain/numericEffects';
import { toggleSelected } from '../../src/domain/prereq';
import { productionTechAge, productionTechs } from '../../src/domain/production';
import { hasGatherAttrEffect } from '../../src/domain/realCost';
import { applyEffects, baseStats, makeSimContext, simTechs, simulate, type SimContext } from '../../src/domain/simulator';
import { SPECIAL_INCOME, SPECIAL_INCOME_EXCEPTIONS, specialIncomeErrors } from '../../src/domain/specialIncome';
import { AVAILABILITY_CHECK_LIMITS, AVAILABILITY_EXCEPTIONS, TECH_AVAILABILITY } from '../../src/domain/techAvailability';
import {
  applyTechCivFilter,
  effectClause,
  effectSummary,
  listedGroupCount,
  techEffectEntries,
  techTypeMark,
  thumbRingSourceSentence,
} from '../../src/domain/techDetailView';
import type { Trees } from '../../src/domain/types';
import { filterTechList, techQueryMatches } from '../../src/features/techs/components/techQuery';

let trees: Trees;
let simCtx: SimContext;

beforeAll(async () => {
  trees = await loadTrees();
  simCtx = makeSimContext(CORE.techs, trees);
});

const ALL_Q = ['civStatus', 'techAvailable', 'productionTechs', 'simTechs'] as const;
const ARMENIAN_567 = 'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Armenians:567=3';
const KHITANS_474 = 'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Khitans:474=3';
const BOHEMIANS_47 = 'age-map:src/domain/availabilityAge.ts:EARLY_MILITARY_TECH_AGES:Bohemians:47=3';
const JURCHENS_377 = 'age-map:src/domain/availabilityAge.ts:EARLY_MILITARY_TECH_AGES:Jurchens:377=3';
const PERSIANS_436 = 'age-map:src/domain/availabilityAge.ts:EARLY_MILITARY_TECH_AGES:Persians:436=3';
const BURGUNDIANS_ECO = 'civ-age:src/domain/availabilityAge.ts:earlyEcoGatherTechAge:Burgundians:max(literal:1,age-1):plain';
const DISPLAY_SPEAR = 'display-age:src/domain/availabilityAge.ts:displayUnitAge:SPEARMAN_UNIT_ID:Armenians=1:other=2';
const SPEAR_FLOOR = 'unit-civ:src/domain/availabilityAge.ts:trainingUnitAge:SPEARMAN_UNIT_ID:Armenians=1:other=2';
const SPEAR_ARM = 'civ-age:src/domain/availabilityAge.ts:trainingUnitAge:Armenians:literal:1:plain';
const KNOWN_SITES = [
  BOHEMIANS_47,
  JURCHENS_377,
  PERSIANS_436,
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Armenians:358=2',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Armenians:359=3',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Armenians:473=3',
  ARMENIAN_567,
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Armenians:77=2',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Bohemians:5=3',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Burgundians:283=3',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Cumans:1258=2',
  'age-map:src/domain/availabilityAge.ts:EARLY_UNIT_AGES:Cumans:422=3',
  KHITANS_474,
  BURGUNDIANS_ECO,
  SPEAR_ARM,
  DISPLAY_SPEAR,
  SPEAR_FLOOR,
];
const PROTO_KEYS = ['constructor', 'toString', '__proto__', 'hasOwnProperty'] as const;

describe('Building civ rank, TC build times, gather rates & special income (#38 / #358 / #798 / #816 / #910 / #1393)', () => {
  it('audits supported buildings in buildingCivRank and validates TC build time, gather rate & special income contracts', () => {
    const bCtx = { core: CORE, trees, simCtx };
    const eligible = CORE.buildings.filter((b) => supportsBuildingCivRank(b));
    expect(eligible.length).toBeGreaterThan(20);
    for (const b of eligible.slice(0, 12)) {
      const res = buildBuildingCivRank(bCtx, b, 4);
      expect(res.rows.length, `b=${b.id}`).toBeGreaterThanOrEqual(2);
      const sorted = sortBuildingCivRankRows(res.rows, 'hp', 'desc');
      expect(sorted[0]!.hp).toBeGreaterThanOrEqual(sorted[sorted.length - 1]!.hp);
    }

    // Castle (82) exact category, best-cell, quantized/formatted metric, links & garrison host
    const castle = CORE.buildingById[82]!;
    const cRes = buildBuildingCivRank(bCtx, castle, 4);
    const byz = cRes.rows.find((r) => r.civ === 'Byzantines')!;
    const bestHp = sortBuildingCivRankRows(cRes.rows, 'hp', 'desc')[0]!.hp;
    const byzHpRounded = Math.round(byz.hp * 100) / 100;
    expect([
      buildingRankCategory(castle),
      isBuildingRankBestCell(cRes, 'hp', bestHp),
      filterBuildingCivRankRows(cRes.rows, '拜占庭', castle, 4).rows.length,
      quantizeBuildingRankMetric('hp', byz.hp),
      formatBuildingRankMetric('hp', byz.hp),
      Object.keys(BUILDING_RANK_COL_META_BY_KEY).length > 0,
      GARRISON_HOST_IDS.includes(82),
    ]).toEqual(['A', true, 1, byzHpRounded, String(byzHpRounded), true, true]);
    expect([
      buildBuildingRankSimHref(82, byz, 4),
      buildBuildingRankConstructionHref({ core: CORE, trees }, 82, byz, 4),
      buildBuildingRankGarrisonHref(82, byz, 4),
    ]).toEqual([expect.stringContaining('/building/82'), expect.stringContaining('/construction'), expect.stringContaining('tab=garrison')]);

    // Town center build times (exact 100s eco vs 150s .dat construction), gather rate & special income
    expect([openingTownCenterBuildTime(), constructionTownCenterBuildTime(), townCenterBuildTimes(), townCenterBuildTimeNote()]).toEqual([
      100,
      150,
      { opening: 100, construction: 150 },
      '按游戏里实际建造城镇中心的 150 秒计算，和其他页面里的 100 秒不是同一个口径。',
    ]);
    expect(tripTime({ carry: 10, workRate: 0.4, walkTiles: 3, speed: 0.8 })).toBeCloseTo(32.5, 6);
    expect(effectiveGatherRate({ carry: 10, workRate: 0.4, walkTiles: 3, speed: 0.8 })).toBeCloseTo(10 / 32.5, 6);
    expect(specialIncomeErrors()).toEqual([]);
    expect([
      SPECIAL_INCOME.length > 0,
      Object.keys(SPECIAL_INCOME_EXCEPTIONS).length > 0,
      Object.keys(RESOURCE_APPLICATIONS).length > 0,
      Object.keys(RESOURCE_HANDLERS).length > 0,
      APPLICATION_RULES.length > 0,
    ]).toEqual([true, true, true, true, true]);

    // Frank Mill (#358) & build order age-up prerequisite guardrail
    const fr = civs.find((c) => c.en === 'Franks')!;
    const frBonuses = civBonuses(fr);
    const frEco = frBonuses.find((b) => b.src === 'eco')!;
    expect(bonusUsage(frEco).length).toBeGreaterThan(0);
    const ups = Object.fromEntries(CORE.units.filter((u) => u.up).map((u) => [u.id, u.up])) as UpgradeData;
    for (const bo of buildOrders.slice(0, 5)) {
      const sim = simulateBuild(bo, 'Franks', ECO as unknown as EcoData, ups);
      expect(sim.steps.length, bo.id).toBeGreaterThan(0);
    }
  });
});

describe('#869 Four-way tech availability boundary audit & fail-closed guards', () => {
  it('enforces all 17 declared exception sites, 4 separate questions & all synthetic fail-closed rules', () => {
    const repo = checkRepo();
    expect(repo.errors).toEqual([]);
    expect(repo.sites.map((s) => s.key)).toEqual(KNOWN_SITES);
    expect(AVAILABILITY_EXCEPTIONS.map((item) => item.site).sort()).toEqual(KNOWN_SITES);
    const bySite = new Map(AVAILABILITY_EXCEPTIONS.map((item) => [item.site, item]));
    expect(bySite.get(BURGUNDIANS_ECO)).toMatchObject({ role: 'tech-age', differs: ['civStatus', 'techAvailable', 'simTechs'] });
    for (const key of [BOHEMIANS_47, JURCHENS_377, PERSIANS_436]) {
      expect(bySite.get(key)).toMatchObject({ role: 'tech-age', differs: ['civStatus', 'simTechs'] });
      expect(repo.sites.find((s) => s.key === key)?.usedBy).toEqual(['techAvailable', 'productionTechs']);
    }
    expect(bySite.get(DISPLAY_SPEAR)).toMatchObject({ role: 'display-only', differs: ALL_Q });
    expect([bySite.get(SPEAR_FLOOR)?.role, bySite.get(SPEAR_ARM)?.role]).toEqual(['unit-age', 'tech-age']);
    expect([bySite.get(ARMENIAN_567)?.differs, bySite.get(KHITANS_474)?.differs]).toEqual([ALL_Q, ALL_Q]);
    expect(repo.sites.find((s) => s.key === BURGUNDIANS_ECO)?.usedBy).toEqual(['productionTechs']);
    expect(repo.sites.find((s) => s.kind === 'display-age')?.usedBy).toEqual([]);
    expect(repo.sites.filter((s) => ['civStatus', 'techAvailable', 'simTechs'].includes(s.owner))).toEqual([]);
    expect(Object.keys(TECH_AVAILABILITY)).toEqual(ALL_Q);
    expect(new Set(Object.values(TECH_AVAILABILITY).map((item) => item.asks)).size).toBe(4);
    expect([
      TECH_AVAILABILITY.civStatus.consumer,
      TECH_AVAILABILITY.techAvailable.consumer,
      TECH_AVAILABILITY.productionTechs.consumer,
      TECH_AVAILABILITY.simTechs.consumer,
    ]).toEqual([
      'src/features/tree/logic/layout.ts',
      'tests/unit/availabilityAgeDomain.test.ts',
      'src/features/production/Production.tsx',
      'src/features/simulator/components/SimulatorWorkbench.tsx',
    ]);
    for (const phrase of ['不能拦一切任意新代码', '全科技', '不比较四套', '新建文件', '字面量']) expect(AVAILABILITY_CHECK_LIMITS).toContain(phrase);

    // 1) Undeclared hardcoded age / incomplete differs / imported table / stale declaration
    const prodSrc = `export function productionTechAge(t: { id: number; age: number }, civ: string) { if (civ === 'Franks' && t.id === 22) return 1; return t.age; }\n`;
    const prodKey = 'civ-age:src/domain/production.ts:productionTechAge:Franks:literal:1:id===22';
    const undecl = auditSources(
      [{ name: 'src/domain/production.ts', text: prodSrc }],
      [{ site: 'Franks', role: 'tech-age', differs: ['civStatus', 'techAvailable', 'simTechs'], because: '仅文明名' }],
    );
    expect(undecl.errors.some((e: string) => e.includes(`缺声明：${prodKey}`))).toBe(true);
    expect(undecl.errors.some((e: string) => e.includes('声明没有对应的手写例外：Franks'))).toBe(true);
    const shortDiff = auditSources(
      [{ name: 'src/domain/production.ts', text: prodSrc }],
      [{ site: prodKey, role: 'tech-age', differs: ['civStatus'], because: '漏写差异' }],
    );
    expect(shortDiff.errors.some((e: string) => e.includes('differs 必须是 civStatus、techAvailable、simTechs'))).toBe(true);

    const impMap = auditSources(
      [
        {
          name: 'src/domain/production.ts',
          text: `import { FRANK_AGES } from './frankAges';\nexport function productionTechAge(t: { id: number; age: number }, civ: string) { if (civ === 'Franks') return FRANK_AGES.Franks[22]; return t.age; }\n`,
        },
        { name: 'src/domain/frankAges.ts', text: 'export const FRANK_AGES = { Franks: { 22: 1 } };\n' },
      ],
      [],
    );
    expect(impMap.sites.map((s) => s.key)).toEqual(['age-map:src/domain/frankAges.ts:FRANK_AGES:Franks:22=1']);
    expect(impMap.errors.some((e: string) => e.includes('缺声明：age-map:src/domain/frankAges.ts:FRANK_AGES:Franks:22=1'))).toBe(true);

    const stale = auditSources(
      [{ name: 'src/domain/production.ts', text: 'export function productionTechAge(t: { age: number }, civ: string) { void civ; return t.age; }\n' }],
      [{ site: prodKey, role: 'tech-age', differs: ['civStatus', 'techAvailable', 'simTechs'], because: '过期声明' }],
    );
    expect(stale.errors).toContain(`声明没有对应的手写例外：${prodKey}`);

    // 2) contractErrors rejects non-literal/function-generated exception lists
    const cErrs = contractErrors(`
      const ALL = ['civStatus', 'techAvailable', 'productionTechs', 'simTechs'];
      export const AVAILABILITY_CHECK_LIMITS = '不能拦一切任意新代码 全科技 不比较四套 新建文件 字面量';
      export const TECH_AVAILABILITY = {};
      function row(civ: string) { return { site: civ, role: 'unit-age', differs: ALL, because: 'fn' }; }
      export const AVAILABILITY_EXCEPTIONS = [row('Franks'), { site: 'x', role: 'unit-age', differs: ALL, because: 'ref' }];
    `);
    expect(cErrs.some((e: string) => e.includes('对象字面量')) && cErrs.some((e: string) => e.includes('字面量'))).toBe(true);

    // 3) Display-age leak into production/cost + displayForbiddenArea positive & negative
    const leakProd = auditSources([{ name: 'src/domain/production.ts', text: "import { displayUnitAge } from './availabilityAge';\nexport const age = displayUnitAge(93, 1, 'Franks');\n" }], []);
    expect(leakProd.errors.some((e: string) => e.includes('displayUnitAge') && e.includes('生产'))).toBe(true);
    const leakCost = auditSources([{ name: 'src/domain/costPolicy.ts', text: "import { unitDisplayAge } from '../features/units/displayAge';\nvoid unitDisplayAge;\n" }], []);
    expect(leakCost.errors.some((e: string) => e.includes('unitDisplayAge') && e.includes('费用'))).toBe(true);
    expect([
      displayForbiddenArea('src/domain/duel.ts'),
      displayForbiddenArea('src/domain/buildSim.ts'),
      displayForbiddenArea('src/features/production/Production.tsx'),
      displayForbiddenArea('src/features/units/displayAge.ts'),
      displayForbiddenArea('src/features/home/Home.tsx'),
    ]).toEqual(['战斗', '开局模拟', '生产', null, null]);

    // 4) Merging into isAvailable or cross-calling another question fails
    const merged = auditSources([{ name: 'src/domain/unitAvailability.ts', text: "export function isAvailable() { return true; }\nexport function techAvailable() { return isAvailable(); }\n" }], []);
    expect(merged.errors.some((e: string) => e.includes('isAvailable'))).toBe(true);
    const crossed = auditSources([{ name: 'src/domain/unitAvailability.ts', text: 'export function techAvailable() { return productionTechs(); }\n' }], []);
    expect(crossed.errors.some((e: string) => e.includes('调用了 productionTechs'))).toBe(true);

    // 5) Dropping displayUnitAge branch fails; equivalent if/return passes; age change requires new key
    const avSrc = readFileSync('src/domain/availabilityAge.ts', 'utf8');
    const stripped = avSrc.replace("return id === SPEARMAN_UNIT_ID ? (civ === 'Armenians' ? 1 : 2) : catalogAge;", 'return catalogAge;');
    expect(stripped).not.toBe(avSrc);
    expect(auditSources([{ name: 'src/domain/availabilityAge.ts', text: stripped }], []).errors.some((e: string) => e.includes('displayUnitAge') && e.includes('没有扫到嵌套三元或等价 if/return'))).toBe(true);
    const dispDecl = { site: DISPLAY_SPEAR, role: 'display-only', differs: ALL_Q, because: '长矛兵展示时代仍是亚美尼亚 1、其他文明 2，属于等价改写。' };
    expect(auditSources([{ name: 'src/domain/availabilityAge.ts', text: "export function displayUnitAge(id: number, catalogAge: number, civ = ''): number { if (id !== SPEARMAN_UNIT_ID) return catalogAge; return civ === 'Armenians' ? 1 : 2; }\n" }], [dispDecl]).errors).toEqual([]);
    const changedDisp = auditSources([{ name: 'src/domain/availabilityAge.ts', text: "export function displayUnitAge(id: number, catalogAge: number, civ = ''): number { if (id === SPEARMAN_UNIT_ID) { if (civ === 'Armenians') return 3; return 2; } return catalogAge; }\n" }], [dispDecl]);
    expect(changedDisp.errors.some((e: string) => e.includes(`缺声明：${DISPLAY_SPEAR.replace('Armenians=1', 'Armenians=3')}`))).toBe(true);

    // 6) questionFileErrors requires value import (comment mention rejected) + #1527 helper usedBy propagation
    const qShared = [
      { id: 'civStatus', asks: '格子点亮', definedIn: 'src/domain/civStatus.ts', exportName: 'civStatus', consumer: 'src/features/shared.ts' },
      { id: 'simTechs', asks: '效果规则', definedIn: 'src/domain/simulator.ts', exportName: 'simTechs', consumer: 'src/features/shared.ts' },
    ];
    expect(questionFileErrors(qShared, [{ name: 'src/features/shared.ts', text: "import { civStatus } from '../domain/civStatus';\nimport { simTechs } from '../domain/simulator';\nvoid civStatus;\nvoid simTechs;\n" }])).toEqual([]);
    expect(questionFileErrors(qShared, [{ name: 'src/features/shared.ts', text: '// civStatus\n// simTechs\nexport const n = 1;\n' }]).some((e: string) => e.includes('没有以值导入'))).toBe(true);

    const helperEntries = [
      {
        name: 'src/domain/availabilityAge.ts',
        text: "export const EARLY_CUSTOM = { Franks: { 22: 1 } };\nexport function customHelper(civ: string, id: number, age: number) { return EARLY_CUSTOM[civ]?.[id] ?? age; }\nexport function earlyGather(t: { age: number }, civ: string, ok: boolean) { if (civ === 'Burgundians' && ok) return Math.max(1, t.age - 1); return t.age; }\n",
      },
      {
        name: 'src/domain/production.ts',
        text: "import { customHelper as customAge, earlyGather } from './availabilityAge';\nexport function productionTechAge(t: { id: number; age: number }, civ: string) { if (t.id === 202) return earlyGather(t, civ, true); return customAge(civ, t.id, t.age); }\n",
      },
      {
        name: 'src/domain/unitAvailability.ts',
        text: "import { customHelper } from './availabilityAge';\nexport function techAvailable(civ: string, id: number, age: number) { return customHelper(civ, id, age) <= age; }\n",
      },
    ];
    const hMapKey = 'age-map:src/domain/availabilityAge.ts:EARLY_CUSTOM:Franks:22=1';
    const hFnKey = 'civ-age:src/domain/availabilityAge.ts:earlyGather:Burgundians:max(literal:1,age-1):plain';
    const hValid = auditSources(helperEntries, [
      { site: hMapKey, role: 'tech-age', differs: ['civStatus', 'simTechs'], because: '经 customHelper 供 techAvailable 与 productionTechs 共用。' },
      { site: hFnKey, role: 'tech-age', differs: ['civStatus', 'techAvailable', 'simTechs'], because: '经 earlyGather 仅由 productionTechAge 使用。' },
    ]);
    expect(hValid.errors).toEqual([]);
    expect([hValid.sites.find((s) => s.key === hMapKey)?.usedBy, hValid.sites.find((s) => s.key === hFnKey)?.usedBy]).toEqual([['techAvailable', 'productionTechs'], ['productionTechs']]);
    const hBad = auditSources(helperEntries, [
      { site: hMapKey, role: 'tech-age', differs: ALL_Q, because: '错误把已传播的辅助函数表写成四套全不含。' },
      { site: hFnKey, role: 'tech-age', differs: ALL_Q, because: '错误把已传播的辅助函数分支写成四套全不含。' },
    ]);
    expect(hBad.errors.some((e: string) => e.includes(hMapKey) && e.includes('differs 必须是 civStatus、simTechs'))).toBe(true);
  });
});

describe('#1527 / #277 Full 56-civ availability primitives & prototype-pollution guard', () => {
  it('reconciles 56-civ buildingAge, earlyEcoGatherTechAge (Burgundians 11 vs 5), disabledTechSet & litTreeIds with zero drift', () => {
    expect(civs).toHaveLength(56);
    const workshop = CORE.buildingById[49]!;
    expect([buildingAge(workshop, 'Cumans', trees), constructionBuildingAge(workshop, 'Cumans', trees)]).toEqual([2, 2]);
    expect(constructionBuildings({ core: CORE, trees }, { civ: 'Cumans', age: 2 }).some((b) => b.id === 49)).toBe(true);
    expect(calculateConstruction({ core: CORE, trees }, { ...DEFAULT_CONSTRUCTION, civ: 'Cumans', age: 2, buildingId: 49 }).errors).toEqual([]);

    // Prototype keys never match civ trees, disabled sets, or early eco age
    for (const key of PROTO_KEYS) {
      expect([
        buildingAge(workshop, key, trees),
        earlyEcoGatherTechAge({ age: 2 }, key, true),
        treeNodeEarliestAge(trees, key, 't', 47),
        hasLitTreeNode(trees, key, 't', 47),
        litTreeIds(trees, key, 't').size,
        disabledTechSet(GARRISON_TECH_DATA.civs, key).size,
      ]).toEqual([workshop.age, 2, Infinity, false, 0, 0]);
    }

    // All 56 civs x all buildings buildingAge invariance (only Cumans/49 overrides to age 2)
    let bldChecked = 0;
    for (const b of CORE.buildings) {
      for (const civ of b.civs) {
        if (civ === 'Cumans' && b.id === 49) continue;
        expect(buildingAge(b, civ, trees), `${civ}/${b.id}`).toBe(b.age);
        bldChecked++;
      }
    }
    expect(bldChecked).toBeGreaterThan(1000);

    // All 56 civs eco gather vs non-gather early age parity with trees.json (Burgundians 11 gather vs 5 non-gather)
    const gatherMismatches: string[] = [];
    const burgGather: number[] = [];
    const burgNonGather: number[] = [];
    const nonBurgEarly: string[] = [];
    let gatherPairs = 0;
    for (const c of civs) {
      const lit = litTreeIds(trees, c.en, 't');
      for (const [idStr, ecoEntry] of Object.entries(ECO.ecoTechs)) {
        const tid = Number(idStr);
        const tech = CORE.techById[tid];
        if (!tech || !lit.has(tid)) continue;
        const rowAge = treeNodeEarliestAge(trees, c.en, 't', tid);
        expect(Number.isFinite(rowAge), `${c.en} t${tid}`).toBe(true);
        if (hasGatherAttrEffect(ecoEntry.effects)) {
          gatherPairs++;
          if (earlyEcoGatherTechAge(tech, c.en, true) !== rowAge || productionTechAge(tech, c.en) !== rowAge) {
            gatherMismatches.push(`${c.en}:${tid}`);
          }
          if (c.en === 'Burgundians' && rowAge !== tech.age) burgGather.push(tid);
        } else {
          expect(earlyEcoGatherTechAge(tech, c.en, false), `${c.en} t${tid}`).toBe(tech.age);
          if (c.en === 'Burgundians' && rowAge !== tech.age) burgNonGather.push(tid);
        }
        if (c.en !== 'Burgundians' && rowAge !== tech.age) nonBurgEarly.push(`${c.en}:${tid}=${rowAge}`);
      }
    }
    expect(gatherPairs).toBeGreaterThan(500);
    expect([gatherMismatches, nonBurgEarly, earlyEcoGatherTechAge({ age: 1 }, 'Burgundians', true)]).toEqual([[], [], 1]);
    expect(burgGather.sort((a, b) => a - b)).toEqual([13, 14, 55, 182, 202, 203, 213, 221, 249, 278, 279]);
    expect(burgNonGather.sort((a, b) => a - b)).toEqual([12, 15, 48, 65, 906]);

    // All 56 civs garrison_techs vs army_research disabled parity + litTreeIds / hasLitTreeNode / isCivTechEnabled vs civStatus
    const garrisonTechIds = Object.keys(GARRISON_TECH_DATA.techs).map(Number);
    expect(garrisonTechIds.length).toBeGreaterThan(0);
    for (const c of civs) {
      const gtDis = disabledTechSet(GARRISON_TECH_DATA.civs, c.en);
      const arDis = disabledTechSet(ARMY_RESEARCH.civs, c.en);
      for (const tid of garrisonTechIds) expect(gtDis.has(tid), `${c.en} t${tid}`).toBe(arDis.has(tid));
      const status = civStatus(trees, c.en);
      const lit = litTreeIds(trees, c.en, 't');
      for (const tech of CORE.techs) {
        const expectedLit = status['t' + tech.id] === 1;
        expect(lit.has(tech.id), `${c.en} lit t${tech.id}`).toBe(expectedLit);
        expect(hasLitTreeNode(trees, c.en, 't', tech.id), `${c.en} node t${tech.id}`).toBe(expectedLit);
        expect(isCivTechEnabled(tech, c.en, status, gtDis), `${c.en} enabled t${tech.id}`).toBe(
          tech.civs.includes(c.en) && expectedLit && !gtDis.has(tech.id),
        );
      }
    }
  });
});

describe('Tech detail views, effects, numeric ops & generic markers (#800 / #852 / #902 / #904 / #922 / #1293 / #1329 / #1408 / #1583)', () => {
  it('verifies Thumb Ring views, civ filter, prereq chains, numeric ops, building sim & generic age-auto markers', () => {
    const fam = buildFamilies(CORE.units, CORE.unitById);
    const thumbRing = CORE.techById[437]!;
    const trEntries = techEffectEntries(thumbRing, CORE.units, CORE.buildings);
    const trParts = effectParts([{ s: 'acc', v: 100, op: 'set' }]);
    expect([
      techTypeMark(thumbRing.type).label.length > 0,
      trEntries.length > 0,
      listedGroupCount(trEntries, CORE.units, CORE.unitById, fam) > 0,
      thumbRingSourceSentence(188329).includes('188329'),
      effectClause(trParts).includes('100'),
      effectSummary(trParts).includes('100'),
    ]).toEqual([true, true, true, true, true, true]);
    expect(techAffects(thumbRing, CORE.units, CORE.buildings).length).toBeGreaterThan(0);

    // applyTechCivFilter: Franks lacks Thumb Ring (unavailable), Saracens has Thumb Ring (filtered entries > 0)
    const frFilter = applyTechCivFilter('Franks', thumbRing.civs, civs.map((c) => c.en), trEntries, civStatus(trees, 'Franks'));
    const sarFilter = applyTechCivFilter('Saracens', thumbRing.civs, civs.map((c) => c.en), trEntries, civStatus(trees, 'Saracens'));
    expect([frFilter.kind, frFilter.entries.length, sarFilter.kind, sarFilter.entries.length > 0]).toEqual(['unavailable', 0, 'narrowed', true]);
    expect(techQueryMatches(thumbRing, thumbRing.zh)).toBe(true);
    expect(filterTechList(CORE.techs, { query: thumbRing.zh, type: '', age: '', building: '', release: '' }).map((t) => t.id)).toContain(437);

    // Prereq toggle chain (Fletching 199 -> Bodkin 200 -> Bracer 201)
    const added = toggleSelected(201, new Set(), CORE.techById, { available: new Set([199, 200, 201]), cascadeChain: true });
    expect([...added].sort((a, b) => a - b)).toEqual([199, 200, 201]);
    expect([...toggleSelected(199, added, CORE.techById, { available: new Set([199, 200, 201]), cascadeChain: true })]).toEqual([]);

    // Numeric effects (#852), mechanism notes (#800), generic markers (#1583), Trebuchet (#1293), Chinese demo dead tech (#1408)
    expect([applyEffectValue(10, 'add', 5), applyEffectValue(10, 'mul', 1.2), applyEffectValue(10, 'set', 7)]).toEqual([15, 12, 7]);
    expect(applyMod(10, pushMod(pushMod(undefined, 'mul', 1.5), 'add', 2))).toBe(17);
    const bs = baseStats(CORE.unitById[4]!);
    applyEffects(bs, [{ s: 'hp', v: 10 }]);
    expect(bs.hp).toBe(CORE.unitById[4]!.hp + 10);
    expect([SIM_NOTE_LIST.length > 0, Object.keys(SIM_NOTES).length > 0]).toEqual([true, true]);
    const scout = CORE.unitById[448]!;
    const autoFx = ageAutoGenericFx(scout, false, 2);
    expect([
      GENERIC_FX.length > 0,
      autoFx.length,
      conditionalGenericFx(scout, false, 2, () => false).length,
      matchingGenericFx(scout, false, 2, () => false).flatMap((g) => g.fx).length,
    ]).toEqual([true, 3, 0, 3]);
    const castleTechs = buildingSimTechs(simCtx, CORE.buildingById[82]!, 'Britons');
    expect(simulateBuilding(simCtx, CORE.buildingById[82]!, 'Britons', 4, new Set(castleTechs.map((t) => t.t.id))).rng).toBeGreaterThan(8);
    expect([Object.keys(DAT.techs).length > 0, CORE.techById[377]?.en]).toEqual([true, 'Siege Engineers']);
    expect(armyResearchChoices({ core: CORE, trees }, emptyArmyCost('Franks', '4')).length).toBeGreaterThan(0);
    expect(productionTechs({ core: CORE, trees }, { civ: 'Franks', age: 4 }).length).toBeGreaterThan(0);
    expect([civStatus(trees, 'Chinese').t429 === undefined, Object.keys(CIV_BONUSES).length > 0, Object.keys(BONUS_SRC).length > 0]).toEqual([true, true, true]);
    const chEco = civBonuses(civs.find((c) => c.en === 'Chinese')!).find((b) => b.src === 'eco')!;
    expect(bonusTechs(chEco).techs.length).toBeGreaterThan(0);
    expect(simTechs(simCtx, CORE.unitById[4]!, 'Britons').length).toBeGreaterThan(0);
    expect(simulate(simCtx, CORE.unitById[4]!, 'Britons', 4, new Set(), new Set()).rng).toBeGreaterThan(CORE.unitById[4]!.rng);
  });
});
