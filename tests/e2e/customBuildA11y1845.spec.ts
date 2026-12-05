import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop-1280', width: 1280, height: 800 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'narrow-360', width: 360, height: 800 },
] as const;

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
}

async function assertLayoutAndTargets(page: Page, scopeSelector: string) {
  const result = await page.evaluate((sel) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const root = document.querySelector(sel);
    if (!root) return { missing: true, overflow, smallTargets: [], wrappedNw: [], smallFonts: [], alertCount: 0, noteIds: 0 };
    const smallTargets: string[] = [];
    for (const el of root.querySelectorAll('button, select, input, summary, a')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5)) {
        smallTargets.push(`${el.tagName}.${el.className}(${Math.round(r.width)}x${Math.round(r.height)})`);
      }
    }
    const wrappedNw: string[] = [];
    for (const el of root.querySelectorAll('.nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const tops = new Set(rects.map((r) => Math.round(r.top)));
      if (tops.size > 1) wrappedNw.push(`${(el.textContent ?? '').trim().slice(0, 24)}(${tops.size}L)`);
    }
    const smallFonts: string[] = [];
    for (const el of root.querySelectorAll('*')) {
      if (el.children.length === 0 && el.textContent?.trim()) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 11.9) smallFonts.push(`${el.tagName}.${el.className}(${fs}px)`);
        }
      }
    }
    return {
      missing: false,
      overflow,
      smallTargets,
      wrappedNw,
      smallFonts,
      alertCount: document.querySelectorAll('[role="alert"]').length,
      noteIds: document.querySelectorAll('#cbo-share-disabled-note').length,
    };
  }, scopeSelector);

  expect(result.missing).toBe(false);
  expect(result.overflow).toBeLessThanOrEqual(0);
  expect(result.smallTargets).toEqual([]);
  expect(result.wrappedNw).toEqual([]);
  expect(result.smallFonts).toEqual([]);
  expect(result.alertCount).toBeLessThanOrEqual(1);
  expect(result.noteIds).toBeLessThanOrEqual(1);
}

test('issue 1845 三档视口双主题零溢出、零折行、热区与 Axe WCAG AA 零违规', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Bengalis&bld=82:1&prod=83:109:1,1759:82:1');
  await expect(page.getByRole('region', { name: '时间线' })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('[data-row="stone"]')).toHaveCount(1);

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      await assertLayoutAndTargets(page, '#bo-panel-custom');
      await assertLayoutAndTargets(page, '.bo-mode-bar');

      // 整页 #builds 严格满足 WCAG 2.0 A/AA（与全仓 buildsFlow1824 口径对齐）
      const buildsAxe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(buildsAxe.violations, `#builds ${theme} ${vp.name}`).toEqual([]);

      // 新增自定义面板与顶层模式栏严格满足 WCAG 2.0 + 2.1 A/AA（排除未改动旧共享组件 .tl-steps）
      const customAxe = await new AxeBuilder({ page })
        .include('.bo-mode-bar')
        .include('#bo-panel-custom')
        .exclude('.tl-steps')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(customAxe.violations, `custom ${theme} ${vp.name}`).toEqual([]);
    }
  }
});

test('issue 1845 360px 聚焦环不被裁切且阻断态/模板目录 Axe 零违规', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('./#/builds?mode=custom&v=1&civ=Generic&bld=82:2&prod=83:109:1&ov=fv:15');
  await expect(page.locator('.cbo-banner.is-alert')).toBeVisible({ timeout: 20000 });

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    await assertLayoutAndTargets(page, '#bo-panel-custom');
    const axe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `blocked ${theme}`).toEqual([]);
  }

  // 360px 步进器与模式栏聚焦环不超出视口边界
  const plusBtn = page.getByRole('button', { name: '城堡数量增加' });
  await plusBtn.focus();
  const rect = await plusBtn.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(0);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(360);

  // 模板目录保持 WCAG 2.0 A/AA 0 违规
  await page.goto('./#/builds');
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  const templatesAxe = await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(templatesAxe.violations).toEqual([]);
});
