import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  expectUnobscured44Targets,
  pickCiv,
  test,
  type Page,
} from './fixtures';

async function setEntityCatalogView(page: Page, root: string, view: 'grid' | 'compact'): Promise<void> {
  const results = page.locator(`${root} [data-view]`).first();
  if ((await results.getAttribute('data-view')) === view) return;
  await page
    .locator(`${root} .cat-view-toggle`)
    .getByRole('button', { name: view === 'grid' ? '网格' : '紧凑', exact: true })
    .click();
  await expect(results).toHaveAttribute('data-view', view);
  await page.waitForTimeout(120);
}

async function readCatalogMetrics(page: Page, grid: string, row: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(80);
  return page.evaluate(async ({ grid, row }) => {
    const nodes = [...document.querySelectorAll<HTMLElement>(`${grid} ${row}`)];
    const heights = nodes.map((el) => el.getBoundingClientRect().height).sort((a, b) => a - b);
    const mid = Math.floor(heights.length / 2);
    const median = heights.length ? (heights.length % 2 ? heights[mid]! : (heights[mid - 1]! + heights[mid]!) / 2) : 0;
    const pageHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    const maxScroll = Math.max(1, pageHeight - innerHeight);
    const topInset = innerWidth < 600 ? 119 : 0;
    let minComplete = Number.POSITIVE_INFINITY;
    for (const stop of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) {
      window.scrollTo(0, maxScroll * stop);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const complete = nodes.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.top >= topInset - 0.5 && rect.bottom <= innerHeight + 0.5;
      }).length;
      minComplete = Math.min(minComplete, complete);
    }
    window.scrollTo(0, 0);
    const gridWidth = document.querySelector<HTMLElement>(grid)?.getBoundingClientRect().width ?? 0;
    return { rowCount: nodes.length, median, max: heights.length ? heights[heights.length - 1]! : 0, pageHeight, minComplete, gridWidth };
  }, { grid, row });
}

test.describe('Issue #2239 单位、建筑、科技目录统一筛选、排序、速览与带参操作', () => {
  test('单位目录：163 系列、骑士排序、帝王 25->554 切档、工具直达、空集撤旧入口与双种回程', async ({ page, openHash }) => {
    await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');
    await expect(page.locator('#unit-preview')).toBeVisible();

    // 搜骑士 -> 默认 38,283,569,25 -> 按生命 569,283,38,25 -> 按总价 25,38,283,569
    await page.locator('#uq').fill('骑士');
    await expect(page.locator('#ugrid [data-unit-id]')).toHaveCount(4);
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '38',
      '283',
      '569',
      '25',
    ]);

    await page.getByRole('button', { name: '按生命：基础生命从高到低' }).click();
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '569',
      '283',
      '38',
      '25',
    ]);

    await page.getByRole('button', { name: '按总价：每批基础总价从低到高' }).click();
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
      '25',
      '38',
      '283',
      '569',
    ]);

    // 选中骑士 38，核对法兰克试算持续生产/训练总价链接
    await page.locator('#ugrid [data-unit-id="38"] .unit-preview-btn').click();
    const preview = page.locator('#unit-preview');
    await expect(preview.locator('#unit-preview-title')).toHaveText('骑士');
    await expect(preview.getByTestId('unit-tool-production')).toContainText('以法兰克试算');
    await expect(preview.getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute(
      'href',
      '#/production?civ=Franks&age=3&walk=3&farm=1&techs=&rows=38%3A101%3A1',
    );
    await expect(preview.getByRole('link', { name: '训练总价', exact: true })).toHaveAttribute(
      'href',
      '#/production?mode=train-total&civ=Franks&age=3&units=38%3A1',
    );

    // 选中条顿骑士 25，筛帝王 -> 系列不变，代表/速览/详情/生产切至 554
    await page.locator('#ugrid [data-family-id="25"] .unit-preview-btn').click();
    await expect(preview.locator('#unit-preview-title')).toHaveText('条顿骑士');
    await page.locator('#units .unit-filters-secondary [role="radio"]', { hasText: '帝王' }).click();
    await expect(page.locator('#ugrid [data-family-id="25"]')).toHaveAttribute('data-unit-id', '554');
    await expect(preview.locator('#unit-preview-title')).toHaveText('精锐条顿骑士');
    await expect(preview.getByRole('link', { name: '持续生产', exact: true })).toHaveAttribute('href', /rows=554%3A82%3A1/);

    // 切黑暗时代归零 -> 立即卸载旧速览和旧链接 -> 清空恢复 163
    await page.locator('#units .unit-filters-secondary [role="radio"]', { hasText: '黑暗' }).click();
    await expect(page.locator('#ucnt')).toHaveText('0 / 163 个系列');
    await expect(page.locator('#unit-preview')).toHaveCount(0);
    await page.getByTestId('units-empty').getByRole('button', { name: '清空筛选' }).click();
    await expect(page.locator('#ucnt')).toHaveText('共 163 个系列');

    // 深链重开 + 站内返回与浏览器后退（含短页触底完整露出与焦点恢复）
    await openHash('/units?q=%E9%AA%91%E5%A3%AB&age=3&sort=cost', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
    expect(await page.locator('#ugrid [data-unit-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual(['25', '38']);
    const knightLink = page.locator('#ugrid [data-unit-id="38"] .unit-name-link');
    await knightLink.click();
    await expect(page).toHaveURL(/#\/unit\/38$/);
    await page.locator('nav.crumbs a', { hasText: '单位' }).click();
    await expect(page).toHaveURL(/sort=cost/);
    await expect(knightLink).toBeFocused();
    const boxAfterCrumb = await knightLink.boundingBox();
    expect(boxAfterCrumb && boxAfterCrumb.y >= 0 && boxAfterCrumb.y + boxAfterCrumb.height <= 900).toBe(true);

    // 从速览直达持续生产后浏览器后退恢复
    await page.locator('#ugrid [data-unit-id="38"] .unit-preview-btn').click();
    await page.locator('#unit-preview').getByRole('link', { name: '持续生产', exact: true }).click();
    await expect(page).toHaveURL(/#\/production\?civ=Franks&age=3/);
    await page.goBack();
    await expect(page.locator('#ugrid [data-unit-id="38"]')).toBeVisible();
    await expect(page.locator('#ugrid [data-unit-id="38"] .unit-name-link')).toBeFocused();
  });

  test('建筑目录：马厩 18/2 与法兰克 5/1、养鱼场限制、produces=1 排序与世界奇观三资源', async ({ page, openHash }) => {
    await openHash('/buildings?produces=1&sort=hp', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#bcnt')).toHaveText('13 / 38 座建筑');
    await expect(page.locator('#bgrid [data-building-id]').first()).toHaveAttribute('data-building-id', '82');

    // 马厩 101：全文明 18/2 -> 补选法兰克 -> 5/1 + 施工 + 驻军回血（城堡时代）
    await page.locator('#bgrid [data-building-id="101"] .b-preview-btn').click();
    const preview = page.locator('#building-preview');
    await expect(preview.locator('#building-preview-title')).toHaveText('马厩');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('生产 · 全文明 18');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('研究 · 全文明 2');
    await pickCiv(page, '#building-preview-civ', 'Franks');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('生产 · 法兰克 5 / 全文明 18');
    await expect(preview.getByTestId('building-preview-rosters')).toContainText('研究 · 法兰克 1 / 全文明 2');
    await expect(preview.getByRole('link', { name: '比较多人施工', exact: true })).toHaveAttribute(
      'href',
      /#\/construction\?.*building=101.*civ=Franks.*age=2/,
    );
    await expect(preview.getByRole('link', { name: '计算驻军回血', exact: true })).toHaveAttribute(
      'href',
      '#/garrison-healing?from=building&b=101&civ=Franks',
    );
    await expect(preview.getByTestId('building-tool-healing')).toContainText('城堡时代');

    // 养鱼场 199 不支持村民施工
    await openHash('/buildings?q=%E5%85%BB%E9%B1%BC%E5%9C%BA', { ready: '#bgrid .b-card', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#building-preview').getByTestId('building-tool-construction')).toContainText('养鱼场由渔船建造，不支持村民施工。');
    await expect(page.locator('#building-preview').getByRole('link', { name: '比较多人施工' })).toHaveCount(0);

    // 世界奇观 276 三资源在两视图均不截断
    await openHash('/buildings?q=%E4%B8%96%E7%95%8C%E5%A5%87%E8%A7%82', { ready: '#bgrid .b-card', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#bgrid [data-building-id="276"]')).toContainText('1000');
    await expectNoHorizontalOverflow(page, '建筑 390 网格世界奇观');
    await expectNoWrappedNums(page, '#bgrid [data-building-id="276"]', '世界奇观数字不折行');
  });

  test('科技目录：主研究建筑磨坊 68 / 伐木场 562 时长序、无效 building=50、弓锯前置勾选与长名 756', async ({ page, openHash }) => {
    // 非法主研究建筑 building=50（农田）拦截并可单删
    await openHash('/techs?building=50', { ready: '[data-testid="techs-invalid"]', viewport: { width: 1280, height: 900 } });
    await expect(page.getByTestId('ec-invalid-chip')).toContainText('主研究建筑无效 · 50');
    await expect(page.locator('#tech-preview')).toHaveCount(0);
    await page.getByRole('button', { name: '移除主研究建筑', exact: true }).click();
    await expect(page.locator('#tcnt')).toHaveText('共 199 项科技');

    // 伐木场 562 按时长排序：202(25s), 203(50s), 221(100s)
    await openHash('/techs?building=562&sort=time', { ready: '#tgrid .tech-row', viewport: { width: 1280, height: 900 } });
    expect(await page.locator('#tgrid [data-tech-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tech-id')))).toEqual([
      '202',
      '203',
      '221',
    ]);
    const preview = page.locator('#tech-preview');
    await expect(preview.locator('#tech-preview-title')).toHaveText('双刃斧');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveAttribute(
      'href',
      '#/eco-payoff?civ=Byzantines&target=202&age=2',
    );

    // 切弓锯 203：未勾选前置时不给链接 -> 勾选已研究双刃斧后生成 known=202
    await page.locator('#tgrid [data-tech-id="203"] .tech-preview-btn').click();
    await expect(preview.locator('#tech-preview-title')).toHaveText('弓锯');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveCount(0);
    await preview.getByRole('checkbox', { name: '已研究双刃斧' }).check();
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveAttribute(
      'href',
      '#/eco-payoff?civ=Byzantines&target=203&age=3&known=202',
    );

    // 切 756 第一次十字军东征：长中文名可读且旧收益链接消失
    await page.getByRole('button', { name: '清空筛选', exact: true }).click();
    await page.locator('#tq').fill('第一次十字军东征');
    await expect(page.locator('#tgrid [data-tech-id="756"]')).toHaveCount(1);
    await expect(preview.locator('#tech-preview-title')).toHaveText('第一次十字军东征');
    await expect(preview.getByRole('link', { name: '经济科技收益', exact: true })).toHaveCount(0);
  });

  test('390 手机抽屉聚焦、Esc 回焦与 Axe AA 零违规', async ({ page, openHash }) => {
    await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#unit-preview')).toHaveCount(0);
    const firstBtn = page.locator('#ugrid .unit-row .unit-preview-btn').first();
    await firstBtn.click();
    const drawer = page.locator('#unit-preview[role="dialog"]');
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.ec-preview-close')).toBeFocused();
    await expectAxeClean(page, { include: '#unit-preview', tags: ['wcag2a', 'wcag2aa', 'wcag21aa'], label: '390 单位抽屉浅色' });
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(firstBtn).toBeFocused();
  });

  test('窄容器紧凑行高、整页缩短与同屏完整条数达标', async ({ page, openHash }) => {
    const catalogs = [
      { key: 'units', name: '单位', route: '/units', root: '#units', grid: '#ugrid', row: '.unit-row', medianPhone: 132, completePhone: 5, previous768: 37697, previous1024: 37625 },
      { key: 'buildings', name: '建筑', route: '/buildings', root: '#buildings', grid: '#bgrid', row: '.b-row', medianPhone: 112, completePhone: 6, previous768: 10604, previous1024: 10569 },
      { key: 'techs', name: '科技', route: '/techs', root: '#techs', grid: '#tgrid', row: '.tech-row', medianPhone: 112, completePhone: 6, previous768: 44951, previous1024: 44598 },
    ] as const;
    for (const vp of [
      { width: 360, height: 800, phone: true }, { width: 390, height: 844, phone: true },
      { width: 768, height: 1024, phone: false }, { width: 1024, height: 768, phone: false },
    ] as const) {
      for (const cat of catalogs) {
        await openHash(cat.route, { ready: `${cat.grid} article`, viewport: vp, waitFonts: true });
        await setEntityCatalogView(page, cat.root, 'grid');
        const gridMetrics = await readCatalogMetrics(page, cat.grid, 'article');
        await setEntityCatalogView(page, cat.root, 'compact');
        const compactMetrics = await readCatalogMetrics(page, cat.grid, cat.row);
        expect(compactMetrics.rowCount, `${cat.name} ${vp.width} 紧凑条目数`).toBe(gridMetrics.rowCount);
        if (vp.phone) {
          expect(compactMetrics.median, `${cat.name} ${vp.width} 紧凑中位行高`).toBeLessThanOrEqual(cat.medianPhone);
          expect(compactMetrics.pageHeight, `${cat.name} ${vp.width} 紧凑较网格缩短`).toBeLessThanOrEqual(gridMetrics.pageHeight * 0.7);
          expect(compactMetrics.minComplete, `${cat.name} ${vp.width} 同屏完整条目`).toBeGreaterThanOrEqual(cat.completePhone);
        } else {
          const previous = vp.width === 768 ? cat.previous768 : cat.previous1024;
          expect(compactMetrics.pageHeight, `${cat.name} ${vp.width} 紧凑不高过双列网格`).toBeLessThanOrEqual(gridMetrics.pageHeight + 0.5);
          expect(compactMetrics.pageHeight, `${cat.name} ${vp.width} 紧凑较旧版减半`).toBeLessThanOrEqual(previous * 0.5);
        }
        await expectNoHorizontalOverflow(page, `${cat.name} ${vp.width} 紧凑无横向溢出`);
      }
    }
  });

  test('390 紧凑字段下沉、极端样本、双停靠点与独立焦点框', async ({ page, openHash }) => {
    const catalogs = [
      { key: 'units', name: '单位', route: '/units', root: '#units', grid: '#ugrid', row: '.unit-row', link: '.unit-name-link', button: '.unit-preview-btn', idBlock: '.unit-id', preview: '#unit-preview' },
      { key: 'buildings', name: '建筑', route: '/buildings', root: '#buildings', grid: '#bgrid', row: '.b-row', link: '.b-name-link', button: '.b-preview-btn', idBlock: '.b-row-id', preview: '#building-preview' },
      { key: 'techs', name: '科技', route: '/techs', root: '#techs', grid: '#tgrid', row: '.tech-row', link: '.tech-name-link', button: '.tech-preview-btn', idBlock: '.tech-id', preview: '#tech-preview' },
    ] as const;
    for (const item of catalogs) {
      await openHash(item.route, { ready: `${item.grid} article`, viewport: { width: 390, height: 844 }, waitFonts: true });
      await setEntityCatalogView(page, item.root, 'compact');
      const firstRow = page.locator(`${item.grid} ${item.row}`).first();
      await expectUnobscured44Targets(firstRow.locator(`${item.link}, ${item.button}`), `${item.name}紧凑两停靠点连续热区`);
      const hitInfo = await firstRow.evaluate((row, sel) => {
        const link = row.querySelector<HTMLElement>(sel.link)!;
        const button = row.querySelector<HTMLElement>(sel.button)!;
        const idBlock = row.querySelector<HTMLElement>(sel.idBlock)!;
        const icon = row.querySelector<HTMLElement>('.uico')!;
        const sameTarget = (el: HTMLElement, x: number, y: number) => {
          const hit = document.elementFromPoint(x, y);
          return Boolean(hit && (hit === el || el.contains(hit) || hit.closest('a,button') === el));
        };
        const corners = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          return [
            [r.left + 1, r.top + 1],
            [r.right - 1, r.top + 1],
            [r.left + 1, r.bottom - 1],
            [r.right - 1, r.bottom - 1],
            [r.left + r.width / 2, r.top + r.height / 2],
          ].every(([x, y]) => sameTarget(el, x!, y!));
        };
        const rowRect = row.getBoundingClientRect();
        const iconRect = icon.getBoundingClientRect();
        const after = getComputedStyle(button, '::after');
        return {
          linkCorners: corners(link),
          buttonCorners: corners(button),
          iconHit: sameTarget(button, iconRect.left + iconRect.width / 2, iconRect.top + iconRect.height / 2),
          bottomHit: [rowRect.left + 8, rowRect.left + rowRect.width / 2, rowRect.right - 8].every((x) => sameTarget(button, x, rowRect.bottom - 3)),
          idPosition: getComputedStyle(idBlock).position,
          actionPosition: getComputedStyle(button.parentElement!).position,
          afterPosition: after.position,
          afterInset: after.inset,
          afterRadius: after.borderRadius,
          focusableCount: row.querySelectorAll('a,button,input,select,textarea,[tabindex]').length,
          rowRole: row.getAttribute('role'),
          rowTabIndex: row.getAttribute('tabindex'),
        };
      }, { link: item.link, button: item.button, idBlock: item.idBlock });
      expect(hitInfo, `${item.name}紧凑整行覆盖层与两停靠点`).toEqual({
        linkCorners: true, buttonCorners: true, iconHit: true, bottomHit: true,
        idPosition: 'static', actionPosition: 'static', afterPosition: 'absolute', afterInset: '0px', afterRadius: '0px',
        focusableCount: 2, rowRole: null, rowTabIndex: null,
      });

      await page.mouse.move(4, 4);
      await firstRow.locator(item.link).focus();
      await expect(firstRow.locator(item.link)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(firstRow.locator(item.button)).toBeFocused();
      const focusRing = await firstRow.evaluate((row, buttonSel) => {
        const rowStyle = getComputedStyle(row);
        const buttonStyle = getComputedStyle(row.querySelector(buttonSel)!);
        return { rowOutline: rowStyle.outlineStyle, buttonOutline: [buttonStyle.outlineStyle, buttonStyle.outlineWidth, buttonStyle.outlineOffset] };
      }, item.button);
      expect(focusRing, `${item.name}速览焦点框独立可见`).toEqual({ rowOutline: 'none', buttonOutline: ['solid', '2px', '2px'] });
      await page.keyboard.press('Shift+Tab');
      await expect(firstRow.locator(item.link)).toBeFocused();
      await expectAxeClean(page, {
        tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        label: `${item.name} 390 紧凑全页 Axe`,
      });

      if (item.key === 'units') {
        const monk = page.locator('#ugrid [data-unit-id="125"]');
        const monkState = await monk.evaluate((row) => ({
          text: (row as HTMLElement).innerText,
          englishClip: getComputedStyle(row.querySelector('[lang="en"]')!).clip,
          conditionDisplay: getComputedStyle(row.querySelector('.unit-training-condition')!).display,
          statHeight: row.querySelector('.unit-stats')!.getBoundingClientRect().height,
        }));
        expect(monkState.text).toContain('生命');
        expect(monkState.text).toContain('近战护甲');
        expect(monkState.text).toContain('穿刺护甲');
        expect(monkState.text).not.toContain('远程护甲');
        expect(monkState.englishClip).toBe('rect(0px, 0px, 0px, 0px)');
        expect(monkState.conditionDisplay).toBe('none');
        expect(monkState.statHeight).toBeLessThanOrEqual(24);
        const louText = await page.locator('#ugrid [data-unit-id="1948"]').evaluate((row) => (row as HTMLElement).innerText);
        expect(louText).toContain('中国等 5 个文明');
        expect(await page.locator('#ugrid [data-unit-id="1105"]').evaluate((row) => (row as HTMLElement).innerText)).toContain('-2');
      }
      if (item.key === 'buildings') {
        const wonder = page.locator('#bgrid [data-building-id="276"]');
        const wonderState = await wonder.evaluate((row) => ({
          text: (row as HTMLElement).innerText, height: row.getBoundingClientRect().height, costItems: row.getAttribute('data-cost-items'),
          rosterDisplay: getComputedStyle(row.querySelector('.b-row-roster')!).display, typeDisplay: getComputedStyle(row.querySelector('.b-type-tag')!).display,
        }));
        expect(wonderState.text).toContain('工期 3500 秒');
        expect(wonderState.text).toContain('生命 4800');
        expect(wonderState.height).toBeLessThanOrEqual(120);
        expect(wonderState.costItems).toBe('3');
        expect(wonderState.rosterDisplay).toBe('none');
        expect(wonderState.typeDisplay).toBe('none');
      }
      if (item.key === 'techs') {
        const strongholdText = await page.locator('#tgrid [data-tech-id="482"]').evaluate((row) => (row as HTMLElement).innerText);
        expect(strongholdText).toContain('凯尔特');
        expect(strongholdText).not.toContain('失落帝国');
        const genericText = await page.locator('#tgrid [data-tech-id="202"]').evaluate((row) => (row as HTMLElement).innerText);
        expect(genericText).not.toContain('56 文明');
        await expect(page.locator('#tgrid [data-tech-id="202"] .tech-tail')).toHaveCSS('display', 'none');
        await expect(page.locator('#tgrid [data-tech-id="202"] .tech-rt')).toHaveCSS('border-left-style', 'solid');
        const longText = await page.locator('#tgrid [data-tech-id="756"]').evaluate((row) => (row as HTMLElement).innerText);
        expect(longText).toContain('第一次十字军东征');
        expect(longText).toContain('西西里');
      }

      await firstRow.scrollIntoViewIfNeeded();
      const rowBox = (await firstRow.boundingBox())!;
      await page.mouse.click(rowBox.x + 24, rowBox.y + 22);
      await expect(page.locator(`${item.preview}[role="dialog"]`), `${item.name}图标实点打开速览`).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(firstRow.locator(item.button)).toBeFocused();
      await page.mouse.click(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height - 3);
      await expect(page.locator(`${item.preview}[role="dialog"]`), `${item.name}行底实点打开速览`).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  test('390 科技独特文明、刚看过与已选中状态可并存', async ({ page, openHash }) => {
    await openHash('/techs', { ready: '#tgrid article', viewport: { width: 390, height: 844 }, waitFonts: true });
    await setEntityCatalogView(page, '#techs', 'compact');
    await page.locator('#tgrid [data-tech-id="574"] .tech-preview-btn').click();
    await expect(page.locator('#tech-preview[role="dialog"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#tgrid [data-tech-id="574"] .tech-name-link').click();
    await page.locator('nav.crumbs a', { hasText: '科技' }).click();
    const returned = page.locator('#tgrid [data-tech-id="574"]');
    await expect(returned).toHaveClass(/is-return-target/);
    await expect(returned).toHaveClass(/is-selected/);
    const states = await page.evaluate(() => ({
      returnedText: (document.querySelector('#tgrid [data-tech-id="574"]') as HTMLElement).innerText,
      siblingText: (document.querySelector('#tgrid [data-tech-id="575"]') as HTMLElement).innerText,
      returnedStatus: document.querySelector('#tgrid [data-tech-id="574"] .ec-item-status')?.textContent?.trim() ?? '',
      selectedButton: document.querySelector('#tgrid [data-tech-id="574"] .tech-preview-btn')?.textContent?.trim() ?? '',
    }));
    expect(states.returnedText).toContain('埃塞俄比亚');
    expect(states.siblingText).toContain('埃塞俄比亚');
    expect(states.returnedStatus).toBe('刚看过');
    expect(states.selectedButton).toContain('已选中');
  });


  test('紧凑容器边界、521 类型标签与中宽双行结构稳定', async ({ page, openHash }) => {
    await openHash('/buildings', { ready: '#bgrid article', viewport: { width: 552, height: 900 }, waitFonts: true });
    await setEntityCatalogView(page, '#buildings', 'compact');
    const readBuildingType = async () => page.locator('#bgrid .b-row').first().evaluate((row) => ({
      container: row.closest('.ec-results-col')!.getBoundingClientRect().width,
      typeDisplay: getComputedStyle(row.querySelector('.b-type-tag')!).display,
    }));
    expect(await readBuildingType()).toEqual({ container: 520, typeDisplay: 'none' });
    await page.setViewportSize({ width: 553, height: 900 });
    await page.waitForTimeout(120);
    expect((await readBuildingType()).typeDisplay).toBe('flex');

    await openHash('/techs', { ready: '#tgrid article', viewport: { width: 800, height: 900 }, waitFonts: true });
    await setEntityCatalogView(page, '#techs', 'compact');
    await expect(page.locator('.tech-head')).toBeHidden();
    await page.setViewportSize({ width: 801, height: 900 });
    await page.waitForTimeout(120);
    await expect(page.locator('.tech-head')).toBeVisible();

    await openHash('/units', { ready: '#ugrid article', viewport: { width: 840, height: 900 }, waitFonts: true });
    await setEntityCatalogView(page, '#units', 'compact');
    await expect(page.locator('.unit-head')).toBeHidden();
    await page.setViewportSize({ width: 841, height: 900 });
    await page.waitForTimeout(120);
    await expect(page.locator('.unit-head')).toBeVisible();

    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(160);
    const mediumRows = await page.locator('#ugrid .unit-row').first().evaluate((row) => {
      const link = row.querySelector('.unit-name-link')!.getBoundingClientRect();
      const mid = row.querySelector('.unit-mid')!.getBoundingClientRect();
      const stats = row.querySelector('.unit-stats')!.getBoundingClientRect();
      return { midSharesFirstRow: mid.top < link.bottom && mid.bottom > link.top, statsBelowMid: stats.top >= mid.bottom - 1 };
    });
    expect(mediumRows).toEqual({ midSharesFirstRow: true, statsBelowMid: true });
  });

  test('390 紧凑回程状态留在名称区且保持两个键盘停靠点', async ({ page, openHash }) => {
    const catalogs = [
      { name: '单位', route: '/units', root: '#units', grid: '#ugrid', row: '.unit-row', link: '.unit-name-link', idBlock: '.unit-id', crumb: '单位', maxHeight: 132 },
      { name: '建筑', route: '/buildings', root: '#buildings', grid: '#bgrid', row: '.b-row', link: '.b-name-link', idBlock: '.b-row-id', crumb: '建筑', maxHeight: 120 },
      { name: '科技', route: '/techs', root: '#techs', grid: '#tgrid', row: '.tech-row', link: '.tech-name-link', idBlock: '.tech-id', crumb: '科技', maxHeight: 112 },
    ] as const;
    for (const item of catalogs) {
      await openHash(item.route, { ready: `${item.grid} article`, viewport: { width: 390, height: 844 }, waitFonts: true });
      await setEntityCatalogView(page, item.root, 'compact');
      await page.locator(`${item.grid} ${item.row} ${item.link}`).first().click();
      await page.locator('nav.crumbs a', { hasText: item.crumb }).click();
      const returned = page.locator(`${item.grid} ${item.row}`).first();
      await expect(returned).toHaveClass(/is-return-target/);
      const state = await returned.evaluate((row, idBlock) => ({
        statusText: row.querySelector('.ec-item-status')?.textContent?.trim() ?? '',
        statusInNameBlock: Boolean(row.querySelector('.ec-item-status')?.closest(idBlock)),
        focusableCount: row.querySelectorAll('a,button,input,select,textarea,[tabindex]').length,
        height: row.getBoundingClientRect().height,
      }), item.idBlock);
      expect(state.statusText).toMatch(/刚看过|上次查看/);
      expect(state.statusInNameBlock, `${item.name}回程状态在名称区`).toBe(true);
      expect(state.focusableCount, `${item.name}回程仍两个键盘停靠点`).toBe(2);
      expect(state.height, `${item.name}回程行高仍紧凑`).toBeLessThanOrEqual(item.maxHeight);
    }
  });

  for (const item of [
    { name: '单位', route: '/units', root: '#units', ready: '#ugrid .unit-row' },
    { name: '建筑', route: '/buildings', root: '#buildings', ready: '#bgrid .b-card' },
    { name: '科技', route: '/techs', root: '#techs', ready: '#tgrid .tech-row' },
  ] as const) {
    test(`${item.name}目录 360/390/1280 × 浅深双主题零溢出、数字不折行与 Axe AA 零违规`, async ({ page, openHash }) => {
      for (const width of [360, 390, 1280] as const) {
        for (const theme of ['light', 'dark'] as const) {
          await openHash(item.route, { ready: item.ready, viewport: { width, height: 900 }, theme });
          await applyTheme(page, theme);
          await page.waitForTimeout(180);
          await expectNoHorizontalOverflow(page, `${item.route}-${width}-${theme}`);
          await expectNoWrappedNums(page, `${item.root} [data-cat-toolbar="result-bar"]`, `${item.route}-resultbar-${width}-${theme}`);
          if (width !== 360) {
            await expectAxeClean(page, {
              include: item.root,
              tags: ['wcag2a', 'wcag2aa', 'wcag21aa'],
              label: `${item.route}-${width}-${theme}`,
            });
          }
        }
      }
    });
  }
});
