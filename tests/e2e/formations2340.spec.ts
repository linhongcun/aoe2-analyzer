import type { Page } from '@playwright/test';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test } from './fixtures';

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };
const WEI_ENEMY = 'ec=Franks&ea=4&enemy=569&partner=none';

function escapedHashRegExp(hash: string): RegExp {
  return new RegExp(hash.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

async function expectNoTierNavigation(page: Page, hash: string): Promise<void> {
  await expect(page).toHaveURL(escapedHashRegExp(hash));
}

test('魏帝王三档双向切换、保留敌情、稳焦与同面板连续挂载', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copiedFormation2340', { configurable: true, value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (value: string) => {
          copied.push(value);
          return Promise.resolve();
        },
      },
    });
  });
  await openHash(`/formations?civ=Wei&age=4&${WEI_ENEMY}`, { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('20 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('10 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,050 金');
  await expect(page.getByTestId('fm-tier-gold-delta-balanced')).toContainText('较当前 −1,075 金');
  await expect(page.getByTestId('fm-tier-gold-delta-low')).toContainText('较当前 −2,050 金');
  await page.evaluate(() => {
    (window as unknown as { __fmTierPanel?: Element | null }).__fmTierPanel = document.querySelector('[data-testid="fm-gold-tiers-panel"]');
  });

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=wei-hussar-elite-skirmisher/);
  await expect(page).toHaveURL(/ec=Franks&ea=4&enemy=569&partner=none/);
  await expect(page.getByTestId('fm-tier-card-low')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-441')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('已保留对手主力，建议已更新。');
  expect(
    await page.evaluate(
      () => document.querySelector('[data-testid="fm-gold-tiers-panel"]') === (window as unknown as { __fmTierPanel?: Element | null }).__fmTierPanel,
    ),
  ).toBe(true);

  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fm-tier-card-low')).toBeFocused();
  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=wei-heavy-cavalry-elite-skirmisher/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('975 金');
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');

  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=wei-heavy-cavalry-heavy-scorpion/);
  await expect(page.getByTestId('fm-tier-card-high')).toBeFocused({ timeout: 10_000 });
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,050 金');

  await page.getByTestId('fm-tier-card-low').evaluate((el) => {
    el.click();
    el.click();
  });
  await expect(page).toHaveURL(/route=wei-hussar-elite-skirmisher/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
  await page.getByTestId('formation-copy-link').click();
  const copied = await page.evaluate(() => (window as unknown as { __copiedFormation2340: string[] }).__copiedFormation2340);
  expect(copied.at(-1)).toContain('route=wei-hussar-elite-skirmisher');
  expect(copied.at(-1)).not.toMatch(/[?&](?:k|tier|roster)=/);

  await openHash('/formations?civ=Wei&age=4&n=200', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-total-input')).toHaveValue('200');
  await expect(page.getByTestId('fm-roster-qty-1946')).toContainText('133 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('67 名');
});

test('法兰克 pick 精确为 531；亚美尼亚切档保留敌情与人数且清理临时态', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash(`/formations?civ=Franks&age=4&route=franks-paladin-skirmisher&${WEI_ENEMY}`, {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&pick=531&ec=Franks/);
  await expect(page).not.toHaveURL(/pick=1(?:&|$)/);
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('游侠＋精锐掷斧兵');
  await expect(page.getByTestId('fm-roster-qty-569')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-531')).toContainText('15 名');
  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=franks-paladin-skirmisher&ec=Franks/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('游侠＋精锐掷矛手');

  await openHash('/formations?civ=Franks&age=4&route=franks-heavy-mounted-crossbow-light-cav', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('重装骑马弩＋轻骑');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toContainText('游侠＋精锐掷矛手');
  await openHash('/formations?civ=Franks&age=4&route=franks-throwing-axeman-light-cav', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('精锐掷斧＋轻骑');

  await openHash('/formations?civ=Armenians&age=4&route=armenians-composite-bowman-infantry&ec=Japanese&ea=4&enemy=567.492&partner=known&n=36', {
    ready: '[data-testid="fm-adopt-proposal"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await page.getByTestId('fm-adopt-proposal').click();
  await expect(page).toHaveURL(/act=1802\.567/);
  await page.getByTestId('fm-toggle-declared-tech').click();
  await expect(page).toHaveURL(/tech=921/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=armenians-composite-bowman-infantry&pick=567&ec=Japanese/);
  await expect(page).toHaveURL(/n=36/);
  await expect(page).not.toHaveURL(/act=|tech=/);
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('已保留对手主力，建议已更新。');
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('已清除上条路线的临时设置。');
  await expect(page.getByTestId('fm-roster-qty-1802')).toContainText('18 名');
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('18 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=armenians-composite-bowman-infantry&ec=Japanese/);
  await expect(page).not.toHaveURL(/act=|tech=|pick=/);
  await expect(page.getByTestId('fm-roster-qty-1802')).toContainText('18 名');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('18 名');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
});

test('中国三档全齐切换且均衡三条正式路线不回跳首条', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash('/formations?civ=Chinese&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('精锐诸葛弩＋轻骑兵＋巨型投石机');
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('重装骑士＋精锐诸葛弩＋巨型投石机');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('长戟兵＋精锐掷矛手');

  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=china-cavalier-chu-ko-nu/);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-283')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-559')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-331')).toContainText('2 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,940 金');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=china-halberdier-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=china-chu-ko-nu/);
  await page.locator('#formation-tab-china-fire-lancer-tower').click();
  await expect(page).toHaveURL(/route=china-fire-lancer-tower/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('前线大型箭塔＋驻扎精锐火矛兵＋轻型骑兵＋巨投');
  await expect(page.getByTestId('fm-tier-card-balanced')).not.toContainText('精锐诸葛弩＋轻骑兵＋巨型投石机');

  await page.locator('#formation-tab-china-arbalest-zero-castle').click();
  await expect(page).toHaveURL(/route=china-arbalest-zero-castle/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('劲弩手＋轻型骑兵');

  const before = new URL(page.url()).hash;
  await page.getByTestId('fm-tier-card-balanced').click();
  await expectNoTierNavigation(page, before);
  await expect(page).toHaveURL(/route=china-arbalest-zero-castle/);
});

test('土耳其 natural-gap 与未收录档禁用但可聚焦，点击触屏键盘与程序化触发均被拦截', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash('/formations?civ=Turks&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  const low = page.getByTestId('fm-tier-card-low');
  await expect(low).toContainText('天然缺档');
  await expect(low).toContainText('缺长枪兵、长戟兵和精锐掷矛手。断金后仅剩翼骑兵袭扰，难以组成正面免金阵容。');
  await expect(low).toHaveAttribute('aria-disabled', 'true');
  expect(await low.evaluate((el) => el instanceof HTMLButtonElement && el.disabled)).toBe(false);

  const turksHash = new URL(page.url()).hash;
  await low.click({ force: true });
  await expectNoTierNavigation(page, turksHash);
  await low.focus();
  await expect(low).toBeFocused();
  await page.keyboard.press('Enter');
  await expectNoTierNavigation(page, turksHash);
  await page.keyboard.press('Space');
  await expectNoTierNavigation(page, turksHash);
  await low.evaluate((el) => el.click());
  await expectNoTierNavigation(page, turksHash);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');

  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'dark',
  });
  const notCurated = page.getByTestId('fm-tier-card-high');
  await expect(notCurated).toContainText('暂未收录');
  await expect(notCurated).toContainText('该档位阵容暂未收录');
  await expect(notCurated).toHaveAttribute('aria-disabled', 'true');
  const byzantinesHash = new URL(page.url()).hash;
  await notCurated.click({ force: true });
  await expectNoTierNavigation(page, byzantinesHash);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
});

test('候选路线零高亮、切回正式路线与 n 低于新下限回退默认 30', async ({ page, openHash }) => {
  test.setTimeout(150_000);
  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate&ec=Franks&ea=4&enemy=569&partner=none&n=1', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('当前查看候选路线，点击下方档位可切回正式阵容');
  await expect(page.locator('[data-testid^="fm-tier-card-"][aria-pressed="true"]')).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('切换后按 30 名计算');
  await expect(page.getByTestId('fm-tier-card-low')).not.toContainText('较当前');
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(1);

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=incas-halberdier-slinger-zero-gold/);
  await expect(page).not.toHaveURL(/n=1/);
  await expect(page).toHaveURL(/ec=Franks&ea=4&enemy=569&partner=none/);
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('原兵量不足，已改为 30 名。');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);

  await openHash('/formations?civ=Incas&age=4&route=incas-champi-candidate', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('[data-testid^="fm-tier-card-"][aria-pressed="true"]')).toHaveCount(0);
  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=incas-kamayuk-ranged-trebuchet/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');

  await openHash('/formations?civ=Gurjaras&age=4&route=gurjaras-camel-elephant-archer', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.locator('.fm-pill-candidate')).toHaveCount(0);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('天然缺档');
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-disabled', 'true');

  await openHash('/formations?civ=Malay&age=4&route=malay-two-handed-swordsman-sustain&n=1', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-fallback-high')).toContainText('切换后按 30 名计算');
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=malay-elite-elephant-arbalester/);
  await expect(page).not.toHaveURL(/n=1/);
  await expect(page.getByTestId('fm-gold-tiers-panel')).toContainText('原兵量不足，已改为 30 名。');
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('20 名');
});

test('波斯正式三档拆分与省金特科、蜀转正跨档变体切换', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Persians&age=4&route=persians-savar-handcannon&unlock=47', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-1813')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-5')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,875 金');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=persians-halberdier-crossbow-zero-gold/);
  await expect(page).not.toHaveURL(/(?:unlock|ctech)=/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-24')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');
  await page.getByTestId('fm-cost-tech-488').click();
  await expect(page).toHaveURL(/ctech=488/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=persian-savar-crossbow-bombard/);
  await expect(page).not.toHaveURL(/(?:unlock|ctech)=/);
  await expect(page.getByTestId('fm-unlock-gate-card')).toBeVisible();
  await page.getByTestId('fm-assume-unlock-47').click();
  await expect(page).toHaveURL(/unlock=47/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('2,130 金');
  await expect(page.getByTestId('fm-roster-qty-1813')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-24')).toContainText('14 名');
  await expect(page.getByTestId('fm-roster-qty-36')).toContainText('2 名');

  await openHash('/formations?civ=Shu&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toContainText('劲弩手＋长戟兵');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=shu-arbalester-anti-cavalry&pick=1961/);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('劲弩手＋精锐白毦兵');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-1961')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('900 金');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=shu-halberdier-skirmisher-zero-gold/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
});

test('拜占庭零金低档正式可用且高金诚实未收录', async ({ page, openHash }) => {
  await openHash('/formations?civ=Byzantines&age=4&route=byzantines-cataphract', {
    ready: '[data-testid="fm-gold-tiers-panel"]',
    viewport: DESKTOP,
    theme: 'light',
  });
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('暂未收录');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('折扣长戟兵＋折扣精锐掷矛手');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=byzantines-halberdier-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-tier-card-low')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#formation-byzantines-halberdier-skirmisher-zero-gold')).toHaveText('折扣长戟兵＋折扣精锐掷矛手');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
});

test('第 2 批日本高金同档双选与高棉断金同档双选三档联动', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Japanese&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('冠军剑士＋劲弩手');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('长戟兵＋精锐掷矛手');

  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=japanese-champion-arbalester/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  const japaneseChoices = page.locator('.fm-choice-inline .ux-choice');
  await expect(japaneseChoices).toHaveCount(2);
  await expect(japaneseChoices.nth(0)).toContainText('劲弩手');
  await expect(japaneseChoices.nth(1)).toContainText('重装骑射手');
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('975 金');

  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=japanese-champion-arbalester&pick=474/);
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-474')).toContainText('15 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=japanese-halberdier-skirmisher-zero-gold/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await openHash('/formations?civ=Khmer&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await expect(page.getByTestId('fm-tier-card-high')).toContainText('精锐象兵＋重型弩炮');
  await expect(page.getByTestId('fm-tier-card-low')).toContainText('长戟兵＋翼骑兵');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=khmer-halberdier-trash-zero-gold/);
  await expect(page).not.toHaveURL(/pick=/);
  const khmerChoices = page.locator('.fm-choice-inline .ux-choice');
  await expect(khmerChoices).toHaveCount(2);
  await expect(khmerChoices.nth(0)).toContainText('翼骑兵');
  await expect(khmerChoices.nth(1)).toContainText('精锐掷矛手');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-441')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=khmer-halberdier-trash-zero-gold&pick=6/);
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=khmer-elephant-heavy-scorpion/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('15 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
});

test('第 3 批阿兹特克均衡重投居中、凯尔特高金双选与越南高金三档联动', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Aztecs&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(3);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-balanced').click();
  await expect(page).toHaveURL(/route=aztecs-pikeman-so-jaguar-skirmisher/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-roster-qty-358')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-588')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('12 名');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=aztecs-pikeman-so-jaguar-skirmisher&pick=726\.6/);
  await expect(page.getByTestId('fm-roster-qty-726')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=aztecs-pikeman-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await openHash('/formations?civ=Celts&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=celts-champion-siege-push/);
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('16 名');
  await expect(page.getByTestId('fm-roster-qty-588')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-542')).toContainText('8 名');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=celts-champion-siege-push&pick=567\.548\.588/);
  await expect(page.getByTestId('fm-roster-qty-567')).toContainText('22 名');
  await expect(page.getByTestId('fm-roster-qty-548')).toContainText('3 名');
  await expect(page.getByTestId('fm-roster-qty-588')).toContainText('5 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');

  await openHash('/formations?civ=Vietnamese&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=vietnamese-elephant-rattan-arbalester/);
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-1131')).toContainText('20 名');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=vietnamese-elephant-rattan-arbalester&pick=492/);
  await expect(page.getByTestId('fm-roster-qty-1134')).toContainText('10 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('20 名');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
});

test('第 4 批撒克逊高金中投三行与转正跨档、图皮 550 三分支与丹麦双均衡联动', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Saxons&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=saxons-halberdier-onager-arbalester/);
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,350 金');

  await openHash('/formations?civ=Saxons&age=4&route=saxons-arbalester-guard', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'light' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=saxons-arbalester-guard&pick=2704\.492/);
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('fm-roster-qty-2704')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-492')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,350 金');
  await page.getByTestId('fm-choice-0').click();
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('675 金');

  await openHash('/formations?civ=Tupi&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await page.getByTestId('fm-tier-card-high').click();
  await expect(page).toHaveURL(/route=tupi-halberdier-onager-blackwood/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-550')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-2581')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,080 金');
  await page.getByTestId('fm-choice-1').click();
  await expect(page).toHaveURL(/route=tupi-halberdier-onager-blackwood&pick=359\.550\.492/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('1,350 金');
  await page.getByTestId('fm-choice-2').click();
  await expect(page).toHaveURL(/route=tupi-halberdier-onager-blackwood&pick=2554\.2581/);
  await expect(page.getByTestId('fm-roster-qty-2554')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-2581')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('735 金');
  await expect(page.getByTestId('fm-tier-card-high')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=tupi-halberdier-slinger-skirmisher-zero-gold/);
  await expect(page).not.toHaveURL(/pick=/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');

  await openHash('/formations?civ=Danes&age=4&route=danes-halberdier-so-skirmisher', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-359')).toContainText('12 名');
  await expect(page.getByTestId('fm-roster-qty-588')).toContainText('6 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('12 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('810 金');
  await openHash('/formations?civ=Danes&age=4&route=danes-jomsviking-skirmisher', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: DESKTOP, theme: 'dark' });
  await expect(page.getByTestId('fm-tier-card-balanced')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fm-roster-qty-2712')).toContainText('15 名');
  await expect(page.getByTestId('fm-roster-qty-6')).toContainText('15 名');
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('225 金');
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=danes-halberdier-skirmisher-zero-gold/);
  await expect(page.getByTestId('fm-batch-total-gold')).toContainText('0 金');
});

test('旧 k、tier、roster 静默剥离且与真实坏参隔离', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/formations?civ=Chinese&age=4&k=2&tier=high&roster=559:10,546:8,331:12', { ready: '[data-testid="fm-gold-tiers-panel"]' });
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster)=/);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-roster-qty-559')).toContainText('14 名');

  await openHash('/formations?k=2&tier=high&roster=bad', { ready: '[data-testid="formations-empty"]' });
  await expect(page).toHaveURL(/#\/formations$/);
  await expect(page.getByTestId('formations-invalid-civ')).toHaveCount(0);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  await openHash('/formations?civ=Franks&k=&tier=&roster=&k=1&k=2&tier=high&tier=low&n=32', { ready: '[data-testid="fm-roster-card"]' });
  await expect(page).toHaveURL(/n=32/);
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster)=/);
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);
  await expect(page.getByTestId('fm-total-input')).toHaveValue('32');

  await openHash('/formations?civ=Franks&k=999&tier=bad&n=0', { ready: '[data-testid="fm-invalid-batch-banner"]' });
  await expect(page.getByTestId('fm-invalid-batch-banner')).toBeVisible();
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster)=/);
  await page.getByTestId('fm-reset-batch-link').click();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  await openHash('/formations?civ=Franks&roster=bad&queue=531:82:0,546:101:0', { ready: '[data-testid="fm-queue-error"]' });
  await expect(page.locator('#fm-train-total')).toBeVisible();
  await expect(page.getByTestId('fm-invalid-batch-banner')).toHaveCount(0);

  await openHash('/formations', { ready: '[data-testid="formations-empty"]' });
  await page.goto('./#/formations?civ=Wei&age=4&k=2&tier=high&roster=1946:15,542:15');
  await expect(page.getByTestId('fm-gold-tiers-panel')).toBeVisible({ timeout: 15_000 });
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster)=/);
  await page.getByTestId('fm-tier-card-low').click();
  await expect(page).toHaveURL(/route=wei-hussar-elite-skirmisher/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/formations$/, { timeout: 10_000 });
  await expect(page).not.toHaveURL(/[?&](?:k|tier|roster)=/);
});

test('封建城堡隐藏黄金档位、帝王帮助文案切换且移动端排版与 Axe 零违规', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const age of [2, 3] as const) {
    await openHash(`/formations?civ=Franks&age=${age}`, { ready: '[data-testid="fm-roster-card"]', viewport: MOBILE, theme: 'light', waitFonts: true });
    await expect(page.getByTestId('fm-gold-tiers-panel')).toHaveCount(0);
    await expect(page.locator('[data-testid^="fm-tier-card-"]')).toHaveCount(0);
    const helpToggle = page.getByTestId('fm-help-toggle');
    if ((await helpToggle.getAttribute('aria-expanded')) !== 'true') await helpToggle.click();
    await expect(page.getByTestId('fm-help-panel')).toContainText('按节奏与对手反制选线，帝王时代提供黄金档位切换。');
  }

  await openHash('/formations?civ=Wei&age=4', { ready: '[data-testid="fm-gold-tiers-panel"]', viewport: MOBILE, theme: 'light', waitFonts: true });
  await expect(page.getByTestId('fm-gold-tiers-panel')).toBeVisible();
  const imperialHelpToggle = page.getByTestId('fm-help-toggle');
  if ((await imperialHelpToggle.getAttribute('aria-expanded')) !== 'true') await imperialHelpToggle.click();
  await expect(page.getByTestId('fm-help-panel')).toContainText('黄金档位切换整套阵容。金差按相同兵量与当前方案比较。');
  await applyTheme(page, 'light');
  await expectNoHorizontalOverflow(page, '390px 帝王三档无横溢');
  await expectNoWrappedNums(page, '[data-testid="formations-page"]', '390px 帝王三档数字不折行');
  await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
  await expectAxeClean(page, {
    include: '[data-testid="formations-page"]',
    tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
    label: '390px 帝王三档 Axe',
  });
});
