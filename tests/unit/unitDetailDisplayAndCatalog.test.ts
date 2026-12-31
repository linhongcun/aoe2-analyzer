/**
 * Consolidated unit detail view/safety/return-provenance, picker ordering & filtering,
 * display formatting, Flemish Militia 1699, Winged Hussar, Spearman/Shu/Paladin aliases & P0 guards.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { civByEn, loadCore, loadTrees, type Core } from '../../src/data';
import { UNIT_ALIASES } from '../../src/data/aliases';
import { catalogAccuracyAssumesHit, catalogAccuracyFeedsExpectedHit } from '../../src/domain/accuracyBoundary';
import { emptyArmyCost, evaluateArmyCost } from '../../src/domain/armyCost';
import { formatAttackDelaySeconds } from '../../src/domain/attackDelayFormat';
import { ballisticsScope } from '../../src/domain/ballistics';
import { bonusExample, civBonuses } from '../../src/domain/civBonus';
import { civUniqueTechs } from '../../src/domain/civKit';
import { openingText } from '../../src/domain/civOpening';
import { searchRequirements } from '../../src/domain/civRequirements';
import { civStatus } from '../../src/domain/civStatus';
import { regionalUnitLines } from '../../src/domain/civUnits';
import { discountedCost } from '../../src/domain/costDiscount';
import { duel, fighterFrom, oneWay, unitHasNormalAttack } from '../../src/domain/duel';
import { buildFamilies, collapse, unitCount } from '../../src/domain/family';
import { calculateGarrisonHealing, DEFAULT_HEALING_CONFIG } from '../../src/domain/garrisonHealing';
import { formatHp } from '../../src/domain/hpFormat';
import { calculateProduction, DEFAULT_PRODUCTION } from '../../src/domain/production';
import { search, type SearchItem } from '../../src/domain/search';
import { buildFullSearchIndex } from './searchTestIndex';
import { makeSimContext, simulate, type SimContext } from '../../src/domain/simulator';
import { emptyTrainTotal, evaluateTrainTotal } from '../../src/domain/trainTotal';
import type { Trees } from '../../src/domain/types';
import {
  buildLegacyUnitSimRedirect,
  discountView,
  replaceUnitCiv,
  stripUnitRouteToBase,
  unitTypeLabel,
  upgradeNotes,
  withUnitTab,
} from '../../src/domain/unitDetailView';
import { filterUnitFamilies, unitMatches, unitQueryMatches } from '../../src/domain/unitFilters';
import {
  buildUnitPickerModel,
  cleanBuildingName,
  CORE_BUILDING_ORDER,
  isUnitEntryAvailable,
  resolveValidCiv,
  sliceUnitPickerRows,
  sortUnitFamilies,
  unitEntryMatchesQuery,
  unitEntryMatchesRole,
  unitEntryMatchKind,
  unitPickerEnterTarget,
} from '../../src/domain/unitOrder';
import { unitRoles } from '../../src/domain/unitRoles';
import { upgradeLine } from '../../src/domain/units';
import { civDisplayText, civOpeningDisplayText } from '../../src/features/civs/displayNames';
import { TECH_AKA } from '../../src/features/search/hooks';
import { formatKnightCaseValue } from '../../src/features/units/components/KnightResponseCase';
import { projectUnitDisplayAges, unitDisplayAge } from '../../src/features/units/displayAge';
import { coreSafeForUnitDetail, projectUnitForDetail, treesSafeForUnitDetail } from '../../src/features/units/unitDetailSafety';
import { resolveUnitForm } from '../../src/features/units/unitFormDetail';
import { CLASS_AKA } from '../../src/shared/ui/sim/SimPanel';
import { computeFixedPopoverLayout, resolveFixedPopoverSide } from '../../src/shared/ui/useFixedPopover';
import { fmtStat } from '../../src/shared/utils/simFormat';

let core: Core;
let trees: Trees;
let ctx: SimContext;

beforeAll(async () => {
  [core, trees] = await Promise.all([loadCore(), loadTrees()]);
  ctx = makeSimContext(core.techs, trees);
});

describe('Unit detail view, safety projection, return provenance & picker ordering (#895 / #1053 / #1280)', () => {
  it('validates detail view helpers, malformed data guards, sim return stack & picker sorting/filtering', () => {
    const pal = core.unitById[569]!;
    expect([
      unitTypeLabel(pal.type),
      withUnitTab('?civ=Franks', 'rank'),
      replaceUnitCiv('/unit/569', '?civ=Franks', 'Britons').search,
      stripUnitRouteToBase('/unit/569', '?civ=Franks&relics=2', 'Franks', false).search,
    ]).toEqual([
      '升级单位',
      expect.stringContaining('tab=rank'),
      expect.stringContaining('civ=Britons'),
      '?civ=Franks',
    ]);
    // 外部/历史 ?tab=sim 原始分段无损重定向矩阵（issue 2619）
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/bad,999999,67', '?tab=sim&relics=2')).toBe(
      '/simulator?u=569&civ=Franks&age=4&techs=bad,999999,67&relics=2',
    );
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/67%2C68', '?tab=sim')).toBe('/simulator?u=569&civ=Franks&age=4&techs=67,68');
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/67%ZZ,68', '?tab=sim')).toBe('/simulator?u=569&civ=Franks&age=4&techs=67%25ZZ,68');
    expect(buildLegacyUnitSimRedirect('/unit/569/Aztecs', '?civ=Franks&tab=sim')).toBe('/simulator?u=569&civ=Aztecs&techs=');
    expect(buildLegacyUnitSimRedirect('/unit/1740', '?tab=sim')).toBe('/simulator?u=1740&techs=');
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/67/team1', '?tab=sim')).toBe('/simulator?u=569&civ=Franks&age=4&techs=67');
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/', '?tab=sim')).toBe('/simulator?u=569&civ=Franks&age=4&techs=');
    expect(buildLegacyUnitSimRedirect('/unit/569/Franks/4/67', '')).toBeNull();
    expect(buildLegacyUnitSimRedirect('/building/82', '?tab=sim&civ=Franks')).toBeNull();
    const quote = discountedCost(pal, 'Franks', 4);
    expect(discountView('Franks', true, quote).kind).toBe('omit');
    expect(upgradeNotes(upgradeLine(pal, core.units, core.unitById), core.units).length).toBeGreaterThan(0);

    // Safety guards & form projection
    expect([coreSafeForUnitDetail(core), coreSafeForUnitDetail(null), treesSafeForUnitDetail(trees, ['Franks']), treesSafeForUnitDetail({}, ['Franks'])]).toEqual([
      true, false, true, false,
    ]);
    const proj = projectUnitForDetail(pal);
    expect(proj.unit.id).toBe(569);
    expect(resolveUnitForm(core, 569).rawTarget?.id).toBe(569);

    // Unit order, picker model, popover layout & query/role filters
    const famMap = buildFamilies(core.units, core.unitById);
    const collapsed = collapse(core.units, famMap);
    const sorted = sortUnitFamilies(collapsed, { civ: 'Franks' });
    expect([CORE_BUILDING_ORDER.length > 0, resolveValidCiv('Franks'), resolveValidCiv('BadCiv'), cleanBuildingName(' 马厩 ')]).toEqual([
      true, 'Franks', undefined, '马厩',
    ]);
    const palEntry = sorted.find((f) => f.u.id === 569 || f.elite?.id === 569)!;
    expect([
      isUnitEntryAvailable(palEntry, 'Franks'),
      unitEntryMatchesQuery(palEntry, '游侠'),
      unitEntryMatchKind(palEntry, '游侠'),
      unitEntryMatchesRole(palEntry, unitRoles(pal)[0] ?? ''),
    ]).toEqual([true, true, 'text', true]);
    const model = buildUnitPickerModel({ list: collapsed, civ: 'Franks', query: '游侠', role: '', onlyAvailable: false });
    expect(sliceUnitPickerRows(model.rows, 5).length).toBeGreaterThan(0);
    expect(unitPickerEnterTarget('游侠', '游侠', sorted, 0, sorted)?.id).toBe(569);
    expect(computeFixedPopoverLayout({ left: 20, top: 200, bottom: 244 }, 390, 844).placement).toBe('sheet');
    expect(computeFixedPopoverLayout({ left: 20, top: 900, bottom: 944 }, 1280, 800).offscreen).toBe(true);
    // 翻转方向单一真源：尊重 flipThreshold，不随面板内容实高变动而跳侧（issue 2721）
    expect([
      resolveFixedPopoverSide({ top: 500, bottom: 544 }, 900),
      computeFixedPopoverLayout({ left: 60, top: 500, bottom: 544 }, 1280, 900).placement,
      resolveFixedPopoverSide({ top: 620, bottom: 664 }, 900),
      computeFixedPopoverLayout({ left: 60, top: 620, bottom: 664 }, 1280, 900).placement,
      resolveFixedPopoverSide({ top: 430, bottom: 474 }, 720, { flipThreshold: 280, minComfortableHeight: 200 }),
      computeFixedPopoverLayout({ left: 60, top: 430, bottom: 474 }, 1280, 720, { flipThreshold: 280, minComfortableHeight: 200 }).placement,
    ]).toEqual(['bottom', 'bottom', 'top', 'top', 'top', 'top']);

    // unitFilters + Spearman Armenia Dark Age displayAge
    const sp = core.unitById[93]!;
    expect([unitDisplayAge(sp, ''), unitDisplayAge(sp, 'Armenians')]).toEqual([2, 1]);
    const projSp = projectUnitDisplayAges(core.units, 'Armenians');
    expect(projSp.find((u) => u.id === 93)!.age).toBe(1);
    expect(unitMatches(pal, { query: '', type: '', age: '4', dlc: '', civ: 'Franks', role: '' })).toBe(true);
    expect(unitQueryMatches(pal, '游侠')).toBe(true);
    expect(filterUnitFamilies(core.units, famMap, { query: '游侠', type: '', age: '4', dlc: '', civ: 'Franks', role: '' }).length).toBe(1);
  });
});

describe('Unit display formatting, special civ/unit regressions & P0 guards', () => {
  it('verifies Flemish Militia 1699, Winged Hussar, Shu/Paladin aliases, formatting & P0 combat/class invariants', () => {
    // Flemish Militia 1699 (Burgundians direct production/train-total/army-cost/garrison without tech 755)
    const prodCtx = { core, trees };
    const fmProd = calculateProduction(prodCtx, { ...DEFAULT_PRODUCTION, civ: 'Burgundians', age: 2, rows: [{ unit: 1699, building: 12, count: '1' }] });
    expect([fmProd.errors, fmProd.lines[0]?.seconds]).toEqual([[], 16]);
    const fmImp = calculateProduction(prodCtx, { ...DEFAULT_PRODUCTION, civ: 'Burgundians', age: 4, rows: [{ unit: 1699, building: 12, count: '1' }] });
    expect([fmImp.errors, fmImp.lines[0]?.seconds]).toEqual([[], 14]);
    expect(evaluateTrainTotal(prodCtx, { ...emptyTrainTotal('Burgundians', 3), rows: [{ unit: 1699, qty: '10' }] }).blocked).toEqual([]);
    const ac = evaluateArmyCost(prodCtx, { ...emptyArmyCost('Burgundians', '3'), rows: [{ unit: 1699, qty: '10' }] });
    expect(ac.trainingTotal.Food).toBeGreaterThan(0);
    expect(calculateGarrisonHealing(prodCtx, { ...DEFAULT_HEALING_CONFIG, civ: 'Burgundians', age: 3, buildingId: 12, unitId: 1699, entry: 'created' }).errors).toEqual([]);

    // Winged Hussar 1707 regional line & unit count
    expect(regionalUnitLines('Poles', core.units).some((l) => l.some((u) => u.id === 1707))).toBe(true);
    expect([civStatus(trees, 'Poles').u1707 !== undefined, unitCount(core.units, buildFamilies(core.units, core.unitById)) > 150]).toEqual([true, true]);

    // Shu display names, Paladin alias & search
    const shu = civByEn('Shu')!;
    expect(civDisplayText(shu.bon[0] ?? '', 'Shu', core).length).toBeGreaterThan(0);
    expect(civOpeningDisplayText(openingText(shu.op ?? '', core.units), 'Shu', core).length).toBeGreaterThan(0);
    expect(civUniqueTechs('Shu', core.techs).length).toBeGreaterThan(0);
    expect(UNIT_ALIASES[569]).toContain('圣骑士');
    expect(searchRequirements(core, '圣骑士', 'unit').map((r) => r.ref)).toEqual([{ kind: 'unit', id: 569 }]);
    const items: SearchItem[] = core.units.map((u) => ({
      kind: 'unit',
      id: String(u.id),
      zh: u.zh,
      en: u.en,
      href: `/unit/${u.id}`,
      sub: '',
      aliases: UNIT_ALIASES[u.id] ?? [],
    }));
    expect(search(items, '圣骑士')[0]?.id).toBe('569');
    expect(TECH_AKA[1452]).toContain('绞盘弩');

    // Formatting, accuracy/ballistics boundary & HP precision (Portuguese / Turks)
    expect([
      formatAttackDelaySeconds(0.5),
      formatAttackDelaySeconds(0),
      formatHp(186.744),
      formatHp(187.5),
      formatHp(192.001),
      fmtStat('hp', 187.5),
      formatKnightCaseValue(12),
      formatKnightCaseValue(null),
    ]).toEqual(['0.5', '0', '186.74', '187.50', '192', '187.50', '12', '暂无数据']);
    expect([
      catalogAccuracyAssumesHit(core.unitById[4]!),
      catalogAccuracyFeedsExpectedHit(core.unitById[4]!),
      ballisticsScope(4),
      unitHasNormalAttack(core.unitById[569]!),
    ]).toEqual([false, true, 'normal', true]);
    const portCiv = civByEn('Portuguese')!;
    const portBonuses = civBonuses(portCiv);
    expect(portBonuses.length).toBeGreaterThan(0);
    expect(bonusExample(portBonuses[0]!, core.units, core.buildings, undefined, core.techs)).toBeDefined();

    // P0 invariants: finite oneWay/duel & all unit attack/armor classes have Chinese labels (no 类别N)
    const f1 = fighterFrom(core.unitById[569]!, simulate(ctx, core.unitById[569]!, 'Franks', 4, new Set(), new Set()));
    const f2 = fighterFrom(core.unitById[359]!, simulate(ctx, core.unitById[359]!, 'Franks', 4, new Set(), new Set()));
    const ow = oneWay(f1, f2);
    expect(ow.dps === null || Number.isFinite(ow.dps)).toBe(true);
    expect(Number.isFinite(duel(f1, f2).duration)).toBe(true);
    expect(CLASS_AKA['冲击步兵']).toBeDefined();
    for (const u of core.units) {
      for (const [cls] of [...(u.atks ?? []), ...(u.armc ?? [])]) {
        expect(cls, `u=${u.id}`).not.toMatch(/^类别\d+$/);
      }
      expect(u.bz, `u=${u.id} bz`).not.toMatch(/\s/);
    }
    expect(cleanBuildingName('攻城\n武器厂')).toBe('攻城武器厂');
    expect(cleanBuildingName('靶场\n')).toBe('靶场');
    const fullIdx = buildFullSearchIndex();
    const unitSub = (id: number) => fullIdx.find((x) => x.kind === 'unit' && x.id === String(id))?.sub;
    expect(unitSub(280)).toBe('攻城武器厂');
    expect(unitSub(1811)).toBe('强化教堂');
    expect(unitSub(83)).toBe('城镇中心');
    expect(unitSub(4)).toBe('靶场');
    expect(unitSub(1010)).toBe('靶场 · 含精锐');
  });
});
