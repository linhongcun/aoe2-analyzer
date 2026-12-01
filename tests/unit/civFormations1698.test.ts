import { describe, expect, it } from 'vitest';
import formationContract from '../../data/reference/civ-formations-contract.json';
import { civFormationContent } from '../../src/data/civFormations';
import { formationProblems } from '../../scripts/check-civ-formations.mjs';

const SOURCE_SHA = '4432ef3336185a9b0bbecabff5fe30a5ad889e13';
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
    expect(wei.routes[3]!.evidence.links?.map(({ label }) => label)).toEqual([
      '对马扎尔 15 游侠＋28 劲弩惨败（敌剩 11+28）',
      '30 鲜卑拉扯负 22 法兰克游侠（敌剩 11/22）',
    ]);
  });
});
