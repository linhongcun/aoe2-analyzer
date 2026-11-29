import { expect, test, type Page } from '@playwright/test';

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function openHash(page: Page, hash: string, width: number, theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: 900 });
  if (!page.url().startsWith('http')) {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
  }
  await page.evaluate((t) => {
    window.localStorage.setItem('aoe2-theme', t);
    document.documentElement.setAttribute('data-theme', t);
  }, theme);
  await page.goto('about:blank');
  await page.goto(`./#${hash}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

async function openDetails(page: Page, selector: string) {
  const el = page.locator(selector);
  await expect(el).toBeVisible();
  if (!(await el.evaluate((node) => (node as HTMLDetailsElement).open))) {
    await el.locator('> summary').click();
  }
  return el;
}

async function checkOverflowAndNw(page: Page, scope: string, maxWidth: number) {
  const res = await page.evaluate(
    ({ sel, vw }) => {
      const root = document.querySelector(sel);
      if (!root) return { found: false, overflow: 999, wrapped: [] as string[] };
      const overflow = document.documentElement.scrollWidth - vw;
      const wrapped: string[] = [];
      for (const el of root.querySelectorAll('.nw, .num.nw')) {
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(el);
        const textRects: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          if (node.textContent && node.textContent.trim().length > 0) {
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (r.width > 0 && r.height > 0) textRects.push(r);
            }
          }
          node = walker.nextNode();
        }
        const tops = new Set(textRects.map((r) => Math.round(r.top / 4)));
        if (textRects.length > 0 && (style.whiteSpace !== 'nowrap' || tops.size > 1)) {
          wrapped.push((el.textContent ?? '').trim());
        }
      }
      return { found: true, overflow, wrapped };
    },
    { sel: scope, vw: maxWidth },
  );
  expect(res.found, `${scope} visible`).toBe(true);
  expect(res.overflow, `horizontal overflow at ${maxWidth}px`).toBeLessThanOrEqual(1);
  expect(res.wrapped, `.nw wrapped at ${maxWidth}px`).toEqual([]);
}

test('海战同型满额多弹丸主流程、4 发长船、高甲保底、未建模对照与模型口径', async ({ page }) => {
  test.setTimeout(60000);
  const errors = attachErrorGuard(page);

  // 1) 1280 浅色：2628 大帆船 vs 532 快速喷火船 10v10
  await openHash(page, '/duel?a=2628.Spanish.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10', 1280, 'light');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
  await expect(page.locator('[data-t="pk-proj-stat-b"]')).toHaveCount(0);
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 大帆船 获胜');
  // issue 1656：西班牙 532 快速喷火船帝王满科技自动纳入「虹吸管」（无燃烧弹），A 方 2628 大帆船零未建模
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled-item"][data-side="b"] .pk-unm-pill')).toHaveText(['充能远程攻击 · 虹吸管']);
  await expect(page.locator('[data-t="pk-unmodeled"]')).not.toContainText('燃烧弹');
  const bdGal = await openDetails(page, '[data-t="damage-breakdown"]');
  await expect(bdGal).toContainText('同型满额多弹丸单位按单发合计并执行最低 1 伤害保底后，再乘以每轮发数计为每击伤害。');
  const secA = bdGal.locator('section[aria-label="A 伤害拆解"]');
  await expect(secA.locator('[data-t="damage-proj-note-A"]')).toHaveText('以上为单发伤害明细；每轮发出 3 发同型满额弹丸，单发保底 1 伤害后再乘以发数。');
  await expect(secA.locator('[data-t="damage-multi-proj-A"]')).toHaveText('单发 6 × 3 发 ');
  await expect(secA.locator('[data-t="damage-total-A"]')).toHaveText('18');
  const secB = bdGal.locator('section[aria-label="B 伤害拆解"]');
  await expect(secB.locator('[data-t="damage-proj-note-B"]')).toHaveCount(0);
  await expect(secB.locator('[data-t="damage-multi-proj-B"]')).toHaveCount(0);
  await expect(secB.locator('[data-t="damage-total-B"]')).toHaveText('1');
  await expect(page.locator('#duel-model')).toContainText(
    '同型满额多弹丸单位按单发保底 1 伤害后再乘以每轮发数结算；含独立副弹丸、散射或溅射的多弹丸单位仍按单发主攻击估算并在结果区标注未计入。',
  );
  await checkOverflowAndNw(page, '#duel', 1280);

  // 2) 1280 深色：533 精锐维京长船 vs 442 大型战舰 10v10
  await openHash(page, '/duel?a=533.Vikings.4.f.&b=442.Spanish.4.f.&m=n&na=10&nb=10', 1280, 'dark');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×4');
  await expect(page.locator('[data-t="pk-proj-stat-b"]')).toHaveCount(0);
  await expect(page.locator('#duel-res h2.duel-win')).toContainText('A · 精锐维京长船 获胜');
  await expect(page.locator('[data-t="pk-unmodeled"]')).toHaveCount(0);
  const bdLong = await openDetails(page, '[data-t="damage-breakdown"]');
  const secALong = bdLong.locator('section[aria-label="A 伤害拆解"]');
  await expect(secALong.locator('[data-t="damage-proj-note-A"]')).toHaveText('以上为单发伤害明细；每轮发出 4 发同型满额弹丸，单发保底 1 伤害后再乘以发数。');
  await expect(secALong.locator('[data-t="damage-multi-proj-A"]')).toHaveText('单发 5 × 4 发 ');
  await expect(secALong.locator('[data-t="damage-total-A"]')).toHaveText('20');
  await checkOverflowAndNw(page, '#duel', 1280);

  // 3) 1280 浅色：高甲单发保底（2628 大帆船 vs 554 精锐条顿骑士 1v1）
  await openHash(page, '/duel?a=2628.Spanish.4.f.&b=554.Teutons.4.f.&m=1', 1280, 'light');
  const dmgRow = page.locator('#duel-res tr').filter({ has: page.getByText('每击伤害', { exact: true }) });
  await expect(dmgRow.locator('td').nth(1)).toHaveText('3');
  const bdArmor = await openDetails(page, '[data-t="damage-breakdown"]');
  const secAArmor = bdArmor.locator('section[aria-label="A 伤害拆解"]');
  await expect(secAArmor).toContainText('单发最低伤害补足：+1');
  await expect(secAArmor.locator('[data-t="damage-multi-proj-A"]')).toHaveText('单发 1 × 3 发 ');
  await expect(secAArmor.locator('[data-t="damage-total-A"]')).toHaveText('3');

  // 4) 未建模多弹丸对照态（559 精锐诸葛弩与 1750 楼船均无胶囊、保留琥珀告警）
  await openHash(page, '/duel?a=2628.Spanish.4.f.&b=559.Chinese.4.f.&m=1', 1280, 'light');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
  await expect(page.locator('[data-t="pk-proj-stat-b"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸']);

  await openHash(page, '/duel?a=1750.Dravidians.4.f.&b=442.Spanish.4.f.&m=1', 1280, 'light');
  await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveCount(0);
  await expect(page.locator('[data-t="pk-unmodeled"] .pk-unm-pill')).toHaveText(['多弹丸 / 副弹丸']);

  // 5) 混编完整规则第 6 条
  await openHash(page, '/duel?m=mix', 1280, 'light');
  await openDetails(page, 'aside.mix-rules details');
  await expect(page.locator('aside.mix-rules')).toContainText(
    '同型满额多弹丸单位按单发保底 1 伤害后再乘以每轮发数结算；含独立副弹丸、散射或溅射的多弹丸单位仍按单发主攻击估算。',
  );

  expect(errors).toEqual([]);
});

test('三宽（1280 / 390 / 360）× 双主题 0 溢出与 .num/.nw 0 折行', async ({ page }) => {
  test.setTimeout(60000);
  const errors = attachErrorGuard(page);

  for (const width of [1280, 390, 360] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash(page, '/duel?a=2628.Spanish.4.f.&b=532.Spanish.4.f.&m=n&na=10&nb=10', width, theme);
      await expect(page.locator('[data-t="pk-proj-stat-a"]')).toHaveText('每轮 ×3');
      await openDetails(page, '[data-t="damage-breakdown"]');
      await checkOverflowAndNw(page, '#duel', width);
    }
  }

  expect(errors).toEqual([]);
});
