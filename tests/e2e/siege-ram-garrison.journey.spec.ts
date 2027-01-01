/**
 * issue 2628：攻城冲车驻步兵与三档冲车单位详情页 E2E 回归（360 / 390 / 1280 浅深双主题 + Axe 0 违规）。
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  hashParams,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.describe('siege ram garrison & unit detail entry', () => {
  test('supports 0-6 stepper, empty/full chips, march bar, share reload, budget note and detail link', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openRoute(page, '/siege?unit=1258&n=1&bldg=82');
    await applyTheme(page, 'light');

    // Default empty ram omits gar param, hides zero-delta meta and drops dangling aria-describedby (issue 2780)
    await expect(page.getByTestId('siege-ram-garrison')).toBeVisible();
    await expect(page.getByTestId('siege-gar-meta')).toHaveCount(0);
    await expect(page.locator('#siege-gar')).not.toHaveAttribute('aria-describedby');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('142');
    await expect(page.getByTestId('siege-hits')).toHaveText('34');
    await expect(page.getByTestId('siege-march-bar')).toContainText('0.60 格/秒');
    await expect(hashParams(page).get('gar')).toBeNull();

    // Full load (6 infantry)
    await page.getByRole('button', { name: '满载' }).click();
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('202');
    await expect(page.getByTestId('siege-hits')).toHaveText('24');
    await expect(page.getByTestId('siege-game-seconds')).toHaveText('115');
    await expect(page.getByTestId('siege-gar-meta')).toBeVisible();
    await expect(page.locator('#siege-gar')).toHaveAttribute('aria-describedby', 'siege-gar-meta');
    await expect(page.getByTestId('siege-march-bar')).toContainText('0.90 格/秒');
    await expect(page.getByTestId('siege-march-bar')).toContainText('11.1 秒');
    await expect(page.getByTestId('sbg-gar-note')).toContainText('榜内冲车均按空车计算');
    await expect(hashParams(page).get('gar')).toBe('6');

    // Reload preserves gar=6
    await page.reload();
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('202');
    await expect(page.getByTestId('siege-gar-meta')).toContainText('1 台共 6 名');

    // Expand calc details to verify ram garrison breakdown & march calc
    await page.getByTestId('siege-calc-details').locator('summary').click();
    await expect(page.getByTestId('siege-ram-gar-calc')).toContainText('+10 × 6 = +60');
    await expect(page.getByTestId('siege-march-calc')).toContainText('10 格');

    // Draft invalid pauses main result and swaps aria-describedby to error node
    await page.locator('#siege-gar').fill('1.5');
    await expect(page.getByTestId('siege-gar-error')).toContainText('0–6');
    await expect(page.getByTestId('siege-gar-meta')).toHaveCount(0);
    await expect(page.locator('#siege-gar')).toHaveAttribute('aria-describedby', 'siege-gar-error');
    await expect(page.getByTestId('siege-share-btn')).toBeDisabled();

    // Clear via empty chip
    await page.getByRole('button', { name: '空车' }).click();
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('142');
    await expect(page.getByTestId('siege-gar-meta')).toHaveCount(0);
    await expect(page.locator('#siege-gar')).not.toHaveAttribute('aria-describedby');
    await expect(hashParams(page).get('gar')).toBeNull();

    // Axe & overflow across 1280/390/360 light & dark
    for (const [vp, theme] of [
      [{ width: 1280, height: 900 }, 'light'],
      [{ width: 1280, height: 900 }, 'dark'],
      [{ width: 390, height: 844 }, 'light'],
      [{ width: 390, height: 844 }, 'dark'],
      [{ width: 360, height: 780 }, 'light'],
      [{ width: 360, height: 780 }, 'dark'],
    ] as const) {
      await page.setViewportSize(vp);
      await applyTheme(page, theme);
      await openRoute(page, '/siege?unit=548&n=4&bldg=82&civ=Celts&techs=377&gar=6');
      await expect(page.getByTestId('siege-result')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectAxeClean(page, { tags: AXE_TAGS });
    }
  });

  test('recovers invalid/clamped/non-ram gar URL params and links from ram unit detail pages', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    await openRoute(page, '/siege?unit=1258&gar=9');
    await expect(page.getByTestId('siege-url-notice')).toContainText('已调整为 6 名');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('202');

    await openRoute(page, '/siege?unit=1258&gar=abc');
    await expect(page.getByTestId('siege-url-notice')).toContainText('链接中的驻兵人数无效');
    await expect(page.getByTestId('siege-shot-damage')).toHaveText('142');

    await openRoute(page, '/siege?unit=1746&gar=4');
    await expect(page.getByTestId('siege-url-notice')).toContainText('已清除驻兵');
    await expect(page.getByTestId('siege-elephant-no-gar')).toContainText('没有驻军容量');
    await expect(page.getByTestId('siege-ram-garrison')).toHaveCount(0);

    for (const id of [1258, 422, 548]) {
      await openRoute(page, `/unit/${id}`);
      const link = page.locator('[data-t="unit-ram-siege-link"]');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `#/siege?unit=${id}&gar=6`);
      await expectNoHorizontalOverflow(page);
    }
  });
});
