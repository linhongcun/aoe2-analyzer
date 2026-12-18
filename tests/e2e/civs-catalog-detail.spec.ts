import civs from '../../data/game/civs.json' with { type: 'json' };
import techs from '../../data/game/techs.json' with { type: 'json' };
import { applyTheme, expect, expectAxeClean, expectNoHorizontalOverflow, expectUnobscured44Targets, pickCiv, test, type Locator, type Page } from './fixtures';

const shortestTech = techs.reduce((shortest, tech) => (tech.zh.length < shortest.zh.length ? tech : shortest), techs[0]!);
const HINT_TEXT = '点卡面看速览，点文明名或『查看详情』打开完整资料。';

test('文明目录筛选、必备条件、速览抽屉、紧凑视图与名称/拼音检索（#206/#857/#1828/#1685）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);
  await expect(page.locator('#filter-panel')).toBeHidden();

  // 按条件筛选：DLC 西方霸主 + 单位骑士 -> Burgundians & Sicilians -> 单项移除 + 清空
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  await page.locator('#dlc').selectOption({ label: '西方霸主' });
  await page.locator('#option-search').fill('骑士');
  await page.getByRole('checkbox', { name: '添加单位 骑士', exact: true }).check();
  await expect
    .poll(() => page.locator('#grid .card').evaluateAll((els) => els.map((e) => e.getAttribute('data-civ')).sort()))
    .toEqual(['Burgundians', 'Sicilians']);
  await page.getByRole('button', { name: '移除 DLC 西方霸主', exact: true }).click();
  await expect(page.locator('#dlc')).toHaveValue('');
  await page.getByRole('button', { name: '清空筛选', exact: true }).click();
  await expect(page.locator('#grid .card')).toHaveCount(civs.length);

  // 速览使用真实加成并可经明确「查看详情」进入完整文明详情
  const franks = civs.find((c) => c.en === 'Franks')!;
  await page.locator('#grid .card[data-civ="Franks"] .civ-preview-btn').click();
  const preview = page.getByRole('complementary', { name: '文明速览' });
  await expect(preview).toContainText(franks.bon[0]!);
  await preview.getByRole('link', { name: '查看详情 法兰克', exact: true }).click();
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

  // 1. 文明目录启用 clean 页头；桌面显示 9 枚类型芯片 + 5 枚必备单位/科技芯片，默认开栏按左栏实宽排 3 列。
  await expect(page.locator('.cat-banner-art')).toHaveCount(0);
  await expect(page.locator('[data-testid="civ-quick-filters"] .civ-qchip')).toHaveCount(14);
  const firstRowCount = async () =>
    page
      .locator('#grid > .card')
      .evaluateAll((cards) => cards.filter((card) => Math.abs(card.getBoundingClientRect().top - (cards[0]?.getBoundingClientRect().top ?? -999)) < 2).length);
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect.poll(firstRowCount).toBe(3);

  // 2. 类型芯片单选写入 / 移除 ty，并与侧栏 select 同步。
  const cavChip = page.locator('.civ-qchip[data-ty="cav"]');
  await cavChip.click();
  await expect(page).toHaveURL(/[?&]ty=cav/);
  await expect(cavChip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ty')).toHaveValue('cav');

  // 复制筛选链接携带当前 ty；剪贴板拒绝时给出手动复制框并全选。
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const copyButton = page.locator('.civ-copy-filter .detail-copy-button');
  await expect(copyButton).toHaveAccessibleName('复制筛选链接');
  await copyButton.click();
  await expect(page.locator('.civ-copy-filter [role="status"]')).toHaveText('链接已复制');
  await expect(copyButton).toHaveAccessibleName('链接已复制');
  const desktopCopied = await page.evaluate(() => navigator.clipboard.readText());
  expect(desktopCopied).toContain('ty=cav');

  // 手机端筛选面板内复制给出与桌面相同的地址。
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#list .cat-filter-toggle').click();
  const drawerCopy = page.locator('#filter-panel .civ-drawer-copy .detail-copy-button');
  await expect(drawerCopy).toBeVisible();
  await drawerCopy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(desktopCopied);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.evaluate(() =>
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('clipboard denied')) } }),
  );
  await copyButton.click();
  const copyFallback = page.locator('.civ-copy-filter .detail-copy-fallback');
  await expect(copyFallback).toBeVisible();
  await expect(copyFallback.locator('input')).toHaveValue(/ty=cav/);
  await expect(copyFallback.locator('input')).toBeFocused();
  await cavChip.click();
  await expect(page).not.toHaveURL(/[?&]ty=/);
  await expect(cavChip).toHaveAttribute('aria-pressed', 'false');
  await expect(copyFallback).toHaveCount(0);

  // 3. 必备芯片增删 req 条件、同步生效条件条与筛选计数，并核验链接热区。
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
  await expectUnobscured44Targets(
    page.locator(
      '#list .cat-banner--clean nav.crumbs a, #list .cat-banner--clean .crumbs-row > a.fbbtn, #list [data-testid="requirement-chip"] > a, #list [data-testid="requirement-chip"] button',
    ),
  );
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
  await expectUnobscured44Targets(
    page.locator('#list [data-testid="requirement-chip"] > a, #list [data-testid="requirement-chip"] button'),
    '最短科技条件链接与移除按钮命中区',
  );
  await page.locator('[data-testid="requirement-chip"] button').click();
  await expect(page.locator('[data-testid="requirement-chip"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#filter-panel')).toBeHidden();

  // 5. 显式收起速览后校验闭栏列数（1440/1100/768/390 为 4/3/2/1 列）与手机隐藏快速筛选。
  if (await page.locator('#civ-preview').isVisible()) {
    await page.getByRole('button', { name: '关闭速览', exact: true }).click();
  }
  await expect(page.locator('#civ-preview')).toBeHidden();
  for (const [width, columns] of [
    [1440, 4],
    [1100, 3],
    [768, 2],
    [390, 1],
  ] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(firstRowCount).toBe(columns);
  }
  await expect(page.locator('.civ-quick')).toBeHidden();

  // 6. 其他目录同为无装饰图内容页头，保留目录图标且总数收口至结果栏。
  await openHash('/units', { ready: '#ugrid .unit-row', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('.cat-banner-art')).toHaveCount(0);
  await expect(page.locator('.cat-icon')).toBeVisible();
  await expect(page.locator('.cat-banner-metric')).toHaveCount(0);
  await expect(page.locator('#ucnt')).toHaveText(/^共 \d+ 个系列$/);
  await expect(page.locator('#units .cat-result-scope')).toHaveText('按升级系列折叠计数');
});

test('文明详情页头切换、查看科技树主 CTA、大小写规范化、空态回退与情境工具入口（#77/#974/#477/#1829）', async ({ page, openHash }) => {
  await openHash('/civ/Franks', { ready: '#detail h1', viewport: { width: 1280, height: 900 } });
  await expect(page.locator('#detail h1')).toContainText('法兰克');

  await page.getByTestId('civ-head-techtree').click();
  await expect(page).toHaveURL(/#\/civ\/Franks#techtree$/);
  await expect(page.locator('#techtree')).toBeFocused();
  await expect(page.locator('nav.civ-chapters [aria-current="location"]')).toHaveText('科技树');

  await pickCiv(page, '#civ-head-switch', 'Japanese');
  await expect(page).toHaveURL(/#\/civ\/Japanese$/);
  await expect(page.locator('#detail h1')).toContainText('日本');

  await openHash('/civ/franks', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Franks$/);
  await openHash('/civ/BRITONS?tab=techtree', { ready: '#detail h1' });
  await expect(page).toHaveURL(/#\/civ\/Britons/);

  await openHash('/civ/AtlantisUnknown', { ready: 'main h1' });
  await expect(page.locator('main')).toContainText(/找不到|未找到/);

  await openHash('/civ/Franks', { ready: '.civ-about-toggle' });
  const toggle = page.locator('.civ-about-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.civ-about-content')).toBeVisible();
});

test('文明特色/区域单位与建筑、独特科技、背景艺术、推荐阵容骨架与文本校准（#450/#456/#463/#1758/#1440）', async ({ page, openHash }) => {
  await page.setViewportSize({ width: 1280, height: 900 });

  await openHash('/civ/Sicilians', { ready: '#detail h1' });
  await expect(page.locator('#detail')).toContainText('城楼');
  await openHash('/civ/Mayans', { ready: '[data-testid="civ-regional-units"]' });
  await expect(page.getByTestId('civ-regional-units')).toContainText('鹰斥候');

  await openHash('/civ/Wei#formations', { ready: '#formation-wei-heavy-cavalry-heavy-scorpion' });
  await expect(page).toHaveURL(/#\/formations\?civ=Wei$/);
  await expect(page.locator('#formation-wei-heavy-cavalry-heavy-scorpion')).toBeVisible();
  const formations = page.getByTestId('formations-result');
  await expect(formations.getByTestId('fm-gold-slider')).toHaveAttribute('data-tier', 'high');
  await expect(formations.getByTestId('fm-weakness-bar')).toBeVisible();
  const weiDuelHref = await formations.locator('#fm-duel').getAttribute('href');
  expect(weiDuelHref).toMatch(/^#\/duel\?m=mix&/);
  expect(weiDuelHref).not.toContain('mb=');
  await expect(formations.locator('#fm-production-confirm')).toHaveAttribute('data-production-href', /\/production\?civ=Wei/);
  await formations.getByTestId('fm-gold-tick-balanced').click();
  await expect(formations.locator('#formation-wei-heavy-cavalry-elite-skirmisher')).toBeVisible();
  await expect(formations.getByTestId('fm-roster-list')).toBeVisible();
  for (const [en, sel, text] of [
    ['Wei', '#detail h1', '魏'],
    ['Shu', '#detail h1', '蜀'],
    ['Jurchens', '#detail', '强化堡垒'],
    ['Tatars', '#detail', '丝护甲'],
  ] as const) {
    await openHash(`/civ/${en}`, { ready: '#detail h1' });
    await expect(page.locator(sel)).toContainText(text);
    if (en === 'Wei') await expect(page.locator('#formations')).toHaveCount(0);
  }

  // 文明详情不再提供已下线对比入口（保留 #2219 退役断言），阵容推荐与持续生产预填当前文明
  await openHash('/civ/Franks', { ready: '#detail h1' });
  await expect(page.locator('#detail a[href*="/compare"]')).toHaveCount(0);
  await expect(page.locator('#detail a[href="#/formations?civ=Franks"]')).toBeVisible();
  await expect(page.locator('#detail a[href*="/production?civ=Franks"]').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

async function clickCenterExpectingPreview(page: Page, target: Locator, expectedCiv: string): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box, `目标元素应可见: ${expectedCiv}`).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  const hit = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return {
        isPreviewBtn: Boolean(el?.closest('button.civ-preview-btn')),
        civ: el?.closest<HTMLElement>('.card')?.getAttribute('data-civ') ?? null,
      };
    },
    [cx, cy] as const,
  );
  expect(hit).toEqual({ isPreviewBtn: true, civ: expectedCiv });
  await page.mouse.click(cx, cy);
}

test('文明目录卡面选中速览与名称/查看详情直达隔离（桌面 1280 与手机 390 双视图，#2052/#2238）', async ({ page, openHash }) => {
  // 1. 桌面 1280x800 网格视图：点击徽章、定位、补充标签、加成、独特单位、卡片留白和速览标记只开波希米亚速览
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  const bohemians = page.locator('#grid .card[data-civ="Bohemians"]');
  const preview = page.locator('#civ-preview');

  for (const sel of ['.civ-crest', '.civ-type', '.civ-type-badge', '.civ-bonus-preview', '.civ-unique', '.civ-preview-pill']) {
    await clickCenterExpectingPreview(page, bohemians.locator(sel).first(), 'Bohemians');
    await expect(page).toHaveURL(/#\/civs$/);
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('波希米亚');
    await expect(bohemians.locator('.civ-preview-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(bohemians.locator('.civ-preview-btn')).toHaveAttribute('aria-expanded', 'true');
  }

  // 卡片留白区（右下角内缩 8px）命中主按钮只开速览
  await bohemians.scrollIntoViewIfNeeded();
  const cardBox = (await bohemians.boundingBox())!;
  const blankX = cardBox.x + cardBox.width - 8;
  const blankY = cardBox.y + cardBox.height - 8;
  expect(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('button.civ-preview-btn')), [blankX, blankY] as const)).toBe(true);
  await page.mouse.click(blankX, blankY);
  await expect(page).toHaveURL(/#\/civs$/);
  await expect(preview).toContainText('波希米亚');

  // 带筛选词时点击名称与速览「查看详情」均直达详情并携带 civList 参数，修饰键另开不改选中
  await page.getByRole('searchbox', { name: '搜索文明', exact: true }).fill('Bohemians');
  await expect(page.locator('#grid .card')).toHaveCount(1);
  await expect(bohemians.locator('.civ-card-link')).toHaveAttribute('href', /#\/civ\/Bohemians\?civList=q%3DBohemians/);
  await expect(preview.getByRole('link', { name: '查看详情 波希米亚', exact: true })).toHaveAttribute('href', /#\/civ\/Bohemians\?civList=q%3DBohemians/);
  await bohemians.locator('.civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians\?civList=q%3DBohemians/);
  await expect(page.locator('#detail h1')).toContainText('波希米亚');

  // 2. 桌面 1280x800 紧凑视图：点击徽章、独特单位与行留白只开速览，名称与查看详情直达详情
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await clickCenterExpectingPreview(page, bohemians.locator('.civ-crest'), 'Bohemians');
  await expect(preview).toContainText('波希米亚');
  await expect(page).toHaveURL(/#\/civs$/);
  await bohemians.scrollIntoViewIfNeeded();
  const compactBox = (await bohemians.boundingBox())!;
  await page.mouse.click(compactBox.x + 8, compactBox.y + compactBox.height - 6);
  await expect(page).toHaveURL(/#\/civs$/);
  await preview.getByRole('link', { name: '查看详情 波希米亚', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  // 3. 手机 390x844 网格与紧凑双视图
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();
  await expect(preview).toBeHidden();
  await clickCenterExpectingPreview(page, bohemians.locator('.civ-type-badge').first(), 'Bohemians');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('波希米亚');
  await page.keyboard.press('Escape');
  await expect(preview).toBeHidden();
  await clickCenterExpectingPreview(page, bohemians.locator('.civ-bonus-preview'), 'Bohemians');
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await bohemians.locator('.civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);

  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await clickCenterExpectingPreview(page, bohemians.locator('.civ-crest'), 'Bohemians');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('波希米亚');
  await page.keyboard.press('Escape');
  await bohemians.locator('.civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians$/);
});

test('文明目录桌面 Hover 分离、每卡两站与键盘聚焦环无障碍零回归（#2052/#2238）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();

  // 全 56 卡零嵌套交互元素 & 每卡严格 2 处 Tab 停靠（先名称链接，后卡面速览按钮）
  const a11yStructure = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#grid > .card')];
    const nested = document.querySelectorAll('#grid > .card a button, #grid > .card button a, #grid > .card a a, #grid > .card button button').length;
    const okOrder = cards.every((card) => {
      const controls = [...card.querySelectorAll('a[href], button:not([disabled])')];
      return controls.length === 2 && controls[0]?.classList.contains('civ-card-link') && controls[1]?.classList.contains('civ-preview-btn');
    });
    return { count: cards.length, nested, okOrder };
  });
  expect(a11yStructure).toEqual({ count: civs.length, nested: 0, okOrder: true });

  // 网格 Hover 分离：悬停卡面仅染整卡不划名称下划线；悬停名称仅划下划线不染整卡
  const franks = page.locator('#grid .card[data-civ="Franks"]');
  await franks.scrollIntoViewIfNeeded();
  const readCardVisual = () =>
    franks.evaluate((card) => {
      const cs = getComputedStyle(card);
      const zh = getComputedStyle(card.querySelector('.civ-zh')!);
      return {
        borderColor: cs.borderColor,
        backgroundColor: cs.backgroundColor,
        zhUnderline: zh.textDecorationLine.includes('underline'),
        zhColor: zh.color,
      };
    });

  const gridDefault = await readCardVisual();
  const bonusBox = (await franks.locator('.civ-bonus-preview').boundingBox())!;
  await page.mouse.move(bonusBox.x + bonusBox.width / 2, bonusBox.y + bonusBox.height / 2);
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return {
        zhUnderline: s.zhUnderline,
        borderChanged: s.borderColor !== gridDefault.borderColor,
        bgChanged: s.backgroundColor !== gridDefault.backgroundColor,
      };
    })
    .toEqual({ zhUnderline: false, borderChanged: true, bgChanged: true });

  const nameBox = (await franks.locator('.civ-card-link').boundingBox())!;
  await page.mouse.move(nameBox.x + nameBox.width / 2, nameBox.y + nameBox.height / 2);
  await expect
    .poll(async () => {
      const s = await readCardVisual();
      return { zhUnderline: s.zhUnderline, zhChanged: s.zhColor !== gridDefault.zhColor, bgSame: s.backgroundColor === gridDefault.backgroundColor };
    })
    .toEqual({ zhUnderline: true, zhChanged: true, bgSame: true });

  const readFocus = (card: Locator) =>
    card.evaluate((el) => {
      const gridRect = document.getElementById('grid')!.getBoundingClientRect();
      const cardRect = el.getBoundingClientRect();
      const link = getComputedStyle(el.querySelector('.civ-card-link')!);
      const cs = getComputedStyle(el);
      const btn = getComputedStyle(el.querySelector('.civ-preview-btn')!);
      return {
        linkOutlineStyle: link.outlineStyle,
        linkOutlineWidth: link.outlineWidth,
        cardOutlineStyle: cs.outlineStyle,
        cardOutlineWidth: cs.outlineWidth,
        cardOutlineOffset: cs.outlineOffset,
        btnOutlineStyle: btn.outlineStyle,
        withinGrid: cardRect.top >= gridRect.top && cardRect.bottom <= gridRect.bottom,
      };
    });

  // 键盘 Tab：名称单独成环，卡面主按钮环住整卡，移动焦点不改变当前选中文明
  await page.mouse.move(4, 4);
  const firstCard = page.locator('#grid > .card').first();
  const secondCard = page.locator('#grid > .card').nth(1);
  await page.getByRole('button', { name: '紧凑', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-card-link')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({ linkOutlineStyle: 'solid', linkOutlineWidth: '2px', cardOutlineStyle: 'none' });

  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-preview-btn')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({ cardOutlineStyle: 'solid', cardOutlineWidth: '3px', cardOutlineOffset: '3px', btnOutlineStyle: 'none' });

  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(secondCard.locator('.civ-preview-btn')).toBeFocused();
  await expect(firstCard.locator('.civ-preview-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(secondCard.locator('.civ-preview-btn')).toHaveAttribute('aria-pressed', 'false');

  // 紧凑视图首末行内收焦点环（-4px，零裁切、零双环）
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await page.mouse.move(4, 4);
  await page.getByRole('button', { name: '紧凑', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-card-link')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({ linkOutlineStyle: 'solid', cardOutlineStyle: 'none', withinGrid: true });

  await page.keyboard.press('Tab');
  await expect(firstCard.locator('.civ-preview-btn')).toBeFocused();
  expect(await readFocus(firstCard)).toMatchObject({
    cardOutlineStyle: 'solid',
    cardOutlineWidth: '3px',
    cardOutlineOffset: '-4px',
    btnOutlineStyle: 'none',
    withinGrid: true,
  });

  const lastCard = page.locator('#grid > .card').last();
  await lastCard.scrollIntoViewIfNeeded();
  await page
    .locator('#grid > .card')
    .nth(civs.length - 2)
    .locator('.civ-preview-btn')
    .focus();
  await page.keyboard.press('Tab');
  await expect(lastCard.locator('.civ-card-link')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(lastCard.locator('.civ-preview-btn')).toBeFocused();
  expect(await readFocus(lastCard)).toMatchObject({ cardOutlineStyle: 'solid', cardOutlineOffset: '-4px', withinGrid: true });
});

test('文明目录 #1828 回焦、五态优先级与双向详情往返（#2052/#2238）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 1280, height: 800 } });
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await page.getByRole('searchbox', { name: '搜索文明', exact: true }).fill('波');
  const card = page.locator('#grid .card[data-civ="Bohemians"]');
  await expect(card).toBeVisible();

  // 路径 1：经名称链接进详情 -> 站内「返回筛选结果」-> 回到名称、收起速览、显示「刚查看」
  await card.locator('.civ-card-link').click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians\?civList=/);
  await page.getByRole('link', { name: '返回筛选结果' }).click();
  await expect(page).toHaveURL(/#\/civs\?q=/);
  await expect(page.locator('#grid')).toHaveAttribute('data-view', 'compact');
  await expect(page.getByRole('searchbox', { name: '搜索文明', exact: true })).toHaveValue('波');
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(card).toHaveClass(/is-return-target/);
  await expect(card.getByTestId('civ-return-badge')).toHaveText('刚查看');
  await expect(card.locator('.civ-card-link')).toBeFocused();

  // 重新展开速览：.is-previewing 优先覆盖 .is-return-target 且隐藏「刚查看」，再经「查看详情」进详情后浏览器后退
  const returnBg = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  await card.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(card).toHaveClass(/is-previewing/);
  await expect(card.getByTestId('civ-return-badge')).toHaveCount(0);
  await expect.poll(() => card.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(returnBg);

  await page.locator('#civ-preview').getByRole('link', { name: '查看详情 波希米亚', exact: true }).click();
  await expect(page).toHaveURL(/#\/civ\/Bohemians\?civList=/);
  await page.goBack();
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(card).toHaveClass(/is-return-target/);
  await expect(card.locator('.civ-card-link')).toBeFocused();

  // 重开速览后 Escape 收起：焦点回主按钮、保留选中但取消展开、恢复「刚查看」
  await card.locator('.civ-preview-btn').click();
  await expect(page.locator('#civ-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#civ-preview')).toBeHidden();
  await expect(card.locator('.civ-preview-btn')).toBeFocused();
  await expect(card.locator('.civ-preview-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.civ-preview-btn')).toHaveAttribute('aria-expanded', 'false');
  await expect(card.getByTestId('civ-return-badge')).toBeVisible();
});

test('文明目录手机 390 几何边界、逐字提示与双宽双主题全态 Axe 零违规（#2052/#2238）', async ({ page, openHash }) => {
  await openHash('/civs', { ready: '#grid .card', viewport: { width: 390, height: 844 } });
  await page.getByRole('button', { name: '网格', exact: true }).click();
  await expect(page.locator('.civ-hint')).toHaveText(HINT_TEXT);

  // 全 56 卡几何：名称热区 >=44x44、速览标记不重叠名称或元信息、零越界、零横溢
  const gridGeom = await page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('#grid > .card')];
    const issues: string[] = [];
    for (const card of cards) {
      const civ = card.getAttribute('data-civ') ?? '?';
      const cardRect = card.getBoundingClientRect();
      const linkRect = card.querySelector<HTMLElement>('.civ-card-link')!.getBoundingClientRect();
      const pillRect = card.querySelector<HTMLElement>('.civ-preview-pill')!.getBoundingClientRect();
      if (linkRect.width < 44 || linkRect.height < 44) issues.push(`${civ}: link < 44 (${linkRect.width}x${linkRect.height})`);
      if (linkRect.right > pillRect.left + 1 && linkRect.top < pillRect.bottom && linkRect.bottom > pillRect.top) {
        issues.push(`${civ}: link overlaps pill`);
      }
      if (pillRect.right > cardRect.right + 1 || pillRect.top < cardRect.top - 1) issues.push(`${civ}: pill exceeds card`);
    }
    return { count: cards.length, issues };
  });
  expect(gridGeom).toEqual({ count: civs.length, issues: [] });
  await expectNoHorizontalOverflow(page);

  // 网格卡角点击只开本项速览，紧凑相邻行实点不串扰
  const firstCard = page.locator('#grid > .card').first();
  const firstBox = (await firstCard.boundingBox())!;
  await page.mouse.click(firstBox.x + firstBox.width - 10, firstBox.y + firstBox.height - 10);
  await expect(page.locator('#civ-preview')).toBeVisible();
  await expect(page).toHaveURL(/#\/civs$/);
  await expectAxeClean(page, { include: '#civ-preview', label: '390 速览抽屉 Axe' });
  await page.keyboard.press('Escape');
  await expect(page.locator('#civ-preview')).toBeHidden();

  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  await expectNoHorizontalOverflow(page);
  const secondCard = page.locator('#grid > .card').nth(1);
  const secondCiv = (await secondCard.getAttribute('data-civ'))!;
  await secondCard.scrollIntoViewIfNeeded();
  const secondBox = (await secondCard.boundingBox())!;
  const compactHit = await page.evaluate(
    ([x, y]) => ({
      isBtn: Boolean(document.elementFromPoint(x, y)?.closest('button.civ-preview-btn')),
      civ: document.elementFromPoint(x, y)?.closest<HTMLElement>('.card')?.getAttribute('data-civ') ?? null,
    }),
    [secondBox.x + secondBox.width - 12, secondBox.y + secondBox.height / 2] as const,
  );
  expect(compactHit).toEqual({ isBtn: true, civ: secondCiv });
  await page.mouse.click(secondBox.x + secondBox.width - 12, secondBox.y + secondBox.height / 2);
  await expect(page.locator('#civ-preview')).toBeVisible();
  await page.keyboard.press('Escape');

  // 双宽 × 双主题 × 双视图 + 空态 Axe 零违规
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
  await page.getByRole('searchbox', { name: '搜索文明', exact: true }).fill('xxxz0zxx');
  await expect(page.getByTestId('civ-empty')).toBeVisible();
  await expectAxeClean(page, { include: '#list', label: '390 空态 Axe' });
});
