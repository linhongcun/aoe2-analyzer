import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import civs from '../../data/game/civs.json' with { type: 'json' };
import units from '../../data/game/units.json' with { type: 'json' };

const TOTAL_CIVS = civs.length;
const unitCivCount = (id: number) => units.find((u) => u.id === id)!.civs.length;

async function openUnit(page: Page, hash: string, theme: 'light' | 'dark' = 'light') {
  if (!page.url().startsWith('http')) await page.goto('./#/');
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto(`./#${hash}`);
  await expect(page.locator('#unit h1')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function assertNoLineWrap(locator: Locator) {
  const broken = await locator.evaluateAll((nodes) =>
    nodes
      .filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      })
      .map((el) => {
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        const tops = rects.map((r) => r.top);
        return { text: el.textContent?.trim() ?? '', span: tops.length ? Math.max(...tops) - Math.min(...tops) : 0 };
      })
      .filter((item) => item.span > 6),
  );
  expect(broken, JSON.stringify(broken)).toEqual([]);
}

async function assertMinTarget44(page: Page, selectors: readonly string[]) {
  const small = await page.evaluate((list) => {
    const out: { sel: string; w: number; h: number }[] = [];
    for (const sel of list) {
      for (const el of document.querySelectorAll(sel)) {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (st.display === 'none' || st.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
        if (r.width < 43.5 || r.height < 43.5) out.push({ sel, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 });
      }
    }
    return out;
  }, selectors);
  expect(small, JSON.stringify(small)).toEqual([]);
}

test.describe('单位详情单文明入口与持续生产带参闭环', () => {
  test('A1 唯一入口、动态候选范围、子形态隐藏与独立对比控件隔离', async ({ page }) => {
    for (const [width, height] of [
      [1280, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const route of ['/unit/38', '/unit/38?civ=Franks']) {
        await openUnit(page, route);
        await expect(page.locator('#unitciv')).toHaveCount(1);
        await expect(page.locator('#unit-core-civ')).toHaveCount(0);
        await expect(page.locator('#garrison-civ')).toHaveCount(0);
        await expect(page.locator('label[for="unitciv"]')).toHaveText('选择文明');
      }
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    const knightN = unitCivCount(38);
    const camelN = unitCivCount(329);
    const cases = [
      { route: '/unit/38', expectedOpts: knightN + 1, scope: `仅 ${knightN} 个文明可训练`, absent: 'Aztecs' },
      { route: '/unit/329', expectedOpts: camelN + 1, scope: `仅 ${camelN} 个文明可训练`, absent: 'Franks' },
      { route: '/unit/8', expectedOpts: 2, scope: '仅不列颠可训练', absent: 'Franks' },
      { route: '/unit/93', expectedOpts: TOTAL_CIVS + 1, scope: `全部 ${TOTAL_CIVS} 个文明可训练`, absent: null },
    ] as const;

    for (const item of cases) {
      await openUnit(page, item.route);
      await expect(page.locator('[data-t="unit-civ-scope"]')).toHaveText(item.scope);
      await page.locator('#unitciv').click();
      const panel = page.locator('.cp-panel');
      await expect(panel).toBeVisible();
      await expect(panel.locator('[role="option"]')).toHaveCount(item.expectedOpts);
      if (item.absent) await expect(panel.locator(`[role="option"][data-civ="${item.absent}"]`)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }

    for (const subform of ['/unit/1252', '/unit/1738']) {
      await openUnit(page, subform);
      await expect(page.locator('#unitciv')).toHaveCount(0);
      await expect(page.locator('[data-t="unit-civ-scope"]')).toHaveCount(0);
      await expect(page.locator('label[for="unitciv"]')).toHaveCount(0);
    }

    // 克制区敌方文明保持独立，不改页顶文明与 URL
    await openUnit(page, '/unit/38');
    await page.locator('[data-t="counter-details-toggle"]').click();
    await page.locator('#reverse-counter-civ').click();
    await page.locator('.cp-panel .cp-q').fill('Mayans');
    await page.locator('.cp-panel [role="option"][data-civ="Mayans"]').click();
    await expect(page.locator('#unitciv')).toHaveAttribute('data-value', '');
    expect(new URL(page.url()).hash).toBe('#/unit/38');
  });

  test('A2/A3 驻军跨区打开、选定回驻军标题及四种取消清空回来源按钮', async ({ page }) => {
    for (const [width, height] of [
      [1280, 900],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await openUnit(page, '/unit/38');
      const guide = page.locator('[data-t="unit-garrison-civ-guide"]');
      await guide.scrollIntoViewIfNeeded();
      await guide.click();

      const panel = page.locator('.cp-panel');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.cp-q')).toBeFocused();
      await expect(page.locator('#unitciv')).toHaveAttribute('aria-expanded', 'true');

      const openGeom = await page.evaluate(() => {
        const nav = document.querySelector('nav.detail-chapters')!.getBoundingClientRect();
        const picker = document.getElementById('unitciv')!.getBoundingClientRect();
        const pnl = document.querySelector('.cp-panel')!.getBoundingClientRect();
        return { navBottom: nav.bottom, pickerTop: picker.top, panelBottom: pnl.bottom, ih: window.innerHeight };
      });
      expect(openGeom.pickerTop).toBeGreaterThanOrEqual(openGeom.navBottom - 1);
      if (width === 1280) expect(openGeom.panelBottom).toBeLessThanOrEqual(openGeom.ih + 1);

      await panel.locator('.cp-q').fill('Franks');
      await panel.locator('.cp-q').press('Enter');
      await expect(page).toHaveURL(/#\/unit\/38\?civ=Franks$/);
      await expect(page.locator('#unit-garrison-title')).toBeFocused();
      await expect(page.locator('.ud-garrison-list li').first()).toBeVisible();
      await expect(guide).toHaveCount(0);

      const settledGeom = await page.evaluate(() => {
        const nav = document.querySelector('nav.detail-chapters')!.getBoundingClientRect();
        const title = document.getElementById('unit-garrison-title')!.getBoundingClientRect();
        return { navBottom: nav.bottom, titleTop: title.top, titleBottom: title.bottom, ih: window.innerHeight };
      });
      expect(settledGeom.titleTop).toBeGreaterThanOrEqual(settledGeom.navBottom - 1);
      expect(settledGeom.titleBottom).toBeLessThanOrEqual(settledGeom.ih + 1);
    }

    // A3：Esc / 关闭按钮 / 清空 __none / 遮罩均回原位置且焦点回来源按钮
    await page.setViewportSize({ width: 1280, height: 900 });
    await openUnit(page, '/unit/38');
    const guide = page.locator('[data-t="unit-garrison-civ-guide"]');
    await guide.evaluate((el) => el.scrollIntoView({ block: 'center' }));

    const dismissWays: readonly [string, () => Promise<void>][] = [
      ['Esc', async () => page.keyboard.press('Escape')],
      ['close-btn', async () => page.locator('.cp-panel .cp-x').click()],
      ['clear-none', async () => page.locator('.cp-panel [role="option"][data-civ="__none"]').click()],
      ['mask', async () => page.locator('.cp-mask').click({ position: { x: 10, y: 10 } })],
    ];
    for (const [name, dismiss] of dismissWays) {
      const beforeY = await page.evaluate(() => window.scrollY);
      await guide.click();
      await expect(page.locator('.cp-panel')).toBeVisible();
      await dismiss();
      await expect(page.locator('.cp-panel')).toHaveCount(0);
      await expect(guide, name).toBeFocused();
      const afterY = await page.evaluate(() => window.scrollY);
      expect(Math.abs(afterY - beforeY), name).toBeLessThanOrEqual(2);
      expect(new URL(page.url()).hash, name).toBe('#/unit/38');
    }
  });

  test('A4/A5/A6 核心属性引导、直点页顶不跳屏与错链/未知键/模拟器清空回归', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // A4：核心属性引导 + Esc 回按钮 + 选中法兰克回标题并出徽标
    await openUnit(page, '/unit/38');
    await page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name: '文明加成' }).click();
    await expect(page.locator('[data-t="unit-core-guide"]')).toBeVisible();
    const coreGuide = page.locator('[data-t="unit-core-civ-guide"]');
    await coreGuide.click();
    await expect(page.locator('.cp-panel')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(coreGuide).toBeFocused();

    await coreGuide.click();
    await page.locator('.cp-panel .cp-q').fill('Franks');
    await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
    await expect(page.locator('#unit-core-title')).toBeFocused();
    await expect(page.locator('#unit-core [data-stat="hp"] .ud-stat-val .num').first()).toHaveText('120');
    await expect(page.locator('#unit-core [data-stat="hp"] .ud-core-delta')).toHaveText('文明被动 +20');
    await expect(page.locator('[data-t="unit-core-civ-badge"]')).toContainText('法兰克');

    // A5：直点页顶不跳屏且焦点回 #unitciv
    await openUnit(page, '/unit/38');
    await page.evaluate(() => window.scrollTo(0, 180));
    const scrollBefore = await page.evaluate(() => window.scrollY);
    expect(scrollBefore).toBeGreaterThanOrEqual(150);
    await page.locator('#unitciv').click();
    await page.locator('.cp-panel .cp-q').fill('Franks');
    await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
    await expect(page.locator('#unitciv')).toBeFocused();
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(60);

    // A6：错链 Aztecs（文明加成态与基础态清空均回焦 #unit-core-title）、专属错链 Franks、未知键 NotACiv、无驻军 280、tab=sim 清空
    for (const modeLabel of ['文明加成', '基础属性'] as const) {
      await openUnit(page, '/unit/38?civ=Aztecs');
      await page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name: modeLabel }).click();
      expect(new URL(page.url()).hash).toBe('#/unit/38?civ=Aztecs');
      await expect(page.locator('#unitciv')).toHaveAttribute('data-value', 'Aztecs');
      await expect(page.locator('#unitciv')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('[data-t="cannot-train"]')).toBeVisible();
      await page.locator('[data-t="unit-core-civ-fix"]').click();
      await expect(page.locator('.cp-panel [role="option"]')).toHaveCount(unitCivCount(38) + 1);
      await expect(page.locator('.cp-panel [role="option"][data-civ="Aztecs"]')).toHaveCount(0);
      await page.locator('.cp-panel [role="option"][data-civ="__none"]').click();
      expect(new URL(page.url()).hash).toBe('#/unit/38');
      await expect(page.locator('#unitciv')).not.toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#unit-core-title')).toBeFocused();
    }

    await openUnit(page, '/unit/8?civ=Franks');
    const coreFix = page.locator('[data-t="unit-core-civ-fix"]');
    await expect(coreFix).toHaveText('切回不列颠');
    await coreFix.click();
    await expect(page).toHaveURL(/#\/unit\/8\?civ=Britons$/);
    await expect(page.locator('.cp-panel')).toHaveCount(0);

    await openUnit(page, '/unit/38?civ=NotACiv');
    expect(new URL(page.url()).hash).toBe('#/unit/38?civ=NotACiv');
    await expect(page.locator('#unitciv')).toHaveAccessibleName('选择文明：不指定');
    await expect(page.locator('#unitciv')).not.toHaveAttribute('aria-invalid', 'true');

    await openUnit(page, '/unit/280?civ=Franks');
    await expect(page.locator('#unit-garrison')).toContainText('没有可从外部进入的驻军建筑');

    await openUnit(page, '/unit/38?civ=Franks&tab=sim');
    await page.locator('#unitciv').click();
    await page.locator('.cp-panel [role="option"][data-civ="__none"]').click();
    expect(new URL(page.url()).hash).toBe('#/unit/38?tab=sim');
  });

  test('A7/A8 持续生产合法默认带参与选错文明右栏修正块', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    const targets = [
      { route: '/unit/38', href: '#/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1', defaultCiv: '法兰克', generic: true },
      { route: '/unit/329', href: '#/production?civ=Berbers&age=3&walk=3&farm=1&techs=&rows=329%3A101%3A1', defaultCiv: '柏柏尔', generic: true },
      { route: '/unit/93', href: '#/production?civ=Franks&age=2&walk=3&farm=1&techs=&rows=93%3A12%3A1', defaultCiv: '法兰克', generic: true },
      { route: '/unit/5', href: '#/production?civ=Franks&age=4&walk=3&farm=1&techs=47&rows=5%3A87%3A1', defaultCiv: '法兰克', generic: true },
      { route: '/unit/8', href: '#/production?civ=Britons&age=3&walk=3&farm=1&techs=&rows=8%3A82%3A1', defaultCiv: null, generic: false },
    ] as const;

    for (const item of targets) {
      await openUnit(page, item.route);
      const cta = page.locator('[data-t="unit-aside-production"]');
      await expect(cta).toHaveAttribute('href', item.href);
      if (item.generic) {
        await expect(page.locator('[data-t="usp-basis"]')).toContainText('通用基准（未选文明）');
        await expect(cta).toHaveAttribute('aria-describedby', 'unit-aside-production-default');
        const note = page.locator('[data-t="unit-aside-production-default"]');
        await expect(note).toContainText('默认按');
        await expect(note).toContainText(item.defaultCiv!);
      } else {
        await expect(page.locator('[data-t="unit-aside-production-default"]')).toHaveCount(0);
      }
      await cta.click();
      await expect(page).toHaveURL(new RegExp(item.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
      await expect(page.locator('[role="alert"]')).toHaveCount(0);
    }

    await openUnit(page, '/unit/38?civ=Franks');
    await expect(page.locator('[data-t="unit-aside-production-default"]')).toHaveCount(0);

    // A8：不可训练多文明右栏修正
    await openUnit(page, '/unit/38?civ=Aztecs');
    await expect(page.locator('[data-t="unit-sustained-preview"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside-production"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside-production-blocked"]')).toContainText('阿兹特克无法训练骑士');
    await expect(page.locator('[data-t="unit-aside-production-bare"]')).toHaveAttribute('href', '#/production');
    await page.locator('[data-t="unit-aside-production-fix"]').click();
    await expect(page.locator('#unitciv')).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.cp-panel .cp-q').fill('Franks');
    await page.locator('.cp-panel [role="option"][data-civ="Franks"]').click();
    await expect(page.locator('#unit-aside-production')).toBeFocused();
    await expect(page.locator('#unit-aside-production')).toHaveAttribute('href', /civ=Franks/);

    // A8：不可训练单文明一键切回
    await openUnit(page, '/unit/8?civ=Franks');
    const asideFix = page.locator('[data-t="unit-aside-production-fix"]');
    await expect(asideFix).toHaveText('切回不列颠');
    await asideFix.click();
    await expect(page).toHaveURL(/#\/unit\/8\?civ=Britons$/);
    await expect(page.locator('#unit-aside-production')).toBeFocused();

    // A8：库曼雇佣精锐钦察 1260 排除
    await openUnit(page, '/unit/1260');
    await expect(page.locator('[data-t="unit-aside-production"]')).toHaveAttribute('href', '#/production');
    await expect(page.locator('[data-t="unit-aside-production-default"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-sustained-preview"]')).toHaveCount(0);
  });

  test('A9 三宽双主题零溢出、热区、数字不折行、Axe WCAG AA 与首屏红线', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    const targets = [
      '#unitciv',
      '[data-t="unit-core-civ-guide"]',
      '[data-t="unit-core-civ-fix"]',
      '[data-t="unit-garrison-civ-guide"]',
      '#unit-aside-production',
      '[data-t="unit-aside-production-fix"]',
      '[data-t="unit-aside-production-bare"]',
    ];
    const routes = ['/unit/38', '/unit/38?civ=Aztecs', '/unit/8?civ=Franks', '/unit/329'];

    for (const [width, height] of [
      [1280, 900],
      [390, 844],
      [360, 760],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark'] as const) {
        for (const route of routes) {
          await openUnit(page, route, theme);
          if (route === '/unit/38') {
            await page.locator('#unit-core [role="radiogroup"][aria-label="属性视图模式"]').getByRole('radio', { name: '文明加成' }).click();
          }
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${route}@${width}/${theme}`).toBe(
            true,
          );
          await assertMinTarget44(page, targets);
          await assertNoLineWrap(page.locator('[data-t="unit-civ-scope"] .num.nw, [data-t="unit-aside-production-default"] .nw'));
          if (width !== 360 && (route === '/unit/38' || route === '/unit/38?civ=Aztecs')) {
            const axe = await new AxeBuilder({ page }).include('#unit').withTags(['wcag2a', 'wcag2aa']).analyze();
            expect(axe.violations, `${route}@${width}/${theme}: ${JSON.stringify(axe.violations)}`).toEqual([]);
          }
        }
      }
    }

    // 首屏红线：390×844 打开 /unit/11，生命值与攻击力格下沿不超过 844px
    await page.setViewportSize({ width: 390, height: 844 });
    await openUnit(page, '/unit/11', 'light');
    for (const key of ['hp', 'atk']) {
      const bottom = await page.locator(`#unit-core [data-stat="${key}"]`).evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bottom, key).toBeLessThanOrEqual(844);
    }
    expect(errors).toEqual([]);
  });
});
