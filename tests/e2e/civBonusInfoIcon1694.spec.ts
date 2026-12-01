import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const row = (page: import('@playwright/test').Page, id: string) => page.locator(`[data-bonus-id="${id}"]`);
test.describe('civ bonus info icon', () => {
  test('Wei and Gurjaras use the same icon-only entry across the 600/601 boundary', async ({ page }) => {
    for (const width of [360, 390, 600, 601, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const civ of ['Wei', 'Gurjaras'] as const) {
        await page.goto(`./#/civ/${civ}`);
        const rows = page.locator('.brow');
        await expect(rows.first()).toBeVisible();
        expect(await rows.count()).toBe(4);
        for (const item of await rows.all()) {
          const sentence = await item.locator('.brow-t').innerText();
          const button = item.getByRole('button', { name: `作用与依据：${sentence}`, exact: true });
          await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
          await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
          await expect(button.locator('svg')).toBeVisible();
          expect((await button.innerText()).trim()).toBe('');
          const box = await button.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
          const iconBox = await button.locator('svg').boundingBox();
          expect(iconBox?.width).toBeCloseTo(18, 1);
          expect(iconBox?.height).toBeCloseTo(18, 1);
          await expect(button).not.toHaveAttribute('title', /.*/u);
          await button.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
          expect(
            await button.evaluate((element) => {
              const rect = element.getBoundingClientRect();
              return [
                [rect.left + rect.width / 2, rect.top + 1],
                [rect.left + rect.width / 2, rect.bottom - 1],
                [rect.left + 1, rect.top + rect.height / 2],
                [rect.right - 1, rect.top + rect.height / 2],
              ].every(([x, y]) => {
                const hit = document.elementFromPoint(x, y);
                return hit === element || element.contains(hit);
              });
            }),
          ).toBe(true);
        }
        await expect(page.locator('.civ-bonus-hint-wide')).toHaveCount(0);
        await expect(page.locator('.civ-bonus-hint-narrow')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    }
  });

  test('team dialog keyboard Enter and Space open with focus return', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/civ/Britons');
    const team = row(page, 'Britons-team').getByRole('button');
    const teamTip = page.locator('#bonus-action-tip-Britons-team');
    for (const key of ['Enter', 'Space'] as const) {
      await team.focus();
      await page.keyboard.press(key);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('不列颠 · 团队加成');
      await expect(dialog.locator('.civ-bonus-dialog-original')).toHaveText('靶场工作速度 +10%');
      await page.keyboard.press('Escape');
      await expect(team).toBeFocused();
      await expect(teamTip).toBeVisible();
      await expect(page).toHaveURL(/#\/civ\/Britons$/u);
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme} tooltip tracks mouse and keyboard, suppresses after Escape`, async ({ page }) => {
      await page.addInitScript((pref) => localStorage.setItem('aoe2-theme', pref), theme);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto('./#/civ/Wei');
      const trigger = row(page, 'Wei-0').getByRole('button', { name: /作用与依据/u });
      const tip = page.locator('#bonus-action-tip-Wei-0');
      await trigger.hover();
      await expect(tip).toBeVisible();
      await expect(tip).toHaveText('查看作用与依据');
      await expect(tip).toHaveAttribute('role', 'tooltip');
      await expect(tip).toHaveAttribute('data-placement', 'top');
      await expect(trigger).toHaveAttribute('aria-describedby', 'bonus-action-tip-Wei-0');
      const buttonBox = await trigger.boundingBox();
      const tipBox = await tip.boundingBox();
      const bubbleBox = await tip.locator('.civ-bonus-action-tip-bubble').boundingBox();
      expect(buttonBox).toBeTruthy();
      expect(tipBox).toBeTruthy();
      expect(bubbleBox).toBeTruthy();
      expect(Math.abs(tipBox!.x + tipBox!.width - (buttonBox!.x + buttonBox!.width))).toBeLessThanOrEqual(1);
      expect(bubbleBox!.y + bubbleBox!.height).toBeLessThanOrEqual(buttonBox!.y + 1);
      expect(tipBox!.x).toBeGreaterThanOrEqual(0);
      expect(tipBox!.y).toBeGreaterThanOrEqual(0);
      expect(tipBox!.x + tipBox!.width).toBeLessThanOrEqual(1280);
      expect(tipBox!.y + tipBox!.height).toBeLessThanOrEqual(900);
      const axe = await new AxeBuilder({ page }).include('#bonus-action-tip-Wei-0').withRules(['color-contrast']).analyze();
      expect(axe.violations).toEqual([]);

      await tip.hover();
      await expect(tip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(tip).toHaveCount(0);
      await trigger.hover();
      await page.waitForTimeout(30);
      await expect(tip).toHaveCount(0);
      await page.mouse.move(tipBox!.x + tipBox!.width / 2, tipBox!.y + tipBox!.height / 2);
      await trigger.hover();
      await page.waitForTimeout(30);
      await expect(tip).toHaveCount(0);
      await page.mouse.move(8, 8);
      await trigger.hover();
      await expect(tip).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(tip).toHaveCount(0);
      await expect(trigger).not.toHaveAttribute('aria-describedby', /.*/u);

      await trigger.focus();
      await expect(tip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(tip).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await page.waitForTimeout(160);
      await expect(tip).toHaveCount(0);
      await page.keyboard.press('Tab');
      await expect(trigger).not.toBeFocused();

      await trigger.hover();
      await tip.hover();
      await expect(tip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(tip).toHaveCount(0);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -8, y: Math.round(tipBox!.y + tipBox!.height / 2), pointerType: 'mouse' });
      await trigger.hover();
      await expect(tip).toBeVisible();
      await page.mouse.move(8, 8);
      await expect(tip).toHaveCount(0);

      await trigger.focus();
      await expect(tip).toBeVisible();
    });
  }

  test('tooltip flips below the button near the viewport top', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 520 });
    await page.goto('./#/civ/Wei');
    const trigger = row(page, 'Wei-0').getByRole('button', { name: /作用与依据/u });
    await trigger.evaluate((element) => {
      element.scrollIntoView({ block: 'start' });
      element.focus();
    });
    const tip = page.locator('#bonus-action-tip-Wei-0');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveAttribute('data-placement', 'bottom');
    const buttonBox = await trigger.boundingBox();
    const tipBox = await tip.boundingBox();
    const bubbleBox = await tip.locator('.civ-bonus-action-tip-bubble').boundingBox();
    expect(buttonBox).toBeTruthy();
    expect(tipBox).toBeTruthy();
    expect(bubbleBox).toBeTruthy();
    expect(bubbleBox!.y).toBeGreaterThanOrEqual(buttonBox!.y + buttonBox!.height - 1);
    expect(tipBox!.x).toBeGreaterThanOrEqual(0);
    expect(tipBox!.y).toBeGreaterThanOrEqual(0);
    expect(tipBox!.x + tipBox!.width).toBeLessThanOrEqual(1280);
    expect(tipBox!.y + tipBox!.height).toBeLessThanOrEqual(520);
    expect(
      await tip.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return hit === element || element.contains(hit);
      }),
    ).toBe(true);
  });

  test('mouse click opens the original dialog and hides the row tooltip', async ({ page }) => {
    await page.goto('./#/civ/Wei');
    const trigger = row(page, 'Wei-0').getByRole('button', { name: /作用与依据/u });
    const tip = page.locator('#bonus-action-tip-Wei-0');
    await trigger.hover();
    await expect(tip).toBeVisible();
    await trigger.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(tip).toHaveCount(0);
  });

  test('Wei full detail routes and Gurjaras rows open row by row', async ({ page }) => {
    const wei = [
      ['0', '每研究一次经济升级，可免费获得一位村民'],
      ['1', '黑光铠骑兵和鲜卑掠骑兵在城堡/帝王时代的生命值 +20/30%'],
      ['2', '牵引抛石机和楼船费用 -25%'],
      ['team', '骑兵对攻城武器的攻击力 +2'],
    ] as const;
    for (const [idx, text] of wei) {
      await page.goto('./#/civ/Wei');
      const trigger = row(page, `Wei-${idx}`).getByRole('button', { name: /作用与依据/u });
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const detail = dialog.getByRole('link', { name: '查看完整详情' });
      await expect(detail).toHaveAttribute('href', new RegExp(`/civ/Wei/bonus/${idx}(?:$|[?#])`, 'u'));
      await detail.click();
      await expect(page).toHaveURL(new RegExp(`#\\/civ\\/Wei\\/bonus\\/${idx}$`, 'u'));
      await expect(page.locator('.dhead h1')).toContainText(text);
      await expect(page.getByRole('link', { name: '返回 魏 文明页' })).toBeVisible();
    }

    await page.goto('./#/civ/Gurjaras');
    const ordinary = row(page, 'Gurjaras-2').getByRole('button', { name: /作用与依据/u });
    await ordinary.focus();
    await page.keyboard.press('Enter');
    const ordinaryDialog = page.getByRole('dialog');
    await expect(ordinaryDialog).toBeVisible();
    await ordinaryDialog.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(ordinary).toBeFocused();

    const team = row(page, 'Gurjaras-team').getByRole('button', { name: /作用与依据/u });
    await team.focus();
    await page.keyboard.press('Space');
    const teamDialog = page.getByRole('dialog');
    await expect(teamDialog).toBeVisible();
    await expect(teamDialog).toContainText('瞿折罗 · 团队加成');
    await page.keyboard.press('Escape');
    await expect(team).toBeFocused();
  });

  test('simulated touch opens the original dialog in one tap without a tooltip step', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 900 } });
    const touchPage = await context.newPage();
    await touchPage.goto('./#/civ/Wei');
    const trigger = row(touchPage, 'Wei-0').getByRole('button', { name: /作用与依据/u });
    const box = await trigger.boundingBox();
    expect(box).toBeTruthy();
    await touchPage.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(touchPage.getByRole('dialog')).toBeVisible();
    await expect(touchPage.locator('#bonus-action-tip-Wei-0')).toHaveCount(0);
    await context.close();
  });
});
