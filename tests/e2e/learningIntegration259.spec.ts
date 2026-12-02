import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// 开局与对局组入口数从 pageRegistry 派生（与 pageBudget282 同样读 TS AST；口径同 sections.ts 的 HOME_GROUPS），新增工具不必改这里。
const registry = ts.createSourceFile('pageRegistry.ts', readFileSync('src/shared/nav/pageRegistry.ts', 'utf8'), ts.ScriptTarget.Latest, true);
let PLANNING_COUNT = 0;
(function visit(node: ts.Node) {
  if (ts.isObjectLiteralExpression(node)) {
    const fields = Object.fromEntries(
      node.properties.flatMap((property) =>
        ts.isPropertyAssignment(property) && ts.isStringLiteral(property.initializer) ? [[property.name.getText(registry), property.initializer.text]] : [],
      ),
    );
    // 组键为 match（开局与对局）；历史曾误写 planning 导致本 spec 在基线亦无法加载（基线对照证据见修复报告）。
    if (fields.key && fields.lane && fields.group === 'match' && fields.status !== 'planned') PLANNING_COUNT++;
  }
  ts.forEachChild(node, visit);
})(registry);
if (PLANNING_COUNT < 1) throw new Error('pageRegistry 未解析出开局与对局入口');
const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (error) => messages.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text());
  });
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#259 学习入口及既有工具 ${width} ${theme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/');
      const home = page.locator('#home');
      await expect(home.locator('.home-group')).toHaveCount(4);
      await expect(home.getByRole('region', { name: '开局与对局', exact: true }).getByRole('link')).toHaveCount(PLANNING_COUNT);
      await page.screenshot({ path: info.outputPath(`learning259-${theme}-${width}.png`), fullPage: true });
    });

for (const [route, id] of [['scouting', 'scouting-page']] as const)
  test(`#259 静态入口保留损坏条件 ${route}`, async ({ page }) => {
    await page.goto(`./${route}/?unrecognized=%ZZ`);
    await expect(page.getByTestId(id).getByRole('alert').first()).toBeVisible();
    expect(new URL(page.url()).hash).toContain('unrecognized=%ZZ');
  });

/** #269 起，观察的时间、范围与时效收进「补充…（可选）」折叠区，先展开再操作。 */
async function openOptional(observation: Locator) {
  const details = observation.locator('details');
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await details.locator('summary').click();
}

test('#259 侦察卡复制出的完整静态链接恢复两组观察', async ({ page }) => {
  await page.goto('./#/scouting');
  const field = page.locator('[data-observation="military-building"]');
  await field.getByRole('combobox').first().selectOption('seen');
  await openOptional(field);
  await field.getByRole('textbox').fill('12:30');
  await field.getByRole('combobox').last().selectOption('enemy-front');
  await page.getByRole('combobox', { name: '情境', exact: true }).selectOption('walled');
  await page.getByRole('combobox', { name: '我的当前阶段', exact: true }).selectOption('castle');
  const second = page.locator('[data-observation="new-town-center"]');
  await second.getByRole('combobox').first().selectOption('seen');
  await openOptional(second);
  await second.getByRole('textbox').fill('25:00');
  await second.getByRole('combobox').last().selectOption('enemy-edge');
  await second.getByRole('checkbox').check();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => localStorage.setItem('integration-scouting-link', value) },
    }),
  );
  await page.getByRole('button', { name: '复制情报链接', exact: true }).click();
  const copied = await page.evaluate(() => localStorage.getItem('integration-scouting-link'));
  expect(copied).toBeTruthy();
  await page.goto(copied!);
  await expect(page.getByTestId('scouting-page')).toBeVisible();
  await expect(page.getByRole('combobox', { name: '情境', exact: true })).toHaveValue('walled');
  await openOptional(second);
  await expect(second.getByRole('textbox')).toHaveValue('25:00');
  await expect(second.getByRole('checkbox')).toBeChecked();
  await page.getByRole('combobox', { name: '情境', exact: true }).selectOption('early');
  await expect(field.getByRole('combobox').first()).toHaveValue('seen');
  await openOptional(field);
  await expect(field.getByRole('textbox')).toHaveValue('12:30');
  await expect(field.getByRole('combobox').last()).toHaveValue('enemy-front');
});

const contexts = [['/matchup', '先辨析侦察线索与缺失信息', 'scouting-page']] as const;
for (const [route, label, id] of contexts)
  test(`#259 上下文入口 ${label}`, async ({ page }) => {
    await page.goto('./#' + route);
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByTestId(id)).toBeVisible();
  });
