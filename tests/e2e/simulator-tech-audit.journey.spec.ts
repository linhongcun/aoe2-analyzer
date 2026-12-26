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
  // 1. Default unselected state lands on Stats tab; 1 click opens Audit tab above the fold with zero opp param
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215', '#simw-tab-audit', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#simw-panel-stats')).toBeVisible();
  await expect(page.locator('#simw-panel-audit')).toBeHidden();
  await expect(page.locator('#simw-panel-audit')).toBeEmpty();
  await page.locator('[data-t="simw-tab-audit"]').click();
  await expect(page).toHaveURL(/tab=audit/);
  await expect(page.locator('#simw-panel-stats')).toBeHidden();
  await expect(page.locator('#simw-panel-stats')).toBeEmpty();
  await expect(page.locator('[data-t="simw-audit-self"]')).toBeVisible();
  const audit = page.locator('#sim-tech-audit');
  await expect(audit).toContainText('选一名对手');
  await expect(page).not.toHaveURL(/opp=/);

  // 2. Select Franks Paladin preset -> 75 & 77 in 0-HTK trap bucket, 602 in non-HTK bucket; footer passes opp to duel
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  await expect(page).toHaveURL(/opp=569\.Franks\.4\.f/);
  await expect(page.locator('[data-t="simw-tab-opp-badge"]')).toBeVisible();
  await expect(page.locator('[data-t="simw-goto-duel"]')).toHaveAttribute('href', /b=569\.Franks\.4\.39-67-68-75-80-81-82/);
  await expect(page.locator('[data-t="simw-duel-pair-note"]')).toBeVisible();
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

  // 4. Switch back to Franks & test N=118 clamping + invalid N pauses budget and both 2D links
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  const nInput = audit.locator('#sta-base-n');
  await nInput.fill('118');
  await nInput.press('Enter');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('实际上场多 2 名，余 380');
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('对手 56 名');
  await nInput.fill('1.5');
  await nInput.press('Enter');
  await expect(audit.locator('#sta-n-error')).toContainText('请输入 1 至 120 的整数。');
  await expect(audit.locator('[data-tech-id="75"]')).not.toContainText('预算 7580');
  await expect(audit.locator('[data-tech-id="75"]').getByRole('link', { name: '点此科技打 2D' })).toHaveCount(0);
  await expect(audit.locator('[data-tech-id="75"]').getByRole('link', { name: /省钱多出/ })).toHaveCount(0);
  await expect(audit.locator('[data-tech-id="75"]').getByRole('link', { name: '1v1 升级对比' })).toBeVisible();
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('每击');
  await audit.getByRole('button', { name: '恢复 20 名' }).click();
  await expect(nInput).toHaveValue('20');
  await expect(audit.locator('[data-tech-id="75"]').getByRole('link', { name: '点此科技打 2D' })).toBeVisible();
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

  // 7. Clear opponent omits opp from URL, removes b= from footer duel link & returns focus to select tab
  await audit.getByRole('button', { name: '清除对手' }).click();
  await expect(page).not.toHaveURL(/opp=/);
  await expect(page.locator('[data-t="simw-goto-duel"]')).not.toHaveAttribute('href', /b=/);
  await expect(audit.getByRole('button', { name: '本时代' })).toBeFocused();

  // 8. N=30 persists across tab switch & keyboard navigation works cleanly
  await audit.getByRole('button', { name: '本时代' }).click();
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  await nInput.fill('30');
  await nInput.press('Enter');
  await expect(nInput).toHaveValue('30');
  await page.locator('[data-t="simw-tab-stats"]').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/tab=stats/);
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/tab=audit/);
  await expect(audit.locator('#sta-base-n')).toHaveValue('30');
  await page.keyboard.press('Home');
  await expect(page.locator('[data-t="simw-tab-stats"]')).toBeFocused();
  await expect(page).toHaveURL(/tab=stats/);
  await page.keyboard.press('End');
  await expect(page.locator('[data-t="simw-tab-audit"]')).toBeFocused();
  await expect(page).toHaveURL(/tab=audit/);

  // 9. Switching opponent clears stale auditEntryNotice while switching tabs preserves it (issue 2619 P2-1)
  await openRoute(page, '/duel?a=359.Britons.4.67-68-74-76-215&b=569.Lithuanians.4.f&m=n&na=10&nb=10&rb=2', '[data-t="duel-audit-a"]', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-t="duel-audit-a"]').click();
  await expect(audit).toContainText('对手 2 件圣物未带入');
  await page.locator('[data-t="simw-tab-stats"]').click();
  await page.locator('[data-t="simw-tab-audit"]').click();
  await expect(audit).toContainText('对手 2 件圣物未带入');
  await audit.locator('[data-preset-id="imp-franks-paladin"]').click();
  await expect(page).toHaveURL(/opp=569\.Franks\.4\.f/);
  await expect(audit).not.toContainText('对手 2 件圣物未带入');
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

  // Multi-width x light/dark visual & accessibility hygiene (includes 1440)
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f', '#sim-tech-audit', { viewport: { width: 1440, height: 900 } });
  for (const theme of ['light', 'dark'] as const) {
    await applyTheme(page, theme);
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 800 }] as const) {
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

test('simulator tech audit R1 regressions: conscription, 909->910, explicit techs, elite/subform & direct scroll', async ({ page }) => {
  const assertHeadingInView = async (label: string, expectClearBtn = false) => {
    await nextFrames(page, 4);
    await page.waitForTimeout(250);
    const info = await page.evaluate((checkClear) => {
      const h = document.getElementById('sim-tech-audit-heading');
      const header = document.querySelector('header.topbar');
      const resultBar = document.querySelector('#simwork .simw-result-bar');
      if (!h) return null;
      const r = h.getBoundingClientRect();
      const hb = header ? header.getBoundingClientRect().bottom : 0;
      const rbCs = resultBar ? getComputedStyle(resultBar) : null;
      const rbBottom = resultBar && rbCs && (rbCs.position === 'sticky' || rbCs.position === 'fixed')
        ? resultBar.getBoundingClientRect().bottom
        : 0;
      const safeTop = Math.max(hb, rbBottom);
      const cx = r.left + Math.min(r.width / 2, 24);
      const cy = r.top + r.height / 2;
      const hitEl = document.elementFromPoint(cx, cy);
      const headingHit = Boolean(hitEl && (hitEl === h || h.contains(hitEl)));
      let clearHit = true;
      let clearTop = safeTop;
      if (checkClear) {
        const clearBtn = [...document.querySelectorAll<HTMLButtonElement>('#sim-tech-audit .sta-head button')].find((b) => b.textContent?.includes('清除对手'));
        if (!clearBtn) return { missingClear: true } as const;
        const cr = clearBtn.getBoundingClientRect();
        clearTop = cr.top;
        const chit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
        clearHit = Boolean(chit && (chit === clearBtn || clearBtn.contains(chit)));
      }
      return { top: r.top, bottom: r.bottom, vh: window.innerHeight, safeTop, scrollY: window.scrollY, headingHit, clearHit, clearTop };
    }, expectClearBtn);
    expect(info, label).not.toBeNull();
    if (info && 'missingClear' in info) throw new Error(`${label}: missing clear button`);
    expect(info!.top, `${label} below sticky bars`).toBeGreaterThanOrEqual(info!.safeTop - 1);
    expect(info!.bottom, `${label} inside viewport`).toBeLessThanOrEqual(info!.vh);
    expect(info!.headingHit, `${label} heading center hit`).toBe(true);
    if (expectClearBtn) {
      expect(info!.clearTop, `${label} clear btn below sticky bars`).toBeGreaterThanOrEqual(info!.safeTop - 1);
      expect(info!.clearHit, `${label} clear btn center hit`).toBe(true);
    }
  };

  // P1-1: Sicilians 1660 Conscription 315 in other bucket + out-of-scope row omits combat lines
  await openRoute(page, '/simulator?u=1660&civ=Sicilians&age=4&techs=&opp=1660.Sicilians.4.315', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  const audit = page.locator('#sim-tech-audit');
  await expect(audit.locator('[data-tech-id="315"]')).toHaveAttribute('data-bucket', 'other');
  await assertHeadingInView('direct share link 1280');

  // P1-2: Armenians 1103 retains 909 and enables 910 dual 2D links (20 vs 22, 24 vs 22)
  await openRoute(page, '/simulator?u=1103&civ=Armenians&age=4&techs=909&opp=569.Franks.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(page).toHaveURL(/techs=909/);
  const row910 = audit.locator('[data-tech-id="910"]');
  await expect(row910).toHaveAttribute('data-bucket', 'special');
  expect(await row910.getByRole('link', { name: '点此科技打 2D' }).getAttribute('href')).toContain('909-910');
  expect(await row910.getByRole('link', { name: '点此科技打 2D' }).getAttribute('href')).toContain('na=20&nb=22');
  expect(await row910.getByRole('link', { name: /省钱多出/ }).getAttribute('href')).toContain('a=1103.Armenians.4.909&');
  expect(await row910.getByRole('link', { name: /省钱多出/ }).getAttribute('href')).toContain('na=24&nb=22');

  // P1-3: Custom opponent preserves explicit techs across age/civ/unit/age-too-low edits
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=38.Franks.3.67-68', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await audit.getByRole('button', { name: '自选' }).click();
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toContainText('锻造、铸铁');
  await audit.locator('#sta-opp-age').click();
  await page.locator('.sim-audit-portal .agep-opt', { hasText: '帝王' }).click();
  await expect(page).toHaveURL(/opp=38\.Franks\.4\.67-68/);
  await expect(audit.locator('[data-t="sta-summary"]')).toContainText('攻击 12');

  await audit.locator('#sta-opp-civ').click();
  await audit.locator('.sta-civ-wrap .cp-opt', { hasText: '不列颠' }).click();
  await expect(page).toHaveURL(/opp=38\.Britons\.4\.67-68/);
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toContainText('锻造、铸铁');

  await audit.locator('#sta-opp-unit').click();
  await page.locator('.sim-audit-portal').getByPlaceholder('搜索单位（中文、英文、拼音或别名）').fill('步弓手');
  await page.locator('.sim-audit-portal .up-opt', { hasText: '步弓手' }).first().click();
  await expect(page).toHaveURL(/opp=4\.Britons\.4\.67-68/);
  await expect(audit.locator('[data-t="sta-opp-error"]')).toContainText('对手科技与单位、文明或时代不符');
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toContainText('锻造、铸铁');
  await audit.getByRole('button', { name: '改用当前时代满科' }).click();
  await expect(page).toHaveURL(/opp=4\.Britons\.4\.c/);

  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=38.Franks.1.67-68', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await audit.getByRole('button', { name: '改为城堡时代' }).click();
  await expect(page).toHaveURL(/opp=38\.Franks\.3\.67-68/);

  // P1-4: Custom opponent can switch to Elite Longbowman 530 and Ratha melee 1738
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=&opp=8.Britons.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await audit.getByRole('button', { name: '自选' }).click();
  await audit.getByRole('radiogroup', { name: '对手普通或精锐' }).getByRole('radio', { name: '精锐' }).click();
  await expect(page).toHaveURL(/opp=530\.Britons\.4\.f/);
  await expect(audit.locator('[data-t="sta-summary"]')).toContainText('精锐长弓兵');

  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=&opp=1759.Bengalis.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await audit.getByRole('button', { name: '自选' }).click();
  await audit.getByRole('radiogroup', { name: '对手单位形态' }).getByRole('radio', { name: '近战模式' }).click();
  await expect(page).toHaveURL(/opp=1738\.Bengalis\.4\.f/);
  await expect(audit.locator('[data-t="sta-summary"]')).toContainText('按原单位造价折算');

  // P2-3 & P2-4 & P2-5 visible checks
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=38.Poles.4.f', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(audit.locator('[data-tech-id="75"]')).toContainText('贵族特权');
  await expect(audit.locator('[data-tech-id="3"]')).not.toContainText('每击');
  await expect(audit.locator('[data-tech-id="3"]')).not.toContainText('等值');
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=&opp=2579.Tupi.3.c', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(audit.locator('[data-t="sta-summary"]')).toContainText('按对训练，每对 85 资源');

  // R2 P1-2: Clearing opponent (valid or invalid) resets draft so re-picking never revives stale explicit techs
  // Also verifies R2 P2: toggling own tech while opponent is invalid preserves pending opp in URL
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=38.Franks.3.67-68', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await audit.getByRole('button', { name: '自选' }).click();
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toContainText('锻造、铸铁');
  await audit.getByRole('button', { name: '清除对手' }).click();
  await expect(page).not.toHaveURL(/opp=/);
  await audit.getByRole('button', { name: '自选' }).click();
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toHaveCount(0);
  await audit.locator('#sta-opp-unit').click();
  await page.locator('.sim-audit-portal').getByPlaceholder('搜索单位（中文、英文、拼音或别名）').fill('游侠');
  await page.locator('.sim-audit-portal .up-opt').first().click();
  await audit.locator('#sta-opp-civ').click();
  await audit.locator('.sta-civ-wrap .cp-opt', { hasText: '法兰克' }).click();
  await expect(page).toHaveURL(/opp=(?:569|38)\.Franks\.4\.c/);
  const eliteBtn = audit.getByRole('radiogroup', { name: '对手普通或精锐' }).getByRole('radio', { name: '精锐' });
  if (await eliteBtn.isVisible() && (await eliteBtn.getAttribute('aria-checked')) !== 'true') {
    await eliteBtn.click();
  }
  await expect(page).toHaveURL(/opp=569\.Franks\.4\.c/);
  await expect(page).not.toHaveURL(/67-68/);
  await expect(audit.locator('[data-t="sta-summary"]')).toContainText('攻击 18');
  await expect(audit.locator('[data-tech-id="75"]')).toHaveAttribute('data-bucket', 'trap');

  // Invalid opponent stays in URL when switching to Stats and toggling own tech, then clears cleanly on 清除无效对手
  for (const errQuery of ['opp=4.Franks.3.67-68', 'opp=', 'opp=569.Franks.4.f&opp=38.Franks.3.c']) {
    await openRoute(page, `/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&${errQuery}`, '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
    await expect(audit.locator('[data-t="sta-opp-error"]')).toBeVisible();
    await page.locator('[data-t="simw-tab-stats"]').click();
    await page.locator('#sim-tech-75').check();
    await expect(page).toHaveURL(/techs=67,68,74,75,76,215/);
    await expect(page).toHaveURL(/tab=stats/);
    expect(page.url()).toContain(errQuery);
    await page.locator('[data-t="simw-tab-audit"]').click();
    await expect(audit.locator('[data-t="sta-opp-error"]')).toBeVisible();
    await audit.getByRole('button', { name: '清除无效对手' }).click();
    await expect(page).not.toHaveURL(/opp=/);
  }
  await audit.getByRole('button', { name: '自选' }).click();
  await expect(audit.locator('[data-t="sta-explicit-techs"]')).toHaveCount(0);

  // Degraded opponent (1260 free summon) omits b= and warns clearly
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=1260.Cumans.4.', '#sim-tech-audit', { viewport: { width: 1280, height: 900 } });
  await expect(page.locator('[data-t="simw-duel-opp-degraded"]')).toContainText('免费召唤单位');
  await expect(page.locator('[data-t="simw-goto-duel"]')).not.toHaveAttribute('href', /b=/);

  // R2 P1-1: Narrow-screen share & dashboard jumps clear sticky .simw-result-bar; real click on 清除对手 works
  await openRoute(page, '/simulator?u=359&civ=Britons&age=4&techs=67,68,74,76,215&opp=569.Franks.4.f', '#sim-tech-audit', { viewport: { width: 360, height: 800 } });
  await assertHeadingInView('direct share link 360', true);
  await audit.locator('.sta-head').getByRole('button', { name: '清除对手' }).click();
  await expect(page).not.toHaveURL(/opp=/);

  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-breakpoint-id]').first().getByRole('link', { name: '科技体检' }).click();
  await expect(page.locator('#sim-tech-audit')).toBeVisible();
  await assertHeadingInView('dashboard card 1280', true);

  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 390, height: 844 } });
  await page.locator('[data-breakpoint-id]').first().getByRole('link', { name: '科技体检' }).click();
  await expect(page.locator('#sim-tech-audit')).toBeVisible();
  await assertHeadingInView('dashboard card 390', true);
  await audit.locator('.sta-head').getByRole('button', { name: '清除对手' }).click();
  await expect(page).not.toHaveURL(/opp=/);

  await openRoute(page, '/dashboards/breakpoints', '#dash-combat-breakpoints', { viewport: { width: 390, height: 844 } });
  await page.getByRole('link', { name: '去科技模拟器体检任意对位' }).click();
  await expect(page.locator('#sim-tech-audit')).toBeVisible();
  await assertHeadingInView('dashboard top CTA 390', false);
});

test('simulator eager above-the-fold icons stay bounded while dropdown options & lower panels stay lazy (issue 2618)', async ({ page }) => {
  await openRoute(page, '/simulator?u=38&civ=Franks&age=3', '[data-t="simw-live-card"]', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const simStats = await page.evaluate(() => {
    const eagerImgs = [...document.querySelectorAll<HTMLImageElement>('img.uico[loading="eager"], img.ico[loading="eager"]')];
    const leadIcon = document.querySelector<HTMLImageElement>('.simw-live-who img.uico');
    const lowerEager = [...document.querySelectorAll<HTMLImageElement>('#sim-full-result img.uico[loading="eager"], #sim-tech-audit img.uico[loading="eager"], #sim-tech-audit img.ico[loading="eager"]')];
    return {
      eagerCount: eagerImgs.length,
      allSquare: eagerImgs.every((img) => Number(img.getAttribute('width')) > 0 && img.getAttribute('width') === img.getAttribute('height')),
      leadLoading: leadIcon?.getAttribute('loading'),
      leadDecoding: leadIcon?.getAttribute('decoding'),
      leadPriority: leadIcon?.getAttribute('fetchpriority'),
      lowerEagerCount: lowerEager.length,
    };
  });
  expect(simStats.eagerCount).toBeGreaterThan(0);
  expect(simStats.eagerCount).toBeLessThanOrEqual(19);
  expect(simStats.allSquare).toBe(true);
  expect(simStats.leadLoading).toBe('eager');
  expect(simStats.leadDecoding).toBe('sync');
  expect(simStats.leadPriority).toBe('high');
  expect(simStats.lowerEagerCount).toBe(0);

  await page.locator('.simw-tech-row input[type="checkbox"]').first().check();
  await expect(page.locator('.simw-tech-row input[type="checkbox"]').first()).toBeChecked();

  const unitTrigger = page.locator('.unitpick .cp-trigger').first();
  await expect(unitTrigger.locator('img.uico')).toHaveAttribute('loading', 'eager');
  await unitTrigger.click();
  await expect(page.locator('.up-opt img.uico').first()).toHaveAttribute('loading', 'lazy');
});
