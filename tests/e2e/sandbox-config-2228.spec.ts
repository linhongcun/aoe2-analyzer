import {
  ensureSandboxSummaryOpen,
  applyTheme,
  expect,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  hashParams,
  test,
  type Locator,
  type OpenHashOptions,
  type Page,
} from './fixtures';

const ARROW = String.fromCharCode(0x2192);
const DOUBLE_STABLE_HASH = '/sandbox?v=1&civ=Franks&bld=101:2,103:1&prod=83:109:1,38:101:2';

async function expectStepperGeometry(row: Locator, label: string): Promise<void> {
  const metrics = await row.locator('.cbo-stepper').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      scrollLeft: el.scrollLeft,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      parts: [...el.children].map((part) => {
        const r = part.getBoundingClientRect();
        return { tag: part.tagName, text: (part.textContent ?? '').trim(), left: r.left, right: r.right, width: r.width, height: r.height };
      }),
    };
  });
  expect(metrics.width, `${label} 步进器外层宽度`).toBeGreaterThanOrEqual(118);
  expect(metrics.scrollWidth, `${label} 步进器无内部横向裁切`).toBeLessThanOrEqual(metrics.clientWidth);
  expect(metrics.scrollLeft, `${label} 步进器无内部横滚`).toBe(0);
  for (const part of metrics.parts) {
    expect(part.left, `${label} ${part.text || '按钮'} 左界`).toBeGreaterThanOrEqual(metrics.left - 0.5);
    expect(part.right, `${label} ${part.text || '按钮'} 右界`).toBeLessThanOrEqual(metrics.right + 0.5);
    if (part.tag === 'BUTTON') {
      expect(part.width, `${label} 按钮宽`).toBeGreaterThanOrEqual(44);
      expect(part.height, `${label} 按钮高`).toBeGreaterThanOrEqual(44);
    }
  }
}

async function clickStepperButton(button: Locator, label: string): Promise<void> {
  await button.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  const hit = await button.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hitEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return Boolean(hitEl && (hitEl === el || el.contains(hitEl)));
  });
  expect(hit, `${label} 中心真实命中自身`).toBe(true);
  await button.click();
}

async function activeFocusHitInfo(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const rect = el?.getBoundingClientRect();
    const bar = [...document.querySelectorAll<HTMLElement>('.cbo-mobile-actions')].find((x) => x.getClientRects().length > 0)?.getBoundingClientRect();
    const hit = rect ? document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : null;
    const isTextInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
    return {
      testid: el instanceof HTMLElement ? el.getAttribute('data-testid') : null,
      text: el?.textContent?.trim().slice(0, 40) ?? '',
      isTextInput,
      bottom: rect?.bottom ?? 0,
      top: rect?.top ?? 0,
      barTop: bar?.top ?? null,
      hitInside: Boolean(el instanceof HTMLElement && hit && (hit === el || el.contains(hit))),
      scrollY: window.scrollY,
    };
  });
}

function expectFocusClearOfBar(info: Awaited<ReturnType<typeof activeFocusHitInfo>>, label: string): void {
  expect(info.hitInside, `${label} 焦点中心命中自身`).toBe(true);
  if (info.isTextInput) {
    expect(info.barTop, `${label} 输入框聚焦时收起固定底栏`).toBeNull();
    return;
  }
  expect(info.barTop, `${label} 固定底栏存在`).not.toBeNull();
  expect(info.bottom, `${label} 焦点底边在固定底栏上方：${JSON.stringify(info)}`).toBeLessThan((info.barTop ?? 0) - 1);
}

async function waitForFocusClearOfBar(page: Page, label: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const info = await activeFocusHitInfo(page);
        return info.hitInside && info.barTop !== null && info.bottom < info.barTop - 1;
      },
      { timeout: 1500, message: `${label} 焦点最终避让固定底栏` },
    )
    .toBe(true);
  expectFocusClearOfBar(await activeFocusHitInfo(page), label);
}

function injectForcedPlannerError(source: string): { body: string; patched: boolean } {
  const force = `if(new URLSearchParams(location.hash.split('?')[1]??'').has('forceSolveError'))throw new Error('Playwright forced planner failure');`;
  const devNeedle = 'export function planDraft(ctx, draft) {';
  if (source.includes(devNeedle)) return { body: source.replace(devNeedle, `${devNeedle}${force}`), patched: true };
  let searchFrom = 0;
  for (;;) {
    const marker = source.indexOf('.messageZh', searchFrom);
    if (marker < 0) break;
    const windowStart = Math.max(0, marker - 1000);
    const segment = source.slice(windowStart, marker);
    const matches = [...segment.matchAll(/function\s+[A-Za-z_$][\w$]*\([^)]*\)\{return\s+[A-Za-z_$][\w$]*\([^}]*?\)\}/g)];
    if (matches.length >= 2) {
      const match = matches[matches.length - 1]!;
      const bodyStart = windowStart + match.index! + match[0].indexOf('{') + 1;
      return { body: `${source.slice(0, bodyStart)}${force}${source.slice(bodyStart)}`, patched: true };
    }
    searchFrom = marker + 1;
  }
  return { body: source, patched: false };
}

type OpenHash = (hash: string, opts?: OpenHashOptions) => Promise<void>;

async function openVisibleSummary(page: Page, openHash: OpenHash, hash: string, width: number, height: number, theme: 'light' | 'dark'): Promise<Locator> {
  const targetHash = `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  if (page.url().startsWith('http') && new URL(page.url()).hash === targetHash) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await applyTheme(page, theme);
    await expect(page.locator('[data-testid="cbo-start-editor"], [data-testid="sbx-edit-config-btn"]').first()).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
  } else {
    await openHash(hash, {
      ready: '[data-testid="cbo-start-editor"], [data-testid="sbx-edit-config-btn"]',
      viewport: { width, height },
      theme,
      waitFonts: true,
    });
  }
  const editBtn = page.getByTestId('sbx-edit-config-btn');
  if ((await editBtn.count()) > 0 && (await editBtn.isVisible())) {
    await editBtn.click();
    await expect(page.getByTestId('cbo-start-editor')).toBeVisible();
  }
  if (width < 961) {
    if ((await page.getByTestId('cbo-summary-sheet').count()) === 0) await page.getByTestId('cbo-inline-summary-open').click();
    await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
  }
  const scroll = page.locator('.cbo-steady-scroll:visible').first();
  await expect(scroll).toBeVisible();
  return scroll;
}

async function expectSteadyTextWithinScroll(scroll: Locator, label: string): Promise<void> {
  const report = await scroll.evaluate((box) => {
    const bounds = box.getBoundingClientRect();
    const offenders: { text: string; left: number; right: number; parent: string }[] = [];
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || !(node.parentElement instanceof HTMLElement)) continue;
      if (node.parentElement.closest('[aria-hidden="true"]')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        if (rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5) {
          offenders.push({
            text: node.textContent.trim().slice(0, 80),
            left: Math.round(rect.left * 10) / 10,
            right: Math.round(rect.right * 10) / 10,
            parent: node.parentElement.className,
          });
          break;
        }
      }
    }
    return { offenders, clientWidth: box.clientWidth, scrollWidth: box.scrollWidth, left: bounds.left, right: bounds.right };
  });
  expect(report.scrollWidth, `${label} 摘要容器无内部横向撑宽：${JSON.stringify(report)}`).toBeLessThanOrEqual(report.clientWidth);
  expect(report.offenders, `${label} 摘要文本均在可见右界内`).toEqual([]);
}

test.describe('Issue 2228 · 沙盘两段配置、起点到目标摘要与失效恢复', () => {
  test('冷开双端首屏、摘要抽屉焦点往返与未生成零时间', async ({ page, openHash }) => {
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#cbo-initial-title')).toHaveText('初始情况');
    await expect(page.locator('#cbo-goal-title')).toHaveText('目标情况');
    await expect(page.getByTestId('cbo-time-card')).toContainText('生成后查看');
    await expect(page.getByTestId('cbo-time-card')).not.toContainText('18:30');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 9 人`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`食 200 ${ARROW} 120`);
    await expect(page.getByTestId('cbo-start-editor')).toContainText('地图食源：8 羊 · 2 野猪 · 6 浆果丛');
    await expect(page.locator('.cbo-manual-cost')).toContainText('未手选');
    await expect(page.locator('.cbo-result')).toHaveCount(0);

    await page.setViewportSize({ width: 768, height: 844 });
    await expect(page.locator('.cbo-age-suffix').first()).toBeVisible();
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();
    const generateBox = await page.getByTestId('cbo-mobile-generate').boundingBox();
    expect(generateBox!.height).toBe(50);
    expect(generateBox!.y).toBeLessThanOrEqual(790);
    await expectNoHorizontalOverflow(page, '390 冷开零横溢');

    const feudal = page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '封建时代' });
    await feudal.click();
    await expect(feudal).toHaveAttribute('aria-checked', 'true');
    const scrollBeforeSheet = await page.evaluate(() => window.scrollY);

    const openButton = page.getByTestId('cbo-mobile-summary-open');
    await openButton.click();
    await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
    await expect(page.locator('.cbo-mobile-actions')).toBeHidden();
    await expect(page.locator('.cbo-sheet-close')).toBeFocused();
    await expect(page.getByTestId('cbo-summary-sheet')).toContainText(`起点 ${ARROW} 目标`);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.cbo-summary-sheet .cbo-generate')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.cbo-sheet-close')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('cbo-summary-sheet')).toHaveCount(0);
    await expect(openButton).toBeFocused();
    await expect(page.locator('.cbo-mobile-actions')).toBeVisible();
    await expect(feudal).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollBeforeSheet, 0);

    await page.getByTestId('cbo-inline-summary-open').click();
    await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
    await page.locator('.cbo-summary-sheet-mask').click({ position: { x: 20, y: 20 } });
    await expect(page.getByTestId('cbo-summary-sheet')).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId('cbo-mobile-generate')).toBeVisible();
    await expect(page.getByTestId('cbo-time-card').first()).toContainText('生成后查看');
    await expect(page.locator('.cbo-result')).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '城堡时代' })).toHaveAttribute('aria-checked', 'true');
  });

  test('删除生产行焦点落到同位下一行，末行删除回到添加钮', async ({ page, openHash }) => {
    await openHash('/sandbox', { ready: '[data-testid="cbo-goal-summary"]', viewport: { width: 1280, height: 900 } });
    const add = page.getByRole('button', { name: /添加产兵目标/ });
    await add.click();
    await add.click();
    await add.click();
    const rows = page.locator('.cbo-prod-row.is-military');
    await expect(rows).toHaveCount(3);
    await expect(page.locator('.cbo-quick-add-btn small')).toHaveCount(0);
    await expect(page.locator('.cbo-quick-reason')).toHaveText('已达 3 条，移除一条后可再添加。停产村民不增加名额。');

    await page.locator('.cbo-prod-row.is-military .cbo-icon-btn').nth(1).click();
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#cbo-prod-unit-1')).toBeFocused();

    await page.locator('.cbo-prod-row.is-military .cbo-icon-btn').nth(1).click();
    await expect(rows).toHaveCount(1);
    await expect(add).toBeFocused();
  });

  test('法兰克双厩摘要 41/42 分列、建筑目录价与结果三时点同源核对', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash(DOUBLE_STABLE_HASH, { ready: '.cbo-result', viewport: { width: 1280, height: 900 } });
    await ensureSandboxSummaryOpen(page);

    const resultGrid = page.locator('.cbo-summary-grid');
    await expect(resultGrid).toContainText('目标稳态 18/5/18/0 · 共 41 人');
    await expect(resultGrid).toContainText('点击升级 约 18:26 · 41 村民');
    await expect(resultGrid).toContainText('到达时 12/11/18/0 · 共 41 人');
    await expect(resultGrid).toContainText('建造 0 · 受扰 0 · 闲置 0');
    await expect(resultGrid).toContainText('末步采集 17/5/18/0');
    await expect(resultGrid).toContainText('首批骑士 约 21:36');
    await expect(resultGrid).toContainText('连续 3 批验证 通过');

    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-time-card')).toContainText('约 21:06');
    await expect(page.getByTestId('cbo-time-card')).toContainText('误差带 21:05–21:46');
    await expect(page.getByTestId('cbo-time-card')).toContainText('马厩 × 2 骑士');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 41 人`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`1 座 ${ARROW} 4 座`);
    await expect(page.getByTestId('cbo-start-target')).toContainText('城镇中心 ×1、马厩 ×2、铁匠铺 ×1');
    await expect(page.getByTestId('cbo-start-target')).toContainText('骑士 4 个/分');
    await expect(page.getByTestId('cbo-start-target')).toContainText(`食 200 ${ARROW} 360`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`木 200 ${ARROW} 89.6`);
    await expect(page.getByTestId('cbo-start-target')).toContainText(`金 100 ${ARROW} 300`);
    await expect(page.locator('.cbo-manual-cost')).toContainText('500 木');

    await expect(page.getByTestId('cbo-allocation-food').locator('> strong')).toHaveText('18 人');
    await expect(page.getByTestId('cbo-allocation-wood').locator('> strong')).toHaveText('5 人');
    await expect(page.getByTestId('cbo-allocation-gold').locator('> strong')).toHaveText('18 人');
    await expect(page.getByTestId('cbo-allocation-stone').locator('> strong')).toHaveText('0 人');
    await expect(page.getByTestId('cbo-allocation-gold')).toContainText('缺 2.61/分 · 覆盖 99.13%');
    await expect(page.locator('.cbo-wood-split')).toHaveText('木材每分钟 · 训练 0、住房 32、续田 57.6');
    await page.locator('.cbo-full-cover summary').click();
    await expect(page.getByTestId('cbo-full-cover')).toContainText('42 人');
    await expect(page.getByTestId('cbo-full-cover')).toContainText('需 18 / 5 / 19 / 0 人');
  });

  test('减一座生产立即阻断复制与 PK，重新生成恢复，原旧链仍可独立重放', async ({ page, openHash, browser }) => {
    test.setTimeout(90_000);
    await openHash(DOUBLE_STABLE_HASH, { ready: '.cbo-result', viewport: { width: 390, height: 844 } });
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    await page.getByTestId('sbx-edit-config-btn').click();
    const militaryBox = await page.locator('.cbo-prod-row.is-military').first().boundingBox();
    const tcBox = await page.locator('.cbo-prod-row.is-tc').boundingBox();
    expect(militaryBox && tcBox && militaryBox.y < tcBox.y).toBe(true);
    const mobileRowTracks = await page
      .locator('.cbo-prod-row.is-military')
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(mobileRowTracks).toBe(3);

    await page.getByRole('button', { name: /第 1 行马厩骑士生产数量减少/ }).click();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toContainText('方案已过期');
    await expect(page.locator('.cbo-actions .cbo-copy')).toBeDisabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();
    await expect(page.getByTestId('cbo-mobile-stale-bar')).toContainText('旧结果已过期');
    expect(hashParams(page.url()).get('prod')).toBe('83:109:1,38:101:2');

    await page.getByTestId('cbo-mobile-regenerate').click();
    await expect(page.getByRole('heading', { name: /法兰克 · 城堡 · 标准开局/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('cbo-stale-badge')).toHaveCount(0);
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-summary-grid')).toContainText('约 18:22');
    await expect(page.locator('.cbo-actions .cbo-copy')).toBeEnabled();
    await expect(page.getByTestId('cbo-steady-duel-btn')).toBeEnabled();
    expect(hashParams(page.url()).get('prod')).toBe('83:109:1,38:101:1');
    expect(hashParams(page.url()).get('bld')).toBe('101:2,103:1');

    await page.getByTestId('cbo-steady-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await modal.locator('#sde-time-input').fill('19:52.5');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('骑士');
    await expect(modal.getByTestId('sde-row-a-38')).toContainText('4 人');
    await modal.getByTestId('sde-go-duel').click();
    await expect(page).toHaveURL(/#\/duel\?/);
    await expect(page.locator('#duel-res, [data-testid="mixed-result"]').first()).toBeVisible({ timeout: 20_000 });

    await page.goBack();
    await expect(page.locator('.cbo')).toHaveAttribute('data-sandbox-replay-state', 'ready', { timeout: 20_000 });
    await expect(page.locator('.cbo-result')).toBeVisible();
    await ensureSandboxSummaryOpen(page);
    await expect(page.locator('.cbo-summary-grid')).toContainText('约 18:22');

    const replayContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const replay = await replayContext.newPage();
    await replay.goto(`./#${DOUBLE_STABLE_HASH}`);
    await expect(replay.locator('.cbo-result')).toBeVisible({ timeout: 20_000 });
    await ensureSandboxSummaryOpen(replay);
    await expect(replay.locator('.cbo-summary-grid')).toContainText('约 21:06');
    await replay.getByTestId('sbx-edit-config-btn').click();
    await expect(replay.getByTestId('cbo-start-target')).toContainText(`3 人 ${ARROW} 41 人`);
    await replayContext.close();
  });

  test('骑士在前民兵在后时首批按实际单位标名，20:13 送入 PK 仅 1 民兵', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&bld=12:1,101:1&prod=83:109:1,38:101:1,74:12:1', {
      ready: '[data-testid="cbo-steady-duel-btn"]',
      viewport: { width: 1280, height: 900 },
    });
    await ensureSandboxSummaryOpen(page);

    await expect(page.locator('.cbo-summary-grid')).toContainText('首批民兵 约 20:12');
    await page.getByTestId('cbo-steady-duel-btn').click();
    const modal = page.getByTestId('sde-modal');
    await expect(modal).toBeVisible();
    await modal.locator('#sde-time-input').fill('20:13');
    await expect(modal.getByTestId('sde-row-a-74')).toContainText('民兵');
    await expect(modal.getByTestId('sde-row-a-74')).toContainText('1 人');
    await expect(modal.getByTestId('sde-rows-a')).not.toContainText('骑士');
    await expect(modal.getByTestId('sde-go-duel')).toBeEnabled();
  });

  test('经济渔船按首批渔船标名，不称首兵或军事产出', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=45:1&prod=83:109:1,13:45:1', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });
    await ensureSandboxSummaryOpen(page);

    await expect(page.locator('.cbo-summary-grid')).toContainText('首批渔船 约');
    await expect(page.locator('.cbo-summary-grid')).not.toContainText('首渔船');
    await expect(page.getByTestId('sbx-ms-end_vils'), '渔船不占军事首兵 KPI').toBeVisible();
    await expect(page.getByTestId('sbx-ms-first_unit')).toHaveCount(0);
    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.getByTestId('cbo-start-target')).toContainText('经济产出 · 村民 2.4 人/分、渔船 1.5 个/分');
    await expect(page.getByTestId('cbo-start-target')).toContainText('无军队生产');
  });

  test('390 至 1280 各临界宽度产民与生产行步进器完整可见且真实加减', async ({ page, openHash }) => {
    test.setTimeout(150_000);
    for (const width of [390, 961, 1020, 1024, 1100, 1141, 1280]) {
      const viewport = { width, height: width === 1280 ? 900 : width === 390 ? 844 : 880 };
      if (width === 390) await openHash('/sandbox', { ready: '.cbo-form', viewport });
      else {
        await page.setViewportSize(viewport);
        await page.reload();
        await expect(page.locator('.cbo-form')).toBeVisible({ timeout: 15_000 });
      }
      await page.getByRole('button', { name: '额外城镇中心数量增加' }).click();
      await page.getByTestId('cbo-quick-add-101').click();
      await expect(page.locator('.cbo-prod-row.is-military')).toHaveCount(1);

      for (const [name, row] of [
        ['产民行', page.locator('.cbo-prod-row.is-tc')],
        ['马厩生产行', page.locator('.cbo-prod-row.is-military')],
      ] as const) {
        await expectStepperGeometry(row, `${width}px ${name}`);
        const stepper = row.locator('.cbo-stepper');
        const minus = stepper.locator('button').first();
        const plus = stepper.locator('button').last();
        const value = stepper.locator('span').first();
        await expect(value).toHaveText('1');
        await clickStepperButton(plus, `${width}px ${name}加号`);
        await expect(value).toHaveText('2');
        await clickStepperButton(minus, `${width}px ${name}减号`);
        await expect(value).toHaveText('1');
      }
      await expect(page.locator('.cbo-prod-row.is-tc [role="switch"]')).toHaveAttribute('aria-checked', 'true');
    }
  });

  test('360x800 与 390x844 自然 Tab 及摘要 Esc 回焦均避让固定底栏', async ({ page, openHash }) => {
    test.setTimeout(90_000);
    for (const [width, height] of [
      [360, 800],
      [390, 844],
    ] as const) {
      if (width === 360) await openHash('/sandbox', { ready: '.cbo-form', viewport: { width, height } });
      else {
        await page.setViewportSize({ width, height });
        await page.reload();
        await expect(page.locator('.cbo-form')).toBeVisible({ timeout: 15_000 });
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      const rows = [];
      let summaryIndex = -1;
      for (let i = 0; i < 60; i += 1) {
        await page.keyboard.press('Tab');
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
        const info = await activeFocusHitInfo(page);
        rows.push(info);
        if (info.testid === 'cbo-inline-summary-open') {
          summaryIndex = i;
          break;
        }
      }
      expect(summaryIndex, `${width}x${height} 自然 Tab 应到达内联摘要触发钮`).toBeGreaterThanOrEqual(0);
      rows.forEach((info, index) => expectFocusClearOfBar(info, `${width}x${height} 第 ${index + 1} 站`));

      await expect(page.getByTestId('cbo-inline-summary-open')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('cbo-summary-sheet')).toBeVisible();
      await expect(page.locator('.cbo-sheet-close')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('cbo-summary-sheet')).toHaveCount(0);
      await expect(page.getByTestId('cbo-inline-summary-open')).toBeFocused();
      await waitForFocusClearOfBar(page, `${width}x${height} Esc 回焦`);
    }
  });

  test('摘要三路军队与 360 极端收支按项换行且不越过容器可见右界', async ({ page, openHash }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      window.requestAnimationFrame = () => 1;
      window.cancelAnimationFrame = () => undefined;
    });
    const triple = '/sandbox?v=1&civ=Franks&prod=83:109:1,74:12:1,38:101:1,4:87:1';
    for (const [width, height, theme] of [
      [360, 800, 'light'],
      [390, 844, 'dark'],
      [961, 880, 'light'],
      [1280, 900, 'dark'],
    ] as const) {
      const scroll = await openVisibleSummary(page, openHash, triple, width, height, theme);
      await expect(page.locator('[data-testid="cbo-start-target"]:visible').first()).toContainText('步弓手');
      await expectSteadyTextWithinScroll(scroll, `${width}px 三路军队`);
      await expectNoWrappedNums(page, '.cbo-steady-scroll:visible', `${width}px 三路军队数字单项不折行`);
    }

    for (const [hash, theme, label] of [
      ['/sandbox?v=1&civ=Franks&age=2&prod=83:109:1,75:12:4,128:84:4,448:101:4', 'light', '142 人极端目标'],
      ['/sandbox?v=1&civ=Ethiopians&age=4&prod=83:109:1,550:49:4,588:49:4,1018:82:2', 'dark', '347 人极端目标'],
    ] as const) {
      const scroll = await openVisibleSummary(page, openHash, hash, 360, 800, theme);
      await expect(page.locator('[data-testid="cbo-steady-allocation"]:visible').first()).toContainText('木材');
      await expectSteadyTextWithinScroll(scroll, `360px ${theme} ${label}`);
      await expectNoWrappedNums(page, '.cbo-steady-scroll:visible', `360px ${theme} ${label}数字单项不折行`);
    }
  });

  test.describe('求解异常与回放状态契约', () => {
    test.use({ allowConsoleErrors: true });

    test('cbo-solve-error 出现时 replay state 显式为 error 且正常重放恢复 ready', async ({ page, openHash }) => {
      test.setTimeout(90_000);
      let patched = false;
      await page.route('**/*', async (route) => {
        if (route.request().resourceType() !== 'script') {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        const injected = injectForcedPlannerError(await response.text());
        patched ||= injected.patched;
        await route.fulfill({ response, body: injected.body });
      });

      await openHash('/sandbox?v=1&civ=Franks&prod=83:109:1&forceSolveError=1', {
        ready: '[data-testid="cbo-solve-error"]',
        viewport: { width: 1280, height: 900 },
      });
      expect(patched, '测试应确实注入 planDraft 故障').toBe(true);
      await expect(page.getByTestId('cbo-solve-error')).toContainText('方案生成失败');
      await expect(page.locator('.cbo[data-sandbox-replay-state]')).toHaveAttribute('data-sandbox-replay-state', 'error');
      await expect(page.getByTestId('cbo-solve-error').getByRole('button', { name: '重试', exact: true })).toBeVisible();
      await expect(page.locator('#cbo-solve-error-edit')).toBeVisible();

      await openHash('/sandbox?v=1&civ=Franks&prod=83:109:1', { ready: '.cbo-result' });
      await expect(page.locator('.cbo[data-sandbox-replay-state]')).toHaveAttribute('data-sandbox-replay-state', 'ready');
      await expect(page.getByTestId('cbo-solve-error')).toHaveCount(0);
    });
  });

  test('唯一骑士目标降封建后移除并恢复产民，手选马厩保留且自动校正不抢焦点', async ({ page, openHash }) => {
    await openHash('/sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:0,38:101:2', {
      ready: '.cbo-result',
      viewport: { width: 1280, height: 900 },
    });

    await page.getByTestId('sbx-edit-config-btn').click();
    await expect(page.locator('.cbo-prod-row.is-tc [role="switch"]')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('达标后停产');

    const feudalRadio = page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: /封建时代/ });
    await feudalRadio.click();
    await expect(page.locator('.cbo-status-line')).toContainText('骑士不可由当前文明或目标时代在马厩训练，已从持续产兵中移除。');
    await expect(page.locator('.cbo-status-line')).toContainText('已恢复 1 座城镇中心产民，至少保留一条生产线。');
    await expect(page.locator('.cbo-prod-row.is-military')).toHaveCount(0);
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('城镇中心 · 村民');
    await expect(page.locator('.cbo-prod-row.is-tc')).toContainText('1');
    await expect(page.locator('.cbo-building-row', { hasText: '马厩' })).toContainText('2');
    await expect(page.locator('.cbo-goal-section')).toContainText('其他目标 0/3 · 产民另计');
    await expect(feudalRadio).toBeFocused();
    await page.getByTestId('sbx-return-plan-btn').click();
    await expect(page.getByTestId('cbo-stale-badge')).toBeVisible();
  });
});
