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

test('Issue 1649 竞技场 3 国概览芯片、展开收支卡与温和轻提示、counter 视角切换与恢复', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/maps?map=arena');

  const overview = page.getByTestId('map-civ-mechanics-overview');
  await expect(overview).toBeVisible();
  await expect(overview).toContainText('竞技场文明专属机制：不挖金直城黄金收支');
  await expect(overview).toContainText('3 国');

  // 校验概览芯片位于战术分组之上
  const aboveGroups = await page.locator('[data-testid="map-tactics"]').evaluate((root) => {
    const zone = root.querySelector('[data-testid="map-civ-mechanics-zone"]');
    const groups = root.querySelector('.mt-groups');
    return Boolean(zone && groups && (zone.compareDocumentPosition(groups) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  });
  expect(aboveGroups).toBe(true);

  for (const [civEn, civZh] of [
    ['Muisca', '穆伊斯卡'],
    ['Ethiopians', '埃塞俄比亚'],
    ['Varangians', '瓦兰吉人'],
  ] as const) {
    await page.getByTestId(`mcm-chip-${civEn}`).click();
    await expect(page).toHaveURL(new RegExp(`map=arena&civ=${civEn}$`));
    const card = page.getByTestId('arena-castle-gold');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-civ', civEn);
    await expect(card.locator('h5')).toContainText(`竞技场黄金收支 · ${civZh}`);
    await expect(page.getByTestId('map-tactics-count')).toContainText('1 项文明专属机制 · 0 条通用战术');
    const mild = page.getByTestId('map-tactics-mild-note');
    await expect(mild).toBeVisible();
    await expect(mild).toContainText(`「${civZh}」暂未收录竞技场通用战术条目`);
    await expect(page.getByTestId('map-tactics-empty')).toHaveCount(0);

    await mild.getByRole('button', { name: /查看全部 7 条战术/ }).click();
    await expect(page).toHaveURL(/#\/maps\?map=arena$/);
    await expect(overview).toBeVisible();
    await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  }

  // 选穆伊斯卡并切「针对或提防」视角：隐藏己方黄金收支卡并展示常规空态
  await page.getByTestId('mcm-chip-Muisca').click();
  await expect(page.getByTestId('arena-castle-gold')).toBeVisible();
  await page.getByRole('group', { name: '攻防视角' }).getByRole('button', { name: '针对或提防', exact: true }).click();
  await expect(page.getByTestId('arena-castle-gold')).toHaveCount(0);
  await expect(page.getByTestId('map-tactics-mild-note')).toHaveCount(0);
  await expect(page.getByTestId('map-tactics-empty')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Issue 1649 游牧全状态：首屏直达、单维 56 国筛选、越南完整卡、西班牙坦诚空态与双恢复按钮', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('./#/maps?map=nomad');

  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'nomad');
  await expect(page.locator('#map-details').getByRole('heading', { level: 4, name: '推荐文明', exact: true })).toBeVisible();
  const jump = page.locator('.map-detail-jump');
  await expect(jump).toHaveText('直达文明机制（1 项）');
  await jump.click();
  await expect(page.locator('#map-tactics')).toBeFocused();

  await expect(page.getByTestId('map-tactics-filters')).toBeVisible();
  await expect(page.locator('.mt-verified-badge')).toHaveCount(0);
  await expect(page.getByRole('group', { name: '攻防视角' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '战术层级' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '时代窗口' })).toHaveCount(0);
  await expect(page.locator('.mt-field-label')).toHaveText(['按文明查看本图专属机制']);
  await expect(page.getByTestId('map-tactics-civ-trigger')).toHaveAttribute('aria-label', /按文明查看本图专属机制：全部文明/);
  await expect(page.getByTestId('map-tactics-count')).toContainText('共 1 项文明专属机制 · 通用战术待扩充');
  await expect(page.getByTestId('map-civ-mechanics-overview')).toBeVisible();
  await expect(page.getByTestId('map-tactics-empty')).toHaveCount(0);
  await expect(page.locator('.mt-groups')).toHaveCount(0);

  // 打开 56 国弹窗核对标题与越南「专属机制」徽标
  await page.getByTestId('map-tactics-civ-trigger').click();
  const dialog = page.getByRole('dialog', { name: '按文明查看本图专属机制' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-civ="Vietnamese"] .mcm-opt-badge')).toHaveText('专属机制');
  await dialog.locator('[data-civ="Vietnamese"]').click();

  await expect(page).toHaveURL(/#\/maps\?map=nomad&civ=Vietnamese$/);
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();
  await expect(page.getByTestId('map-tactics-count')).toContainText('命中 1 项文明专属机制');
  await expect(page.getByTestId('map-tactics-active-bar')).toContainText('越南 · 命中 1 项专属机制');
  await expect(page.getByTestId('map-tactics-empty')).toHaveCount(0);

  // 切换为西班牙：显示坦诚空态并验证双恢复按钮
  await page.getByTestId('map-tactics-civ-trigger').click();
  const dialog2 = page.getByRole('dialog', { name: '按文明查看本图专属机制' });
  await dialog2.getByRole('combobox').fill('Spanish');
  await dialog2.locator('[data-civ="Spanish"]').click();

  await expect(page.getByTestId('nomad-reveal')).toHaveCount(0);
  const empty = page.getByTestId('map-tactics-empty');
  await expect(empty).toBeVisible();
  await expect(empty).toContainText('游牧暂未收录「西班牙」专属战术与机制');
  await empty.getByRole('button', { name: '查看越南游牧机制' }).click();
  await expect(page).toHaveURL(/#\/maps\?map=nomad&civ=Vietnamese$/);
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();

  await page.goto('./#/maps?map=nomad&civ=Spanish');
  await expect(page.getByTestId('map-tactics-empty')).toBeVisible();
  await page.getByTestId('map-tactics-empty').getByRole('button', { name: '清空文明筛选' }).click();
  await expect(page).toHaveURL(/#\/maps\?map=nomad$/);
  await expect(page.getByTestId('map-civ-mechanics-overview')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Issue 1649 冷加载网络隔离：阿拉伯/狼山零战术与生态，游牧零战术与生态，文明页零生态', async ({ page }) => {
  const errors = watchErrors(page);
  const loadedUrls: string[] = [];
  page.on('request', (req) => loadedUrls.push(req.url()));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('./#/maps?map=arabia');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await page.goto('./#/maps?map=wolf-hill');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'wolf-hill');
  expect(loadedUrls.filter((u) => /map-tactics|MapTacticsSection|\/mapTactics-|ArenaMechanics|NomadMechanics|\/eco-[^/]+\.js/i.test(u))).toEqual([]);

  loadedUrls.length = 0;
  await page.goto('./#/maps?map=nomad&civ=Vietnamese');
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();
  expect(loadedUrls.filter((u) => /map-tactics-.*\.json|ArenaMechanics|\/eco-[^/]+\.js/i.test(u))).toEqual([]);

  loadedUrls.length = 0;
  await page.goto('./#/civ/Franks');
  await expect(page.locator('#detail h1')).toContainText('法兰克');
  await page.goto('./#/civ/Muisca');
  await expect(page.locator('#detail h1')).toContainText('穆伊斯卡');
  expect(loadedUrls.filter((u) => /\/eco-[^/]+\.js/i.test(u))).toEqual([]);

  // 正对照：切至竞技场时按需加载 map-tactics.json、ArenaMechanicsSlot 与 eco 分包，证明上述隔离正则灵敏非空转
  loadedUrls.length = 0;
  await page.goto('./#/maps?map=arena&civ=Muisca');
  await expect(page.getByTestId('arena-castle-gold')).toBeVisible();
  expect(loadedUrls.some((u) => /map-tactics-[^/]+\.json/i.test(u))).toBe(true);
  expect(loadedUrls.some((u) => /ArenaMechanicsSlot-[^/]+\.js/i.test(u))).toBe(true);
  expect(loadedUrls.some((u) => /\/eco-[^/]+\.js/i.test(u))).toBe(true);
  expect(errors).toEqual([]);
});

test('Issue 1649 URL civ 大小写静默规范化、非法横幅抗父重渲染与外部合法切换自动清零', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('./#/maps?map=arena&civ=muisca');
  await expect(page.getByTestId('arena-castle-gold')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=arena&civ=Muisca$/);
  await expect(page.getByTestId('map-tactics-invalid-banner')).toHaveCount(0);

  await page.goto('./#/maps?map=nomad&civ=vietnamese');
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=nomad&civ=Vietnamese$/);
  await expect(page.getByTestId('map-tactics-invalid-banner')).toHaveCount(0);

  // 游牧传战术维度参数触发横幅并清洗
  await page.goto('./#/maps?map=nomad&civ=Vietnamese&role=self');
  await expect(page.getByTestId('nomad-reveal')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=nomad&civ=Vietnamese$/);
  await expect(page.getByTestId('map-tactics-invalid-banner')).toBeVisible();

  // 父组件 Maps 因搜索框输入重渲染，横幅须稳健留存不瞬灭
  await page.getByRole('searchbox', { name: '搜索地图' }).fill('游牧');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索地图' }).fill('');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toBeVisible();

  // 外部路由切至合法或小写合法参数时，横幅自动清零
  await page.evaluate(() => {
    window.location.hash = '#/maps?map=arena&civ=muisca';
  });
  await expect(page.getByTestId('arena-castle-gold')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=arena&civ=Muisca$/);
  await expect(page.getByTestId('map-tactics-invalid-banner')).toHaveCount(0);

  // 竞技场非法文明弹横幅，外部切回合法文明自动清零
  await page.goto('./#/maps?map=arena&civ=NoSuchCiv');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toBeVisible();
  await expect(page).toHaveURL(/#\/maps\?map=arena$/);
  await page.evaluate(() => {
    window.location.hash = '#/maps?map=arena&civ=Ethiopians';
  });
  await expect(page.getByTestId('arena-castle-gold')).toHaveAttribute('data-civ', 'Ethiopians');
  await expect(page.getByTestId('map-tactics-invalid-banner')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Issue 1649 4 国文明页 #more 地图导流直达预选态，52 国无该链接且旧 #insights 静默', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  for (const [civEn, linkId, label, expectedUrl, cardTestId] of [
    ['Muisca', 'civ-tool-map-arena', '竞技场收支', /#\/maps\?map=arena&civ=Muisca$/, 'arena-castle-gold'],
    ['Ethiopians', 'civ-tool-map-arena', '竞技场收支', /#\/maps\?map=arena&civ=Ethiopians$/, 'arena-castle-gold'],
    ['Varangians', 'civ-tool-map-arena', '竞技场收支', /#\/maps\?map=arena&civ=Varangians$/, 'arena-castle-gold'],
    ['Vietnamese', 'civ-tool-map-nomad', '游牧机制', /#\/maps\?map=nomad&civ=Vietnamese$/, 'nomad-reveal'],
  ] as const) {
    await page.goto(`./#/civ/${civEn}`);
    const link = page.getByTestId(linkId);
    await expect(link).toHaveText(label);
    await link.click();
    await expect(page).toHaveURL(expectedUrl);
    await expect(page.getByTestId(cardTestId)).toBeVisible();
  }

  await page.goto('./#/civ/Franks');
  await expect(page.locator('[data-testid^="civ-tool-map-"]')).toHaveCount(0);

  await page.goto('./#/civ/Muisca#insights');
  await expect(page.locator('#detail h1')).toContainText('穆伊斯卡');
  await expect(page.locator('#insights')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Issue 1649 多宽双主题（360/390/900/1280 × 浅/暗）零溢出、热区、不折行与 Axe 0 违规', async ({ page }) => {
  const errors = watchErrors(page);
  const matrix = [
    { width: 360, height: 800, theme: 'light', hash: '/maps?map=arena&civ=Muisca', axe: true },
    { width: 360, height: 800, theme: 'dark', hash: '/maps?map=nomad', axe: true },
    { width: 390, height: 844, theme: 'light', hash: '/maps?map=nomad&civ=Vietnamese', axe: true },
    { width: 390, height: 844, theme: 'dark', hash: '/maps?map=nomad&civ=Spanish', axe: true },
    { width: 900, height: 760, theme: 'light', hash: '/maps?map=arena', axe: false },
    { width: 1280, height: 860, theme: 'light', hash: '/maps?map=arena&civ=Varangians', axe: true },
    { width: 1280, height: 860, theme: 'dark', hash: '/maps?map=nomad&civ=Vietnamese', axe: true },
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
  }

  // 窄屏 390 游牧底部抽屉标题一致校验
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/maps?map=nomad');
  await page.getByTestId('map-tactics-civ-trigger').click();
  const sheet = page.getByRole('dialog', { name: '按文明查看本图专属机制' });
  await expect(sheet).toHaveAttribute('data-placement', 'sheet');
  await expect(sheet.locator('.mt-sheet-title')).toHaveText('按文明查看本图专属机制');
  await sheet.getByRole('button', { name: '关闭', exact: true }).click();
  expect(errors).toEqual([]);
});
