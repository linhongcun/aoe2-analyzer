import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadCore, loadTrees, type Core } from '../../src/data';
import type { Trees } from '../../src/domain/types';
import UnitDetail from '../../src/features/units/components/UnitDetail';

const state = vi.hoisted(() => ({ core: null as Core | null, trees: null as Trees | null }));
vi.mock('../../src/shared/utils/useCoreTrees', () => ({
  useCoreTrees: () => ({ core: { data: state.core, error: false }, trees: { data: state.trees, error: false } }),
}));
const render = (id = 280) => renderToStaticMarkup(createElement(StaticRouter, { location: `/unit/${id}` }, createElement(UnitDetail)));
const descriptionHtml = (html: string) => {
  const found = html.match(/<p class="ud-desc">([\s\S]*?)<\/p>/)?.[1];
  expect(found, '真实单位页应有来源说明').toBeDefined();
  return found!;
};
const desc = (html: string) => descriptionHtml(html).replace(/<br\s*\/?\s*>/g, '\n').replace(/<[^>]*>/g, '');
function changed(id: number, patch: Record<string, unknown>, check: (html: string) => void) {
  const original = state.core!;
  const map = { ...original.unitById, [id]: { ...original.unitById[id]!, ...patch } };
  const before = structuredClone(map);
  state.core = { ...original, unitById: map };
  try {
    check(render(id));
    expect(map).toEqual(before);
  } finally {
    state.core = original;
  }
}
beforeAll(async () => {
  state.core = await loadCore();
  state.trees = await loadTrees();
});

describe('#712 半径语义与局部说明', () => {
  it.each([
    [280, '1', '周边单位'],
    [550, '1.25', '含树木'],
    [588, '1.5', '含树木'],
  ])('真实%i投石车不渲染重复溅射区块，说明区紧凑保留溅射事实', (id, radius, level) => {
    const before = structuredClone(state.core!.unitById);
    const html = render(Number(id));
    expect(state.core!.unitById).toEqual(before);
    expect(html).not.toContain('aria-label="溅射与最小射程"');
    expect(html).toContain('data-trait="blast"');
    expect(html).toContain(`data-blast-field="radius">${radius}</strong>`);
    expect(html).toContain(level);
    const description = desc(html);
    expect(description).not.toMatch(/\([ \t]*\)|（[ \t]*）/);
    for (const name of ['大学', '修道院', ...(id === 588 ? [] : ['攻城武器厂'])]) {
      expect(description).toContain(`(${name})`);
      const building = state.core!.buildings.find((b) => b.zh === name)!;
      expect(descriptionHtml(html)).toContain(`href="/building/${building.id}"`);
    }
  });
  it.each([
    ['甲 () 乙', '甲 乙'],
    ['甲\n ()\n乙', '甲\n\n乙'],
    ['甲 （ ） 乙', '甲 乙'],
    ['甲\t()\t（）\t乙', '甲 乙'],
    ['甲 (大学)\n（修道院）  乙', '甲 (大学)\n（修道院）  乙'],
    ['甲 (） 乙', '甲 (） 乙'],
    ['甲 (\n) 乙', '甲 (\n) 乙'],
    ['甲 （\n） 乙', '甲 （\n） 乙'],
  ])('只清平衡空括号%j，保分段与有义内容', (input, expected) => changed(280, { desc: input }, (html) => expect(desc(html)).toBe(expected)));
  it('非目标源说明原样，331既有视图修正仍在', () => {
    changed(38, { desc: '甲 ()\n（ ） (大学) 乙' }, (html) => {
      expect(desc(html)).toBe('甲 ()\n（ ） (大学) 乙');
      expect(html).not.toContain('aria-label="溅射与最小射程"');
    });
    expect(desc(render(331))).toContain('打包后可移动，展开后可攻击');
    expect(state.core!.unitById[331]!.desc).toContain('组装后才能移动，拆装后即可攻击');
  });
});
