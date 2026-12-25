/**
 * Secondary eco calculators journey: /eco-payoff (payback estimation, share roundtrip,
 * 0-villager boundary, validation & bad link) and /construction (multi-builder acceleration,
 * idle-gather opportunity cost, Sicilians/Cumans TC, Keep prerequisites & WCAG AA).
 */
import {
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectResponsiveClean,
  openRoute,
  pickAge,
  test,
} from './helpers/journey';
import { expectCompoundShellStates, expectDisabledFieldStyle, expectDisabledShellStyle, expectEditableFormFields, expectStepBadges } from './helpers/toolForms';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('/eco-payoff: payback calculation, share roundtrip, 0-villager boundary & validation', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('eco-balance')).toContainText('从现在起约');

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('17');
  await page.getByRole('textbox', { name: '观察时长', exact: true }).fill('8.5');
  await page.getByRole('checkbox', { name: '已有独轮推车', exact: true }).check();
  const gain = await page.getByTestId('eco-gain-Wood').textContent();

  await page.getByRole('button', { name: '复制方案链接', exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('/eco-payoff?');
  await page.goto(link);
  await expect(page.getByRole('textbox', { name: '木材村民数', exact: true })).toHaveValue('17');
  await expect(page.getByTestId('eco-gain-Wood')).toHaveText(gain!);

  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('0');
  await expect(page.getByTestId('eco-balance')).toContainText('无有限平衡时间');
  await page.getByRole('textbox', { name: '木材村民数', exact: true }).fill('-1');
  await expect(page.getByRole('alert')).toContainText('村民数须为');
  await expect(page.getByTestId('eco-balance')).toHaveCount(0);

  await openRoute(page, '/eco-payoff?target=no&age=2&age=3', '.eco-errors');
  await expect(page.getByRole('alert')).toContainText('链接参数');
  await expect(page.getByRole('button', { name: '复制方案链接', exact: true })).toBeDisabled();

  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]');
  await expectStepBadges(page, ['1', '2', '3'], 'eco-payoff steps');
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390, 360] as const) {
      await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width, height: 844 }, theme });
      await expectEditableFormFields(page, '.eco-payoff :is(#eco-civ, #eco-age, #eco-target, #eco-minutes, #eco-distance)', `eco-payoff@${width}-${theme}`);
      await expectNoHorizontalOverflow(page, `eco-payoff@${width}-${theme}`);
    }
  }
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const foodInput = page.getByRole('textbox', { name: '食物村民数', exact: true });
  const foodDec = page.getByRole('button', { name: '食物村民数减少一人', exact: true });
  const foodInc = page.getByRole('button', { name: '食物村民数增加一人', exact: true });
  await expect(foodInput).toHaveValue('0');
  await expect(foodDec).toBeDisabled();
  await foodInc.click();
  await expect(foodInput).toHaveValue('1');
  await expect(foodDec).toBeEnabled();
  await foodDec.click();
  await expect(foodInput).toHaveValue('0');
  await expect(foodDec).toBeDisabled();
  await expectCompoundShellStates(page, '#eco-worker-Food', '.eco-stepper:has(#eco-worker-Food)', '0', 'eco food shell');
  await openRoute(page, '/eco-payoff?target=no&age=2&age=3', '.eco-errors', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  await expectDisabledFieldStyle(page, '#eco-civ', 'eco locked civ');
  await expectDisabledFieldStyle(page, '#eco-target', 'eco locked target');
  for (const res of ['Food', 'Wood', 'Gold', 'Stone']) {
    await expectDisabledShellStyle(page, `.eco-stepper:has(#eco-worker-${res})`, `eco locked ${res}`);
  }
  await openRoute(page, '/eco-payoff', '[data-testid="eco-balance"]');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'eco-payoff' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'eco-payoff axe' });
});

test('/construction: multi-builder speed, idle-gather loss, Sicilians/Cumans TC & Keep prereqs', async ({ page }) => {
  await openRoute(page, '/construction', '[data-testid="construction-seconds"]', { viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('construction-seconds')).toHaveText('12.5 秒');
  await expect(page.getByTestId('construction-work')).toHaveText('50 村民秒');
  await page.getByLabel('施工人数', { exact: true }).fill('1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('25 秒');

  await page.getByLabel('施工人数', { exact: true }).fill('0');
  await expect(page.getByTestId('construction-seconds')).toHaveCount(0);
  await page.getByLabel('施工人数', { exact: true }).fill('4');
  await page.getByLabel('原采集任务', { exact: true }).selectOption('wood');
  await expect(page.getByText('原任务停采估算', { exact: true })).toBeVisible();

  // Sicilians Castle TC 75s vs Dark first TC 150s; Cumans Feudal 2nd TC 270s
  await openRoute(
    page,
    '/construction?cv=1&civ=Sicilians&age=3&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109',
    '[data-testid="construction-seconds"]',
  );
  await expect(page.getByTestId('construction-seconds')).toHaveText('75 秒');
  await page.getByLabel('已完成过首座城镇中心', { exact: true }).uncheck();
  await pickAge(page, '#construction-age', '1');
  await expect(page.getByTestId('construction-seconds')).toHaveText('150 秒');

  await openRoute(
    page,
    '/construction?cv=1&civ=Cumans&age=2&techs=&builders=1&baseline=1&tc=1&task=&walk=3&farm=0&building=109',
    '[data-testid="construction-seconds"]',
  );
  await expect(page.getByTestId('construction-seconds')).toHaveText('270 秒');

  // Keep (235) requires Guard Tower prerequisite auto-check
  await openRoute(
    page,
    '/construction?cv=1&civ=Britons&age=4&techs=&builders=4&baseline=1&tc=1&task=&walk=3&farm=0&building=235',
    '[role="alert"]',
  );
  await page.getByLabel('大型箭塔', { exact: true }).check();
  await expect(page.getByLabel('警戒箭塔', { exact: true })).toBeChecked();
  await expect(page.getByTestId('construction-seconds')).toBeVisible();

  await expectStepBadges(page, ['1', '2', '3'], 'construction steps');
  await expectEditableFormFields(page, '.construction-page :is(#construction-civ, #construction-age, #construction-building, #construction-task)', 'construction fields');
  await expectCompoundShellStates(page, '#construction-builders', '.con-stepper:has(#construction-builders)', '4', 'construction builders shell');
  await expectResponsiveClean(page, { scope: 'main .pane', widths: [360, 1280], themes: ['light', 'dark'], label: 'construction' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: 'main .pane', tags: AXE_TAGS, label: 'construction axe' });
  await expectNoHorizontalOverflow(page);
});
