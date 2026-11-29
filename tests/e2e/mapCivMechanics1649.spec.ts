// Issue 1649：地图页竞技场/游牧按文明查机制、URL 大小写规范化与横幅状态机、4 国导流、冷加载 0 B 隔离与双主题无障碍验收
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

async function assertZoneHealth(page: Page, selector: string, checkAxe: boolean) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const metrics = await page.locator(selector).evaluate((root) => {
    const wrapped: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('.num.nw, .nw')) {
      const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length > 1) {
        const tops = rects.map((r) => r.top);
        if (Math.max(...tops) - Math.min(...tops) > 6) wrapped.push(el.textContent?.trim() ?? '');
      }
    }
    const undersized: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('button, a')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 43.5) undersized.push(`${el.tagName}:${el.textContent?.trim().slice(0, 18)}=${rect.height.toFixed(1)}`);
    }
    return { wrapped, undersized };
  });
  expect(metrics.wrapped, 'wrapped nowrap').toEqual([]);
  expect(metrics.undersized, 'undersized controls').toEqual([]);
  if (checkAxe) {
    const violations = (await new AxeBuilder({ page }).include(selector).withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
    expect(violations).toEqual([]);
  }
}


const shardRe = (mapId: string) => new RegExp(`/assets/map-tactics-${mapId}-[^/]+\\.json`, 'i');
const anyShardRe = /\/assets\/map-tactics-(?:arena|arabia|nomad|black-forest)-[^/]+\.json/i;
const mechanicsSlotRe = /(?:Arena|Arabia|Nomad)MechanicsSlot-[^/]+\.js/i;
const ecoChunkRe = /\/eco-[^/]+\.js/i;

test('Issue 1649/1681 竞技场 3 国概览芯片、收支卡、温和轻提示与 counter 切换保持零回归', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/maps?map=arena');

  const overview = page.getByTestId('map-civ-mechanics-overview');
  await expect(overview).toBeVisible();
  await expect(overview).toContainText('竞技场文明专属机制');
  await expect(overview).toContainText('3 项');
  await expect(page.getByTestId('map-tactics-count')).toContainText('7 条战术（6 主流 · 1 奇招） · 3 项文明专属机制');

  await page.getByTestId('mcm-chip-Muisca').click();
  await expect(page).toHaveURL(/map=arena&civ=Muisca$/);
  const card = page.getByTestId('arena-castle-gold');
  await expect(card).toBeVisible();
  await expect(card.locator('h5')).toBeFocused();
  await expect(page.getByTestId('map-tactics-count')).toContainText('1 项文明专属机制 · 0 条通用战术');
  const mild = page.getByTestId('map-tactics-mild-note');
  await expect(mild).toContainText('已显示穆伊斯卡的本图专属机制。暂未收录该文明的通用战术。');
  await expect(mild.getByRole('button', { name: '查看全部 7 条战术', exact: true })).toBeVisible();
  await expect(page.getByTestId('map-tactics-empty')).toHaveCount(0);

  await page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '针对或提防', exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('map-tactics-mild-note')).toHaveCount(0);
  await expect(page.getByTestId('map-tactics-empty')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Issue 1681 阿拉伯 4 机制芯片顺序、逐字详情卡与实际通用战术联合态', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/maps?map=arabia');

  await expect(page.locator('.map-detail-jump')).toHaveText('直达战术与机制（6 条 · 4 项）');
  await expect(page.getByTestId('map-tactics')).toHaveAttribute('aria-label', '阿拉伯半岛战术与专属机制');
  await expect(page.getByTestId('map-tactics-count')).toContainText('6 条战术（4 主流 · 2 奇招） · 4 项文明专属机制');
  const overview = page.getByTestId('map-civ-mechanics-overview');
  await expect(overview).toContainText('阿拉伯半岛文明专属机制');
  await expect(overview).toContainText('选择文明，查看开局资源、采集或升时代条件。');
  await expect(page.locator('[data-testid^="mcm-chip-"]')).toHaveText(['高棉免建筑前置', '蒙古狩猎效率 +40%', '中国标准开局 6 农', '立陶宛每座 TC +100 肉']);

  await page.getByTestId('mcm-chip-Khmer').click();
  await expect(page).toHaveURL(/#\/maps\?map=arabia&civ=Khmer$/);
  const card = page.getByTestId('map-mechanic-card');
  await expect(card).toHaveAttribute('data-civ', 'Khmer');
  await expect(card.locator('h5')).toContainText('高棉 · 升时代与建筑前置');
  await expect(card.locator('h5')).toBeFocused();
  await expect(card).toContainText('升时代与解锁建筑可跳过建筑前置。');
  await expect(card.locator('dt')).toHaveText(['农田交付', '村民避袭']);
  await expect(card).toContainText('DE 188329 · 标准阿拉伯开局仍需支付升级所需资源。');
  await expect(card.getByRole('link', { name: /文明资料/ })).toHaveAttribute('href', '#/civ/Khmer');
  await expect(card.getByRole('link', { name: /数据来源/ })).toHaveAttribute('target', '_blank');
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('高棉 · 命中 1 项专属机制 · 6 条通用战术');
  await expect(page.getByTestId('map-tactics-count')).toContainText('1 项文明专属机制 · 6 条通用战术');
  await expect(page.getByTestId('map-tactics-mild-note')).toHaveCount(0);

  const orderOk = await page.getByTestId('map-tactics').evaluate((root) => {
    const detail = root.querySelector('[data-testid="map-mechanic-card"]');
    const firstTactic = root.querySelector('[data-tactic-id]');
    return Boolean(detail && firstTactic && (detail.compareDocumentPosition(firstTactic) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  });
  expect(orderOk).toBe(true);
  await expect(page.locator('[data-tactic-id="arabia-feudal-scouts"]')).toBeVisible();

  await page.goto('./#/maps?map=arabia&civ=Mongols');
  await expect(page.getByTestId('map-mechanic-card')).toContainText('蒙古 · 猎人工作效率');
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('蒙古 · 命中 1 项专属机制 · 4 条通用战术');
  await page.goto('./#/maps?map=arabia&civ=Khmer&role=counter');
  await expect(page.getByTestId('map-mechanic-card')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Issue 1681 游牧 6 机制联合态：越南 0 战术温和提示，波斯/西班牙/匈奴按真实命中计数', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/maps?map=nomad');

  await expect(page.locator('.map-detail-jump')).toHaveText('直达战术与机制（5 条 · 6 项）');
  await expect(page.getByTestId('map-tactics')).toHaveAttribute('aria-label', '游牧战术与专属机制');
  await expect(page.getByTestId('map-tactics-count')).toContainText('5 条战术（3 主流 · 2 奇招） · 6 项文明专属机制');
  await expect(page.locator('[data-testid^="mcm-chip-"]')).toHaveText([
    '越南开局显示敌方初始城镇中心位置',
    '波斯完工后 +50 肉、+50 木',
    '马里建筑木费 −15%',
    '西班牙建造 +30%',
    '西西里完工后 +100 石',
    '匈奴免房屋、−100 木',
  ]);

  await page.goto('./#/maps?map=nomad&civ=Vietnamese');
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('越南 · 命中 1 项专属机制 · 0 条通用战术');
  const mild = page.getByTestId('map-tactics-mild-note');
  await expect(mild).toContainText('已显示越南的本图专属机制。暂未收录该文明的通用战术。');
  await expect(mild.getByRole('button', { name: '查看全部 5 条战术', exact: true })).toBeVisible();
  await expect(page.getByTestId('map-tactics-empty')).toHaveCount(0);

  await page.goto('./#/maps?map=nomad&civ=Persians');
  const persian = page.getByTestId('map-mechanic-card');
  await expect(persian).toContainText('波斯 · 首座城镇中心完工');
  await expect(persian).toContainText('首座城镇中心完工后，获得 50 肉、50 木。');
  await expect(persian.locator('dt')).toHaveText(['完工前', '码头与城镇中心']);
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('波斯 · 命中 1 项专属机制 · 4 条通用战术');
  await expect(page.getByTestId('map-tactics-mild-note')).toHaveCount(0);
  await expect(page.locator('[data-tactic-id="nomad-dock-fish-boom"]')).toBeVisible();

  await page.goto('./#/maps?map=nomad&civ=Spanish');
  await expect(page.getByTestId('map-mechanic-card')).toContainText('建筑工建造速度提高 30%，游牧首座城镇中心除外。');
  await expect(page.getByTestId('map-mechanic-card').locator('dt')).toHaveText(['首座城镇中心', '船坞与城堡']);
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('西班牙 · 命中 1 项专属机制 · 4 条通用战术');

  await page.goto('./#/maps?map=nomad&civ=Huns');
  await expect(page.getByTestId('map-mechanic-card')).toContainText('匈奴 · 首座城镇中心与侦察马');
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('匈奴 · 命中 1 项专属机制 · 5 条通用战术');
  expect(errors).toEqual([]);
});

test('Issue 1681 冷加载网络隔离：只请求当前图精确分片；无主题图 0 B，机制分包/eco 不串图', async ({ page }) => {
  const errors = watchErrors(page);
  const urls: string[] = [];
  page.on('request', (req) => urls.push(req.url()));
  const reset = () => {
    urls.length = 0;
  };
  const shards = () => urls.filter((u) => anyShardRe.test(u));

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const mapId of ['wolf-hill', 'islands']) {
    reset();
    await page.goto(`./#/maps?map=${mapId}`);
    await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', mapId);
    await expect(page.getByTestId('map-tactics')).toHaveCount(0);
    expect(shards(), mapId).toEqual([]);
    expect(urls.filter((u) => mechanicsSlotRe.test(u) || ecoChunkRe.test(u) || /MapTacticsSection-[^/]+\.js/i.test(u))).toEqual([]);
  }

  reset();
  await page.goto('./#/maps?map=arabia&civ=Khmer');
  await expect(page.getByTestId('map-mechanic-card')).toBeVisible();
  expect(shards().filter((u) => shardRe('arabia').test(u)).length).toBe(1);
  expect(shards().filter((u) => !shardRe('arabia').test(u))).toEqual([]);
  expect(urls.some((u) => /ArabiaMechanicsSlot-[^/]+\.js/i.test(u))).toBe(true);
  expect(urls.filter((u) => /(?:Arena|Nomad)MechanicsSlot-[^/]+\.js/i.test(u) || ecoChunkRe.test(u))).toEqual([]);

  reset();
  await page.goto('./#/maps?map=nomad&civ=Persians');
  await expect(page.getByTestId('map-mechanic-card')).toBeVisible();
  expect(shards().filter((u) => shardRe('nomad').test(u)).length).toBe(1);
  expect(shards().filter((u) => !shardRe('nomad').test(u))).toEqual([]);
  expect(urls.some((u) => /NomadMechanicsSlot-[^/]+\.js/i.test(u))).toBe(true);
  expect(urls.filter((u) => /(?:Arena|Arabia)MechanicsSlot-[^/]+\.js/i.test(u) || ecoChunkRe.test(u))).toEqual([]);

  reset();
  await page.goto('./#/maps?map=black-forest');
  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  expect(shards().filter((u) => shardRe('black-forest').test(u)).length).toBe(1);
  expect(shards().filter((u) => !shardRe('black-forest').test(u))).toEqual([]);
  expect(urls.filter((u) => mechanicsSlotRe.test(u) || ecoChunkRe.test(u))).toEqual([]);

  reset();
  await page.goto('./#/maps?map=arena&civ=Muisca');
  await expect(page.getByTestId('arena-castle-gold')).toBeVisible();
  expect(shards().filter((u) => shardRe('arena').test(u)).length).toBe(1);
  expect(shards().filter((u) => !shardRe('arena').test(u))).toEqual([]);
  expect(urls.some((u) => /ArenaMechanicsSlot-[^/]+\.js/i.test(u))).toBe(true);
  expect(urls.some((u) => ecoChunkRe.test(u))).toBe(true);
  expect(errors).toEqual([]);
});

test('Issue 1681 13 国文明页 #more 地图导流直达预选态，其余 43 国无该链接', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const cases = [
    ['Muisca', 'civ-tool-map-arena', 'arena-castle-gold'],
    ['Ethiopians', 'civ-tool-map-arena', 'arena-castle-gold'],
    ['Varangians', 'civ-tool-map-arena', 'arena-castle-gold'],
    ['Khmer', 'civ-tool-map-arabia', 'map-mechanic-card'],
    ['Mongols', 'civ-tool-map-arabia', 'map-mechanic-card'],
    ['Chinese', 'civ-tool-map-arabia', 'map-mechanic-card'],
    ['Lithuanians', 'civ-tool-map-arabia', 'map-mechanic-card'],
    ['Vietnamese', 'civ-tool-map-nomad', 'nomad-reveal'],
    ['Persians', 'civ-tool-map-nomad', 'map-mechanic-card'],
    ['Malians', 'civ-tool-map-nomad', 'map-mechanic-card'],
    ['Spanish', 'civ-tool-map-nomad', 'map-mechanic-card'],
    ['Sicilians', 'civ-tool-map-nomad', 'map-mechanic-card'],
    ['Huns', 'civ-tool-map-nomad', 'map-mechanic-card'],
  ] as const;

  for (const [civEn, linkId, cardTestId] of cases) {
    await page.goto(`./#/civ/${civEn}`);
    const link = page.getByTestId(linkId);
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`#\\/maps\\?map=(?:arena|arabia|nomad)&civ=${civEn}$`));
    await expect(page.getByTestId(cardTestId)).toBeVisible();
  }

  for (const civEn of ['Franks', 'Britons', 'Goths', 'Turks', 'Koreans', 'Aztecs', 'Mayans', 'Romans', 'Shu', 'Wu']) {
    await page.goto(`./#/civ/${civEn}`);
    await expect(page.locator('[data-testid^="civ-tool-map-"]')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('Issue 1681 双宽双主题零溢出、时代行横向滚动、热区/不折行与 Axe 0 违规', async ({ page }) => {
  const errors = watchErrors(page);
  const matrix = [
    { width: 1280, height: 860, theme: 'light', hash: '/maps?map=arabia', axe: true },
    { width: 1280, height: 860, theme: 'dark', hash: '/maps?map=nomad&civ=Persians', axe: true },
    { width: 390, height: 844, theme: 'light', hash: '/maps?map=nomad&civ=Vietnamese', axe: true },
    { width: 390, height: 844, theme: 'dark', hash: '/maps?map=black-forest', axe: true },
    { width: 360, height: 800, theme: 'light', hash: '/maps?map=arabia&civ=Khmer', axe: true },
    { width: 360, height: 800, theme: 'dark', hash: '/maps?map=nomad', axe: true },
  ] as const;

  for (const item of matrix) {
    await page.setViewportSize({ width: item.width, height: item.height });
    await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), item.theme);
    await page.goto(`./#${item.hash}`);
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, item.theme);
    await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
    await assertZoneHealth(page, '[data-testid="map-tactics"]', item.axe);

    const ageMetrics = await page.locator('.mt-seg-ages').evaluate((el) => {
      const buttons = [...el.querySelectorAll<HTMLButtonElement>('button')].map((btn) => btn.getBoundingClientRect());
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        first: buttons[0]?.width ?? 0,
        minRest: Math.min(...buttons.slice(1).map((r) => r.width)),
        minHeight: Math.min(...buttons.map((r) => r.height)),
        rows: new Set(buttons.map((r) => Math.round(r.top))).size,
      };
    });
    expect(ageMetrics.rows).toBe(1);
    expect(ageMetrics.first).toBeGreaterThanOrEqual(77.5);
    expect(ageMetrics.minRest).toBeGreaterThanOrEqual(61.5);
    expect(ageMetrics.minHeight).toBeGreaterThanOrEqual(43.5);
    if (item.width <= 390) expect(ageMetrics.scrollWidth).toBeGreaterThan(ageMetrics.clientWidth);
  }
  expect(errors).toEqual([]);
});
