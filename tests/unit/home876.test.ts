import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import buildings from '../../data/game/buildings.json';
import civs from '../../data/game/civs.json';
import techs from '../../data/game/techs.json';
import units from '../../data/game/units.json';
import Home from '../../src/features/home/components/Home';
import { HOME_AGE_PICS, HOME_BUILDING_PICS, HOME_EMBLEM_CIVS, HOME_UNIT_PICS } from '../../src/features/home/homeReference';
import { PAGES } from '../../src/shared/nav/pageRegistry';
import { QUICK_TOOL_SECTIONS } from '../../src/shared/nav/sections';

const home = (search = '') => renderToStaticMarkup(createElement(StaticRouter, { location: { pathname: '/', search } }, createElement(Home)));

describe('首页方向 B #876', () => {
  it('首页不再嵌开一局，目录里不再出现已下线的开一局入口', () => {
    const idle = home();
    expect(idle).not.toContain('data-testid="start-game"');
    expect(idle).not.toContain('data-testid="home-configure"');
    expect(idle).not.toContain('>已在大厅<');
    expect(idle).not.toContain('>配置本局<');
    const catalog = idle.slice(idle.indexOf('data-testid="home-catalog"'));
    expect(catalog.match(/href="\/start"/g)).toBeNull();
    expect(catalog).not.toContain('>开一局<');
    expect(catalog).toContain('>开局流程<');
  });

  it('五项资料在目录之外，其余已上线页面都能从首页找到', () => {
    const html = home();
    const catalog = html.slice(html.indexOf('data-testid="home-catalog"'));
    for (const path of ['/civs', '/units', '/buildings', '/techs']) {
      expect(html).toContain(`href="${path}"`);
      expect(catalog).not.toContain(`href="${path}"`);
    }
    const pages = PAGES.filter((page) => page.kind === 'page' && page.lane && page.status !== 'planned' && !page.path.includes(':'));
    expect(pages).toHaveLength(21); // Issue 1751 退役 5 页后 25，Issue 1752 再退役 2 页为 23，Issue 1753 再退役开一局与手填复盘 2 个带 lane 页面后为 21（团战分工原无 lane）
    for (const page of pages) expect(html, page.path).toContain(`href="${page.path}"`);
    expect(html).not.toContain('设计选例');
    expect(html).not.toContain('规划中');
    expect(html).not.toContain('评分与团战位置');
    expect(html).toContain('加成、特色单位与科技、完整科技树。');
  });

  it('例示图标对照当前数据，不是另一套名单', () => {
    const civNames = new Set((civs as { en: string }[]).map((civ) => civ.en));
    for (const en of HOME_EMBLEM_CIVS) expect(civNames.has(en)).toBe(true);
    const unitPic = new Map((units as { id: number; pic: number }[]).map((unit) => [unit.id, unit.pic]));
    expect([74, 4, 24, 38, 83].map((id) => unitPic.get(id))).toEqual([...HOME_UNIT_PICS]);
    const techPic = new Map((techs as { id: number; pic: number }[]).map((tech) => [tech.id, tech.pic]));
    expect([101, 102, 103].map((id) => techPic.get(id))).toEqual([...HOME_AGE_PICS]);
    const buildingPic = new Map((buildings as { id: number; pic: number }[]).map((building) => [building.id, building.pic]));
    expect([109, 12, 82].map((id) => buildingPic.get(id))).toEqual([...HOME_BUILDING_PICS]);
  });

  it('#1314 首页 Hero 氛围插画 SSR 零报错且输出原生高优先级与无障碍属性', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = home();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(html).toContain('class="home-mast-bg" aria-hidden="true"');
      expect(html).toContain('class="home-mast-art"');
      expect(html).toContain('img/atmosphere/home-hero.webp');
      expect(html).toContain('alt=""');
      expect(html).toContain('width="1376"');
      expect(html).toContain('height="768"');
      expect(html).toContain('decoding="async"');
      expect(html).toContain('fetchpriority="high"');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('Issue 1638 Home SSR 渲染常用工具快捷直达条且与 QUICK_TOOL_SECTIONS 单源一致', () => {
    const html = home();
    const refIdx = html.indexOf('class="home-ref"');
    const quickIdx = html.indexOf('data-testid="home-quick"');
    const catalogIdx = html.indexOf('data-testid="home-catalog"');
    expect(refIdx).toBeGreaterThan(-1);
    expect(quickIdx).toBeGreaterThan(refIdx);
    expect(catalogIdx).toBeGreaterThan(quickIdx);

    const quickSection = html.slice(html.lastIndexOf('<section', quickIdx), catalogIdx);
    expect(quickSection).toContain('<section class="home-quick" data-testid="home-quick" aria-labelledby="home-quick-title">');
    expect(quickSection).toContain('<h2 id="home-quick-title" class="home-quick-title">常用工具</h2>');
    expect(quickSection).not.toContain('<nav');
    expect(quickSection).not.toContain('home-group');
    expect(quickSection).not.toContain('data-k=');
    expect(quickSection).not.toContain('title=');
    expect(quickSection).not.toContain('href="/civs"');

    const linkTags = [...quickSection.matchAll(/<a\b[^>]*class="home-quick-item"[^>]*>/g)];
    const hrefs = linkTags.map((match) => match[0].match(/href="([^"]+)"/)?.[1]);
    const labels = [...quickSection.matchAll(/<span class="home-quick-label nw">([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(hrefs).toEqual(QUICK_TOOL_SECTIONS.map((section) => section.path));
    expect(hrefs).toEqual(['/duel', '/matchup', '/production', '/simulator', '/compare']);
    expect(labels).toEqual(QUICK_TOOL_SECTIONS.map((section) => section.label));
    expect(labels).toEqual(['单位 PK', '对局助手', '生产与费用', '科技模拟器', '文明对比']);

    const iconWrappers = [...quickSection.matchAll(/<span class="home-quick-icon" aria-hidden="true">/g)];
    expect(iconWrappers).toHaveLength(QUICK_TOOL_SECTIONS.length);
    const arrowSvgs = [...quickSection.matchAll(/<svg\b[^>]*class="[^"]*\bhome-quick-arrow\b[^"]*"[^>]*>/g)];
    expect(arrowSvgs).toHaveLength(QUICK_TOOL_SECTIONS.length);
    for (const [svg] of arrowSvgs) {
      expect(svg).toContain('aria-hidden="true"');
    }
  });

  it('Issue 1638 Home.tsx 单源消费 QUICK_TOOL_SECTIONS 且 home.css 规则与令牌守卫闭环', () => {
    const homeSrc = readFileSync('src/features/home/components/Home.tsx', 'utf8');
    const homeCss = readFileSync('src/features/home/home.css', 'utf8');
    const rawHexOrColor = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])|\b(?:rgb|rgba|hsl|hsla)\(/i;

    expect(homeSrc).toContain('QUICK_TOOL_SECTIONS.map');
    expect(homeSrc).not.toMatch(/\[(?:\s*'[/a-z0-9-]+'\s*,){2,}\s*'[/a-z0-9-]+'\s*\]/);
    expect(homeSrc).not.toMatch(rawHexOrColor);

    const quickBlock = homeCss.match(/\.home-quick\s*\{([^}]*)\}/)?.[1] ?? '';
    const quickListBlock = homeCss.match(/\.home-quick-list\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(quickBlock).toContain('overflow: visible;');
    expect(quickListBlock).toContain('overflow: visible;');
    expect(homeCss).toContain('.home-quick-item .home-quick-arrow');
    expect(homeCss).toContain('@media (max-width: 1040px)');
    expect(homeCss).toContain('@media (max-width: 400px)');
    expect(homeCss).not.toMatch(rawHexOrColor);

    const media900Start = homeCss.indexOf('@media (max-width: 900px)');
    const media640Start = homeCss.indexOf('@media (max-width: 640px)');
    expect(media900Start).toBeGreaterThan(-1);
    expect(media640Start).toBeGreaterThan(media900Start);
    const media900Block = homeCss.slice(media900Start, media640Start);
    expect(media900Block.match(/\.home-catalog\s*\{/g)).toHaveLength(1);
    expect(media900Block).toContain('margin-top: var(--space-6);');
    expect(media900Block).not.toContain('margin-top: 28px;');
  });
});
