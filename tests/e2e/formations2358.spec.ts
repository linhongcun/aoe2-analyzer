import { expect, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };

test('第 5 批 8 国断金三档全亮、15+15 行序零金与独科支点展示', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const cases = [
    { civ: 'Hindustanis', route: 'hindustanis-pikeman-trash-zero-gold', title: '长枪兵＋翼骑兵／精锐掷矛手', cardTitle: '长枪兵＋翼骑兵', altCardTitle: '长枪兵＋精锐掷矛手', rows: [358, 441], alternate: 6 },
    { civ: 'Goths', route: 'goths-halberdier-skirmisher-zero-gold', title: '折扣长戟兵＋精锐掷矛手', cardTitle: '折扣长戟兵＋精锐掷矛手', rows: [359, 6] },
    { civ: 'Teutons', route: 'teutons-halberdier-skirmisher-zero-gold', title: '高近甲长戟兵＋精锐掷矛手', cardTitle: '高近甲长戟兵＋精锐掷矛手', rows: [359, 6] },
    { civ: 'Mongols', route: 'mongols-pikeman-hussar-zero-gold', title: '长枪兵＋高血翼骑兵／精锐掷矛手', cardTitle: '长枪兵＋翼骑兵', altCardTitle: '长枪兵＋精锐掷矛手', rows: [358, 441], alternate: 6 },
    { civ: 'Huns', route: 'huns-halberdier-hussar-zero-gold', title: '长戟兵＋翼骑兵／精锐掷矛手', cardTitle: '长戟兵＋翼骑兵', altCardTitle: '长戟兵＋精锐掷矛手', rows: [359, 441], alternate: 6 },
    { civ: 'Malians', route: 'malians-pikeman-light-cavalry-zero-gold', title: '高远甲长枪兵＋死士轻型骑兵', cardTitle: '高远甲长枪兵＋死士轻型骑兵', rows: [358, 546], support: [577, '死士'] },
    { civ: 'Vikings', route: 'vikings-pikeman-skirmisher-zero-gold', title: '酋长高血长枪兵＋精锐掷矛手', cardTitle: '酋长高血长枪兵＋精锐掷矛手', rows: [358, 6], support: [463, '酋长'] },
    { civ: 'Portuguese', route: 'portuguese-halberdier-skirmisher-zero-gold', title: '长戟兵＋精锐掷矛手', cardTitle: '长戟兵＋精锐掷矛手', rows: [359, 6] },
  ] as const;

  for (const item of cases) {
    await openHash(`/formations?civ=${item.civ}&age=4&route=${item.route}`, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
    for (const tier of ['high', 'balanced', 'low'] as const) {
      const card = page.getByTestId(`fm-tier-card-${tier}`);
      await expect(card).toBeVisible();
      expect(await card.getAttribute('aria-disabled'), `${item.civ} ${tier} 可用`).not.toBe('true');
      await expect(card).not.toContainText('暂未收录');
      await expect(card).not.toContainText('天然缺档');
    }
    await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('fm-tier-card-low')).toContainText(item.cardTitle);
    await expect(page.locator(`#formation-${item.route}`)).toHaveText(item.title);
    for (const uid of item.rows) await expect(page.getByTestId(`fm-roster-qty-${uid}`)).toContainText('15 名');
    const rosterIds = await page.getByTestId('formation-route-panel').locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
    expect(rosterIds, `${item.civ} 前排行序`).toEqual(item.rows.map((uid) => `formation-${item.route}-roster-unit-${uid}`));
    await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    if ('support' in item) {
      const [techId, label] = item.support;
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${item.civ}`);
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toContainText(label);
    }
    if ('alternate' in item) {
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(new RegExp(`route=${item.route}&pick=${item.alternate}$`));
      await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('fm-tier-card-low')).toContainText(item.altCardTitle);
      await expect(page.getByTestId(`fm-roster-qty-${item.rows[0]}`)).toContainText('15 名');
      await expect(page.getByTestId(`fm-roster-qty-${item.alternate}`)).toContainText('15 名');
      await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    }
  }

  for (const item of [
    { civ: 'Hindustanis', route: 'hindustani-handcannon-hussar', techs: [[507, '印度火铳']] },
    { civ: 'Goths', route: 'goths-huskarl-halberdier', techs: [[16, '无政府'], [457, '井喷']] },
    { civ: 'Portuguese', route: 'portuguese-arbalest-halberdier-bbc', techs: [[573, '火绳枪']] },
    { civ: 'Portuguese', route: 'portuguese-cavalier-gunpowder-bbc', techs: [[573, '火绳枪']] },
  ] as const) {
    await openHash(`/formations?civ=${item.civ}&age=4&route=${item.route}`, { ready: '[data-testid="formation-route-panel"]', viewport: DESKTOP, theme: 'light' });
    for (const [techId, label] of item.techs) {
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${item.civ}`);
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toContainText(label);
    }
  }
});
