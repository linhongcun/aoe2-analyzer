import AxeBuilder from '@axe-core/playwright';
import { expect, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

const RESULT_HASH = '/sandbox?v=1&civ=Franks&age=3&bld=101:2&prod=83:109:1,38:101:2';
const EXPECTED_SHARE_QUERY = 'v=1&civ=Franks&bld=101%3A2&prod=83%3A109%3A1%2C38%3A101%3A2';
const EXPECTED_DUEL_HASH = '#/duel?m=n&a=38.Franks.3.&b=38.Franks.3.39-67-68-81-82&na=6&nb=6';
const MATRIX_WIDTHS = [360, 390, 720, 721, 900, 901, 1100, 1101, 1280, 1440] as const;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

function baseHref(page: Page): string {
  return new URL('./', page.url()).href;
}

function hexToRgb(color: string): string {
  const hex = color.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return color.trim();
  const n = Number.parseInt(hex, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

async function expectTokenColor(page: Page, selector: string, property: string, token: string, label: string): Promise<void> {
  const [rawToken, actual] = await Promise.all([
    page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), token),
    page.locator(selector).first().evaluate((el, prop) => getComputedStyle(el).getPropertyValue(prop), property),
  ]);
  expect(actual, label).toBe(hexToRgb(rawToken));
}

async function expectCommonTouchTargets(page: Page, label: string): Promise<void> {
  const bad = await page.locator('#builds button, #builds summary, #builds [role="radio"]').evaluateAll((els) =>
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) return false;
        return rect.width < 43.5 || rect.height < 43.5;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return `${(el.textContent ?? '').trim().slice(0, 40)} ${Math.round(rect.width)}x${Math.round(rect.height)}`;
      })
      .slice(0, 12),
  );
  expect(bad, label).toEqual([]);
}

function isKnownLabelMismatch(target: string): boolean {
  return target === '#bociv' || target.includes('.tl-step');
}

async function expectSandboxAxeOnlyKnown(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).include('#builds').withTags(AXE_TAGS).analyze();
  const unexpected: { id: string; target: string }[] = [];
  for (const violation of result.violations) {
    for (const node of violation.nodes) {
      const target = node.target.join(' ');
      if (!(violation.id === 'label-content-name-mismatch' && isKnownLabelMismatch(target))) {
        unexpected.push({ id: violation.id, target });
      }
    }
  }
  expect(unexpected, `${label}：除现网 CivPicker 与既有步骤行外不应新增 Axe 违规`).toEqual([]);
}

async function expectResponsivePass(page: Page, ready: string, label: string): Promise<void> {
  for (const width of MATRIX_WIDTHS) {
    await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
    await expect(page.locator(ready).first()).toBeVisible();
    await expectNoHorizontalOverflow(page, `${label} ${width}px 无横向溢出`);
    await expectNoWrappedNums(page, '#builds', `${label} ${width}px 数字与单位不折行`);
    await expectCommonTouchTargets(page, `${label} ${width}px 常用触控目标至少 44×44`);
    await expectSandboxAxeOnlyKnown(page, `${label} ${width}px`);
  }
}

test('D2-1 页头、环境条、三步配置卡与落地分民 Bento 卡完成态', async ({ page, openHash }) => {
  await openHash('/sandbox', { ready: '[data-testid="cbo-adv-toggle"]', viewport: { width: 1280, height: 900 }, waitFonts: true });

  const h1 = page.locator('#builds h1');
  await expect(h1).toHaveText('沙盘');
  await expect(h1).toHaveCSS('font-size', '48px');
  await expect(page.locator('#builds .ds-kicker')).toHaveCount(0);
  await expect(page.locator('#builds')).toContainText('选好文明与地图，按目标自由推演开局流程与经济曲线。');
  await expect(page.locator('#builds')).not.toContainText('SANDBOX · DE');

  const stepNos = page.locator('.cbo-step-no');
  await expect(stepNos).toHaveText(['1', '2', '3']);
  await expect(stepNos.nth(0)).toHaveAttribute('aria-hidden', 'true');
  await expect(stepNos.nth(0)).toHaveCSS('width', '28px');
  await expect(stepNos.nth(0)).toHaveCSS('height', '28px');
  await expect(page.locator('#cbo-age-title')).toHaveText('目标时代');
  await expect(page.locator('#cbo-prod-title')).toHaveText('持续产兵');
  await expect(page.locator('#cbo-buildings-title')).toHaveText('关键落地建筑');
  await expect(page.locator('.cbo-card-head .ic')).toHaveCount(0);

  await page.setViewportSize({ width: 1440, height: 900 });
  const civTrigger = page.locator('.sbx-env-civ-picker .cp-trigger');
  const triggerBox = await civTrigger.boundingBox();
  expect(triggerBox?.width).toBe(320);
  expect(triggerBox?.height).toBe(44);
  await expect(page.locator('.sbx-env-civ-picker .cp-name')).toHaveCSS('white-space', 'nowrap');

  await expectTokenColor(page, '.cbo-steady', 'background-color', '--color-bento-dark', '落地分民参考卡使用深 Bento 令牌');
  await expect(page.locator('.cbo-steady')).toHaveCSS('position', 'sticky');
  const generateBox = await page.locator('.cbo-generate').boundingBox();
  expect(generateBox?.height).toBe(52);
  await expect(page.locator('.cbo-generate')).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(h1).toHaveCSS('font-size', '30px');
  await expect(stepNos.nth(0)).toHaveCSS('width', '24px');
  await expect(page.locator('.cbo-generate')).toHaveCSS('height', '48px');
  await expect(page.locator('.sbx-env-civ-picker .cp-name')).toHaveCSS('white-space', 'nowrap');
  await expectNoHorizontalOverflow(page, '390px 表单无横向溢出');
});

test('D2-2 结果总览带三时代、成功态、键盘步骤与完整复制/PK URL', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 1280, height: 900 }, waitFonts: true });

  await expect(page.locator('.cbo-result-head h3')).toHaveText('法兰克 · 城堡自定义开局');
  await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('实算可行');
  await expect(page.locator('.cbo-summary-grid section').nth(0).locator('h4')).toHaveText('到达城堡');
  await expectTokenColor(page, '.cbo-result-head', 'background-color', '--color-bento-dark', '成功态结果总览带为深色令牌底');
  await expectTokenColor(page, '#cbo-result-heading', 'color', '--color-bento-dark-text', '成功态结果标题为深色带白字');

  const expectedShare = `${baseHref(page)}#/sandbox?${EXPECTED_SHARE_QUERY}`;
  await page.locator('.cbo-result-head .cbo-copy').click();
  await expect(page.locator('.cbo-share-status')).toHaveText('链接已复制');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()), '复制链接必须与现网 canonical URL 逐字一致').toBe(expectedShare);

  const badStep = page.locator('.tl-steps li.is-bad .tl-step').first();
  await badStep.focus();
  await page.keyboard.press('Enter');
  await expect(badStep).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(badStep).toHaveAttribute('aria-expanded', 'false');

  await page.getByTestId('cbo-steady-duel-btn').click();
  const goDuel = page.getByTestId('sde-go-duel');
  await expect(goDuel).toBeEnabled();
  await expect(goDuel).toHaveAttribute('href', EXPECTED_DUEL_HASH);
  await goDuel.click();
  await expect(page).toHaveURL(`${baseHref(page)}${EXPECTED_DUEL_HASH}`);

  const ages = [
    { hash: '/sandbox?v=1&civ=Franks&age=2&bld=101:2&prod=83:109:1,38:101:2', title: '法兰克 · 封建自定义开局', first: '到达封建' },
    { hash: '/sandbox?v=1&civ=Franks&age=4&bld=101:2&prod=83:109:1,38:101:2', title: '法兰克 · 帝王自定义开局', first: '到达帝王' },
  ] as const;
  for (const item of ages) {
    await openHash(item.hash, { ready: '.cbo-result-head', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('.cbo-result-head h3')).toHaveText(item.title);
    await expect(page.locator('.cbo-summary-grid section').nth(0).locator('h4')).toHaveText(item.first);
    await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('实算可行');
  }
});

test('D2-3 未通过门槛与过期态共用深色总览带，390px 固定条不越界', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/sandbox?v=1&age=2&bld=101:2&prod=83:109:1,448:101:2&ov=fv:14', {
    ready: '.cbo-banner.is-alert',
    viewport: { width: 1280, height: 900 },
  });
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.locator('.cbo-result-head .cbo-status')).toHaveText('未通过可行性门槛');
  await expectTokenColor(page, '.cbo-result-head', 'background-color', '--color-bento-dark', '未通过门槛结果总览带仍为深色令牌底');
  await expect(page.locator('.cbo-banner.is-alert li')).toHaveCount(5);
  await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();

  await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 390, height: 844 } });
  await page.locator('.cbo-age-seg .agep-radio').nth(2).click();
  await expect(page.locator('.cbo-result')).toHaveClass(/is-stale/);
  await expect(page.getByTestId('cbo-stale-badge')).toHaveText('方案已过期');
  await expect(page.getByTestId('cbo-stale-banner')).toBeVisible();
  await expectTokenColor(page, '.cbo-result', 'border-top-color', '--color-warn', '过期结果卡保留警示色外框');
  await expectTokenColor(page, '.cbo-result-head', 'border-bottom-color', '--color-warn', '过期总览带底部警示线使用警示令牌');
  await expect(page.locator('.cbo-result-head')).toHaveCSS('border-bottom-width', '3px');
  await expect(page.locator('.cbo-result-head .cbo-copy')).toBeDisabled();
  await expect(page.getByTestId('cbo-steady-duel-btn')).toBeDisabled();

  const staleBar = page.getByTestId('cbo-mobile-stale-bar');
  await expect(staleBar).toBeVisible();
  await expect(staleBar).toHaveCSS('position', 'fixed');
  const barBox = await staleBar.boundingBox();
  expect(barBox).not.toBeNull();
  expect(barBox!.x).toBeGreaterThanOrEqual(0);
  expect(barBox!.x + barBox!.width).toBeLessThanOrEqual(390);
  expect(Math.abs(barBox!.y + barBox!.height - 844)).toBeLessThanOrEqual(1);
  await expectNoHorizontalOverflow(page, '390px 过期态无横向溢出');
});

test.describe('D2-4 加载失败边界', () => {
  test.use({ allowConsoleErrors: true });

  test('逐字文案与 390px 不换行重试胶囊', async ({ page, openHash }) => {
    await page.route(/CustomBuildPlanner-.*\.js/, (route) => route.abort());
    await openHash('/sandbox', { ready: '.cbo-load-error', viewport: { width: 390, height: 844 } });
    await expect(page.locator('.cbo-load-error span')).toHaveText('自定义开局规划器加载失败，请检查网络后重试。');
    const retry = page.locator('.cbo-load-error button');
    await expect(retry).toHaveText('重试');
    await expect(retry).toHaveCSS('white-space', 'nowrap');
    const retryBox = await retry.boundingBox();
    expect(retryBox!.height).toBeGreaterThanOrEqual(44);
    expect(retryBox!.x + retryBox!.width).toBeLessThanOrEqual(390);
    await expectNoHorizontalOverflow(page, '390px 加载失败无横向溢出');
  });
});

test('D2-5 十档断点浅深表单与结果：零横溢、数字单行、44px 触控与 Axe', async ({ page, openHash }) => {
  test.setTimeout(300_000);
  for (const theme of ['light', 'dark'] as const) {
    await openHash('/sandbox', { ready: '[data-testid="cbo-adv-toggle"]', viewport: { width: 360, height: 844 }, theme, waitFonts: true });
    await expectResponsivePass(page, '[data-testid="cbo-adv-toggle"]', `${theme} 表单`);
    await openHash(RESULT_HASH, { ready: '.cbo-result-head', viewport: { width: 360, height: 844 }, theme });
    await expectResponsivePass(page, '.cbo-result-head', `${theme} 结果`);
  }
});
