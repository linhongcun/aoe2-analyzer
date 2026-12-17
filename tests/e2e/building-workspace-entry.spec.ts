import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, hashParams, openHash as openHashPage, test } from './fixtures';

test.describe('建筑详情唯一科技模拟入口、吸顶定位、三态文案与焦点闭环', () => {
  test('冷开建筑页章节栏即吸顶，点击「工作区」纯定位不改 URL/历史且展开后保持高亮', async ({ browser }) => {
    const context = await browser.newContext({
      baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    try {
      await openHashPage(page, '/building/82?civ=Franks', { ready: '#building-workspace', viewport: { width: 1280, height: 900 } });

      // 冷开直达建筑页（未访问其他详情页）时章节栏必须为 sticky 且对齐内容左右留白
      const stickyInit = await page.evaluate(() => {
        const nav = document.querySelector<HTMLElement>('#building nav.bd-jump')!;
        const card = document.querySelector<HTMLElement>('#building-core')!;
        const style = getComputedStyle(nav);
        const navRect = nav.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        return {
          position: style.position,
          zIndex: Number.parseInt(style.zIndex, 10),
          paddingLeft: Number.parseFloat(style.paddingLeft),
          navLeft: navRect.left,
          cardLeft: cardRect.left,
        };
      });
      expect(stickyInit.position).toBe('sticky');
      expect(stickyInit.zIndex).toBe(4);
      expect(stickyInit.paddingLeft).toBeGreaterThanOrEqual(20);
      expect(stickyInit.navLeft).toBeLessThanOrEqual(1);

      // 章节栏紧随「属性」之后存在「工作区」
      const labels = await page.locator('#building nav.bd-jump .bd-jump-btn').allInnerTexts();
      expect(labels.slice(0, 2)).toEqual(['属性', '工作区']);

      // 点击「工作区」仅平滑定位：URL、history.length 不变，不展开 tab=sim，焦点留在锚点本身
      const beforeUrl = page.url();
      const beforeHistory = await page.evaluate(() => history.length);
      const workspaceJump = page.locator('#building nav.bd-jump .bd-jump-btn', { hasText: '工作区' });
      await workspaceJump.click();
      await expect(workspaceJump).toBeFocused();
      expect(page.url()).toBe(beforeUrl);
      expect(await page.evaluate(() => history.length)).toBe(beforeHistory);
      await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
      await expect(page.locator('#building-sim')).toHaveCount(0);

      // 滚到工作区后章节栏仍吸顶于顶栏下方，且「工作区」为唯一当前章节
      await expect.poll(() => workspaceJump.getAttribute('aria-current')).toBe('location');
      await expect(page.locator('#building nav.bd-jump [aria-current="location"]')).toHaveCount(1);
      const stickyAfter = await page.evaluate(() => {
        const nav = document.querySelector<HTMLElement>('#building nav.bd-jump')!;
        const topbar = document.querySelector<HTMLElement>('header.topbar')!;
        return { navTop: nav.getBoundingClientRect().top, topbarBottom: topbar.getBoundingClientRect().bottom };
      });
      expect(Math.abs(stickyAfter.navTop - stickyAfter.topbarBottom)).toBeLessThanOrEqual(2);

      // 进入 sim 后章节栏保持「工作区」高亮；点击「生产与研究」回切 overview 且不被返回按钮截焦
      await page.getByTestId('building-workspace-sim').click();
      await expect(page.locator('#building-sim')).toBeFocused();
      await expect.poll(() => workspaceJump.getAttribute('aria-current')).toBe('location');
      await page.locator('#building nav.bd-jump .bd-jump-btn', { hasText: '生产与研究' }).click();
      await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
      await expect(page.locator('#building-catalog-section')).toBeVisible();
      const activeIdAfterChapter = await page.evaluate(() => document.activeElement?.id ?? '');
      expect(activeIdAfterChapter).not.toBe('building-open-sim');
    } finally {
      await context.close();
    }
  });

  test('三态说明、20/18 驻军分支、不可建改选文明、养鱼场与科技树阻断不留裸标题', async ({ page, openHash, browser }) => {
    test.setTimeout(120_000);

    // 1. 城堡 82（支持驻军）：已选可建 / 未选 / 未知文明
    await openHash('/building/82?civ=Franks', { ready: '#building-workspace', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="sidebar-open-sim"]')).toHaveCount(0);
    await expect(page.getByTestId('building-workspace-sim')).toHaveCount(1);
    await expect(page.getByTestId('building-workspace-sim')).toHaveText('打开建筑科技模拟');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('在本页模拟，沿用已选文明、时代与科技。返回概览时保留调整。');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('也可单独配置驻军预览。');
    await expect(page.locator('[data-t="workspace-open-garrison"]')).toBeVisible();

    await openHash('/building/82', { ready: '#building-workspace', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#building-civ')).toContainText('未指定文明');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('可在模拟面板中选择文明。');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('预览驻军需先在上方选择能建城堡的文明。');

    await openHash('/building/82?civ=Fake', { ready: '#building-workspace', viewport: { width: 390, height: 844 } });
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('可在模拟面板中选择文明。');
    await expect(page.locator('.bd-workspace-warn')).toHaveCount(0);

    // 2. 阿兹特克马厩 101（不可建文明）：提示具体名称，顶部与模拟内选择器均显示「改选文明」
    await openHash('/building/101?civ=Aztecs', { ready: '#building-workspace', viewport: { width: 360, height: 800 } });
    await expect(page.locator('#building-civ')).toContainText('改选文明');
    await expect(page.locator('.bd-workspace-warn')).toHaveText('阿兹特克无法建造马厩。');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('可在模拟面板中改选能建造它的文明。');
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('预览驻军需先在上方选择能建马厩的文明。');
    await page.getByTestId('building-workspace-sim').click();
    await expect(page.locator('#building-sim')).toBeFocused();
    await expect(page.locator('#sim-inline-civ')).toContainText('改选文明');
    await expect(page.locator('[data-t="workspace-return"]')).toBeVisible();
    await expect(page.locator('[data-t="workspace-open-garrison"]')).toBeVisible();

    // 3. 铁匠铺 103（无驻军分支）：仅保留唯一模拟入口，无驻军文案与按钮；旧 tab=garrison 深链回落概览
    await openHash('/building/103?civ=Franks', { ready: '#building-workspace', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('[data-t="workspace-open-garrison"]')).toHaveCount(0);
    await expect(page.locator('[data-t="workspace-status"]')).not.toContainText('驻军');
    await openHash('/building/103?civ=Franks&tab=garrison', { ready: '#building-workspace', viewport: { width: 1280, height: 900 } });
    await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');

    // 4. 阻断 trees 请求：铁匠铺 103 侧栏不出现裸「用工具继续研究」标题；城堡 82 保留独立可用项（攻城/回血）
    const ctx = await browser.newContext({
      baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
      viewport: { width: 1280, height: 900 },
    });
    const blockedPage = await ctx.newPage();
    try {
      await blockedPage.route(/\/(?:assets\/)?trees(?:-[^/]+)?\.(?:json|js)(?:\?.*)?$/, (route) => route.abort('failed'));
      await openHashPage(blockedPage, '/building/103?civ=Franks', { ready: '[data-t="cost-trees-error"]', viewport: { width: 1280, height: 900 } });
      await expect(blockedPage.locator('.bd-cost-col .bd-tools-wrap')).toHaveCount(0);
      await expect(blockedPage.locator('.bd-cost-col .bd-tools-heading')).toHaveCount(0);

      await openHashPage(blockedPage, '/building/82?civ=Franks', { ready: '[data-t="cost-trees-error"]', viewport: { width: 1280, height: 900 } });
      await expect(blockedPage.locator('.bd-cost-col .bd-tools-wrap')).toHaveCount(1);
      await expect(blockedPage.getByTestId('building-siege-entry')).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('条件回流、后退、分享链接、双向互切与键盘/鼠标完整焦点闭环（含西班牙炮塔解锁延迟与取消）', async ({ page, context, openHash, browser }) => {
    test.setTimeout(120_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    // 1. 条件沿用、勾选建筑学级联石工术回流施工副文、浏览器后退与分享链接校验
    await openHash('/building/82?civ=Franks&age=4', { ready: '#building-workspace', viewport: { width: 1280, height: 900 } });
    await page.getByTestId('building-workspace-sim').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#building-sim')).toBeFocused();
    await expect(page.locator('#building-sim h3', { hasText: '建筑科技模拟' })).toBeVisible();
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('正在本页模拟建筑科技。返回概览时保留调整。');

    // 验证 #building-sim 顶部位于吸顶章节栏之下
    await expect
      .poll(() =>
        page.evaluate(() => {
          const nav = document.querySelector<HTMLElement>('#building nav.bd-jump')!.getBoundingClientRect();
          const sim = document.querySelector<HTMLElement>('#building-sim')!.getBoundingClientRect();
          return sim.top - nav.bottom;
        }),
      )
      .toBeGreaterThanOrEqual(8);

    await page.getByRole('checkbox', { name: /建筑学/ }).check();
    expect(hashParams(page).get('techs')).toBe('50,51');

    // 分享链接复制验证（sharePageUrl 含 /building/82/ 与全部参数）
    const shareCopy = page.locator('#building .bd-share-card section.share-image').getByRole('button', { name: '复制页面链接' });
    await shareCopy.click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const copiedUrl = new URL(copied);
    expect(copiedUrl.pathname.endsWith('/building/82/')).toBe(true);
    expect(copiedUrl.searchParams.get('civ')).toBe('Franks');
    expect(copiedUrl.searchParams.get('tab')).toBe('sim');
    expect(copiedUrl.searchParams.get('techs')).toBe('50,51');

    // 返回概览 -> 焦点落回 #building-open-sim 且按钮完整可见，施工副文同步带入 2 项科技
    await page.locator('[data-t="workspace-return"]').click();
    await expect(page.locator('#building')).toHaveAttribute('data-view', 'overview');
    await expect(page.locator('#building-open-sim')).toBeFocused();
    await expect(page.locator('[data-t="construction-note"]')).toContainText('带入 2 项科技');
    const openBtnVisible = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>('#building nav.bd-jump')!.getBoundingClientRect();
      const btn = document.querySelector<HTMLElement>('#building-open-sim')!.getBoundingClientRect();
      return btn.top >= nav.bottom - 1 && btn.bottom <= window.innerHeight + 1;
    });
    expect(openBtnVisible).toBe(true);

    // 浏览器后退回到同配置 sim 且不抢焦
    await page.goBack();
    await expect(page.locator('#building')).toHaveAttribute('data-view', 'sim');
    expect(hashParams(page).get('techs')).toBe('50,51');

    // 2. 390 手机端：sim -> garrison -> sim -> 返回概览 双向互切与焦点不掉回 BODY
    await openHash('/building/82?civ=Franks', { ready: '#building-workspace', viewport: { width: 390, height: 844 } });
    await page.getByTestId('building-workspace-sim').click();
    await expect(page.locator('#building-sim')).toBeFocused();
    await page.locator('[data-t="workspace-open-garrison"]').click();
    await expect(page.locator('#building-garrison')).toBeFocused();
    await expect(page.locator('[data-t="workspace-status"]')).toContainText('正在预览驻军配置。');
    await page.getByTestId('building-workspace-sim').click();
    await expect(page.locator('#building-sim')).toBeFocused();
    await page.locator('[data-t="workspace-open-garrison"]').click();
    await expect(page.locator('#building-garrison')).toBeFocused();
    await page.locator('[data-t="workspace-return"]').click();
    await expect(page.locator('#building-open-sim')).toBeFocused();

    // 未选文明冷开 tab=sim 不抢焦；点击「配置驻军预览」落焦短面板 #building-garrison
    await openHash('/building/82?tab=sim', { ready: '#building-sim', viewport: { width: 390, height: 844 } });
    const coldActiveId = await page.evaluate(() => document.activeElement?.id ?? '');
    expect(coldActiveId).not.toBe('building-sim');
    await page.locator('[data-t="workspace-open-garrison"]').click();
    await expect(page.locator('#building-garrison')).toBeFocused();
    await expect(page.locator('[data-t="garrison-needs-civ"]')).toBeVisible();

    // 3. 西班牙炮塔 236?civ=Spanish&age=4 延迟加载解锁面板：先落 #building-sim，加载完落 #building-shape-unlock-panel；已在 sim 内再次点击仍聚焦；延迟期间用户移焦则不拉回
    const ctx = await browser.newContext({
      baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
      viewport: { width: 1280, height: 900 },
    });
    const unlockPage = await ctx.newPage();
    try {
      let releaseSim: (() => void) | null = null;
      await unlockPage.route(/\/BuildingSimulator-[^/]+\.js(?:\?.*)?$/, async (route) => {
        await new Promise<void>((resolve) => {
          releaseSim = resolve;
        });
        await route.continue();
      });

      await openHashPage(unlockPage, '/building/236?civ=Spanish&age=4', {
        ready: '[data-t="construction-shape-unlock"]',
        viewport: { width: 1280, height: 900 },
      });
      await unlockPage.getByTestId('building-construction-entry').click();
      await expect(unlockPage.locator('#building-sim')).toBeFocused();
      releaseSim?.();
      await expect(unlockPage.locator('#building-shape-unlock-panel')).toBeFocused();

      // 已在 sim 内点击其他处后再次点击侧栏「查看解锁条件」，仍重新落焦解锁面板
      await unlockPage.locator('#building-civ').focus();
      await expect(unlockPage.locator('#building-civ')).toBeFocused();
      await unlockPage.getByTestId('building-construction-entry').click();
      await expect(unlockPage.locator('#building-shape-unlock-panel')).toBeFocused();

      // 新上下文测试：延迟加载期间用户离开焦点至 #building-civ，加载完成后绝不被拉回
      const ctx2 = await browser.newContext({
        baseURL: process.env.BASE_URL ?? 'http://localhost:4173/',
        viewport: { width: 1280, height: 900 },
      });
      const leavePage = await ctx2.newPage();
      try {
        let releaseSim2: (() => void) | null = null;
        await leavePage.route(/\/BuildingSimulator-[^/]+\.js(?:\?.*)?$/, async (route) => {
          await new Promise<void>((resolve) => {
            releaseSim2 = resolve;
          });
          await route.continue();
        });
        await openHashPage(leavePage, '/building/236?civ=Spanish&age=4', {
          ready: '[data-t="construction-shape-unlock"]',
          viewport: { width: 1280, height: 900 },
        });
        await leavePage.getByTestId('building-construction-entry').click();
        await expect(leavePage.locator('#building-sim')).toBeFocused();
        await leavePage.locator('#building-civ').focus();
        await expect(leavePage.locator('#building-civ')).toBeFocused();
        releaseSim2?.();
        await expect(leavePage.locator('#building-shape-unlock-panel')).toBeVisible();
        await leavePage.waitForTimeout(150);
        await expect(leavePage.locator('#building-civ')).toBeFocused();
      } finally {
        await ctx2.close();
      }
    } finally {
      await ctx.close();
    }
  });

  test('三宽双主题工作区按钮 48px 高度、边缘命中、零横溢与 Axe WCAG AA 0 违规', async ({ page, openHash }) => {
    test.setTimeout(120_000);
    for (const width of [360, 390, 1280] as const) {
      for (const theme of ['light', 'dark'] as const) {
        const height = width === 360 ? 800 : width === 390 ? 844 : 900;
        await openHash('/building/82?civ=Franks', { ready: '#building-workspace', viewport: { width, height }, theme });
        await applyTheme(page, theme);
        await expectNoHorizontalOverflow(page, `castle-${width}-${theme}`);

        // 工作区按钮 >= 48px 且边缘点位可命中
        const simBtn = page.getByTestId('building-workspace-sim');
        await simBtn.scrollIntoViewIfNeeded();
        const box = await simBtn.boundingBox();
        expect(box?.height ?? 0, `simBtn-height-${width}-${theme}`).toBeGreaterThanOrEqual(48);
        const edgeHitOk = await page.evaluate(() => {
          const btn = document.getElementById('building-open-sim')!;
          const rect = btn.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const pts: [number, number][] = [
            [cx, cy],
            [cx, Math.max(rect.top + 2, cy - 21.9)],
            [cx, Math.min(rect.bottom - 2, cy + 21.9)],
            [Math.max(rect.left + 2, cx - 21.9), cy],
            [Math.min(rect.right - 2, cx + 21.9), cy],
          ];
          return pts.every(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit === btn || btn.contains(hit);
          });
        });
        expect(edgeHitOk, `edge-hit-${width}-${theme}`).toBe(true);

        await expectAxeClean(page, {
          include: '#building',
          tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          label: `building-82-${width}-${theme}`,
        });
      }
    }
  });
});
