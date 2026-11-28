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
  ['Italians', '精锐热那亚弩手', '烟火之术折价火枪手', '重骑骆驼与三基准硬阵通吃'],
  ['Portuguese', '折价劲弩手', '折价重装骑士', '补城火绳枪追踪与纯无城对照'],
  ['Vikings', '酋长精锐狂战士', '博格斯维加尔劲弩手', '酋长狂战士反骑与步矛推进'],
  ['Danes', '精锐约姆斯维京', '全科满配重装骑马弩兵', '北方人之怒十射程重投与破城'],
  ['Varangians', '精锐首领', '哥瑟砍精锐瓦兰吉卫队', '首领翼骑三基准全胜与抗骆驼'],
] as const;

test('Issue 1444 地中海火药与北欧五国推荐阵容 1280/360 交互、零折行、无障碍与工具落点核验', async ({ page }) => {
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

  // 五国核心工具深链真实落点抽样
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    localStorage.setItem('aoe2-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });

  // 1. 意大利：81 村生产 + 25 翼骑 + 23 热那亚对马扎尔三基准全胜 m=mix
  await page.goto('./#/civ/Italians#formations');
  const itaSec = page.locator('#formations');
  await itaSec.locator('summary', { hasText: /来源与核对/ }).click();
  const itaProdHref = await itaSec.getByRole('link', { name: /持续生产.*81 名村民/ }).getAttribute('href');
  const itaMixHref = await itaSec.getByRole('link', { name: /25 名翼骑兵 与 23 名精锐热那亚弩手 对马扎尔/ }).getAttribute('href');
  expect(itaProdHref && itaMixHref).toBeTruthy();
  await page.goto(`./${new URL(itaProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('81');
  await page.goto(`./${new URL(itaMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('48 个单位');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('精锐热那亚弩手');
  await expect(page.locator('main')).toContainText('23');

  // 2. 葡萄牙：74 村生产 + 精锐风琴炮显式 573 双胶囊 PK
  await page.goto('./#/civ/Portuguese#formations');
  const porSec = page.locator('#formations');
  await porSec.locator('summary', { hasText: /来源与核对/ }).click();
  const porProdHref = await porSec.getByRole('link', { name: /持续生产.*74 名村民/ }).getAttribute('href');
  expect(porProdHref).toBeTruthy();
  await page.goto(`./${new URL(porProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('74');

  await page.goto('./#/civ/Portuguese#formation-portuguese-cavalier-gunpowder-bbc');
  const porAlt = page.locator('#formations');
  await porAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const porOrganHref = await porAlt.getByRole('link', { name: /22 台精锐风琴炮.*对 22 名法兰克游侠/ }).getAttribute('href');
  expect(porOrganHref).toBeTruthy();
  await page.goto(`./${new URL(porOrganHref!).hash}`);
  await expect(page.locator('main')).toContainText('多弹丸 / 副弹丸');
  await expect(page.locator('main')).toContainText('弹丸追踪与提速 · 火绳枪');

  // 3. 维京：69 村生产 + 精锐狂战士生命回复胶囊 PK
  await page.goto('./#/civ/Vikings#formations');
  const vikSec = page.locator('#formations');
  await vikSec.locator('summary', { hasText: /来源与核对/ }).click();
  const vikProdHref = await vikSec.getByRole('link', { name: /持续生产.*69 名村民/ }).getAttribute('href');
  const vikDuelHref = await vikSec.getByRole('link', { name: /35 名酋长精锐狂战士.*对 22 名法兰克游侠/ }).getAttribute('href');
  expect(vikProdHref && vikDuelHref).toBeTruthy();
  await page.goto(`./${new URL(vikProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('69');
  await page.goto(`./${new URL(vikDuelHref!).hash}`);
  await expect(page.locator('main')).toContainText('生命回复');

  // 4. 丹麦人：96 村生产 + 4 台北方人之怒重冲 8.8 秒破城
  await page.goto('./#/civ/Danes#formations');
  const danSec = page.locator('#formations');
  await danSec.locator('summary', { hasText: /来源与核对/ }).click();
  const danProdHref = await danSec.getByRole('link', { name: /持续生产.*96 名村民/ }).getAttribute('href');
  const danSiegeHref = await danSec.getByRole('link', { name: /丹麦北方人之怒重型冲车 4 台拆通用城堡/ }).getAttribute('href');
  expect(danProdHref && danSiegeHref).toBeTruthy();
  await page.goto(`./${new URL(danProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('96');
  await page.goto(`./${new URL(danSiegeHref!).hash}`);
  await expect(page.locator('main')).toContainText('4 台重型冲车 拆 城堡');
  await expect(page.locator('main')).toContainText('8.8');

  // 5. 瓦兰吉人：63 村生产 + 18 翼骑 + 20 首领对马扎尔三基准全胜 m=mix + 哥瑟砍 1474 胶囊
  await page.goto('./#/civ/Varangians#formations');
  const varSec = page.locator('#formations');
  await varSec.locator('summary', { hasText: /来源与核对/ }).click();
  const varProdHref = await varSec.getByRole('link', { name: /持续生产.*63 名村民/ }).getAttribute('href');
  const varMixHref = await varSec.getByRole('link', { name: /18 名 105 血翼骑兵 与 20 名精锐首领 对马扎尔/ }).getAttribute('href');
  expect(varProdHref && varMixHref).toBeTruthy();
  await page.goto(`./${new URL(varProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('63');
  await page.goto(`./${new URL(varMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('38 个单位');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('精锐首领');

  await page.goto('./#/civ/Varangians#formation-varangians-gothikon-vg-skirmisher');
  const varAlt = page.locator('#formations');
  await varAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const varGothHref = await varAlt.getByRole('link', { name: /27 名哥瑟砍精锐瓦兰吉卫队.*对 22 名法兰克游侠/ }).getAttribute('href');
  expect(varGothHref).toBeTruthy();
  await page.goto(`./${new URL(varGothHref!).hash}`);
  await expect(page.locator('main')).toContainText('充能远程攻击 · 哥瑟砍');

  expect(errors).toEqual([]);
});
