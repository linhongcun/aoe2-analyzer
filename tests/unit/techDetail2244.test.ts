import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { civs, loadTrees } from '../../src/data';
import { applyTechCivFilter, listedGroupCount, techEffectEntries } from '../../src/domain/techDetailView';
import { civStatus } from '../../src/domain/civStatus';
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
  buildTechHeroHighlight,
  buildWheelbarrowCarryNote,
  resolveSelectedAffectedRowKey,
  resolveTargetEntry,
  techAgeTagLabel,
  uniqueValidCivs,
} from '../../src/features/techs/logic/techDetailSummary';
import {
  buildTechPriceSchedule,
  buildTechRelations,
  detectTechQualificationConflicts,
  evaluateTechQualification,
  orderedQuoteResources,
} from '../../src/features/techs/logic/techResearchEngine';
import { evaluateTechInlineSim } from '../../src/features/techs/logic/techInlineSimEngine';

const trees = await loadTrees();

describe('科技详情 #2244 纯领域与数据核验', () => {
  it('覆盖全库 199 项科技，摘要、关系与冲突扫描无异常且精准命中 7 对资格冲突', () => {
    expect(CORE.techs.length).toBe(199);
    const allConflicts: [number, string][] = [];
    for (const tech of CORE.techs) {
      const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
      const valid = uniqueValidCivs(tech.civs);
      const hl = buildTechHeroHighlight(tech, entries, valid.length, civs.length);
      expect(hl.label.length).toBeGreaterThan(0);
      expect(techAgeTagLabel(tech).length).toBeGreaterThan(0);

      const rel = buildTechRelations(tech, CORE, '', null, trees);
      expect(rel.catalogNext).toBeInstanceOf(Array);

      const conflicts = detectTechQualificationConflicts(tech, trees);
      for (const c of conflicts) allConflicts.push([tech.id, c]);
    }

    expect([...allConflicts].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]))).toEqual([
      [15, 'Bulgarians'],
      [15, 'Japanese'],
      [321, 'Bulgarians'],
      [321, 'Franks'],
      [321, 'Saracens'],
      [321, 'Shu'],
      [910, 'Jurchens'],
    ]);

    // 7 对冲突均进入局部待核态并暂停报价
    for (const [techId, civEn] of allConflicts) {
      const tech = CORE.techById[techId]!;
      const qual = evaluateTechQualification(tech, civEn, trees, CORE);
      expect(qual.status).toBe('conflict');
      const sched = buildTechPriceSchedule(tech, qual, null, null);
      expect(sched.kind).toBe('paused');
    }
  });

  it('血统 435：全量 45 组 / 蒙古 6 组 / 中国 3 组 / 法兰克不可研究，中国三档报价与马扎尔原价核对', () => {
    const tech = CORE.techById[435]!;
    const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
    const allCount = listedGroupCount(entries, CORE.units, CORE.unitById, CORE.fam);
    expect(allCount).toBe(45);
    expect(uniqueValidCivs(tech.civs).length).toBe(37);

    const hl = buildTechEffectHighlights(tech, entries, allCount, null, null);
    expect(hl.map((x) => `${x.label}:${x.value}`)).toEqual(['作用属性:生命值', '修改方式:加法 +20 点', '骑乘单位:全目录 45 组']);

    const mongolFilter = applyTechCivFilter(
      'Mongols',
      tech.civs,
      civs.map((c) => c.en),
      entries,
      civStatus(trees, 'Mongols'),
    );
    expect(mongolFilter.kind).toBe('narrowed');
    expect(listedGroupCount(mongolFilter.entries, CORE.units, CORE.unitById, CORE.fam)).toBe(6);

    const chineseFilter = applyTechCivFilter(
      'Chinese',
      tech.civs,
      civs.map((c) => c.en),
      entries,
      civStatus(trees, 'Chinese'),
    );
    expect(chineseFilter.kind).toBe('narrowed');
    expect(listedGroupCount(chineseFilter.entries, CORE.units, CORE.unitById, CORE.fam)).toBe(3);

    const franksQual = evaluateTechQualification(tech, 'Franks', trees, CORE);
    expect(franksQual.status).toBe('unavailable');
    expect(franksQual.franksBloodlinesNote).toBe(true);

    // 中国三档折扣价
    const chineseQual = evaluateTechQualification(tech, 'Chinese', trees, CORE);
    expect(chineseQual.status).toBe('available');
    const chineseSched = buildTechPriceSchedule(tech, chineseQual, null, null);
    expect(chineseSched.kind).toBe('ready');
    expect(chineseSched.bands.map((b) => [b.label, b.quote.cost])).toEqual([
      ['封建时代', { Food: 142.5, Gold: 95 }],
      ['城堡时代', { Food: 135, Gold: 90 }],
      ['帝王时代', { Food: 127.5, Gold: 85 }],
    ]);

    // 马扎尔按原价 150食 100金
    const magyarQual = evaluateTechQualification(tech, 'Magyars', trees, CORE);
    const magyarSched = buildTechPriceSchedule(tech, magyarQual, 2, null);
    expect(magyarSched.kind).toBe('ready');
    expect(magyarSched.bands[0]!.quote.cost).toEqual({ Food: 150, Gold: 100 });
    expect(magyarSched.bands[0]!.quote.discounted).toBe(false);
  });

  it('血统行内近似试算：蒙古骑士、中国封建骑士过早与封建斥候/城堡骑士', () => {
    const tech = CORE.techById[435]!;
    const entry = techEffectEntries(tech, CORE.units, CORE.buildings)[0]!;

    const mongolKnight = evaluateTechInlineSim({
      tech,
      entry,
      targetKind: 'u',
      targetId: 38,
      civEn: 'Mongols',
      selectedAge: 3,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(mongolKnight.kind).toBe('ready');
    if (mongolKnight.kind === 'ready') {
      expect(mongolKnight.rows[0]).toMatchObject({
        key: 'hp',
        beforeText: '100',
        afterText: '120',
        deltaText: '+20',
        pctText: '+20%',
      });
      expect(mongolKnight.researchCount).toBe(1);
      expect(mongolKnight.researchSummary.cost).toMatchObject({ Food: 150, Gold: 100, Wood: 0, Stone: 0 });
      expect(mongolKnight.totalTime).toBe(50);
      expect(mongolKnight.toolHref).toBe('/simulator?u=38&civ=Mongols&age=3&techs=435');
    }

    // 中国封建骑士：过早提示改为城堡，绝不静默升时代
    const cnFeudalKnight = evaluateTechInlineSim({
      tech,
      entry,
      targetKind: 'u',
      targetId: 38,
      civEn: 'Chinese',
      selectedAge: 2,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(cnFeudalKnight.kind).toBe('age-too-early');
    if (cnFeudalKnight.kind === 'age-too-early') {
      expect(cnFeudalKnight.earliestAge).toBe(3);
    }

    // 中国封建斥候骑兵 448：45 -> 65
    const cnFeudalScout = evaluateTechInlineSim({
      tech,
      entry,
      targetKind: 'u',
      targetId: 448,
      civEn: 'Chinese',
      selectedAge: 2,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(cnFeudalScout.kind).toBe('ready');
    if (cnFeudalScout.kind === 'ready') {
      expect(cnFeudalScout.rows[0]).toMatchObject({ beforeText: '45', afterText: '65', deltaText: '+20' });
      expect(cnFeudalScout.researchSummary.cost).toMatchObject({ Food: 142.5, Gold: 95, Wood: 0, Stone: 0 });
      expect(cnFeudalScout.toolHref).toBe('/simulator?u=448&civ=Chinese&age=2&techs=435');
    }
  });

  it('独轮推车 213 与手推车 249：蒙古村民、亚美尼亚骡车边界、双源运载说明与维京免费合计', () => {
    const wb = CORE.techById[213]!;
    const wbEntries = techEffectEntries(wb, CORE.units, CORE.buildings);
    expect(listedGroupCount(wbEntries, CORE.units, CORE.unitById, CORE.fam)).toBe(2);
    expect(buildWheelbarrowCarryNote(213)).toContain('+25%');
    expect(buildWheelbarrowCarryNote(213)).toContain('1.2695');
    expect(buildWheelbarrowCarryNote(213)).toContain('均不用于骡车');

    const vilEntry = wbEntries.find((e) => e.units.some((u) => u.id === 83))!;
    const muleEntry = wbEntries.find((e) => e.buildings.some((b) => b.id === 1808))!;

    const mongolVil = evaluateTechInlineSim({
      tech: wb,
      entry: vilEntry,
      targetKind: 'u',
      targetId: 83,
      civEn: 'Mongols',
      selectedAge: 2,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(mongolVil.kind).toBe('ready');
    if (mongolVil.kind === 'ready') {
      expect(mongolVil.rows[0]).toMatchObject({ beforeText: '0.80 格/秒', afterText: '0.88 格/秒' });
      expect(mongolVil.toolHref).toBe('/simulator?u=83&civ=Mongols&age=2&techs=213');
    }

    const armMule = evaluateTechInlineSim({
      tech: wb,
      entry: muleEntry,
      targetKind: 'b',
      targetId: 1808,
      civEn: 'Armenians',
      selectedAge: 2,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(armMule.kind).toBe('unsimulatable');
    if (armMule.kind === 'unsimulatable') {
      expect(armMule.badge).toBe('仅倍率');
      expect(armMule.reason).toBe('建筑模拟器不显示骡车移速，暂不能比较前后值。');
    }

    // 维京城堡村民手推车 249：自动带前置 213，两项免费，目录共 130 秒
    const hc = CORE.techById[249]!;
    const hcVilEntry = techEffectEntries(hc, CORE.units, CORE.buildings).find((e) => e.units.some((u) => u.id === 83))!;
    const vikHandCart = evaluateTechInlineSim({
      tech: hc,
      entry: hcVilEntry,
      targetKind: 'u',
      targetId: 83,
      civEn: 'Vikings',
      selectedAge: 3,
      techEarliestAge: 3,
      core: CORE,
      trees,
    });
    expect(vikHandCart.kind).toBe('ready');
    if (vikHandCart.kind === 'ready') {
      expect(vikHandCart.prereqNames).toEqual(['独轮推车']);
      expect(vikHandCart.researchSummary.allFree).toBe(true);
      expect(vikHandCart.totalTime).toBe(130);
      expect(vikHandCart.toolHref).toBe('/simulator?u=83&civ=Vikings&age=3&techs=213,249');
    }
  });

  it('前置、建筑模拟、西班牙零金保留与救赎纯说明态', () => {
    // 马扎尔城堡骑士铸铁 68：保留锻造 67 作前值 11 -> 12，两项免费共 125 秒
    const ic = CORE.techById[68]!;
    const icEntry = techEffectEntries(ic, CORE.units, CORE.buildings)[0]!;
    const magIc = evaluateTechInlineSim({
      tech: ic,
      entry: icEntry,
      targetKind: 'u',
      targetId: 38,
      civEn: 'Magyars',
      selectedAge: 3,
      techEarliestAge: 3,
      core: CORE,
      trees,
    });
    expect(magIc.kind).toBe('ready');
    if (magIc.kind === 'ready') {
      expect(magIc.prereqNames).toEqual(['锻造']);
      expect(magIc.rows[0]).toMatchObject({ beforeText: '11', afterText: '12', deltaText: '+1' });
      expect(magIc.researchSummary.allFree).toBe(true);
      expect(magIc.totalTime).toBe(125);
      expect(magIc.toolHref).toBe('/simulator?u=38&civ=Magyars&age=3&techs=67,68');
    }

    // 西班牙铸铁：220 食物 0 黄金（保留归零资源）
    const spaQual = evaluateTechQualification(ic, 'Spanish', trees, CORE);
    const spaSched = buildTechPriceSchedule(ic, spaQual, 3, null);
    expect(spaSched.kind).toBe('ready');
    expect(orderedQuoteResources(spaSched.bands[0]!.quote)).toEqual([
      { key: 'Food', label: '食物', value: 220 },
      { key: 'Gold', label: '黄金', value: 0 },
    ]);

    // 蒙古封建瞭望箭塔 79 + 箭羽 199
    const fletch = CORE.techById[199]!;
    const fletchTowerEntry = techEffectEntries(fletch, CORE.units, CORE.buildings).find((e) => e.buildings.some((b) => b.id === 79))!;
    const towerSim = evaluateTechInlineSim({
      tech: fletch,
      entry: fletchTowerEntry,
      targetKind: 'b',
      targetId: 79,
      civEn: 'Mongols',
      selectedAge: 2,
      techEarliestAge: 2,
      core: CORE,
      trees,
    });
    expect(towerSim.kind).toBe('ready');
    if (towerSim.kind === 'ready') {
      expect(towerSim.rows.find((r) => r.key === 'atk')).toMatchObject({ beforeText: '5', afterText: '6', deltaText: '+1' });
      expect(towerSim.rows.find((r) => r.key === 'rng')).toMatchObject({ beforeText: '8 格', afterText: '9 格', deltaText: '+1 格' });
      expect(towerSim.toolHref).toBe('/building/79?tab=sim&civ=Mongols&age=2&techs=199');
    }

    // 救赎 316：纯说明态 + 亚美尼亚强化教堂研究地点
    const red = CORE.techById[316]!;
    expect(techEffectEntries(red, CORE.units, CORE.buildings)).toHaveLength(0);
    expect(uniqueValidCivs(red.civs).length).toBe(31);
    const armRed = evaluateTechQualification(red, 'Armenians', trees, CORE);
    expect(armRed.altBuildings.map((b) => b.id)).toContain(1806);
  });

  it('研究关系分列：钓线与箭羽、手推车蒙古分支、波兰马轭大庄园、间谍动态计价', () => {
    const fl = CORE.techById[906]!;
    const flRel = buildTechRelations(fl, CORE, '', null, trees);
    expect(flRel.catalogPrevious?.id).toBe(199);
    expect(flRel.preIsCatalogOnly).toBe(true);

    const hc = CORE.techById[249]!;
    const hcAll = buildTechRelations(hc, CORE, '', null, trees);
    expect(hcAll.isMultiChoice).toBe(true);
    expect(hcAll.directPrereqs.length).toBe(3);
    expect(hcAll.directNeededCount).toBe(2);

    const hcMongolsQual = evaluateTechQualification(hc, 'Mongols', trees, CORE);
    const hcMongols = buildTechRelations(hc, CORE, 'Mongols', hcMongolsQual, trees);
    expect(hcMongols.isMultiChoice).toBe(false);
    expect(hcMongols.directPrereqs.map((p) => p.id)).toEqual([102, 213]);

    const horseCollar = CORE.techById[14]!;
    expect(horseCollar.b).toBe(68);
    const polQual = evaluateTechQualification(horseCollar, 'Poles', trees, CORE);
    expect(polQual.altBuildings.map((b) => b.id)).toContain(1734);

    const spies = CORE.techById[408]!;
    const spiesQual = evaluateTechQualification(spies, 'Mongols', trees, CORE);
    expect(buildTechPriceSchedule(spies, spiesQual, 4, null).kind).toBe('dynamic');
  });

  it('详情 URL 参数解析、重复与错误检出、清洗分享链接与跨科技继承', () => {
    const tabs = availableTechTabs(CORE.techById[435]!, {
      hasCostChanges: false,
      hasPopChanges: false,
      hasAffects: true,
      hasNotes: true,
    });
    const bad = parseTechDetailQuery('?age=3&age=4&target=u99999&tab=missing&foo=1&civ=Mongols', CORE, tabs);
    expect(bad.hasConditionError).toBe(true);
    expect(bad.civ).toBe('Mongols');
    expect(bad.errors.map((e) => e.display)).toEqual(['时代重复 · 3、4', '对象无效 · u99999', '章节不存在 · missing', '未知参数 · foo=1']);
    expect(buildCleanTechShareSearch(bad)).toBe('?civ=Mongols');
    expect(buildTechDetailSearch('?age=3&age=4&civ=Mongols', { removeKey: 'age' })).toBe('?civ=Mongols');
    expect(buildTechDetailSearch('?civ=Franks&age=3', { civ: null })).toBe('?age=3');
    expect(buildTechDetailSearch('?civ=Franks', { civ: null })).toBe('');
    expect(buildSiblingTechHref(249, 'Mongols', 3)).toBe('/tech/249?civ=Mongols&age=3');

    // 蒙古血统选弓兵搜「蒙古突骑」-> 切中国筛空仍保留词与类别
    const blood = CORE.techById[435]!;
    const entries = techEffectEntries(blood, CORE.units, CORE.buildings);
    const cnEntries = applyTechCivFilter(
      'Chinese',
      blood.civs,
      civs.map((c) => c.en),
      entries,
      civStatus(trees, 'Chinese'),
    ).entries;
    const filtered = buildAffectedList({
      tech: blood,
      entries: cnEntries,
      units: CORE.units,
      unitById: CORE.unitById,
      fam: CORE.fam,
      techs: CORE.techs,
      group: 'archer',
      query: '蒙古突骑',
      selectedTarget: null,
    });
    expect(filtered.totalScopeGroups).toBe(3);
    expect(filtered.rows.length).toBe(0);
    expect(filtered.availableGroups).toContain('archer');
  });

  it('跨规则同目标唯一命中（608/199/624）与多加成行键唯一（463 酋长）', () => {
    const civList = civs.map((c) => c.en);
    const listRows = (techId: number, civEn: string, target: { kind: 'u' | 'b'; id: number; raw: string }) => {
      const tech = CORE.techById[techId]!;
      const entries = applyTechCivFilter(civEn, tech.civs, civList, techEffectEntries(tech, CORE.units, CORE.buildings), civStatus(trees, civEn)).entries;
      const rows = buildAffectedList({
        tech,
        entries,
        units: CORE.units,
        unitById: CORE.unitById,
        fam: CORE.fam,
        techs: CORE.techs,
        group: null,
        query: '',
        selectedTarget: target,
      }).rows;
      return { tech, entries, rows };
    };

    // 608 射箭槽 · 不列颠瞭望箭塔 b79：多条规则含 b79，按 activeRuleId 仅选 1 行
    const arrow = listRows(608, 'Britons', { kind: 'b', id: 79, raw: 'b79' });
    const b79Rows = arrow.rows.filter((r) => r.targetIds.includes('b79'));
    expect(b79Rows.length).toBeGreaterThan(1);
    expect(resolveSelectedAffectedRowKey(arrow.rows, { kind: 'b', id: 79, raw: 'b79' }, null)).toBe(b79Rows[0]!.rowKey);
    expect(resolveSelectedAffectedRowKey(arrow.rows, { kind: 'b', id: 79, raw: 'b79' }, b79Rows[1]!.ruleId)).toBe(b79Rows[1]!.rowKey);

    // 199 箭羽 · 马来船坞 b45：默认取首条基础规则（ready），显式选组合规则 combo-23 时返回 combo-only
    const fletch = listRows(199, 'Malay', { kind: 'b', id: 45, raw: 'b45' });
    const baseEntry = resolveTargetEntry(fletch.entries, { kind: 'b', id: 45, raw: 'b45' }, null)!;
    const comboEntry = resolveTargetEntry(fletch.entries, { kind: 'b', id: 45, raw: 'b45' }, 'combo-23')!;
    expect(baseEntry.kind).toBe('base');
    expect(comboEntry.kind).toBe('combo');
    const simOpts = { tech: fletch.tech, targetKind: 'b' as const, targetId: 45, civEn: 'Malay', selectedAge: 4, techEarliestAge: 2, core: CORE, trees };
    expect(evaluateTechInlineSim({ ...simOpts, entry: baseEntry }).kind).toBe('ready');
    const comboSim = evaluateTechInlineSim({ ...simOpts, entry: comboEntry });
    expect(comboSim.kind).toBe('combo-only');
    if (comboSim.kind === 'combo-only') expect(comboSim.message).toContain('海上霸主');

    // 624 海上霸主 · 马来船坞 b45：多条组合规则仅唯一选中 1 行
    const thal = listRows(624, 'Malay', { kind: 'b', id: 45, raw: 'b45' });
    const b45ThalRows = thal.rows.filter((r) => r.targetIds.includes('b45'));
    expect(b45ThalRows.length).toBeGreaterThan(1);
    expect(resolveSelectedAffectedRowKey(thal.rows, { kind: 'b', id: 45, raw: 'b45' }, b45ThalRows[1]!.ruleId)).toBe(b45ThalRows[1]!.rowKey);

    // 463 酋长 · 维京狂战士 u692：多条 bonus 行的 key 全部唯一且使用 bonus: 前缀
    const chieftains = CORE.techById[463]!;
    const chiefEntry = techEffectEntries(chieftains, CORE.units, CORE.buildings).find((e) => e.units.some((u) => u.id === 692))!;
    const chiefSim = evaluateTechInlineSim({
      tech: chieftains,
      entry: chiefEntry,
      targetKind: 'u',
      targetId: 692,
      civEn: 'Vikings',
      selectedAge: 3,
      techEarliestAge: 3,
      core: CORE,
      trees,
    });
    expect(chiefSim.kind).toBe('ready');
    if (chiefSim.kind === 'ready') {
      const keys = chiefSim.rows.map((r) => r.key);
      expect(keys.length).toBeGreaterThanOrEqual(2);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys.every((k) => k.startsWith('bonus:'))).toBe(true);
    }
  });
});
