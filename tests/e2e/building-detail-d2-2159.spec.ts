import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, openHash as openHashPage, test, type Page } from './fixtures';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const matrixWidths = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const compactWhitespace = (text: string) => text.replace(/\s+/g, '');

async function tokenColor(page: Page, token: string, property: 'color' | 'background-color'): Promise<string> {
  return page.evaluate(
    ([name, prop]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(prop, `var(${name})`);
      document.body.appendChild(probe);
      const computed = getComputedStyle(probe);
      const value = prop === 'color' ? computed.color : computed.backgroundColor;
      probe.remove();
      return value;
    },
    [token, property] as const,
  );
}

const expectedLabelTargets = [
  '.bd-armour-details > summary',
  '.et-entry.ds-wrap[data-impact="rework"]:nth-child(1) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="nerf"] > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.is-latest > .et-entries > .et-entry.ds-wrap[data-impact="buff"] > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="buff"]:nth-child(1) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
  '.et-entry.ds-wrap[data-impact="buff"]:nth-child(2) > .has-vers.et-entry-meta.ds-inline-sm > .et-vers.ds-inline-sm > .et-vtag.is-link[title="在新窗口打开 ageofempires.com 官方更新公告"]',
];
const expectedSkeletonCivs = [
  'Byzantines',
  'Franks',
  'Britons',
  'Burgundians',
  'Georgians',
  'Gurjaras',
  'Italians',
  'Jurchens',
  'Khmer',
  'Lithuanians',
  'Malians',
  'Mapuche',
];
const expectedSkeletonTargets = expectedSkeletonCivs.flatMap((civ) =>
  [9, 10].map((cell) => `tr[data-civ="${civ}"] > .ucr-num-cell:nth-child(${cell}) > .bcr-skel[aria-label="加载中"]`),
);

async function expectBuildingAxeNoNewViolations(page: Page, label: string, width: number): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#building').withTags(axeTags).analyze();
  const unexpected = result.violations
    .filter((violation) => violation.id !== 'label-content-name-mismatch' && violation.id !== 'aria-prohibited-attr')
    .map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 8) }));
  expect(unexpected, `${label} 不应有新增 Axe 违规`).toEqual([]);

  const mismatch = result.violations.find((violation) => violation.id === 'label-content-name-mismatch');
  expect(mismatch?.nodes.map((node) => node.target.join(' ')) ?? [], `${label} 既有 label-content-name-mismatch 节点必须逐点一致`).toEqual(
    expectedLabelTargets,
  );

  const prohibited = result.violations.find((violation) => violation.id === 'aria-prohibited-attr');
  const expectedProhibited = width <= 720 ? [] : expectedSkeletonTargets;
  expect(prohibited?.nodes.map((node) => node.target.join(' ')) ?? [], `${label} 既有 aria-prohibited-attr 节点必须逐点一致`).toEqual(expectedProhibited);
}

async function heroCostGeometry(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    };
    const groups = [...document.querySelectorAll('[data-t="hero-cost-pills"] .dh-pill-group')].map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        ...box(el),
        text: (el.textContent ?? '').replace(/\s+/g, ''),
        items: [...el.querySelectorAll('.dh-pill-item')].map((item) => {
          const r = item.getBoundingClientRect();
          return {
            x: r.x,
            y: r.y,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            text: (item.textContent ?? '').replace(/\s+/g, ''),
            visible:
              r.width > 0 &&
              r.height > 0 &&
              r.left >= rect.left - 0.5 &&
              r.right <= rect.right + 0.5 &&
              r.top >= rect.top - 0.5 &&
              r.bottom <= rect.bottom + 0.5,
            clippedX: (item as HTMLElement).scrollWidth > (item as HTMLElement).clientWidth + 0.5,
          };
        }),
      };
    });
    return groups;
  });
}

test('D2-1 深色身份卡、无英文眉题且与章节条保持断点间距', async ({ page, openHash }) => {
  for (const route of ['/building/82', '/building/1665', '/building/12'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      await openHash(route, { ready: '#building h1', viewport });
      await expect(page.locator('#building .dh-kicker')).toHaveCount(0);
      const actual = await page.evaluate(() => {
        const bg = document.querySelector('.dh-hero-bg');
        const nav = document.querySelector('nav.bd-jump');
        const h1 = document.querySelector('#building h1');
        if (!bg || !nav || !h1) return null;
        const bgRect = bg.getBoundingClientRect();
        const navRect = nav.getBoundingClientRect();
        const bgStyle = getComputedStyle(bg);
        return {
          bgColor: bgStyle.backgroundColor,
          bgRadius: Number.parseFloat(bgStyle.borderTopLeftRadius),
          h1Color: getComputedStyle(h1).color,
          gap: navRect.top - bgRect.bottom,
        };
      });
      expect(actual, `${route} ${viewport.width}px 身份卡节点必须齐全`).not.toBeNull();
      expect(actual!.bgColor).toBe(await tokenColor(page, '--color-bento-dark', 'background-color'));
      expect(actual!.h1Color).toBe(await tokenColor(page, '--color-bento-dark-text', 'color'));
      expect(actual!.bgRadius).toBeCloseTo(viewport.width <= 900 ? 18 : 24, 1);
      expect(Math.abs(actual!.gap - (viewport.width <= 900 ? 16 : 20)), `${route} ${viewport.width}px 身份卡到章节条间距`).toBeLessThanOrEqual(1);
    }
  }
});

test('D2-1R 横向卡氛围图右缘贴齐且小屏画窗不变', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const artGeometry = async () =>
    page.evaluate(() => {
      const bgEl = document.querySelector('.dh-hero-bg');
      const artEl = document.querySelector<HTMLImageElement>('.dh-hero-art');
      if (!bgEl || !artEl) return null;
      const bg = bgEl.getBoundingClientRect();
      const art = artEl.getBoundingClientRect();
      const style = getComputedStyle(artEl);
      return {
        bgX: bg.x,
        bgRight: bg.right,
        bgHeight: bg.height,
        artX: art.x,
        artRight: art.right,
        artWidth: art.width,
        artHeight: art.height,
        rightGap: bg.right - art.right,
        leftGap: art.x - bg.x,
        cssRight: style.right,
        horizontalMask: style.maskImage.includes('90deg'),
        naturalWidth: artEl.naturalWidth,
      };
    });

  for (const width of [721, 768, 900, 901, 1280] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/building/82', { ready: '#building h1', viewport: { width, height: 900 }, theme, waitFonts: true });
      const art = await artGeometry();
      expect(art, `${width}px ${theme} 氛围图节点必须存在`).not.toBeNull();
      expect(art!.naturalWidth, `${width}px ${theme} 氛围图必须加载可见`).toBeGreaterThan(0);
      expect(art!.artWidth).toBeGreaterThan(0);
      expect(art!.artHeight).toBeGreaterThan(0);
      expect(art!.cssRight, `${width}px ${theme} 氛围图保留原 right:0 锚点`).toBe('0px');
      expect(art!.horizontalMask, `${width}px ${theme} 横向卡保留向左渐隐`).toBe(true);
      expect(Math.abs(art!.rightGap), `${width}px ${theme} 氛围图右缘必须贴齐身份卡右缘`).toBeLessThanOrEqual(1);
    }
  }

  for (const width of [390, 720] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/building/82', { ready: '#building h1', viewport: { width, height: width === 390 ? 844 : 900 }, theme, waitFonts: true });
      const art = await artGeometry();
      expect(art, `${width}px ${theme} 小屏氛围图节点必须存在`).not.toBeNull();
      expect(Math.abs(art!.leftGap), `${width}px ${theme} 小屏画窗左缘不变`).toBeLessThanOrEqual(1);
      expect(Math.abs(art!.rightGap), `${width}px ${theme} 小屏画窗右缘不变`).toBeLessThanOrEqual(1);
      expect(art!.artHeight, `${width}px ${theme} 小屏仍是卡顶画窗而不是整卡背景`).toBeLessThan(art!.bgHeight);
    }
  }
});

test('D2-2 造价工期逐字保留并按可用宽度整块换行', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  for (const width of [360, 390] as const) {
    await openHash('/building/82', { ready: '#building h1', viewport: { width, height: 844 }, waitFonts: true });
    expect(compactWhitespace(await page.locator('[data-t="hero-cost-pills"]').innerText())).toBe('目录造价650石料面板工期200秒');
    let groups = await heroCostGeometry(page);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.height).toBeGreaterThanOrEqual(44);
    expect(groups[1]!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(groups[0]!.y - groups[1]!.y), `${width}px 城堡造价与工期同排`).toBeLessThanOrEqual(1);

    await openHash('/building/1665', { ready: '#building h1', viewport: { width, height: 844 }, waitFonts: true });
    expect(compactWhitespace(await page.locator('[data-t="hero-cost-pills"]').innerText())).toBe('目录造价50木材175石料面板工期125秒');
    groups = await heroCostGeometry(page);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.items).toHaveLength(2);
    expect(Math.abs(groups[0]!.items[0]!.y - groups[0]!.items[1]!.y), `${width}px 城楼两项资源同排`).toBeLessThanOrEqual(1);
    expect(groups[1]!.y).toBeGreaterThan(groups[0]!.y);
    expect(Math.abs(groups[1]!.x - groups[0]!.x), `${width}px 城楼工期整块与造价左对齐`).toBeLessThanOrEqual(1);
    expect(Math.abs(groups[1]!.y - groups[0]!.bottom - 8), `${width}px 城楼造价与工期垂直间距`).toBeLessThanOrEqual(1);

    await openHash('/building/276', { ready: '#building h1', viewport: { width, height: 844 }, waitFonts: true });
    groups = await heroCostGeometry(page);
    expect(groups).toHaveLength(2);
    expect(groups[0]!.height).toBeGreaterThanOrEqual(44);
    expect(groups[0]!.items.map((item) => item.text)).toEqual(['1000木材', '1000黄金', '1000石料']);
    for (const item of groups[0]!.items) {
      expect(item.visible, `${width}px 世界奇观 ${item.text} 完整可见`).toBe(true);
      expect(item.clippedX, `${width}px 世界奇观 ${item.text} 无横向裁切`).toBe(false);
    }
    await expectNoWrappedNums(page, '[data-t="hero-cost-pills"]', `${width}px 世界奇观数字与单位不拆行`);
  }

  for (const width of [720, 1280] as const) {
    for (const id of [82, 1665, 276] as const) {
      await openHash(`/building/${id}`, { ready: '#building h1', viewport: { width, height: 900 }, waitFonts: true });
      const groups = await heroCostGeometry(page);
      expect(groups).toHaveLength(2);
      expect(Math.abs(groups[0]!.y - groups[1]!.y), `${width}px /building/${id} 造价与工期同排`).toBeLessThanOrEqual(1);
    }
  }
});

test('D2-3 目录基础属性 Bento 小格保序、令牌底色与数字单行', async ({ page, openHash }) => {
  await openHash('/building/82', { ready: '#building-core .bd-stat-grid [data-stat]', viewport: { width: 1280, height: 900 }, waitFonts: true });
  await expect(page.locator('#building-core .bd-stat-grid [data-stat]')).toHaveText(
    ['生命4800', '近战护甲8', '穿刺护甲11', '视野11', '驻扎20', '人口20', '射程8最小射程 1', '攻击间隔2秒'],
    { normalizeInnerText: true },
  );
  const order = await page.locator('#building-core .bd-stat-grid [data-stat]').evaluateAll((els) => els.map((el) => el.getAttribute('data-stat')));
  expect(order).toEqual(['hp', 'ma', 'pa', 'los', 'gar', 'pop', 'rng', 'rof']);
  const actual = await page.evaluate(() => {
    const stats = [...document.querySelectorAll('#building-core .bd-stat-grid > .bd-stat')];
    const first = stats[0]?.getBoundingClientRect();
    const fourth = stats[3]?.getBoundingClientRect();
    const sample = stats[0];
    if (!first || !fourth || !sample) return null;
    const style = getComputedStyle(sample);
    return { firstTop: first.top, fourthTop: fourth.top, backgroundColor: style.backgroundColor, radius: Number.parseFloat(style.borderTopLeftRadius) };
  });
  expect(actual).not.toBeNull();
  expect(actual!.backgroundColor).toBe(await tokenColor(page, '--color-surface-2', 'background-color'));
  expect(actual!.radius).toBeCloseTo(18, 1);
  expect(Math.abs(actual!.firstTop - actual!.fourthTop)).toBeLessThanOrEqual(1);
  await expectNoWrappedNums(page, '#building-core', '目录基础属性数字不折行');
});

test('D2-4 #2058 三工具引导、唯一文明播报与 trees 冷载次数', async ({ page, openHash, browser }) => {
  test.setTimeout(120_000);
  await openHash('/building/82', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  await expect(page.locator('.cp-panel .cp-q')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cp-panel')).toHaveCount(0);

  await openHash('/building/82', { ready: '#building h1', viewport: { width: 390, height: 844 } });
  await page.locator('.bd-btn-guide').first().scrollIntoViewIfNeeded();
  const beforeY = await page.evaluate(() => window.scrollY);
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toBeVisible();
  const sheet = await page.locator('.cp-panel').boundingBox();
  expect(sheet).not.toBeNull();
  expect(sheet!.x).toBeLessThanOrEqual(1);
  expect(Math.abs(sheet!.width - 390)).toBeLessThanOrEqual(1);
  expect(Math.abs(sheet!.y + sheet!.height - 844)).toBeLessThanOrEqual(1);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - beforeY), '390px 底部抽屉不跳屏').toBeLessThanOrEqual(1);

  await openHash('/building/1665', { ready: '#building h1', viewport: { width: 1280, height: 900 } });
  await page.locator('.bd-btn-guide').first().click();
  await expect(page.locator('.cp-panel')).toHaveCount(0);
  expect(hashParams(page).get('civ')).toBe('Sicilians');
  await expect(page.locator('.bd-cost-col [role="status"]')).toHaveText('已选定西西里，点「比较多人施工」进入。');

  const countTreeRequests = async (id: number) => {
    const context = await browser.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:4173/' });
    const coldPage = await context.newPage();
    const requests: string[] = [];
    coldPage.on('request', (request) => {
      if (/\/(?:assets\/)?trees(?:-[^/]+)?\.(?:json|js)(?:\?.*)?$/.test(request.url())) requests.push(request.url());
    });
    await openHashPage(coldPage, `/building/${id}`, { ready: '#building h1', viewport: { width: 1280, height: 900 } });
    await coldPage.waitForLoadState('networkidle');
    await context.close();
    return requests;
  };
  expect(await countTreeRequests(1665), '城楼冷载不请求 trees').toEqual([]);
  expect(await countTreeRequests(82), '城堡冷载仅各文明满科技对照请求 trees 一次').toHaveLength(1);
});

test('D2-5 正文相邻白卡间距按断点收敛', async ({ page, openHash }) => {
  for (const [width, expected] of [
    [1280, 20],
    [390, 16],
  ] as const) {
    await openHash('/building/82', { ready: '#building-prod', viewport: { width, height: 900 } });
    const gap = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('.ds-main-rest > section')];
      if (sections.length < 2) return null;
      return sections[1]!.getBoundingClientRect().top - sections[0]!.getBoundingClientRect().bottom;
    });
    expect(gap, `${width}px 工作区与生产卡必须相邻`).not.toBeNull();
    expect(Math.abs(gap! - expected), `${width}px 正文相邻白卡间距`).toBeLessThanOrEqual(1);
  }
});

test('D2-6 十档宽度双主题零横溢、数字单行、触控目标与 Axe 无新增', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  await openHash('/building/82', { ready: '#building h1', viewport: { width: matrixWidths[0], height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.locator('#building-core .bd-stat-grid [data-stat]').first()).toBeVisible();
  await expect(page.locator('#building-prod')).toBeVisible();
  await expect(page.locator('#building-history .et-group').first()).toBeVisible();

  for (const width of matrixWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.waitForTimeout(80);
      const label = `${width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
      await expectNoWrappedNums(page, '#building', `${label} 数字与单位不折行`);
      const tooSmall = await page.evaluate(() => {
        const out: { scope: string; text: string; width: number; height: number }[] = [];
        for (const scope of ['.dh-hero-body', 'nav.bd-jump', '.ds-context-bar', '.bd-cost-col']) {
          const root = document.querySelector(scope);
          if (!root) continue;
          for (const el of root.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [role="button"], [role="radio"], [role="link"]',
          )) {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 44 || rect.height < 44) out.push({ scope, text: (el.textContent ?? '').trim(), width: rect.width, height: rect.height });
          }
        }
        return out;
      });
      expect(tooSmall, `${label} 改动区可点目标至少 44×44`).toEqual([]);
      await expectBuildingAxeNoNewViolations(page, `${label} #building`, width);
    }
  }
});
