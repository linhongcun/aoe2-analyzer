import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 分层检查脚本，无类型声明
import { parseImports } from '../../scripts/check-layers.mjs';
import { DetailChapterNav } from '../../src/shared/ui/DetailChapterNav';
import { DetailHero } from '../../src/shared/ui/DetailHero';
import { DetailShell } from '../../src/shared/ui/DetailShell';

function staticClosure(entries: readonly string[]): Set<string> {
  const seen = new Set<string>(entries);
  const queue = [...entries];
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

describe('#1779 纯插槽共享详情骨架 SSR 与分层隔离守卫', () => {
  it('DetailHero 支持 civ / atmosphere / token 三模式、独立 .dh-hero-bg 裁剪层与无图回退', () => {
    const civHtml = renderToStaticMarkup(
      createElement(DetailHero, {
        as: 'header',
        artMode: 'civ',
        id: 'identity',
        className: 'civ-identity',
        civArtLayer: createElement('div', { className: 'identity-art', 'aria-hidden': 'true' }),
        title: createElement('h1', null, '不列颠'),
      }),
    );
    expect(civHtml).toContain('<header id="identity" class="dh-hero dh-hero-civ no-media no-actions civ-identity"');
    expect(civHtml).toContain('class="dh-hero-bg"');
    expect(civHtml).toContain('class="identity-art"');
    expect(civHtml).toContain('class="dh-hero-scrim"');

    const tokenHtml = renderToStaticMarkup(
      createElement(DetailHero, {
        artMode: 'token',
        className: 'bon-hero dhead',
        title: createElement('h1', null, '团队加成'),
      }),
    );
    expect(tokenHtml).toContain('class="dh-hero dh-hero-token no-media no-actions bon-hero dhead"');
    expect(tokenHtml).toContain('class="dh-hero-pattern"');

    const atmosphereHtml = renderToStaticMarkup(
      createElement(DetailHero, {
        artMode: 'atmosphere',
        atmosphereArt: { src: '/img/atmosphere/unit-archer.webp', width: 1280, height: 720 },
        title: createElement('h1', null, '步弓手'),
      }),
    );
    expect(atmosphereHtml).toContain('class="dh-hero dh-hero-atmosphere no-media no-actions"');
    expect(atmosphereHtml).toContain('class="dh-hero-pattern"');
    expect(atmosphereHtml).toContain('class="dh-hero-art"');
    expect(atmosphereHtml).toContain('src="/img/atmosphere/unit-archer.webp"');
    expect(atmosphereHtml).toContain('width="1280"');
    expect(atmosphereHtml).toContain('height="720"');
  });

  it('DetailShell 直挂 DetailChapterNav、支持三段流与科技非 sticky 右栏模式', () => {
    const html = renderToStaticMarkup(
      createElement(
        StaticRouter,
        { location: '/unit/569' },
        createElement(DetailShell, {
          hero: createElement(DetailHero, { artMode: 'token', title: createElement('h1', null, '游侠') }),
          chapterNav: createElement(DetailChapterNav, {
            items: [{ kind: 'button', id: 'unit-core', label: '属性', onClick: () => undefined }],
            className: 'ud-jump',
            routeKey: '569:ov',
          }),
          main: createElement('section', { id: 'unit-core' }, '核心属性'),
          aside: createElement('div', { className: 'ds-card' }, '权威造价'),
          asideLabel: '权威造价与训练',
          mainRest: createElement('section', { id: 'unit-obtain' }, '如何获得'),
          fullWidth: createElement('section', { id: 'unit-civ-rank' }, '各文明对照'),
        }),
      ),
    );
    // nav.detail-chapters 必须是 .ds-shell 的直接子节点（前一个闭合标签直接是 hero 闭合标签，无额外包裹 div）
    expect(html).toContain('</div><nav class="detail-chapters ud-jump"');
    expect(html).toContain('class="ds-grid has-aside has-main-rest"');
    expect(html).toContain('class="ds-aside-sticky"');
    expect(html.indexOf('权威造价')).toBeLessThan(html.indexOf('如何获得'));

    const techHtml = renderToStaticMarkup(
      createElement(DetailShell, {
        hero: createElement(DetailHero, { artMode: 'token', title: createElement('h1', null, '行会') }),
        mobileOrder: 'aside-first',
        asideStickyMode: 'self',
        aside: createElement('section', { id: 'tech-research' }, '研究'),
        main: createElement('section', { id: 'affects' }, '作用对象'),
      }),
    );
    expect(techHtml).toContain('class="ds-grid has-aside is-tech-order"');
    expect(techHtml).not.toContain('class="ds-aside-sticky"');
  });

  it('共享详情骨架与 CivProfileCard 静态闭包零可达 src/data/core.ts、features/ 或 app/', () => {
    for (const entry of ['src/shared/ui/DetailHero.tsx', 'src/shared/ui/DetailShell.tsx']) {
      const closure = staticClosure([entry]);
      expect(closure.has('src/data/core.ts'), entry).toBe(false);
      for (const file of closure) {
        expect(file.startsWith('src/features/'), `${entry} -> ${file}`).toBe(false);
        expect(file.startsWith('src/app/'), `${entry} -> ${file}`).toBe(false);
      }
    }
    const profileClosure = staticClosure(['src/features/civs/components/CivProfileCard.tsx']);
    expect(profileClosure.has('src/data/core.ts')).toBe(false);
    expect(profileClosure.has('src/shared/ui/RealCost.tsx')).toBe(false);
    expect(profileClosure.has('src/shared/ui/sim/SimPanel.tsx')).toBe(false);
  });
});
