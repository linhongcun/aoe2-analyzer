import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { buildTechCostChangeView, buildTechPopulationChangeView } from '../../src/domain/techDetailCost';
import { techEffectEntries } from '../../src/domain/techDetailView';
import { buildTechHeroEffectLead, buildTechHeroShortEffect, normalizeTechHeroDescription } from '../../src/features/techs/logic/techDetailSummary';

const STRUCTURED_IDS = [
  4, 5, 6, 7, 8, 11, 22, 24, 39, 48, 49, 50, 51, 54, 59, 67, 68, 74, 75, 76, 77, 80, 81, 82, 211, 212, 213, 215, 219, 230, 231, 249, 252, 280, 321, 322, 373,
  374, 375, 435, 436, 440, 460, 461, 462, 463, 464, 482, 486, 489, 491, 492, 507, 515, 517, 574, 577, 602, 622, 626, 627, 628, 685, 686, 687, 688, 689, 691,
  692, 757, 784, 832, 833, 836, 875, 884, 902, 907, 908, 921, 922, 996, 1062, 1365, 1366, 1392, 1404, 1452, 1491,
] as const;

const STRUCTURED_EMPTY_FOR_DESCRIPTION_IDS = [3, 10, 47, 52, 63, 140, 199, 200, 201, 377, 379, 380, 437, 445, 454, 516, 608, 624, 883, 923, 1483] as const;
const COST_PREVIEW_IDS = [455, 488, 499, 514, 625, 782, 785, 835, 1380, 1496] as const;
const POP_PREVIEW_IDS = [834, 924] as const;

function leadFor(id: number) {
  const tech = CORE.techById[id]!;
  return buildTechHeroEffectLead(tech, techEffectEntries(tech, CORE.units, CORE.buildings));
}

describe('科技详情页头效果摘要全覆盖', () => {
  it('全库 199 项零空值，并按结构化、游戏说明、近似与资料边界精确分桶', () => {
    expect(CORE.techs).toHaveLength(199);
    const rows = CORE.techs.map((tech) => {
      const entries = techEffectEntries(tech, CORE.units, CORE.buildings);
      const lead = buildTechHeroEffectLead(tech, entries);
      return { tech, entries, lead };
    });

    for (const row of rows) {
      expect(row.lead.text.trim(), `${row.tech.id} ${row.tech.zh}`).not.toBe('');
      expect(row.lead.badge.trim(), `${row.tech.id} ${row.tech.zh}`).not.toBe('');
      expect(buildTechHeroShortEffect(row.tech, row.entries)).toBe(row.lead.text);
    }

    expect(
      rows
        .filter((row) => row.lead.kind === 'structured')
        .map((row) => row.tech.id)
        .sort((a, b) => a - b),
    ).toEqual([...STRUCTURED_IDS]);
    expect(rows.filter((row) => row.lead.kind === 'structured')).toHaveLength(89);
    expect(rows.filter((row) => row.entries.length === 0)).toHaveLength(89);
    expect(rows.filter((row) => row.entries.length === 0 && row.lead.kind === 'structured')).toEqual([]);
    expect(
      rows
        .filter((row) => row.entries.length > 0 && row.lead.kind !== 'structured')
        .map((row) => row.tech.id)
        .sort((a, b) => a - b),
    ).toEqual([...STRUCTURED_EMPTY_FOR_DESCRIPTION_IDS]);
    expect(rows.filter((row) => row.lead.kind === 'description')).toHaveLength(108);
    expect(rows.filter((row) => row.lead.kind === 'approximate').map((row) => row.tech.id)).toEqual([437]);
    expect(rows.filter((row) => row.lead.kind === 'boundary').map((row) => row.tech.id)).toEqual([408]);
  });

  it('局部预览 12 项不改变页头来源判定，正文分流仍按原始规则空值判定', () => {
    const costIds = COST_PREVIEW_IDS.filter((id) => buildTechCostChangeView(CORE.techById[id]!, false, CORE, null));
    const popIds = POP_PREVIEW_IDS.filter((id) => buildTechPopulationChangeView(CORE.techById[id]!, false, CORE, null));
    expect(costIds).toEqual([...COST_PREVIEW_IDS]);
    expect(popIds).toEqual([...POP_PREVIEW_IDS]);
    for (const id of [...COST_PREVIEW_IDS, ...POP_PREVIEW_IDS]) {
      expect(leadFor(id).kind, String(id)).toBe('description');
      expect(leadFor(id).badge, String(id)).toBe('游戏说明');
    }
  });

  it('代表科技逐字命中，中型战船补说明但结构化规则仍为零', () => {
    expect(leadFor(202)).toMatchObject({ kind: 'description', badge: '游戏说明', text: '村民采集木材的速度 +20%。' });
    expect(leadFor(625).text).toBe('生产民兵系消耗额外食物，而不消耗黄金。');
    expect(leadFor(834).text).toBe('村民和僧侣所占人口空间 -10%。');
    expect(leadFor(47).text).toContain('用于火药单位');
    expect(leadFor(52).text).toContain('楼船可发射火箭');
    expect(leadFor(624).text).toBe('码头升级为巨港。');
    expect(leadFor(140).text).toBe('将防卫塔升级为更强大的瞭望箭塔。');
    expect(leadFor(34)).toMatchObject({
      kind: 'description',
      text: '升级箭船、火攻箭船和巨舰。让你能建造战船、喷火船和战争巨舰，它们更强大，护甲更好。',
    });
    expect(techEffectEntries(CORE.techById[34]!, CORE.units, CORE.buildings)).toHaveLength(0);
  });

  it('长说明整理换行且救赎不再使用指路语', () => {
    for (const id of [101, 102, 103, 316]) {
      const lead = leadFor(id);
      expect(lead.kind, String(id)).toBe('description');
      expect(lead.text).not.toContain('\n');
      expect(lead.text).toBe(normalizeTechHeroDescription(CORE.techById[id]!.desc));
    }
    expect(leadFor(316).text).toContain('僧侣可以招降敌人的攻城武器和建筑');
    expect(leadFor(316).text).not.toContain('详见游戏说明');
    expect(leadFor(101).text).toContain('两个黑暗时代建筑');
  });

  it('扳指近似、间谍资料边界与既有结构化短摘保持诚实区分', () => {
    expect(leadFor(437)).toMatchObject({ kind: 'approximate', badge: '游戏内说明（近似）' });
    expect(leadFor(437).text).toContain('弓兵单位的攻击速度 +15%。');
    expect(leadFor(437).text).toContain('精确攻击间隔以「效果与依据」中的系数为准。');

    expect(leadFor(408)).toMatchObject({
      kind: 'boundary',
      badge: '游戏说明 · 资料边界',
      text: '间谍按敌方村民人数计费，叛徒按模式单独计费。当前版本的游戏说明不完整。',
    });
    expect(leadFor(408).text).not.toContain('村民需');

    expect(leadFor(435)).toMatchObject({ kind: 'structured', badge: '结构化效果', text: '骑乘单位生命值 +20。' });
    expect(leadFor(213).text).toBe('村民与骡车移速 ×1.10；另有村民运载量提升说明。');
    expect(leadFor(22).text).toBe('+15 生命值，+1 近战护甲，+2 穿刺护甲。');
  });
});
