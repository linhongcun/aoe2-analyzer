import AxeBuilder from '@axe-core/playwright';
import { applyTheme, expect, expectNoHorizontalOverflow, expectNoWrappedNums, expectUnobscured44Targets, test, type Page } from './fixtures';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const matrixWidths = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;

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

async function expectUnitAxeNoNewViolations(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#unit').withTags(axeTags).analyze();
  const unexpected = result.violations
    .filter((violation) => violation.id !== 'label-content-name-mismatch')
    .map((violation) => ({ id: violation.id, impact: violation.impact, nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 8) }));
  expect(unexpected, `${label} 不应有新增 Axe 违规`).toEqual([]);
}

test('身份卡浅色表面、4 格概要计数、无英文眉题且训练建筑链接保持触控高度', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const route of ['/unit/531', '/unit/77', '/unit/1759'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ] as const) {
      await openHash(route, { ready: '#unit h1', viewport });
      await expect(page.locator('#unit .dh-kicker')).toHaveCount(0);
      await expect(page.locator('#unit [data-t="unit-hero-stats"] .ud-hero-stat')).toHaveCount(4);
      const actual = await page.evaluate(() => {
        const rect = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
        const card = document.querySelector('.dh-hero-body');
        const h1 = document.querySelector('#unit h1');
        const tagLink = document.querySelector('.ud-tags > a.ud-tag');
        if (!card || !h1 || !tagLink) return null;
        const cardStyle = getComputedStyle(card);
        return {
          h1Color: getComputedStyle(h1).color,
          bgRadius: Number.parseFloat(cardStyle.borderTopLeftRadius),
          topBottom: rect('.dh-hero-top')?.bottom ?? Number.POSITIVE_INFINITY,
          bgTop: card.getBoundingClientRect().top,
          decorativeLayers: document.querySelectorAll('#unit .dh-hero-bg, #unit .dh-hero-art, #unit .dh-hero-pattern, #unit .dh-hero-scrim').length,
          tagLinkHeight: tagLink.getBoundingClientRect().height,
        };
      });
      expect(actual, `${route} ${viewport.width}px 身份卡节点必须齐全`).not.toBeNull();
      expect(actual!.h1Color).toBe(await tokenColor(page, '--color-text', 'color'));
      expect(actual!.bgRadius).toBeCloseTo(viewport.width <= 900 ? 18 : 24, 1);
      expect(actual!.topBottom).toBeLessThanOrEqual(actual!.bgTop + 0.5);
      expect(actual!.decorativeLayers).toBe(0);
      expect(actual!.tagLinkHeight).toBeGreaterThanOrEqual(44);
    }
  }
});

test('画像内普通精锐切换与战车武器对照切换几何与往返', async ({ page, openHash }) => {
  await openHash('/unit/281', { ready: '#unit-core .eseg', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#unit-core .eseg[role="radiogroup"]')).toHaveAccessibleName('普通或精锐');
  await expectUnobscured44Targets(page.locator('#unit-core .eseg a'), '1280px 精锐切换连续命中');

  await page.locator('#unit-core .eseg').getByRole('radio', { name: '精锐', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/531$/);
  await expect(page.locator('#unit h1')).toContainText('精锐掷斧兵');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(80);
  await page.locator('#unit-core .eseg').getByRole('radio', { name: '普通', exact: true }).click();
  await expect(page).toHaveURL(/#\/unit\/281$/);
  await expect(page.locator('#unit h1')).toContainText('掷斧兵');

  await openHash('/unit/1759', { ready: '#unit-core [data-t="unit-form-archetype-switch"]', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.ud-form-bar')).toHaveCount(0);
  await expect(page.locator('#unit-core [data-weapon="ranged"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#unit-core [data-weapon="melee"]')).toBeVisible();
});

test('胶囊章节选中、20px 间距与同章重定位', async ({ page, openHash }) => {
  await openHash('/unit/531', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
  const active = page.locator('nav.ud-jump [aria-current="location"]');
  await expect(active).toHaveText('属性');
  const activeStyle = await active.evaluate((el) => {
    const style = getComputedStyle(el);
    return { backgroundColor: style.backgroundColor, radius: Number.parseFloat(style.borderTopLeftRadius) };
  });
  expect(activeStyle.backgroundColor).toBe(await tokenColor(page, '--color-selected', 'background-color'));
  expect(activeStyle.radius).toBeGreaterThanOrEqual(22);

  const expectCardChapterGap = async (expected: number) => {
    const navBox = await page.locator('nav.ud-jump').boundingBox();
    const heroBgBox = await page.locator('.dh-hero-body').boundingBox();
    if (!navBox || !heroBgBox) throw new Error('missing chapter nav or identity card box');
    expect(Math.abs(navBox.y - heroBgBox.y - heroBgBox.height - expected)).toBeLessThanOrEqual(0.75);
  };
  await expectCardChapterGap(20);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(80);
  await expectCardChapterGap(20);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(80);

  await page.locator('nav.ud-jump button', { hasText: '克制' }).click();
  await expect(active).toHaveText('克制');
  await page.waitForTimeout(120);
  const diff = await page.evaluate(() => {
    const nav = document.querySelector('nav.ud-jump')!.getBoundingClientRect();
    const target = document.getElementById('unit-reverse-counters')!.getBoundingClientRect();
    return target.top - nav.bottom;
  });
  expect(diff).toBeGreaterThanOrEqual(8);
  expect(diff).toBeLessThanOrEqual(16);
});

test('章节条右端唯一文明选择器对齐与触控尺寸', async ({ page, openHash }) => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await openHash('/unit/1759', { ready: '#unitciv', viewport });
    await expect(page.locator('#unitciv')).toBeVisible();
    const box = await page.locator('#unitciv').boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test.describe('主头像失败回收与实体切换恢复', () => {
  test.use({ allowConsoleErrors: true });

  test('回收头像列且保留名称与概要计数，切换实体后重新加载真实图标', async ({ page, openHash }) => {
    await openHash('/unit/77', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    const srcPath = await page.locator('#unit .dh-media img').first().evaluate((img: HTMLImageElement) => new URL(img.currentSrc || img.src).pathname);
    await page.route(`**${srcPath}`, (route) => route.abort());
    await page.reload();
    await expect(page.locator('#unit h1')).toContainText('长剑士');
    await expect(page.locator('#unit .dh-media')).toHaveCount(0);
    await expect(page.locator('#unit .dh-hero')).toHaveClass(/\bno-media\b/);
    await expect(page.locator('#unit .ud-hero-stats')).toBeVisible();
    await expect(page.locator('#unit .dh-hero-bg')).toHaveCount(0);

    await page.unroute(`**${srcPath}`);
    await openHash('/unit/359', { ready: '#unit h1', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#unit .dh-media img')).toBeVisible();
  });
});

test('十档宽度双主题零横溢、数字单行、触控目标与 Axe 无新增', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  await openHash('/unit/1759', { ready: '#unit h1', viewport: { width: matrixWidths[0], height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.locator('#unit-core [data-stat]').first()).toBeVisible();
  await expect(page.locator('#unit-peers')).toBeVisible();
  await expect(page.locator('#unit-history')).toBeVisible();

  for (const width of matrixWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await page.waitForTimeout(80);
      const label = `${width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 页面零横溢`);
      await expectNoWrappedNums(page, '#unit', `${label} 数字与单位不折行`);
      const tooSmall = await page.evaluate(() => {
        const out: { scope: string; text: string; width: number; height: number }[] = [];
        for (const scope of ['.dh-hero-body', 'nav.ud-jump', '[data-t="unit-form-archetype-switch"]']) {
          const root = document.querySelector(scope);
          if (!root) continue;
          for (const el of root.querySelectorAll<HTMLElement>(
            'a[href], button, input, select, textarea, summary, [role="button"], [role="radio"], [role="link"]',
          )) {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
            if (rect.width < 44 || rect.height < 44) {
              out.push({ scope, text: (el.textContent ?? '').trim(), width: rect.width, height: rect.height });
            }
          }
        }
        return out;
      });
      expect(tooSmall, `${label} 改动区可点目标至少 44×44`).toEqual([]);
      await expectUnitAxeNoNewViolations(page, `${label} #unit`);
    }
  }
});
