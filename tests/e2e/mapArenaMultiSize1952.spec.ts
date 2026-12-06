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

async function assertWorkbenchLayoutHealth(page: Page) {
  const result = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth;
    const wrappedNw: string[] = [];
    for (const el of document.querySelectorAll('.map-wb .nw')) {
      const style = getComputedStyle(el);
      const rects = Array.from(el.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
      const rows = new Set(rects.map((r) => Math.round(r.top / 4)));
      if (style.whiteSpace !== 'nowrap' || rows.size > 1) {
        wrappedNw.push(`${(el.textContent ?? '').trim()}(ws=${style.whiteSpace},rows=${rows.size})`);
      }
    }
    const tinyControls: string[] = [];
    for (const el of document.querySelectorAll('.map-wb button, .map-wb select, .map-wb input, .map-wb a, .map-wb summary')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.height < 43.5) {
        tinyControls.push(`${el.tagName}:${(el.textContent ?? '').trim()}:${r.height.toFixed(1)}`);
      }
    }
    const tinyText: string[] = [];
    for (const el of document.querySelectorAll('.map-wb p, .map-wb span, .map-wb td, .map-wb th, .map-wb dt, .map-wb dd, .map-wb button, .map-wb a')) {
      if (!el.textContent?.trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (Number.isFinite(fs) && fs < 11.9) tinyText.push(`${(el.textContent ?? '').trim().slice(0, 16)}:${fs}`);
    }
    return { overflow, wrappedNw, tinyControls, tinyText };
  });
  expect(result.overflow, 'horizontal overflow').toBe(false);
  expect(result.wrappedNw, 'wrapped .nw elements').toEqual([]);
  expect(result.tinyControls, 'controls < 44px').toEqual([]);
  expect(result.tinyText, 'text < 12px').toEqual([]);
}

test('AC1/AC4：竞技场 1v1-4v4 规模与站位切换、双终点样本、3v3 背金与防守待补、2v2 双边家与切回 1v1 零残留', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/maps?map=arena');

  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1–4v4 物理模型');

  // 1v1 规模栏仅含排位四档，零站位选择器，不含 240
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await expect(sizeGroup.locator('button')).toHaveCount(4);
  await expect(sizeGroup).toContainText('120×120');
  await expect(sizeGroup).toContainText('168×168');
  await expect(sizeGroup).toContainText('200×200');
  await expect(sizeGroup).toContainText('220×220');
  await expect(wb).not.toContainText(/240|队友文明|商路|贸易车/);
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);

  // 切 4v4：8 家环列、9 圣物、纯物理四区（零时间账/战术卡/开局沙盘链接）、边家 P2->P1 13.60 / 22.20
  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashQuery(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(9);
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb.getByTestId('map-arena-tactics')).toHaveCount(0);
  await expect(wb.locator('a[href*="/builds"], a[href*="/sandbox"]')).toHaveCount(0);
  await expect(wb.getByTestId('map-wb-team-scope-note')).toBeVisible();
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('13.60');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('22.20');

  // 切内家：默认同侧己边 P3->P1 23.00 / 23.77；切异侧己边（按钮与 SVG 键盘 Enter）验 64.47 / 67.12 与理论直线行军参考
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashQuery(page).get('role')).toBe('pocket');
  await expect(wb.getByTestId('map-spatial-role-caveat')).toContainText('未单独采样');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('23.00');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('23.77');

  await wb.locator('[data-spatial-route="pocket_to_ally_opposite_flank_wall"]').click();
  await expect.poll(() => hashQuery(page).get('route')).toBe('pocket_to_ally_opposite_flank_wall');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('64.47');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('67.12');
  await expect(wb.getByTestId('map-multi-travel-note')).toContainText('理论直线下界，不含绕行');
  await assertNoSvgLabelOverlaps(page);

  // 通过 SVG 键盘 Enter 切换至对位敌内槽位，验证图面与右侧列表双向同步
  const enemyPocketSlot = wb.locator('[data-topo-route="pocket_to_direct_enemy_pocket_wall"]');
  await enemyPocketSlot.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => hashQuery(page).get('route')).toBe('pocket_to_direct_enemy_pocket_wall');
  await expect(wb.locator('[data-spatial-route="pocket_to_direct_enemy_pocket_wall"]')).toHaveAttribute('aria-pressed', 'true');

  // 切 3v3：边家默认，切背金见 3v3 P5 8.06 / 31.30 与 9.06 / 32.30（无 1v1 17.46 / 27.00），防守位 forwardWorkshop 待补
  await sizeGroup.getByRole('button', { name: /3v3/ }).click();
  await expect.poll(() => hashQuery(page).get('size')).toBe('3v3');
  await expect.poll(() => hashQuery(page).get('role')).toBeNull();
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(6);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(8);

  await wb.getByRole('group', { name: '敌方主金位置' }).getByRole('button', { name: '背金' }).click();
  const mainGoldRow = wb.locator('[data-target-id="mainGold"]');
  await expect(mainGoldRow).toContainText('525819020');
  await expect(mainGoldRow).toContainText('8.06');
  await expect(mainGoldRow).toContainText('31.30');
  await expect(mainGoldRow).toContainText('9.06 / 32.30');
  await expect(mainGoldRow).not.toContainText('17.46');
  await expect(mainGoldRow).not.toContainText('27.00');

  await wb.getByRole('group', { name: '放置锚点' }).getByRole('button', { name: '我方防守位' }).click();
  await expect(wb.locator('[data-target-id="forwardWorkshop"]')).toContainText('数据待补，暂不判定');

  // 3v3 独内近侧口径（P1->P3 / P1->P5）
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect(wb.getByTestId('map-spatial-role-caveat')).toContainText('较近');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('P1');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('P3');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('24.04');
  await wb.locator('[data-spatial-route="pocket_to_ally_opposite_flank_wall"]').click();
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('P5');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('32.00');

  // 切 2v2：站位选择器 DOM = 0 + 双边家微标 + 4 家环列 + 7 圣物
  await sizeGroup.getByRole('button', { name: /2v2/ }).click();
  await expect.poll(() => hashQuery(page).get('size')).toBe('2v2');
  await expect.poll(() => hashQuery(page).get('role')).toBeNull();
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);
  await expect(wb.getByTestId('map-wb-2v2-role-badge')).toContainText('双边家');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(4);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(7);

  // 切回 1v1：URL 彻底清洗，恢复时间账与 5 类战术卡
  await sizeGroup.getByRole('button', { name: /1v1/ }).click();
  await expect.poll(() => hashQuery(page).get('size')).toBeNull();
  await expect.poll(() => hashQuery(page).get('role')).toBeNull();
  await expect.poll(() => hashQuery(page).get('route')).toBeNull();
  await expect(wb.getByTestId('map-time-ledgers')).toBeVisible();
  await expect(wb.getByTestId('map-arena-tactics')).toBeVisible();
  expect(errors).toEqual([]);
});

test('AC2：分享链接冷开还原、旧链与坏参清洗、未建模地图提示 CTA 与 goldpos 安全重置', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1280, height: 900 });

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

  // 1. 4v4 内家 + 异侧己边复制链接并在 390px 新页冷开还原
  await page.goto('./#/maps?map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall&builders=12&relics=5&rmin=20');
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('64.47');
  await page.getByRole('button', { name: '复制分析链接' }).click();
  await expect(page.locator('.share-link-status')).toContainText('已复制分析链接');

  const copied = await page.evaluate(() => (window as unknown as { __copiedUrl?: () => string }).__copiedUrl?.() ?? '');
  const copiedParams = new URLSearchParams(copied.split('?')[1] ?? '');
  expect(copiedParams.get('size')).toBe('4v4');
  expect(copiedParams.get('role')).toBe('pocket');
  expect(copiedParams.get('route')).toBe('pocket_to_ally_opposite_flank_wall');
  expect(copiedParams.has('builders')).toBe(false);
  expect(copiedParams.has('relics')).toBe(false);
  expect(copiedParams.has('rmin')).toBe(false);

  const mobilePage = await context.newPage();
  await mobilePage.setViewportSize({ width: 390, height: 844 });
  await mobilePage.goto(copied.replace(/^https?:\/\/[^/]+\//, './'));
  const mWb = mobilePage.getByTestId('map-physical-workbench');
  await expect(mWb).toBeVisible({ timeout: 15000 });
  await expect(mWb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' })).toHaveAttribute('aria-pressed', 'true');
  await expect(mWb.getByTestId('map-multi-summary')).toContainText('异侧己边');
  await expect(mWb.getByTestId('map-spatial-sample-table')).toContainText('64.47');
  await mobilePage.close();

  // 2. 旧 1v1 链与 role=self 零回归
  await page.goto('./#/maps?map=arena&seed=max&herd=cow&goldpos=back&role=self');
  await expect(wb).toBeVisible({ timeout: 15000 });
  await expect(wb.getByTestId('map-wb-status-notice')).toHaveCount(0);
  await expect(wb.getByTestId('map-time-ledgers')).toBeVisible();

  // 3. 坏参 size=huge & 冲突 size=2v2&role=pocket 提示与复制清 role
  await page.goto('./#/maps?map=arena&size=huge');
  await expect(wb.getByTestId('map-time-ledgers')).toBeVisible();
  await expect(wb.getByTestId('map-wb-status-notice')).toHaveCount(0);

  await page.goto('./#/maps?map=arena&size=2v2&role=pocket');
  await expect(wb.getByTestId('map-wb-status-notice')).toContainText('2v2 仅含双边家（无内家），已自动切回「边家」');
  await page.getByRole('button', { name: '复制分析链接' }).click();
  const copied2v2 = await page.evaluate(() => (window as unknown as { __copiedUrl?: () => string }).__copiedUrl?.() ?? '');
  expect(copied2v2).toContain('size=2v2');
  expect(copied2v2).not.toContain('role=');

  // 4. 2v2 goldpos 重置：切队友保持 forward，切斜对敌边重置为 unknown 并提示
  await wb.getByRole('group', { name: '敌方主金位置' }).getByRole('button', { name: '前金' }).click();
  await expect.poll(() => hashQuery(page).get('goldpos')).toBe('forward');
  await wb.locator('[data-spatial-route="flank_to_ally_flank_wall"]').click();
  await expect.poll(() => hashQuery(page).get('goldpos')).toBe('forward');
  await wb.locator('[data-spatial-route="flank_to_cross_enemy_wall"]').click();
  await expect.poll(() => hashQuery(page).get('goldpos')).toBeNull();
  await expect(wb.getByTestId('map-wb-status-notice')).toContainText('敌方主金位置已重置为「未侦察」');

  // 5. 未建模地图黑森林带 ?size=4v4：诚实提示 + CTA PUSH 跳竞技场 4v4 + 后退回黑森林
  await page.goto('./#/maps?map=black-forest&size=4v4');
  const unmodeledBar = page.getByTestId('map-unmodeled-size-notice');
  await expect(unmodeledBar).toBeVisible();
  await expect(unmodeledBar).toContainText('黑森林');
  await expect(unmodeledBar).toContainText('4v4');
  await expect(page.getByTestId('map-physical-workbench')).toHaveCount(0);
  await unmodeledBar.getByRole('button', { name: /查看竞技场 4v4 模型/ }).click();
  await expect.poll(() => hashQuery(page).get('map')).toBe('arena');
  await expect.poll(() => hashQuery(page).get('size')).toBe('4v4');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await page.goBack();
  await expect.poll(() => hashQuery(page).get('map')).toBe('black-forest');
  expect(errors).toEqual([]);
});

test('AC3/AC5：四宽双主题排版、SVG 零重叠与 360px 来源表首列冻结横滑', async ({ page }) => {
  test.setTimeout(60_000);
  // 四宽 × 双主题覆盖 4v4 内家（展开来源表），验证排版健康、SVG 零重叠与 360px 首列冻结
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 768, 390, 360] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('./#/maps?map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall');
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);

      const wb = page.getByTestId('map-physical-workbench');
      await expect(wb).toBeVisible({ timeout: 15000 });
      await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('64.47');

      const prov = wb.getByTestId('map-wb-provenance-details');
      await prov.locator('summary').click();
      await expect(wb.getByTestId('map-distance-basis-table')).toContainText('525820884');

      await assertWorkbenchLayoutHealth(page);
      if (width === 1280 || width === 390) {
        await assertNoSvgLabelOverlaps(page);
      }

      // 360px 实测距离表横滑时首列 sticky 冻结
      if (width === 360) {
        const stickyDelta = await page.evaluate(() => {
          const wrap = document.querySelector<HTMLElement>('[aria-label="距离口径对照表"]');
          const cell = wrap?.querySelector<HTMLElement>('tbody td:first-child');
          if (!wrap || !cell) return { scrollable: false, delta: 999 };
          wrap.scrollLeft = 200;
          const wrapLeft = wrap.getBoundingClientRect().left;
          const cellLeft = cell.getBoundingClientRect().left;
          return { scrollable: wrap.scrollWidth > wrap.clientWidth, delta: Math.abs(cellLeft - wrapLeft) };
        });
        expect(stickyDelta.scrollable, `table should scroll at 360 ${theme}`).toBe(true);
        expect(stickyDelta.delta, `sticky first column at 360 ${theme}`).toBeLessThanOrEqual(2);
      }
    }
  }
});

test('AC5：全规模（1v1 / 2v2 / 3v3 / 4v4 × 边家/内家）× 浅/深双主题 Axe WCAG 2AA 0 违规', async ({ page }) => {
  test.setTimeout(60_000);
  // 真实 Chromium Axe WCAG 2A/2AA 全规模矩阵（1v1 / 2v2 / 3v3 flank & pocket / 4v4 flank & pocket × light & dark）
  const axeMatrix = [
    { label: '1v1', qs: 'map=arena' },
    { label: '2v2', qs: 'map=arena&size=2v2' },
    { label: '3v3-flank', qs: 'map=arena&size=3v3&goldpos=back' },
    { label: '3v3-pocket', qs: 'map=arena&size=3v3&role=pocket' },
    { label: '4v4-flank', qs: 'map=arena&size=4v4' },
    { label: '4v4-pocket', qs: 'map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall' },
  ] as const;

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ['light', 'dark'] as const) {
    for (const item of axeMatrix) {
      await page.goto(`./#/maps?${item.qs}`);
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await expect(page.getByTestId('map-physical-workbench')).toBeVisible({ timeout: 15000 });
      const axe = await new AxeBuilder({ page }).include('#map-details').withTags(['wcag2a', 'wcag2aa']).analyze();
      expect(axe.violations, `Axe ${item.label}@${theme}`).toEqual([]);
    }
  }

  // 360px 极窄屏 4v4 内家双主题补充 Axe 核验
  await page.setViewportSize({ width: 360, height: 900 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('./#/maps?map=arena&size=4v4&role=pocket&route=pocket_to_ally_opposite_flank_wall');
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expect(page.getByTestId('map-physical-workbench')).toBeVisible({ timeout: 15000 });
    const axe = await new AxeBuilder({ page }).include('#map-details').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations, `Axe 4v4-pocket@360-${theme}`).toEqual([]);
  }
});
