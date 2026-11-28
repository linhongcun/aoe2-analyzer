import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function checkGeometryAndNumbers(page: Page, width: number) {
  const section = page.locator('#formations');
  const metrics = await section.evaluate((el, vpWidth) => {
    const overflow = document.documentElement.scrollWidth - vpWidth;
    const interactive = Array.from(el.querySelectorAll<HTMLElement>('button, a, summary')).filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    });
    const smallControls = interactive
      .map((node) => {
        const box = node.getBoundingClientRect();
        return { text: node.textContent?.trim().slice(0, 20), w: Math.round(box.width), h: Math.round(box.height) };
      })
      .filter(({ w, h }) => w < 44 || h < 44);
    const wrappedNums = Array.from(el.querySelectorAll<HTMLElement>('.num.nw'))
      .filter((node) => node.getBoundingClientRect().width > 0)
      .filter((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const tops = new Set(Array.from(range.getClientRects(), (r) => Math.round(r.top)));
        return tops.size > 1;
      })
      .map((node) => node.textContent);
    const smallFonts = Array.from(el.querySelectorAll<HTMLElement>('*'))
      .filter((node) => node.childNodes.length > 0 && Array.from(node.childNodes).some((c) => c.nodeType === 3 && c.textContent?.trim()))
      .filter((node) => !node.classList.contains('sr-only') && node.getBoundingClientRect().width > 0)
      .map((node) => ({ text: node.textContent?.trim().slice(0, 16), size: parseFloat(getComputedStyle(node).fontSize) }))
      .filter(({ size }) => size < 12);
    return { overflow, smallControls, wrappedNums, smallFonts };
  }, width);
  expect(metrics.overflow).toBeLessThanOrEqual(0);
  expect(metrics.smallControls).toEqual([]);
  expect(metrics.wrappedNums).toEqual([]);
  expect(metrics.smallFonts).toEqual([]);
}

const FIVE_CIVS = [
  ['Berbers', '精锐骆驼射手', '精锐标枪骑兵', '敌方成群精锐掷矛手'],
  ['Burgundians', '火枪手', '弗拉芒民兵', '城堡重骑中期窗口'],
  ['Cumans', '精锐钦察', '精锐草原枪兵', '大草原畜牧城堡前提'],
  ['Khmer', '重型弩炮', '精锐象兵', '补城研究双箭弩'],
  ['Saracens', '精锐马穆鲁克', '零城堡满配翼骑兵', '大规模长射程步弓阵'],
] as const;

test('Issue 1441 骑兵与机动五国推荐阵容 1280/360 交互、零折行、无障碍与工具落点核验', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  for (const [civ, route1Text, route2TabText, firstChipText] of FIVE_CIVS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page
      .evaluate(() => {
        localStorage.setItem('aoe2-theme', 'light');
        document.documentElement.dataset.theme = 'light';
      })
      .catch(() => {});
    await page.goto(`./#/civ/${civ}#formations`);
    const section = page.locator('#formations');
    const tabs = section.getByRole('tab');
    await expect(tabs, `${civ} has 2 route tabs`).toHaveCount(2);
    await expect(section.getByRole('tabpanel')).toContainText(route1Text);
    await expect(section.locator('.formation-scenario-panel')).toHaveCount(0);

    const chip = section.getByRole('button', { name: new RegExp(firstChipText) });
    await chip.click();
    await expect(section.locator('.formation-scenario-panel')).toHaveCount(1);
    await checkGeometryAndNumbers(page, 1280);
    expect((await new AxeBuilder({ page }).include('#formations').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, `${civ} light 1280 axe`).toEqual([]);

    await section.locator('.formation-scenario-panel button.formation-slot-close').focus();
    await page.keyboard.press('Escape');
    await expect(section.locator('.formation-scenario-panel')).toHaveCount(0);
    await expect(chip).toBeFocused();

    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(section.getByRole('tabpanel')).toContainText(route2TabText);

    await page.setViewportSize({ width: 360, height: 800 });
    await section.locator('.formation-chip').first().click();
    await expect(section.locator('.formation-scenario-panel')).toHaveCount(1);
    await checkGeometryAndNumbers(page, 360);

    await page.evaluate(() => {
      localStorage.setItem('aoe2-theme', 'dark');
      document.documentElement.dataset.theme = 'dark';
    });
    await checkGeometryAndNumbers(page, 360);
    expect((await new AxeBuilder({ page }).include('#formations').withTags(['wcag2a', 'wcag2aa']).analyze()).violations, `${civ} dark 360 axe`).toEqual([]);
  }

  // 工具链实际落点抽样：柏柏尔土堡估算持续生产、勃艮第弗拉芒 2940 账本、高棉免回仓告警与 8515 账本、萨拉森 m=mix 对撞
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    localStorage.setItem('aoe2-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });

  await page.goto('./#/civ/Berbers#formations');
  const berSection = page.locator('#formations');
  await berSection.locator('summary', { hasText: /来源与核对/ }).click();
  const berProdHref = await berSection.getByRole('link', { name: /持续生产.*56 名村民.*土堡 578/ }).getAttribute('href');
  expect(berProdHref).toBeTruthy();
  await page.goto(`./${new URL(berProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('56');
  await expect(page.locator('main')).toContainText('土堡');

  await page.goto('./#/civ/Burgundians#formation-burgundians-halberdier-handcannon-bbc');
  const burSection = page.locator('#formations');
  await burSection.locator('summary', { hasText: /来源与核对/ }).click();
  const burArmyHref = await burSection.getByRole('link', { name: /弗拉芒民兵.*2940/ }).getAttribute('href');
  expect(burArmyHref).toBeTruthy();
  await page.goto(`./${new URL(burArmyHref!).hash}`);
  await expect(page.locator('main')).toContainText('弗拉芒民兵');
  await expect(page.locator('main')).not.toContainText('不属于当前阵容');

  await page.goto('./#/civ/Khmer#formations');
  const khmSection = page.locator('#formations');
  await khmSection.locator('summary', { hasText: /来源与核对/ }).click();
  const khmProdHref = await khmSection.getByRole('link', { name: /持续生产.*75 名村民.*农田免回仓告警/ }).getAttribute('href');
  expect(khmProdHref).toBeTruthy();
  await page.goto(`./${new URL(khmProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('75');
  await expect(page.locator('main')).toContainText('农民不需要磨坊或城镇中心就可以存放食物');

  await page.goto('./#/civ/Khmer#formations');
  const khmSection2 = page.locator('#formations');
  await khmSection2.locator('summary', { hasText: /来源与核对/ }).click();
  const khmArmyHref = await khmSection2.getByRole('link', { name: /双箭弩 623.*8515/ }).getAttribute('href');
  expect(khmArmyHref).toBeTruthy();
  await page.goto(`./${new URL(khmArmyHref!).hash}`);
  await expect(page.locator('main')).toContainText('双箭弩');
  await expect(page.locator('main')).not.toContainText('不属于当前阵容');

  await page.goto('./#/civ/Saracens#formations');
  const sarSection = page.locator('#formations');
  await sarSection.locator('summary', { hasText: /来源与核对/ }).click();
  const sarMixHref = await sarSection.getByRole('link', { name: /29 名精锐掷矛手 与 16 名精锐马穆鲁克 对不列颠大枪弓/ }).getAttribute('href');
  expect(sarMixHref).toBeTruthy();
  await page.goto(`./${new URL(sarMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('马穆鲁克');
  await expect(page.locator('main')).toContainText('14');

  expect(errors).toEqual([]);
});
