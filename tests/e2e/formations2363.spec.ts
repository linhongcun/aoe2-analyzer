import { expect, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };

test('第 7 批收官 8 国定档、瞿折罗转正与缺档、吴中投覆写、马来均衡与 6 条独科支点展示', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  const lowCases = [
    {
      civ: 'Mayans',
      route: 'mayans-halberdier-skirmisher-zero-gold',
      title: '长戟兵＋胡尔切精锐掷矛手',
      rows: [359, 6],
      support: [485, '胡尔切掷矛兵'] as const,
    },
    {
      civ: 'Mapuche',
      route: 'mapuche-halberdier-skirmisher-zero-gold',
      title: '75血长戟兵＋突袭精锐掷矛手／投石手',
      rows: [359, 6],
      altPick: '185',
      altRows: [359, 185],
      support: [1379, '突袭'] as const,
    },
    {
      civ: 'Muisca',
      route: 'muisca-skirmisher-slinger-pikeman-zero-gold',
      title: '精锐掷矛手＋投石手／长枪兵＋精锐掷矛手',
      rows: [6, 185],
      altPick: '358.6',
      altRows: [358, 6],
    },
    {
      civ: 'Khitans',
      route: 'khitans-pikeman-skirmisher-hussar-zero-gold',
      title: '双攻札甲长枪兵＋精锐掷矛手／翼骑兵',
      rows: [358, 6],
      altPick: '441',
      altRows: [358, 441],
      support: [1006, '札甲'] as const,
    },
    {
      civ: 'Bengalis',
      route: 'bengalis-halberdier-trash-zero-gold',
      title: '长戟兵＋精锐掷矛手／轻型骑兵',
      rows: [359, 6],
      altPick: '546',
      altRows: [359, 546],
    },
  ] as const;

  for (const item of lowCases) {
    await openHash(`/formations?civ=${item.civ}&age=4&route=${item.route}`, {
      ready: '[data-testid="fm-gold-tiers-panel"]',
      viewport: DESKTOP,
      theme: 'light',
    });
    await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
    for (const tier of ['high', 'balanced', 'low'] as const) {
      const card = page.getByTestId(`fm-tier-card-${tier}`);
      await expect(card).toBeVisible();
      expect(await card.getAttribute('aria-disabled'), `${item.civ} ${tier} 可用`).not.toBe('true');
      await expect(card).not.toContainText('暂未收录');
      await expect(card).not.toContainText('天然缺档');
    }
    await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`#formation-${item.route}`)).toHaveText(item.title);
    for (const uid of item.rows) await expect(page.getByTestId(`fm-roster-qty-${uid}`)).toContainText('15 名');
    const rosterIds = await page
      .getByTestId('formation-route-panel')
      .locator('.fm-roster-unit-link')
      .evaluateAll((els) => els.map((el) => el.id));
    expect(rosterIds, `${item.civ} 前排行序`).toEqual(item.rows.map((uid) => `formation-${item.route}-roster-unit-${uid}`));
    await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    if ('support' in item) {
      const [techId, label] = item.support;
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${item.civ}`);
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toContainText(label);
    }
    if ('altPick' in item) {
      await page.getByTestId('fm-choice-1').click();
      await expect(page).toHaveURL(new RegExp(`route=${item.route}&pick=${item.altPick.replace('.', '\\.')}$`));
      await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
      for (const uid of item.altRows) await expect(page.getByTestId(`fm-roster-qty-${uid}`)).toContainText('15 名');
      const altRosterIds = await page
        .getByTestId('formation-route-panel')
        .locator('.fm-roster-unit-link')
        .evaluateAll((els) => els.map((el) => el.id));
      expect(altRosterIds, `${item.civ} 次选行序`).toEqual(item.altRows.map((uid) => `formation-${item.route}-roster-unit-${uid}`));
      await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
    }
  }

  const gurjarasRoute = 'gurjaras-camel-elephant-archer';
  await openHash(`/formations?civ=Gurjaras&age=4&route=${gurjarasRoute}`, {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('天然缺档');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-roster-qty-330')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-875')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,100 金');

  const wuRoute = 'wu-halberdier-onager-ranged';
  await openHash(`/formations?civ=Wu&age=4&route=${wuRoute}`, {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  for (const tier of ['high', 'balanced', 'low'] as const) {
    expect(await page.getByTestId(`fm-tier-card-${tier}`).getAttribute('aria-disabled'), `Wu ${tier} 可用`).not.toBe('true');
  }
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,350 金');
  const wuBaseRoster = await page
    .getByTestId('formation-route-panel')
    .locator('.fm-roster-unit-link')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(wuBaseRoster).toEqual([359, 550, 492].map((uid) => `formation-${wuRoute}-roster-unit-${uid}`));
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(new RegExp(`route=${wuRoute}&pick=1970$`));
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-1970')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,350 金');
  const wuAltRoster = await page
    .getByTestId('formation-route-panel')
    .locator('.fm-roster-unit-link')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(wuAltRoster).toEqual([359, 550, 1970].map((uid) => `formation-${wuRoute}-roster-unit-${uid}`));

  const malayRoute = 'malay-elephant-skirmisher-halb-arb';
  await openHash(`/formations?civ=Malay&age=4&route=${malayRoute}`, {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  for (const tier of ['high', 'balanced', 'low'] as const) {
    expect(await page.getByTestId(`fm-tier-card-${tier}`).getAttribute('aria-disabled'), `Malay ${tier} 可用`).not.toBe('true');
  }
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('20 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('455 金');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(new RegExp(`route=${malayRoute}&pick=359\\.492$`));
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');

  for (const item of [
    { civ: 'Mapuche', route: 'mapuche-imperial-bolas-hold', techs: [[1379, '突袭'], [1380, '布图马普']] as const },
    { civ: 'Khitans', route: 'khitans-steppe-mounted-trebuchet', techs: [[1007, '斡鲁朵骑兵']] as const },
    { civ: 'Khitans', route: 'khitans-liaodao-rocket-cart', techs: [[1006, '札甲']] as const },
    { civ: 'Gurjaras', route: 'gurjaras-hussar-elephant-archer', techs: [[835, '刹帝利'], [836, '边防部队']] as const },
    { civ: 'Gurjaras', route: 'gurjaras-camel-chakram', techs: [[835, '刹帝利'], [836, '边防部队']] as const },
    { civ: 'Gurjaras', route: 'gurjaras-camel-elephant-archer', techs: [[835, '刹帝利'], [836, '边防部队']] as const },
  ]) {
    await openHash(`/formations?civ=${item.civ}&age=4&route=${item.route}`, {
      ready: `#formation-${item.route}`,
      viewport: DESKTOP,
      theme: 'light',
    });
    for (const [techId, label] of item.techs) {
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toHaveAttribute('href', `#/tech/${techId}?civ=${item.civ}`);
      await expect(page.locator(`#formation-${item.route}-support-tech-${techId}`)).toContainText(label);
    }
  }
});
