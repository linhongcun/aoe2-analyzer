import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

const THEMES = ['light', 'dark'] as const;

async function setupPage(page: Page, width: number, height: number, theme: 'light' | 'dark') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width, height });
  await page.addInitScript((t) => localStorage.setItem('aoe2-theme', t), theme);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return errors;
}

async function assertZeroOverflow(page: Page, label: string) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `${label}: scrollWidth=${scrollWidth} > innerWidth=${innerWidth}`).toBeLessThanOrEqual(innerWidth);
}

for (const theme of THEMES) {
  test(`#1780 罗马重型弩炮帝王满科（攻城技师）展示 6 +1.2 / 7.2 且 1280/390/360 零溢出 (${theme})`, async ({ page }) => {
    for (const vp of VIEWPORTS) {
      const errors = await setupPage(page, vp.width, vp.height, theme);

      // 1. 单位 PK 旧 5 段链接收口 4 段 + 展开 A 侧科技面板
      await page.goto('./#/duel?a=542.Romans.4.f.8&b=542.Khmer.4.f.&m=1');
      await expect(page.locator('#duel-res')).toBeVisible({ timeout: 15000 });
      expect(page.url()).not.toContain('542.Romans.4.f.8');
      await page.locator('#duel-a .duel-tech > summary').click();
      const bonusScroll = page.locator('#duel-a .sim-table-scroll').last();
      await expect(bonusScroll).toBeVisible();
      await expect(bonusScroll).toHaveAttribute('tabindex', '0');
      await expect(bonusScroll).toHaveAttribute('aria-label', 'A 方克制加成表');

      const buildingRow = page.locator('#duel-a .bonustab tr', { hasText: '所有建筑' });
      await expect(buildingRow).toBeVisible();
      const rowText = await buildingRow.innerText();
      expect(rowText).toContain('6');
      expect(rowText).toContain('+1.2');
      expect(rowText).toContain('7.2');
      expect(rowText).not.toMatch(/\.\d{3,}/);
      await assertZeroOverflow(page, `duel-expanded ${vp.width} ${theme}`);

      // A/B 侧双色分离校验
      const colors = await page.evaluate(() => ({
        aBadge: getComputedStyle(document.querySelector('#duel-a .civ-side-badge.is-a')!).color,
        bBadge: getComputedStyle(document.querySelector('#duel-b .civ-side-badge.is-b')!).color,
      }));
      expect(colors.aBadge).not.toBe(colors.bBadge);

      // 2. 单位内模拟工作区旧 /8 路径收口 + 格式化 + 零溢出
      await page.goto('./#/unit/542/Romans/4/47,377,883/8?tab=sim');
      await expect(page.locator('#sim .bonustab')).toBeVisible({ timeout: 15000 });
      const simRow = page.locator('#sim .bonustab tr', { hasText: '所有建筑' });
      await expect(simRow).toBeVisible();
      const simRowText = await simRow.innerText();
      expect(simRowText).toContain('6');
      expect(simRowText).toContain('+1.2');
      expect(simRowText).toContain('7.2');
      expect(simRowText).not.toMatch(/\.\d{3,}/);
      await assertZeroOverflow(page, `unit-sim-542 ${vp.width} ${theme}`);
      expect(errors).toEqual([]);
    }
  });
}

test('#1780 驻军回血 CalcDock 跳转、6px/4px 按钮几何、6 态胶囊与双列 HP 校验', async ({ page }) => {
  const errors = await setupPage(page, 360, 800, 'light');
  await page.goto('./#/garrison-healing');
  await expect(page.getByTestId('healing-result')).toBeVisible({ timeout: 15000 });

  // Kicker + 正常态语义胶囊（非 role="alert"）
  await expect(page.locator('header.tool-head .ds-kicker')).toHaveText('GARRISON HEALING');
  const pill = page.locator('.healing-status-pill');
  await expect(pill).toHaveText('静态驻军治疗 · 可计算');
  await expect(pill).not.toHaveAttribute('role', 'alert');

  // 360 宽下 CalcDock 出现「看结果」且满足 6px / 4px 契约，点击后聚焦 #healing-result-title
  const jump = page.locator('.calc-dock-jump');
  await expect(jump).toBeVisible();
  await expect(jump).toHaveCSS('border-radius', '6px');
  await expect(jump).toHaveCSS('gap', '4px');
  await jump.click();
  await expect(page.locator('#healing-result-title')).toBeFocused();

  // 360 宽下 HP 输入框保持双列同行并排且 0px 溢出
  const curBox = await page.getByLabel('当前 HP', { exact: true }).boundingBox();
  const tgtBox = await page.getByLabel('目标 HP', { exact: true }).boundingBox();
  expect(curBox && tgtBox).toBeTruthy();
  expect(Math.abs(curBox!.y - tgtBox!.y)).toBeLessThan(2);
  expect(tgtBox!.x).toBeGreaterThan(curBox!.x + curBox!.width - 1);
  await assertZeroOverflow(page, 'garrison-healing 360 light');
  expect(errors).toEqual([]);
});

test('#1780 五大工具页全 1280/390/360 零溢出、Kicker 与 1v1 净口径校验', async ({ page }) => {
  const routes = [
    { path: '/duel', ready: '#duel-res', kicker: 'COMBAT DUEL' },
    { path: '/duel?m=mix', ready: '[data-testid="mixed-duel"]', kicker: 'COMBAT DUEL' },
    { path: '/simulator', ready: '#simwork .simtab', kicker: 'TECH SIMULATOR' },
    { path: '/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3', ready: '#siege-result-title', kicker: 'SIEGE CALCULATOR' },
    { path: '/garrison-healing', ready: '#healing-result-title', kicker: 'GARRISON HEALING' },
    { path: '/compare?a=Franks&b=Britons', ready: '#compare-facts', kicker: 'CIV COMPARISON' },
  ] as const;

  for (const vp of VIEWPORTS) {
    const errors = await setupPage(page, vp.width, vp.height, vp.width === 390 ? 'dark' : 'light');
    for (const r of routes) {
      await page.goto(`./#${r.path}`);
      await expect(page.locator(r.ready).first()).toBeVisible({ timeout: 15000 });
      await expect(page.locator('.ds-kicker').first()).toHaveText(r.kicker);
      await assertZeroOverflow(page, `${r.path} ${vp.width}`);
      // 严守 #1771 / #1773：零退役 /team-bonuses 外链
      await expect(page.locator('a[href*="team-bonuses"]')).toHaveCount(0);
    }
    // 验证 #/siege 桌面端吸顶保留
    if (vp.width === 1280) {
      await page.goto('./#/siege?unit=1942&n=6&bldg=79&civ=Shu&armor=50&techs=47&bage=3');
      await expect(page.locator('#siege-result-title')).toBeVisible();
      await expect(page.locator('.siege-output')).toHaveCSS('position', 'sticky');
    }
    expect(errors).toEqual([]);
  }
});
