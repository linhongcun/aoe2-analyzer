import { expect, test, type Page } from '@playwright/test';
import { toolMatrix } from './helpers/toolMatrix1686';
import { guardPage, noOverflow, setTheme, wrappedNums } from './v0290-helpers';

guardPage();

toolMatrix('科技模拟器工作台', {
  route: '/simulator',
  ready: '#simwork .simtab',
  regions: ['[data-t="simw-config"]', '.sim-summary', '.simtab'],
  target: null,
  copy: 'enabled',
});

async function pickUnit(page: Page, query: string, unitId: number) {
  await page.locator('#simunit').click();
  const dialog = page.getByRole('dialog', { name: '单位', exact: true });
  await dialog.getByRole('combobox').fill(query);
  await dialog.locator(`[role="option"][data-unit="${unitId}"]`).click();
  await expect(dialog).toHaveCount(0);
}

async function pickCiv(page: Page, id: string, en: string) {
  await page.locator(`#${id}`).click();
  const dialog = page.getByRole('dialog').last();
  await dialog.getByRole('combobox').fill(en);
  await dialog.locator(`[role="option"][data-civ="${en}"]`).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(`#${id}`)).toHaveAttribute('data-value', en);
}

async function assertDefaultKnightFranks(page: Page) {
  await expect(page.locator('#simhub .sim-row')).toHaveCount(0);
  await expect(page.locator('#simunit')).toContainText('骑士');
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('#simage')).toHaveAttribute('data-value', '4');
  const hpRow = page.locator('#simwork .simtab tr', { hasText: '生命值' });
  await expect(hpRow).toContainText('100');
  await expect(hpRow).toContainText('+20');
  await expect(hpRow).toContainText('120');
  await expect(page.locator('#simwork .sim-summary-title')).toContainText('0 项');
}

test.describe('Issue 1912 断言 1–3：默认首屏、几何坐标与勾选锻造实时联动', () => {
  for (const vp of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const theme of ['light', 'dark'] as const) {
      test(`默认示例首屏与几何坐标 ${vp.width}×${vp.height} ${theme}`, async ({ page }) => {
        await setTheme(page, theme);
        await page.setViewportSize(vp);
        await page.goto('./#/simulator');
        await expect(page.locator('#simwork .simtab')).toBeVisible();
        await expect(page).toHaveURL(/#\/simulator$/);
        await assertDefaultKnightFranks(page);

        const forgingRow = page.locator('#simwork label.simt', { hasText: '锻造' });
        await expect(forgingRow).toBeVisible();
        const forgingBox = await forgingRow.boundingBox();
        expect(forgingBox).toBeTruthy();

        if (vp.width === 1280) {
          expect(forgingBox!.y + forgingBox!.height).toBeLessThanOrEqual(vp.height);
          const atkRow = page.locator('#simwork .simtab tr', { hasText: '攻击力' });
          const atkBox = await atkRow.boundingBox();
          expect(atkBox).toBeTruthy();
          expect(atkBox!.y + atkBox!.height).toBeLessThanOrEqual(vp.height);
          await expect(page.locator('[data-t="simw-sticky-summary"]')).toBeHidden();
        } else {
          const dockBox = await page.locator('#simwork header.tool-head .tool-head-actions').boundingBox();
          expect(dockBox).toBeTruthy();
          expect(forgingBox!.y + forgingBox!.height).toBeLessThanOrEqual(dockBox!.y);
          const summaryBox = await page.locator('[data-t="simw-sticky-summary"]').boundingBox();
          expect(summaryBox).toBeTruthy();
          expect(summaryBox!.y + summaryBox!.height).toBeLessThan(forgingBox!.y);
        }

        // 断言 3：勾选锻造后属性表与摘要条同步
        await forgingRow.locator('input[type="checkbox"]').check();
        const atkRow = page.locator('#simwork .simtab tr', { hasText: '攻击力' });
        await expect(atkRow).toContainText('10');
        await expect(atkRow).toContainText('+1');
        await expect(atkRow).toContainText('11');
        const summaryCard = page.locator('#simwork .sim-summary');
        await expect(summaryCard).toContainText('1 项');
        await expect(summaryCard).toContainText('150');
        await expect(summaryCard).toContainText('50');
        if (vp.width === 390) {
          const bar = page.locator('[data-t="simw-sticky-summary"]');
          const atkCell = bar.locator('[data-stat="atk"]');
          await expect(atkCell).toContainText('11');
          await expect(atkCell).toContainText('+1');
          await expect(bar.locator('[data-t="simw-sum-research"]')).toContainText('1 项');
        }
      });
    }
  }
});

test('Issue 1912 断言 4：四宽零溢出、.num/.nw 单行、44×44 触控目标与 >=12px 字号', async ({ page }) => {
  await setTheme(page, 'light');
  for (const vp of [
    { width: 1280, height: 900 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    // 360 宽用含射程五列 + 五个预设 + 对照的不列颠步弓手检验极限布局
    const url = vp.width === 360 ? './#/simulator?u=4&civ=Britons&age=4&techs=199,200,201&cmp=Ethiopians' : './#/simulator';
    await page.goto(url);
    await expect(page.locator('#simwork .simtab')).toBeVisible();
    await noOverflow(page);
    expect(await wrappedNums(page, '#simwork'), `wrapped .num @${vp.width}`).toEqual([]);

    const audit = await page.locator('#simwork').evaluate((root) => {
      const wrappedNw: string[] = [];
      root.querySelectorAll<HTMLElement>('.nw').forEach((el) => {
        if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return;
        const rects = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
        const tops = rects.map((r) => r.top);
        if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 6) wrappedNw.push((el.textContent ?? '').trim());
      });

      const smallFont: string[] = [];
      const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const el = n.parentElement;
        if (!el || (!el.offsetParent && getComputedStyle(el).position !== 'fixed')) continue;
        const style = getComputedStyle(el);
        if (style.position === 'absolute' && style.width === '1px') continue;
        const fs = parseFloat(style.fontSize);
        if (fs < 12 - 0.1) smallFont.push(`${fs}:${n.textContent.trim().slice(0, 12)}`);
      }

      const smallTargets: string[] = [];
      const isDesktop = window.innerWidth > 700;
      root.querySelectorAll<HTMLElement>('button, a[href], select, label.simt').forEach((el) => {
        if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return;
        if (el.matches('label.simt a.tlink')) return;
        if (el.matches('.sim-summary-link')) return;
        if (el.closest('.crumbs-row')) return;
        if (isDesktop && el.closest('.tool-head-actions')) return;
        const r = el.getBoundingClientRect();
        if (r.width < 43.5 || r.height < 43.5) {
          smallTargets.push(`${el.tagName}.${el.className}(${Math.round(r.width)}x${Math.round(r.height)}):${(el.textContent ?? '').trim().slice(0, 12)}`);
        }
      });
      return { wrappedNw, smallFont, smallTargets };
    });

    expect(audit.wrappedNw, `.nw wrapped @${vp.width}`).toEqual([]);
    expect(audit.smallFont, `font < 12px @${vp.width}`).toEqual([]);
    expect(audit.smallTargets, `target < 44x44 @${vp.width}`).toEqual([]);

    if (vp.width === 360) {
      await expect(page.locator('[data-t="simw-sticky-summary"] .simw-sum-stats')).toHaveAttribute('data-cols', '5');
      const presetTops = await page.locator('#simwork .simw-presets button').evaluateAll((btns) => btns.map((b) => Math.round(b.getBoundingClientRect().top)));
      expect(Math.max(...presetTops) - Math.min(...presetTops)).toBeLessThanOrEqual(2);
    }
  }
});

test('Issue 1912 断言 5–6：选择器契约与页内连续换单位（骑士 -> 步弓手）', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();

  // 无原生 <select>，文明与时代选择器均唯一且为自定义触发按钮
  await expect(page.locator('#simwork select')).toHaveCount(0);
  await expect(page.locator('#simwork button#simage')).toHaveCount(1);
  await expect(page.locator('#simciv')).toHaveCount(1);

  // UnitPicker 无搜索时前 3 项：法兰克独特单位（掷斧兵）、村民、民兵；拼音命中；同名战车消歧
  await page.locator('#simunit').click();
  const dialog = page.getByRole('dialog', { name: '单位', exact: true });
  const options = dialog.locator('[role="option"]');
  await expect(options.nth(0)).toContainText('掷斧兵');
  await expect(options.nth(1)).toContainText('村民');
  await expect(options.nth(2)).toContainText('民兵');

  const combo = dialog.getByRole('combobox');
  await combo.fill('bugongshou');
  await expect(options.first()).toContainText('步弓手');
  await expect(options.first()).toContainText('拼音命中');

  await combo.fill('战车');
  await expect(dialog.locator('[role="option"][data-unit="1962"]')).toContainText('蜀');
  await expect(dialog.locator('[role="option"][data-unit="1759"]')).toContainText('孟加拉');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // 断言 6：法兰克骑士勾锻造 -> 换步弓手
  await page.locator('#simwork label.simt', { hasText: '锻造' }).locator('input').check();
  await pickUnit(page, '步弓手', 4);
  await expect(page).toHaveURL(/#\/simulator\?/);
  await expect(page.locator('#simciv')).toContainText('法兰克');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已取消 1 项不适用的科技：锻造。');
  await expect(page.locator('#simwork .sim-summary-title')).toContainText('0 项');
  await expect(page.locator('#simwork label.simt', { hasText: '护腕' })).toHaveCount(0);
  await expect(page.locator('#simwork label.simt', { hasText: '扳指' })).toHaveCount(0);

  // 勾箭羽：攻击力 5、射程 5，且勾科技不清除提示条
  await page.locator('#simwork label.simt', { hasText: '箭羽' }).locator('input').check();
  await expect(page.locator('#simwork .simtab tr', { hasText: '攻击力' })).toContainText('5');
  await expect(page.locator('#simwork .simtab tr', { hasText: '射程' })).toContainText('5');
  await expect(page.locator('[data-t="simw-notice"]')).toHaveText('已取消 1 项不适用的科技：锻造。');
});

test('Issue 1912 断言 7–8：自动切文明、档位/形态单选组键盘与 390/360 同行、390 吸顶与看完整结果聚焦', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();

  // 法兰克骑士 -> 保加利亚骑兵（1225）
  await pickUnit(page, '保加利亚骑兵', 1225);
  await expect(page.locator('[data-t="simw-notice"]')).toContainText('法兰克无法训练保加利亚骑兵，已自动切换为保加利亚');
  await expect(page.locator('#simciv')).toContainText('保加利亚');

  const tierGroup = page.getByRole('radiogroup', { name: '普通或精锐', exact: true });
  const formGroup = page.getByRole('radiogroup', { name: '单位形态', exact: true });
  await expect(tierGroup.getByRole('radio', { name: '普通' })).toHaveAttribute('aria-checked', 'true');
  await expect(formGroup.getByRole('radio', { name: '骑乘形态' })).toHaveAttribute('aria-checked', 'true');

  // 方向键切换形态至下马步兵并展示子形态造价归属说明
  await formGroup.getByRole('radio', { name: '骑乘形态' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(formGroup.getByRole('radio', { name: '下马步兵' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-t="sim-form-cost-note"]')).toContainText('无独立训练造价');

  // 390 与 360 宽下档位与形态两组同行且零溢出
  for (const vp of [
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    const tBox = await tierGroup.boundingBox();
    const fBox = await formGroup.boundingBox();
    expect(tBox && fBox).toBeTruthy();
    expect(Math.abs(tBox!.y - fBox!.y)).toBeLessThanOrEqual(2);
    await noOverflow(page);
  }

  // 土耳其掷矛手（7）点精锐 -> 自动切亚美尼亚
  await page.setViewportSize({ width: 1280, height: 900 });
  await pickUnit(page, '掷矛手', 7);
  await pickCiv(page, 'simciv', 'Turks');
  await page.getByRole('radiogroup', { name: '普通或精锐' }).getByRole('radio', { name: '精锐' }).click();
  await expect(page.locator('[data-t="simw-notice"]')).toContainText('已自动切换为亚美尼亚');
  await expect(page.locator('#simciv')).toContainText('亚美尼亚');

  // 断言 8：390 宽吸顶坐标与点「看完整结果」滚动聚焦
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./#/simulator');
  await expect(page.locator('#simwork .simtab')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 520, behavior: 'instant' }));
  const topbarBox = await page.locator('header.topbar').boundingBox();
  const stickyBox = await page.locator('[data-t="simw-sticky-summary"]').boundingBox();
  expect(topbarBox && stickyBox).toBeTruthy();
  expect(Math.abs(stickyBox!.y - (topbarBox!.y + topbarBox!.height))).toBeLessThanOrEqual(1.5);

  await page.getByRole('button', { name: '看完整结果' }).click();
  await expect(page.locator('#sim-result-heading')).toBeFocused();
  await expect
    .poll(async () => {
      const topbar = await page.locator('header.topbar').boundingBox();
      const heading = await page.locator('#sim-result-heading').boundingBox();
      return heading && topbar ? heading.y - (topbar.y + topbar.height) : -999;
    })
    .toBeGreaterThanOrEqual(-1);
});
