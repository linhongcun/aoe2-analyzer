import { expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Locator, type Page } from './fixtures';

interface CatalogCase {
  key: 'civs' | 'units' | 'buildings' | 'techs';
  name: string;
  hash: string;
  root: string;
  count: string;
  search: string;
  ready: string;
  firstItem: string;
}

const CATALOGS: readonly CatalogCase[] = [
  { key: 'civs', name: '文明', hash: '/civs', root: '#list', count: '#cnt', search: '#q', ready: '#grid .card', firstItem: '#grid .card' },
  { key: 'units', name: '单位', hash: '/units', root: '#units', count: '#ucnt', search: '#uq', ready: '#ugrid .unit-row', firstItem: '#ugrid .unit-row' },
  { key: 'buildings', name: '建筑', hash: '/buildings', root: '#buildings', count: '#bcnt', search: '#bq', ready: '#bgrid .b-card', firstItem: '#bgrid .b-card' },
  { key: 'techs', name: '科技', hash: '/techs', root: '#techs', count: '#tcnt', search: '#tq', ready: '#tgrid .tech-row', firstItem: '#tgrid .tech-row' },
];

async function requiredBox(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return { ...box!, top: box!.y, bottom: box!.y + box!.height };
}

async function expectCatalogOrder(page: Page, item: CatalogCase) {
  const root = page.locator(item.root);
  const filterCard = root.locator('[data-cat-toolbar="filter-card"]');
  const resultBar = root.locator('[data-cat-toolbar="result-bar"]');
  await expect(root.locator('[data-cat-toolbar="root"]')).toHaveCount(1);
  await expect(filterCard).toHaveCount(1);
  await expect(resultBar).toHaveCount(1);
  await expect(root.locator('[data-cat-toolbar="active-bar"]')).toHaveCount(0);
  await expect(resultBar.locator('.cat-view-toggle')).toHaveCount(1);
  const [cardBox, barBox, itemBox] = await Promise.all([
    requiredBox(filterCard),
    requiredBox(resultBar),
    requiredBox(root.locator(item.firstItem).first()),
  ]);
  expect(cardBox.bottom, `${item.name}筛选卡必须在结果栏之上`).toBeLessThanOrEqual(barBox.top + 0.5);
  expect(barBox.bottom, `${item.name}结果栏必须在列表之上`).toBeLessThanOrEqual(itemBox.top + 0.5);
  return { cardBox, barBox, itemBox };
}

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`四目录共享工具栏秩序与零溢出（${viewport.width}px / ${theme}）`, async ({ page, openHash }) => {
      for (const item of CATALOGS) {
        await openHash(item.hash, { ready: item.ready, viewport, theme });
        const count = page.locator(item.count);
        await expect(count).toBeVisible();
        await expect(count).toHaveAttribute('role', 'status');
        await expect(count).toHaveAttribute('aria-live', 'polite');
        await expect(count).toHaveAttribute('aria-atomic', 'true');
        await expect(count).toHaveText(/^共 \d+ (个文明|个系列|座建筑|项科技)$/);
        const { itemBox } = await expectCatalogOrder(page, item);
        await expectNoHorizontalOverflow(page, `${item.name}目录无横向滚动`);
        await expectNoWrappedNums(page, `${item.root} [data-cat-toolbar="result-bar"]`, `${item.name}结果栏数字不折行`);
        if (viewport.width === 1280 && theme === 'light') await expectAxeClean(page, { include: item.root, label: `${item.name}目录 Axe` });
        if (viewport.width === 390) {
          if (item.key === 'buildings' || item.key === 'techs') expect(itemBox.top, `${item.name}首项压回首屏`).toBeLessThanOrEqual(560);
          if (item.key === 'buildings') {
            await expect(page.locator('.b-toolbar-top')).toHaveCount(0);
            const tops = await page.locator('#buildings .b-chips .b-chip').evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))]);
            expect(tops, '建筑类型 5 钮单行不折').toHaveLength(1);
          }
          if (item.key === 'techs') {
            const tops = await page.locator('#techs .tech-chips button').evaluateAll((els) => [...new Set(els.map((el) => Math.round(el.getBoundingClientRect().top)))]);
            expect(tops, '科技类别 4 钮单行不折').toHaveLength(1);
          }
        }
      }
    });
  }
}

test('390px 科技展开三项次级筛选后仍紧贴结果数', async ({ page, openHash }) => {
  await openHash('/techs', { ready: '#tgrid .tech-row', viewport: { width: 390, height: 844 } });
  const toggle = page.locator('#techs .cat-filter-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#techs .cat-filter-panel')).toBeVisible();
  await expect(page.locator('#ta')).toBeVisible();
  await expect(page.locator('#tb')).toBeVisible();
  await expect(page.locator('#tdlc')).toBeVisible();
  const [dlcBox, countBox] = await Promise.all([requiredBox(page.locator('#tdlc')), requiredBox(page.locator('#tcnt'))]);
  expect(dlcBox.bottom, '首发版本下拉底边不越过结果数顶边').toBeLessThanOrEqual(countBox.top + 0.5);
  await expectNoHorizontalOverflow(page);
});

test('文明筛选计数、生效条件芯片与清空后回焦搜索框', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  const toggle = page.locator('#list .cat-filter-toggle');
  await expect(toggle).toHaveText('筛选');
  await toggle.click();
  await page.locator('#ty').selectOption('cav');
  await expect(toggle).toHaveText('筛选（1）');
  await expect(toggle).toHaveClass(/is-on/);
  await toggle.click();
  const active = page.locator('#list [data-cat-toolbar="active-bar"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText('类型：');
  await active.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(active).toHaveCount(0);
  await expect(page.locator('#q')).toBeFocused();
  await expect(toggle).toHaveText('筛选');
});

test('单位筛选计数、生效摘要与清空后回焦搜索框', async ({ page, openHash }) => {
  await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 390, height: 844 } });
  const toggle = page.locator('#units .cat-filter-toggle');
  await toggle.click();
  await page.locator('#units .unit-chips button[data-v="UniqueUnit"]').click();
  await expect(toggle).toHaveText('筛选（1）');
  await expect(toggle).toHaveClass(/is-on/);
  const active = page.locator('#units [data-cat-toolbar="active-bar"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText('已选：');
  await active.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(active).toHaveCount(0);
  await expect(page.locator('#uq')).toBeFocused();
  await expect(page.locator('#ucnt')).toHaveText(/^共 \d+ 个系列$/);
});

test('建筑筛选计数、生效摘要与清空后回焦搜索框', async ({ page, openHash }) => {
  await openHash('/buildings', { ready: '#bgrid .b-card', viewport: { width: 390, height: 844 } });
  const toggle = page.locator('#buildings .cat-filter-toggle');
  await toggle.click();
  await page.locator('#bdlc').selectOption('none');
  await expect(toggle).toHaveText('筛选（1）');
  await expect(toggle).toHaveClass(/is-on/);
  const active = page.locator('#buildings [data-cat-toolbar="active-bar"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText('已选：');
  await active.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(active).toHaveCount(0);
  await expect(page.locator('#bq')).toBeFocused();
  await expect(page.locator('#bcnt')).toContainText('座建筑');
});

test('科技筛选计数、生效摘要与清空后回焦搜索框', async ({ page, openHash }) => {
  await openHash('/techs', { ready: '#tgrid .tech-row', viewport: { width: 390, height: 844 } });
  const toggle = page.locator('#techs .cat-filter-toggle');
  await toggle.click();
  await page.locator('#tdlc').selectOption('0');
  await expect(toggle).toHaveText('筛选（1）');
  await expect(toggle).toHaveClass(/is-on/);
  const active = page.locator('#techs [data-cat-toolbar="active-bar"]');
  await expect(active).toBeVisible();
  await expect(active).toContainText('已选：');
  await active.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(active).toHaveCount(0);
  await expect(page.locator('#tq')).toBeFocused();
  await expect(page.locator('#tcnt')).toContainText('项科技');
});

test('640px 三页面板内 Escape 收起回焦，科技 AgePicker 分层响应', async ({ page, openHash }) => {
  for (const item of CATALOGS.filter((entry) => entry.key !== 'civs')) {
    await openHash(item.hash, { ready: item.ready, viewport: { width: 640, height: 844 } });
    const toggle = page.locator(`${item.root} .cat-filter-toggle`);
    const panel = page.locator(`${item.root} .cat-filter-panel`);
    await toggle.click();
    await expect(panel).toBeVisible();
    await panel.locator('button, select').first().focus();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
    await expect(toggle).toBeFocused();
  }

  await openHash('/techs', { ready: '#tgrid .tech-row', viewport: { width: 640, height: 844 } });
  const toggle = page.locator('#techs .cat-filter-toggle');
  const filterPanel = page.locator('#techs .cat-filter-panel');
  await toggle.click();
  await expect(filterPanel).toBeVisible();
  await page.locator('#ta').click();
  const agePanel = page.locator('.agep-panel');
  await expect(agePanel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(agePanel).toHaveCount(0);
  await expect(filterPanel).toBeVisible();
  await expect(page.locator('#ta')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(filterPanel).toBeHidden();
  await expect(toggle).toBeFocused();
});

test('390px 四目录网格视图列宽正常不挤压', async ({ page, openHash }) => {
  const viewport = { width: 390, height: 844 };

  for (const item of [
    { name: '科技', hash: '/techs', root: '#techs', ready: '#tgrid .tech-row', grid: '#tgrid', card: '#tgrid .tech-card', singleCol: true, minWidth: 300 },
    { name: '单位', hash: '/units', root: '#units', ready: '#ugrid .unit-row', grid: '#ugrid', card: '#ugrid .unit-card', singleCol: true, minWidth: 300 },
    { name: '文明', hash: '/civs', root: '#list', ready: '#grid .card', grid: '#grid', card: '#grid .card', singleCol: true, minWidth: 300 },
    { name: '建筑', hash: '/buildings', root: '#buildings', ready: '#bgrid .b-card', grid: '#bgrid', card: '#bgrid .b-card', singleCol: false, minWidth: 150 },
  ] as const) {
    await openHash(item.hash, { ready: item.ready, viewport });
    const gridBtn = page.locator(`${item.root} .cat-view-toggle`).getByRole('button', { name: '网格', exact: true });
    if ((await gridBtn.getAttribute('aria-pressed')) !== 'true') {
      await gridBtn.click();
    }
    await expect(gridBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(item.grid)).toHaveAttribute('data-view', 'grid');
    const cards = page.locator(item.card);
    await expect(cards.first()).toBeVisible();
    const first = await requiredBox(cards.nth(0));
    const second = await requiredBox(cards.nth(1));
    expect(first.width, `${item.name} 390px 网格首卡宽度不被挤压`).toBeGreaterThanOrEqual(item.minWidth);
    if (item.singleCol) {
      expect(second.top, `${item.name} 390px 网格应单列纵向堆叠`).toBeGreaterThanOrEqual(first.bottom - 0.5);
    } else {
      const third = await requiredBox(cards.nth(2));
      expect(third.top, `${item.name} 390px 网格应双列排布不挤成三列`).toBeGreaterThanOrEqual(first.bottom - 0.5);
    }
    await expectNoHorizontalOverflow(page, `${item.name} 390px 网格视图无横向滚动`);
  }
});
