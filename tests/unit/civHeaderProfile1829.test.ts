import { resolve } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层检查脚本，无类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import { civByEn, civs, loadCore } from '../../src/data';
import { civUniqueTechs, civUniqueUnitItems } from '../../src/domain/civKit';
import type { Civ } from '../../src/domain/types';
import { CivProfileCard } from '../../src/features/civs/components/CivProfileCard';
import { CopyPageLink } from '../../src/shared/ui/DetailBlocks';

function staticClosure(entry: string): Set<string> {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  while (queue.length) {
    const current = queue.shift()!;
    if (!/\.(?:ts|tsx|js|mjs)$/.test(current)) continue;
    const edges = parseImports(resolve(current)) as Array<{ to: string | null; dynamic: boolean; typeOnly: boolean }>;
    for (const edge of edges) {
      if (!edge.to || edge.dynamic || edge.typeOnly || seen.has(edge.to)) continue;
      seen.add(edge.to);
      queue.push(edge.to);
    }
  }
  return seen;
}

function profileHtml(civ: Civ, state: 'pending' | 'error' | 'ready', uniqueUnitNames: readonly string[] = [], uniqueTechNames: readonly string[] = []) {
  return renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: `/civ/${civ.en}` },
      createElement(CivProfileCard, {
        civ,
        uniqueUnitNames,
        uniqueTechNames,
        kitPending: state === 'pending',
        kitError: state === 'error',
      }),
    ),
  );
}

function copyHtml(variant?: 'icon') {
  const CopyLink = CopyPageLink as ComponentType<{ variant?: 'icon' }>;
  const copy = createElement(CopyLink, variant ? { variant } : {});
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Aztecs' }, copy));
}

describe('issue 1829 文明页头主操作与档案数据完备性', () => {
  it('全 56 文明身份、独特单位与独特科技数据完备且分布稳定', async () => {
    const core = await loadCore();
    expect(civs).toHaveLength(56);
    const unitCountDist = new Map<number, number>();
    const threeUnitCivs: string[] = [];
    for (const civ of civs) {
      expect(civ.desc.length, `${civ.en} desc`).toBeGreaterThanOrEqual(4);
      expect(civ.desc.length, `${civ.en} desc`).toBeLessThanOrEqual(9);
      expect(civ.ty.length, `${civ.en} tags`).toBeGreaterThanOrEqual(1);
      expect(civ.ty.length, `${civ.en} tags`).toBeLessThanOrEqual(3);
      expect(civ.dlc, `${civ.en} dlc`).not.toBeNull();

      const units = civUniqueUnitItems(civ.en, core.units, core.fam);
      expect(units.length, `${civ.en} unique unit count`).toBeGreaterThanOrEqual(1);
      expect(units.length, `${civ.en} unique unit count`).toBeLessThanOrEqual(3);
      unitCountDist.set(units.length, (unitCountDist.get(units.length) ?? 0) + 1);
      if (units.length === 3) threeUnitCivs.push(civ.en);
      expect(new Set(units.map((item) => item.u.zh)).size, `${civ.en} unique unit names`).toBe(units.length);

      const techs = civUniqueTechs(civ.en, core.techs);
      expect(
        techs.map((tech) => tech.age),
        `${civ.en} unique tech ages`,
      ).toEqual([3, 4]);
      expect(new Set(techs.map((tech) => tech.zh)).size, `${civ.en} unique tech names`).toBe(2);
    }
    expect(Object.fromEntries(unitCountDist)).toEqual({ 1: 32, 2: 20, 3: 4 });
    expect(threeUnitCivs.sort()).toEqual(['Gurjaras', 'Shu', 'Wei', 'Wu']);
  });

  it('CivProfileCard 三态去除重复身份、失败不现伪 0 且静态闭包保持冷加载隔离', () => {
    const aztecs = civByEn('Aztecs')!;
    const gurjaras = civByEn('Gurjaras')!;
    const repeated = ['官方定位', '首发版本', '文明标签'];

    const pending = profileHtml(aztecs, 'pending');
    for (const text of repeated) expect(pending).not.toContain(text);
    expect(pending).toContain('正在统计…');
    expect(pending).not.toContain('独特单位');
    expect(pending).not.toContain('独特科技');

    const error = profileHtml(aztecs, 'error');
    for (const text of repeated) expect(error).not.toContain(text);
    expect(error).toContain('data-testid="civ-profile-kit-error"');
    expect(error).toContain('套件暂未加载，可在下方重试');
    expect(error).not.toContain('0 单位');
    expect(error).not.toContain('0 科技');
    expect(error).not.toContain('独特单位');
    expect(error).not.toContain('独特科技');
    for (const tool of ['builds', 'production', 'train-total', 'compare']) expect(error).toContain(`data-testid="civ-profile-tool-${tool}"`);
    expect(error).toContain('role="group"');
    expect(error).toContain('aria-labelledby="civ-profile-tools-title"');

    const ready = profileHtml(gurjaras, 'ready', ['飞轮刃投掷手', '骆驼斥候', '施里瓦姆沙骑手'], ['刹帝利', '边防部队']);
    for (const text of repeated) expect(ready).not.toContain(text);
    expect(ready).toContain('<strong class="civ-profile-count-num">3</strong> 单位');
    expect(ready).toContain('<strong class="civ-profile-count-num">2</strong> 科技');
    for (const name of ['飞轮刃投掷手', '骆驼斥候', '施里瓦姆沙骑手', '刹帝利', '边防部队']) expect(ready).toContain(`class="civ-profile-chip">${name}</span>`);
    expect(ready).toContain('快捷工具');
    expect(ready).not.toContain('ds-cta-primary');

    const closure = staticClosure('src/features/civs/components/CivProfileCard.tsx');
    expect(closure.has('src/data/core.ts')).toBe(false);
    expect(closure.has('src/shared/ui/RealCost.tsx')).toBe(false);
    expect(closure.has('src/shared/ui/sim/SimPanel.tsx')).toBe(false);
  });

  it('CopyPageLink 默认变体字节级保留文字态，图标变体独立输出无障碍与轻提示结构', () => {
    const normal = copyHtml();
    expect(normal).toContain('class="detail-copy"');
    expect(normal).toContain('<span role="status">复制链接</span>');
    expect(normal).not.toContain('is-icon-only');
    expect(normal).not.toContain('detail-copy-tip');
    expect(normal).not.toContain('detail-copy-sr');
    expect(normal).not.toContain('title="复制链接"');

    const icon = copyHtml('icon');
    expect(icon).toContain('class="detail-copy is-icon-only"');
    expect(icon).toContain('class="detail-copy-button is-icon-only"');
    expect(icon).toContain('aria-label="复制链接"');
    expect(icon).toContain('title="复制链接"');
    expect(icon).toContain('class="detail-copy-sr" role="status"');
    expect(icon).toContain('class="detail-copy-tip" aria-hidden="true"');
    expect(icon).toContain('复制链接');
  });
});
