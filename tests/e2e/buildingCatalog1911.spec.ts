import { expect, test, type Locator, type Page } from '@playwright/test';

async function open(page: Page, hash: string) {
  await page.goto('./#' + hash);
  await expect(page.locator('#building h1')).toBeVisible();
}

async function pickBuildingCiv(page: Page, civEn: string | null) {
  await page.locator('#building-civ').click();
  const panel = page.locator('.cp-panel');
  await expect(panel).toBeVisible();
  if (civEn === null) {
    await panel.locator('[data-civ="__none"]').click();
  } else {
    await panel.locator('.cp-q').fill(civEn);
    await panel.locator(`[data-civ="${civEn}"]`).click();
  }
  await expect(panel).toHaveCount(0);
}

function hashSearchKeys(url: string): string[] {
  const hash = new URL(url).hash;
  const idx = hash.indexOf('?');
  if (idx < 0) return [];
  return Array.from(new URLSearchParams(hash.slice(idx + 1)).keys()).sort();
}

async function expectSectionControlsAndNw(section: Locator) {
  const brokenNw = await section.locator('.nw').evaluateAll((nodes) =>
    nodes
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => ({
        text: (el.textContent ?? '').trim(),
        lines: new Set(Array.from(el.getClientRects(), (rect) => Math.round(rect.top))).size,
      }))
      .filter((item) => item.lines > 1),
  );
  expect(brokenNw, JSON.stringify(brokenNw)).toEqual([]);

  const smallControls = await section.locator('button, input[type="search"]').evaluateAll((nodes) =>
    nodes
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      })
      .map((el) => {
        const box = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          text: (el.textContent ?? '').trim(),
          width: Math.round(box.width * 10) / 10,
          height: Math.round(box.height * 10) / 10,
        };
      })
      .filter((item) => item.width < 44 || item.height < 44),
  );
  expect(smallControls, JSON.stringify(smallControls)).toEqual([]);
}

async function assertFranksCastleDefault(page: Page) {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');
  await expect(P).toHaveAttribute('data-scope', 'civ');
  await expect(T).toHaveAttribute('data-scope', 'civ');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(6);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);
  await expect(T.locator('[data-membership="out"]')).toHaveCount(0);
  await expect(P.locator('.bd-flag')).toHaveCount(0);
  await expect(T.locator('.bd-flag')).toHaveCount(0);
  await expect(P.locator('.bd-owners')).toHaveCount(0);
  await expect(T.locator('.bd-owners')).toHaveCount(0);
  await expect(P.locator('[data-t="catalog-count"]')).toHaveText('法兰克可用 3 项 · 全文明共 61 项');
  await expect(T).not.toContainText('英皇侍卫');
  await expect(T).not.toContainText('战狼号');
}

test('选文明默认只列可用、按节独立切换、换文明复位保留搜索词、搜索直达全目录且地址不带筛选', async ({ page }) => {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  // 1. 默认只列可用
  await open(page, '/building/82?civ=Franks');
  await expect(page.locator('[data-t="civ-scope"]')).toHaveText('生产与研究默认只列法兰克的目录条目，不判断时代、前置科技或队友效果。');
  await assertFranksCastleDefault(page);
  expect(hashSearchKeys(page.url())).toEqual(['civ']);

  // 2. 按节独立切换
  const pToggle = P.locator('[data-t="catalog-scope-toggle"]');
  await expect(pToggle).toHaveText('查看全部 61 项');
  await pToggle.click();
  await expect(P).toHaveAttribute('data-scope', 'all');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(61);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(58);
  await expect(P.locator('.bd-flag[data-state="in"]')).toHaveCount(3);
  await expect(pToggle).toHaveText('仅看法兰克可用');
  await expect(pToggle).toBeFocused();
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(6);
  expect(hashSearchKeys(page.url())).toEqual(['civ']);

  await pToggle.click();
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await expect(pToggle).toBeFocused();
  expect(hashSearchKeys(page.url())).toEqual(['civ']);

  // 3. 换文明复位、搜索词保留
  await pToggle.click();
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(61);
  await pickBuildingCiv(page, 'Britons');
  await expect(P).toHaveAttribute('data-scope', 'civ');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await expect(P).toContainText('长弓兵');
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(6);
  await expect(T).toContainText('英皇侍卫');
  await expect(T).toContainText('战狼号');

  await pickBuildingCiv(page, 'Franks');
  const pSearch = P.locator('input[type="search"]');
  await pSearch.fill('bao po');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await pickBuildingCiv(page, 'Britons');
  await expect(pSearch).toHaveValue('bao po');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await expect(P).toContainText('爆破兵');
  expect(hashSearchKeys(page.url())).toEqual(['civ']);

  // 4. 搜索直达全目录
  await pickBuildingCiv(page, 'Franks');
  await pSearch.fill('chang gong bing');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(0);
  await expect(P.locator('[data-t="catalog-count"]')).toHaveText('法兰克可用 3 项 · 全文明共 61 项 · 匹配 0 项');
  await expect(P.locator('[data-t="catalog-empty"]')).toContainText('法兰克可用条目中没有匹配的名称；全文明目录另有 1 项匹配。');
  await P.locator('[data-t="catalog-all-matches"]').click();
  await expect(P).toHaveAttribute('data-scope', 'all');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await expect(P.locator('[data-t="catalog-row"]').first()).toHaveAttribute('data-membership', 'out');
  await expect(P).toContainText('长弓兵');
  await expect(P).toContainText('目录不含');
  await expect(pToggle).toBeFocused();
  await expect(pSearch).toHaveValue('chang gong bing');
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(6);
  expect(hashSearchKeys(page.url())).toEqual(['civ']);

  // 无任何匹配不显示一键按钮
  await pToggle.click();
  await pSearch.fill('no-such-unit-xyz');
  await expect(P.locator('[data-t="catalog-empty"]')).toHaveText('没有匹配的名称。');
  await expect(P.locator('[data-t="catalog-all-matches"]')).toHaveCount(0);

  // 5. 刷新深链均保持默认筛选态
  for (const hash of ['/building/82?civ=Franks', '/building/82?civ=Franks&tab=prod', '/building/82?civ=Franks&tab=tech']) {
    await open(page, hash);
    await page.reload();
    await expect(page.locator('#building h1')).toBeVisible();
    await assertFranksCastleDefault(page);
  }
});

test('无精锐三处代表页精确呈现且船坞研究动态校验过滤一致性', async ({ page }) => {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  // 6a. 法兰克船坞（炮舰无精锐；研究动态校验不写死箭羽或固定总数）
  await open(page, '/building/45?civ=Franks');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(16);
  const noEliteDock = P.locator('[data-t="catalog-row"][data-elite="none"]');
  await expect(noEliteDock).toHaveCount(1);
  await expect(noEliteDock).toContainText('炮舰');
  await expect(noEliteDock.locator('.bd-flag[data-state="no-elite"]')).toHaveText('无精锐');
  await expect(noEliteDock.locator('.ebadge')).toHaveCount(0);
  await expect(P.locator('[data-t="catalog-unknown"]')).toHaveCount(0);

  await P.locator('[data-t="catalog-scope-toggle"]').click();
  await expect(noEliteDock.locator('.bd-flag[data-state="no-elite"]')).toHaveText('无精锐');
  await expect(noEliteDock.locator('.bd-flag[data-state="in"]')).toHaveText('目录含有');

  await expect(T.locator('[data-membership="out"]')).toHaveCount(0);
  const dockTechAvailable = Number(await T.locator('[data-t="catalog-count"]').getAttribute('data-available'));
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(dockTechAvailable);

  // 6b. 土耳其靶场（掷矛手无精锐）
  await open(page, '/building/87?civ=Turks');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(6);
  const noEliteRange = P.locator('[data-t="catalog-row"][data-elite="none"]');
  await expect(noEliteRange).toHaveCount(1);
  await expect(noEliteRange).toContainText('掷矛手');
  await expect(noEliteRange.locator('.bd-flag[data-state="no-elite"]')).toHaveText('无精锐');
  await expect(noEliteRange.locator('.ebadge')).toHaveCount(0);

  // 6c. 达罗毗荼马厩（象兵无精锐）
  await open(page, '/building/101?civ=Dravidians');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(3);
  const noEliteStable = P.locator('[data-t="catalog-row"][data-elite="none"]');
  await expect(noEliteStable).toHaveCount(1);
  await expect(noEliteStable).toContainText('象兵');
  await expect(noEliteStable.locator('.bd-flag[data-state="no-elite"]')).toHaveText('无精锐');
  await expect(noEliteStable.locator('.ebadge')).toHaveCount(0);
});

test('条件训练地点不回退', async ({ page }) => {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  await open(page, '/building/12?civ=Goths');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(9);
  await expect(P).toContainText('研究 无政府 后可训练');
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);
  await expect(T.locator('[data-membership="out"]')).toHaveCount(0);

  await open(page, '/building/1806?civ=Georgians');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);

  await open(page, '/building/1806?civ=Armenians');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(2);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);

  await open(page, '/building/2556?civ=Mapuche');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(4);
  await expect(P.locator('[data-membership="out"]')).toHaveCount(0);
});

test('未指定文明独特分组收起、搜索穿透、短列表直出', async ({ page }) => {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  // 8. 城堡未指定文明：独特默认收起、搜索穿透、展开/收起及选入清除文明后复位
  await open(page, '/building/82');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(2);
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(4);
  const pUniqueToggle = P.locator('[data-t="catalog-unique-toggle"]');
  const tUniqueToggle = T.locator('[data-t="catalog-unique-toggle"]');
  await expect(pUniqueToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(tUniqueToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(P.locator('[data-t="catalog-scope-toggle"]')).toHaveCount(0);
  await expect(T.locator('[data-t="catalog-scope-toggle"]')).toHaveCount(0);
  await expect(P).toContainText('各文明的独特单位默认收起。在上方选择文明可直接看它的条目，也可以直接搜名称。');
  await expect(T).toContainText('各文明的独特科技默认收起。在上方选择文明可直接看它的条目，也可以直接搜名称。');

  const pSearch = P.locator('input[type="search"]');
  await pSearch.fill('chang gong bing');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(1);
  await expect(P).toContainText('长弓兵');
  await expect(pUniqueToggle).toHaveCount(0);
  await pSearch.fill('');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(2);
  await expect(pUniqueToggle).toHaveAttribute('aria-expanded', 'false');

  await pUniqueToggle.click();
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(61);
  await expect(pUniqueToggle).toHaveText('收起');
  await expect(pUniqueToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(pUniqueToggle).toBeFocused();
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(4);

  // 选入文明再清除文明后，独特分组恢复默认收起
  await pickBuildingCiv(page, 'Franks');
  await pickBuildingCiv(page, null);
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(2);
  await expect(pUniqueToggle).toHaveAttribute('aria-expanded', 'false');

  // 9. 短列表不收起
  for (const [id, prodRows, techRows] of [
    [12, 22, 3],
    [87, 16, 3],
    [1665, 4, 0],
  ] as const) {
    await open(page, `/building/${id}`);
    await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(prodRows);
    await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(techRows);
    await expect(page.locator('[data-t="catalog-unique-toggle"]')).toHaveCount(0);
  }
});

test('空节精简、0 项可用与文明没有这座建筑边界', async ({ page }) => {
  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  // 10. 空节
  await open(page, '/building/70');
  for (const [sec, copy] of [
    [P, '这座建筑不生产单位'],
    [T, '这座建筑不研究科技'],
  ] as const) {
    await expect(sec.locator('input')).toHaveCount(0);
    await expect(sec.locator('button')).toHaveCount(0);
    await expect(sec.locator('[data-t="catalog-count"]')).toHaveCount(0);
    await expect(sec).toContainText(copy);
  }
  await open(page, '/building/103?civ=Franks');
  await expect(P.locator('input')).toHaveCount(0);
  await expect(P.locator('button')).toHaveCount(0);
  await expect(P.locator('[data-t="catalog-count"]')).toHaveCount(0);
  await expect(P).toContainText('这座建筑不生产单位');

  await open(page, '/building/49?civ=Franks');
  await expect(T.locator('input')).toHaveCount(0);
  await expect(T.locator('button')).toHaveCount(0);
  await expect(T.locator('[data-t="catalog-count"]')).toHaveCount(0);
  await expect(T).toContainText('这座建筑不研究科技');

  // 11. 0 项可用
  await open(page, '/building/87?civ=Aztecs');
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(0);
  await expect(T.locator('[data-t="catalog-empty"]')).toHaveText('阿兹特克在这座建筑没有可研究的科技；全文明目录共 3 项。');
  await T.locator('[data-t="catalog-scope-toggle"]').click();
  await expect(T.locator('[data-t="catalog-row"]')).toHaveCount(3);
  await expect(T.locator('[data-t="catalog-row"][data-membership="out"]')).toHaveCount(3);

  await open(page, '/building/2556?civ=Incas');
  await expect(P.locator('[data-t="catalog-row"]')).toHaveCount(0);
  await expect(P.locator('[data-t="catalog-empty"]')).toHaveText('印加在这座建筑没有可生产的单位；全文明目录共 4 项。');

  // 12. 文明没有这座建筑 & 非法文明
  for (const [hash, civZh] of [
    ['/building/1665?civ=Franks', '法兰克'],
    ['/building/1251?civ=Franks', '法兰克'],
    ['/building/1806?civ=Britons', '不列颠'],
    ['/building/101?civ=Aztecs', '阿兹特克'],
  ] as const) {
    await open(page, hash);
    await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
    await expect(page.locator('[data-t="civ-scope"]')).toHaveText(`${civZh}没有这座建筑，当前展示全文明目录并集。可选择拥有该建筑的文明。`);
  }
  for (const hash of ['/building/82?civ=franks', '/building/82?civ=NoSuchCiv']) {
    await open(page, hash);
    await expect(page.locator('#building-civ')).toHaveAttribute('data-value', '');
    await expect(page.locator('[data-t="civ-scope"]')).toHaveText('未指定文明，展示全文明目录并集。');
  }
});

test('视口高度预算、360 窄屏零溢出不折行及浅深双主题', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  const P = page.locator('#building-prod');
  const T = page.locator('#building-tech');

  // 13a. 1280×900 高度预算与直达生产单屏读完
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, '/building/82?civ=Franks');
  const pBoxDesktop = (await P.boundingBox())!;
  const tBoxDesktop = (await T.boundingBox())!;
  expect(tBoxDesktop.y + tBoxDesktop.height - pBoxDesktop.y).toBeLessThanOrEqual(900);

  await open(page, '/building/82?civ=Franks&tab=prod');
  await expect(T.locator('[data-t="catalog-row"]').last()).toBeVisible();
  const lastRowBox = (await T.locator('[data-t="catalog-row"]').last().boundingBox())!;
  expect(lastRowBox.y + lastRowBox.height).toBeLessThanOrEqual(900);

  // 13b. 390×844 高度预算
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, '/building/82?civ=Franks');
  const pBoxMobile = (await P.boundingBox())!;
  const tBoxMobile = (await T.boundingBox())!;
  expect(tBoxMobile.y + tBoxMobile.height - pBoxMobile.y).toBeLessThanOrEqual(1400);

  // 14a. 360 窄屏四态压测 + 最长文明名同行压测
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, '/building/82?civ=Franks');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expectSectionControlsAndNw(P);
  await expectSectionControlsAndNw(T);
  const inputBox = (await P.locator('input[type="search"]').boundingBox())!;
  const toggleBox = (await P.locator('[data-t="catalog-scope-toggle"]').boundingBox())!;
  expect(Math.abs(inputBox.y - toggleBox.y)).toBeLessThan(8);

  // 360 查看全部态
  await P.locator('[data-t="catalog-scope-toggle"]').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expectSectionControlsAndNw(P);

  // 360 搜索提示态
  await P.locator('[data-t="catalog-scope-toggle"]').click();
  await P.locator('input[type="search"]').fill('chang gong bing');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expectSectionControlsAndNw(P);

  // 360 最长文明名埃塞俄比亚查看全部按钮与搜索框同行
  await open(page, '/building/82?civ=Ethiopians');
  await P.locator('[data-t="catalog-scope-toggle"]').click();
  const ethInputBox = (await P.locator('input[type="search"]').boundingBox())!;
  const ethToggleBox = (await P.locator('[data-t="catalog-scope-toggle"]').boundingBox())!;
  expect(Math.abs(ethInputBox.y - ethToggleBox.y)).toBeLessThan(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  // 360 未指定文明收起态
  await open(page, '/building/82');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expectSectionControlsAndNw(P);
  await expectSectionControlsAndNw(T);

  // 14b. 浅色与深色双主题跑第 1 步
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const mode of ['light', 'dark'] as const) {
    await open(page, '/building/82?civ=Franks');
    await page.evaluate((next) => localStorage.setItem('aoe2-theme', next), mode);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    await assertFranksCastleDefault(page);
  }
  expect(errors).toEqual([]);
});
