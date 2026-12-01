import { describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import { loadCore, loadTrees } from '../../src/data';
import { civFormationContent } from '../../src/data/civFormations';
import { DATA_PATCH } from '../../src/data/sources';
import { projectFormation } from '../../src/domain/civFormations';
import { formationProblems } from '../../scripts/check-civ-formations.mjs';

const SOURCE_SHA = 'f8fbbc417ac46a41ca943858128e77cc67dc1147';
const wei = civFormationContent.find(({ civ }) => civ === 'Wei')!;
const contractWei = formationContract.civs.find(({ civ }) => civ === 'Wei')!;

describe('#1698 魏国推荐阵容', () => {
  it('保留鲜卑路线锚点并按冻结顺序发布四条路线', () => {
    expect(civFormationContent.flatMap(({ routes }) => routes)).toHaveLength(118);
    expect(wei.lead).toBe('按成军阶段和手上黄金选路线，再看前置与转轨时机。');
    expect(wei.routes.map(({ id, title, tabHint }) => [id, title, tabHint])).toEqual([
      ['wei-heavy-cavalry-heavy-scorpion', '帝王正面输出', '两条兵线都能补金'],
      ['wei-heavy-cavalry-elite-skirmisher', '帝王有限金拉锯', '黄金只够一条常规线'],
      ['wei-hussar-elite-skirmisher', '帝王断金残局', '已升级，断金后保兵量'],
      ['wei-hussar-xianbei', '鲜卑过渡', '城堡至早帝王已有鲜卑'],
    ]);
    expect(wei.routes.map(({ conditionLabel }) => conditionLabel)).toEqual(['当前场景', '当前场景', '当前场景', '当前场景']);
    expect(contractWei.routes.map(({ id }) => id)).toEqual(wei.routes.map(({ id }) => id));
  });

  it('鲜卑过渡面板只展示马扎尔混编，转轨条件覆盖帝王 A/B/C', () => {
    const route = wei.routes[3]!;
    const transition = route.displaySections?.find(({ id }) => id === 'transition');
    const historical = route.displaySections?.find(({ id }) => id === 'historical-evidence');
    expect(transition?.text).toMatch(/^敌方重骑与远程已成形、己方输出不足或金流改变时，主动转轨。/);
    expect(transition?.text).toContain('两条常规线都能持续补金时，转为帝王正面输出');
    expect(transition?.text).toContain('黄金只够一条常规线时，转为帝王有限金拉锯');
    expect(transition?.text).toContain('关键升级已完成且黄金断供时，转为帝王断金残局');
    expect(transition?.text).not.toMatch(/转 [ABC]「/);
    expect(historical?.evidenceLinks).toEqual([0]);
    expect(route.evidence.links?.[0]?.label).toContain('对马扎尔');
    expect(route.evidence.links?.[1]?.label).toContain('法兰克游侠');
  });

  it('playtestLabel 只覆盖展示文案，不改旧路线状态与新路线 pending 状态', () => {
    expect(wei.routes.slice(0, 3).map(({ playtest, playtestLabel }) => [playtest, playtestLabel])).toEqual([
      ['pending', undefined],
      ['pending', undefined],
      ['pending', undefined],
    ]);
    expect(wei.routes[3]).toMatchObject({ id: 'wei-hussar-xianbei', playtest: 'unreported', playtestLabel: '过渡窗口未实战验证' });
    expect(wei.routes[3]!.required.map(({ id }) => id)).toEqual([546, 1952]);
    expect(wei.routes[1]!.supplements.find(({ entities }) => entities.some(({ id }) => id === 1951))?.condition).toContain('替换前排');
  });

  it('曹操与虎豹骑条件保留城堡、成军和单独负担训练的前置', () => {
    const [frontline, singleGold, zeroGold] = wei.routes;
    const frontlineCao = frontline!.supplements[0]!.condition!;
    const singleGoldCao = singleGold!.supplements[0]!.condition!;
    for (const condition of [frontlineCao, singleGoldCao]) {
      expect(condition).toContain('可用城堡');
      expect(condition).toContain('主军已成形');
      expect(condition).toContain('训练费');
      expect(condition).toContain('之外单独承担');
    }
    expect(frontline!.displaySections?.find(({ id }) => id === 'cao-cao')?.text).toContain(
      '缺英雄训练资金时先保常规主军。',
    );
    expect(frontline!.scenarios?.[0]?.when).toBe(frontlineCao);
    expect(singleGold!.scenarios?.[0]?.when).toBe(singleGoldCao);
    expect(singleGold!.supplements[1]!.condition).toContain('不满足时继续单金基础线');
    expect(singleGold!.scenarios?.[1]?.when).toContain('不满足时继续单金基础线');
    expect(zeroGold!.displaySections?.find(({ id }) => id === 'cao-cao')?.text).toBe(
      '已有曹操可以随军，不建议断金后新训；也不假定他阵亡后可补回。',
    );
  });

  it('魏国自定义分区仍保留未核实、版本过期和必需资料不可用状态', async () => {
    const [core, trees] = await Promise.all([loadCore(), loadTrees()]);
    const route = wei.routes[0]!;
    const catalog = { core, trees };
    const project = (candidate = route, patch = DATA_PATCH, resources = catalog) =>
      projectFormation(candidate, 'Wei', patch, resources, wei.routes, wei.source);

    expect(route.displaySections).toBeDefined();
    expect(project({ ...route, status: 'unverified' }).status).toBe('unverified');
    expect(project(route, { ...DATA_PATCH, build: 1 }).status).toBe('historical');
    const techById = { ...core.techById };
    delete techById[1062];
    expect(project(route, DATA_PATCH, { core: { ...core, techById }, trees }).status).toBe('unavailable');
  });

  it('魏国展示结构与独立契约完全一致，live evidence 不再含日本冠军剑士例', () => {
    expect(formationContract.fixedSourceCommit).toBe('8d1adeacc7c97374ee6d95d9cabfceb793d080d3');
    expect(formationProblems(civFormationContent, formationContract)).toEqual([]);
    expect(JSON.stringify(wei.routes)).not.toContain('日本冠军剑士');
    expect(wei.source.content).toContain(`/blob/${SOURCE_SHA}/role/game-strategy.md#L1679-L1711`);
    expect(wei.routes.map(({ source }) => source?.content)).toEqual([
      `https://github.com/linhongcun/aoe2-analyzer/blob/${SOURCE_SHA}/role/game-strategy.md#L1683-L1689`,
      `https://github.com/linhongcun/aoe2-analyzer/blob/${SOURCE_SHA}/role/game-strategy.md#L1691-L1697`,
      `https://github.com/linhongcun/aoe2-analyzer/blob/${SOURCE_SHA}/role/game-strategy.md#L1699-L1704`,
      `https://github.com/linhongcun/aoe2-analyzer/blob/${SOURCE_SHA}/role/game-strategy.md#L1706-L1711`,
    ]);
    expect(wei.routes[0]!.displaySections?.find(({ id }) => id === 'model')?.evidenceLinks).toEqual([2, 3]);
    expect(wei.routes[0]!.evidence.links?.slice(2).map(({ label }) => label)).toEqual(['混编算例：对法兰克游侠', '研究费明细']);
    expect(wei.routes[0]!.evidence.recordedVersion).toContain('v0.124.0 · DE 188329 · d0a4548');
    expect(wei.routes[0]!.evidence.recordedVersion).toContain('v0.124.3 · DE 188329 · build 4f5ed90');
    expect(wei.routes[0]!.evidence.recordedVersion).toContain('不替代原记录');
    expect(wei.source.boundary).toContain('v0.124.0 / d0a4548 / DE 188329');
    expect(wei.source.boundary).toContain('v0.124.3 / build 4f5ed90');
    expect(wei.routes[3]!.evidence.links?.map(({ label }) => label)).toEqual([
      '对马扎尔 15 游侠＋28 劲弩惨败（敌剩 11+28）',
      '30 鲜卑拉扯负 22 法兰克游侠（敌剩 11/22）',
    ]);
  });
});
