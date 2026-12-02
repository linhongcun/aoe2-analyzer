import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadCore, loadTrees } from '../../src/data';
import { buildsPath } from '../../src/domain/buildRoute';
import { TECH_AVAILABILITY } from '../../src/domain/techAvailability';
import { buildCivRankSimHref } from '../../src/domain/unitCivRank';
import { BuildContext } from '../../src/features/builds/BuildContext';
import TechDetail from '../../src/features/techs/components/TechDetail';
import UnitDetail from '../../src/features/units/components/UnitDetail';
import { LAZY_COMPONENTS, PAGES, SEARCH_QUICK_KEYS, SECTION_GROUPS } from '../../src/shared/nav/pageRegistry';
import { HOME_GROUPS, QUICK_TOOL_KEYS, QUICK_TOOL_SECTIONS, SEARCH_QUICK_SECTIONS, navPlacement } from '../../src/shared/nav/sections';

const RETIRED_PATHS = [
  '/matchup',
  '/matchup/scouting',
  '/matchup/mixed-army',
  '/matchup/castle-defense',
  '/scouting',
  '/mixed-army',
  '/castle-defense',
] as const;

beforeAll(async () => {
  await loadCore();
  await loadTrees();
});

describe('#1754 下线对局助手与 3 个情境卡子页', () => {
  it('7 条退役路径统一登记为 redirect 到首页且无死元信息或查询透传', () => {
    for (const path of RETIRED_PATHS) {
      const def = PAGES.find((page) => page.path === path);
      expect(def, path).toBeDefined();
      expect(def!.kind, path).toBe('redirect');
      expect(def!.redirectTo, path).toBe('/');
      expect(def!.entry, path).toBe('none');
      expect(def!.entryReason?.trim().length, path).toBeGreaterThan(0);
      expect(def!.lane, path).toBeUndefined();
      expect(def!.metaTitle, path).toBeUndefined();
      expect(def!.metaDescription, path).toBeUndefined();
      expect(def!.redirectKeepSearch, path).toBeUndefined();
      expect(navPlacement(path), path).toEqual({ type: 'none' });
    }
    expect(navPlacement('/matchup/ops1754-unknown')).toEqual({ type: 'none' });
  });

  it('分组顺序、文案、快捷入口与懒加载清单准确收口', () => {
    expect(SECTION_GROUPS[0].key).toBe('match');
    expect(SECTION_GROUPS[0].desc).toBe('规划开局、应对局面和复盘。');
    expect(SECTION_GROUPS[0].order).toEqual(['start', 'builds', 'team-fit', 'match-review']);
    expect(HOME_GROUPS[0]!.sections.map((s) => s.key)).toEqual(['start', 'builds', 'team-fit', 'match-review']);

    expect(SEARCH_QUICK_KEYS).toEqual(['duel', 'production', 'simulator', 'compare', 'civs']);
    expect(SEARCH_QUICK_SECTIONS.map((s) => s.key)).toEqual(['duel', 'production', 'simulator', 'compare', 'civs']);
    expect(QUICK_TOOL_KEYS).toEqual(['duel', 'production', 'simulator', 'compare']);
    expect(QUICK_TOOL_SECTIONS.map((s) => s.key)).toEqual(['duel', 'production', 'simulator', 'compare']);

    expect(LAZY_COMPONENTS).toHaveLength(32);
    for (const retired of ['Matchup', 'Scouting', 'MixedArmy', 'CastleDefense']) {
      expect(LAZY_COMPONENTS as readonly string[]).not.toContain(retired);
    }

    const startDef = PAGES.find((p) => p.key === 'start');
    expect(startDef?.metaDescription).toBe('记下这局的模式、地图和文明，再转到文明搭配和开局流程。这里不估算胜率。');
  });

  it('buildsPath 仅编码有效文明参数并忽略空白', () => {
    expect(buildsPath()).toBe('/builds');
    expect(buildsPath('')).toBe('/builds');
    expect(buildsPath('   ')).toBe('/builds');
    expect(buildsPath('Mongols')).toBe('/builds?civ=Mongols');
    expect(buildsPath(' Franks ')).toBe('/builds?civ=Franks');
  });

  it('BuildContext 严格守卫：纯退役参数不渲染空 nav，有效 civ/bo 保持保留入口', () => {
    const renderCtx = (query: string) =>
      renderToStaticMarkup(createElement(StaticRouter, { location: `/builds?${query}` }, createElement(BuildContext, { params: new URLSearchParams(query) })));

    expect(renderCtx('')).toBe('');
    expect(renderCtx('from=matchup')).toBe('');
    expect(renderCtx('from=matchup&me=Mongols&opp=Chinese')).toBe('');
    expect(renderCtx('civ=NotACiv&from=matchup')).toBe('');

    const civOnly = renderCtx('civ=Mongols&from=matchup&opp=Chinese');
    expect(civOnly).toContain('aria-label="对阵相关入口"');
    expect(civOnly).toContain('href="/civ/Mongols"');
    expect(civOnly).toContain('蒙古');
    expect(civOnly).not.toContain('回对局助手');
    expect(civOnly).not.toContain('/matchup');

    const withBo = renderCtx('bo=scouts-18&civ=Mongols&from=matchup');
    expect(withBo).toContain('href="/civ/Mongols"');
    expect(withBo).toContain('href="/builds?civ=Mongols"');
    expect(withBo).toContain('查看全部开局');
    expect(withBo).not.toContain('回对局助手');

    const boOnly = renderCtx('bo=scouts-18');
    expect(boOnly).toContain('href="/builds"');
    expect(boOnly).toContain('查看全部开局');
    expect(boOnly).not.toContain('href="/civ/');
  });

  it('UnitDetail 与 TechDetail 携带退役 me/opp 参数时不渲染回对局助手，无有效入口不留空 nav', () => {
    const renderUnit = (location: string) =>
      renderToStaticMarkup(
        createElement(StaticRouter, { location }, createElement(Routes, null, createElement(Route, { path: '/unit/:id', element: createElement(UnitDetail) }))),
      );
    const renderTech = (location: string) =>
      renderToStaticMarkup(
        createElement(StaticRouter, { location }, createElement(Routes, null, createElement(Route, { path: '/tech/:id', element: createElement(TechDetail) }))),
      );

    const archerWithLegacy = renderUnit('/unit/4?civ=Mongols&from=matchup&me=Mongols&opp=Chinese');
    expect(archerWithLegacy).not.toContain('回对局助手');
    expect(archerWithLegacy).not.toContain('/matchup');

    const monkLegacyNoCiv = renderUnit('/unit/125?from=matchup&me=Mongols&opp=Chinese');
    expect(monkLegacyNoCiv).not.toContain('回对局助手');
    expect(monkLegacyNoCiv).not.toContain('aria-label="本页相关工具"');

    const techWithCiv = renderTech('/tech/22?civ=Mongols&me=Mongols&opp=Chinese');
    expect(techWithCiv).toContain('aria-label="文明相关入口"');
    expect(techWithCiv).toContain('href="/civ/Mongols"');
    expect(techWithCiv).not.toContain('回对局助手');
    expect(techWithCiv).not.toContain('/matchup');

    const techNoCiv = renderTech('/tech/22?me=Mongols&opp=Chinese');
    expect(techNoCiv).not.toContain('回对局助手');
    expect(techNoCiv).not.toContain('aria-label="文明相关入口"');
    expect(techNoCiv).not.toContain('aria-label="对阵相关入口"');
  });

  it('buildCivRankSimHref 输出纯净 tab=sim 且不透传 me/opp', () => {
    expect(buildCivRankSimHref(5, { civ: 'Hindustanis', simTechIds: [211, 212, 219, 507] }, 4)).toBe('/unit/5/Hindustanis/4/211,212,219,507/?tab=sim');
  });

  it('竞技场与游牧地图战术卡不再引用 /matchup/castle-defense 且前堡机制文案已收口', () => {
    const arenaRaw = readFileSync('data/content/map-tactics-arena.json', 'utf8');
    const nomadRaw = readFileSync('data/content/map-tactics-nomad.json', 'utf8');
    expect(arenaRaw).not.toContain('/matchup/castle-defense');
    expect(nomadRaw).not.toContain('/matchup/castle-defense');
    expect(arenaRaw).not.toContain('城堡前置应对');
    expect(nomadRaw).not.toContain('城堡前置应对');

    const arena = JSON.parse(arenaRaw) as {
      maps: { arena: { tactics: { id: string; mechanics: string[]; tools: { to: string }[] }[] } };
    };
    const forwardCastle = arena.maps.arena.tactics.find((t) => t.id === 'arena-forward-castle');
    expect(forwardCastle).toBeDefined();
    expect(forwardCastle!.mechanics[1]).toBe('强迫对手立刻暂停经济扩展、内撤农田或起防守城堡应对。');
    expect(forwardCastle!.tools.some((t) => t.to === '/siege')).toBe(true);
  });

  it('techAvailability 消费登记与派生数据键数精确收口（863 / 304）', () => {
    expect(TECH_AVAILABILITY.techAvailable.consumer).toBe('src/domain/civFormations.ts');

    const pageMetadata = JSON.parse(readFileSync('data/game/page-metadata.json', 'utf8')) as Record<string, unknown>;
    expect(Object.keys(pageMetadata)).toHaveLength(863);
    for (const path of RETIRED_PATHS) {
      expect(pageMetadata[path], path).toBeUndefined();
    }

    const searchPy = JSON.parse(readFileSync('data/game/search-py.json', 'utf8')) as Record<string, unknown>;
    expect(Object.keys(searchPy)).toHaveLength(304);
    for (const retiredLabel of ['对局助手', '侦察情报辨析卡', '混兵情境卡', '城堡前置应对']) {
      expect(searchPy[retiredLabel], retiredLabel).toBeUndefined();
    }
  });
});
