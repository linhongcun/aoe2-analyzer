import { readFileSync } from 'node:fs';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, THEMES } from './fixtures';

interface MapModelsSnapshot {
  readonly maps: readonly {
    readonly mapId: string;
    readonly matchSize: string;
    readonly zones: { readonly center: { readonly relicCount: number } };
    readonly distances: {
      readonly ownTcToEnemyTcTiles?: { readonly samples?: { readonly sampleMatchCount?: number } };
    };
  }[];
}

const MAP_MODELS_SNAP = JSON.parse(readFileSync(new URL('../../data/game/mapModels.json', import.meta.url), 'utf8')) as MapModelsSnapshot;
const arabiaSnap = (size: string) => MAP_MODELS_SNAP.maps.find((m) => m.mapId === 'arabia' && m.matchSize === size)!;
const NOMAD_SCOPE_PREFIX = '本页展示标准游牧（环海陆岛，不含陆地游牧或水上游牧）的地形与资源实测。游牧为 0-TC 散民开局，不适用标准 TC 完整沙盘经济仿真。';
const NOMAD_TRIAL_BOUNDARY = '沙盘按 1v1 从散民汇合、建城算到首名新训村民，不含后续开局流程、船坞和渔船经济、地图策略或单位 PK。';

test('标准随机地图目录：83 张地图、分级建模微标、双停靠卡与详情、分类筛选与无效深链恢复（#935/#1757/Issue 1988/Issue 1995/#2240）', async ({
  page,
  openHash,
}) => {
  await openHash('/maps', { ready: '#map-details', viewport: { width: 1280, height: 900 } });
  await expect(page.getByRole('heading', { level: 1, name: '地图', exact: true })).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toHaveCount(0);
  await expect(page.locator('.map-result-count')).toHaveText('共 83 张地图');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');
  await expect(page.locator('[data-testid="map-sd3"], [data-testid="map-tactics"], [data-testid="map-positions"]')).toHaveCount(0);

  // 83 图目录数据驱动建模微标与当前档局数
  const arabiaCard = page.locator('[data-map-card="arabia"]');
  const arenaCard = page.locator('[data-map-card="arena"]');
  const bfCard = page.locator('[data-map-card="black-forest"]');
  await expect(arabiaCard.getByTestId('map-catalog-model-tag-arabia')).toHaveText('有物理模型');
  await expect(arenaCard.getByTestId('map-catalog-model-tag-arena')).toHaveText('有物理模型');
  await expect(bfCard.getByTestId('map-catalog-model-tag-black-forest')).toHaveText('有物理模型');

  await openHash('/maps?map=islands&size=4v4', { ready: '[data-testid="map-unmodeled-size-notice"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('map-unmodeled-size-notice')).toContainText('岛屿尚未建立 4v4 物理模型。以下为基础资料。');

  await openHash('/maps', { ready: '#map-details', viewport: { width: 1280, height: 900 } });
  await page.locator('[data-map-link="black-forest"]').click();
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details')).toContainText('地图特点');
  await expect(page.locator('#map-details')).toContainText('地形与侦察');
  await expect(page.locator('#map-details')).not.toContainText('开局参考');
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  await expect(page.getByTestId('map-sandbox-link')).toContainText('改用 1v1 单局试算');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /#\/sandbox\?map=black-forest&size=1v1&src_map=black-forest&src_size=4v4/);
  await expect(page.locator('#map-details')).toContainText('Microsoft');

  await openHash('/maps?map=not-a-map&civ=Franks&age=3', { ready: '[role="alert"]' });
  await expect(page.getByRole('alert')).toContainText('无法打开地图资料');
  await expect(page.getByRole('alert')).toContainText('未找到这张地图。');
  await expect(page).toHaveURL(/map=not-a-map/);
  await page.getByRole('button', { name: '返回目录' }).click();
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arabia');

  await page.getByRole('combobox', { name: '地图类型', exact: true }).selectOption('closed');
  await expect(page.locator('.map-result-count')).toContainText('11 / 83');
  await expect(page.locator('#map-details')).toHaveAttribute('data-map-id', 'arena');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
});

test('竞技场 1v1 纯物理工作台：满校准绿标、双口径空间面板、共享基地统计、沙盘入口与旧链清洗（Issue 1988/Issue 1995）', async ({ page, openHash }) => {
  test.setTimeout(45_000);
  await openHash('/maps?map=arena&civ=Franks&opp=Goths&age=3&goldpos=forward&seed=max&herd=cow', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page).toHaveURL(/#\/maps\?map=arena&seed=max&herd=cow$/);
  await expect(wb.getByRole('group', { name: '距离档位' })).toBeVisible();
  await expect(wb.locator('#map-wb-civ, #map-wb-opp, [data-testid="map-arena-tactics"], [data-testid="map-time-ledgers"]')).toHaveCount(0);
  await expect(wb.locator('a[href*="/construction"], a[href*="/siege"], a[href*="/relic-income"], a[href*="/unit/"]')).toHaveCount(0);

  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(badge).toContainText('已由 32 局 DE 188329 排位录像校准');

  const spatial = wb.getByTestId('map-arena-1v1-spatial-panel');
  await expect(spatial).toContainText('1v1 空间几何距离面板');
  await expect(spatial.locator('[data-spatial-item]')).toHaveCount(12);
  await expect(spatial.locator('[data-spatial-item="gate-to-enemy-wall"]')).toContainText('可通行路径');
  await expect(spatial.locator('[data-spatial-item="gate-to-enemy-wall"]')).toContainText('直线下界');
  await expect(spatial.locator('[data-spatial-item="front-gold-to-wall"]')).toContainText('隔墙净距');
  await expect(spatial.locator('[data-spatial-item="back-forest-depth"]')).toContainText('未采样');
  await expect(wb.getByTestId('map-arena-wall-clearance-card')).toBeVisible();
  await expect(wb.getByTestId('map-arena-relic-split-card')).toContainText('3:2');
  await expect(wb.getByTestId('map-zone-ledger')).toContainText('三分区资源账本与开局规则');

  // 点击页头校准徽章展开并聚焦页尾溯源区
  await badge.click();
  const provDetails = page.locator('#map-wb-provenance-details');
  await expect(provDetails).toHaveAttribute('open', '');

  const sandbox = page.getByTestId('map-sandbox-link');
  await expect(sandbox).toContainText('带入 1v1 开局方案');
  await expect(sandbox).toHaveAttribute('href', '#/sandbox?map=arena&tier=max&herd=cow');
});

test('竞技场 1v1–4v4 多规模工作台：4v4 双内家互援节点、URL 规范化与无逐槽表（#1952/Issue 1995）', async ({ page, openHash }) => {
  await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('有物理模型');
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await expect(sizeGroup.locator('button')).toHaveCount(4);
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);

  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('4v4');
  await expect(wb.getByTestId('map-wb-calibration-badge')).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'multi');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(9);
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb.locator('a[href*="/sandbox"]')).toHaveCount(0);
  await expect(wb.getByTestId('map-spatial-sample-table')).toHaveCount(0);

  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(wb.locator('[data-spatial-route="pocket_to_ally_pocket_wall"]')).toBeVisible();
  await wb.locator('[data-topo-slot="2"]').click();
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_wall');

  // 副路线 URL 规范化至主路线
  await openHash('/maps?map=arena&size=4v4&role=pocket&route=pocket_to_ally_pocket_gate', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_wall');

  const sandbox = page.getByTestId('map-sandbox-link');
  await expect(sandbox).toContainText('改用 1v1 生成开局方案');
  await expect(sandbox).toHaveAttribute('href', /^#\/sandbox\?map=arena&src_map=arena&src_size=4v4&src_role=pocket/);
});

test('阿拉伯半岛 1v1 开放图纯物理工作台：满校准绿标、双口径空间面板、开放地形板块、9 项基地距、零闭图文案与零 relicIncome 懒包（#1958/Issue 1995/Issue 1996）', async ({
  page,
  openHash,
}) => {
  const jsUrls: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) jsUrls.push(req.url());
  });

  const n1v1 = arabiaSnap('1v1').distances.ownTcToEnemyTcTiles?.samples?.sampleMatchCount ?? 30;
  await openHash('/maps?map=arabia', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('有物理模型');
  await expect(wb).toContainText('1v1 开放图物理建模工作台');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'open');
  await expect(wb.getByTestId('map-open-1v1-spatial-panel')).toBeVisible();
  await expect(wb.getByTestId('map-arabia-openness-panel')).toBeVisible();
  await expect(wb.getByTestId('map-base-site-distances-card').locator('.map-site-row')).toHaveCount(9);
  await expect(wb.getByTestId('map-open-deer-chicken-note')).toContainText('50%');
  await expect(wb.getByTestId('map-time-ledgers')).toHaveCount(0);
  await expect(wb).not.toContainText(/破石墙|墙内安全区|竞技场物理时间账|3 局/);
  expect(jsUrls.some((u) => u.includes('relicIncome'))).toBe(false);

  // 点击阿拉伯页头满校准绿标可靠展开并聚焦 #map-wb-provenance-details，且全溯源不含围墙/城门词
  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(badge).toContainText(`已由 ${n1v1} 局 DE 188329 排位录像校准`);
  await badge.click();
  const prov = page.locator('#map-wb-provenance-details');
  await expect(prov).toHaveAttribute('open', '');
  await expect(prov.locator('> summary')).toBeFocused();
  await expect(prov).not.toContainText(/墙半径|城门|石墙/);

  await page.setViewportSize({ width: 360, height: 800 });
  await expect(wb).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('阿拉伯半岛 1v1–4v4 多规模开放工作台：2v2 回退、边家成对对照、4v4 双内家键盘切轴、地形折叠与 arabia-*.json 懒载（Issue 1996）', async ({
  page,
  openHash,
}) => {
  test.setTimeout(120_000);
  const arabiaManifestReqs: string[] = [];
  const relicReqs: string[] = [];
  page.on('request', (req) => {
    if (/\/assets\/arabia-[^/]+\.json$/.test(req.url())) arabiaManifestReqs.push(req.url());
    if (req.url().includes('relicIncome')) relicReqs.push(req.url());
  });

  // 2v2 role=pocket 礼貌回退并规范 URL，零预拉 arabia-*.json
  await openHash('/maps?map=arabia&size=2v2&role=pocket', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
  });
  const wb = page.getByTestId('map-physical-workbench');
  await expect.poll(() => hashParams(page).get('role')).toBeNull();
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'open-team');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(4);
  expect(arabiaManifestReqs).toHaveLength(0);

  // 切 3v3 边家：成对路径对照卡可见，6 节点，中场圣物数与实测一致
  await wb.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /3v3/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('3v3');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(6);
  await expect(wb.getByTestId('map-open-flank-paired-card')).toBeVisible();
  await expect(wb.locator('[data-topo-relics="center"] path')).toHaveCount(arabiaSnap('3v3').zones.center.relicCount);

  // 切 4v4 内家：8 节点 + 双内家互援 + 点击槽位 2 与键盘 Enter 切轴同步 URL
  await wb.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ }).click();
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(wb.locator('[data-spatial-route="pocket_to_ally_pocket_tc"]')).toBeVisible();
  await expect(wb.getByTestId('map-arabia-pocket-center-axis-note')).toBeVisible();
  await wb.locator('[data-topo-slot="2"]').click();
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_tc');
  const enemyPocketSlot = wb.locator('[data-topo-route="pocket_to_direct_enemy_pocket_tc"]');
  await enemyPocketSlot.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_direct_enemy_pocket_tc');

  // Layer 1 零网络请求 + 零闭图词；首次展开 Layer 2 触发唯一 1 次 arabia-*.json 请求
  const layer1 = page.locator('#map-wb-provenance-details');
  await layer1.locator('> summary').click();
  await expect(layer1).toHaveAttribute('open', '');
  await expect(layer1).not.toContainText(/墙半径|城门|石墙/);
  expect(arabiaManifestReqs).toHaveLength(0);
  const layer2 = page.getByTestId('map-replay-manifest-details');
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();
  expect(arabiaManifestReqs).toHaveLength(1);
  expect(relicReqs).toHaveLength(0);

  // <900px 地形细分默认折叠，点击展开 + 五视口 × 双主题零溢出/不折行/44px/Axe 0 违规
  await page.setViewportSize({ width: 390, height: 844 });
  const openDetails = wb.getByTestId('map-arabia-openness-details');
  await expect(openDetails).not.toHaveAttribute('open', '');
  await openDetails.locator('> summary').click();
  await expect(openDetails).toHaveAttribute('open', '');
  await expect(wb.getByTestId('map-arabia-openness-details-grid')).toBeVisible();

  const viewports = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
    { width: 901, height: 900 },
    { width: 1280, height: 900 },
  ] as const;
  const colCount = async (sel: string): Promise<number> =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);

  for (const theme of THEMES) {
    await applyTheme(page, theme);
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await expectNoHorizontalOverflow(page, `arabia 4v4 ${theme} ${vp.width}px`);
      await expectNoWrappedNums(page, '[data-testid="map-physical-workbench"]', `arabia wrapped ${theme} ${vp.width}px`);
      if (vp.width === 1280) {
        expect(await colCount('.map-open-spatial-grid'), `arabia 1280 spatial ${theme}`).toBe(2);
        expect(await colCount('.map-arabia-kpi-grid'), `arabia 1280 kpi ${theme}`).toBe(2);
      }
      if (vp.width === 901) {
        expect(await colCount('.map-open-spatial-grid'), `arabia 901 spatial ${theme}`).toBe(1);
        expect(await colCount('.map-arabia-kpi-grid'), `arabia 901 kpi ${theme}`).toBe(1);
      }
      if (vp.width === 360 && theme === 'light') {
        const undersized = await page.locator('[data-testid="map-physical-workbench"]').evaluate((root) => {
          const bad: string[] = [];
          root.querySelectorAll<HTMLElement>('button, a[href], summary').forEach((el) => {
            if (!el.offsetParent) return;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5 || r.width < 43.5)
              bad.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 16)}(${Math.round(r.width)}x${Math.round(r.height)})`);
          });
          return bad;
        });
        expect(undersized, 'arabia 360px interactive targets >= 44x44').toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '[data-testid="map-physical-workbench"]', label: `axe arabia 4v4 ${theme}` });
  }
});

test('按图懒加载分页溯源清单：零预拉、首展拉取、10 条/页分页、切规模复缓存与断网重试恢复（Issue 1995）', async ({ page, openHash }) => {
  const manifestReqs: string[] = [];
  page.on('request', (req) => {
    if (/\/assets\/arena-[^/]+\.json$/.test(req.url())) manifestReqs.push(req.url());
  });

  await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  expect(manifestReqs).toHaveLength(0);

  // 仅展开 Layer 1 仍零网络请求
  const layer1 = page.locator('#map-wb-provenance-details');
  await layer1.locator('> summary').click();
  await expect(layer1).toHaveAttribute('open', '');
  await expect(page.getByTestId('map-distance-basis-table')).toBeVisible();
  expect(manifestReqs).toHaveLength(0);

  // 首次展开 Layer 2 触发唯一 1 次拉取，每页 10 条
  const layer2 = page.getByTestId('map-replay-manifest-details');
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();
  expect(manifestReqs).toHaveLength(1);
  await expect(page.getByTestId('map-manifest-table').locator('tbody tr')).toHaveCount(10);
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('1 / 4');

  await page.getByTestId('map-manifest-next').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('2 / 4');

  // 切 4v4 复位第 1 页并复用内存缓存（不重复请求）
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /4v4/ }).click();
  await expect(layer1).not.toHaveAttribute('open', '');
  await layer1.locator('> summary').click();
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('1 / 4');
  expect(manifestReqs).toHaveLength(1);
});

test.describe('按图懒加载溯源清单异常恢复（允许注入断网错误）', () => {
  test.use({ allowConsoleErrors: true });
  test('拦截失败显报错并支持重新加载恢复（Issue 1995）', async ({ page, openHash, pageErrors }) => {
    let failOnce = true;
    await page.route('**/assets/arena-*.json', async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    await openHash('/maps?map=arena', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
    await page.locator('#map-wb-provenance-details > summary').click();
    await page.getByTestId('map-replay-manifest-details').locator('> summary').click();
    await expect(page.getByTestId('map-manifest-error')).toBeVisible();
    await page.getByTestId('map-manifest-retry').click();
    await expect(page.getByTestId('map-manifest-table')).toBeVisible();
    expect(pageErrors.filter((e) => !e.includes('ERR_FAILED'))).toEqual([]);
  });
});

test('五视口 × 双主题零溢出、@container map-wb 列数守卫、不折行、44px 触控与 Axe WCAG AA 零违规（Issue 1995）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const viewports = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
    { width: 901, height: 900 },
    { width: 1280, height: 900 },
  ] as const;

  const colCount = async (sel: string): Promise<number> =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);

  await openHash('/maps?map=arena&size=4v4&role=pocket', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });

  // 展开双层溯源全量态
  await page.locator('#map-wb-provenance-details > summary').click();
  await page.getByTestId('map-replay-manifest-details').locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();

  for (const theme of THEMES) {
    await applyTheme(page, theme);
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await expectNoHorizontalOverflow(page, `arena 4v4 ${theme} ${vp.width}px`);

      // .map-prov-summary-strip 及其全部子格零溢出
      const stripOverflow = await page.locator('.map-prov-summary-strip').evaluate((el) => {
        const bad: string[] = [];
        if (el.scrollWidth > el.clientWidth + 1) bad.push(`strip:${el.scrollWidth}>${el.clientWidth}`);
        el.querySelectorAll<HTMLElement>('.map-prov-summary-card').forEach((card, i) => {
          if (card.scrollWidth > card.clientWidth + 1) bad.push(`card${i}:${card.scrollWidth}>${card.clientWidth}`);
        });
        return bad;
      });
      expect(stripOverflow, `summary-strip ${theme} ${vp.width}px`).toEqual([]);

      await expectNoWrappedNums(page, '[data-testid="map-physical-workbench"]', `wrappedNums ${theme} ${vp.width}px`);

      if (vp.width === 1280) {
        expect(await colCount('.map-wb-spatial-grid'), `1280 spatial-grid ${theme}`).toBe(2);
        expect(await colCount('.map-wb-param-grid'), `1280 param-grid ${theme}`).toBe(2);
        expect(await colCount('.map-base-top-grid'), `1280 base-top-grid ${theme}`).toBe(2);
        expect(await colCount('.map-zone-grid'), `1280 zone-grid ${theme}`).toBe(3);
      }
      if (vp.width === 901) {
        expect(await colCount('.map-wb-size-row.has-role-choice'), `901 size-row ${theme}`).toBe(1);
        expect(await colCount('.map-wb-param-grid'), `901 param-grid ${theme}`).toBe(1);
        expect(await colCount('.map-wb-spatial-grid'), `901 spatial-grid ${theme}`).toBe(1);
        const topoPos = await page
          .locator('.map-topo-card')
          .first()
          .evaluate((el) => getComputedStyle(el).position);
        expect(topoPos, `901 topo-card non-sticky ${theme}`).not.toBe('sticky');
      }
      if (vp.width <= 720) {
        await expect(page.getByTestId('map-manifest-list')).toBeVisible();
        const provScroll = await page.locator('#map-wb-provenance-details').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
        expect(provScroll, `provenance 0px scroll ${theme} ${vp.width}px`).toBe(true);
      }
      if (vp.width === 360 && theme === 'light') {
        const undersized = await page.locator('[data-testid="map-physical-workbench"]').evaluate((root) => {
          const bad: string[] = [];
          root.querySelectorAll<HTMLElement>('button, a[href], summary').forEach((el) => {
            if (!el.offsetParent) return;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5 || r.width < 43.5)
              bad.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 16)}(${Math.round(r.width)}x${Math.round(r.height)})`);
          });
          return bad;
        });
        expect(undersized, '360px interactive targets >= 44x44').toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectAxeClean(page, { include: '[data-testid="map-physical-workbench"]', label: `axe arena 4v4 ${theme}` });
  }

  // 360px 阿拉伯 1v1 态 A 徽章零溢出
  await openHash('/maps?map=arabia', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 360, height: 800 } });
  await expect(page.getByTestId('map-wb-calibration-badge')).toHaveAttribute('data-cal-state', 'calibrated');
  const arBadgeOverflow = await page.getByTestId('map-wb-calibration-badge').evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth + 1);
  expect(arBadgeOverflow, '360px arabia badge fits viewport').toBe(true);
  await expectNoHorizontalOverflow(page, '360px arabia');
});

test('标准游牧（Nomad）1v1-4v4 散民控制区、深链清洗、2D 拓扑、按图懒加载与首民试算文案对齐（Issue 1998）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  const nomadManifestReqs: string[] = [];
  const forbiddenReqs: string[] = [];
  page.on('request', (req) => {
    const u = req.url();
    if (/\/assets\/nomad-[^/]+\.json(?:\?|$)/u.test(u)) nomadManifestReqs.push(u);
    if (/\/assets\/(?:relicIncome|trees)-[^/]+\.js(?:\?|$)/u.test(u)) forbiddenReqs.push(u);
  });

  // 1. 默认 1v1 干净 URL、沙盘卡片正向入口、零边/内家与零牲畜控件
  await openHash('/maps?map=nomad', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  expect(new URL(page.url()).hash).toBe('#/maps?map=nomad');
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-sandbox-link')).toContainText('算至首名新训村民');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', '#/sandbox?map=nomad&size=1v1');
  await expect(page.getByRole('group', { name: '己方站位' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: '起始牲畜' })).toHaveCount(0);
  await expect(page.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'nomad');
  await expect(page.getByTestId('map-nomad-close-drop-rates')).toContainText('1v1 玩家与整局同值');
  await expect(page.getByTestId('map-nomad-zero-tc-declaration')).toContainText('0 座城镇中心');
  await expect(page.getByTestId('map-wb-calibration-badge')).toContainText('DE 188329 排位录像校准');

  const scopeNote = page.getByTestId('map-nomad-scope-note');
  const checkNomadCopy = async (size: string, expectedButton: string) => {
    const actualButton = ((await page.getByTestId('map-sandbox-link').textContent()) ?? '').replace(/\s+/g, ' ').trim();
    const note = ((await scopeNote.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    const guide = size === '1v1' ? '在「用沙盘继续研究」卡片中选「算至首名新训村民」' : `${size} 仅提供物理资料。在「用沙盘继续研究」卡片中选「改用 1v1 算至首民」`;
    expect(actualButton).toBe(expectedButton);
    expect(note).toBe(`${NOMAD_SCOPE_PREFIX}${guide}。${NOMAD_TRIAL_BOUNDARY}`);
    expect(note).toContain(`「${actualButton}」`);
    expect(note).not.toContain('页头不提供沙盘入口');
    expect(note).not.toContain('暂不适用标准 TC');
    await expect(scopeNote.locator('a')).toHaveCount(0);
    await expect(page.getByTestId('map-nomad-zero-tc-declaration')).toContainText('（不含单文明开局特例）');
  };
  await checkNomadCopy('1v1', '算至首名新训村民');

  // 2. 切 2v2 / 4v4 展示只读散民标签（绝无双边家），新增队友 TC 卡
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /2v2/ }).click();
  expect(new URL(page.url()).hash).toBe('#/maps?map=nomad&size=2v2');
  await expect(page.getByTestId('map-wb-nomad-role-badge')).toContainText('3 散民 · 无固定边家或内家');
  await expect(page.getByTestId('map-wb-2v2-role-badge')).toHaveCount(0);
  await expect(page.getByTestId('map-nomad-ally-tc-card')).toBeVisible();
  await checkNomadCopy('2v2', '改用 1v1 算至首民');
  for (const size of ['3v3', '4v4'] as const) {
    await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: new RegExp(size) }).click();
    await expect.poll(() => hashParams(page).get('size')).toBe(size);
    await checkNomadCopy(size, '改用 1v1 算至首民');
  }

  // 3. 懒加载守卫：首屏与 Layer 1 零请求 nomad-*.json，展开 Layer 2 恰好 1 次并支持分页
  expect(nomadManifestReqs).toHaveLength(0);
  const layer1 = page.locator('#map-wb-provenance-details');
  await page.getByTestId('map-wb-calibration-badge').click();
  await expect(layer1).toHaveAttribute('open', '');
  await expect(layer1).not.toContainText('石墙内缘');
  expect(nomadManifestReqs).toHaveLength(0);
  const layer2 = page.getByTestId('map-replay-manifest-details');
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();
  expect(nomadManifestReqs).toHaveLength(1);
  await expect(page.getByTestId('map-manifest-table').locator('tbody tr')).toHaveCount(10);
  await page.getByTestId('map-manifest-next').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('2 /');
  expect(forbiddenReqs).toEqual([]);

  // 4. 手工深链 &role=pocket 与 &size=5v5 纠正提示，切 2v2 后清除过期提示
  await openHash('/maps?map=nomad&size=4v4&role=pocket', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  await expect.poll(() => new URL(page.url()).hash).toBe('#/maps?map=nomad&size=4v4');
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('站位与当前地图或人数不符，已按有效条件显示。');
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /2v2/ }).click();
  await expect(page.getByTestId('map-wb-status-notice')).toHaveCount(0);

  await openHash('/maps?map=nomad&size=5v5', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  await expect.poll(() => new URL(page.url()).hash).toBe('#/maps?map=nomad');
  await expect(page.getByTestId('map-wb-status-notice')).toContainText('人数与当前地图或人数不符，已按有效条件显示。');

  // 5. 跨页 #/sandbox 游牧 1v1 首民试算入口与 islands 未建模反例对照
  await openHash('/sandbox?map=nomad', { ready: '[data-testid="build-map-env-bar"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('build-map-env-bar')).toContainText('标准游牧');
  await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('游牧开局');
  await expect(page.getByTestId('cbo-generate')).toContainText('算至首名新训村民');

  await openHash('/sandbox?bo=fast-castle-boom&map=nomad', { ready: '[data-testid="bo-legacy-notice"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('bo-legacy-notice')).toContainText('经典开局预设已下线');
  await expect(page.getByTestId('cbo-opening-title-pill')).toHaveText('游牧开局');

  await openHash('/sandbox?map=islands', { ready: '[data-testid="build-map-env-status"]', viewport: { width: 1280, height: 900 } });
  const islStatus = page.getByTestId('build-map-env-status');
  await expect(islStatus).toContainText('这张地图尚未建模');
  await expect(islStatus.getByRole('link', { name: '查看原资料' })).toHaveAttribute('href', /#\/maps\?map=islands$/);
});

test('标准游牧五视口 × 双主题零溢出、3 列账本级联守卫、不折行、44px 热区与 Axe 零违规（Issue 1998）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const viewports = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 720, height: 900 },
    { width: 901, height: 900 },
    { width: 1280, height: 900 },
  ] as const;
  const colCount = async (sel: string): Promise<number> =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);

  await openHash('/maps?map=nomad&size=4v4', {
    ready: '[data-testid="map-physical-workbench"]',
    viewport: { width: 1280, height: 900 },
    waitFonts: true,
  });
  await page.locator('#map-wb-provenance-details > summary').click();
  await page.getByTestId('map-replay-manifest-details').locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();

  for (const theme of THEMES) {
    await applyTheme(page, theme);
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await expectNoHorizontalOverflow(page, `nomad 4v4 ${theme} ${vp.width}px`);
      await expectNoWrappedNums(page, '[data-testid="map-physical-workbench"]', `nomad wrappedNums ${theme} ${vp.width}px`);
      if (vp.width === 1280 || vp.width === 390) {
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectAxeClean(page, { include: '[data-testid="map-physical-workbench"]', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], label: `axe nomad 4v4 ${theme} ${vp.width}` });
      }

      if (vp.width === 1280) {
        expect(await colCount('.map-wb-spatial-grid.is-nomad'), `1280 nomad spatial-grid ${theme}`).toBe(2);
        expect(await colCount('.map-zone-grid'), `1280 nomad zone-grid 3 cols ${theme}`).toBe(3);
        expect(await colCount('.map-prov-summary-strip'), `1280 nomad summary-strip 4 cols ${theme}`).toBe(4);
      }
      if (vp.width === 901) {
        const topoPos = await page
          .locator('.map-topo-card')
          .first()
          .evaluate((el) => getComputedStyle(el).position);
        expect(topoPos, `901 nomad topo-card non-sticky ${theme}`).not.toBe('sticky');
      }
      if (vp.width <= 720) {
        const provScroll = await page.locator('#map-wb-provenance-details').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
        expect(provScroll, `nomad provenance 0px scroll ${theme} ${vp.width}px`).toBe(true);
      }
      if (vp.width === 360 && theme === 'light') {
        const undersized = await page.locator('[data-testid="map-physical-workbench"]').evaluate((root) => {
          const bad: string[] = [];
          root.querySelectorAll<HTMLElement>('button, a[href], summary').forEach((el) => {
            if (!el.offsetParent) return;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5 || r.width < 43.5)
              bad.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 16)}(${Math.round(r.width)}x${Math.round(r.height)})`);
          });
          return bad;
        });
        expect(undersized, '360px nomad interactive targets >= 44x44').toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});
