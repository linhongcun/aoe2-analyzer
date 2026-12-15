import { expect, test } from './fixtures';
import { qtyStepperInput, readQtyStepperRects, scrollQtyStepperIntoView } from './production-qty-stepper-2180-hit';
import { emptyTriplet, SCENARIOS, type EntryDef, type ScenarioDef } from './production-qty-stepper-2180-scenarios';
import {
  centerY,
  clickButtonInInputGroup,
  expectArmySourceAndPlanStable,
  expectOutcomeSnippets,
  expectPhysicalClickNoop,
  fillAndStepFromDraft,
  openScenario,
  resetScenarioEntry,
} from './production-qty-stepper-2180-shared';

test.describe.configure({ mode: 'parallel' });

for (const scenario of SCENARIOS) {
  test(`2180 business outcomes ${scenario.key}`, async ({ page, openHash }) => {
    test.setTimeout(120_000);
    await openScenario(page, openHash, scenario, 900, 'light');
    for (const item of scenario.entries) {
      const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
      for (const operation of ['decrement', 'input', 'increment'] as const) {
        await resetScenarioEntry(page, scenario, item);
        await expectOutcomeSnippets(page, item, 'initial', `${scenario.key}/${item.key} 初值`);
        if (operation === 'input') {
          await input.click();
          await expect(input).toBeFocused();
          await expect(input).toHaveValue(item.initial);
        } else {
          const stepped = operation === 'decrement' ? String(Number(item.initial) - 1) : String(Number(item.initial) + 1);
          await input.fill(stepped);
          await expect(input).toHaveValue(stepped);
          await expectOutcomeSnippets(page, item, operation, `${scenario.key}/${item.key} ${operation} 手填同值`);
          await resetScenarioEntry(page, scenario, item);
          await page.getByRole('button', { name: operation === 'decrement' ? item.decrementLabel : item.incrementLabel, exact: true }).click();
          await expect(input).toHaveValue(stepped);
        }
        await expectOutcomeSnippets(page, item, operation === 'input' ? 'initial' : operation, `${scenario.key}/${item.key} ${operation}`);
        for (const other of scenario.entries.filter((candidate) => candidate !== item)) {
          await expect(qtyStepperInput(page, scenario.pageTestId, other.inputId), `${scenario.key}/${item.key} ${operation} 非目标不动`).toHaveValue(
            other.initial,
          );
        }
      }
    }
  });
}

for (const scenario of SCENARIOS) {
  test(`2180 editing keyboard bounds and recovery ${scenario.key}`, async ({ page, openHash }) => {
    test.setTimeout(180_000);
    await openScenario(page, openHash, scenario, 900, 'light');
    for (const item of scenario.entries) {
      const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
      const dec = page.getByRole('button', { name: item.decrementLabel, exact: true });
      const inc = page.getByRole('button', { name: item.incrementLabel, exact: true });
      const copy = page.getByRole('button', { name: '复制方案链接', exact: true });

      await fillAndStepFromDraft(page, scenario, item, -1);
      await fillAndStepFromDraft(page, scenario, item, 1);

      await resetScenarioEntry(page, scenario, item);
      await input.click();
      await page.keyboard.press('Shift+Tab');
      await expect(dec, `${scenario.key}/${item.key} Shift+Tab 到减号`).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(input, `${scenario.key}/${item.key} Enter 只减一步`).toHaveValue(String(Number(item.initial) - 1));

      await resetScenarioEntry(page, scenario, item);
      await input.click();
      await page.keyboard.press('Tab');
      await expect(inc, `${scenario.key}/${item.key} Tab 到加号`).toBeFocused();
      await page.keyboard.press('Space');
      await expect(input, `${scenario.key}/${item.key} Space 只加一步`).toHaveValue(String(Number(item.initial) + 1));
      if (scenario.pageTestId === 'army-supply-page') await expectArmySourceAndPlanStable(page, scenario, item, String(Number(item.initial) + 1));

      await resetScenarioEntry(page, scenario, item);
      await input.fill('0');
      await expect(dec, `${scenario.key}/${item.key} 0 禁减`).toBeDisabled();
      await page.keyboard.press('Shift+Tab');
      await expect(dec, `${scenario.key}/${item.key} 禁用减号跳过反向 Tab`).not.toBeFocused();
      await expectPhysicalClickNoop(page, scenario, item, 0, '0');
      await inc.click();
      await expect(input).toHaveValue('1');

      await resetScenarioEntry(page, scenario, item);
      await input.fill(String(item.max));
      await expect(inc, `${scenario.key}/${item.key} 上限禁加`).toBeDisabled();
      await page.keyboard.press('Tab');
      await expect(inc, `${scenario.key}/${item.key} 禁用加号跳过正向 Tab`).not.toBeFocused();
      await expectPhysicalClickNoop(page, scenario, item, 1, String(item.max));
      await dec.click();
      await expect(input).toHaveValue(String(item.max - 1));

      for (const invalidCase of [
        {
          raw: 'abc',
          steps: [
            [-1, '0'],
            [1, '1'],
          ] as const,
        },
        {
          raw: '1.5',
          steps: [
            [-1, '1'],
            [1, '2'],
          ] as const,
        },
        { raw: '-1', steps: [[1, '0']] as const, blocked: -1 as const },
        { raw: String(item.max + 1), steps: [[-1, String(item.max)]] as const, blocked: 1 as const },
      ]) {
        for (const [direction, expected] of invalidCase.steps) {
          await resetScenarioEntry(page, scenario, item);
          await input.fill(invalidCase.raw);
          await expect(input, `${scenario.key}/${item.key} ${invalidCase.raw} 错误关联`).toHaveAttribute('aria-invalid', 'true');
          await expect(input).toHaveAttribute('aria-describedby', item.errorId);
          await expect(page.locator(`#${item.errorId}`)).toContainText(item.errorText);
          await expect(copy).toBeDisabled();
          if (invalidCase.blocked) {
            const blockedButton = invalidCase.blocked < 0 ? dec : inc;
            await expect(blockedButton, `${scenario.key}/${item.key} ${invalidCase.raw} 越界同向禁用`).toBeDisabled();
          }
          await clickButtonInInputGroup(page, scenario, item, direction < 0 ? 0 : 1);
          await expect(input, `${scenario.key}/${item.key} ${invalidCase.raw} ${direction < 0 ? '减' : '加'}纠错`).toHaveValue(expected);
          await expect(page.locator(`#${item.errorId}`)).toHaveCount(0);
          await expect(copy).toBeEnabled();
        }
        if (invalidCase.blocked) {
          await resetScenarioEntry(page, scenario, item);
          await input.fill(invalidCase.raw);
          await expect(copy).toBeDisabled();
          await expectPhysicalClickNoop(page, scenario, item, invalidCase.blocked < 0 ? 0 : 1, invalidCase.raw);
          await expect(input, `${scenario.key}/${item.key} ${invalidCase.raw} 禁用同向不穿透`).toHaveValue(invalidCase.raw);
        }
      }

      await resetScenarioEntry(page, scenario, item);
      await input.fill('');
      await expect(dec, `${scenario.key}/${item.key} 空值禁减`).toBeDisabled();
      await inc.click();
      await expect(input, `${scenario.key}/${item.key} 空值加一`).toHaveValue('1');
    }
  });
}

test('2180 twelve-row isolation, paused last row sharing and double-error recovery', async ({ page, context, openHash }) => {
  test.setTimeout(180_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const rows = Array.from({ length: 12 }, (_, index) => `83:109:${index + 2}`).join(',');
  const hash = `/production?civ=Chinese&age=4&rows=${rows}`;
  const scenario: ScenarioDef = { key: 'twelve-rows', pageTestId: 'production-page', hash, entries: [] };
  await openHash(hash, { ready: '[data-testid="production-total"]', viewport: { width: 901, height: 900 }, theme: 'light', waitFonts: true });
  await expect(page.getByTestId('production-row')).toHaveCount(12);

  for (let index = 0; index < 12; index += 1) {
    const inputId = `production-count-${index}`;
    const initial = String(index + 2);
    const item: EntryDef = {
      key: `row-${index}`,
      inputId,
      initial,
      min: 0,
      max: 100,
      inputLabel: `需求 ${index + 1} 建筑数量`,
      decrementLabel: `需求 ${index + 1} 建筑数减 1`,
      incrementLabel: `需求 ${index + 1} 建筑数加 1`,
      errorId: `production-count-error-${index}`,
      errorText: '建筑数量须为 0–100 的整数。',
      totals: { initial: '', decrement: '', increment: '' },
      food: emptyTriplet,
      population: emptyTriplet,
      entities: emptyTriplet,
      civBadge: emptyTriplet,
    };
    await scrollQtyStepperIntoView(page, 'production-page', inputId);
    const rects = await readQtyStepperRects(page, 'production-page', inputId);
    const y = centerY(rects.input);
    const probes = [
      { name: 'dec-right-0.5', x: rects.dec.right - 0.5, y: centerY(rects.dec), value: String(index + 1) },
      { name: 'input-right-0.5', x: rects.input.right - 0.5, y, value: initial },
      { name: 'input-right-0.125', x: rects.input.right - 0.125, y, value: initial },
      { name: 'inc-left-0.5', x: rects.inc.left + 0.5, y: centerY(rects.inc), value: String(index + 3) },
    ];
    for (const probe of probes) {
      await resetScenarioEntry(page, scenario, item);
      const beforeUrl = page.url();
      await page.mouse.click(probe.x, probe.y);
      await expect(page.locator(`#${inputId}`), `第 ${index + 1} 行 ${probe.name}`).toHaveValue(probe.value);
      if (probe.name.startsWith('input')) expect(page.url(), `第 ${index + 1} 行 ${probe.name} 地址不动`).toBe(beforeUrl);
      for (let other = 0; other < 12; other += 1) {
        if (other !== index)
          await expect(page.locator(`#production-count-${other}`), `第 ${index + 1} 行操作时第 ${other + 1} 行不动`).toHaveValue(String(other + 2));
      }
    }
  }

  const targetHash = `#${hash}`;
  await page.evaluate((next) => {
    location.hash = next;
  }, targetHash);
  await expect(page.locator('#production-count-11')).toHaveValue('13');
  await page.locator('#production-count-11').fill('0');
  await expect(page.getByTestId('production-row').nth(11)).toContainText('已暂停');
  const copy = page.getByRole('button', { name: '复制方案链接', exact: true });
  await expect(copy).toBeEnabled();
  await copy.click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const reopened = await context.newPage();
  await reopened.goto(copied);
  await expect(reopened.getByTestId('production-row')).toHaveCount(12);
  for (let index = 0; index < 11; index += 1) await expect(reopened.locator(`#production-count-${index}`)).toHaveValue(String(index + 2));
  await expect(reopened.locator('#production-count-11')).toHaveValue('0');
  await expect(reopened.getByTestId('production-row').nth(11)).toContainText('已暂停');
  await reopened.close();

  await page.locator('#production-count-0').fill('abc');
  await page.locator('#production-count-1').fill('abc');
  await expect(page.locator('#production-count-error-0')).toBeVisible();
  await expect(page.locator('#production-count-error-1')).toBeVisible();
  await expect(copy).toBeDisabled();
  await page.locator('#production-count-0').fill('2');
  await expect(page.locator('#production-count-error-0')).toHaveCount(0);
  await expect(page.locator('#production-count-error-1')).toBeVisible();
  await expect(copy).toBeDisabled();
  await page.locator('#production-count-1').fill('3');
  await expect(page.locator('#production-count-error-1')).toHaveCount(0);
  await expect(copy).toBeEnabled();
  await expect(page.getByTestId('production-total')).toBeVisible();
});
