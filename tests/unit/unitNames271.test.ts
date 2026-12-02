// issue 271：团战分工下拉同名可区分。Steve / Kent 验收由 v0300-271 e2e 覆盖；本文件守住下拉标签。
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, type Core } from '../../src/data';
import { unitOptionLabel } from '../../src/features/teamPlan/TeamPlan';
import { TEAM_PLAN_UNIT_IDS } from '../../src/domain/teamPlan';
import { civs } from '../../src/data';
import type { ProductionContext } from '../../src/domain/production';

let core: Core;
let ctx: ProductionContext;
beforeAll(async () => {
  core = await loadCore();
  ctx = { core, trees: { t: {} } } as ProductionContext;
});

describe('#271 团战分工下拉：同名单位可区分', () => {
  it('近卫军（759 兵营、41 城堡）标签不同且都含「近卫军」', () => {
    const a = core.unitById[759]!,
      b = core.unitById[41]!;
    const siblings = [a, b];
    const la = unitOptionLabel(ctx, a, siblings),
      lb = unitOptionLabel(ctx, b, siblings);
    expect(la).toContain('近卫军');
    expect(lb).toContain('近卫军');
    expect(la).not.toBe(lb);
    expect(la).toContain('兵营');
    expect(lb).toContain('城堡');
  });
  it('战车（1962 与 1759）标签不同', () => {
    const a = core.unitById[1962]!,
      b = core.unitById[1759]!;
    const siblings = [a, b];
    const la = unitOptionLabel(ctx, a, siblings),
      lb = unitOptionLabel(ctx, b, siblings);
    expect(la).toBe('战车（攻城武器厂）');
    expect(lb).toBe('战车（城堡）');
  });
  it('同组无重名时不加括号', () => {
    const u = core.unitById[36]!;
    expect(unitOptionLabel(ctx, u, [u])).toBe('手推炮');
  });
  it('任意同名组内标签互不相同', () => {
    const byZh = new Map<string, typeof core.units>();
    for (const u of core.units) {
      const list = byZh.get(u.zh) ?? [];
      list.push(u);
      byZh.set(u.zh, list);
    }
    for (const [, group] of byZh) {
      if (group.length < 2) continue;
      const labels = group.map((u) => unitOptionLabel(ctx, u, group));
      expect(new Set(labels).size, labels.join('|')).toBe(labels.length);
    }
  });
  it('精锐钦察：1233 显示「精锐钦察」，1260（库曼雇佣兵送的）显示「精锐钦察（库曼雇佣兵）」', () => {
    const other = core.units.filter((u) => !TEAM_PLAN_UNIT_IDS.includes(u.id));
    expect(unitOptionLabel(ctx, core.unitById[1233]!, other)).toBe('精锐钦察');
    expect(unitOptionLabel(ctx, core.unitById[1260]!, other)).toBe('精锐钦察（库曼雇佣兵）');
  });
  it('56 个文明：单位下拉两个分组的选项文字都不含数字、编号，组内不重复', () => {
    // 下拉选项与所选文明无关（全目录分两组），仍按文明逐个核对，防止以后改成按文明生成时漏查
    expect(civs.length).toBe(56);
    const options = core.units.filter((u) => TEAM_PLAN_UNIT_IDS.includes(u.id));
    const other = core.units.filter((u) => !TEAM_PLAN_UNIT_IDS.includes(u.id));
    expect(options.length + other.length).toBe(core.units.length);
    const bad: string[] = [];
    for (const civ of civs)
      for (const [name, group] of [
        ['本版核对', options],
        ['其它具名形态', other],
      ] as const) {
        const labels = group.map((u) => unitOptionLabel(ctx, u, group));
        for (const l of labels) if (/\d/.test(l) || /形态\s?\d|\d{3,}/.test(l)) bad.push(`${civ.en} ${name}：${l}`);
        const seen = new Set<string>();
        for (const l of labels) {
          if (seen.has(l)) bad.push(`${civ.en} ${name}：重复「${l}」`);
          seen.add(l);
        }
      }
    expect(bad).toEqual([]);
  });
});
