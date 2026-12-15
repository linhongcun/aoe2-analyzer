import { expect, expectAxeClean, test } from './fixtures';
import { qtyStepperInput, readQtyStepperRects, scrollQtyStepperIntoView } from './production-qty-stepper-2180-hit';
import { SCENARIOS } from './production-qty-stepper-2180-scenarios';
import { centerY, openScenario, resetScenarioEntry } from './production-qty-stepper-2180-shared';

test('2180 army feitoria scroll anchoring keeps the clicked plus button stable at 390px', async ({ page, openHash }) => {
  const scenario = SCENARIOS.find((item) => item.key === 'army-portuguese-feitoria')!;
  const item = scenario.entries[0]!;
  await openScenario(page, openHash, scenario, 390, 'light');
  await scrollQtyStepperIntoView(page, scenario.pageTestId, item.inputId);
  const before = await readQtyStepperRects(page, scenario.pageTestId, item.inputId);
  const beforeScrollY = await page.evaluate(() => scrollY);
  await page.mouse.click((before.inc.left + before.inc.right) / 2, centerY(before.inc));
  await expect(qtyStepperInput(page, scenario.pageTestId, item.inputId)).toHaveValue('3');
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const after = await readQtyStepperRects(page, scenario.pageTestId, item.inputId);
  const afterScrollY = await page.evaluate(() => scrollY);
  expect(Math.abs(after.inc.top - before.inc.top), '大商站 2 到 3 加号视口纵坐标稳定').toBeLessThanOrEqual(1);
  expect(beforeScrollY - afterScrollY, '滚动锚定同步补偿上方缩短的 67px').toBeGreaterThanOrEqual(65);
  expect(beforeScrollY - afterScrollY, '滚动锚定同步补偿上方缩短的 67px').toBeLessThanOrEqual(69);
});

test('2180 train-total contrast control and ordinary army building input remain outside the scoped fix', async ({ page, openHash }) => {
  await openHash('/production?mode=train-total&civ=Chinese&age=4&units=83:2', {
    ready: '[data-testid="train-total-result"]',
    viewport: { width: 900, height: 900 },
    theme: 'light',
    waitFonts: true,
  });
  const trainStyles = await page
    .locator('.train-total-page .train-total-row .qty-stepper')
    .first()
    .evaluate((group) => {
      const input = group.querySelector('input');
      return {
        columnGap: getComputedStyle(group).columnGap,
        overflow: getComputedStyle(group).overflow,
        buttonWidth: group.children[0] ? getComputedStyle(group.children[0]).width : '',
        beforeContent: getComputedStyle(group, '::before').content,
        afterContent: getComputedStyle(group, '::after').content,
        inputBoxShadow: input ? getComputedStyle(input).boxShadow : '',
      };
    });
  expect(trainStyles.columnGap, '训练总价仍使用 1px 对照样式').toBe('1px');
  expect(trainStyles.overflow, '训练总价既有 overflow 不变').toBe('visible');
  expect(trainStyles.buttonWidth, '训练总价按钮仍 44px').toBe('44px');
  expect(trainStyles.beforeContent, '训练总价不命中第一分隔线').toBe('none');
  expect(trainStyles.afterContent, '训练总价不命中第二分隔线').toBe('none');
  expect(trainStyles.inputBoxShadow, '训练总价输入框既有分隔线保留').not.toBe('none');

  const army = SCENARIOS.find((item) => item.key === 'army-portuguese-feitoria')!;
  await openScenario(page, openHash, army, 900, 'light');
  const ordinary = page.locator('input[aria-label="第 1 行 建筑座数"]');
  await expect(ordinary).toBeVisible();
  await expect(ordinary).not.toHaveClass(/qty-stepper-input/);
  expect(await ordinary.evaluate((el) => el.closest('.qty-stepper') !== null), '阵容普通建筑座数不在数量步进器内').toBe(false);
  await ordinary.fill('2');
  await expect(ordinary).toHaveValue('2');
});

test('2180 scoped supply fields pass local accessibility checks', async ({ page, openHash }) => {
  const production = SCENARIOS.find((item) => item.key === 'production-gurjaras-mill')!;
  const army = SCENARIOS.find((item) => item.key === 'army-gurjaras-mill')!;
  await openScenario(page, openHash, production, 900, 'light');
  await expectAxeClean(page, { include: '.production-supply-panel', label: '持续生产供给数量组局部 Axe' });
  await openScenario(page, openHash, army, 901, 'dark');
  await expectAxeClean(page, { include: '.production-supply-panel', label: '阵容补给供给数量组局部 Axe' });
});

test('2180 visual focus hover active and disabled states stay inside the scoped controls', async ({ page, openHash }) => {
  const scenario = SCENARIOS[0]!;
  const item = scenario.entries[0]!;
  await openScenario(page, openHash, scenario, 900, 'light');
  const input = qtyStepperInput(page, scenario.pageTestId, item.inputId);
  const dec = page.getByRole('button', { name: item.decrementLabel, exact: true });
  const inc = page.getByRole('button', { name: item.incrementLabel, exact: true });
  const readVisual = async (buttonIndex: 0 | 1) =>
    input.evaluate((el, index) => {
      const group = el.closest('.qty-stepper');
      if (!group) throw new Error('missing quantity stepper');
      const button = group.children[index === 0 ? 0 : 2]!;
      const before = getComputedStyle(button, '::before');
      return {
        groupOverflow: getComputedStyle(group).overflow,
        outlineWidth: getComputedStyle(button).outlineWidth,
        outlineOffset: getComputedStyle(button).outlineOffset,
        inputOutlineWidth: getComputedStyle(el).outlineWidth,
        inputOutlineOffset: getComputedStyle(el).outlineOffset,
        beforeBackground: before.backgroundColor,
        beforeWidth: before.width,
        beforePointerEvents: before.pointerEvents,
        color: getComputedStyle(button).color,
        cursor: getComputedStyle(button).cursor,
      };
    }, buttonIndex);

  await input.click();
  let visual = await readVisual(1);
  expect(visual.inputOutlineWidth, '输入框焦点环宽').toBe('2px');
  expect(visual.inputOutlineOffset, '输入框焦点环内缩').toBe('-3px');
  expect(visual.groupOverflow, '焦点环不被外框裁切').toBe('visible');

  await page.keyboard.press('Shift+Tab');
  await expect(dec).toBeFocused();
  visual = await readVisual(0);
  expect(visual.outlineWidth, '减号焦点环宽').toBe('2px');
  expect(visual.outlineOffset, '减号焦点环内缩').toBe('-3px');

  const incBox = await inc.boundingBox();
  expect(incBox).not.toBeNull();
  await page.mouse.move(incBox!.x + incBox!.width / 2, incBox!.y + incBox!.height / 2);
  const idle = await readVisual(1);
  await page.mouse.move(0, 0);
  await page.mouse.move(incBox!.x + incBox!.width / 2, incBox!.y + incBox!.height / 2);
  const hovered = await readVisual(1);
  expect(hovered.beforeWidth, '悬停保持 32px 圆底').toBe('32px');
  expect(hovered.beforePointerEvents, '悬停圆底不接收指针').toBe('none');
  expect(hovered.beforeBackground, '悬停圆底色应可辨').not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.down();
  const active = await readVisual(1);
  await page.mouse.up();
  expect(active.beforeBackground, '按压圆底与悬停可区分').not.toBe(hovered.beforeBackground);
  expect(idle.beforeWidth, '常态圆底仍为 32px').toBe('32px');

  await resetScenarioEntry(page, scenario, item);
  await input.fill('0');
  await expect(dec).toBeDisabled();
  const decBox = await dec.boundingBox();
  expect(decBox).not.toBeNull();
  await page.mouse.move(decBox!.x + decBox!.width / 2, decBox!.y + decBox!.height / 2);
  const disabled = await readVisual(0);
  expect(disabled.beforeBackground, '禁用态撤销圆底').toBe('rgba(0, 0, 0, 0)');
  expect(disabled.cursor, '禁用态原生光标').toBe('not-allowed');
});
