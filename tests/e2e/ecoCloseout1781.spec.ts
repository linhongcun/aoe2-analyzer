import { expect, test, type Page } from '@playwright/test';

async function openThemed(page: Page, route: string, viewport: { width: number; height: number }, theme: 'light' | 'dark') {
  await page.setViewportSize(viewport);
  await page.addInitScript((value) => localStorage.setItem('aoe2-theme', value), theme);
  await page.goto(`./#${route}`);
  await page.evaluate((value) => {
    localStorage.setItem('aoe2-theme', value);
    document.documentElement.dataset.theme = value;
  }, theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('issue 1781: 开局甘特图 12px 几何、双主题色带与分享卡无闪烁重绘', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
      { width: 360, height: 740 },
    ]) {
      await openThemed(page, '/builds?bo=scouts-18&step=4', viewport, theme);
      await expect(page.locator('.tl-chart')).toBeVisible();

      const metrics = await page.evaluate(() => {
        const bars = [...document.querySelectorAll<HTMLElement>('.tl-bar')];
        const labs = [...document.querySelectorAll<HTMLElement>('.tl-lab')];
        const rows = [...document.querySelectorAll<HTMLElement>('.tl-row')];
        const minBarFont = Math.min(...bars.map((el) => parseFloat(getComputedStyle(el).fontSize)));
        const minLabFont = Math.min(...labs.map((el) => parseFloat(getComputedStyle(el).fontSize)));
        const barH = Math.round(bars[0]!.getBoundingClientRect().height);
        const rowH = Math.round(rows[0]!.getBoundingClientRect().height);
        const clipped = bars.filter((el) => {
          const lab = el.querySelector<HTMLElement>('.tl-bar-label');
          if (!lab || getComputedStyle(lab).visibility !== 'visible') return false;
          return el.scrollWidth > el.clientWidth + 1;
        }).length;
        const foodColor = document.querySelector<HTMLElement>('.tl-bar.k-food')
          ? getComputedStyle(document.querySelector<HTMLElement>('.tl-bar.k-food')!).color
          : null;
        const woodColor = document.querySelector<HTMLElement>('.tl-bar.k-wood')
          ? getComputedStyle(document.querySelector<HTMLElement>('.tl-bar.k-wood')!).color
          : null;
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          minBarFont,
          minLabFont,
          barH,
          rowH,
          clipped,
          foodColor,
          woodColor,
        };
      });

      expect(metrics.overflow, `${theme}@${viewport.width} overflow`).toBe(false);
      expect(metrics.minBarFont, `${theme}@${viewport.width} .tl-bar fontSize`).toBeGreaterThanOrEqual(12);
      expect(metrics.minLabFont, `${theme}@${viewport.width} .tl-lab fontSize`).toBeGreaterThanOrEqual(12);
      expect(metrics.clipped, `${theme}@${viewport.width} clipped bars`).toBe(0);
      expect(metrics.foodColor).toBe('rgb(0, 0, 0)');
      expect(metrics.woodColor).toBe('rgb(255, 255, 255)');
      if (viewport.width <= 720) {
        expect(metrics.barH).toBe(22);
        expect(metrics.rowH).toBe(28);
      }
    }
  }

  // 分享卡打开后切主题应原子重绘且不抢回焦点、不卸载下载按钮
  await openThemed(page, '/builds?bo=scouts-18', { width: 1280, height: 900 }, 'light');
  await page.locator('.tl-share-slot [data-t="share-card-btn"]').click();
  const downloadLink = page.locator('[data-t="card-download"]');
  await expect(downloadLink).toBeVisible();
  const beforeHref = await downloadLink.getAttribute('href');
  await downloadLink.focus();
  await expect(downloadLink).toBeFocused();
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect.poll(async () => downloadLink.getAttribute('href')).not.toBe(beforeHref);
  await expect(downloadLink).toBeVisible();
  await expect(downloadLink).toBeFocused();
  expect(errors).toEqual([]);
});

test('issue 1781: 6 大经济建造工具页 Kicker、施工滑块芯片、圣物与市场状态胶囊', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  const kickers = [
    ['/production', 'PRODUCTION & COST'],
    ['/eco-payoff', 'ECO TECH PAYOFF'],
    ['/sandbox', /^SANDBOX/],
    ['/construction', 'MULTI-BUILDER'],
    ['/relic-income', 'RELIC INCOME'],
    ['/market', 'MARKET BUDGET'],
  ] as const;
  for (const [route, expected] of kickers) {
    await openThemed(page, route, { width: 1280, height: 800 }, 'light');
    if (expected instanceof RegExp) await expect(page.locator('.ds-kicker').first()).toHaveText(expected);
    else await expect(page.locator('.ds-kicker').first()).toHaveText(expected);
  }

  // 多人施工：滑块 + 芯片同步、>12 钳位、非法输入零 console.error 与 201 超界保护
  await openThemed(page, '/construction', { width: 1280, height: 800 }, 'light');
  const buildersInput = page.getByLabel('施工人数', { exact: true });
  const slider = page.getByRole('slider', { name: '快捷调配施工村民滑块' });
  await page.getByRole('button', { name: '6 人', exact: true }).click();
  await expect(buildersInput).toHaveValue('6');
  await expect(slider).toHaveValue('6');
  await expect(page.getByTestId('construction-quick-value')).toHaveText('6 名村民');
  await buildersInput.fill('50');
  await expect(slider).toHaveValue('12');
  await expect(page.getByTestId('construction-quick-value')).toHaveText('50 名村民');
  for (const bad of ['', '-1', '201']) {
    await buildersInput.fill(bad);
    await expect(slider).toHaveValue('1');
    await expect(page.getByTestId('construction-quick-value')).toHaveText('待修正输入');
  }

  // 圣物收益：正常态与历史 atheism=multiple 暂停态语义胶囊
  await openThemed(page, '/relic-income', { width: 1280, height: 800 }, 'light');
  await expect(page.getByTestId('relic-status-pill')).toHaveText('1v1 固定圣物 · 可计算');
  await openThemed(
    page,
    '/relic-income?v=1&civ=Aztecs&count=2&minutes=10&target=100&a1=Goths&a2=&a3=&gtr=0&atheism=multiple',
    { width: 1280, height: 800 },
    'dark',
  );
  await expect(page.getByTestId('relic-status-pill')).toHaveText('部分资源未核实 · 已暂停');

  // 市场买卖：0 交易合法态不显示绿色「全部可执行」胶囊，报错态显示「输入暂停」
  await openThemed(page, '/market', { width: 1280, height: 800 }, 'light');
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('全部可执行');
  await page.getByRole('spinbutton', { name: '木材库存', exact: true }).fill('-5');
  await page.getByRole('spinbutton', { name: '木材库存', exact: true }).blur();
  await expect(page.getByTestId('market-status-pill-0')).toHaveText('输入暂停');
  await expect(page.getByTestId('market-status-pill-1')).toHaveText('全部可执行');

  expect(errors).toEqual([]);
});

test('issue 1781 阶段 B: 全站 25 条在役路由 + 404 + 退役重定向双主题视觉收口巡检', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  const externalReqs: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('request', (req) => {
    const url = req.url();
    if (/^https?:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)) externalReqs.push(url);
  });

  const active25 = [
    '/',
    '/about-data',
    '/civs',
    '/units',
    '/buildings',
    '/techs',
    '/maps',
    '/bonuses',
    '/civ/Franks',
    '/civ/Franks/bonus/0',
    '/unit/38',
    '/tech/203',
    '/building/84',
    '/duel',
    '/simulator',
    '/siege',
    '/garrison-healing',
    '/compare',
    '/dashboard',
    '/production',
    '/eco-payoff',
    '/builds',
    '/construction',
    '/relic-income',
    '/market',
    '/no-such-page',
  ] as const;

  const expectedBg = { light: 'rgb(247, 247, 242)', dark: 'rgb(16, 23, 19)' } as const;
  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const route of active25) {
        await page.goto(`./#${route}`);
        await page.evaluate((value) => {
          localStorage.setItem('aoe2-theme', value);
          document.documentElement.dataset.theme = value;
        }, theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('main')).not.toBeEmpty();
        const audit = await page.evaluate(() => {
          const bg = getComputedStyle(document.body).backgroundColor;
          const overflow = document.documentElement.scrollWidth > window.innerWidth;
          const brokenImgs = [...document.querySelectorAll('img')].filter((img) => {
            const r = img.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && img.complete && img.naturalWidth === 0;
          }).length;
          const retiredLinks = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) =>
            /#\/(trade-income|team-bonuses)(\?|$)/.test(a.getAttribute('href') ?? ''),
          ).length;
          let minFont = 999;
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.textContent?.trim()) continue;
            const el = node.parentElement;
            if (!el) continue;
            const s = getComputedStyle(el);
            if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const fs = parseFloat(s.fontSize);
            if (fs < minFont) minFont = fs;
          }
          return { bg, overflow, brokenImgs, retiredLinks, minFont };
        });
        expect(audit.bg, `${theme}@${viewport.width} ${route} bg`).toBe(expectedBg[theme]);
        expect(audit.overflow, `${theme}@${viewport.width} ${route} overflow`).toBe(false);
        expect(audit.brokenImgs, `${theme}@${viewport.width} ${route} brokenImgs`).toBe(0);
        expect(audit.retiredLinks, `${theme}@${viewport.width} ${route} retiredLinks`).toBe(0);
        expect(audit.minFont, `${theme}@${viewport.width} ${route} minFont`).toBeGreaterThanOrEqual(12);
      }
    }
  }

  // 6 大经济与建造工具页 360x800（含市场 360x740）双主题专项零溢出与 >=12px 核验
  for (const theme of ['light', 'dark'] as const) {
    for (const [route, height] of [
      ['/production', 800],
      ['/eco-payoff', 800],
      ['/builds', 800],
      ['/builds?bo=scouts-18&step=4', 800],
      ['/construction', 800],
      ['/relic-income', 740],
      ['/market', 740],
    ] as const) {
      await openThemed(page, route, { width: 360, height }, theme);
      await expect(page.locator('main')).not.toBeEmpty();
      const narrow = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        const brokenImgs = [...document.querySelectorAll('img')].filter((img) => {
          const r = img.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && img.complete && img.naturalWidth === 0;
        }).length;
        let minFont = 999;
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const el = node.parentElement;
          if (!el) continue;
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const fs = parseFloat(s.fontSize);
          if (fs < minFont) minFont = fs;
        }
        return { overflow, brokenImgs, minFont };
      });
      expect(narrow.overflow, `${theme}@360x${height} ${route} overflow`).toBe(false);
      expect(narrow.brokenImgs, `${theme}@360x${height} ${route} brokenImgs`).toBe(0);
      expect(narrow.minFont, `${theme}@360x${height} ${route} minFont`).toBeGreaterThanOrEqual(12);
    }
  }

  // 退役书签重定向正常
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [from, expectHash] of [
    ['/trade-income', /#\/$/],
    ['/team-bonuses', /#\/$/],
    ['/tree/Franks', /#\/civ\/Franks(\?tab=techtree|#techtree)$/],
  ] as const) {
    await page.goto(`./#${from}`);
    await expect(page).toHaveURL(expectHash);
  }
  expect(externalReqs).toEqual([]);
  expect(errors).toEqual([]);
});
