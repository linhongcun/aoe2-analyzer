import { expect, test } from '@playwright/test';
import units from '../../data/game/units.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };

const guard = units.find((unit) => unit.id === 1959)!;
const magazine = techs.find((tech) => tech.id === 1069)!;

for (const width of [360, 375, 390, 1280])
  for (const theme of ['light', 'dark'])
    test(`#470 蜀的中文名称统一 ${width} ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
      await page.goto('./#/civ/Shu');
      const uniqueUnits = page.getByTestId('civ-unique-units');
      const guardRow = uniqueUnits.locator(`a[href="#/unit/${guard.id}?civ=Shu"]`);
      await expect(guardRow).toBeVisible();
      await expect(guardRow).toContainText(guard.zh);
      await expect(guardRow).toContainText(guard.en);
      await expect(uniqueUnits).not.toContainText('白毦卫');

      const uniqueTechs = page.getByTestId('civ-unique-techs');
      await expect(uniqueTechs).toContainText(guard.zh);
      await expect(uniqueTechs).not.toContainText('白毦卫');
      const magazineRow = uniqueTechs.locator(`a[href="#/tech/${magazine.id}"]`);
      await expect(magazineRow).toBeVisible();
      await expect(magazineRow).toContainText(magazine.zh);
      await expect(page.locator('main')).not.toContainText('白毦卫');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(errors).toEqual([]);
      await page.screenshot({ path: info.outputPath(`shu-${width}-${theme}.png`), fullPage: true });
    });
