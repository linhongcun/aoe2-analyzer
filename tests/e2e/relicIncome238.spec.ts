import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { toolMatrix } from './helpers/toolMatrix1686';

for (const invalid of [false, true])
  toolMatrix(invalid ? '圣物非法输入' : '圣物有效', {
    route: '/relic-income',
    ready: '#relic-result-title',
    target: 'relic-result-title',
    copy: invalid ? 'disabled' : 'enabled',
    prepare: async (page) => {
      if (invalid) await page.getByLabel('已生效圣物数量', { exact: true }).fill('-1');
    },
  });

const encoded = (extra: Record<string, string> = {}) =>
  new URLSearchParams({
    v: '1',
    civ: 'Franks',
    count: '1',
    minutes: '10',
    target: '0',
    gtr: '0',
    atheism: 'none',
    ...extra,
  }).toString();
const url = (extra: Record<string, string> = {}) => './#/relic-income?' + encoded(extra);

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark']) {
    test(`#238 ${theme} @${width} 1v1 原始数据估算、本方加成、研究分享与零语义`, async ({ page, context }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/relic-income');
      await expect(page.getByTestId('relic-income-page')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('combobox', { name: /队友/ })).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: '无神论状态', exact: true }).locator('option')).toHaveCount(4);
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
      await expect(page.getByTestId('relic-total-Gold')).toHaveText('300 金');
      await expect(page.getByTestId('relic-warnings')).toContainText('方案假设');
      await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
      await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).focus();
      await page.keyboard.press('Tab');
      await expect(page.getByRole('textbox', { name: '持续游戏分钟', exact: true })).toBeFocused();
      await page.getByRole('textbox', { name: '目标黄金／游戏分钟', exact: true }).fill('100');
      await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Aztecs');
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('79.8 金／游戏分钟');
      await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
      await page.getByText('来源贡献与计算顺序', { exact: true }).click();
      await expect(page.getByTestId('relic-source-aztecs-Gold')).toHaveCount(1);
      await expect(page.getByTestId('relic-source-aztecs-Gold')).toContainText('本方（阿兹特克）');
      await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Burgundians');
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');
      await expect(page.getByTestId('relic-rate-Food')).toHaveText('40 食物／游戏分钟');
      await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Hindustanis');
      await page
        .getByRole('checkbox', {
          name: '本方已研究大干道（仅印度斯坦）',
          exact: true,
        })
        .check();
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('66 金／游戏分钟');
      await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
      await page.getByRole('combobox', { name: '无神论状态', exact: true }).selectOption('one');
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('33 金／游戏分钟');
      await expect(page.getByTestId('relic-gap')).toHaveText('67 金');
      await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
      await expect(page.getByRole('status')).toContainText('方案链接已复制');
      const shared = await page.evaluate(() => navigator.clipboard.readText());
      expect(shared).toContain('#/relic-income?');
      expect(shared).not.toMatch(/[&?]a[123]=/);
      await page.goto(shared);
      await page.reload();
      await expect(page.getByRole('combobox', { name: '圣物文明', exact: true })).toHaveValue('Hindustanis');
      await expect(
        page.getByRole('checkbox', {
          name: '本方已研究大干道（仅印度斯坦）',
          exact: true,
        }),
      ).toBeChecked();
      await expect(page.getByRole('combobox', { name: '无神论状态', exact: true })).toHaveValue('one');
      await expect(page.getByTestId('relic-total-Gold')).toHaveText('330 金');
      const sizes = await page
        .getByTestId('relic-income-page')
        .locator('button, input:not([type="checkbox"]), select, textarea, summary')
        .evaluateAll((elements) =>
          elements.map((element) => {
            const rect = element.getBoundingClientRect();
            const isDesktopHeaderBtn = Boolean(element.closest('header.tool-head .tool-head-actions') && element.matches('button.btn'));
            let hitTallEnough = rect.height >= 44;
            if (isDesktopHeaderBtn && rect.height >= 36) {
              const cx = Math.round(rect.left + rect.width / 2);
              const above = document.elementFromPoint(cx, rect.top - 3);
              const below = document.elementFromPoint(cx, rect.bottom + 3);
              hitTallEnough = above === element && below === element;
            }
            return {
              width: rect.width,
              height: rect.height,
              isDesktopHeaderBtn,
              hitTallEnough,
            };
          }),
        );
      expect(
        sizes.every((size) =>
          width < 701
            ? size.width >= 44 && size.height >= 44
            : size.isDesktopHeaderBtn
              ? size.width >= 44 && size.height >= 36 && size.hitTallEnough
              : size.width >= 44 && size.height >= 44,
        ),
        JSON.stringify(sizes),
      ).toBe(true);
      const checkBoxes = await page
        .getByTestId('relic-income-page')
        .locator('label.relic-check')
        .evaluateAll((labels) =>
          labels.map((label) => {
            const labelRect = label.getBoundingClientRect();
            const inputRect = label.querySelector('input[type="checkbox"]')!.getBoundingClientRect();
            return {
              labelW: labelRect.width,
              labelH: labelRect.height,
              inputW: Math.round(inputRect.width),
              inputH: Math.round(inputRect.height),
            };
          }),
        );
      expect(checkBoxes.length).toBeGreaterThan(0);
      for (const box of checkBoxes) {
        expect(box.labelW).toBeGreaterThanOrEqual(44);
        expect(box.labelH).toBeGreaterThanOrEqual(44);
        expect(box.inputW).toBe(20);
        expect(box.inputH).toBe(20);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const axe = await new AxeBuilder({ page }).include('[data-testid="relic-income-page"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(
        axe.violations.map((v) => ({
          id: v.id,
          nodes: v.nodes.map((n) => n.target),
        })),
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`relic-income238-${theme}-${width}.png`),
        fullPage: true,
      });
      await page.getByRole('textbox', { name: '持续游戏分钟', exact: true }).fill('0');
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('33 金／游戏分钟');
      await expect(page.getByTestId('relic-total-Gold')).toHaveText('0 金');
      await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('0');
      await expect(page.getByTestId('relic-rate-Gold')).toHaveText('0 金／游戏分钟');
      await expect(page.getByTestId('relic-gap')).toHaveText('100 金');
      await page.getByRole('textbox', { name: '目标黄金／游戏分钟', exact: true }).fill('0');
      await expect(page.getByTestId('relic-covered')).toHaveText('0 金');
      await expect(page.getByTestId('relic-gap')).toHaveText('0 金');
      expect(errors).toEqual([]);
    });
  }

test('#238 历史链接 a1/a2/a3 静默忽略并单次 replace 清理，本方切换实时刷新', async ({ page }) => {
  await page.goto('./#/relic-income?v=1&civ=Aztecs&count=2&minutes=10&target=50&gtr=0&atheism=one&a1=Aztecs&a2=Burgundians&a3=Franks');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('39.9 金／游戏分钟');
  await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toBe('#/relic-income?v=1&civ=Aztecs&count=2&minutes=10&target=50&gtr=0&atheism=one');
  await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Burgundians');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  await expect(page.getByTestId('relic-rate-Food')).toHaveText('20 食物／游戏分钟');
  await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Franks');
  await expect(page.getByTestId('relic-rate-Food')).toHaveCount(0);
});

for (const atheism of ['multiple', 'unknown', 'changing'] as const)
  test(`#238 ${atheism}暂停受影响结果且完整恢复暂停方案`, async ({ page }) => {
    await page.goto(
      url({
        civ: 'Aztecs',
        atheism,
        count: '2',
        target: '100',
      }),
    );
    await expect(page.getByTestId('relic-result')).toHaveAttribute('data-status', 'paused');
    await expect(page.getByRole('alert')).toContainText('黄金、食物与金耗覆盖已暂停');
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText('未核实，暂停');
    await expect(page.getByTestId('relic-total-Food')).toHaveText('未核实，暂停');
    await expect(page.getByTestId('relic-gap')).toHaveText('暂停计算');
    await expect(page.getByTestId('relic-rate-Wood')).toHaveCount(0);
    const select = page.getByRole('combobox', { name: '无神论状态', exact: true });
    if (atheism === 'multiple') {
      await expect(page.getByTestId('relic-warnings')).toContainText('历史链接含多个无神论来源');
      await expect(select.locator('option')).toHaveCount(5);
      await expect(select.locator('option[value="multiple"]')).toHaveText('历史旧链：多个无神论来源（未核实，已暂停）');
    } else {
      await expect(page.getByTestId('relic-warnings')).toContainText('无神论状态未知或期间变化');
      await expect(select.locator('option')).toHaveCount(4);
    }
    await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeEnabled();
    await page.reload();
    await expect(select).toHaveValue(atheism);
    await select.selectOption('none');
    await expect(select.locator('option')).toHaveCount(4);
    await expect(select.locator('option[value="multiple"]')).toHaveCount(0);
    await expect(page.getByTestId('relic-result')).toHaveAttribute('data-status', 'valid');
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText('79.8 金／游戏分钟');
  });

test('#238 立陶宛适用单位/阈值/上限，亚美尼亚不自动加圣物', async ({ page }) => {
  await page.goto(url({ civ: 'Lithuanians', count: '5' }));
  await expect(page.getByTestId('relic-lithuanian')).toContainText('精锐烈堤司');
  await expect(page.getByTestId('relic-lithuanian')).toContainText('不适用于翼骑兵');
  await expect(page.getByTestId('relic-lithuanian')).toContainText('超出上限不继续叠加');
  await expect(page.getByTestId('relic-lithuanian-bonus')).toHaveText('当前数量对应的加成说明：+4（最高 +4）。');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('150 金／游戏分钟');
  await page.getByRole('textbox', { name: '已生效圣物数量', exact: true }).fill('2');
  await expect(page.getByTestId('relic-lithuanian-bonus')).toContainText('说明：+2');
  await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Armenians');
  await expect(page.getByTestId('relic-lithuanian')).toHaveCount(0);
  await expect(page.getByTestId('relic-rate-Gold')).toHaveText('60 金／游戏分钟');
  await expect(page.getByTestId('relic-warnings')).toContainText('不会再加一件');
});

test('#238 原始无效字段保持可编辑，非适用研究不会被悄悄清掉', async ({ page }) => {
  await page.goto(url({ count: '-2', minutes: '2.5' }));
  const count = page.getByRole('textbox', {
    name: '已生效圣物数量',
    exact: true,
  });
  await expect(count).toHaveValue('-2');
  await expect(count).toBeEnabled();
  await expect(page.getByRole('alert')).toContainText('圣物数量须为');
  await expect(page.getByTestId('relic-rate-Gold')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();
  await count.fill('2');
  await expect(page.getByTestId('relic-total-Gold')).toHaveText('150 金');
  await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Hindustanis');
  await page
    .getByRole('checkbox', {
      name: '本方已研究大干道（仅印度斯坦）',
      exact: true,
    })
    .check();
  await page.getByRole('combobox', { name: '圣物文明', exact: true }).selectOption('Franks');
  await expect(page.getByRole('alert')).toContainText('仅适用于本方印度斯坦');
  await expect(
    page.getByRole('checkbox', {
      name: '本方已研究大干道（仅印度斯坦）',
      exact: true,
    }),
  ).toBeChecked();
  await page
    .getByRole('checkbox', {
      name: '本方已研究大干道（仅印度斯坦）',
      exact: true,
    })
    .uncheck();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await count.fill('1000001');
  await expect(page.getByRole('alert')).toContainText('1000000');
  await page.getByRole('button', { name: '重置', exact: true }).click();
  await expect(count).toHaveValue('1');
});

test('#238 重复/未知/坏编码/超长链接锁定，保留原文且显式重置', async ({ page }) => {
  for (const query of [encoded() + '&count=5', encoded() + '&bad=1', encoded().replace('count=1', 'count=%E0%A4'), encoded() + '&bad=' + 'x'.repeat(8001)]) {
    await page.goto('./#/relic-income?' + query);
    await expect(page.getByRole('alert')).toContainText('链接结构损坏');
    await expect(page.getByRole('textbox', { name: '原方案链接', exact: true })).toHaveValue(/#\/relic-income\?/);
    await expect(page.getByRole('textbox', { name: '已生效圣物数量', exact: true })).toBeDisabled();
    await expect(page.getByTestId('relic-rate-Gold')).toHaveCount(0);
    await page.getByRole('button', { name: '重置', exact: true }).click();
    await expect(page.getByTestId('relic-rate-Gold')).toHaveText('30 金／游戏分钟');
  }
});

test('#238 剪贴板失败展示完整链接并清除外层无关查询', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error('denied');
        },
      },
    }),
  );
  await page.goto(
    './?unrelated=1#/relic-income?' +
      encoded({
        civ: 'Aztecs',
        count: '7',
        atheism: 'unknown',
      }),
  );
  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('自动复制失败');
  const manual = page.getByRole('textbox', {
    name: '完整方案链接',
    exact: true,
  });
  const full = new URL(await manual.inputValue());
  expect(full.search).toBe('');
  expect(full.hash).toBe(
    '#/relic-income?' +
      encoded({
        civ: 'Aztecs',
        count: '7',
        atheism: 'unknown',
      }),
  );
  await manual.focus();
  expect(
    await manual.evaluate((element) => element instanceof HTMLTextAreaElement && element.selectionEnd === element.value.length && element.selectionStart === 0),
  ).toBe(true);
  await page.goto(full.href);
  await page.reload();
  await expect(page.getByRole('combobox', { name: '圣物文明', exact: true })).toHaveValue('Aztecs');
  await expect(page.getByTestId('relic-result')).toHaveAttribute('data-status', 'paused');
});

test('#238 数据块加载错误明确暂停，不采用普通文明默认结果', async ({ page }) => {
  await page.route(/relic(?:_income|Income)(?:[-.]|\.json)/, (route) => route.abort('failed'));
  await page.goto('./#/relic-income');
  await expect(page.getByTestId('relic-income-page')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('固定圣物数据加载失败');
  await expect(page.getByRole('button', { name: '重试加载数据', exact: true })).toBeVisible();
  await expect(page.getByTestId('relic-rate-Gold')).toHaveCount(0);
});
