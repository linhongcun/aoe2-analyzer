import civs from '../../data/game/civs.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectUnobscured44Targets, pickCiv, test, type Locator, type Page } from './fixtures';

const shortestTech = techs.reduce((shortest, tech) => (tech.zh.length < shortest.zh.length ? tech : shortest), techs[0]!);

test('文明目录筛选、必备条件、速览抽屉、紧凑视图与名称/拼音检索（#206/#857/#1828/#1685）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('#filter-panel')).toBeHidden();

  // 按条件筛选：DLC 西方霸主 + 单位骑士 -> Burgundians & Sicilians -> 单项移除 + 清空
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect.poll(() => page.locator('#grid .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')).sort())).toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '移除 DLC 西方霸主', exact: true }).click();
  await expect(page.locator('#dlc')).toHaveValue('');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  // 速览使用真实加成并可进入完整文明详情
  const franks = civs.find((c) => c.en === 'Franks')!;
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks.bon[0]!);
  await preview.getByRole('link', { name: '打开完整文明资料' }).click();
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 360px 紧凑视图与中/英/拼音检索
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 360, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  const search = page.getByRole('searchbox', { name: '搜索文明', exact: true });
  for (const q of ['亚美尼亚', 'Armenians', 'yameiniya', 'ymny']) {
    await search.fill(q);
    await expect(page.locator('#grid .card')).toHaveCount(1);
    await expect(page.locator('#grid .card').first()).toHaveAttribute('data-civ', 'Armenians');
  }
  await expectNoHorizontalOverflow(page);
});

test('文明目录 Direction 2 通透页头、内联快速筛选与响应式列数（issue 2086）', async ({ page, context, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 900 } });

  // 1. 文明目录启用 clean 页头；桌面显示 9 枚类型芯片 + 5 枚必备单位/科技芯片。
  await expect(page.locator('.cat-banner-art')).toHaveCount(0);
  await expect(page.locator('[data-testid="civ-quick-filters"] .civ-qchip')).toHaveCount(14);

  // 2. 类型芯片单选写入 / 移除 ty，并与侧栏 select 同步。
  const cavChip = page.locator('.civ-qchip[data-ty="cav"]');
  await cavChip.click();
  await expect(page).toHaveURL(/[?&]ty=cav/);
  await expect(cavChip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ty')).toHaveValue('cav');

  // 复制筛选链接携带当前 ty；剪贴板拒绝时给出手动复制框。
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copyButton = page.locator('.civ-copy-filter .detail-copy-button');
  await expect(copyButton).toHaveAccessibleName('复制筛选链接');
  await copyButton.click();
  await expect(page.locator('.civ-copy-filter [role="status"]')).toHaveText('链接已复制');
  await expect(copyButton).toHaveAccessibleName('链接已复制');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('ty=cav');
  await page.evaluate(() => Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('clipboard denied')) } }));
  await copyButton.click();
  const copyFallback = page.locator('.civ-copy-filter .detail-copy-fallback');
  await expect(copyFallback).toBeVisible();
  await expect(copyFallback.locator('input')).toHaveValue(/ty=cav/);
  await cavChip.click();
  await expect(page).not.toHaveURL(/[?&]ty=/);
  await expect(cavChip).toHaveAttribute('aria-pressed', 'false');

  // 3. 必备芯片增删 req 条件、同步生效条件条与筛选计数，并核验 AC-6 链接热区。
  const filterToggle = page.locator('#list .cat-filter-toggle');
  const knightChip = page.locator('[data-testid="civ-quick-filters"] .civ-qchip.is-req').filter({ hasText: '骑士' });
  await knightChip.click();
  await expect(page.locator('[data-testid="requirement-chip"]')).toContainText('骑士');
  await expect(filterToggle).toHaveText('筛选（1）');
  await knightChip.click();
  await expect(page.locator('[data-testid="requirement-chip"]')).toHaveCount(0);
  await expect(filterToggle).toHaveText('筛选');

  const quickReqs = await page.locator('[data-testid="civ-quick-filters"] .civ-qchip.is-req').all();
  for (const chip of quickReqs) await chip.click();
  const reqLinks = page.locator('[data-testid="requirement-chip"] > a');
  await expect(reqLinks).toHaveCount(quickReqs.length);
  await expectUnobscured44Targets(page.locator('#list .cat-banner--clean nav.crumbs a, #list .cat-banner--clean .crumbs-row > a.fbbtn, #list [data-testid="requirement-chip"] > a, #list [data-testid="requirement-chip"] button'));
  await page.locator('[data-testid="requirement-chip"] button').first().click();
  await expect(reqLinks).toHaveCount(quickReqs.length - 1);
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  // 4. 更多单位与科技打开既有侧栏并直接落焦候选搜索框；最短科技名验证热区不抢占移除按钮。
  await page.getByRole('button', { name: '更多单位与科技', exact: true }).click();
  await expect(page.locator('#filter-panel')).toBeVisible();
  await expect(page.locator('#option-search')).toBeFocused();
  await page.locator('#option-search').fill(shortestTech.zh);
  await page.getByRole('checkbox', { name: `添加科技 ${shortestTech.zh}`, exact: true }).check();
  await expect(page.locator('[data-testid="requirement-chip"] > a')).toHaveText(shortestTech.zh);
  await expectUnobscured44Targets(page.locator('#list [data-testid="requirement-chip"] > a, #list [data-testid="requirement-chip"] button'), '最短科技条件链接与移除按钮命中区');
  await page.locator('[data-testid="requirement-chip"] button').click();
  await expect(page.locator('[data-testid="requirement-chip"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-panel')).toBeHidden();

  // 5. 侧栏关闭时宽屏 4 列、中宽 3 列、手机 1 列且隐藏快速筛选。
  const firstRowCount = async () => page.locator('#grid > .card').evaluateAll((cards) => cards.filter((card) => Math.abs(card.getBoundingClientRect().top - (cards[0]?.getBoundingClientRect().top ?? -999)) < 2).length);
  for (const [width, columns] of [[1440, 4], [1100, 3], [768, 2], [390, 1]] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(firstRowCount).toBe(columns);
  }
  await expect(page.locator('.civ-quick')).toBeHidden();

  // 6. 其他目录同为无装饰图内容页头，且保留目录图标与规模统计。
  await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.cat-banner-art')).toHaveCount(0);
  await expect(page.locator('.cat-icon')).toBeVisible(); await expect(page.locator('.cat-banner-metric')).toContainText('个单位系列');
});

test('文明详情页头切换、查看科技树主 CTA、大小写规范化、空态回退与情境工具入口（#77/#974/#477/#1829）', async ({ page, openHash }) => {
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  // 点击查看科技树 CTA 聚焦科技树章节
  await page.getByTestId('civ-head-techtree').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');

  // 页头文明选择器切换至日本
  await pickCiv(page, '#civ-head-switch', 'Japanese');
  await expect(page).toHaveURL(/#\/civ\/Japanese$/);
  await expect(page.locator('#detail h1')).toContainText('日本');

  // 小写/全大写路径规范化（replace）
  await openHash('/civ/franks', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await openHash('/civ/BRITONS?tab=techtree', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Britons/);

  // 未知文明优雅提示而非白屏崩溃
  await openHash('/civ/AtlantisUnknown', { ready: 'main h1' });
  await expect(page.locator('main')).toContainText(/找不到|未找到/);

  // 底部「关于与反馈」默认收起，键盘可展开
  await openHash('/civ/Franks', { ready: '.civ-about-toggle' });
  const toggle = page.locator('.civ-about-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.civ-about-content')).toBeVisible();
});

test('文明特色/区域单位与建筑、独特科技、背景艺术、推荐阵容骨架与文本校准（#450/#456/#463/#1758/#1440）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 独特建筑（西西里城楼）与区域单位（玛雅鹰斥候/鹰勇士）保留详情文明上下文
  await openHash('/civ/Sicilians', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('城楼');
  await openHash('/civ/Mayans', { ready: '[data-testid="civ-regional-units"]' });
  await expect(page.getByTestId('civ-regional-units')).toContainText('鹰斥候');

  // 魏旧阵容单向迁至 #/formations（封建默认、帝王三路、核心短板与无敌情仅持续生产），文明详情无 #formations
  await openHash('/civ/Wei#formations', { ready: '[data-testid="formations-result"] .formation-action' });
  await expect(page).toHaveURL(/#\/formations\?civ=Wei$/);
  await expect(page.locator('#formation-wei-feudal-scouts')).toBeVisible();
  await page.getByTestId('formations-age-picker').getByRole('radio', { name: '帝王', exact: true }).click();
  await expect(page).toHaveURL(/#\/formations\?civ=Wei&age=4$/); const formations = page.getByTestId('formations-result');
  await expect(formations.getByRole('tab')).toHaveCount(3); await expect(formations.locator('.formation-weakness')).toContainText('核心短板');
  await expect(formations.locator('#fm-duel')).toHaveCount(0); await expect(formations.locator('#fm-production')).toHaveAttribute('href', /#\/production\?civ=Wei/); await formations.getByRole('tab').nth(1).click();
  await expect(formations).toContainText(/主力兵种|必配主力/);
  for (const [en, sel, text] of [['Wei', '#detail h1', '魏'], ['Shu', '#detail h1', '蜀'], ['Jurchens', '#detail', '强化堡垒'], ['Tatars', '#detail', '丝护甲']] as const) {
    await openHash(`/civ/${en}`, { ready: '#detail h1' });
    await expect(page.locator(sel)).toContainText(text);
    if (en === 'Wei') await expect(page.locator('#formations')).toHaveCount(0);
  }

  // 文明详情不再提供已下线对比入口，阵容推荐与持续生产预填当前文明
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.locator('#detail a[href*="/compare"]')).toHaveCount(0);
  await expect(page.locator('#detail a[href="#/formations?civ=Franks"]')).toBeVisible();
  await expect(page.locator('#detail a[href*="/production?civ=Franks"]').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

async function clickCenterExpectingLink(page: Page, target: Locator, expectedCiv: string): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box, `目标元素应可见: ${expectedCiv}`).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  const hit = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return {
        isCardLink: Boolean(el?.closest('a.civ-card-link')),
        civ: el?.closest<HTMLElement>('.card')?.getAttribute('data-civ') ?? null,
      };
    },
    [cx, cy] as const,
  );
  expect(hit).toEqual({ isCardLink: true, civ: expectedCiv });
  await page.mouse.click(cx, cy);
}

test('文明目录整卡点击热区与速览隔离（桌面 1280 与手机 390 双视图，#2052）', async ({ page, openHash }) => {
  // 1. 桌面 1280x800 网格视图：点击定位、补充标签、加成、独特单位、卡片留白均直达详情
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  const bohemians = page.locator('#grid .card[data-civ="Bohemians"]');

  for (const sel of ['.civ-type', '.civ-type-badge', '.civ-bonus-preview', '.civ-unique']) {
    await clickCenterExpectingLink(page, bohemians.locator(sel).first(), 'Bohemians');
    await expect(page).toHaveURL(/#\/civ\/Bohemians$/);
    await expect(page.locator('#detail h1')).toContainText('波希米亚');
    await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  }

  // 卡片留白区（右下角内缩 8px）命中主链接直达详情
  await bohemians.scrollIntoViewIfNeeded();
  const cardBox = (await bohemians.boundingBox())!;
  const blankX = cardBox.x + cardBox.width - 8;
  const blankY = cardBox.y + cardBox.height - 8;
  const blankHit = await page.evaluate(
    ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('a.civ-card-link')),
    [blankX, blankY] as const,
  );
  expect(blankHit).toBe(true);
  await page.mouse.click(blankX, blankY);
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  // 带筛选词时点击加成区直达详情并携带 civList 参数；点击速览按钮仅开速览
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('searchbox', { name: '搜索文明', exact: true }).fill('Bohemians');
  await expect(page.locator('#grid .card')).toHaveCount(1);
  await bohemians.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs\?q=Bohemians/);
  await clickCenterExpectingLink(page, bohemians.locator('.civ-bonus-preview'), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians\?civList=/);

  // 2. 桌面 1280x800 紧凑视图：点击独特单位与行留白均直达详情；点击速览保持 #/civs
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await bohemians.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#civ-preview')).toBeHidden();

  await clickCenterExpectingLink(page, bohemians.locator('.civ-unique'), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await bohemians.scrollIntoViewIfNeeded();
  const compactBox = (await bohemians.boundingBox())!;
  const compactBlankX = compactBox.x + 8;
  const compactBlankY = compactBox.y + compactBox.height - 6;
  await page.mouse.click(compactBlankX, compactBlankY);
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  // 3. 手机 390x844 网格与紧凑双视图
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'grid');
  await bohemians.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.keyboard.press('Escape');
  await clickCenterExpectingLink(page, bohemians.locator('.civ-type-badge').first(), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await clickCenterExpectingLink(page, bohemians.locator('.civ-bonus-preview'), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await bohemians.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.keyboard.press('Escape');
  await clickCenterExpectingLink(page, bohemians.locator('.civ-names'), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);
});

test('文明目录桌面 Hover 联动、速览隔离与键盘聚焦环无障碍零回归（#2052）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();

  // 全 56 卡零嵌套交互元素 & 每卡严格 2 处 Tab 停靠
  const a11yStructure = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#grid > .card')];
    const nested = document.querySelectorAll('#grid > .card a button, #grid > .card button a, #grid > .card a a').length;
    const focusCounts = cards.map((card) => card.querySelectorAll('a[href], button:not([disabled])').length);
    return { count: cards.length, nested, allTwo: focusCounts.every((n) => n === 2) };
  });
  expect(a11yStructure).toEqual({ count: civs.length, nested: 0, allTwo: true });

  // 网格 Hover 联动与速览隔离
  const franks = page.locator('#grid .card[data-civ="Franks"]');
  await franks.scrollIntoViewIfNeeded();
  const readCardVisual = () =>
    franks.evaluate((card) => {
      const cs = getComputedStyle(card);
      const zh = getComputedStyle(card.querySelector('.civ-zh')!);
      const btn = getComputedStyle(card.querySelector('.civ-preview-btn')!);
      return {
        borderColor: cs.borderColor,
        backgroundColor: cs.backgroundColor,
        boxShadow: cs.boxShadow,
        transform: cs.transform,
        zhUnderline: zh.textDecorationLine.includes('underline'),
        zhColor: zh.color,
        btnBg: btn.backgroundColor,
      };
    });

  const gridDefault = await readCardVisual();
  const bonusBox = (await franks.locator('.civ-bonus-preview').boundingBox())!;
  await page.mouse.move(bonusBox.x + bonusBox.width / 2, bonusBox.y + bonusBox.height / 2);
  const bonusCursor = await page.evaluate(
    ([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor,
    [bonusBox.x + bonusBox.width / 2, bonusBox.y + bonusBox.height / 2] as const,
  );
  expect(bonusCursor).toBe('pointer');
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return {
        zhUnderline: s.zhUnderline,
        zhChanged: s.zhColor !== gridDefault.zhColor,
        borderChanged: s.borderColor !== gridDefault.borderColor,
        hasShadow: s.boxShadow !== 'none',
        transform: s.transform,
      };
    })
    .toEqual({ zhUnderline: true, zhChanged: true, borderChanged: true, hasShadow: true, transform: 'none' });

  const btnBox = (await franks.locator('.civ-preview-btn').boundingBox())!;
  await page.mouse.move(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return {
        zhUnderline: s.zhUnderline,
        transform: s.transform,
        borderColor: s.borderColor,
        boxShadow: s.boxShadow,
        backgroundColor: s.backgroundColor,
      };
    })
    .toEqual({
      zhUnderline: false,
      transform: 'none',
      borderColor: gridDefault.borderColor,
      boxShadow: 'none',
      backgroundColor: gridDefault.backgroundColor,
    });

  const readFocus = (card: Locator) =>
    card.evaluate((el) => {
      const gridRect = document.getElementById('grid')!.getBoundingClientRect();
      const cardRect = el.getBoundingClientRect();
      const link = getComputedStyle(el.querySelector('.civ-card-link')!);
      const cs = getComputedStyle(el);
      const btn = getComputedStyle(el.querySelector('.civ-preview-btn')!);
      return {
        linkOutlineStyle: link.outlineStyle,
        linkBoxShadow: link.boxShadow,
        cardOutlineStyle: cs.outlineStyle,
        cardOutlineWidth: cs.outlineWidth,
        cardOutlineOffset: cs.outlineOffset,
        btnOutlineStyle: btn.outlineStyle,
        btnOutlineWidth: btn.outlineWidth,
        withinGrid: cardRect.top >= gridRect.top && cardRect.bottom <= gridRect.bottom,
      };
    });

  // 移开鼠标后测试键盘 Tab 聚焦环（网格）
  await page.mouse.move(4, 4);
  const firstCard = page.locator('#grid > .card').first();
  await page.getByRole('button', { name: '紧凑', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-card-link')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({
    linkOutlineStyle: 'none',
    linkBoxShadow: 'none',
    cardOutlineStyle: 'solid',
    cardOutlineWidth: '2px',
    cardOutlineOffset: '2px',
  });

  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-preview-btn')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({ cardOutlineStyle: 'none', btnOutlineStyle: 'solid', btnOutlineWidth: '2px' });

  // 紧凑视图 Hover 联动、速览提亮与内收聚焦环
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await page.mouse.move(4, 4);
  await franks.scrollIntoViewIfNeeded();
  const compactDefault = await readCardVisual();

  const uuBox = (await franks.locator('.civ-unique').boundingBox())!;
  await page.mouse.move(uuBox.x + uuBox.width / 2, uuBox.y + uuBox.height / 2);
  const uuCursor = await page.evaluate(
    ([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor,
    [uuBox.x + uuBox.width / 2, uuBox.y + uuBox.height / 2] as const,
  );
  expect(uuCursor).toBe('pointer');
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return {
        zhUnderline: s.zhUnderline,
        bgChanged: s.backgroundColor !== compactDefault.backgroundColor,
        btnBgChanged: s.btnBg !== compactDefault.btnBg,
        boxShadow: s.boxShadow,
        transform: s.transform,
      };
    })
    .toEqual({ zhUnderline: true, bgChanged: true, btnBgChanged: true, boxShadow: 'none', transform: 'none' });

  const compactBtnBox = (await franks.locator('.civ-preview-btn').boundingBox())!;
  await page.mouse.move(compactBtnBox.x + compactBtnBox.width / 2, compactBtnBox.y + compactBtnBox.height / 2);
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return {
        zhUnderline: s.zhUnderline,
        backgroundColor: s.backgroundColor,
        boxShadow: s.boxShadow,
        transform: s.transform,
      };
    })
    .toEqual({ zhUnderline: false, backgroundColor: compactDefault.backgroundColor, boxShadow: 'none', transform: 'none' });

  // 紧凑视图首行与末行内收聚焦环（outline-offset: -2px，不被 #grid 裁切）
  await page.mouse.move(4, 4);
  await page.getByRole('button', { name: '紧凑', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-card-link')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({
    linkOutlineStyle: 'none',
    cardOutlineStyle: 'solid',
    cardOutlineWidth: '2px',
    cardOutlineOffset: '-2px',
    withinGrid: true,
  });

  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-preview-btn')).toBeFocused();
  expect((await readFocus(firstCard)).cardOutlineStyle).toBe('none');

  // 末行聚焦同样内收且不裁切
  const lastCard = page.locator('#grid > .card').last();
  await lastCard.scrollIntoViewIfNeeded();
  await page.locator('#grid > .card').nth(civs.length - 2).locator('.civ-preview-btn').focus();
  await page.keyboard.press('Tab');
  await expect(lastCard.locator('.civ-card-link')).toBeFocused();
  expect(await readFocus(lastCard)).toMatchObject({ cardOutlineStyle: 'solid', cardOutlineOffset: '-2px', withinGrid: true });
});

test('文明目录 #1828 回焦、五态优先级与紧凑态内收聚焦环（#2052）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await page.getByRole('searchbox', { name: '搜索文明', exact: true }).fill('波');
  await expect(page.locator('#grid .card[data-civ="Bohemians"]')).toBeVisible();

  await clickCenterExpectingLink(page, page.locator('#grid .card[data-civ="Bohemians"] .civ-unique'), 'Bohemians');
  await expect(page).toHaveURL(/#\/civ\/Bohemians\?civList=/);

  await page.getByRole('link', { name: '返回筛选结果' }).click();
  await expect(page).toHaveURL(/#\/civs\?q=/);
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await expect(page.getByRole('searchbox', { name: '搜索文明', exact: true })).toHaveValue('波');

  const card = page.locator('#grid .card[data-civ="Bohemians"]');
  await expect(card).toHaveClass(/is-return-target/);
  await expect(card.locator('.civ-card-link')).toBeFocused();

  // 通过键盘切换触发 :focus-visible，校验紧凑态回程卡内收 -3px
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(card.locator('.civ-card-link')).toBeFocused();
  const returnFocus = await card.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { outlineStyle: cs.outlineStyle, outlineOffset: cs.outlineOffset };
  });
  expect(returnFocus).toEqual({ outlineStyle: 'solid', outlineOffset: '-3px' });

  // 打开速览：.is-previewing 优先覆盖 .is-return-target
  const returnShadow = await card.evaluate((el) => getComputedStyle(el).boxShadow);
  await card.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(card).toHaveClass(/is-return-target/);
  await expect(card).toHaveClass(/is-previewing/);
  const previewShadow = await card.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(previewShadow).not.toBe(returnShadow);

  // Escape 关闭速览：焦点回到速览按钮且恢复 .is-return-target
  await page.keyboard.press('Escape');
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(card.locator('.civ-preview-btn')).toBeFocused();
  await expect(card).toHaveClass(/is-return-target/);
  await expect(card).not.toHaveClass(/is-previewing/);
});

test('文明目录手机 390 安全区、56 卡几何、提示文案与双宽双主题 Axe 零违规（#2052）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();
  await expect(page.locator('.civ-hint')).toHaveText('点击文明卡片直达完整资料，点击「速览」在当前页查看定位、独特单位与加成。');

  // 网格视图全 56 卡安全区几何：零重叠 .civ-identity-meta、零溢出卡片外框、零横向溢出
  const gridGeom = await page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('#grid > .card')];
    const issues: string[] = [];
    for (const card of cards) {
      const civ = card.getAttribute('data-civ') ?? '?';
      const cardRect = card.getBoundingClientRect();
      const btnRect = card.querySelector<HTMLElement>('.civ-preview-btn')!.getBoundingClientRect();
      const metaRect = card.querySelector<HTMLElement>('.civ-identity-meta')!.getBoundingClientRect();
      // 按钮 ::before 向外精确扩展上 12px、右 12px、下 4px、左 6px
      const safe = {
        top: btnRect.top - 12,
        right: btnRect.right + 12,
        bottom: btnRect.bottom + 4,
        left: btnRect.left - 6,
      };
      if (safe.top < cardRect.top - 1 || safe.right > cardRect.right + 1 || safe.bottom > cardRect.bottom + 1 || safe.left < cardRect.left - 1) {
        issues.push(`${civ}: safe-zone exceeds card`);
      }
      const overlapsMeta =
        safe.left < metaRect.right && safe.right > metaRect.left && safe.top < metaRect.bottom && safe.bottom > metaRect.top;
      if (overlapsMeta) issues.push(`${civ}: safe-zone overlaps identity-meta`);
    }
    return { count: cards.length, issues };
  });
  expect(gridGeom).toEqual({ count: civs.length, issues: [] });
  await expectNoHorizontalOverflow(page);

  // 网格视图速览按钮右上角外侧 +4px 命中速览按钮且真实点击仅开速览不跳详情
  const firstBtn = page.locator('#grid > .card').first().locator('.civ-preview-btn');
  await firstBtn.scrollIntoViewIfNeeded();
  const firstBtnBox = (await firstBtn.boundingBox())!;
  const gridCornerX = firstBtnBox.x + firstBtnBox.width + 4;
  const gridCornerY = firstBtnBox.y - 4;
  const gridCornerHit = await page.evaluate(
    ([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('button.civ-preview-btn')),
    [gridCornerX, gridCornerY] as const,
  );
  expect(gridCornerHit).toBe(true);
  await page.mouse.click(gridCornerX, gridCornerY);
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#civ-preview')).toBeHidden();

  // 紧凑视图速览按钮右上角外侧 +4px 命中速览按钮且真实点击仅开速览不串扰相邻行
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expectNoHorizontalOverflow(page);
  const secondCard = page.locator('#grid > .card').nth(1);
  const secondCiv = (await secondCard.getAttribute('data-civ'))!;
  const secondBtn = secondCard.locator('.civ-preview-btn');
  await secondBtn.scrollIntoViewIfNeeded();
  const secondBtnBox = (await secondBtn.boundingBox())!;
  const compactCornerX = secondBtnBox.x + secondBtnBox.width + 4;
  const compactCornerY = secondBtnBox.y - 4;
  const compactCornerHit = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return {
        isBtn: Boolean(el?.closest('button.civ-preview-btn')),
        civ: el?.closest<HTMLElement>('.card')?.getAttribute('data-civ') ?? null,
      };
    },
    [compactCornerX, compactCornerY] as const,
  );
  expect(compactCornerHit).toEqual({ isBtn: true, civ: secondCiv });
  await page.mouse.click(compactCornerX, compactCornerY);
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await page.keyboard.press('Escape');

  // 双宽 × 双主题 × 双视图 Axe 零违规
  for (const vp of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    for (const theme of ['light', 'dark'] as const) {
      await applyTheme(page, theme);
      for (const viewLabel of ['网格', '紧凑'] as const) {
        await page.getByRole('button', { name: viewLabel, exact: true }).click();
        await expectAxeClean(page, { include: '#list', label: `${vp.width} ${theme} ${viewLabel}` });
      }
    }
  }
});
