import { expect, test, type Page } from '@playwright/test';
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
