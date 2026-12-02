// issue 271：单位下拉同名可区分；本文件守住下拉标签。
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, type Core } from '../../src/data';
import { unitOptionLabel } from '../../src/domain/unitOptionLabel';
import { civs } from '../../src/data';
import type { ProductionContext } from '../../src/domain/production';

let core: Core;
let ctx: ProductionContext;
beforeAll(async () => {
  core = await loadCore();
  ctx = { core, trees: { t: {} } } as ProductionContext;
});

describe('#271 单位下拉：同名单位可区分', () => {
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
    expect(unitOptionLabel(ctx, core.unitById[1233]!, core.units)).toBe('精锐钦察');
    expect(unitOptionLabel(ctx, core.unitById[1260]!, core.units)).toBe('精锐钦察（库曼雇佣兵）');
  });
  it('56 个文明：全目录单位下拉选项文字不含数字编号且互不重复', () => {
    expect(civs.length).toBe(56);
    const labels = core.units.map((u) => unitOptionLabel(ctx, u, core.units));
    const bad: string[] = [];
    for (const l of labels) if (/\d/.test(l) || /形态\s?\d|\d{3,}/.test(l)) bad.push(l);
    expect(new Set(labels).size).toBe(labels.length);
    expect(bad).toEqual([]);
  });
});
