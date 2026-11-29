import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const NE_ARROW = String.fromCodePoint(0x2197);
const FORBIDDEN_TEXTS = ['依据与原文', '日期未登记', '版本未登记', '处理完成不代表事实已核实', '社区事实未核实', '查看完整历史', '旧记录：', NE_ARROW];

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

function trackTimelineShards(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/(?:civs|units|buildings)-[^/]+\.json|civ-updates/i.test(url)) urls.push(url);
  });
  return urls;
}

test('按需单分片拉取：文明、单位（含共享/子形态/1:1）与建筑各自仅拉取对应分片', async ({ page }) => {
  const errors = watchErrors(page);
  const requests = trackTimelineShards(page);

  await page.goto('./#/civ/Chinese');
  const civSection = page.getByTestId('civ-patches');
  await expect(civSection).toBeVisible();
  await expect(civSection.locator('.et-group')).toHaveCount(3);
  const civToggle = civSection.locator('.et-toggle');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civToggle).toContainText('8 个时代');
  await expect(civToggle).toContainText('19 条');
  expect(requests.some((u) => /civs-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:units|buildings)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  // 键盘 Enter / Space 展开与收起，焦点保持在按钮本身
  await civToggle.focus();
  await page.keyboard.press('Enter');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(civToggle).toContainText('收起较早版本');
  await expect(civToggle).toBeFocused();
  await expect(civSection.locator('.et-group')).toHaveCount(11);
  await page.keyboard.press('Space');
  await expect(civToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(civToggle).toBeFocused();
  await expect(civSection.locator('.et-group')).toHaveCount(3);

  const civBodyText = await civSection.innerText();
  for (const forbidden of FORBIDDEN_TEXTS) expect(civBodyText).not.toContain(forbidden);

  // 单位分片：全显共享页（钦察 1231）不显展开按钮；共享页切换（1225 -> 1252）重置展开态；1:1（38）无共享提示
  requests.length = 0;
  await page.goto('./#/unit/1231');
  const unitSection = page.locator('#unit-history');
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  await expect(unitSection.locator('.et-toggle')).toHaveCount(0);
  expect(requests.some((u) => /units-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:civs|buildings)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  await page.goto('./#/unit/1225');
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  const konnikToggle = unitSection.locator('.et-toggle');
  await expect(konnikToggle).toHaveAttribute('aria-expanded', 'false');
  await konnikToggle.click();
  await expect(konnikToggle).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => {
    window.location.hash = '/unit/1252';
  });
  await expect(unitSection.getByTestId('et-shared-note')).toBeVisible();
  await expect(unitSection.locator('.et-toggle')).toHaveAttribute('aria-expanded', 'false');

  await page.goto('./#/unit/38');
  await expect(unitSection.locator('.et-group').first()).toBeVisible();
  await expect(unitSection.getByTestId('et-shared-note')).toHaveCount(0);

  // 建筑分片（瞭望箭塔 79）含成王败寇，零额外分片请求
  requests.length = 0;
  await page.goto('./#/building/79');
  const buildingSection = page.locator('#building-history');
  await expect(buildingSection.locator('.et-group')).toHaveCount(2);
  await expect(buildingSection).toContainText('成王败寇');
  await buildingSection.locator('.et-toggle').click();
  await expect(buildingSection.locator('.et-group')).toHaveCount(9);
  expect(requests.some((u) => /buildings-[^/]+\.json/.test(u))).toBe(true);
  expect(requests.some((u) => /(?:civs|units)-[^/]+\.json|civ-updates/.test(u))).toBe(false);

  const buildingText = await buildingSection.innerText();
  for (const forbidden of FORBIDDEN_TEXTS) expect(buildingText).not.toContain(forbidden);
  expect(errors).toEqual([]);
});

test('无日志空态（含 no-log 共享单位页）、骨架加载态与失败点击重试恢复', async ({ page }) => {
  await page.goto('./#/civ/Danes');
  const danes = page.getByTestId('civ-patches');
  await expect(danes.getByTestId('et-empty')).toBeVisible();
  await expect(danes.getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(danes.locator('.et-count')).toHaveCount(0);

  // no-log 共享单位页（辽刀 1920）：展示空态与来源链接，绝不展示共享提示
  await page.goto('./#/unit/1920');
  const liao = page.locator('#unit-history');
  await expect(liao.getByTestId('et-empty')).toBeVisible();
  await expect(liao.getByRole('link', { name: /seicing\.com/ })).toHaveAttribute('href', /seicing\.com\/html\/aoe2\//);
  await expect(liao.getByTestId('et-shared-note')).toHaveCount(0);

  // 受控路由拦截：先呈现加载骨架态，再返回 500 进入错误重试态，点击重试后恢复
  let releasePending!: () => void;
  const gate = new Promise<void>((resolve) => {
    releasePending = resolve;
  });
  let attempt = 0;
  await page.route(/\/assets\/buildings-[^/]+\.json/, async (route) => {
    attempt += 1;
    if (attempt === 1) {
      await gate;
      await route.fulfill({ status: 500, body: 'error' });
      return;
    }
    await route.continue();
  });

  try {
    await page.goto('./#/building/79', { waitUntil: 'domcontentloaded' });
    const sec = page.locator('#building-history');
    await expect(sec.locator('.et-skeleton')).toBeVisible();
    await expect(sec).toContainText('正在加载更新日志…');
    releasePending();
    await expect(sec.locator('.et-error')).toBeVisible();
    await expect(sec).toContainText('更新日志加载失败，请稍后重试。');
    const retryBtn = sec.getByRole('button', { name: '重试', exact: true });
    await retryBtn.click();
    await expect(sec.locator('.et-group').first()).toBeVisible();
    await expect(sec.locator('.et-error')).toHaveCount(0);
  } finally {
    releasePending();
  }
});

test('科技页零共享历史区块、退役历史兜底页完好，版本页直显档案与 6 类旧书签温和重定向', async ({ page }) => {
  const errors = watchErrors(page);

  await page.goto('./#/tech/435');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech-history')).toHaveCount(0);
  await page.goto('./#/tech/435?tab=history');
  await expect(page.locator('#tech h1')).toBeVisible();
  await expect(page.locator('#tech-history')).toHaveCount(0);

  for (const retiredPath of ['#/tech/716', '#/tech/legacy-berserkergang']) {
    await page.goto(`./${retiredPath}`);
    await expect(page.locator('#historical-entity')).toBeVisible();
    await expect(page.getByText('历史档案，当前数据目录未收录')).toBeVisible();
  }

  // #/patches 直显 5 份版本档案卡，无「按对象/按版本」双 Tab，卡片日期紧凑且排序 select >= 44px
  await page.goto('./#/patches');
  await expect(page.getByRole('button', { name: '按对象', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '按版本', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('patch-version-card')).toHaveCount(5);
  const selectBox = await page.locator('.history-archives select').boundingBox();
  expect(selectBox!.height).toBeGreaterThanOrEqual(44);
  const dateMargin = await page
    .locator('.history-archive-dates p')
    .first()
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).marginTop));
  expect(dateMargin).toBeLessThanOrEqual(8);

  // 6 类有效旧书签重定向
  const redirects: readonly [string, RegExp][] = [
    ['#/patches?obj=civ:chinese', /#\/civ\/Chinese\?tab=history$/],
    ['#/patches?histEntity=civ/Franks', /#\/civ\/Franks\?tab=history$/],
    ['#/patches?obj=unit:1252', /#\/unit\/1252\?tab=history$/],
    ['#/patches?obj=building:79', /#\/building\/79\?tab=history$/],
    ['#/patches?obj=tech:435', /#\/tech\/435$/],
    ['#/patches?obj=tech:716@retired', /#\/tech\/716\?tab=history$/],
    ['#/patches?histEntity=tech/legacy-berserkergang@retired', /#\/tech\/legacy-berserkergang\?tab=history$/],
  ];
  for (const [from, expected] of redirects) {
    await page.goto(`./${from}`);
    await expect(page).toHaveURL(expected);
  }

  // 非法、空 @retired、非 @retired 退役项、多值/冲突书签静默留在 #/patches
  const stayPaths = [
    '#/patches?obj=foo:1',
    '#/patches?obj=unit:999999',
    '#/patches?obj=civ:Franks&obj=civ:Chinese',
    '#/patches?obj=tech:@retired',
    '#/patches?obj=tech:bad@retired',
    '#/patches?obj=tech:716',
  ];
  for (const path of stayPaths) {
    await page.goto(`./${path}`);
    await expect(page.getByTestId('patch-version-card')).toHaveCount(5);
    await expect(page).toHaveURL(/#\/patches\?/);
  }

  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark'] as const) {
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [360, 760],
  ] as const) {
    test(`响应式与无障碍 ${theme} ${width}x${height}：零溢出、零数字折行、防琥珀穿透、44px 热区与 axe 零违规`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.setViewportSize({ width, height });

      await page.goto('./#/civ/Chinese');
      const civPatches = page.getByTestId('civ-patches');
      await expect(civPatches.locator('.et-group').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      // .civ-read .num 不得穿透为琥珀色 --civ-gold
      const numColorCheck = await civPatches.evaluate((section) => {
        const readRoot = document.querySelector('.civ-read')!;
        const civGold = getComputedStyle(readRoot).getPropertyValue('--civ-gold').trim();
        const probe = document.createElement('span');
        probe.style.color = civGold;
        readRoot.appendChild(probe);
        const resolvedGold = getComputedStyle(probe).color;
        probe.remove();
        const bodyNum = section.querySelector('.et-text .num');
        return { resolvedGold, actual: bodyNum ? getComputedStyle(bodyNum).color : null };
      });
      expect(numColorCheck.actual).not.toBeNull();
      expect(numColorCheck.actual).not.toBe(numColorCheck.resolvedGold);

      // 数值与行内资源不折行（同行内 img 与文本基线差不算换行；若出现不相交的垂直区间才算折行）
      const wrappedCount = await civPatches.evaluate((section) => {
        let wrapped = 0;
        for (const el of section.querySelectorAll('.num.nw, .et-res.nw')) {
          const range = document.createRange();
          range.selectNodeContents(el);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
          if (rects.length <= 1) continue;
          const maxTop = Math.max(...rects.map((r) => r.top));
          const minBottom = Math.min(...rects.map((r) => r.bottom));
          if (maxTop >= minBottom - 1) wrapped += 1;
        }
        return wrapped;
      });
      expect(wrappedCount).toBe(0);

      // 行内 StatIcon 图片加载成功、alt="" 且无 title 属性
      const iconCheck = await civPatches.evaluate((section) => {
        const imgs = [...section.querySelectorAll<HTMLImageElement>('.et-res img.si')];
        return {
          count: imgs.length,
          allValid: imgs.every((img) => img.complete && img.naturalWidth > 0 && img.alt === '' && !img.hasAttribute('title')),
        };
      });
      expect(iconCheck.count).toBeGreaterThan(0);
      expect(iconCheck.allValid).toBe(true);

      // 可点击控件均满足 >= 44x44
      for (const control of [civPatches.locator('.et-toggle'), civPatches.locator('.et-source a')]) {
        const box = await control.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      const axe = await new AxeBuilder({ page }).include('[data-testid="civ-patches"]').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}
