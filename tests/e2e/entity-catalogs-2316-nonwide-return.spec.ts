import { expect, test, type Page } from './fixtures';

type Case = {
  key: string;
  route: string;
  root: string;
  grid: string;
  head: string;
  attr: string;
  id: string;
  detail: RegExp;
  crumb: string;
  width: number;
  link: string;
};

const CASES: Case[] = [
  { key: 'units', route: '/units', root: '#units', grid: '#ugrid', head: '.unit-head', attr: 'data-unit-id', id: '21', detail: /#\/unit\/21$/, crumb: '单位', width: 841, link: '.unit-name-link' },
  { key: 'buildings', route: '/buildings', root: '#buildings', grid: '#bgrid', head: '.b-head', attr: 'data-building-id', id: '1734', detail: /#\/building\/1734$/, crumb: '建筑', width: 801, link: '.b-name-link' },
  { key: 'techs', route: '/techs', root: '#techs', grid: '#tgrid', head: '.tech-head', attr: 'data-tech-id', id: '47', detail: /#\/tech\/47$/, crumb: '科技', width: 801, link: '.tech-name-link' },
];

async function openCompact(page: Page, openHash: (hash: string, opts?: object) => Promise<void>, item: Case, viewport: { width: number; height: number }): Promise<void> {
  await openHash(item.route, { ready: `${item.grid} article`, viewport, waitFonts: true });
  const grid = page.locator(item.grid);
  if ((await grid.getAttribute('data-view')) !== 'compact') {
    await page.locator(`${item.root} .cat-view-toggle`).getByRole('button', { name: '紧凑', exact: true }).click();
    await expect(grid).toHaveAttribute('data-view', 'compact');
    await page.waitForTimeout(140);
  }
}

async function placeRowBehindHead(page: Page, item: Case): Promise<void> {
  await page.locator(`${item.grid} [${item.attr}="${item.id}"]`).evaluate((el) => {
    window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - 76);
  });
  await page.waitForTimeout(120);
}

async function clickExposedName(page: Page, item: Case): Promise<void> {
  const point = await page.locator(`${item.grid} [${item.attr}="${item.id}"] ${item.link}`).evaluate((el, headSelector) => {
    const rect = el.getBoundingClientRect();
    const head = document.querySelector<HTMLElement>(headSelector)!.getBoundingClientRect();
    return { x: rect.left + 8, y: Math.min(rect.bottom - 4, Math.max(rect.top + 4, head.bottom + 8)) };
  }, item.head);
  await page.mouse.click(point.x, point.y);
}

async function expectReturnVisible(page: Page, item: Case): Promise<void> {
  const row = page.locator(`${item.grid} [${item.attr}="${item.id}"]`);
  await expect(page.locator(item.grid)).toHaveAttribute('data-view', 'compact');
  await expect(row).toHaveClass(/is-return-target/);
  await expect(row.locator('.ec-item-status')).toHaveText('刚看过');
  await expect(row.locator(item.link)).toBeFocused();
  const state = await row.evaluate((el, cfg) => {
    const head = document.querySelector<HTMLElement>(cfg.head);
    const link = el.querySelector<HTMLElement>(cfg.link);
    if (!head || !link) return { missing: true } as const;
    const rowRect = el.getBoundingClientRect();
    const headRect = head.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    const hit = document.elementFromPoint(linkRect.left + 6, linkRect.top + 6);
    return {
      missing: false as const,
      rowTop: rowRect.top,
      headBottom: headRect.bottom,
      hitInside: Boolean(hit && (hit === link || link.contains(hit))),
      hitInHead: Boolean(hit && (hit === head || head.contains(hit))),
    };
  }, { head: item.head, link: item.link });
  expect(state.missing, `${item.key} 回程命中测量缺少节点`).toBe(false);
  if (state.missing) return;
  expect(state.rowTop, `${item.key} 回程整行在表头下`).toBeGreaterThanOrEqual(state.headBottom);
  expect(state.hitInside, `${item.key} 名称链接实点命中`).toBe(true);
  expect(state.hitInHead, `${item.key} 名称链接不被表头抢占`).toBe(false);
}

test.describe('非并排宽表回程吸顶遮挡回归', () => {
  test('三目录同宽面包屑、同宽浏览器后退与跨宽后退均完整露出名称', async ({ page, openHash }) => {
    for (const item of CASES) {
      const small = { width: item.width, height: 800 };
      await openCompact(page, openHash, item, small);
      await placeRowBehindHead(page, item);
      await clickExposedName(page, item);
      await expect(page).toHaveURL(item.detail);
      await page.locator('nav.crumbs a', { hasText: item.crumb }).click();
      await expectReturnVisible(page, item);

      await placeRowBehindHead(page, item);
      await clickExposedName(page, item);
      await expect(page).toHaveURL(item.detail);
      await page.goBack();
      await expectReturnVisible(page, item);

      await openCompact(page, openHash, item, { width: 1280, height: 900 });
      const link = page.locator(`${item.grid} [${item.attr}="${item.id}"] ${item.link}`);
      await link.scrollIntoViewIfNeeded();
      await link.click();
      await expect(page).toHaveURL(item.detail);
      await page.setViewportSize(small);
      await page.goBack();
      await expectReturnVisible(page, item);
    }
  });
});
