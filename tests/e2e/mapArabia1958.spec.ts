import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const hashQuery = (page: Page) => new URLSearchParams(new URL(page.url()).hash.split('?')[1] ?? '');

async function assertNoSvgLabelOverlaps(page: Page) {
  const overlaps = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-topo-label]'));
    const rects = nodes.map((el) => ({ id: el.getAttribute('data-topo-label') ?? '', rect: el.getBoundingClientRect() }));
    const hits: string[] = [];
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!.rect;
        const b = rects[j]!.rect;
        const sep = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
        if (!sep) hits.push(`${rects[i]!.id}<>${rects[j]!.id}`);
      }
    }
    return hits;
  });
  expect(overlaps, 'SVG label overlaps').toEqual([]);
}

async function assertLayoutAndNwHealth(page: Page, selector: string, checkAnchorHeight = true) {
  const res = await page.evaluate(
    ({ sel, checkAnchors }) => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth;
      const root = document.querySelector(sel) ?? document.body;
      const wrappedNw: string[] = [];
      for (const el of root.querySelectorAll('.nw')) {
        const style = getComputedStyle(el);
        const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
        if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
          wrappedNw.push(`${(el.textContent ?? '').trim()}(rows=${rows.size})`);
        }
      }
      const tinyControls: string[] = [];
      const controlSel = checkAnchors ? 'button, select, input, a, summary' : 'button, select, input, summary';
      for (const el of root.querySelectorAll(controlSel)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.height < 43.5) {
          tinyControls.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 16)}:${r.height.toFixed(1)}`);
        }
      }
      return { overflow, wrappedNw, tinyControls };
    },
    { sel: selector, checkAnchors: checkAnchorHeight },
  );
  expect(res.overflow, 'horizontal overflow').toBe(false);
  expect(res.wrappedNw, 'wrapped .nw elements').toEqual([]);
  expect(res.tinyControls, 'controls < 44px').toEqual([]);
}

test('Issue 1958：#/maps?map=arabia 开放图工作台、零闭图提示、玛雅 7 牛分享复现与 size=4v4 回落', async ({ page, context }) => {
  const errors: string[] = [];
  const jsUrls: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) jsUrls.push(req.url());
  });

  await page.addInitScript(() => {
    let copied = '';
    (window as unknown as { __copiedUrl?: () => string }).__copiedUrl = () => copied;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copied = text;
        },
      },
    });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arabia');

  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1 物理模型');
  await expect(wb).toContainText('1v1 开放图物理建模工作台');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'open');
  await expect(wb.getByTestId('map-open-geometry-card')).toContainText('68.07 格');
  await expect(wb.getByTestId('map-open-deer-chicken-note')).toContainText('50%');
  await expect(wb.getByTestId('map-open-ledgers')).toBeVisible();

  // 硬边界：零围墙/破墙/战术推演/沙盘外链/relicIncome 分块
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb.getByTestId('map-arena-tactics')).toHaveCount(0);
  await expect(wb).not.toContainText(/破石墙|墙内安全区|敌墙外贴墙位|竞技场物理时间账/);
  await expect(page.locator('#map-details a[href*="/sandbox"], #map-details a[href*="/builds"], #map-details a[href^="#/civ/"]')).toHaveCount(0);
  await expect(wb.locator('a[href="#/unit/448"]')).toHaveCount(1);
  expect(jsUrls.some((u) => u.includes('relicIncome'))).toBe(false);

  // 对局规模仅 1v1 启用，2v2/3v3/4v4 全部禁用
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await expect(sizeGroup.getByRole('button', { name: /1v1/ })).toBeEnabled();
  await expect(sizeGroup.getByRole('button', { name: /2v2/ })).toBeDisabled();
  await expect(sizeGroup.getByRole('button', { name: /3v3/ })).toBeDisabled();
  await expect(sizeGroup.getByRole('button', { name: /4v4/ })).toBeDisabled();
  await assertNoSvgLabelOverlaps(page);

  // 切封建 + 西西里人：零闭图叠加建筑提示条（P1-3 回归守卫）
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建' }).click();
  await expect(wb.getByTestId('map-wb-status-notice')).toHaveCount(0);
  await expect(wb.getByTestId('map-open-knight-note')).toContainText('骑士于城堡时代解锁');
  await wb.locator('#map-wb-civ').click();
  await page.getByRole('option', { name: /西西里/ }).click();
  await expect(wb.getByTestId('map-wb-status-notice')).toHaveCount(0);
  await expect(wb).not.toContainText(/叠加建筑|瞭望箭塔|城楼/);

  // 切玛雅 + 偏近 + 7 牛：自动过滤骑士行、切换鹰斥候百科链、更新 TC 间距 66.22 格、复制链接幂等复现
  await wb.locator('#map-wb-civ').click();
  await page.getByRole('option', { name: /玛雅/ }).click();
  await wb.getByRole('group', { name: '样本档位' }).getByRole('button', { name: '偏近' }).click();
  await wb.getByRole('group', { name: '起始牲畜' }).getByRole('button', { name: '7 牛' }).click();
  await expect(wb.getByTestId('map-open-geometry-card')).toContainText('66.22 格');
  await expect(wb.getByTestId('map-open-knight-note')).toContainText('当前文明科技树无骑士');
  await expect(wb.locator('a[href="#/unit/751"]')).toHaveCount(1);
  await expect(wb.getByTestId('map-zone-ledger')).toContainText('7 牛 × 150 = 1,050 食物');

  await page.getByRole('button', { name: '复制分析链接' }).click();
  const copied = await page.evaluate(() => (window as unknown as { __copiedUrl?: () => string }).__copiedUrl?.() ?? '');
  const copiedQs = new URLSearchParams(copied.split('?')[1] ?? '');
  expect(copiedQs.get('map')).toBe('arabia');
  expect(copiedQs.get('civ')).toBe('Mayans');
  expect(copiedQs.get('age')).toBe('2');
  expect(copiedQs.get('seed')).toBe('min');
  expect(copiedQs.get('herd')).toBe('cow');
  expect(copiedQs.has('overlay')).toBe(false);
  expect(copiedQs.has('goldpos')).toBe(false);

  const replayPage = await context.newPage();
  await replayPage.setViewportSize({ width: 1280, height: 900 });
  await replayPage.goto(copied.replace(/^https?:\/\/[^/]+\//, './'));
  const rWb = replayPage.getByTestId('map-physical-workbench');
  await expect(rWb).toBeVisible({ timeout: 15000 });
  await expect(rWb.getByTestId('map-open-geometry-card')).toContainText('66.22 格');
  await expect(rWb.getByTestId('map-open-knight-note')).toContainText('当前文明科技树无骑士');
  await replayPage.close();

  // 越界 ?map=arabia&size=4v4 回落提示
  await page.goto('./#/maps?map=arabia&size=4v4');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(wb.getByTestId('map-wb-status-notice')).toContainText('「阿拉伯半岛」暂仅含 1v1 物理模型，4v4 尚未建模，已自动切回 1v1。');
  expect(errors).toEqual([]);
});

test('Issue 1958：#/maps?map=arabia 360px/1280px 双主题排版、首列冻结与 Axe 0 违规（含展开溯源抽屉）', async ({ page }) => {
  test.setTimeout(60_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/maps?map=arabia');
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      const wb = page.getByTestId('map-physical-workbench');
      await expect(wb).toBeVisible({ timeout: 15000 });

      // 展开 6 出生位轴向表与溯源抽屉
      await wb.getByTestId('map-open-axis-details').locator('summary').click();
      await wb.getByTestId('map-wb-provenance-details').locator('summary').click();
      await expect(wb.getByTestId('map-open-replay-samples-table')).toContainText('525844883 / P1');

      await assertLayoutAndNwHealth(page, '#map-details');
      const axe = await new AxeBuilder({ page }).include('#map-details').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `Axe arabia@${width}-${theme}`).toEqual([]);
    }
  }
});

test('Issue 1958：#/sandbox 与 #/builds 切阿拉伯半岛 1v1、开放图主矿卡、无水体冲突、牲畜变体与双方案对照', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. 经典模板切阿拉伯半岛 1v1：环境摘要 + 开放图主矿容量参照（零墙内安全矿 / Arena.rms）
  await page.goto('./#/sandbox?bo=fast-castle-boom&map=arabia');
  const mineCard = page.getByTestId('build-mine-depletion-card');
  await expect(mineCard).toBeVisible({ timeout: 15000 });
  await expect(mineCard).toContainText('主矿名义容量参照（开放图无围墙）');
  await expect(mineCard).toContainText('Arabia.rms');
  await expect(mineCard).not.toContainText('墙内安全矿');
  await expect(mineCard).not.toContainText('Arena.rms');

  // 2. 水体依赖模板在阿拉伯半岛 1v1 正确显示开放无水体冲突卡
  await page.goto('./#/sandbox?bo=hybrid-fish-18&map=arabia');
  const conflict = page.getByTestId('build-map-conflict-card');
  await expect(conflict).toBeVisible({ timeout: 15000 });
  await expect(conflict).toContainText('阿拉伯半岛 1v1 物理模型为开放无水体陆图');

  // 3. 自由推演自定义规划：阿拉伯半岛 1v1 + 7 牛 + 切文明不误清 herd=cow（验证 hasDirtyHerd 修复）
  await page.goto('./#/sandbox?mode=custom&map=arabia&herd=cow');
  await expect(page.getByTestId('build-map-env-bar')).toContainText('开放地形无预置围墙');
  await expect(page.getByTestId('build-map-env-bar')).toContainText('Arabia.rms');
  await expect(page.getByRole('radiogroup', { name: '起始牲畜' }).getByRole('radio', { name: '7 牛' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.cbo-map-summary-group')).toContainText('鹿与野鸡 50%/50% 互斥');
  await page.locator('#bociv').click();
  await page.getByRole('option', { name: /法兰克/ }).click();
  await expect.poll(() => hashQuery(page).get('herd')).toBe('cow');
  await expect(page.locator('.cbo-banner')).toHaveCount(0);

  // 4. 沙盘 A/B 实验台：对照组 B 显示「起始牲畜（阿拉伯半岛）」，三态矿量对照（纯开放 / 开放 vs 封闭 / 开放 vs 通用）
  await page.goto('./#/sandbox?mode=ab&v=1&civ=Bengalis&map=arabia&bld=82:1&prod=83:109:1,1759:82:1');
  const abRoot = page.getByTestId('sandbox-ab-workbench');
  await expect(abRoot).toBeVisible({ timeout: 20000 });
  await expect(abRoot).toContainText('起始牲畜（阿拉伯半岛）');
  await expect(abRoot).toContainText('主矿名义容量核对（开放图无围墙）');
  await abRoot.getByRole('button', { name: /竞技场 1v1/ }).click();
  await expect(abRoot).toContainText('主矿 / 墙内矿名义容量核对（开放图 vs 封闭图）');
  await expect(abRoot).toContainText('双侧口径分列（开放图 vs 封闭图）');
  await abRoot.getByRole('button', { name: '通用标准陆图' }).click();
  await expect(abRoot).toContainText('主矿名义容量核对（开放图无围墙）');
  await expect(abRoot).toContainText('不适用（无地图主矿上限）');

  // 5. 360px 沙盘主矿卡与环境条排版防折行核验
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto('./#/sandbox?bo=fast-castle-boom&map=arabia');
  await expect(page.getByTestId('build-mine-depletion-card')).toBeVisible({ timeout: 15000 });
  await assertLayoutAndNwHealth(page, '#builds', false);

  expect(errors).toEqual([]);
});
