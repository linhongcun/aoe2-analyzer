/** issue 2229 评审 ShareImage 授权范围：复制回执绑定当前目标与单调序号。
 * 覆盖同页乱序回调、PageMeta 切对象（及切回）、PK 换预算与绘图错误严格分离。 */
import { expect, test, type Page } from './fixtures';

const copyButton = (page: Page) => page.getByRole('button', { name: /复制页面链接|链接已复制/ });
const failureAlert = (page: Page) => page.locator('[data-t="share-copy-failure"]');

type CopyScript = 'reject' | 'resolve' | 'deferred';

async function mockClipboard(page: Page, script: CopyScript): Promise<void> {
  await page.evaluate((mode) => {
    const win = window as unknown as { copyResolvers: Array<() => void>; copyRejecters: Array<(e: unknown) => void> };
    win.copyResolvers = [];
    win.copyRejecters = [];
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () => {
          if (mode === 'resolve') return Promise.resolve();
          if (mode === 'reject') return Promise.reject(new DOMException('denied', 'NotAllowedError'));
          return new Promise<void>((resolve, reject) => {
            win.copyResolvers.push(resolve);
            win.copyRejecters.push(reject);
          });
        },
      },
    });
  }, script);
}

async function settleCopy(page: Page, index: number, outcome: 'success' | 'failure'): Promise<void> {
  await page.evaluate(
    ([i, o]) => {
      const win = window as unknown as { copyResolvers: Array<() => void>; copyRejecters: Array<(e: unknown) => void> };
      if (o === 'success') win.copyResolvers[i]?.();
      else win.copyRejecters[i]?.(new DOMException('denied', 'NotAllowedError'));
    },
    [index, outcome] as const,
  );
}

test('同页连点乱序回调仅最近一次请求落定且成功失败绝不并存', async ({ page, openHash }) => {
  await openHash('/civ/Franks', { ready: '.page-share', viewport: { width: 1280, height: 900 } });
  await expect(copyButton(page)).toBeVisible();
  await mockClipboard(page, 'deferred');

  await copyButton(page).click();
  await copyButton(page).click();
  await settleCopy(page, 1, 'failure');
  await expect(failureAlert(page)).toHaveText('复制失败，请使用下方链接');
  await settleCopy(page, 0, 'success');
  await page.waitForTimeout(150);
  await expect(failureAlert(page)).toHaveText('复制失败，请使用下方链接');
  await expect(copyButton(page)).toHaveText('复制页面链接');

  await copyButton(page).click();
  await copyButton(page).click();
  await settleCopy(page, 3, 'success');
  await expect(copyButton(page)).toHaveText('链接已复制');
  await expect(failureAlert(page)).toHaveCount(0);
  await settleCopy(page, 2, 'failure');
  await page.waitForTimeout(150);
  await expect(copyButton(page)).toHaveText('链接已复制');
  await expect(failureAlert(page)).toHaveCount(0);
});

test('PageMeta 切换对象与切回后旧失败回执与手动框绝不复活', async ({ page, openHash }) => {
  await openHash('/civ/Franks', { ready: '.page-share', viewport: { width: 1280, height: 900 } });
  await mockClipboard(page, 'reject');
  await copyButton(page).click();
  await expect(failureAlert(page)).toBeVisible();
  await expect(page.locator('.page-share a[href*="/civ/Franks"]')).toBeVisible();

  await page.evaluate(() => { window.location.hash = '#/civ/Britons'; });
  await expect(page).toHaveURL(/#\/civ\/Britons/);
  await expect(failureAlert(page)).toHaveCount(0);
  await expect(copyButton(page)).toHaveText('复制页面链接');

  await page.evaluate(() => { window.location.hash = '#/civ/Franks'; });
  await expect(page).toHaveURL(/#\/civ\/Franks/);
  await expect(failureAlert(page)).toHaveCount(0);
  await expect(copyButton(page)).toHaveText('复制页面链接');
});

test('复制反馈绝不覆盖真实绘图错误且失败手动备用链接保留', async ({ page, openHash }) => {
  await openHash('/tech/12', { ready: '.page-share', viewport: { width: 1280, height: 900 } });
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    (window as unknown as { restoreGetContext: () => void }).restoreGetContext = () => {
      HTMLCanvasElement.prototype.getContext = original;
    };
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
  });
  await page.getByRole('button', { name: '生成分享图', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '浏览器不支持图片绘制' })).toBeVisible();

  await mockClipboard(page, 'resolve');
  await copyButton(page).click();
  await expect(copyButton(page)).toHaveText('链接已复制');
  await expect(page.getByRole('alert').filter({ hasText: '浏览器不支持图片绘制' })).toBeVisible();

  await mockClipboard(page, 'reject');
  await copyButton(page).click();
  await expect(failureAlert(page)).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: '浏览器不支持图片绘制' })).toBeVisible();
  await expect(page.locator('.page-share a[href*="/tech/12"]')).toBeVisible();
});

test('PK 换预算后旧复制成功回执绝不复活且再复制以新地址为准', async ({ page, context, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/duel?m=r&bud=1500', { ready: '[data-t="duel-compare-a"]', viewport: { width: 1280, height: 900 } });
  await expect(copyButton(page).first()).toBeVisible();
  await copyButton(page).first().click();
  await expect(copyButton(page).first()).toHaveText('链接已复制');

  await page.locator('#duel-bud').fill('1501');
  await expect(page.locator('[data-t="pk-budget-summary"]').first()).toContainText('预算 1501');
  await expect(copyButton(page).first()).toHaveText('复制页面链接');

  await copyButton(page).first().click();
  await expect(copyButton(page).first()).toHaveText('链接已复制');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('bud=1501');
});
