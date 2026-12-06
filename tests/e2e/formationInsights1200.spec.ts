import { expect, test, type Page } from '@playwright/test';

async function openDetail(page: Page, path: string, civName: RegExp, width = 1280) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`./#${path}`);
  await expect(page.locator('header.civ-identity h1')).toContainText(civName);
}
async function expectNoHScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
const slot = (page: Page) => page.locator('[data-testid="civ-inline-note"]');
const RANGE = String.fromCharCode(0x2192);

test('Issue 1200 / 1649 波斯：城镇中心血量精准内联至对应加成行，且无独立洞察章节', async ({ page }) => {
  await openDetail(page, '/civ/Persians', /波斯/);
  await expect(page.locator('#insights')).toHaveCount(0);
  const noteItems = page.locator('#bonuses li[data-bonus="1"] [data-testid="civ-inline-note-item"]');
  await expect(noteItems).toHaveCount(1);
  expect(await noteItems.allTextContents()).toEqual([`城镇中心 2400${RANGE}4800 血（同砌体与城堡基础齐），可当前线伪城堡。`]);
  await expectNoHScroll(page);
});

test('Issue 1200 / 1649 孟加拉、撒克逊、印加和条顿精准内联至加成或套件挂点', async ({ page }) => {
  for (const { civ, name, selector, facts } of [
    {
      civ: 'Bengalis',
      name: /孟加拉/,
      selector: '#kit [data-testid="civ-unique-units"] [data-testid="civ-inline-note"]',
      facts: ['战车造价无粮（60 木 + 60 金）。', '无粮骑兵 UU（对照骑士线）。'],
    },
    {
      civ: 'Saxons',
      name: /撒克逊/,
      selector: '#bonuses li[data-bonus="0"] [data-testid="civ-inline-note"]',
      facts: ['资源点建成得石，利于早塔/防塔爆。石矿挖尽后，每 100 木建点固定换 10 石、35 食，不受市场涨价影响，支撑前线塔堡推进与修防。'],
    },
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
    await expect(slot(page).first()).toBeVisible();
    const note = page.locator(selector);
    await expect(note).toBeVisible();
    await expect(note.getByTestId('civ-inline-note-item')).toHaveText(facts);
    await expectNoHScroll(page);
  }
});

test('Issue 1200 马里与高丽独立内联说明保持可见，阵容区不再渲染历史情景面板', async ({ page }) => {
  await openDetail(page, '/civ/Malians', /马里/);
  await expect(page.locator('.formation-scenario-panel')).toHaveCount(0);
  await expect(page.locator('.formation-decision')).toHaveCount(0);
  await openDetail(page, '/civ/Koreans', /高丽/);
  await expect(page.locator('.formation-scenario-panel')).toHaveCount(0);
  await expect(page.locator('.formation-decision')).toHaveCount(0);
});
