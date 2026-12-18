/**
 * 沙盘现金流标签本地化单测：
 * 验证 4 类原始实体 ID 占位符翻译、stripSingleCount 剥离 ×1 保留 ×2、以及语义标签完整透传。
 */
import { describe, expect, it } from 'vitest';
import { CORE } from '../../src/data/core';
import { formatCashflowEventLabel, formatCashflowLabel } from '../../src/features/builds/custom/sandboxCashflowLabel';

describe('formatCashflowLabel', () => {
  it('本地化建筑、单位、科技与升级全部 4 类原始占位符（含/不含 ×1 与 ×2）', () => {
    const farmZh = CORE.buildingById[50]!.zh;
    const barracksZh = CORE.buildingById[12]!.zh;
    const knightZh = CORE.unitById[38]!.zh;
    const monkZh = CORE.unitById[125]!.zh;
    const horseCollarZh = CORE.techById[14]!.zh;
    const maaZh = CORE.unitById[75]!.zh;

    expect(formatCashflowLabel('建筑 50', CORE)).toBe(farmZh);
    expect(formatCashflowLabel('建筑 12', CORE)).toBe(barracksZh);
    expect(formatCashflowLabel('建筑 50 ×1', CORE)).toBe(`${farmZh} ×1`);
    expect(formatCashflowLabel('建筑 50 ×2', CORE)).toBe(`${farmZh} ×2`);

    expect(formatCashflowLabel('单位 38', CORE)).toBe(knightZh);
    expect(formatCashflowLabel('单位 38 ×1', CORE)).toBe(`${knightZh} ×1`);
    expect(formatCashflowLabel('单位 125 ×1', CORE)).toBe(`${monkZh} ×1`);
    expect(formatCashflowLabel('单位 38 ×2', CORE)).toBe(`${knightZh} ×2`);

    expect(formatCashflowLabel('科技 14', CORE)).toBe(horseCollarZh);
    expect(formatCashflowLabel('升级 75', CORE)).toBe(`升级${maaZh}`);

    // 未知 ID 或缺 core 时安全回退原串不崩溃
    expect(formatCashflowLabel('建筑 999999', CORE)).toBe('建筑 999999');
    expect(formatCashflowLabel('单位 999999 ×1', CORE)).toBe('单位 999999 ×1');
    expect(formatCashflowLabel('科技 999999', CORE)).toBe('科技 999999');
    expect(formatCashflowLabel('升级 999999', CORE)).toBe('升级 999999');
    expect(formatCashflowLabel('建筑 50')).toBe('建筑 50');
  });

  it('stripSingleCount 仅剥离尾部 ×1，保留 ×2 等多数量后缀', () => {
    const farmZh = CORE.buildingById[50]!.zh;
    const knightZh = CORE.unitById[38]!.zh;
    const monkZh = CORE.unitById[125]!.zh;

    expect(formatCashflowLabel('单位 38 ×1', CORE, { stripSingleCount: true })).toBe(knightZh);
    expect(formatCashflowLabel('单位 125 ×1', CORE, { stripSingleCount: true })).toBe(monkZh);
    expect(formatCashflowLabel('村民 ×1', CORE, { stripSingleCount: true })).toBe('村民');
    expect(formatCashflowLabel('自动补房 ×1', CORE, { stripSingleCount: true })).toBe('自动补房');
    expect(formatCashflowLabel('建筑 50 ×1', CORE, { stripSingleCount: true })).toBe(farmZh);

    // ×2 / ×10 必须保留，不能误剥
    expect(formatCashflowLabel('建筑 50 ×2', CORE, { stripSingleCount: true })).toBe(`${farmZh} ×2`);
    expect(formatCashflowLabel('单位 38 ×2', CORE, { stripSingleCount: true })).toBe(`${knightZh} ×2`);
    expect(formatCashflowLabel('房屋 ×2', CORE, { stripSingleCount: true })).toBe('房屋 ×2');
    expect(formatCashflowLabel('村民 ×10', CORE, { stripSingleCount: true })).toBe('村民 ×10');

    // 无 core 时仍可剥离已有中文串的 ×1
    expect(formatCashflowLabel('村民 ×1', undefined, { stripSingleCount: true })).toBe('村民');
  });

  it('完整透传已有中文语义标签，不覆写自动续田/补房/市场手数/次金采矿营地', () => {
    const preserved = [
      '自动续田',
      '自动补房 ×1',
      '自动铺田 ×1',
      '市场买入石料（第 1 手）',
      '市场卖出食物（第 2 手）',
      '次金采矿营地',
      '次金聚落',
      '首座城镇中心',
      '织布机',
      '封建时代',
      '城堡时代',
      '食物交存',
      '升代赠资',
    ];
    for (const label of preserved) {
      expect(formatCashflowLabel(label, CORE)).toBe(label);
    }
  });

  it('formatCashflowEventLabel 先本地化实体占位符再拼接建营来源与多工种归属括号，旧记录缺归属省括号', () => {
    const lumberZh = CORE.buildingById[562]!.zh;
    const miningZh = CORE.buildingById[584]!.zh;
    const muleZh = CORE.buildingById[1808]!.zh;
    const settlementZh = CORE.buildingById[2556]!.zh;

    expect(
      formatCashflowEventLabel(
        { labelZh: '建筑 562', kind: 'auto_camp', entityId: 562, campSource: 'auto_camp', campTask: 'wood' },
        CORE,
      ),
    ).toBe(`自动增营 · ${lumberZh}`);
    expect(
      formatCashflowEventLabel(
        { labelZh: '建筑 584', kind: 'build_foundation', entityId: 584, campSource: 'step', campTask: 'gold' },
        CORE,
      ),
    ).toBe(`规划建营 · ${miningZh}（采金）`);
    expect(
      formatCashflowEventLabel(
        { labelZh: '建筑 1808', kind: 'auto_camp', entityId: 1808, campSource: 'auto_camp', campTask: 'stone' },
        CORE,
      ),
    ).toBe(`自动增营 · ${muleZh}（采石）`);
    expect(
      formatCashflowEventLabel(
        { labelZh: '建筑 2556', kind: 'auto_camp', entityId: 2556, campSource: 'auto_camp', campTask: 'wood' },
        CORE,
      ),
    ).toBe(`自动增营 · ${settlementZh}（伐木）`);
    // 旧记录缺失 campTask 时安全省略用途括号
    expect(
      formatCashflowEventLabel(
        { labelZh: '建筑 584', kind: 'auto_camp', entityId: 584, campSource: 'auto_camp' },
        CORE,
      ),
    ).toBe(`自动增营 · ${miningZh}`);
  });
});
