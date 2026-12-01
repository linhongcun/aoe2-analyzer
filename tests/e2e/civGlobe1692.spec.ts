import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on('pageerror', (error) => messages.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') messages.push(message.text());
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function waitForTwoFrames(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function zoomToHighResolutionThreshold(page: Page) {
  const zoomIn = page.getByTestId('globe-controls').getByRole('button', { name: '放大视图', exact: true });
  for (let i = 0; i < 4; i++) await zoomIn.click();
}

test('4K 色图仅在实际高度达到门槛后请求，且每个场景至多一次', async ({ page }) => {
  const highResRequests: string[] = [];
  const highResResponses: number[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/img/globe/earth-day-4k.webp')) highResRequests.push(request.url());
  });
  page.on('response', (response) => {
    if (response.url().includes('/img/globe/earth-day-4k.webp')) highResResponses.push(response.status());
  });

  await page.goto('./#/civs?view=globe');
  await expect(page.locator('.civ-globe-canvas')).toBeVisible();
  await expect.poll(() => highResRequests.length + highResResponses.length).toBe(0);

  const zoomIn = page.getByTestId('globe-controls').getByRole('button', { name: '放大视图', exact: true });
  for (let i = 0; i < 3; i++) await zoomIn.click();
  await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
  await waitForTwoFrames(page);
  expect(highResRequests).toEqual([]);

  await zoomIn.click();
  await expect.poll(() => highResResponses.length).toBe(1);
  expect(highResResponses).toEqual([200]);
  await waitForTwoFrames(page);

  await page.getByTestId('globe-controls').getByRole('button', { name: '缩小视图', exact: true }).click();
  await zoomIn.click();
  await waitForTwoFrames(page);
  expect(highResRequests).toHaveLength(1);
});

test('省流量模式或最大纹理边长不足时不请求 4K 色图', async ({ browser }) => {
  for (const gate of ['save-data', 'texture-size'] as const) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const highResRequests: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text());
    });
    page.on('request', (request) => {
      if (request.url().includes('/img/globe/earth-day-4k.webp')) highResRequests.push(request.url());
    });

    if (gate === 'save-data') {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } });
      });
    } else {
      await page.addInitScript(() => {
        if (typeof WebGL2RenderingContext === 'undefined') return;
        const prototype = WebGL2RenderingContext.prototype;
        const getParameter = prototype.getParameter;
        prototype.getParameter = function (parameter) {
          return parameter === 0x0d33 ? 2048 : getParameter.call(this, parameter);
        };
      });
    }

    try {
      await page.goto('./#/civs?view=globe');
      await expect(page.locator('.civ-globe-canvas')).toBeVisible();
      await zoomToHighResolutionThreshold(page);
      await expect(page.getByTestId('civ-globe-stage')).toHaveAttribute('data-near-zoom', 'true');
      await page.waitForLoadState('networkidle');
      expect(highResRequests, gate).toEqual([]);
      expect(pageErrors, gate).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('4K 请求或解码失败保留 2K、无全局降级且不重试', async ({ browser }) => {
  for (const failure of ['http', 'decode'] as const) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const warnings: string[] = [];
    const highResRequests: string[] = [];
    const highResResponses: number[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        const expectedHttpFailure = failure === 'http'
          && message.text() === 'Failed to load resource: the server responded with a status of 404 (Not Found)';
        if (!expectedHttpFailure) pageErrors.push(message.text());
      }
      if (message.type() === 'warning') warnings.push(message.text());
    });
    page.on('request', (request) => {
      if (request.url().includes('/img/globe/earth-day-4k.webp')) highResRequests.push(request.url());
    });
    page.on('response', (response) => {
      if (response.url().includes('/img/globe/earth-day-4k.webp')) highResResponses.push(response.status());
    });
    await page.route('**/earth-day-4k.webp', async (route) => {
      await route.fulfill({
        status: failure === 'http' ? 404 : 200,
        contentType: 'image/webp',
        body: failure === 'http' ? 'not found' : 'not a WebP image',
      });
    });

    try {
      await page.goto('./#/civs?view=globe');
      await expect(page.locator('.civ-globe-canvas')).toBeVisible();
      await zoomToHighResolutionThreshold(page);
      await expect.poll(() => highResRequests.length).toBe(1);
      await page.waitForLoadState('networkidle');
      await expect.poll(() => warnings.some((warning) => warning.includes('request or image decode failed'))).toBe(true);
      expect(highResResponses, failure).toEqual([failure === 'http' ? 404 : 200]);
      await expect(page.getByTestId('globe-webgl-fallback')).toHaveCount(0);
      await expect(page.locator('.civ-globe-canvas')).toBeVisible();
      await page.getByTestId('globe-controls').getByRole('button', { name: '缩小视图', exact: true }).click();
      await page.getByTestId('globe-controls').getByRole('button', { name: '放大视图', exact: true }).click();
      await waitForTwoFrames(page);
      expect(highResRequests, failure).toHaveLength(1);
      expect(pageErrors, failure).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('INVALID_OPERATION 与 OUT_OF_MEMORY 上传错误保留 2K 且不重试', async ({ browser }) => {
  for (const errorCode of [0x0502, 0x0505] as const) {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const warnings: string[] = [];
    const pageErrors: string[] = [];
    const highResRequests: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') pageErrors.push(message.text());
      if (message.type() === 'warning') warnings.push(message.text());
    });
    await page.addInitScript((injectedErrorCode: number) => {
      if (typeof WebGL2RenderingContext === 'undefined') return;
      const prototype = WebGL2RenderingContext.prototype;
      const originalImageUpload = prototype.texImage2D as unknown as (this: WebGL2RenderingContext, ...args: unknown[]) => void;
      const originalSubImageUpload = prototype.texSubImage2D as unknown as (this: WebGL2RenderingContext, ...args: unknown[]) => void;
      const originalGetError = prototype.getError;
      let uploadErrorPending = false;
      const markHighResUpload = (args: unknown[]) => {
        const source = args[args.length - 1] as { width?: number; height?: number } | undefined;
        if (source?.width === 4096 && source.height === 2048) uploadErrorPending = true;
      };
      prototype.texImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        originalImageUpload.apply(this, args);
        markHighResUpload(args);
      } as typeof prototype.texImage2D;
      prototype.texSubImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        originalSubImageUpload.apply(this, args);
        markHighResUpload(args);
      } as typeof prototype.texSubImage2D;
      prototype.getError = function () {
        if (uploadErrorPending) {
          uploadErrorPending = false;
          return injectedErrorCode;
        }
        return originalGetError.call(this);
      };
    }, errorCode);

    page.on('request', (request) => {
      if (request.url().includes('/img/globe/earth-day-4k.webp')) highResRequests.push(request.url());
    });

    try {
      await page.goto('./#/civs?view=globe');
      await expect(page.locator('.civ-globe-canvas')).toBeVisible();
      await zoomToHighResolutionThreshold(page);
      await expect.poll(() => highResRequests.length).toBe(1);
      const errorHex = `0x${errorCode.toString(16).padStart(4, '0')}`;
      await expect.poll(() => warnings.join('\n')).toContain(`observed WebGL errors: ${errorHex}`);
      await expect(page.getByTestId('globe-webgl-fallback')).toHaveCount(0);
      await expect(page.locator('.civ-globe-canvas')).toBeVisible();
      await page.getByTestId('globe-controls').getByRole('button', { name: '缩小视图', exact: true }).click();
      await page.getByTestId('globe-controls').getByRole('button', { name: '放大视图', exact: true }).click();
      await waitForTwoFrames(page);
      expect(highResRequests).toHaveLength(1);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test('场景销毁后到达的 4K 结果不再挂载到地球', async ({ page }) => {
  const highResRequests: string[] = [];
  const highResResponses: number[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/img/globe/earth-day-4k.webp')) highResRequests.push(request.url());
  });
  page.on('response', (response) => {
    if (response.url().includes('/img/globe/earth-day-4k.webp')) highResResponses.push(response.status());
  });
  await page.addInitScript(() => {
    const heldLoadCallbacks: Array<() => void> = [];
    Object.defineProperty(window, '__heldHighResLoadCount', { get: () => heldLoadCallbacks.length });
    Object.defineProperty(window, '__releaseHighResLoad', {
      value: () => heldLoadCallbacks.splice(0).forEach((callback) => callback()),
    });
    const originalAddEventListener = HTMLImageElement.prototype.addEventListener;
    HTMLImageElement.prototype.addEventListener = function (type, listener, options) {
      if (type !== 'load') return originalAddEventListener.call(this, type, listener, options);
      const wrappedListener: EventListener = (event) => {
        if (this.src.includes('/img/globe/earth-day-4k.webp')) {
          heldLoadCallbacks.push(() => {
            if (typeof listener === 'function') listener.call(this, event);
            else listener?.handleEvent(event);
          });
        } else if (typeof listener === 'function') listener.call(this, event);
        else listener?.handleEvent(event);
      };
      return originalAddEventListener.call(this, type, wrappedListener, options);
    };
  });
  await page.route('**/earth-day-4k.webp', async (route) => {
    await route.fulfill({
      path: fileURLToPath(new URL('../../public/img/globe/earth-day-4k.webp', import.meta.url)),
      contentType: 'image/webp',
    });
  });

  await page.goto('./#/civs?view=globe');
  await expect(page.locator('.civ-globe-canvas')).toBeVisible();
  await zoomToHighResolutionThreshold(page);
  await expect.poll(() => highResRequests.length).toBe(1);
  await expect.poll(() => highResResponses.length).toBe(1);
  expect(highResResponses).toEqual([200]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __heldHighResLoadCount: number }).__heldHighResLoadCount)).toBe(1);
  await page.getByRole('button', { name: '列表', exact: true }).click();
  await expect(page.locator('.civ-globe-canvas')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __releaseHighResLoad: () => void }).__releaseHighResLoad());
  await expect(page.locator('.civ-globe-canvas')).toHaveCount(0);
});
