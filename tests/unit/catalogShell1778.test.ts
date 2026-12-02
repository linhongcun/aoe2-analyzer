import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { buildFamilies, unitCount } from '../../src/domain/family';
import type { Unit } from '../../src/domain/types';
import { CatalogShell, CatalogViewToggle } from '../../src/shared/ui/CatalogShell';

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

  it('shell 首帧直接渲染构建期计数，tab 顺序与当前项唯一', () => {
    const html = renderToStaticMarkup(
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
    expect(html).toContain('aria-label="百科目录"');
    expect((html.match(/aria-current="page"/g) ?? []).length).toBe(1);
    const order = ['文明', '单位', '建筑', '科技', '地图', '文明加成'].map((label) => html.indexOf(`<span class="cat-tab-label">${label}</span>`));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('CatalogViewToggle 使用精确文案与按压状态', () => {
    const html = renderToStaticMarkup(createElement(CatalogViewToggle, { value: 'compact', onChange: () => undefined }));
    expect(html).toContain('aria-label="显示视图"');
    expect(html).toContain('网格');
    expect(html).toContain('紧凑');
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(1);
  });

  it('shell 不静态依赖核心数据或 JSON', () => {
    const source = readFileSync('src/shared/ui/CatalogShell.tsx', 'utf8');
    expect(source).not.toMatch(/data\/core|data\/raw|data\/game|\.json/);
    expect(source).not.toContain('useCore');
    expect(source).not.toContain('useLayoutEffect');
  });
});
