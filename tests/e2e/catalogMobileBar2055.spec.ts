import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  openHash,
  test,
  type Page,
} from './fixtures';

interface CatalogMeta {
  key: 'units' | 'techs' | 'civs' | 'buildings';
  hash: string;
  root: string;
  ready: string;
  primaryInput: string;
  regionLabel: string;
  searchLabel: string;
  placeholder: string;
}

const CATALOGS: readonly CatalogMeta[] = [
  {
    key: 'units',
    hash: '/units',
    root: '#units',
    ready: '#ugrid .unit-row, #ugrid .unit-card',
    primaryInput: 'uq',
    regionLabel: '快捷搜索与筛选单位',
    searchLabel: '快速搜索单位',
    placeholder: '搜索单位、拼音或别名',
  },
  {
    key: 'techs',
    hash: '/techs',
    root: '#techs',
    ready: '#tgrid .tech-row, #tgrid .tech-card',
    primaryInput: 'tq',
    regionLabel: '快捷搜索与筛选科技',
    searchLabel: '快速搜索科技',
    placeholder: '搜索科技、拼音或效果',
  },
  {
    key: 'civs',
    hash: '/civs',
    root: '#list',
    ready: '#grid .card',
    primaryInput: 'q',
    regionLabel: '快捷搜索与筛选文明',
    searchLabel: '快速搜索文明',
    placeholder: '搜索文明、英文或拼音',
  },
  {
    key: 'buildings',
    hash: '/buildings',
    root: '#buildings',
    ready: '#bgrid .b-card, #bgrid .b-row',
    primaryInput: 'bq',
    regionLabel: '快捷搜索与筛选建筑',
    searchLabel: '快速搜索建筑',
    placeholder: '搜索建筑、英文或拼音',
  },
];

async function scrollPastToolbar(page: Page, rootSelector: string, extra = 320): Promise<number> {
  return page.evaluate(
    ({ sel, pad }) => {
      const slot = document.querySelector<HTMLElement>(`${sel} .cat-toolbar-slot`);
      const header = document.querySelector<HTMLElement>('header.topbar');
      const headerH = header ? Math.round(header.getBoundingClientRect().height) : 60;
      const slotBottom = slot ? window.scrollY + slot.getBoundingClientRect().bottom : 600;
      const targetY = Math.max(0, Math.round(slotBottom - headerH + pad));
      window.scrollTo(0, targetY);
      return window.scrollY;
    },
    { sel: rootSelector, pad: extra },
  );
}

test.describe('issue 2055 资料目录手机端离屏快捷搜索与筛选轻条', () => {
  test('AC1: 390 与 360 宽四目录首屏隐藏、离屏立现、尺寸与五点命中达标、回顶卸载', async ({ page }) => {
    for (const vp of [
      { width: 390, height: 844 },
      { width: 360, height: 760 },
    ]) {
      for (const cat of CATALOGS) {
        await openHash(page, cat.hash, { viewport: vp, ready: cat.ready });
        const bar = page.locator('[data-cat-mobile-bar="true"]');
        await expect(bar, `${cat.key}@${vp.width} 首屏不应渲染轻条`).toHaveCount(0);

        await scrollPastToolbar(page, cat.root);
        await expect(bar, `${cat.key}@${vp.width} 滚过工具栏后轻条应立现`).toHaveCount(1);
        await expect(bar).toHaveAttribute('role', 'region');
        await expect(bar).toHaveAttribute('aria-label', cat.regionLabel);

        const input = bar.locator(`#cat-mobile-q-${cat.key}`);
        const filterBtn = bar.locator('[data-cat-mobile-filter="true"]');
        await expect(input).toHaveAttribute('aria-label', cat.searchLabel);
        await expect(input).toHaveAttribute('placeholder', cat.placeholder);
        await expect(filterBtn).toHaveText('筛选');

        const geom = await page.evaluate((key) => {
          const b = document.querySelector<HTMLElement>('[data-cat-mobile-bar="true"]')!;
          const h = document.querySelector<HTMLElement>('header.topbar')!;
          const inp = document.getElementById(`cat-mobile-q-${key}`) as HTMLInputElement;
          const fbtn = b.querySelector<HTMLElement>('[data-cat-mobile-filter="true"]')!;
          const bRect = b.getBoundingClientRect();
          const hRect = h.getBoundingClientRect();
          const iRect = inp.getBoundingClientRect();
          const fRect = fbtn.getBoundingClientRect();
          const cs = getComputedStyle(b);
          return {
            barH: bRect.height,
            barTop: bRect.top,
            headerBottom: hRect.bottom,
            zIndex: cs.zIndex,
            inputW: iRect.width,
            inputH: iRect.height,
            filterW: fRect.width,
            filterH: fRect.height,
            inputFontSize: parseFloat(getComputedStyle(inp).fontSize),
          };
        }, cat.key);

        expect(geom.barH, `${cat.key}@${vp.width} 轻条总高 <= 61`).toBeLessThanOrEqual(61);
        expect(Math.abs(geom.barTop - geom.headerBottom), `${cat.key}@${vp.width} 贴合顶栏下沿`).toBeLessThanOrEqual(1.5);
        expect(geom.zIndex).toBe('15');
        expect(geom.inputH).toBeGreaterThanOrEqual(44);
        expect(geom.filterW).toBeGreaterThanOrEqual(44);
        expect(geom.filterH).toBeGreaterThanOrEqual(44);
        expect(geom.inputFontSize).toBe(16);
        expect(geom.inputW, `${cat.key}@${vp.width} 10字占位文案不截断`).toBeGreaterThanOrEqual(160);
        await expectNoHorizontalOverflow(page, `${cat.key}@${vp.width} 轻条显现时无横向溢出`);

        // 切换视图（网格 <-> 紧凑）后仍在中段保持轻条可见
        if (vp.width === 390 && cat.key === 'units') {
          await page.evaluate(() => window.scrollTo(0, 0));
          await expect(bar).toHaveCount(0);
          await page.locator(`${cat.root} .cat-view-toggle button`, { hasText: '网格' }).click();
          await scrollPastToolbar(page, cat.root);
          await expect(bar).toHaveCount(1);
        }

        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(bar, `${cat.key}@${vp.width} 滚回顶部应卸载轻条`).toHaveCount(0);
      }
    }
  });

  test('AC2: 中段原地连续输入、IME 组词保护与清空按钮回顶交焦', async ({ page }) => {
    await openHash(page, '/units', { viewport: { width: 390, height: 844 }, ready: '#ugrid .unit-row' });
    const bar = page.locator('[data-cat-mobile-bar="true"]');
    const primary = page.locator('#uq');

    // 1. 中段点轻条搜索框原地获焦不提前跳滚，连打 qishi 零丢字并交焦 #uq
    const midY = await scrollPastToolbar(page, '#units', 1200);
    await expect(bar).toHaveCount(1);
    const mobileInput = bar.locator('#cat-mobile-q-units');
    await mobileInput.click();
    const afterClickY = await page.evaluate(() => window.scrollY);
    expect(Math.abs(afterClickY - midY)).toBeLessThanOrEqual(2);

    await page.keyboard.type('qishi');
    await expect(primary).toHaveValue('qishi');
    await expect(bar).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('uq');
    await expect(page.locator('#ugrid .unit-row').first()).toBeVisible();

    // 2. 清空后滚到中段测试 IME 组合输入保护
    await primary.fill('');
    await scrollPastToolbar(page, '#units', 1200);
    await expect(bar).toHaveCount(1);
    await mobileInput.click();
    const imeStartY = await page.evaluate(() => window.scrollY);

    // 模拟中文 IME compositionstart -> input(isComposing)
    await page.evaluate(() => {
      const inp = document.getElementById('cat-mobile-q-units') as HTMLInputElement;
      inp.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(inp, 'menggu');
      inp.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'menggu' }));
    });
    await expect(bar).toHaveCount(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(imeStartY);
    await expect(primary).toHaveValue('');

    // compositionend 提交正式中文词
    await page.evaluate(() => {
      const inp = document.getElementById('cat-mobile-q-units') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(inp, '蒙古突骑');
      inp.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '蒙古突骑' }));
    });
    await expect(primary).toHaveValue('蒙古突骑');
    await expect(bar).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('uq');
    await expect(page.locator('#ugrid')).toContainText('蒙古突骑');

    // 3. 中段带词显示清空按钮（44×44 与输入框零重叠命中），点击清空并回顶交焦 #uq
    await primary.fill('骑');
    await scrollPastToolbar(page, '#units', 600);
    await expect(bar).toHaveCount(1);
    const clearBtn = bar.locator('.cat-mobile-clear');
    await expect(clearBtn).toHaveCount(1);
    await expect(clearBtn).toHaveAttribute('aria-label', '清空搜索词');

    const hitCheck = await page.evaluate(() => {
      const inp = document.getElementById('cat-mobile-q-units')!;
      const clr = document.querySelector<HTMLElement>('.cat-mobile-clear')!;
      const ir = inp.getBoundingClientRect();
      const cr = clr.getBoundingClientRect();
      const overlap = ir.right > cr.left + 0.5;
      const pts = [
        [cr.left + cr.width / 2, cr.top + cr.height / 2],
        [cr.left + 2, cr.top + 2],
        [cr.right - 2, cr.top + 2],
        [cr.left + 2, cr.bottom - 2],
        [cr.right - 2, cr.bottom - 2],
      ] as const;
      const allHitClear = pts.every(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(el && (el === clr || clr.contains(el)));
      });
      return { overlap, clearW: cr.width, clearH: cr.height, allHitClear };
    });
    expect(hitCheck.overlap).toBe(false);
    expect(hitCheck.clearW).toBeGreaterThanOrEqual(44);
    expect(hitCheck.clearH).toBeGreaterThanOrEqual(44);
    expect(hitCheck.allHitClear).toBe(true);

    await clearBtn.click();
    await expect(primary).toHaveValue('');
    await expect(bar).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('uq');
  });

  test('AC3: 全量筛选计数、三目录回顶展开聚焦（含减弱动态）与文明页抽屉分流', async ({ page }) => {
    // 1. 单位目录：选兵种 + 城堡时代 -> 计数 2 + .is-on + 360px 带清空按钮零溢出
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openHash(page, '/units', { viewport: { width: 360, height: 760 }, ready: '#ugrid .unit-row' });
    await page.locator('#urole').selectOption('cavalry');
    await page.locator('#units .cat-filter-toggle').click();
    await page.locator('#units .unit-filters-secondary [role="radio"]', { hasText: '城堡' }).click();
    await page.locator('#units .cat-filter-toggle').click();
    await page.locator('#uq').fill('骑');

    await scrollPastToolbar(page, '#units', 350);
    const bar = page.locator('[data-cat-mobile-bar="true"]');
    await expect(bar).toHaveCount(1);
    const filterBtn = bar.locator('[data-cat-mobile-filter="true"]');
    await expect(filterBtn).toHaveText('筛选（2）');
    await expect(filterBtn).toHaveClass(/is-on/);
    await expectNoHorizontalOverflow(page, '360px 带筛选（2）与清空按钮无横向溢出');

    // 点轻条「筛选」回顶展开面板并聚焦面板内控件
    await filterBtn.click();
    await expect(page.locator('#units .cat-filter-panel')).toHaveAttribute('data-open', 'true');
    await expect(bar).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const slot = document.querySelector('#units .cat-toolbar-slot');
          return Boolean(slot && document.activeElement && slot.contains(document.activeElement));
        }),
      )
      .toBe(true);

    // 2. 科技与建筑目录中段点轻条「筛选」回顶展开并落焦
    for (const item of [
      { hash: '/techs', root: '#techs', ready: '#tgrid .tech-row' },
      { hash: '/buildings', root: '#buildings', ready: '#bgrid .b-card' },
    ]) {
      await openHash(page, item.hash, { viewport: { width: 390, height: 844 }, ready: item.ready });
      await scrollPastToolbar(page, item.root, 350);
      await expect(bar).toHaveCount(1);
      await bar.locator('[data-cat-mobile-filter="true"]').click();
      await expect(page.locator(`${item.root} .cat-filter-panel`)).toHaveAttribute('data-open', 'true');
      await expect(bar).toHaveCount(0);
      await expect
        .poll(
          () =>
            page.evaluate((sel) => {
              const slot = document.querySelector(`${sel} .cat-toolbar-slot`);
              return Boolean(slot && document.activeElement && slot.contains(document.activeElement));
            }, item.root),
          { message: `${item.root} 焦点应落入工具栏槽` },
        )
        .toBe(true);
    }

    // 3. 文明目录抽屉模式：原地拉起（scrollY 不变）、未改条件保原位回焦轻条、改条件回顶回焦原筛选钮
    await openHash(page, '/civs', { viewport: { width: 390, height: 844 }, ready: '#grid .card' });
    const civMidY = await scrollPastToolbar(page, '#list', 1200);
    await expect(bar).toHaveCount(1);
    const civFilterBtn = bar.locator('[data-cat-mobile-filter="true"]');
    await expect(civFilterBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(civFilterBtn).toHaveAttribute('aria-controls', 'filter-panel');

    await civFilterBtn.click();
    const drawer = page.locator('#filter-panel');
    await expect(drawer).toBeVisible();
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - civMidY)).toBeLessThanOrEqual(2);

    // 未改条件关闭：保留滚动位并回焦轻条筛选钮
    await drawer.locator('.civ-panel-head button').click();
    await expect(drawer).toBeHidden();
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - civMidY)).toBeLessThanOrEqual(2);
    await expect(civFilterBtn).toBeFocused();

    // 再次打开并改动条件后关闭：回顶对齐工具栏并回焦原始筛选按钮
    await civFilterBtn.click();
    await expect(drawer).toBeVisible();
    await page.locator('#ty').selectOption({ index: 1 });
    await drawer.locator('.civ-panel-head button').click();
    await expect(drawer).toBeHidden();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('#list .cat-filter-toggle')).toBeFocused();
  });

  test('AC4: 单位与文明中段进详情后浏览器返回，首帧立显轻条且文明保留卡片回焦', async ({ page }) => {
    // 单位目录中段经名称链接进详情返回（保留卡面回焦与轻条显现）
    await openHash(page, '/units', { viewport: { width: 390, height: 844 }, ready: '#ugrid .unit-row' });
    const unitTarget = page.locator('#ugrid [data-unit-id="1699"]');
    const unitLink = unitTarget.locator('.unit-name-link');
    await unitLink.scrollIntoViewIfNeeded();
    await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    await unitLink.click();
    await expect(page).toHaveURL(/#\/unit\/1699/);
    await page.goBack();
    await expect(page.locator('#ugrid')).toBeVisible();
    await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    await expect(unitLink).toBeFocused();

    // 文明目录中段（契丹 Khitans）进详情返回，保留回焦且首帧立显轻条
    await openHash(page, '/civs', { viewport: { width: 390, height: 844 }, ready: '#grid .card' });
    const khitansLink = page.locator('#grid .card[data-civ="Khitans"] .civ-card-link');
    await khitansLink.scrollIntoViewIfNeeded();
    await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    await khitansLink.click();
    await expect(page).toHaveURL(/#\/civ\/Khitans/);
    await page.goBack();
    await expect(page.locator('#grid .card[data-civ="Khitans"]')).toBeVisible();
    await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    await expect(khitansLink).toBeFocused();
  });

  test('AC5 & AC6: 浮层叠放覆盖、双主题 Axe AA 零违规、桌面端与地图/加成页面隔离', async ({ page }) => {
    await openHash(page, '/civs', { viewport: { width: 390, height: 844 }, ready: '#grid .card' });
    await scrollPastToolbar(page, '#list', 1000);
    const bar = page.locator('[data-cat-mobile-bar="true"]');
    await expect(bar).toHaveCount(1);

    const barCenter = await bar.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });

    const isCoveredBy = async (containerSel: string) =>
      page.evaluate(
        ({ x, y, sel }) => {
          const hit = document.elementFromPoint(x, y);
          const container = document.querySelector(sel);
          return Boolean(hit && container && (hit === container || container.contains(hit)));
        },
        { ...barCenter, sel: containerSel },
      );

    // 1. 文明筛选抽屉覆盖轻条
    await bar.locator('[data-cat-mobile-filter="true"]').click();
    await expect(page.locator('#filter-panel')).toBeVisible();
    expect(await isCoveredBy('#filter-panel')).toBe(true);
    await page.keyboard.press('Escape');

    // 2. 文明速览抽屉覆盖轻条
    const visiblePreviewBtn = page.locator('#grid .card .civ-preview-btn').nth(8);
    await visiblePreviewBtn.scrollIntoViewIfNeeded();
    await visiblePreviewBtn.click();
    await expect(page.locator('#civ-preview')).toBeVisible();
    expect(await isCoveredBy('#civ-preview')).toBe(true);
    await page.keyboard.press('Escape');

    // 3. 全局搜索 .cmdk-mask 覆盖轻条
    await page.locator('header.topbar .searchbtn').click();
    await expect(page.locator('.cmdk-mask')).toBeVisible();
    expect(await isCoveredBy('.cmdk-mask')).toBe(true);
    await page.keyboard.press('Escape');

    // 4. 手机菜单 nav.mainnav.open 覆盖轻条
    await page.locator('header.topbar .burger').click();
    await expect(page.locator('nav.mainnav.open')).toBeVisible();
    expect(await isCoveredBy('nav.mainnav.open')).toBe(true);
    await page.locator('nav.mainnav.open .drawer-close').click();
    await expect(page.locator('nav.mainnav.open')).toHaveCount(0);

    // 5. 浅/深双主题 Axe WCAG 2.0/2.1 AA 零违规
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      await expectAxeClean(page, {
        include: '[data-cat-mobile-bar="true"]',
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `轻条 ${theme} 主题 WCAG AA`,
      });
    }

    // 6. 桌面端 721/901/1280 滚中段绝不出现轻条
    for (const width of [721, 901, 1280]) {
      await openHash(page, '/units', { viewport: { width, height: 844 }, ready: '#ugrid .unit-row' });
      await scrollPastToolbar(page, '#units', 1000);
      await expect(bar, `桌面 ${width}px 不应渲染轻条`).toHaveCount(0);
    }

    // 7. 390px 地图（列表/详情）与文明加成零接入，且文明加成原生吸顶不变
    await openHash(page, '/maps', { viewport: { width: 390, height: 844 }, ready: '.cat-toolbar-slot' });
    await scrollPastToolbar(page, '#maps', 600);
    await expect(bar).toHaveCount(0);
    await page.getByRole('button', { name: '阿拉伯半岛 Arabia', exact: true }).click();
    await expect(page.locator('#map-details')).toBeVisible();
    await expect(bar).toHaveCount(0);

    await openHash(page, '/bonuses', { viewport: { width: 390, height: 844 }, ready: '#bonuses .bg-card' });
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(bar).toHaveCount(0);
    const bonusStickyPos = await page.locator('#bonuses .bon-filter-main').evaluate((el) => getComputedStyle(el).position);
    expect(bonusStickyPos).toBe('sticky');
  });
});
