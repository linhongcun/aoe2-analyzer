import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, expectTouchTargets, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

async function expectNoDuelLink(page: Parameters<typeof expectNoHorizontalOverflow>[0]) {
  await expect(page.locator('#fm-duel')).toBeDisabled();
  expect(await page.locator('#fm-duel').getAttribute('href')).toBeNull();
}

test('唯一选代入口：顶栏无旧时代控件、真切代播报重置且一次后退恢复', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&kind=rush&n=36&pick=6', {
    ready: '#formation-franks-paladin-skirmisher',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.getByTestId('formations-age-picker')).toHaveCount(0);
  await expect(page.locator('.formation-tri-age-path, [data-testid^="fm-tri-preview-"], .formation-age-badge')).toHaveCount(0);
  await expect(page.locator('[data-testid="fm-age-stepper"]')).toHaveCount(1);
  await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-current', 'step');
  for (const age of [2, 3, 4] as const) {
    const box = await page.getByTestId(`fm-tri-age-${age}`).boundingBox();
    expect(box?.width ?? 0, `时代 ${age} 宽`).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0, `时代 ${age} 高`).toBeGreaterThanOrEqual(44);
  }

  const before = new URL(page.url()).hash;
  await page.getByTestId('fm-tri-age-3').click();
  await expect(page).toHaveURL(/#\/formations\?civ=Franks&age=3$/);
  await expect(page.getByTestId('fm-switch-notice')).toHaveText('已切换到城堡时代。已重置路线、对手、调整、研究、人数和生产建筑。');
  await expect(page.getByTestId('fm-switch-notice')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('fm-tri-age-3')).toHaveAttribute('aria-current', 'step');
  await expectNoDuelLink(page);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(page.getByTestId('fm-tri-age-4')).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('[data-testid^="fm-tri-preview-"]')).toHaveCount(0);
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
});

test('唯一选档入口：整卡按钮无嵌套控件，静态情形诚实呈现且不伪造可比较档位', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav', {
    ready: '[data-testid="fm-tier-card-base"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  const cards = page.locator('[data-testid^="fm-tier-card-"]');
  await expect(cards).toHaveCount(3);
  for (const id of ['high', 'base', 'low'] as const) {
    const card = page.getByTestId(`fm-tier-card-${id}`);
    await expect(card).toBeVisible();
    expect(await card.evaluate((el) => el.tagName)).toBe('BUTTON');
    await expect(card).toHaveAttribute('aria-pressed', id === 'base' ? 'true' : 'false');
    await expect(card.locator('button, a, input')).toHaveCount(0);
    await expect(page.getByTestId(`fm-tier-gold-${id}`)).toContainText('金');
    await expect(page.getByTestId(`fm-tier-share-${id}`)).toContainText('用金占比');
  }
  await expect(page.getByTestId('fm-select-tier-low')).toHaveCount(0);

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/tier=low|roster=/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-base')).toHaveAttribute('aria-pressed', 'false');

  await openHash('/formations?civ=Incas&age=4&route=incas-halberdier-slinger-zero-gold', {
    ready: '[data-testid="fm-tier-card-base"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(cards).toHaveCount(1);
  const staticCard = page.getByTestId('fm-tier-card-base');
  expect(await staticCard.evaluate((el) => el.tagName)).toBe('ARTICLE');
  await expect(staticCard).not.toHaveAttribute('aria-pressed', /./);
  await expect(page.getByTestId('fm-tiers-reason')).toContainText('不花金');

  await openHash('/formations?civ=Muisca&age=4&route=muisca-arbalester-temple-champi', {
    ready: '[data-testid="fm-tier-card-base"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  expect(await page.getByTestId('fm-tier-card-base').evaluate((el) => el.tagName)).toBe('ARTICLE');
  await expect(page.getByTestId('fm-tiers-reason')).toContainText('换人不改变金耗');
});

test('成型费用只有核价出口，持续生产独立在行动区；核费明细关闭严格 0px', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
    ready: '[data-testid="fm-batch-cost-card"]',
    viewport: DESKTOP,
    theme: 'light',
  });

  await expect(page.getByTestId('fm-batch-cost-card').locator('[class*="sharebar"]')).toHaveCount(0);
  await expect(page.getByTestId('fm-batch-cost-card').locator('text=用金占比')).toHaveCount(0);
  const trainTotal = page.getByTestId('fm-train-total-link');
  await expect(trainTotal).toBeVisible();
  expect(await trainTotal.getAttribute('href')).toContain('mode=train-total');
  await expect(page.getByTestId('fm-production-confirm')).toBeVisible();
  expect(await page.locator('#fm-production-confirm').getAttribute('data-production-href')).toContain('rows=');

  await page.getByTestId('fm-total-input').fill('1');
  const copyButton = page.getByTestId('formation-copy-link');
  await expect(copyButton).toBeDisabled();
  const copyHintId = await copyButton.getAttribute('aria-describedby');
  expect(copyHintId).toBeTruthy();
  await expect(page.locator(`[id="${copyHintId}"]`)).toHaveText('当前存在冲突或越界参数，请先更正后再复制链接');
  await page.getByTestId('fm-fix-total').click();
  await expect(copyButton).toBeEnabled();

  const details = page.getByTestId('fm-batch-cost-details');
  const toggle = page.getByTestId('fm-batch-cost-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(details).toBeHidden();
  const closed = await details.evaluate((el) => ({ height: el.getBoundingClientRect().height, display: getComputedStyle(el).display }));
  expect(closed).toEqual({ height: 0, display: 'none' });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(details).toBeVisible();
  expect((await details.boundingBox())?.height ?? 0).toBeGreaterThan(44);
  await toggle.click();
  await expect(details).toBeHidden();
  expect(await details.evaluate((el) => el.getBoundingClientRect().height)).toBe(0);
});

test('PK 提示单处呈现、未知敌情禁用且无空对手链接，巨投排除只写一次', async ({ page, openHash }) => {
  await openHash('/formations?civ=Franks&age=4', { ready: '#formation-franks-paladin-skirmisher', viewport: DESKTOP, theme: 'light' });
  await expectNoDuelLink(page);
  await expect(page.getByTestId('fm-empty-duel-hint')).toHaveText('尚未确认对手主力，请先填写敌情。');
  await expect(page.getByText('尚未确认对手主力，请先填写敌情。')).toHaveCount(1);

  await openHash('/formations?civ=Saxons&route=saxons-retainer-tower&kind=rush&eg=1', {
    ready: '#fm-duel',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveCount(1);
  await expect(page.getByTestId('fm-trebuchet-note')).toHaveText('原队 30 名，巨型投石机 15 名不支持 PK。只送 15 名野战单位，不补足。核费与生产仍保留巨投。');
  await expect(page.getByText(/巨型投石机 15 名不支持 PK/)).toHaveCount(1);
  const href = await page.locator('#fm-duel').getAttribute('href');
  expect(href).toBeTruthy();
  expect(decodeURIComponent(href!)).not.toContain('"uid":"331"');
});

test('敌情类别不预填具体主力，差量提案内联且研究依据只有一处', async ({ page, openHash }) => {
  await openHash('/formations?civ=Britons&age=2', { ready: '#formation-britons-archer-progression', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-quick-kind-rush').click();
  await expect(page).toHaveURL(/kind=rush/);
  await expect(page.getByTestId('fm-enemy-summary')).toContainText('仅知大类');
  await expect(page.getByTestId('fm-enemy-summary')).not.toContainText('法兰克');
  await expectNoDuelLink(page);
  await expect(page.getByTestId('fm-advice-diff')).toBeVisible();
  await expect(page.getByTestId('fm-advice-diff').locator('.fm-diff-chip')).toHaveCount(1);
  await expect(page.getByTestId('fm-use-example')).toBeVisible();

  await expect(page.locator('[data-testid="formation-readiness"]')).toHaveCount(1);
  await expect(page.getByTestId('fm-cost-notes-toggle')).toHaveAttribute('aria-controls', /cost-notes/);
  await page.getByTestId('fm-cost-notes-toggle').click();
  await expect(page.getByTestId('fm-cost-notes-body')).toBeVisible();
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('各训一批');
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('满产每分钟');
  await expect(page.getByTestId('fm-cost-notes-body')).toContainText('克制关系与实算按当前内置战斗模型估算');
  await expect(page.getByTestId('fm-cost-notes-body').getByRole('link', { name: '查看科技树', exact: true })).toBeVisible();
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
});

test('双宽双主题响应式显著压缩、零横溢零折行、44×44 热区与 WCAG 2.1 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const viewport of [DESKTOP, MOBILE, { width: 360, height: 800 }, { width: 901, height: 900 }] as const) {
    for (const theme of ['light', 'dark'] as const) {
      await openHash('/formations?civ=Franks&age=4&route=franks-paladin-skirmisher', {
        ready: '#formation-franks-paladin-skirmisher',
        viewport,
        theme,
        waitFonts: true,
      });
      await applyTheme(page, theme);
      const label = `${viewport.width}px ${theme}`;
      await expectNoHorizontalOverflow(page, `${label} 无横溢`);
      await expectNoWrappedNums(page, '[data-testid="formations-page"]', `${label} 数字不折行`);
      await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
      if (viewport.width === 390) {
        const tabStrip = page.locator('[role="tablist"]');
        const tabMetrics = await tabStrip.evaluate((el) => ({
          clientWidth: el.clientWidth,
          scrollWidth: el.scrollWidth,
          tops: [...new Set([...el.querySelectorAll('[role="tab"]')].map((tab) => Math.round(tab.getBoundingClientRect().top)))],
        }));
        expect(tabMetrics.tops, `${label} 路线页签保持单行`).toHaveLength(1);
        expect(tabMetrics.scrollWidth, `${label} 路线页签条内局部横滚`).toBeGreaterThan(tabMetrics.clientWidth);
      }
      await expectAxeClean(page, { include: '[data-testid="formations-page"]', tags: [...AXE_TAGS], label: `${label} Axe` });
      await expectTouchTargets(page, '[data-testid="formations-page"]', `${label} 44×44 热区`);
      const height = await page.evaluate(() => document.body.scrollHeight);
      if (viewport.width >= 901) expect(height, `${label} 桌面高度显著缩短`).toBeLessThan(1900);
      else expect(height, `${label} 移动高度显著缩短`).toBeLessThan(3300);
    }
  }
});
