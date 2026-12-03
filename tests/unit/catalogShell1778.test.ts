import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { buildFamilies, unitCount } from '../../src/domain/family';
import type { Unit } from '../../src/domain/types';
import BonusList from '../../src/features/bonuses/components/BonusList';
import { CatalogShell, CatalogViewToggle } from '../../src/shared/ui/CatalogShell';

function renderServerMarkup(markup: ReactElement) {
  const unexpected: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    const text = args.map(String).join(' ');
    if (!text.includes('useLayoutEffect does nothing on the server')) unexpected.push(text);
  });
  let html: string | undefined;
  try {
    html = renderToStaticMarkup(markup);
  } finally {
    spy.mockRestore();
  }
  expect(unexpected).toEqual([]);
  return html!;
}

describe('CatalogShell issue 1778', () => {
  it('六类计数由构建期数据单源派生', () => {
    const civRows = JSON.parse(readFileSync('data/game/civs.json', 'utf8')) as { bon?: unknown[]; tb?: unknown }[];
    const units = JSON.parse(readFileSync('data/game/units.json', 'utf8')) as Unit[];
    const techs = JSON.parse(readFileSync('data/game/techs.json', 'utf8')) as unknown[];
    const buildings = JSON.parse(readFileSync('data/game/buildings.json', 'utf8')) as unknown[];
    const maps = JSON.parse(readFileSync('data/game/mapCatalog.json', 'utf8')) as { maps: unknown[] };
    const bonuses = civRows.reduce((total, civ) => total + (civ.bon?.length ?? 0) + (civ.tb ? 1 : 0), 0);
    expect(__CATALOG_COUNTS__).toMatchObject({
      civs: civRows.length,
      units: unitCount(units, buildFamilies(units, Object.fromEntries(units.map((unit) => [unit.id, unit])))),
      buildings: buildings.length,
      techs: techs.length,
      maps: maps.maps.length,
      bonuses,
    });
    expect(__CATALOG_COUNTS__).toMatchObject({ civs: 56, units: 163, buildings: 38, techs: 199, maps: 83, bonuses: 281 });
  });

  it('shell 首帧直接渲染构建期计数，无重复目录切换条或死文案', () => {
    const html = renderServerMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/units'] },
        createElement(CatalogShell, {
          current: 'units',
          title: '单位',
          en: 'Units',
          description: '查找单位并打开详情。',
          metricUnit: '个单位系列',
          metricNote: '按升级系列折叠计数',
        }),
      ),
    );
    expect(html).toContain('<strong class="num nw">163</strong>');
    expect(html).not.toContain('<strong class="num nw">0</strong>');
    expect(html).not.toContain('cat-tabs');
    expect(html).not.toContain('aria-label="百科目录"');
    expect(html).not.toContain('目录数据快照');
    expect(html).not.toContain('cat-context-link');
  });

  it('传入上下文互链时渲染动态计数、图标与目标地址', () => {
    const html = renderServerMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: ['/civs'] },
        createElement(CatalogShell, {
          current: 'civs',
          title: '文明',
          en: 'Civilizations',
          description: '直接查找，或按所需单位与科技缩小范围。',
          metricUnit: '个文明',
          metricNote: '基于静态游戏数据',
          contextLink: {
            to: '/bonuses',
            icon: 'crown',
            label: '按文明加成反查',
            count: `${__CATALOG_COUNTS__.bonuses} 条`,
          },
        }),
      ),
    );
    expect(html).toContain('class="cat-context-link"');
    expect(html).toContain('href="/bonuses"');
    expect(html).toContain('按文明加成反查');
    expect(html).toContain('<span class="cat-context-count num nw">281 条</span>');
    expect(html).toContain('cat-context-icon');
    expect(html).toContain('cat-context-arrow');
  });

  it('文明加成目录 SSR 渲染回文明互链与精简简介', () => {
    const html = renderServerMarkup(createElement(MemoryRouter, { initialEntries: ['/bonuses'] }, createElement(BonusList)));
    expect(html).toContain('href="/civs"');
    expect(html).toContain('浏览全部文明');
    expect(html).toContain('<span class="cat-context-count num nw">56 个</span>');
    expect(html).toContain('按文明分组浏览全部文明与团队加成；1v1 下团队加成对本方常驻生效。');
    expect(html).not.toContain('56 个文明的');
    expect(html).not.toContain('281 条</span>文明与团队加成');
  });

  it('CatalogViewToggle 使用精确文案与按压状态', () => {
    const html = renderToStaticMarkup(createElement(CatalogViewToggle, { value: 'compact', onChange: () => undefined }));
    expect(html).toContain('aria-label="显示视图"');
    expect(html).toContain('网格');
    expect(html).toContain('紧凑');
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
  });

  it('shell 不静态依赖核心数据或 JSON，且无旧切换条实现残留', () => {
    const source = readFileSync('src/shared/ui/CatalogShell.tsx', 'utf8');
    expect(source).not.toMatch(/data\/core|data\/raw|data\/game|\.json/);
    expect(source).not.toContain('useCore');
    expect(source).not.toContain('useLayoutEffect');
    expect(source).not.toContain('CATALOG_KEYS');
    expect(source).not.toContain('cat-tabs');
    expect(source).not.toContain('目录数据快照');
    expect(source).not.toContain('useEffect');
    expect(source).not.toContain('useRef');
  });
});
