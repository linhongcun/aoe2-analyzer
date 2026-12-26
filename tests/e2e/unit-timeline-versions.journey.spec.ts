import { expect, test } from '@playwright/test';

const WARSHIP_IDS = [420, 691, 539, 21, 442, 250, 533, 1004, 1006, 831, 832, 1750, 1795, 1948] as const;
const EXPECTED_URL = 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-169123/';

test.describe('单位更新日志 DE 158894 -> 169123 官方外链旅程（issue 2629）', () => {
  test('炮舰与精锐炮舰 158894 渲染为指向 169123 官方公告的态 A 外链胶囊', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    for (const id of [420, 691, 539, 1948]) {
      await page.goto(`./#/unit/${id}`);
      const section = page.locator('section.et-section').first();
      await section.scrollIntoViewIfNeeded();
      await expect(section).toBeVisible();
      const group = section.locator('li.et-group').filter({ hasText: '三国' }).first();
      await expect(group).toBeVisible();

      const tag = group.locator('a.et-vtag.is-link').filter({ hasText: '158894' }).first();
      await expect(tag).toBeVisible();
      await expect(tag).toHaveAttribute('href', EXPECTED_URL);
      await expect(tag).toContainText('2026-02-17');
      await expect(tag).toHaveAttribute('title', /对应正式版本 169123/);
      await expect(tag).toHaveAttribute('aria-label', /对应正式版本 169123/);
    }

    expect(WARSHIP_IDS).toHaveLength(14);
    expect(errors).toEqual([]);
  });
});
