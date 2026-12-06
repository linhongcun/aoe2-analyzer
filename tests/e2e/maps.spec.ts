import { expect, expectNoHorizontalOverflow, hashParams, test } from './fixtures';

test('标准随机地图目录：83 张地图、统一 4 层客观详情、分类筛选与无效深链恢复（#935/#1757）', async ({ page, openHash }) => {
  await openHash('/maps', { ready: '#map-details', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '标准随机地图', exact: true })).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toContainText('83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.locator('[data-testid="map-sd3"], [data-testid="map-tactics"], [data-testid="map-positions"]')).toHaveCount(0);

  // 点选黑森林与来源折叠展开
  await page.getByRole('button', { name: '黑森林 Black Forest', exact: true }).click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details .map-overview h4')).toHaveText(['地图特点', '地形与侦察', '开局参考']);
  const prov = page.locator('#map-details .map-detail-provenance');
  await prov.locator('summary').click();
  await expect(prov).toContainText('© Microsoft');

  // 无效地图深链提示并可点选恢复
  await openHash('/maps?map=not-a-map', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toHaveText('链接里的地图不存在');
  await expect(page.locator('#map-details')).toHaveCount(0);
  await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');

  // 分类筛选封闭图（11/83）与清除
  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83 张');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
});

test('竞技场 1v1–4v4 多规模物理工作台：规模切换、4v4 8 家 9 圣物与内外家样本表（#1867/#1952）', async ({ page, openHash }) => {
  await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1–4v4 物理模型');
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await expect(sizeGroup.locator('button')).toHaveCount(4);
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);

  // 切换 4v4：8 家环列、9 圣物、纯物理视图且零时间账/沙盘外链
  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(9);
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb.locator('a[href*="/sandbox"]')).toHaveCount(0);
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('13.60');

  // 切换内家：URL 同步 role=pocket 与距离表更新
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(wb.getByTestId('map-spatial-sample-table')).toContainText('23.00');
});

test('阿拉伯半岛 1v1 开放图工作台：纯开放拓扑、零闭图文案、零 relicIncome 懒包与窄屏零溢出（#1958）', async ({ page, openHash }) => {
  const jsUrls: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) jsUrls.push(req.url());
  });

  await openHash('/maps?map=arabia', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('1v1 物理模型');
  await expect(wb).toContainText('1v1 开放图物理建模工作台');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'open');
  await expect(wb.getByTestId('map-open-geometry-card')).toContainText('68.07 格');
  await expect(wb.getByTestId('map-open-deer-chicken-note')).toContainText('50%');
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb).not.toContainText(/破石墙|墙内安全区|竞技场物理时间账/);
  expect(jsUrls.some((u) => u.includes('relicIncome'))).toBe(false);

  // 360px 窄屏无水平溢出
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(wb).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
