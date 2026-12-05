import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

async function pickCiv(page: Page, trigger: string, en: string, zh: string) {
  await page.locator(trigger).click();
  const dialog = page.getByRole('dialog', { name: '文明' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox').fill(zh);
  await dialog.locator(`[data-civ="${en}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function expectCleanLayout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const wrapped = await page.locator('.nw').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 1;
      })
      .map((node) => node.textContent),
  );
  expect(wrapped).toEqual([]);
}

test('#1824 AC1 通用目录两步式，选择法兰克后置顶适配并按法兰克重算', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/builds');
  await expect(page.getByRole('heading', { name: '开局流程', exact: true })).toBeVisible();
  await expect(page.getByText('先选择文明，再挑选经典模板、按目标生成自定义开局，或收藏多套方案并排对照。')).toBeVisible();
  await expect(page.locator('#bo-step1-title')).toHaveText('选择文明');
  await expect(page.locator('#bo-step2-title')).toHaveText('选择开局战术');
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await expect(page.locator('[data-t="bo-time"]')).toHaveCount(8);
  await expect(page.locator('[data-t="bo-basis"]')).toHaveCount(8);
  await expect(page.locator('[data-t="bo-civ"]')).toHaveCount(0);
  await expect(page.getByText('通用预览 · 8 套')).toBeVisible();

  await pickCiv(page, '#bociv', 'Franks', '法兰克');
  await expect.poll(() => hashQuery(page).get('civ')).toBe('Franks');
  await expect(page.locator('nav.ctx-bar')).toHaveCount(0);
  await expect(page.locator('.bo-overview')).toContainText('8 套可用（2 套资料标注适用已置顶）· 到达时间已按法兰克实算');
  await expect(page.getByText('法兰克 · 8 套可用')).toBeVisible();
  await expect(page.locator('[data-t="bo-rec"]')).toHaveCount(2);
  await expect(page.locator('#bo-scouts-18 [data-t="bo-rec"]')).toHaveText('资料标注适用');
  await expect(page.locator('#bo-fast-castle-knights [data-t="bo-rec"]')).toHaveText('资料标注适用');
  expect(await page.locator('[data-t="build-order"]').evaluateAll((cards) => cards.slice(0, 2).map((card) => card.id))).toEqual([
    'bo-scouts-18',
    'bo-fast-castle-knights',
  ]);
  await expect(page.locator('[data-t="bo-basis"]')).toHaveCount(8);
  for (const text of await page.locator('[data-t="bo-basis"]').allInnerTexts()) expect(text).toBe('按法兰克计');
  await expect(page.locator('#bo-archers-19 .bo-catalog-go')).toHaveAttribute('href', /civ=Franks/);
  await expect(page.getByRole('link', { name: '查看法兰克详情' })).toHaveAttribute('href', '#/civ/Franks');
  await page.getByRole('button', { name: '清除当前文明，恢复通用预览' }).click();
  await expect.poll(() => hashQuery(page).get('civ')).toBe(null);
  await expect(page.getByText('通用预览 · 8 套')).toBeVisible();
});

test('#1824 AC2 阿兹特克折叠缺核心兵种开局，展开后保留 civ 且不出时间条', async ({ page }) => {
  await page.goto('./#/builds?civ=Aztecs');
  await expect(page.locator('.bo-overview')).toContainText('6 套可用（1 套常见开局参考已置顶），2 套因缺核心兵种已折叠 · 到达时间已按阿兹特克实算');
  await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(6);
  await expect(page.locator('[data-t="build-order"][data-feasible="false"]')).toHaveCount(0);
  const toggle = page.getByRole('button', { name: /不适用阿兹特克/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-t="build-order"][data-feasible="false"]')).toHaveCount(2);
  await expect(page.locator('#bo-scouts-18 [data-t="bo-missing"]')).toContainText('斥候骑兵');
  await expect(page.locator('#bo-fast-castle-knights [data-t="bo-missing"]')).toContainText('骑士');
  await expect(page.locator('#bo-scouts-18 [data-t="bo-time"]')).toHaveCount(0);
  await expect(page.locator('#bo-scouts-18 .bo-catalog-go')).toHaveText('仍查看通用步骤');
  await expect(page.locator('#bo-scouts-18 .bo-catalog-go')).toHaveAttribute('href', /bo=scouts-18.*civ=Aztecs|civ=Aztecs.*bo=scouts-18/);
  await page.locator('#bociv').click();
  await page.getByRole('dialog', { name: '文明' }).locator('[data-civ="Franks"]').click();
  await expect(page.getByRole('button', { name: /不适用法兰克/ })).toHaveCount(0);
});

test('#1824 AC2 马普切只有三套可执行，不推荐斥候骑兵；匈奴等替代经济建筑不误判', async ({ page }) => {
  await page.goto('./#/builds?civ=Mapuche');
  await expect(page.locator('.bo-overview')).toContainText('3 套可用，5 套因缺核心兵种已折叠 · 到达时间已按马普切实算');
  expect(await page.locator('[data-t="build-order"][data-feasible="true"]').evaluateAll((cards) => cards.map((card) => card.id))).toEqual([
    'bo-hybrid-fish-18',
    'bo-archers-19',
    'bo-fast-castle-boom',
  ]);
  await expect(page.locator('[data-t="build-order"][data-feasible="true"]#bo-scouts-18')).toHaveCount(0);
  await expect(page.locator('#bo-scouts-18 [data-t="bo-rec"]')).toHaveCount(0);
  for (const civ of ['Huns', 'Poles', 'Armenians', 'Georgians']) {
    await page.goto(`./#/builds?civ=${civ}`);
    await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(8);
    await expect(page.getByRole('button', { name: /不适用/ })).toHaveCount(0);
  }
});

test('#1824 文明详情进入目录自动携带文明', async ({ page }) => {
  await page.goto('./#/civ/Franks');
  await page.getByRole('link', { name: '开局流程' }).first().click();
  await expect.poll(() => hashQuery(page).get('civ')).toBe('Franks');
  await expect(page.locator('#bociv')).toContainText('法兰克');
  await expect(page.getByText('法兰克 · 8 套可用')).toBeVisible();
});

test('#1824 AC3 桌面与手机都只有单实例常显 tlciv，设置只保留经济参数', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/builds?bo=scouts-18&civ=Franks');
  await expect(page.locator('#tlciv')).toHaveCount(1);
  await expect(page.locator('#tlciv')).toBeVisible();
  const civBox = (await page.locator('.tl-ctl-civ').boundingBox())!;
  const boBox = (await page.locator('.tl-ctl-bo').boundingBox())!;
  expect(boBox.x).toBeGreaterThan(civBox.x);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#tlciv')).toHaveCount(1);
  await expect(page.locator('#tlciv')).toBeVisible();
  const mobileCiv = (await page.locator('.tl-ctl-civ').boundingBox())!;
  const chips = (await page.locator('.tl-chips').boundingBox())!;
  expect(chips.y).toBeGreaterThan(mobileCiv.y);
  await page.getByRole('button', { name: /^设置/ }).click();
  const settings = page.getByRole('dialog', { name: '设置' });
  await expect(settings).toBeVisible();
  await expect(settings.locator('#tlciv')).toHaveCount(0);
  await expect(settings.getByRole('slider', { name: /走路距离/ })).toBeVisible();
  await expect(settings.getByRole('switch', { name: /自动造房/ })).toBeVisible();
  await settings.getByRole('button', { name: '恢复默认' }).click();
  await expect(page).toHaveURL(/civ=Franks/);
  await settings.getByRole('button', { name: '完成', exact: true }).click();

  await page.locator('#tlciv').click();
  await page.getByRole('dialog', { name: '文明' }).locator('[data-civ="__none"]').click();
  await expect.poll(() => page.url()).not.toContain('civ=');
  await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按通用计');
});

test('#1824 AC3/AC4 城堡分支保留 civ、无骑士徽标与深链非阻断警示', async ({ page }) => {
  await page.goto('./#/builds?bo=fast-castle-boom&civ=Aztecs');
  await expect(page.locator('.tl-branch')).toContainText('城堡后分支：');
  await expect(page.locator('.tl-branch-warn')).toHaveText('阿兹特克无骑士');
  const knights = page.getByRole('link', { name: '转骑士', exact: true });
  await expect(knights).toHaveAttribute('href', /bo=fast-castle-knights/);
  await expect(knights).toHaveAttribute('href', /civ=Aztecs/);
  await knights.click();
  await expect(page.locator('[data-t="infeasible-warn"]')).toContainText('阿兹特克无法执行此开局：缺少核心兵种「骑士」');
  await expect(page.locator('[data-t="infeasible-warn"]')).toContainText('下方时间线仅作经济流程参考，建议返回挑选阿兹特克可用开局。');
  await page.getByRole('link', { name: '查看阿兹特克可用开局' }).click();
  await expect(page.locator('#bo-step2-title')).toBeVisible();
  await expect.poll(() => [hashQuery(page).get('civ'), hashQuery(page).get('bo')]).toEqual(['Aztecs', null]);
});

test('#1824 AC4 斥候深链缺失单位警示换行保护与返回目录', async ({ page }) => {
  await page.goto('./#/builds?bo=scouts-18&civ=Aztecs');
  const warning = page.locator('[data-t="infeasible-warn"]');
  await expect(warning).toBeVisible();
  await expect(warning.locator('.nw').first()).toHaveText('「斥候骑兵」');
  await expect(page.getByRole('list', { name: '时间线', exact: true })).toBeVisible();
  await expect(page.locator('.tl-chip').filter({ hasText: '侦察骑兵' })).toContainText('缺斥候骑兵');
  await page.getByRole('link', { name: '查看阿兹特克可用开局' }).click();
  await expect(page.getByText('阿兹特克 · 6 套可用')).toBeVisible();
});

test('#1824 时间线直达与切文明不请求目录 listMeta 分包', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/listMeta-.*\.js/.test(request.url())) requests.push(request.url());
  });
  await page.goto('./#/builds?bo=scouts-18&civ=Franks');
  await expect(page.getByRole('list', { name: '时间线', exact: true })).toBeVisible();
  await pickCiv(page, '#tlciv', 'Aztecs', '阿兹特克');
  await expect(page.locator('[data-t="sum-civ"]')).toHaveText('按阿兹特克计');
  expect(requests).toEqual([]);
});

test('#1824 已选文明冷加载：先给中性状态，不闪现虚假可用数或不可执行卡', async ({ page }) => {
  let unblock!: () => void;
  const gate = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  await page.route(/listMeta-.*\.js/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('./#/builds?civ=Aztecs');
  await expect(page.locator('#bo-step1-title')).toBeVisible();
  await expect(page.locator('[data-t="catalog-loading"]')).toHaveText('正在按阿兹特克整理可用开局与到达时间…');
  await expect(page.getByText('阿兹特克 · 正在加载…')).toBeVisible();
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(0);
  unblock();
  await expect(page.getByText('阿兹特克 · 6 套可用')).toBeVisible();
  await expect(page.locator('[data-t="build-order"][data-feasible="true"]')).toHaveCount(6);
});

test('#1824 目录数据分包失败：单一 alert 槽位、降级通用步骤、重试恢复', async ({ page }) => {
  let blocked = true;
  await page.route(/listMeta-.*\.js/, (route) => (blocked ? route.abort() : route.continue()));
  await page.goto('./#/builds?civ=Franks');
  const alert = page.getByRole('alert');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText('开局数据加载失败，暂显示全部通用步骤。');
  await expect(page.getByText('法兰克 · 通用步骤预览')).toBeVisible();
  await expect(page.locator('[data-t="build-order"]')).toHaveCount(8);
  await expect(page.locator('[data-t="bo-time"]')).toHaveCount(0);
  blocked = false;
  await alert.getByRole('button', { name: '重试' }).click();
  await expect(page.getByText('法兰克 · 8 套可用')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('[data-t="bo-time"]')).toHaveCount(8);
});

for (const width of [1280, 390, 360])
  for (const theme of ['light', 'dark']) {
    test(`#1824 响应式与无障碍 ${width} ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/builds?civ=Aztecs');
      await expect(page.getByText('阿兹特克 · 6 套可用')).toBeVisible();
      await page.getByRole('button', { name: /不适用阿兹特克/ }).click();
      await expectCleanLayout(page);
      expect((await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      const smallControls = await page
        .locator('#bociv, .bo-civ-action, .bo-catalog-go, .bo-infeasible-toggle')
        .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect()).filter((box) => box.width < 43.5 || box.height < 43.5));
      expect(smallControls).toEqual([]);

      await page.goto('./#/builds?bo=scouts-18&civ=Aztecs');
      await expect(page.locator('[data-t="infeasible-warn"]')).toBeVisible();
      await expectCleanLayout(page);
      expect((await new AxeBuilder({ page }).include('#builds').withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
      expect((await page.locator('#tlciv').boundingBox())!.height).toBeGreaterThanOrEqual(40);
    });
  }
