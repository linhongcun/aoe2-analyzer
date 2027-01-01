import { describe, expect, it } from 'vitest';
import { civByEn, civs } from '../../src/data';
import { TECH_AKA } from '../../src/data/aliases';
import { CORE } from '../../src/data/core';
import { techAffects } from '../../src/domain/affects';
import { civStatus } from '../../src/domain/civStatus';
import { DAT, ecoText } from '../../src/domain/datEffects';
import { DLCS } from '../../src/domain/dlc';
import { CIV_TECH_EXTRAS, GENERIC_FX } from '../../src/domain/effects';
import { affectedUnits } from '../../src/domain/family';
import { unitRelatedTechs } from '../../src/domain/relatedTechs';
import { makeSimContext, simTechs } from '../../src/domain/simulator';
import { buildTechCostChangeView, buildTechPopulationChangeView } from '../../src/domain/techDetailCost';
import { applyTechCivFilter, listedGroupCount, techEffectEntries } from '../../src/domain/techDetailView';
import {
  filterTechList,
  techBuildingOptions,
  techCivLabel,
  techIsUnlabeled,
  techQueryMatches,
  techReleaseLabel,
  unlabeledTechCount,
  type TechListFilters,
} from '../../src/features/techs/components/techQuery';
import {
  availableTechTabs,
  buildCleanTechShareSearch,
  buildSiblingTechHref,
  buildTechDetailSearch,
  parseTechDetailQuery,
} from '../../src/features/techs/logic/techDetailQuery';
import {
  buildAffectedList,
  buildTechEffectHighlights,
  buildTechHeroEffectLead,
  buildTechHeroHighlight,
  buildTechHeroShortEffect,
  buildWheelbarrowCarryNote,
  describeTechEffectRule,
  normalizeTechHeroDescription,
  resolveSelectedAffectedRowKey,
  resolveTargetEntry,
  techAgeTagLabel,
  uniqueValidCivs,
} from '../../src/features/techs/logic/techDetailSummary';
import { evaluateTechInlineSim } from '../../src/features/techs/logic/techInlineSimEngine';
import {
  buildTechPriceSchedule,
  buildTechRelations,
  detectTechQualificationConflicts,
  evaluateTechQualification,
  orderedQuoteResources,
} from '../../src/features/techs/logic/techResearchEngine';
import { SIM_CTX as ctx, TREES as trees } from './helpers/coreContext';

const techByEn = (en: string) => CORE.techs.find((t) => t.en === en)!;
const unitByEn = (en: string) => CORE.units.find((u) => u.en === en)!;
const civNames = civs.map((c) => c.en);
const filters = (o: Partial<TechListFilters> = {}): TechListFilters => ({ query: '', type: '', age: '', building: '', release: '', ...o });
const filterIds = (o: Partial<TechListFilters>) => filterTechList(CORE.techs, filters(o)).map((t) => t.id);

const inlineSim = (techId: number, targetKind: 'u' | 'b', targetId: number, civEn: string, selectedAge: number, techEarliestAge: number, entryIndex = 0) => {
  const tech = CORE.techById[techId]!;
  const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
  const entry =
    entryIndex >= 0
      ? entries[entryIndex]!
      : entries.find((e) => (targetKind === 'u' ? e.units.some((u) => u.id === targetId) : e.buildings.some((b) => b.id === targetId)))!;
  return evaluateTechInlineSim({ tech, entry, targetKind, targetId, civEn, selectedAge, techEarliestAge, core: CORE, trees });
};

const STRUCTURED_LEAD_IDS = [
  4, 5, 6, 7, 8, 11, 22, 24, 39, 48, 49, 50, 51, 54, 59, 67, 68, 74, 75, 76, 77, 80, 81, 82, 211, 212, 213, 215, 219, 230, 231, 249, 252, 280, 321, 322, 373,
  374, 375, 435, 436, 440, 460, 461, 462, 463, 464, 482, 486, 489, 491, 492, 507, 515, 517, 574, 577, 602, 622, 626, 627, 628, 685, 686, 687, 688, 689, 691,
  692, 757, 784, 832, 833, 836, 875, 884, 902, 907, 908, 921, 922, 996, 1062, 1365, 1366, 1392, 1404, 1452, 1491,
] as const;
const STRUCTURED_EMPTY_FOR_DESC_IDS = [3, 10, 47, 52, 63, 140, 199, 200, 201, 377, 379, 380, 437, 445, 454, 516, 608, 624, 883, 923, 1483] as const;
const COST_PREVIEW_IDS = [455, 488, 499, 514, 625, 782, 785, 835, 1380, 1496] as const;
const POP_PREVIEW_IDS = [834, 924] as const;

describe('科技详情领域引擎：冲突、报价、行内试算、关系、URL 与页头摘要', () => {
  it('全库 199 项科技摘要/关系/冲突扫描与 11 对双向资格冲突、199 项页头效果摘要分桶', () => {
    expect(CORE.techs).toHaveLength(199);
    const conflicts: [number, string, string][] = [];
    const leadRows = CORE.techs.map((tech) => {
      const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
      expect(buildTechHeroHighlight(tech, entries, uniqueValidCivs(tech.civs).length, civs.length).label.length).toBeGreaterThan(0);
      expect(techAgeTagLabel(tech).length).toBeGreaterThan(0);
      expect(buildTechRelations(tech, CORE, '', null, trees).catalogNext).toBeInstanceOf(Array);
      for (const c of detectTechQualificationConflicts(tech, trees)) conflicts.push([tech.id, c.civEn, c.direction]);
      const lead = buildTechHeroEffectLead(tech, entries);
      expect([lead.text.trim(), lead.badge.trim()].every(Boolean), `${tech.id}`).toBe(true);
      expect(buildTechHeroShortEffect(tech, entries)).toBe(lead.text);
      return { tech, entries, lead };
    });

    expect(conflicts.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))).toEqual([
      [15, 'Bulgarians', 'tree-only'], [15, 'Japanese', 'tree-only'], [15, 'Malay', 'dat-only'], [252, 'Mapuche', 'dat-only'], [321, 'Bulgarians', 'tree-only'], [321, 'Franks', 'tree-only'], [321, 'Gurjaras', 'dat-only'], [321, 'Saracens', 'tree-only'], [321, 'Shu', 'tree-only'], [441, 'Shu', 'dat-only'], [910, 'Jurchens', 'tree-only'],
    ]);
    for (const [techId, civEn, direction] of conflicts) {
      const tech = CORE.techById[techId]!;
      const qual = evaluateTechQualification(tech, civEn, trees, CORE);
      expect([qual.status, qual.conflictDirection, buildTechPriceSchedule(tech, qual, null, null).kind]).toEqual(['conflict', direction, 'paused']);
    }

    expect(leadRows.filter((r) => r.lead.kind === 'structured').map((r) => r.tech.id).sort((a, b) => a - b)).toEqual([...STRUCTURED_LEAD_IDS]);
    expect([
      leadRows.filter((r) => r.entries.length === 0).length,
      leadRows.filter((r) => r.entries.length === 0 && r.lead.kind === 'structured').length,
      leadRows.filter((r) => r.lead.kind === 'description').length,
    ]).toEqual([89, 0, 108]);
    expect(leadRows.filter((r) => r.entries.length > 0 && r.lead.kind !== 'structured').map((r) => r.tech.id).sort((a, b) => a - b)).toEqual([
      ...STRUCTURED_EMPTY_FOR_DESC_IDS,
    ]);
    expect(leadRows.filter((r) => r.lead.kind === 'approximate').map((r) => r.tech.id)).toEqual([437]);
    expect(leadRows.filter((r) => r.lead.kind === 'boundary').map((r) => r.tech.id)).toEqual([408]);

    const leadOf = (id: number) => buildTechHeroEffectLead(CORE.techById[id]!, techEffectEntries(CORE.techById[id]!, CORE.units, CORE.buildings));
    expect(COST_PREVIEW_IDS.filter((id) => buildTechCostChangeView(CORE.techById[id]!, false, CORE, null))).toEqual([...COST_PREVIEW_IDS]);
    expect(POP_PREVIEW_IDS.filter((id) => buildTechPopulationChangeView(CORE.techById[id]!, false, CORE, null))).toEqual([...POP_PREVIEW_IDS]);
    for (const id of [...COST_PREVIEW_IDS, ...POP_PREVIEW_IDS]) expect(leadOf(id)).toMatchObject({ kind: 'description', badge: '游戏说明' });
    expect(leadOf(202)).toMatchObject({ kind: 'description', text: '村民采集木材的速度 +20%。' });
    expect([leadOf(625).text, leadOf(834).text, leadOf(624).text, leadOf(140).text, leadOf(213).text, leadOf(22).text]).toEqual([
      '生产民兵系消耗额外食物，而不消耗黄金。',
      '村民和僧侣所占人口空间 -10%。',
      '码头升级为巨港。',
      '将防卫塔升级为更强大的瞭望箭塔。',
      '村民与骡车移速 ×1.10；另有村民运载量提升说明。',
      '+15 生命值，+1 近战护甲，+2 穿刺护甲。',
    ]);
    expect([leadOf(47).text, leadOf(52).text, leadOf(34).text]).toEqual([
      expect.stringContaining('用于火药单位'),
      expect.stringContaining('楼船可发射火箭'),
      '升级箭船、火攻箭船和巨舰。让你能建造战船、喷火船和战争巨舰，它们更强大，护甲更好。',
    ]);
    expect(techEffectEntries(CORE.techById[34]!, CORE.units, CORE.buildings)).toHaveLength(0);
    for (const id of [101, 102, 103, 316]) {
      const l = leadOf(id);
      expect(l.text).not.toContain('\n');
      expect(l.text).toBe(normalizeTechHeroDescription(CORE.techById[id]!.desc));
    }
    expect(leadOf(316).text).toContain('僧侣可以招降敌人的攻城武器和建筑');
    expect(leadOf(316).text).not.toContain('详见游戏说明');
    expect(leadOf(437)).toMatchObject({ kind: 'approximate', badge: '游戏内说明（近似）' });
    expect(leadOf(437).text).toContain('精确攻击间隔以「效果与依据」中的系数为准。');
    expect(leadOf(408)).toMatchObject({
      kind: 'boundary',
      badge: '游戏说明 · 资料边界',
      text: '间谍按敌方村民人数计费，叛徒按模式单独计费。当前版本的游戏说明不完整。',
    });
    expect(leadOf(435)).toMatchObject({ kind: 'structured', badge: '结构化效果', text: '骑乘单位生命值 +20。' });
  });

  it('血统 435、独轮/手推车、铸铁/箭羽/救赎：筛选、报价、行内试算与前置', () => {
    const blood = CORE.techById[435]!;
    const bloodEntries = techEffectEntries(blood, CORE.units, CORE.buildings);
    expect([listedGroupCount(bloodEntries, CORE.units, CORE.unitById, CORE.fam), uniqueValidCivs(blood.civs).length]).toEqual([45, 37]);
    expect(buildTechEffectHighlights(blood, bloodEntries, 45, null, null).map((x) => `${x.label}:${x.value}`)).toEqual([
      '作用属性:生命值', '修改方式:加法 +20 点', '骑乘单位:全目录 45 组',
    ]);
    for (const [civEn, want] of [['Mongols', 6], ['Chinese', 3]] as const) {
      const f = applyTechCivFilter(civEn, blood.civs, civNames, bloodEntries, civStatus(trees, civEn));
      expect([f.kind, listedGroupCount(f.entries, CORE.units, CORE.unitById, CORE.fam)]).toEqual(['narrowed', want]);
    }
    expect(evaluateTechQualification(blood, 'Franks', trees, CORE)).toMatchObject({ status: 'unavailable', franksBloodlinesNote: true });
    const cnSched = buildTechPriceSchedule(blood, evaluateTechQualification(blood, 'Chinese', trees, CORE), null, null);
    expect(cnSched.kind).toBe('ready');
    if (cnSched.kind === 'ready') {
      expect(cnSched.bands.map((b) => [b.label, b.quote.cost])).toEqual([
        ['封建时代', { Food: 142.5, Gold: 95 }], ['城堡时代', { Food: 135, Gold: 90 }], ['帝王时代', { Food: 127.5, Gold: 85 }],
      ]);
    }
    const magSched = buildTechPriceSchedule(blood, evaluateTechQualification(blood, 'Magyars', trees, CORE), 2, null);
    expect(magSched.kind === 'ready' && magSched.bands[0]!.quote).toMatchObject({ cost: { Food: 150, Gold: 100 }, discounted: false });

    const mongolKnight = inlineSim(435, 'u', 38, 'Mongols', 3, 2);
    expect(mongolKnight).toMatchObject({
      kind: 'ready',
      researchCount: 1,
      totalTime: 50,
      toolHref: '/simulator?u=38&civ=Mongols&age=3&techs=435',
    });
    if (mongolKnight.kind === 'ready') {
      expect(mongolKnight.rows[0]).toMatchObject({ key: 'hp', beforeText: '100', afterText: '120', deltaText: '+20', pctText: '+20%' });
      expect(mongolKnight.researchSummary.cost).toMatchObject({ Food: 150, Gold: 100, Wood: 0, Stone: 0 });
    }
    expect(inlineSim(435, 'u', 38, 'Chinese', 2, 2)).toMatchObject({ kind: 'age-too-early', earliestAge: 3 });
    const cnScout = inlineSim(435, 'u', 448, 'Chinese', 2, 2);
    expect(cnScout.kind === 'ready' && [cnScout.rows[0]?.beforeText, cnScout.rows[0]?.afterText, cnScout.toolHref]).toEqual([
      '45', '65', '/simulator?u=448&civ=Chinese&age=2&techs=435',
    ]);

    expect(listedGroupCount(techEffectEntries(CORE.techById[213]!, CORE.units, CORE.buildings), CORE.units, CORE.unitById, CORE.fam)).toBe(2);
    expect(buildWheelbarrowCarryNote(213)).toEqual(expect.stringContaining('+25%'));
    expect(buildWheelbarrowCarryNote(213)).toContain('1.2695');
    expect(buildWheelbarrowCarryNote(213)).toContain('均不用于骡车');
    expect(inlineSim(213, 'u', 83, 'Mongols', 2, 2, -1)).toMatchObject({
      kind: 'ready',
      toolHref: '/simulator?u=83&civ=Mongols&age=2&techs=213',
      rows: [expect.objectContaining({ beforeText: '0.80 格/秒', afterText: '0.88 格/秒' })],
    });
    expect(inlineSim(213, 'b', 1808, 'Armenians', 2, 2, -1)).toMatchObject({
      kind: 'unsimulatable',
      badge: '仅倍率',
      reason: '建筑模拟器不显示骡车移速，暂不能比较前后值。',
    });
    expect(inlineSim(249, 'u', 83, 'Vikings', 3, 3, -1)).toMatchObject({
      kind: 'ready',
      prereqNames: ['独轮推车'],
      totalTime: 130,
      toolHref: '/simulator?u=83&civ=Vikings&age=3&techs=213,249',
      researchSummary: expect.objectContaining({ allFree: true }),
    });
    expect(inlineSim(68, 'u', 38, 'Magyars', 3, 3)).toMatchObject({
      kind: 'ready',
      prereqNames: ['锻造'],
      totalTime: 125,
      toolHref: '/simulator?u=38&civ=Magyars&age=3&techs=67,68',
      rows: [expect.objectContaining({ beforeText: '11', afterText: '12', deltaText: '+1' })],
      researchSummary: expect.objectContaining({ allFree: true }),
    });
    const spaSched = buildTechPriceSchedule(CORE.techById[68]!, evaluateTechQualification(CORE.techById[68]!, 'Spanish', trees, CORE), 3, null);
    expect(spaSched.kind === 'ready' && orderedQuoteResources(spaSched.bands[0]!.quote)).toEqual([
      { key: 'Food', label: '食物', value: 220 },
      { key: 'Gold', label: '黄金', value: 0 },
    ]);
    const towerSim = inlineSim(199, 'b', 79, 'Mongols', 2, 2, -1);
    expect(towerSim).toMatchObject({ kind: 'ready', toolHref: '/building/79?tab=sim&civ=Mongols&age=2&techs=199' });
    if (towerSim.kind === 'ready') {
      expect(towerSim.rows.find((r) => r.key === 'atk')).toMatchObject({ beforeText: '5', afterText: '6', deltaText: '+1' });
      expect(towerSim.rows.find((r) => r.key === 'rng')).toMatchObject({ beforeText: '8 格', afterText: '9 格', deltaText: '+1 格' });
    }
    expect([techEffectEntries(CORE.techById[316]!, CORE.units, CORE.buildings).length, uniqueValidCivs(CORE.techById[316]!.civs).length]).toEqual([0, 31]);
    expect(evaluateTechQualification(CORE.techById[316]!, 'Armenians', trees, CORE).altBuildings.map((b) => b.id)).toContain(1806);
  });

  it('研究关系、URL 编解码/清洗、跨规则唯一选中（608/199/624）与多加成唯一键（463）', () => {
    expect(buildTechRelations(CORE.techById[906]!, CORE, '', null, trees)).toMatchObject({ catalogPrevious: null, catalogNext: [CORE.techById[65]!], preIsCatalogOnly: false });
    expect(buildTechRelations(CORE.techById[199]!, CORE, '', null, trees)).toMatchObject({ catalogPrevious: null, catalogNext: [CORE.techById[200]!], preIsCatalogOnly: false });
    expect(CORE.techs.filter((t) => buildTechRelations(t, CORE, '', null, trees).preIsCatalogOnly)).toEqual([]);
    expect(buildTechRelations({ ...CORE.techById[906]!, pre: 199 }, CORE, '', null, trees)).toMatchObject({ catalogPrevious: { id: 199 }, preIsCatalogOnly: true });
    const hc = CORE.techById[249]!;
    expect(buildTechRelations(hc, CORE, '', null, trees)).toMatchObject({ isMultiChoice: true, directNeededCount: 2 });
    expect(buildTechRelations(hc, CORE, '', null, trees).directPrereqs).toHaveLength(3);
    const hcMon = buildTechRelations(hc, CORE, 'Mongols', evaluateTechQualification(hc, 'Mongols', trees, CORE), trees);
    expect([hcMon.isMultiChoice, hcMon.directPrereqs.map((p) => p.id)]).toEqual([false, [102, 213]]);
    expect(evaluateTechQualification(CORE.techById[14]!, 'Poles', trees, CORE).altBuildings.map((b) => b.id)).toContain(1734);
    expect(buildTechPriceSchedule(CORE.techById[408]!, evaluateTechQualification(CORE.techById[408]!, 'Mongols', trees, CORE), 4, null).kind).toBe('dynamic');

    const tabs = availableTechTabs(CORE.techById[435]!, { hasCostChanges: false, hasPopChanges: false, hasAffects: true, hasNotes: true });
    const bad = parseTechDetailQuery('?age=3&age=4&target=u99999&tab=missing&foo=1&civ=Mongols', CORE, tabs);
    expect([bad.hasConditionError, bad.civ, bad.errors.map((e) => e.display), buildCleanTechShareSearch(bad)]).toEqual([
      true,
      'Mongols',
      ['时代重复 · 3、4', '对象无效 · u99999', '章节不存在 · missing', '未知参数 · foo=1'],
      '?civ=Mongols',
    ]);
    expect([
      buildTechDetailSearch('?age=3&age=4&civ=Mongols', { removeKey: 'age' }),
      buildTechDetailSearch('?civ=Franks&age=3', { civ: null }),
      buildTechDetailSearch('?civ=Franks', { civ: null }),
      buildSiblingTechHref(249, 'Mongols', 3),
    ]).toEqual(['?civ=Mongols', '?age=3', '', '/tech/249?civ=Mongols&age=3']);

    const listRows = (techId: number, civEn: string, target: { kind: 'u' | 'b'; id: number; raw: string } | null, group: 'archer' | null = null, query = '') => {
      const tech = CORE.techById[techId]!;
      const entries = applyTechCivFilter(civEn, tech.civs, civNames, techEffectEntries(tech, CORE.units, CORE.buildings), civStatus(trees, civEn)).entries;
      return {
        tech,
        entries,
        ...buildAffectedList({ tech, entries, units: CORE.units, unitById: CORE.unitById, fam: CORE.fam, techs: CORE.techs, group, query, selectedTarget: target }),
      };
    };
    const filtered = listRows(435, 'Chinese', null, 'archer', '蒙古突骑');
    expect([filtered.totalScopeGroups, filtered.rows.length, filtered.availableGroups.includes('archer')]).toEqual([3, 0, true]);

    const t79 = { kind: 'b' as const, id: 79, raw: 'b79' };
    const arrow = listRows(608, 'Britons', t79);
    const b79Rows = arrow.rows.filter((r) => r.targetIds.includes('b79'));
    expect(b79Rows.length).toBeGreaterThan(1);
    expect([resolveSelectedAffectedRowKey(arrow.rows, t79, null), resolveSelectedAffectedRowKey(arrow.rows, t79, b79Rows[1]!.ruleId)]).toEqual([
      b79Rows[0]!.rowKey,
      b79Rows[1]!.rowKey,
    ]);

    const t45 = { kind: 'b' as const, id: 45, raw: 'b45' };
    const fletch = listRows(199, 'Malay', t45);
    const baseEntry = resolveTargetEntry(fletch.entries, t45, null)!;
    const comboEntry = resolveTargetEntry(fletch.entries, t45, 'combo-23')!;
    expect([baseEntry.kind, comboEntry.kind]).toEqual(['base', 'combo']);
    const simBase = { tech: fletch.tech, targetKind: 'b' as const, targetId: 45, civEn: 'Malay', selectedAge: 4, techEarliestAge: 2, core: CORE, trees };
    expect(evaluateTechInlineSim({ ...simBase, entry: baseEntry }).kind).toBe('ready');
    expect(evaluateTechInlineSim({ ...simBase, entry: comboEntry })).toMatchObject({ kind: 'combo-only', message: expect.stringContaining('海上霸主') });

    const thal = listRows(624, 'Malay', t45);
    const b45Rows = thal.rows.filter((r) => r.targetIds.includes('b45'));
    expect(b45Rows.length).toBeGreaterThan(1);
    expect(resolveSelectedAffectedRowKey(thal.rows, t45, b45Rows[1]!.ruleId)).toBe(b45Rows[1]!.rowKey);

    const chiefSim = inlineSim(463, 'u', 692, 'Vikings', 3, 3, -1);
    expect(chiefSim.kind).toBe('ready');
    if (chiefSim.kind === 'ready') {
      const keys = chiefSim.rows.map((r) => r.key);
      expect(keys.length).toBeGreaterThanOrEqual(2);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.every((k) => k.startsWith('bonus:'))).toBe(true);
    }
  });

  it('效果规则展示模型：箭羽八条原序、1–2 座建筑全名、组合归属、九组计数与特殊形态', () => {
    const present = (techId: number) => {
      const tech = CORE.techById[techId]!;
      return techEffectEntries(tech, CORE.units, CORE.buildings).map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        req: entry.req,
        rofVs: entry.rofVs,
        ...describeTechEffectRule({ tech, entry, units: CORE.units, unitById: CORE.unitById, fam: CORE.fam, techs: CORE.techs }),
      }));
    };

    const fletchRules = present(199);
    expect(
      fletchRules.map((r) => [r.id, r.scopeLabel, r.buildingNames, r.groupCount, r.effectClause, r.isCombo, r.reqNames]),
    ).toEqual([
      ['unit-0', '弓兵、船只', [], 27, '攻击 +1、视野 +1、射程 +1', false, []],
      ['unit-1', '步兵', [], 1, '视野 +1', false, []],
      ['building-0', '建筑', [], 7, '攻击 +1、视野 +1、射程 +1', false, []],
      ['building-1', '建筑', ['船坞', '巨港'], 2, '攻击 +1', false, []],
      ['building-2', '建筑', ['城镇中心'], 1, '攻击 +1、视野 +1', false, []],
      ['combo-23', '建筑', ['船坞'], 1, '视野 +1、射程 +1', true, ['箭羽', '海上霸主']],
      ['combo-24', '建筑', ['巨港'], 1, '攻击 +1、视野 +1、射程 +1', true, ['箭羽', '海上霸主']],
      ['combo-31', '建筑', ['强化教堂'], 1, '攻击 +1、射程 +2', false, []],
    ]);

    // 全库无硬编码特例：仅 1–2 座完整建筑集合补全名，其余为空
    for (const tech of CORE.techs) {
      for (const entry of techEffectEntries(tech, CORE.units, CORE.buildings)) {
        const view = describeTechEffectRule({ tech, entry, units: CORE.units, unitById: CORE.unitById, fam: CORE.fam, techs: CORE.techs });
        if (entry.buildings.length >= 1 && entry.buildings.length <= 2) {
          expect(view.buildingNames, `${tech.id}/${entry.id}`).toEqual(entry.buildings.map((b) => b.zh));
        } else {
          expect(view.buildingNames, `${tech.id}/${entry.id}`).toEqual([]);
        }
      }
    }

    // 箭羽 9 组范围计数（文明 × 分类 × 搜索）
    const fletchTech = CORE.techById[199]!;
    const fletchRaw = techEffectEntries(fletchTech, CORE.units, CORE.buildings);
    const scopeCounts = (civEn: string) => {
      const entries = civEn
        ? applyTechCivFilter(civEn, fletchTech.civs, civNames, fletchRaw, civStatus(trees, civEn)).entries
        : fletchRaw;
      const calc = (group: 'building' | null, query: string) => {
        const res = buildAffectedList({ tech: fletchTech, entries, units: CORE.units, unitById: CORE.unitById, fam: CORE.fam, techs: CORE.techs, group, query, selectedTarget: null });
        return `${res.rows.length}/${res.totalScopeGroups}`;
      };
      return [calc(null, ''), calc('building', ''), calc('building', '船坞')];
    };
    expect([scopeCounts(''), scopeCounts('Malay'), scopeCounts('Britons')]).toEqual([
      ['41/41', '13/41', '2/41'],
      ['14/14', '10/14', '2/14'],
      ['12/12', '7/12', '2/12'],
    ]);

    // 马来巨港：第 4 条规则文本仍为攻击 +1，自动时代试算含隐含海上霸主得 3 → 5，第 7 条仅提示条件
    const harborTarget = { kind: 'b' as const, id: 1189, raw: 'b1189' };
    const malayHarborBase = evaluateTechInlineSim({
      tech: fletchTech,
      entry: resolveTargetEntry(fletchRaw, harborTarget, 'building-1')!,
      targetKind: 'b',
      targetId: 1189,
      civEn: 'Malay',
      selectedAge: null,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(malayHarborBase.kind === 'ready' && malayHarborBase.rows.find((r) => r.key === 'atk')).toMatchObject({
      beforeText: '3',
      afterText: '5',
      deltaText: '+2',
    });
    expect(
      evaluateTechInlineSim({
        tech: fletchTech,
        entry: resolveTargetEntry(fletchRaw, harborTarget, 'combo-24')!,
        targetKind: 'b',
        targetId: 1189,
        civEn: 'Malay',
        selectedAge: null,
        techEarliestAge: 2,
        core: CORE,
        trees,
      }),
    ).toMatchObject({ kind: 'combo-only', message: expect.stringContaining('海上霸主') });

    // 不列颠船坞：第 4 条攻击 3 → 4
    const britDock = evaluateTechInlineSim({
      tech: fletchTech,
      entry: resolveTargetEntry(fletchRaw, { kind: 'b', id: 45, raw: 'b45' }, 'building-1')!,
      targetKind: 'b',
      targetId: 45,
      civEn: 'Britons',
      selectedAge: null,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(britDock.kind === 'ready' && britDock.rows.find((r) => r.key === 'atk')).toMatchObject({
      beforeText: '3',
      afterText: '4',
      deltaText: '+1',
    });

    // 独轮推车两条、警戒箭塔单条组合、扳指六条精度
    expect(present(213).map((r) => [r.id, r.scopeLabel, r.buildingNames, r.groupCount, r.effectClause])).toEqual([
      ['unit-0', '其他', [], 1, '移动速度 +10%'],
      ['building-0', '建筑', ['骡车'], 1, '移动速度 +10%'],
    ]);
    const wbTech = CORE.techById[213]!;
    const wbMongol = applyTechCivFilter('Mongols', wbTech.civs, civNames, techEffectEntries(wbTech, CORE.units, CORE.buildings), civStatus(trees, 'Mongols'));
    expect(listedGroupCount(wbMongol.entries, CORE.units, CORE.unitById, CORE.fam)).toBe(1);

    expect(present(140).map((r) => [r.id, r.scopeLabel, r.buildingNames, r.groupCount, r.effectClause, r.isCombo, r.reqNames])).toEqual([
      ['combo-21', '建筑', [], 4, '攻击 +1', true, ['射箭槽', '警戒箭塔']],
    ]);

    const arrow = String.fromCharCode(0x2192);
    expect(present(437).map((r) => [r.id, r.groupCount, r.effectClause, r.rofVs])).toEqual([
      ['unit-0', 15, `准确度 ${arrow} 100、攻击间隔约 ×0.85`, [0.176471]],
      ['unit-1', 4, `准确度 ${arrow} 100`, []],
      ['unit-2', 3, `准确度 ${arrow} 100、攻击间隔约 ×0.9`, [0.111111]],
      ['unit-3', 2, `准确度 ${arrow} 100、攻击间隔约 ×0.9`, [0.111116]],
      ['unit-4', 1, `准确度 ${arrow} 100、攻击间隔约 ×0.8`, [0.25]],
      ['unit-5', 1, `准确度 ${arrow} 100、攻击间隔约 ×0.8`, [0.250002]],
    ]);
  });
});

describe('科技目录搜索筛选、主研究建筑、费用文本与双向关联', () => {
  it('科技目录排序、AND 筛选、拼音/别名、建筑选项与版本标签', () => {
    const order = [
      'dlc:0', 'dlc:1', 'dlc:2', 'dlc:3', 'dlc:4', 'dlc:5', 'update:42848', 'dlc:6', 'dlc:7', 'dlc:8', 'update:81058', 'dlc:9', 'dlc:10', 'update:99311',
      'update:141935', 'dlc:11', 'dlc:12', 'dlc:13',
    ] as const;
    const known = new Set<string>(order);
    const rKey = (t: (typeof CORE.techs)[number]) => (t.introducedUpdate ? `update:${t.introducedUpdate}` : `dlc:${t.dlc}`);
    const expectedIds = [
      ...order.flatMap((k) => CORE.techs.filter((t) => rKey(t) === k).map((t) => t.id)),
      ...CORE.techs.filter((t) => t.introducedUpdate && !known.has(rKey(t))).map((t) => t.id),
      ...CORE.techs.filter(techIsUnlabeled).map((t) => t.id),
    ];
    expect(filterIds({})).toEqual(expectedIds);
    expect(new Set(filterIds({})).size).toBe(CORE.techs.length);
    expect(filterIds({ release: 'update' })).toEqual([486, 49, 875, 46, 902]);
    expect([unlabeledTechCount(CORE.techs), filterIds({ release: 'none' }).length]).toEqual([0, 0]);

    const sample = techByEn('Fletching');
    const fixture = [
      { ...sample, id: -1, dlc: null, introducedUpdate: '99999' },
      { ...sample, id: -2, dlc: null, introducedUpdate: undefined },
      CORE.techById[875]!,
      { ...sample, id: -3, dlc: 13, introducedUpdate: undefined },
      { ...sample, id: -4, dlc: null, introducedUpdate: '1' },
      { ...sample, id: -5, dlc: null, introducedUpdate: undefined },
      { ...sample, id: -6, dlc: 0, introducedUpdate: undefined },
    ];
    expect(filterTechList(fixture, filters()).map((t) => t.id)).toEqual([-6, 875, -3, -1, -4, -2, -5]);
    expect(filterTechList(fixture, filters({ release: 'none' })).map((t) => t.id)).toEqual([-2, -5]);
    expect(filterTechList(fixture, filters({ release: 'update' })).map((t) => t.id)).toEqual([875, -1, -4]);

    const yeomen = CORE.techById[3]!;
    expect(filterIds({ type: 'UniqueTech', age: String(yeomen.age), building: String(yeomen.b), release: String(yeomen.dlc) })).toContain(3);
    expect(techBuildingOptions(CORE.techs)).toEqual([82, 12, 45, 68, 84, 87, 101, 103, 104, 109, 209, 562, 584]);
    expect(filterIds({ building: '68' })).toEqual(expect.arrayContaining([14, 13, 12, 1014, 1013, 1012]));
    expect(filterIds({ building: '68' })).toHaveLength(6);

    for (const q of ['英皇侍卫', 'yhsw', 'YHSW', 'yinghuangshiwei']) expect(filterIds({ query: q })).toEqual([3]);
    expect(filterIds({ query: '步弓手' })).toContain(3);
    expect(techQueryMatches(yeomen, 'ying huang shi wei')).toBe(true);
    expect(TECH_AKA).toEqual({ 1452: ['绞盘弩', 'cranequins'] });
    for (const q of ['绞盘弩', 'cranequins', 'Crane quins']) expect(filterIds({ query: q })).toEqual([1452]);
    expect(filterIds({ query: '堡垒' })).toEqual([482, 455, 7, 996]);
    expect(techQueryMatches({ ...CORE.techs[0]!, id: -1, zh: '甲', en: 'A', desc: '乙', py: 'jia', pyi: 'j', ...({ descEn: 'onlyenglishphrase' } as object) }, 'onlyenglishphrase')).toBe(false);
    expect([techQueryMatches(yeomen, '不列颠'), techQueryMatches(yeomen, 'Britons')]).toEqual([false, false]);
    expect(filterIds({ query: '契丹' })).not.toEqual(expect.arrayContaining([1012, 1013, 1014]));
    expect(techQueryMatches({ ...CORE.techs[0]!, id: -2, zh: '甲', en: 'A', desc: '乙', py: 'nv', pyi: 'n' }, 'nu')).toBe(true);
    expect([
      techCivLabel(yeomen),
      techCivLabel({ type: 'UniqueTech', civs: ['Britons', 'Goths'] }),
      techCivLabel(CORE.techById[1452]!),
      filterIds({ type: 'RegionalTech' }),
    ]).toEqual([civByEn('Britons')?.zh, `${civByEn('Britons')?.zh}/${civByEn('Goths')?.zh}`, '', [1452]]);
    expect([techReleaseLabel(sample), techReleaseLabel(CORE.techById[875]!), techReleaseLabel({ dlc: null }), techReleaseLabel(techByEn('Chivalry')), DLCS[0]?.zh]).toEqual([
      '', '免费更新 · 81058', '未标注', '失落帝国', '国王时代',
    ]);
    expect(CORE.techs.some((t) => techReleaseLabel(t).includes('国王时代'))).toBe(false);
  });

  it('主研究建筑、费用/研究时间文本、鼓风炉去重与全库单位与科技双向关联一致性', { timeout: 15_000 }, () => {
    for (const [id, b] of [[202, 562], [203, 562], [221, 562], [55, 584], [182, 584], [278, 584], [279, 584]] as const) expect(CORE.techById[id]!.b).toBe(b);
    for (const id of [45, 46, 230, 231, 233, 252, 316, 319, 438, 439, 441]) expect(CORE.techById[id]!.b).toBe(104);
    for (const t of CORE.techs) expect([1806, 1808]).not.toContain(t.b);

    const fmtEco = (x: Parameters<typeof ecoText>[0]) => ecoText(x, () => undefined);
    const malay101 = DAT.civs.Malay!.bonus.find((e) => e.tech === 634)!.eco.find((e) => e.tid === 101 && e.what === '研究时间')!;
    const it101 = DAT.civs.Italians!.bonus.flatMap((e) => e.eco).find((e) => e.tid === 101)!;
    const faith = DAT.techs['Hussite Reforms']!.eco.filter((e) => e.tech === 'Faith');
    expect([fmtEco(malay101), fmtEco(it101), DAT.techs['Hussite Reforms']!.id, faith.map(fmtEco)]).toEqual([
      '科技「Feudal Age」研究时间 ×0.60241',
      '科技「Feudal Age」全部资源 ×0.85',
      785,
      ['科技「Faith」黄金 -750', '科技「Faith」食物 +750'],
    ]);

    const blastIds = affectedUnits(techAffects(techByEn('Blast Furnace'), CORE.units, CORE.buildings), CORE.fam).map((u) => u.id);
    expect(blastIds).toEqual(expect.arrayContaining([38, 77]));
    expect(new Set(blastIds).size).toBe(blastIds.length);

    const relNames = (en: string, civ?: string) => unitRelatedTechs(ctx, unitByEn(en), civ).map(({ t }) => t.en);
    expect(relNames('Knight')).toEqual(expect.arrayContaining(['Forging', 'Bloodlines', 'Scale Barding Armor', 'Husbandry']));
    for (const no of ['Fletching', 'Scale Mail Armor', 'Ballistics', 'First Crusade']) expect(relNames('Knight')).not.toContain(no);
    expect([relNames('Knight', 'Franks').includes('Bloodlines'), relNames('Knight', 'Malians').includes('Farimba'), relNames('Knight', 'Aztecs')]).toEqual([
      false, true, [],
    ]);
    expect([
      unitRelatedTechs(ctx, unitByEn('Knight')).find(({ t }) => t.en === 'Farimba')?.civs,
      unitRelatedTechs(ctx, unitByEn('Villager')).find(({ t }) => t.en === 'Forging')?.civs,
      relNames('Longbowman').includes('Yeomen'),
      relNames('Chu Ko Nu').includes('Yeomen'),
      relNames('Cataphract').includes('Bloodlines'),
    ]).toEqual([['Malians'], ['Incas'], true, false, false]);

    // 全库双向一致性 + 文明模拟器数值项一致性
    const civStatusMap = Object.keys(trees.t).map((civ) => ({ civ, status: civStatus(trees, civ) }));
    for (const u of CORE.units) {
      const result = unitRelatedTechs(ctx, u);
      const owners = civStatusMap.filter(({ civ, status }) => u.civs.includes(civ) || status['u' + u.id] === 1);
      expect(new Set(result.map(({ t }) => t.id)).size).toBe(result.length);
      for (const t of CORE.techs) {
        const direct = techAffects(t, [u], []).some((g) => !g.group.startsWith('组合触发') && g.rows.some((r) => r.units.some((x) => x.id === u.id)));
        const extra = Object.entries(CIV_TECH_EXTRAS).some(
          ([civ, rules]) => u.civs.includes(civ) && civStatus(trees, civ)['t' + t.id] === 1 && rules[t.en]?.some((x) => !x.b && x.pred(u) && x.fx.length),
        );
        expect(result.some((x) => x.t.id === t.id), `${u.en}/${t.en}`).toBe(
          (direct || extra) && owners.some(({ civ, status }) => status['t' + t.id] === 1 && (t.type !== 'UniqueTech' || t.civs.includes(civ))),
        );
      }
    }
    for (const en of ['Knight', 'Archer', 'Champion', 'Longbowman', 'Elite Longbowman', 'Huskarl', 'Elite Huskarl', 'Villager']) {
      const u = unitByEn(en);
      for (const civ of u.civs) {
        expect(relNames(en, civ), `${en}/${civ}`).toEqual(simTechs(ctx, u, civ).filter((x) => x.ef?.length).map(({ t }) => t.en));
      }
    }

    // 改说明文本不影响关联、空输入边界与组合触发排除
    const bal = techByEn('Ballistics');
    const changed = { ...ctx, techs: ctx.techs.map((t) => ({ ...t, desc: t.id === bal.id ? '骑士生命值 +999' : '' })) };
    expect(unitRelatedTechs(changed, unitByEn('Knight')).map(({ t, civs: c }) => ({ id: t.id, civs: c }))).toEqual(
      unitRelatedTechs(ctx, unitByEn('Knight')).map(({ t, civs: c }) => ({ id: t.id, civs: c })),
    );
    expect([
      relNames('Knight', 'Unknown'),
      unitRelatedTechs(makeSimContext([], trees), unitByEn('Knight')),
      unitRelatedTechs(makeSimContext(ctx.techs, { ...trees, t: {} }), unitByEn('Knight')),
    ]).toEqual([[], [], []]);
    GENERIC_FX.push({ tech: -193, name: 'test conditional', age: 4, req: ['Ballistics', 'Bloodlines'], pred: (x) => x.id === 38, fx: [{ s: 'hp', v: 1 }], b: false });
    try {
      expect(techAffects(bal, [unitByEn('Knight')], []).some((g) => g.group.startsWith('组合触发'))).toBe(true);
      expect([relNames('Knight').includes('Ballistics'), relNames('Knight', 'Chinese').includes('Ballistics')]).toEqual([false, false]);
    } finally {
      GENERIC_FX.pop();
    }
  });
});
