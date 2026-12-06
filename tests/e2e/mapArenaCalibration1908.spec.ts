import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

async function assertLayoutHealth(page: Page, rootSelector: string) {
  const result = await page.evaluate((sel) => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const root = document.querySelector(sel);
    const wrappedNw: string[] = [];
    const tinyControls: string[] = [];
    const tinyText: string[] = [];
    if (root) {
      for (const el of root.querySelectorAll('.nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      for (const el of root.querySelectorAll('button, a, select, input')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.height < 43.5) {
          tinyControls.push(`${el.tagName}:${(el.textContent ?? '').trim()}:${r.height.toFixed(1)}`);
        }
      }
      for (const el of root.querySelectorAll('p, span, li, dt, dd, button, a, strong')) {
        if (!el.textContent?.trim()) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (Number.isFinite(fs) && fs < 11.9) tinyText.push(`${(el.textContent ?? '').trim().slice(0, 16)}:${fs}`);
      }
    }
    return { overflow, hasRoot: Boolean(root), wrappedNw, tinyControls, tinyText };
  }, rootSelector);

  expect(result.hasRoot, `missing root ${rootSelector}`).toBe(true);
  expect(result.overflow, `horizontal overflow at ${rootSelector}`).toBe(false);
  expect(result.wrappedNw, `wrapped .nw in ${rootSelector}`).toEqual([]);
  expect(result.tinyControls, `controls < 44px in ${rootSelector}`).toEqual([]);
  expect(result.tinyText, `text < 12px in ${rootSelector}`).toEqual([]);
}

test('#1908 地图工作台：主金三态前提、牛群资源账、12 行距离口径表与纯 1v1 守卫', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena&rtech=199%2C200');

  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });

  // 1. 默认 unknown 态：无「当前档位覆盖敌主金」、敌主金徽标不含 map-wb-pill-good、两处虚线主金
  await expect(wb).not.toContainText('当前档位覆盖敌主金');
  const mainGoldRow = page.locator('[data-target-id="mainGold"]');
  await expect(mainGoldRow).toContainText('未侦察 · 前金随图位波动');
  await expect(mainGoldRow.locator('.map-wb-pill-good')).toHaveCount(0);
  await expect(page.locator('.map-topo-res-gold.is-ghost')).toHaveCount(2);

  // 1v1 边界守卫（Issue 1952 AC5）：1v1 零站位选择器、无队友文明/商路/贸易车、仅排位四档不含 240
  await expect(wb.getByRole('group', { name: /己方站位/ })).toHaveCount(0);
  await expect(wb).not.toContainText(/队友文明|商路|贸易车/);
  await expect(wb).not.toContainText(/240/);

  // 2. 切 forward 见前墙外缘与矿格边缘前提
  await wb.getByTestId('map-wb-controls').getByRole('group', { name: '敌方主金位置' }).getByRole('button', { name: '前金' }).click();
  await expect.poll(() => hashQuery(page).get('goldpos')).toBe('forward');
  await expect(mainGoldRow).toContainText('按贴主金前方最近石墙外缘、瞄准最近金矿格边缘判定');
  await expect(page.locator('.map-topo-res-gold.is-ghost')).toHaveCount(0);

  // 3. 切 back 见不判定、17.46 / 27.00、卡 1 18.46–28.00 格与石料不变
  const castleCard = page.locator('[data-tactics-card="castleDrop"]');
  await castleCard.getByRole('group', { name: '在本卡切换敌方主金位置' }).getByRole('button', { name: '背金' }).click();
  await expect.poll(() => hashQuery(page).get('goldpos')).toBe('back');
  await expect(mainGoldRow).toContainText('不判定');
  await expect(mainGoldRow).toContainText('17.46');
  await expect(mainGoldRow).toContainText('27.00');
  await expect(mainGoldRow).not.toContainText('当前 +');
  await expect(mainGoldRow).not.toContainText('当前 -');
  await expect(castleCard).toContainText('18.46–28.00 格');
  await expect(castleCard).toContainText('552.5 / 1,750 石');
  await expect(page.locator('[data-topo-target="mainGold"]')).toHaveCount(0);

  // 4. 切「我方防守位」零未侦察/背金字样
  await wb.getByRole('group', { name: '放置锚点' }).getByRole('button', { name: '我方防守位' }).click();
  const ownGoldDef = page.locator('[data-target-id="ownGoldDef"]');
  await expect(ownGoldDef).toBeVisible();
  await expect(ownGoldDef).not.toContainText('未侦察');
  await expect(ownGoldDef).not.toContainText('背金');

  // 5. 切牛群：账本 7 牛 × 150 = 1,050 食物、2,900–3,040、无「羊」
  await wb.getByRole('group', { name: '起始牲畜' }).getByRole('button', { name: '7 牛' }).click();
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');
  const insideCard = page.getByTestId('map-zone-ledger').locator('.map-zone-card').first();
  await expect(insideCard).toContainText('7 牛 × 150 = 1,050 食物');
  await expect(insideCard).toContainText('2,900–3,040 食物');
  await expect(insideCard).not.toContainText('羊');

  // 6. 展开来源说明：12 行距离口径对照表且外层 tabIndex=0
  const prov = page.getByTestId('map-wb-provenance-details');
  await prov.locator('summary').click();
  const distWrap = prov.locator('.map-wb-table-wrap[aria-label="距离口径对照表"]');
  await expect(distWrap).toHaveAttribute('tabindex', '0');
  await expect(page.getByTestId('map-distance-basis-table').locator('tbody tr')).toHaveCount(12);
  await expect(page.getByTestId('map-distance-basis-table')).toContainText('34 / 38 / 42 格');
  await expect(page.getByTestId('map-distance-basis-table')).toContainText('34 / 40 / 45 格');
  await expect(page.getByTestId('map-distance-basis-table')).toContainText('39 / 49 / 62 格');

  expect(errors).toEqual([]);
});

test('#1908 跨页往返、已生成态切牛自动重算、浏览器回退、收藏与双方案单句号对照', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // 1. 地图（法兰克 / 偏远 / 7 牛）-> 卡 4 -> 自定义开局表单态（不自动求解）-> 返回地图
  await page.goto('./#/maps?map=arena&seed=max&herd=cow');
  const boomCard = page.locator('[data-tactics-card="insideBoom"]');
  await expect(boomCard).toBeVisible({ timeout: 15000 });
  await expect(boomCard).toContainText('7 × 150 = 1,050 毛食物');
  await boomCard.getByRole('link', { name: /带竞技场条件进入自定义规划/ }).click();

  await expect.poll(() => hashQuery(page).get('mode')).toBe('custom');
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect.poll(() => hashQuery(page).get('tier')).toBe('max');
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');
  await expect(page.locator('.cbo-result-head')).toHaveCount(0);
  await expect(page.locator('.cbo-form')).toContainText('7 × 150 = 1,050 毛食物');

  // 返回地图保留 seed=max&herd=cow
  const backLink = page.getByTestId('build-map-env-bar').getByRole('link', { name: /查看竞技场物理模型/ });
  await expect(backLink).toHaveAttribute('href', /seed=max/);
  await expect(backLink).toHaveAttribute('href', /herd=cow/);
  await backLink.click();
  await expect.poll(() => hashQuery(page).get('seed')).toBe('max');
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');

  // 2. 自定义未生成态切 7 牛：写 URL、不自动求解、返图链接带上 herd=cow
  await page.goto('./#/builds?mode=custom&map=arena');
  const herdGroup = page.getByRole('radiogroup', { name: '起始牲畜' });
  await expect(herdGroup).toBeVisible({ timeout: 15000 });
  await herdGroup.getByRole('radio', { name: '7 牛' }).click();
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');
  await expect(page.locator('.cbo-result-head')).toHaveCount(0);
  await expect(page.getByTestId('build-map-env-bar').getByRole('link', { name: /查看竞技场物理模型/ })).toHaveAttribute('href', /herd=cow/);

  // 浏览器历史回退同步 herd（P1-3）
  await page.goto('./#/builds?mode=custom&map=arena');
  await expect(herdGroup.getByRole('radio', { name: '8 羊' })).toHaveAttribute('aria-checked', 'true');
  await page.goBack();
  await expect(herdGroup.getByRole('radio', { name: '7 牛' })).toHaveAttribute('aria-checked', 'true');

  // 3. 已生成态从 8 羊切 7 牛自动重算 + 页头/时间线同步 + 收藏对照单句号
  await herdGroup.getByRole('radio', { name: '8 羊' }).click();
  await page.locator('[data-preset="bengalis-ratha"]').click();
  await expect(page.locator('.cbo-result-head')).toContainText('8 羊', { timeout: 20000 });

  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('竞技场 8 羊方案');
  await page.getByRole('button', { name: '确认保存' }).click();

  // 切 7 牛自动重算（P1-2）
  await herdGroup.getByRole('radio', { name: '7 牛' }).click();
  await expect(page.locator('.cbo-result-head')).toContainText('7 牛', { timeout: 20000 });
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');
  await expect(page.locator('.cbo-result')).toContainText('吃牛');

  // 分享链接重开复现 7 牛
  const cowShareUrl = page.url();
  await page.goto('./#/maps?map=arena');
  await page.goto(cowShareUrl);
  await expect(page.locator('.cbo-result-head')).toContainText('7 牛', { timeout: 20000 });

  await page.getByRole('button', { name: '保存方案' }).first().click();
  await page.locator('#cbo-save-input').fill('竞技场 7 牛方案');
  await page.getByRole('button', { name: '确认保存' }).click();

  await page.getByRole('tab', { name: /A\/B 对照/ }).click();
  await expect(page.locator('.cbo-saved-grid')).toContainText('8 羊');
  await expect(page.locator('.cbo-saved-grid')).toContainText('7 牛');

  const cards = page.locator('.cbo-saved-card');
  await cards.filter({ hasText: '竞技场 8 羊方案' }).getByRole('button', { name: '设为 A' }).click();
  await cards.filter({ hasText: '竞技场 7 牛方案' }).getByRole('button', { name: '设为 B' }).click();
  const condDiff = page.locator('.cbo-cmp-cond-diff');
  await expect(condDiff).toContainText('差异项：起始牲畜（A：8 羊 / B：7 牛）。');
  await expect(condDiff).not.toContainText('。。');

  // 切回通用标准陆图复位 herd（P1-3）
  await page.getByRole('tab', { name: /自由推演/ }).click();
  await page.getByTestId('build-map-env-bar').getByRole('radio', { name: '通用标准陆图' }).click();
  await expect.poll(() => hashQuery(page).get('herd')).toBeNull();
  await expect(page.getByRole('radiogroup', { name: '起始牲畜' })).toHaveCount(0);
});

test('#1908 坏参清理、经典模板隐藏、#1914 回归与四宽双主题/Axe 检查', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 坏值 herd=horse
  await page.goto('./#/builds?mode=custom&map=arena&herd=horse');
  await expect.poll(() => hashQuery(page).get('herd')).toBeNull();
  await expect(page.locator('.cbo-banner')).toContainText('起始牲畜参数无效，已回落为 8 羊');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 组合坏参 map=invalid&herd=cow
  await page.goto('./#/builds?mode=custom&map=invalid&herd=cow');
  await expect.poll(() => hashQuery(page).get('map')).toBeNull();
  await expect.poll(() => hashQuery(page).get('herd')).toBeNull();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 通用陆图带 herd=cow
  await page.goto('./#/builds?mode=custom&herd=cow');
  await expect.poll(() => hashQuery(page).get('herd')).toBeNull();
  await expect(page.locator('.cbo-banner')).toContainText('起始牲畜仅在支持牲畜变体的已建模地图下可选，已按 8 羊计算');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // 切经典模板清 herd、无起始牲畜控件、保留 map=arena
  await page.goto('./#/builds?mode=custom&map=arena&herd=cow');
  await expect(page.getByRole('radiogroup', { name: '起始牲畜' })).toBeVisible({ timeout: 15000 });
  await page.getByRole('tab', { name: /预置经典场景/ }).click();
  await expect.poll(() => hashQuery(page).get('herd')).toBeNull();
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect(page.getByRole('radiogroup', { name: '起始牲畜' })).toHaveCount(0);

  // #1914 回归：390px #/maps 先显目录，#/maps?map=arena 直达竞技场工作台
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps');
  await expect(page.locator('#map-list')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
  await page.goto('./#/maps?map=arena');
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible({ timeout: 15000 });

  // 四宽 × 浅/深主题零溢出、.num.nw 不折行与新增区 Axe 0 违规
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 768, 390, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/maps?map=arena&herd=cow');
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await expect(page.getByTestId('map-physical-workbench')).toBeVisible({ timeout: 15000 });
      await page.getByTestId('map-wb-provenance-details').locator('summary').click();
      await assertLayoutHealth(page, '[data-testid="map-physical-workbench"]');

      if (width === 1280 || width === 360) {
        const axe = await new AxeBuilder({ page })
          .include('[data-testid="map-arena-tactics"]')
          .include('[aria-label="距离口径对照表"]')
          .include('.map-wb-scout-row')
          .withTags(['wcag2a', 'wcag2aa'])
          .analyze();
        expect(axe.violations, `maps axe ${theme}@${width}`).toEqual([]);
      }

      await page.goto('./#/builds?mode=custom&map=arena&herd=cow');
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await expect(page.getByRole('radiogroup', { name: '起始牲畜' })).toBeVisible({ timeout: 15000 });
      await assertLayoutHealth(page, '.cbo-form');

      if (width === 1280 || width === 360) {
        const axeBuilds = await new AxeBuilder({ page }).include('.cbo-form').withTags(['wcag2a', 'wcag2aa']).analyze();
        expect(axeBuilds.violations, `builds axe ${theme}@${width}`).toEqual([]);
      }
    }
  }
});
