import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function openAt(page: Page, hash: string, theme: 'light' | 'dark' = 'light') {
  if (!page.url().startsWith('http')) await page.goto(`./#${hash}`);
  await page.evaluate((mode) => {
    window.localStorage.setItem('aoe2-theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function assertNoOverflowAndNoNwWrap(page: Page, scope = 'main') {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${scope} horizontal overflow`).toBeLessThanOrEqual(0);
  const wrapped = await page.locator(`${scope} .nw`).evaluateAll((els) =>
    els
      .filter((el) => {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (!rects.length) return false;
        const tops = rects.map((r) => r.top);
        return Math.max(...tops) - Math.min(...tops) > 6;
      })
      .map((el) => el.textContent?.trim()),
  );
  expect(wrapped, `${scope} .nw wrapped`).toEqual([]);
}

test.describe('#1779 详情页族与共享详情骨架核心验收', () => {
  test('文明详情：右栏「准备一局」去重、.civ-read .num 不穿透证据弹层与时间线、14 列科技树全宽', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/civ/Britons', 'light');
    await expect(page.locator('#detail h1')).toContainText('不列颠');
    await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('身份');
    const profileCard = page.getByTestId('civ-profile-card');
    await expect(profileCard).toBeVisible();
    await expect(profileCard.locator('#civ-profile-title')).toHaveText('准备一局');
    await expect(page.getByTestId('civ-profile-formations-count')).toHaveText('1 套');
    for (const forbidden of ['长弓兵', '英皇侍卫', '战狼号', '单位 ·']) {
      await expect(profileCard).not.toContainText(forbidden);
    }
    // civ-tool-* 全页唯一归属 #more，不与右栏 civ-profile-tool-* 冲突
    await expect(page.getByTestId('civ-tool-builds')).toHaveCount(1);
    await expect(page.getByTestId('civ-profile-tool-builds')).toHaveCount(1);

    // 确认 .civ-read .num 不穿透证据弹层与时间线
    await page
      .locator('[data-bonus-id="Britons-0"]')
      .getByRole('button', { name: /作用与依据/u })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const colors = await page.evaluate(() => {
      const browNum = document.querySelector<HTMLElement>('.civ-read .brow-t .num');
      const dlgNum = document.querySelector<HTMLElement>('dialog[open] .num');
      const patchNum = document.querySelector<HTMLElement>('#patches .num');
      return {
        gold: browNum ? getComputedStyle(browNum).color : '',
        dlgNumColor: dlgNum ? getComputedStyle(dlgNum).color : null,
        patchNumColor: patchNum ? getComputedStyle(patchNum).color : null,
      };
    });
    expect(colors.gold).toBeTruthy();
    if (colors.dlgNumColor) expect(colors.dlgNumColor).not.toBe(colors.gold);
    if (colors.patchNumColor) expect(colors.patchNumColor).not.toBe(colors.gold);
    await page.keyboard.press('Escape');

    await assertNoOverflowAndNoNwWrap(page, '#detail');
    await expect(page.locator('#formations .formation-action-primary').first()).toBeVisible();
    const axeLight = await new AxeBuilder({ page })
      .include('header.civ-identity')
      .include('[data-testid="civ-profile-card"]')
      .include('#formations')
      .withRules(['color-contrast'])
      .analyze();
    expect(axeLight.violations, JSON.stringify(axeLight.violations)).toEqual([]);

    await openAt(page, '/civ/Britons', 'dark');
    await expect(page.locator('header.civ-identity')).toBeVisible();
    await expect(page.getByTestId('civ-profile-card')).toBeVisible();
    await expect(page.locator('#formations .formation-action-primary').first()).toBeVisible();
    const axeDark = await new AxeBuilder({ page })
      .include('header.civ-identity')
      .include('[data-testid="civ-profile-card"]')
      .include('#formations')
      .withRules(['color-contrast'])
      .analyze();
    expect(axeDark.violations, JSON.stringify(axeDark.violations)).toEqual([]);
  });

  test('文明加成证据：保留 .dhead 与唯一 1v1 团队胶囊、纹章 0 溢出、大小写归一与无效回退', async ({ page }) => {
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      await openAt(page, '/civ/britons/bonus/team', 'light');
      await expect(page).toHaveURL(/#\/civ\/Britons\/bonus\/team$/);
      await expect(page.locator('#bonus .dhead h1')).toBeVisible();
      await expect(page.locator('#bonus .dhead .tag.bon-kind')).toContainText('团队加成 · 1v1 本方常驻');
      await expect(page.locator('#bonus .dhead .tag').filter({ hasText: '团队加成 · 1v1 本方常驻' })).toHaveCount(1);
      const geom = await page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('.bon-hero-ic')?.getBoundingClientRect();
        const img = document.querySelector<HTMLElement>('.bon-hero-ic .ico')?.getBoundingClientRect();
        return box && img
          ? {
              boxW: Math.round(box.width),
              boxH: Math.round(box.height),
              imgW: Math.round(img.width),
              imgH: Math.round(img.height),
              inside: img.left >= box.left - 0.5 && img.top >= box.top - 0.5 && img.right <= box.right + 0.5 && img.bottom <= box.bottom + 0.5,
            }
          : null;
      });
      expect(geom).toEqual({ boxW: 56, boxH: 56, imgW: 48, imgH: 48, inside: true });
      await assertNoOverflowAndNoNwWrap(page, '#bonus');
    }

    await openAt(page, '/civ/Britons/bonus/999', 'light');
    await expect(page.locator('#bonuses')).toBeVisible();
  });

  test('共享头图 CopyPageLink 回退框不被吸顶章节栏遮挡且不溢屏', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    for (const [width, height] of [
      [1280, 800],
      [390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const route of ['/unit/569', '/building/82', '/tech/15']) {
        await openAt(page, route, 'light');
        const copyBtn = page.locator('.dh-hero .detail-copy-button');
        await expect(copyBtn).toBeVisible();
        await copyBtn.click();
        const fallback = page.locator('.dh-hero .detail-copy-fallback');
        await expect(fallback).toBeVisible();
        const hit = await page.evaluate(() => {
          const box = document.querySelector<HTMLElement>('.dh-hero .detail-copy-fallback');
          const input = box?.querySelector<HTMLInputElement>('input');
          if (!box || !input) return null;
          const br = box.getBoundingClientRect();
          const ir = input.getBoundingClientRect();
          const topBox = document.elementFromPoint(br.left + br.width / 2, br.top + 8);
          const topInput = document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2);
          return {
            inViewport: br.left >= 0 && br.right <= window.innerWidth + 0.5,
            boxHitInside: Boolean(topBox && box.contains(topBox)),
            inputHitInside: Boolean(topInput && box.contains(topInput)),
            coveredByNav: Boolean(topBox?.closest('nav.detail-chapters') || topInput?.closest('nav.detail-chapters')),
          };
        });
        expect(hit, `${route} @${width}`).toEqual({ inViewport: true, boxHitInside: true, inputHitInside: true, coveredByNav: false });
      }
    }
  });

  test('单位详情：移除旧倍乘、单建筑持续出兵所需村民同源闭环与边界隐藏', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. 旧控件彻底下线 & 2. 单文明自动锁定 + 同源闭环（弗拉芒民兵 1699）
    await openAt(page, '/unit/1699', 'light');
    await expect(page.locator('[data-t="unit-batch-preview"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside-train-total"]')).toHaveCount(0);
    await expect(page.locator('#unit')).not.toContainText('按当前页造价快速倍乘');
    await expect(page.locator('#unit')).not.toContainText('训练总价实算');

    const flemishPreview = page.locator('[data-t="unit-sustained-preview"]');
    await expect(flemishPreview).toBeVisible();
    await expect(flemishPreview).toContainText('1 座兵营不停出兵');
    await expect(flemishPreview.locator('[data-t="unit-sustained-total"]')).toContainText('共 11 名村民');
    await expect(flemishPreview.locator('[data-t="usp-res-food"]')).toContainText('农田 5 人');
    await expect(flemishPreview.locator('[data-t="usp-res-gold"]')).toContainText('采金 6 人');
    await expect(flemishPreview.locator('[data-t="usp-basis"]')).toContainText('勃艮第 · 封建时代');

    const prodCta = page.locator('[data-t="unit-aside-production"]');
    await expect(prodCta).toHaveText('持续生产计算');
    const flemishHref = await prodCta.getAttribute('href');
    expect(flemishHref).toContain('civ=Burgundians');
    expect(flemishHref).toContain('age=2');
    expect(flemishHref).toContain('rows=1699%3A12%3A1');
    await assertNoOverflowAndNoNwWrap(page, '.ud-cost-col');

    await prodCta.click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await expect(page.getByTestId('production-resource-Food')).toContainText('5 人');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('6 人');

    // 3. 火药必需前置门控（土耳其火枪手 5）
    await openAt(page, '/unit/5?civ=Turks', 'light');
    const turksPreview = page.locator('[data-t="unit-sustained-preview"]');
    await expect(turksPreview).toBeVisible();
    await expect(turksPreview).toContainText('1 座靶场不停出兵');
    await expect(turksPreview.locator('[data-t="unit-sustained-total"]')).toContainText('共 10 名村民');
    await expect(turksPreview.locator('[data-t="usp-basis"]')).toContainText('含前置：化学');
    const turksHref = await page.locator('[data-t="unit-aside-production"]').getAttribute('href');
    expect(turksHref).toContain('civ=Turks');
    expect(turksHref).toContain('techs=47');
    expect(turksHref).toContain('rows=5%3A87%3A1');

    await page.locator('[data-t="unit-aside-production"]').click();
    await expect(page).toHaveURL(/#\/production\?/);
    await expect(page.locator('[role="alert"]')).toHaveCount(0);
    await expect(page.getByTestId('production-resource-Food')).toContainText('4 人');
    await expect(page.getByTestId('production-resource-Gold')).toContainText('6 人');

    // 4. 有文明未计入经济告警短提示（法兰克骑士 38）
    await openAt(page, '/unit/38?civ=Franks', 'light');
    const franksPreview = page.locator('[data-t="unit-sustained-preview"]');
    await expect(franksPreview).toBeVisible();
    await expect(franksPreview.locator('[data-t="unit-sustained-total"]')).toContainText('共 14 名村民');
    await expect(franksPreview.locator('[data-t="usp-warn"]')).toContainText('部分经济机制未计入，详见持续生产。');

    // 5. 未选文明通用基准（卡片保持通用基准，持续生产入口默认按合法文明带参）：骑士 38 与游侠 569
    for (const [route, expectedHref] of [
      ['/unit/38', '#/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1'],
      ['/unit/569', '#/production?civ=Franks&age=4&walk=3&farm=1&techs=&rows=569%3A101%3A1'],
    ] as const) {
      await openAt(page, route, 'light');
      await expect(page.locator('[data-t="unit-batch-preview"]')).toHaveCount(0);
      await expect(page.locator('[data-t="unit-aside-train-total"]')).toHaveCount(0);
      const genericPreview = page.locator('[data-t="unit-sustained-preview"]');
      await expect(genericPreview).toBeVisible();
      await expect(genericPreview.locator('[data-t="usp-basis"]')).toContainText('通用基准（未选文明）');
      await expect(genericPreview.locator('[data-t="unit-sustained-total"]')).toContainText('共 14 名村民');
      await expect(page.locator('[data-t="unit-aside-production"]')).toHaveAttribute('href', expectedHref);
      await expect(page.locator('[data-t="unit-aside-production-default"]')).toContainText('默认按');
      await expect(page.locator('[data-t="unit-aside-production-default"]')).toContainText('法兰克');
    }

    // 6. 成对训练单位（图皮黑檀木步弓手 2579）
    await openAt(page, '/unit/2579?civ=Tupi', 'light');
    const tupiPreview = page.locator('[data-t="unit-sustained-preview"]');
    await expect(tupiPreview).toBeVisible();
    await expect(tupiPreview).toContainText('1 座城堡不停出兵');
    await expect(tupiPreview.locator('[data-t="unit-sustained-total"]')).toContainText('共 17 名村民');
    await expect(tupiPreview.locator('[data-t="usp-res-wood"]')).toContainText('伐木 8 人');
    await expect(tupiPreview.locator('[data-t="usp-res-gold"]')).toContainText('采金 9 人');
    await expect(tupiPreview.locator('[data-t="usp-pair-note"]')).toContainText('每次 2 只');

    // 7. 边界隐藏：不可训练（阿兹特克骑士）、子形态（下马保加利亚骑兵 1252）与库曼雇佣精锐钦察（1260）
    await openAt(page, '/unit/38?civ=Aztecs', 'light');
    await expect(page.locator('[data-t="unit-sustained-preview"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside-production"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside-production-blocked"]')).toBeVisible();
    await expect(page.locator('[data-t="unit-aside-production-bare"]')).toHaveAttribute('href', '#/production');

    await openAt(page, '/unit/1252', 'light');
    await expect(page.locator('[data-t="unit-sustained-preview"]')).toHaveCount(0);
    await expect(page.locator('[data-t="unit-aside"]')).toContainText('形态归属与获取');

    await openAt(page, '/unit/1260?civ=Cumans', 'light');
    await expect(page.locator('[data-t="unit-sustained-preview"]')).toHaveCount(0);

    // 8. 360px 窄屏与暗色守卫
    await page.setViewportSize({ width: 360, height: 800 });
    for (const route of ['/unit/1699', '/unit/2579?civ=Tupi', '/unit/542?tab=sim']) {
      await openAt(page, route, 'dark');
      await expect(page.locator('#unit-core')).toBeVisible();
      await assertNoOverflowAndNoNwWrap(page, '#unit');
    }
  });

  test('建筑详情：头图造价与面板工期胶囊不折行、折后原价划线生效、无施工公式、市场 #market-fees 精准避让', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/building/82?civ=Franks', 'light');
    await expect(page.locator('[data-t="hero-cost-pills"]')).toContainText('650 石料');
    await expect(page.locator('[data-t="hero-cost-pills"]')).toContainText('200秒');
    await expect(page.locator('.bd-cost-col')).toContainText('权威造价与工期');
    const strike = await page
      .locator('.bd-discount-base s .res')
      .first()
      .evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(strike).toContain('line-through');
    const href = await page.locator('[data-t="construction-entry"]').getAttribute('href');
    expect(href).toContain('building=82');
    expect(href).toContain('civ=Franks');
    await assertNoOverflowAndNoNwWrap(page, '#building');

    // 市场 #market-fees 冷开标题避让吸顶条
    await openAt(page, '/building/84#market-fees', 'light');
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const nav = document.querySelector<HTMLElement>('nav.bd-jump');
          const h2 = document.querySelector<HTMLElement>('#market-fees h2');
          return nav && h2 ? h2.getBoundingClientRect().top - nav.getBoundingClientRect().bottom : -999;
        });
      })
      .toBeGreaterThanOrEqual(8);
  });

  test('科技详情：#/tech/15 行会直达不跳首页、无空更新日志、非 sticky #tech-research 不劫持高亮、往返市场畅通', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openAt(page, '/tech/15', 'light');
    await expect(page).toHaveURL(/#\/tech\/15$/);
    await expect(page.locator('#tech h1')).toContainText('行会');
    await expect(page.locator('#tech-research h2')).toHaveText('科技研究档案');
    await expect(page.locator('nav.td-jump')).not.toContainText('更新日志');

    // 桌面点击作用对象与研究来回切换不死锁
    await openAt(page, '/tech/3', 'light');
    const techNav = page.locator('nav.td-jump');
    const techActive = techNav.locator('[aria-current="location"]');
    await techNav.getByRole('button', { name: '作用对象', exact: true }).click();
    await expect(techActive).toHaveText('作用对象');
    await techNav.getByRole('button', { name: '研究', exact: true }).click();
    await expect(techActive).toHaveText('研究');
    await techNav.getByRole('button', { name: '文明', exact: true }).click();
    await expect(techActive).toHaveText('文明');

    // 行会跳市场 #market-fees
    await openAt(page, '/tech/15', 'light');
    await page.locator('#tech-notes a[href*="/building/84#market-fees"]').first().click();
    await expect(page).toHaveURL(/#\/building\/84#market-fees$/);
    await expect(page.locator('#building h1')).toContainText('市场');
  });
});

test('issue 1790 五类详情 Hero 全幅通栏、氛围图实载、章节条无缝且零横向溢出', async ({ page }) => {
  const routes = ['/civ/Britons', '/unit/8', '/building/82', '/tech/15', '/civ/Britons/bonus/team'];
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const route of routes) {
        await page.setViewportSize({ width, height });
        await openAt(page, route, theme);
        await expect(page.locator('.dh-hero').first()).toBeVisible();
        if (route !== '/civ/Britons') {
          await expect
            .poll(
              async () => page.locator('.dh-hero-art').evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0),
              `${route} art loaded`,
            )
            .toBe(true);
        }
        const geometry = await page.evaluate(() => {
          const hero = document.querySelector<HTMLElement>('.dh-hero')!;
          const topbar = document.querySelector<HTMLElement>('header.topbar');
          const rect = hero.getBoundingClientRect();
          const style = getComputedStyle(hero);
          const art = document.querySelector<HTMLImageElement>('.dh-hero-art');
          const nav = document.querySelector<HTMLElement>('nav.detail-chapters');
          return {
            x: rect.x,
            width: rect.width,
            innerWidth: window.innerWidth,
            topGap: topbar ? rect.top - topbar.getBoundingClientRect().bottom : 0,
            radius: style.borderRadius,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            art: art ? { complete: art.complete, naturalWidth: art.naturalWidth, src: art.src } : null,
            navGap: nav ? nav.getBoundingClientRect().top - rect.bottom : null,
          };
        });
        expect(Math.abs(geometry.x), `${route} x`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(geometry.width - geometry.innerWidth), `${route} width`).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.topGap), `${route} topGap`).toBeLessThanOrEqual(1);
        expect(geometry.radius).toBe('0px');
        expect(geometry.overflow, `${route} overflow`).toBeLessThanOrEqual(0);
        if (route !== '/civ/Britons') {
          expect(geometry.art?.complete, `${route} art complete`).toBe(true);
          expect(geometry.art?.naturalWidth, `${route} art naturalWidth`).toBeGreaterThan(0);
        }
        if (geometry.navGap != null) expect(Math.abs(geometry.navGap), `${route} nav seamless`).toBeLessThanOrEqual(1);
        if (route === '/civ/Britons/bonus/team' && theme === 'dark') {
          const blend = await page.locator('.bon-hero .dh-hero-art').evaluate((el) => getComputedStyle(el).mixBlendMode);
          expect(blend).toBe('screen');
        }
      }
    }
  }
});

test('issue 1790 详情氛围图断网回退不塌陷且无破图', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const route of ['/unit/8', '/building/82', '/tech/15']) {
    await openAt(page, route, 'light');
    await expect(page.locator('.dh-hero-art')).toBeVisible();
    const normalHeight = await page.locator('.dh-hero').evaluate((el) => el.getBoundingClientRect().height);
    await page.route('**/img/atmosphere/*.webp', (request) => request.abort());
    await openAt(page, route, 'light');
    await expect(page.locator('.dh-hero')).toBeVisible();
    await expect.poll(async () => page.locator('.dh-hero-art').count()).toBe(0);
    const fallbackHeight = await page.locator('.dh-hero').evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs(fallbackHeight - normalHeight), `${route} fallback height`).toBeLessThanOrEqual(1);
    await page.unroute('**/img/atmosphere/*.webp');
  }
  expect(errors).toEqual([]);
});
