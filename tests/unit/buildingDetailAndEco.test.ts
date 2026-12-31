import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import ecoRaw from '../../data/game/eco.json';
import effectsRaw from '../../data/game/effects.json';
import dataSources from '../../data/sources/data_sources.json';
import { civByEn, loadCore, loadTrees } from '../../src/data';
import { CORE } from '../../src/data/core';
import eco from '../../src/data/raw/eco';
import {
  applyCatalogView,
  buildingCiv,
  buildingConstructionEntry,
  buildingHasAttack,
  buildingHealingEntry,
  buildingIdentityMark,
  buildingSurface,
  CATALOG_UNIQUE_COLLAPSE_THRESHOLD,
  catalogGroup,
  catalogQueryMatch,
  patchBuildingSearch,
  productionEntries,
  rowMembership,
  unitRowAvailability,
} from '../../src/domain/buildingDetailView';
import { isUniqueBuilding } from '../../src/domain/buildings';
import { ageReqOk, type EcoData } from '../../src/domain/buildSim';
import { decodeConstruction } from '../../src/domain/construction';
import { DAT, ecoText } from '../../src/domain/datEffects';
import { DLCS } from '../../src/domain/dlc';
import { buildFamilies } from '../../src/domain/family';
import { GENERAL_GARRISON_DATA } from '../../src/domain/garrisonGeneral';
import { GARRISON_HEALING_DATA, hasGarrisonHealing } from '../../src/domain/garrisonHealingData';
import { trainingAtBuilding } from '../../src/domain/unitTrainingSites';
import { buildingArmourTable } from '../../src/features/buildings/buildingArmours';
import { BuildingArmourDetails } from '../../src/features/buildings/components/BuildingArmourDetails';
import { BuildingCatalog } from '../../src/features/buildings/components/BuildingCatalog';
import { FoodAmount } from '../../src/features/buildings/components/FoodAmount';
import { RepairCosts } from '../../src/features/buildings/components/RepairCosts';
import { evaluateFarmFood, fishTrapFoodAmount } from '../../src/features/buildings/foodAmount';
import { buildingQueryMatches, filterBuildings, type BuildingFilter } from '../../src/features/buildings/logic/filter';
import {
  BUILDING_REPAIR_RES,
  GEORGIANS_EN,
  REPAIR_ANCHOR,
  REPAIR_COST_HREF,
  SAXONS_EN,
  TOWN_CENTER_ID,
  UGC_REPAIR_HREF,
  UNIT_REPAIR_RES,
  formatRepairDiscount,
  formatRepairPatch,
  repairCostFacts,
  saxonRepairRatePct,
  type RepairEco,
} from '../../src/features/buildings/repairCost';
import { BonusRows } from '../../src/features/civs/components/BonusRows';
import { CORE_CATALOG } from './helpers/coreContext';

const families = buildFamilies(CORE.units, CORE.unitById);
const produced = (id: number) => productionEntries(CORE.buildingById[id]!.units.map((uid) => CORE.unitById[uid]!).filter(Boolean), families);
const bFilter = (overrides: Partial<BuildingFilter> = {}): BuildingFilter => ({ q: '', age: '', type: '', dlc: '', ...overrides });

describe('建筑详情视图、目录筛选、治疗资格与基础护甲表', () => {
  it('文明选中、工作区参数、建筑身份、施工/治疗入口、生产合并与 38×56 全矩阵零泄露', () => {
    expect([buildingCiv(null, ['Bulgarians']), buildingCiv('Franks', ['Bulgarians']), buildingCiv('Bulgarians', ['Bulgarians'])]).toEqual([null, null, 'Bulgarians']);
    expect([buildingSurface(null, true), buildingSurface('sim', false), buildingSurface('garrison', true), buildingSurface('garrison', false), buildingSurface('prod', true)]).toEqual([
      { surface: 'overview', anchor: null }, { surface: 'sim', anchor: null }, { surface: 'garrison', anchor: null }, { surface: 'overview', anchor: null }, { surface: 'overview', anchor: 'prod' },
    ]);
    expect(patchBuildingSearch('?age=2&techs=437&cmp=Franks&tab=ov', { tab: 'sim', civ: 'Britons' })).toBe('?age=2&techs=437&cmp=Franks&tab=sim&civ=Britons');
    expect([buildingHasAttack(CORE.buildingById[12]!), buildingHasAttack(CORE.buildingById[109]!), buildingHasAttack(CORE.buildingById[1665]!)]).toEqual([false, true, true]);
    expect([buildingIdentityMark(82), buildingIdentityMark(1251), buildingIdentityMark(1754)]).toEqual([null, '独特建筑', '区域建筑']);

    expect(buildingConstructionEntry(82, 3, null)).toBeNull();
    const href = buildingConstructionEntry(82, 3, 'Franks')!;
    expect(decodeConstruction('?' + href.slice(href.indexOf('?') + 1))).toMatchObject({ errors: [], config: { buildingId: 82, civ: 'Franks', age: 3, builders: '4', hasTownCenter: true } });

    expect(produced(82).filter((r) => r.u.en === 'Kipchak' || r.elite?.en === 'Elite Kipchak')).toHaveLength(1);
    expect([catalogGroup('RegionalTech'), catalogGroup('UniqueTech'), catalogGroup('Research')]).toEqual(['regional', 'unique', 'common']);
    expect([rowMembership([['Franks']], null), rowMembership([['Franks']], 'Franks'), rowMembership([['Britons']], 'Franks'), rowMembership([undefined], 'Franks')]).toEqual([null, 'in', 'out', 'unknown']);
    expect([
      unitRowAvailability(['Franks'], { civs: ['Britons'] }, 'Franks'),
      unitRowAvailability(['Britons'], { civs: ['Franks'] }, 'Franks'),
    ]).toEqual([{ membership: 'in', noElite: true }, { membership: 'unknown', noElite: false }]);
    const ca = CORE.units.find((u) => u.en === 'Cavalry Archer')!;
    expect([catalogQueryMatch([ca], '骑射'), catalogQueryMatch([ca], 'qishe'), catalogQueryMatch([ca], '房屋')]).toEqual([true, true, false]);

    // 38×56 全矩阵默认态零 out 泄露、无精锐恰 17 处、13 治疗 / 7 零速宿主
    expect([CORE.buildings.length, CATALOG_UNIQUE_COLLAPSE_THRESHOLD]).toEqual([38, 8]);
    let pairs = 0;
    const noElite: { b: number; u: number; civ: string }[] = [];
    const eligible: number[] = [];
    const zeroRate: number[] = [];
    for (const b of CORE.buildings) {
      const pRows = produced(b.id);
      const bTechs = b.techs.map((tid) => CORE.techById[tid]).filter((x): x is NonNullable<typeof x> => !!x);
      const eraForms = GENERAL_GARRISON_DATA.buildings[String(b.id)]?.eraForms ?? [];
      const anyHeal = (eraForms.length ? eraForms : [b.id]).some((fid) => (GARRISON_HEALING_DATA.units[String(fid)]?.healRate ?? 0) > 0);
      const isHost = GARRISON_HEALING_DATA.hostIds.includes(b.id);
      expect(hasGarrisonHealing(b.id)).toBe(isHost && anyHeal);
      if (hasGarrisonHealing(b.id)) eligible.push(b.id);
      else if (isHost) zeroRate.push(b.id);

      for (const civ of b.civs) {
        pairs++;
        const uEval = pRows.map((entry) => {
          const tr = trainingAtBuilding(entry.u, b.id);
          if (tr) return { entry, membership: rowMembership([tr.civs], civ), noElite: false, match: tr.civs.length > 0 && (tr.civs.includes(civ) || !tr.onlyInOwner) };
          const av = unitRowAvailability(entry.u.civs, entry.elite, civ);
          return { entry, membership: av.membership, noElite: av.noElite, match: true };
        });
        const pv = applyCatalogView(uEval, 'civ');
        expect([pv.shown.filter((r) => r.membership === 'out').length, pv.unknown.length, pv.shown.length]).toEqual([0, 0, pv.available]);
        for (const r of pv.shown) if (r.noElite) noElite.push({ b: b.id, u: r.entry.u.id, civ });
        const tv = applyCatalogView(bTechs.map((t) => ({ id: t.id, membership: rowMembership([t.civs], civ), match: true })), 'civ');
        expect([tv.shown.filter((r) => r.membership === 'out').length, tv.unknown.length]).toEqual([0, 0]);
      }
    }
    expect([pairs, noElite.length, noElite.filter((h) => h.b === 87).map((h) => h.civ), noElite.filter((h) => h.b === 101).map((h) => h.civ)]).toEqual([1477, 17, ['Turks'], ['Dravidians']]);
    expect([eligible.sort((a, b) => a - b), zeroRate.sort((a, b) => a - b)]).toEqual([[12, 79, 82, 87, 101, 104, 109, 234, 235, 236, 1251, 1665, 1806], [45, 49, 68, 70, 84, 1189, 2556]]);
    expect([buildingHealingEntry(82, null), buildingHealingEntry(84, 'Britons'), buildingHealingEntry(82, 'Britons')]).toEqual([null, null, '/building/82?tab=garrison&gmode=heal&civ=Britons']);
    expect(CORE.buildingById[70]!.pop).toBe(5);
    expect(CORE.buildingById[82]!.pop).toBe(20);

    const catHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/building/82?civ=Franks' }, createElement(BuildingCatalog, {
      id: 'p', title: '生产', empty: '无', units: [{ u: { ...CORE.unitById[4]!, id: 99901, civs: undefined as unknown as string[] } }], civ: 'Franks',
    })));
    expect(catHtml).toContain('data-t="catalog-unknown"');
  });

  it('建筑目录筛选、基础护甲表渲染、升时代建筑前置与时代形态文案', () => {
    const bs = CORE.buildings;
    for (const q of ['兵营', 'bingying', 'bing ying', 'BING YING', 'by']) {
      expect(filterBuildings(bs, bFilter({ q })).map((b) => b.id)).toEqual([12]);
      expect(buildingQueryMatches(CORE.buildingById[12]!, q)).toBe(true);
    }
    expect(filterBuildings(bs, bFilter({ q: 'ying' })).map((b) => b.id)).not.toContain(12);
    expect([filterBuildings(bs, bFilter({ type: 'military' })).length, filterBuildings(bs, bFilter({ age: '2' })).length, filterBuildings(bs, bFilter({ dlc: 'none' })).length]).toEqual([9, 8, 0]);
    expect([isUniqueBuilding(CORE.buildingById[1665]!), DLCS[CORE.buildingById[1665]!.dlc!]?.zh]).toEqual([true, '西方霸主']);

    for (const bad of [undefined, null, 'bad', [{ classId: 3 }], [{ classId: 3, amount: 1 }, { classId: 3, amount: 2 }], [{ classId: -1, amount: 1 }]]) {
      expect(buildingArmourTable(bad)).toEqual({ kind: 'unavailable' });
    }
    expect(buildingArmourTable([])).toEqual({ kind: 'empty' });
    const rows = [{ classId: 26, amount: 0, label: '城堡' }, { classId: 999, amount: -2 }, { classId: 0, amount: 0 }];
    expect(buildingArmourTable(rows)).toEqual({ kind: 'rows', rows: [rows[2], rows[0], rows[1]] });
    const armHtml = renderToStaticMarkup(createElement(BuildingArmourDetails, { armours: rows, buildingId: 82, open: false, onOpenChange: () => {} }));
    expect(armHtml).toContain('类别 999');
    expect(armHtml).toContain(String(dataSources.patch.build));

    // 升时代建筑门槛 & 波斯时代形态/中文资源名
    const req = (eco as unknown as EcoData).ageReq!;
    const built = (...ids: number[]) => new Map(ids.map((id) => [id, 1]));
    for (const [age, pair] of [[2, [68, 562]], [3, [87, 103]], [4, [209, 49]]] as const) {
      expect([ageReqOk(req[age]!.req, built(...pair), 'Franks'), ageReqOk(req[age]!.req, new Map([[pair[0], 2]]), 'Franks'), ageReqOk(req[age]!.req, built(70, 50, 72, 117, 79), 'Franks')]).toEqual([true, false, false]);
    }
    expect([ageReqOk(req[4]!.req, built(82), 'Bulgarians'), ageReqOk(req[4]!.req, built(1251), 'Bulgarians'), ageReqOk(req[2]!.req, built(), 'Khmer')]).toEqual([true, true, true]);
    const persianEco = DAT.civs.Persians!.bonus.find((e) => e.tech === 409)!.eco;
    expect(ecoText(persianEco.find((e) => e.unit === 109)!, () => '城镇中心')).toBe('城镇中心 工作效率 +5/10/15/20%');
    expect(ecoText(persianEco.find((e) => e.unit === 45)!, () => '船坞')).toBe('船坞 工作效率 +5/10/15/20%');
    const resName = (civ: string, r: number) => DAT.civs[civ]!.bonus.flatMap((e) => e.eco).find((e) => e.res === r)?.name;
    expect([resName('Chinese', 92), resName('Chinese', 91), resName('Mayans', 47), resName('Mayans', 79), resName('Mayans', 190), resName('Tatars', 216)]).toEqual([
      '起始木材', '起始食物', '采金产量倍率', '采石产量倍率', '食物采集产量倍率', '牧羊产量倍率',
    ]);
  });
});

describe('农田/养鱼场食物量模型与修复费用边界', () => {
  beforeAll(async () => {
    await loadCore();
    await loadTrees();
  });

  it('农田四时代统一食物模型、养鱼场 700 食物与畸形数据 fail-closed', () => {
    expect(ecoRaw.ecoTechs['14'].effects.find((x) => 'res' in x && x.res === 36)).toMatchObject({ op: 'dep-add', depRes: 69, resMode: 1, v: 75 });
    expect((effectsRaw.civs.Chinese.team.eco as Record<string, unknown>[]).some((x) => x.res === 69 && x.op === 'mul')).toBe(true);
    expect((ecoRaw as unknown as { resourceBaseline: Record<string, unknown> }).resourceBaseline).toMatchObject({ farmFoodResource36: 175, fishTrapFoodResource88: 700, consistentNonGaiaCivs: 62 });

    const vals = (civ: string) => [1, 2, 3, 4].map((age) => evaluateFarmFood(CORE_CATALOG, civ, age).value);
    expect([vals('Britons'), vals('Franks'), vals('Chinese'), vals('Sicilians'), vals('Burgundians')]).toEqual([
      [175, 250, 375, 375], [175, 250, 375, 550], [192.5, 275, 412.5, 412.5], [175, 343.75, 625, 1018.75], [250, 375, 550, 550],
    ]);
    expect(evaluateFarmFood(CORE_CATALOG, 'Chinese', 4).contributions.find((x) => x.techId === 12)).toMatchObject({ active: false, missingReason: 'not-in-tree' });
    expect(evaluateFarmFood(CORE_CATALOG, 'Franks', 4, { valid: false, problem: '缺失', baseResource36: 175, techAdds: {}, chinese: null, sicilianUpgradeMultiplier: null }).status).toBe('pending');
    expect(fishTrapFoodAmount()).toMatchObject({ ordinaryDatResource88: 700, base: 710, malayDatSetValue: 2130, genericStatus: 'pending' });
    expect(renderToStaticMarkup(createElement(StaticRouter, { location: '/building/50' }, createElement(FoodAmount, { buildingId: 50 })))).toContain('175');
    expect(renderToStaticMarkup(createElement(StaticRouter, { location: '/building/199' }, createElement(FoodAmount, { buildingId: 199 })))).toContain('700');
  });

  it('修复费用资源 270/271 交叉校验、四态文案、零内部字段与 fail-closed 单句降级', () => {
    const FORBIDDEN_RE = /270|271|Unit Repair Cost|Building Repair Cost|UGC|eco\.json|civEco\.Georgians|\bteam\b|effects\.json|待确认|重新核对|唯一/i;
    const plain = (html: string) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    const stripTagsKeepAria = (html: string) => {
      const textOnly = html.replace(/<[^>]*>/g, ' ');
      const aria = [...html.matchAll(/(?:aria-label|title)="([^"]*)"/g)].map((m) => m[1] ?? '').join(' ');
      return `${textOnly} ${aria}`.replace(/\s+/g, ' ').trim();
    };
    const renderRepair = (props: Parameters<typeof RepairCosts>[0] = {}, loc = `/building/${TOWN_CENTER_ID}`) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: loc }, createElement(RepairCosts, props)));

    // 真实数据校验与系数派生
    const facts = repairCostFacts();
    expect([facts.otherRepairEffects, facts.georgians, facts.saxonRepairRatePct]).toEqual([
      false,
      { res: BUILDING_REPAIR_RES, op: 'mul', v: 0.75, text: '×0.75' },
      25,
    ]);
    expect(saxonRepairRatePct()).toBe(25);
    expect(formatRepairPatch(facts.patch)).toBe('DE Update 188329');
    expect(formatRepairPatch('DE Update 188329 (2026-10-28)')).toBe('DE Update 188329');
    expect(formatRepairPatch('   ')).toBeNull();
    expect(formatRepairDiscount(0.75)).toEqual({ delta: '−25%', factor: '×0.75', costPct: '75%' });
    for (const bad of [0, 1, -0.25, 1.25, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatRepairDiscount(bad)).toBeNull();
    }

    // 篡改乘数 / 缺行 / 缺版本依据 / 版本不一致 / 额外效果与非空乘数共存 → 全部 fail-closed 单句降级
    const shifted = structuredClone(eco as unknown as RepairEco);
    const shiftedTeam = (shifted.civEco?.[GEORGIANS_EN] as { source?: string; effects?: { res?: number; v?: number }[] }[]).find((r) => r.source === 'team')!;
    shiftedTeam.effects![0]!.v = 0.5;
    const shiftedFacts = repairCostFacts(DAT, shifted);
    expect(shiftedFacts.georgians).toBeNull();

    const missingRow = structuredClone(eco as unknown as RepairEco);
    missingRow.civEco![GEORGIANS_EN] = (missingRow.civEco?.[GEORGIANS_EN] as { source?: string }[]).filter((r) => r.source !== 'team');
    const missingRowFacts = repairCostFacts(DAT, missingRow);
    expect(missingRowFacts.georgians).toBeNull();

    const missingEcoPatch = structuredClone(eco as unknown as RepairEco);
    delete missingEcoPatch.meta!.patch;
    expect(repairCostFacts(DAT, missingEcoPatch).patch).toBeNull();

    const mismatchPatch = structuredClone(eco as unknown as RepairEco);
    mismatchPatch.meta!.patch = 'DE Update 999999 (2099-01-01)';
    const mismatchPatchFacts = repairCostFacts(DAT, mismatchPatch);
    expect(mismatchPatchFacts.patch).toBeNull();

    const extra = structuredClone(DAT);
    extra.civs.Britons?.team.eco.push({ res: UNIT_REPAIR_RES, op: 'mul', v: 0.4, name: '资源270' });
    const extraFacts = repairCostFacts(extra, eco as unknown as RepairEco);
    expect(extraFacts.otherRepairEffects).toBe(true);
    expect(extraFacts.georgians).toEqual({ res: BUILDING_REPAIR_RES, op: 'mul', v: 0.75, text: '×0.75' });

    // 撒克逊团队加成修理工速率 fail-closed（issue 2745）：缺项、错属性、错运算、非大于 1、不一致、重复行与非对象行均返回 null
    const cloneSaxons = (
      mutate: (rows: Array<{ source?: string; effects?: Array<Record<string, unknown>> }>) => void,
    ): RepairEco => {
      const copy = structuredClone(eco as unknown as RepairEco);
      const rows = copy.civEco?.[SAXONS_EN] as Array<{ source?: string; effects?: Array<Record<string, unknown>> }>;
      mutate(rows);
      return copy;
    };
    const saxonDynamicEco = cloneSaxons((rows) => {
      for (const eff of rows[0]!.effects!) eff.v = 1.4;
    });
    expect(saxonRepairRatePct(saxonDynamicEco)).toBe(40);
    expect(repairCostFacts(DAT, saxonDynamicEco).saxonRepairRatePct).toBe(40);
    const dynamicHtml = renderRepair({ facts: repairCostFacts(DAT, saxonDynamicEco) });
    expect(plain(dynamicHtml)).toContain('撒克逊团队加成使修理工修复速率 +40%（含建筑、船只与攻城武器），只加快修复速度，不改变建筑修复总费用。');
    expect(dynamicHtml).toContain('<span class="num nw">+40%</span>');

    const withSaxons = (value: unknown): RepairEco => {
      const copy = structuredClone(eco as unknown as RepairEco);
      if (value === undefined) delete copy.civEco![SAXONS_EN];
      else copy.civEco![SAXONS_EN] = value;
      return copy;
    };
    const badSaxonCases: RepairEco[] = [
      withSaxons(undefined),
      withSaxons('invalid'),
      withSaxons([null]),
      cloneSaxons((rows) => { rows[0]!.source = 'civ'; }),
      cloneSaxons((rows) => { rows[0]!.effects = rows[0]!.effects!.filter((eff) => eff.target !== 'unit:222'); }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.attr = 'other'; }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.op = 'add'; }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.v = 1; rows[0]!.effects![1]!.v = 1; }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.v = 0.8; rows[0]!.effects![1]!.v = 0.8; }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.v = Number.NaN; rows[0]!.effects![1]!.v = Number.NaN; }),
      cloneSaxons((rows) => { rows[0]!.effects![0]!.v = 1.001; rows[0]!.effects![1]!.v = 1.001; }),
      cloneSaxons((rows) => { rows[0]!.effects![1]!.v = 1.3; }),
      cloneSaxons((rows) => { rows[0]!.effects!.push({ ...rows[0]!.effects![0]! }); }),
    ];
    for (const badEco of badSaxonCases) {
      expect(saxonRepairRatePct(badEco)).toBeNull();
      const fallbackHtml = renderRepair({ facts: repairCostFacts(DAT, badEco) });
      expect(plain(fallbackHtml)).toContain('团队加成已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度。');
      expect(plain(fallbackHtml)).not.toContain('撒克逊');
      expect(plain(fallbackHtml)).not.toContain('；');
      expect(stripTagsKeepAria(fallbackHtml)).not.toMatch(FORBIDDEN_RE);
    }
    const omittedSaxonHtml = renderRepair({
      facts: { patch: 'DE Update 188329', otherRepairEffects: false, georgians: { res: BUILDING_REPAIR_RES, op: 'mul', v: 0.75, text: '×0.75' } },
    });
    expect(plain(omittedSaxonHtml)).toContain('团队加成已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度。');
    expect(plain(omittedSaxonHtml)).not.toContain('撒克逊');
    expect(stripTagsKeepAria(omittedSaxonHtml)).not.toMatch(FORBIDDEN_RE);

    for (const badFacts of [
      shiftedFacts,
      missingRowFacts,
      repairCostFacts(DAT, missingEcoPatch),
      mismatchPatchFacts,
      extraFacts,
      { patch: 'DE Update 188329', otherRepairEffects: false, georgians: { res: BUILDING_REPAIR_RES, op: 'mul' as const, v: 1.5, text: '×1.5' } },
    ]) {
      const errHtml = renderRepair({ facts: badFacts, civ: GEORGIANS_EN });
      expect(errHtml).toContain('id="repair-cost"');
      expect(plain(errHtml)).toBe('修复费用与耗时暂未核实，不能按造价和工期推算，加成数据异常，已隐藏折扣。');
      expect(errHtml).not.toMatch(/%|\u00d7|<details|<button|<a\s|repair-cost-tag|重新核对/);
      expect(stripTagsKeepAria(errHtml)).not.toMatch(FORBIDDEN_RE);
    }

    // 中性入口、格鲁吉亚带参入口与非格鲁吉亚不展示专属入口
    expect(REPAIR_COST_HREF).toBe(`/building/${TOWN_CENTER_ID}#${REPAIR_ANCHOR}`);
    const georgianBonusHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Georgians' }, createElement(BonusRows, { c: civByEn(GEORGIANS_EN)! })));
    expect(georgianBonusHtml).toContain(`/building/${TOWN_CENTER_ID}?civ=${GEORGIANS_EN}#${REPAIR_ANCHOR}`);
    expect(georgianBonusHtml).not.toContain(`"${REPAIR_COST_HREF}"`);
    const frankBonusHtml = renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Franks' }, createElement(BonusRows, { c: civByEn('Franks')! })));
    expect(frankBonusHtml).not.toContain(`#${REPAIR_ANCHOR}`);

    // 正常态 4 态互斥文案、默认收起、唯一未核实提示、两链与零内部标识
    const cases = [
      { props: { civ: null }, tag: '条件加成', cond: '己方或队友选格鲁吉亚，仅修复费 −25%（×0.75），非造价的 75%' },
      { props: { civ: GEORGIANS_EN }, tag: '本方具备', cond: '格鲁吉亚团队加成，仅修复费 −25%（×0.75），非造价的 75%' },
      { props: { civ: 'Franks' }, tag: '条件加成', cond: '有格鲁吉亚队友时，仅修复费 −25%（×0.75），非造价的 75%' },
      { props: { civ: null, unavailableCiv: { en: GEORGIANS_EN } }, tag: '条件加成', cond: '需格鲁吉亚队友，仅修复费 −25%（×0.75），非造价的 75%' },
    ] as const;

    for (const c of cases) {
      const html = renderRepair(c.props);
      const text = plain(html);
      expect(html).toContain('id="repair-cost"');
      expect(html).not.toMatch(/<details[^>]*\sopen(?:\s|=|>)/);
      expect(html).not.toMatch(/<table|<dl|<button/);
      expect(html).toContain('DE Update 188329');
      expect(html).toContain(`href="/civ/${GEORGIANS_EN}"`);
      expect(html).toContain(`href="${UGC_REPAIR_HREF}"`);
      expect(html).toContain('aria-label="外部参考资料（新窗口打开）"');
      expect(html).not.toContain('aria-expanded');
      expect(text).toContain('修复费用与耗时暂未核实，不能按造价和工期推算。');
      expect(text.match(/暂未核实/g)).toHaveLength(1);
      expect(text).toContain(c.tag);
      expect(text).toContain(c.cond);
      expect(text).toContain('说明与来源');
      expect(text).toContain('外部参考建筑和攻城单位、船只的修复费用分开计算，各按造价的一定比例收取。');
      expect(text).toContain('数据范围游戏数据未导出估算所需的基础比例、城镇中心和城门的特殊规则及修复速率。');
      expect(text).toContain('团队加成已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度；撒克逊团队加成使修理工修复速率 +25%（含建筑、船只与攻城武器），只加快修复速度，不改变建筑修复总费用。');
      expect(html).toContain('<span class="num nw">+25%</span>');
      expect(text).toContain('格鲁吉亚文明');
      expect(text).toContain('外部参考资料');
      expect(stripTagsKeepAria(html)).not.toMatch(FORBIDDEN_RE);
    }
  });
});
