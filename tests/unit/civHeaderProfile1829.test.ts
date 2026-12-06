import { resolve } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { To } from 'react-router-dom';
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

function profileHtml(civ: Civ, formationCount: number, formationAges: readonly (2 | 3 | 4)[], formationsTo?: To) {
  return renderToStaticMarkup(
    createElement(
      StaticRouter,
      { location: `/civ/${civ.en}` },
      createElement(CivProfileCard, {
        civ,
        formationCount,
        formationAges,
        formationsTo,
      }),
    ),
  );
}

function copyHtml(variant?: 'icon') {
  const CopyLink = CopyPageLink as ComponentType<{ variant?: 'icon' }>;
  const copy = createElement(CopyLink, variant ? { variant } : {});
  return renderToStaticMarkup(createElement(StaticRouter, { location: '/civ/Aztecs' }, copy));
}

describe('issue 1829 / 1934 文明页头主操作与右栏「准备一局」去重', () => {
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

  it('CivProfileCard 渲染「准备一局」、阵容直达、海军/常规差异、0 套回退态与冷加载隔离', () => {
    const saxons = civByEn('Saxons')!;
    const armenians = civByEn('Armenians')!;
    const aztecs = civByEn('Aztecs')!;
    const britons = civByEn('Britons')!;
    const wu = civByEn('Wu')!;
    const forbiddenCommon = [
      '官方定位',
      '首发版本',
      '文明标签',
      '文明档案',
      '特色套件',
      '正在统计…',
      '套件暂未加载',
      '独特单位',
      '独特科技',
      'civ-profile-kit-count',
      'civ-profile-kit-error',
      'civ-profile-chip',
      'ds-cta-primary',
    ];

    // 1. 常规文明（撒克逊人：3 套帝王时代）
    const saxonsHtml = profileHtml(saxons, 3, [4], { pathname: '/civ/Saxons', search: '?civList=dlc%3D13', hash: '#formations' });
    for (const text of [...forbiddenCommon, '扈从部队', '神职人员招募', '盾墙', '海战']) {
      expect(saxonsHtml).not.toContain(text);
    }
    expect(saxonsHtml).toContain('id="civ-profile-title"');
    expect(saxonsHtml).toContain('准备一局');
    expect(saxonsHtml).toContain('data-testid="civ-profile-prep"');
    expect(saxonsHtml).toContain('本页配兵参考');
    expect(saxonsHtml).toContain('data-testid="civ-profile-formations-jump"');
    expect(saxonsHtml).toContain('href="/civ/Saxons?civList=dlc%3D13#formations"');
    expect(saxonsHtml).toContain(
      '<span class="civ-prep-title">推荐阵容</span> <span class="civ-prep-count num nw" data-testid="civ-profile-formations-count">3 套</span>',
    );
    expect(saxonsHtml).toContain('data-testid="civ-profile-formations-meta">帝王时代 · 含短板与实算</span>');
    expect(saxonsHtml).toContain('id="civ-profile-tools-title"');
    expect(saxonsHtml).toContain('带入工具实算 · 撒克逊人');
    expect(saxonsHtml).toContain('role="group"');
    expect(saxonsHtml).toContain('aria-labelledby="civ-profile-tools-title"');
    expect(saxonsHtml).toContain('data-testid="civ-profile-tool-builds"');
    expect(saxonsHtml).toContain('href="/sandbox?civ=Saxons"');
    expect(saxonsHtml).toContain('开局流程</span> <span class="civ-tool-desc">看升时代时点与分步配村</span>');
    expect(saxonsHtml).toContain('data-testid="civ-profile-tool-production"');
    expect(saxonsHtml).toContain('href="/production?civ=Saxons"');
    expect(saxonsHtml).toContain('持续生产</span> <span class="civ-tool-desc">算不停出兵所需村民配比</span>');
    expect(saxonsHtml).toContain('data-testid="civ-profile-tool-train-total"');
    expect(saxonsHtml).toContain('href="/production?mode=train-total&amp;civ=Saxons"');
    expect(saxonsHtml).toContain('训练总价</span> <span class="civ-tool-desc">算指定兵量资源与训练耗时</span>');
    expect(saxonsHtml).toContain('data-testid="civ-profile-tool-compare"');
    expect(saxonsHtml).toContain('href="/compare?a=Saxons"');
    expect(saxonsHtml).toContain('对照对手与陆战 <span class="num nw">7 维</span>客观能力');

    // 2. 海军文明（亚美尼亚与吴：自动提示海战 6 维，零独特单位/科技名）
    const armeniansHtml = profileHtml(armenians, 2, [4]);
    for (const text of [...forbiddenCommon, '复合弓箭手', '牧师战士', '奇里乞亚舰队', '费雷特斯']) {
      expect(armeniansHtml).not.toContain(text);
    }
    expect(armeniansHtml).toContain('带入工具实算 · 亚美尼亚');
    expect(armeniansHtml).toContain('对照对手与陆战 <span class="num nw">7 维</span>、海战 <span class="num nw">6 维</span>');
    expect(armeniansHtml).toContain('href="/compare?a=Armenians"');

    const wuHtml = profileHtml(wu, 2, [4]);
    for (const text of [...forbiddenCommon, '剑士', '火焰弓箭手', '孙坚', '赤壁战术', '卧虎']) {
      expect(wuHtml).not.toContain(text);
    }
    expect(wuHtml).toContain('带入工具实算 · 吴');
    expect(wuHtml).toContain('对照对手与陆战 <span class="num nw">7 维</span>、海战 <span class="num nw">6 维</span>');

    // 3. 多时代去重升序与单时代、无时代回退
    const aztecsHtml = profileHtml(aztecs, 2, [4, 3, 4]);
    expect(aztecsHtml).toContain('data-testid="civ-profile-formations-meta">城堡、帝王时代 · 含短板与实算</span>');
    const britonsHtml = profileHtml(britons, 1, [2]);
    expect(britonsHtml).toContain('data-testid="civ-profile-formations-count">1 套</span>');
    expect(britonsHtml).toContain('data-testid="civ-profile-formations-meta">封建时代 · 含短板与实算</span>');
    const noAgesHtml = profileHtml(britons, 1, []);
    expect(noAgesHtml).toContain('data-testid="civ-profile-formations-meta">含主力配兵、短板与实算</span>');

    // 4. formationCount === 0 防御回退态（无 0 套、无跳转链、无报错红框，四工具仍可用）
    const emptyHtml = profileHtml(saxons, 0, []);
    for (const text of forbiddenCommon) expect(emptyHtml).not.toContain(text);
    expect(emptyHtml).toContain('data-testid="civ-profile-formations-empty"');
    expect(emptyHtml).toContain('本页暂未整理参考阵容，可先查看下方科技树或使用工具实算。');
    expect(emptyHtml).not.toContain('data-testid="civ-profile-formations-jump"');
    expect(emptyHtml).not.toContain('data-testid="civ-profile-formations-count"');
    expect(emptyHtml).not.toContain('0 套');
    for (const tool of ['builds', 'production', 'train-total', 'compare']) {
      expect(emptyHtml).toContain(`data-testid="civ-profile-tool-${tool}"`);
    }

    // 5. AC7 冷加载隔离：零静态导入 core.ts / RealCost / SimPanel / buildSim / civ_evaluation.json
    const closure = staticClosure('src/features/civs/components/CivProfileCard.tsx');
    expect(closure.has('src/data/core.ts')).toBe(false);
    expect(closure.has('src/shared/ui/RealCost.tsx')).toBe(false);
    expect(closure.has('src/shared/ui/sim/SimPanel.tsx')).toBe(false);
    expect(closure.has('src/domain/buildSim.ts')).toBe(false);
    expect(closure.has('data/content/civ_evaluation.json')).toBe(false);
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
