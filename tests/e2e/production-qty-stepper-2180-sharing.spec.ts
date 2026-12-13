import { expect, hashParams, test } from './fixtures';
import { qtyStepperInput } from './production-qty-stepper-2180-hit';
import { SCENARIOS } from './production-qty-stepper-2180-scenarios';
import {
  expectOutcomeSnippets,
  expectProductionQueryRestored,
  neutralizeArmyPlan,
  normalizeArmyPlanForCompare,
  openScenario,
  readTotal,
  resetScenarioEntry,
  scenarioQuery,
} from './production-qty-stepper-2180-shared';

test.describe.configure({ mode: 'parallel' });

for (const scenario of SCENARIOS) {
  test(`2180 copy reopen ${scenario.key}`, async ({ page, context, openHash }) => {
    test.setTimeout(180_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openScenario(page, openHash, scenario, 900, 'light');
    const copy = page.getByRole('button', { name: '复制方案链接', exact: true });
    for (const item of scenario.entries) {
      const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
      const actions = [
        { key: 'focus', value: item.initial },
        { key: 'decrement', value: String(Number(item.initial) - 1) },
        { key: 'increment', value: String(Number(item.initial) + 1) },
        { key: 'fill', value: String(Number(item.initial) + 2) },
      ] as const;
      for (const action of actions) {
        await resetScenarioEntry(page, scenario, item);
        if (action.key === 'focus') await input.click();
        else if (action.key === 'decrement') await page.getByRole('button', { name: item.decrementLabel, exact: true }).click();
        else if (action.key === 'increment') await page.getByRole('button', { name: item.incrementLabel, exact: true }).click();
        else await input.fill(action.value);
        await expect(input).toHaveValue(action.value);
        if (action.key === 'focus') await expect(input).toBeFocused();
        const total = await readTotal(page);
        await copy.click();
        const copied = await page.evaluate(() => navigator.clipboard.readText());
        const reopened = await context.newPage();
        await reopened.goto(copied);
        await expect(qtyStepperInput(reopened, scenario.pageTestId, item.inputId)).toHaveValue(action.value);
        await expect(reopened.getByTestId('production-total')).toHaveText(total);
        for (const other of scenario.entries.filter((candidate) => candidate !== item)) {
          await expect(qtyStepperInput(reopened, scenario.pageTestId, other.inputId)).toHaveValue(other.initial);
        }
        if (scenario.pageTestId === 'production-page') {
          const expectedCiv = scenarioQuery(scenario.hash).get('civ');
          const expectedAge = scenarioQuery(scenario.hash).get('age');
          await expect(reopened.locator('#production-civ')).toHaveAttribute('data-value', expectedCiv ?? '');
          await expect(reopened.locator('#production-age')).toHaveAttribute('data-value', expectedAge ?? '');
          expectProductionQueryRestored(hashParams(reopened), scenario, item, action.value);
        } else {
          const original = scenarioQuery(scenario.hash);
          const restored = hashParams(reopened);
          expect(restored.get('asSource'), '重开阵容补给 asSource 逐字一致').toBe(original.get('asSource'));
          expect(normalizeArmyPlanForCompare(neutralizeArmyPlan(restored.get('asPlan'), item, item.initial)), '重开阵容补给 asPlan 非目标字段一致').toEqual(
            normalizeArmyPlanForCompare(neutralizeArmyPlan(hashParams(page).get('asPlan'), item, item.initial)),
          );
          await expect(reopened.getByRole('link', { name: '返回原阵容账本', exact: true })).toBeVisible();
        }
        if (action.key === 'decrement' || action.key === 'increment')
          await expectOutcomeSnippets(reopened, item, action.key, `${scenario.key}/${item.key}/${action.key} 重开`);
        expect(copied, `${scenario.key}/${item.key}/${action.key} 复制生产链接`).toContain('/#/production?');
        await reopened.close();
        await resetScenarioEntry(page, scenario, item);
      }
    }
  });
}

test('2180 clipboard denial manual link recovery in both page modes', async ({ page, context, openHash }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const original = navigator.clipboard.writeText.bind(navigator.clipboard);
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: (text: string) => {
        if ((window as unknown as { __qty2180DenyClipboard?: boolean }).__qty2180DenyClipboard)
          return Promise.reject(new DOMException('denied by test', 'NotAllowedError'));
        return original(text);
      },
    });
  });
  for (const scenario of [SCENARIOS[0]!, SCENARIOS.find((item) => item.key === 'army-wei-tuntian')!]) {
    const item = scenario.entries[0]!;
    await openScenario(page, openHash, scenario, 900, scenario.pageTestId === 'army-supply-page' ? 'dark' : 'light');
    await page.evaluate(() => {
      (window as unknown as { __qty2180DenyClipboard?: boolean }).__qty2180DenyClipboard = true;
    });
    await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
    await expect(page.locator('.calc-dock-note')).toContainText('自动复制失败');
    const manual = page.locator('.production-manual input');
    await expect(manual).toBeVisible();
    await manual.click();
    await expect(manual).toBeFocused();
    const manualValue = await manual.inputValue();
    expect(manualValue).toContain('/production?');
    const selection = await manual.evaluate((el: HTMLInputElement) => ({ start: el.selectionStart, end: el.selectionEnd, length: el.value.length }));
    expect(selection.start).toBe(0);
    expect(selection.end).toBe(selection.length);
    const reopened = await context.newPage();
    await reopened.goto(manualValue);
    await expect(qtyStepperInput(reopened, scenario.pageTestId, item.inputId)).toHaveValue(item.initial);
    await reopened.close();
    await page.getByRole('button', { name: item.incrementLabel, exact: true }).click();
    await expect(qtyStepperInput(page, scenario.pageTestId, item.inputId)).toHaveValue(String(Number(item.initial) + 1));
    await expect(manual).toHaveCount(0);
    await expect(page.locator('.calc-dock-note')).toHaveCount(0);
    await page.evaluate(() => {
      (window as unknown as { __qty2180DenyClipboard?: boolean }).__qty2180DenyClipboard = false;
    });
  }
});
