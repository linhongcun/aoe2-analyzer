import { expect, expectNoHorizontalOverflow, hashParams, pickCiv, test } from './fixtures';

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

test('竞技场 1v1 物理推演工作台、5 张战术卡片与跨工具/沙盘矿枯联动（#1867/#1868）', async ({ page, openHash }) => {
  test.setTimeout(60_000);
  await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  const tactics = page.getByTestId('map-arena-tactics');
  await expect(tactics).toBeVisible();
  await expect(page.getByTestId('map-zone-ledger')).toContainText('距 TC 请求半径');

  // 1. 西班牙 + 城堡 + 箭羽/锥子箭 + 偏近/偏远随机生成档位联动射程与差值
  await pickCiv(page, '#map-wb-civ', 'Spanish');
  await expect(page.getByTestId('map-arena-tactics-sync')).toContainText('西班牙');
  await wb.getByRole('button', { name: /箭羽/ }).click();
  await wb.getByRole('button', { name: /锥子箭/ }).click();
  await expect(page.getByTestId('map-range-effective-summary')).toContainText('10 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('0 格');

  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏近' }).click();
  await expect(page.locator('[data-topo-label="ruler"]')).toContainText('34 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('+1 格');

  await wb.getByRole('group', { name: '随机生成档位' }).getByRole('button', { name: '偏远' }).click();
  await expect(page.locator('[data-topo-label="ruler"]')).toContainText('42 格');
  await expect(page.locator('[data-target-id="mainGold"]')).toContainText('-1 格');

  // 卡 1 拍堡施工链接合规（不含 map=）
  const castleCard = tactics.locator('[data-tactics-card="castleDrop"]');
  const consHref = await castleCard.getByRole('link', { name: /在施工计算器复算施工段/ }).getAttribute('href');
  expect(consHref).toContain('/construction?');
  expect(consHref).not.toContain('map=');

  // 2. 库曼封建 vs 哥特：拍堡降级、破墙 1,080 HP & 1258 冲车、围圣物拦截与一键切城堡
  await pickCiv(page, '#map-wb-civ', 'Cumans');
  await pickCiv(page, '#map-wb-opp', 'Goths');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '封建' }).click();
  await expect(castleCard).toContainText('当前为封建时代，城堡尚未解锁');
  await expect(castleCard.getByRole('link', { name: /施工计算器/ })).toHaveCount(0);

  const breachCard = tactics.locator('[data-tactics-card="wallBreach"]');
  await expect(breachCard).toContainText('1,080 HP');
  await expect(breachCard.locator('[data-tactics-breach-unit="1258"]')).toBeVisible();

  const relicCard = tactics.locator('[data-tactics-card="relicControl"]');
  await expect(relicCard).toContainText('已拦截「石墙围圣物」');

  await castleCard.getByRole('button', { name: '切至城堡时代推演拍堡' }).click();
  await expect(castleCard).toContainText('拍堡石料占墙内主石');

  // 3. 立陶宛帝王 vs 匈奴（1707 边界 + 无神论 + 圣物链接）；高棉城堡切树（1120 且零 /siege 链）
  await pickCiv(page, '#map-wb-civ', 'Lithuanians');
  await pickCiv(page, '#map-wb-opp', 'Huns');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '帝王' }).click();
  await expect(relicCard).toContainText('1707');
  await expect(relicCard).toContainText('无神论');
  const relicHref = await relicCard.getByRole('link', { name: /在圣物收益计算器复算/ }).getAttribute('href');
  expect(relicHref).toContain('/relic-income?');

  await pickCiv(page, '#map-wb-civ', 'Khmer');
  await wb.getByRole('radiogroup', { name: '时代' }).getByRole('radio', { name: '城堡' }).click();
  const cutCard = tactics.locator('[data-tactics-card="backForestCut"]');
  await expect(cutCard).toContainText('高棉城堡即可切树');
  await expect(cutCard.locator('[data-tactics-cut-unit="1120"]')).toBeVisible();
  await expect(cutCard.locator('a[href*="/siege"]')).toHaveCount(0);

  // 4. 墙内发育主按钮带 map=arena + Khmer 进入自由推演表单态；验证施工与圣物链接 0 alert 打开
  await tactics
    .locator('[data-tactics-card="insideBoom"]')
    .getByRole('link', { name: /带竞技场条件进入自定义规划/ })
    .click();
  await expect.poll(() => [hashParams(page).get('mode'), hashParams(page).get('map'), hashParams(page).get('civ')]).toEqual(['custom', 'arena', 'Khmer']);
  await expect(page.getByTestId('build-map-env-bar')).toContainText('1v1 物理模型');
  await expect(page.locator('.cbo-result')).toHaveCount(0);

  // 点击孟加拉拍堡示例保留 map=arena 并展示墙内矿消耗卡与 +60m 外推
  await page.locator('[data-preset="bengalis-ratha"]').click();
  await expect(page.getByRole('heading', { name: /孟加拉 · 城堡自定义开局/ })).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => hashParams(page).get('map')).toBe('arena');
  const mineCard = page.getByTestId('build-mine-depletion-card');
  await expect(mineCard).toBeVisible();
  await expect(mineCard).toContainText('按 RMS 名义毛量估算');
  await expect(mineCard).toContainText('观察窗后稳态外推（至多 +60 分钟）');

  await openHash(consHref!, { ready: '[data-testid="construction-page"]' });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await openHash(relicHref!, { ready: '[data-testid="relic-income-page"]' });
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('竞技场 1v1–4v4 多规模物理工作台：规模切换、4v4 8 家 9 圣物与内外家样本表（#1952）', async ({ page, openHash }) => {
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
