import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

test('标准随机地图目录：83 张地图、双卡客观详情、分类筛选与无效深链恢复（#935/#1757/Issue 1988）', async ({ page, openHash }) => {
  await openHash('/maps', { ready: '#map-details', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '标准随机地图', exact: true })).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toContainText('83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.locator('[data-testid="map-sd3"], [data-testid="map-tactics"], [data-testid="map-positions"]')).toHaveCount(0);

  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details .map-overview h4')).toHaveText(['地图特点', '地形与侦察']);
  await expect(page.locator('#map-details')).not.toContainText('开局参考');
  const prov = page.locator('#map-details .map-detail-provenance');
  await prov.locator('summary').click();
  await expect(prov).toContainText('© Microsoft');

  await openHash('/maps?map=not-a-map&civ=Franks&age=3', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toHaveText('链接里的地图不存在');
  await expect(page).toHaveURL(/map=not-a-map/);
  await expect(page).not.toHaveURL(/civ=|age=/);
  await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');

  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83 张');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
});

test('竞技场 1v1 纯物理工作台：空间几何面板、沙盘轻入口与旧策略链静默清洗（Issue 1988）', async ({ page, openHash }) => {
  test.setTimeout(45_000);
  await openHash('/maps?map=arena&civ=Franks&opp=Goths&age=3&goldpos=forward&seed=max&herd=cow', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page).toHaveURL(/#\/maps\?map=arena&seed=max&herd=cow$/);
  await expect(wb.getByRole('group', { name: '随机生成档位' })).toBeVisible();
  await expect(wb.locator('#map-wb-civ, #map-wb-opp, [data-testid="map-arena-tactics"], [data-testid="map-time-ledgers"]')).toHaveCount(0);
  await expect(wb.locator('a[href*="/construction"], a[href*="/siege"], a[href*="/relic-income"], a[href*="/unit/"]')).toHaveCount(0);

  const spatial = wb.getByTestId('map-arena-1v1-spatial-panel');
  await expect(spatial).toContainText('1v1 空间几何距离面板');
  await expect(spatial.locator('[data-spatial-item]')).toHaveCount(12);
  await expect(spatial.locator('[data-spatial-item="gate-to-enemy-wall"]')).toContainText('42 格');
  await expect(spatial.locator('[data-spatial-item="tc-to-enemy-wall"]')).toContainText('情景估算 + 直线下界');
  await expect(spatial.locator('[data-spatial-item="back-forest-depth"]')).toContainText('待校准');
  await expect(wb.getByTestId('map-zone-ledger')).toContainText('三分区资源账本与开局规则');

  const sandbox = page.getByTestId('map-sandbox-link');
  await expect(sandbox).toContainText('进入沙盘推演');
  await expect(sandbox).not.toContainText('1v1 模型');
  await expect(sandbox).toHaveAttribute('href', '#/sandbox?map=arena&tier=max');
});

test('竞技场 1v1–4v4 多规模纯物理工作台：规模/站位/路段与页头沙盘入口（#1952/Issue 1988）', async ({ page, openHash }) => {
  await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1–4v4 物理模型');
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await expect(sizeGroup.locator('button')).toHaveCount(4);
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);

  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(9);
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb.locator('a[href*="/sandbox"]')).toHaveCount(0);
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('13.60');

  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('23.00');

  const sandbox = page.getByTestId('map-sandbox-link');
  await expect(sandbox).toContainText('进入沙盘推演（1v1 模型）');
  await expect(sandbox).toHaveAttribute('href', '#/sandbox?map=arena');
});

test('阿拉伯半岛 1v1 开放图纯物理工作台：7 行几何距离表、零闭图文案、零 relicIncome 懒包与窄屏零溢出（#1958/Issue 1988）', async ({ page, openHash }) => {
  const jsUrls: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) jsUrls.push(req.url());
  });

  await openHash('/maps?map=arabia', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1 物理模型');
  await expect(wb).toContainText('1v1 开放图物理建模工作台');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'open');
  const distances = wb.getByTestId('map-open-distances-card');
  await expect(distances).toContainText('本侧纯空间几何距离表（7 项）');
  await expect(distances.locator('tbody tr')).toHaveCount(7);
  await expect(distances.locator('[data-distance-row="main-gold"]')).toContainText('9.00 格');
  await expect(distances.locator('[data-distance-row="main-gold"]')).toContainText('≥ 12 格');
  await expect(wb.getByTestId('map-open-deer-chicken-note')).toContainText('50%');
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb).not.toContainText(/破石墙|墙内安全区|竞技场物理时间账/);
  expect(jsUrls.some((u) => u.includes('relicIncome'))).toBe(false);

  await page.setViewportSize({ width: 360, height: 800 });
  await expect(wb).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
