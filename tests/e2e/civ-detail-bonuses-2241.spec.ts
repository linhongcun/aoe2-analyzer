import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  test,
  type Page,
} from './fixtures';

async function jumpToTreeBuilding(page: Page, bid: number) {
  const root = page.locator('.civ-techtree');
  const jumpBtn = root.getByRole('button', { name: /跳到建筑/ });
  await jumpBtn.click();
  await root.locator(`.tjump-list [role="option"][data-bid="${bid}"]`).click();
  const scroller = root.locator('.tscroll');
  await expect
    .poll(async () => {
      const a = await scroller.evaluate((el) => el.scrollLeft);
      await page.waitForTimeout(140);
      const b = await scroller.evaluate((el) => el.scrollLeft);
      return a > 0 && Math.abs(a - b) < 1;
    })
    .toBe(true);
}

async function readTreeColumnMetrics(page: Page, bid: number) {
  return page.evaluate((id) => {
    const scroller = document.querySelector<HTMLElement>('.civ-techtree .tscroll');
    const link = scroller?.querySelector<HTMLAnchorElement>(`a.tbld[data-bid="${id}"]`) ?? null;
    if (!scroller || !link) return null;
    const sr = scroller.getBoundingClientRect();
    const lr = link.getBoundingClientRect();
    const ageBand = scroller.querySelector<HTMLElement>('.tband-age')?.getBoundingClientRect().width ?? 50;
    const effectiveLeft = Math.max(0, sr.left + ageBand);
    const effectiveRight = Math.min(window.innerWidth, sr.right);
    const midY = lr.top + lr.height / 2;
    const probe = (x: number) => {
      const hit = document.elementFromPoint(x, midY);
      return Boolean(hit && (hit === link || link.contains(hit)));
    };
    const active = document.activeElement;
    return {
      scrollY: window.scrollY,
      scrollLeft: scroller.scrollLeft,
      colLeft: lr.left,
      colRight: lr.right,
      effectiveLeft,
      effectiveRight,
      fullyVisible: lr.left >= effectiveLeft - 1 && lr.right <= effectiveRight + 1,
      hits: [probe(lr.left + 4), probe(lr.left + lr.width / 2), probe(lr.right - 4)],
      focusedSame: active === link,
      activeTag: active?.tagName ?? 'NONE',
      previewOpen: Boolean(document.querySelector('[data-testid="tree-node-preview"]')),
    };
  }, bid);
}

test('文明详情客观资料、三档加成、退役保护与七工具入口双宽精确回焦（#2241）', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });

  await expect(page.getByTestId('civ-identity-facts')).toContainText('文明加成');
  await expect(page.getByTestId('civ-identity-facts')).toContainText('4 条');
  await expect(page.getByTestId('civ-identity-facts')).toContainText('团队加成');
  await expect(page.getByTestId('civ-identity-facts')).toContainText('1 条');
  await expect(page.getByTestId('civ-identity-facts')).toContainText('建筑风格');
  await expect(page.getByTestId('civ-identity-facts')).toContainText('西欧');
  await expect(page.getByTestId('civ-identity-facts')).not.toContainText(/数据版本|DE\s*\d+/);
  await expect(page.locator('#detail a[href*="/compare"]')).toHaveCount(0);
  await expect(page.getByTestId('civ-bonuses-catalog-link')).toHaveAttribute('href', '#/bonuses?q=%E6%B3%95%E5%85%B0%E5%85%8B');
  await expect(page.locator('[data-bonus-id="Franks-0"] [data-bonus-level]')).toHaveText('仅文本', { timeout: 10_000 });
  await expect(page.locator('[data-bonus-id="Franks-2"] [data-bonus-level]')).toHaveText('已计入');
  await expect(page.locator('.civ-team-note')).toHaveText('团队加成在 1v1 中对本文明常驻生效。工具是否计入请查看依据。');
  await expect(page.locator('.civ-profile-tools-title')).toHaveText('只带入法兰克，其余条件在工具里设置。');
  await expect(page.locator('#civ-more-title')).toHaveText('用工具继续研究');
  await expect(page.getByTestId('civ-tool-formations')).toContainText('打开阵容推荐');
  await expect(page.getByTestId('civ-tool-formations')).toHaveClass(/is-featured/);

  const toolEntries = [
    ['civ-profile-tool-builds', /#\/sandbox\?civ=Franks/, '.cbo, #bociv'],
    ['civ-profile-tool-production', /#\/production\?civ=Franks/, 'main h1'],
    ['civ-profile-tool-train-total', /#\/production\?mode=train-total&civ=Franks/, 'main h1'],
    ['civ-tool-builds', /#\/sandbox\?civ=Franks/, '.cbo, #bociv'],
    ['civ-tool-production', /#\/production\?civ=Franks/, 'main h1'],
    ['civ-tool-train-total', /#\/production\?mode=train-total&civ=Franks/, 'main h1'],
    ['civ-tool-formations', /#\/formations\?civ=Franks/, '[data-testid="formations-result"]'],
  ] as const;

  for (const vp of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await openHash('/civ/Franks', { ready: '#detail h1', viewport: vp });
    for (const [testId, urlRe, readySel] of toolEntries) {
      const link = page.getByTestId(testId);
      await link.scrollIntoViewIfNeeded();
      await link.click();
      await expect(page).toHaveURL(urlRe);
      await expect(page.locator(readySel).first()).toBeVisible({ timeout: 20_000 });
      if (testId === 'civ-tool-formations') {
        const altTab = page.locator('#formation-tab-franks-throwing-axeman-light-cav');
        if (await altTab.count()) {
          await altTab.click();
          await expect(page).toHaveURL(/route=franks-throwing-axeman-light-cav/);
        }
      }
      await page.goBack();
      await expect(page).toHaveURL(/#\/civ\/Franks$/);
      await expect(page.getByTestId(testId), `${vp.width} ${testId} 必须回焦实际发起控件`).toBeFocused({ timeout: 10_000 });
    }
  }
});

test('科技树双宽双主题 16 例键鼠双轴返回、整列可见、左中右实点命中与 900/1680ms 稳定（#2241）', async ({ page, openHash }) => {
  test.setTimeout(240_000);
  for (const theme of ['light', 'dark'] as const) {
    for (const vp of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      for (const bid of [101, 82] as const) {
        for (const mode of ['click', 'enter'] as const) {
          await openHash('/civ/Franks', { ready: '#detail h1', viewport: vp, theme });
          await page.getByTestId('civ-head-techtree').click();
          await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
          await expect(page.locator('.civ-techtree .tree .tcell').first()).toBeVisible({ timeout: 15_000 });

          await jumpToTreeBuilding(page, bid);
          const before = (await readTreeColumnMetrics(page, bid))!;
          expect(before, `${theme} ${vp.width} bid=${bid}`).not.toBeNull();
          expect(before.scrollLeft).toBeGreaterThan(0);
          expect(before.fullyVisible, `${theme} ${vp.width} bid=${bid} 离开前整列可见`).toBe(true);

          const link = page.locator(`.civ-techtree .tscroll a.tbld[data-bid="${bid}"]`);
          if (mode === 'click') {
            await link.click();
          } else {
            await link.focus();
            await page.keyboard.press('Enter');
          }
          await expect(page).toHaveURL(new RegExp(`#\\/building\\/${bid}\\?civ=Franks$`));
          await expect(page.locator('main h1')).toBeVisible();

          await page.goBack();
          await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
          await expect(link).toBeFocused({ timeout: 10_000 });

          for (const waitMs of [0, 900, 780] as const) {
            if (waitMs > 0) await page.waitForTimeout(waitMs);
            const after = (await readTreeColumnMetrics(page, bid))!;
            const tag = `${theme} ${vp.width} bid=${bid} ${mode} +${waitMs}ms`;
            expect(Math.abs(after.scrollY - before.scrollY), `${tag} 纵向位置`).toBeLessThanOrEqual(1);
            expect(Math.abs(after.scrollLeft - before.scrollLeft), `${tag} 横向位置`).toBeLessThanOrEqual(1);
            expect(after.focusedSame, `${tag} 原链接焦点`).toBe(true);
            expect(after.activeTag, `${tag} 非 BODY`).not.toBe('BODY');
            expect(after.fullyVisible, `${tag} 整列可见`).toBe(true);
            expect(after.hits, `${tag} 左中右命中`).toEqual([true, true, true]);
            expect(after.previewOpen, `${tag} 恢复时不弹预览`).toBe(false);
          }

          if (theme === 'light' && vp.width === 390 && bid === 82 && mode === 'enter') {
            await page.goBack();
            await expect(page).toHaveURL(/#\/civ\/Franks$/);
            await expect(page.getByTestId('civ-head-techtree')).toBeFocused({ timeout: 10_000 });
          }
        }
      }
    }
  }

  // 原列截边返回最小修正 + 差异对照保留
  await openHash('/civ/Franks#techtree', { ready: '.civ-techtree .tree .tcell', viewport: { width: 390, height: 844 } });
  await page.locator('#civ-tt-cmp').click();
  await page.locator('.cp-q').fill('Britons');
  await page.locator('.cp-panel [role="option"][data-civ="Britons"]').click();
  await expect(page.locator('#civ-tt-cmp')).toContainText('不列颠');

  await jumpToTreeBuilding(page, 82);
  await page.locator('.civ-techtree .tscroll').evaluate((el) => {
    el.scrollLeft = Math.max(0, el.scrollLeft - 14);
  });
  const castle = page.locator('.civ-techtree .tscroll a.tbld[data-bid="82"]');
  await castle.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/building\/82\?civ=Franks$/);
  await page.goBack();
  await expect(castle).toBeFocused({ timeout: 10_000 });
  const corrected = (await readTreeColumnMetrics(page, 82))!;
  expect(corrected.fullyVisible).toBe(true);
  expect(corrected.hits).toEqual([true, true, true]);
  await expect(page.locator('#civ-tt-cmp')).toContainText('不列颠');
});

test('加成检索 56/281、城堡 47/17、法兰克两路 2 条回焦、三档证据、筛空与无效直达（#2241）', async ({ page, openHash }) => {
  test.setTimeout(180_000);
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#blist > section')).toHaveCount(56);
  await expect(page.locator('#blist li')).toHaveCount(281);
  await expect(page.getByRole('radio', { name: '有计入 198' })).toBeVisible();
  await expect(page.getByRole('radio', { name: '仅文本 83' })).toBeVisible();
  await expect(page.locator('.bon-lv-note')).toHaveText('「有计入」包括已计入和部分计入。');

  for (const vp of [
    { width: 1280, height: 900 },
    { width: 390, height: 844 },
  ]) {
    // 1. 全局搜索「城堡」-> 全部相关加成 (47) -> 仅文本 (17) -> 法兰克城堡费用 -> 后退仍 17 且回焦原行
    await openHash('/', { ready: '#home', viewport: vp });
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '全局搜索', exact: true });
    await dialog.getByRole('combobox', { name: '全局搜索', exact: true }).fill('城堡');
    await dialog.locator('[data-cmdk-action="bonus-more"]').click();
    await expect(page).toHaveURL(/#\/bonuses\?q=%E5%9F%8E%E5%A0%A1$/);
    await expect(page.locator('#blist li')).toHaveCount(47);
    await page.getByRole('radio', { name: /仅文本 17/ }).click();
    await expect(page.locator('#blist li')).toHaveCount(17);

    const castleRow = page.locator('[data-bonus-key="Franks:3"]');
    await castleRow.scrollIntoViewIfNeeded();
    await castleRow.click();
    await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/3$/);
    await expect(page.locator('#bonus')).toContainText('这条加成在游戏内生效，本站计算工具目前未计入。');
    await expect(page.locator('#bonus')).toContainText('游戏数据原始效果（2 条）');
    await page.goBack();
    await expect(page).toHaveURL(/#\/bonuses\?q=%E5%9F%8E%E5%A0%A1$/);
    await expect(page.locator('#blist li')).toHaveCount(17);
    await expect(page.locator('#bcnt')).toContainText('17 / 281 条');
    await expect(page.locator('[data-bonus-key="Franks:3"]')).toBeFocused({ timeout: 10_000 });

    // 2. 手输法兰克与 ?q=法兰克 预填两路 -> 仅文本 (2) -> 采果工 -> 后退均仍 2 条并回焦采果工
    for (const entry of ['manual', 'prefill'] as const) {
      if (entry === 'manual') {
        await openHash('/bonuses', { ready: '#blist li', viewport: vp });
        await page.getByRole('radiogroup', { name: '类别', exact: true }).getByRole('radio', { name: '全部', exact: true }).click();
        await page.getByRole('radiogroup', { name: '计入', exact: true }).getByRole('radio', { name: '全部', exact: true }).click();
        await page.locator('#bq').fill('法兰克');
      } else {
        await openHash('/bonuses?q=%E6%B3%95%E5%85%B0%E5%85%8B', { ready: '#blist li', viewport: vp });
      }
      await expect(page.locator('#blist li')).toHaveCount(5);
      await page.getByRole('radio', { name: /仅文本 2/ }).click();
      await expect(page.locator('#blist li')).toHaveCount(2);
      const forager = page.locator('[data-bonus-key="Franks:0"]');
      await forager.click();
      await expect(page).toHaveURL(/#\/civ\/Franks\/bonus\/0$/);
      await expect(page.locator('#bonus')).toContainText('Foragers work +15% faster');
      await page.goBack();
      await expect(page.locator('#blist li')).toHaveCount(2);
      await expect(page.locator('[data-bonus-key="Franks:0"]')).toBeFocused({ timeout: 10_000 });
    }
  }

  // 3. 三档证据样本：法兰克骑乘游侠 160->192 与时代注、阿兹特克团队部分计入
  await openHash('/civ/Franks/bonus/2', { ready: '#bonus .bextab', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#bonus')).toContainText('选择对应文明和生效时代后，工具会自动计算这项加成。');
  await expect(page.locator('#bonus [data-usage="simulator"]')).toHaveAttribute('data-on', 'true');
  await expect(page.locator('#bonus [data-usage="duel"]')).toHaveAttribute('data-on', 'true');
  await expect(page.locator('#bonus .bextab')).toContainText('160');
  await expect(page.locator('#bonus .bextab')).toContainText('192');
  await expect(page.locator('#bonus .bex-age-note')).toHaveText('表中时代指加成生效时间。游侠属于帝王时代。');

  await openHash('/civ/Aztecs/bonus/team', { ready: '#bonus .busage', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#bonus')).toContainText('部分计入');
  await expect(page.locator('#bonus')).toContainText('团队加成在 1v1 中对本文明常驻生效。');
  await expect(page.locator('#bonus [data-usage="relic"]')).toHaveAttribute('data-on', 'true');
  await expect(page.locator('#bonus [data-usage="sim"]')).toHaveAttribute('data-on', 'false');
  await expect(page.locator('#bonus .busage')).toContainText('圣物收益');
  await expect(page.locator('#bonus .busage')).toContainText('沙盘（开局模拟）');

  // 4. 空态恢复与无效直达提示
  await openHash('/bonuses', { ready: '#blist li', viewport: { width: 390, height: 844 } });
  await page.locator('#bq').fill('法兰克zz2241');
  await expect(page.locator('#blist')).toContainText('没有符合条件的加成。');
  await expect(page.locator('#bon-jump')).toBeDisabled();
  await page.getByRole('button', { name: '清除筛选' }).click();
  await expect(page.locator('#blist li')).toHaveCount(281);
  await expect(page.locator('#bq')).toBeFocused();

  await openHash('/civ/Franks/bonus/999', { ready: '[data-testid="bon-notice"]', viewport: { width: 390, height: 844 } });
  await expect(page.getByTestId('bon-notice')).toContainText('未找到这条加成，已返回加成目录。');
});

test('与 #2238 文明目录两种排序联验（sort=type/dlc 非边界 <=2px、自然滚读保留 civList 与焦点）', async ({ page, openHash }) => {
  test.setTimeout(180_000);

  // 1. 从 #/civs?q=Franks 进入后自然滚读到科技树点马厩再后退 -> 仍保留 civList，站内返回回 1 项
  await openHash('/civs?q=Franks', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
  await page.locator('#grid .card[data-civ="Franks"] .civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=q%3DFranks$/);
  await expect(page.locator('.civ-techtree .tree .tcell').first()).toBeVisible({ timeout: 15_000 });
  await page.locator('#techtree').scrollIntoViewIfNeeded();
  await jumpToTreeBuilding(page, 101);
  await page.locator('.civ-techtree .tscroll a.tbld[data-bid="101"]').click();
  await expect(page).toHaveURL(/#\/building\/101\?civ=Franks$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/civ\/Franks\?civList=q%3DFranks#techtree$/);
  await expect(page.locator('.civ-techtree .tscroll a.tbld[data-bid="101"]')).toBeFocused({ timeout: 10_000 });
  await page.getByRole('link', { name: '返回筛选结果', exact: true }).click();
  await expect(page).toHaveURL(/#\/civs\?q=Franks$/);
  await expect(page.locator('#grid .card')).toHaveCount(1);
  await expect(page.locator('#grid .card[data-civ="Franks"] .civ-card-link')).toBeFocused({ timeout: 10_000 });

  // 2. 两种排序（sort=type / sort=dlc）非边界中段卡片：站内返回与浏览器后退均误差 <= 2px 且回焦名称
  for (const sort of ['type', 'dlc'] as const) {
    for (const backMode of ['in-app', 'browser'] as const) {
      await openHash(`/civs?ty=cav&sort=${sort}`, { ready: '#grid .card', viewport: { width: 1280, height: 900 } });
      const cards = page.locator('#grid > .card');
      const count = await cards.count();
      expect(count).toBeGreaterThanOrEqual(10);
      const midCard = cards.nth(Math.floor(count / 2));
      const midCiv = (await midCard.getAttribute('data-civ'))!;

      const beforeTop = await page.evaluate((en) => {
        const card = document.querySelector<HTMLElement>(`#grid .card[data-civ="${en}"]`)!;
        const rect = card.getBoundingClientRect();
        window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - 420), behavior: 'auto' });
        return card.getBoundingClientRect().top;
      }, midCiv);

      await midCard.locator('.civ-card-link').click();
      await expect(page).toHaveURL(new RegExp(`#\\/civ\\/${midCiv}\\?civList=`));
      await expect(page.locator('#detail h1')).toBeVisible();

      if (backMode === 'in-app') {
        await page.getByRole('link', { name: '返回筛选结果', exact: true }).click();
      } else {
        await page.goBack();
      }
      await expect(page).toHaveURL(new RegExp(`#\\/civs\\?.*sort=${sort}`));
      await expect(page.locator('#civ-preview')).toBeHidden();
      await expect(page.locator(`#grid .card[data-civ="${midCiv}"] .civ-card-link`)).toBeFocused({ timeout: 10_000 });
      await expect
        .poll(
          async () =>
            Math.abs(
              (await page.locator(`#grid .card[data-civ="${midCiv}"]`).evaluate((el) => el.getBoundingClientRect().top)) - beforeTop,
            ),
          { message: `sort=${sort} ${backMode} 非边界卡顶误差应 <= 2px` },
        )
        .toBeLessThanOrEqual(2);
    }
  }
});

test.describe('双宽双主题 Axe、窄屏长名数字不折行与局部失败重试（#2241）', () => {
  test.use({ allowConsoleErrors: true });

  test('360/390/1280 浅深双主题零横溢、数字不折行、Axe 0 违规与加成详情失败重试', async ({ page, openHash }) => {
    test.setTimeout(180_000);
    for (const route of ['/civ/Franks', '/bonuses', '/civ/Franks/bonus/2'] as const) {
      for (const vp of [
        { width: 360, height: 844 },
        { width: 390, height: 844 },
        { width: 1280, height: 900 },
      ]) {
        await openHash(route, { ready: 'main h1', viewport: vp, theme: 'light', waitFonts: true });
        for (const theme of ['light', 'dark'] as const) {
          await applyTheme(page, theme);
          await page.waitForTimeout(200);
          await expectNoHorizontalOverflow(page, `${route} ${vp.width} ${theme}`);
          await expectNoWrappedNums(page, 'main', `${route} ${vp.width} ${theme} 数字不折行`);
          await expectAxeClean(page, { include: 'main', label: `${route} ${vp.width} ${theme} Axe` });
        }
      }
    }

    // 390 长名：埃塞俄比亚 + 波斯长句完整可读
    await openHash('/bonuses', { ready: '#blist li', viewport: { width: 390, height: 844 } });
    await page.locator('#bq').fill('埃塞俄比亚');
    await expect(page.locator('#bg-Ethiopians')).toContainText('Ethiopians');
    await expectNoHorizontalOverflow(page, '390 埃塞俄比亚');
    await page.locator('#bq').fill('城镇中心和码头');
    await expect(page.locator('#bg-Persians .bg-row').first()).toBeVisible();
    await expectNoHorizontalOverflow(page, '390 波斯长句');

    // 加成详情 core 失败保留原文并可重试恢复
    let failCore = true;
    await page.route(/\/assets\/core-[^/]+\.js(?:\?.*)?$/, (route) =>
      failCore ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' }) : route.continue(),
    );
    await page.goto('about:blank');
    await openHash('/civ/Franks/bonus/2', { ready: '#bonus h1', viewport: { width: 390, height: 844 } });
    await expect(page.locator('#bonus h1')).toContainText('骑乘单位');
    await expect(page.locator('.bonus-load-error')).toContainText('这条加成的明细读取失败。');
    failCore = false;
    await page.getByRole('button', { name: '重试读取明细', exact: true }).click();
    await expect(page.locator('#bonus .bextab')).toBeVisible({ timeout: 15_000 });
  });
});
