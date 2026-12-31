import {
  applyTheme,
  expect,
  expectAxeClean,
  expectNoHorizontalOverflow,
  expectNoWrappedNums,
  nextFrames,
  openRoute,
  pickCiv,
  type Page,
} from './journey';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const FORBIDDEN_RE = /270|271|Unit Repair Cost|Building Repair Cost|UGC|eco\.json|civEco\.Georgians|\bteam\b|effects\.json|待确认|重新核对|唯一/i;
const EXPECTED_TEAM_COPY =
  '已核实的格鲁吉亚团队加成只降低建筑修复费用，不改变造价或修复速度；撒克逊团队加成使修理工修复速率 +25%（含建筑、船只与攻城武器），只加快修复速度，不改变建筑修复总费用。';

async function expectExpandedTeamFootnote(page: Page, label: string): Promise<void> {
  const details = page.locator('#repair-cost details.bd-repair-source-details');
  await expect(details).toHaveAttribute('open', '');
  const teamParagraph = details.locator('.bd-repair-source-body > p').nth(2);
  await expect(teamParagraph).toContainText(EXPECTED_TEAM_COPY);
  const pct = teamParagraph.locator('.num.nw', { hasText: '+25%' });
  await expect(pct).toHaveCount(1);
  const pctGeom = await pct.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    const tops = rects.map((r) => r.top);
    const fontSize = parseFloat(getComputedStyle(el).fontSize);
    return { count: rects.length, spread: tops.length ? Math.max(...tops) - Math.min(...tops) : 999, fontSize };
  });
  expect(pctGeom.count, `${label} +25% 应有可见文字矩形`).toBeGreaterThan(0);
  expect(pctGeom.spread, `${label} +25% 不得折行 (${pctGeom.spread.toFixed(2)}px)`).toBeLessThanOrEqual(6);
  expect(pctGeom.fontSize, `${label} +25% 字号应 >= 12px`).toBeGreaterThanOrEqual(12);
  await expectNoWrappedNums(page, '#repair-cost', `${label} expanded wrapped nums`);
}

export async function checkRepairCostJourney(page: Page): Promise<void> {
  const readRepairTextAndAria = async () =>
    page.locator('#repair-cost').evaluate((el) => {
      const parts: string[] = [el.textContent ?? ''];
      if (el.getAttribute('aria-label')) parts.push(el.getAttribute('aria-label')!);
      for (const node of el.querySelectorAll('[aria-label], [title]')) {
        if (node.getAttribute('aria-label')) parts.push(node.getAttribute('aria-label')!);
        if (node.getAttribute('title')) parts.push(node.getAttribute('title')!);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    });

  const expectNoOcclusion = async (label: string) => {
    await nextFrames(page, 4);
    const geom = await page.evaluate(() => {
      const nav = document.querySelector('header.nav, .top-nav, header')?.getBoundingClientRect();
      const chapters = document.querySelector('#building nav.detail-chapters')?.getBoundingClientRect();
      const stickyBottom = Math.max(nav?.bottom ?? 0, chapters?.bottom ?? 0);
      const repair = document.querySelector('#repair-cost')?.getBoundingClientRect();
      return { stickyBottom, repairTop: repair?.top ?? -999, gap: (repair?.top ?? -999) - stickyBottom };
    });
    expect(geom.gap, `${label} #repair-cost 顶部不得被吸顶导航遮挡 (${geom.gap.toFixed(2)}px)`).toBeGreaterThanOrEqual(8);
  };

  // 1. 实点格鲁吉亚团队入口 → 带参直达本方具备态
  await openRoute(page, '/civ/Georgians', '[data-testid="civ-team"] .community-tool-entry', { viewport: { width: 1280, height: 900 } });
  await page.locator('[data-testid="civ-team"] .community-tool-entry').click();
  await expect(page).toHaveURL(/#\/building\/109\?civ=Georgians#repair-cost$/);
  await expect(page.locator('#building-notes #repair-cost')).toHaveCount(1);
  await expect(page.locator('#building nav.detail-chapters').getByRole('button', { name: '修复费用' })).toHaveCount(0);
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('本方具备');
  await expect(page.locator('#repair-cost')).toContainText('格鲁吉亚团队加成，仅修复费 −25%（×0.75），非造价的 75%');
  await expectNoOcclusion('team-entry 1280');

  const desktopRow = await page.evaluate(() => {
    const repair = document.querySelector('#repair-cost')!;
    const lead = repair.querySelector('.bd-repair-lead')!.getBoundingClientRect();
    const cond = repair.querySelector('.bd-repair-cond')!.getBoundingClientRect();
    const summary = repair.querySelector('details.bd-repair-source-details > summary')!.getBoundingClientRect();
    const repairBox = repair.getBoundingClientRect();
    return {
      sameRow: Math.abs(lead.top - cond.top) < 8 && Math.abs(lead.bottom - cond.bottom) < 8,
      height: repairBox.height,
      summaryW: summary.width,
      summaryH: summary.height,
      summaryRightAligned: Math.abs(summary.right - repairBox.right) <= 1,
    };
  });
  expect(desktopRow.sameRow, '桌面结论与条件应在同一行').toBe(true);
  expect(desktopRow.height, '桌面收起态高度约 49px').toBeLessThanOrEqual(60);
  expect(desktopRow.summaryW).toBeGreaterThanOrEqual(80);
  expect(desktopRow.summaryH).toBeGreaterThanOrEqual(44);
  expect(desktopRow.summaryRightAligned).toBe(true);
  await expect(page.locator('#repair-cost details')).not.toHaveAttribute('open');
  expect(await readRepairTextAndAria()).not.toMatch(FORBIDDEN_RE);

  // 2. 实点村民中性入口 → 无参条件加成态
  await openRoute(page, '/unit/83', 'a[href="#/building/109#repair-cost"]', { viewport: { width: 390, height: 844 } });
  await page.locator('a[href="#/building/109#repair-cost"]').click();
  await expect(page).toHaveURL(/#\/building\/109#repair-cost$/);
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('条件加成');
  await expect(page.locator('#repair-cost')).toContainText('己方或队友选格鲁吉亚，仅修复费 −25%（×0.75），非造价的 75%');
  await expectNoOcclusion('villager-entry 390');

  // 3. 直开旧书签 + 360/390/1280/1440 浅深双主题高度、无溢出、展开 +25% 单行、零内部标识与 Axe
  for (const theme of ['light', 'dark'] as const) {
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [1280, 900],
      [1440, 900],
    ] as const) {
      // 同路由切换视口需重新挂载页面，模拟真实的直开书签冷落地。
      await openRoute(page, '/civs', '#grid .card', { viewport: { width, height }, theme });
      await openRoute(page, '/building/109#repair-cost', '#repair-cost', { viewport: { width, height }, theme, waitFonts: true });
      await expectNoOcclusion(`bookmark ${width} ${theme}`);
      await expect(page.locator('#repair-cost details')).not.toHaveAttribute('open');
      const box = await page.locator('#repair-cost').boundingBox();
      expect(box, `${width} ${theme} boundingBox`).not.toBeNull();
      if (width < 800) {
        expect(box!.height, `${width} ${theme} 手机收起态 <= 160px (${box!.height}px)`).toBeLessThanOrEqual(160);
      } else {
        expect(box!.height, `${width} ${theme} 桌面收起态 <= 60px (${box!.height}px)`).toBeLessThanOrEqual(60);
        const sameRow = await page.evaluate(() => {
          const lead = document.querySelector('#repair-cost .bd-repair-lead')!.getBoundingClientRect();
          const cond = document.querySelector('#repair-cost .bd-repair-cond')!.getBoundingClientRect();
          return Math.abs(lead.top - cond.top) < 8 && Math.abs(lead.bottom - cond.bottom) < 8;
        });
        expect(sameRow, `${width} ${theme} 桌面未选态结论与条件应在同一行`).toBe(true);
      }
      expect(await readRepairTextAndAria(), `${width} ${theme} 零内部标识`).not.toMatch(FORBIDDEN_RE);
      await expectNoHorizontalOverflow(page, `repair-cost ${width} ${theme}`);
      await expectNoWrappedNums(page, '#repair-cost', `repair-cost wrapped nums ${width} ${theme}`);

      await page.locator('#repair-cost details.bd-repair-source-details > summary').click();
      await expectExpandedTeamFootnote(page, `bookmark ${width} ${theme}`);
      expect(await readRepairTextAndAria(), `${width} ${theme} expanded 零内部标识`).not.toMatch(FORBIDDEN_RE);
      await expectNoHorizontalOverflow(page, `repair-cost expanded ${width} ${theme}`);
    }
    await openRoute(page, '/building/109#repair-cost', '#repair-cost', { viewport: { width: 1280, height: 900 }, theme, waitFonts: true });
    await expectAxeClean(page, { include: '#building-notes', tags: AXE_TAGS, label: `building-notes repair-cost ${theme} axe` });
  }

  // 4. 格鲁吉亚不可建建筑（1251 营垒）→ 条件加成 + 需格鲁吉亚队友
  await openRoute(page, '/building/1251?civ=Georgians#repair-cost', '#repair-cost', { viewport: { width: 360, height: 800 }, theme: 'dark' });
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('条件加成');
  await expect(page.locator('#repair-cost')).toContainText('需格鲁吉亚队友，仅修复费 −25%（×0.75），非造价的 75%');
  await expect(page.locator('#repair-cost')).not.toContainText('本方具备');
  await expectNoOcclusion('krepost 360');

  // 5. 键盘展开/Tab 顺序 + 同建筑换文明/换主题保留开合态 + 切建筑重收起 + 四态实切
  await openRoute(page, '/building/109#repair-cost', '#repair-cost', { viewport: { width: 1280, height: 900 }, theme: 'light' });
  const details = page.locator('#repair-cost details.bd-repair-source-details');
  const summary = details.locator('> summary');
  const civLink = details.locator('a[href="#/civ/Georgians"]');
  const extLink = details.locator('a[target="_blank"]');

  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expectExpandedTeamFootnote(page, 'keyboard-1280');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(civLink).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(extLink).toBeFocused();
  await expect(extLink).toHaveAttribute('aria-label', '外部参考资料（新窗口打开）');
  await page.keyboard.press('Shift+Tab');
  await expect(civLink).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(summary).toBeFocused();

  await applyTheme(page, 'dark');
  await expect(details).toHaveAttribute('open', '');

  await pickCiv(page, '#building-civ', 'Georgians');
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('本方具备');
  await expect(details).toHaveAttribute('open', '');

  await pickCiv(page, '#building-civ', 'Franks');
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('条件加成');
  await expect(page.locator('#repair-cost')).toContainText('有格鲁吉亚队友时，仅修复费 −25%（×0.75），非造价的 75%');
  await expect(details).toHaveAttribute('open', '');

  await page.locator('#building-civ').click();
  await page.getByRole('option', { name: '未指定文明', exact: true }).click();
  await expect(page.locator('#repair-cost [data-t="repair-cost-tag"]')).toHaveText('条件加成');
  await expect(page.locator('#repair-cost')).toContainText('己方或队友选格鲁吉亚，仅修复费 −25%（×0.75），非造价的 75%');
  await expect(details).toHaveAttribute('open', '');

  await summary.focus();
  await page.keyboard.press('Space');
  await expect(details).not.toHaveAttribute('open');

  await summary.click();
  await expect(details).toHaveAttribute('open', '');
  await page.evaluate(() => { window.location.hash = '/building/82'; });
  await expect(page.locator('#building h1')).toContainText('城堡');
  await expect(page.locator('#repair-cost details.bd-repair-source-details')).not.toHaveAttribute('open');
  await page.locator('#repair-cost details.bd-repair-source-details > summary').click();
  await expectExpandedTeamFootnote(page, 'castle-82-1280');
}
