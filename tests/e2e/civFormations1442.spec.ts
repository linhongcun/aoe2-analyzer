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

const FOUR_CIVS = [
  ['Bengalis', '精锐战车', '精锐象兵', '敌方成群精锐掷矛手'],
  ['Burmese', '精锐象兵', '冠军剑士', '象兵硬推与掷矛清枪'],
  ['Dravidians', '冠军剑士', '精锐骑象射手', '有城堡密战混乌鲁米'],
  ['Gurjaras', '刹帝利折价翼骑兵', '精锐飞轮刃投掷手', '补城刹帝利与纯无城对照'],
] as const;

test('Issue 1442 南亚与东南亚四国推荐阵容 1280/360 交互、零折行、无障碍与工具落点核验', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  for (const [civ, route1Text, route2TabText, firstChipText] of FOUR_CIVS) {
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

  // 工具链实际落点抽样：孟加拉双象 m=mix 与持续生产 68 村、缅甸象兵+掷矛 90 村、达罗毗荼渔民告警 69 村与 875+831 回血胶囊、瞿折罗含 835 67 村与显式 835 m=mix
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    localStorage.setItem('aoe2-theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });

  await page.goto('./#/civ/Bengalis#formations');
  const benSection = page.locator('#formations');
  await benSection.locator('summary', { hasText: /来源与核对/ }).click();
  const benProdHref = await benSection.getByRole('link', { name: /持续生产.*68 名村民/ }).getAttribute('href');
  expect(benProdHref).toBeTruthy();
  await page.goto(`./${new URL(benProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('68');

  await page.goto('./#/civ/Bengalis#formation-bengalis-elephant-elephant-archer');
  const benAlt = page.locator('#formations');
  await benAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const benMixHref = await benAlt.getByRole('link', { name: /12 名精锐象兵 与 13 名精锐骑象射手 对不列颠/ }).getAttribute('href');
  expect(benMixHref).toBeTruthy();
  await page.goto(`./${new URL(benMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('25 个单位');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('精锐象兵');
  await expect(page.locator('main')).toContainText('13');

  await page.goto('./#/civ/Burmese#formations');
  const burSection = page.locator('#formations');
  await burSection.locator('summary', { hasText: /来源与核对/ }).click();
  const burProdHref = await burSection.getByRole('link', { name: /持续生产.*90 名村民/ }).getAttribute('href');
  expect(burProdHref).toBeTruthy();
  await page.goto(`./${new URL(burProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('90');

  await page.goto('./#/civ/Dravidians#formations');
  const draSection = page.locator('#formations');
  await draSection.locator('summary', { hasText: /来源与核对/ }).click();
  const draProdHref = await draSection.getByRole('link', { name: /持续生产.*69 名村民/ }).getAttribute('href');
  expect(draProdHref).toBeTruthy();
  await page.goto(`./${new URL(draProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('69');
  await expect(page.locator('main')).toContainText('渔夫和捕鱼船的携带资源量 +15');

  await page.goto('./#/civ/Dravidians#formation-dravidians-halberdier-elephant-archer');
  const draAlt = page.locator('#formations');
  await draAlt.locator('summary', { hasText: /来源与核对/ }).click();
  const draDuelHref = await draAlt.getByRole('link', { name: /20 名精锐骑象射手（满科技含医疗部队 831）站桩对 22 名法兰克游侠/ }).getAttribute('href');
  expect(draDuelHref).toBeTruthy();
  await page.goto(`./${new URL(draDuelHref!).hash}`);
  await expect(page.locator('main')).toContainText('生命回复 · 医疗部队');

  await page.goto('./#/civ/Gurjaras#formations');
  const gurSection = page.locator('#formations');
  await gurSection.locator('summary', { hasText: /来源与核对/ }).click();
  const gurProdHref = await gurSection.getByRole('link', { name: /持续生产.*67 名村民/ }).getAttribute('href');
  expect(gurProdHref).toBeTruthy();
  await page.goto(`./${new URL(gurProdHref!).hash}`);
  await expect(page.locator('main')).toContainText('67');
  await expect(page.locator('main')).toContainText('刹帝利');

  await page.goto('./#/civ/Gurjaras#formations');
  const gurSection2 = page.locator('#formations');
  await gurSection2.locator('summary', { hasText: /来源与核对/ }).click();
  const gurMixHref = await gurSection2.getByRole('link', { name: /25 名折价翼骑兵 与 19 名精锐骑象射手.*对不列颠/ }).getAttribute('href');
  expect(gurMixHref).toBeTruthy();
  await page.goto(`./${new URL(gurMixHref!).hash}`);
  await expect(page.locator('main')).toContainText('44 个单位');
  await expect(page.locator('main')).toContainText('刹帝利');
  await page.getByRole('button', { name: '计算混编结果' }).click();
  await expect(page.locator('main')).toContainText('精锐骑象射手');
  await expect(page.locator('main')).toContainText('19');

  expect(errors).toEqual([]);
});
