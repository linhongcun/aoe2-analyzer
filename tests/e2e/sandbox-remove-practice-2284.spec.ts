import { expect, hashParams, pickCiv, test, type Page } from './fixtures';

const FRANKS_25 = '/sandbox?v=1&civ=Franks&age=3&bld=101:1,104:1&tech=14,202&prod=83:109:1,38:101:1,125:104:1&hz=25';
const SANDBOX_URL = /#\/sandbox\?/;
const DUEL_URL = /#\/duel(?:[?#]|$)/;

async function expectNoLeaveInterception(page: Page) {
  await expect(page.locator('[data-practice-clear-dialog], [data-inapp-leave-dialog]')).toHaveCount(0);
}

async function expectLeavesImmediately(page: Page, action: () => Promise<void>, url: RegExp) {
  await action();
  await expect(page).toHaveURL(url);
  await expectNoLeaveInterception(page);
}

async function goBackToPlan(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL(SANDBOX_URL);
  await expect(page.locator('.cbo-result')).toBeVisible({ timeout: 15_000 });
  await expectNoLeaveInterception(page);
}

test('2284 回归：顶栏/百科/工具/搜索/移动抽屉与 PK 离页全部零拦截', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash(FRANKS_25, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });

  await expectLeavesImmediately(page, () => page.locator('header .mainnav').getByRole('link', { name: '单位 PK', exact: true }).click(), DUEL_URL);
  await goBackToPlan(page);

  await expectLeavesImmediately(
    page,
    async () => {
      await page.locator('header .mainnav').getByRole('button', { name: '百科', exact: true }).click();
      await page.locator('.wiki-panel a[href="#/civs"]').click();
    },
    /#\/civs(?:[?#]|$)/,
  );
  await goBackToPlan(page);

  await expectLeavesImmediately(
    page,
    async () => {
      await page.locator('header .mainnav').getByRole('button', { name: '工具', exact: true }).click();
      await page.locator('.tools-panel a[href="#/production"]').click();
    },
    /#\/production(?:[?#]|$)/,
  );
  await goBackToPlan(page);

  await expectLeavesImmediately(
    page,
    async () => {
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K');
      const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
      const input = dialog.locator('input');
      await expect(input).toBeVisible();
      await input.fill('游侠');
      await expect(dialog.locator('[role="option"]').first()).toContainText('游侠');
      await input.press('Enter');
    },
    /#\/unit\/569(?:[?#]|$)/,
  );
  await goBackToPlan(page);

  await expectLeavesImmediately(
    page,
    async () => {
      const clock = page.getByTestId('sbx-clock-input');
      await clock.click();
      await clock.fill('25:00');
      await clock.press('Enter');
      await page.getByTestId('cbo-steady-duel-btn').click();
      await expect(page.getByTestId('sde-modal')).toBeVisible();
      await page.getByTestId('sde-go-duel').click();
    },
    DUEL_URL,
  );
  await goBackToPlan(page);

  await page.getByTestId('sbx-edit-config-btn').click();
  await page.getByRole('radiogroup', { name: '目标时代' }).getByRole('radio', { name: '帝王时代' }).click();
  await expectNoLeaveInterception(page);
  await pickCiv(page, '#bociv', 'Britons');
  await expectNoLeaveInterception(page);
  await page.getByTestId('sbx-return-plan-btn').click();
  await expectNoLeaveInterception(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('header .burger')).toBeVisible();
  await expectLeavesImmediately(
    page,
    async () => {
      await page.locator('header .burger').click();
      await page.locator('.drawer-quick-item[data-t="duel"]').click();
    },
    DUEL_URL,
  );
});

test('2284 回归：越界 step 提示默认时刻并从分享 URL 清除', async ({ page, openHash }) => {
  await openHash(`${FRANKS_25}&step=47`, { ready: '[data-testid="sbx-time-player"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('sbx-step-out-of-range')).toContainText('未找到这一步，已返回默认时刻。');
  await expect.poll(() => hashParams(page.url()).get('step'), '越界 step 必须从 URL 清除').toBeNull();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('sbx-step-out-of-range')).toContainText('未找到这一步，已返回默认时刻。');
  await expect(page.getByTestId('sbx-tab-animation')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('sbx-clock-input')).toHaveValue('19:08.3');
});
