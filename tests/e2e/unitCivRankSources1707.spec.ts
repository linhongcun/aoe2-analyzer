import { expect, test, type Locator, type Page } from '@playwright/test';
import { errorsFrom, metric, panel, price, quote, research, row, source, target, theme, visualChecks } from './rankSources1707Helpers';

const gun = '/unit/5?rankTech=219&rankAge=4';
const section = (page: Page) => page.locator('#unit-civ-rank');
const search = (rank: Locator, name: string) => rank.locator('#ucr-search').fill(name);
const trigger = (rank: Locator, civ: string, name: string | RegExp) => row(rank, civ).getByRole('button', { name });
const actualQuote = (rank: Locator, stage: string, expected: Record<string, string>) =>
  Promise.all(Object.entries(expected).map(([res, value]) => expect(price(quote(rank), stage, res)).toHaveText(value)));

async function tradeCards(rank: Locator) {
  await expect(quote(rank)).toHaveCount(1);
  await expect(quote(rank).locator('[data-price-stage]')).toHaveCount(2);
  await actualQuote(rank, 'catalog', { Wood: '100', Gold: '50', total: '150' });
  await actualQuote(rank, 'final', { Wood: '40', Gold: '25', total: '65' });
  await expect(quote(rank)).toContainText('最终训练价（已研究丝绸之路、造船匠）');
  await expect(quote(rank).locator('li')).toHaveText([
    '需研究 · 丝绸之路：木材、黄金均减免 50%。',
    '需研究 · 造船匠：在该步骤前的费用基础上再减木材费 20%，黄金不变。',
  ]);
}

async function verifyUnitDestination(page: Page) {
  await expect(page).toHaveURL(/\/unit\/5\/Hindustanis\/4\/211,212,219,507\/\?me=Saxons&opp=Franks&tab=sim$/);
  await expect(page.getByRole('link', { name: '回对局助手' })).toBeVisible();
  const sim = page.locator('#unit-sim');
  const checked = sim.locator('input[type="checkbox"]:checked').filter({ visible: true });
  await expect(checked).toHaveCount(4);
  const data = (name: string) =>
    sim
      .locator('.simtab tr')
      .filter({ has: page.getByText(name, { exact: true }) })
      .locator('td')
      .last();
  await expect(data('射程')).toHaveText('9');
  await expect(data('近战护甲')).toHaveText('5');
  await expect(data('穿刺护甲')).toHaveText('5');
  await expect(sim.getByRole('checkbox', { name: /印度火铳/ })).toBeChecked();
  await sim.getByRole('checkbox', { name: /印度火铳/ }).uncheck();
  await expect(data('射程')).toHaveText('7');
  await expect(data('近战护甲')).toHaveText('5');
  await expect(data('穿刺护甲')).toHaveText('5');
  await expect(page).toHaveURL(/\/unit\/5\/Hindustanis\/4\/211,212,219\/\?me=Saxons&opp=Franks&tab=sim$/);
}

for (const mode of ['light', 'dark'] as const) {
  test(`desktop ${mode}: gunpowder sources, single quote, keyboard and actual simulator`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await theme(page, mode);
    const errors = errorsFrom(page);
    await page.goto(`./#${gun}&me=Saxons&opp=Franks&r=2`);
    const rank = section(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    await search(rank, '土耳其');
    const life = trigger(rank, 'Turks', /土耳其生命来源/);
    const time = trigger(rank, 'Turks', /土耳其训练时间来源/);
    const shell = panel(rank, 'Turks');
    await target(life, shell);
    await expect(shell).toBeHidden();
    await expect(shell.locator('td')).toBeEmpty();
    await life.focus();
    await page.keyboard.press('Enter');
    await expect(life).toBeFocused();
    await expect(metric(source(rank), 'hp')).toHaveText(['40', '50']);
    await page.keyboard.press('Space');
    await expect(shell).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(time).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(metric(source(rank), 'bt')).toHaveText(['34.0 秒', '27.2 秒']);
    await expect(source(rank)).toContainText('只选土耳其也生效。');
    await search(rank, '印度斯坦');
    await expect(source(rank)).toHaveCount(0);
    await trigger(rank, 'Hindustanis', /护甲|近甲/).click();
    for (const col of ['ma', 'pa']) await expect(metric(source(rank), col)).toHaveText(['4', '5']);
    await trigger(rank, 'Hindustanis', /印度火铳研发明细/).click();
    await expect(source(rank)).toHaveCount(0);
    await expect(metric(research(rank, 507), 'rng')).toHaveText(['7', '9']);
    await expect(research(rank, 507)).toContainText('近甲、远甲均保持 5。');
    await visualChecks(page, rank);
    await search(rank, '不存在的文明');
    await expect(rank.locator('[data-t="ucr-empty"]')).toBeVisible();
    await rank.getByRole('button', { name: '清除搜索' }).click();
    for (const [civ, name, values, preserved] of [
      ['Italians', '意大利', { Food: '36', Gold: '40', total: '76' }, '烟火之术'],
      ['Portuguese', '葡萄牙', { Food: '45', Gold: '40', total: '85' }, '火绳枪'],
    ] as const) {
      await search(rank, name);
      await trigger(rank, civ, /训练价来源/).click();
      await actualQuote(rank, 'catalog', { Food: '45', Gold: '50', total: '95' });
      await actualQuote(rank, 'final', values);
      await expect(row(rank, civ)).toContainText(preserved);
    }
    await search(rank, '印度斯坦');
    await row(rank, 'Hindustanis')
      .getByRole('link', { name: /在模拟器打开/ })
      .click();
    await verifyUnitDestination(page);
    expect(errors).toEqual([]);
  });

  test(`touch ${mode}: a single tap reveals both gun groups, then trade cog quote and research`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      const errors = errorsFrom(page);
      await theme(page, mode);
      await page.goto(`./#${gun}&me=Saxons&opp=Franks&r=2`);
      const rank = section(page);
      await search(rank, '土耳其');
      const end = trigger(rank, 'Turks', /土耳其明细/);
      await target(end, panel(rank, 'Turks'));
      await expect(row(rank, 'Turks').locator('.ucr-civ-tags button')).toHaveCount(0);
      await end.tap();
      await expect(source(rank)).toHaveCount(2);
      await expect(metric(source(rank), 'hp')).toHaveText(['40', '50']);
      await expect(metric(source(rank), 'bt')).toHaveText(['34.0 秒', '27.2 秒']);
      await end.tap();
      await expect(source(rank)).toHaveCount(0);
      await search(rank, '印度斯坦');
      await trigger(rank, 'Hindustanis', /印度斯坦明细/).tap();
      await expect(metric(research(rank, 507), 'rng')).toHaveText(['7', '9']);
      await visualChecks(page, rank);
      await panel(rank, 'Hindustanis')
        .getByRole('link', { name: /在模拟器打开/ })
        .tap();
      await verifyUnitDestination(page);

      await page.goto('./#/unit/17');
      await search(rank, '意大利');
      const trade = trigger(rank, 'Italians', /意大利明细/);
      await expect(row(rank, 'Italians').locator('.ucr-civ-tags button')).toHaveCount(0);
      await expect(row(rank, 'Italians')).toContainText('需研究 · 造船匠');
      await trade.tap();
      await tradeCards(rank);
      await expect(metric(research(rank, 499), 'totalCost')).toHaveText(['130', '65']);
      await expect(metric(research(rank, 499), 'gold')).toHaveText(['50', '25']);
      await page.setViewportSize({ width: 360, height: 800 });
      await visualChecks(page, rank, false);
      await trade.tap();
      await expect(quote(rank)).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test('desktop trade ownership and fishing boat shared ID, 721/720 focus, and sorting', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/unit/17');
  const rank = section(page);
  await search(rank, '意大利');
  const shipwright = trigger(rank, 'Italians', /造船匠/);
  const silk = trigger(rank, 'Italians', /丝绸之路/);
  const id = await target(shipwright, panel(rank, 'Italians'));
  await expect(silk).toHaveAttribute('aria-controls', id);
  await shipwright.click();
  await tradeCards(rank);
  await expect(research(rank, 499)).toHaveCount(0);
  await silk.click();
  await expect(quote(rank)).toHaveCount(0);
  await expect(metric(research(rank, 499), 'totalCost')).toHaveText(['130', '65']);
  await expect(metric(research(rank, 499), 'gold')).toHaveText(['50', '25']);
  await rank.locator('.ucr-table > thead').getByRole('button', { name: '文明' }).click();
  await expect(silk).toHaveAttribute('aria-controls', id);
  await expect(research(rank, 499)).toBeVisible();

  await page.goto('./#/unit/13');
  await search(rank, '意大利');
  const auto = trigger(rank, 'Italians', /意大利训练价来源/);
  const fishShipwright = trigger(rank, 'Italians', /造船匠/);
  const fishPanel = panel(rank, 'Italians');
  const fishId = await target(auto, fishPanel);
  await expect(fishShipwright).toHaveAttribute('aria-controls', fishId);
  await auto.click();
  await expect(fishShipwright).toHaveAttribute('aria-expanded', 'false');
  await fishShipwright.click();
  await expect(auto).toHaveAttribute('aria-expanded', 'false');
  await expect(fishShipwright).toBeFocused();
  await expect(quote(rank)).toHaveCount(1);
  for (const [stage, value] of [
    ['catalog', '75'],
    ['standing', '64'],
    ['final', '51'],
  ] as const)
    await actualQuote(rank, stage, { Wood: value, total: value });
  await page.setViewportSize({ width: 721, height: 800 });
  await page.setViewportSize({ width: 720, height: 800 });
  const end = trigger(rank, 'Italians', /意大利明细/);
  await expect(end).toBeFocused();
  await expect(end).toHaveAttribute('aria-controls', fishId);
  await expect(end).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 721, height: 800 });
  await expect(fishShipwright).toBeFocused();
  await expect(fishShipwright).toHaveAttribute('aria-expanded', 'false');
  await expect(fishPanel).toBeHidden();
  await rank.locator('#ucr-search').focus();
  await page.setViewportSize({ width: 720, height: 800 });
  await expect(rank.locator('#ucr-search')).toBeFocused();
});

test('the filtered gun rank opens a real equal-resource PK with both resolved sides', async ({ page }) => {
  await page.goto(`./#${gun}`);
  const rank = section(page);
  await search(rank, '印度斯坦');
  await row(rank, 'Hindustanis').getByRole('button', { name: '选印度斯坦进单位 PK' }).click();
  await search(rank, '土耳其');
  await row(rank, 'Turks').getByRole('button', { name: '选土耳其进单位 PK' }).click();
  await rank.locator('[data-t="ucr-pk-go"]').click();
  await expect(page).toHaveURL(/a=5.Hindustanis.4.f.&b=5.Turks.4.f.&m=r&bud=3000/);
  for (const [side, name, rng, armor] of [
    ['a', '印度斯坦', '9', '5 / 5'],
    ['b', '土耳其', '7', '4 / 4'],
  ] as const) {
    const card = page.locator(`#duel-${side}`);
    await expect(card).toContainText(name);
    const stat = (name: string) =>
      card
        .locator('.duel-stat-cell')
        .filter({ has: page.getByText(name, { exact: true }) })
        .locator('dd');
    await expect(stat('射程')).toContainText(rng);
    await expect(stat('护甲')).toHaveText(armor);
  }
});
