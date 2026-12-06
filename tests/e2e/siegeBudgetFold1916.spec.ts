import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { pickCiv } from './helpers/civPicker';

const BENGALIS_SHARE = './#/siege?unit=1746&n=7&bldg=82&civ=Bengalis&techs=67%2C68%2C75%2C377%2C833&bage=3';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return errors;
}

async function expectSingleLine(locator: Locator, label: string) {
  const lines = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map((r) => Math.round(r.top))).size;
  });
  expect(lines, label).toBeLessThanOrEqual(1);
}

test.describe('攻城同预算对照窄屏默认折叠前 5 项与保显当前配置', () => {
  test('E1：390×844 裸路由默认折叠 5 张、高度 <= 2532、按钮无障碍属性与热区 >= 44、展开后 27 张均可载入', async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/siege');

    const section = page.getByTestId('siege-budget-compare');
    const cards = page.getByTestId('sbg-cards');
    const summary = page.getByTestId('sbg-fold-summary');
    const toggle = page.getByTestId('sbg-fold-toggle');

    await expect(cards).toBeVisible();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
    await expect(summary).toHaveText('共 27 项可拆方案，先列最快的 5 项。');
    await expect(toggle).toHaveText('展开全部 27 项');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-controls', 'sbg-card-list');
    await expect(page.locator('#sbg-card-list')).toHaveCount(1);

    const toggleBox = await toggle.boundingBox();
    expect(toggleBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const sectionBox = await section.boundingBox();
    expect(sectionBox?.height ?? 9999).toBeLessThanOrEqual(2532);

    await toggle.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await expect(cards.locator('[data-testid="sbg-card"] .sbg-card-apply')).toHaveCount(27);
    await expect(summary).toHaveText('已列出全部 27 项可拆方案。');
    await expect(toggle).toHaveText('收起至前 5 项');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(errors).toEqual([]);
  });

  for (const [width, height] of [
    [390, 844],
    [360, 800],
  ] as const) {
    test(`E2：孟加拉分享链接 @${width}×${height} 列表保留 #5 瞿折罗、底部附显 #6、展开后零重复`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.setViewportSize({ width, height });
      await page.goto(BENGALIS_SHARE);

      const section = page.getByTestId('siege-budget-compare');
      const cards = page.getByTestId('sbg-cards');
      const pinned = page.getByTestId('sbg-pinned');
      const toggle = page.getByTestId('sbg-fold-toggle');

      await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
      await expect(cards.locator('[data-testid="sbg-card"]').nth(4)).toHaveAttribute('data-rep-civ', 'Gurjaras');
      await expect(cards.locator('[data-testid="sbg-card"]').nth(4)).toContainText('瞿折罗');

      await expect(pinned).toBeVisible();
      await expect(pinned).toHaveAttribute('role', 'group');
      await expect(pinned).toHaveAttribute('aria-labelledby', 'sbg-pinned-label');
      await expect(page.locator('#sbg-pinned-label')).toHaveText('当前载入的方案 · 排在 #6');
      await expect(pinned.locator('[data-testid="sbg-card"]')).toHaveCount(1);
      const pinnedCard = pinned.locator('[data-testid="sbg-card"]');
      await expect(pinnedCard).toHaveAttribute('aria-current', 'true');
      await expect(pinnedCard).toHaveAttribute('data-rep-civ', 'Bengalis');
      await expect(pinnedCard).toContainText('#6');
      await expect(pinnedCard.locator('.sbg-card-apply')).toHaveText('当前主面板配置');

      if (width === 390) {
        const sectionBox = await section.boundingBox();
        expect(sectionBox?.height ?? 9999).toBeLessThanOrEqual(2600);
      }

      await toggle.click();
      await expect(pinned).toHaveCount(0);
      await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
      await expect(section.locator('[aria-current="true"]')).toHaveCount(1);
      const sixth = cards.locator('[data-testid="sbg-card"]').nth(5);
      await expect(sixth).toHaveAttribute('aria-current', 'true');
      await expect(sixth).toHaveAttribute('data-rep-civ', 'Bengalis');
      expect(errors).toEqual([]);
    });
  }

  test('E3：孟加拉配置依次切石墙 #12（并列提示）、守方拜占庭 #8、目标帝王 #7、预算 800 无附显、回 1600 恢复 #6', async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BENGALIS_SHARE);

    const section = page.getByTestId('siege-budget-compare');
    const pinned = page.getByTestId('sbg-pinned');
    const pinnedLabel = page.locator('#sbg-pinned-label');

    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #6');

    // 切石墙：附显 #12 且第 1–6 名同为 #1 触发跨界并列提示
    await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #12');
    await expect(pinned.locator('[data-testid="sbg-card"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('sbg-fold-summary')).toContainText('折叠部分还有并列 #1 的方案。');

    // 守方拜占庭：#8
    await pickCiv(page, '#siege-defender-civ', 'Byzantines');
    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #8');

    // 目标时代帝王：#7
    await page.getByTestId('siege-target-age').getByRole('button', { name: '帝王', exact: true }).click();
    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #7');

    // 回到原孟加拉分享链接测预算 1600 -> 800 -> 1600
    await page.goto(BENGALIS_SHARE);
    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #6');
    await section.getByRole('button', { name: '800', exact: true }).click();
    await expect(pinned).toHaveCount(0);
    await expect(section.locator('[aria-current="true"]')).toHaveCount(0);
    await section.getByRole('button', { name: '1600', exact: true }).click();
    await expect(pinnedLabel).toHaveText('当前载入的方案 · 排在 #6');
    await expect(pinned.locator('[data-testid="sbg-card"]')).toHaveAttribute('aria-current', 'true');
    expect(errors).toEqual([]);
  });

  test('E4 & E5：1200 资并列 #5 提示、200 资短榜与零可拆隔离次要分区、城堡时代 8 项不含未核实', async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });

    // E4：1200 资第 5、6 名同为 #5
    await page.goto('./#/siege?budget=1200');
    await expect(page.getByTestId('sbg-cards').locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.getByTestId('sbg-fold-summary')).toContainText('折叠部分还有并列 #5 的方案。');

    // E5：200 资短榜 2 项 + 25 条预算不足，无折叠摘要与按钮
    await page.goto(`${BENGALIS_SHARE}&budget=200`);
    await expect(page.getByTestId('sbg-cards').locator('[data-testid="sbg-card"]')).toHaveCount(2);
    await expect(page.getByTestId('sbg-fold-toggle')).toHaveCount(0);
    await expect(page.getByTestId('sbg-fold-summary')).toHaveCount(0);
    await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
    await expect(page.getByTestId('sbg-zone-insufficient').locator('li')).toHaveCount(25);

    // 叠加「仅看孟加拉」：0 项可拆、无卡片区与按钮、保留 2 条预算不足
    await page.getByTestId('sbg-only-civ').click();
    await expect(page.getByTestId('sbg-cards')).toHaveCount(0);
    await expect(page.getByTestId('sbg-fold-toggle')).toHaveCount(0);
    await expect(page.getByTestId('sbg-fold-summary')).toHaveCount(0);
    await expect(page.getByTestId('sbg-zone-insufficient').locator('li')).toHaveCount(2);

    // 关闭「仅看孟加拉」并切回 1600 资 + 城堡时代视图：展开全部 8 项，未核实 5 条不计入
    await page.getByTestId('sbg-only-civ').click();
    await page.getByTestId('siege-budget-compare').getByRole('button', { name: '1600', exact: true }).click();
    await page.getByTestId('sbg-era-view').getByRole('button', { name: '城堡时代', exact: true }).click();
    await expect(page.getByTestId('sbg-cards').locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.getByTestId('sbg-fold-toggle')).toHaveText('展开全部 8 项');
    await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
    await expect(page.getByTestId('sbg-zone-unverified').locator('li')).toHaveCount(5);
    expect(errors).toEqual([]);
  });

  test('E6：状态链、焦点与视口回位、复位与保持条件矩阵及 hash 隔离', async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/siege');

    const section = page.getByTestId('siege-budget-compare');
    const cards = page.getByTestId('sbg-cards');
    const toggle = page.getByTestId('sbg-fold-toggle');

    // 等待初始规范化完成后再验证展开不改 hash
    await expect(toggle).toBeVisible();
    await expect(page).toHaveURL(/#\/siege\?unit=1258&n=4&bldg=82$/);
    const hashBeforeExpand = new URL(page.url()).hash;
    await toggle.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    expect(new URL(page.url()).hash).toBe(hashBeforeExpand);

    // 第 6 张载入主面板：保持 27 张展开、焦点留在该按钮、状态播报
    const sixthBtn = cards.locator('[data-testid="sbg-card"]').nth(5).locator('.sbg-card-apply');
    await sixthBtn.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await expect(sixthBtn).toBeFocused();
    await expect(sixthBtn).toHaveText('当前主面板配置');
    await expect(page.getByTestId('sbg-status')).toContainText('已载入主面板：7 头攻城战象（孟加拉）。');

    // 收起：不改 hash、附显 #6、焦点在主按钮且在视口内
    const hashBeforeCollapse = new URL(page.url()).hash;
    await toggle.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.locator('#sbg-pinned-label')).toHaveText('当前载入的方案 · 排在 #6');
    expect(new URL(page.url()).hash).toBe(hashBeforeCollapse);
    await expect(toggle).toBeFocused();
    const inViewport = await toggle.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    expect(inViewport).toBe(true);

    // 改目标仍折叠且附显变 #12 -> 再展开零重复
    await page.getByLabel('目标建筑', { exact: true }).selectOption('117');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(page.locator('#sbg-pinned-label')).toHaveText('当前载入的方案 · 排在 #12');
    await toggle.click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
    await expect(section.locator('[aria-current="true"]')).toHaveCount(1);

    // 保持条件：主面板改数量、未开仅看文明时换攻方文明（瞿折罗可造攻城战象，保留同组合对照表）-> 保持 27 张
    await page.getByLabel('数量', { exact: true }).fill('6');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await pickCiv(page, '#siege-civ', 'Gurjaras');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);

    // 复位条件逐项校验（每项先展开到全榜再操作）
    const ensureExpanded = async () => {
      if ((await toggle.getAttribute('aria-expanded')) === 'false') {
        await toggle.click();
      }
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    };

    // 1. 预算档复位且回到原预算档不误自动展开
    await ensureExpanded();
    await section.getByRole('button', { name: '800', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await section.getByRole('button', { name: '1600', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);

    // 2. 时代视图复位
    await ensureExpanded();
    await page.getByTestId('sbg-era-view').getByRole('button', { name: '城堡时代', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await page
      .getByTestId('sbg-era-view')
      .getByRole('button', { name: /帝王主力/ })
      .click();

    // 3. 科技预设复位
    await ensureExpanded();
    await page.getByTestId('sbg-tech-preset').getByRole('button', { name: '无攻方科技', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await page.getByTestId('sbg-tech-preset').getByRole('button', { name: '满可用攻方科技', exact: true }).click();

    // 4. 仅免城堡复位
    await ensureExpanded();
    await page.getByTestId('sbg-castle-free').click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await page.getByTestId('sbg-castle-free').click();

    // 5. 上方「同组合对照」点行改目标建筑复位
    await ensureExpanded();
    await page.getByTestId('siege-compare').getByRole('button', { name: '城堡', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);

    // 6. 守方文明、目标时代与守方防御科技复位
    await ensureExpanded();
    await pickCiv(page, '#siege-defender-civ', 'Byzantines');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);

    await ensureExpanded();
    await page.getByTestId('siege-target-age').getByRole('button', { name: '帝王', exact: true }).click();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);

    await ensureExpanded();
    await page.getByTestId('siege-defender-techs').getByRole('checkbox', { name: /围墙/ }).check();
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);

    // 7. 740 -> 720 跨断点复位
    await ensureExpanded();
    await page.setViewportSize({ width: 740, height: 844 });
    await expect(page.getByTestId('sbg-table')).toBeVisible();
    await page.setViewportSize({ width: 720, height: 844 });
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(errors).toEqual([]);
  });

  for (const width of [721, 768, 1280] as const) {
    test(`E7：@${width}px 显示完整 27 行表格且不渲染折叠按钮、摘要或附显区`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(BENGALIS_SHARE);

      await expect(page.getByTestId('sbg-table')).toBeVisible();
      await expect(page.getByTestId('sbg-table').locator('[data-testid="sbg-row"]')).toHaveCount(27);
      await expect(page.getByTestId('sbg-cards')).toHaveCount(0);
      await expect(page.getByTestId('sbg-fold-toggle')).toHaveCount(0);
      await expect(page.getByTestId('sbg-fold-summary')).toHaveCount(0);
      await expect(page.getByTestId('sbg-pinned')).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  test('E8：键盘 Tab + Enter/Space 切换、卡片按钮区分化 aria-label 及 390/360 双主题零溢出不折行', async ({ page }) => {
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/siege');

    const cards = page.getByTestId('sbg-cards');
    const toggle = page.getByTestId('sbg-fold-toggle');

    const firstApply = cards.locator('[data-testid="sbg-card"]').first().locator('.sbg-card-apply');
    await expect(firstApply).toHaveAttribute('aria-label', /^载入主面板：#1 /);

    // 从第 5 张卡片按钮按 Tab 到达主按钮，分别以 Enter / Space 切换
    await cards.locator('[data-testid="sbg-card"]').nth(4).locator('.sbg-card-apply').focus();
    await page.keyboard.press('Tab');
    await expect(toggle).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(27);
    await expect(toggle).toBeFocused();

    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(cards.locator('[data-testid="sbg-card"]')).toHaveCount(5);
    await expect(toggle).toBeFocused();

    // 390 与 360 浅/深双主题附显态：零横向溢出、.num/.nw 严格单行、Axe 零违规
    for (const [width, height, theme] of [
      [390, 844, 'light'],
      [390, 844, 'dark'],
      [360, 800, 'light'],
      [360, 800, 'dark'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate((t) => {
        localStorage.setItem('aoe2-theme', t);
        document.documentElement.setAttribute('data-theme', t);
      }, theme);
      await page.goto(BENGALIS_SHARE);
      await expect(page.getByTestId('sbg-pinned')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width} ${theme} overflow`).toBe(true);

      const section = page.getByTestId('siege-budget-compare');
      for (const sel of ['.num:not(input)', '.nw'] as const) {
        const nodes = section.locator(`${sel}:visible`);
        const count = await nodes.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) await expectSingleLine(nodes.nth(i), `${width} ${theme} ${sel}[${i}]`);
      }

      const violations = (await new AxeBuilder({ page }).include('[data-testid="siege-budget-compare"]').withTags(['wcag2a', 'wcag2aa']).analyze()).violations;
      expect(violations, `${width} ${theme} axe`).toEqual([]);
    }

    expect(errors).toEqual([]);
  });
});
