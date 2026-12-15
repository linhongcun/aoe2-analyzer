import type { Locator } from '@playwright/test';
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, hashParams, test, THEMES } from './fixtures';

const BF_SCOPE_PREFIX = '本页展示黑森林的林道拓扑、最窄隘口格宽、可通行绕行距离（8 邻接加权）和自然资源分布，不含围口教学、兵种移速与行军耗时、文明加成或后期商路。';
const BF_SAMPLE_BOUNDARY = '沙盘仅根据 1 局实测样本估算开局经济，不支持近远档切换、完整地图策略或单位 PK。';
const textOf = async (locator: Locator) => ((await locator.textContent()) ?? '').replace(/\s+/g, ' ').trim();

test('黑森林 1v1–4v4 林道隘口工作台：默认 4v4 省略 size、沙盘卡片按档对齐、四档与边内家切换、零石墙文案与零 relicIncome 懒包（Issue 1997）', async ({
  page,
  openHash,
}) => {
  test.setTimeout(60_000);
  const jsUrls: string[] = [];
  page.on('request', (req) => {
    if (req.url().endsWith('.js')) jsUrls.push(req.url());
  });

  await openHash('/maps?map=black-forest', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(page).toHaveURL(/#\/maps\?map=black-forest$/);
  await expect(page.locator('#map-details .map-tag-model')).toHaveText('有物理模型');
  await expect(page.getByTestId('map-sandbox-link')).toContainText('改用 1v1 单局试算');
  await expect(page.getByTestId('map-sandbox-link')).toHaveAttribute('href', /#\/sandbox\?map=black-forest&size=1v1&src_map=black-forest&src_size=4v4/);
  await expect(wb.locator('a[href*="/sandbox"]')).toHaveCount(0);

  const scopeNote = wb.getByTestId('map-wb-forest-scope-note');
  const assertScopeCopy = async (size: string, expectedButton: string) => {
    const actualButton = await textOf(page.getByTestId('map-sandbox-link'));
    const note = await textOf(scopeNote);
    const guide = size === '1v1' ? '在「用沙盘继续研究」卡片中选「带入 1v1 单局试算」' : `${size} 仅提供物理资料。在「用沙盘继续研究」卡片中选「改用 1v1 单局试算」`;
    expect(actualButton).toBe(expectedButton);
    expect(note).toBe(`${BF_SCOPE_PREFIX}${guide}。${BF_SAMPLE_BOUNDARY}`);
    expect(note).toContain(`「${actualButton}」`);
    expect(note).not.toContain('黑森林暂未接入沙盘');
    await expect(scopeNote.locator('a')).toHaveCount(0);
    await expect(wb.getByTestId('map-zone-ledger')).toContainText('（不含单文明开局特例）');
  };
  await assertScopeCopy('4v4', '改用 1v1 单局试算');

  // 默认 4v4 边家满校准绿标 + 2D 树海拓扑 + 林道隘口卡 + 三分区账本
  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'calibrated');
  await expect(wb.getByTestId('map-topology-svg')).toHaveAttribute('data-topo-mode', 'forest_choke');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(8);
  await expect(wb.getByTestId('map-forest-choke-routes-panel')).toBeVisible();
  await expect(wb.getByTestId('map-bf-choke-stats-card')).toBeVisible();
  await expect(wb.getByTestId('map-bf-eco-mini-cards')).toBeVisible();
  await expect(wb.getByTestId('map-zone-ledger')).toBeVisible();

  // 零竞技场石墙/旧策略残余文案、零 relicIncome 懒包
  await expect(wb).not.toContainText(/墙内安全区|墙外三金|开局参考|(?<!无)预建石墙与城门|隔墙净距|己方城门/);
  expect(jsUrls.some((u) => u.includes('relicIncome'))).toBe(false);

  // 点击页头校准徽章展开并聚焦页尾溯源区
  await badge.click();
  const prov = page.locator('#map-wb-provenance-details');
  await expect(prov).toHaveAttribute('open', '');
  await expect(prov.locator('> summary')).toBeFocused();

  // 切换 4v4 内家解锁双内家互援林道，且点击 SVG 槽位双向同步路由
  await wb.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' }).click();
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(wb.locator('[data-spatial-route="pocket_to_ally_pocket_choke"]')).toBeVisible();
  await wb.locator('[data-topo-slot="2"]').click();
  await expect.poll(() => hashParams(page).get('route')).toBe('pocket_to_ally_pocket_choke');

  // 切换 3v3 与 2v2
  const sizeGroup = wb.getByRole('group', { name: '对局规模' });
  await sizeGroup.getByRole('button', { name: /3v3/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('3v3');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(6);
  await expect(wb.locator('[data-spatial-route="pocket_to_ally_pocket_choke"]')).toHaveCount(0);
  await assertScopeCopy('3v3', '改用 1v1 单局试算');

  await sizeGroup.getByRole('button', { name: /2v2/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('2v2');
  await expect(wb.locator('[data-topo-slot]')).toHaveCount(4);
  await expect(wb.getByRole('group', { name: '己方站位' })).toHaveCount(0);
  await assertScopeCopy('2v2', '改用 1v1 单局试算');

  // 切换 1v1：按真实样本态诚实呈现（满校准 / 小样本 / 0 局 RMS 占位均合法）
  await sizeGroup.getByRole('button', { name: /1v1/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBe('1v1');
  await assertScopeCopy('1v1', '带入 1v1 单局试算');
  const state1v1 = await wb.getByTestId('map-wb-calibration-badge').getAttribute('data-cal-state');
  expect(['calibrated', 'small_sample', 'rms_only']).toContain(state1v1);
  if (state1v1 === 'rms_only') {
    await expect(wb.getByTestId('map-bf-rms-placeholder')).toBeVisible();
    await wb.getByTestId('map-bf-switch-4v4-btn').click();
    await expect.poll(() => hashParams(page).get('size')).toBeNull();
  } else {
    await expect(wb.locator('[data-topo-slot]')).toHaveCount(2);
    if (state1v1 === 'small_sample') {
      await expect(wb.getByTestId('map-bf-1v1-small-sample-notice')).toBeVisible();
      await expect(wb.getByRole('group', { name: '样本值' })).toBeVisible();
    }
    await wb.locator('[data-spatial-route="solo_to_relic_nearest"]').click();
    await expect.poll(() => hashParams(page).get('route')).toBe('solo_to_relic_nearest');
  }

  // 牲畜切换 7 牛与深链往返
  await sizeGroup.getByRole('button', { name: /4v4/ }).click();
  await expect.poll(() => hashParams(page).get('size')).toBeNull();
  await wb.getByRole('group', { name: '起始牲畜' }).getByRole('button', { name: /7 牛/ }).click();
  await expect.poll(() => hashParams(page).get('herd')).toBe('cow');
  await expect(page).toHaveURL(/#\/maps\?map=black-forest&herd=cow$/);
});

test('黑森林按图懒加载分页溯源清单：零预拉、首展拉取、10 条/页分页、复缓存与断网重试（Issue 1997）', async ({ page, openHash }) => {
  const manifestReqs: string[] = [];
  page.on('request', (req) => {
    if (/\/assets\/black-forest-[^/]+\.json$/.test(req.url())) manifestReqs.push(req.url());
  });

  await openHash('/maps?map=black-forest', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  expect(manifestReqs).toHaveLength(0);

  // 仅展开 Layer 1 零网络请求，且不含竞技场石墙口径行
  const layer1 = page.locator('#map-wb-provenance-details');
  await layer1.locator('> summary').click();
  await expect(layer1).toHaveAttribute('open', '');
  await expect(page.getByTestId('map-distance-basis-table')).toBeVisible();
  await expect(layer1).not.toContainText(/预置石墙|己方城门/);
  expect(manifestReqs).toHaveLength(0);

  // 展开 Layer 2 触发唯一 1 次请求，每页 10 条
  const layer2 = page.getByTestId('map-replay-manifest-details');
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-table')).toBeVisible();
  expect(manifestReqs).toHaveLength(1);
  await expect(page.getByTestId('map-manifest-table').locator('tbody tr')).toHaveCount(10);
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('1 / 4');

  await page.getByTestId('map-manifest-next').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('2 / 4');

  // 切 3v3 复用内存缓存，不重复请求
  await page.getByRole('group', { name: '对局规模' }).getByRole('button', { name: /3v3/ }).click();
  await layer1.locator('> summary').click();
  await layer2.locator('> summary').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('1 / 4');
  expect(manifestReqs).toHaveLength(1);
});

test.describe('黑森林清单异常恢复与 #/sandbox 零污染隔离（Issue 1997）', () => {
  test.use({ allowConsoleErrors: true });
  test('清单断网报错可一键恢复；#/sandbox 全模式选择器不含黑森林且深链安全回退通用标准陆图', async ({ page, openHash, pageErrors }) => {
    let failOnce = true;
    await page.route('**/assets/black-forest-*.json', async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    await openHash('/maps?map=black-forest', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
    await page.locator('#map-wb-provenance-details > summary').click();
    await page.getByTestId('map-replay-manifest-details').locator('> summary').click();
    await expect(page.getByTestId('map-manifest-error')).toBeVisible();
    await page.getByTestId('map-manifest-retry').click();
    await expect(page.getByTestId('map-manifest-table')).toBeVisible();

    // #/sandbox?map=black-forest 无规模默认按 4v4 仅查资料停住，明示改用 1v1 单局试算后可实算，原资料回程到 4v4
    await openHash('/sandbox?map=black-forest', { ready: '[data-testid="build-map-env-status"]', viewport: { width: 1280, height: 900 } });
    const bfSbStatus = page.getByTestId('build-map-env-status');
    await expect(bfSbStatus).toContainText('本档仅查资料');
    await expect(bfSbStatus).toContainText('原请求 · 黑森林（未写人数）');
    await expect(bfSbStatus.getByRole('link', { name: '查看原资料' })).toHaveAttribute('href', /#\/maps\?map=black-forest$/);
    await bfSbStatus.getByRole('button', { name: '改用 1v1 单局试算' }).click();
    await expect(page.getByTestId('sbx-origin-banner')).toContainText('黑森林');
    await page.getByTestId('cbo-generate').click();
    await expect(page.getByTestId('bf-choke-card')).toBeVisible({ timeout: 20_000 });

    await openHash('/sandbox?ab=1&b_map=black-forest', { ready: 'main', viewport: { width: 1280, height: 900 } });
    await expect.poll(() => new URL(page.url()).hash).not.toContain('b_map=');

    expect(pageErrors.filter((e) => !e.includes('ERR_FAILED'))).toEqual([]);
  });
});

test('黑森林五视口 × 双主题零溢出、@container 断点、.num.nw 不折行、44px 触控、移动返回目录与 Axe WCAG AA 零违规（Issue 1997）', async ({ page, openHash }) => {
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

  await openHash('/maps?map=black-forest&role=pocket', {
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
      await expectNoHorizontalOverflow(page, `bf 4v4 ${theme} ${vp.width}px`);

      const stripOverflow = await page.locator('.map-prov-summary-strip').evaluate((el) => {
        const bad: string[] = [];
        if (el.scrollWidth > el.clientWidth + 1) bad.push(`strip:${el.scrollWidth}>${el.clientWidth}`);
        el.querySelectorAll<HTMLElement>('.map-prov-summary-card').forEach((card, i) => {
          if (card.scrollWidth > card.clientWidth + 1) bad.push(`card${i}:${card.scrollWidth}>${card.clientWidth}`);
        });
        return bad;
      });
      expect(stripOverflow, `bf summary-strip ${theme} ${vp.width}px`).toEqual([]);
      await expectNoWrappedNums(page, '[data-testid="map-physical-workbench"]', `bf wrappedNums ${theme} ${vp.width}px`);
      if (vp.width === 1280 || vp.width === 390) {
        await expect(page.locator('ul[role="status"], ol[role="status"]')).toHaveCount(0);
        await expectAxeClean(page, {
          include: '[data-testid="map-physical-workbench"]',
          tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          label: `axe bf 4v4 ${theme} ${vp.width}`,
        });
      }

      if (vp.width === 1280) {
        expect(await colCount('.map-wb-spatial-grid'), `1280 spatial-grid ${theme}`).toBe(2);
        expect(await colCount('.map-wb-param-grid'), `1280 param-grid ${theme}`).toBe(2);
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
        expect(provScroll, `bf provenance 0px scroll ${theme} ${vp.width}px`).toBe(true);
      }
      if (vp.width === 360 && theme === 'light') {
        const undersized = await page.locator('[data-testid="map-physical-workbench"]').evaluate((root) => {
          const bad: string[] = [];
          root.querySelectorAll<HTMLElement>('button, a[href], summary').forEach((el) => {
            if (!el.offsetParent) return;
            const r = el.getBoundingClientRect();
            if (r.height < 43.5 || r.width < 43.5) {
              bad.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 16)}(${Math.round(r.width)}x${Math.round(r.height)})`);
            }
          });
          return bad;
        });
        expect(undersized, '360px bf interactive targets >= 44x44').toEqual([]);
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }

  // 390px 移动目录先行与名称链接直达详情、返回目录按钮
  await openHash('/maps', { ready: '#map-list', viewport: { width: 390, height: 844 } });
  await page.locator('[data-map-link="black-forest"]').click();
  await expect(page.getByTestId('map-physical-workbench')).toBeVisible();
  const backBtn = page.getByRole('button', { name: /返回目录/ });
  await expect(backBtn).toBeVisible();
  await backBtn.click();
  await expect(page.locator('#map-list')).toBeVisible();
});
