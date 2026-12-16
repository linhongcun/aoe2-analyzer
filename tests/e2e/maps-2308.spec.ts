import { expect, expectNoHorizontalOverflow, hashParams, test, THEMES } from './fixtures';

interface TopoMeasure {
  readonly svgTop: number;
  readonly svgBottom: number;
  readonly sizeToSvg: number;
  readonly controlsToSpatial: number;
  readonly herdInControls: boolean;
  readonly herdInResources: boolean;
  readonly chapterCount: number;
}

async function measureTopo(page: Parameters<typeof expectNoHorizontalOverflow>[0]): Promise<TopoMeasure> {
  return page.evaluate(() => {
    const svg = document.querySelector('[data-testid="map-topology-svg"]');
    const sizeGroup = document.querySelector('[role="group"][aria-label="对局规模"]');
    const controls = document.querySelector('[data-testid="map-wb-controls"]');
    const spatial = document.querySelector('.map-wb-spatial-grid');
    if (!svg || !sizeGroup || !controls || !spatial) throw new Error('missing topology layout nodes');
    const svgRect = svg.getBoundingClientRect();
    return {
      svgTop: svgRect.top,
      svgBottom: svgRect.bottom,
      sizeToSvg: svgRect.top - sizeGroup.getBoundingClientRect().bottom,
      controlsToSpatial: spatial.getBoundingClientRect().top - controls.getBoundingClientRect().bottom,
      herdInControls: Boolean(controls.querySelector('[role="group"][aria-label="起始牲畜"]')),
      herdInResources: Boolean(document.querySelector('#sec-resources [role="group"][aria-label="起始牲畜"]')),
      chapterCount: document.querySelectorAll('.map-chapter-btn').length,
    };
  });
}

async function installBlackForestRmsOnlyPreview(page: Parameters<typeof expectNoHorizontalOverflow>[0]): Promise<void> {
  await page.addInitScript(`
    (() => {
      const originalParse = JSON.parse;
      JSON.parse = function (text, reviver) {
        const parsed = originalParse(text, reviver);
        if (typeof text === 'string' && text.includes('"mapId":"black-forest","matchSize":"1v1"') && Array.isArray(parsed)) {
          const model = parsed.find((item) => item && item.mapId === 'black-forest' && item.matchSize === '1v1');
          if (model) {
            const stripSamples = (metric) => {
              if (!metric || typeof metric !== 'object') return;
              delete metric.samples;
              delete metric.walkableCompanion;
              if (metric.provenance && metric.provenance.kind === 'seed_measured') metric.provenance = { ...metric.provenance, kind: 'modeled_estimate' };
            };
            for (const metric of Object.values(model.distances || {})) stripSamples(metric);
            for (const route of model.spatialRoutes || []) stripSamples(route.metric);
            if (model.roleSiteDistances) {
              for (const slice of Object.values(model.roleSiteDistances)) {
                for (const metric of Object.values(slice || {})) stripSamples(metric);
              }
              delete model.roleSiteDistances;
            }
            if (model.topology) stripSamples(model.topology.backForestCutDepthTiles);
            delete model.goldExposureStats;
            delete model.elevationProfile;
            delete model.enclosureProfile;
            delete model.opennessProfile;
            delete model.chokepointProfile;
            delete model.nomadProfile;
          }
        }
        return parsed;
      };
    })();
  `);
}

test('四图全档手机冷开地形直贴控制区、牲畜迁移与章节去重（Issue 2308）', async ({ page, openHash }) => {
  test.setTimeout(120_000);
  const nomadGrid: Record<string, string> = {
    '1v1': '120 格，录像网格 126 格',
    '2v2': '168 格，录像网格 176 格',
    '3v3': '200 格，录像网格 210 格',
    '4v4': '220 格，录像网格 231 格',
  };
  const scriptText: Record<string, string> = {
    arabia: 'Arabia.rms v3.3',
    arena: 'Arena.rms v2.3',
    'black-forest': 'Black_Forest.rms v2.2',
    nomad: 'Nomad.rms v2.1',
  };

  for (const theme of THEMES) {
    for (const map of ['arabia', 'arena', 'black-forest', 'nomad'] as const) {
      for (const size of ['1v1', '2v2', '3v3', '4v4'] as const) {
        await openHash(`/maps?map=${map}&size=${size}`, {
          ready: '[data-testid="map-physical-workbench"]',
          viewport: { width: 390, height: 844 },
          theme,
          waitFonts: true,
        });
        const m = await measureTopo(page);
        const label = `${theme} ${map} ${size}`;
        expect(m.chapterCount, label).toBe(4);
        expect(m.controlsToSpatial, label).toBeGreaterThanOrEqual(9);
        expect(m.controlsToSpatial, label).toBeLessThanOrEqual(11);
        expect(m.sizeToSvg, label).toBeLessThanOrEqual(240);
        if (size === '1v1' || size === '2v2' || map === 'nomad') expect(m.sizeToSvg, label).toBeLessThanOrEqual(175);
        if ((map === 'arabia' || map === 'arena') && size === '1v1') expect(m.svgTop, label).toBeLessThan(720);
        expect(m.herdInControls, label).toBe(false);
        expect(m.herdInResources, label).toBe(map !== 'nomad');
        await expectNoHorizontalOverflow(page, label);
        await expect(page.locator('.map-detail-kpis, .map-wb-intro, [data-testid="map-wb-provenance-badges"]'), label).toHaveCount(0);
        await expect(
          page.locator('[data-testid="map-rail-view-provenance"], [data-testid="map-spatial-jump-provenance"], [data-testid="map-nomad-topo-provenance-btn"]'),
          label,
        ).toHaveCount(0);
        await expect(page.locator('.map-topo-figure-note').first(), label).toHaveText('按模型绘制，位置仅作示意。距离请看实测读数。');
        await expect(page.getByTestId('map-wb-script-meta'), label).toHaveText(
          map === 'black-forest' && size === '1v1' ? `DE 188329 ${scriptText[map]}` : scriptText[map],
        );
        if (map === 'nomad') {
          await expect(page.locator('.map-detail-nomad-note'), label).toContainText(nomadGrid[size]);
          await expect(page.getByTestId('map-wb-nomad-role-badge'), label).toContainText('3 散民 · 无固定边家或内家');
          await expect(page.getByRole('group', { name: '己方站位' }), label).toHaveCount(0);
        } else if (size === '2v2') {
          await expect(page.getByTestId('map-wb-2v2-role-badge'), label).toContainText('双边家 · 无内家');
          await expect(page.getByRole('group', { name: '己方站位' }), label).toHaveCount(0);
        } else if (size !== '1v1') {
          await expect(page.getByTestId('map-wb-team-layout-badge'), label).toContainText(size === '3v3' ? '每队 2 边 1 内' : '每队 2 边 2 内');
          await expect(page.getByRole('group', { name: '己方站位' }), label).toBeVisible();
        }
      }
    }
  }
});

test('首章定位后连续切换保持地形在屏、桌面首屏与 900 断点沙盘归属正确（Issue 2308）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHash('/maps?map=arabia&size=1v1', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 390, height: 844 } });

  const chapterNav = page.getByRole('navigation', { name: '地图详情章节' });
  await chapterNav.getByRole('button', { name: '地形' }).click();
  await expect(page.locator('#sec-topology h3').first()).toBeFocused();
  await expect(page.locator('#sec-topology h3').first()).toHaveAttribute('aria-label', '地形与距离，人数');

  const readTerrainGeometry = () =>
    page.evaluate(() => {
      const nav = document.querySelector('.map-chapter-nav');
      const group = document.querySelector('[role="group"][aria-label="对局规模"]');
      const svg = document.querySelector('[data-testid="map-topology-svg"]');
      if (!nav || !group || !svg) throw new Error('missing nodes');
      return {
        groupTop: group.getBoundingClientRect().top,
        navBottom: nav.getBoundingClientRect().bottom,
        svgBottom: svg.getBoundingClientRect().bottom,
      };
    });
  const expectTerrainInView = async () => {
    const inView = await readTerrainGeometry();
    expect(inView.groupTop).toBeGreaterThanOrEqual(inView.navBottom - 1);
    expect(inView.svgBottom).toBeLessThanOrEqual(844);
  };

  const sizeGroup = page.getByRole('group', { name: '对局规模' });
  const button3v3 = sizeGroup.getByRole('button', { name: /3v3/ });
  await button3v3.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => hashParams(page).get('size')).toBe('3v3');
  await expect(button3v3).toBeFocused();
  await expectTerrainInView();

  const scrollBeforeReselect = await page.evaluate(() => scrollY);
  await button3v3.click();
  expect(await page.evaluate(() => scrollY)).toBe(scrollBeforeReselect);
  await expect(button3v3).toBeFocused();

  const pocket = page.getByRole('group', { name: '己方站位' }).getByRole('button', { name: '内家' });
  await pocket.focus();
  await page.keyboard.press(' ');
  await expect.poll(() => hashParams(page).get('role')).toBe('pocket');
  await expect(pocket).toBeFocused();
  await expectTerrainInView();

  const farSeed = page.getByRole('group', { name: '距离档位' }).getByRole('button', { name: /偏远/ });
  await farSeed.click();
  await expect.poll(() => hashParams(page).get('seed')).toBe('max');
  await expect(farSeed).toBeFocused();
  await expectTerrainInView();

  await openHash('/maps?map=arabia&size=1v1', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  const desktop = await page.evaluate(() => {
    const rectOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
    return {
      svgTop: rectOf('[data-testid="map-topology-svg"]')?.top ?? 9999,
      intervalBottom: rectOf('[data-testid="map-distance-interval-bar"]')?.bottom ?? 9999,
      sandboxBottom: rectOf('[data-testid="map-detail-sandbox-card"]')?.bottom ?? 9999,
      wbSandboxLinks: document.querySelectorAll('[data-testid="map-physical-workbench"] a[href*="/sandbox"]').length,
      spatialCols: getComputedStyle(document.querySelector('.map-wb-spatial-grid')!).gridTemplateColumns,
      topoFirst: document.querySelector('.map-wb-spatial-grid')?.firstElementChild?.classList.contains('map-topo-card') ?? false,
      intervalBeforePanel: Boolean(
        document.querySelector('[data-testid="map-distance-interval-bar"]')?.compareDocumentPosition(document.querySelector('.map-wb-spatial-side section')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    };
  });
  expect(desktop.svgTop).toBeLessThanOrEqual(600);
  expect(desktop.intervalBottom).toBeLessThanOrEqual(900);
  expect(desktop.sandboxBottom).toBeLessThanOrEqual(900);
  expect(desktop.wbSandboxLinks).toBe(0);
  expect(desktop.spatialCols.trim().split(/\s+/)).toHaveLength(2);
  expect(desktop.topoFirst).toBe(true);
  expect(desktop.intervalBeforePanel).toBe(true);

  await openHash('/maps?map=arena&size=4v4', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 720, height: 960 } });
  for (const width of [720, 721, 900, 901] as const) {
    await page.setViewportSize({ width, height: 960 });
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const sandbox = document.querySelector('[data-testid="map-detail-sandbox-card"]');
          const wb = document.querySelector('[data-testid="map-physical-workbench"]');
          return {
            count: document.querySelectorAll('[data-testid="map-detail-sandbox-card"]').length,
            inside: Boolean(sandbox && wb?.contains(sandbox)),
            wbLinks: wb?.querySelectorAll('a[href*="/sandbox"]').length ?? -1,
          };
        }),
      )
      .toEqual({ count: 1, inside: width <= 900, wbLinks: width <= 900 ? 1 : 0 });
  }
});

test('起始牲畜就近更新账本、规范地址与沙盘参数且保留焦点和滚动位置（Issue 2308）', async ({ page, openHash }) => {
  let copied = '';
  await page.exposeFunction('recordCopiedMapDetailLink', (text: string) => {
    copied = text;
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => (window as unknown as { recordCopiedMapDetailLink: (value: string) => Promise<void> }).recordCopiedMapDetailLink(text),
      },
    });
  });
  await openHash('/maps?map=arabia&size=4v4&role=pocket', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 390, height: 844 } });
  const herdGroup = page.locator('#sec-resources [role="group"][aria-label="起始牲畜"]');
  await expect(herdGroup).toBeVisible();
  const order = await page.evaluate(() => {
    const head = document.getElementById('map-wb-zones-head');
    const strip = document.querySelector('.map-zone-herd-strip');
    const grid = document.querySelector('.map-zone-grid');
    if (!head || !strip || !grid) throw new Error('missing resource nodes');
    return {
      afterHead: Boolean(head.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING),
      beforeGrid: Boolean(strip.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING),
      stripHeight: strip.getBoundingClientRect().height,
    };
  });
  expect(order.afterHead).toBe(true);
  expect(order.beforeGrid).toBe(true);
  expect(order.stripHeight).toBeGreaterThanOrEqual(76);

  await herdGroup.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => scrollY);
  const cow = herdGroup.getByRole('button', { name: /7 牛/ });
  await cow.click();
  await expect.poll(() => hashParams(page).get('herd')).toBe('cow');
  await expect(cow).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
  await expect(page.getByTestId('map-zone-ledger')).toContainText('1,050');
  await expect(page.getByTestId('map-zone-ledger')).toContainText('2,760–3,040');
  await expect(page.getByTestId('map-zone-ledger')).toContainText('2,540–2,786');

  const href = await page.getByTestId('map-sandbox-link').getAttribute('href');
  expect(href).toBeTruthy();
  const query = new URLSearchParams((href ?? '').split('?')[1]);
  expect(query.get('herd')).toBe('cow');
  expect(query.get('src_herd')).toBe('cow');

  const copyButton = page.getByTestId('map-copy-detail-link').getByRole('button');
  await copyButton.click();
  await expect(copyButton).toContainText('已复制地图资料');
  await expect.poll(() => copied).toContain('#/maps?');
  const copiedParams = new URLSearchParams(new URL(copied).hash.split('?')[1]);
  expect(copiedParams.get('size')).toBe('4v4');
  expect(copiedParams.get('role')).toBe('pocket');
  expect(copiedParams.get('herd')).toBe('cow');

  await herdGroup.getByRole('button', { name: /8 羊/ }).click();
  await expect.poll(() => hashParams(page).get('herd')).toBeNull();
  await expect(copyButton).toContainText('复制地图资料');
  await copyButton.click();
  await expect.poll(() => copied).not.toContain('herd=cow');
  await expect(copyButton).toHaveText(/^\s*复制地图资料\s*$/, { timeout: 2_800 });
  await expect(page.getByTestId('map-zone-ledger')).toContainText('800');
});

test('黑森林单局警示保留、模拟零局静态分支完整且溯源双层懒加载不重取（Issue 2308）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  await openHash('/maps?map=black-forest&size=1v1', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 390, height: 844 } });
  const wb = page.getByTestId('map-physical-workbench');
  await expect(wb.getByTestId('map-wb-calibration-badge')).toHaveAttribute('data-cal-state', 'small_sample');
  await expect(wb.getByTestId('map-wb-calibration-badge')).toContainText('1 局');
  await expect(wb.getByTestId('map-wb-calibration-badge')).toContainText('未满 30 局');
  await expect(wb.getByRole('group', { name: '样本值' })).toBeVisible();
  await expect(wb.getByRole('group', { name: '样本值' })).not.toContainText('P10');
  await expect(wb).toContainText('小样本 · 仅 1 局，未满 30 局。非排位，探索视野。两个方向仍算同一局，不能代表常态。');
  await expect(wb.getByTestId('map-bf-1v1-small-sample-notice')).toBeVisible();
  await expect(wb.getByTestId('map-distance-interval-bar')).toContainText('单局实测');
  await expect(wb.getByTestId('map-interval-choke-width')).toContainText('主隘口最窄处');
  const smallSampleGap = (await measureTopo(page)).sizeToSvg;
  expect(smallSampleGap).toBeLessThanOrEqual(175);

  await openHash('/maps?map=black-forest&size=1v1', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 1280, height: 900 } });
  expect((await measureTopo(page)).svgTop).toBeLessThanOrEqual(600);

  const manifestReqs: string[] = [];
  page.on('request', (req) => {
    if (/\/assets\/black-forest-[^/]+\.json(?:\?|$)/u.test(req.url())) manifestReqs.push(req.url());
  });
  await openHash('/maps?map=black-forest', { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 390, height: 844 } });
  expect(manifestReqs).toHaveLength(0);
  await wb.getByTestId('map-wb-calibration-badge').click();
  const prov = page.locator('#map-wb-provenance-details');
  await expect(prov).toHaveAttribute('open', '');
  await expect(prov.locator('> summary')).toBeFocused();
  expect(manifestReqs).toHaveLength(0);
  await page.getByTestId('map-replay-manifest-details').locator('> summary').click();
  await expect(page.locator('[data-testid="map-manifest-table"], [data-testid="map-manifest-list"]')).toBeVisible();
  expect(manifestReqs).toHaveLength(1);
  await page.getByTestId('map-manifest-next').click();
  await expect(page.getByTestId('map-manifest-page-info')).toContainText('2 /');
  expect(manifestReqs).toHaveLength(1);

  await installBlackForestRmsOnlyPreview(page);
  await page.goto('./?rms-only-preview=1#/maps?map=black-forest&size=1v1');
  await expect(wb).toBeVisible({ timeout: 15_000 });
  const badge = wb.getByTestId('map-wb-calibration-badge');
  await expect(badge).toHaveAttribute('data-cal-state', 'rms_only');
  await expect(badge).toContainText('0 局实测 · 仅脚本约束');
  await expect(badge).not.toContainText('溯源');
  await expect(wb.getByRole('group', { name: '样本值' })).toHaveCount(0);
  await expect(wb.getByRole('group', { name: '距离档位' })).toHaveCount(0);
  await expect(wb).toContainText('暂无同版录像。仅展示基础开局和脚本约束。');
  await expect(wb.getByTestId('map-bf-rms-placeholder')).toBeVisible();
  await expect(wb.locator('#sec-resources [role="group"][aria-label="起始牲畜"]')).toBeVisible();
  await expect(page.getByTestId('map-detail-sandbox-card')).toContainText('缺少同版录像，本档仅查脚本资料。');
  await expect(page.getByTestId('map-sandbox-link')).toHaveCount(0);
  await wb.getByTestId('map-bf-switch-4v4-btn').click();
  await expect.poll(() => hashParams(page).get('size')).toBeNull();
  await expect(wb.getByTestId('map-wb-calibration-badge')).toHaveAttribute('data-cal-state', 'calibrated');
});

test('三张可点团队图透明命中区达到移动端四十四像素且边缘可激活（Issue 2308）', async ({ page, openHash }) => {
  test.setTimeout(90_000);
  for (const map of ['arena', 'arabia', 'black-forest'] as const) {
    await openHash(`/maps?map=${map}&size=4v4`, { ready: '[data-testid="map-physical-workbench"]', viewport: { width: 390, height: 844 } });
    const hit = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll<SVGGElement>('[data-topo-slot][role="button"]')];
      const target = nodes.find((node) => node.getAttribute('aria-pressed') === 'false') ?? nodes[0];
      if (!target) throw new Error('missing interactive topology slot');
      target.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = target.querySelector('rect[fill="transparent"]')?.getBoundingClientRect();
      const relicRect = document.querySelector('[data-topo-relics="center"] rect[fill="transparent"]')?.getBoundingClientRect();
      if (!rect || !relicRect) throw new Error('missing transparent hit rectangles');
      return {
        x: rect.left + 2,
        y: rect.top + 2,
        width: rect.width,
        height: rect.height,
        relicWidth: relicRect.width,
        relicHeight: relicRect.height,
        slot: target.dataset.topoSlot ?? '',
      };
    });
    expect(hit.width, `${map} base hit width`).toBeGreaterThanOrEqual(44);
    expect(hit.height, `${map} base hit height`).toBeGreaterThanOrEqual(44);
    expect(hit.relicWidth, `${map} relic hit width`).toBeGreaterThanOrEqual(44);
    expect(hit.relicHeight, `${map} relic hit height`).toBeGreaterThanOrEqual(44);
    await page.mouse.click(hit.x, hit.y);
    await expect(page.locator(`[data-topo-slot="${hit.slot}"]`)).toHaveAttribute('aria-pressed', 'true');
  }
});
