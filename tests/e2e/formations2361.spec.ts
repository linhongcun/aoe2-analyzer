import { expect, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };

test('第 6 批 8 国三档全亮、7 国断金零金行序、柏柏尔高金中投覆写与 5 条独科支点展示', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const lowCases = [
    { civ: 'Burgundians', route: 'burgundians-halberdier-trash-zero-gold', title: '长戟兵＋精锐掷矛手／翼骑兵', cardTitle: '长戟兵＋精锐掷矛手', altCardTitle: '长戟兵＋翼骑兵', rows: [359, 6], alternate: 441 },
    { civ: 'Slavs', route: 'slavs-halberdier-trash-zero-gold', title: '皇家卫队长戟兵＋翼骑兵／精锐掷矛手', cardTitle: '长戟兵＋翼骑兵', altCardTitle: '长戟兵＋精锐掷矛手', rows: [359, 441], alternate: 6, support: [513, '皇家卫队'] as const },
    { civ: 'Bulgarians', route: 'bulgarians-halberdier-trash-zero-gold', title: '长戟兵＋马镫翼骑兵／精锐掷矛手', cardTitle: '长戟兵＋翼骑兵', altCardTitle: '长戟兵＋精锐掷矛手', rows: [359, 441], alternate: 6 },
    { civ: 'Sicilians', route: 'sicilians-halberdier-trash-zero-gold', title: '减伤长戟兵＋轻型骑兵／精锐掷矛手', cardTitle: '长戟兵＋轻型骑兵', altCardTitle: '长戟兵＋精锐掷矛手', rows: [359, 546], alternate: 6 },
    { civ: 'Romans', route: 'romans-halberdier-trash-zero-gold', title: '双倍甲长戟兵＋精锐掷矛手／轻型骑兵', cardTitle: '长戟兵＋精锐掷矛手', altCardTitle: '长戟兵＋轻型骑兵', rows: [359, 6], alternate: 546 },
    { civ: 'Tatars', route: 'tatars-halberdier-trash-zero-gold', title: '长戟兵＋丝护甲翼骑兵／精锐掷矛手', cardTitle: '长戟兵＋翼骑兵', altCardTitle: '长戟兵＋精锐掷矛手', rows: [359, 441], alternate: 6 },
    { civ: 'Armenians', route: 'armenians-halberdier-skirmisher-zero-gold', title: '长戟兵＋精锐掷矛手', cardTitle: '长戟兵＋精锐掷矛手', rows: [359, 6] },
  ] as const;

  for (const item of lowCases) {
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

  const berbersRoute = 'berbers-heavy-camel-camel-archer-high-gold';
  await openHash(`/formations?civ=Berbers&age=4&route=${berbersRoute}`, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  for (const tier of ['high', 'balanced', 'low'] as const) {
    const card = page.getByTestId(`fm-tier-card-${tier}`);
    await expect(card).toBeVisible();
    expect(await card.getAttribute('aria-disabled'), `Berbers ${tier} 可用`).not.toBe('true');
  }
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-1009')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,620 金');
  await expect(page.locator(`#formation-${berbersRoute}-support-tech-579`)).toHaveAttribute('href', '#/tech/579?civ=Berbers');
  await expect(page.locator(`#formation-${berbersRoute}-support-tech-579`)).toContainText('马格里布骆驼');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(new RegExp(`route=${berbersRoute}&pick=330\\.550\\.1009$`));
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-1009')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,106 金');
  const berbersAltRoster = await page.getByTestId('formation-route-panel').locator('.fm-roster-unit-link').evaluateAll((els) => els.map((el) => el.id));
  expect(berbersAltRoster).toEqual([330, 550, 1009].map((uid) => `formation-${berbersRoute}-roster-unit-${uid}`));

  for (const item of [
    { civ: 'Slavs', route: 'slavs-druzhina-infantry-hussar-siege', tech: [513, '皇家卫队'] as const },
    { civ: 'Slavs', route: 'slavs-halberdier-heavy-scorpion', tech: [513, '皇家卫队'] as const },
    { civ: 'Bulgarians', route: 'bulgarians-stirrups-cav-hca-siege', tech: [685, '马镫'] as const },
    { civ: 'Tatars', route: 'tatars-keshik-hca-trebuchet', tech: [688, '帖木儿攻城术'] as const },
    { civ: 'Berbers', route: 'berbers-hussar-camel-archer', tech: [579, '马格里布骆驼'] as const },
  ]) {
    await openHash(`/formations?civ=${item.civ}&age=4&route=${item.route}`, { ready: `#formation-${item.route}`, viewport: DESKTOP, theme: 'light' });
    const [techId, label] = item.tech;
    await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${item.civ}`);
    await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toContainText(label);
  }
});
