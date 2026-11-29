import { expect, test, type Locator, type Page } from '@playwright/test';

const RANGE = `\u2192`;

async function openDetail(page: Page, hash: string, title: RegExp, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`./#${hash}`);
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

function slot(page: Page) {
  return page.getByTestId('insight-slot');
}

async function expectNoHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function expectNowrap(region: Locator, pattern: RegExp) {
  const value = region.locator('.num.nw').filter({ hasText: pattern });
  await expect(value).toHaveCount(1);
  await expect(value).toHaveCSS('white-space', 'nowrap');
}

test('#1200 马里：蛮王建议留在可选前线中心局面，默认收起时隐藏', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aoe2-theme', 'dark'));
  await openDetail(page, '/civ/Malians#formations', /马里/, 390);
  const card = page.locator('.formation-card').filter({ has: page.locator('#formation-malians-light-cavalry-gbeto') });
  const chip = card.getByRole('button', { name: /位置与资源足·前线阵地支点/ });
  const decision = card.locator('.formation-scenario-panel .formation-decision');
  await expect(decision).toHaveCount(0);
  await chip.press('Enter');
  await expect(decision).toBeVisible();
  await expect(decision).toContainText(/空城镇中心也能射\s*8\s*箭.*满驻上限\s*18/);
  await expect(decision).toContainText('可以不为了开火而驻军');
  await expect(decision).toContainText('驻扎仍可再加箭');
  await expect(decision).toContainText('蛮王不作为主路前置');
  await expect(decision).not.toContainText(/\+5|＋5|山城堡|射程/);
  await expectNowrap(decision, /8\s*箭/);
  await expectNowrap(decision, /^18$/);
  await expect(slot(page)).toHaveCount(0);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(page.locator('.civ-reading-note')).toBeVisible();
  await expectNoHScroll(page);
  await chip.press('Space');
  await expect(decision).toHaveCount(0);
});

for (const { civ, name, route, chipName, facts } of [
  {
    civ: 'Koreans',
    name: /高丽/,
    route: 'koreans-fire-lancer-garrison',
    chipName: /巨投或长射程火炮威胁/,
    facts: ['已研究邑城并叠满箭羽线', '约 13 射程的箭塔可压过 12 射程的普通手推炮', '火炮术后 14 射程的土耳其手推炮，塔射程不足'],
  },
  {
    civ: 'Lithuanians',
    name: /立陶宛/,
    route: 'lithuanians-leitis-skirmisher',
    chipName: /前线中心驻军护经济/,
    facts: ['已有城镇中心和能施工维修的村民，且能安全接敌', '驻扎掷矛手的城镇中心支援', '盖过基础射程的弩手和投石车', '盖不住投石机', '空驻军不开火'],
  },
]) {
  test(`#1200 ${civ} 检查射程、前提和例外归到正确的阵容局面`, async ({ page }) => {
    await openDetail(page, `/civ/${civ}#formation-${route}`, name, civ === 'Koreans' ? 1280 : 390);
    const card = page.locator('.formation-card').filter({ has: page.locator(`#formation-${route}`) });
    const decision = card.locator('.formation-scenario-panel .formation-decision');
    await expect(decision).toHaveCount(0);
    await card.getByRole('button', { name: chipName }).click();
    await expect(decision).toBeVisible();
    for (const fact of facts) await expect(decision).toContainText(fact);
    await expect(page.locator('#formations .formation-decision')).toHaveCount(1);
    await expect(slot(page)).toHaveCount(0);
    await expect(page.locator('#insights')).toHaveCount(0);
    await expect(page.locator('.civ-reading-note')).toBeVisible();
    if (civ === 'Lithuanians') await expectNowrap(decision, new RegExp(`^6${RANGE}9$`));
    else {
      await expect(card.locator('.formation-limitation')).not.toContainText('14 射程');
      await page
        .locator('#formations')
        .getByRole('tab', { name: /精锐高丽战车/ })
        .click();
      const warWagon = page.locator('.formation-card').filter({ has: page.locator('#formation-koreans-war-wagon-halberdier') });
      await expect(warWagon).toBeVisible();
      await expect(warWagon).not.toContainText(/邑城|13 射程|14 射程/);
    }
    await expectNoHScroll(page);
  });
}

test('Issue 1200 / 1649 波斯：弩手补员说明直接可见，城镇中心血量精准内联至对应加成行', async ({ page }) => {
  await openDetail(page, '/civ/Persians', /波斯/);
  await expect(page.locator('#insights')).toHaveCount(0);
  await expect(slot(page)).toHaveCount(0);
  const noteItems = page.locator('#bonuses li[data-bonus="1"] [data-testid="civ-inline-note-item"]');
  await expect(noteItems).toHaveCount(1);
  expect(await noteItems.allTextContents()).toEqual([`城镇中心 2400${RANGE}4800 血（同砌体与城堡基础齐），可当前线伪城堡。`]);
  const decision = page.locator('.formation-research .formation-training-price + .formation-decision');
  await expect(decision).toBeVisible();
  await expect(decision).toContainText('已完成波斯步弓手（卡曼达兰）研究');
  await expect(decision).toContainText('以木材补员（木代金）');
  await expect(decision).toContainText('研究费和每名弩手的训练费分别计算');
  await expect(decision).toContainText('研究前仍需黄金');
  await expect(decision).toContainText('弩手训练仍耗木材');
  await expectNoHScroll(page);
});

test('Issue 1200 / 1649 孟加拉、撒克逊、印加和条顿精准内联至加成或套件挂点，无独立洞察章节', async ({ page }) => {
  for (const { civ, name, selector, facts } of [
    {
      civ: 'Bengalis',
      name: /孟加拉/,
      selector: '#kit [data-testid="civ-unique-units"] [data-testid="civ-inline-note"]',
      facts: ['战车造价无粮（60 木 + 60 金）。', '无粮骑兵 UU（对照骑士线）。'],
    },
    { civ: 'Saxons', name: /撒克逊/, selector: '#bonuses li[data-bonus="0"] [data-testid="civ-inline-note"]', facts: ['资源点建成得石，利于早塔/防塔爆。'] },
    { civ: 'Incas', name: /印加/, selector: '#bonuses li[data-bonus="1"] [data-testid="civ-inline-note"]', facts: ['开局 200 石可盖城镇中心 + 瞭望箭塔。'] },
    {
      civ: 'Teutons',
      name: /条顿/,
      selector: '#kit [data-testid="civ-unique-techs"] [data-testid="civ-inline-note"]',
      facts: ['叠箭羽+锥子后城堡约 13，可压过手推炮 12。'],
    },
  ]) {
    await openDetail(page, `/civ/${civ}`, name, 390);
    await expect(page.locator('#insights')).toHaveCount(0);
    await expect(slot(page)).toHaveCount(0);
    const note = page.locator(selector);
    await expect(note).toBeVisible();
    await expect(note.getByTestId('civ-inline-note-item')).toHaveText(facts);
    await expect(page.locator('#formations .formation-decision')).toHaveCount(0);
    if (civ === 'Bengalis') await expect(page.locator('#formations').getByRole('tab')).toHaveCount(2);
    await expectNoHScroll(page);
  }
});
