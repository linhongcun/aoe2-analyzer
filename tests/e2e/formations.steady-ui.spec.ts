/** 帝王稳态收敛、单批试算隔离、共享供给、哥特 210 / 玛雅补种 / 图皮双预览与冷开零圣物请求（issue 2621）。 */
import { expect, expectAxeClean, expectNoHorizontalOverflow, openHash as openHashOn, test, watchPageErrors } from './fixtures';

const DESKTOP = { width: 1280, height: 900 } as const;
const MOBILE_390 = { width: 390, height: 844 } as const;
const MOBILE_360 = { width: 360, height: 800 } as const;

test('帝王单一稳态首屏、独立单批试算、圣物更新零污染与三宽双主题零溢出', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const relicHits: string[] = [];
  page.on('request', (req) => { if (req.url().includes('/assets/relicIncome-')) relicHits.push(req.url()); });

  // 1. 冷开法兰克帝王：0 次 relicIncome 请求，单一稳态口径，无双轨冲突横幅，石料 0 亦展示，人力文案为人
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', { ready: '[data-testid="fm-steady-conclusion"]', viewport: DESKTOP, theme: 'light', waitFonts: true });
  expect(relicHits).toHaveLength(0);
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('帝王稳态 · 200 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('112');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('88 人口');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('4 座马厩、5 座靶场');
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('2 分 57 秒');
  await expect(page.getByTestId('fm-cost-status')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-input')).toHaveCount(0);
  await expect(page.getByTestId('fm-pop-auto')).toHaveCount(0);
  await expect(page.getByTestId('fm-steady-manual-note')).toHaveCount(0);
  await expect(page.getByTestId('fm-cost-panel')).toContainText('训练总费 · 整队 88 人口');
  await expect(page.getByTestId('fm-total-stone')).toHaveText('0');
  await expect(page.getByTestId('fm-steady-resources')).toContainText('1,347 / 分 · 45 人');
  await expect(page.getByTestId('fm-steady-resources')).not.toContainText('45 农');
  await expect(page.getByTestId('fm-trial-panel')).not.toHaveAttribute('open');
  await expectNoHorizontalOverflow(page, 'Franks 1280 light default');
  await expectAxeClean(page, 'Franks 1280 light default', { include: '[data-testid="formations-page"]' });

  // 2. 主动展开试算 -> 聚焦输入 -> 默认 30 人口（15+15，主区保持 88）
  await page.getByTestId('fm-trial-toggle').click();
  await expect(page.getByTestId('fm-trial-panel')).toHaveAttribute('open', '');
  await expect(page.getByTestId('fm-trial-input')).toBeFocused();
  await expect(page).toHaveURL(/[?&]n=30(?:&|$)/);
  await expect(page.getByTestId('fm-trial-unit-569')).toContainText('15 只');
  await expect(page.getByTestId('fm-trial-unit-6')).toContainText('15 只');
  await expect(page.getByTestId('fm-trial-food')).toHaveText('1,275');
  await expect(page.getByTestId('fm-trial-wood')).toHaveText('525');
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('1,125');
  await expect(page.getByTestId('fm-trial-stone')).toHaveText('0');
  await expect(page.getByTestId('fm-trial-scope-note')).toContainText(/上方 2 分 57 秒\s*仍对应稳态 88 人口整队。/);
  await expect(page.getByTestId('fm-trial-train-total')).toHaveAttribute('href', /units=569(?:%3A|:)15(?:%2C|,)6(?:%3A|:)15/);
  await expect(page.getByTestId('fm-trial-duel')).toHaveAttribute('href', /#\/duel\?/);
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('88 人口');
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('44 只');

  // 三宽双主题展开态零横溢 + Axe
  for (const vp of [DESKTOP, MOBILE_390, MOBILE_360] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize(vp);
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await expectNoHorizontalOverflow(page, `trial ${vp.width} ${theme}`);
      if (vp.width === 360 && theme === 'dark') {
        await expectAxeClean(page, 'trial 360 dark', { include: '[data-testid="fm-trial-panel"]' });
      }
    }
  }
  await page.setViewportSize(DESKTOP);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  // 3. 调整圣物 0 -> 2：仅主区刷新为 109/91，下方试算 30 仍 15+15 费用不变
  await page.getByTestId('fm-steady-supply-toggle').click();
  await page.getByTestId('fm-steady-relics-2').click();
  await expect(page.getByTestId('fm-steady-remaining')).toContainText('91 人口');
  await expect(page.getByTestId('fm-trial-unit-569')).toContainText('15 只');
  await expect(page.getByTestId('fm-trial-gold')).toHaveText('1,125');

  // 4. 展开明细核对资源人力均为 人
  await page.getByTestId('fm-details-toggle').click();
  await expect(page.getByTestId('fm-details-steady-resources')).toContainText('人');
  await expect(page.getByTestId('fm-details-steady-resources')).not.toContainText('农');
  await page.getByTestId('fm-details-toggle').click();

  // 5. 收起并清除试算 -> 清 URL n= 并回焦 summary
  await page.getByTestId('fm-trial-clear').click();
  await expect(page).not.toHaveURL(/[?&]n=/);
  await expect(page.getByTestId('fm-trial-panel')).not.toHaveAttribute('open');
  await expect(page.getByTestId('fm-trial-toggle')).toBeFocused();
});

test('坏链 n 展开恢复、默认示例展开具体化、同模式改 sv 不误清 n 与哥特/玛雅/图皮双预览', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. 裸默认示例主动展开试算 -> 先具体化完整 URL（无非法 ?n=30）
  await openHash('/formations', { ready: '[data-testid="fm-trial-toggle"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-trial-toggle').click();
  await expect(page).toHaveURL(/civ=Franks.*age=4.*route=franks-paladin-skirmisher.*n=30/);

  // 2. 非法 ?n=201 与 ?n=abc 自动展开并支持恢复
  for (const bad of ['201', 'abc']) {
    await openHash(`/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=${bad}`, { ready: '[data-testid="fm-trial-error"]', viewport: MOBILE_390, theme: 'light' });
    await expect(page.getByTestId('fm-trial-panel')).toHaveAttribute('open', '');
    await expect(page.getByTestId('fm-trial-empty')).toBeVisible();
    await expect(page.getByTestId('fm-trial-train-total')).toBeDisabled();
    await page.getByTestId('fm-trial-restore').click();
    await expect(page).toHaveURL(/[?&]n=30(?:&|$)/);
    await expect(page.getByTestId('fm-trial-input')).toBeFocused();
  }

  // 3. 哥特 210 人口上限 + sv=190 + 同模式改 sv 不误清 n
  await openHash('/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&unlock=16&sm=split&sv=190&n=30', { ready: '[data-testid="fm-steady-conclusion"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('帝王稳态 · 210 人口');
  await expect(page.getByTestId('fm-sc-popcap-bonus')).toContainText('含哥特帝王 +10 人口上限');
  await expect(page.getByTestId('fm-steady-split-compare').locator('tbody tr').nth(0)).toContainText(/已选目标\s*190\s*20\s*210/);
  await expect(page.getByTestId('fm-steady-split-compare').locator('tbody tr').nth(1)).toContainText(/实际人口\s*196\s*14\s*210/);
  await page.getByTestId('fm-steady-split-120').click();
  await expect(page).toHaveURL(/[?&]sv=120(?:&|$)/);
  await expect(page).toHaveURL(/[?&]n=30(?:&|$)/);

  // 4. 哥特零金暂停队列（201 实体）: 主区唯一 role="alert"，试算底行末句「本批不估算补齐时间。」
  await openHash('/formations?civ=Goths&age=4&route=goths-halberdier-skirmisher-zero-gold&sm=bldg&queue=359:12:0,6:87:1&n=30', { ready: '[data-testid="fm-steady-conclusion"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-conclusion')).toContainText('补齐在产兵种（不含暂停兵种）');
  await expect(page.getByTestId('fm-trial-scope-note')).toContainText('本批不估算补齐时间。');
  await expect(page.getByTestId('fm-duel-cap-note')).toHaveAttribute('role', 'alert');
  await expect(page.getByTestId('fm-duel-over-200-note')).not.toHaveAttribute('role', 'alert');
  expect(await page.locator('[role="alert"]').count()).toBe(1);

  // 5. 玛雅 ×1.15 农田补种解除禁用 + 契丹牧场补种闭环（issue 2627）
  await openHash('/formations?civ=Mayans&age=4&route=mayans-plumed-archer-halberdier', { ready: '[data-testid="fm-steady-reseed-toggle"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-reseed-toggle')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-reseed-toggle')).toContainText('632.5 粮/田');
  await page.getByTestId('fm-steady-reseed-toggle').click();
  await expect(page).toHaveURL(/reseed=1/);
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('99');
  await openHash('/formations?civ=Khitans&age=4', { ready: '[data-testid="fm-steady-reseed-toggle"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-steady-reseed-toggle')).toBeEnabled();
  await expect(page.getByTestId('fm-steady-reseed-toggle')).toContainText('计入牧场补种木耗闭环');
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('133');
  await page.getByTestId('fm-steady-reseed-toggle').click();
  await expect(page).toHaveURL(/reseed=1/);
  await expect(page.getByTestId('fm-steady-villagers')).toContainText('124');
  await page.getByTestId('fm-steady-reseed-details-link').click();
  await expect(page.getByTestId('fm-details-steady-reseed')).toContainText('110 木 / 1,035 食');
  await expect(page.locator('#fm-details-steady')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-details-body')).toBeHidden();
  await expect(page.getByTestId('fm-steady-reseed-details-link')).toBeFocused();
  await expect(page.getByTestId('fm-steady-reseed-details-link')).toBeInViewport();

  // 6. R2 P2-1: 图皮默认主 156 实体 + 试算 n=150（225 实体），双预览唯一 ID 与隔离 Escape
  await openHash('/formations?civ=Tupi&age=4&route=tupi-blackwood-halberdier&n=150', { ready: '[data-testid="fm-trial-duel-scale-200"]', viewport: MOBILE_360, theme: 'light' });
  await expect(page.locator('#fm-duel-scale-120')).toHaveCount(1);
  await expect(page.locator('#fm-trial-duel-scale-120')).toHaveCount(1);
  await expect(page.locator('#fm-trial-duel-scale-200')).toHaveCount(1);
  await expect(page.getByTestId('fm-steady-pop-diff')).toContainText('实编 156 只');
  await page.locator('#fm-duel-scale-120').click();
  await page.locator('#fm-trial-duel-scale-120').click();
  await expect(page.getByTestId('fm-duel-scale-preview')).toBeVisible();
  await expect(page.getByTestId('fm-trial-duel-scale-preview')).toBeVisible();
  await page.locator('#fm-trial-duel-scale-120').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-trial-duel-scale-preview')).toHaveCount(0);
  await expect(page.getByTestId('fm-duel-scale-preview')).toBeVisible();
  await expect(page.locator('#fm-trial-duel-scale-120')).toBeFocused();
});

test.describe('issue 2621: 圣物收益加载失败零泄漏与唯一告警', () => {
  test.use({ allowConsoleErrors: true });
  test('relics=2 断网不泄漏默认 70/35+35 报价、仅 1 次 role="alert" 且支持改用 0 件恢复', async ({ page, openHash }) => {
    await page.route('**/assets/relicIncome-*.js', (r) => r.abort());
    await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&relics=2', { ready: '[data-testid="fm-steady-relic-error"]', viewport: DESKTOP, theme: 'light' });
    await expect(page.getByTestId('fm-cost-panel')).toContainText('训练总费');
    await expect(page.getByTestId('fm-cost-panel')).not.toContainText('整队 70');
    await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);
    await expect(page.getByTestId('fm-roster-qty-569')).toHaveText('—');
    expect(await page.locator('[role="alert"]').count()).toBe(1);
    await page.getByTestId('fm-steady-supply-toggle').click();
    expect(await page.locator('[role="alert"]').count()).toBe(1);
    await page.getByTestId('fm-steady-relic-error').getByRole('button', { name: '改用 0 件圣物' }).click();
    await expect(page.getByTestId('fm-steady-conclusion')).toContainText('88 人口');
    expect(await page.locator('[role="alert"]').count()).toBe(0);
  });
});

test('issue 2621: 哥特未解锁试算禁用壳、印加候选近似常规档与跨页返回', async ({ page, browser, openHash }) => {
  // 哥特未解锁带 n=30：主区不泄漏 70，试算展开壳禁用
  await openHash('/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&n=30', { ready: '[data-testid="fm-trial-unlock-note"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-trial-panel')).toHaveAttribute('open', '');
  await expect(page.getByTestId('fm-roster-qty-761')).toHaveText('—');
  await expect(page.getByTestId('fm-total-prices')).toHaveCount(0);

  // 印加候选显示「候选路线 · 用金近似常规档」，点击低档切回正式路线
  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate', { ready: '[data-testid="fm-gold-candidate-note"]', viewport: MOBILE_360, theme: 'dark' });
  await expect(page.getByTestId('fm-gold-candidate-note')).toContainText('候选路线 · 用金近似常规档（独立于正式三档）');
  await expect(page.getByTestId('fm-gold-candidate-note')).toContainText('点选任一档位切回正式阵容。');
  await page.getByTestId('fm-gold-tick-low').click();
  await expect(page).toHaveURL(/route=incas-halberdier-slinger-zero-gold/);
  await expect(page.getByTestId('fm-gold-candidate-note')).toHaveCount(0);

  // 独立上下文核对三宽无控制台错误
  const baseOrigin = new URL(page.url()).origin + '/';
  const ctx = await browser.newContext({ viewport: MOBILE_390, baseURL: baseOrigin });
  try {
    const p = await ctx.newPage();
    const checkErrors = watchPageErrors(p);
    await openHashOn(p, '/formations?civ=Goths&age=4&route=goths-huskarl-halberdier&unlock=16', { ready: '[data-testid="fm-sc-popcap-bonus"]', theme: 'dark' });
    await expectNoHorizontalOverflow(p, 'Goths 390 dark');
    checkErrors();
  } finally {
    await ctx.close();
  }
});

test('issue 2621: 整串越界输入不截断（大商站 100 / 磨坊绵羊 250 / 试算 1000）与空格坏链拦截', async ({ page, openHash }) => {
  const replaceWhole = async (locator: ReturnType<typeof page.getByTestId>, text: string) => {
    await locator.click();
    await locator.selectText();
    await page.keyboard.insertText(text);
  };

  // P1-1 ① 葡萄牙大商站整串输入 100：保留 100、报错、不写 feit=10、禁用生产入口
  await openHash('/formations?civ=Portuguese&age=4&route=portuguese-arbalest-halberdier-bbc&unlock=47', {
    ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP, theme: 'light',
  });
  await page.getByTestId('fm-steady-supply-toggle').click();
  const feitInput = page.getByTestId('fm-steady-feit-input');
  await replaceWhole(feitInput, '100');
  await expect(feitInput).toHaveValue('100');
  await expect(feitInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page).not.toHaveURL(/feit=10(?:&|$)/);
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();
  await expect(page.locator('[role="alert"]').first()).toBeVisible();
  await page.locator('[role="alert"] button', { hasText: '恢复有效值' }).click();
  await expect(feitInput).toHaveValue('0');
  await expect(page.getByTestId('fm-action-production')).toBeEnabled();

  // P1-1 ② 瞿折罗磨坊绵羊整串输入 250：保留 250、不生成 msheep=25 且禁用生产入口
  await openHash('/formations?civ=Gurjaras&age=4', { ready: '[data-testid="fm-steady-supply-toggle"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-steady-supply-toggle').click();
  const sheepInput = page.getByTestId('fm-steady-msheep-input');
  await replaceWhole(sheepInput, '250');
  await expect(sheepInput).toHaveValue('250');
  await expect(sheepInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page).not.toHaveURL(/msheep=25(?:&|$)/);
  await expect(page.getByTestId('fm-action-production')).toBeDisabled();

  // P1-1 ③ 法兰克试算整串输入 1000：保留 1000、保留 URL n=30、撤下试算报价与禁用 PK
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&n=30', {
    ready: '[data-testid="fm-trial-input"]', viewport: DESKTOP, theme: 'light',
  });
  const trialInput = page.getByTestId('fm-trial-input');
  await replaceWhole(trialInput, '1000');
  await expect(trialInput).toHaveValue('1000');
  await expect(trialInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/[?&]n=30(?:&|$)/);
  await expect(page.getByTestId('fm-trial-prices')).toHaveCount(0);
  await expect(page.getByTestId('fm-trial-duel')).toBeDisabled();
  await expect(page.getByTestId('fm-trial-train-total')).toBeDisabled();

  // P2 空格包围的试算坏链 n=+30 / n=30%20：保留原值、设 aria-invalid 并展示一次错误与恢复
  for (const rawParam of ['n=+30', 'n=30%20']) {
    await openHash(`/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&${rawParam}`, {
      ready: '[data-testid="fm-trial-input"]', viewport: DESKTOP, theme: 'light',
    });
    await expect(trialInput).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('fm-trial-error')).toHaveCount(1);
    await expect(page.getByTestId('fm-trial-restore')).toHaveCount(1);
    await expect(page.getByTestId('fm-trial-prices')).toHaveCount(0);
    await expect(page.getByTestId('fm-trial-duel')).toBeDisabled();
  }
});

test('issue 2627: 主按钮三次 Enter 不误切补种、三入口可视回焦、牧场文案与数字不拆行、单兵无重复时代', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  const assertInViewport = async (locator: ReturnType<typeof page.getByTestId>, label: string) => {
    await expect(locator, label).toBeFocused();
    await expect(locator, label).toBeInViewport();
    const box = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, ih: window.innerHeight };
    });
    expect(box.top, `${label} top>=0`).toBeGreaterThanOrEqual(0);
    expect(box.bottom, `${label} bottom<=innerHeight`).toBeLessThanOrEqual(box.ih);
  };
  const assertNumNwSingleLine = async (container: ReturnType<typeof page.getByTestId>, requiredTokens: readonly string[], label: string) => {
    const result = await container.evaluate((root, tokens) => {
      const spans = [...root.querySelectorAll('.num.nw')];
      const wrapped: string[] = [];
      const foundTexts = spans.map((s) => (s.textContent ?? '').trim());
      for (const s of spans) {
        const txt = s.textContent ?? '';
        if (!txt.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(s);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        if (rects.length === 0) continue;
        const minTop = Math.min(...rects.map((r) => r.top));
        const maxTop = Math.max(...rects.map((r) => r.top));
        if (maxTop - minTop > 2) wrapped.push(`${txt} (${minTop.toFixed(1)}/${maxTop.toFixed(1)})`);
      }
      const missing = tokens.filter((t) => !foundTexts.some((ft) => ft.includes(t)));
      return { wrapped, missing };
    }, requiredTokens);
    expect(result.wrapped, `${label} wrapped .num.nw`).toEqual([]);
    expect(result.missing, `${label} missing .num.nw tokens`).toEqual([]);
  };

  // 1. 三组文明对主按钮 fm-details-toggle 连续三次 Enter：aria-expanded true -> false -> true 且 URL / reseed / 村民数不变
  const tripleEnterCases = [
    { hash: '/formations?civ=Khitans&age=4', vp: MOBILE_390, vils: '133' },
    { hash: '/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', vp: { width: 1280, height: 844 }, vils: '112' },
    { hash: '/formations?civ=Mayans&age=4', vp: { width: 360, height: 844 }, vils: '94' },
  ] as const;
  for (const c of tripleEnterCases) {
    await openHash(c.hash, { ready: '[data-testid="fm-details-toggle"]', viewport: c.vp, theme: 'light' });
    const toggle = page.getByTestId('fm-details-toggle');
    const reseedSwitch = page.getByTestId('fm-steady-reseed-toggle');
    const vils = page.getByTestId('fm-steady-villagers');
    await toggle.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await toggle.focus();
    const url0 = page.url();
    const reseed0 = await reseedSwitch.getAttribute('aria-checked');
    await expect(vils).toContainText(c.vils);

    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await assertInViewport(toggle, `${c.hash} collapse`);

    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(page.url()).toBe(url0);
    expect(await reseedSwitch.getAttribute('aria-checked')).toBe(reseed0);
    await expect(vils).toContainText(c.vils);
  }

  // 2. 契丹 360x840 开启补种：三入口（主按钮鼠标开+Esc、开关旁查看明细、结论查看明细）均回焦且在视口内；抽屉顶部用牧场名词
  await openHash('/formations?civ=Khitans&age=4&reseed=1', { ready: '[data-testid="fm-details-toggle"]', viewport: { width: 360, height: 840 }, theme: 'light' });
  const toggle = page.getByTestId('fm-details-toggle');
  await toggle.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await toggle.click();
  await expect(page.getByTestId('fm-details-body')).toBeVisible();
  const lead = page.locator('.fm-details-steady-lead');
  await expect(lead).toContainText('已计入牧场补种闭环');
  await expect(lead).not.toContainText('农田补种闭环');
  await page.locator('#fm-details-steady').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-details-body')).toBeHidden();
  await assertInViewport(toggle, 'main toggle Esc');

  const switchLink = page.getByTestId('fm-steady-reseed-details-link');
  await switchLink.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await switchLink.click();
  await expect(page.locator('#fm-details-steady')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-details-body')).toBeHidden();
  await assertInViewport(switchLink, 'switch details link Esc');

  const conclLink = page.locator('.fm-sc-detail-link:visible').first();
  await expect(conclLink).toBeVisible();
  await conclLink.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await conclLink.click();
  await expect(page.locator('#fm-details-steady')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('fm-details-body')).toBeHidden();
  await assertInViewport(conclLink, 'conclusion details link Esc');

  // 3. 契丹数字与单位不跨行（360 / 375 / 390 / 425）
  for (const w of [360, 375, 390, 425] as const) {
    await page.setViewportSize({ width: w, height: 844 });
    await openHash('/formations?civ=Khitans&age=4', { ready: '[data-testid="fm-steady-reseed-toggle"]', viewport: { width: w, height: 844 }, theme: 'light' });
    await assertNumNwSingleLine(page.getByTestId('fm-steady-reseed-toggle'), ['110 木', '1,035 食', '9 只'], `khitan off switch ${w}`);
    await assertNumNwSingleLine(page.getByTestId('fm-steady-reseed'), ['110 木', '1,035 食'], `khitan off conclusion ${w}`);

    await page.getByTestId('fm-steady-reseed-toggle').click();
    await expect(page).toHaveURL(/reseed=1/);
    await assertNumNwSingleLine(page.getByTestId('fm-steady-reseed-toggle'), ['110 木', '1,035 食', '9 只'], `khitan on switch ${w}`);
    await assertNumNwSingleLine(page.getByTestId('fm-steady-reseed'), ['124 名', '9 只', '110 木', '1,035 食'], `khitan on conclusion ${w}`);
  }

  // 4. 沙盘契丹帝王牧场卡 425px 与 360px 数字单位不跨行
  await openHash('/sandbox?civ=Khitans&age=4', { ready: '[data-testid="sbx-khitan-pasture-note"]', viewport: { width: 425, height: 844 }, theme: 'light' });
  await assertNumNwSingleLine(page.getByTestId('sbx-khitan-pasture-note'), ['110 木', '1,035 食', '100 食'], 'khitan sandbox 425');
  await page.setViewportSize({ width: 360, height: 844 });
  await assertNumNwSingleLine(page.getByTestId('sbx-khitan-pasture-note'), ['110 木', '1,035 食', '100 食'], 'khitan sandbox 360');

  // 5. 单兵 sustained preview 不重复「时代时代」
  await openHash('/unit/83/Franks/4/213,249', { ready: '[data-t="usp-basis"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('[data-t="usp-basis"]')).toContainText('帝王时代');
  await expect(page.locator('[data-t="usp-basis"]')).not.toContainText('时代时代');

  await openHash('/unit/38', { ready: '[data-t="usp-basis"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('[data-t="usp-basis"]')).toContainText('城堡时代');
  await expect(page.locator('[data-t="usp-basis"]')).not.toContainText('时代时代');
});
