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
  ['Armenians', '精锐复合弓箭手', '费雷特斯冠军剑士', '升格费雷特斯冠军击穿双金'],
  ['Celts', '重型投石车', '精锐靛蓝突袭者', '狂暴重投核心与重弩低耗替代'],
  ['Ethiopians', '劲弩手', '扭绞机重型投石车', '扭绞机手推炮拆防与纯无城对照'],
  ['Romans', '重型弩炮', '精锐百夫长', '弩炮攻速与自动最小射程一'],
  ['Slavs', '精锐贵族铁骑', '皇家卫队步兵', '罗斯堡垒多城堡铺贵族铁骑'],
] as const;

test('Issue 1443 步兵与攻城阵地五国推荐阵容 1280/360 交互、零折行、无障碍与工具落点核验', async ({ page }) => {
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

  // 1. 亚美尼亚：73 村生产（骡车加速）+ 28 冠军 + 25 复合弓对马扎尔三基准全胜 m=mix
  await page.goto('./#/civ/Armenians#formations');
  const armSec = page.locator('#formations');
  await armSec.locator('summary', { hasText: /来源与核对/ }).click();
  const armProdHref = await armSec.getByRole('link', { name: /持续生产.*73 名村民/ }).getAttribute('href');
  const armMixHref = await armSec.getByRole('link', { name: /28 名冠军剑士 与 25 名精锐复合弓箭手 对马扎尔/ }).getAttribute('href');
  expect(armProdHref && armMixHref).toBeTruthy();
  await page.goto(`./${new URL(armProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('73');
  await page.goto(`./${new URL(armMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('53 个单位');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('精锐复合弓箭手');
  await expect(page.locator('main')).toContainText('25');

  // 2. 凯尔特：61 村生产 + 重型冲车 4 台拆通用城堡 20.0 秒
  await page.goto('./#/civ/Celts#formations');
  const celSec = page.locator('#formations');
  await celSec.locator('summary', { hasText: /来源与核对/ }).click();
  const celProdHref = await celSec.getByRole('link', { name: /持续生产.*61 名村民/ }).getAttribute('href');
  const celSiegeHref = await celSec.getByRole('link', { name: /凯尔特重型冲车 4 台拆通用城堡/ }).getAttribute('href');
  expect(celProdHref && celSiegeHref).toBeTruthy();
  await page.goto(`./${new URL(celProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('61');
  await page.goto(`./${new URL(celSiegeHref!).hash}`);
  await expect(page.locator('main')).toContainText('4 台重型冲车 拆 城堡');
  await expect(page.locator('main')).toContainText('11.8');

  // 3. 埃塞俄比亚：77 村生产 + 扭绞机重投显式 575 双胶囊
  await page.goto('./#/civ/Ethiopians#formations');
  const ethSec = page.locator('#formations');
  await ethSec.locator('summary', { hasText: /来源与核对/ }).click();
  const ethProdHref = await ethSec.getByRole('link', { name: /持续生产.*77 名村民/ }).getAttribute('href');
  expect(ethProdHref).toBeTruthy();
  await page.goto(`./${new URL(ethProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('77');

  await page.goto('./#/civ/Ethiopians#formation-ethiopians-siege-onager-skirmisher');
  const ethAlt = page.locator('#formations');
  await ethAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const ethDuelHref = await ethAlt.getByRole('link', { name: /10 台扭绞机重型投石车.*对 50 名西班牙精锐掷矛手/ }).getAttribute('href');
  expect(ethDuelHref).toBeTruthy();
  await page.goto(`./${new URL(ethDuelHref!).hash}`);
  await expect(page.locator('main')).toContainText('践踏 / 溅射伤害 · 扭绞机');

  // 4. 罗马：54 村 & 109 村生产 + 33 长戟 + 18 重弩自动本方队加 m=mix + 1792 双胶囊
  await page.goto('./#/civ/Romans#formations');
  const romSec = page.locator('#formations');
  await romSec.locator('summary', { hasText: /来源与核对/ }).click();
  const romProdHref = await romSec.getByRole('link', { name: /持续生产.*54 名村民/ }).getAttribute('href');
  const romMixHref = await romSec.getByRole('link', { name: /33 名双倍甲长戟兵 与 18 台折价重型弩炮 对不列颠/ }).getAttribute('href');
  expect(romProdHref && romMixHref).toBeTruthy();
  await page.goto(`./${new URL(romProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('54');
  await page.goto(`./${new URL(romMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('罗马：降低蝎式弩的最小射程');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('重型弩炮');

  await page.goto('./#/civ/Romans#formation-romans-legionary-centurion-push');
  const romAlt = page.locator('#formations');
  await romAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const romAltProdHref = await romAlt.getByRole('link', { name: /持续生产.*109 名村民/ }).getAttribute('href');
  const romCentHref = await romAlt.getByRole('link', { name: /18 名精锐百夫长（自动含野战军与光环双胶囊）/ }).getAttribute('href');
  expect(romAltProdHref && romCentHref).toBeTruthy();
  await page.goto(`./${new URL(romAltProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('109');
  await page.goto(`./${new URL(romCentHref!).hash}`);
  await expect(page.locator('main')).toContainText('蓄力增伤攻击 · 野战军');
  await expect(page.locator('main')).toContainText('光环 / 编队增益');

  // 5. 斯拉夫：76 村生产 + 皇家卫队冠军显式 513 胶囊
  await page.goto('./#/civ/Slavs#formations');
  const slaSec = page.locator('#formations');
  await slaSec.locator('summary', { hasText: /来源与核对/ }).click();
  const slaProdHref = await slaSec.getByRole('link', { name: /精锐贵族铁骑（城堡 2 座）＋折价重型弩炮.*76 名村民/ }).getAttribute('href');
  expect(slaProdHref).toBeTruthy();
  await page.goto(`./${new URL(slaProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('76');

  await page.goto('./#/civ/Slavs#formation-slavs-druzhina-infantry-hussar-siege');
  const slaAlt = page.locator('#formations');
  await slaAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const slaDuelHref = await slaAlt.getByRole('link', { name: /42 名皇家卫队冠军剑士.*对 50 名法兰克长戟兵/ }).getAttribute('href');
  expect(slaDuelHref).toBeTruthy();
  await page.goto(`./${new URL(slaDuelHref!).hash}`);
  await expect(page.locator('main')).toContainText('践踏 / 溅射伤害 · 皇家卫队');

  expect(errors).toEqual([]);
});
