/**
 * 科技模拟器「对手科技体检与 0-HTK 探测器」端到端旅程验证（issue 2585）。
 */
import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  nextFrames,
  openRoute,
  test,
} from './helpers/journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test('simulator tech audit: presets switch, N=118 clamp, prereq fold, custom pickers & short viewport popover', async ({ page }) => {
  // 1. Default unselected state keeps lightweight prompt with zero opp param
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  const audit = page.locator('#sim-tech-audit');
  await expect(audit).toContainText('选一名对手');
  await expect(page).not.toHaveURL(/opp=/);

  // 2. Select Franks Paladin preset -> 75 & 77 in 0-HTK trap bucket, 602 in non-HTK bucket
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  await expect(page).toHaveURL(/opp=569\.Franks\.4\.f/);
  await expect(audit.locator('[data-tech-id="75"]')).toHaveAttribute('data-bucket', 'trap');
  await expect(audit.locator('[data-tech-id="77"]')).toHaveAttribute('data-bucket', 'trap');
  await expect(audit.locator('[data-tech-id="602"]')).toHaveAttribute('data-bucket', 'other');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('等值 8 名，余 20');
  await expect(audit.locator('[data-tech-id="77"]')).toContainText('等值 7 名，余 30');

  // 3. Switch to Spanish Paladin (180 HP) -> 75 moves to upgrade bucket (6 -> 5)
  await audit.locator('[data-preset-id="imp-spanish-paladin"]').click();
  await expect(page).toHaveURL(/opp=569\.Spanish\.4\.f/);
  await expect(audit.locator('[data-tech-id="75"]')).toHaveAttribute('data-bucket', 'upgrade');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('少打 1 击');
  await expect(audit.locator('[data-tech-id="77"]')).toHaveAttribute('data-bucket', 'trap');

  // 4. Switch back to Franks & test N=118 clamping + invalid N error recovery
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  const nInput = audit.locator('#sta-base-n');
  await nInput.fill('abc');
  await nInput.press('Enter');
  await expect(audit.locator('#sta-n-error')).toContainText('请输入 1 至 120 的整数。');
  await audit.getByRole('button', { name: '恢复 20 名' }).click();
  await expect(nInput).toHaveValue('20');
  await nInput.fill('118');
  await nInput.press('Enter');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('实际上场多 2 名，余 380');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('对手 56 名');

  // 5. Dual 2D link & 1v1 upgrade comparison handoff resolve cleanly
  const twoDHref = await audit.locator('[data-tech-id="75"]').getByRole('link', { name: '点此科技打 2D' }).getAttribute('href');
  expect(twoDHref).toContain('m=n&na=118&nb=56');
  const extraHref = await audit.locator('[data-tech-id="75"]').getByRole('link', { name: /省钱多出/ }).getAttribute('href');
  expect(extraHref).toContain('m=n&na=120&nb=56');
  const oneVOneHref = await audit.locator('[data-tech-id="75"]').getByRole('link', { name: '1v1 升级对比' }).getAttribute('href');
  expect(oneVOneHref).toContain('m=1&base=');

  // 6. Custom pickers + CivPicker non-jump scroll & dynamic height (short viewport 220px floor)
  await audit.getByRole('button', { name: '自选' }).click();
  await expect(audit.locator('[data-t="sta-custom"]')).toBeVisible();
  await audit.locator('#sta-opp-civ').scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await audit.locator('#sta-opp-civ').click();
  const cpPanel = audit.locator('.sta-civ-wrap .cp-panel');
  await expect(cpPanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cpPanel).toHaveCount(0);
  await expect(audit.locator('#sta-opp-civ')).toBeFocused();
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(4);

  // Short viewport: verify --audit-cp-max-h >= 220px
  await page.setViewportSize({ width: 1280, height: 500 });
  await audit.locator('#sta-opp-civ').scrollIntoViewIfNeeded();
  await audit.locator('#sta-opp-civ').click();
  const maxH = await audit.locator('.sta-civ-wrap').evaluate((el) => parseInt(getComputedStyle(el).getPropertyValue('--audit-cp-max-h'), 10));
  expect(maxH).toBeGreaterThanOrEqual(220);
  await page.keyboard.press('Escape');

  // 7. Clear opponent omits opp from URL & returns focus to select tab
  await audit.getByRole('button', { name: '清除对手' }).click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(audit.getByRole('button', { name: '本时代' })).toBeFocused();
});

test('simulator tech audit: Turks prereq fold, invalid opp pause/recover, cmp coexistence, 3 widths x 2 themes & axe', async ({ page }) => {
  // Turks 0-tech HC prereq disclosure
  await openRoute(page, '/simulator?u=5&civ=Turks&age=4&techs=&opp=567.Japanese.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  const audit = page.locator('#sim-tech-audit');
  await expect(audit.locator('[data-tech-id="211"]')).toHaveAttribute('data-bucket', 'upgrade');
  const disc = audit.locator('[data-t="sta-prereq-disclosure"]');
  await disc.locator('summary').click();
  await expect(disc.locator('[data-prereq-tech-id="212"]')).toContainText('多扛的这一击来自射手软甲');
  await expect(disc.locator('[data-prereq-tech-id="219"]')).toContainText('含前置实付 900');

  // Invalid opp pauses automatic replace & allows one-click recovery
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=93.Britons.1.', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(audit.locator('[data-t="sta-opp-error"]')).toContainText('这个时代还不能训练长矛兵');
  await expect(page).toHaveURL(/opp=93\.Britons\.1\./);
  await audit.getByRole('button', { name: '改为封建时代' }).click();
  await expect(page).toHaveURL(/opp=93\.Britons\.2\./);

  // Coexistence with cmp & relics
  await openRoute(page, '/simulator?u=38&civ=Lithuanians&age=3&techs=&cmp=Franks&relics=2&opp=38.Persians.3.', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/cmp=Franks/);
  await expect(page).toHaveURL(/relics=2/);
  await expect(page).toHaveURL(/opp=38\.Persians\.3\./);

  // Multi-width x light/dark visual & accessibility hygiene
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
      await page.setViewportSize(vp);
      await nextFrames(page, 2);
      await expectNoHorizontalOverflow(page, `sim-audit ${theme}@${vp.width}`);
      await expectNoWrappedNums(page, '#sim-tech-audit', `sim-audit ${theme}@${vp.width}`);
      const badBtns = await audit.locator('button, a.sta-btn').evaluateAll((els) =>
        els
          .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0)
          .map((el) => ({ text: el.textContent?.trim(), w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }))
          .filter((x) => x.w < 43.5 || x.h < 43.5),
      );
      expect(badBtns, `sim-audit targets ${theme}@${vp.width}`).toEqual([]);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '#sim-tech-audit', tags: AXE_TAGS, label: `sim-audit axe ${theme}` });
  }
});
