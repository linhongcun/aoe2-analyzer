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
    if (!root) return { missing: true, overflow, smallTargets: [], wrappedNw: [], smallFonts: [], alertCount: 0 };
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
    };
  }, scopeSelector);

  expect(result.missing).toBe(false);
  expect(result.overflow).toBeLessThanOrEqual(0);
  expect(result.smallTargets).toEqual([]);
  expect(result.wrappedNw).toEqual([]);
  expect(result.smallFonts).toEqual([]);
  expect(result.alertCount).toBeLessThanOrEqual(1);
}

test('issue 1846 市场交易与直帝四节点：三档视口双主题零溢出、热区与 Axe WCAG 2.0/2.1 AA 零违规', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Turks&age=4&bld=87:1,49:1&prod=83:109:1,5:87:1,36:49:1&tech=202,203');
  await expect(page.getByRole('heading', { name: /土耳其 · 帝王自定义开局/ })).toBeVisible({ timeout: 25000 });
  await expect(page.locator('.cbo-fi-dual')).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      await assertLayoutAndTargets(page, '.bo-mode-bar');
      await assertLayoutAndTargets(page, '#bo-panel-custom');
      const axe = await new AxeBuilder({ page })
        .include('.bo-mode-bar')
        .include('#bo-panel-custom')
        .exclude('.tl-steps')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations, `fi ${theme} ${vp.name}`).toEqual([]);
    }
  }
});

test('issue 1846 Tab 3 收藏对照与 360px 市场超限报错焦点环无裁切 + Axe WCAG 2.0/2.1 AA 零违规', async ({ page }) => {
  await page.goto('./#/builds?mode=custom&v=1&civ=Saracens&bld=101:2&prod=83:109:1,38:101:2&mkt=sell-stone:2:1');
  await expect(page.getByRole('heading', { name: /萨拉森 · 城堡自定义开局/ })).toBeVisible({ timeout: 20000 });

  // 先存 1 套方案，进入 Tab 3 A/B 对照，将社区经典模板与本地收藏对照
  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('萨拉森 卖石抢城');
  await page.getByRole('button', { name: '确认保存' }).click();
  await page.getByRole('tab', { name: /A\/B 对照/ }).click();
  const sourceFold = page.locator('.sbx-source-fold > summary');
  await sourceFold.click();
  await page.locator('.sbx-source-grid').getByRole('button', { name: '直城后转骑士（暴经济分支）', exact: true }).click();
  await sourceFold.click();
  await page.locator('.cbo-saved-card').first().getByRole('button', { name: '设为 A' }).click();
  await expect(page.locator('.cbo-cmp-panel')).toContainText('口径不同不硬减');

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(page, theme);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      await assertLayoutAndTargets(page, '.bo-mode-bar');
      await assertLayoutAndTargets(page, '#bo-panel-ab');
      // 600px 以下应切为 7 张移动对照小卡、隐藏宽表；检查第 5/6/7 组所有数字+单位词元均包 .nw 且单行不折行（P1-4）
      if (vp.width <= 600) {
        await expect(page.locator('.cbo-cmp-card')).toHaveCount(7);
        await expect(page.locator('.cbo-cmp-table-wrap')).toBeHidden();
        const cmpTokenAudit = await page.evaluate(() => {
          const cards = [...document.querySelectorAll('.cbo-cmp-card')];
          const unwrapped: string[] = [];
          const wrapped: string[] = [];
          const re = /[+-]?\d+\s*(?:食|木|金|石|手|民|人口|人|处|格|%)|约\s*\d+:\d{2}|第\s*\d+\s*步/;
          for (const card of cards) {
            for (const nw of card.querySelectorAll('.nw')) {
              const rects = [...nw.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              const tops = new Set(rects.map((r) => Math.round(r.top)));
              if (tops.size > 1) wrapped.push((nw.textContent ?? '').trim());
            }
            const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode();
            while (node) {
              const parent = node.parentElement;
              const txt = (node.textContent ?? '').trim();
              if (txt && parent && !parent.closest('.nw') && re.test(txt)) {
                unwrapped.push(txt.slice(0, 32));
              }
              node = walker.nextNode();
            }
          }
          return { unwrapped, wrapped, nwCount: document.querySelectorAll('.cbo-cmp-card .nw').length };
        });
        expect(cmpTokenAudit.nwCount).toBeGreaterThan(20);
        expect(cmpTokenAudit.unwrapped, `unwrapped num+unit ${theme} ${vp.name}`).toEqual([]);
        expect(cmpTokenAudit.wrapped, `wrapped num+unit ${theme} ${vp.name}`).toEqual([]);
      } else {
        await expect(page.locator('.cbo-cmp-table')).toBeVisible();
      }
      // P2-2 回归：收藏卡「载入」主按钮保持主色高亮
      const loadBtnColors = await page
        .locator('.cbo-saved-card .cbo-primary-sm')
        .first()
        .evaluate((el) => ({
          bg: getComputedStyle(el).backgroundColor,
          siblingBg: getComputedStyle(el.nextElementSibling as HTMLElement).backgroundColor,
        }));
      expect(loadBtnColors.bg).not.toBe(loadBtnColors.siblingBg);
      const axe = await new AxeBuilder({ page })
        .include('.bo-mode-bar')
        .include('#bo-panel-ab')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations, `compare ${theme} ${vp.name}`).toEqual([]);
    }
  }

  // 360px 市场超限报错与 <select> 焦点环无裁切，且底部 .cbo-mobile-actions 单行不退化两行（P2-1）
  await page.setViewportSize({ width: 360, height: 800 });
  await setTheme(page, 'dark');
  await page.getByRole('tab', { name: /自由推演/ }).click();
  const mobileBarHeight = await page.locator('.cbo-mobile-actions').evaluate((el) => el.getBoundingClientRect().height);
  expect(mobileBarHeight).toBeLessThanOrEqual(72);
  await page.getByRole('radio', { name: /自定义买卖批次/ }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '交易批次 1 手数增加' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '交易批次 2 手数增加' }).click();
  await page.getByRole('button', { name: '添加交易批次' }).click();
  await page.getByRole('button', { name: '交易批次 3 手数增加' }).click();
  await expect(page.getByRole('alert')).toHaveCount(1);

  const timingSelect = page.getByLabel('交易批次 1 时机');
  await timingSelect.focus();
  const rect = await timingSelect.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(0);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(360);
  await assertLayoutAndTargets(page, '#bo-panel-custom');
});
