import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectNoWrappedNums, test, type Page } from './fixtures';

async function toggleQuickReq(page: Page, name: string): Promise<void> {
  await page.locator('[data-testid="civ-quick-filters"] .civ-qchip.is-req').filter({ hasText: name }).click();
}

test('从骑士(41)加血统(31)选柏柏尔切排序视图、筛失切中国、筛空撤旧入口到清空恢复（#2238）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  const preview = page.locator('#civ-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('亚美尼亚');

  // 骑士 41 -> 加血统 31（含柏柏尔/中国/马扎尔，不含法兰克/孟加拉）
  await toggleQuickReq(page, '骑士');
  await expect(page.locator('#cnt')).toHaveText('41 / 56 个文明');
  await toggleQuickReq(page, '血统');
  await expect(page.locator('#cnt')).toHaveText('31 / 56 个文明');
  const ids = await page.locator('#grid > .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')));
  expect(ids).toEqual(expect.arrayContaining(['Berbers', 'Chinese', 'Magyars']));
  expect(ids).not.toContain('Franks');
  expect(ids).not.toContain('Bengalis');

  // 选柏柏尔，切换三档排序与网格/紧凑仍稳定指向柏柏尔
  await page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn').click();
  await expect(preview).toContainText('柏柏尔');
  await expect(preview).toContainText('土堡');
  await expect(preview).toContainText('马格里布骆驼');
  for (const sortLabel of ['按定位', '按资料片', 'A–Z'] as const) {
    await page.getByRole('group', { name: '排序方式' }).getByRole('button', { name: sortLabel, exact: true }).click();
    await expect(page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(preview).toContainText('柏柏尔');
  }
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(preview).toContainText('柏柏尔');
  await page.getByRole('button', { name: '网格', exact: true }).click();

  // 搜中国仅剩 1 项：桌面自动切至中国，详情/两工具/科技全部指向中国，零柏柏尔/土堡残留
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  await search.fill('中国');
  await expect(page.locator('#cnt')).toHaveText('1 / 56 个文明');
  await expect(page.locator('#grid .card')).toHaveCount(1);
  await expect(preview).toContainText('中国');
  await expect(preview).toContainText('长城');
  await expect(preview).toContainText('火箭术');
  await expect(preview).not.toContainText('柏柏尔');
  await expect(preview).not.toContainText('土堡');
  await expect(preview.getByRole('link', { name: '查看详情 中国', exact: true })).toHaveAttribute('href', /#\/civ\/Chinese\?civList=/);
  await expect(preview.getByRole('link', { name: '沙盘 中国', exact: true })).toHaveAttribute('href', '#/sandbox?civ=Chinese');
  await expect(preview.getByRole('link', { name: '阵容推荐 建议 中国', exact: true })).toHaveAttribute('href', '#/formations?civ=Chinese');

  // 不经零结果直接清空筛选：中国仍在结果集内，保留选中中国
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveText('共 56 个文明');
  await expect(preview).toContainText('中国');

  // 切至按定位排序后在网格与紧凑双视图分别筛空：撤除所有旧详情/工具链接，键盘 Tab 无法触达旧入口
  await page.getByRole('group', { name: '排序方式' }).getByRole('button', { name: '按定位', exact: true }).click();
  for (const viewLabel of ['网格', '紧凑'] as const) {
    await page.getByRole('button', { name: viewLabel, exact: true }).click();
    await search.fill('xxxz0zxx');
    await expect(page.locator('#cnt')).toHaveText('0 / 56 个文明');
    await expect(page.getByTestId('civ-empty')).toBeVisible();
    await expect(preview).toBeHidden();
    await expect(page.locator('#civ-preview a[href], #civ-preview button')).toHaveCount(0);
    await expect(page.locator('#grid .card')).toHaveCount(0);
    // 从空态清空按钮正反 Tab 均不落入任何旧 civ 链接
    const emptyReset = page.locator('.civ-empty-reset');
    await emptyReset.focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.closest('#civ-preview') !== null)).toBe(false);
    await emptyReset.click();
    await expect(page.locator('#cnt')).toHaveText('共 56 个文明');
    // 清空后保持按定位排序，桌面首项为孟加拉
    await expect(page.locator('#grid > .card').first()).toHaveAttribute('data-civ', 'Bengalis');
    await expect(preview).toContainText('孟加拉');
  }
});

test('输入法组词、候选别名和尚、静态分享复开、无效排序与无效必备移除（#2238）', async ({ page, context, browser, openHash }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openHash('/civs?sort=unknown&sort=dlc&ty=cav', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  // 重复/未知排序回退默认 A-Z 并保留有效骑兵条件（骑兵 A-Z 首项为孟加拉，清空后全量首项为亚美尼亚）
  await expect(page.locator('#grid > .card').first()).toHaveAttribute('data-civ', 'Bengalis');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid > .card').first()).toHaveAttribute('data-civ', 'Armenians');

  // 中文 IME 组词期间不改结果或 URL，取消恢复原查询，确认后一次提交
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  await search.focus();
  await page.evaluate(() => {
    const inp = document.getElementById('q') as HTMLInputElement;
    inp.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(inp, 'falan');
    inp.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'falan' }));
  });
  await expect(page.locator('#cnt')).toHaveText('共 56 个文明');
  await expect(page).not.toHaveURL(/[?&]q=/);
  await page.evaluate(() => {
    const inp = document.getElementById('q') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(inp, '法兰克');
    inp.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '法兰克' }));
  });
  await expect(page.locator('#cnt')).toHaveText('1 / 56 个文明');
  await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Franks');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();

  // 候选别名「和尚」命中僧侣
  await page.getByRole('button', { name: '更多单位与科技', exact: true }).click();
  await page.locator('#option-search').fill('和尚');
  await expect(page.getByRole('checkbox', { name: '添加单位 僧侣', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // 骑士 + 血统 + 按资料片排序 -> 选柏柏尔切紧凑不污染分享链接 -> 复制后在新上下文无偏好复开
  await toggleQuickReq(page, '骑士');
  await toggleQuickReq(page, '血统');
  await page.getByRole('group', { name: '排序方式' }).getByRole('button', { name: '按资料片', exact: true }).click();
  await page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn').click();
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const expectedOrder = await page.locator('#grid > .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')));
  expect(expectedOrder).toHaveLength(31);
  expect(expectedOrder[0]).toBe('Chinese');
  expect(expectedOrder.indexOf('Chinese')).toBeLessThan(expectedOrder.indexOf('Berbers'));

  await page.locator('.civ-copy-filter .detail-copy-button').click();
  await expect(page.locator('.civ-copy-filter [role="status"]')).toHaveText('链接已复制');
  const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiedUrl).toContain('req=u%3A38%2Ct%3A435');
  expect(copiedUrl).toContain('sort=dlc');
  expect(copiedUrl).not.toContain('Berbers');
  expect(copiedUrl).not.toContain('compact');

  // 无偏好新上下文直接复开静态分享地址（桌面网格选首项中国、手机无抽屉）
  const freshDesktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const fdPage = await freshDesktop.newPage();
  await fdPage.goto(copiedUrl);
  await expect(fdPage.locator('#grid > .card')).toHaveCount(31);
  await expect(fdPage.locator('#grid')).toHaveAttribute('data-view', 'grid');
  await expect(fdPage.locator('#civ-preview')).toContainText('中国');
  const freshOrder = await fdPage.locator('#grid > .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')));
  expect(freshOrder).toEqual(expectedOrder);
  await freshDesktop.close();

  const freshMobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const fmPage = await freshMobile.newPage();
  await fmPage.goto(copiedUrl);
  await expect(fmPage.locator('#grid > .card')).toHaveCount(31);
  await expect(fmPage.locator('#civ-preview')).toBeHidden();
  await freshMobile.close();

  // 无效必备项 req=u:999999 阻断并可单独移除，期间复制按钮禁用
  await openHash('/civs?req=u:999999,u:38', { ready: '[data-testid="requirements-blocked"]', viewport: { width: 1280, height: 900 } });
  await expect(page.getByTestId('requirements-blocked')).toBeVisible();
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(page.locator('#civ-preview a[href], #civ-preview button')).toHaveCount(0);
  await expect(page.locator('.civ-copy-filter .detail-copy-button')).toBeDisabled();
  await page.getByRole('button', { name: '移除无效条件 1', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveText('41 / 56 个文明');
  await expect(page.locator('.civ-copy-filter .detail-copy-button')).toBeEnabled();
});

test('手机 390 紧凑中段马扎尔：两种详情入口 × 站内返回与浏览器后退均精确保位与回焦（#2238）', async ({ page, openHash }) => {
  await openHash('/civs?req=u%3A38%2Ct%3A435', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#cnt')).toHaveText('31 / 56 个文明');

  const magyars = page.locator('#grid .card[data-civ="Magyars"]');
  const malians = page.locator('#grid .card[data-civ="Malians"]');

  // 将马扎尔滚动至屏幕中部
  const placeMagyarsMid = async () => {
    await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('#grid .card[data-civ="Magyars"]')!;
      const rect = card.getBoundingClientRect();
      window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - 400), behavior: 'auto' });
    });
    await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    return magyars.evaluate((el) => el.getBoundingClientRect().top);
  };

  // 1. 打开抽屉并 Esc 关闭，保持原位且回焦主按钮
  const initialTop = await placeMagyarsMid();
  await magyars.locator('.civ-preview-btn').click();
  const drawer = page.locator('#civ-preview');
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveAttribute('role', 'dialog');
  await expect(drawer.getByRole('button', { name: '关闭速览', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(magyars.locator('.civ-preview-btn')).toBeFocused();
  expect(Math.abs((await magyars.evaluate((el) => el.getBoundingClientRect().top)) - initialTop)).toBeLessThanOrEqual(2);

  // 2. 四条真实往返：（名称链接 / 速览查看详情）×（站内返回筛选结果 / 浏览器后退）
  for (const entry of ['name', 'preview'] as const) {
    for (const backMode of ['in-app', 'browser'] as const) {
      const beforeTop = await placeMagyarsMid();
      if (entry === 'name') {
        await magyars.locator('.civ-card-link').click();
      } else {
        await magyars.locator('.civ-preview-btn').click();
        await expect(drawer).toBeVisible();
        await drawer.getByRole('link', { name: '查看详情 马扎尔', exact: true }).click();
      }
      await expect(page).toHaveURL(/#\/civ\/Magyars\?civList=/);
      await expect(page.locator('#detail h1')).toContainText('马扎尔');

      if (backMode === 'in-app') {
        await page.getByRole('link', { name: '返回筛选结果', exact: true }).click();
      } else {
        await page.goBack();
      }
      await expect(page).toHaveURL(/#\/civs\?req=u%3A38%2Ct%3A435/);
      await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
      await expect(drawer).toBeHidden();
      await expect(magyars.locator('.civ-card-link')).toBeFocused();
      await expect(magyars).toHaveClass(/is-return-target/);

      await expect
        .poll(async () => Math.abs((await magyars.evaluate((el) => el.getBoundingClientRect().top)) - beforeTop), {
          message: `${entry} + ${backMode} 卡顶位置误差应 <= 2px`,
        })
        .toBeLessThanOrEqual(2);

      // 下一行马里仍完整可见，轻条仍可用
      const maliansBox = (await malians.boundingBox())!;
      expect(maliansBox.y + maliansBox.height).toBeLessThanOrEqual(844);
      await expect(page.locator('[data-cat-mobile-bar="true"]')).toHaveCount(1);
    }
  }
});

test('工具带参落地与后退、选甲点乙名、1024/1023 跨宽保留选中与多宽度零溢（#2238）', async ({ page, openHash }) => {
  await openHash('/civs?req=u%3A38%2Ct%3A435', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  const preview = page.locator('#civ-preview');

  // 选柏柏尔，再点中国名称链接：只进入中国，不进柏柏尔
  await page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn').click();
  await expect(preview).toContainText('柏柏尔');
  await page.locator('#grid .card[data-civ="Chinese"] .civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Chinese\?civList=/);
  await expect(page.locator('#detail h1')).toContainText('中国');
  await page.goBack();
  await expect(page.locator('#grid .card[data-civ="Chinese"] .civ-card-link')).toBeFocused();

  // 从柏柏尔速览进沙盘与阵容推荐，落地页文明相符，浏览器后退恢复目录
  await page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn').click();
  await expect(preview).toContainText('柏柏尔');
  await preview.getByRole('link', { name: '沙盘 柏柏尔', exact: true }).click();
  await expect(page).toHaveURL(/#\/sandbox\?civ=Berbers/);
  await expect(page.locator('#bociv')).toHaveAttribute('data-value', 'Berbers');
  await page.goBack();
  await expect(page.locator('#grid .card[data-civ="Berbers"] .civ-card-link')).toBeFocused();

  await page.locator('#grid .card[data-civ="Chinese"] .civ-preview-btn').click();
  await preview.getByRole('link', { name: '阵容推荐 建议 中国', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Chinese/);
  await expect(page.locator('[data-testid="formations-result"]')).toBeVisible({ timeout: 20_000 });
  await page.goBack();
  await expect(page.locator('#grid .card[data-civ="Chinese"] .civ-card-link')).toBeFocused();

  // 1024 -> 1023 跨宽：收起右栏且保留柏柏尔选中，不将侧栏强转为弹窗抽屉
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn').click();
  await expect(preview).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(preview).toBeHidden();
  await expect(page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#grid .card[data-civ="Berbers"] .civ-preview-btn')).toHaveAttribute('aria-expanded', 'false');

  // 360/720/721/1023/1024/1440 浅深双主题零横溢、数字不折行与 Axe 清洁
  for (const width of [360, 720, 721, 1023, 1024, 1440]) {
    await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
    await expectNoHorizontalOverflow(page, `${width}px 无横溢`);
    await expectNoWrappedNums(page, '#list [data-cat-toolbar="result-bar"]', `${width}px 结果栏数字不折行`);
  }
  await applyTheme(page, 'dark');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expectAxeClean(page, { include: '#list', label: '1280 深色含右栏 Axe' });
});

test('科技树慢载与失败重试、无必备条件时局部科技资料失败重试（#2238）', async ({ browser, baseURL }) => {
  const root = baseURL ?? 'http://127.0.0.1:48428/';
  // 1. 有必备条件时拦截 trees chunk -> 失败态撤旧入口并可点击重试恢复
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p1 = await ctx1.newPage();
  let failTrees = true;
  await p1.route('**/assets/trees-*.js', (route) => (failTrees ? route.abort('failed') : route.continue()));
  await p1.goto(`${root}#/civs?req=u%3A38%2Ct%3A435`);
  await expect(p1.getByTestId('requirements-error')).toBeVisible();
  await expect(p1.getByTestId('requirements-error')).toContainText('科技树加载失败');
  await expect(p1.locator('#civ-preview a[href], #grid .card')).toHaveCount(0);
  await expect(p1.locator('.civ-copy-filter .detail-copy-button')).toBeDisabled();

  failTrees = false;
  await p1.getByTestId('requirements-error').getByRole('button', { name: '重试', exact: true }).click();
  await expect(p1.locator('#cnt')).toHaveText('31 / 56 个文明');
  await expect(p1.locator('#grid .card')).toHaveCount(31);
  await ctx1.close();

  // 2. 无必备条件时拦截 core chunk -> 列表仍可浏览，速览局部科技提示「部分科技资料暂缺。」并可重试恢复长城与火箭术
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p2 = await ctx2.newPage();
  let failCore = true;
  await p2.route('**/assets/core-*.js', (route) => (failCore ? route.abort('failed') : route.continue()));
  await p2.goto(`${root}#/civs?q=%E4%B8%AD%E5%9B%BD`);
  await expect(p2.locator('#grid .card[data-civ="Chinese"]')).toBeVisible();
  const preview = p2.locator('#civ-preview');
  await expect(preview).toContainText('中国');
  await expect(preview).toContainText('部分科技资料暂缺。');
  await expect(p2.locator('.civ-quick-error')).toContainText('单位与科技加载失败。仍可按文明名称、类型或资料片筛选。');

  failCore = false;
  await preview.getByRole('button', { name: '重试', exact: true }).click();
  await expect(preview).toContainText('长城');
  await expect(preview).toContainText('火箭术');
  await ctx2.close();
});
